import React, { useMemo, useState } from 'react';
import { ChevronDown, Lock, Shield, ShieldCheck, Sliders, Sparkles } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export const SELLER_GRANULAR_TOGGLE_SCOPES = [
  'READ_ONLY',
  'PRODUCTS',
  'CODES',
  'ORDERS',
  'VOUCHERS',
  'BUNDLES',
  'DISPUTES',
  'MESSAGES',
  'BOUNTIES',
  'AFFILIATE_MARKETING',
] as const;

export type SellerGranularToggleScope = (typeof SELLER_GRANULAR_TOGGLE_SCOPES)[number];

interface ScopeToggleMeta {
  id: SellerGranularToggleScope;
  labelKey: string;
  descKey: string;
  tier: 'safe' | 'hitl' | 'write';
}

const SCOPE_TOGGLE_META: readonly ScopeToggleMeta[] = [
  {
    id: 'READ_ONLY',
    labelKey: 'sellerApiKeysExt.scopeLabelReadOnly',
    descKey: 'sellerApiKeysExt.scopeDescReadOnly',
    tier: 'safe',
  },
  {
    id: 'PRODUCTS',
    labelKey: 'sellerApiKeysExt.scopeLabelProducts',
    descKey: 'sellerApiKeysExt.scopeDescProducts',
    tier: 'hitl',
  },
  {
    id: 'CODES',
    labelKey: 'sellerApiKeysExt.scopeLabelCodes',
    descKey: 'sellerApiKeysExt.scopeDescCodes',
    tier: 'write',
  },
  {
    id: 'ORDERS',
    labelKey: 'sellerApiKeysExt.scopeLabelOrders',
    descKey: 'sellerApiKeysExt.scopeDescOrders',
    tier: 'write',
  },
  {
    id: 'VOUCHERS',
    labelKey: 'sellerApiKeysExt.scopeLabelVouchers',
    descKey: 'sellerApiKeysExt.scopeDescVouchers',
    tier: 'hitl',
  },
  {
    id: 'BUNDLES',
    labelKey: 'sellerApiKeysExt.scopeLabelBundles',
    descKey: 'sellerApiKeysExt.scopeDescBundles',
    tier: 'hitl',
  },
  {
    id: 'DISPUTES',
    labelKey: 'sellerApiKeysExt.scopeLabelDisputes',
    descKey: 'sellerApiKeysExt.scopeDescDisputes',
    tier: 'hitl',
  },
  {
    id: 'MESSAGES',
    labelKey: 'sellerApiKeysExt.scopeLabelMessages',
    descKey: 'sellerApiKeysExt.scopeDescMessages',
    tier: 'write',
  },
  {
    id: 'BOUNTIES',
    labelKey: 'sellerApiKeysExt.scopeLabelBounties',
    descKey: 'sellerApiKeysExt.scopeDescBounties',
    tier: 'write',
  },
  {
    id: 'AFFILIATE_MARKETING',
    labelKey: 'sellerApiKeysExt.scopeLabelAffiliate',
    descKey: 'sellerApiKeysExt.scopeDescAffiliate',
    tier: 'write',
  },
];

const TOGGLE_SCOPE_SET = new Set<string>(SELLER_GRANULAR_TOGGLE_SCOPES);

