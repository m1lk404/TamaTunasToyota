import { HttpError } from "./http.js";

const encoder = new TextEncoder();
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxPhotoBytes = 5 * 1024 * 1024;
const maxPixels = 25_000_000;
const turnstileTestSiteKey = "1x00000000000000000000AA";
const turnstileTestSecretKey = "1x0000000000000000000000000000000AA";
const turnstileTokenLifetime = 5 * 60 * 1000;
const siteverifyErrorCodes = new Set([
  "missing-input-secret",
  "invalid-input-secret",
  "missing-input-response",
  "invalid-input-response",
  "bad-request",
  "timeout-or-duplicate",
  "internal-error",
]);
const safeErrorNames = new Set(["AbortError", "DOMException", "Error", "NetworkError", "SyntaxError", "TimeoutError", "TypeError"]);

function isLoopbackHostname(hostname) {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname.toLowerCase());
}

function turnstileConfiguration(env, hostname) {
  const mode = env.TURNSTILE_MODE;
  const allowedHosts = String(env.TURNSTILE_ALLOWED_HOSTNAMES || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  const usesTestKey = env.TURNSTILE_SITE_KEY === turnstileTestSiteKey
    || env.TURNSTILE_SECRET === turnstileTestSecretKey;

  if (
    !["development", "testing", "staging", "production"].includes(mode)
    || !env.TURNSTILE_SITE_KEY
    || !env.TURNSTILE_SECRET
    || !allowedHosts.length
  ) return null;

  if (mode === "testing") {
    if (
      env.TURNSTILE_SITE_KEY !== turnstileTestSiteKey
      || env.TURNSTILE_SECRET !== turnstileTestSecretKey
      || !isLoopbackHostname(hostname)
      || !allowedHosts.includes("example.com")
    ) return null;
    return { mode, siteKey: env.TURNSTILE_SITE_KEY, allowedHosts };
  }

  if (usesTestKey || !allowedHosts.includes(hostname.toLowerCase())) return null;
  return { mode, siteKey: env.TURNSTILE_SITE_KEY, allowedHosts };
}

export function turnstilePublicConfig(env, hostname) {
  const config = turnstileConfiguration(env, hostname);
  return config
    ? { enabled: true, turnstileSiteKey: config.siteKey }
    : { enabled: false, turnstileSiteKey: "" };
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export async function digestHex(value) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", value));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sanitizedErrorName(error) {
  const name = typeof error?.name === "string" ? error.name : "";
  return safeErrorNames.has(name) ? name : "OtherError";
}

function logSiteverifyDiagnostic(category, config, hostname, correlationId, startedAt, details = {}) {
  const entry = {
    category,
    correlationId,
    timestamp: new Date().toISOString(),
    environment: config.mode,
    hostname,
    durationMs: Number.isInteger(details.durationMs)
      ? Math.max(0, details.durationMs)
      : Math.max(0, Date.now() - startedAt),
  };
  if (Number.isInteger(details.upstreamStatus)) entry.upstreamStatus = details.upstreamStatus;
  if (typeof details.errorName === "string") entry.errorName = details.errorName;
  if (typeof details.reason === "string") entry.reason = details.reason;
  if (Array.isArray(details.errorCodes)) entry.errorCodes = details.errorCodes;
  console.info("SITEVERIFY_DIAGNOSTIC", entry);
}

function sanitizedSiteverifyErrorCodes(errorCodes) {
  if (!Array.isArray(errorCodes)) return [];
  return errorCodes
    .filter((code) => typeof code === "string" && siteverifyErrorCodes.has(code))
    .slice(0, siteverifyErrorCodes.size);
}

export async function createUploadToken(env, payload) {
  if (typeof env.UPLOAD_TOKEN_SECRET !== "string" || env.UPLOAD_TOKEN_SECRET.length < 32) {
    throw new HttpError(503, "upload_unavailable", "Penyimpanan foto belum dikonfigurasi.");
  }
  const encoded = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = bytesToBase64Url(await hmac(env.UPLOAD_TOKEN_SECRET, encoded));
  return `${encoded}.${signature}`;
}

export async function verifyUploadToken(env, token) {
  if (typeof env.UPLOAD_TOKEN_SECRET !== "string" || env.UPLOAD_TOKEN_SECRET.length < 32) {
    throw new HttpError(503, "upload_unavailable", "Penyimpanan foto belum dikonfigurasi.");
  }
  const [encoded, suppliedSignature, ...extra] = String(token || "").split(".");
  if (!encoded || !suppliedSignature || extra.length) throw new HttpError(401, "invalid_upload_token", "Izin unggah foto tidak valid.");
  const expected = await hmac(env.UPLOAD_TOKEN_SECRET, encoded);
  let supplied;
  try {
    supplied = base64UrlToBytes(suppliedSignature);
  } catch {
    throw new HttpError(401, "invalid_upload_token", "Izin unggah foto tidak valid.");
  }
  if (!constantTimeEqual(expected, supplied)) throw new HttpError(401, "invalid_upload_token", "Izin unggah foto tidak valid.");
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded)));
  } catch {
    throw new HttpError(401, "invalid_upload_token", "Izin unggah foto tidak valid.");
  }
  if (!payload?.expiresAt || payload.expiresAt < Date.now()) {
    throw new HttpError(401, "upload_token_expired", "Izin unggah foto sudah kedaluwarsa.");
  }
  return payload;
}

