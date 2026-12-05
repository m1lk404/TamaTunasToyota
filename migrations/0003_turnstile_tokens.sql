CREATE TABLE IF NOT EXISTS review_turnstile_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS review_turnstile_tokens_expiry
  ON review_turnstile_tokens(expires_at);
