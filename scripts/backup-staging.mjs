import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { redactUrls } from "./redact-urls.mjs";
import {
  readStagingConfig,
  requireStagingConfirmation,
  requireStagingDatabaseId,
  stagingName,
  stagingWranglerConfigPath,
} from "./staging-config.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const configPath = stagingWranglerConfigPath(projectRoot);
const wranglerEntry = resolve(projectRoot, "node_modules", "wrangler", "bin", "wrangler.js");

if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for staging backups; found ${process.version}.`);
}
requireStagingConfirmation(process.env, "CONFIRM_STAGING_D1_BACKUP");
const { databaseId } = readStagingConfig(configPath);
requireStagingDatabaseId(process.env, databaseId);

const backupDirectory = resolve(projectRoot, ".wrangler", "backups");
const filename = `staging-${new Date().toISOString().replace(/[:.]/g, "-")}.sql`;
const outputPath = resolve(backupDirectory, filename);
await mkdir(backupDirectory, { recursive: true });

const result = spawnSync(process.execPath, [
  wranglerEntry,
  "d1",
  "export",
  stagingName,
  "--remote",
  "--config",
  configPath,
  "--output",
  outputPath,
], { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

if (result.stdout) process.stdout.write(redactUrls(result.stdout));
if (result.stderr) process.stderr.write(redactUrls(result.stderr));
if (result.error || result.status !== 0) {
  throw new Error("Staging D1 backup failed; sanitized Wrangler output is shown above.");
}
console.log(`Staging D1 backup written to ${outputPath}`);
