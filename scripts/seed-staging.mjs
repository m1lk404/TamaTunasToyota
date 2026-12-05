import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalogSeed } from "./catalog-seed.mjs";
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
  throw new Error(`Use Node.js 22.23.5 for staging seeding; found ${process.version}.`);
}
requireStagingConfirmation(process.env, "CONFIRM_STAGING_CATALOG_SEED");
const { databaseId } = readStagingConfig(configPath);
requireStagingDatabaseId(process.env, databaseId);
const seed = await buildCatalogSeed();

execFileSync(process.execPath, [
  wranglerEntry,
  "d1",
  "execute",
  stagingName,
  "--remote",
  "--config",
  configPath,
  "--command",
  seed.command,
], { cwd: projectRoot, stdio: "inherit" });
console.log(`Seeded ${seed.vehicleCount} staging vehicles and ${seed.pricelistCount} pricelist categories.`);
