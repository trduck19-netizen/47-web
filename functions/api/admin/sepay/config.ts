import { ensureSchemaUpgrades, getSettingD1, setSettingD1, invalidateSettingMemoryCache, logAdminAudit } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  SEPAY_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
};

export const DEFAULT_SEPAY_CONFIG = {
  bankName: '',
  accountNumber: '',
  bankAccount: '',
  accountHolder: '',
  apiKey: '',
  paymentPrefix: 'UM',
  qrTemplate: 'compact2',
  isActive: false,
  isConnected: false,
  hasApiKey: false,
  webhookSecretSet: false,
  autoConfirm: true,
  minQrAmount: 2000,
  qrOrderExpiryMinutes: 15,
  autoCreditCoreRatio: 1,
  webhookUrl: 'https://universal-mall-shop.pages.dev/api/webhooks/sepay',
};

export function isDummySepayApiKey(raw: unknown): boolean {
  const k = String(raw ?? '').trim();
  if (!k) return true;
  if (k.includes('••••') || /\*{4,}/.test(k)) return true;
  const u = k.toUpperCase();
  return (
    u === 'SEPAY_KEY_MUSE_ACTIVE' ||
    u === 'CHANGE_ME' ||
    u === 'YOUR_API_KEY' ||
    u === 'YOUR_API_KEY_HERE' ||
    u.includes('SEPAY_KEY_MUSE') ||
    u.includes('CHANGE_ME') ||
    u.includes('YOUR_API_KEY') ||
    u.includes('PLACEHOLDER') ||
    u.includes('SAMPLE') ||
    u.includes('DUMMY') ||
    u.includes('TEST_KEY')
  );
}

export function isUnverifiedSepayAccountNumber(raw: unknown): boolean {
  const acc = String(raw ?? '').trim();
  if (!acc) return true;
  return (
    acc === '10004681879' ||
    acc === '0987654321' ||
    acc === '0900000001' ||
    acc === '0000000000'
  );
}