export function parseClientSellerScopes(scopeStr: string | null | undefined): {
  isLegacyFull: boolean;
  enabledSet: Set<SellerGranularToggleScope>;
} {
  const raw = String(scopeStr || '').trim().toUpperCase();
  const enabledSet = new Set<SellerGranularToggleScope>();
  if (!raw) {
    enabledSet.add('READ_ONLY');
    return { isLegacyFull: false, enabledSet };
  }

  const isCsv = raw.includes(',');
  const tokens = raw
    .split(',')
    .map((s) => {
      const up = s.trim().toUpperCase();
      if (up === 'PRODUCTS_ONLY') return 'PRODUCTS';
      if (up === 'ORDERS_ONLY') return 'ORDERS';
      return up;
    })
    .filter(Boolean);

  if (tokens.includes('FULL')) {
    for (const sc of SELLER_GRANULAR_TOGGLE_SCOPES) enabledSet.add(sc);
    return { isLegacyFull: true, enabledSet };
  }

  if (!isCsv && tokens.length === 1) {
    const single = tokens[0];
    if (single === 'PRODUCTS') {
      enabledSet.add('PRODUCTS');
      enabledSet.add('VOUCHERS');
      enabledSet.add('BUNDLES');
      return { isLegacyFull: false, enabledSet };
    }
    if (single === 'ORDERS') {
      enabledSet.add('ORDERS');
      enabledSet.add('DISPUTES');
      enabledSet.add('MESSAGES');
      return { isLegacyFull: false, enabledSet };
    }
    if (TOGGLE_SCOPE_SET.has(single)) {
      enabledSet.add(single as SellerGranularToggleScope);
    }
    return { isLegacyFull: false, enabledSet };
  }

  for (const tok of tokens) {
    if (TOGGLE_SCOPE_SET.has(tok)) {
      enabledSet.add(tok as SellerGranularToggleScope);
    }
  }
  return { isLegacyFull: false, enabledSet };
}

export interface SellerApiKeyScopeTogglesProps {
  apiKey: {
    id: string;
    name: string;
    key_prefix: string;
    scope: string;
    is_active: number | boolean;
  };
  getHeaders: () => Record<string, string>;
  onUpdated: (updatedKey: { id: string; scope: string; parsed_scopes?: string[] }) => void;
  onNotify?: (type: 'success' | 'error', message: string) => void;
  defaultExpanded?: boolean;
}

