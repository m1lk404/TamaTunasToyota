import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { createServer } from "node:http";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const database = "tama-tunas-toyota-reviews";
const r2Bucket = "tama-tunas-toyota-review-photos";
if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for Pages E2E tests; found ${process.version}.`);
}
const localConfigPath = join(root, "wrangler.jsonc");
const turnstileToken = `XXXX.DUMMY.TOKEN.XXXX:${randomUUID()}`;
const delayedTurnstileToken = `XXXX.DUMMY.TOKEN.XXXX:${randomUUID()}`;
const submissionKey = randomUUID();
const delayedSubmissionKey = randomUUID();
const turnstileTokens = [turnstileToken, delayedTurnstileToken];
const tokenHashes = turnstileTokens.map((token) => createHash("sha256").update(token).digest("hex"));
const submissionKeys = [submissionKey, delayedSubmissionKey];
const uploadSecret = randomBytes(32).toString("base64url");
const rateSalt = randomBytes(24).toString("base64url");
const rateIdentifierHashes = ["local-development", "127.0.0.1", "::1", "[::1]", "::ffff:127.0.0.1"]
  .map((ip) => createHash("sha256").update(`${rateSalt}:${ip}`).digest("hex"));
let server;
let faultProxy;
let serverOutput = "";
let reviewId;
let delayedReviewId;
let photoObjectKey;
let createdLocalConfig = false;
let stagingPath;
let port;

function runWrangler(args) {
  return execFileSync(process.execPath, [wrangler, ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function readSubmissionRows(keys) {
  const keyList = keys.map((key) => `'${key}'`).join(", ");
  const output = runWrangler([
    "d1", "execute", database, "--local", "--config", "wrangler.local.jsonc", "--json",
    "--command", `SELECT id, submission_key, status FROM reviews WHERE submission_key IN (${keyList});`,
  ]);
  const jsonStart = output.indexOf("[");
  if (jsonStart < 0) throw new Error("Wrangler did not return JSON for the local D1 assertion.");
  const result = JSON.parse(output.slice(jsonStart));
  return result.flatMap((entry) => entry.results || []);
}

function createResponseFaultProxy(baseUrl) {
  let nextAction;
  const proxy = createServer(async (request, response) => {
    const action = nextAction;
    nextAction = undefined;
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const headers = { origin: baseUrl };
      for (const name of ["content-type", "authorization", "idempotency-key"]) {
        if (request.headers[name]) headers[name] = request.headers[name];
      }
      const upstream = await fetch(new URL(request.url, baseUrl), {
        method: request.method,
        headers,
        body: Buffer.concat(chunks),
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      action?.resolve({ status: upstream.status });
      if (action?.mode === "drop") {
        response.destroy();
        return;
      }
      if (action?.mode === "delay") await new Promise((resolveDelay) => setTimeout(resolveDelay, 600));
      response.writeHead(upstream.status, {
        "content-type": upstream.headers.get("content-type") || "application/octet-stream",
        "cache-control": upstream.headers.get("cache-control") || "no-store",
      });
      response.end(body);
    } catch (error) {
      action?.reject(error);
      if (!response.destroyed) response.destroy();
    }
  });

  return new Promise((resolveListen, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", () => {
      const address = proxy.address();
      const configureNext = (mode) => {
        if (nextAction) throw new Error("A response fault is already armed.");
        let resolve;
        let rejectAction;
        const upstreamResponse = new Promise((resolvePromise, rejectPromise) => {
          resolve = resolvePromise;
          rejectAction = rejectPromise;
        });
        nextAction = { mode, resolve, reject: rejectAction };
        return upstreamResponse;
      };
      resolveListen({
        origin: `http://127.0.0.1:${address.port}`,
        delayNextResponse: () => configureNext("delay"),
        dropNextResponse: () => configureNext("drop"),
        close: () => new Promise((resolveClose, rejectClose) => {
          proxy.close((error) => error ? rejectClose(error) : resolveClose());
        }),
      });
    });
  });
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
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(64, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = deflateSync(Buffer.alloc(64 * 64 * 3 + 64));
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", pixels),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function reservePort() {
  const listener = createServer();
  await new Promise((resolveListen, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolveListen);
  });
  const address = listener.address();
  const assignedPort = address.port;
  await new Promise((resolveClose, reject) => listener.close((error) => error ? reject(error) : resolveClose()));
  return assignedPort;
}

