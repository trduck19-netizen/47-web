import { ensureSchemaUpgrades, getSettingD1, setSettingD1, logAdminAudit } from '../../../services/d1_service';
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

const DEFAULT_SEPAY_CONFIG = {
  bankName: '',
  accountNumber: '',
  bankAccount: '',
  accountHolder: '',
  paymentPrefix: 'UM',
  qrTemplate: 'compact2',
  isActive: false,
  isConnected: false,
  autoConfirm: true,
  minQrAmount: 2000,
  qrOrderExpiryMinutes: 15,
  autoCreditCoreRatio: 1,
  webhookUrl: 'https://universal-mall-shop.pages.dev/api/webhooks/sepay',
};

function maskToken(token?: string | null): string {
  const clean = String(token || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 4)}••••••••${clean.slice(-4)}`;
}

async function readUnifiedSepayConfig(db: D1Database, envApiKey?: string) {
  const [v4, priv, legacy] = await Promise.all([
    getSettingD1<any>(db, 'wcg_admin_sepay_v4', null).catch(() => null),
    getSettingD1<any>(db, 'wcg_admin_sepay_private_v1', null).catch(() => null),
    getSettingD1<any>(db, 'wcg_sepay_config_v1', null).catch(() => null),
  ]);
  const primary = v4 && typeof v4 === 'object' ? v4 : legacy && typeof legacy === 'object' ? legacy : {};
  const rawKey = String(
    (priv && typeof priv === 'object' ? priv.apiKey : '') ||
      primary.apiKey ||
      primary.apiToken ||
      (legacy && typeof legacy === 'object' ? legacy.apiToken || legacy.apiKey : '') ||
      envApiKey ||
      ''
  ).trim();
  const holder = String(primary.bankAccount || primary.accountHolder || '').trim();
  const merged = {
    ...DEFAULT_SEPAY_CONFIG,
    ...primary,
    bankName: String(primary.bankName || '').trim(),
    accountNumber: String(primary.accountNumber || '').trim(),
    bankAccount: holder,
    accountHolder: holder,
    paymentPrefix: String(primary.paymentPrefix || 'UM').trim().toUpperCase() || 'UM',
    isConnected: Boolean(primary.isConnected ?? primary.isActive ?? false),
    isActive: Boolean(primary.isActive ?? primary.isConnected ?? false),
    webhookUrl: String(primary.webhookUrl || DEFAULT_SEPAY_CONFIG.webhookUrl).trim(),
    hasApiKey: rawKey.length > 0 && !rawKey.includes('••••'),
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

    const auth = await verifyAdminAuth(request, env as any, 'WALLET_MANAGE');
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
      JSON.stringify({ success: false, error: 'Lỗi máy chủ khi lấy cấu hình SePay: ' + (err?.message || String(err)) }),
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

    const auth = await verifyAdminAuth(request, env as any, 'WALLET_MANAGE');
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

    const incomingHolder = String(body.bankAccount ?? body.accountHolder ?? existing.bankAccount ?? '').trim();
    const incomingKeyRaw = String(body.apiKey ?? body.apiToken ?? '').trim();
    const effectiveRawKey =
      !incomingKeyRaw || incomingKeyRaw.includes('••••') ? existingRawKey : incomingKeyRaw;
    const keyChanged = Boolean(incomingKeyRaw && !incomingKeyRaw.includes('••••') && incomingKeyRaw !== existingRawKey);

    const updatedPublic = {
      ...existing,
      ...body,
      bankName: String(body.bankName ?? existing.bankName ?? '').trim(),
      accountNumber: String(body.accountNumber ?? existing.accountNumber ?? '').trim(),
      bankAccount: incomingHolder,
      accountHolder: incomingHolder,
      paymentPrefix: String(body.paymentPrefix ?? existing.paymentPrefix ?? 'UM').trim().toUpperCase() || 'UM',
      isConnected: body.isConnected !== undefined ? Boolean(body.isConnected) : keyChanged ? false : existing.isConnected,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : body.isConnected !== undefined ? Boolean(body.isConnected) : existing.isActive,
      webhookUrl: String(body.webhookUrl ?? existing.webhookUrl ?? DEFAULT_SEPAY_CONFIG.webhookUrl).trim(),
      webhookSecretSet: Boolean(effectiveRawKey),
      hasApiKey: Boolean(effectiveRawKey),
      updatedAt: new Date().toISOString(),
    };
    delete (updatedPublic as any).apiToken;

    // Lưu raw API Key vào bảng bảo mật riêng + đồng bộ vào wcg_admin_sepay_v4 SSOT duy nhất
    if (effectiveRawKey) {
      await setSettingD1(env.DB, 'wcg_admin_sepay_private_v1', { apiKey: effectiveRawKey });
      (updatedPublic as any).apiKey = effectiveRawKey;
    } else {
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
        message: 'Đã cập nhật cấu hình SePay thành công.',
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
      JSON.stringify({ success: false, error: 'Lỗi máy chủ khi cập nhật cấu hình SePay: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
