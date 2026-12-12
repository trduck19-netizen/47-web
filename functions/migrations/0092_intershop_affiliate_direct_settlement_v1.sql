-- 0092_intershop_affiliate_direct_settlement_v1.sql
-- Đối soát Liên Shop Trực Tiếp (Zero Platform Custody):
-- - SUPPLIER_DIRECT: Khách thanh toán trực tiếp qua cổng của NCC (Shop A); Shop A nợ Shop B hoa hồng + chênh lệch giá bán.
-- - RESELLER_DIRECT: Khách thanh toán trực tiếp qua cổng của Shop Gán (Shop B) trong hạn mức tín dụng; Shop B nợ Shop A tiền hàng giá sỉ.

ALTER TABLE seller_affiliate_partnerships ADD COLUMN settlement_mode TEXT NOT NULL DEFAULT 'SUPPLIER_DIRECT';
ALTER TABLE seller_affiliate_partnerships ADD COLUMN reseller_credit_limit_vnd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seller_affiliate_partnerships ADD COLUMN open_reseller_debt_vnd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seller_affiliate_partnerships ADD COLUMN open_supplier_commission_owed_vnd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seller_affiliate_partnerships ADD COLUMN settlement_paused INTEGER NOT NULL DEFAULT 0;

ALTER TABLE seller_orders ADD COLUMN gateway_payee_seller_id TEXT DEFAULT NULL;
ALTER TABLE seller_orders ADD COLUMN affiliate_settlement_mode TEXT DEFAULT NULL;
ALTER TABLE seller_orders ADD COLUMN affiliate_credit_reserved_vnd INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seller_orders ADD COLUMN affiliate_partnership_id TEXT DEFAULT NULL;

CREATE TABLE IF NOT EXISTS seller_affiliate_settlements (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  order_code TEXT NOT NULL,
  partnership_id TEXT NOT NULL,
  supplier_seller_id TEXT NOT NULL,
  reseller_seller_id TEXT NOT NULL,
  settlement_mode TEXT NOT NULL,
  debtor_seller_id TEXT NOT NULL,
  creditor_seller_id TEXT NOT NULL,
  gross_amount_vnd INTEGER NOT NULL DEFAULT 0,
  settlement_amount_vnd INTEGER NOT NULL DEFAULT 0,
  payment_channel TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OWED',
  payment_reference TEXT NOT NULL DEFAULT '',
  payment_note TEXT NOT NULL DEFAULT '',
  marked_paid_at TEXT,
  marked_paid_by TEXT,
  confirmed_at TEXT,
  confirmed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sas_debtor_status ON seller_affiliate_settlements(debtor_seller_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sas_creditor_status ON seller_affiliate_settlements(creditor_seller_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sas_partnership ON seller_affiliate_settlements(partnership_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_so_gateway_payee_status ON seller_orders(gateway_payee_seller_id, status, created_at DESC);

UPDATE system_settings
SET
  value = json_set(value, '$.affiliate_direct_settlement_enabled', json('true')),
  updated_at = datetime('now')
WHERE key = 'wcg_marketplace_config_v1'
  AND json_valid(value) = 1
  AND json_type(value) = 'object'
  AND COALESCE(json_type(value, '$.affiliate_direct_settlement_enabled'), '') NOT IN ('true', 'false');

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0092_intershop_affiliate_direct_settlement_v1');