async function startServer() {
  if (existsSync(localConfigPath)) {
    throw new Error("A root wrangler.jsonc already exists; the E2E test will not overwrite it.");
  }
  port = await reservePort();
  const bindings = [
    ["TURNSTILE_MODE", "testing"],
    ["TURNSTILE_SITE_KEY", "1x00000000000000000000AA"],
    ["TURNSTILE_SECRET", "1x0000000000000000000000000000000AA"],
    ["TURNSTILE_ALLOWED_HOSTNAMES", "example.com"],
    ["UPLOAD_TOKEN_SECRET", uploadSecret],
    ["RATE_LIMIT_SALT", rateSalt],
    ["CF_ACCESS_TEAM_DOMAIN", "local-test.cloudflareaccess.com"],
    ["CF_ACCESS_AUD", "local-test-audience"],
    ["ADMIN_EMAILS", "admin@example.com"],
  ].flatMap(([key, value]) => ["--binding", `${key}=${value}`]);
  server = spawn(process.execPath, [
    join(root, "scripts", "dev-local.mjs"),
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    ...bindings,
  ], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  const capture = (chunk) => {
    serverOutput = `${serverOutput}${chunk}`.slice(-20_000);
  };
  server.stdout.on("data", capture);
  server.stderr.on("data", capture);

  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (!createdLocalConfig && existsSync(localConfigPath)) {
      const config = JSON.parse(readFileSync(localConfigPath, "utf8"));
      if (config.name !== "tama-tunas-toyota-local"
        || config.d1_databases?.[0]?.binding !== "dealertoyotabandungDB"
        || config.d1_databases?.[0]?.database_name !== database
        || config.r2_buckets?.[0]?.binding !== "dealertoyotabandungBucket"
        || config.r2_buckets?.[0]?.bucket_name !== r2Bucket
        || !String(config.pages_build_output_dir || "").startsWith("./.wrangler/local-pages-assets-")) {
        throw new Error("The local launcher created an unexpected Wrangler config.");
      }
      createdLocalConfig = true;
      stagingPath = join(root, config.pages_build_output_dir);
    }
    if (server.exitCode !== null) throw new Error(`Local Pages server exited early:\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/api/reviews/config`);
      if (response.ok) return baseUrl;
    } catch {}
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error(`Local Pages server did not become ready:\n${serverOutput}`);
}

async function stopServer() {
  if (server && server.exitCode === null) {
    await new Promise((resolveClose) => {
      const timer = setTimeout(() => {
        if (server.exitCode === null) server.kill("SIGTERM");
      }, 5000);
      timer.unref();
      server.once("close", () => {
        clearTimeout(timer);
        resolveClose();
      });
      server.kill("SIGINT");
    });
  }
  if (createdLocalConfig) {
    if (stagingPath && existsSync(stagingPath)) rmSync(stagingPath, { recursive: true, force: true });
    if (existsSync(localConfigPath)) unlinkSync(localConfigPath);
  }
}

