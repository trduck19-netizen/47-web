/**
 * Real SQLite D1 Test Harness using Node's built-in `node:sqlite` (DatabaseSync)
 * Executes real SQL migrations (`0001_scamer_core_v1.sql` + `0002_seed_vietqr_banks.sql`).
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScamerEnv } from '../../functions/env';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

export function createTestD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    raw.exec(sql);
  }

  const wrapStmt = (sql: string, bound: any[] = []) => {
    const stmt: any = {
      bind(...params: any[]) {
        return wrapStmt(sql, params.map((p) => (p === undefined ? null : p)));
      },
      async first<T = any>(col?: string): Promise<T | null> {
        const ps = raw.prepare(sql);
        const row = ps.get(...bound) as any;
        if (!row) return null;
        return col ? row[col] : row;
      },
      async all<T = any>(): Promise<{ results: T[]; success: boolean }> {
        const ps = raw.prepare(sql);
        const rows = ps.all(...bound) as T[];
        return { results: rows, success: true };
      },
      async run(): Promise<{ success: boolean; meta: { changes: number } }> {
        const ps = raw.prepare(sql);
        const info = ps.run(...bound) as any;
        return { success: true, meta: { changes: Number(info?.changes || 0) } };
      },
    };
    return stmt;
  };

  const db: any = {
    prepare(sql: string) {
      return wrapStmt(sql);
    },
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return { db: db as D1Database, raw };
}

export function createTestEnv(overrides: Partial<ScamerEnv> = {}): { env: ScamerEnv; raw: DatabaseSync } {
  const { db, raw } = createTestD1();
  const env: ScamerEnv = {
    DB: db,
    ENVIRONMENT: 'test',
    PEPPER_SALT: 'test_pepper_salt_unit_only_123456',
    PASSWORD_PEPPER: 'test_password_pepper_unit_123456',
    JWT_SECRET: 'test_jwt_secret_unit_only_123456',
    ADMIN_API_KEY: 'test_admin_key_unit_only_12345678',
    CRON_SECRET: 'test_cron_secret_unit_only_123456',
    TELEGRAM_WEBHOOK_SECRET: 'test_tg_webhook_secret_unit_12345',
    ...overrides,
  };
  return { env, raw };
}

export function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}
