/**
 * Automated Unit & Integration Test Suite:
 * Temporary Unlock of Master ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao) in Admin Portal
 *
 * Verifies:
 * 1. Initial GET /api/api-keys reports master_key.has_admin_generated_key = false (0 D1 master row).
 * 2. Privilege Escalation Guard (Rule 10.3): Regular ADMIN (non-SUPER_ADMIN) is blocked (HTTP 403)
 *    from creating/rotating/revoking key_system_master or minting ADMIN_FULL keys via POST/PATCH/set-permissions.
 * 3. SUPER_ADMIN creates ADMIN_API_KEY (is_master: true) via POST /api/api-keys:
 *    - Returns HTTP 201 + one-time raw_key + masked key_prefix.
 *    - Rule 10.1: D1 row stores raw_key = '' (0 raw chars) and exact SHA-256 api_key_hash.
 *    - Security audit log MASTER_ADMIN_API_KEY_GENERATED recorded.
 * 4. Full Auth Parity: Newly generated ADMIN_API_KEY authenticates with OWNER_MASTER / FULL privilege across:
 *    - verifyAdminAuth() (including sensitive scopes: SELLER_SEPAY_MANAGE, SYSTEM_SETTINGS_FULL, MESSAGES_OVERSIGHT, API_KEYS_FULL)
 *    - authenticateAdmin() (isMasterSecret = true)
 *    - GET /api/api-keys, GET /api/admin/temporary-token, GET /api/admin/audit-counters
 * 5. Key Rotation (PATCH /api/api-keys/key_system_master { action: 'rotate' }):
 *    - Old ADMIN_API_KEY is immediately invalidated (401).
 *    - New ADMIN_API_KEY works immediately (200) and D1 still has raw_key = ''.
 *    - Regular key rotation also stores raw_key = '' in D1 (Rule 10.1 fix).
 * 6. Active Toggle (is_active = 0 -> 401; is_active = 1 -> 200).
 * 7. Clean Revocation for Cloudflare Migration (DELETE /api/api-keys/key_system_master):
 *    - Removes D1 row cleanly, invalidates key immediately, reverts GET /api/api-keys to has_admin_generated_key = false.
 */

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequestGet as getApiKeys, onRequestPost as createApiKey } from '../../functions/api/api-keys/index';
import { onRequestPatch as patchApiKey, onRequestDelete as deleteApiKey } from '../../functions/api/api-keys/[id]';
import { onRequestPost as setPermissions } from '../../functions/api/api-keys/set-permissions';
import { onRequestGet as getTempToken } from '../../functions/api/admin/temporary-token';
import { onRequestGet as getAuditCounters } from '../../functions/api/admin/audit-counters';
import { computeSha256, verifyAdminAuth } from '../../functions/services/mission_service';
import { authenticateAdmin, createSignedToken } from '../../functions/services/auth_service';

