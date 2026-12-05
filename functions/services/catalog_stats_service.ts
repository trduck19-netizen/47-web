/**
 * Shared Catalog Stats SSOT Service (Muse P2 + Koda §3 / A3)
 *
 * Guarantees 100% identical catalog game & giftcode counts between:
 *  - Public `GET /api/stats`
 *  - Admin `GET /api/admin/dashboard/stats`
 *
 * Design invariants:
 *  1. Raises D1 read timeout to 2500ms for heavy JSON blobs (`wcg_admin_games_v5` ~834 KB).
 *  2. Uses SQL conditional status aggregation (`ACTIVE` vs `EXPIRED`) on `codes` so genuine 0 active
 *     is preserved identically across public and admin endpoints.
 *  3. Explicitly distinguishes genuine empty tables from D1 timeouts/errors (`degraded` / `stale`):
 *     - NEVER silently falls back to 7 legacy SQL `games` rows when `wcg_admin_games_v5` timed out!
 *     - Reads lightweight (~200 B) checkpoint `wcg_catalog_stats_checkpoint_v1` (or in-isolate LKG)
 *       and returns `stale: true` so callers disable edge caching (`Cache-Control: no-store`).
 */

import { getSettingD1, setSettingD1 } from './d1_service';

export const CATALOG_STATS_CHECKPOINT_KEY = 'wcg_catalog_stats_checkpoint_v1';
const DEFAULT_SETTINGS_TIMEOUT_MS = 2500;
const CHECKPOINT_TIMEOUT_MS = 1000;

export interface CatalogStatsCheckpoint {
  total_games: number;
  active_games: number;
  total_codes: number;
  active_free_codes: number;
  expired_codes: number;
  catalog_games_source: string;
  catalog_codes_source: string;
  updated_at: string;
}

export interface UnifiedCatalogStatsResult {
  totalGames: number;
  activeGames: number;
  sqlGamesCount: number;
  totalCodes: number;
  activeFreeCodes: number;
  expiredCodes: number;
  catalogGamesSource: string;
  catalogCodesSource: string;
  gamesSourceTag: 'SETTINGS_CATALOG' | 'SQL_GAMES' | 'CHECKPOINT_STALE' | 'DEGRADED';
  codesSourceTag: 'SETTINGS_CATALOG' | 'SQL_CODES' | 'SETTINGS_GAMES_AGGREGATED' | 'CHECKPOINT_STALE' | 'DEGRADED';
  stale: boolean;
  degraded: boolean;
  readWarning?: string;
}

let inIsolateLastGood: CatalogStatsCheckpoint | null = null;

export function resetCatalogStatsIsolateCacheForTests(): void {
  inIsolateLastGood = null;
}

type TimedReadResult<T> =
  | { status: 'OK'; value: T }
  | { status: 'TIMEOUT'; error: string }
  | { status: 'ERROR'; error: string };

