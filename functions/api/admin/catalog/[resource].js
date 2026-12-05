import { requireAdmin } from "../../../_shared/admin-auth.js";
import { catalogPublicSettingKeys, cleanCatalogText, requireCatalogResource } from "../../../_shared/catalog.js";
import { errorResponse, HttpError, json, readJson, requireSameOrigin, requireServices } from "../../../_shared/http.js";

function cleanText(value, maxLength) {
  const text = cleanCatalogText(value, maxLength);
  if (!text) throw new HttpError(400, "invalid_catalog_value", "Field katalog wajib diisi.");
  return text;
}

function validateVehicle(input) {
  const hotspots = input.hotspots;
  if (hotspots !== undefined && (!Array.isArray(hotspots) || hotspots.length > 20)) {
    throw new HttpError(400, "invalid_hotspots", "Hotspot unit tidak valid.");
  }
  return {
    id: cleanText(input.id, 80),
    model: cleanText(input.model, 100),
    name: cleanText(input.name, 100),
    unitName: cleanText(input.unitName, 140),
    tag: cleanText(input.tag, 140),
    image: cleanText(input.image, 300),
    sourceUrl: cleanText(input.sourceUrl, 500),
    hotspots: hotspots ?? [],
  };
}

export async function onRequestGet({ request, env, params }) {
  try {
    await requireAdmin(request, env);
    requireServices(env);
    requireCatalogResource(params.resource);
    const table = params.resource === "promotions" ? "catalog_promotions"
      : params.resource === "pricelist" ? "catalog_pricelists"
      : params.resource === "vehicles" ? "catalog_vehicles"
      : "catalog_settings";
    const result = params.resource === "settings"
      ? await env.dealertoyotabandungDB.prepare("SELECT * FROM catalog_settings WHERE key IN ('sales', 'site_meta')").all()
      : await env.dealertoyotabandungDB.prepare(`SELECT * FROM ${table}`).all();
    return json({ resource: params.resource, rows: result.results || [] });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestPost({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    requireCatalogResource(params.resource);
    if (params.resource !== "vehicles" && params.resource !== "pricelist" && params.resource !== "promotions" && params.resource !== "settings") {
      throw new HttpError(400, "unsupported_catalog_resource", "Resource katalog belum didukung.");
    }
    const input = await readJson(request);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new HttpError(400, "invalid_catalog_value", "Data katalog tidak valid.");
    }
    const now = new Date().toISOString();

    if (params.resource === "vehicles") {
      const value = validateVehicle(input);
      await env.dealertoyotabandungDB.prepare(`
        INSERT INTO catalog_vehicles
          (id, model, name, unit_name, tag, image, source_url, hotspots_json, display_order, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(value.id, value.model, value.name, value.unitName, value.tag, value.image, value.sourceUrl,
        JSON.stringify(value.hotspots), Number.isInteger(input.displayOrder) ? input.displayOrder : 0,
        input.active === false ? 0 : 1, now, now).run();
      return json({ id: value.id, createdBy: actor }, 201);
    }

    if (params.resource === "pricelist") {
      const model = cleanText(input.model, 100);
      if (!Array.isArray(input.types) || !input.types.length) throw new HttpError(400, "invalid_pricelist", "Daftar tipe wajib berisi minimal satu varian.");
      await env.dealertoyotabandungDB.prepare(`
        INSERT INTO catalog_pricelists (id, model, features_json, types_json, updated_at, active)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(crypto.randomUUID(), model, JSON.stringify(input.features || []), JSON.stringify(input.types), cleanText(input.updatedAt || "2026", 20), input.active === false ? 0 : 1).run();
      return json({ model, createdBy: actor }, 201);
    }

    if (params.resource === "promotions") {
      const title = cleanText(input.title, 160);
      const description = cleanText(input.description, 2000);
      const id = crypto.randomUUID();
      await env.dealertoyotabandungDB.prepare(`
        INSERT INTO catalog_promotions
          (id, title, description, image, starts_at, ends_at, active, display_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, title, description, cleanCatalogText(input.image || "", 300) || null,
        cleanCatalogText(input.startsAt || "", 40) || null, cleanCatalogText(input.endsAt || "", 40) || null,
        input.active === false ? 0 : 1, Number.isInteger(input.displayOrder) ? input.displayOrder : 0, now, now).run();
      return json({ id, createdBy: actor }, 201);
    }

    const key = cleanText(input.key, 80);
    if (!catalogPublicSettingKeys.has(key)) {
      throw new HttpError(400, "invalid_setting_key", "Kunci pengaturan tidak didukung.");
    }
    if (!input.value || typeof input.value !== "object" || Array.isArray(input.value)) {
      throw new HttpError(400, "invalid_setting", "Nilai pengaturan harus berupa object JSON.");
    }
    await env.dealertoyotabandungDB.prepare(`
      INSERT INTO catalog_settings (key, value_json, updated_at, updated_by)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by
    `).bind(key, JSON.stringify(input.value), now, actor).run();
    return json({ key, updatedBy: actor }, 200);
  } catch (error) {
    return errorResponse(error);
  }
}
