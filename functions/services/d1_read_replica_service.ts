/**
 * Cloudflare D1 Read Replication Session Helper (Pha 1)
 *
 * Uses `env.DB.withSession('first-unconstrained')` ONLY for pure public read-only
 * routes (/api/sync-lite, /api/games, /api/homepage-sections, /api/metrics/synced).
 * Cleanly falls back to `env.DB` on `node:sqlite` / unit test mocks or whenever
 * D1 Read Replication is disabled or unavailable.
 *
 * NEVER use `getPublicReadDb` for orders, carts, wallets, AUTO_VAULT stock claims,
 * webhooks, auth, chat, seller mutations, or admin console operations.
 */

export type D1ReadCapableDb =
  | D1Database
  | {
      prepare: D1Database['prepare'];
      batch?: D1Database['batch'];
      withSession?: (constraintOrBookmark?: string) => D1Database;
    };

const sessionToParentDb = new WeakMap<object, object>();

export function resolveCanonicalDbKey(db?: unknown): object | null {
  if (!db || typeof db !== 'object') return null;
  return sessionToParentDb.get(db as object) || (db as object);
}

export function resolvePrimaryDb(db?: D1Database | null): D1Database | null {
  if (!db || typeof db !== 'object') return null;
  return (sessionToParentDb.get(db as object) as D1Database | undefined) || db;
}

export function isReadReplicaSessionAvailable(db?: unknown): boolean {
  return Boolean(db && typeof (db as any).withSession === 'function');
}

export function getPublicReadDb(env?: { DB?: D1Database | null } | null): D1Database | null {
  const baseDb = env?.DB ?? null;
  if (!baseDb) return null;

  if (typeof (baseDb as any).withSession === 'function') {
    try {
      const session = (baseDb as any).withSession('first-unconstrained');
      if (session && typeof session.prepare === 'function') {
        if (typeof session === 'object' && session !== baseDb) {
          sessionToParentDb.set(session as object, baseDb as unknown as object);
        }
        return session as D1Database;
      }
    } catch {
      // Fallback safely to primary DB binding if session creation is unsupported
    }
  }

  return baseDb;
}
