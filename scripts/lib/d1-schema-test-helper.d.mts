import type { DatabaseSync } from 'node:sqlite';

export function loadProdSchemaSql(schemaPath?: string): string;

export function createProdSchemaD1Harness(options?: {
  schemaPath?: string;
  seedHealFlags?: boolean;
}): {
  db: D1Database;
  raw: DatabaseSync;
};
