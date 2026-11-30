-- Proposed D1 / SQLite schema. Review identity and privacy model before applying remotely.
PRAGMA foreign_keys = ON;

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_key TEXT NOT NULL UNIQUE,
  password_verifier TEXT,
  identity_subject TEXT UNIQUE,
  created_at INTEGER NOT NULL,
  disabled_at INTEGER,
  CHECK (password_verifier IS NOT NULL OR identity_subject IS NOT NULL)
);

CREATE TABLE sessions (
  token_digest TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX sessions_account ON sessions(account_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE lesson_progress (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, lesson_id)
);
CREATE TABLE learning_state (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  last_lesson_id TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE news_items (
  provider TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL,
  source_url TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (provider, source_id)
);
CREATE INDEX news_window ON news_items(published_at DESC);

CREATE TABLE market_snapshots (
  code TEXT PRIMARY KEY,
  as_of INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL CHECK (json_valid(snapshot_json)),
  fetched_at INTEGER NOT NULL
);

CREATE TABLE daily_issues (
  issue_date TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL,
  window_start INTEGER,
  window_end INTEGER,
  generated_at INTEGER NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  CHECK ((window_start IS NULL AND window_end IS NULL) OR (window_start IS NOT NULL AND window_end IS NOT NULL AND window_end - window_start = 86400000 AND generated_at >= window_end))
);
CREATE TABLE daily_runs (
  issue_date TEXT PRIMARY KEY,
  phase TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at INTEGER,
  lease_until INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ai_account_usage (
  usage_date TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  PRIMARY KEY (usage_date, account_id)
);
CREATE TABLE ai_global_usage (
  usage_date TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0)
);
