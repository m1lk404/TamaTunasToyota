import { errorResponse, HttpError, json, readJson, requireSameOrigin, requireServices } from "../../_shared/http.js";
import { applyReviewRateLimit, createUploadToken, digestHex, verifyTurnstile, uploadLimits } from "../../_shared/review-security.js";

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, maxLength);
}

function validatePhotos(value) {
  if (!Array.isArray(value) || value.length > 2) throw new HttpError(400, "invalid_photos", "Pilih maksimal satu foto pelanggan dan satu foto kendaraan.");
  const { maxBytes, allowedTypes } = uploadLimits();
  const found = new Set();
  return value.map((photo) => {
    if (!photo || !["customer", "vehicle"].includes(photo.kind) || found.has(photo.kind)) {
      throw new HttpError(400, "invalid_photos", "Jenis foto yang dikirim tidak valid.");
    }
    found.add(photo.kind);
    if (!allowedTypes.has(photo.contentType) || !Number.isInteger(photo.size) || photo.size < 1 || photo.size > maxBytes) {
      throw new HttpError(400, "invalid_photos", "Foto harus JPG, PNG, atau WebP dengan ukuran maksimal 5 MB.");
    }
    return { kind: photo.kind, contentType: photo.contentType, size: photo.size };
  });
}

async function findIdempotentSubmission(env, submissionKey, reviewDetails, requestedPhotos) {
  const existing = await env.dealertoyotabandungDB.prepare(`
    SELECT id, status, customer_name, vehicle, rating, testimonial
    FROM reviews WHERE submission_key = ?
  `).bind(submissionKey).first();
  if (!existing) return undefined;
  if (
    existing.customer_name !== reviewDetails.customerName
    || existing.vehicle !== reviewDetails.vehicle
    || Number(existing.rating) !== reviewDetails.rating
    || existing.testimonial !== reviewDetails.testimonial
  ) {
    throw new HttpError(409, "idempotency_conflict", "Kunci pengiriman ini sudah digunakan untuk data ulasan yang berbeda.");
  }

  const storedPhotos = await env.dealertoyotabandungDB.prepare(`
    SELECT id, kind, status, content_type, byte_size, upload_token_hash, upload_expires_at
    FROM review_photos WHERE review_id = ?
  `).bind(existing.id).all();
  const photoRows = storedPhotos.results || [];
  const requestedByKind = new Map(requestedPhotos.map((photo) => [photo.kind, photo]));
  if (photoRows.length !== requestedPhotos.length || photoRows.some((photo) => {
    const requested = requestedByKind.get(photo.kind);
    return !requested || requested.contentType !== photo.content_type || requested.size !== photo.byte_size;
  })) {
    throw new HttpError(409, "idempotency_conflict", "Kunci pengiriman ini sudah digunakan untuk data ulasan yang berbeda.");
  }

  const now = Date.now();
  const uploads = [];
  const refreshStatements = [];
  for (const photo of photoRows) {
    if (photo.status === "stored") continue;
    if (photo.status !== "awaiting_upload") {
      throw new HttpError(409, "submission_in_progress", "Pengiriman sebelumnya masih diproses. Tunggu sebentar sebelum memeriksa kembali.");
    }

    const expiresAt = Number(photo.upload_expires_at) > now
      ? Number(photo.upload_expires_at)
      : now + 60 * 60 * 1000;
    const token = await createUploadToken(env, {
      photoId: photo.id,
      reviewId: existing.id,
      kind: photo.kind,
      contentType: photo.content_type,
      size: photo.byte_size,
      expiresAt,
    });
    const tokenHash = await digestHex(new TextEncoder().encode(token));
    if (expiresAt === Number(photo.upload_expires_at)) {
      if (tokenHash !== photo.upload_token_hash) {
        throw new HttpError(409, "submission_in_progress", "Izin unggah sebelumnya tidak dapat dipulihkan. Hubungi Tama untuk bantuan.");
      }
    } else {
      refreshStatements.push(env.dealertoyotabandungDB.prepare(`
        UPDATE review_photos SET upload_token_hash = ?, upload_expires_at = ?
        WHERE id = ? AND review_id = ? AND status = 'awaiting_upload'
      `).bind(tokenHash, expiresAt, photo.id, existing.id));
    }
    uploads.push({ kind: photo.kind, token });
  }

  if (refreshStatements.length) {
    const results = await env.dealertoyotabandungDB.batch(refreshStatements);
    if (results.some((result) => result.meta?.changes !== 1)) {
      throw new HttpError(409, "submission_in_progress", "Pengiriman sebelumnya masih diproses. Tunggu sebentar sebelum memeriksa kembali.");
    }
  }

  return json({ reviewId: existing.id, status: existing.status, uploads }, 200);
}