export async function verifyTurnstile(request, env, token) {
  const requestHostname = new URL(request.url).hostname.toLowerCase();
  const config = turnstileConfiguration(env, requestHostname);
  if (!config) {
    throw new HttpError(503, "submission_unavailable", "Formulir ulasan belum dikonfigurasi.");
  }
  if (typeof token !== "string" || token.length < 10 || token.length > 2048) {
    throw new HttpError(400, "turnstile_required", "Selesaikan verifikasi keamanan terlebih dahulu.");
  }
  const body = new URLSearchParams({
    secret: env.TURNSTILE_SECRET,
    response: token,
  });
  const clientIp = request.headers.get("cf-connecting-ip");
  if (clientIp) body.set("remoteip", clientIp);
  const correlationId = crypto.randomUUID();
  const startedAt = Date.now();
  let response;
  try {
    response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    const errorName = sanitizedErrorName(error);
    const category = errorName === "TimeoutError" || errorName === "AbortError"
      ? "SITEVERIFY_TIMEOUT"
      : "SITEVERIFY_TRANSPORT_ERROR";
    logSiteverifyDiagnostic(category, config, requestHostname, correlationId, startedAt, { errorName });
    throw new HttpError(503, "verification_unavailable", "Verifikasi keamanan tidak dapat dihubungi. Coba lagi nanti.");
  }
  if (!response.ok) {
    logSiteverifyDiagnostic("SITEVERIFY_UPSTREAM_HTTP_ERROR", config, requestHostname, correlationId, startedAt, {
      upstreamStatus: response.status,
    });
    throw new HttpError(503, "verification_unavailable", "Verifikasi keamanan tidak dapat dihubungi. Coba lagi nanti.");
  }
  let result;
  try {
    result = await response.json();
  } catch (error) {
    logSiteverifyDiagnostic("SITEVERIFY_INVALID_RESPONSE", config, requestHostname, correlationId, startedAt, {
      upstreamStatus: response.status,
      reason: "invalid_json",
      errorName: sanitizedErrorName(error),
    });
    throw new HttpError(503, "verification_unavailable", "Verifikasi keamanan tidak dapat dihubungi. Coba lagi nanti.");
  }
  if (
    !result
    || typeof result !== "object"
    || Array.isArray(result)
    || typeof result.success !== "boolean"
    || (
      result["error-codes"] !== undefined
      && (!Array.isArray(result["error-codes"]) || result["error-codes"].some((code) => typeof code !== "string"))
    )
  ) {
    logSiteverifyDiagnostic("SITEVERIFY_INVALID_RESPONSE", config, requestHostname, correlationId, startedAt, {
      upstreamStatus: response.status,
      reason: "invalid_structure",
    });
    throw new HttpError(503, "verification_unavailable", "Verifikasi keamanan tidak dapat dihubungi. Coba lagi nanti.");
  }
  const resultHostname = String(result.hostname || "").toLowerCase();
  const hostnameValid = config.mode === "testing"
    ? resultHostname === "example.com"
    : config.allowedHosts.includes(resultHostname);
  const actionValid = config.mode === "testing"
    ? result.action === undefined || result.action === "review_submission"
    : result.action === "review_submission";
  const challengeTime = Date.parse(result.challenge_ts);
  const now = Date.now();
  let rejectionReason;
  if (!result.success) rejectionReason = "siteverify_rejected";
  else if (!hostnameValid) rejectionReason = "hostname_mismatch";
  else if (!actionValid) rejectionReason = "action_mismatch";
  else if (!Number.isFinite(challengeTime)) rejectionReason = "invalid_challenge_timestamp";
  else if (challengeTime > now + 30_000) rejectionReason = "future_challenge_timestamp";
  else if (now - challengeTime > turnstileTokenLifetime) rejectionReason = "stale_challenge_timestamp";
  if (rejectionReason) {
    logSiteverifyDiagnostic("SITEVERIFY_REJECTED", config, requestHostname, correlationId, startedAt, {
      upstreamStatus: response.status,
      reason: rejectionReason,
      errorCodes: result.success ? [] : sanitizedSiteverifyErrorCodes(result["error-codes"]),
    });
    throw new HttpError(400, "verification_failed", "Verifikasi keamanan gagal. Silakan coba kembali.");
  }

  const verificationDurationMs = Date.now() - startedAt;
  const tokenHash = await digestHex(encoder.encode(token));
  const [, reservation] = await env.dealertoyotabandungDB.batch([
    env.dealertoyotabandungDB.prepare("DELETE FROM review_turnstile_tokens WHERE expires_at <= ?").bind(now),
    env.dealertoyotabandungDB.prepare(`
      INSERT INTO review_turnstile_tokens (token_hash, expires_at)
      VALUES (?, ?)
      ON CONFLICT(token_hash) DO NOTHING
      RETURNING token_hash
    `).bind(tokenHash, challengeTime + turnstileTokenLifetime),
  ]);
  if (!reservation?.results?.length) {
    logSiteverifyDiagnostic("SITEVERIFY_REJECTED", config, requestHostname, correlationId, startedAt, {
      upstreamStatus: response.status,
      reason: "token_replayed",
      durationMs: verificationDurationMs,
    });
    throw new HttpError(400, "turnstile_replayed", "Verifikasi keamanan sudah pernah digunakan. Silakan coba kembali.");
  }
  logSiteverifyDiagnostic("SITEVERIFY_VERIFIED", config, requestHostname, correlationId, startedAt, {
    upstreamStatus: response.status,
    durationMs: verificationDurationMs,
  });
}

