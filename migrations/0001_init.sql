CREATE TABLE IF NOT EXISTS scores (
  handle TEXT PRIMARY KEY,
  display TEXT NOT NULL,
  ml REAL NOT NULL,
  prompts INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scores_rank ON scores (ml DESC, updated_at ASC);

CREATE TABLE IF NOT EXISTS writes (
  ip_hash TEXT NOT NULL,
  ts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_writes_ip ON writes (ip_hash, ts);
