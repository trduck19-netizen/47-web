/**
 * Shared Adaptive Poller Backoff, Jitter & Cross-Tab Dedupe Helper (Pha 1)
 *
 * - Jittered self-scheduling delays (±15% by default) to break thundering herds.
 * - Cross-tab leader/cooldown timestamp sharing via localStorage + BroadcastChannel.
 * - Exponential backoff (2x -> 4x -> max 10 min) on HTTP 429/503 with Retry-After support.
 * - NEVER applied to active QR payment polling (3.5s) or open chat windows.
 */

export const DEFAULT_POLLER_JITTER_RATIO = 0.15;
export const DEFAULT_MAX_POLLER_BACKOFF_MS = 600_000;
export const DEFAULT_FOCUS_COOLDOWN_MS = 20_000;

export interface PollerGateOptions {
  key: string;
  baseIntervalMs: number;
  focusCooldownMs?: number;
  crossTabCooldownMs?: number;
  maxBackoffMs?: number;
  jitterRatio?: number;
  channelName?: string;
}

export interface PollerGateState {
  lastRunAt: number;
  backoffUntil: number;
  consecutiveBackoffs: number;
}

export type RetryResponseLike =
  | {
      status?: number;
      headers?: { get(name: string): string | null } | null;
    }
  | string
  | number
  | null
  | undefined;

export interface AdaptivePollerGate {
  canRun(params?: { nowMs?: number; force?: boolean; isFocusEvent?: boolean }): boolean;
  markRun(nowMs?: number): void;
  recordSuccess(nowMs?: number): void;
  recordBackoff(resOrRetryAfter?: RetryResponseLike, nowMs?: number): number;
  getNextDelayMs(nowMs?: number, randomFn?: () => number): number;
  getState(): PollerGateState;
  dispose(): void;
}

export function computeJitteredIntervalMs(
  baseMs: number,
  jitterRatio: number = DEFAULT_POLLER_JITTER_RATIO,
  randomFn: () => number = Math.random
): number {
  const safeBase = Math.max(1000, Math.round(Number(baseMs) || 60_000));
  const safeJitter = Math.max(0, Math.min(0.5, Number(jitterRatio) || 0));
  if (safeJitter === 0) return safeBase;
  const roll = Number(randomFn());
  const normalizedRoll = Number.isFinite(roll) ? Math.max(0, Math.min(1, roll)) : 0.5;
  const factor = 1 + (normalizedRoll * 2 - 1) * safeJitter;
  return Math.max(1000, Math.round(safeBase * factor));
}

export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const numericSeconds = Number(trimmed);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.round(numericSeconds * 1000);
  }

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    return Math.max(0, parsedDateMs - nowMs);
  }

  return null;
}

function readStoredGateState(storageKey: string): { lastRunAt: number; backoffUntil: number } {
  try {
    if (typeof localStorage === 'undefined') {
      return { lastRunAt: 0, backoffUntil: 0 };
    }
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { lastRunAt: 0, backoffUntil: 0 };
    const parsed = JSON.parse(raw);
    return {
      lastRunAt: Math.max(0, Number(parsed?.lastRunAt) || 0),
      backoffUntil: Math.max(0, Number(parsed?.backoffUntil) || 0),
    };
  } catch {
    return { lastRunAt: 0, backoffUntil: 0 };
  }
}

function writeStoredGateState(
  storageKey: string,
  lastRunAt: number,
  backoffUntil: number
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        lastRunAt: Math.max(0, Math.round(lastRunAt)),
        backoffUntil: Math.max(0, Math.round(backoffUntil)),
      })
    );
  } catch {
    // Ignore storage quota/SSR unavailability
  }
}

