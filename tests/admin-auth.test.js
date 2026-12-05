import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { deflateSync } from "node:zlib";
import { requireAdmin } from "../functions/_shared/admin-auth.js";
import { onRequestDelete as onReviewDelete, onRequestPatch } from "../functions/api/admin/reviews/[id].js";
import { onRequestPost as onPhotoRecover } from "../functions/api/admin/reviews/[id]/photos/[kind]/recover.js";
import { onRequestPost as onCatalogPost } from "../functions/api/admin/catalog/[resource].js";
import {
  onRequestDelete as onAdminPhotoDelete,
  onRequestGet as onAdminPhotoGet,
} from "../functions/api/admin/reviews/[id]/photos/[kind].js";

const teamDomain = "test-team.cloudflareaccess.com";
const audience = "test-admin-audience";
const email = "review-admin@example.com";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const keyId = "test-access-signing-key";
const publicJwk = { ...publicKey.export({ format: "jwk" }), kid: keyId, alg: "RS256", use: "sig" };
const originalFetch = globalThis.fetch;

function createToken(claimOverrides = {}) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", typ: "JWT", kid: keyId });
  const claims = encode({
    iss: `https://${teamDomain}`,
    aud: [audience],
    exp: Math.floor(Date.now() / 1000) + 3600,
    nbf: Math.floor(Date.now() / 1000) - 5,
    email,
    ...claimOverrides,
  });
  const input = `${header}.${claims}`;
  const signature = sign("RSA-SHA256", Buffer.from(input), privateKey).toString("base64url");
  return `${input}.${signature}`;
}

function pngChunk(type, payload) {
  const typeBytes = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  const crcInput = Buffer.concat([typeBytes, payload]);
  let crc = 0xffffffff;
  for (const byte of crcInput) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const crcBytes = Buffer.alloc(4);
  crcBytes.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, typeBytes, payload, crcBytes]);
}

