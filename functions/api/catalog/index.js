import { errorResponse, HttpError, json } from "../../_shared/http.js";
import { catalogPublicSettingKeys, parseJsonArray, parseJsonObject, requireCatalogResource } from "../../_shared/catalog.js";

export async function onRequestGet({ request, env }) {
  try {
    if (!env.dealertoyotabandungDB) throw new HttpError(503, "catalog_unavailable", "Database katalog belum dikonfigurasi.");
    const resource = new URL(request.url).searchParams.get("resource") || "all";
    if (resource !== "all") requireCatalogResource(resource);

    const now = new Date().toISOString();
    const payload = {};

    if (resource === "all" || resource === "vehicles") {
      const rows = await env.dealertoyotabandungDB.prepare(
        "SELECT * FROM catalog_vehicles WHERE active = 1 ORDER BY display_order ASC, created_at ASC"
      ).all();
      payload.vehicles = (rows.results || []).map((row) => ({
        id: row.id,
        model: row.model,
        name: row.name,
        unitName: row.unit_name,
        tag: row.tag,
        image: row.image,
        sourceUrl: row.source_url,
        hotspots: parseJsonArray(row.hotspots_json),
      }));
    }

    if (resource === "all" || resource === "pricelist") {
      const rows = await env.dealertoyotabandungDB.prepare(
        "SELECT * FROM catalog_pricelists WHERE active = 1 ORDER BY model ASC"
      ).all();
      payload.pricelist = {
        dealer: "Tunas Toyota Kiaracondong",
        updatedAt: payload.updatedAt || "",
        categories: (rows.results || []).map((row) => ({
          model: row.model,
          features: parseJsonArray(row.features_json),
          types: parseJsonArray(row.types_json),
        })),
      };
      const versions = await env.dealertoyotabandungDB.prepare(
        "SELECT MAX(updated_at) AS updated_at FROM catalog_pricelists"
      ).first();
      payload.pricelist.updatedAt = versions?.updated_at ? String(versions.updated_at).slice(0, 10) : "";
    }

    if (resource === "all" || resource === "promotions") {
      const rows = await env.dealertoyotabandungDB.prepare(
        "SELECT * FROM catalog_promotions WHERE active = 1 ORDER BY display_order ASC, created_at DESC"
      ).all();
      payload.promotions = (rows.results || []).filter((row) =>
        (!row.starts_at || row.starts_at <= now) && (!row.ends_at || row.ends_at >= now)
      ).map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        image: row.image,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
      }));
    }

    if (resource === "all" || resource === "settings") {
      const rows = await env.dealertoyotabandungDB.prepare(
        "SELECT key, value_json FROM catalog_settings WHERE key IN ('sales', 'site_meta')"
      ).all();
      payload.settings = Object.fromEntries((rows.results || [])
        .filter((row) => catalogPublicSettingKeys.has(row.key))
        .map((row) => [
          row.key,
          parseJsonObject(row.value_json),
        ]));
    }

    return json(payload, 200, { "cache-control": "public, max-age=30, s-maxage=60" });
  } catch (error) {
    return errorResponse(error);
  }
}
