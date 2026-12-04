import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet } from '../../functions/api/marketplace/shop-risk';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(`
  CREATE TABLE sellers (id TEXT PRIMARY KEY, status TEXT, fraud_banned INTEGER, deleted_at TEXT);
  CREATE TABLE seller_products (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, deleted_at TEXT);
  CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE shop_risk_assessments (
    seller_id TEXT, risk_score INTEGER, risk_tier TEXT, official_flag INTEGER, internal_ban_flag INTEGER,
    matched_signals_json TEXT, assessed_at TEXT, updated_at TEXT
  );
  CREATE TABLE scam_identifier_reports (id TEXT);
  CREATE TABLE shop_identifier_links (id TEXT);
  CREATE TABLE risk_admin_overrides (id TEXT);
  CREATE TABLE risk_review_queue (id TEXT);
  CREATE TABLE order_risk_acknowledgements (id TEXT);
  CREATE TABLE risk_decision_logs (id TEXT);
  CREATE TABLE scam_sync_state (id TEXT);
  CREATE TABLE bank_alias_map (id TEXT);
  CREATE TABLE shop_risk_appeals (id TEXT);
  INSERT INTO sellers VALUES ('test-actual-shop', 'SUSPENDED', 1, NULL), ('test-other-shop', 'ACTIVE', 0, NULL);
  INSERT INTO shop_risk_assessments VALUES ('test-actual-shop', 99, 'BLOCKED', 1, 0, NULL, NULL, NULL);
  INSERT INTO seller_products VALUES
    ('test-visible', 'test-actual-shop', 'APPROVED', NULL),
    ('test-draft', 'test-other-shop', 'DRAFT', NULL),
    ('test-deleted', 'test-other-shop', 'APPROVED', '2026-01-01');
`);
function query(sql: string, bind: string[] = []) {
  return {
    bind: (...values: string[]) => query(sql, values),
    first: async () => sqlite.prepare(sql).get(...bind) ?? null,
    all: async () => ({ success: true, results: sqlite.prepare(sql).all(...bind) }),
    run: async () => ({ success: true, meta: sqlite.prepare(sql).run(...bind) }),
  };
}
const db = { prepare: query } as unknown as D1Database;
const request = (queryString: string) => onRequestGet({
  request: new Request('https://cart.test/api/marketplace/shop-risk?' + queryString),
  env: { DB: db },
} as Parameters<typeof onRequestGet>[0]);

try {
  const products = await request('product_ids=test-visible,test-draft,test-deleted');
  assert.equal(products.status, 200);
  assert.match(products.headers.get('Cache-Control') || '', /no-store/);
  const data = await products.json() as any;
  assert.deepEqual(data.product_sellers, { 'test-visible': 'test-actual-shop' });
  assert.deepEqual(Object.keys(data.risks), ['test-actual-shop']);
  assert.equal(data.risks['test-actual-shop'].risk_tier, 'BLOCKED');
  assert.equal(data.risks['test-actual-shop'].risk_score, 100);
  assert.equal(data.risks['test-actual-shop'].hard_blocked, true);
  console.log('PASS: only approved, non-deleted catalog products map to their authoritative seller risk');

  const standard = await request('seller_ids=test-other-shop');
  assert.equal(standard.status, 200);
  const legacy = await standard.json() as any;
  assert.equal(legacy.product_sellers, undefined);
  assert.equal(legacy.risks['test-other-shop'].risk_tier, 'SAFE');
  console.log('PASS: existing seller-only request retains its response shape and SAFE risk');
} finally {
  sqlite.close();
}
