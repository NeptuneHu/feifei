ALTER TABLE forum_reports ADD COLUMN resolution TEXT CHECK(resolution IN ('kept','hidden'));
ALTER TABLE forum_reports ADD COLUMN reviewed_at INTEGER;
ALTER TABLE forum_reports ADD COLUMN reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL;
CREATE INDEX forum_report_queue ON forum_reports(status, created_at, post_id);

-- Resolve every pending report for the post and hide it in the same statement.
CREATE TRIGGER forum_hide_reviewed_post AFTER UPDATE OF status ON forum_reports
WHEN OLD.status='pending' AND NEW.status='reviewed' AND NEW.resolution='hidden'
BEGIN
  UPDATE forum_posts SET deleted_at=NEW.reviewed_at,updated_at=NEW.reviewed_at
  WHERE id=NEW.post_id AND deleted_at IS NULL;
END;
