CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 80),
  vehicle TEXT NOT NULL CHECK (length(vehicle) BETWEEN 1 AND 100),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  testimonial TEXT NOT NULL CHECK (length(testimonial) BETWEEN 1 AND 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  consented_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  moderated_at TEXT,
  moderated_by TEXT
);

CREATE INDEX IF NOT EXISTS reviews_public_order
  ON reviews(status, featured DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS reviews_moderation_order
  ON reviews(status, created_at ASC);

CREATE TABLE IF NOT EXISTS review_photos (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('customer', 'vehicle')),
  object_key TEXT,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  width INTEGER,
  height INTEGER,
  status TEXT NOT NULL DEFAULT 'awaiting_upload' CHECK (status IN ('awaiting_upload', 'uploading', 'stored')),
  upload_token_hash TEXT,
  upload_expires_at INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE(review_id, kind),
  FOREIGN KEY(review_id) REFERENCES reviews(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS review_photos_review ON review_photos(review_id);

CREATE TABLE IF NOT EXISTS review_rate_limits (
  identifier_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS review_audit_log (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('approved', 'rejected', 'featured', 'unfeatured', 'photo_removed', 'deleted')),
  previous_status TEXT,
  new_status TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS review_audit_review ON review_audit_log(review_id, created_at DESC);
