import { requireAdmin } from "../../../_shared/admin-auth.js";
import { errorResponse, HttpError, isUuid, json, readJson, requireSameOrigin, requireServices } from "../../../_shared/http.js";

export async function onRequestPatch({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    if (!isUuid(params.id)) throw new HttpError(404, "review_not_found", "Ulasan tidak ditemukan.");
    const input = await readJson(request);
    const validKeys = new Set(["status", "featured"]);
    if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.keys(input).some((key) => !validKeys.has(key))
      || (!("status" in input) && !("featured" in input))) {
      throw new HttpError(400, "invalid_review_action", "Aksi moderasi tidak valid.");
    }
    if (input.status !== undefined && !["approved", "rejected"].includes(input.status)) {
      throw new HttpError(400, "invalid_status", "Status ulasan harus disetujui atau ditolak.");
    }
    if (input.featured !== undefined && typeof input.featured !== "boolean") {
      throw new HttpError(400, "invalid_featured", "Pilihan ulasan unggulan tidak valid.");
    }

    const current = await env.dealertoyotabandungDB.prepare("SELECT status, featured FROM reviews WHERE id = ?").bind(params.id).first();
    if (!current) throw new HttpError(404, "review_not_found", "Ulasan tidak ditemukan.");
    const status = input.status ?? current.status;
    const featured = input.status === "rejected" ? false : input.featured ?? Boolean(current.featured);
    if (featured && status !== "approved") throw new HttpError(409, "review_must_be_approved", "Ulasan harus disetujui sebelum dijadikan unggulan.");
    if (input.status === "approved") {
      const incomplete = await env.dealertoyotabandungDB.prepare("SELECT COUNT(*) AS count FROM review_photos WHERE review_id = ? AND status != 'stored'").bind(params.id).first();
      if (incomplete?.count) throw new HttpError(409, "photo_upload_incomplete", "Hapus slot foto yang belum selesai atau selesaikan unggah sebelum menyetujui ulasan.");
    }

    const now = new Date().toISOString();
    const previousStatus = current.status;
    const action = input.status
      ? input.status
      : featured ? "featured" : "unfeatured";
    const update = await env.dealertoyotabandungDB.prepare(`
      UPDATE reviews SET status = ?, featured = ?, updated_at = ?, moderated_at = ?, moderated_by = ?
      WHERE id = ?
    `).bind(status, Number(featured), now, now, actor, params.id).run();
    if (update.meta.changes !== 1) throw new HttpError(404, "review_not_found", "Ulasan tidak ditemukan.");
    await env.dealertoyotabandungDB.prepare(`
      INSERT INTO review_audit_log (id, review_id, actor_email, action, previous_status, new_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), params.id, actor, action, previousStatus, status, now).run();
    return json({ id: params.id, status, featured });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestDelete({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    if (!isUuid(params.id)) throw new HttpError(404, "review_not_found", "Ulasan tidak ditemukan.");
    const review = await env.dealertoyotabandungDB.prepare("SELECT status FROM reviews WHERE id = ?").bind(params.id).first();
    if (!review) throw new HttpError(404, "review_not_found", "Ulasan tidak ditemukan.");
    const photos = await env.dealertoyotabandungDB.prepare("SELECT object_key FROM review_photos WHERE review_id = ?").bind(params.id).all();

    await env.dealertoyotabandungDB.prepare("UPDATE reviews SET status = 'rejected', featured = 0, updated_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), params.id).run();
    for (const photo of photos.results || []) {
      if (photo.object_key) await env.dealertoyotabandungBucket.delete(photo.object_key);
    }

    const now = new Date().toISOString();
    await env.dealertoyotabandungDB.batch([
      env.dealertoyotabandungDB.prepare("DELETE FROM review_photos WHERE review_id = ?").bind(params.id),
      env.dealertoyotabandungDB.prepare("DELETE FROM reviews WHERE id = ?").bind(params.id),
      env.dealertoyotabandungDB.prepare(`
        INSERT INTO review_audit_log (id, review_id, actor_email, action, previous_status, new_status, created_at)
        VALUES (?, ?, ?, 'deleted', ?, NULL, ?)
      `).bind(crypto.randomUUID(), params.id, actor, review.status, now),
    ]);
    return json({ deleted: true });
  } catch (error) {
    return errorResponse(error);
  }
}
