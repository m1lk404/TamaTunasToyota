import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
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
  throw new Error(`Use Node.js 22.23.5 for staging migrations; found ${process.version}.`);
}
requireStagingConfirmation(process.env, "CONFIRM_STAGING_D1_MIGRATION");
const { databaseId } = readStagingConfig(configPath);
requireStagingDatabaseId(process.env, databaseId);

execFileSync(process.execPath, [
  wranglerEntry,
  "d1",
  "migrations",
  "apply",
  stagingName,
  "--remote",
  "--config",
  configPath,
], { cwd: projectRoot, stdio: "inherit" });
