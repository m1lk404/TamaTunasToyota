import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalogSeed } from "./catalog-seed.mjs";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const wrangler = resolve(root, "node_modules", "wrangler", "bin", "wrangler.js");

if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for local seeding; found ${process.version}.`);
}

const seed = await buildCatalogSeed();

execFileSync(process.execPath, [
  wrangler,
  "d1",
  "execute",
  "tama-tunas-toyota-reviews",
  "--local",
  "--config",
  "wrangler.local.jsonc",
  "--command",
  seed.command,
], { cwd: root, stdio: "inherit" });
console.log(`Seeded ${seed.vehicleCount} vehicles and ${seed.pricelistCount} pricelist categories locally.`);
