import { json } from "../../_shared/http.js";
import { turnstilePublicConfig } from "../../_shared/review-security.js";

export function onRequestGet({ request, env }) {
  const turnstile = turnstilePublicConfig(env, new URL(request.url).hostname);
  const enabled = Boolean(
    env.dealertoyotabandungDB
    && env.dealertoyotabandungBucket
    && turnstile.enabled
    && typeof env.UPLOAD_TOKEN_SECRET === "string"
    && env.UPLOAD_TOKEN_SECRET.length >= 32
    && typeof env.RATE_LIMIT_SALT === "string"
    && env.RATE_LIMIT_SALT.length >= 16
    && !env.UPLOAD_TOKEN_SECRET.startsWith("replace-")
    && !env.RATE_LIMIT_SALT.startsWith("replace-"),
  );
  return json({ enabled, turnstileSiteKey: enabled ? turnstile.turnstileSiteKey : "" });
}