export async function onRequestGet({ request, env }) {
  try {
    requireServices(env);
    const url = new URL(request.url);
    const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get("limit") || "12", 10) || 12, 1), 24);
    const offset = Math.max(Number.parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0);
    const [page, total] = await Promise.all([
      env.dealertoyotabandungDB.prepare(`
        WITH page_reviews AS (
          SELECT id, customer_name, vehicle, rating, testimonial, featured, created_at
          FROM reviews
          WHERE status = 'approved'
          ORDER BY featured DESC, created_at DESC
          LIMIT ? OFFSET ?
        )
        SELECT r.id, r.customer_name, r.vehicle, r.rating, r.testimonial, r.featured, r.created_at,
               p.kind AS photo_kind
        FROM page_reviews AS r
        LEFT JOIN review_photos AS p ON p.review_id = r.id AND p.status = 'stored'
        ORDER BY r.featured DESC, r.created_at DESC
      `).bind(limit, offset).all(),
      env.dealertoyotabandungDB.prepare("SELECT COUNT(*) AS count FROM reviews WHERE status = 'approved'").first(),
    ]);

    const items = new Map();
    for (const row of page.results || []) {
      let review = items.get(row.id);
      if (!review) {
        review = {
          id: row.id,
          customerName: row.customer_name,
          vehicle: row.vehicle,
          rating: row.rating,
          testimonial: row.testimonial,
          featured: Boolean(row.featured),
          createdAt: row.created_at,
          photos: [],
        };
        items.set(row.id, review);
      }
      if (row.photo_kind) review.photos.push({
        kind: row.photo_kind,
        url: `${url.origin}/api/reviews/${encodeURIComponent(row.id)}/photos/${encodeURIComponent(row.photo_kind)}`,
      });
    }

    return json({
      reviews: [...items.values()],
      total: total?.count || 0,
      limit,
      offset,
    }, 200, { "cache-control": "no-store" });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    requireServices(env);
    requireSameOrigin(request);
    const submissionKey = request.headers.get("idempotency-key") || "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionKey)) {
      throw new HttpError(400, "idempotency_key_required", "Permintaan pengiriman tidak valid. Muat ulang formulir dan coba lagi.");
    }
    const input = await readJson(request);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new HttpError(400, "invalid_submission", "Data ulasan tidak valid.");
    }
    if (cleanText(input.website, 200)) throw new HttpError(400, "invalid_submission", "Permintaan tidak dapat diproses.");

    const customerName = cleanText(input.customerName, 80);
    const vehicle = cleanText(input.vehicle, 100);
    const testimonial = cleanText(input.testimonial, 2000);
    const rating = Number(input.rating);
    if (!customerName || !vehicle || !testimonial || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new HttpError(400, "invalid_submission", "Lengkapi nama, kendaraan, rating, dan ulasan dengan benar.");
    }
    if (input.consent !== true) throw new HttpError(400, "consent_required", "Persetujuan penayangan wajib diberikan untuk mengirim ulasan.");

    const photos = validatePhotos(input.photos || []);
    const reviewDetails = { customerName, vehicle, rating, testimonial };
    const previousSubmission = await findIdempotentSubmission(env, submissionKey, reviewDetails, photos);
    if (previousSubmission) return previousSubmission;

    await applyReviewRateLimit(request, env);
    await verifyTurnstile(request, env, input.turnstileToken);

    const now = new Date().toISOString();
    const reviewId = crypto.randomUUID();
    const statements = [env.dealertoyotabandungDB.prepare(`
      INSERT INTO reviews (
        id, customer_name, vehicle, rating, testimonial, status, featured,
        consented_at, created_at, updated_at, submission_key
      )
      VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)
    `).bind(reviewId, customerName, vehicle, rating, testimonial, now, now, now, submissionKey)];
    const uploads = [];

    for (const photo of photos) {
      const photoId = crypto.randomUUID();
      const expiresAt = Date.now() + 60 * 60 * 1000;
      const token = await createUploadToken(env, {
        photoId,
        reviewId,
        kind: photo.kind,
        contentType: photo.contentType,
        size: photo.size,
        expiresAt,
      });
      statements.push(env.dealertoyotabandungDB.prepare(`
        INSERT INTO review_photos (id, review_id, kind, content_type, byte_size, status, upload_token_hash, upload_expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, 'awaiting_upload', ?, ?, ?)
      `).bind(photoId, reviewId, photo.kind, photo.contentType, photo.size, await digestHex(new TextEncoder().encode(token)), expiresAt, now));
      uploads.push({ kind: photo.kind, token });
    }

    try {
      await env.dealertoyotabandungDB.batch(statements);
    } catch (error) {
      const concurrentSubmission = await findIdempotentSubmission(env, submissionKey, reviewDetails, photos);
      if (concurrentSubmission) return concurrentSubmission;
      throw error;
    }
    return json({ reviewId, status: "pending", uploads }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
