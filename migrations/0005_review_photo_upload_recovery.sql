ALTER TABLE review_photos ADD COLUMN upload_started_at INTEGER;
ALTER TABLE review_photos ADD COLUMN upload_attempt_id TEXT;

UPDATE review_photos
SET upload_started_at = CAST(unixepoch() * 1000 AS INTEGER),
    upload_attempt_id = lower(hex(randomblob(16)))
WHERE status = 'uploading' AND upload_started_at IS NULL;
