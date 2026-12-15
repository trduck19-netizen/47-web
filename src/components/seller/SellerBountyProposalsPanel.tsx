import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, Send, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { formatCurrency } from '../../utils/formatUtils';

interface SellerBountyProposalsPanelProps {
  getHeaders: () => Record<string, string>;
  products: any[];
}

export const SellerBountyProposalsPanel: React.FC<SellerBountyProposalsPanelProps> = ({
  getHeaders,
  products,
}) => {
  const { t, language } = useLanguage();
  const [bounties, setBounties] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedProdByBounty, setSelectedProdByBounty] = useState<Record<string, string>>({});
  const [priceByBounty, setPriceByBounty] = useState<Record<string, string>>({});
  const [noteByBounty, setNoteByBounty] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  const eligibleProducts = products.filter(
    (p) =>
      String(p?.status || '').toUpperCase() === 'APPROVED' &&
      Number(p?.is_paused || 0) !== 1 &&
      String(p?.fulfillment_mode || '').toUpperCase() !== 'EXTERNAL_LINK'
  );

  const fetchBountyFeed = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/bounties?seller_feed=1', {
        headers: getHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && Array.isArray(data.bounties)) {
        setBounties(data.bounties);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    fetchBountyFeed();
  }, [fetchBountyFeed]);

  const handleSubmitProposal = async (bounty: any) => {
    const bountyId = String(bounty.id);
    const chosenProductId = selectedProdByBounty[bountyId] || eligibleProducts[0]?.id || '';
    const chosenPrice = Number(priceByBounty[bountyId] || bounty.budget_max_core || 0);
    const noteClean = (noteByBounty[bountyId] || '').trim();

    if (!chosenProductId) return;
    setSubmittingId(bountyId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/bounties/${encodeURIComponent(bountyId)}/proposals`, {
        method: 'POST',
        headers: {
          ...getHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          product_id: chosenProductId,
          offered_price_core: chosenPrice,
          note_clean: noteClean,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || t('bounty.createError'));
        return;
      }
      setSuccessMsg(t('bounty.sellerProposalSubmitted'));
      await fetchBountyFeed();
    } catch {
      setErrorMsg(t('bounty.createError'));
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#ee4d2d]" />
            <span>{t('bounty.sellerPanelTitle')}</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t('bounty.sellerPanelSubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={fetchBountyFeed}
          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 self-start cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('bounty.refreshBtn')}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">{t('common.loading')}</div>
      ) : bounties.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
          {t('bounty.sellerEmptyFeed')}
        </div>
      ) : (
        <div className="space-y-3">
          {bounties.map((b) => {
            const bid = String(b.id);
            const alreadyProposed = Boolean(b.my_proposal_id);
            return (
              <div
                key={bid}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">{b.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('bounty.budgetCap').replace('{amount}', formatCurrency(Number(b.budget_max_core || 0), language))}
                    </div>
                  </div>
                  {alreadyProposed && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                      {t('bounty.sellerAlreadyProposed')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">{b.requirements_clean}</p>

                {!alreadyProposed && eligibleProducts.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <select
                      value={selectedProdByBounty[bid] || eligibleProducts[0]?.id || ''}
                      onChange={(e) => setSelectedProdByBounty((prev) => ({ ...prev, [bid]: e.target.value }))}
                      aria-label={t('bounty.sellerSelectProduct')}
                      className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    >
                      {eligibleProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatCurrency(Number(p.price_core || 0), language)})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={Number(b.budget_max_core || 1000000)}
                      value={priceByBounty[bid] ?? String(b.budget_max_core || '')}
                      onChange={(e) => setPriceByBounty((prev) => ({ ...prev, [bid]: e.target.value }))}
                      aria-label={t('bounty.sellerOfferPrice')}
                      className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                    <input
                      type="text"
                      maxLength={300}
                      value={noteByBounty[bid] || ''}
                      onChange={(e) => setNoteByBounty((prev) => ({ ...prev, [bid]: e.target.value }))}
                      placeholder={t('bounty.sellerOfferNotePlaceholder')}
                      aria-label={t('bounty.sellerOfferNote')}
                      className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                    />
                    <button
                      type="button"
                      disabled={submittingId === bid}
                      onClick={() => handleSubmitProposal(b)}
                      className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-[#ee4d2d] text-white text-xs font-bold flex items-center justify-center gap-1 hover:opacity-90 disabled:opacity-60 cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>{t('bounty.sellerSubmitProposalBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
