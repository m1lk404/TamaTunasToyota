import { requireAdmin } from "../../../../_shared/admin-auth.js";
import { cleanCatalogText, requireCatalogResource } from "../../../../_shared/catalog.js";
import { errorResponse, HttpError, json, readJson, requireSameOrigin, requireServices } from "../../../../_shared/http.js";

export async function onRequestPatch({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    requireCatalogResource(params.resource);
    if (!params.id) throw new HttpError(400, "invalid_catalog_id", "ID katalog wajib disertakan.");
    const input = await readJson(request);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new HttpError(400, "invalid_catalog_value", "Data katalog tidak valid.");
    }
    const now = new Date().toISOString();

    if (params.resource === "vehicles") {
      const current = await env.dealertoyotabandungDB.prepare("SELECT * FROM catalog_vehicles WHERE id = ?").bind(params.id).first();
      if (!current) throw new HttpError(404, "catalog_item_not_found", "Unit tidak ditemukan.");
      const get = (key, fallback) => input[key] === undefined ? fallback : input[key];
      const active = get("active", Boolean(current.active)) === false ? 0 : 1;
      const hotspots = get("hotspots", JSON.parse(current.hotspots_json || "[]"));
      if (!Array.isArray(hotspots)) throw new HttpError(400, "invalid_hotspots", "Hotspot unit tidak valid.");
      await env.dealertoyotabandungDB.prepare(`
        UPDATE catalog_vehicles SET model=?, name=?, unit_name=?, tag=?, image=?, source_url=?,
          hotspots_json=?, display_order=?, active=?, updated_at=? WHERE id=?
      `).bind(
        cleanCatalogText(get("model", current.model), 100) || current.model,
        cleanCatalogText(get("name", current.name), 100) || current.name,
        cleanCatalogText(get("unitName", current.unit_name), 140) || current.unit_name,
        cleanCatalogText(get("tag", current.tag), 140) || current.tag,
        cleanCatalogText(get("image", current.image), 300) || current.image,
        cleanCatalogText(get("sourceUrl", current.source_url), 500) || current.source_url,
        JSON.stringify(hotspots), Number.isInteger(get("displayOrder", current.display_order)) ? get("displayOrder", current.display_order) : current.display_order,
        active, now, params.id
      ).run();
      return json({ id: params.id, updatedBy: actor });
    }

    if (params.resource === "pricelist") {
      const current = await env.dealertoyotabandungDB.prepare("SELECT * FROM catalog_pricelists WHERE id = ?").bind(params.id).first();
      if (!current) throw new HttpError(404, "catalog_item_not_found", "Pricelist tidak ditemukan.");
      const types = input.types === undefined ? JSON.parse(current.types_json) : input.types;
      if (!Array.isArray(types) || !types.length) throw new HttpError(400, "invalid_pricelist", "Daftar tipe tidak valid.");
      const features = input.features === undefined ? JSON.parse(current.features_json || "[]") : input.features;
      await env.dealertoyotabandungDB.prepare(`
        UPDATE catalog_pricelists SET model=?, features_json=?, types_json=?, updated_at=?, active=? WHERE id=?
      `).bind(
        cleanCatalogText(input.model ?? current.model, 100) || current.model,
        JSON.stringify(Array.isArray(features) ? features : []),
        JSON.stringify(types),
        cleanCatalogText(input.updatedAt ?? current.updated_at, 20) || current.updated_at,
        input.active === undefined ? current.active : input.active === false ? 0 : 1,
        params.id
      ).run();
      return json({ id: params.id, updatedBy: actor });
    }

    if (params.resource === "promotions") {
      const current = await env.dealertoyotabandungDB.prepare("SELECT * FROM catalog_promotions WHERE id = ?").bind(params.id).first();
      if (!current) throw new HttpError(404, "catalog_item_not_found", "Promo tidak ditemukan.");
      await env.dealertoyotabandungDB.prepare(`
        UPDATE catalog_promotions SET title=?, description=?, image=?, starts_at=?, ends_at=?, active=?, display_order=?, updated_at=? WHERE id=?
      `).bind(
        cleanCatalogText(input.title ?? current.title, 160) || current.title,
        cleanCatalogText(input.description ?? current.description, 2000) || current.description,
        cleanCatalogText(input.image ?? current.image ?? "", 300) || null,
        cleanCatalogText(input.startsAt ?? current.starts_at ?? "", 40) || null,
        cleanCatalogText(input.endsAt ?? current.ends_at ?? "", 40) || null,
        input.active === undefined ? current.active : input.active === false ? 0 : 1,
        Number.isInteger(input.displayOrder) ? input.displayOrder : current.display_order,
        now, params.id
      ).run();
      return json({ id: params.id, updatedBy: actor });
    }

    throw new HttpError(400, "settings_use_put", "Pengaturan diperbarui melalui endpoint collection.");
  } catch (error) {
    return errorResponse(error);
  }
}

export async function onRequestDelete({ request, env, params }) {
  try {
    const actor = await requireAdmin(request, env);
    requireServices(env);
    requireSameOrigin(request);
    requireCatalogResource(params.resource);
    if (params.resource === "settings") throw new HttpError(400, "settings_not_deleteable", "Pengaturan tidak dapat dihapus melalui resource ini.");
    const table = params.resource === "promotions" ? "catalog_promotions"
      : params.resource === "pricelist" ? "catalog_pricelists"
      : "catalog_vehicles";
    const existing = await env.dealertoyotabandungDB.prepare(`SELECT id FROM ${table} WHERE id = ?`).bind(params.id).first();
    if (!existing) throw new HttpError(404, "catalog_item_not_found", "Item katalog tidak ditemukan.");
    await env.dealertoyotabandungDB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(params.id).run();
    return json({ id: params.id, deletedBy: actor });
  } catch (error) {
    return errorResponse(error);
  }
}
