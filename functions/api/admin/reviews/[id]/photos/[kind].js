import { requireAdmin } from "../../../../../_shared/admin-auth.js";
import { errorResponse, HttpError, isUuid, json, requireSameOrigin, requireServices } from "../../../../../_shared/http.js";

export async function onRequestGet({ request, env, params }) {
  try {
    await requireAdmin(request, env);
    requireServices(env);
    if (!isUuid(params.id) || !["customer", "vehicle"].includes(params.kind)) {
      throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    }
    const photo = await env.dealertoyotabandungDB.prepare(`
      SELECT object_key, content_type
      FROM review_photos
      WHERE review_id = ? AND kind = ? AND status = 'stored'
    `).bind(params.id, params.kind).first();
    if (!photo?.object_key) throw new HttpError(404, "photo_not_found", "Foto belum tersedia.");
    const object = await env.dealertoyotabandungBucket.get(photo.object_key);
    if (!object) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    return new Response(object.body, {
      headers: {
        "content-type": photo.content_type,
        "cache-control": "private, no-store",
        "x-r2-http-content-type": object.httpMetadata?.contentType || "",
        "x-r2-http-cache-control": object.httpMetadata?.cacheControl || "",
        "x-r2-custom-review-id": object.customMetadata?.reviewId || "",
        "x-r2-custom-kind": object.customMetadata?.kind || "",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cross-origin-resource-policy": "same-origin",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestDelete({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    if (!isUuid(params.id) || !["customer", "vehicle"].includes(params.kind)) {
      throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    }
    const photo = await env.dealertoyotabandungDB.prepare("SELECT object_key FROM review_photos WHERE review_id = ? AND kind = ?")
      .bind(params.id, params.kind).first();
    if (!photo) throw new HttpError(404, "photo_not_found", "Foto tidak ditemukan.");
    const review = await env.dealertoyotabandungDB.prepare("SELECT status FROM reviews WHERE id = ?").bind(params.id).first();
    if (!review) throw new HttpError(404, "review_not_found", "Ulasan tidak ditemukan.");
    if (photo.object_key) await env.dealertoyotabandungBucket.delete(photo.object_key);
    await env.dealertoyotabandungDB.batch([
      env.dealertoyotabandungDB.prepare("DELETE FROM review_photos WHERE review_id = ? AND kind = ?").bind(params.id, params.kind),
      env.dealertoyotabandungDB.prepare(`
        INSERT INTO review_audit_log (id, review_id, actor_email, action, previous_status, new_status, created_at)
        VALUES (?, ?, ?, 'photo_removed', ?, ?, ?)
      `).bind(crypto.randomUUID(), params.id, actor, review.status, review.status, new Date().toISOString()),
    ]);
    return json({ removed: true });
  } catch (error) {
    return errorResponse(error);
  }
}
