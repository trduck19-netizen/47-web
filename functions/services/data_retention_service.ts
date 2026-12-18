/**
 * functions/services/data_retention_service.ts
 *
 * Table-driven, bounded retention sweep for append-only log tables that previously grew
 * without limit (catalog S6.5). Executed as an isolated phase of `/api/cron/billing-sweep`.
 *
 * Safety rules:
 * - Every DELETE is bounded (`rowid IN (SELECT rowid ... LIMIT n)`) so one run never blocks D1.
 * - TEXT timestamps are compared against a `YYYY-MM-DD` date prefix, which is index-friendly and
 *   format-agnostic (works for both `datetime('now')` and ISO-8601 `...T...Z` values).
 * - Missing tables/columns are reported as `skipped` (fresh or partial schemas never fail the cron).
 * - `security_logs` keeps WARN/CRITICAL rows; only INFO rows older than 180 days are removed.
 */

export interface RetentionRule {
  table: string;
  /** SQL predicate with `?` placeholders bound from `binds()`. */
  where: string;
  binds: (nowMs: number) => Array<string | number>;
  limit?: number;
}

export interface RetentionRuleResult {
  table: string;
  deleted: number;
  skipped?: boolean;
  error?: string;
}

export interface RetentionSweepResult {
  ok: boolean;
  total_deleted: number;
  rules: RetentionRuleResult[];
  errors: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LIMIT = 500;

/** `YYYY-MM-DD` prefix of (now - days); rows strictly before this date are eligible. */
export function retentionDateCutoff(nowMs: number, days: number): string {
  return new Date(nowMs - days * DAY_MS).toISOString().slice(0, 10);
}

export const DATA_RETENTION_RULES: RetentionRule[] = [
  {
    // Expired/idle rate-limit rows (epoch ms). 48h keeps every <= 24h counting window intact.
    table: 'ip_rate_limits',
    where: 'last_attempt < ? AND COALESCE(locked_until, 0) <= ?',
    binds: (nowMs) => [nowMs - 2 * DAY_MS, nowMs],
  },
  {
    table: 'webauthn_challenges',
    where: 'expires_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 1)],
  },
  {
    table: 'user_ai_api_call_logs',
    where: 'created_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 30)],
  },
  {
    table: 'seller_api_call_logs',
    where: 'created_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 30)],
  },
  {
    table: 'seller_affiliate_call_logs',
    where: 'created_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 60)],
  },
  {
    table: 'ai_automation_logs',
    where: 'created_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 60)],
  },
  {
    table: 'download_clicks',
    where: 'created_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 180)],
  },
  {
    table: 'telegram_link_tokens',
    where: 'expires_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 7)],
  },
  {
    table: 'seller_telegram_link_tokens',
    where: 'expires_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 7)],
  },
  {
    table: 'seller_discord_link_tokens',
    where: 'expires_at < ?',
    binds: (nowMs) => [retentionDateCutoff(nowMs, 7)],
  },
  {
    // Audit trail: keep WARN/CRITICAL indefinitely; prune routine INFO after 180 days.
    table: 'security_logs',
    where: "UPPER(COALESCE(severity, 'INFO')) = 'INFO' AND created_at < ?",
    binds: (nowMs) => [retentionDateCutoff(nowMs, 180)],
  },
];

export async function runDataRetentionSweep(
  db: D1Database,
  nowMs: number = Date.now(),
  rules: RetentionRule[] = DATA_RETENTION_RULES
): Promise<RetentionSweepResult> {
  const results: RetentionRuleResult[] = [];
  const errors: string[] = [];
  let total = 0;

  for (const rule of rules) {
    const limit = Math.max(1, Math.min(2000, Math.floor(rule.limit ?? DEFAULT_LIMIT)));
    try {
      const res: any = await db
        .prepare(
          `DELETE FROM ${rule.table}
           WHERE rowid IN (SELECT rowid FROM ${rule.table} WHERE ${rule.where} LIMIT ${limit})`
        )
        .bind(...rule.binds(nowMs))
        .run();
      const deleted = Number(res?.meta?.changes ?? res?.changes ?? 0) || 0;
      total += deleted;
      results.push({ table: rule.table, deleted });
    } catch (err: any) {
      const msg = String(err?.message || err || 'retention delete failed');
      if (/no such (table|column)/i.test(msg)) {
        results.push({ table: rule.table, deleted: 0, skipped: true });
      } else {
        results.push({ table: rule.table, deleted: 0, error: msg.slice(0, 200) });
        errors.push(`${rule.table}: ${msg.slice(0, 200)}`);
      }
    }
  }

  return { ok: errors.length === 0, total_deleted: total, rules: results, errors };
}
