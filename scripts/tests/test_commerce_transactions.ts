import { onRequestPost as rejectWithdrawal } from '../../functions/api/admin/withdrawals/[id]/reject';
import { onRequestPost as markPaid } from '../../functions/api/admin/withdrawals/[id]/mark-paid';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestPost as refund } from '../../functions/api/admin/orders/[id]/refund';
import { DatabaseSync } from 'node:sqlite';
import { createAddress, deleteAddress, setDefaultAddress } from '../../functions/services/address_service';
import { onRequestGet as track, onRequestDelete as remove } from '../../functions/api/shipping/[id]';
import { onRequestGet as list } from '../../functions/api/shipping/index';
import { onRequestPost as withdraw } from '../../functions/api/seller/finance/withdraw';
import { onRequestPost as adjust } from '../../functions/api/admin/members/adjust-balance';
import { ensureOrdersSchema, ensureMarketplaceSchema, ensureSchemaUpgrades } from '../../functions/services/d1_service';

const raw = new DatabaseSync(':memory:');
function prepare(sql: string, args: any[] = []): any {
  // SQLite's Node binding exposes numbered placeholders as named parameters.
  // D1 binds them by position, so normalize them for these local tests.
  const numbered = /\?[1-9]/.test(sql);
  if (numbered) {
    let position = 0;
    sql = sql.replace(/\?(\d*)/g, (_match, explicit) => {
      const index = explicit ? Number(explicit) : position + 1;
      position = Math.max(position, index);
      return '?' + index;
    });
  }
  function execute() {
    const bound = numbered ? [Object.fromEntries(args.map((v, i) => [String(i + 1), v]))] : args;
    const stmt = raw.prepare(sql);
    if (stmt.columns().length) return { results: stmt.all(...bound), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(stmt.run(...bound).changes) } };
  }
  return { bind: (...values: any[]) => prepare(sql, values), run: execute, execute,
    all: execute, first: (column?: string) => {
      const row = execute().results[0];
      return column ? row?.[column] ?? null : row ?? null;
    } };
}
function asyncStatement(sql: string, args: any[] = []): any {
  const stmt = prepare(sql, args);
  return { bind: (...values: any[]) => asyncStatement(sql, values), execute: stmt.execute,
    run: async () => stmt.run(), all: async () => stmt.all(), first: async (col?: string) => stmt.first(col) };
}
const db = { prepare: asyncStatement, exec: async (sql: string) => raw.exec(sql),
  async batch(statements: any[]) {
    raw.exec('BEGIN');
    try {
      const results = statements.map(s => s.execute());
      raw.exec('COMMIT');
      return results;
    } catch (error) { raw.exec('ROLLBACK'); throw error; }
  },
} as unknown as D1Database;
const env = { DB: db, ADMIN_API_KEY: crypto.randomUUID() };
function context(key?: string, body?: object, id = ''): any {
  return { env, params: { id }, request: new Request('https://shop.example.test/', {
    method: body ? 'POST' : 'GET', headers: key ? { Authorization: 'Bearer ' + key } : {},
    body: body ? JSON.stringify(body) : undefined,
  }) };
}
try {
  const migration = readFileSync(new URL('../../functions/api/migrate.ts', import.meta.url), 'utf8');
  const commerceOrders = migration.match(/CREATE TABLE IF NOT EXISTS orders \([\s\S]*?\);/);
  assert.ok(commerceOrders);
  raw.exec(commerceOrders[0]);
  await ensureOrdersSchema(db);
  await ensureSchemaUpgrades(db);
  await ensureMarketplaceSchema(db);
  raw.exec(`CREATE TABLE IF NOT EXISTS user_addresses (
    id TEXT PRIMARY KEY, user_id TEXT, recipient_name TEXT, phone_number TEXT, province_city TEXT,
    district TEXT, ward TEXT, detail_address TEXT, full_address TEXT, address_type TEXT,
    is_default INTEGER, created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS shipping_orders (id TEXT, order_id TEXT, tracking_code TEXT, carrier TEXT,
    current_status TEXT, customer_name TEXT, customer_phone TEXT,destination_address TEXT,
    timeline_json TEXT,created_at TEXT,updated_at TEXT,package_weight_grams INTEGER,shipping_fee INTEGER);`);
  const item = { recipient_name: 'Sample', phone: '0900000001', province: 'Sample', address: 'Sample lane' };
  const [a,b] = await Promise.all([createAddress(db, 'one', item), createAddress(db, 'one', item)]);
  assert.ok(a.address && b.address);
  const count = () => raw.prepare("SELECT count(*) AS n FROM user_addresses WHERE user_id='one' AND is_default=1").get()!.n;
  assert.equal(count(), 1);
  assert.equal((await setDefaultAddress(db, 'two', a.address.id)).success, false);
  assert.equal((await setDefaultAddress(db, 'one', b.address.id)).success, true);
  await deleteAddress(db, 'one', b.address.id);
  assert.equal(count(), 1);
  raw.exec("INSERT INTO shipping_orders (id,order_id,tracking_code,carrier,current_status) VALUES ('parcel','purchase','track','GHN','CREATED')");
  assert.equal((await list(context())).status, 403);
  assert.equal((await remove(context(undefined, undefined, 'parcel'))).status, 403);
  const publicTrack = await (await track(context(undefined, undefined, 'track'))).json() as any;
  assert.deepEqual(Object.keys(publicTrack.data).sort(), ['carrier','current_status','updated_at']);
  const session = crypto.randomUUID();
  raw.prepare(`INSERT INTO members (id,username,email,display_name,status,balance,session_token)
    VALUES ('m','sample','sample.lead@example.com','Sample','ACTIVE',100,?)`).run(session);
  const adjustBody = { memberId: 'm', amount: 10, type: 'ADD', idempotencyKey: 'sample-credit' };
  const results = await Promise.all([adjust(context(env.ADMIN_API_KEY, adjustBody)),adjust(context(env.ADMIN_API_KEY, adjustBody))]);
  assert.deepEqual(results.map(x=>x.status),[200,200]);
  assert.equal(raw.prepare("SELECT balance FROM members WHERE id='m'").get()!.balance,110);
  assert.equal((await adjust(context(env.ADMIN_API_KEY, {...adjustBody,amount:11}))).status,409);
  raw.exec(`INSERT INTO sellers (id,owner_member_id,name,slug,bank_name,bank_account,bank_account_name,available_balance_core)
    VALUES ('shop','m','Sample','sample','Sample','0000000000','Sample',100);`);
  const request = (key:string) => withdraw(context(session,{amount_core:75,idempotencyKey:key}));
  const withdrawals = await Promise.all([request('one'),request('two')]);
  assert.deepEqual(withdrawals.map(x=>x.status).sort(),[200,409]);
  assert.equal((await request('one')).status,200);
  assert.equal(raw.prepare("SELECT available_balance_core FROM sellers WHERE id='shop'").get()!.available_balance_core,25);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM seller_withdrawals").get()!.n,1);
  raw.exec(`INSERT INTO orders (id,order_code,user_id,member_id,product_id,product_title,product_type,quantity,
    unit_price,subtotal_amount,total_amount,customer_name,customer_phone,payment_method,payment_status,status)
    VALUES ('sample-order','sample-order','m','m','sample','Sample','digital',1,10,10,10,'Sample','','WALLET','PAID','COMPLETED');
    INSERT INTO wallet_transactions (id,member_id,member_email,type,amount,balance_before,balance_after,
      description,status,order_id) VALUES ('sample-pay','m','sample.lead@example.com','ORDER_PAYMENT',-10,120,110,
      'sample','COMPLETED','sample-order');`);
  const refundOnce = () => refund(context(env.ADMIN_API_KEY, {reason:'sample'}, 'sample-order'));
  const refunds = await Promise.all([refundOnce(), refundOnce()]);
  assert.deepEqual(refunds.map(x=>x.status), [200,200], await Promise.all(refunds.map(x=>x.clone().text())).then(JSON.stringify));
  assert.equal(raw.prepare("SELECT balance FROM members WHERE id='m'").get()!.balance,120);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM wallet_transactions WHERE type='REFUND'").get()!.n,1);
  const withdrawalId = String(raw.prepare("SELECT id FROM seller_withdrawals LIMIT 1").get()!.id);
  const reject = () => rejectWithdrawal(context(env.ADMIN_API_KEY, {reason:'sample'}, withdrawalId));
  const rejected = await Promise.all([reject(),reject()]);
  assert.equal(rejected.filter(r=>r.status === 200).length, 1);
  assert.equal(raw.prepare("SELECT available_balance_core FROM sellers WHERE id='shop'").get()!.available_balance_core,100);
  const next = await request('next');
  assert.equal(next.status,200);
  const nextId = String(raw.prepare("SELECT id FROM seller_withdrawals WHERE status IN ('PENDING','APPROVED')").get()!.id);
  raw.prepare("UPDATE seller_withdrawals SET status='APPROVED' WHERE id=?").run(nextId);
  const paid = () => markPaid(context(env.ADMIN_API_KEY,{note:'sample'},nextId));
  const paidResults = await Promise.all([paid(),paid()]);
  assert.equal(paidResults.filter(r=>r.status===200).length,1);
  assert.equal(raw.prepare("SELECT withdrawn_balance_core FROM sellers WHERE id='shop'").get()!.withdrawn_balance_core,75);
  assert.equal(raw.prepare("SELECT count(*) AS n FROM seller_ledger WHERE type='WITHDRAW'").get()!.n,1);
  console.log('PASS withdrawal rejection and payment confirmation each settle once');
  console.log('PASS refund credited once');
  raw.exec(`DROP TABLE shipping_orders;
    CREATE TABLE shipping_orders (id TEXT, order_id TEXT, tracking_code TEXT, carrier_code TEXT,
      recipient_name TEXT, recipient_phone TEXT, recipient_address TEXT, weight_grams INTEGER,
      shipping_fee INTEGER, shipping_status TEXT, status_timeline_json TEXT,created_at TEXT,updated_at TEXT);
    INSERT INTO shipping_orders (id,order_id,tracking_code,carrier_code,shipping_status)
      VALUES ('parcel','sample-order','track','GHN','created');`);
  const legacyPublic = await track(context(undefined,undefined,'track'));
  assert.equal(legacyPublic.status,200);
  assert.deepEqual(Object.keys((await legacyPublic.json() as any).data).sort(),['carrier','current_status','updated_at']);
  const scoped = await list(context(session));
  assert.equal(scoped.status,200,await scoped.text());
  console.log('PASS legacy shipping schema preserves scoped and public reads');
  console.log('PASS address defaults, shipment privacy, wallet replay, concurrent withdrawals');
} finally { raw.close(); }
