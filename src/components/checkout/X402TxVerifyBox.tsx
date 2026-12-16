import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface X402TxVerifyBoxProps {
  parentOrderId: string;
  sellerId?: string;
  payCurrency?: string | null;
  getHeaders: () => Record<string, string>;
  onVerified?: (data: any) => void;
}

export const X402TxVerifyBox: React.FC<X402TxVerifyBoxProps> = ({
  parentOrderId,
  sellerId,
  payCurrency,
  getHeaders,
  onVerified,
}) => {
  const { t } = useLanguage();
  const [txHash, setTxHash] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = txHash.trim();
    setErrorMsg('');
    setSuccessMsg('');
    if (!cleaned) {
      setErrorMsg(t('x402Verify.errEmpty'));
      return;
    }
    if (!/^0x[0-9a-fA-F]{64}$/.test(cleaned)) {
      setErrorMsg(t('x402Verify.errInvalidHash'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(parentOrderId)}/x402-verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getHeaders(),
        },
        body: JSON.stringify({
          tx_hash: cleaned,
          seller_id: sellerId || undefined,
          network: payCurrency || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('x402Verify.errFailed'));
        return;
      }
      setSuccessMsg(t('x402Verify.successMsg'));
      if (onVerified) onVerified(data);
    } catch {
      setErrorMsg(t('x402Verify.errFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 space-y-2 text-left"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        <span>{t('x402Verify.title')}</span>
      </div>
      <div className="flex flex-col sm:flex-row gap-1.5">
        <input
          type="text"
          value={txHash}
          onChange={(e) => setTxHash(e.target.value)}
          placeholder={t('x402Verify.placeholder')}
          disabled={submitting}
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-[11px] focus:outline-none focus:border-amber-500"
        />
        <button
          type="submit"
          disabled={submitting || !txHash.trim()}
          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
        >
          {submitting ? (
            <>
              <RefreshCw className="w-3 h-3 animate-spin" />
              <span>{t('x402Verify.verifyingBtn')}</span>
            </>
          ) : (
            <span>{t('x402Verify.submitBtn')}</span>
          )}
        </button>
      </div>
      {errorMsg && (
        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}
      {successMsg && (
        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{successMsg}</span>
        </p>
      )}
    </form>
  );
};