function makePng() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(64, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.alloc(64 * 64 * 3 + 64))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createRecoveryHarness({ bytes = makePng(), objectExists = true, startedAt = Date.now() - 31 * 60 * 1000, metadata = {} } = {}) {
  const reviewId = "ff229294-fcc9-4a87-bcb2-5e065dba3c50";
  const photoId = "ceaa4e1f-b041-4a57-942d-c2bb70e7c2d6";
  const objectKey = `reviews/${reviewId}/${photoId}.png`;
  const state = {
    status: "uploading",
    reviewStatus: "pending",
    objectKey,
    uploadStartedAt: startedAt,
    uploadAttemptId: "attempt-id",
  };
  const statements = [];
  let deletes = 0;
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              if (sql.includes("SELECT p.id, p.status")) {
                return {
                  id: photoId,
                  status: state.status,
                  object_key: state.objectKey,
                  content_type: "image/png",
                  byte_size: bytes.length,
                  upload_started_at: state.uploadStartedAt,
                  upload_attempt_id: state.uploadAttemptId,
                  review_status: state.reviewStatus,
                };
              }
              throw new Error(`Unexpected recovery query: ${sql}`);
            },
            async run() {
              statements.push({ sql, values });
              if (sql.includes("SET status = 'stored'")) state.status = "stored";
              if (sql.includes("SET status = 'awaiting_upload'")) state.status = "awaiting_upload";
              if (sql.includes("upload_started_at = NULL")) {
                state.uploadStartedAt = null;
                state.uploadAttemptId = null;
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const bucket = {
    async get(key) {
      assert.equal(key, objectKey);
      if (!objectExists) return null;
      return {
        size: bytes.length,
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
        customMetadata: {
          reviewId,
          kind: "customer",
          photoId,
          ...metadata,
        },
        httpMetadata: { contentType: "image/png", cacheControl: "private, no-store" },
      };
    },
    async delete() {
      deletes += 1;
    },
  };
  const request = (token = createToken(), origin = "https://showroom.example") => new Request(
    `https://showroom.example/api/admin/reviews/${reviewId}/photos/customer/recover`,
    {
      method: "POST",
      headers: { "cf-access-jwt-assertion": token, origin },
    },
  );
  const invoke = (token, origin) => onPhotoRecover({
    request: request(token, origin),
    env: { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: bucket },
    params: { id: reviewId, kind: "customer" },
  });
  return { invoke, state, statements, get deletes() { return deletes; }, reviewId, photoId, objectKey };
}

const env = {
  CF_ACCESS_TEAM_DOMAIN: teamDomain,
  CF_ACCESS_AUD: audience,
  ADMIN_EMAILS: email,
};

test.before(() => {
  globalThis.fetch = async () => new Response(JSON.stringify({ keys: [publicJwk] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
});

test.after(() => {
  globalThis.fetch = originalFetch;
});

test("admin access validates the Access JWT signature, issuer, audience, expiry, and allowlist", async () => {
  const token = createToken();
  const request = new Request("https://showroom.example/admin", {
    headers: { "cf-access-jwt-assertion": token },
  });
  assert.equal(await requireAdmin(request, env), email);

  const wrongAudience = new Request("https://showroom.example/admin", {
    headers: { "cf-access-jwt-assertion": createToken({ aud: ["other-audience"] }) },
  });
  await assert.rejects(requireAdmin(wrongAudience, env), { status: 401 });

  const unapprovedEmail = new Request("https://showroom.example/admin", {
    headers: { "cf-access-jwt-assertion": createToken({ email: "guest@example.com" }) },
  });
  await assert.rejects(requireAdmin(unapprovedEmail, env), { status: 403 });

  const missingToken = new Request("https://showroom.example/admin");
  await assert.rejects(requireAdmin(missingToken, env), { status: 401 });
});

test("review moderation API rejects invalid sessions and records approved status", async () => {
  const state = { status: "pending", featured: 0 };
  const executed = [];
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              if (sql.includes("SELECT status, featured FROM reviews")) return { ...state };
              if (sql.includes("SELECT COUNT(*) AS count FROM review_photos")) return { count: 0 };
              throw new Error(`Unexpected query: ${sql}`);
            },
            async run() {
              executed.push({ sql, values });
              if (sql.includes("UPDATE reviews SET status")) {
                state.status = values[0];
                state.featured = values[1];
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
  const url = "https://showroom.example/api/admin/reviews/ff229294-fcc9-4a87-bcb2-5e065dba3c50";
  const params = { id: "ff229294-fcc9-4a87-bcb2-5e065dba3c50" };
  const request = (token, origin = "https://showroom.example") => new Request(url, {
    method: "PATCH",
    headers: {
      "cf-access-jwt-assertion": token,
      "content-type": "application/json",
      origin,
    },
    body: JSON.stringify({ status: "approved" }),
  });

  const invalidSession = await onRequestPatch({
    request: request("not-a-jwt"),
    env: { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: {} },
    params,
  });
  assert.equal(invalidSession.status, 401);
  assert.equal(executed.length, 0);

  const invalidOrigin = await onRequestPatch({
    request: request(createToken(), "https://attacker.example"),
    env: { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: {} },
    params,
  });
  assert.equal(invalidOrigin.status, 403);
  assert.equal(executed.length, 0);

  const response = await onRequestPatch({
    request: request(createToken()),
    env: { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: {} },
    params,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: params.id, status: "approved", featured: false });
  assert.equal(state.status, "approved");
  assert.equal(executed.length, 2);
  assert.match(executed[0].sql, /UPDATE reviews SET status/);
  assert.match(executed[1].sql, /INSERT INTO review_audit_log/);
});

test("admin catalog settings reject keys outside the public settings allowlist", async () => {
  const url = "https://showroom.example/api/admin/catalog/settings";
  const response = await onCatalogPost({
    request: new Request(url, {
      method: "POST",
      headers: {
        "cf-access-jwt-assertion": createToken(),
        "content-type": "application/json",
        origin: "https://showroom.example",
      },
      body: JSON.stringify({ key: "internal_secret", value: { token: "not-public" } }),
    }),
    env: {
      ...env,
      dealertoyotabandungDB: {
        prepare() {
          throw new Error("Unapproved settings must be rejected before database access.");
        },
      },
      dealertoyotabandungBucket: {},
    },
    params: { resource: "settings" },
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_setting_key");
});

test("admin can view a pending photo only with a valid Access session", async () => {
  const reviewId = "ff229294-fcc9-4a87-bcb2-5e065dba3c50";
  const photoBytes = Buffer.from("private pending photo");
  const DB = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              assert.match(sql, /status = 'stored'/);
              return { object_key: `reviews/${reviewId}/photo.png`, content_type: "image/png" };
            },
          };
        },
      };
    },
  };
  const REVIEW_PHOTOS = {
    async get(key) {
      assert.equal(key, `reviews/${reviewId}/photo.png`);
      return {
        body: new Blob([photoBytes]).stream(),
        httpMetadata: { contentType: "image/png", cacheControl: "private, no-store" },
        customMetadata: { reviewId, kind: "customer" },
      };
    },
  };
  const url = `https://showroom.example/api/admin/reviews/${reviewId}/photos/customer`;
  const params = { id: reviewId, kind: "customer" };
  const unauthenticated = await onAdminPhotoGet({
    request: new Request(url),
    env: { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: REVIEW_PHOTOS },
    params,
  });
  assert.equal(unauthenticated.status, 401);

  const response = await onAdminPhotoGet({
    request: new Request(url, { headers: { "cf-access-jwt-assertion": createToken() } }),
    env: { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: REVIEW_PHOTOS },
    params,
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-r2-http-content-type"), "image/png");
  assert.equal(response.headers.get("x-r2-http-cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-r2-custom-review-id"), reviewId);
  assert.equal(response.headers.get("x-r2-custom-kind"), "customer");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), photoBytes);
});

test("admin photo recovery requires Access, same-origin, and a stale upload", async () => {
  const harness = createRecoveryHarness({ startedAt: Date.now() });
  assert.equal((await harness.invoke("not-a-jwt")).status, 401);
  assert.equal((await harness.invoke(createToken(), "https://attacker.example")).status, 403);
  const response = await harness.invoke();
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "upload_recovery_too_early");
  assert.equal(harness.state.status, "uploading");
  assert.equal(harness.statements.length, 0);
});

