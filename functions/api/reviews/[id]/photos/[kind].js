import { errorResponse, HttpError, isUuid, json, readBody, requireSameOrigin, requireServices } from "../../../../_shared/http.js";
import { digestHex, validateAndSanitizePhoto, verifyUploadToken } from "../../../../_shared/review-security.js";

function photoTypeForKind(kind) {
  if (kind === "customer" || kind === "vehicle") return kind;
  throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
}

async function compensateUpload(env, photoId, objectKey, uploadAttemptId) {
  const DB = env.dealertoyotabandungDB;
  let current;
  try {
    current = await DB.prepare(`
      SELECT status, upload_attempt_id FROM review_photos WHERE id = ?
    `).bind(photoId).first();
  } catch {
    console.error("Could not verify ownership of a failed review photo upload.");
    return;
  }
  if (current?.status !== "uploading" || current.upload_attempt_id !== uploadAttemptId) return;

  try {
    await env.dealertoyotabandungBucket.delete(objectKey);
  } catch {
    console.error("Could not remove a staged review image after an upload failure.");
    return;
  }

  try {
    const reset = await DB.prepare(`
      UPDATE review_photos
      SET status = 'awaiting_upload', upload_started_at = NULL, upload_attempt_id = NULL
      WHERE id = ? AND status = 'uploading' AND object_key = ? AND upload_attempt_id = ?
    `).bind(photoId, objectKey, uploadAttemptId).run();
    if (reset.meta.changes !== 1) {
      console.error("Could not reset a compensated review photo for retry.");
    }
  } catch {
    console.error("Could not reset a compensated review photo for retry.");
  }
}

export async function onRequestGet({ request, env, params }) {
  try {
    requireServices(env);
    const kind = photoTypeForKind(params.kind);
    if (!isUuid(params.id)) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    const row = await env.dealertoyotabandungDB.prepare(`
      SELECT p.object_key, p.content_type
      FROM review_photos AS p
      JOIN reviews AS r ON r.id = p.review_id
      WHERE r.id = ? AND r.status = 'approved' AND p.kind = ? AND p.status = 'stored'
    `).bind(params.id, kind).first();
    if (!row?.object_key) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    const object = await env.dealertoyotabandungBucket.get(row.object_key);
    if (!object) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    return new Response(object.body, {
      headers: {
        "content-type": row.content_type,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cross-origin-resource-policy": "same-origin",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestPut({ request, env, params }) {
  let photo;
  try {
    requireServices(env);
    requireSameOrigin(request);
    const kind = photoTypeForKind(params.kind);
    if (!isUuid(params.id)) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    const payload = await verifyUploadToken(env, token);
    if (payload.reviewId !== params.id || payload.kind !== kind) throw new HttpError(401, "invalid_upload_token", "Izin unggah foto tidak sesuai.");
    if (request.headers.get("content-type")?.toLowerCase() !== payload.contentType) {
      throw new HttpError(415, "image_type_mismatch", "Format file tidak sesuai dengan izin unggah.");
    }
    const body = await readBody(request, 5 * 1024 * 1024);
    if (body.byteLength !== payload.size) throw new HttpError(400, "image_size_mismatch", "Ukuran file tidak sesuai dengan izin unggah.");
    photo = validateAndSanitizePhoto(body, payload.contentType);

    const extension = payload.contentType === "image/jpeg" ? "jpg" : payload.contentType === "image/png" ? "png" : "webp";
    const objectKey = `reviews/${params.id}/${payload.photoId}.${extension}`;
    const tokenHash = await digestHex(new TextEncoder().encode(token));
    const current = await env.dealertoyotabandungDB.prepare(`
      SELECT status, object_key, content_type, byte_size, upload_token_hash
      FROM review_photos
      WHERE id = ? AND review_id = ? AND kind = ?
    `).bind(payload.photoId, params.id, kind).first();
    if (current?.status === "stored") {
      if (current.object_key !== objectKey
        || current.content_type !== payload.contentType
        || current.byte_size !== payload.size
        || current.upload_token_hash !== tokenHash) {
        throw new HttpError(409, "upload_not_available", "Foto sudah diunggah dengan izin berbeda.");
      }
      const object = await env.dealertoyotabandungBucket.get(objectKey);
      if (!object) throw new HttpError(409, "upload_not_available", "Foto unggah sebelumnya tidak dapat ditemukan.");
      const storedBytes = new Uint8Array(await new Response(object.body).arrayBuffer());
      if (storedBytes.length !== photo.bytes.length || storedBytes.some((byte, index) => byte !== photo.bytes[index])) {
        throw new HttpError(409, "upload_not_available", "Foto unggah sebelumnya berbeda dari percobaan ulang.");
      }
      return json({ uploaded: true, replayed: true });
    }

    const uploadAttemptId = crypto.randomUUID();
    const uploadStartedAt = Date.now();
    const claim = await env.dealertoyotabandungDB.prepare(`
      UPDATE review_photos
      SET status = 'uploading', object_key = ?, upload_started_at = ?, upload_attempt_id = ?
      WHERE id = ? AND review_id = ? AND kind = ? AND status = 'awaiting_upload'
        AND upload_token_hash = ? AND upload_expires_at >= ?
        AND (object_key IS NULL OR object_key = ?)
        AND EXISTS (SELECT 1 FROM reviews WHERE id = ? AND status = 'pending')
    `).bind(objectKey, uploadStartedAt, uploadAttemptId, payload.photoId, params.id, kind, tokenHash, uploadStartedAt, objectKey, params.id).run();
    if (claim.meta.changes !== 1) throw new HttpError(409, "upload_not_available", "Foto sudah diunggah atau izin unggah telah kedaluwarsa.");

    try {
      await env.dealertoyotabandungBucket.put(objectKey, photo.bytes, {
        httpMetadata: { contentType: payload.contentType, cacheControl: "private, no-store" },
        customMetadata: { reviewId: params.id, photoId: payload.photoId, kind },
      });
    } catch (error) {
      await compensateUpload(env, payload.photoId, objectKey, uploadAttemptId);
      throw error;
    }

    try {
      const stored = await env.dealertoyotabandungDB.prepare(`
        UPDATE review_photos
        SET status = 'stored', object_key = ?, width = ?, height = ?,
            upload_started_at = NULL, upload_attempt_id = NULL
        WHERE id = ? AND status = 'uploading' AND object_key = ? AND upload_attempt_id = ?
      `).bind(objectKey, photo.width, photo.height, payload.photoId, objectKey, uploadAttemptId).run();
      if (stored.meta.changes !== 1) throw new HttpError(409, "upload_not_available", "Foto tidak dapat disimpan ke ulasan.");
    } catch (error) {
      await compensateUpload(env, payload.photoId, objectKey, uploadAttemptId);
      throw error;
    }

    return json({ uploaded: true });
  } catch (error) {
    return errorResponse(error);
  }
}
