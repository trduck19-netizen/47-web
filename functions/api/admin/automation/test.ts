import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { pingConfiguredShippingCarriers, resolveShippingCredentials } from '../../../services/shipping_carrier_service';
import { isDummySepayApiKey } from '../sepay/config';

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
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/admin/automation/test
 * Kích hoạt kiểm tra kết nối trực tiếp (Live Ping) hoặc kiểm tra cấu hình (Config Check) với timeout 6 giây
 */
async function readSystemSettingJson(db: D1Database, key: string): Promise<any> {
  try {
    const row = await db.prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1').bind(key).first<any>();
    if (row?.value) {
      return typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    }
  } catch {}
  return null;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const serviceId = String(body.serviceId || '').toLowerCase().trim();

    let authCheck = await verifyAdminAuth(request, env as any, 'AUTOMATION_CENTER_FULL');
    if (!authCheck.authorized && serviceId === 'sepay') {
      const sepayAuthCheck = await verifyAdminAuth(request, env as any, 'SEPAY_FULL');
      if (sepayAuthCheck.authorized) {
        authCheck = sepayAuthCheck;
      }
    }
    if (!authCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: authCheck.error || 'Yêu cầu quyền quản trị Automation Center.' }),
        { status: authCheck.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    if (!serviceId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Vui lòng chỉ định serviceId cần kiểm tra.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const t0 = Date.now();

    // 1. D1 Database & KV Test
    if (serviceId === 'd1') {
      try {
        await env.DB.prepare('SELECT 1').first();
        const latencyMs = Math.max(1, Date.now() - t0);
        const count = await env.DB.prepare("SELECT count(*) as count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").first<any>();
        return new Response(
          JSON.stringify({
            success: true,
            latencyMs,
            message: `Kết nối CSDL Cloudflare D1 phản hồi thực tế trong ${latencyMs}ms (${count?.count || 0} bảng).`,
            details: { tables: count?.count || 0 },
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({ success: false, latencyMs: Date.now() - t0, message: `Lỗi kết nối D1: ${err.message}` }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 2. SePay Gateway Test
    if (serviceId === 'sepay') {
      const rawBodyKey = body.apiKey !== undefined && body.apiKey !== null ? String(body.apiKey).trim() : '';
      const hasUnmaskedBodyKey = rawBodyKey.length > 0 && !rawBodyKey.includes('••••');

      let key = '';
      if (hasUnmaskedBodyKey) {
        if (rawBodyKey.length < 6 || isDummySepayApiKey(rawBodyKey)) {
          return new Response(
            JSON.stringify({
              success: false,
              latencyMs: Date.now() - t0,
              message: 'SePay API Key không hợp lệ hoặc là khóa mẫu (dummy/placeholder). Vui lòng nhập khóa thật từ my.sepay.vn.',
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
        key = rawBodyKey;
      } else {
        const [priv, cfg] = await Promise.all([
          readSystemSettingJson(env.DB, 'wcg_admin_sepay_private_v1'),
          readSystemSettingJson(env.DB, 'wcg_admin_sepay_v4'),
        ]);
        const savedCandidate = String(priv?.apiKey || cfg?.apiKey || cfg?.api_key || env.SEPAY_API_KEY || '').trim();
        if (!savedCandidate || savedCandidate.length < 6 || isDummySepayApiKey(savedCandidate)) {
          return new Response(
            JSON.stringify({
              success: false,
              latencyMs: Date.now() - t0,
              message: 'Chưa cấu hình SePay API Key hợp lệ trong hệ thống.',
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
        key = savedCandidate;
      }

      // Ping SePay API với timeout 6 giây (chỉ kiểm tra, KHÔNG tự ý ghi đè system_settings['wcg_admin_sepay_v4'])
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      try {
        const pingRes = await fetch('https://my.sepay.vn/userapi/transactions/list?limit=1', {
          headers: { Authorization: `Bearer ${key}` },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        const latencyMs = Math.max(1, Date.now() - t0);

        if (pingRes.status === 200) {
          return new Response(
            JSON.stringify({
              success: true,
              latencyMs,
              message: `Kết nối SePay Gateway thành công (${latencyMs}ms). Khóa API hợp lệ!`,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              latencyMs,
              message: `SePay phản hồi mã lỗi HTTP ${pingRes.status}. Vui lòng kiểm tra lại API Key.`,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      } catch (err: any) {
        clearTimeout(timeoutId);
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Date.now() - t0,
            message: `Không thể kết nối máy chủ SePay: ${err.name === 'AbortError' ? 'Hết thời gian chờ (Timeout 6s)' : err.message}`,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 3. Telegram Bot Test (ưu tiên wcg_telegram_config_v1 -> telegram_settings_v1 -> env.TELEGRAM_BOT_TOKEN)
    if (serviceId === 'telegram') {
      const [ssotTele, legacyTele] = await Promise.all([
        readSystemSettingJson(env.DB, 'wcg_telegram_config_v1'),
        readSystemSettingJson(env.DB, 'telegram_settings_v1'),
      ]);
      const token = String(
        ssotTele?.bot_token ||
          ssotTele?.botToken ||
          legacyTele?.botToken ||
          legacyTele?.bot_token ||
          env.TELEGRAM_BOT_TOKEN ||
          ''
      ).trim();

      if (!token) {
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Date.now() - t0,
            message: 'Chưa cấu hình Telegram Bot Token trong hệ thống.',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      try {
        const pingRes = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        const latencyMs = Math.max(1, Date.now() - t0);
        const data = await pingRes.json().catch(() => ({}));

        if (pingRes.ok && data?.ok) {
          return new Response(
            JSON.stringify({
              success: true,
              latencyMs,
              message: `Kết nối Telegram Bot @${data.result?.username || 'Bot'} thành công (${latencyMs}ms)!`,
              details: data.result,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              latencyMs,
              message: `Telegram phản hồi: ${data?.description || 'Token không hợp lệ.'}`,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      } catch (err: any) {
        clearTimeout(timeoutId);
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Date.now() - t0,
            message: `Không thể kết nối Telegram API: ${err.name === 'AbortError' ? 'Hết thời gian chờ (Timeout 6s)' : err.message}`,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 4. Resend Email Test (đọc D1 wcg_email_provider_config_v1 + env.RESEND_API_KEY & nhận diện sending-only key)
    if (serviceId === 'resend') {
      const emailCfg = await readSystemSettingJson(env.DB, 'wcg_email_provider_config_v1');
      const key = String(
        emailCfg?.resendApiKey ||
          emailCfg?.resend_api_key ||
          ((!emailCfg?.provider || emailCfg?.provider === 'resend') ? emailCfg?.apiKey : '') ||
          env.RESEND_API_KEY ||
          ''
      ).trim();
      if (!key) {
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Date.now() - t0,
            message: 'Chưa thiết lập Resend API Key trong cấu hình Email hoặc biến môi trường Cloudflare.',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (!key.startsWith('re_') || key.length < 15) {
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Date.now() - t0,
            message: 'RESEND_API_KEY không đúng định dạng chuẩn (bắt đầu bằng re_...).',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      try {
        const pingRes = await fetch('https://api.resend.com/domains', {
          headers: { Authorization: `Bearer ${key}` },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        const latencyMs = Math.max(1, Date.now() - t0);
        const errBody: any = pingRes.ok ? null : await pingRes.json().catch(() => ({}));
        const errText = String(errBody?.message || errBody?.name || '').toLowerCase();
        const isSendingOnlyValid =
          (pingRes.status === 401 || pingRes.status === 403) &&
          (errText.includes('restricted to only send') || errText.includes('restricted_api_key'));

        if (pingRes.ok || pingRes.status === 200 || isSendingOnlyValid) {
          return new Response(
            JSON.stringify({
              success: true,
              latencyMs,
              message: isSendingOnlyValid
                ? `Xác thực Resend Email Service thành công (${latencyMs}ms — khóa Sending-Only hợp lệ)!`
                : `Xác thực Resend Email Service thành công (${latencyMs}ms). Khóa API hợp lệ!`,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              latencyMs,
              message: `Resend báo lỗi HTTP ${pingRes.status}. Vui lòng kiểm tra lại API Key.`,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      } catch (err: any) {
        clearTimeout(timeoutId);
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Date.now() - t0,
            message: `Lỗi kết nối Resend API: ${err.name === 'AbortError' ? 'Timeout 6s' : err.message}`,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 5. Shipping / Logistics Live Connection Test (Env Vars > Encrypted D1 Config)
    if (serviceId === 'shipping') {
      const creds = await resolveShippingCredentials(env);
      const hasAnyToken = Boolean(creds.ghtkToken || (creds.ghnToken && creds.ghnShopId) || creds.vtpToken);
      if (!hasAnyToken) {
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs: Math.max(1, Date.now() - t0),
            message: 'Chưa thiết lập Token hãng vận chuyển (GHTK / GHN / Viettel Post) tại Quản Trị > Đơn Hàng hoặc Cloudflare Secrets.',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const ping = await pingConfiguredShippingCarriers(env);
      const latencyMs = Math.max(1, Date.now() - t0);
      return new Response(
        JSON.stringify({
          success: ping.success,
          latencyMs,
          message: ping.results.map((r) => r.statusText).join(' | '),
          details: {
            checkType: 'live_ping',
            mode: creds.mode,
            ghtk: { configured: Boolean(creds.ghtkToken), source: creds.ghtkSource },
            ghn: { configured: Boolean(creds.ghnToken && creds.ghnShopId), source: creds.ghnSource },
            viettelPost: { configured: Boolean(creds.vtpToken), source: creds.vtpSource },
            results: ping.results,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 6. Google Identity OAuth2 Config Check
    if (serviceId === 'google') {
      const clientId = env.GOOGLE_CLIENT_ID || '';
      const latencyMs = Math.max(1, Date.now() - t0);

      if (!clientId) {
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs,
            message: 'Kiểm tra cấu hình: Chưa thiết lập biến môi trường GOOGLE_CLIENT_ID.',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (!clientId.endsWith('.apps.googleusercontent.com')) {
        return new Response(
          JSON.stringify({
            success: false,
            latencyMs,
            message: 'Kiểm tra cấu hình: GOOGLE_CLIENT_ID không đúng định dạng (*.apps.googleusercontent.com).',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          latencyMs,
          message: 'Kiểm tra cấu hình: Google OAuth Client ID đúng định dạng và sẵn sàng (Config Check).',
          details: { checkType: 'config_check', clientIdPrefix: clientId.slice(0, 12) + '...' },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, message: `Dịch vụ '${serviceId}' không hỗ trợ kiểm tra.` }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Lỗi kiểm tra dịch vụ.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