test("admin photo recovery promotes a matching private R2 object to stored", async () => {
  const harness = createRecoveryHarness();
  const response = await harness.invoke();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    id: harness.photoId,
    status: "stored",
    recovered: true,
    actor: email,
  });
  assert.equal(harness.state.status, "stored");
  assert.equal(harness.state.uploadStartedAt, null);
  assert.equal(harness.state.uploadAttemptId, null);
  assert.equal(harness.deletes, 0);
  assert.match(harness.statements[0].sql, /upload_attempt_id = \?/);
});

test("admin photo recovery reopens a missing object and preserves mismatched objects", async () => {
  const missing = createRecoveryHarness({ objectExists: false });
  const missingResponse = await missing.invoke();
  assert.equal(missingResponse.status, 200);
  assert.equal((await missingResponse.json()).status, "awaiting_upload");
  assert.equal(missing.state.status, "awaiting_upload");
  assert.equal(missing.state.uploadAttemptId, null);
  assert.equal(missing.deletes, 0);

  const mismatched = createRecoveryHarness({ metadata: { kind: "vehicle" } });
  const mismatchResponse = await mismatched.invoke();
  assert.equal(mismatchResponse.status, 409);
  assert.equal((await mismatchResponse.json()).error.code, "photo_recovery_unsafe");
  assert.equal(mismatched.state.status, "uploading");
  assert.equal(mismatched.deletes, 0);
});

test("review and photo deletion remove the corresponding R2 objects", async () => {
  const reviewId = "ff229294-fcc9-4a87-bcb2-5e065dba3c50";
  const photoKey = `reviews/${reviewId}/customer.png`;
  const deletedObjects = [];
  const statements = [];
  const DB = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              if (sql.includes("SELECT status FROM reviews")) return { status: "pending" };
              if (sql.includes("SELECT object_key FROM review_photos WHERE review_id = ? AND kind = ?")) {
                return { object_key: photoKey };
              }
              throw new Error(`Unexpected query: ${sql}`);
            },
            async all() {
              if (sql.includes("SELECT object_key FROM review_photos WHERE review_id = ?")) {
                return { results: [{ object_key: photoKey }] };
              }
              throw new Error(`Unexpected query: ${sql}`);
            },
            async run() {
              statements.push({ sql, values });
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
    async batch(batchStatements) {
      statements.push(...batchStatements);
      return [];
    },
  };
  const REVIEW_PHOTOS = {
    async delete(key) {
      deletedObjects.push(key);
    },
  };
  const makeRequest = (url) => new Request(url, {
    method: "DELETE",
    headers: {
      "cf-access-jwt-assertion": createToken(),
      origin: "https://showroom.example",
    },
  });
  const envWithStorage = { ...env, dealertoyotabandungDB: DB, dealertoyotabandungBucket: REVIEW_PHOTOS };

  const photoResponse = await onAdminPhotoDelete({
    request: makeRequest(`https://showroom.example/api/admin/reviews/${reviewId}/photos/customer`),
    env: envWithStorage,
    params: { id: reviewId, kind: "customer" },
  });
  assert.equal(photoResponse.status, 200);
  assert.deepEqual(deletedObjects, [photoKey]);
  assert.ok(statements.some((statement) => statement.sql.includes("DELETE FROM review_photos")));

  deletedObjects.length = 0;
  statements.length = 0;
  const reviewResponse = await onReviewDelete({
    request: makeRequest(`https://showroom.example/api/admin/reviews/${reviewId}`),
    env: envWithStorage,
    params: { id: reviewId },
  });
  assert.equal(reviewResponse.status, 200);
  assert.deepEqual(deletedObjects, [photoKey]);
  assert.ok(statements.some((statement) => statement.sql.includes("DELETE FROM reviews")));
  assert.ok(statements.some((statement) => statement.sql.includes("'deleted'")));
});
