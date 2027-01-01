-- Saved copies of deleted lists must not keep a golfer's data after their
-- account is gone. Needs 20261213_deleted_lists.
CREATE OR REPLACE FUNCTION scrub_deleted_lists_for_user() RETURNS trigger AS $$
BEGIN
  UPDATE deleted_lists SET snapshot = snapshot || jsonb_build_object(
    'reviews', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(snapshot->'reviews') e
                          WHERE e->>'user_id' IS DISTINCT FROM OLD.id::text), '[]'::jsonb),
    'awards',  COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(snapshot->'awards') e
                          WHERE e->>'user_id' IS DISTINCT FROM OLD.id::text), '[]'::jsonb),
    'posts',   COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(snapshot->'posts') e
                          WHERE e->>'author_id' IS DISTINCT FROM OLD.id::text), '[]'::jsonb),
    'list',    CASE WHEN snapshot->'list'->>'created_by' = OLD.id::text
                    THEN (snapshot->'list') || '{"created_by": null}'::jsonb
                    ELSE snapshot->'list' END);
  RETURN OLD;
END
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_scrub_deleted_lists ON users;
CREATE TRIGGER trg_scrub_deleted_lists AFTER DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION scrub_deleted_lists_for_user();

-- Restored copies are no longer needed.
DELETE FROM deleted_lists WHERE restored_at IS NOT NULL;

-- Accounts already deleted before this rule existed.
UPDATE deleted_lists SET snapshot = snapshot || jsonb_build_object(
  'reviews', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(snapshot->'reviews') e
                        WHERE EXISTS (SELECT 1 FROM users u WHERE u.id::text = e->>'user_id')), '[]'::jsonb),
  'awards',  COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(snapshot->'awards') e
                        WHERE EXISTS (SELECT 1 FROM users u WHERE u.id::text = e->>'user_id')), '[]'::jsonb),
  'posts',   COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(snapshot->'posts') e
                        WHERE EXISTS (SELECT 1 FROM users u WHERE u.id::text = e->>'author_id')), '[]'::jsonb));
