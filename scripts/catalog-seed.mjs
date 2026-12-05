import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { siteConfig } from "../data/site.config.js";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const sqlText = (value) => `'${String(value ?? "").replace(/'/g, "''").replace(/\u0000/g, "")}'`;

export async function buildCatalogSeed() {
  const pricelist = JSON.parse(await readFile(resolve(projectRoot, "data/pricelist.json"), "utf8"));
  const statements = [];
  const now = new Date().toISOString();

  for (const [index, car] of siteConfig.cars.entries()) {
    statements.push(`INSERT OR REPLACE INTO catalog_vehicles
(id, model, name, unit_name, tag, image, source_url, hotspots_json, display_order, active, created_at, updated_at)
VALUES (${sqlText(car.id)}, ${sqlText(car.model)}, ${sqlText(car.name)}, ${sqlText(car.unitName || car.name)}, ${sqlText(car.tag)}, ${sqlText(car.image)}, ${sqlText(car.sourceUrl)}, ${sqlText(JSON.stringify(car.hotspots || []))}, ${index}, 1, ${sqlText(now)}, ${sqlText(now)});`);
  }

  for (const category of pricelist.categories) {
    statements.push(`INSERT OR REPLACE INTO catalog_pricelists
(id, model, features_json, types_json, updated_at, active)
VALUES (${sqlText(`pricelist-${category.model}`)}, ${sqlText(category.model)}, ${sqlText(JSON.stringify(category.features || []))}, ${sqlText(JSON.stringify(category.types || []))}, ${sqlText(pricelist.updatedAt)}, 1);`);
  }

  statements.push(`INSERT OR REPLACE INTO catalog_settings (key, value_json, updated_at, updated_by)
VALUES ('sales', ${sqlText(JSON.stringify(siteConfig.salesInfo))}, ${sqlText(now)}, 'seed-script'),
       ('site_meta', ${sqlText(JSON.stringify(siteConfig.siteMeta))}, ${sqlText(now)}, 'seed-script');`);

  return {
    command: statements.join("\n"),
    vehicleCount: siteConfig.cars.length,
    pricelistCount: pricelist.categories.length,
  };
}