function createInMemoryD1(): { db: D1Database; raw: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'MEMBER',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      admin_scopes TEXT NOT NULL DEFAULT '',
      session_token TEXT
    );
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      key_name TEXT NOT NULL,
      api_key_hash TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      scope TEXT NOT NULL,
      description TEXT DEFAULT '',
      expires_at TEXT DEFAULT '',
      raw_key TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE security_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      actor_email TEXT,
      action TEXT,
      target_id TEXT,
      severity TEXT,
      details TEXT,
      created_at TEXT
    );
    CREATE TABLE system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE store_products (
      id TEXT PRIMARY KEY,
      title TEXT,
      stock INTEGER DEFAULT 0
    );
    CREATE TABLE inventory_codes (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      code TEXT,
      status TEXT DEFAULT 'AVAILABLE'
    );
  `);

  const buildBound = (sql: string, args: any[]) => ({
    async first<T = any>(): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...args);
      return (row as T) ?? null;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean; meta: any }> {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...args);
      return { results: (rows as T[]) || [], success: true, meta: { changes: 0 } };
    },
    async run(): Promise<{ success: boolean; meta: any }> {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...args);
      return {
        success: true,
        meta: { changes: Number(info?.changes || 0), last_row_id: Number(info?.lastInsertRowid || 0) },
      };
    },
  });

  const db = {
    prepare(sql: string) {
      return {
        ...buildBound(sql, []),
        bind(...args: any[]) {
          return buildBound(sql, args);
        },
      };
    },
    async batch(statements: Array<ReturnType<typeof buildBound>>) {
      const out = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) out.push(await s.run());
        sqlite.exec('COMMIT');
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
      return out;
    },
  } as unknown as D1Database;

  return { db, raw: sqlite };
}

async function runTests() {
  const { db, raw } = createInMemoryD1();
  const jwtSecret = 'CHANGE_ME_UNIT_TEST_JWT_SECRET_32_CHARS';
  const env: any = { DB: db, JWT_SECRET: jwtSecret };

  const superToken = await createSignedToken('usr_super', jwtSecret);
  const regularAdminToken = await createSignedToken('usr_reg_admin', jwtSecret);

  // Seed 1 SUPER_ADMIN and 1 regular ADMIN
  raw
    .prepare(
      `INSERT INTO members (id, username, email, display_name, role, status, session_token) VALUES
       ('usr_super', 'owner_admin', 'owner@example.com', 'Owner Super Admin', 'SUPER_ADMIN', 'ACTIVE', ?),
       ('usr_reg_admin', 'sub_admin', 'sub@example.com', 'Sub Admin', 'ADMIN', 'ACTIVE', ?)`
    )
    .run(superToken, regularAdminToken);

  let passed = 0;
  const check = (name: string, actual: unknown, expected: unknown) => {
    assert.deepEqual(actual, expected, `[FAIL] ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    passed++;
    console.log(`  [PASS] ${name}`);
  };

  console.log('=== Suite: Temporary Unlock of ADMIN_API_KEY in Admin Portal ===');

  // 1. Initial GET /api/api-keys
  const initRes = await getApiKeys({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { Authorization: `Bearer ${superToken}` },
    }),
    env,
  } as any);
  const initJson: any = await initRes.json();
  check('1. Initial GET /api/api-keys succeeds and shows master_key not yet created in D1', [
    initRes.status,
    initJson.success,
    initJson.master_key?.id,
    initJson.master_key?.has_admin_generated_key,
    initJson.master_key?.key_prefix,
  ], [200, true, 'key_system_master', false, '']);

  // 2. Privilege Escalation Guard: Regular ADMIN blocked from creating key_system_master or ADMIN_FULL
  const regCreateMasterRes = await createApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regularAdminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_master: true, key_name: 'Escalation Attempt' }),
    }),
    env,
  } as any);
  const regCreateFullRes = await createApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regularAdminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key_name: 'Escalation Full', scope: 'ADMIN_FULL' }),
    }),
    env,
  } as any);
  const regSetPermFullRes = await setPermissions({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/set-permissions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regularAdminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key_id: 'ak_preset_news_full', scopes: ['ADMIN_FULL'] }),
    }),
    env,
  } as any);
  check('2. Regular ADMIN blocked (HTTP 403) from creating master key or granting ADMIN_FULL', [
    regCreateMasterRes.status,
    regCreateFullRes.status,
    regSetPermFullRes.status,
  ], [403, 403, 403]);

  // 3. SUPER_ADMIN creates ADMIN_API_KEY (is_master: true)
  const createMasterRes = await createApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        is_master: true,
        key_name: 'ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)',
      }),
    }),
    env,
  } as any);
  const createMasterJson: any = await createMasterRes.json();
  const masterRawKey1: string = createMasterJson.key?.raw_key || '';
  const expectedHash1 = await computeSha256(masterRawKey1);
  const d1Row1: any = raw.prepare('SELECT * FROM mission_ai_api_keys WHERE id = ?').get('key_system_master');
  const secLog1: any = raw
    .prepare("SELECT action FROM security_logs WHERE target_id = 'key_system_master' AND action = 'MASTER_ADMIN_API_KEY_GENERATED'")
    .get();

  check('3. SUPER_ADMIN creates ADMIN_API_KEY with CSPRNG raw_key returned once and raw_key = "" in D1 (Rule 10.1)', [
    createMasterRes.status,
    createMasterJson.success,
    masterRawKey1.length >= 48,
    Boolean(createMasterJson.key?.key_prefix?.includes('••••')),
    d1Row1?.raw_key,
    d1Row1?.api_key_hash,
    d1Row1?.scope,
    secLog1?.action,
  ], [201, true, true, true, '', expectedHash1, 'ADMIN_FULL', 'MASTER_ADMIN_API_KEY_GENERATED']);

  // Verify GET /api/api-keys never leaks raw_key and separates master_key from regular keys
  const afterCreateGetRes = await getApiKeys({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { Authorization: `Bearer ${superToken}` },
    }),
    env,
  } as any);
  const afterCreateGetJson: any = await afterCreateGetRes.json();
  check('4. GET /api/api-keys exposes masked key_prefix ONLY (no raw_key) and no duplicate row in keys[]', [
    afterCreateGetJson.master_key?.has_admin_generated_key,
    afterCreateGetJson.master_key?.raw_key,
    afterCreateGetJson.master_key?.key_prefix === createMasterJson.key.key_prefix,
    afterCreateGetJson.keys.some((k: any) => k.id === 'key_system_master'),
  ], [true, undefined, true, false]);

  // 4. Full Auth Parity across verifyAdminAuth, authenticateAdmin, and standalone admin endpoints
  const vAuthSensitive1 = await verifyAdminAuth(
    new Request('https://admin-universal-mall.pages.dev/api/admin/settings', {
      headers: { 'X-Admin-Key': masterRawKey1 },
    }),
    env,
    'SYSTEM_SETTINGS_FULL'
  );
  const vAuthOversight = await verifyAdminAuth(
    new Request('https://admin-universal-mall.pages.dev/api/admin/messages/oversight-setting', {
      headers: { Authorization: `Bearer ${masterRawKey1}` },
    }),
    env,
    'MESSAGES_OVERSIGHT'
  );
  const directAuthAdmin = await authenticateAdmin(db, masterRawKey1, env);
  const tempTokRes = await getTempToken({
    request: new Request('https://admin-universal-mall.pages.dev/api/admin/temporary-token', {
      headers: { 'X-Admin-Key': masterRawKey1 },
    }),
    env,
  } as any);
  const auditCntRes = await getAuditCounters({
    request: new Request('https://admin-universal-mall.pages.dev/api/admin/audit-counters', {
      headers: { 'X-Api-Key': masterRawKey1 },
    }),
    env,
  } as any);

  check('5. Generated ADMIN_API_KEY has full OWNER_MASTER parity across verifyAdminAuth, authenticateAdmin & standalone APIs', [
    vAuthSensitive1.authorized,
    vAuthSensitive1.adminRole,
    vAuthSensitive1.isSuperAdminOwner,
    vAuthOversight.authorized,
    directAuthAdmin.authenticated,
    directAuthAdmin.isMasterSecret,
    tempTokRes.status,
    auditCntRes.status,
  ], [true, 'OWNER_MASTER', true, true, true, true, 200, 200]);

  // 5. Key Rotation (PATCH /api/api-keys/key_system_master { action: 'rotate' }) + regular key rotate raw_key='' check
  const rotateMasterRes = await patchApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/key_system_master', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rotate' }),
    }),
    params: { id: 'key_system_master' },
    env,
  } as any);
  const rotateMasterJson: any = await rotateMasterRes.json();
  const masterRawKey2: string = rotateMasterJson.key?.raw_key || '';
  const oldKeyAuthAfterRotate = await verifyAdminAuth(
    new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { 'X-Admin-Key': masterRawKey1 },
    }),
    env,
    'API_KEYS_FULL'
  );
  const newKeyAuthAfterRotate = await verifyAdminAuth(
    new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { 'X-Admin-Key': masterRawKey2 },
    }),
    env,
    'API_KEYS_FULL'
  );
  const rotateRegularRes = await patchApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/ak_preset_news_full', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rotate' }),
    }),
    params: { id: 'ak_preset_news_full' },
    env,
  } as any);
  const nonEmptyRawCount: any = raw
    .prepare("SELECT COUNT(*) AS cnt FROM mission_ai_api_keys WHERE LENGTH(COALESCE(raw_key, '')) > 0")
    .get();

  check('6. Rotating ADMIN_API_KEY invalidates old key immediately, activates new key, and stores 0 raw_key rows in D1', [
    rotateMasterRes.status,
    masterRawKey2 !== masterRawKey1 && masterRawKey2.length >= 48,
    oldKeyAuthAfterRotate.authorized,
    newKeyAuthAfterRotate.authorized,
    rotateRegularRes.status,
    Number(nonEmptyRawCount?.cnt || 0),
  ], [200, true, false, true, 200, 0]);

  // 6. Toggle disable / re-enable
  await patchApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/key_system_master', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: 0 }),
    }),
    params: { id: 'key_system_master' },
    env,
  } as any);
  const disabledAuth = await authenticateAdmin(db, masterRawKey2, env);

  await patchApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/key_system_master', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: 1 }),
    }),
    params: { id: 'key_system_master' },
    env,
  } as any);
  const reenabledAuth = await authenticateAdmin(db, masterRawKey2, env);
  check('7. Disabling & re-enabling temporary ADMIN_API_KEY takes effect immediately', [
    disabledAuth.authenticated,
    reenabledAuth.authenticated,
  ], [false, true]);

  // 7. Revoke temporary D1 ADMIN_API_KEY (for future migration to Cloudflare Pages Secret)
  const regDeleteMasterRes = await deleteApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/key_system_master', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${regularAdminToken}` },
    }),
    params: { id: 'key_system_master' },
    env,
  } as any);
  const superDeleteMasterRes = await deleteApiKey({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/key_system_master', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superToken}` },
    }),
    params: { id: 'key_system_master' },
    env,
  } as any);
  const afterRevokeAuth = await authenticateAdmin(db, masterRawKey2, env);
  const finalGetRes = await getApiKeys({
    request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { Authorization: `Bearer ${superToken}` },
    }),
    env,
  } as any);
  const finalGetJson: any = await finalGetRes.json();

  check('8. Revoking temporary D1 ADMIN_API_KEY blocks regular ADMIN (403), succeeds for SUPER_ADMIN (200), and resets master_key cleanly', [
    regDeleteMasterRes.status,
    superDeleteMasterRes.status,
    afterRevokeAuth.authenticated,
    finalGetJson.master_key?.has_admin_generated_key,
  ], [403, 200, false, false]);

  console.log(`\nALL ${passed}/8 MASTER ADMIN_API_KEY UNLOCK CHECKS PASSED!`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
