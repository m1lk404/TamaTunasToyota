import { HttpError } from "./http.js";

let cachedKeys;
let cachedAt = 0;

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function normalizeTeamDomain(value) {
  const domain = String(value || "").replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(domain)) throw new HttpError(503, "admin_auth_unavailable", "Autentikasi admin belum dikonfigurasi.");
  return `https://${domain}`;
}

async function getAccessKeys(issuer) {
  if (cachedKeys && Date.now() - cachedAt < 5 * 60 * 1000) return cachedKeys;
  let response;
  try {
    response = await fetch(`${issuer}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(8000) });
  } catch (error) {
    console.error("Cloudflare Access signing keys could not be fetched.", error);
    throw new HttpError(503, "admin_auth_unavailable", "Autentikasi admin tidak dapat diverifikasi.");
  }
  if (!response.ok) throw new HttpError(503, "admin_auth_unavailable", "Autentikasi admin tidak dapat diverifikasi.");
  const payload = await response.json();
  if (!Array.isArray(payload.keys)) throw new HttpError(503, "admin_auth_unavailable", "Konfigurasi kunci autentikasi admin tidak valid.");
  cachedKeys = payload.keys;
  cachedAt = Date.now();
  return cachedKeys;
}

export async function requireAdmin(request, env) {
  const teamDomain = env.CF_ACCESS_TEAM_DOMAIN;
  const audience = env.CF_ACCESS_AUD;
  const allowedEmails = String(env.ADMIN_EMAILS || "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  if (!teamDomain || !audience || !allowedEmails.length) {
    throw new HttpError(503, "admin_auth_unavailable", "Autentikasi admin belum dikonfigurasi.");
  }

  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) throw new HttpError(401, "admin_login_required", "Masuk melalui Cloudflare Access untuk melanjutkan.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new HttpError(401, "invalid_admin_token", "Token admin tidak valid.");
  let header;
  let claims;
  let signature;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    signature = decodeBase64Url(parts[2]);
  } catch {
    throw new HttpError(401, "invalid_admin_token", "Token admin tidak valid.");
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new HttpError(401, "invalid_admin_token", "Token admin tidak valid.");
  }

  const issuer = normalizeTeamDomain(teamDomain);
  const keyData = (await getAccessKeys(issuer)).find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!keyData) throw new HttpError(401, "invalid_admin_token", "Token admin tidak valid.");
  let validSignature = false;
  try {
    const key = await crypto.subtle.importKey("jwk", keyData, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    validSignature = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    throw new HttpError(401, "invalid_admin_token", "Token admin tidak valid.");
  }
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!validSignature || claims.iss !== issuer || !audiences.includes(audience) || !claims.exp || claims.exp <= now || (claims.nbf && claims.nbf > now + 60)) {
    throw new HttpError(401, "invalid_admin_token", "Token admin tidak valid atau telah kedaluwarsa.");
  }

  const email = String(claims.email || "").toLowerCase();
  if (!email || !allowedEmails.includes(email)) {
    throw new HttpError(403, "admin_not_allowed", "Akun ini tidak memiliki akses admin.");
  }
  return email;
}
