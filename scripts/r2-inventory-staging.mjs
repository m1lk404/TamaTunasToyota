import { randomBytes, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readStagingConfig,
  requireStagingDatabaseId,
  stagingBucketName,
  stagingDatabaseId,
  stagingName,
  stagingWranglerConfigPath,
} from "./staging-config.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const accountId = "c90b77333901f47e10d99c7876a68e3d";
const configPath = stagingWranglerConfigPath(projectRoot);
const wranglerEntry = resolve(projectRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const inventoryWorker = resolve(projectRoot, "scripts", "r2-inventory-worker.mjs");
const inventoryEndpointPath = "/inventory";
const pageLimit = 500;

if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for staging R2 inventory; found ${process.version}.`);
}
if (process.env.CONFIRM_STAGING_R2_INVENTORY !== stagingBucketName) {
  throw new Error(`Set CONFIRM_STAGING_R2_INVENTORY=${stagingBucketName} after verifying the staging bucket.`);
}
const { databaseId } = readStagingConfig(configPath);
requireStagingDatabaseId(process.env, databaseId);
if (databaseId !== stagingDatabaseId) throw new Error("The staging D1 identity changed; refusing inventory.");

function reservePort() {
  return new Promise((resolveListen, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close((error) => error ? reject(error) : resolveListen(port));
    });
  });
}

function runWrangler(args) {
  execFileSync(process.execPath, [wranglerEntry, ...args], {
    cwd: projectRoot,
    stdio: "inherit",
  });
}

function safeFileTimestamp(date) {
  return date.toISOString().replace(/[:.]/g, "-");
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function csvText(records) {
  const columns = [
    "source",
    "classification",
    "objectKey",
    "photoId",
    "reviewId",
    "kind",
    "d1Status",
    "d1ContentType",
    "r2Size",
    "r2Uploaded",
    "r2ContentType",
    "r2CacheControl",
    "r2CustomReviewId",
    "r2CustomPhotoId",
    "r2CustomKind",
    "reason",
  ];
  return [
    columns.join(","),
    ...records.map((record) => columns.map((column) => csvCell(record[column])).join(",")),
  ].join("\r\n");
}

async function waitForServer(child, url) {
  let output = "";
  const capture = (chunk) => {
    output = `${output}${chunk}`.slice(-8000);
  };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);

  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error("Wrangler remote inventory runner exited before becoming ready.");
    }
    try {
      const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok && await response.text() === "ok") return;
    } catch {}
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  void output;
  throw new Error("Wrangler remote inventory runner did not become ready.");
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGTERM");
    }, 5000);
    timer.unref();
    child.once("close", () => {
      clearTimeout(timer);
      resolveExit();
    });
    child.kill("SIGINT");
  });
}

function classifyObjects(objects, photoRows) {
  const rowsByKey = new Map();
  const rowsById = new Map();
  for (const row of photoRows) {
    rowsById.set(row.id, row);
    if (row.object_key) {
      const rows = rowsByKey.get(row.object_key) || [];
      rows.push(row);
      rowsByKey.set(row.object_key, rows);
    }
  }

  const objectKeys = new Set(objects.map((object) => object.key));
  const records = [];
  for (const object of objects) {
    const candidates = rowsByKey.get(object.key) || [];
    const custom = object.customMetadata || {};
    let classification = "UNKNOWN";
    let row;
    let reason = "No D1 photo row or verifiable application metadata identifies this object.";

    if (candidates.length === 1) {
      row = candidates[0];
      const matchingMetadata = custom.reviewId === row.review_id
        && custom.kind === row.kind
        && (!custom.photoId || custom.photoId === row.id)
        && object.httpMetadata.contentType === row.content_type
        && object.httpMetadata.cacheControl === "private, no-store";
      if (row.status === "stored" && matchingMetadata) {
        classification = "MATCH";
        reason = "D1 stored row, object key, and R2 metadata agree.";
      } else {
        classification = "MISMATCH";
        reason = "Object exists but D1 status or R2 metadata does not match.";
      }
    } else if (candidates.length > 1) {
      classification = "MISMATCH";
      reason = "Multiple D1 photo rows claim the same object key.";
    } else {
      const photoByMetadata = custom.photoId ? rowsById.get(custom.photoId) : undefined;
      const keyParts = object.key.match(/^reviews\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(jpg|png|webp)$/i);
      const keyMatchesMetadata = keyParts
        && custom.reviewId === keyParts[1]
        && custom.photoId === keyParts[2]
        && ["customer", "vehicle"].includes(custom.kind);
      if (photoByMetadata) {
        classification = "MISMATCH";
        row = photoByMetadata;
        reason = "R2 object metadata identifies a D1 photo row whose recorded key differs.";
      } else if (keyMatchesMetadata) {
        classification = "ORPHAN";
        reason = "Application-shaped object has matching R2 ownership metadata but no D1 photo row.";
      }
    }

    records.push({
      source: "R2",
      classification,
      objectKey: object.key,
      photoId: row?.id || custom.photoId || "",
      reviewId: row?.review_id || custom.reviewId || "",
      kind: row?.kind || custom.kind || "",
      d1Status: row?.status || "",
      d1ContentType: row?.content_type || "",
      r2Size: object.size,
      r2Uploaded: object.uploaded,
      r2ContentType: object.httpMetadata.contentType,
      r2CacheControl: object.httpMetadata.cacheControl,
      r2CustomReviewId: custom.reviewId || "",
      r2CustomPhotoId: custom.photoId || "",
      r2CustomKind: custom.kind || "",
      reason,
    });
  }

  for (const row of photoRows) {
    if (row.object_key && objectKeys.has(row.object_key)) continue;
    const classification = row.status === "stored"
      ? "MISMATCH"
      : row.status === "awaiting_upload"
        ? "MATCH"
        : "UNKNOWN";
    records.push({
      source: "D1",
      classification,
      objectKey: row.object_key || "",
      photoId: row.id,
      reviewId: row.review_id,
      kind: row.kind,
      d1Status: row.status,
      d1ContentType: row.content_type,
      r2Size: "",
      r2Uploaded: "",
      r2ContentType: "",
      r2CacheControl: "",
      r2CustomReviewId: "",
      r2CustomPhotoId: "",
      r2CustomKind: "",
      reason: classification === "MATCH"
        ? "No R2 object is expected while the D1 photo is awaiting upload."
        : classification === "MISMATCH"
          ? "D1 marks the photo stored but the object key was absent from the complete R2 listing."
          : "D1 photo is uploading but no object was present at the inventory snapshot.",
    });
  }
  return records;
}

const snapshotStartedAt = new Date().toISOString();
const runnerId = randomUUID();
const inventoryToken = randomBytes(32).toString("base64url");
const workerName = `tama-tunas-toyota-staging-r2-audit-${runnerId.slice(0, 8)}`;
const temporaryDirectory = await mkdtemp(resolve(projectRoot, ".wrangler", "staging-r2-inventory-"));
const temporaryConfigPath = resolve(temporaryDirectory, "wrangler.jsonc");
const port = await reservePort();
const localOrigin = `http://127.0.0.1:${port}`;
let child;
let records;
let r2Pages = 0;
let d1Pages = 0;

try {
  const config = {
    name: workerName,
    main: inventoryWorker,
    compatibility_date: "2026-11-20",
    account_id: accountId,
    workers_dev: false,
    vars: {
      INVENTORY_ACCOUNT_ID: accountId,
      INVENTORY_BUCKET_NAME: stagingBucketName,
      INVENTORY_DATABASE_ID: stagingDatabaseId,
      INVENTORY_TOKEN: inventoryToken,
    },
    d1_databases: [{
      binding: "REVIEWS_DB",
      database_name: stagingName,
      database_id: stagingDatabaseId,
    }],
    r2_buckets: [{
      binding: "REVIEW_PHOTOS",
      bucket_name: stagingBucketName,
    }],
  };
  await writeFile(temporaryConfigPath, JSON.stringify(config, null, 2), "utf8");
  child = spawn(process.execPath, [
    wranglerEntry,
    "dev",
    "--config",
    temporaryConfigPath,
    "--remote",
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--inspector-port",
    "0",
    "--log-level",
    "error",
  ], {
    cwd: temporaryDirectory,
    stdio: ["ignore", "pipe", "pipe"],
  });
  await waitForServer(child, localOrigin);

  const requestPage = async (type, cursor) => {
    const url = new URL(inventoryEndpointPath, localOrigin);
    url.searchParams.set("type", type);
    if (cursor) url.searchParams.set(type === "r2" ? "cursor" : "after", cursor);
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${inventoryToken}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Read-only ${type} inventory page failed (${response.status}).`);
    return response.json();
  };

  const r2Objects = [];
  let r2Cursor = null;
  let r2Truncated = true;
  while (r2Truncated) {
    const page = await requestPage("r2", r2Cursor);
    if (page.accountId !== accountId || page.bucketName !== stagingBucketName) {
      throw new Error("The live R2 inventory binding does not match the confirmed staging account and bucket.");
    }
    if (!Array.isArray(page.objects) || typeof page.truncated !== "boolean") {
      throw new Error("The R2 inventory page has an invalid shape.");
    }
    r2Objects.push(...page.objects);
    r2Pages += 1;
    if (!page.truncated) {
      r2Truncated = false;
    } else {
      if (!page.cursor || page.cursor === r2Cursor) throw new Error("R2 pagination returned a missing or repeated cursor.");
      r2Cursor = page.cursor;
    }
    if (r2Pages > 100_000) throw new Error("R2 pagination exceeded the safety bound.");
  }

  const photoRows = [];
  let lastPhotoId = "";
  while (true) {
    const page = await requestPage("d1", lastPhotoId);
    if (page.accountId !== accountId || page.databaseId !== stagingDatabaseId) {
      throw new Error("The live D1 inventory binding does not match the confirmed staging account and database.");
    }
    if (!Array.isArray(page.rows)) throw new Error("The D1 inventory page has an invalid shape.");
    photoRows.push(...page.rows);
    d1Pages += 1;
    if (page.rows.length < pageLimit) break;
    const nextPhotoId = page.rows[page.rows.length - 1]?.id;
    if (!nextPhotoId || nextPhotoId <= lastPhotoId) throw new Error("D1 pagination did not advance.");
    lastPhotoId = nextPhotoId;
    if (d1Pages > 100_000) throw new Error("D1 pagination exceeded the safety bound.");
  }

  records = classifyObjects(r2Objects, photoRows);
  const totals = Object.fromEntries(["MATCH", "ORPHAN", "MISMATCH", "UNKNOWN"]
    .map((classification) => [classification, records.filter((record) => record.classification === classification).length]));
  const snapshotFinishedAt = new Date().toISOString();
  const report = {
    snapshotStartedAt,
    snapshotFinishedAt,
    consistency: "Non-atomic read-only snapshot; R2 and D1 were fully paginated sequentially.",
    target: {
      accountId,
      pagesProject: stagingName,
      pagesBranch: "staging",
      d1DatabaseId: stagingDatabaseId,
      r2Bucket: stagingBucketName,
      workerName,
    },
    complete: true,
    r2Pages,
    d1Pages,
    r2ObjectCount: r2Objects.length,
    d1PhotoRowCount: photoRows.length,
    totals,
    records,
  };
  const filenameBase = `STAGING_R2_INVENTORY_${safeFileTimestamp(new Date())}`;
  const jsonPath = resolve(projectRoot, `${filenameBase}.json`);
  const csvPath = resolve(projectRoot, `${filenameBase}.csv`);
  await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  await writeFile(csvPath, `${csvText(records)}\r\n`, { flag: "wx" });
  console.log(`Complete staging R2 inventory: ${r2Objects.length} objects over ${r2Pages} page(s); ${photoRows.length} D1 photo row(s) over ${d1Pages} page(s).`);
  console.log(`Classification totals: MATCH=${totals.MATCH}, ORPHAN=${totals.ORPHAN}, MISMATCH=${totals.MISMATCH}, UNKNOWN=${totals.UNKNOWN}.`);
  console.log(`Reports written to ${jsonPath} and ${csvPath}.`);
} finally {
  await stopChild(child);
  await rm(temporaryDirectory, { recursive: true, force: true });
}
