import { useEffect, useState } from 'react';
import type { ClientShopRiskSummary } from '../components/ShopRiskBanner';

const emptyRisks: Record<string, ClientShopRiskSummary> = {};

export function useShopRiskCheck(sellerKey: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    sellerKey: string;
    attempt: number;
    risks: Record<string, ClientShopRiskSummary> | null;
  } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!sellerKey) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let active = true;
    const ids = [...new Set(sellerKey.split(','))];
    const batches = Array.from({ length: Math.ceil(ids.length / 50) }, (_, index) =>
      ids.slice(index * 50, (index + 1) * 50)
    );

    Promise.all(batches.map(async (batch) => {
      const response = await fetch(
        `/api/marketplace/shop-risk?seller_ids=${encodeURIComponent(batch.join(','))}`,
        { signal: controller.signal }
      );
      if (!response.ok) throw new Error('Shop risk request failed');
      const data = await response.json();
      if (!data.success || !batch.every((id) => data.risks?.[id]?.seller_id === id)) {
        throw new Error('Incomplete shop risk response');
      }
      return data.risks as Record<string, ClientShopRiskSummary>;
    })).then(
      (batches) => {
        if (active) setResult({ sellerKey, attempt, risks: Object.assign({}, ...batches) });
      },
      () => {
        if (active) setResult({ sellerKey, attempt, risks: null });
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
  }, [sellerKey, attempt]);

  const current = sellerKey && result?.sellerKey === sellerKey && result.attempt === attempt ? result : null;
  return {
    risks: current?.risks ?? emptyRisks,
    checking: Boolean(sellerKey && !current),
    failed: Boolean(current && !current.risks),
    retry: () => setAttempt((value) => value + 1),
  };
}