function maskToken(token?: string | null): string {
  const clean = String(token || '').trim();
  if (!clean || isDummySepayApiKey(clean)) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

async function readUnifiedSepayConfig(db: D1Database, envApiKey?: string) {
  const [v4, priv, legacy] = await Promise.all([
    getSettingD1<any>(db, 'wcg_admin_sepay_v4', null, true).catch(() => null),
    getSettingD1<any>(db, 'wcg_admin_sepay_private_v1', null, true).catch(() => null),
    getSettingD1<any>(db, 'wcg_sepay_config_v1', null, true).catch(() => null),
  ]);
  const primary = v4 && typeof v4 === 'object' ? v4 : legacy && typeof legacy === 'object' ? legacy : {};
  const candidates = [
    priv && typeof priv === 'object' ? priv.apiKey : '',
    primary.apiKey,
    primary.apiToken,
    legacy && typeof legacy === 'object' ? legacy.apiToken || legacy.apiKey : '',
    envApiKey,
  ];
  const rawKey =
    candidates
      .map((c) => String(c || '').trim())
      .find((c) => c.length > 0 && !isDummySepayApiKey(c)) || '';

  const rawAccountNumber = String(primary.accountNumber || '').trim();
  const isDummyAccount = isUnverifiedSepayAccountNumber(rawAccountNumber);
  const accountNumber = isDummyAccount ? '' : rawAccountNumber;
  const bankName = isDummyAccount ? '' : String(primary.bankName || '').trim();
  const holder = isDummyAccount ? '' : String(primary.bankAccount || primary.accountHolder || '').trim();
  const isConfigComplete = Boolean(rawKey && bankName && accountNumber);

  const merged = {
    ...DEFAULT_SEPAY_CONFIG,
    ...primary,
    bankName,
    accountNumber,
    bankAccount: holder,
    accountHolder: holder,
    paymentPrefix: String(primary.paymentPrefix || 'UM').trim().toUpperCase() || 'UM',
    isConnected: isConfigComplete ? Boolean(primary.isConnected ?? primary.isActive ?? false) : false,
    isActive: isConfigComplete ? Boolean(primary.isActive ?? primary.isConnected ?? false) : false,
    webhookUrl: String(primary.webhookUrl || DEFAULT_SEPAY_CONFIG.webhookUrl).trim(),
    webhookSecretSet: Boolean(rawKey),
    hasApiKey: Boolean(rawKey),
  };
  return { merged, rawKey };
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/sepay/config
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SEPAY_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const { merged, rawKey } = await readUnifiedSepayConfig(env.DB, env.SEPAY_API_KEY);
    const maskedKey = maskToken(rawKey);
    const config = {
      ...merged,
      apiKey: maskedKey,
      apiToken: maskedKey,
    };

    return new Response(
      JSON.stringify({
        success: true,
        config,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Server error while fetching SePay configuration: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/admin/sepay/config
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SEPAY_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'JSON payload required' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const { merged: existing, rawKey: existingRawKey } = await readUnifiedSepayConfig(env.DB, env.SEPAY_API_KEY);

    const clearConfig = body.clearConfig === true;
    const hasExplicitKeyField =
      Object.prototype.hasOwnProperty.call(body, 'apiKey') ||
      Object.prototype.hasOwnProperty.call(body, 'apiToken');
    const incomingKeyRaw = String(body.apiKey ?? body.apiToken ?? '').trim();
    const clearApiKey =
      clearConfig ||
      body.clearApiKey === true ||
      (hasExplicitKeyField && incomingKeyRaw === '');

    let effectiveRawKey = '';
    if (clearApiKey) {
      effectiveRawKey = '';
    } else if (!hasExplicitKeyField) {
      effectiveRawKey = existingRawKey;
    } else if (incomingKeyRaw.includes('••••')) {
      effectiveRawKey = existingRawKey;
    } else if (isDummySepayApiKey(incomingKeyRaw)) {
      effectiveRawKey = '';
    } else {
      effectiveRawKey = incomingKeyRaw;
    }

    const keyChanged = effectiveRawKey !== existingRawKey;

    const candidateAccountNumber = clearConfig
      ? ''
      : String(body.accountNumber ?? existing.accountNumber ?? '').trim();
    const hasUnverifiedIncomingAcc =
      candidateAccountNumber.length > 0 && isUnverifiedSepayAccountNumber(candidateAccountNumber);
    const resolvedAccountNumber =
      clearConfig || hasUnverifiedIncomingAcc ? '' : candidateAccountNumber;
    const resolvedBankName =
      clearConfig || hasUnverifiedIncomingAcc
        ? ''
        : String(body.bankName ?? existing.bankName ?? '').trim();
    const incomingHolder =
      clearConfig || hasUnverifiedIncomingAcc
        ? ''
        : String(body.bankAccount ?? body.accountHolder ?? existing.bankAccount ?? '').trim();

    const isConfigComplete = Boolean(effectiveRawKey && resolvedBankName && resolvedAccountNumber);
    const requestedIsConnected =
      body.isConnected !== undefined
        ? Boolean(body.isConnected)
        : keyChanged
          ? false
          : existing.isConnected;
    const requestedIsActive =
      body.isActive !== undefined
        ? Boolean(body.isActive)
        : body.isConnected !== undefined
          ? Boolean(body.isConnected)
          : existing.isActive;

    const updatedPublic = {
      ...existing,
      ...body,
      bankName: resolvedBankName,
      accountNumber: resolvedAccountNumber,
      bankAccount: incomingHolder,
      accountHolder: incomingHolder,
      paymentPrefix: String(body.paymentPrefix ?? existing.paymentPrefix ?? 'UM').trim().toUpperCase() || 'UM',
      isConnected: isConfigComplete ? requestedIsConnected : false,
      isActive: isConfigComplete ? requestedIsActive : false,
      webhookUrl: String(body.webhookUrl ?? existing.webhookUrl ?? DEFAULT_SEPAY_CONFIG.webhookUrl).trim(),
      webhookSecretSet: Boolean(effectiveRawKey),
      hasApiKey: Boolean(effectiveRawKey),
      updatedAt: new Date().toISOString(),
    };
    delete (updatedPublic as any).apiToken;
    delete (updatedPublic as any).clearConfig;
    delete (updatedPublic as any).clearApiKey;

    // Store raw API Key in dedicated secrets table + sync to SSOT wcg_admin_sepay_v4
    if (effectiveRawKey) {
      await setSettingD1(env.DB, 'wcg_admin_sepay_private_v1', { apiKey: effectiveRawKey });
      (updatedPublic as any).apiKey = effectiveRawKey;
    } else {
      await env.DB
        .prepare("DELETE FROM system_settings WHERE key IN ('wcg_admin_sepay_private_v1', 'wcg_sepay_config_v1')")
        .run()
        .catch(() => {});
      invalidateSettingMemoryCache('wcg_admin_sepay_private_v1');
      invalidateSettingMemoryCache('wcg_sepay_config_v1');
      (updatedPublic as any).apiKey = '';
    }

    await setSettingD1(env.DB, 'wcg_admin_sepay_v4', updatedPublic);

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'UPDATE_SEPAY_CONFIG',
      details: {
        bankName: updatedPublic.bankName,
        accountNumber: updatedPublic.accountNumber,
        isConnected: updatedPublic.isConnected,
        hasApiKey: Boolean(effectiveRawKey),
      },
    });

    const maskedKey = maskToken(effectiveRawKey);
    return new Response(
      JSON.stringify({
        success: true,
        message: 'Updated SePay configuration successfully.',
        config: {
          ...updatedPublic,
          apiKey: maskedKey,
          apiToken: maskedKey,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Server error while updating SePay configuration: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
