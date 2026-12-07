import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flag,
  Handshake,
  RefreshCw,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { formatPeerVnd } from '../../components/peer-market/PeerOfferChatCard';
import {
  canEditPeerConfigFields,
  canEditPeerPilotSellers,
  canSavePeerConfig,
  classifyPeerSaveFailure,
  clonePeerConfigPayload,
  hasValidPeerConfigVersion,
  reconcilePeerSaveAfterGet,
  validatePeerConfigPayloadStrict,
  validatePeerConfigResponse,
  validatePeerReportsResponse,
  validatePeerSellersResponse,
  type PeerMarketConfigPayload,
  type PeerSaveFeedbackState,
  type PeerSliceState,
  type PendingPeerSaveAttempt,
} from '../utils/peerMarketAdminState';

interface PeerMarketModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  /** Optional finite HTTP timeout override (ms) for deterministic timeout testing; defaults to 12000ms. */
  requestTimeoutMs?: number;
}

const DEFAULT_PEER_ADMIN_TIMEOUT_MS = 12000;

async function fetchWithFiniteTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const effectiveTimeout = Math.max(200, Number(timeoutMs) || DEFAULT_PEER_ADMIN_TIMEOUT_MS);
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {}
  }, effectiveTimeout);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getAdminHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const adminKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    if (token) h.Authorization = `Bearer ${token}`;
    if (adminKey) h['X-Admin-Key'] = adminKey;
  } catch {}
  return h;
}

