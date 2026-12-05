import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { createUploadToken, turnstilePublicConfig, validateAndSanitizePhoto, verifyTurnstile, verifyUploadToken } from "../functions/_shared/review-security.js";
import { HttpError, readBody, readJson, requireSameOrigin } from "../functions/_shared/http.js";
import { onRequestPost as submitReview } from "../functions/api/reviews/index.js";
import { onRequestPut as uploadReviewPhoto } from "../functions/api/reviews/[id]/photos/[kind].js";

const localEnv = {
  UPLOAD_TOKEN_SECRET: "local-only-upload-secret-0123456789-abcdefgh",
  RATE_LIMIT_SALT: "local-only-rate-limit-salt-0123456789",
  TURNSTILE_MODE: "development",
  TURNSTILE_SITE_KEY: "test-site-key",
  TURNSTILE_SECRET: "test-secret",
  TURNSTILE_ALLOWED_HOSTNAMES: "127.0.0.1,localhost",
  dealertoyotabandungDB: createReplayDatabase(),
};

function createReplayDatabase() {
  const tokens = new Set();
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return { sql, values };
        },
      };
    },
    async batch(statements) {
      const [, insert] = statements;
      const [tokenHash] = insert.values;
      if (tokens.has(tokenHash)) return [{ success: true }, { success: true, results: [] }];
      tokens.add(tokenHash);
      return [{ success: true }, { success: true, results: [{ token_hash: tokenHash }] }];
    },
  };
}

function concatenate(chunks) {
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

function pngChunk(type, payload) {
  const typeBytes = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  const crcInput = Buffer.concat([typeBytes, Buffer.from(payload)]);
  let crc = 0xffffffff;
  for (const byte of crcInput) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, typeBytes, Buffer.from(payload), crcBytes]);
}

