CREATE TABLE IF NOT EXISTS daily_scores (
  day TEXT NOT NULL,
  player_key TEXT NOT NULL,
  display TEXT NOT NULL,
  anonymous INTEGER NOT NULL DEFAULT 0,
  ml REAL NOT NULL,
  prompts INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (day, player_key)
);

CREATE INDEX IF NOT EXISTS idx_daily_rank ON daily_scores (day, ml DESC, updated_at ASC);

CREATE TABLE IF NOT EXISTS player_streaks (
  player_key TEXT PRIMARY KEY,
  display TEXT NOT NULL,
  anonymous INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_active_day TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_streak_rank ON player_streaks (current_streak DESC, longest_streak DESC, updated_at ASC);

INSERT OR IGNORE INTO daily_scores (day, player_key, display, anonymous, ml, prompts, created_at, updated_at)
SELECT substr(updated_at, 1, 10), handle, display, CASE WHEN handle LIKE 'anon_%' THEN 1 ELSE 0 END,
       ml, prompts, updated_at, updated_at
FROM scores;

INSERT OR IGNORE INTO player_streaks (player_key, display, anonymous, current_streak, longest_streak, last_active_day, updated_at)
SELECT handle, display, CASE WHEN handle LIKE 'anon_%' THEN 1 ELSE 0 END,
       1, 1, substr(updated_at, 1, 10), updated_at
FROM scores;
