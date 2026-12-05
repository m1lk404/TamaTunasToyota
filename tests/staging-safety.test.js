import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalogSeed } from "../scripts/catalog-seed.mjs";
import { stagePagesAssets } from "../scripts/pages-assets.mjs";
import { redactUrls } from "../scripts/redact-urls.mjs";
import {
  readStagingConfig,
  requireStagingConfirmation,
  requireStagingDatabaseId,
  stagingDatabaseId,
  stagingName,
} from "../scripts/staging-config.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

test("staging template, production-target, and confirmation guards fail closed", async () => {
  assert.throws(
    () => readStagingConfig(resolve(projectRoot, "wrangler.staging.example.jsonc")),
    /not an isolated staging config/,
  );
  const scratch = await mkdtemp(join(tmpdir(), "tama-staging-config-"));
  try {
    const config = JSON.parse(await readFile(resolve(projectRoot, "wrangler.staging.example.jsonc"), "utf8"));
    config.d1_databases[0].database_id = stagingDatabaseId;
    config.d1_databases[0].database_name = stagingName;
    const configPath = join(scratch, "wrangler.staging.jsonc");
    await writeFile(configPath, JSON.stringify(config));
    assert.equal(readStagingConfig(configPath).databaseId, stagingDatabaseId);

    config.d1_databases[0].database_id = "a".repeat(32);
    await writeFile(configPath, JSON.stringify(config));
    assert.throws(() => readStagingConfig(configPath), /not an isolated staging config/);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  assert.throws(
    () => requireStagingConfirmation({}, "CONFIRM_STAGING_D1_MIGRATION"),
    new RegExp(stagingName),
  );
  assert.throws(
    () => requireStagingDatabaseId({ STAGING_D1_ID: "production-id" }, "staging-id"),
    /exact D1 ID/,
  );
});

test("staging catalog seed is repeatable and contains only catalog rows", async () => {
  const seed = await buildCatalogSeed();
  assert.equal(seed.vehicleCount, 11);
  assert.equal(seed.pricelistCount, 26);
  assert.match(seed.command, /INSERT OR REPLACE INTO catalog_vehicles/);
  assert.match(seed.command, /INSERT OR REPLACE INTO catalog_pricelists/);
  assert.match(seed.command, /INSERT OR REPLACE INTO catalog_settings/);
  assert.doesNotMatch(seed.command, /INSERT\s+INTO\s+reviews/i);
});

test("staging backup redacts URLs from both Wrangler output streams", async () => {
  const source = await readFile(resolve(projectRoot, "scripts", "backup-staging.mjs"), "utf8");
  const sanitizerSource = await readFile(resolve(projectRoot, "scripts", "redact-urls.mjs"), "utf8");
  assert.match(source, /redactUrls/);
  assert.ok(sanitizerSource.includes(String.raw`replace(/https?:\/\/\S+/gi, "[redacted URL]")`));
  assert.match(source, /process\.stdout\.write\(redactUrls\(result\.stdout\)\)/);
  assert.match(source, /process\.stderr\.write\(redactUrls\(result\.stderr\)\)/);
  assert.match(sanitizerSource, /redacted URL/);
  assert.equal(
    redactUrls("https://host.test/a?X-Amz-Signature=first https://host.test/b?Signature=second\nhttps://host.test/c?sig=third"),
    "[redacted URL] [redacted URL]\n[redacted URL]",
  );
});

test("review Turnstile state clears stale status and handles timeout", async () => {
  const source = await readFile(resolve(projectRoot, "reviews.js"), "utf8");
  assert.match(source, /else if \(enabled\) setFormStatus\(""\)/);
  for (const callback of ["expired-callback", "timeout-callback", "error-callback"]) {
    const body = source.match(new RegExp(`"${callback}":\\s*\\(\\)\\s*=>\\s*\\{([^}]*)\\}`))?.[1] || "";
    assert.match(body, /turnstileToken = ""/);
    assert.match(body, /setSubmissionEnabled\(false,/);
    assert.match(body, /showTurnstileRetryButton\(\)/);
  }
  assert.match(source, /turnstileScriptTimeoutMs = 30_000/);
  assert.match(source, /finish\(new Error\("Verifikasi keamanan terlalu lama dimuat\."\)\)/);
  assert.match(source, /script\.remove\(\)/);
  assert.match(source, /id = "review-turnstile-retry"/);
  assert.match(source, /turnstileRetryButton\.addEventListener\("click", async \(\) =>/);
  assert.match(source, /window\.turnstile\.reset\(turnstileWidget\)/);
  assert.match(source, /await loadTurnstile\(turnstileSiteKey\)/);
  assert.match(source, /removeTurnstileRetryButton\(\);\s*setTurnstileAvailability\(turnstileAvailableMessage\);\s*setSubmissionEnabled\(true\)/);
  assert.match(source, /reviewAvailability\.classList\.toggle\("is-error", isError\)/);
  assert.doesNotMatch(source, /Muat ulang halaman/);
  assert.doesNotMatch(source, /location\.reload|window\.location\.reload/);
  assert.match(source, /turnstileWidget = window\.turnstile\.render/);
});

test("review retries reuse one submission key and retry photos without reposting", async () => {
  const source = await readFile(resolve(projectRoot, "reviews.js"), "utf8");
  const apiSource = await readFile(resolve(projectRoot, "functions", "api", "reviews", "index.js"), "utf8");
  const migration = await readFile(resolve(projectRoot, "migrations", "0004_review_submission_idempotency.sql"), "utf8");
  assert.match(source, /"idempotency-key": getSubmissionKey\(\)/);
  assert.match(source, /if \(submissionKey\) return submissionKey/);
  assert.match(source, /sessionStorage\.setItem\(submissionKeyStorage, submissionKey\)/);
  assert.match(source, /if \(pendingPhotoUploads\) \{[\s\S]*?await uploadPendingPhotos\(\);[\s\S]*?return;[\s\S]*?fetch\("\/api\/reviews"/);
  assert.match(source, /reviewForm\.reset\(\);[\s\S]*?pendingPhotoUploads = undefined;[\s\S]*?clearSubmissionKey\(\)/);
  assert.match(source, /Ulasan sudah diterima dan tidak akan dikirim ulang/);
  assert.match(apiSource, /idempotency-key/);
  assert.match(apiSource, /findIdempotentSubmission/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS reviews_submission_key_unique/);
});

test("local Playwright staging QA script is staging-only and uses setInputFiles", async () => {
  const source = await readFile(resolve(projectRoot, "scripts", "qa-r2-staging.mjs"), "utf8");
  assert.match(source, /staging\.tama-tunas-toyota-staging\.pages\.dev/);
  assert.match(source, /setInputFiles/);
  assert.match(source, /chromium\.launch\(\{\s*channel:\s*"msedge"/);
  assert.match(source, /photos\/\$\{kind\}|photos\/customer/);
  assert.match(source, /x-r2-http-content-type/);
  assert.match(source, /x-r2-http-cache-control/);
  assert.match(source, /x-r2-custom-review-id/);
  assert.match(source, /x-r2-custom-kind/);
  assert.match(source, /readStagingConfig\(configPath\)/);
  assert.match(source, /r2", "object", "get"/);
  assert.match(source, /r2", "object", "delete"/);
  assert.match(source, /SELECT id,object_key,content_type FROM review_photos/);
  assert.match(source, /objectKeyFromUploadToken\(customerUpload, reviewId\)/);
  assert.match(source, /recorded: Boolean\(row\.object_key\)/);
  assert.match(source, /cleanup-unrecorded-object\.png/);
  assert.match(source, /if \(cleanupKey && !cleanupTarget\.recorded\)/);
  assert.match(source, /if \(objectKey && recordedTarget && objectKey !== recordedTarget\.objectKey\)/);
  assert.match(source, /DELETE FROM review_audit_log WHERE review_id=\$\{sqlString\(reviewId\)\}/);
  assert.match(source, /AS audit_rows/);
  assert.match(source, /Number\(counts\.audit_rows\) !== 0/);
  assert.ok(source.indexOf('if (turnstileState !== "ready")') < source.indexOf('stage = "customer review submission and raw PNG PUT"'));
  assert.match(source, /if \(turnstileState === "error"\) \{[\s\S]*?page\.reload/);
  assert.match(source, /TURNSTILE_RETRY/);
  assert.match(source, /memerlukan waktu terlalu lama\|tidak dapat dimuat/);
  assert.match(source, /ERR_NAME_NOT_RESOLVED/);
  assert.match(source, /function failureReason/);
  assert.match(source, /operation_failed/);
  assert.doesNotMatch(source, /console\.error\(`R2_QA_FAIL[^`]*error\.message/);
  assert.match(source, /waitForFunction\([\s\S]*?null,\s*\{\s*timeout:/);
  assert.match(source, /verify-absent\.png/);
  assert.doesNotMatch(source, /dealertoyotabandung\.pages\.dev|pages\.dev\/admin\.html/);
  assert.doesNotMatch(source, /password|cookie|TURNSTILE_SECRET|authorization:\s*`Bearer/);
});

test("staging R2 inventory walks pages read-only and writes reconciliation reports", async () => {
  const inventory = await readFile(resolve(projectRoot, "scripts", "r2-inventory-staging.mjs"), "utf8");
  const worker = await readFile(resolve(projectRoot, "scripts", "r2-inventory-worker.mjs"), "utf8");
  assert.match(inventory, /CONFIRM_STAGING_R2_INVENTORY/);
  assert.match(inventory, /stagingBucketName/);
  assert.match(inventory, /stagingDatabaseId/);
  assert.match(inventory, /while \(r2Truncated\)/);
  assert.match(inventory, /page\.cursor/);
  assert.match(inventory, /classifyObjects/);
  assert.match(inventory, /STAGING_R2_INVENTORY_/);
  assert.match(inventory, /csvText\(records\)/);
  assert.match(worker, /REVIEW_PHOTOS\.list\(options\)/);
  assert.match(worker, /SELECT id, review_id, kind, status, object_key/);
  assert.doesNotMatch(worker, /REVIEW_PHOTOS\.(?:get|put|delete)\s*\(/);
  assert.doesNotMatch(worker, /(?:INSERT|UPDATE|DELETE|REPLACE)\s+INTO?\s+review_photos/i);
});

test("Pages staging asset allowlist excludes repo configuration and private files", async () => {
  const output = await mkdtemp(join(tmpdir(), "tama-pages-assets-"));
  try {
    await stagePagesAssets(projectRoot, output);
    const stagedFiles = await readdir(output);
    assert.ok(stagedFiles.includes("index.html"));
    assert.ok(stagedFiles.includes("admin.html"));
    for (const excluded of ["functions", "wrangler.staging.jsonc", ".dev.vars", "README.md", "migrations"]) {
      assert.equal(stagedFiles.includes(excluded), false);
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test("GitHub Pages deployment workflow is restricted to the staging Preview", async () => {
  const workflow = await readFile(resolve(projectRoot, ".github", "workflows", "staging-preview.yml"), "utf8");
  assert.match(workflow, /branches:\s*\n\s*-\s*staging/);
  assert.match(workflow, /if:\s*github\.ref == 'refs\/heads\/staging'/);
  assert.match(workflow, /CONFIRM_STAGING_DEPLOY:\s*tama-tunas-toyota-staging/);
  assert.match(workflow, /STAGING_D1_ID:\s*84fb019b-3827-4386-b8e9-f26e8e5e5125/);
  assert.match(workflow, /run:\s*npm run deploy:staging/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN:\s*\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}/);
  assert.doesNotMatch(workflow, /workflow_dispatch|refs\/heads\/main|project-name=dealertoyotabandung/);
});
