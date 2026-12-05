import { HttpError } from "./http.js";

export const catalogResources = new Set(["vehicles", "pricelist", "promotions", "settings"]);
export const catalogPublicSettingKeys = new Set(["sales", "site_meta"]);

export function cleanCatalogText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, maxLength);
}

export function requireCatalogResource(resource) {
  if (!catalogResources.has(resource)) throw new HttpError(404, "catalog_resource_not_found", "Resource katalog tidak ditemukan.");
}

export function parseJsonObject(value, fallback = {}) {
  if (typeof value !== "string") return fallback;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function parseJsonArray(value, fallback = []) {
  if (typeof value !== "string") return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}
