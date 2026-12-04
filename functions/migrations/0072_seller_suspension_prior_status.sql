ALTER TABLE sellers ADD COLUMN suspended_from_status TEXT DEFAULT NULL
  CHECK (suspended_from_status IS NULL OR suspended_from_status IN ('ACTIVE', 'TRIAL'));

-- Discard saved provenance when any status writer ends the suspension.
-- This prevents data from an old suspension being reused for a later one.
CREATE TRIGGER IF NOT EXISTS trg_sellers_clear_suspension_prior_status
AFTER UPDATE OF status ON sellers
FOR EACH ROW WHEN OLD.status = 'SUSPENDED' AND NEW.status <> 'SUSPENDED'
  AND NEW.suspended_from_status IS NOT NULL
BEGIN
  UPDATE sellers SET suspended_from_status = NULL WHERE id = NEW.id;
END;

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0072_seller_suspension_prior_status');
