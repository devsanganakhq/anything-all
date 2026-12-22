-- Button label on notifications (resolved reports). The notifications API reads
-- it, so it must exist even without the Admin Panel migration.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS cta_label TEXT;
