import { useCallback, useEffect, useState } from 'react';
import type { ClientShopRiskSummary } from '../components/ShopRiskBanner';

const emptyRisks: Record<string, ClientShopRiskSummary> = Object.create(null);

const emptyProductSellers: Record<string, string> = Object.create(null);

const RISK_CACHE_TTL_MS = 60_000;
const PREFETCH_TIMEOUT_MS = 8_000;

interface RiskCacheEntry {
  risks: Record<string, ClientShopRiskSummary>;
  productSellers: Record<string, string>;
  expiresAt: number;
}

const riskResponseCache = new Map<string, RiskCacheEntry>();
const inFlightRiskRequests = new Map<
  string,
  {
    promise: Promise<{ risks: Record<string, ClientShopRiskSummary>; productSellers: Record<string, string> }>;
    controller: AbortController;
  }
>();
let cacheGeneration = 0;
let fetchStartSeq = 0;
const latestAppliedSeqByKey = new Map<string, number>();

function raceWithAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new Error('Shop risk request aborted'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error('Shop risk request aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function buildCacheKey(sellerKey: string, productKey: string): string {
  return `s:${sellerKey}|p:${productKey}`;
}

export function clearShopRiskCache(): void {
  cacheGeneration += 1;
  riskResponseCache.clear();
  for (const entry of inFlightRiskRequests.values()) {
    try {
      entry.controller.abort();
    } catch {}
  }
  inFlightRiskRequests.clear();
  latestAppliedSeqByKey.clear();
}

export function invalidateShopRiskCache(sellerKey: string, productKey = ''): void {
  cacheGeneration += 1;
  const compositeKey = buildCacheKey(sellerKey, productKey);
  const existing = riskResponseCache.get(compositeKey);
  riskResponseCache.delete(compositeKey);
  const existingInFlight = inFlightRiskRequests.get(compositeKey);
  if (existingInFlight) {
    try {
      existingInFlight.controller.abort();
    } catch {}
    inFlightRiskRequests.delete(compositeKey);
  }

  const sellersToClear = new Set<string>();
  for (const sid of String(sellerKey || '').split(',')) {
    const clean = sid.trim();
    if (clean) sellersToClear.add(clean);
  }
  if (existing) {
    for (const sid of Object.keys(existing.risks || {})) {
      if (sid) sellersToClear.add(sid);
    }
    for (const sid of Object.values(existing.productSellers || {})) {
      if (sid) sellersToClear.add(sid);
    }
  }
  for (const sid of sellersToClear) {
    riskResponseCache.delete(buildCacheKey(sid, ''));
  }
}

export function getCachedShopRisk(
  sellerKey: string,
  productKey = '',
  now = Date.now()
): { risks: Record<string, ClientShopRiskSummary>; productSellers: Record<string, string> } | null {
  const entry = riskResponseCache.get(buildCacheKey(sellerKey, productKey));
  if (!entry || entry.expiresAt <= now) return null;
  return { risks: entry.risks, productSellers: entry.productSellers };
}

export async function fetchShopRiskBatches(params: {
  sellerKey: string;
  productKey?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  bypassCache?: boolean;
}): Promise<{ risks: Record<string, ClientShopRiskSummary>; productSellers: Record<string, string> }> {
  const sellerKey = params.sellerKey || '';
  const productKey = params.productKey || '';
  const fetchFn = params.fetchImpl || fetch;

  const cacheKey = buildCacheKey(sellerKey, productKey);

  if (!params.bypassCache) {
    const cached = getCachedShopRisk(sellerKey, productKey);
    if (cached) return cached;
    if (!params.fetchImpl) {
      const inFlight = inFlightRiskRequests.get(cacheKey);
      if (inFlight) return raceWithAbortSignal(inFlight.promise, params.signal);
    }
  }

  const startGeneration = cacheGeneration;
  const startSeq = ++fetchStartSeq;

  const runFetch = async (effectiveSignal?: AbortSignal) => {
    const batchesFor = (key: string, param: 'seller_ids' | 'product_ids') => {
      const ids = [...new Set(key.split(',').filter(Boolean))];
      return Array.from({ length: Math.ceil(ids.length / 50) }, (_, index) => ({
        param,
        ids: ids.slice(index * 50, (index + 1) * 50),
      }));
    };

    const batches = await Promise.all(
      [...batchesFor(sellerKey, 'seller_ids'), ...batchesFor(productKey, 'product_ids')].map(async ({ param, ids }) => {
        const response = await fetchFn(
          `/api/marketplace/shop-risk?${param}=${encodeURIComponent(ids.join(','))}`,
          { signal: effectiveSignal, cache: 'no-store' }
        );
        if (!response.ok) throw new Error(`Shop risk request failed (${response.status})`);
        const data: any = await response.json();
        const productSellers: Record<string, string> = param === 'product_ids' ? data.product_sellers : emptyProductSellers;
        const expectedSellers = param === 'product_ids' ? Object.values(productSellers ?? {}) : ids;
        if (
          !data.success ||
          (param === 'product_ids' && (!productSellers || typeof productSellers !== 'object')) ||
          !expectedSellers.every((id) => data.risks?.[id]?.seller_id === id)
        ) {
          throw new Error('Incomplete shop risk response');
        }
        return { risks: data.risks as Record<string, ClientShopRiskSummary>, productSellers };
      })
    );

    const merged = {
      risks: Object.assign(Object.create(null), ...batches.map((batch) => batch.risks)) as Record<string, ClientShopRiskSummary>,
      productSellers: Object.assign(Object.create(null), ...batches.map((batch) => batch.productSellers)) as Record<string, string>,
    };

    // Guard against stale detached prefetch overwriting newer invalidated or revalidated cache entries
    const prevAppliedSeq = latestAppliedSeqByKey.get(cacheKey) || 0;
    if (startGeneration === cacheGeneration && startSeq >= prevAppliedSeq) {
      latestAppliedSeqByKey.set(cacheKey, startSeq);
      const expiresAt = Date.now() + RISK_CACHE_TTL_MS;
      riskResponseCache.set(cacheKey, {
        ...merged,
        expiresAt,
      });

      // Populate individual per-seller cache keys (`s:<sid>|p:`) so a batched prefetchShopRisk('sel_1,sel_2,...')
      // serves synchronous 0ms hits for single-seller lookups like getCachedShopRisk(realSellerId).
      for (const [sid, summary] of Object.entries(merged.risks)) {
        if (!sid || !summary) continue;
        const singleKey = buildCacheKey(sid, '');
        const prevSingleSeq = latestAppliedSeqByKey.get(singleKey) || 0;
        if (startSeq < prevSingleSeq) continue;
        latestAppliedSeqByKey.set(singleKey, startSeq);
        const singleRisks: Record<string, ClientShopRiskSummary> = Object.create(null);
        singleRisks[sid] = summary;
        riskResponseCache.set(singleKey, {
          risks: singleRisks,
          productSellers: emptyProductSellers,
          expiresAt,
        });
      }
    }

    return merged;
  };

  if (params.fetchImpl || params.signal) {
    return runFetch(params.signal);
  }

  const sharedController = new AbortController();
  const sharedTimeout = setTimeout(() => sharedController.abort(), PREFETCH_TIMEOUT_MS);
  const sharedPromise = runFetch(sharedController.signal).finally(() => {
    clearTimeout(sharedTimeout);
    const cur = inFlightRiskRequests.get(cacheKey);
    if (cur && cur.promise === sharedPromise) {
      inFlightRiskRequests.delete(cacheKey);
    }
  });
  inFlightRiskRequests.set(cacheKey, { promise: sharedPromise, controller: sharedController });
  return sharedPromise;
}

/**
 * Prefetch shop risk in background (e.g., when cart items exist before opening CartDrawerModal)
 * Eliminates B12 "Đang kiểm tra trạng thái an toàn..." lag on drawer open while keeping fail-closed behavior.
 */
export function prefetchShopRisk(sellerKey: string, productKey = ''): void {
  if (!sellerKey && !productKey) return;
  if (getCachedShopRisk(sellerKey, productKey)) return;
  void fetchShopRiskBatches({ sellerKey, productKey }).catch(() => {});
}

export function useShopRiskCheck(sellerKey: string, productKey = '') {
  const enabled = Boolean(sellerKey || productKey);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    invalidateShopRiskCache(sellerKey, productKey);
    setAttempt((value) => value + 1);
  }, [sellerKey, productKey]);

  const [result, setResult] = useState<{
    sellerKey: string;
    productKey: string;
    attempt: number;
    risks: Record<string, ClientShopRiskSummary> | null;
    productSellers: Record<string, string>;
  } | null>(() => {
    if (!enabled) return null;
    const cached = getCachedShopRisk(sellerKey, productKey);
    return cached ? { sellerKey, productKey, attempt: 0, ...cached } : null;
  });

  useEffect(() => {
    if (!enabled) {
      setResult(null);
      return;
    }

    // True SWR (Stale-While-Revalidate) for B12:
    // 1. If a recent prefetched entry exists on attempt === 0, render it immediately (0 spinner flash).
    // 2. Always revalidate fresh from /api/marketplace/shop-risk in the background so tier escalations
    //    (CAUTION -> HIGH -> BLOCKED on reopen) or backend failures (fail-closed ShopRiskRetry) take effect immediately.
    const cached = attempt === 0 ? getCachedShopRisk(sellerKey, productKey) : null;
    if (cached) {
      setResult({ sellerKey, productKey, attempt, ...cached });
    } else {
      setResult(null);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let active = true;

    const existingInFlight =
      attempt === 0 && !cached ? inFlightRiskRequests.get(buildCacheKey(sellerKey, productKey)) : undefined;

    const requestPromise = existingInFlight
      ? raceWithAbortSignal(existingInFlight.promise, controller.signal)
      : fetchShopRiskBatches({
          sellerKey,
          productKey,
          signal: controller.signal,
          bypassCache: true,
        });

    requestPromise.then(
      (data) => {
        if (active) {
          setResult({
            sellerKey,
            productKey,
            attempt,
            risks: data.risks,
            productSellers: data.productSellers,
          });
        }
      },
      () => {
        if (active) {
          invalidateShopRiskCache(sellerKey, productKey);
          setResult({ sellerKey, productKey, attempt, risks: null, productSellers: emptyProductSellers });
        }
      }
    ).finally(() => {
      clearTimeout(timeout);
      controller.abort();
    });

    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [sellerKey, productKey, attempt, enabled]);

  const current =
    enabled && result?.sellerKey === sellerKey && result.productKey === productKey && result.attempt === attempt
      ? result
      : null;
  return {
    risks: current?.risks ?? emptyRisks,
    productSellers: current?.productSellers ?? emptyProductSellers,
    checking: Boolean(enabled && !current),
    failed: Boolean(current && !current.risks),
    retry,
  };
}