export function createAdaptivePollerGate(options: PollerGateOptions): AdaptivePollerGate {
  const baseIntervalMs = Math.max(1000, Math.round(options.baseIntervalMs));
  const focusCooldownMs = Math.max(1000, Math.round(options.focusCooldownMs ?? DEFAULT_FOCUS_COOLDOWN_MS));
  const crossTabCooldownMs = Math.max(
    focusCooldownMs,
    Math.round(options.crossTabCooldownMs ?? Math.floor(baseIntervalMs * 0.5))
  );
  const maxBackoffMs = Math.max(baseIntervalMs, Math.round(options.maxBackoffMs ?? DEFAULT_MAX_POLLER_BACKOFF_MS));
  const jitterRatio = options.jitterRatio ?? DEFAULT_POLLER_JITTER_RATIO;
  const storageKey = `pine_poller_gate_${options.key}`;
  const channelName = options.channelName || 'pine_poller_sync';

  let lastRunAt = 0;
  let backoffUntil = 0;
  let consecutiveBackoffs = 0;
  let channel: BroadcastChannel | null = null;
  let channelInitialized = false;

  const ensureChannel = () => {
    if (channelInitialized) return channel;
    channelInitialized = true;
    try {
      if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(channelName);
        if (typeof (ch as any).unref === 'function') {
          (ch as any).unref();
        }
        ch.onmessage = (event: MessageEvent) => {
          const data = event?.data;
          if (!data || data.type !== 'poller_gate_sync' || data.key !== options.key) return;
          const msgLast = Math.max(0, Number(data.lastRunAt) || 0);
          const msgBackoff = Math.max(0, Number(data.backoffUntil) || 0);
          if (msgLast > lastRunAt) lastRunAt = msgLast;
          if (msgBackoff > backoffUntil) backoffUntil = msgBackoff;
        };
        channel = ch;
      }
    } catch {
      channel = null;
    }
    return channel;
  };

  const syncFromStorage = () => {
    ensureChannel();
    const stored = readStoredGateState(storageKey);
    if (stored.lastRunAt > lastRunAt) {
      lastRunAt = stored.lastRunAt;
    }
    if (stored.backoffUntil > backoffUntil) {
      backoffUntil = stored.backoffUntil;
    }
  };

  const broadcastState = () => {
    writeStoredGateState(storageKey, lastRunAt, backoffUntil);
    try {
      const ch = ensureChannel();
      if (ch) {
        ch.postMessage({
          type: 'poller_gate_sync',
          key: options.key,
          lastRunAt,
          backoffUntil,
        });
      }
    } catch {
      // Ignore closed channel or serialization error
    }
  };

  return {
    canRun(params = {}): boolean {
      const nowMs = params.nowMs ?? Date.now();
      if (params.force) return true;

      syncFromStorage();
      if (nowMs < backoffUntil) {
        return false;
      }

      if (params.isFocusEvent) {
        return lastRunAt === 0 || nowMs - lastRunAt >= focusCooldownMs;
      }

      return lastRunAt === 0 || nowMs - lastRunAt >= crossTabCooldownMs;
    },

    markRun(nowMs: number = Date.now()): void {
      syncFromStorage();
      if (nowMs > lastRunAt) {
        lastRunAt = nowMs;
      }
      broadcastState();
    },

    recordSuccess(nowMs: number = Date.now()): void {
      consecutiveBackoffs = 0;
      backoffUntil = 0;
      if (nowMs > lastRunAt) {
        lastRunAt = nowMs;
      }
      broadcastState();
    },

    recordBackoff(resOrRetryAfter?: RetryResponseLike, nowMs: number = Date.now()): number {
      syncFromStorage();
      consecutiveBackoffs = Math.min(consecutiveBackoffs + 1, 6);
      const expMultiplier = Math.pow(2, Math.min(consecutiveBackoffs, 4));
      const expDelayMs = Math.min(maxBackoffMs, Math.round(baseIntervalMs * expMultiplier));

      let retryAfterMs: number | null = null;
      if (typeof resOrRetryAfter === 'number' && Number.isFinite(resOrRetryAfter) && resOrRetryAfter >= 0) {
        retryAfterMs = Math.round(resOrRetryAfter);
      } else if (typeof resOrRetryAfter === 'string') {
        retryAfterMs = parseRetryAfterMs(resOrRetryAfter, nowMs);
      } else if (resOrRetryAfter && typeof resOrRetryAfter === 'object' && resOrRetryAfter.headers) {
        retryAfterMs = parseRetryAfterMs(resOrRetryAfter.headers.get('Retry-After'), nowMs);
      }

      const appliedDelayMs = Math.min(
        maxBackoffMs,
        retryAfterMs !== null ? Math.max(expDelayMs, retryAfterMs) : expDelayMs
      );

      backoffUntil = Math.max(backoffUntil, nowMs + appliedDelayMs);
      if (nowMs > lastRunAt) {
        lastRunAt = nowMs;
      }
      broadcastState();
      return appliedDelayMs;
    },

    getNextDelayMs(nowMs: number = Date.now(), randomFn: () => number = Math.random): number {
      syncFromStorage();
      const jittered = computeJitteredIntervalMs(baseIntervalMs, jitterRatio, randomFn);
      if (backoffUntil > nowMs) {
        return Math.max(jittered, backoffUntil - nowMs);
      }
      return jittered;
    },

    getState(): PollerGateState {
      syncFromStorage();
      return {
        lastRunAt,
        backoffUntil,
        consecutiveBackoffs,
      };
    },

    dispose(): void {
      if (channel) {
        try {
          channel.close();
        } catch {
          // Ignore
        }
        channel = null;
      }
    },
  };
}

export const balancePollerGate = createAdaptivePollerGate({
  key: 'auth_me_balance',
  baseIntervalMs: 90_000,
  focusCooldownMs: 15_000,
  crossTabCooldownMs: 30_000,
});

export const syncLitePollerGate = createAdaptivePollerGate({
  key: 'sync_lite',
  baseIntervalMs: 120_000,
  focusCooldownMs: 25_000,
  crossTabCooldownMs: 45_000,
});

export const homepageSectionsPollerGate = createAdaptivePollerGate({
  key: 'homepage_sections',
  baseIntervalMs: 120_000,
  focusCooldownMs: 25_000,
  crossTabCooldownMs: 45_000,
});

export const marketingPollerGate = createAdaptivePollerGate({
  key: 'marketing_metrics',
  baseIntervalMs: 120_000,
  focusCooldownMs: 30_000,
  crossTabCooldownMs: 45_000,
});

export function resetSharedPollerGatesForTest(): void {
  const now = Date.now();
  balancePollerGate.recordSuccess(0);
  syncLitePollerGate.recordSuccess(0);
  homepageSectionsPollerGate.recordSuccess(0);
  marketingPollerGate.recordSuccess(0);
  void now;
}
