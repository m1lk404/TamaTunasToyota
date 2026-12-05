import { requireAdmin } from "../../../_shared/admin-auth.js";
import { errorResponse, HttpError, json, requireServices } from "../../../_shared/http.js";
import { reviewPhotoRecoveryDelayMs } from "../../../_shared/review-photo-recovery.js";

const reviewStatuses = new Set(["pending", "approved", "rejected"]);

export async function onRequestGet({ request, env }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "pending";
    if (status !== "all" && !reviewStatuses.has(status)) throw new HttpError(400, "invalid_status", "Filter status tidak valid.");
    const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get("limit") || "30", 10) || 30, 1), 50);
    const offset = Math.max(Number.parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0);
    const filter = status === "all" ? "" : "WHERE status = ?";
    const statement = env.dealertoyotabandungDB.prepare(`
      WITH page_reviews AS (
        SELECT id, customer_name, vehicle, rating, testimonial, status, featured, consented_at,
               created_at, updated_at, moderated_at, moderated_by
        FROM reviews
        ${filter}
        ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, created_at ASC
        LIMIT ? OFFSET ?
      )
      SELECT r.*, p.kind AS photo_kind, p.status AS photo_status, p.content_type AS photo_content_type,
             p.byte_size AS photo_byte_size, p.width AS photo_width, p.height AS photo_height,
             p.upload_started_at AS photo_upload_started_at
      FROM page_reviews AS r
      LEFT JOIN review_photos AS p ON p.review_id = r.id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.created_at ASC
    `);
    const query = status === "all"
      ? statement.bind(limit, offset)
      : statement.bind(status, limit, offset);
    const [page, totals] = await Promise.all([
      query.all(),
      env.dealertoyotabandungDB.prepare("SELECT status, COUNT(*) AS count FROM reviews GROUP BY status").all(),
    ]);

    const reviews = new Map();
    for (const row of page.results || []) {
      let review = reviews.get(row.id);
      if (!review) {
        review = {
          id: row.id,
          customerName: row.customer_name,
          vehicle: row.vehicle,
          rating: row.rating,
          testimonial: row.testimonial,
          status: row.status,
          featured: Boolean(row.featured),
          consentedAt: row.consented_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          moderatedAt: row.moderated_at,
          moderatedBy: row.moderated_by,
          photos: [],
        };
        reviews.set(row.id, review);
      }
      if (row.photo_kind) {
        review.photos.push({
          kind: row.photo_kind,
          status: row.photo_status,
          contentType: row.photo_content_type,
          byteSize: row.photo_byte_size,
          width: row.photo_width,
          height: row.photo_height,
          recoveryAvailable: row.photo_status === "uploading"
            && row.photo_upload_started_at !== null
            && Number.isFinite(Number(row.photo_upload_started_at))
            && Number(row.photo_upload_started_at) <= Date.now() - reviewPhotoRecoveryDelayMs,
          url: `/api/admin/reviews/${encodeURIComponent(row.id)}/photos/${encodeURIComponent(row.photo_kind)}`,
        });
      }
    }

    return json({
      actor,
      reviews: [...reviews.values()],
      totals: Object.fromEntries((totals.results || []).map((row) => [row.status, row.count])),
      limit,
      offset,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
