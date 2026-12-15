import React, { useEffect, useRef, useState, useCallback } from 'react';
import { X, Sparkles, ShieldAlert, CheckCircle2, Trash2, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { formatCurrency } from '../../utils/formatUtils';

interface BuyerBountyModalProps {
  isOpen: boolean;
  initialQuery?: string;
  initialCategory?: string;
  currentUser: { id?: string } | null;
  onClose: () => void;
  onOpenAuth: () => void;
  onShowToast: (message: string, typeOrDesc?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onOrderCreated?: (parentOrderId: string) => void;
}

function readAuthToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  } catch {
    return '';
  }
}

export const BuyerBountyModal: React.FC<BuyerBountyModalProps> = ({
  isOpen,
  initialQuery = '',
  initialCategory = 'digital',
  currentUser,
  onClose,
  onOpenAuth,
  onShowToast,
  onOrderCreated,
}) => {
  const { t, language } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [activeTab, setActiveTab] = useState<'create' | 'mine'>('create');
  const [title, setTitle] = useState(initialQuery);
  const [categoryId, setCategoryId] = useState(initialCategory && initialCategory !== 'all' ? initialCategory : 'digital');
  const [budgetMaxCore, setBudgetMaxCore] = useState('100000');
  const [formatHint, setFormatHint] = useState('');
  const [requirements, setRequirements] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [myBounties, setMyBounties] = useState<any[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);
  const [selectingProposalId, setSelectingProposalId] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {}
      }
      setTitle(initialQuery || '');
      setCategoryId(initialCategory && initialCategory !== 'all' ? initialCategory : 'digital');
      setErrorMsg(null);
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen, initialQuery, initialCategory]);

  const fetchMyBounties = useCallback(async () => {
    const token = readAuthToken();
    if (!currentUser || !token) {
      setMyBounties([]);
      return;
    }
    setLoadingMine(true);
    try {
      const res = await fetch('/api/bounties?mine=1', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && Array.isArray(data.bounties)) {
        setMyBounties(data.bounties);
      }
    } catch {
    } finally {
      setLoadingMine(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (isOpen && activeTab === 'mine' && currentUser) {
      fetchMyBounties();
    }
  }, [isOpen, activeTab, currentUser, fetchMyBounties]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = readAuthToken();
    if (!currentUser || !token) {
      setErrorMsg(t('bounty.loginRequired'));
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/bounties', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          category_id: categoryId,
          budget_max_core: Number(budgetMaxCore || 0),
          required_format_hint: formatHint.trim() || undefined,
          requirements_clean: requirements.trim(),
          source_zero_query: initialQuery.trim() || undefined,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || t('bounty.createError'));
        return;
      }
      onShowToast(t('bounty.createSuccess'), 'success');
      setRequirements('');
      setFormatHint('');
      setActiveTab('mine');
      await fetchMyBounties();
    } catch {
      setErrorMsg(t('bounty.createError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelBounty = async (bountyId: string) => {
    const token = readAuthToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/bounties/${encodeURIComponent(bountyId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await fetchMyBounties();
      }
    } catch {}
  };

  const handleAcceptAndCheckout = async (bountyId: string, proposal: any) => {
    const token = readAuthToken();
    if (!token) {
      onOpenAuth();
      return;
    }
    setSelectingProposalId(String(proposal.id));
    setErrorMsg(null);
    try {
      const quoteRes = await fetch(
        `/api/bounties/${encodeURIComponent(bountyId)}/proposals/${encodeURIComponent(proposal.id)}/quote`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const quoteData: any = await quoteRes.json().catch(() => ({}));
      if (!quoteRes.ok || !quoteData?.success || !quoteData?.bounty_quote_token) {
        setErrorMsg(quoteData?.error || t('bounty.createError'));
        return;
      }

      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bounty_quote_token: quoteData.bounty_quote_token,
          items: [{ product_id: proposal.product_id, quantity: 1 }],
        }),
      });
      const orderData: any = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData?.success) {
        setErrorMsg(orderData?.error || t('bounty.createError'));
        return;
      }
      const orderCode = orderData?.parent_order?.parent_order_code || orderData?.parent_order?.id || '';
      onShowToast(t('bounty.checkoutSuccess').replace('{code}', String(orderCode)), 'success');
      if (onOrderCreated && orderData?.parent_order?.id) {
        onOrderCreated(String(orderData.parent_order.id));
      }
      await fetchMyBounties();
    } catch {
      setErrorMsg(t('bounty.createError'));
    } finally {
      setSelectingProposalId(null);
    }
  };

  const renderStatusLabel = (status: string) => {
    const upper = String(status || '').toUpperCase();
    if (upper === 'MATCHED') return t('bounty.statusMatched');
    if (upper === 'COMPLETED') return t('bounty.statusCompleted');
    if (upper === 'EXPIRED') return t('bounty.statusExpired');
    if (upper === 'CANCELLED') return t('bounty.statusCancelled');
    return t('bounty.statusOpen');
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[min(95vw,680px)] max-h-[88vh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-0 shadow-2xl backdrop:bg-slate-950/60 overscroll-contain"
    >
      {isOpen && (
        <div className="flex flex-col max-h-[88vh]">
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#ee4d2d]" />
                <span>{t('bounty.modalTitle')}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t('bounty.modalSubtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 px-5 pt-3 border-b border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('create')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                activeTab === 'create'
                  ? 'border-[#ee4d2d] text-[#ee4d2d]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t('bounty.tabCreate')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mine')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                activeTab === 'mine'
                  ? 'border-[#ee4d2d] text-[#ee4d2d]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t('bounty.tabMyBounties')}
            </button>
          </div>

          <div className="p-5 overflow-y-auto space-y-4">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {activeTab === 'create' ? (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold mb-1">{t('bounty.titleLabel')}</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={t('bounty.titlePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-[#ee4d2d]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold mb-1">{t('bounty.categoryLabel')}</label>
                    <input
                      type="text"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      maxLength={64}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-[#ee4d2d]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">{t('bounty.budgetLabel')}</label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={500000000}
                      value={budgetMaxCore}
                      onChange={(e) => setBudgetMaxCore(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-[#ee4d2d]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">{t('bounty.formatHintLabel')}</label>
                  <input
                    type="text"
                    maxLength={200}
                    value={formatHint}
                    onChange={(e) => setFormatHint(e.target.value)}
                    placeholder={t('bounty.formatHintPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-[#ee4d2d]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">{t('bounty.requirementsLabel')}</label>
                  <textarea
                    required
                    minLength={5}
                    maxLength={2000}
                    rows={4}
                    value={requirements}
                    onChange={(e) => setRequirements(e.target.value)}
                    placeholder={t('bounty.requirementsPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs focus:outline-none focus:border-[#ee4d2d]"
                  />
                </div>

                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300">
                  {t('bounty.antiLeakNotice')}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 rounded-xl bg-[#ee4d2d] text-white text-xs font-bold hover:opacity-90 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? t('bounty.submittingBtn') : t('bounty.submitBtn')}
                  </button>
                </div>
              </form>
            ) : !currentUser ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('bounty.loginRequired')}</p>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="px-4 py-2 rounded-xl bg-[#ee4d2d] text-white text-xs font-bold cursor-pointer"
                >
                  {t('common.login')}
                </button>
              </div>
            ) : loadingMine ? (
              <div className="py-8 text-center text-xs text-slate-500">{t('common.loading')}</div>
            ) : myBounties.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">{t('bounty.emptyMine')}</div>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={fetchMyBounties}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t('bounty.refreshBtn')}</span>
                  </button>
                </div>
                {myBounties.map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold">{b.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {t('bounty.budgetCap').replace('{amount}', formatCurrency(Number(b.budget_max_core || 0), language))} • {t('bounty.proposalsCount').replace('{count}', String(b.proposals?.length || b.proposal_count || 0))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-800">
                          {renderStatusLabel(b.status)}
                        </span>
                        {b.status === 'OPEN' && (
                          <button
                            type="button"
                            onClick={() => handleCancelBounty(b.id)}
                            title={t('bounty.cancelBtn')}
                            className="p-1 rounded text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{b.requirements_clean}</p>

                    {Array.isArray(b.proposals) && b.proposals.length > 0 ? (
                      <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                        {b.proposals.map((prop: any) => (
                          <div
                            key={prop.id}
                            className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">
                                {prop.product_name} — {prop.seller_name}
                              </div>
                              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                                {formatCurrency(Number(prop.offered_price_core || 0), language)}
                              </div>
                              {prop.note_clean && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {prop.note_clean}
                                </div>
                              )}
                            </div>
                            {b.status === 'OPEN' && prop.status === 'PENDING' && (
                              <button
                                type="button"
                                disabled={selectingProposalId === String(prop.id)}
                                onClick={() => handleAcceptAndCheckout(b.id, prop)}
                                className="px-3 py-1.5 rounded-lg bg-[#ee4d2d] text-white text-[11px] font-bold flex items-center gap-1 shrink-0 hover:opacity-90 disabled:opacity-60 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {selectingProposalId === String(prop.id)
                                    ? t('bounty.selectingBtn')
                                    : t('bounty.selectQuoteBtn')}
                                </span>
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic">{t('bounty.noProposalsYet')}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
};
