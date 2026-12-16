import { ensureSchemaUpgrades, lastSchemaTiming } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { resolveShippingCredentials } from '../../../services/shipping_carrier_service';
import { readPlatformWalletEnabledStrict } from '../../../services/marketplace_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  RESEND_API_KEY?: string;
  GHTK_API_TOKEN?: string;
  GHN_API_TOKEN?: string;
  GHN_SHOP_ID?: string;
  VIETTEL_POST_TOKEN?: string;
  SHIPPING_WEBHOOK_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  SEPAY_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function maskSecret(str?: string | null): string {
  if (!str) return '';
  const s = String(str).trim();
  if (s.length <= 8) return '••••••••';
  const prefix = s.slice(0, 4);
  const suffix = s.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

function isValidApiKey(str?: string | null): boolean {
  if (!str) return false;
  const s = String(str).trim();
  if (s.length < 16) return false;
  if (s.includes('*') || s.includes('•')) return false;
  const lower = s.toLowerCase();
  const blockedPlaceholders = [
    'change_me',
    'placeholder',
    'your_',
    'example',
    'api_key',
    'apikey',
    'active',
    'sepay_api',
    'sample',
    'dummy',
    'test_key',
    'demo_key',
  ];
  if (blockedPlaceholders.some((kw) => lower.includes(kw))) {
    return false;
  }
  return true;
}

async function readSystemSettingJson(db: D1Database, key: string): Promise<any> {
  try {
    const row = await db.prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1').bind(key).first<any>();
    if (row?.value) {
      return typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    }
  } catch {}
  return null;
}

/**
 * GET /api/admin/automation/status
 * Lấy trạng thái sức khỏe và cấu hình tổng thể của 6 kênh tích hợp cốt lõi
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const reqStart = Date.now();
  const { request, env } = context;
  const colo = String((request as any).cf?.colo || 'unknown');

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const authStart = Date.now();
    const authCheck = await verifyAdminAuth(request, env as any, 'AUTOMATION_CENTER_FULL');
    const authMs = Date.now() - authStart;
    if (!authCheck.authorized) {
      const totalMs = Date.now() - reqStart;
      return new Response(
        JSON.stringify({ success: false, message: authCheck.error || 'Yêu cầu quyền quản trị Automation Center.' }),
        {
          status: authCheck.statusCode || 401,
          headers: {
            ...CORS_HEADERS,
            'X-Timing-D1-Ms': String(authMs),
            'X-Timing-Total-Ms': String(totalMs),
            'Server-Timing': `auth;dur=${authMs},d1_total;dur=${authMs},total;dur=${totalMs};desc="colo=${colo}"`,
          },
        }
      );
    }

    const schemaStart = Date.now();
    await ensureSchemaUpgrades(env.DB);
    const schemaMs = Date.now() - schemaStart;

    // 1–6. Chạy song song toàn bộ truy vấn D1 độc lập bằng Promise.all (giảm từ 5 round-trip tuần tự xuống 1)
    let d1Latency = 0;
    let d1TablesCount = 0;
    let d1Healthy = false;
    let sepayConfig: any = null;
    let teleConfig: any = null;
    let automationToggles: Record<string, boolean> = {
      sepay: true,
      telegram: true,
      resend: true,
      shipping: true,
      google: true,
      d1: true,
    };

    const parallelStart = Date.now();
    const [probeRes, tablesResult, sysRes, toggleRes, walletGateRes] = await Promise.all([
      (async () => {
        const t0 = Date.now();
        try {
          await env.DB.prepare('SELECT 1').first();
          return { ok: true, ms: Math.max(1, Date.now() - t0) };
        } catch {
          return { ok: false, ms: Date.now() - t0 };
        }
      })(),
      (async () => {
        const t0 = Date.now();
        const val = await env.DB
          .prepare("SELECT count(*) as count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
          .first<any>()
          .catch(() => null);
        return { val, ms: Date.now() - t0 };
      })(),
      (async () => {
        const t0 = Date.now();
        const val = await env.DB
          .prepare("SELECT key, value FROM system_settings WHERE key IN ('wcg_admin_sepay_v4', 'wcg_telegram_config_v1', 'telegram_settings_v1', 'wcg_email_provider_config_v1')")
          .all<any>()
          .catch(() => ({ results: [] as any[] }));
        return { val, ms: Date.now() - t0 };
      })(),
      (async () => {
        const t0 = Date.now();
        const val = await env.DB
          .prepare("SELECT value_json FROM admin_settings WHERE key = 'automation_toggles' LIMIT 1")
          .first<any>()
          .catch(() => null);
        return { val, ms: Date.now() - t0 };
      })(),
      readPlatformWalletEnabledStrict(env.DB).catch(() => ({ ok: false, enabled: false })),
    ]);
    const parallelMs = Date.now() - parallelStart;
    const tablesRes = tablesResult.val;
    const sysRows = sysRes.val;
    const toggleRow = toggleRes.val;
    const platformWalletEnabled = Boolean(walletGateRes?.ok && walletGateRes?.enabled === true);

    d1Healthy = probeRes.ok;
    d1Latency = probeRes.ms;
    d1TablesCount = tablesRes?.count || 0;

    let emailConfig: any = null;
    let legacyTeleConfig: any = null;
    if (sysRows && Array.isArray(sysRows.results)) {
      for (const r of sysRows.results) {
        if (!r?.key || !r?.value) continue;
        try {
          const parsed = typeof r.value === 'string' ? JSON.parse(r.value) : r.value;
          if (r.key === 'wcg_admin_sepay_v4') sepayConfig = parsed;
          if (r.key === 'wcg_telegram_config_v1') teleConfig = parsed;
          if (r.key === 'telegram_settings_v1') legacyTeleConfig = parsed;
          if (r.key === 'wcg_email_provider_config_v1') emailConfig = parsed;
        } catch {}
      }
    }
    if (!teleConfig && legacyTeleConfig) {
      teleConfig = legacyTeleConfig;
    }

    if (toggleRow?.value_json) {
      try {
        automationToggles = { ...automationToggles, ...JSON.parse(toggleRow.value_json) };
      } catch {}
    }

    // 2. Kiểm tra SePay Gateway
    const sepayKey = String(sepayConfig?.apiKey || sepayConfig?.api_key || env.SEPAY_API_KEY || '').trim();
    const sepayValidKey = isValidApiKey(sepayKey);
    const sepayHasConnectedFlag = Boolean(sepayConfig?.isConnected === true || sepayConfig?.is_connected === true);
    const sepayConnected = Boolean(sepayValidKey && sepayHasConnectedFlag && (sepayConfig?.enabled !== false));

    // 3. Kiểm tra Telegram Bot (ưu tiên wcg_telegram_config_v1 -> telegram_settings_v1 -> env.TELEGRAM_BOT_TOKEN)
    const teleToken = String(teleConfig?.botToken || teleConfig?.bot_token || legacyTeleConfig?.botToken || legacyTeleConfig?.bot_token || env.TELEGRAM_BOT_TOKEN || '').trim();
    const teleValidToken = isValidApiKey(teleToken) && teleToken.includes(':');
    const teleConnected = Boolean(teleValidToken && (teleConfig?.enabled !== false));

    // 4. Kiểm tra Email Provider (ưu tiên D1 wcg_email_provider_config_v1 + Env RESEND/BREVO/SENDGRID)
    const resendKey = String(
      emailConfig?.resendApiKey ||
        emailConfig?.resend_api_key ||
        (emailConfig?.provider === 'resend' || !emailConfig?.provider ? emailConfig?.apiKey : '') ||
        emailConfig?.brevoApiKey ||
        emailConfig?.sendgridApiKey ||
        env.RESEND_API_KEY ||
        ''
    ).trim();
    const resendConnected = Boolean(
      (isValidApiKey(resendKey) && (resendKey.startsWith('re_') || resendKey.startsWith('xkeysib-') || resendKey.startsWith('SG.')))
    );

    // 5. Kiểm tra Logistics / Hãng Vận Chuyển (Env Vars > Encrypted D1 Config)
    const shipCreds = await resolveShippingCredentials(env).catch(() => null);
    const ghtkToken = String(shipCreds?.ghtkToken || env.GHTK_API_TOKEN || '').trim();
    const ghnToken = String(shipCreds?.ghnToken || env.GHN_API_TOKEN || '').trim();
    const viettelToken = String(shipCreds?.vtpToken || env.VIETTEL_POST_TOKEN || '').trim();
    const shippingTokens = [ghtkToken, ghnToken, viettelToken].filter((t) => isValidApiKey(t));
    const shippingConnected = shippingTokens.length > 0;
    const shippingCarriersCount = shippingTokens.length;

    // 6. Kiểm tra Google OAuth2
    const googleClientId = String(env.GOOGLE_CLIENT_ID || '').trim();
    const googleConnected = Boolean(googleClientId && googleClientId.endsWith('.apps.googleusercontent.com') && googleClientId.length >= 20);

    const probeMs = Math.max(probeRes.ms, tablesResult.ms);
    const settingsMs = Math.max(sysRes.ms, toggleRes.ms);
    const d1TotalMs = authMs + schemaMs + parallelMs;

    const services = [
      {
        id: 'sepay',
        name: 'SePay VietQR Gateway',
        category: 'payment',
        enabled: platformWalletEnabled ? (automationToggles.sepay ?? true) : false,
        status: !platformWalletEnabled
          ? 'disabled'
          : sepayConnected
            ? 'connected'
            : sepayValidKey
              ? 'configuring'
              : 'disconnected',
        statusLabel: !platformWalletEnabled ? 'DISABLED (Non-Custodial Direct Mode)' : undefined,
        maskedKey: sepayValidKey ? maskSecret(sepayKey) : '',
        latencyMs: undefined,
        description: platformWalletEnabled
          ? 'Cổng thanh toán tự động VietQR nhận tiền 0 giây và kích hoạt đơn hàng.'
          : 'DISABLED (Non-Custodial Direct Mode) — Ví Sàn đang tắt, đơn hàng thanh toán trực tiếp về cổng người bán.',
        lastChecked: new Date().toISOString(),
        details: {
          accountNumber: sepayConfig?.accountNumber || sepayConfig?.account_number || '',
          bankName: sepayConfig?.bankName || sepayConfig?.bank_name || '',
          autoFulfill: Boolean(sepayConfig?.autoConfirm ?? sepayConfig?.auto_confirm_order),
          platformWalletEnabled,
        },
      },
      {
        id: 'telegram',
        name: 'Telegram Bot & Channel',
        category: 'alert',
        enabled: automationToggles.telegram ?? true,
        status: teleConnected ? 'connected' : (teleValidToken ? 'configuring' : 'disconnected'),
        maskedKey: teleValidToken ? maskSecret(teleToken) : '',
        latencyMs: undefined,
        description: 'Bắn thông báo đơn mới, báo cáo doanh thu và cảnh báo bảo mật tới Quản trị.',
        lastChecked: new Date().toISOString(),
        details: {
          chatId: teleConfig?.chatId || teleConfig?.adminChatId || teleConfig?.channel_id || '',
          webhookEnabled: Boolean(teleConfig?.webhook_active || teleConfig?.enabled),
        },
      },
      {
        id: 'resend',
        name: 'Resend Email Service',
        category: 'notification',
        enabled: automationToggles.resend ?? true,
        status: resendConnected ? 'connected' : (resendKey ? 'configuring' : 'disconnected'),
        maskedKey: resendConnected ? maskSecret(resendKey) : '',
        latencyMs: undefined,
        description: 'Gửi email mã xác nhận OTP, hóa đơn mua hàng và email thông báo khách.',
        lastChecked: new Date().toISOString(),
        details: {
          provider: 'Resend Cloudflare Integration',
          senderDomain: 'codegame.shop / universal-mall',
        },
      },
      {
        id: 'shipping',
        name: 'Logistics (GHTK / GHN / Viettel Post)',
        category: 'logistics',
        enabled: automationToggles.shipping ?? true,
        status: shippingConnected ? 'connected' : 'disconnected',
        maskedKey: shippingConnected ? maskSecret(shippingTokens[0]) : '',
        latencyMs: undefined,
        description: 'Đồng bộ tính phí vận chuyển tự động và cập nhật trạng thái đơn vật lý.',
        lastChecked: new Date().toISOString(),
        details: {
          activeCarriers: shippingCarriersCount,
          supported: ['GHTK', 'GHN', 'VIETTEL_POST'],
        },
      },
      {
        id: 'google',
        name: 'Google Identity OAuth2',
        category: 'auth',
        enabled: automationToggles.google ?? true,
        status: googleConnected ? 'connected' : (googleClientId ? 'configuring' : 'disconnected'),
        maskedKey: googleConnected ? maskSecret(googleClientId) : '',
        latencyMs: undefined,
        description: 'Đăng nhập và tạo tài khoản 1 chạm cho khách hàng qua Google Account.',
        lastChecked: new Date().toISOString(),
        details: {
          clientIdSet: Boolean(googleClientId),
        },
      },
      {
        id: 'd1',
        name: 'Cloudflare D1 & KV Engine',
        category: 'database',
        enabled: automationToggles.d1 ?? true,
        status: d1Healthy ? 'connected' : 'error',
        latencyMs: d1Healthy ? d1Latency : undefined,
        description: 'Cơ sở dữ liệu Edge phân tán toàn cầu và bộ nhớ cache tốc độ cao.',
        lastChecked: new Date().toISOString(),
        details: {
          tablesCount: d1TablesCount,
          engine: 'Cloudflare D1 SQLite Edge',
          latency: d1Healthy ? `${d1Latency}ms` : 'N/A',
        },
      },
    ];

    const operationalServices = services.filter((s) => s.status !== 'disabled');
    const activeCount = operationalServices.filter((s) => s.status === 'connected').length;
    const latencies = operationalServices.map((s) => s.latencyMs).filter((n): n is number => typeof n === 'number');
    const avgLatency = latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;
    const healthyMinCount = Math.max(1, Math.min(4, operationalServices.length));

    return new Response(
      JSON.stringify({
        success: true,
        summary: {
          totalServices: operationalServices.length,
          disabledCount: services.length - operationalServices.length,
          activeCount,
          platformWalletEnabled,
          averageLatencyMs: avgLatency,
          overallStatus: activeCount >= healthyMinCount ? 'healthy' : 'degraded',
          timestamp: new Date().toISOString(),
        },
        services,
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'X-Timing-D1-Ms': String(d1TotalMs),
          'X-Timing-Total-Ms': String(Date.now() - reqStart),
          'Server-Timing': `auth;dur=${authMs},schema;dur=${schemaMs},schema_mig_select;dur=${lastSchemaTiming.migSelectMs},schema_ddl;dur=${lastSchemaTiming.ddlMs},probe;dur=${probeMs},settings;dur=${settingsMs},d1_total;dur=${d1TotalMs},total;dur=${Date.now() - reqStart};desc="colo=${colo}"`,
        },
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Lỗi kiểm tra trạng thái tự động hóa.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
