import { randomHex, sha256Hex } from './normalizer_service';

export interface AuditLogInput {
  actorId?: string | null;
  actorName: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
  snapshot?: Record<string, unknown> | null;
  clientIp?: string | null;
}

export async function writeAuditLog(db: D1Database, input: AuditLogInput): Promise<string> {
  const id = `aud_${randomHex(12)}`;
  const ipHash = input.clientIp ? (await sha256Hex(`ip_v1|${input.clientIp}`)).slice(0, 24) : null;
  await db
    .prepare(
      `INSERT INTO scamer_audit_logs (
         id, actor_id, actor_name, actor_role, action, entity_type, entity_id,
         details_json, snapshot_json, ip_hash, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(
      id,
      input.actorId ?? null,
      input.actorName,
      input.actorRole || 'ADMIN',
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.details ? JSON.stringify(input.details) : null,
      input.snapshot ? JSON.stringify(input.snapshot) : null,
      ipHash
    )
    .run();
  return id;
}

export async function listAuditLogs(
  db: D1Database,
  opts: { limit?: number; offset?: number; entityType?: string; action?: string } = {}
): Promise<{ items: any[]; total: number }> {
  const limit = Math.max(1, Math.min(100, Number(opts.limit || 40)));
  const offset = Math.max(0, Number(opts.offset || 0));
  const where: string[] = [];
  const binds: any[] = [];
  if (opts.entityType) {
    where.push('entity_type = ?');
    binds.push(opts.entityType);
  }
  if (opts.action) {
    where.push('action = ?');
    binds.push(opts.action);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM scamer_audit_logs ${whereSql}`)
    .bind(...binds)
    .first<{ cnt: number }>();
  const rows = await db
    .prepare(
      `SELECT id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details_json, ip_hash, created_at
       FROM scamer_audit_logs ${whereSql}
       ORDER BY datetime(created_at) DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...binds, limit, offset)
    .all<any>();
  return {
    items: rows.results || [],
    total: Number(totalRow?.cnt || 0),
  };
}
