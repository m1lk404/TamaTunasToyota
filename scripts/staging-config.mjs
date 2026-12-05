import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const stagingName = "tama-tunas-toyota-staging";
export const stagingBucketName = "tama-tunas-toyota-review-photos-staging";
export const stagingDatabaseId = "84fb019b-3827-4386-b8e9-f26e8e5e5125";

export function normalizeD1Id(value) {
  return String(value || "").trim().toLowerCase();
}

export function isValidD1Id(value) {
  const id = normalizeD1Id(value);
  return /^[0-9a-f]{32}$/.test(id)
    || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
}

export function isAllZeroD1Id(value) {
  return isValidD1Id(value) && normalizeD1Id(value).replace(/-/g, "") === "0".repeat(32);
}

export function readStagingConfig(configPath) {
  if (!existsSync(configPath)) {
    throw new Error("Create the ignored wrangler.staging.jsonc from wrangler.staging.example.jsonc and set the staging D1 ID first.");
  }
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const d1 = config.d1_databases;
  const r2 = config.r2_buckets;
  if (
    config.name !== stagingName
    || !Array.isArray(d1)
    || d1.length !== 1
    || d1[0].binding !== "dealertoyotabandungDB"
    || d1[0].database_name !== stagingName
    || !isValidD1Id(d1[0].database_id)
    || normalizeD1Id(d1[0].database_id) !== stagingDatabaseId
    || isAllZeroD1Id(d1[0].database_id)
    || !Array.isArray(r2)
    || r2.length !== 1
    || r2[0].binding !== "dealertoyotabandungBucket"
    || r2[0].bucket_name !== stagingBucketName
    || config.vars?.TURNSTILE_MODE !== "staging"
  ) {
    throw new Error("The Wrangler config is not an isolated staging config; remote operation was refused.");
  }
  return { config, databaseId: d1[0].database_id };
}

export function requireStagingConfirmation(env, variableName) {
  if (env[variableName] !== stagingName) {
    throw new Error(`Set ${variableName}=${stagingName} only after verifying the staging target.`);
  }
}

export function requireStagingDatabaseId(env, databaseId) {
  const expected = normalizeD1Id(databaseId).replace(/-/g, "");
  const provided = normalizeD1Id(env.STAGING_D1_ID).replace(/-/g, "");
  if (!provided || provided !== expected) {
    throw new Error("Set STAGING_D1_ID to the exact D1 ID verified in the staging Cloudflare dashboard.");
  }
}

export function stagingWranglerConfigPath(projectRoot) {
  return resolve(projectRoot, "wrangler.staging.jsonc");
}
