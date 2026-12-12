import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import {
  UNIFIED_EMAIL_CONFIG_KEY,
  resolveEmailProviderConfig,
  validateSenderEmail,
} from '../../../services/email_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  EMAIL_FROM?: string;
  ALLOW_LEGACY_EMAIL_SENDER?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/notifications/settings
 * Lấy cấu hình email & thông báo hệ thống từ khóa SSOT wcg_email_provider_config_v1 (+ Env Secrets + fallback đọc 3 khóa cũ)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const authCheck = await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
    if (!authCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: authCheck.error || 'Yêu cầu quyền NOTIFICATIONS_FULL.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    const resolved = await resolveEmailProviderConfig(env.DB, env);

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          provider: resolved.provider,
          sender_name: resolved.fromName || 'Pine Universal Mall',
          sender_email: resolved.fromEmail,
          reply_to: resolved.replyTo,
          notify_on_new_code: resolved.preferences.notify_on_new_code,
          notify_on_order_completed: resolved.preferences.notify_on_order_completed,
          notify_on_deposit_success: resolved.preferences.notify_on_deposit_success,
          batch_size: resolved.preferences.batch_size,
          daily_limit: resolved.preferences.daily_limit,
          resend_api_key_configured: Boolean(resolved.resendApiKey),
          brevo_api_key_configured: Boolean(resolved.brevoApiKey),
          sendgrid_api_key_configured: Boolean(resolved.sendgridApiKey),
          is_enabled: resolved.isEnabled,
          has_valid_sender: resolved.hasValidSender,
          env_configured: resolved.envConfigured,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error.message || 'Lỗi lấy cấu hình email.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/admin/notifications/settings
 * Cập nhật cấu hình email & thông báo hệ thống vào khóa SSOT wcg_email_provider_config_v1
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const authCheck = await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
    if (!authCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: authCheck.error || 'Yêu cầu quyền NOTIFICATIONS_FULL.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const body = (await request.json().catch(() => ({}))) as any;
    const allowExplicitOverride =
      String(env.ALLOW_LEGACY_EMAIL_SENDER || '').trim().toLowerCase() === 'true';

    // Đọc unified config hiện tại (+ fallback đọc tương thích 3 khóa cũ)
    const unifiedRow = await env.DB.prepare(
      'SELECT value FROM system_settings WHERE key = ? LIMIT 1'
    ).bind(UNIFIED_EMAIL_CONFIG_KEY).first<{ value: string }>().catch(() => null);

    let currentUnified: Record<string, any> = {};
    if (unifiedRow && unifiedRow.value) {
      try {
        currentUnified = JSON.parse(unifiedRow.value) || {};
      } catch {}
    }
    const resolvedCurrent = await resolveEmailProviderConfig(env.DB, env);

    const nextProvider =
      body.provider !== undefined
        ? (String(body.provider).toLowerCase() === 'brevo'
            ? 'brevo'
            : String(body.provider).toLowerCase() === 'sendgrid'
              ? 'sendgrid'
              : 'resend')
        : resolvedCurrent.provider;

    let nextSenderEmail = String(
      currentUnified.senderEmail || currentUnified.sender_email || resolvedCurrent.fromEmail || ''
    ).trim();
    if (body.sender_email !== undefined || body.senderEmail !== undefined) {
      const rawSender = String(body.sender_email ?? body.senderEmail ?? '').trim();
      if (rawSender) {
        const senderCheck = validateSenderEmail(rawSender, { allowExplicitOverride });
        if (!senderCheck.valid) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_SENDER_EMAIL',
              message: 'Địa chỉ email người gửi không hợp lệ hoặc sử dụng tên miền chưa xác minh (webcodegame.vn / codegame.shop / .pages.dev).',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        nextSenderEmail = senderCheck.email;
      } else {
        nextSenderEmail = '';
      }
    }

    let nextReplyTo = String(
      currentUnified.replyTo || currentUnified.reply_to || resolvedCurrent.replyTo || ''
    ).trim();
    if (body.reply_to !== undefined || body.replyTo !== undefined) {
      const rawReplyTo = String(body.reply_to ?? body.replyTo ?? '').trim();
      if (rawReplyTo) {
        const replyCheck = validateSenderEmail(rawReplyTo, { allowExplicitOverride });
        if (!replyCheck.valid) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_REPLY_TO_EMAIL',
              message: 'Địa chỉ reply_to không hợp lệ hoặc sử dụng tên miền chưa xác minh.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        nextReplyTo = replyCheck.email;
      } else {
        nextReplyTo = '';
      }
    }

    const nextSenderName = String(
      body.sender_name !== undefined
        ? body.sender_name
        : body.senderName !== undefined
          ? body.senderName
          : currentUnified.senderName || resolvedCurrent.fromName || 'Pine Universal Mall'
    ).trim();

    let nextResendKey = String(
      currentUnified.resendApiKey ||
        currentUnified.resend_api_key ||
        ((!currentUnified.provider || currentUnified.provider === 'resend') ? currentUnified.apiKey : '') ||
        resolvedCurrent.resendApiKey ||
        ''
    ).trim();
    if (body.resend_api_key !== undefined) {
      const v = String(body.resend_api_key).trim();
      if (!v.includes('••••')) nextResendKey = v;
    }

    let nextBrevoKey = String(
      currentUnified.brevoApiKey ||
        currentUnified.brevo_api_key ||
        (currentUnified.provider === 'brevo' ? currentUnified.apiKey : '') ||
        resolvedCurrent.brevoApiKey ||
        ''
    ).trim();
    if (body.brevo_api_key !== undefined) {
      const v = String(body.brevo_api_key).trim();
      if (!v.includes('••••')) nextBrevoKey = v;
    }

    let nextSendgridKey = String(
      currentUnified.sendgridApiKey ||
        currentUnified.sendgrid_api_key ||
        (currentUnified.provider === 'sendgrid' ? currentUnified.apiKey : '') ||
        resolvedCurrent.sendgridApiKey ||
        ''
    ).trim();
    if (body.sendgrid_api_key !== undefined) {
      const v = String(body.sendgrid_api_key).trim();
      if (!v.includes('••••')) nextSendgridKey = v;
    }

    const nextActiveApiKey =
      nextProvider === 'brevo'
        ? nextBrevoKey
        : nextProvider === 'sendgrid'
          ? nextSendgridKey
          : nextResendKey;

    const updatedUnifiedConfig = {
      ...currentUnified,
      provider: nextProvider,
      apiKey: nextActiveApiKey,
      resendApiKey: nextResendKey,
      brevoApiKey: nextBrevoKey,
      sendgridApiKey: nextSendgridKey,
      senderEmail: nextSenderEmail,
      senderName: nextSenderName,
      replyTo: nextReplyTo,
      isEnabled:
        body.is_enabled !== undefined
          ? Boolean(body.is_enabled)
          : body.isEnabled !== undefined
            ? Boolean(body.isEnabled)
            : Boolean(currentUnified.isEnabled ?? resolvedCurrent.isEnabled),
      notify_on_new_code:
        body.notify_on_new_code !== undefined
          ? Boolean(body.notify_on_new_code)
          : resolvedCurrent.preferences.notify_on_new_code,
      notify_on_order_completed:
        body.notify_on_order_completed !== undefined
          ? Boolean(body.notify_on_order_completed)
          : resolvedCurrent.preferences.notify_on_order_completed,
      notify_on_deposit_success:
        body.notify_on_deposit_success !== undefined
          ? Boolean(body.notify_on_deposit_success)
          : resolvedCurrent.preferences.notify_on_deposit_success,
      batch_size:
        typeof body.batch_size === 'number'
          ? Math.max(1, Math.min(200, Math.round(body.batch_size)))
          : resolvedCurrent.preferences.batch_size,
      daily_limit:
        typeof body.daily_limit === 'number'
          ? Math.max(10, Math.round(body.daily_limit))
          : resolvedCurrent.preferences.daily_limit,
    };

    const now = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `).bind(UNIFIED_EMAIL_CONFIG_KEY, JSON.stringify(updatedUnifiedConfig), now).run();

    // Audit log
    const actorName = authCheck.adminName || authCheck.adminId || 'Admin API';
    const actorEmail = authCheck.adminId || authCheck.adminName || 'admin';
    await env.DB.prepare(`
      INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
      VALUES (?, ?, ?, 'NOTIFICATIONS_SETTINGS_UPDATE', 'system_settings', 'INFO', ?, ?)
    `).bind(
      `log_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
      actorName,
      actorEmail,
      JSON.stringify({ provider: nextProvider, sender_email: nextSenderEmail }),
      now
    ).run().catch(() => null);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Cập nhật cấu hình email thông báo thành công.',
        data: {
          provider: nextProvider,
          sender_name: nextSenderName,
          sender_email: nextSenderEmail,
          reply_to: nextReplyTo,
          notify_on_new_code: updatedUnifiedConfig.notify_on_new_code,
          notify_on_order_completed: updatedUnifiedConfig.notify_on_order_completed,
          notify_on_deposit_success: updatedUnifiedConfig.notify_on_deposit_success,
          batch_size: updatedUnifiedConfig.batch_size,
          daily_limit: updatedUnifiedConfig.daily_limit,
          is_enabled: updatedUnifiedConfig.isEnabled,
          resend_api_key_configured: Boolean(nextResendKey || env.RESEND_API_KEY),
          brevo_api_key_configured: Boolean(nextBrevoKey || env.BREVO_API_KEY),
          sendgrid_api_key_configured: Boolean(nextSendgridKey || env.SENDGRID_API_KEY),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error.message || 'Lỗi lưu cấu hình email.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
