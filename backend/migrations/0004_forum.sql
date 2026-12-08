-- 养猪场: user-authored learning discussion, independent from market news.
CREATE TABLE forum_posts (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('market','knowledge','question','growth')),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 4 AND 80),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 10 AND 1800),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX forum_feed ON forum_posts(deleted_at,created_at DESC,id);
CREATE INDEX forum_author ON forum_posts(author_id,deleted_at,created_at DESC);
CREATE TABLE forum_comments (
  id TEXT PRIMARY KEY NOT NULL,
  post_id TEXT NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 2 AND 500),
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX forum_comment_post ON forum_comments(post_id,deleted_at,created_at);
CREATE TABLE forum_reactions (
  post_id TEXT NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('like','favorite')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(post_id,account_id,kind)
);
CREATE INDEX forum_my_reactions ON forum_reactions(account_id,kind,created_at);
CREATE TABLE forum_reports (
  post_id TEXT NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK(reason IN ('misleading','spam','abuse','other')),
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed')),
  PRIMARY KEY(post_id,reporter_id)
);