export async function applyReviewRateLimit(request, env) {
  const salt = env.RATE_LIMIT_SALT;
  if (typeof salt !== "string" || salt.length < 16) {
    throw new HttpError(503, "rate_limit_unavailable", "Formulir ulasan belum dikonfigurasi.");
  }
  const ip = request.headers.get("cf-connecting-ip") || "local-development";
  const identifierHash = await digestHex(encoder.encode(`${salt}:${ip}`));
  const windowSize = 60 * 60 * 1000;
  const windowStart = Math.floor(Date.now() / windowSize) * windowSize;
  const [, result] = await env.dealertoyotabandungDB.batch([
    env.dealertoyotabandungDB.prepare("DELETE FROM review_rate_limits WHERE window_start < ?").bind(windowStart - (24 * windowSize)),
    env.dealertoyotabandungDB.prepare(`
    INSERT INTO review_rate_limits (identifier_hash, window_start, request_count)
    VALUES (?, ?, 1)
    ON CONFLICT(identifier_hash) DO UPDATE SET
      request_count = CASE
        WHEN review_rate_limits.window_start = excluded.window_start THEN review_rate_limits.request_count + 1
        ELSE 1
      END,
      window_start = excluded.window_start
    RETURNING request_count
  `).bind(identifierHash, windowStart),
  ]);
  const resultRow = result?.results?.[0];
  if (!resultRow || resultRow.request_count > 5) {
    throw new HttpError(429, "rate_limited", "Batas pengiriman tercapai. Silakan coba kembali setelah satu jam.");
  }
}

function jpegDimensions(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) return null;
    if (startOfFrame.has(marker)) {
      return {
        height: (bytes[offset + 3] << 8) | bytes[offset + 4],
        width: (bytes[offset + 5] << 8) | bytes[offset + 6],
      };
    }
    offset += length;
  }
  return null;
}

function stripJpegMetadata(bytes) {
  const chunks = [bytes.slice(0, 2)];
  let offset = 2;
  while (offset < bytes.length) {
    const markerStart = offset;
    if (bytes[offset] !== 0xff) throw new HttpError(415, "invalid_image", "File JPEG tidak valid.");
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xda) {
      chunks.push(bytes.slice(markerStart));
      break;
    }
    if (marker === 0xd9 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(bytes.slice(markerStart, offset));
      if (marker === 0xd9) break;
      continue;
    }
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) throw new HttpError(415, "invalid_image", "File JPEG tidak valid.");
    const end = offset + length;
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) chunks.push(bytes.slice(markerStart, end));
    offset = end;
  }
  return concatenate(chunks);
}

function readPngDimensions(bytes) {
  if (bytes.length < 24 || bytes[0] !== 0x89 || String.fromCharCode(...bytes.slice(1, 4)) !== "PNG") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function stripPngMetadata(bytes) {
  const retainedChunks = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "sRGB", "gAMA", "cHRM", "iCCP"]);
  const chunks = [bytes.slice(0, 8)];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.byteLength - offset);
    const length = view.getUint32(0);
    const type = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
    const end = offset + length + 12;
    if (end > bytes.length) throw new HttpError(415, "invalid_image", "File PNG tidak valid.");
    if (type === "acTL" || type === "fcTL" || type === "fdAT") {
      throw new HttpError(415, "animated_image", "Foto animasi tidak didukung. Pilih JPG, PNG, atau WebP statis.");
    }
    if (retainedChunks.has(type)) chunks.push(bytes.slice(offset, end));
    offset = end;
    if (type === "IEND") break;
  }
  if (offset !== bytes.length) throw new HttpError(415, "invalid_image", "File PNG tidak valid.");
  return concatenate(chunks);
}