export const SellerApiKeyScopeToggles: React.FC<SellerApiKeyScopeTogglesProps> = ({
  apiKey,
  getHeaders,
  onUpdated,
  onNotify,
  defaultExpanded = false,
}) => {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState<boolean>(defaultExpanded);
  const [saving, setSaving] = useState<boolean>(false);

  const isKeyActive = Boolean(apiKey.is_active);
  const { isLegacyFull, enabledSet } = useMemo(
    () => parseClientSellerScopes(apiKey.scope),
    [apiKey.scope]
  );

  if (!isKeyActive) return null;

  const isSafeReadOnlyOnly = !isLegacyFull && enabledSet.size === 1 && enabledSet.has('READ_ONLY');

  const commitScopes = async (nextScopes: SellerGranularToggleScope[]) => {
    if (saving) return;
    const normalizedNext: SellerGranularToggleScope[] =
      nextScopes.length > 0 ? nextScopes : ['READ_ONLY'];
    setSaving(true);
    try {
      const res = await fetch(`/api/seller/api-keys/${encodeURIComponent(apiKey.id)}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ scopes: normalizedNext }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.key) {
        onUpdated({
          id: String(data.key.id || apiKey.id),
          scope: String(data.key.scope || normalizedNext.join(',')),
          parsed_scopes: Array.isArray(data.key.parsed_scopes)
            ? data.key.parsed_scopes
            : normalizedNext,
        });
        onNotify?.('success', t('sellerApiKeysExt.granularSavedToast'));
      } else {
        onNotify?.('error', data.error || t('sellerApiKeysExt.granularSaveFailed'));
      }
    } catch (err: any) {
      onNotify?.('error', err?.message || t('sellerApiKeysExt.granularSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleScope = (target: SellerGranularToggleScope) => {
    const next = new Set<SellerGranularToggleScope>(enabledSet);
    if (next.has(target)) {
      // READ_ONLY is locked as the safe baseline once enabled so granular toggles always persist explicit CSV
      // and never degenerate to 0 scopes or legacy single-token expansion (PRODUCTS/ORDERS).
      if (target === 'READ_ONLY') return;
      next.delete(target);
      if (next.size === 0) {
        next.add('READ_ONLY');
      } else if (next.size === 1 && (next.has('PRODUCTS') || next.has('ORDERS'))) {
        next.add('READ_ONLY');
      }
    } else {
      next.add(target);
    }
    const ordered = SELLER_GRANULAR_TOGGLE_SCOPES.filter((s) => next.has(s));
    void commitScopes(ordered);
  };

  return (
    <div
      data-testid={`seller-key-scope-card-${apiKey.id}`}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden min-w-0"
    >
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <Sliders className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[180px]" title={apiKey.name}>
            {apiKey.name}
          </span>
          <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[10px] text-slate-600 dark:text-slate-300 truncate max-w-[160px]">
            {apiKey.key_prefix}
          </code>
          {isSafeReadOnlyOnly ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
              <ShieldCheck className="w-3 h-3 shrink-0" />
              {t('sellerApiKeysExt.granularSafeReadOnlyBadge')}
            </span>
          ) : isLegacyFull ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25">
              <Shield className="w-3 h-3 shrink-0" />
              {t('sellerApiKeysExt.granularLegacyFullBadge')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/25">
              <Sparkles className="w-3 h-3 shrink-0" />
              {t('sellerApiKeysExt.granularActiveCountBadge', { count: enabledSet.size })}
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid={`seller-key-scope-expand-${apiKey.id}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition max-w-full"
        >
          <span className="truncate">
            {expanded
              ? t('sellerApiKeysExt.granularCollapseBtn')
              : t('sellerApiKeysExt.granularExpandBtn')}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {expanded && (
        <div
          data-testid={`seller-key-scope-panel-${apiKey.id}`}
          className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-white dark:bg-slate-900"
        >
          {/* Quick Presets Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitScopes(['READ_ONLY'])}
                className="px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:opacity-90 text-[11px] font-bold cursor-pointer disabled:opacity-50"
              >
                {t('sellerApiKeysExt.granularPresetReadOnly')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitScopes(['READ_ONLY', 'PRODUCTS', 'CODES'])}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {t('sellerApiKeysExt.granularPresetCatalog')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitScopes(['READ_ONLY', 'ORDERS', 'DISPUTES', 'MESSAGES'])}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {t('sellerApiKeysExt.granularPresetOrders')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitScopes([...SELLER_GRANULAR_TOGGLE_SCOPES])}
                className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:opacity-90 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {t('sellerApiKeysExt.granularPresetAll10')}
              </button>
            </div>
            {saving && (
              <span className="text-[11px] font-semibold text-primary animate-pulse">
                {t('sellerApiKeysExt.granularSaving')}
              </span>
            )}
          </div>

          {/* 10 Granular Scope Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SCOPE_TOGGLE_META.map((item) => {
              const checked = enabledSet.has(item.id);
              const badgeCls =
                item.tier === 'safe'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                  : item.tier === 'hitl'
                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                    : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25';
              const badgeText =
                item.tier === 'safe'
                  ? t('sellerApiKeysExt.granularSafeReadOnlyBadge')
                  : item.tier === 'hitl'
                    ? t('sellerApiKeysExt.granularHitlWriteBadge')
                    : t('sellerApiKeysExt.granularWriteBadge');

              return (
                <div
                  key={item.id}
                  className={`p-3 rounded-xl border transition-colors flex items-start justify-between gap-2.5 min-w-0 ${
                    checked
                      ? 'border-primary/40 bg-primary/[0.04] dark:bg-primary/10'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {t(item.labelKey)}
                      </span>
                      <code className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {item.id}
                      </code>
                      <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${badgeCls}`}>
                        {badgeText}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {t(item.descKey)}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={t(item.labelKey)}
                    data-testid={`seller-scope-toggle-${apiKey.id}-${item.id}`}
                    disabled={saving || (item.id === 'READ_ONLY' && checked)}
                    onClick={() => handleToggleScope(item.id)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-0.5 ${
                      checked
                        ? 'bg-primary border-primary'
                        : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                        checked ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Web-Only Hard Block Notice */}
          <div className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-500 dark:text-slate-400" />
            <span>{t('sellerApiKeysExt.granularWebOnlyNotice')}</span>
          </div>
        </div>
      )}
    </div>
  );
};
