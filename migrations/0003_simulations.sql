CREATE TABLE IF NOT EXISTS simulations (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT,
  prompts INTEGER NOT NULL DEFAULT 0,
  fresh_input INTEGER NOT NULL,
  cache_read INTEGER NOT NULL,
  cache_write INTEGER NOT NULL,
  output INTEGER NOT NULL,
  thinking INTEGER NOT NULL,
  cache_factor REAL NOT NULL,
  active_tokens INTEGER NOT NULL,
  water_ml REAL NOT NULL,
  wh REAL NOT NULL,
  co2_g REAL NOT NULL,
  events_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