function readWebpDimensions(bytes) {
  if (bytes.length < 30 || String.fromCharCode(...bytes.slice(0, 4)) !== "RIFF" || String.fromCharCode(...bytes.slice(8, 12)) !== "WEBP") return null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = String.fromCharCode(...bytes.slice(offset, offset + 4));
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
    const dataStart = offset + 8;
    if (dataStart + length > bytes.length) return null;
    if (type === "VP8X" && length >= 10) {
      return {
        width: 1 + bytes[dataStart + 4] + (bytes[dataStart + 5] << 8) + (bytes[dataStart + 6] << 16),
        height: 1 + bytes[dataStart + 7] + (bytes[dataStart + 8] << 8) + (bytes[dataStart + 9] << 16),
      };
    }
    if (type === "VP8 " && length >= 10 && bytes[dataStart + 3] === 0x9d && bytes[dataStart + 4] === 0x01 && bytes[dataStart + 5] === 0x2a) {
      return {
        width: new DataView(bytes.buffer, bytes.byteOffset + dataStart + 6, 2).getUint16(0, true) & 0x3fff,
        height: new DataView(bytes.buffer, bytes.byteOffset + dataStart + 8, 2).getUint16(0, true) & 0x3fff,
      };
    }
    if (type === "VP8L" && length >= 5 && bytes[dataStart] === 0x2f) {
      const b1 = bytes[dataStart + 1];
      const b2 = bytes[dataStart + 2];
      const b3 = bytes[dataStart + 3];
      const b4 = bytes[dataStart + 4];
      return {
        width: 1 + ((b2 & 0x3f) << 8) + b1,
        height: 1 + ((b4 & 0x0f) << 10) + (b3 << 2) + ((b2 & 0xc0) >> 6),
      };
    }
    offset = dataStart + length + (length % 2);
  }
  return null;
}

function stripWebpMetadata(bytes) {
  const chunks = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = String.fromCharCode(...bytes.slice(offset, offset + 4));
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(0, true);
    const end = offset + 8 + length + (length % 2);
    if (end > bytes.length) throw new HttpError(415, "invalid_image", "File WebP tidak valid.");
    if (type === "ANIM" || type === "ANMF") throw new HttpError(415, "animated_image", "Foto animasi tidak didukung. Pilih JPG, PNG, atau WebP statis.");
    if (type !== "EXIF" && type !== "XMP ") {
      const chunk = bytes.slice(offset, end);
      if (type === "VP8X" && chunk.length >= 18) chunk[8] &= ~0x0c;
      chunks.push(chunk);
    }
    offset = end;
  }
  const body = concatenate(chunks);
  const header = bytes.slice(0, 12);
  new DataView(header.buffer, header.byteOffset + 4, 4).setUint32(0, body.length + 4, true);
  return concatenate([header, body]);
}

function concatenate(chunks) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

export function validateAndSanitizePhoto(bytes, contentType) {
  if (!allowedTypes.has(contentType)) throw new HttpError(415, "unsupported_image", "Gunakan foto JPG, PNG, atau WebP.");
  if (!bytes.length || bytes.length > maxPhotoBytes) throw new HttpError(413, "photo_size_invalid", "Ukuran foto harus maksimal 5 MB.");

  let dimensions;
  let sanitized;
  if (contentType === "image/jpeg") {
    dimensions = jpegDimensions(bytes);
    if (dimensions) sanitized = stripJpegMetadata(bytes);
  } else if (contentType === "image/png") {
    dimensions = readPngDimensions(bytes);
    if (dimensions) sanitized = stripPngMetadata(bytes);
  } else {
    dimensions = readWebpDimensions(bytes);
    if (dimensions) sanitized = stripWebpMetadata(bytes);
  }

  if (!dimensions || !sanitized) throw new HttpError(415, "invalid_image", "Isi file tidak sesuai dengan format gambar yang dipilih.");
  if (dimensions.width < 64 || dimensions.height < 64 || dimensions.width > 6000 || dimensions.height > 6000 || dimensions.width * dimensions.height > maxPixels) {
    throw new HttpError(415, "image_dimensions_invalid", "Dimensi foto tidak didukung.");
  }
  if (sanitized.length > maxPhotoBytes) throw new HttpError(413, "photo_size_invalid", "Ukuran foto setelah pemrosesan melebihi 5 MB.");
  return { bytes: sanitized, ...dimensions };
}

export function uploadLimits() {
  return { maxBytes: maxPhotoBytes, allowedTypes };
}
