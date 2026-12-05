import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  readStagingConfig,
  stagingBucketName,
  stagingName,
  stagingWranglerConfigPath,
} from "./staging-config.mjs";

const execFileAsync = promisify(execFile);
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const stagingOrigin = "https://staging.tama-tunas-toyota-staging.pages.dev";
const qaName = `QA R2 Staging ${Date.now()}`;
const qaVehicle = "Toyota QA R2 Vehicle";
const qaText = "SINTETIK QA R2: live staging photo lifecycle test.";
const configPath = stagingWranglerConfigPath(root);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class MissingR2ObjectError extends Error {}

function failureReason(error) {
  const message = error instanceof Error ? error.message : "";
  if (/^Customer POST status was \d+\.$/.test(message)) return message;
  if (/^Raw photo PUT status was \d+\.$/.test(message)) return message;
  if (/^Pending public-photo endpoint returned HTTP \d+\.$/.test(message)) return message;
  if (/^Admin (?:approval|rejection) failed \(HTTP \d+\)\.$/.test(message)) return message;
  if (/^Rejected public-photo endpoint returned HTTP \d+\.$/.test(message)) return message;
  if (/ERR_NAME_NOT_RESOLVED/i.test(message)) return "network_name_resolution_failure";
  if (/ERR_BLOCKED_BY_CSP|Content Security Policy/i.test(message)) return "csp_blocked";
  if (/Timeout \d+ms exceeded|timed out/i.test(message)) return "timeout";
  return "operation_failed";
}

function observeTurnstileNetwork(page, evidence) {
  page.on("requestfailed", (request) => {
    let hostname;
    try {
      hostname = new URL(request.url()).hostname.toLowerCase();
    } catch {
      return;
    }
    if (hostname !== "challenges.cloudflare.com" && !hostname.endsWith(".challenges.cloudflare.com")) return;
    const errorText = request.failure()?.errorText || "";
    const knownCodes = [
      "ERR_NAME_NOT_RESOLVED",
      "ERR_BLOCKED_BY_CSP",
      "ERR_CONNECTION_TIMED_OUT",
      "ERR_CONNECTION_RESET",
      "ERR_CERT_AUTHORITY_INVALID",
      "ERR_ABORTED",
    ];
    const code = knownCodes.find((value) => errorText.includes(value)) || "NETWORK_FAILURE";
    evidence.add(`${hostname}:${code}`);
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/content security policy|CSP/i.test(text) && /challenges\.cloudflare\.com/i.test(text)) {
      evidence.add("CSP_CHALLENGE_RESOURCE_BLOCKED");
    }
  });
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, crc]);
}

async function makeValidPng(path) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(64, 0);
  ihdr.writeUInt32BE(64, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((64 * 3 + 1) * 64);
  const { deflateSync } = await import("node:zlib");
  const png = Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  await writeFile(path, png, { flag: "wx" });
  return png;
}

function sqlString(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function objectKeyFromUploadToken(upload, reviewId) {
  const parts = typeof upload?.token === "string" ? upload.token.split(".") : [];
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Staging returned an invalid customer-photo upload authorization.");
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    throw new Error("Staging returned an invalid customer-photo upload authorization.");
  }
  const extension = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  }[payload?.contentType];
  if (payload?.reviewId !== reviewId
    || payload.kind !== "customer"
    || !uuidPattern.test(payload.photoId || "")
    || !extension) {
    throw new Error("Staging returned an unexpected customer-photo upload authorization.");
  }
  return `reviews/${reviewId}/${payload.photoId}.${extension}`;
}

function jsonPayload(output) {
  const start = [output.indexOf("{"), output.indexOf("[")]
    .filter((index) => index >= 0)
    .sort((left, right) => left - right)[0];
  if (start === undefined) throw new Error("Could not parse staging D1 JSON output.");
  try {
    return JSON.parse(output.slice(start));
  } catch {
    throw new Error("Could not parse staging D1 JSON output.");
  }
}

