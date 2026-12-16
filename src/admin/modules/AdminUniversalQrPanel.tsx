import React, { useCallback, useEffect, useId, useState } from 'react';
import { Globe, Lock, RefreshCw, Save, Unlock } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';

interface AdminUniversalQrPanelProps {
  getAdminHeaders: () => Record<string, string>;
  onShowToast?: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
}

export const AdminUniversalQrPanel: React.FC<AdminUniversalQrPanelProps> = ({
  getAdminHeaders,
  onShowToast,
}) => {
  const { t } = useLanguage();
  const baseId = useId();
  const [loading, setLoading] = useState(true);
  const [gateways, setGateways] = useState<any[]>([]);
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [bounds, setBounds] = useState<Record<string, { min: number; max: number; exponent: number }>>({});
  const [ratesDraft, setRatesDraft] = useState<Record<string, string>>({});
  const [spreadDraft, setSpreadDraft] = useState<string>('0.5');
  const [savingFx, setSavingFx] = useState(false);
  const [lockTarget, setLockTarget] = useState<any | null>(null);
  const [lockReason, setLockReason] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getAdminHeaders();
      const [gwRes, fxRes] = await Promise.all([
        fetch('/api/admin/seller-qr-gateways', { headers, cache: 'no-store' }),
        fetch('/api/admin/fx-rates', { headers, cache: 'no-store' }),
      ]);
      const gwData: any = await gwRes.json().catch(() => ({}));
      const fxData: any = await fxRes.json().catch(() => ({}));
      if (gwRes.ok && gwData.success) {
        setGateways(Array.isArray(gwData.gateways) ? gwData.gateways : []);
      }
      if (fxRes.ok && fxData.success) {
        const list: string[] = Array.isArray(fxData.currencies) ? fxData.currencies : [];
        setCurrencies(list);
        setBounds(fxData.bounds || {});
        setSpreadDraft(String(fxData.fx_rates?.fx_spread_pct ?? 0.5));
        const map: Record<string, string> = {};
        const stored = fxData.fx_rates?.rates_vnd_per_unit || {};
        for (const c of list) {
          map[c] = String(stored[c] ?? (c === 'VND' ? 1 : ''));
        }
        setRatesDraft(map);
      }
    } finally {
      setLoading(false);
    }
  }, [getAdminHeaders]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveFx = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFx(true);
    setStatusMsg(null);
    try {
      const numericMap: Record<string, number> = {};
      for (const c of currencies) {
        if (c === 'VND') continue;
        const n = Number(ratesDraft[c]);
        if (Number.isFinite(n) && n > 0) numericMap[c] = n;
      }
      const res = await fetch('/api/admin/fx-rates', {
        method: 'PUT',
        headers: { ...getAdminHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fx_spread_pct: Number(spreadDraft),
          rates_vnd_per_unit: numericMap,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const msg = t('adminUniversalQr.fxSavedMsg');
        setStatusMsg({ type: 'ok', text: msg });
        onShowToast?.('success', t('adminUniversalQr.fxSectionTitle'), msg);
        await loadAll();
      } else {
        const errText = data.error || t('common.error');
        setStatusMsg({ type: 'err', text: errText });
        onShowToast?.('error', t('common.error'), errText);
      }
    } finally {
      setSavingFx(false);
    }
  };

  const applyLockChange = async (gw: any, nextLocked: boolean, reason: string) => {
    setStatusMsg(null);
    const res = await fetch('/api/admin/seller-qr-gateways', {
      method: 'PUT',
      headers: { ...getAdminHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway_id: gw.id,
        admin_locked: nextLocked,
        admin_lock_reason: reason,
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
      const msg = t('adminUniversalQr.actionOk');
      setStatusMsg({ type: 'ok', text: msg });
      onShowToast?.('success', t('adminUniversalQr.tabLabel'), msg);
      await loadAll();
    } else {
      const errText = data.error || t('common.error');
      setStatusMsg({ type: 'err', text: errText });
      onShowToast?.('error', t('common.error'), errText);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Globe className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{t('adminUniversalQr.title')}</span>
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">{t('adminUniversalQr.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('adminUniversalQr.refreshBtn')}</span>
        </button>
      </div>

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`p-3 rounded-xl border text-xs font-semibold ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* 21-Currency FX Editor */}
      <form
        onSubmit={handleSaveFx}
        className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {t('adminUniversalQr.fxSectionTitle')}
          </h4>
          <div className="flex items-center gap-2">
            <label htmlFor={`${baseId}-spread`} className="font-semibold text-slate-700 dark:text-slate-300">
              {t('adminUniversalQr.fxSpreadLabel')}
            </label>
            <input
              id={`${baseId}-spread`}
              name="fx_spread_pct"
              type="number"
              step="0.05"
              min="0"
              max="10"
              value={spreadDraft}
              onChange={(e) => setSpreadDraft(e.target.value)}
              className="w-20 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono font-bold text-xs"
            />
            <button
              type="submit"
              disabled={savingFx}
              className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingFx ? t('adminUniversalQr.savingFxBtn') : t('adminUniversalQr.saveFxBtn')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {currencies
            .filter((c) => c !== 'VND')
            .map((code) => {
              const b = bounds[code];
              return (
                <div
                  key={code}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
                >
                  <label
                    htmlFor={`${baseId}-fx-${code}`}
                    className="flex items-center justify-between text-[11px] font-bold text-slate-800 dark:text-slate-200"
                  >
                    <span className="font-mono">{code}</span>
                    {b && <span className="text-[9px] text-slate-500">exp:{b.exponent}</span>}
                  </label>
                  <input
                    id={`${baseId}-fx-${code}`}
                    name={`fx_${code}`}
                    type="number"
                    step="any"
                    value={ratesDraft[code] ?? ''}
                    onChange={(e) => setRatesDraft((prev) => ({ ...prev, [code]: e.target.value }))}
                    className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs"
                  />
                  {b && (
                    <div className="text-[9px] text-slate-500 font-mono truncate" title={`${b.min}..${b.max}`}>
                      {b.min}–{b.max}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </form>

      {/* Merchant Universal QR Gateways Table (Rule 9: table-fixed w-full = 100%) */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h4 id={`${baseId}-gw-title`} className="text-sm font-bold text-slate-900 dark:text-white">
          {t('adminUniversalQr.gatewaysTableTitle', { count: gateways.length })}
        </h4>

        {gateways.length === 0 ? (
          <div className="py-6 text-center text-slate-500 dark:text-slate-400">
            {t('adminUniversalQr.emptyGateways')}
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={`${baseId}-gw-title`}
            className="overflow-x-auto"
          >
            <table className="table-fixed w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="w-[22%] py-2 px-2.5 font-semibold">{t('adminUniversalQr.colShop')}</th>
                  <th className="w-[24%] py-2 px-2.5 font-semibold">{t('adminUniversalQr.colProvider')}</th>
                  <th className="w-[22%] py-2 px-2.5 font-semibold">{t('adminUniversalQr.colCurrency')}</th>
                  <th className="w-[16%] py-2 px-2.5 font-semibold text-center">{t('adminUniversalQr.colStatus')}</th>
                  <th className="w-[16%] py-2 px-2.5 font-semibold text-right">{t('adminUniversalQr.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-900 dark:text-slate-100">
                {gateways.map((gw) => (
                  <tr key={gw.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-2.5 px-2.5 truncate" title={`${gw.seller_name} (${gw.seller_slug})`}>
                      <div className="font-bold truncate">{gw.seller_name}</div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">{gw.seller_slug}</div>
                    </td>
                    <td className="py-2.5 px-2.5 truncate" title={`${gw.display_label} (${gw.provider_code})`}>
                      <div className="font-semibold truncate">{gw.display_label}</div>
                      <div className="text-[10px] font-mono text-slate-500 truncate">
                        {gw.provider_code}{gw.preset_code ? ` / ${gw.preset_code}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 truncate">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-mono font-bold text-[10px]">
                        {gw.settlement_currency}
                      </span>
                      <div className="text-[10px] font-mono text-slate-500 truncate mt-0.5">{gw.match_mode}</div>
                    </td>
                    <td className="py-2.5 px-2.5 text-center">
                      {gw.admin_locked ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 font-bold text-[10px]">
                          {t('adminUniversalQr.statusLocked')}
                        </span>
                      ) : gw.is_enabled ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
                          {t('adminUniversalQr.statusActive')}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold text-[10px]">
                          {t('adminUniversalQr.statusOff')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      {gw.admin_locked ? (
                        <button
                          type="button"
                          onClick={() => applyLockChange(gw, false, '')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Unlock className="w-3 h-3" />
                          <span>{t('adminUniversalQr.unlockBtn')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setLockTarget(gw);
                            setLockReason('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Lock className="w-3 h-3" />
                          <span>{t('adminUniversalQr.lockBtn')}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Emergency Lock Modal */}
      <AccessibleModalShell
        isOpen={Boolean(lockTarget)}
        onClose={() => setLockTarget(null)}
        labelledBy={`${baseId}-lock-title`}
        panelClassName="w-full max-w-md p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-white space-y-4"
      >
        <h4 id={`${baseId}-lock-title`} className="text-sm font-bold flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <Lock className="w-4 h-4" />
          <span>{t('adminUniversalQr.lockModalTitle')}</span>
        </h4>
        <input
          type="text"
          value={lockReason}
          onChange={(e) => setLockReason(e.target.value)}
          placeholder={t('adminUniversalQr.lockReasonPlaceholder')}
          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-xs"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setLockTarget(null)}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
          >
            {t('adminUniversalQr.cancelBtn')}
          </button>
          <button
            type="button"
            onClick={async () => {
              const target = lockTarget;
              const r = lockReason;
              setLockTarget(null);
              if (target) await applyLockChange(target, true, r);
            }}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            {t('adminUniversalQr.confirmLockBtn')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};
