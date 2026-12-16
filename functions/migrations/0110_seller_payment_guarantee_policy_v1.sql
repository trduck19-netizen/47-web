-- Migration 0110: Optional Seller Payment Guarantee Policy (leaves PublicStoreView blank unless configured)
ALTER TABLE sellers ADD COLUMN payment_guarantee_policy TEXT DEFAULT NULL;

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0110_seller_payment_guarantee_policy_v1');
