import { useCallback, useEffect, useState } from 'react';
import type { ClientShopRiskSummary } from '../components/ShopRiskBanner';

const emptyRisks: Record<string, ClientShopRiskSummary> = Object.create(null);

const emptyProductSellers: Record<string, string> = Object.create(null);

export function useShopRiskCheck(sellerKey: string, productKey = '') {
  const enabled = Boolean(sellerKey || productKey);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const [result, setResult] = useState<{
    sellerKey: string;
    productKey: string;
    attempt: number;
    risks: Record<string, ClientShopRiskSummary> | null;
    productSellers: Record<string, string>;
  } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!enabled) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let active = true;
    const batchesFor = (key: string, param: 'seller_ids' | 'product_ids') => {
      const ids = [...new Set(key.split(',').filter(Boolean))];
      return Array.from({ length: Math.ceil(ids.length / 50) }, (_, index) =>
        ({ param, ids: ids.slice(index * 50, (index + 1) * 50) })
      );
    };

    Promise.all([...batchesFor(sellerKey, 'seller_ids'), ...batchesFor(productKey, 'product_ids')].map(async ({ param, ids }) => {
      const response = await fetch(
        `/api/marketplace/shop-risk?${param}=${encodeURIComponent(ids.join(','))}`,
        { signal: controller.signal, cache: 'no-store' }
      );
      if (!response.ok) throw new Error('Shop risk request failed');
      const data = await response.json();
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
    })).then(
      (batches) => {
        if (active) setResult({
          sellerKey, productKey, attempt,
          risks: Object.assign(Object.create(null), ...batches.map((batch) => batch.risks)),
          productSellers: Object.assign(Object.create(null), ...batches.map((batch) => batch.productSellers)),
        });
      },
      () => {
        if (active) setResult({ sellerKey, productKey, attempt, risks: null, productSellers: emptyProductSellers });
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

  const current = enabled && result?.sellerKey === sellerKey && result.productKey === productKey && result.attempt === attempt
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
