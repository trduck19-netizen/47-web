/**
 * Exercise the real Pages handlers and member snapshot writer on isolated SQLite.
 * Shop and admin are separate contexts with a shared synthetic DB and configuration.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test } from 'node:test';
import { onRequestPost as resetPassword } from '../../functions/api/admin/members/[id]/reset-password';
import { onRequestGet as readScamConfig } from '../../functions/api/admin/scam-risk/config';
import { onRequestPost as login } from '../../functions/api/auth/login';
import { computeAuthPepperFingerprint, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { syncMembersToD1 } from '../../functions/services/d1_service';

const passwordPepper = 'fixture-auth-pepper';
const adminKey = 'fixture-admin-key-for-local-tests';
const oldPassword = 'fixture-previous-password';
const newPassword = 'fixture-new-password';
const buyerId = 'fixture buyer';
const buyerUsername = 'fixture-buyer';
const dbFile = new DatabaseSync(':memory:');

function createAdapter(raw: DatabaseSync): D1Database {
  const statement = (sql: string, args: SQLInputValue[] = []) => ({
    bind: (...values: SQLInputValue[]) => statement(sql, values),
    first: async (column?: string) => {
      const row = raw.prepare(sql).get(...args);
      return column ? (row?.[column] ?? null) : (row ?? null);
    },
    all: async () => ({ success: true, results: raw.prepare(sql).all(...args) }),
    run: async () => ({ success: true, meta: { changes: Number(raw.prepare(sql).run(...args).changes) } }),
  });
  return {
    prepare: statement,
    async batch(statements: ReturnType<typeof statement>[]) {
      raw.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        raw.exec('COMMIT');
        return results;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as D1Database;
}

const db = createAdapter(dbFile);
const shopEnv = {
  DB: db,
  PASSWORD_PEPPER: passwordPepper,
  JWT_SECRET: 'fixture-session-secret-for-local-tests',
};
const adminEnv = { ...shopEnv, ADMIN_API_KEY: adminKey };

function context<E>(env: E, request: Request): EventContext<E> {
  return {
    env, request, functionPath: new URL(request.url).pathname, params: {}, data: {},
    waitUntil() {}, next: async () => new Response(null, { status: 404 }),
  };
}

function adminRequest(id: string, password: unknown, key: string | null = adminKey): Request {
  return new Request(`https://admin.example.test/api/admin/members/${encodeURIComponent(id)}/reset-password`, {
    method: 'POST',
    headers: key ? { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } : {},
    body: JSON.stringify({ newPassword: password }),
  });
}

function storefrontLogin(identifier: string, password: string) {
  return login(context(shopEnv, new Request('https://shop.example.test/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  })));
}

test('admin password reset and storefront login with shared configuration', async (t) => {
  t.after(() => dbFile.close());
  dbFile.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY);
    CREATE TABLE members (
      id TEXT PRIMARY KEY, username TEXT NOT NULL, display_name TEXT, full_name TEXT, email TEXT UNIQUE,
      phone TEXT, role TEXT DEFAULT 'MEMBER', status TEXT DEFAULT 'ACTIVE', balance REAL DEFAULT 0,
      total_spent REAL DEFAULT 0, salt TEXT, password_hash TEXT, session_token TEXT, last_login TEXT,
      created_at TEXT, updated_at TEXT
    );
    CREATE TABLE wallet_transactions (member_id TEXT);
    CREATE TABLE sellers (id TEXT PRIMARY KEY, deleted_at TEXT);
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
    CREATE TABLE ip_rate_limits (
      ip_address TEXT, action_type TEXT, attempts INTEGER, locked_until INTEGER, last_attempt INTEGER,
      PRIMARY KEY (ip_address, action_type)
    );
    CREATE TABLE security_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, action TEXT, target_id TEXT, target_user TEXT,
      severity TEXT, ip_address TEXT, details TEXT, created_at TEXT
    );
  `);
  // This test models an already migrated deployment, not a schema migration run.
  const migrationSource = readFileSync(new URL('../../functions/services/d1_service.ts', import.meta.url), 'utf8');
  const insertMigration = dbFile.prepare('INSERT OR IGNORE INTO schema_migrations VALUES (?)');
  for (const [, marker] of migrationSource.matchAll(/appliedMigSet\.has\('([^']+)'\)/g)) {
    insertMigration.run(marker);
  }

  const oldSalt = 'fixture-old-salt';
  const oldHash = await hashPasswordPBKDF2(oldPassword, oldSalt, passwordPepper);
  const oldSession = 'fixture-old-session';
  dbFile.prepare(`
    INSERT INTO members(id, username, email, salt, password_hash, session_token)
    VALUES(?, ?, ?, ?, ?, ?)
  `).run(buyerId, buyerUsername, 'fixture-buyer@example.test', oldSalt, oldHash, oldSession);
  const buyer = () => dbFile.prepare(
    'SELECT salt, password_hash, session_token FROM members WHERE id = ?'
  ).get(buyerId);

  await t.test('requires admin authorization, a non-empty string password and configured pepper', async () => {
    const initial = buyer();
    assert.equal((await resetPassword(context(adminEnv, adminRequest(buyerId, newPassword, null)))).status, 401);
    assert.equal((await resetPassword(context(adminEnv, adminRequest(buyerId, { invalid: true })))).status, 400);
    assert.equal((await resetPassword(context(
      { ...adminEnv, PASSWORD_PEPPER: undefined }, adminRequest(buyerId, newPassword)
    ))).status, 500);
    assert.deepEqual(buyer(), initial);
  });

  await t.test('reports no successful write for an absent member', async () => {
    const response = await resetPassword(context(adminEnv, adminRequest('absent-fixture', newPassword)));
    assert.equal(response.status, 404);
    assert.equal((await response.json()).success, false);
  });

  await t.test('persists a new PBKDF2 hash, clears existing session and emits a no-store diagnostic', async () => {
    const response = await resetPassword(context(adminEnv, adminRequest(buyerId, ` ${newPassword} `)));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const json = await response.json();
    assert.equal(json.success, true);
    assert.match(json.auth_pepper_fingerprint, /^[0-9a-f]{8}$/);
    assert.equal(json.auth_pepper_fingerprint, await computeAuthPepperFingerprint(shopEnv.PASSWORD_PEPPER));
    assert.equal(buyer()?.session_token, null);
    assert.notEqual(buyer()?.password_hash, oldHash);
    assert.match(String(buyer()?.password_hash), /^pbkdf2_sha256\$100000\$/);
    assert.equal(dbFile.prepare(
      "SELECT COUNT(*) AS n FROM security_logs WHERE action='ADMIN_RESET_MEMBER_PASSWORD' AND target_id=?"
    ).get(buyerId)?.n, 1);
  });

  await t.test('an older normal sync snapshot preserves the reset and still syncs member profile data', async () => {
    const resetState = buyer();
    await syncMembersToD1(db, [{
      id: buyerId, username: buyerUsername, email: 'fixture-buyer@example.test',
      displayName: 'Profile update', salt: oldSalt, passwordHash: oldHash, sessionToken: oldSession,
    }]);
    assert.deepEqual(buyer(), resetState);
    assert.equal(dbFile.prepare('SELECT display_name FROM members WHERE id=?').get(buyerId)?.display_name, 'Profile update');
    const result = await storefrontLogin(buyerUsername, newPassword);
    assert.equal(result.status, 200);
    const json = await result.json();
    assert.equal(json.success, true);
    assert.equal(json.user.id, buyerId);
    assert.ok(json.token);
  });

  await t.test('only authorized operators see no-store deployment fingerprints', async () => {
    const url = 'https://admin.example.test/api/admin/scam-risk/config';
    const env = { ...adminEnv, PEPPER_SALT: 'fixture-scam-test-pepper' };
    const unauthorized = await readScamConfig(context(env, new Request(url)));
    assert.equal(unauthorized.status, 401);
    assert.equal((await unauthorized.json()).auth_pepper_fingerprint, undefined);

    const response = await readScamConfig(context(env, new Request(url, {
      headers: { Authorization: `Bearer ${adminKey}` },
    })));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const body = await response.json();
    assert.equal(body.auth_pepper_fingerprint, await computeAuthPepperFingerprint(shopEnv.PASSWORD_PEPPER));
    assert.match(body.pepper_fingerprint, /^[0-9a-f]{8}$/);
  });

  await t.test('new member bootstrap still accepts its configured initial credentials', async () => {
    const salt = 'fixture-bootstrap-salt';
    const hash = await hashPasswordPBKDF2(newPassword, salt, passwordPepper);
    await syncMembersToD1(db, [{
      id: 'fixture-bootstrap-member', username: 'fixture-bootstrap', email: 'fixture-bootstrap@example.test',
      salt, passwordHash: hash,
    }]);
    const response = await storefrontLogin('fixture-bootstrap', newPassword);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.id, 'fixture-bootstrap-member');
  });
});
