import React, { useEffect, useId, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export interface UniversalQrSessionData {
  intent_id: string;
  parent_order_id: string;
  gateway_id: string;
  provider_code: string;
  preset_code?: string;
  display_label?: string;
  engine_type: 'LOCAL_EMVCO' | 'API_DYNAMIC_QR' | 'BALANCE_WEBHOOK' | 'SLIP_OCR';
  match_mode: 'MEMO_AND_AMOUNT' | 'EXACT_AMOUNT_ONLY' | 'API_ORDER_ID' | 'SLIP_OCR_VERIFY' | 'MANUAL_CONFIRM';
  amount_core: number;
  settlement_currency: string;
  currency_exponent: 0 | 2;
  base_minor_amount: number;
  unique_suffix_minor: number;
  payable_minor_amount: number;
  amount_formatted: string;
  payment_memo_code: string;
  qr_payload?: string | null;
  qr_image_url?: string | null;
  checkout_url?: string | null;
  public_account?: {
    bank_name?: string;
    account_number?: string;
    account_name?: string;
    account_holder?: string;
    receiving_bank_code?: string;
    bank_code?: string;
    iban?: string;
  } | null;
  expires_at: string;
}

interface UniversalQrPaymentBoxProps {
  session: UniversalQrSessionData;
  getHeaders: () => Record<string, string>;
  onPaid?: () => void;
  onManualSubmitted?: () => void;
}

function formatMinor(minor: number, exp: 0 | 2): string {
  const clean = Math.max(0, Math.round(Number(minor) || 0));
  if (exp === 0) return String(clean);
  return (clean / 100).toFixed(2);
}

async function copyText(val: string): Promise<boolean> {
  if (!val) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(val);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = val;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const UniversalQrPaymentBox: React.FC<UniversalQrPaymentBoxProps> = ({
  session,
  getHeaders,
  onPaid,
  onManualSubmitted,
}) => {
  const { t } = useLanguage();
  const slipInputId = useId();
  const fileInputId = useId();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.floor((new Date(session.expires_at).getTime() - Date.now()) / 1000))
  );
  const [proofText, setProofText] = useState<string>('');
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    const payload = String(session.qr_payload || '').trim();
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(payload, {
      width: 220,
      margin: 1,
      color: { dark: '#0b0d19', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [session.qr_payload]);

  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(session.expires_at).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [session.expires_at]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const displayAmount = session.amount_formatted || formatMinor(session.payable_minor_amount, session.currency_exponent);
  const suffixFormatted = formatMinor(session.unique_suffix_minor, session.currency_exponent);
  const showSlipForm = session.engine_type === 'SLIP_OCR' || session.match_mode === 'MANUAL_CONFIRM';

  const handleCopy = async (value: string, key: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2200);
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);
    if (slipFile && slipFile.size > 1_048_576) {
      setFeedback({ type: 'err', text: t('universalQrCheckout.fileTooLargeError') });
      return;
    }

    setSubmitting(true);
    try {
      const url = `/api/seller-orders/multi/${encodeURIComponent(session.parent_order_id)}/verify-qr-slip`;
      const baseHeaders = getHeaders();
      let res: Response;
      if (session.engine_type === 'SLIP_OCR' && slipFile) {
        const form = new FormData();
        form.append('intent_id', session.intent_id);
        if (proofText.trim()) form.append('slip_payload', proofText.trim());
        form.append('file', slipFile);
        const headersNoCt: Record<string, string> = {};
        for (const [k, v] of Object.entries(baseHeaders)) {
          if (k.toLowerCase() !== 'content-type') headersNoCt[k] = v;
        }
        res = await fetch(url, { method: 'POST', headers: headersNoCt, body: form });
      } else {
        res = await fetch(url, {
          method: 'POST',
          headers: { ...baseHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            intent_id: session.intent_id,
            ...(session.engine_type === 'SLIP_OCR'
              ? { slip_payload: proofText.trim() }
              : { proof_ref: proofText.trim() }),
          }),
        });
      }
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.status === 'PAID') {
          setFeedback({ type: 'ok', text: t('universalQrCheckout.proofPaidSuccess') });
          onPaid?.();
        } else {
          setFeedback({ type: 'ok', text: t('universalQrCheckout.proofSubmittedManual') });
          onManualSubmitted?.();
        }
      } else {
        setFeedback({ type: 'err', text: data.error || t('universalQrCheckout.connectionError') });
      }
    } catch {
      setFeedback({ type: 'err', text: t('universalQrCheckout.connectionError') });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
          <QrCode className="w-4 h-4 shrink-0" />
          <span>{session.display_label || session.provider_code}</span>
          <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-mono">
            {session.settlement_currency}
          </span>
        </div>
        <div className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-rose-600 dark:text-rose-400">
          <Clock className="w-3.5 h-3.5" />
          <span>
            {secondsLeft > 0
              ? `${t('universalQrCheckout.expiresInLabel')}: ${mins}:${secs}`
              : t('universalQrCheckout.expiredLabel')}
          </span>
        </div>
      </div>

      {(session.qr_image_url || qrDataUrl) && (
        <div className="flex justify-center">
          <div className="p-2.5 rounded-xl bg-white border border-slate-200 shadow-sm inline-block">
            <img
              src={qrDataUrl || session.qr_image_url || ''}
              alt={session.display_label || session.provider_code}
              className="w-44 h-44 object-contain"
            />
          </div>
        </div>
      )}

      {session.match_mode === 'EXACT_AMOUNT_ONLY' && session.unique_suffix_minor > 0 && (
        <div className="p-2 rounded-lg bg-amber-100/90 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-200 text-[11px] font-semibold">
          {t('universalQrCheckout.exactSuffixNotice', { suffix: `${suffixFormatted} ${session.settlement_currency}` })}
        </div>
      )}

      {session.public_account &&
        (session.public_account.bank_name || session.public_account.account_number || session.public_account.iban) && (
          <div
            data-testid="universal-qr-bank-transfer-details"
            className="space-y-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-slate-900 dark:text-slate-100"
          >
            <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
              {t('universalQrCheckout.bankTransferTitle')}
            </div>
            {session.public_account.bank_name && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('universalQrCheckout.bankNameLabel')}</span>
                <span className="font-bold">{session.public_account.bank_name}</span>
              </div>
            )}
            {(session.public_account.account_number || session.public_account.iban) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('universalQrCheckout.accountNumberLabel')}</span>
                <div className="flex items-center gap-1.5">
                  <code className="font-mono font-bold select-all">
                    {session.public_account.account_number || session.public_account.iban}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        String(session.public_account?.account_number || session.public_account?.iban || ''),
                        'account'
                      )
                    }
                    className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {copiedKey === 'account' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'account' ? t('universalQrCheckout.copiedBtn') : t('universalQrCheckout.copyAccountBtn')}</span>
                  </button>
                </div>
              </div>
            )}
            {(session.public_account.account_name || session.public_account.account_holder) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('universalQrCheckout.accountHolderLabel')}</span>
                <span className="font-semibold">
                  {session.public_account.account_name || session.public_account.account_holder}
                </span>
              </div>
            )}
          </div>
        )}

      <div className="space-y-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400">{t('universalQrCheckout.amountDueLabel')}</span>
          <div className="flex items-center gap-1.5">
            <strong className="font-mono text-sm font-black text-indigo-700 dark:text-indigo-300">
              {displayAmount} {session.settlement_currency}
            </strong>
            <button
              type="button"
              onClick={() => handleCopy(displayAmount, 'amount')}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedKey === 'amount' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copiedKey === 'amount' ? t('universalQrCheckout.copiedBtn') : t('universalQrCheckout.copyAmountBtn')}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
          <span className="text-slate-500 dark:text-slate-400">{t('universalQrCheckout.memoLabel')}</span>
          <div className="flex items-center gap-1.5">
            <code className="font-mono font-bold text-emerald-700 dark:text-emerald-400 select-all">
              {session.payment_memo_code}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(session.payment_memo_code, 'memo')}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedKey === 'memo' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copiedKey === 'memo' ? t('universalQrCheckout.copiedBtn') : t('universalQrCheckout.copyMemoBtn')}</span>
            </button>
          </div>
        </div>

        {session.qr_payload && (
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400 shrink-0">{t('universalQrCheckout.qrPayloadLabel')}</span>
            <button
              type="button"
              onClick={() => handleCopy(String(session.qr_payload || ''), 'qr')}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedKey === 'qr' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copiedKey === 'qr' ? t('universalQrCheckout.copiedBtn') : t('universalQrCheckout.copyQrBtn')}</span>
            </button>
          </div>
        )}
      </div>

      {session.checkout_url && (
        <a
          href={session.checkout_url}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>{t('universalQrCheckout.openCheckoutBtn')}</span>
        </a>
      )}

      {showSlipForm ? (
        <form onSubmit={handleSubmitProof} className="space-y-2 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="font-bold text-slate-900 dark:text-white text-[11px]">
            {session.engine_type === 'SLIP_OCR'
              ? t('universalQrCheckout.slipUploadTitle')
              : t('universalQrCheckout.manualRefTitle')}
          </div>
          <div>
            <label htmlFor={slipInputId} className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">
              {session.engine_type === 'SLIP_OCR'
                ? t('universalQrCheckout.slipPayloadLabel')
                : t('universalQrCheckout.manualRefLabel')}
            </label>
            <input
              id={slipInputId}
              name="proof_text"
              type="text"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={proofText}
              onChange={(e) => setProofText(e.target.value)}
              placeholder={
                session.engine_type === 'SLIP_OCR'
                  ? t('universalQrCheckout.slipPayloadPlaceholder')
                  : t('universalQrCheckout.manualRefPlaceholder')
              }
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
            />
          </div>
          {session.engine_type === 'SLIP_OCR' && (
            <div>
              <label htmlFor={fileInputId} className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">
                {t('universalQrCheckout.slipImageLabel')}
              </label>
              <input
                id={fileInputId}
                name="file"
                type="file"
                accept="image/*"
                onChange={(e) => setSlipFile(e.target.files?.[0] || null)}
                className="w-full text-[11px] text-slate-700 dark:text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-indigo-600 file:text-white file:text-[11px] file:font-bold"
              />
            </div>
          )}
          <button
            type="submit"
            disabled={submitting || (!proofText.trim() && !slipFile)}
            className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{submitting ? t('universalQrCheckout.submittingBtn') : t('universalQrCheckout.submitProofBtn')}</span>
          </button>
        </form>
      ) : (
        <div className="text-[11px] text-indigo-800 dark:text-indigo-300 font-semibold flex items-center justify-center gap-1.5">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>{t('universalQrCheckout.waitWebhookHint')}</span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`p-2 rounded-lg text-[11px] font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
              : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
};