after(async () => {
  if (faultProxy) await faultProxy.close();
  await stopServer();
  const cleanup = [];
  cleanup.push(() => runWrangler([
    "d1", "execute", database, "--local", "--config", "wrangler.local.jsonc",
    "--command", `DELETE FROM reviews WHERE submission_key IN (${submissionKeys.map((key) => `'${key}'`).join(", ")}); DELETE FROM review_turnstile_tokens WHERE token_hash IN (${tokenHashes.map((hash) => `'${hash}'`).join(", ")}); DELETE FROM review_rate_limits WHERE identifier_hash IN (${rateIdentifierHashes.map((hash) => `'${hash}'`).join(", ")});`,
  ]));
  if (photoObjectKey) {
    cleanup.push(() => runWrangler([
      "r2", "object", "delete", `${r2Bucket}/${photoObjectKey}`,
      "--local", "--config", "wrangler.local.jsonc", "--force",
    ]));
  }
  const cleanupErrors = [];
  for (const clean of cleanup) {
    try {
      clean();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "Local Pages E2E cleanup failed.");
});

test("local Pages review submission, R2 upload, and publication lifecycle", { timeout: 120_000 }, async () => {
  runWrangler([
    "d1", "migrations", "apply", database, "--local", "--config", "wrangler.local.jsonc", "--force",
  ]);
  runWrangler([
    "d1", "execute", database, "--local", "--config", "wrangler.local.jsonc",
    "--command", `DELETE FROM review_turnstile_tokens WHERE token_hash IN (${tokenHashes.map((hash) => `'${hash}'`).join(", ")});`,
  ]);
  const baseUrl = await startServer();

  const configResponse = await fetch(`${baseUrl}/api/reviews/config`);
  const config = await configResponse.json();
  assert.equal(configResponse.status, 200);
  assert.equal(config.enabled, true);
  assert.equal(config.turnstileSiteKey, "1x00000000000000000000AA");
  assert.equal(JSON.stringify(config).includes("1x0000000000000000000000000000000AA"), false);

  const unauthenticatedAdmin = await fetch(`${baseUrl}/api/admin/reviews`);
  assert.equal(unauthenticatedAdmin.status, 401);

  const invalidBody = await fetch(`${baseUrl}/api/reviews`, {
    method: "POST",
    headers: { origin: baseUrl, "content-type": "application/json" },
    body: "null",
  });
  assert.equal(invalidBody.status, 400);

  const image = makePng();
  faultProxy = await createResponseFaultProxy(baseUrl);
  const createSubmissionBody = (token) => JSON.stringify({
      customerName: "Local Pages E2E",
      vehicle: "Toyota test vehicle",
      rating: 5,
      testimonial: "E2E review with <script> text must remain pending.",
      consent: true,
      turnstileToken: token,
      photos: [{ kind: "customer", contentType: "image/png", size: image.length }],
  });
  const postSubmission = (url, key, token, origin = baseUrl) => fetch(`${url}/api/reviews`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "idempotency-key": key },
    body: createSubmissionBody(token),
  });

  const lostPostSignal = faultProxy.dropNextResponse();
  const lostPost = postSubmission(faultProxy.origin, submissionKey, turnstileToken, faultProxy.origin);
  assert.equal((await lostPostSignal).status, 201);
  await assert.rejects(lostPost);
  const lostPostRows = readSubmissionRows([submissionKey]);
  assert.equal(lostPostRows.length, 1);
  reviewId = lostPostRows[0].id;
  assert.equal(lostPostRows[0].status, "pending");

  const submission = await postSubmission(baseUrl, submissionKey, turnstileToken);
  const submitted = await submission.json();
  assert.equal(submission.status, 200);
  assert.equal(submitted.status, "pending");
  assert.equal(submitted.reviewId, reviewId);
  assert.equal(submitted.uploads.length, 1);
  const replay = await postSubmission(baseUrl, submissionKey, turnstileToken);
  const replayed = await replay.json();
  assert.equal(replay.status, 200);
  assert.equal(replayed.reviewId, reviewId);
  assert.equal(replayed.uploads[0].token, submitted.uploads[0].token);

  const conflictingReplay = await fetch(`${baseUrl}/api/reviews`, {
    method: "POST",
    headers: { origin: baseUrl, "content-type": "application/json", "idempotency-key": submissionKey },
    body: JSON.stringify({
      customerName: "Local Pages E2E",
      vehicle: "Toyota test vehicle",
      rating: 5,
      testimonial: "Different content with the same submission key.",
      consent: true,
      turnstileToken,
      photos: [{ kind: "customer", contentType: "image/png", size: image.length }],
    }),
  });
  assert.equal(conflictingReplay.status, 409);

  const delayedPostSignal = faultProxy.delayNextResponse();
  const delayedPost = postSubmission(faultProxy.origin, delayedSubmissionKey, delayedTurnstileToken, faultProxy.origin);
  assert.equal((await delayedPostSignal).status, 201);
  const differentKeyReplay = await postSubmission(baseUrl, delayedSubmissionKey, delayedTurnstileToken);
  const differentKeyResult = await differentKeyReplay.json();
  assert.equal(differentKeyReplay.status, 200);
  assert.notEqual(differentKeyResult.reviewId, reviewId);
  const delayedPostResponse = await delayedPost;
  const delayedPostResult = await delayedPostResponse.json();
  assert.equal(delayedPostResponse.status, 201);
  assert.equal(delayedPostResult.reviewId, differentKeyResult.reviewId);
  assert.equal(delayedPostResult.uploads[0].token, differentKeyResult.uploads[0].token);
  delayedReviewId = delayedPostResult.reviewId;
  const submissionRows = readSubmissionRows(submissionKeys);
  assert.equal(submissionRows.length, 2);
  assert.equal(new Set(submissionRows.map((row) => row.id)).size, 2);

  const uploadPayload = JSON.parse(Buffer.from(submitted.uploads[0].token.split(".")[0], "base64url").toString("utf8"));
  photoObjectKey = `reviews/${reviewId}/${uploadPayload.photoId}.png`;

  const pendingPhoto = await fetch(`${baseUrl}/api/reviews/${reviewId}/photos/customer`);
  assert.equal(pendingPhoto.status, 404);
  const pendingReviews = await fetch(`${baseUrl}/api/reviews`).then((response) => response.json());
  assert.equal(pendingReviews.reviews.some((review) => review.id === reviewId), false);

  const uploadPath = `/api/reviews/${reviewId}/photos/customer`;
  const uploadOptions = (origin) => ({
    method: "PUT",
    headers: {
      origin,
      authorization: `Bearer ${submitted.uploads[0].token}`,
      "content-type": "image/png",
    },
    body: image,
  });
  const lostPutSignal = faultProxy.dropNextResponse();
  const lostPut = fetch(`${faultProxy.origin}${uploadPath}`, uploadOptions(faultProxy.origin));
  assert.equal((await lostPutSignal).status, 200);
  await assert.rejects(lostPut);

  const replayedUpload = await fetch(`${baseUrl}${uploadPath}`, uploadOptions(baseUrl));
  assert.equal(replayedUpload.status, 200);
  assert.equal((await replayedUpload.json()).replayed, true);
  const delayedPutSignal = faultProxy.delayNextResponse();
  const delayedPut = fetch(`${faultProxy.origin}${uploadPath}`, uploadOptions(faultProxy.origin));
  assert.equal((await delayedPutSignal).status, 200);
  const concurrentPutReplay = await fetch(`${baseUrl}${uploadPath}`, uploadOptions(baseUrl));
  assert.equal(concurrentPutReplay.status, 200);
  assert.equal((await concurrentPutReplay.json()).replayed, true);
  const delayedPutResponse = await delayedPut;
  assert.equal(delayedPutResponse.status, 200);
  assert.equal((await delayedPutResponse.json()).replayed, true);

  runWrangler([
    "d1", "execute", database, "--local", "--config", "wrangler.local.jsonc",
    "--command", `UPDATE reviews SET status = 'approved' WHERE id = '${reviewId}';`,
  ]);
  const published = await fetch(`${baseUrl}/api/reviews`).then((response) => response.json());
  assert.equal(published.reviews.some((review) => review.id === reviewId), true);
  const approvedPhoto = await fetch(`${baseUrl}/api/reviews/${reviewId}/photos/customer`);
  assert.equal(approvedPhoto.status, 200);
  assert.match(approvedPhoto.headers.get("content-type"), /^image\/png/);

  runWrangler([
    "d1", "execute", database, "--local", "--config", "wrangler.local.jsonc",
    "--command", `UPDATE reviews SET status = 'rejected' WHERE id = '${reviewId}';`,
  ]);
  const rejected = await fetch(`${baseUrl}/api/reviews`).then((response) => response.json());
  assert.equal(rejected.reviews.some((review) => review.id === reviewId), false);
  const rejectedPhoto = await fetch(`${baseUrl}/api/reviews/${reviewId}/photos/customer`);
  assert.equal(rejectedPhoto.status, 404);
});