function findRow(value, predicate) {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item && typeof item === "object" && predicate(item)) return item;
    }
    for (const item of value) {
      const found = findRow(item, predicate);
      if (found) return found;
    }
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      const found = findRow(item, predicate);
      if (found) return found;
    }
  }
  return undefined;
}

async function runWrangler(args) {
  try {
    return await execFileAsync(process.execPath, [
      join(root, "node_modules", "wrangler", "bin", "wrangler.js"),
      ...args,
    ], { cwd: root, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
  } catch (error) {
    const output = `${error?.stdout || ""}\n${error?.stderr || ""}\n${error?.message || ""}`;
    const failure = new Error("A staging-only Wrangler operation failed.");
    failure.objectNotFound = /(?:NoSuchKey|ObjectNotFound|not found|does not exist|could not find|unknown object|\b404\b)/i.test(output);
    throw failure;
  }
}

async function queryD1(command) {
  const { stdout } = await runWrangler([
    "d1", "execute", stagingName,
    "--remote", "--config", configPath, "--json",
    "--command", command,
  ]);
  return jsonPayload(stdout);
}

async function getReviewId() {
  const result = await queryD1(
    `SELECT id,status FROM reviews WHERE customer_name=${sqlString(qaName)} AND testimonial=${sqlString(qaText)} ORDER BY created_at DESC LIMIT 2;`,
  );
  const row = findRow(result, (item) => typeof item.id === "string" && typeof item.status === "string");
  if (!row) return undefined;
  if (!uuidPattern.test(row.id)) throw new Error("Staging D1 returned an invalid QA review identifier.");
  return row.id;
}

async function getPhotoMetadata(reviewId) {
  const result = await queryD1(
    `SELECT id,kind,status,object_key,content_type,byte_size,width,height FROM review_photos WHERE review_id=${sqlString(reviewId)} AND kind='customer';`,
  );
  const row = findRow(result, (item) => item.kind === "customer" && typeof item.status === "string");
  if (!row || row.status !== "stored" || typeof row.id !== "string" || !uuidPattern.test(row.id)) {
    throw new Error("Staging D1 has no stored customer-photo metadata.");
  }
  const expectedKey = `reviews/${reviewId}/${row.id}.png`;
  if (row.object_key !== expectedKey
    || row.content_type !== "image/png"
    || !Number.isInteger(row.byte_size)
    || row.width !== 64
    || row.height !== 64) {
    throw new Error("Staging D1 photo metadata does not match the QA PNG.");
  }
  return { ...row, objectKey: expectedKey };
}

async function getR2Object(objectKey, destination) {
  try {
    await runWrangler([
      "r2", "object", "get", `${stagingBucketName}/${objectKey}`,
      "--remote", "--config", configPath, "--file", destination,
    ]);
    return true;
  } catch (error) {
    if (error.objectNotFound) throw new MissingR2ObjectError("Staging R2 object was not found.");
    throw error;
  }
}

async function objectExists(objectKey, destination) {
  try {
    await getR2Object(objectKey, destination);
    return true;
  } catch (error) {
    if (error instanceof MissingR2ObjectError) return false;
    throw error;
  }
}

async function deleteR2Object(objectKey) {
  await runWrangler([
    "r2", "object", "delete", `${stagingBucketName}/${objectKey}`,
    "--remote", "--config", configPath,
  ]);
}

async function adminRequest(page, url, method = "GET", body) {
  return page.evaluate(async ({ url, method, body }) => {
    const response = await fetch(url, {
      method,
      headers: {
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
    let payload;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    return { status: response.status, ok: response.ok, payload };
  }, { url, method, body });
}

async function getImageProof(page, path) {
  return page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      byteSize: bytes.byteLength,
      sha256: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
      r2Metadata: {
        httpContentType: response.headers.get("x-r2-http-content-type"),
        cacheControl: response.headers.get("x-r2-http-cache-control"),
        reviewId: response.headers.get("x-r2-custom-review-id"),
        kind: response.headers.get("x-r2-custom-kind"),
      },
    };
  }, path);
}

async function findCleanupObjectKey(reviewId) {
  const result = await queryD1(
    `SELECT id,object_key,content_type FROM review_photos WHERE review_id=${sqlString(reviewId)} AND kind='customer';`,
  );
  const row = findRow(result, (item) => typeof item.id === "string" && typeof item.content_type === "string");
  if (!row) return undefined;
  const extension = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  }[row.content_type];
  if (!uuidPattern.test(row.id) || !extension) {
    throw new Error("Staging D1 has an unexpected QA object key; cleanup stopped.");
  }
  const expectedKey = `reviews/${reviewId}/${row.id}.${extension}`;
  if (row.object_key && row.object_key !== expectedKey) {
    throw new Error("Staging D1 has an unexpected QA object key; cleanup stopped.");
  }
  return { objectKey: expectedKey, recorded: Boolean(row.object_key) };
}

async function removeExactQaReview(page, reviewId, objectKey, tempDir) {
  const recordedTarget = await findCleanupObjectKey(reviewId);
  if (objectKey && recordedTarget && objectKey !== recordedTarget.objectKey) {
    throw new Error("The QA upload key does not match staging D1 metadata; cleanup stopped.");
  }
  const cleanupTarget = recordedTarget || (objectKey ? { objectKey, recorded: false } : undefined);
  const cleanupKey = cleanupTarget?.objectKey;
  if (cleanupKey && !cleanupTarget.recorded) {
    const cleanupPath = join(tempDir, "cleanup-unrecorded-object.png");
    if (await objectExists(cleanupKey, cleanupPath)) {
      await deleteR2Object(cleanupKey);
      if (await objectExists(cleanupKey, cleanupPath)) {
        await rm(cleanupPath, { force: true });
        throw new Error("The unrecorded QA object remains in staging R2 after cleanup.");
      }
    }
    await rm(cleanupPath, { force: true });
  }
  let removedByAdmin = false;
  try {
    const response = await adminRequest(page, `/api/admin/reviews/${encodeURIComponent(reviewId)}`, "DELETE");
    removedByAdmin = response.ok;
  } catch {
    removedByAdmin = false;
  }

  if (!removedByAdmin) {
    if (cleanupKey) {
      const cleanupPath = join(tempDir, "cleanup-object.png");
      if (await objectExists(cleanupKey, cleanupPath)) await deleteR2Object(cleanupKey);
      await rm(cleanupPath, { force: true });
    }
    await queryD1(
      `DELETE FROM review_audit_log WHERE review_id=${sqlString(reviewId)}; DELETE FROM reviews WHERE id=${sqlString(reviewId)} AND customer_name=${sqlString(qaName)} AND testimonial=${sqlString(qaText)};`,
    );
  }

  await queryD1(`DELETE FROM review_audit_log WHERE review_id=${sqlString(reviewId)};`);
  const remaining = await queryD1(
    `SELECT
      (SELECT COUNT(*) FROM reviews WHERE id=${sqlString(reviewId)} AND customer_name=${sqlString(qaName)} AND testimonial=${sqlString(qaText)}) AS reviews,
      (SELECT COUNT(*) FROM review_photos WHERE review_id=${sqlString(reviewId)}) AS photos,
      (SELECT COUNT(*) FROM review_audit_log WHERE review_id=${sqlString(reviewId)}) AS audit_rows;`,
  );
  const counts = findRow(remaining, (item) => Object.hasOwn(item, "reviews")
    && Object.hasOwn(item, "photos")
    && Object.hasOwn(item, "audit_rows"));
  if (!counts || Number(counts.reviews) !== 0 || Number(counts.photos) !== 0 || Number(counts.audit_rows) !== 0) {
    throw new Error("Staging D1 QA cleanup could not be confirmed.");
  }

  if (cleanupKey) {
    const probe = join(tempDir, "verify-absent.png");
    if (await objectExists(cleanupKey, probe)) {
      await rm(probe, { force: true });
      throw new Error("The QA object remains in staging R2 after cleanup.");
    }
    await rm(probe, { force: true });
  }
}

async function waitForStagingOrigin(page) {
  if (!page.url().startsWith(stagingOrigin)) {
    console.log("AUTH_REQUIRED: complete Cloudflare Access login directly in the opened browser.");
  }
  await page.waitForFunction(
    (origin) => location.origin === origin,
    stagingOrigin,
    { timeout: 600_000 },
  );
}

async function fillCustomerReviewForm(page, pngPath) {
  await page.locator("#review-form-panel").evaluate((element) => {
    if (!element.open) element.open = true;
  });
  await page.locator("#review-form-panel").waitFor({ state: "visible" });
  await page.waitForFunction(() => window.turnstile && document.querySelector("#turnstile-slot"), null, { timeout: 60_000 });
  await page.locator('input[name="customerName"]').fill(qaName);
  await page.locator('input[name="vehicle"]').fill(qaVehicle);
  await page.locator('select[name="rating"]').selectOption("5");
  await page.locator('textarea[name="testimonial"]').fill(qaText);
  await page.locator('input[name="customerPhoto"]').setInputFiles(pngPath);
  await page.locator('input[name="consent"]').check();
}

async function waitForTurnstile(page) {
  const result = await page.waitForFunction(
    () => {
      const submit = document.querySelector("#review-submit");
      if (submit && !submit.disabled) return "ready";
      const status = document.querySelector("#review-form-status")?.textContent || "";
      if (/Verifikasi (?:kedaluwarsa|keamanan (?:mengalami gangguan|memerlukan waktu terlalu lama|tidak dapat dimuat))/.test(status)) {
        return "error";
      }
      return false;
    },
    null,
    { timeout: 600_000 },
  );
  try {
    return await result.jsonValue();
  } finally {
    await result.dispose();
  }
}

async function main() {
  if (new URL(stagingOrigin).hostname !== "staging.tama-tunas-toyota-staging.pages.dev") {
    throw new Error("The configured browser origin is not the staging Preview alias.");
  }
  readStagingConfig(configPath);

  const tempDir = await mkdtemp(join(tmpdir(), "tama-r2-qa-"));
  const pngPath = join(tempDir, "qa-r2-64x64.png");
  const objectPath = join(tempDir, "r2-object.png");
  const png = await makeValidPng(pngPath);
  const expectedHash = createHash("sha256").update(png).digest("hex");
  if (png.length > 5 * 1024 * 1024) throw new Error("QA PNG exceeds the application upload limit.");

  let browser;
  let context;
  let page;
  let reviewId;
  let submissionAttempted = false;
  let objectKey;
  let stage = "browser launch";
  let failure;
  let failureStage;
  const turnstileNetworkEvidence = new Set();
  let cleanupPassed = false;

  try {
    browser = await chromium.launch({ channel: "msedge", headless: false });
    context = await browser.newContext({ acceptDownloads: false });
    page = await context.newPage();
    page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
    observeTurnstileNetwork(page, turnstileNetworkEvidence);

    stage = "Cloudflare Access / staging page";
    await page.goto(`${stagingOrigin}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await waitForStagingOrigin(page);

    stage = "Turnstile and customer form";
    await fillCustomerReviewForm(page, pngPath);

    console.log("TURNSTILE_REQUIRED: complete the challenge directly in the opened browser if prompted.");
    let turnstileState = await waitForTurnstile(page);
    if (turnstileState === "error") {
      console.log("TURNSTILE_RETRY: reloading the form once after the challenge error; solve the fresh challenge in the browser.");
      await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
      await waitForStagingOrigin(page);
      await fillCustomerReviewForm(page, pngPath);
      console.log("TURNSTILE_REQUIRED: complete the refreshed challenge directly in the opened browser.");
      turnstileState = await waitForTurnstile(page);
    }
    if (turnstileState !== "ready") throw new Error("Turnstile did not enable the submission form.");

    stage = "synthetic PNG parser validation";
    const pngBase64 = png.toString("base64");
    const decodedPng = await page.evaluate(async (base64) => {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const dimensions = { width: image.width, height: image.height };
      image.close();
      return dimensions;
    }, pngBase64);
    if (decodedPng.width !== 64 || decodedPng.height !== 64) {
      throw new Error("Browser image parser did not decode the synthetic PNG as 64x64.");
    }

    stage = "customer review submission and raw PNG PUT";
    const postResponsePromise = page.waitForResponse(
      (response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reviews",
      { timeout: 120_000 },
    );
    const putResponsePromise = page.waitForResponse(
      (response) => response.request().method() === "PUT" && /\/api\/reviews\/[0-9a-f-]{36}\/photos\/customer$/i.test(new URL(response.url()).pathname),
      { timeout: 120_000 },
    ).catch(() => null);
    submissionAttempted = true;
    await page.locator("#review-submit").click();
    const postResponse = await postResponsePromise;
    if (postResponse.status() !== 201) throw new Error(`Customer POST status was ${postResponse.status()}.`);
    const submission = await postResponse.json();
    if (!uuidPattern.test(submission?.reviewId || "")
      || submission.status !== "pending"
      || !Array.isArray(submission.uploads)) {
      throw new Error("Staging returned an invalid pending-review response.");
    }
    reviewId = submission.reviewId;
    const customerUpload = submission.uploads.find((upload) => upload?.kind === "customer");
    if (!customerUpload) throw new Error("Staging returned no customer-photo upload authorization.");
    objectKey = objectKeyFromUploadToken(customerUpload, reviewId);
    const putResponse = await putResponsePromise;
    if (!putResponse) throw new Error("Raw photo PUT did not complete.");
    if (putResponse.status() !== 200) throw new Error(`Raw photo PUT status was ${putResponse.status()}.`);
    const putPath = new URL(putResponse.url()).pathname;
    reviewId = putPath.match(/\/api\/reviews\/([0-9a-f-]{36})\/photos\/customer$/i)?.[1];
    if (!reviewId || !uuidPattern.test(reviewId)) reviewId = await getReviewId();

    stage = "D1 and R2 object verification";
    const reviewResult = await queryD1(
      `SELECT id,status FROM reviews WHERE id=${sqlString(reviewId)} AND customer_name=${sqlString(qaName)} AND testimonial=${sqlString(qaText)};`,
    );
    const reviewRow = findRow(reviewResult, (item) => item.id === reviewId && typeof item.status === "string");
    if (!reviewRow || reviewRow.status !== "pending") throw new Error("Staging D1 review is not pending.");
    const photo = await getPhotoMetadata(reviewId);
    objectKey = photo.objectKey;
    await getR2Object(objectKey, objectPath);
    const savedObject = await readFile(objectPath);
    if (savedObject.length !== png.length
      || createHash("sha256").update(savedObject).digest("hex") !== expectedHash) {
      throw new Error("Staging R2 object bytes do not match the valid 64x64 PNG.");
    }
    const fileStat = await stat(objectPath);
    if (fileStat.size !== photo.byte_size) throw new Error("R2 object size does not match staging D1 metadata.");

    stage = "pending-photo privacy";
    const pendingPublic = await getImageProof(page, `/api/reviews/${reviewId}/photos/customer`);
    if (pendingPublic.status !== 404) throw new Error(`Pending public-photo endpoint returned HTTP ${pendingPublic.status}.`);

    stage = "admin queue and pending photo access";
    const queue = await adminRequest(page, "/api/admin/reviews?status=pending&limit=50");
    if (!queue.ok || !queue.payload?.reviews?.some((review) => review.id === reviewId
      && review.status === "pending"
      && review.photos?.some((photoItem) => photoItem.kind === "customer"
        && photoItem.status === "stored"
        && photoItem.contentType === "image/png"
        && photoItem.byteSize === png.length
        && photoItem.width === 64
        && photoItem.height === 64))) {
      throw new Error(`Admin queue did not expose the pending QA photo (HTTP ${queue.status}).`);
    }
    const adminPhoto = await getImageProof(page, `/api/admin/reviews/${reviewId}/photos/customer`);
    if (adminPhoto.status !== 200 || adminPhoto.contentType !== "image/png"
      || adminPhoto.byteSize !== png.length || adminPhoto.sha256 !== expectedHash
      || adminPhoto.r2Metadata.httpContentType !== "image/png"
      || adminPhoto.r2Metadata.cacheControl !== "private, no-store"
      || adminPhoto.r2Metadata.reviewId !== reviewId
      || adminPhoto.r2Metadata.kind !== "customer") {
      throw new Error("Admin photo read did not return the expected R2 bytes and metadata.");
    }

    stage = "admin approval and approved public photo";
    const approve = await adminRequest(page, `/api/admin/reviews/${reviewId}`, "PATCH", { status: "approved" });
    if (!approve.ok || approve.payload?.status !== "approved") throw new Error(`Admin approval failed (HTTP ${approve.status}).`);
    const approvedPublic = await getImageProof(page, `/api/reviews/${reviewId}/photos/customer`);
    if (approvedPublic.status !== 200 || approvedPublic.contentType !== "image/png"
      || approvedPublic.byteSize !== png.length || approvedPublic.sha256 !== expectedHash) {
      throw new Error("The approved public photo did not match the uploaded PNG.");
    }

    stage = "admin rejection and public removal";
    const reject = await adminRequest(page, `/api/admin/reviews/${reviewId}`, "PATCH", { status: "rejected" });
    if (!reject.ok || reject.payload?.status !== "rejected") throw new Error(`Admin rejection failed (HTTP ${reject.status}).`);
    const rejectedPublic = await getImageProof(page, `/api/reviews/${reviewId}/photos/customer`);
    if (rejectedPublic.status !== 404) throw new Error(`Rejected public-photo endpoint returned HTTP ${rejectedPublic.status}.`);
  } catch (error) {
    failure = failureReason(error);
    failureStage = stage;
  } finally {
    let reviewLookupSucceeded = false;
    if (!reviewId) {
      try {
        reviewId = await getReviewId();
        reviewLookupSucceeded = true;
      } catch {
        reviewLookupSucceeded = false;
      }
    }
    if (reviewId) {
      try {
        await removeExactQaReview(page, reviewId, objectKey, tempDir);
        cleanupPassed = true;
      } catch {
        cleanupPassed = false;
      }
    } else {
      cleanupPassed = !submissionAttempted || reviewLookupSucceeded;
    }
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }

  if (failure) {
    console.error(`R2_QA_FAIL stage="${failureStage || stage}" cleanup=${cleanupPassed ? "PASS" : "NOT_CONFIRMED"} reason="${failure}"`);
    if (turnstileNetworkEvidence.size) {
      console.error(`TURNSTILE_NETWORK_DIAGNOSTIC ${[...turnstileNetworkEvidence].slice(0, 8).join(",")}`);
    }
    process.exitCode = 1;
    return;
  }
  if (!cleanupPassed) {
    console.error("R2_QA_FAIL stage=cleanup cleanup=NOT_CONFIRMED");
    process.exitCode = 1;
    return;
  }
  console.log(`R2_QA_PASS review=${reviewId} object=${objectKey} mime=image/png dimensions=64x64 cleanup=PASS`);
}

main().catch(() => {
  console.error("R2_QA_FAIL staging configuration or initialization failed; no secrets or raw Wrangler output were logged.");
  process.exitCode = 1;
});
