ALTER TABLE reviews ADD COLUMN submission_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS reviews_submission_key_unique
  ON reviews(submission_key)
  WHERE submission_key IS NOT NULL;
