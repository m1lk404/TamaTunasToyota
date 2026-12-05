import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for project checks; found ${process.version}.`);
}
const scripts = [
  "app.js",
  "about.js",
  "admin.js",
  "reviews.js",
  "spec.js",
  "scripts/dev-local.mjs",
  "scripts/pages-assets.mjs",
  "scripts/staging-config.mjs",
  "scripts/catalog-seed.mjs",
  "scripts/backup-staging.mjs",
  "scripts/deploy-staging.mjs",
  "scripts/migrate-staging.mjs",
  "scripts/seed-staging.mjs",
  "scripts/seed-local.mjs",
  "scripts/qa-r2-staging.mjs",
  "scripts/r2-inventory-worker.mjs",
  "scripts/r2-inventory-staging.mjs",
  "functions/api/catalog/index.js",
  "functions/api/admin/catalog/[resource].js",
  "functions/api/admin/catalog/[resource]/[id].js",
  "functions/_shared/http.js",
  "functions/_shared/review-security.js",
  "functions/_shared/review-photo-recovery.js",
  "functions/_shared/admin-auth.js",
  "functions/api/reviews/config.js",
  "functions/api/reviews/index.js",
  "functions/api/reviews/[id]/photos/[kind].js",
  "functions/api/admin/reviews/index.js",
  "functions/api/admin/reviews/[id].js",
  "functions/api/admin/reviews/[id]/photos/[kind].js",
  "functions/api/admin/reviews/[id]/photos/[kind]/recover.js",
];

for (const script of scripts) {
  execFileSync(process.execPath, ["--check", resolve(root, script)], { stdio: "inherit" });
}

for (const dataFile of ["data/pricelist.json", "data/official-specifications.json"]) {
  JSON.parse(readFileSync(resolve(root, dataFile), "utf8"));
}

const localConfig = JSON.parse(readFileSync(resolve(root, "wrangler.local.jsonc"), "utf8"));
const stagingConfig = JSON.parse(readFileSync(resolve(root, "wrangler.staging.example.jsonc"), "utf8"));
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
if (
  localConfig.name !== "tama-tunas-toyota-local"
  || localConfig.d1_databases?.length !== 1
  || localConfig.d1_databases[0].binding !== "dealertoyotabandungDB"
  || localConfig.d1_databases[0].database_name !== "tama-tunas-toyota-reviews"
  || localConfig.d1_databases[0].database_id !== "00000000000000000000000000000000"
  || localConfig.r2_buckets?.length !== 1
  || localConfig.r2_buckets[0].binding !== "dealertoyotabandungBucket"
  || localConfig.r2_buckets[0].bucket_name !== "tama-tunas-toyota-review-photos"
  || stagingConfig.name !== "tama-tunas-toyota-staging"
  || stagingConfig.d1_databases?.length !== 1
  || stagingConfig.d1_databases[0].binding !== "dealertoyotabandungDB"
  || stagingConfig.d1_databases[0].database_name !== "tama-tunas-toyota-staging"
  || stagingConfig.d1_databases[0].database_id !== "REPLACE_WITH_STAGING_D1_ID"
  || stagingConfig.r2_buckets?.length !== 1
  || stagingConfig.r2_buckets[0].binding !== "dealertoyotabandungBucket"
  || stagingConfig.r2_buckets[0].bucket_name !== "tama-tunas-toyota-review-photos-staging"
  || stagingConfig.vars?.TURNSTILE_MODE !== "staging"
  || "TURNSTILE_SECRET" in (stagingConfig.vars || {})
  || "TURNSTILE_SECRET_KEY" in (stagingConfig.vars || {})
  || packageJson.engines?.node !== "22.23.5"
  || packageJson.scripts?.["db:migrate:remote"]
  || packageJson.scripts?.["deploy:preview"]
) {
  throw new Error("Staging config/scripts must remain isolated and use Node.js 22.23.5.");
}

const { siteConfig } = await import("../data/site.config.js");
for (const car of siteConfig.cars) {
  if (!existsSync(resolve(root, car.image))) throw new Error(`Missing carousel asset: ${car.image}`);
}

const pricelist = JSON.parse(readFileSync(resolve(root, "data/pricelist.json"), "utf8"));
if (pricelist.dealer !== siteConfig.salesInfo.branch) {
  throw new Error("Pricelist dealer identity does not match the configured branch.");
}
if (!pricelist.categories.length || !pricelist.categories.every((category) => category.types.length)) {
  throw new Error("Pricelist has a model without variant rows.");
}

console.log(`Checked ${scripts.length} JavaScript modules, 2 JSON datasets, ${siteConfig.cars.length} carousel assets, and the dealer identity.`);
