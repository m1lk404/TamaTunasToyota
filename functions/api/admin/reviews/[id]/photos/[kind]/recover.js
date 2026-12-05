import { requireAdmin } from "../../../../../../_shared/admin-auth.js";
import { errorResponse, HttpError, isUuid, json, requireSameOrigin, requireServices } from "../../../../../../_shared/http.js";
import { reviewPhotoRecoveryDelayMs } from "../../../../../../_shared/review-photo-recovery.js";
import { validateAndSanitizePhoto } from "../../../../../../_shared/review-security.js";

function expectedKey(reviewId, photoId, contentType) {
  const extension = contentType === "image/jpeg" ? "jpg" : contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "";
  return extension ? `reviews/${reviewId}/${photoId}.${extension}` : "";
}

function sameBytes(left, right) {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

export async function onRequestPost({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    const kind = params.kind;
    if (!isUuid(params.id) || !["customer", "vehicle"].includes(kind)) {
      throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    }

    const photo = await env.dealertoyotabandungDB.prepare(`
      SELECT p.id, p.status, p.object_key, p.content_type, p.byte_size,
             p.upload_started_at, p.upload_attempt_id, r.status AS review_status
      FROM review_photos AS p
      JOIN reviews AS r ON r.id = p.review_id
      WHERE p.review_id = ? AND p.kind = ?
    `).bind(params.id, kind).first();
    if (!photo) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    if (photo.status !== "uploading" || photo.review_status !== "pending") {
      throw new HttpError(409, "photo_not_recoverable", "Foto tidak berada dalam status unggahan yang dapat dipulihkan.");
    }

    const startedAt = Number(photo.upload_started_at);
    if (photo.upload_started_at === null || !Number.isFinite(startedAt) || Date.now() - startedAt < reviewPhotoRecoveryDelayMs) {
      throw new HttpError(409, "upload_recovery_too_early", "Unggahan masih baru. Coba pulihkan kembali setelah 30 menit.");
    }
    const objectKey = expectedKey(params.id, photo.id, photo.content_type);
    if (!objectKey || photo.object_key !== objectKey || !photo.upload_attempt_id) {
      throw new HttpError(409, "photo_recovery_unsafe", "Data unggahan tidak cocok dan memerlukan pemeriksaan manual.");
    }

    const object = await env.dealertoyotabandungBucket.get(objectKey);
    if (!object) {
      const reset = await env.dealertoyotabandungDB.prepare(`
        UPDATE review_photos
        SET status = 'awaiting_upload', upload_started_at = NULL, upload_attempt_id = NULL
        WHERE id = ? AND status = 'uploading' AND object_key = ? AND upload_attempt_id = ?
          AND EXISTS (SELECT 1 FROM reviews WHERE id = ? AND status = 'pending')
      `).bind(photo.id, objectKey, photo.upload_attempt_id, params.id).run();
      if (reset.meta.changes !== 1) {
        throw new HttpError(409, "photo_recovery_raced", "Status unggahan berubah saat pemulihan. Muat ulang antrean admin.");
      }
      return json({ id: photo.id, status: "awaiting_upload", recovered: true, actor });
    }

    if (object.customMetadata?.reviewId !== params.id
      || object.customMetadata?.kind !== kind
      || (object.customMetadata?.photoId && object.customMetadata.photoId !== photo.id)
      || object.httpMetadata?.contentType !== photo.content_type
      || object.httpMetadata?.cacheControl !== "private, no-store") {
      throw new HttpError(409, "photo_recovery_unsafe", "Metadata objek tidak cocok. Objek tidak diubah; diperlukan pemeriksaan manual.");
    }

    if (!Number.isInteger(object.size) || object.size < 1 || object.size > 5 * 1024 * 1024) {
      throw new HttpError(409, "photo_recovery_unsafe", "Ukuran objek tidak valid. Objek tidak diubah; diperlukan pemeriksaan manual.");
    }
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.length !== object.size) {
      throw new HttpError(409, "photo_recovery_unsafe", "Ukuran objek tidak valid. Objek tidak diubah; diperlukan pemeriksaan manual.");
    }
    const validated = validateAndSanitizePhoto(bytes, photo.content_type);
    if (!sameBytes(bytes, validated.bytes)) {
      throw new HttpError(409, "photo_recovery_unsafe", "Isi objek tidak cocok dengan format tersimpan. Objek tidak diubah; diperlukan pemeriksaan manual.");
    }

    const stored = await env.dealertoyotabandungDB.prepare(`
      UPDATE review_photos
      SET status = 'stored', width = ?, height = ?, upload_started_at = NULL, upload_attempt_id = NULL
      WHERE id = ? AND status = 'uploading' AND object_key = ? AND upload_attempt_id = ?
        AND EXISTS (SELECT 1 FROM reviews WHERE id = ? AND status = 'pending')
    `).bind(validated.width, validated.height, photo.id, objectKey, photo.upload_attempt_id, params.id).run();
    if (stored.meta.changes !== 1) {
      throw new HttpError(409, "photo_recovery_raced", "Status unggahan berubah saat pemulihan. Muat ulang antrean admin.");
    }

    return json({ id: photo.id, status: "stored", recovered: true, actor });
  } catch (error) {
    return errorResponse(error);
  }
}
