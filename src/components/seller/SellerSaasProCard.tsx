import React, { useCallback, useEffect, useState } from 'react';
import { Crown, HardDrive, Sparkles, Copy, Check, RefreshCw, AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface SaasVoucherItem {
  code: string;
  discount_pct: number;
  max_discount_core: number;
  max_uses: number;
  used_count: number;
  expires_at?: string | null;
}

interface SaasStatusResponse {
  success: boolean;
  saas_billing_enabled: boolean;
  plan_tier: string;
  pro_active: boolean;
  saas_plan_expires_at: string | null;
  bounty_priority_alerts: boolean;
  r2_used_bytes: number;
  r2_quota_bytes: number;
  free_quota_bytes: number;
  pro_quota_bytes: number;
  pro_monthly_price_vnd: number;
  pro_duration_days: number;
  vouchers: SaasVoucherItem[];
}

interface SaasPaymentInstructions {
  configured: boolean;
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  amount_vnd: number;
  payment_memo: string;
  vietqr_payload: string | null;
  qr_url: string | null;
}

interface PendingInvoice {
  id: string;
  invoice_code: string;
  amount_vnd: number;
  expires_at: string;
  payment_instructions?: SaasPaymentInstructions | null;
}

interface SellerSaasProCardProps {
  getHeaders: () => Record<string, string>;
}

function formatBytesHuman(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

export const SellerSaasProCard: React.FC<SellerSaasProCardProps> = ({ getHeaders }) => {
  const { t, language, formatCurrency, formatNumber } = useLanguage();
  const [data, setData] = useState<SaasStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [upgrading, setUpgrading] = useState<boolean>(false);
  const [invoice, setInvoice] = useState<PendingInvoice | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seller/saas/status', { headers: getHeaders() });
      const json = (await res.json()) as SaasStatusResponse & { error?: string };
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || t('sellerSaas.loadError'));
      } else {
        setData(json);
      }
    } catch {
      setErrorMsg(t('sellerSaas.loadError'));
    } finally {
      setLoading(false);
    }
  }, [getHeaders, t]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleUpgrade = async () => {
    setUpgrading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seller/saas/upgrade', {
        method: 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        success?: boolean;
        invoice?: PendingInvoice;
        payment_instructions?: SaasPaymentInstructions;
        error?: string;
      };
      if (!res.ok || !json.success || !json.invoice) {
        setErrorMsg(json.error || t('sellerSaas.upgradeError'));
      } else {
        setInvoice({
          ...json.invoice,
          payment_instructions: json.payment_instructions || null,
        });
      }
    } catch {
      setErrorMsg(t('sellerSaas.upgradeError'));
    } finally {
      setUpgrading(false);
    }
  };

  const handleCopy = (value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedCode(value);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const usedBytes = Number(data?.r2_used_bytes || 0);
  const quotaBytes = Math.max(1, Number(data?.r2_quota_bytes || 209715200));
  const usedPct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));
  const isPro = Boolean(data?.pro_active);

  return (
    <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 max-w-3xl">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Crown className={`w-5 h-5 ${isPro ? 'text-amber-500' : 'text-indigo-500'}`} />
            <span>{t('sellerSaas.title')}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                isPro
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {isPro ? t('sellerSaas.tierPro') : t('sellerSaas.tierFree')}
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {t('sellerSaas.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
          title={t('sellerSaas.refreshBtn')}
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {data && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <HardDrive className="w-4 h-4 text-sky-500" />
                <span>{t('sellerSaas.storageLabel')}</span>
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {formatBytesHuman(usedBytes)} / {formatBytesHuman(quotaBytes)} ({usedPct}%)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  usedPct >= 90 ? 'bg-rose-500' : usedPct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${usedPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{t('sellerSaas.zeroCommissionNote')}</span>
              {data.saas_plan_expires_at && (
                <span>
                  {t('sellerSaas.expiresLabel')}: {new Date(data.saas_plan_expires_at).toLocaleDateString(getStorefrontLocaleTag(language))}
                </span>
              )}
            </div>
          </div>

          {data.vouchers.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>{t('sellerSaas.proVouchersTitle')}</span>
              </div>
              <div className="space-y-1.5">
                {data.vouchers.map((v) => (
                  <div
                    key={v.code}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                        {v.code}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        {t('sellerSaas.voucherDetail', {
                          pct: String(v.discount_pct),
                          used: String(v.used_count),
                          max: String(v.max_uses),
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(v.code)}
                      className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedCode === v.code ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedCode === v.code ? t('sellerSaas.copied') : t('sellerSaas.copyCode')}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {invoice && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2.5 text-xs">
              <div className="font-bold text-emerald-900 dark:text-emerald-200">{t('sellerSaas.invoiceReadyTitle')}</div>
              {invoice.payment_instructions?.configured ? (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-start">
                  <div className="space-y-1.5">
                    {invoice.payment_instructions.bank_name && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300">{t('sellerSaasExt.bankLabel')}:</span>
                        <span className="font-bold text-slate-900 dark:text-white">{invoice.payment_instructions.bank_name}</span>
                      </div>
                    )}
                    {invoice.payment_instructions.account_number && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300">{t('sellerSaasExt.accountNumberLabel')}:</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(invoice.payment_instructions!.account_number!)}
                          className="font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-slate-900 dark:text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{invoice.payment_instructions.account_number}</span>
                          {copiedCode === invoice.payment_instructions.account_number ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>
                    )}
                    {invoice.payment_instructions.account_holder && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300">{t('sellerSaasExt.accountHolderLabel')}:</span>
                        <span className="font-semibold text-slate-900 dark:text-white">{invoice.payment_instructions.account_holder}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-700 dark:text-slate-300">{t('sellerSaas.memoLabel')}:</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(invoice.invoice_code)}
                        className="font-mono font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{invoice.invoice_code}</span>
                        {copiedCode === invoice.invoice_code ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      {t('sellerSaas.amountLabel')}: {formatCurrency(invoice.amount_vnd)}
                    </div>
                  </div>
                  {invoice.payment_instructions.qr_url && (
                    <div className="flex flex-col items-center gap-1 bg-white p-2 rounded-xl border border-emerald-200 dark:border-emerald-700 shrink-0">
                      <img
                        src={invoice.payment_instructions.qr_url}
                        alt={invoice.invoice_code}
                        className="w-32 h-32 object-contain"
                      />
                      <span className="text-[10px] text-slate-600">{t('sellerSaasExt.qrScanHint')}</span>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300">{t('sellerSaas.memoLabel')}:</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(invoice.invoice_code)}
                      className="font-mono font-bold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>{invoice.invoice_code}</span>
                      {copiedCode === invoice.invoice_code ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t('sellerSaas.amountLabel')}: {formatCurrency(invoice.amount_vnd)}
                  </div>
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                    {t('sellerSaasExt.bankNotConfigured')}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {data.saas_billing_enabled
                ? t('sellerSaas.proBenefitsSummary', { price: formatNumber(data.pro_monthly_price_vnd) })
                : t('sellerSaas.billingPausedNote')}
            </div>
            <button
              type="button"
              onClick={handleUpgrade}
              disabled={upgrading || !data.saas_billing_enabled}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{upgrading ? t('sellerSaas.creatingInvoice') : t('sellerSaas.upgradeBtn')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerSaasProCard;