async function readWithStatus<T>(promise: Promise<T>, timeoutMs: number): Promise<TimedReadResult<T>> {
  let timer: any = null;
  try {
    const val = await Promise.race([
      promise.then((v) => ({ __timedOk: true as const, v })),
      new Promise<{ __timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ __timedOut: true }), timeoutMs);
      }),
    ]);
    if ('__timedOut' in val) {
      return { status: 'TIMEOUT', error: `D1 query exceeded ${timeoutMs}ms` };
    }
    return { status: 'OK', value: val.v };
  } catch (err: any) {
    return { status: 'ERROR', error: String(err?.message || 'D1 query failed') };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function normalizeCatalogStatus(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase();
}

export function isActiveGameStatus(raw: unknown): boolean {
  const st = normalizeCatalogStatus(raw || 'ACTIVE');
  return st === 'ACTIVE' || st === 'HOT' || st === 'PUBLISHED';
}

export function aggregateGameEmbeddedCodeCounts(games: any[]): {
  totalCodes: number;
  activeCodes: number;
  expiredCodes: number;
} {
  let sumTotal = 0;
  let sumActive = 0;
  for (const g of games) {
    const activeCnt = Math.max(
      0,
      Number(g?.active_codes_count ?? g?.codes_count ?? g?.free_codes_count ?? 0) || 0
    );
    const totalCnt = Math.max(activeCnt, Number(g?.total_codes_count ?? g?.codes_count ?? 0) || 0);
    sumActive += activeCnt;
    sumTotal += totalCnt;
  }
  return {
    totalCodes: sumTotal,
    activeCodes: sumActive,
    expiredCodes: Math.max(0, sumTotal - sumActive),
  };
}

export async function resolveUnifiedCatalogStats(
  db: D1Database | null | undefined,
  opts: {
    timeoutMs?: number;
    waitUntil?: (p: Promise<any>) => void;
    tableSet?: Set<string>;
    sqlGamesRows?: any[];
    sqlCodesRows?: any[];
  } = {}
): Promise<UnifiedCatalogStatsResult> {
  const timeoutMs = Math.max(50, Number(opts.timeoutMs ?? DEFAULT_SETTINGS_TIMEOUT_MS));
  if (!db) {
    return {
      totalGames: 0,
      activeGames: 0,
      sqlGamesCount: 0,
      totalCodes: 0,
      activeFreeCodes: 0,
      expiredCodes: 0,
      catalogGamesSource: 'unavailable',
      catalogCodesSource: 'unavailable',
      gamesSourceTag: 'DEGRADED',
      codesSourceTag: 'DEGRADED',
      stale: true,
      degraded: true,
      readWarning: 'DB binding missing',
    };
  }

  const canReadSettings = !opts.tableSet || opts.tableSet.has('system_settings');
  const canReadSqlGames = !opts.tableSet || opts.tableSet.has('games');
  const canReadSqlCodes = !opts.tableSet || opts.tableSet.has('codes');

  const [gamesSettingRes, codesSettingRes] = await Promise.all([
    canReadSettings
      ? readWithStatus(getSettingD1<any[] | null>(db, 'wcg_admin_games_v5', null, false), timeoutMs)
      : Promise.resolve<TimedReadResult<any[] | null>>({ status: 'OK', value: null }),
    canReadSettings
      ? readWithStatus(getSettingD1<any[] | null>(db, 'wcg_admin_free_codes_v5', null, false), timeoutMs)
      : Promise.resolve<TimedReadResult<any[] | null>>({ status: 'OK', value: null }),
  ]);

  const gamesFailed = gamesSettingRes.status !== 'OK';
  const codesFailed = codesSettingRes.status !== 'OK';

  // If primary settings read timed out or errored -> NEVER silently blink to 7 legacy SQL rows!
  if (gamesFailed || codesFailed) {
    const reason = [
      gamesFailed ? `games:${gamesSettingRes.status}(${gamesSettingRes.error})` : '',
      codesFailed ? `codes:${codesSettingRes.status}(${codesSettingRes.error})` : '',
    ]
      .filter(Boolean)
      .join('; ');

    let cp: CatalogStatsCheckpoint | null = null;
    if (canReadSettings) {
      const cpRes = await readWithStatus(
        getSettingD1<CatalogStatsCheckpoint | null>(db, CATALOG_STATS_CHECKPOINT_KEY, null, false),
        Math.min(timeoutMs, CHECKPOINT_TIMEOUT_MS)
      );
      if (cpRes.status === 'OK' && cpRes.value && typeof cpRes.value.total_games === 'number') {
        cp = cpRes.value;
      }
    }
    if (!cp && inIsolateLastGood) {
      cp = inIsolateLastGood;
    }
    if (cp) {
      return {
        totalGames: Math.max(0, Number(cp.total_games || 0)),
        activeGames: Math.max(0, Number(cp.active_games || 0)),
        sqlGamesCount: Array.isArray(opts.sqlGamesRows) ? opts.sqlGamesRows.length : 0,
        totalCodes: Math.max(0, Number(cp.total_codes || 0)),
        activeFreeCodes: Math.max(0, Number(cp.active_free_codes || 0)),
        expiredCodes: Math.max(0, Number(cp.expired_codes || 0)),
        catalogGamesSource: 'checkpoint_stale_fallback',
        catalogCodesSource: 'checkpoint_stale_fallback',
        gamesSourceTag: 'CHECKPOINT_STALE',
        codesSourceTag: 'CHECKPOINT_STALE',
        stale: true,
        degraded: true,
        readWarning: reason,
      };
    }
    return {
      totalGames: 0,
      activeGames: 0,
      sqlGamesCount: Array.isArray(opts.sqlGamesRows) ? opts.sqlGamesRows.length : 0,
      totalCodes: 0,
      activeFreeCodes: 0,
      expiredCodes: 0,
      catalogGamesSource: 'degraded_timeout_or_error',
      catalogCodesSource: 'degraded_timeout_or_error',
      gamesSourceTag: 'DEGRADED',
      codesSourceTag: 'DEGRADED',
      stale: true,
      degraded: true,
      readWarning: reason,
    };
  }

  const settingsGames = Array.isArray(gamesSettingRes.value) && gamesSettingRes.value.length > 0 ? gamesSettingRes.value : null;
  const settingsCodes = Array.isArray(codesSettingRes.value) && codesSettingRes.value.length > 0 ? codesSettingRes.value : null;

  // Resolve SQL fallback counts ONLY when settings key is genuinely empty (status === 'OK' && empty/null)
  let sqlGamesTotal = 0;
  let sqlGamesActive = 0;
  let sqlGamesReadFailed = false;
  if (Array.isArray(opts.sqlGamesRows)) {
    sqlGamesTotal = opts.sqlGamesRows.length;
    sqlGamesActive = opts.sqlGamesRows.filter((g: any) => isActiveGameStatus(g?.status)).length;
  } else if (!settingsGames && canReadSqlGames) {
    const gSql = await readWithStatus(
      db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN UPPER(TRIM(COALESCE(status, 'ACTIVE'))) IN ('ACTIVE', 'HOT', 'PUBLISHED') THEN 1 ELSE 0 END) AS active_cnt
           FROM games`
        )
        .first<{ total?: number; active_cnt?: number }>(),
      timeoutMs
    );
    if (gSql.status === 'OK') {
      sqlGamesTotal = Number(gSql.value?.total || 0);
      sqlGamesActive = Number(gSql.value?.active_cnt || 0);
    } else if (!/no such table/i.test(gSql.error)) {
      sqlGamesReadFailed = true;
    }
  }

  let sqlCodesTotal = 0;
  let sqlCodesActive = 0;
  let sqlCodesExpired = 0;
  let sqlCodesReadFailed = false;
  if (!settingsCodes) {
    if (Array.isArray(opts.sqlCodesRows)) {
      sqlCodesTotal = opts.sqlCodesRows.length;
      sqlCodesActive = opts.sqlCodesRows.filter((c: any) => normalizeCatalogStatus(c?.status) === 'ACTIVE').length;
      sqlCodesExpired = opts.sqlCodesRows.filter((c: any) => normalizeCatalogStatus(c?.status) === 'EXPIRED').length;
    } else if (canReadSqlCodes) {
      const cSql = await readWithStatus(
        db
          .prepare(
            `SELECT
               COUNT(*) AS total,
               SUM(CASE WHEN UPPER(TRIM(COALESCE(status, ''))) = 'ACTIVE' THEN 1 ELSE 0 END) AS active_cnt,
               SUM(CASE WHEN UPPER(TRIM(COALESCE(status, ''))) = 'EXPIRED' THEN 1 ELSE 0 END) AS expired_cnt
             FROM codes`
          )
          .first<{ total?: number; active_cnt?: number; expired_cnt?: number }>(),
        timeoutMs
      );
      if (cSql.status === 'OK') {
        sqlCodesTotal = Number(cSql.value?.total || 0);
        sqlCodesActive = Number(cSql.value?.active_cnt || 0);
        sqlCodesExpired = Number(cSql.value?.expired_cnt || 0);
      } else if (!/no such table/i.test(cSql.error)) {
        sqlCodesReadFailed = true;
      }
    }
  }

  // Final Games resolution
  let totalGames = 0;
  let activeGames = 0;
  let catalogGamesSource = 'd1.games';
  let gamesSourceTag: UnifiedCatalogStatsResult['gamesSourceTag'] = 'SQL_GAMES';

  if (settingsGames) {
    totalGames = settingsGames.length;
    activeGames = settingsGames.filter((g: any) => isActiveGameStatus(g?.status)).length;
    catalogGamesSource = 'system_settings.wcg_admin_games_v5';
    gamesSourceTag = 'SETTINGS_CATALOG';
  } else if (sqlGamesReadFailed) {
    catalogGamesSource = 'degraded_sql_games_error';
    gamesSourceTag = 'DEGRADED';
  } else {
    totalGames = sqlGamesTotal;
    activeGames = sqlGamesActive;
    catalogGamesSource = 'd1.games';
    gamesSourceTag = 'SQL_GAMES';
  }

  // Final Codes resolution (3-tier SSOT with conditional ACTIVE/EXPIRED counts)
  let totalCodes = 0;
  let activeFreeCodes = 0;
  let expiredCodes = 0;
  let catalogCodesSource = 'd1.codes';
  let codesSourceTag: UnifiedCatalogStatsResult['codesSourceTag'] = 'SQL_CODES';

  if (settingsCodes) {
    totalCodes = settingsCodes.length;
    activeFreeCodes = settingsCodes.filter((c: any) => normalizeCatalogStatus(c?.status) === 'ACTIVE').length;
    expiredCodes = settingsCodes.filter((c: any) => normalizeCatalogStatus(c?.status) === 'EXPIRED').length;
    catalogCodesSource = 'system_settings.wcg_admin_free_codes_v5';
    codesSourceTag = 'SETTINGS_CATALOG';
  } else if (sqlCodesReadFailed) {
    catalogCodesSource = 'degraded_sql_codes_error';
    codesSourceTag = 'DEGRADED';
  } else if (sqlCodesTotal > 0) {
    totalCodes = sqlCodesTotal;
    activeFreeCodes = sqlCodesActive;
    expiredCodes = sqlCodesExpired;
    catalogCodesSource = 'd1.codes';
    codesSourceTag = 'SQL_CODES';
  } else if (settingsGames) {
    const agg = aggregateGameEmbeddedCodeCounts(settingsGames);
    if (agg.totalCodes > 0) {
      totalCodes = agg.totalCodes;
      activeFreeCodes = agg.activeCodes;
      expiredCodes = agg.expiredCodes;
      catalogCodesSource = 'system_settings.wcg_admin_games_v5.aggregated_counts';
      codesSourceTag = 'SETTINGS_GAMES_AGGREGATED';
    } else {
      totalCodes = 0;
      activeFreeCodes = 0;
      expiredCodes = 0;
      catalogCodesSource = 'd1.codes';
      codesSourceTag = 'SQL_CODES';
    }
  }

  const degraded = sqlGamesReadFailed || sqlCodesReadFailed;
  const result: UnifiedCatalogStatsResult = {
    totalGames,
    activeGames,
    sqlGamesCount: sqlGamesTotal,
    totalCodes,
    activeFreeCodes,
    expiredCodes,
    catalogGamesSource,
    catalogCodesSource,
    gamesSourceTag,
    codesSourceTag,
    stale: degraded,
    degraded,
  };

  // Persist lightweight (~200 B) checkpoint asynchronously when fresh & non-empty
  if (!degraded && (totalGames > 0 || totalCodes > 0)) {
    const cpPayload: CatalogStatsCheckpoint = {
      total_games: totalGames,
      active_games: activeGames,
      total_codes: totalCodes,
      active_free_codes: activeFreeCodes,
      expired_codes: expiredCodes,
      catalog_games_source: catalogGamesSource,
      catalog_codes_source: catalogCodesSource,
      updated_at: new Date().toISOString(),
    };
    const prev = inIsolateLastGood;
    const changed =
      !prev ||
      prev.total_games !== cpPayload.total_games ||
      prev.active_games !== cpPayload.active_games ||
      prev.total_codes !== cpPayload.total_codes ||
      prev.active_free_codes !== cpPayload.active_free_codes;
    inIsolateLastGood = cpPayload;
    if (changed && canReadSettings && opts.waitUntil) {
      opts.waitUntil(
        setSettingD1(db, CATALOG_STATS_CHECKPOINT_KEY, cpPayload).catch((err) => {
          console.error('[CatalogStats] Failed to update checkpoint:', err?.message || err);
        })
      );
    }
  }

  return result;
}
