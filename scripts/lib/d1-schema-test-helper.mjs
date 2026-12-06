/**
 * scripts/lib/d1-schema-test-helper.mjs
 *
 * Shared Single-Source-of-Truth (SSOT) D1 Test Harness backed by `node:sqlite`
 * and `schema/d1_prod_schema.sql` (exported directly from production D1 `47webdanganh`).
 *
 * Eliminates column-name drift bugs in unit tests: any query referencing a non-existent
 * column (e.g. `sellers.member_id`, `wallet_transactions.note`, `seller_vouchers.applicable_product_ids_json`)
 * fails immediately in the first millisecond on `DatabaseSync(':memory:')`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_SCHEMA_PATH = path.resolve(process.cwd(), 'schema', 'd1_prod_schema.sql');

export function loadProdSchemaSql(schemaPath = DEFAULT_SCHEMA_PATH) {
  if (!fs.existsSync(schemaPath)) {
    throw new Error(
      `Missing D1 production schema snapshot at ${schemaPath}. Run \`npm run schema:export-d1\` to regenerate.`
    );
  }
  return fs.readFileSync(schemaPath, 'utf8');
}

export function createProdSchemaD1Harness(options = {}) {
  const { schemaPath = DEFAULT_SCHEMA_PATH, seedHealFlags = true } = options;
  const sqlite = new DatabaseSync(':memory:');
  const ddl = loadProdSchemaSql(schemaPath);
  sqlite.exec(ddl);

  if (seedHealFlags) {
    try {
      sqlite
        .prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('heal_and_restore_wallets_v6')")
        .run();
    } catch {}
  }

  const buildBound = (sql, args) => ({
    async first(colName) {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...args);
      if (!row) return null;
      return colName ? (row[colName] ?? null) : row;
    },
    async all() {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...args);
      return { results: rows || [], success: true, meta: { changes: 0 } };
    },
    async run() {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...args);
      return {
        success: true,
        meta: {
          changes: Number(info?.changes || 0),
          last_row_id: Number(info?.lastInsertRowid || 0),
        },
      };
    },
  });

  const db = {
    prepare(sql) {
      return {
        ...buildBound(sql, []),
        bind(...args) {
          return buildBound(sql, args);
        },
      };
    },
    async batch(statements) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) {
          results.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return { db, raw: sqlite };
}
