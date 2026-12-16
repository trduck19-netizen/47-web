import React, { useCallback, useEffect, useId, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';

interface SellerUniversalQrPanelProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
}

const PROVIDER_OPTIONS = [
  { code: 'LOCAL_VIETQR', label: 'VietQR (VND)', currency: 'VND', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_PROMPTPAY', label: 'Thai PromptPay (THB)', currency: 'THB', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_SGQR', label: 'Singapore PayNow SGQR (SGD)', currency: 'SGD', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_KHQR', label: 'Cambodia Bakong KHQR (KHR/USD)', currency: 'KHR', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_PIX', label: 'Brazil Pix BR Code (BRL)', currency: 'BRL', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_UPI', label: 'India UPI Intent (INR)', currency: 'INR', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_SEPA', label: 'Europe SEPA EPC069-12 (EUR)', currency: 'EUR', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_SWISSQR', label: 'Swiss QR-bill SPC (CHF/EUR)', currency: 'CHF', engine: 'LOCAL_EMVCO' },
  { code: 'LOCAL_LAOQR', label: 'Laos LAPNet LaoQR (LAK)', currency: 'LAK', engine: 'LOCAL_EMVCO' },
  { code: 'PAYOS', label: 'PayOS Dynamic QR (VND)', currency: 'VND', engine: 'API_DYNAMIC_QR' },
  { code: 'OPENPIX', label: 'OpenPix Woovi Dynamic QR (BRL)', currency: 'BRL', engine: 'API_DYNAMIC_QR' },
  { code: 'HITPAY', label: 'HitPay Dynamic QR (SGD/SEA)', currency: 'SGD', engine: 'API_DYNAMIC_QR' },
  { code: 'AIRWALLEX', label: 'Airwallex Global Dynamic QR (Multi-CCY)', currency: 'USD', engine: 'API_DYNAMIC_QR' },
  { code: 'ABA_PAYWAY', label: 'ABA PayWay KHQR Dynamic (KHR/USD)', currency: 'KHR', engine: 'API_DYNAMIC_QR' },
  { code: 'SETU_UPI', label: 'Setu UPI Dynamic QR (INR)', currency: 'INR', engine: 'API_DYNAMIC_QR' },
  { code: 'CASSO', label: 'Casso Balance Webhook (VND)', currency: 'VND', engine: 'BALANCE_WEBHOOK' },
  { code: 'CUSTOM_WEBHOOK', label: 'Custom / Regional Webhook (9 Presets)', currency: 'IDR', engine: 'BALANCE_WEBHOOK' },
  { code: 'EASYSLIP', label: 'EasySlip Thai Slip OCR (THB)', currency: 'THB', engine: 'SLIP_OCR' },
  { code: 'SLIPOK', label: 'SlipOK Thai Slip OCR (THB)', currency: 'THB', engine: 'SLIP_OCR' },
] as const;

const PRESET_OPTIONS = [
  { code: 'MOOTA', label: 'Moota.co (Indonesia IDR)', currency: 'IDR', mode: 'EXACT_AMOUNT_ONLY' },
  { code: 'CEKMUTASI', label: 'CekMutasi (Indonesia IDR)', currency: 'IDR', mode: 'EXACT_AMOUNT_ONLY' },
  { code: 'PAYACTION', label: 'PayAction (Korea KRW)', currency: 'KRW', mode: 'MEMO_AND_AMOUNT' },
  { code: 'POPBILL', label: 'Popbill (Korea KRW)', currency: 'KRW', mode: 'MEMO_AND_AMOUNT' },
  { code: 'VOMSIS', label: 'Vomsis (Turkey TRY)', currency: 'TRY', mode: 'MEMO_AND_AMOUNT' },
  { code: 'VMQ', label: 'VMQ Self-hosted (CNY)', currency: 'CNY', mode: 'EXACT_AMOUNT_ONLY' },
  { code: 'ECPAY_VA', label: 'ECPay VA (Taiwan TWD)', currency: 'TWD', mode: 'MEMO_AND_AMOUNT' },
  { code: 'TPAY', label: 'Tpay BLIK (Poland PLN)', currency: 'PLN', mode: 'MEMO_AND_AMOUNT' },
  { code: 'SBP_TOCHKA', label: 'Tochka SBP (Russia RUB)', currency: 'RUB', mode: 'MEMO_AND_AMOUNT' },
  { code: 'CUSTOM', label: 'Custom JSON Webhook', currency: 'USD', mode: 'MEMO_AND_AMOUNT' },
] as const;

const CURRENCY_OPTIONS = [
  'VND', 'USD', 'CNY', 'THB', 'BRL', 'SGD', 'MYR', 'PHP', 'IDR', 'KRW',
  'JPY', 'KHR', 'LAK', 'TWD', 'HKD', 'EUR', 'GBP', 'CHF', 'PLN', 'TRY', 'INR', 'RUB',
];

export const SellerUniversalQrPanel: React.FC<SellerUniversalQrPanelProps> = ({
  getHeaders,
  onRefreshSeller,
}) => {
  const { t } = useLanguage();
  const baseId = useId();
  const [loading, setLoading] = useState(true);
  const [gateways, setGateways] = useState<any[]>([]);
  const [reviewIntents, setReviewIntents] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [providerCode, setProviderCode] = useState<string>('LOCAL_PROMPTPAY');
  const [presetCode, setPresetCode] = useState<string>('MOOTA');
  const [displayLabel, setDisplayLabel] = useState<string>('Thai PromptPay');
  const [currency, setCurrency] = useState<string>('THB');
  const [matchMode, setMatchMode] = useState<string>('MANUAL_CONFIRM');
  const [bankName, setBankName] = useState<string>('');
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [proxyValue, setProxyValue] = useState<string>('');
  const [accountName, setAccountName] = useState<string>('');
  const [bankCode, setBankCode] = useState<string>('');
  const [webhookSecret, setWebhookSecret] = useState<string>('');
  const [apiKey, setApiKey] = useState<string>('');
  const [clientId, setClientId] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const [copiedId, setCopiedId] = useState<string>('');
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string | null>(null);
  const [previewMemo, setPreviewMemo] = useState<string>('');
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/qr-gateways', { headers: getHeaders(), cache: 'no-store' });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setGateways(Array.isArray(data.gateways) ? data.gateways : []);
        setReviewIntents(Array.isArray(data.pending_review_intents) ? data.pending_review_intents : []);
      }
    } catch {
      // handled cleanly by empty state
    } finally {
      setLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedProvider = PROVIDER_OPTIONS.find((p) => p.code === providerCode) || PROVIDER_OPTIONS[0];
  const needsSecret =
    selectedProvider.engine === 'API_DYNAMIC_QR' ||
    selectedProvider.engine === 'BALANCE_WEBHOOK' ||
    selectedProvider.engine === 'SLIP_OCR';

  const handleProviderChange = (nextCode: string) => {
    setProviderCode(nextCode);
    const spec = PROVIDER_OPTIONS.find((p) => p.code === nextCode);
    if (!spec) return;
    setDisplayLabel(spec.label);
    setCurrency(spec.currency);
    if (spec.engine === 'API_DYNAMIC_QR') setMatchMode('API_ORDER_ID');
    else if (spec.engine === 'SLIP_OCR') setMatchMode('SLIP_OCR_VERIFY');
    else if (spec.code === 'CUSTOM_WEBHOOK') {
      const p = PRESET_OPTIONS.find((x) => x.code === presetCode);
      setMatchMode(p?.mode || 'EXACT_AMOUNT_ONLY');
      if (p) setCurrency(p.currency);
    } else if (spec.code === 'CASSO') setMatchMode('MEMO_AND_AMOUNT');
    else setMatchMode('MANUAL_CONFIRM');
  };

  const buildPublicAccountPayload = () => {
    const isSlipOcr = selectedProvider.engine === 'SLIP_OCR';
    return {
      bank_name: bankName.trim(),
      account_number: accountNumber.trim(),
      proxy_value: isSlipOcr ? proxyValue.trim() : accountNumber.trim(),
      bakong_account_id: accountNumber.trim(),
      pix_key: accountNumber.trim(),
      upi_vpa: accountNumber.trim(),
      iban: accountNumber.trim(),
      account_name: accountName.trim(),
      receiving_bank_code: bankCode.trim(),
      bic: bankCode.trim(),
    };
  };

  const handlePreviewQr = async () => {
    setFeedback(null);
    try {
      const res = await fetch('/api/seller/qr-gateways', {
        method: 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'test-preview',
          provider_code: providerCode,
          settlement_currency: currency,
          match_mode: matchMode,
          public_account: buildPublicAccountPayload(),
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({ type: 'err', text: data.error || t('common.error') });
        return;
      }
      if (data.preview?.qr_payload) {
        const url = await QRCode.toDataURL(String(data.preview.qr_payload), { width: 220, margin: 1 });
        setPreviewQrDataUrl(url);
        setPreviewMemo(String(data.preview.memo_code || ''));
      } else {
        setFeedback({ type: 'ok', text: data.preview?.note || t('common.success') });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('common.error') });
    }
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const creds: Record<string, string> = {};
      if (webhookSecret.trim()) {
        creds.webhook_secret = webhookSecret.trim();
        creds.checksum_key = webhookSecret.trim();
        creds.salt = webhookSecret.trim();
      }
      if (apiKey.trim()) {
        creds.api_key = apiKey.trim();
        creds.app_id = apiKey.trim();
      }
      if (clientId.trim()) {
        creds.client_id = clientId.trim();
        creds.branch_id = clientId.trim();
      }
      const res = await fetch('/api/seller/qr-gateways', {
        method: 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider_code: providerCode,
          preset_code: providerCode === 'CUSTOM_WEBHOOK' ? presetCode : '',
          display_label: displayLabel.trim(),
          settlement_currency: currency,
          match_mode: matchMode,
          public_account: buildPublicAccountPayload(),
          credentials: Object.keys(creds).length > 0 ? creds : undefined,
          is_enabled: true,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({ type: 'ok', text: t('sellerUniversalQr.saveSuccess') });
        setWebhookSecret('');
        setApiKey('');
        setClientId('');
        await loadData();
        onRefreshSeller?.();
      } else {
        setFeedback({ type: 'err', text: data.error || t('common.error') });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('common.error') });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (gw: any) => {
    setFeedback(null);
    const res = await fetch(`/api/seller/qr-gateways/${encodeURIComponent(gw.id)}`, {
      method: 'PUT',
      headers: { ...getHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_enabled: !gw.is_enabled }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      await loadData();
    } else {
      setFeedback({ type: 'err', text: data.error || t('common.error') });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/seller/qr-gateways/${encodeURIComponent(deleteTarget.id)}`, {
      method: 'DELETE',
      headers: getHeaders(),
    });
    const data: any = await res.json().catch(() => ({}));
    setDeleteTarget(null);
    if (res.ok && data.success) {
      setFeedback({ type: 'ok', text: t('sellerUniversalQr.deleteSuccess') });
      await loadData();
    } else {
      setFeedback({ type: 'err', text: data.error || t('common.error') });
    }
  };

  const handleReviewAction = async (intent: any, action: 'approve-intent' | 'reject-intent') => {
    setFeedback(null);
    const res = await fetch(`/api/seller/qr-gateways/${encodeURIComponent(intent.gateway_id)}`, {
      method: 'POST',
      headers: { ...getHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, intent_id: intent.id }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      setFeedback({
        type: 'ok',
        text: action === 'approve-intent' ? t('sellerUniversalQr.approveSuccess') : t('sellerUniversalQr.rejectSuccess'),
      });
      await loadData();
    } else {
      setFeedback({ type: 'err', text: data.error || t('common.error') });
    }
  };

  const handleCopyWebhook = async (url: string, id: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? '' : prev)), 2200);
    } catch {}
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="p-5 rounded-2xl bg-card border border-border space-y-2">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <Globe className="w-5 h-5 text-indigo-500 shrink-0" />
          <span>{t('sellerUniversalQr.title')}</span>
        </h3>
        <p className="text-xs text-muted-foreground leading-relaxed">{t('sellerUniversalQr.subtitle')}</p>
      </div>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`p-3 rounded-xl border text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-destructive/10 border-destructive/30 text-destructive'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Add Gateway Form */}
      <form onSubmit={handleSaveGateway} className="p-5 rounded-2xl bg-card border border-border space-y-4">
        <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
          <Plus className="w-4 h-4 text-primary" />
          <span>{t('sellerUniversalQr.addGatewayTitle')}</span>
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor={`${baseId}-provider`} className="block font-semibold mb-1">{t('sellerUniversalQr.providerLabel')}</label>
            <select
              id={`${baseId}-provider`}
              name="provider_code"
              value={providerCode}
              onChange={(e) => handleProviderChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-medium"
            >
              {PROVIDER_OPTIONS.map((p) => (
                <option key={p.code} value={p.code}>{p.label}</option>
              ))}
            </select>
          </div>

          {providerCode === 'CUSTOM_WEBHOOK' && (
            <div>
              <label htmlFor={`${baseId}-preset`} className="block font-semibold mb-1">{t('sellerUniversalQr.presetLabel')}</label>
              <select
                id={`${baseId}-preset`}
                name="preset_code"
                value={presetCode}
                onChange={(e) => {
                  setPresetCode(e.target.value);
                  const ps = PRESET_OPTIONS.find((x) => x.code === e.target.value);
                  if (ps) {
                    setCurrency(ps.currency);
                    setMatchMode(ps.mode);
                    setDisplayLabel(ps.label);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-medium"
              >
                {PRESET_OPTIONS.map((p) => (
                  <option key={p.code} value={p.code}>{p.label}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor={`${baseId}-label`} className="block font-semibold mb-1">{t('sellerUniversalQr.displayLabel')}</label>
            <input
              id={`${baseId}-label`}
              name="display_label"
              type="text"
              required
              value={displayLabel}
              onChange={(e) => setDisplayLabel(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-currency`} className="block font-semibold mb-1">{t('sellerUniversalQr.currencyLabel')}</label>
            <select
              id={`${baseId}-currency`}
              name="settlement_currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono font-bold"
            >
              {(providerCode === 'LOCAL_KHQR' || providerCode === 'ABA_PAYWAY'
                ? ['KHR', 'USD']
                : providerCode === 'LOCAL_SWISSQR'
                  ? ['CHF', 'EUR']
                  : providerCode === 'LOCAL_LAOQR'
                    ? ['LAK']
                    : providerCode === 'SETU_UPI'
                      ? ['INR']
                      : CURRENCY_OPTIONS
              ).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${baseId}-mode`} className="block font-semibold mb-1">{t('sellerUniversalQr.matchModeLabel')}</label>
            <select
              id={`${baseId}-mode`}
              name="match_mode"
              value={matchMode}
              onChange={(e) => setMatchMode(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
            >
              <option value="MANUAL_CONFIRM">MANUAL_CONFIRM</option>
              <option value="MEMO_AND_AMOUNT">MEMO_AND_AMOUNT</option>
              <option value="EXACT_AMOUNT_ONLY">EXACT_AMOUNT_ONLY</option>
              <option value="API_ORDER_ID">API_ORDER_ID</option>
              <option value="SLIP_OCR_VERIFY">SLIP_OCR_VERIFY</option>
            </select>
          </div>

          {selectedProvider.engine === 'SLIP_OCR' && (
            <div>
              <label htmlFor={`${baseId}-proxy`} className="block font-semibold mb-1">
                {t('sellerUniversalQr.proxyValueLabel')}
              </label>
              <input
                id={`${baseId}-proxy`}
                name="proxy_value"
                type="text"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={proxyValue}
                onChange={(e) => setProxyValue(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
              />
            </div>
          )}

          <div>
            <label htmlFor={`${baseId}-acc`} className="block font-semibold mb-1">
              {selectedProvider.engine === 'SLIP_OCR'
                ? t('sellerUniversalQr.bankAccountOnlyLabel')
                : t('sellerUniversalQr.accountNumberLabel')}
            </label>
            <input
              id={`${baseId}-acc`}
              name="account_number"
              type="text"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-holder`} className="block font-semibold mb-1">{t('sellerUniversalQr.accountNameLabel')}</label>
            <input
              id={`${baseId}-holder`}
              name="account_name"
              type="text"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-bank`} className="block font-semibold mb-1">{t('sellerUniversalQr.bankNameLabel')}</label>
            <input
              id={`${baseId}-bank`}
              name="bank_name"
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-bcode`} className="block font-semibold mb-1">{t('sellerUniversalQr.bankCodeLabel')}</label>
            <input
              id={`${baseId}-bcode`}
              name="bank_code"
              type="text"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
            />
          </div>

          {needsSecret && (
            <>
              <div>
                <label htmlFor={`${baseId}-secret`} className="block font-semibold mb-1">{t('sellerUniversalQr.secretLabel')}</label>
                <input
                  id={`${baseId}-secret`}
                  name="webhook_secret"
                  type="password"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor={`${baseId}-apikey`} className="block font-semibold mb-1">{t('sellerUniversalQr.apiKeyLabel')}</label>
                <input
                  id={`${baseId}-apikey`}
                  name="api_key"
                  type="password"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor={`${baseId}-client`} className="block font-semibold mb-1">{t('sellerUniversalQr.clientIdLabel')}</label>
                <input
                  id={`${baseId}-client`}
                  name="client_id"
                  type="text"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
                />
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handlePreviewQr}
            className="px-4 py-2 rounded-xl border border-border hover:bg-muted font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{t('sellerUniversalQr.previewQrBtn')}</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {saving ? t('sellerUniversalQr.savingBtn') : t('sellerUniversalQr.saveGatewayBtn')}
          </button>
        </div>
      </form>

      {/* Configured Gateways List */}
      <div className="p-5 rounded-2xl bg-card border border-border space-y-3">
        <h4 id={`${baseId}-table-heading`} className="text-sm font-bold text-foreground flex items-center gap-2">
          <QrCode className="w-4 h-4 text-primary" />
          <span>{t('sellerUniversalQr.listTitle', { count: gateways.length })}</span>
        </h4>

        {loading ? (
          <div className="py-6 text-center text-muted-foreground flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>{t('sellerUniversalQr.loading')}</span>
          </div>
        ) : gateways.length === 0 ? (
          <div className="py-6 text-center text-muted-foreground">{t('sellerUniversalQr.emptyList')}</div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={`${baseId}-table-heading`}
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 px-3 font-semibold">{t('sellerUniversalQr.colGateway')}</th>
                  <th className="py-2 px-3 font-semibold">{t('sellerUniversalQr.colCurrency')}</th>
                  <th className="py-2 px-3 font-semibold">{t('sellerUniversalQr.colWebhook')}</th>
                  <th className="py-2 px-3 font-semibold text-center">{t('sellerUniversalQr.colStatus')}</th>
                  <th className="py-2 px-3 font-semibold text-right">{t('sellerUniversalQr.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {gateways.map((gw) => (
                  <tr key={gw.id} className="hover:bg-muted/30">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-foreground">{gw.display_label}</div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {gw.provider_code}{gw.preset_code ? ` · ${gw.preset_code}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-mono font-bold text-[10px]">
                        {gw.settlement_currency}
                      </span>
                      <div className="text-[10px] font-mono text-muted-foreground mt-0.5">{gw.match_mode}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      {gw.webhook_url ? (
                        <button
                          type="button"
                          onClick={() => handleCopyWebhook(gw.webhook_url, gw.id)}
                          className="px-2 py-1 rounded-lg border border-border hover:bg-muted text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          title={gw.webhook_url}
                        >
                          {copiedId === gw.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === gw.id ? t('sellerUniversalQr.copiedBtn') : t('sellerUniversalQr.copyWebhookBtn')}</span>
                        </button>
                      ) : (
                        <span className="text-muted-foreground text-[11px]">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {gw.admin_locked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 font-bold text-[10px]">
                          <Lock className="w-3 h-3" />
                          {t('sellerUniversalQr.statusAdminLocked')}
                        </span>
                      ) : gw.is_enabled ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-bold text-[10px]">
                          {t('sellerUniversalQr.statusEnabled')}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-bold text-[10px]">
                          {t('sellerUniversalQr.statusDisabled')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={gw.admin_locked}
                          onClick={() => handleToggleEnabled(gw)}
                          className="px-2.5 py-1 rounded-lg border border-border hover:bg-muted text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          {gw.is_enabled ? t('sellerUniversalQr.disableBtn') : t('sellerUniversalQr.enableBtn')}
                        </button>
                        <button
                          type="button"
                          disabled={gw.admin_locked}
                          onClick={() => setDeleteTarget(gw)}
                          className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{t('sellerUniversalQr.deleteBtn')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pending Manual Review Intents Queue */}
      <div className="p-5 rounded-2xl bg-card border border-border space-y-3">
        <h4 className="text-sm font-bold text-foreground">
          {t('sellerUniversalQr.reviewQueueTitle', { count: reviewIntents.length })}
        </h4>
        {reviewIntents.length === 0 ? (
          <div className="py-4 text-center text-muted-foreground">{t('sellerUniversalQr.noReviewIntents')}</div>
        ) : (
          <div className="space-y-2">
            {reviewIntents.map((intent) => (
              <div
                key={intent.id}
                className="p-3 rounded-xl bg-muted/40 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-foreground flex items-center gap-2 flex-wrap">
                    <span className="font-mono">{intent.payment_memo_code}</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px] font-bold">
                      {intent.status}
                    </span>
                    <span className="font-mono text-primary">
                      {intent.currency_exponent === 2
                        ? (Number(intent.payable_minor_amount) / 100).toFixed(2)
                        : intent.payable_minor_amount}{' '}
                      {intent.settlement_currency}
                    </span>
                  </div>
                  {intent.buyer_proof_ref && (
                    <div className="text-[11px] text-muted-foreground">
                      {t('sellerUniversalQr.proofLabel')}: <code className="font-mono">{intent.buyer_proof_ref}</code>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleReviewAction(intent, 'approve-intent')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t('sellerUniversalQr.approveBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReviewAction(intent, 'reject-intent')}
                    className="px-2.5 py-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{t('sellerUniversalQr.rejectBtn')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview QR Modal */}
      <AccessibleModalShell
        isOpen={Boolean(previewQrDataUrl)}
        onClose={() => setPreviewQrDataUrl(null)}
        labelledBy={`${baseId}-preview-title`}
        panelClassName="w-full max-w-sm p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-white space-y-3 text-center"
      >
        <div className="flex items-center justify-between">
          <h4 id={`${baseId}-preview-title`} className="text-sm font-bold">{t('sellerUniversalQr.previewModalTitle')}</h4>
          <button type="button" onClick={() => setPreviewQrDataUrl(null)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
        {previewQrDataUrl && (
          <div className="p-2 bg-white rounded-xl inline-block border border-slate-200">
            <img src={previewQrDataUrl} alt={t('sellerUniversalQr.previewModalTitle')} className="w-48 h-48 object-contain" />
          </div>
        )}
        {previewMemo && (
          <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
            {t('sellerUniversalQr.memoLabel')}: <strong>{previewMemo}</strong>
          </div>
        )}
      </AccessibleModalShell>

      {/* Delete Confirm Modal */}
      <AccessibleModalShell
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        labelledBy={`${baseId}-del-title`}
        panelClassName="w-full max-w-md p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-white space-y-4"
      >
        <h4 id={`${baseId}-del-title`} className="text-sm font-bold">{t('sellerUniversalQr.confirmDeleteTitle')}</h4>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {t('sellerUniversalQr.confirmDeleteDesc', { name: deleteTarget?.display_label || '' })}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
          >
            {t('sellerUniversalQr.cancelBtn')}
          </button>
          <button
            type="button"
            onClick={handleConfirmDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            {t('sellerUniversalQr.confirmBtn')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};
