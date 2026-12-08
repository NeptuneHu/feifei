-- A discussion may belong to exactly one published daily issue.
ALTER TABLE forum_posts ADD COLUMN brief_date TEXT REFERENCES daily_issues(issue_date);
CREATE INDEX forum_brief_feed ON forum_posts(brief_date,deleted_at,created_at DESC);
