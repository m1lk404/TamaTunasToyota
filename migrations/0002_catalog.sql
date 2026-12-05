CREATE TABLE IF NOT EXISTS catalog_vehicles (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  name TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  tag TEXT NOT NULL,
  image TEXT NOT NULL,
  source_url TEXT NOT NULL,
  hotspots_json TEXT NOT NULL DEFAULT '[]',
  display_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_pricelists (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL UNIQUE,
  features_json TEXT NOT NULL DEFAULT '[]',
  types_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS catalog_promotions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  image TEXT,
  starts_at TEXT,
  ends_at TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE INDEX IF NOT EXISTS catalog_vehicles_active_order
  ON catalog_vehicles(active, display_order);
CREATE INDEX IF NOT EXISTS catalog_pricelists_active_model
  ON catalog_pricelists(active, model);
CREATE INDEX IF NOT EXISTS catalog_promotions_active_order
  ON catalog_promotions(active, display_order, starts_at);