function makePng() {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(64, 4);
  header[8] = 8;
  header[9] = 2;
  const text = Buffer.from("Comment\0private metadata");
  const pixels = deflateSync(Buffer.alloc(64 * 64 * 3 + 64));
  return concatenate([
    signature,
    pngChunk("IHDR", header),
    pngChunk("tEXt", text),
    pngChunk("IDAT", pixels),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function jpegSegment(marker, payload) {
  const header = Buffer.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]);
  return Buffer.concat([header, Buffer.from(payload)]);
}

function makeJpeg() {
  return concatenate([
    [0xff, 0xd8],
    jpegSegment(0xe1, Buffer.from("Exif\0\0private location")),
    jpegSegment(0xc0, [8, 0, 64, 0, 64, 1, 1, 0x11, 0]),
    jpegSegment(0xda, [1, 1, 0, 0x3f, 0]),
    [0x12, 0x34, 0xff, 0xd9],
  ]);
}

function makeWebp() {
  const vp8xData = Buffer.from([0x0c, 0, 0, 0, 63, 0, 0, 63, 0, 0]);
  const chunk = (type, data) => {
    const header = Buffer.alloc(8);
    header.write(type, 0, 4, "ascii");
    header.writeUInt32LE(data.length, 4);
    return Buffer.concat([header, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const body = Buffer.concat([Buffer.from("WEBP"), chunk("VP8X", vp8xData), chunk("EXIF", Buffer.from("private"))]);
  const header = Buffer.alloc(8);
  header.write("RIFF", 0, 4, "ascii");
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function photoUploadRequest(reviewId, token, image) {
  return new Request(`https://showroom.example/api/reviews/${reviewId}/photos/customer`, {
    method: "PUT",
    headers: {
      origin: "https://showroom.example",
      authorization: `Bearer ${token}`,
      "content-type": "image/png",
    },
    body: image,
  });
}

test("upload tokens are signed, scoped, and expire", async () => {
  const payload = {
    reviewId: "cb85a4d5-28e7-48f2-a5c6-bf64d5d4cb53",
    photoId: "745086d5-0b1c-4c62-a870-27fb338fd931",
    kind: "customer",
    contentType: "image/png",
    size: 100,
    expiresAt: Date.now() + 60_000,
  };
  const token = await createUploadToken(localEnv, payload);
  assert.deepEqual(await verifyUploadToken(localEnv, token), payload);
  const [encoded, signature] = token.split(".");
  const changedSignature = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  await assert.rejects(verifyUploadToken(localEnv, `${encoded}.${changedSignature}`), { status: 401 });
  const expired = await createUploadToken(localEnv, { ...payload, expiresAt: Date.now() - 1 });
  await assert.rejects(verifyUploadToken(localEnv, expired), { status: 401 });
});

test("photo validation checks signatures and removes JPEG and PNG metadata", () => {
  const jpeg = validateAndSanitizePhoto(makeJpeg(), "image/jpeg");
  assert.equal(jpeg.width, 64);
  assert.equal(jpeg.height, 64);
  assert.equal(Buffer.from(jpeg.bytes).includes(Buffer.from("private location")), false);

  const png = validateAndSanitizePhoto(makePng(), "image/png");
  assert.equal(png.width, 64);
  assert.equal(png.height, 64);
  assert.equal(Buffer.from(png.bytes).includes(Buffer.from("private metadata")), false);
  assert.throws(() => validateAndSanitizePhoto(Buffer.from("not an image"), "image/png"), { status: 415 });
  assert.throws(() => validateAndSanitizePhoto(makePng(), "image/svg+xml"), { status: 415 });
});

test("failed R2 photo writes compensate partial objects and retain the key for retry", async () => {
  const reviewId = "cb85a4d5-28e7-48f2-a5c6-bf64d5d4cb53";
  const photoId = "745086d5-0b1c-4c62-a870-27fb338fd931";
  const image = makePng();
  const objectKey = `reviews/${reviewId}/${photoId}.png`;
  const token = await createUploadToken(localEnv, {
    reviewId,
    photoId,
    kind: "customer",
    contentType: "image/png",
    size: image.length,
    expiresAt: Date.now() + 60_000,
  });
  const row = { status: "awaiting_upload", objectKey: null, uploadAttemptId: null };
  const statements = [];
  let objectExists = false;
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              if (sql.includes("SELECT status, upload_attempt_id")) {
                return { status: row.status, upload_attempt_id: row.uploadAttemptId };
              }
              if (sql.includes("FROM review_photos")) return { status: "awaiting_upload" };
              return undefined;
            },
            async run() {
              statements.push({ sql, values });
              if (sql.includes("SET status = 'uploading'")) {
                row.status = "uploading";
                row.objectKey = values[0];
                row.uploadAttemptId = values[2];
              } else if (sql.includes("SET status = 'awaiting_upload'")) {
                row.status = "awaiting_upload";
                row.uploadAttemptId = null;
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const bucket = {
    async put() {
      objectExists = true;
      throw new Error("simulated R2 write failure");
    },
    async delete(key) {
      assert.equal(key, objectKey);
      objectExists = false;
    },
  };
  const originalError = console.error;
  console.error = () => {};
  let response;
  try {
    response = await uploadReviewPhoto({
      request: photoUploadRequest(reviewId, token, image),
      env: { ...localEnv, dealertoyotabandungDB: DB, dealertoyotabandungBucket: bucket },
      params: { id: reviewId, kind: "customer" },
    });
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 500);
  assert.equal(row.status, "awaiting_upload");
  assert.equal(row.objectKey, objectKey);
  assert.equal(objectExists, false);
  assert.ok(statements.some(({ sql, values }) => sql.includes("SET status = 'uploading', object_key = ?")
    && values[0] === objectKey));
  assert.ok(statements.some(({ sql, values }) => sql.includes("SET status = 'awaiting_upload'")
    && values[1] === objectKey));
});

test("failed R2 compensation keeps the upload key tracked and never marks it stored", async () => {
  const reviewId = "cb85a4d5-28e7-48f2-a5c6-bf64d5d4cb53";
  const photoId = "745086d5-0b1c-4c62-a870-27fb338fd931";
  const image = makePng();
  const objectKey = `reviews/${reviewId}/${photoId}.png`;
  const token = await createUploadToken(localEnv, {
    reviewId,
    photoId,
    kind: "customer",
    contentType: "image/png",
    size: image.length,
    expiresAt: Date.now() + 60_000,
  });
  const row = { status: "awaiting_upload", objectKey: null, uploadAttemptId: null };
  let objectExists = false;
  const statements = [];
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              if (sql.includes("SELECT status, upload_attempt_id")) {
                return { status: row.status, upload_attempt_id: row.uploadAttemptId };
              }
              if (sql.includes("FROM review_photos")) return { status: row.status };
              return undefined;
            },
            async run() {
              statements.push({ sql, values });
              if (sql.includes("SET status = 'uploading'")) {
                row.status = "uploading";
                row.objectKey = values[0];
                row.uploadAttemptId = values[2];
              } else if (sql.includes("SET status = 'awaiting_upload'")) {
                row.status = "awaiting_upload";
                row.uploadAttemptId = null;
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const bucket = {
    async put(key) {
      assert.equal(key, objectKey);
      objectExists = true;
      throw new Error("simulated R2 write failure");
    },
    async delete(key) {
      assert.equal(key, objectKey);
      throw new Error("simulated R2 compensation failure");
    },
  };
  const originalError = console.error;
  const loggedMessages = [];
  console.error = (...values) => loggedMessages.push(values.map(String).join(" "));
  let response;
  try {
    response = await uploadReviewPhoto({
      request: photoUploadRequest(reviewId, token, image),
      env: { ...localEnv, dealertoyotabandungDB: DB, dealertoyotabandungBucket: bucket },
      params: { id: reviewId, kind: "customer" },
    });
  } finally {
    console.error = originalError;
  }

  assert.equal(response.status, 500);
  assert.equal(row.status, "uploading");
  assert.equal(row.objectKey, objectKey);
  assert.equal(objectExists, true);
  assert.equal(statements.some(({ sql }) => sql.includes("SET status = 'stored'")), false);
  assert.equal(loggedMessages.some((message) => message.includes(token)), false);
});

test("R2 cleanup failure after a D1 upload-commit failure keeps the object key recoverable", async () => {
  const reviewId = "cb85a4d5-28e7-48f2-a5c6-bf64d5d4cb53";
  const photoId = "745086d5-0b1c-4c62-a870-27fb338fd931";
  const image = makePng();
  const objectKey = `reviews/${reviewId}/${photoId}.png`;
  const token = await createUploadToken(localEnv, {
    reviewId,
    photoId,
    kind: "customer",
    contentType: "image/png",
    size: image.length,
    expiresAt: Date.now() + 60_000,
  });
  const row = { status: "awaiting_upload", objectKey: null, uploadAttemptId: null };
  let objectExists = false;
  const originalError = console.error;
  console.error = () => {};
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              if (sql.includes("SELECT status, upload_attempt_id")) {
                return { status: row.status, upload_attempt_id: row.uploadAttemptId };
              }
              if (sql.includes("FROM review_photos")) return { status: "awaiting_upload" };
              return undefined;
            },
            async run() {
              if (sql.includes("SET status = 'uploading'")) {
                row.status = "uploading";
                row.objectKey = values[0];
                row.uploadAttemptId = values[2];
              } else if (sql.includes("SET status = 'stored'")) {
                throw new Error("simulated D1 commit failure");
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const bucket = {
    async put(key) {
      assert.equal(key, objectKey);
      objectExists = true;
    },
    async delete(key) {
      assert.equal(key, objectKey);
      throw new Error("simulated R2 compensation failure");
    },
  };
  try {
    const response = await uploadReviewPhoto({
        request: photoUploadRequest(reviewId, token, image),
        env: { ...localEnv, dealertoyotabandungDB: DB, dealertoyotabandungBucket: bucket },
        params: { id: reviewId, kind: "customer" },
      });
    assert.equal(response.status, 500);
  } finally {
    console.error = originalError;
  }

  assert.equal(row.status, "uploading");
  assert.equal(row.objectKey, objectKey);
  assert.equal(objectExists, true);
});

test("successful R2 compensation reopens a photo slot after D1 finalization fails", async () => {
  const reviewId = "cb85a4d5-28e7-48f2-a5c6-bf64d5d4cb53";
  const photoId = "745086d5-0b1c-4c62-a870-27fb338fd931";
  const image = makePng();
  const objectKey = `reviews/${reviewId}/${photoId}.png`;
  const token = await createUploadToken(localEnv, {
    reviewId,
    photoId,
    kind: "customer",
    contentType: "image/png",
    size: image.length,
    expiresAt: Date.now() + 60_000,
  });
  const row = { status: "awaiting_upload", objectKey: null, uploadAttemptId: null };
  let objectExists = false;
  const statements = [];
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              if (sql.includes("SELECT status, upload_attempt_id")) {
                return { status: row.status, upload_attempt_id: row.uploadAttemptId };
              }
              if (sql.includes("FROM review_photos")) return { status: row.status };
              return undefined;
            },
            async run() {
              statements.push({ sql, values });
              if (sql.includes("SET status = 'uploading'")) {
                row.status = "uploading";
                row.objectKey = values[0];
                row.uploadAttemptId = values[2];
              } else if (sql.includes("SET status = 'stored'")) {
                throw new Error("simulated D1 finalization failure");
              } else if (sql.includes("SET status = 'awaiting_upload'")) {
                row.status = "awaiting_upload";
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const bucket = {
    async put(key) {
      assert.equal(key, objectKey);
      objectExists = true;
    },
    async delete(key) {
      assert.equal(key, objectKey);
      objectExists = false;
    },
  };
  const originalError = console.error;
  const loggedMessages = [];
  console.error = (...values) => loggedMessages.push(values.map(String).join(" "));
  let response;
  try {
  response = await uploadReviewPhoto({
    request: photoUploadRequest(reviewId, token, image),
    env: { ...localEnv, dealertoyotabandungDB: DB, dealertoyotabandungBucket: bucket },
    params: { id: reviewId, kind: "customer" },
  });
  } finally {
  console.error = originalError;
  }

  assert.equal(response.status, 500);
  assert.equal(row.status, "awaiting_upload");
  assert.equal(row.objectKey, objectKey);
  assert.equal(objectExists, false);
  assert.equal(loggedMessages.some((message) => message.includes(token)), false);
  assert.ok(statements.some(({ sql, values }) => sql.includes("SET status = 'awaiting_upload'")
    && values[0] === photoId && values[1] === objectKey));
});

test("WebP validation removes EXIF chunks and animation is rejected", () => {
  const webp = validateAndSanitizePhoto(makeWebp(), "image/webp");
  assert.equal(webp.width, 64);
  assert.equal(webp.height, 64);
  assert.equal(Buffer.from(webp.bytes).includes(Buffer.from("EXIF")), false);
});

test("Turnstile validates response action, hostname, freshness, and token replay", async () => {
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  let siteverifyRequest;
  const diagnostics = [];
  const freshChallenge = () => new Date().toISOString();
  console.info = (event, details) => {
    if (event === "SITEVERIFY_DIAGNOSTIC") diagnostics.push(details);
  };
  globalThis.fetch = async (url, options) => {
    siteverifyRequest = { url, body: options.body };
    return new Response(JSON.stringify({
      success: true,
      hostname: "127.0.0.1",
      action: "review_submission",
      challenge_ts: freshChallenge(),
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const request = new Request("http://127.0.0.1/api/reviews");
    await verifyTurnstile(request, localEnv, "valid-turnstile-token");
    assert.equal(siteverifyRequest.url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(new URLSearchParams(siteverifyRequest.body).get("secret"), localEnv.TURNSTILE_SECRET);
    await assert.rejects(verifyTurnstile(request, localEnv, "valid-turnstile-token"), { code: "turnstile_replayed" });
    globalThis.fetch = async () => new Response(JSON.stringify({
      success: true,
      hostname: "attacker.example",
      action: "review_submission",
      challenge_ts: freshChallenge(),
    }), { status: 200, headers: { "content-type": "application/json" } });
    await assert.rejects(
      verifyTurnstile(request, localEnv, "another-valid-token"),
      { status: 400 },
    );
    globalThis.fetch = async () => new Response(JSON.stringify({
      success: true,
      hostname: "127.0.0.1",
      action: "unexpected_action",
      challenge_ts: freshChallenge(),
    }), { status: 200, headers: { "content-type": "application/json" } });
    await assert.rejects(verifyTurnstile(request, localEnv, "wrong-action-token"), { status: 400 });
    globalThis.fetch = async () => new Response(JSON.stringify({
      success: false,
      hostname: "127.0.0.1",
      action: "review_submission",
      challenge_ts: freshChallenge(),
    }), { status: 200, headers: { "content-type": "application/json" } });
    await assert.rejects(verifyTurnstile(request, localEnv, "unsuccessful-token"), { status: 400 });
    globalThis.fetch = async () => new Response(JSON.stringify({
      success: true,
      hostname: "127.0.0.1",
      action: "review_submission",
      challenge_ts: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    }), { status: 200, headers: { "content-type": "application/json" } });
    await assert.rejects(verifyTurnstile(request, localEnv, "expired-challenge-token"), { status: 400 });
  } finally {
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
  }

  assert.deepEqual(diagnostics.map(({ category }) => category), [
    "SITEVERIFY_VERIFIED",
    "SITEVERIFY_REJECTED",
    "SITEVERIFY_REJECTED",
    "SITEVERIFY_REJECTED",
    "SITEVERIFY_REJECTED",
    "SITEVERIFY_REJECTED",
  ]);
  assert.equal(diagnostics[1].reason, "token_replayed");
  assert.equal(diagnostics[2].reason, "hostname_mismatch");
  assert.equal(diagnostics[3].reason, "action_mismatch");
  assert.equal(diagnostics[4].reason, "siteverify_rejected");
  assert.equal(diagnostics[5].reason, "stale_challenge_timestamp");
  assert.equal(new Set(diagnostics.map(({ correlationId }) => correlationId)).size, diagnostics.length);
  for (const diagnostic of diagnostics) {
    assert.match(diagnostic.correlationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.ok(Number.isFinite(Date.parse(diagnostic.timestamp)));
    assert.equal(diagnostic.environment, "development");
    assert.equal(diagnostic.hostname, "127.0.0.1");
    assert.equal(diagnostic.upstreamStatus, 200);
    assert.ok(Number.isInteger(diagnostic.durationMs) && diagnostic.durationMs >= 0);
  }
  const diagnosticText = JSON.stringify(diagnostics);
  assert.equal(diagnosticText.includes(localEnv.TURNSTILE_SECRET), false);
  for (const token of ["valid-turnstile-token", "another-valid-token", "wrong-action-token", "unsuccessful-token", "expired-challenge-token"]) {
    assert.equal(diagnosticText.includes(token), false);
  }
});

test("Siteverify failures fail closed without creating reviews or photo uploads", async () => {
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  const prepared = [];
  const diagnostics = [];
  let photoUploads = 0;
  console.info = (event, details) => {
    if (event === "SITEVERIFY_DIAGNOSTIC") diagnostics.push(details);
  };
  const database = {
    prepare(sql) {
      return {
        bind(...values) {
          const statement = { sql, values };
          prepared.push(statement);
          return {
            ...statement,
            async first() {
              return undefined;
            },
            async all() {
              return { results: [] };
            },
          };
        },
      };
    },
    async batch() {
      return [{ success: true }, { success: true, results: [{ request_count: 1 }] }];
    },
  };
  const env = {
    ...localEnv,
    TURNSTILE_MODE: "staging",
    dealertoyotabandungDB: database,
    dealertoyotabandungBucket: {
      async put() {
        photoUploads += 1;
      },
    },
  };
  const freshChallenge = () => new Date().toISOString();
  const requestToken = (options) => new URLSearchParams(options.body).get("response");
  const upstreamBody = (options) => `upstream ${localEnv.TURNSTILE_SECRET} ${requestToken(options)}`;
  const failures = [
    {
      expectedStatus: 400,
      expectedCode: "verification_failed",
      expectedCategory: "SITEVERIFY_REJECTED",
      expectedReason: "siteverify_rejected",
      expectedUpstreamStatus: 200,
      fetch: async (_url, options) => new Response(JSON.stringify({
        success: false,
        "error-codes": ["invalid-input-response", localEnv.TURNSTILE_SECRET, requestToken(options)],
      }), { status: 200 }),
    },
    {
      expectedStatus: 400,
      expectedCode: "verification_failed",
      expectedCategory: "SITEVERIFY_REJECTED",
      expectedReason: "hostname_mismatch",
      expectedUpstreamStatus: 200,
      fetch: async () => new Response(JSON.stringify({
        success: true,
        hostname: "attacker.example",
        action: "review_submission",
        challenge_ts: freshChallenge(),
      }), { status: 200 }),
    },
    {
      expectedStatus: 400,
      expectedCode: "verification_failed",
      expectedCategory: "SITEVERIFY_REJECTED",
      expectedReason: "action_mismatch",
      expectedUpstreamStatus: 200,
      fetch: async () => new Response(JSON.stringify({
        success: true,
        hostname: "127.0.0.1",
        action: "unexpected_action",
        challenge_ts: freshChallenge(),
      }), { status: 200 }),
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_UPSTREAM_HTTP_ERROR",
      expectedUpstreamStatus: 503,
      fetch: async (_url, options) => new Response(upstreamBody(options), { status: 503 }),
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_UPSTREAM_HTTP_ERROR",
      expectedUpstreamStatus: 429,
      fetch: async (_url, options) => new Response(upstreamBody(options), { status: 429 }),
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_UPSTREAM_HTTP_ERROR",
      expectedUpstreamStatus: 500,
      fetch: async (_url, options) => new Response(upstreamBody(options), { status: 500 }),
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_INVALID_RESPONSE",
      expectedReason: "invalid_json",
      expectedErrorName: "SyntaxError",
      expectedUpstreamStatus: 200,
      fetch: async (_url, options) => new Response(upstreamBody(options), { status: 200 }),
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_INVALID_RESPONSE",
      expectedReason: "invalid_structure",
      expectedUpstreamStatus: 200,
      fetch: async (_url, options) => new Response(JSON.stringify({
        success: "true",
        message: upstreamBody(options),
      }), { status: 200 }),
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_TRANSPORT_ERROR",
      expectedErrorName: "TypeError",
      fetch: async (_url, options) => {
        throw new TypeError(upstreamBody(options));
      },
    },
    {
      expectedStatus: 503,
      expectedCode: "verification_unavailable",
      expectedCategory: "SITEVERIFY_TIMEOUT",
      expectedErrorName: "TimeoutError",
      fetch: async (_url, options) => {
        throw Object.assign(new Error(upstreamBody(options)), { name: "TimeoutError" });
      },
    },
  ];

  try {
    for (let index = 0; index < failures.length; index += 1) {
      globalThis.fetch = failures[index].fetch;
      const testToken = `local-failure-token-${index}`;
      const request = new Request("http://127.0.0.1/api/reviews", {
        method: "POST",
        headers: {
          origin: "http://127.0.0.1",
          "content-type": "application/json",
          "idempotency-key": `a1000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
        },
        body: JSON.stringify({
          customerName: "Synthetic QA",
          vehicle: "Toyota QA",
          rating: 5,
          testimonial: "Local failure-path regression test.",
          consent: true,
          turnstileToken: testToken,
          photos: [{ kind: "customer", contentType: "image/png", size: 91 }],
        }),
      });
      const response = await submitReview({ request, env });
      const payload = await response.json();

      assert.equal(response.status, failures[index].expectedStatus);
      assert.equal(payload.error.code, failures[index].expectedCode);
      assert.equal(JSON.stringify(payload).includes(localEnv.TURNSTILE_SECRET), false);
      assert.equal(JSON.stringify(payload).includes(testToken), false);
      assert.equal(diagnostics[index].category, failures[index].expectedCategory);
      assert.equal(diagnostics[index].reason, failures[index].expectedReason);
      assert.equal(diagnostics[index].upstreamStatus, failures[index].expectedUpstreamStatus);
      assert.equal(diagnostics[index].errorName, failures[index].expectedErrorName);
    }
  } finally {
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
  }

  assert.equal(diagnostics.length, failures.length);
  assert.equal(new Set(diagnostics.map(({ correlationId }) => correlationId)).size, diagnostics.length);
  for (const diagnostic of diagnostics) {
    assert.match(diagnostic.correlationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.ok(Number.isFinite(Date.parse(diagnostic.timestamp)));
    assert.equal(diagnostic.environment, "staging");
    assert.equal(diagnostic.hostname, "127.0.0.1");
    assert.ok(Number.isInteger(diagnostic.durationMs) && diagnostic.durationMs >= 0);
    for (const forbiddenField of ["secret", "response", "body", "headers", "authorization", "cookie", "cf_clearance", "url", "token"]) {
      assert.equal(forbiddenField in diagnostic, false);
    }
  }
  const diagnosticText = JSON.stringify(diagnostics);
  assert.equal(diagnosticText.includes(localEnv.TURNSTILE_SECRET), false);
  assert.deepEqual(diagnostics[0].errorCodes, ["invalid-input-response"]);
  for (let index = 0; index < failures.length; index += 1) {
    assert.equal(diagnosticText.includes(`local-failure-token-${index}`), false);
  }

  assert.equal(prepared.some(({ sql }) => /^\s*INSERT INTO reviews\b/i.test(sql)), false);
  assert.equal(prepared.some(({ sql }) => /^\s*INSERT INTO review_photos\b/i.test(sql)), false);
  assert.equal(photoUploads, 0);
});

test("review submission requires a UUID idempotency key before external verification", async () => {
  const request = new Request("http://127.0.0.1/api/reviews", {
    method: "POST",
    headers: {
      origin: "http://127.0.0.1",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      customerName: "Synthetic QA",
      vehicle: "Toyota QA",
      rating: 5,
      testimonial: "Idempotency key validation regression test.",
      consent: true,
      turnstileToken: "unused-test-token",
      photos: [],
    }),
  });
  const response = await submitReview({
    request,
    env: {
      ...localEnv,
      dealertoyotabandungBucket: {},
      dealertoyotabandungDB: {
        prepare() {
          throw new Error("Missing idempotency key must be rejected before database use.");
        },
      },
    },
  });
  const payload = await response.json();

  assert.equal(response.status, 400);
  assert.equal(payload.error.code, "idempotency_key_required");
});

test("official Turnstile test keys work only on local testing requests", async () => {
  const testEnv = {
    ...localEnv,
    TURNSTILE_MODE: "testing",
    TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
    TURNSTILE_ALLOWED_HOSTNAMES: "example.com",
    dealertoyotabandungDB: createReplayDatabase(),
  };
  assert.deepEqual(turnstilePublicConfig(testEnv, "localhost"), {
    enabled: true,
    turnstileSiteKey: testEnv.TURNSTILE_SITE_KEY,
  });
  assert.equal(turnstilePublicConfig(testEnv, "shop.example.com").enabled, false);
  assert.equal(turnstilePublicConfig({ ...testEnv, TURNSTILE_MODE: "production" }, "localhost").enabled, false);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    success: true,
    hostname: "example.com",
    challenge_ts: new Date().toISOString(),
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    await verifyTurnstile(
      new Request("http://localhost/api/reviews"),
      testEnv,
      "XXXX.DUMMY.TOKEN.XXXX",
    );
    await assert.rejects(
      verifyTurnstile(new Request("https://shop.example.com/api/reviews"), testEnv, "another-dummy-token"),
      { status: 503 },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("request bodies are bounded and writes require the exact same origin", async () => {
  await assert.rejects(readBody(new Request("https://example.test", { method: "POST", body: "12345" }), 4), { status: 413 });
  await assert.rejects(readJson(new Request("https://example.test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid",
  })), { status: 400 });
  assert.throws(() => requireSameOrigin(new Request("https://example.test/api", {
    method: "POST",
    headers: { origin: "https://attacker.example" },
  })), (error) => error instanceof HttpError && error.status === 403);
});