export const PeerMarketModule: React.FC<PeerMarketModuleProps> = ({
  onShowToast,
  requestTimeoutMs = DEFAULT_PEER_ADMIN_TIMEOUT_MS,
}) => {
  const { t, language } = useLanguage();
  const resolveDialogRef = useRef<HTMLDialogElement | null>(null);
  const resolveHeadingId = useId();
  const tableCaptionId = useId();

  const [configSlice, setConfigSlice] = useState<PeerSliceState>({ status: 'loading' });
  const [sellersSlice, setSellersSlice] = useState<PeerSliceState>({ status: 'loading' });
  const [reportsSlice, setReportsSlice] = useState<PeerSliceState>({ status: 'loading' });
  const [saving, setSaving] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const savingLockRef = useRef(false);
  const recheckLockRef = useRef(false);
  const configLoadSeqRef = useRef(0);
  const pendingSaveAttemptRef = useRef<PendingPeerSaveAttempt | null>(null);
  const saveFeedbackRef = useRef<PeerSaveFeedbackState | null>(null);
  const [configVersion, setConfigVersion] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedbackState] = useState<PeerSaveFeedbackState | null>(null);
  const setSaveFeedback = useCallback((next: PeerSaveFeedbackState | null) => {
    saveFeedbackRef.current = next;
    setSaveFeedbackState(next);
  }, []);
  const [recheckConfirmed, setRecheckConfirmed] = useState(false);
  const [config, setConfig] = useState<PeerMarketConfigPayload>({
    enabled: false,
    allow_create: false,
    pilot_open_all_sellers: false,
    pilot_seller_ids: [],
    default_hold_hours: 24,
    default_offer_ttl_hours: 24,
  });
  const [metrics, setMetrics] = useState<any>({
    platform_fee_vnd: 0,
    listings_by_status: {},
    offers_by_status: {},
    trades_by_status: {},
    reports_by_status: {},
  });
  const [pilotSellers, setPilotSellers] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);

  // Resolve report modal state
  const [activeReport, setActiveReport] = useState<any | null>(null);
  const [resolveStatus, setResolveStatus] = useState('RESOLVED_CLOSED');
  const [resolveNote, setResolveNote] = useState('');
  const [resolving, setResolving] = useState(false);

  const handleRecheckConfigFromD1 = useCallback(async () => {
    if (recheckLockRef.current || savingLockRef.current) return;
    recheckLockRef.current = true;
    setRechecking(true);
    const loadSeq = ++configLoadSeqRef.current;
    try {
      const res = await fetchWithFiniteTimeout(
        '/api/admin/peer-market/config',
        {
          headers: getAdminHeaders(),
          cache: 'no-store',
        },
        requestTimeoutMs
      );
      const json: any = await res.json().catch(() => null);
      const parsed = validatePeerConfigResponse(res.ok, json, { requireVersion: true });
      if (loadSeq !== configLoadSeqRef.current || savingLockRef.current) return;

      if (!parsed.ok || !parsed.configVersion) {
        const isMissingVersion = !parsed.ok ? Boolean(parsed.missingVersion) : !parsed.configVersion;
        setSaveFeedback({
          kind: 'unverified',
          errorCode: isMissingVersion
            ? 'PEER_CONFIG_VERSION_MISSING'
            : String(json?.error_code || 'PEER_CONFIG_READ_FAILED'),
          serverMessage: parsed.ok ? 'Missing config_version' : parsed.error,
          missingVersion: isMissingVersion,
        });
        onShowToast?.(
          t('peerMarket.actionFailed'),
          isMissingVersion
            ? t('peerMarket.admin.saveMissingVersionBanner')
            : t('peerMarket.admin.saveUnverifiedBanner'),
          'error'
        );
        return;
      }

      if (parsed.metrics) setMetrics(parsed.metrics);
      const latestVersion = parsed.configVersion;
      const attempt = pendingSaveAttemptRef.current;

      if (!attempt) {
        // No pending save attempt: safely hydrate current authoritative config & version
        setConfig(parsed.config);
        setConfigVersion(latestVersion);
        setConfigSlice({ status: 'ready' });
        setSaveFeedback(null);
        return;
      }

      const decision = reconcilePeerSaveAfterGet(attempt, parsed.config, latestVersion);
      if (decision === 'confirmed_saved') {
        // D1 already persisted the exact frozen submitted draft — confirm with 0 extra POSTs!
        pendingSaveAttemptRef.current = null;
        setConfig(parsed.config);
        setConfigVersion(latestVersion);
        setConfigSlice({ status: 'ready' });
        setSaveFeedback(null);
        setRecheckConfirmed(true);
        onShowToast?.(t('peerMarket.admin.configSaved'), '', 'success');
        return;
      }

      if (decision === 'not_persisted_retryable') {
        // D1 is still at the exact original baseVersion and differs from submitted draft -> unlock conditional retry
        pendingSaveAttemptRef.current = null;
        setConfig(clonePeerConfigPayload(attempt.submittedConfig));
        setConfigVersion(latestVersion);
        setConfigSlice({ status: 'ready' });
        setSaveFeedback({
          kind: 'write_failed',
          errorCode: 'PEER_CONFIG_NOT_PERSISTED',
        });
        return;
      }

      // Another admin changed config concurrently -> keep Save locked & expose current D1 preview + Reload button
      pendingSaveAttemptRef.current = null;
      setConfigVersion(latestVersion);
      setConfigSlice({ status: 'ready' });
      setSaveFeedback({
        kind: 'conflict',
        errorCode: 'PEER_CONFIG_CONFLICT',
        conflictServerConfig: parsed.config,
      });
    } catch (err: any) {
      if (loadSeq !== configLoadSeqRef.current || savingLockRef.current) return;
      setSaveFeedback({
        kind: 'unverified',
        errorCode: err?.name === 'AbortError' ? 'RECHECK_TIMEOUT' : 'NETWORK_ERROR',
        serverMessage: String(err?.message || 'Network error'),
      });
    } finally {
      recheckLockRef.current = false;
      setRechecking(false);
    }
  }, [onShowToast, requestTimeoutMs, setSaveFeedback, t]);

  const loadConfigSlice = useCallback(
    async (options?: { allowOverwritePending?: boolean }) => {
      if (savingLockRef.current || recheckLockRef.current) {
        return;
      }
      if (
        !options?.allowOverwritePending &&
        (pendingSaveAttemptRef.current || saveFeedbackRef.current?.kind === 'unverified')
      ) {
        await handleRecheckConfigFromD1();
        return;
      }

      const loadSeq = ++configLoadSeqRef.current;
      pendingSaveAttemptRef.current = null;
      setConfigSlice({ status: 'loading' });
      setSaveFeedback(null);
      setRecheckConfirmed(false);
      try {
        const res = await fetchWithFiniteTimeout(
          '/api/admin/peer-market/config',
          {
            headers: getAdminHeaders(),
            cache: 'no-store',
          },
          requestTimeoutMs
        );
        const json: any = await res.json().catch(() => null);
        // Ignore stale GET if a POST or newer GET started while this request was in flight (§4)
        if (loadSeq !== configLoadSeqRef.current || savingLockRef.current || pendingSaveAttemptRef.current) {
          return;
        }
        const parsed = validatePeerConfigResponse(res.ok, json, { requireVersion: true });
        if (parsed.ok && parsed.configVersion) {
          setConfig(parsed.config);
          setConfigVersion(parsed.configVersion);
          if (parsed.metrics) setMetrics(parsed.metrics);
          setConfigSlice({ status: 'ready' });
        } else {
          const isMissingVersion = !parsed.ok ? Boolean(parsed.missingVersion) : !parsed.configVersion;
          setConfigVersion(null);
          setConfigSlice({
            status: 'error',
            error: parsed.ok ? 'Missing config_version' : parsed.error,
            missingVersion: isMissingVersion,
          });
        }
      } catch (err: any) {
        if (loadSeq !== configLoadSeqRef.current || savingLockRef.current || pendingSaveAttemptRef.current) {
          return;
        }
        setConfigVersion(null);
        setConfigSlice({
          status: 'error',
          error: err?.name === 'AbortError' ? 'Request timed out' : String(err?.message || 'Network error'),
        });
      }
    },
    [handleRecheckConfigFromD1, requestTimeoutMs, setSaveFeedback]
  );

  const loadSellersSlice = useCallback(async () => {
    setSellersSlice({ status: 'loading' });
    try {
      const res = await fetchWithFiniteTimeout(
        '/api/admin/peer-market/pilot-sellers',
        {
          headers: getAdminHeaders(),
          cache: 'no-store',
        },
        requestTimeoutMs
      );
      const json: any = await res.json().catch(() => null);
      const parsed = validatePeerSellersResponse(res.ok, json);
      if (parsed.ok) {
        setPilotSellers(parsed.sellers);
        setSellersSlice({ status: 'ready' });
      } else {
        setSellersSlice({ status: 'error', error: parsed.error });
      }
    } catch (err: any) {
      setSellersSlice({ status: 'error', error: String(err?.message || 'Network error') });
    }
  }, [requestTimeoutMs]);

  const loadReportsSlice = useCallback(async () => {
    setReportsSlice({ status: 'loading' });
    try {
      const res = await fetchWithFiniteTimeout(
        '/api/admin/peer-market/reports?status=ALL&limit=50',
        {
          headers: getAdminHeaders(),
          cache: 'no-store',
        },
        requestTimeoutMs
      );
      const json: any = await res.json().catch(() => null);
      const parsed = validatePeerReportsResponse(res.ok, json);
      if (parsed.ok) {
        setReports(parsed.reports);
        setReportsSlice({ status: 'ready' });
      } else {
        setReportsSlice({ status: 'error', error: parsed.error });
      }
    } catch (err: any) {
      setReportsSlice({ status: 'error', error: String(err?.message || 'Network error') });
    }
  }, [requestTimeoutMs]);

  const loadAll = useCallback(async () => {
    if (savingLockRef.current || recheckLockRef.current) return;
    await Promise.all([loadConfigSlice(), loadSellersSlice(), loadReportsSlice()]);
  }, [loadConfigSlice, loadSellersSlice, loadReportsSlice]);

  const loading =
    configSlice.status === 'loading' ||
    sellersSlice.status === 'loading' ||
    reportsSlice.status === 'loading';
  const missingVersionBlocked = !hasValidPeerConfigVersion(configVersion);
  const saveBlockedForRecovery =
    saveFeedback?.kind === 'unverified' ||
    saveFeedback?.kind === 'conflict' ||
    rechecking ||
    missingVersionBlocked;
  const fieldsLockedForInFlightOrReconcile =
    saving || rechecking || saveFeedback?.kind === 'unverified';
  const configEditable = canEditPeerConfigFields(configSlice, fieldsLockedForInFlightOrReconcile);
  const sellersEditable = canEditPeerPilotSellers(configSlice, sellersSlice, fieldsLockedForInFlightOrReconcile);
  const saveAllowed = canSavePeerConfig(configSlice, sellersSlice, saving, saveBlockedForRecovery);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveConfig = async () => {
    // Hard runtime guard (K7 / P1): never POST default/unloaded config if required slices are not ready
    if (!canSavePeerConfig(configSlice, sellersSlice, saving)) {
      return;
    }
    if (saveBlockedForRecovery || savingLockRef.current || recheckLockRef.current) {
      return;
    }
    if (!hasValidPeerConfigVersion(configVersion)) {
      setSaveFeedback({
        kind: 'unverified',
        errorCode: 'PEER_CONFIG_VERSION_MISSING',
        missingVersion: true,
      });
      return;
    }
    const localValidated = validatePeerConfigPayloadStrict(config);
    if (!localValidated.ok) {
      setSaveFeedback({ kind: 'validation', errorCode: 'INVALID_PEER_CONFIG_SCHEMA', serverMessage: localValidated.error });
      onShowToast?.(t('peerMarket.errorTitle'), localValidated.error, 'error');
      return;
    }

    const frozenDraft = clonePeerConfigPayload(localValidated.config);
    const baseVersion = configVersion.trim();
    pendingSaveAttemptRef.current = {
      submittedConfig: frozenDraft,
      baseVersion,
      submittedAtMs: Date.now(),
    };
    // Invalidate any stale in-flight loadConfigSlice GET started before this POST (§4)
    configLoadSeqRef.current += 1;

    savingLockRef.current = true;
    setSaving(true);
    setRecheckConfirmed(false);
    try {
      const requestBody = { ...frozenDraft, expected_version: baseVersion };
      const res = await fetchWithFiniteTimeout(
        '/api/admin/peer-market/config',
        {
          method: 'POST',
          headers: getAdminHeaders(),
          cache: 'no-store',
          body: JSON.stringify(requestBody),
        },
        requestTimeoutMs
      );
      const json: any = await res.json().catch(() => null);
      const parsed = validatePeerConfigResponse(res.ok, json, { requireVersion: true });
      if (parsed.ok && parsed.configVersion) {
        pendingSaveAttemptRef.current = null;
        setConfig(parsed.config);
        setConfigVersion(parsed.configVersion);
        setSaveFeedback(null);
        onShowToast?.(t('peerMarket.admin.configSaved'), '', 'success');
      } else {
        // Preserve admin's local draft untouched and surface outcome-specific recovery action
        const kind = classifyPeerSaveFailure(res.status, json);
        const isMissingVersion = !parsed.ok ? Boolean(parsed.missingVersion) : !parsed.configVersion;
        const missingVer = Boolean(res.ok && isMissingVersion);
        if (kind !== 'unverified') {
          pendingSaveAttemptRef.current = null;
        }
        setSaveFeedback({
          kind,
          errorCode: missingVer
            ? 'PEER_CONFIG_VERSION_MISSING'
            : typeof json?.error_code === 'string'
              ? json.error_code
              : undefined,
          serverMessage: parsed.ok ? 'Missing config_version' : parsed.error,
          missingVersion: missingVer,
          ...(kind === 'conflict' && json?.current_config && validatePeerConfigPayloadStrict(json.current_config).ok
            ? { conflictServerConfig: (validatePeerConfigPayloadStrict(json.current_config) as { ok: true; config: PeerMarketConfigPayload }).config }
            : {}),
        });
        onShowToast?.(
          t('peerMarket.actionFailed'),
          kind === 'unverified'
            ? (missingVer ? t('peerMarket.admin.saveMissingVersionBanner') : t('peerMarket.admin.saveUnverifiedBanner'))
            : (parsed.ok ? '' : parsed.error || ''),
          'error'
        );
      }
    } catch (err: any) {
      // Network drop / lost response / timeout AFTER request left browser -> MUST reconcile via GET from D1! (§4 / Muse #2)
      setSaveFeedback({
        kind: 'unverified',
        errorCode: err?.name === 'AbortError' ? 'SAVE_TIMEOUT' : 'NETWORK_RESPONSE_LOST',
        serverMessage: String(err?.message || 'Network error'),
      });
      onShowToast?.(t('peerMarket.actionFailed'), t('peerMarket.admin.saveUnverifiedBanner'), 'error');
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  const openResolveModal = (rep: any) => {
    setActiveReport(rep);
    setResolveStatus(rep.status === 'OPEN' ? 'RESOLVED_CLOSED' : rep.status);
    setResolveNote(rep.admin_resolution || '');
    resolveDialogRef.current?.showModal();
  };

  const closeResolveModal = () => {
    if (resolveDialogRef.current) {
      resolveDialogRef.current.returnValue = '';
      if (resolveDialogRef.current.open) resolveDialogRef.current.close();
    }
  };

  const handleSubmitResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeReport?.id || resolveNote.trim().length < 4) return;
    setResolving(true);
    try {
      const res = await fetch(`/api/admin/peer-market/reports/${encodeURIComponent(activeReport.id)}/resolve`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          status: resolveStatus,
          admin_resolution: resolveNote.trim(),
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (res.ok && json.success) {
        closeResolveModal();
        onShowToast?.(t('peerMarket.admin.resolvedToast'), '', 'success');
        await loadAll();
      } else {
        onShowToast?.(t('peerMarket.actionFailed'), json?.error || '', 'error');
      }
    } finally {
      setResolving(false);
    }
  };

  const togglePilotSeller = (sellerId: string) => {
    if (!sellersEditable) return;
    setConfig((prev) => {
      const has = prev.pilot_seller_ids.includes(sellerId);
      return {
        ...prev,
        pilot_seller_ids: has
          ? prev.pilot_seller_ids.filter((id) => id !== sellerId)
          : [...prev.pilot_seller_ids, sellerId],
      };
    });
  };

  const openReportsCount = Number(metrics?.reports_by_status?.OPEN || 0) + Number(metrics?.reports_by_status?.IN_REVIEW || 0);
  const kpiValue = (val: number) =>
    configSlice.status === 'ready' ? val : configSlice.status === 'loading' ? '…' : '—';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Handshake className="w-5 h-5 text-emerald-500" />
            <span>{t('peerMarket.admin.title')}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('peerMarket.admin.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
            {t('peerMarket.admin.kpiFeeBadge')}
          </span>
          <button
            type="button"
            data-testid="peer-refresh-all-btn"
            disabled={saving || rechecking}
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || rechecking ? 'animate-spin' : ''}`} />
            <span>{t('peerMarket.refreshBtn')}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards (Isolated from Shop Revenue / Core Ledger) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[11px] text-slate-500">{t('peerMarket.admin.kpiActiveListings')}</div>
          <div className="text-xl font-extrabold mt-1 text-emerald-600 dark:text-emerald-400">
            {kpiValue(Number(metrics?.listings_by_status?.ACTIVE || 0))}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[11px] text-slate-500">{t('peerMarket.admin.kpiPendingOffers')}</div>
          <div className="text-xl font-extrabold mt-1 text-amber-600 dark:text-amber-400">
            {kpiValue(Number(metrics?.offers_by_status?.PENDING || 0))}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[11px] text-slate-500">{t('peerMarket.admin.kpiReservedTrades')}</div>
          <div className="text-xl font-extrabold mt-1 text-sky-600 dark:text-sky-400">
            {kpiValue(Number(metrics?.trades_by_status?.RESERVED || 0))}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[11px] text-slate-500">{t('peerMarket.admin.kpiCompletedTrades')}</div>
          <div className="text-xl font-extrabold mt-1 text-emerald-700 dark:text-emerald-300">
            {kpiValue(Number(metrics?.trades_by_status?.COMPLETED || 0))}
          </div>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[11px] text-slate-500">{t('peerMarket.admin.kpiOpenReports')}</div>
          <div className="text-xl font-extrabold mt-1 text-rose-600 dark:text-rose-400">{kpiValue(openReportsCount)}</div>
        </div>
      </div>

      {/* Server Pilot Config Panel */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>{t('peerMarket.admin.configTitle')}</span>
          </h3>
          <button
            type="button"
            data-testid="peer-save-config-btn"
            disabled={!saveAllowed}
            onClick={handleSaveConfig}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? t('peerMarket.admin.saving') : t('peerMarket.admin.saveConfigBtn')}</span>
          </button>
        </div>

        {configSlice.status === 'error' && (
          <div
            data-testid="peer-config-error-banner"
            data-missing-version={configSlice.missingVersion ? 'true' : 'false'}
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {configSlice.missingVersion
                  ? t('peerMarket.admin.saveMissingVersionBanner')
                  : t('peerMarket.admin.configLoadError')}
              </span>
            </div>
            <button
              type="button"
              data-testid="peer-config-retry-btn"
              onClick={() => loadConfigSlice({ allowOverwritePending: true })}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer shrink-0"
            >
              {t('peerMarket.admin.retryBtn')}
            </button>
          </div>
        )}

        {saveFeedback && (
          <div
            data-testid="peer-save-error-banner"
            data-error-kind={saveFeedback.kind}
            role="alert"
            className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border text-xs ${
              saveFeedback.kind === 'unverified' || saveFeedback.kind === 'conflict'
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1 space-y-1">
                <span className="break-words block">
                  {saveFeedback.kind === 'unverified'
                    ? (saveFeedback.missingVersion
                        ? t('peerMarket.admin.saveMissingVersionBanner')
                        : t('peerMarket.admin.saveUnverifiedBanner'))
                    : saveFeedback.kind === 'conflict'
                      ? t('peerMarket.admin.saveConflictBanner')
                      : saveFeedback.kind === 'forbidden'
                        ? t('peerMarket.admin.saveForbiddenBanner')
                        : saveFeedback.kind === 'validation'
                          ? t('peerMarket.admin.saveValidationBanner')
                          : t('peerMarket.admin.saveFailedBanner')}
                </span>
                {saveFeedback.kind === 'conflict' && saveFeedback.conflictServerConfig && (
                  <span
                    data-testid="peer-conflict-live-preview"
                    className="block text-[11px] opacity-90 font-mono break-words"
                  >
                    {t('peerMarket.admin.conflictLivePreview', {
                      enabled: String(saveFeedback.conflictServerConfig.enabled),
                      allowCreate: String(saveFeedback.conflictServerConfig.allow_create),
                      holdHours: String(saveFeedback.conflictServerConfig.default_hold_hours),
                      ttlHours: String(saveFeedback.conflictServerConfig.default_offer_ttl_hours),
                    })}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {saveFeedback.kind === 'write_failed' && (
                <button
                  type="button"
                  data-testid="peer-save-retry-btn"
                  disabled={!saveAllowed}
                  onClick={handleSaveConfig}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('peerMarket.admin.retrySaveBtn')}
                </button>
              )}
              {saveFeedback.kind === 'unverified' && (
                <button
                  type="button"
                  data-testid="peer-recheck-config-btn"
                  disabled={rechecking}
                  onClick={handleRecheckConfigFromD1}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {rechecking ? t('peerMarket.admin.recheckingD1Btn') : t('peerMarket.admin.recheckD1Btn')}
                </button>
              )}
              {saveFeedback.kind === 'conflict' && (
                <button
                  type="button"
                  data-testid="peer-reload-current-btn"
                  disabled={loading}
                  onClick={() => loadConfigSlice({ allowOverwritePending: true })}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {t('peerMarket.admin.reloadCurrentBtn')}
                </button>
              )}
            </div>
          </div>
        )}

        {recheckConfirmed && !saveFeedback && (
          <div
            data-testid="peer-recheck-confirmed-banner"
            role="status"
            className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t('peerMarket.admin.recheckConfirmedBanner')}</span>
          </div>
        )}

        <div className={`grid grid-cols-1 md:grid-cols-2 gap-3 text-xs ${!configEditable ? 'opacity-60' : ''}`}>
          <label className={`flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 ${configEditable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
            <input
              type="checkbox"
              data-testid="peer-flag-enabled"
              disabled={!configEditable}
              checked={config.enabled}
              onChange={(e) => {
                setRecheckConfirmed(false);
                if (saveFeedback?.kind === 'validation') setSaveFeedback(null);
                setConfig((p) => ({ ...p, enabled: e.target.checked }));
              }}
              className="mt-0.5"
            />
            <span className="font-semibold">{t('peerMarket.admin.flagEnabled')}</span>
          </label>
          <label className={`flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 ${configEditable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
            <input
              type="checkbox"
              data-testid="peer-flag-allow-create"
              disabled={!configEditable}
              checked={config.allow_create}
              onChange={(e) => {
                setRecheckConfirmed(false);
                if (saveFeedback?.kind === 'validation') setSaveFeedback(null);
                setConfig((p) => ({ ...p, allow_create: e.target.checked }));
              }}
              className="mt-0.5"
            />
            <div>
              <div className="font-semibold">{t('peerMarket.admin.flagAllowCreate')}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{t('peerMarket.admin.flagAllowCreateHint')}</div>
            </div>
          </label>
        </div>

        <div className={`grid grid-cols-1 md:grid-cols-3 gap-3 text-xs ${!configEditable ? 'opacity-60' : ''}`}>
          <label className={`flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 ${configEditable ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
            <input
              type="checkbox"
              data-testid="peer-flag-open-all"
              disabled={!configEditable}
              checked={config.pilot_open_all_sellers}
              onChange={(e) => {
                setRecheckConfirmed(false);
                if (saveFeedback?.kind === 'validation') setSaveFeedback(null);
                setConfig((p) => ({ ...p, pilot_open_all_sellers: e.target.checked }));
              }}
            />
            <span className="font-medium">{t('peerMarket.admin.flagOpenAllSellers')}</span>
          </label>
          <div className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 shrink-0">{t('peerMarket.fieldHoldHours')}:</span>
            <input
              type="number"
              data-testid="peer-hold-hours-input"
              min={1}
              max={168}
              disabled={!configEditable}
              value={config.default_hold_hours}
              onChange={(e) => {
                setRecheckConfirmed(false);
                if (saveFeedback?.kind === 'validation') setSaveFeedback(null);
                setConfig((p) => ({
                  ...p,
                  default_hold_hours: e.target.value === '' ? 0 : Number(e.target.value),
                }));
              }}
              className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
            />
          </div>
          <div className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <span className="text-slate-500 shrink-0">Offer TTL (h):</span>
            <input
              type="number"
              data-testid="peer-offer-ttl-input"
              min={1}
              max={72}
              disabled={!configEditable}
              value={config.default_offer_ttl_hours}
              onChange={(e) => {
                setRecheckConfirmed(false);
                if (saveFeedback?.kind === 'validation') setSaveFeedback(null);
                setConfig((p) => ({
                  ...p,
                  default_offer_ttl_hours: e.target.value === '' ? 0 : Number(e.target.value),
                }));
              }}
              className="w-20 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
            />
          </div>
        </div>

        <div className="space-y-1.5" data-testid="peer-pilot-sellers-section">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
            <span>{t('peerMarket.admin.pilotSellersLabel')}</span>
            <span
              data-testid="peer-pilot-sellers-count"
              data-sellers-status={sellersSlice.status}
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border tabular-nums ${
                sellersSlice.status === 'error'
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {sellersSlice.status === 'loading' || configSlice.status === 'loading'
                ? t('peerMarket.admin.pilotSellersLoading')
                : sellersSlice.status === 'error'
                  ? t('peerMarket.admin.pilotSellersErrorBadge')
                  : t('peerMarket.admin.pilotSellersSummary', {
                      selected: config.pilot_seller_ids.length,
                      total: pilotSellers.length,
                    })}
            </span>
          </div>
          {sellersSlice.status === 'loading' ? (
            <div data-testid="peer-pilot-sellers-loading" className="text-xs text-slate-500 dark:text-slate-400">
              {t('peerMarket.admin.pilotSellersLoadingList')}
            </div>
          ) : sellersSlice.status === 'error' ? (
            <div
              data-testid="peer-sellers-error-banner"
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{t('peerMarket.admin.pilotSellersLoadError')}</span>
              </div>
              <button
                type="button"
                data-testid="peer-sellers-retry-btn"
                onClick={loadSellersSlice}
                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer shrink-0"
              >
                {t('peerMarket.admin.retryBtn')}
              </button>
            </div>
          ) : pilotSellers.length === 0 ? (
            <div data-testid="peer-pilot-sellers-empty" className="text-xs text-slate-500">
              {t('peerMarket.admin.pilotSellersEmpty')}
            </div>
          ) : (
            <div className="space-y-2">
              {configEditable && config.pilot_seller_ids.length === 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('peerMarket.admin.pilotSellersNoneSelectedHint')}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {pilotSellers.map((s) => {
                  const selected = config.pilot_seller_ids.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      disabled={!sellersEditable}
                      aria-pressed={selected}
                      data-pilot-selected={selected ? 'true' : 'false'}
                      onClick={() => togglePilotSeller(s.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-50 disabled:cursor-not-allowed ${
                        sellersEditable ? 'cursor-pointer' : 'cursor-not-allowed'
                      } ${
                        selected
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      <span aria-hidden="true">{selected ? '✓' : '+'}</span>
                      <span>
                        {s.name} ({s.status})
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          selected
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {selected
                          ? t('peerMarket.admin.pilotSellerBadgeAllowed')
                          : t('peerMarket.admin.pilotSellerBadgeCandidate')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Incident Reports Table — Rule 9 Single-Screen First (table-fixed w-full, total 100%, 0px overflow) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={tableCaptionId} className="text-sm font-extrabold flex items-center gap-2">
            <Flag className="w-4 h-4 text-rose-500" />
            <span>{t('peerMarket.admin.reportsTableTitle')}</span>
          </h3>
          {reportsSlice.status === 'error' && (
            <button
              type="button"
              data-testid="peer-reports-retry-btn"
              onClick={loadReportsSlice}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              {t('peerMarket.admin.retryBtn')}
            </button>
          )}
        </div>

        {reportsSlice.status === 'error' && (
          <div
            data-testid="peer-reports-error-banner"
            role="alert"
            className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{t('peerMarket.admin.reportsLoadError')}</span>
          </div>
        )}

        <div tabIndex={0} role="region" aria-labelledby={tableCaptionId} className="w-full overflow-x-auto">
          <table className="table-fixed w-full border-collapse text-xs">
            <caption className="sr-only">{t('peerMarket.admin.reportsTableTitle')}</caption>
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-[11px] text-slate-500 uppercase">
                <th className="w-[26%] py-2 pr-2 font-bold">{t('peerMarket.admin.colTradeItem')}</th>
                <th className="w-[26%] py-2 px-2 font-bold">{t('peerMarket.admin.colReporterReason')}</th>
                <th className="w-[18%] py-2 px-2 font-bold">{t('peerMarket.admin.colConfirmations')}</th>
                <th className="w-[14%] py-2 px-2 font-bold">{t('peerMarket.admin.colStatus')}</th>
                <th className="w-[16%] py-2 pl-2 font-bold text-right">{t('peerMarket.admin.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {reportsSlice.status === 'loading' ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    {t('peerMarket.admin.reportsLoading')}
                  </td>
                </tr>
              ) : reportsSlice.status === 'error' ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-rose-600 dark:text-rose-400">
                    {t('peerMarket.admin.reportsLoadError')}
                  </td>
                </tr>
              ) : reports.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    {t('peerMarket.admin.reportsEmpty')}
                  </td>
                </tr>
              ) : (
                reports.map((rep) => (
                  <tr key={rep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-2 align-top">
                      <div className="font-mono font-bold text-[11px] truncate" title={rep.trade_code || rep.trade_id}>
                        {rep.trade_code || rep.trade_id}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white truncate" title={rep.item_title_snapshot}>
                        {rep.item_title_snapshot || rep.listing_id}
                      </div>
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                        {formatPeerVnd(Number(rep.item_price_vnd || 0), language)} · 0 ₫
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top">
                      <div className="font-bold truncate" title={rep.reporter_display_name || rep.reporter_member_id}>
                        {rep.reporter_display_name || rep.reporter_member_id} ({rep.reporter_role})
                      </div>
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold truncate">
                        {t(`peerMarket.reportReasons.${rep.reason_code}`)}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate" title={rep.reason_detail}>
                        {rep.reason_detail}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top text-[11px]">
                      <div className="flex items-center gap-1">
                        {rep.seller_confirmed_delivered_at ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 text-amber-500 shrink-0" />
                        )}
                        <span className="truncate">{t('peerMarket.sellerLabel')}</span>
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        {rep.buyer_confirmed_received_at ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 text-amber-500 shrink-0" />
                        )}
                        <span className="truncate">{t('peerMarket.buyerLabel')}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 align-top">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          rep.status === 'OPEN'
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {t(`peerMarket.reportStatuses.${rep.status}`)}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 align-top text-right">
                      <button
                        type="button"
                        onClick={() => openResolveModal(rep)}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {t('peerMarket.admin.resolveBtn')}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Native <dialog>: Resolve Incident */}
      <dialog
        ref={resolveDialogRef}
        aria-labelledby={resolveHeadingId}
        onClose={() => {
          if (resolveDialogRef.current) resolveDialogRef.current.returnValue = '';
        }}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 p-0 shadow-2xl"
      >
        <form className="peer-form p-4 sm:p-5 space-y-3 text-xs" onSubmit={handleSubmitResolve}>
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <h1 id={resolveHeadingId} className="text-base font-extrabold">
              {t('peerMarket.admin.resolveModalTitle')}
            </h1>
            <button
              type="button"
              onClick={closeResolveModal}
              aria-label={t('peerMarket.closeBtn')}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {activeReport && (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-1">
              <div className="font-mono font-bold">{activeReport.trade_code}</div>
              <div className="font-semibold">{activeReport.item_title_snapshot}</div>
              <p className="text-slate-600 dark:text-slate-300">{activeReport.reason_detail}</p>
            </div>
          )}

          <div>
            <label htmlFor="admin-resolve-status" className="block font-bold mb-1">
              {t('peerMarket.admin.fieldResolutionStatus')}
            </label>
            <select
              id="admin-resolve-status"
              value={resolveStatus}
              onChange={(e) => setResolveStatus(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            >
              {(['IN_REVIEW', 'RESOLVED_CLOSED', 'RESOLVED_REOPEN_LISTING', 'RESOLVED_MARK_COMPLETED'] as const).map((st) => (
                <option key={st} value={st}>
                  {t(`peerMarket.reportStatuses.${st}`)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="admin-resolve-note" className="block font-bold mb-1">
              {t('peerMarket.admin.fieldResolutionNote')}
            </label>
            <textarea
              id="admin-resolve-note"
              required
              minLength={4}
              maxLength={1000}
              rows={3}
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              autoFocus
              onClick={closeResolveModal}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {t('peerMarket.cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={resolving}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {t('peerMarket.admin.submitResolveBtn')}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
};

export default PeerMarketModule;
