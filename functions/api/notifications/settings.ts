import { verifyAdminAuth } from '../../services/mission_service';
import { getBrandIdentity } from '../../services/brand_service';
import {
  UNIFIED_EMAIL_CONFIG_KEY,
  maskEmailSecret,
  resolveEmailProviderConfig,
  validateSenderEmail,
} from '../../services/email_service';
import { DEFAULT_EMAIL_CONFIG } from './_emailHelper';

interface Env {
  DB?: any;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  EMAIL_FROM?: string;
  ALLOW_LEGACY_EMAIL_SENDER?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

async function isAuthorizedAdmin(request: Request, env: Env): Promise<{ authorized: boolean; adminId?: string }> {
  const auth = await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
  if (auth.authorized) {
    return { authorized: true, adminId: auth.adminId || auth.adminName || 'admin' };
  }
  return { authorized: false };
}

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Fetch email provider configuration (secrets are masked)
 */
export const onRequestGet = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const auth = await isAuthorizedAdmin(request, env);
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ success: false, message: 'Administrator permission required.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (env.DB) {
    try {
      const resolved = await resolveEmailProviderConfig(env.DB, env);
      const maskedConfig = {
        provider: resolved.provider === 'brevo' ? 'brevo' : resolved.provider === 'sendgrid' ? 'sendgrid' : 'resend',
        apiKey: maskEmailSecret(resolved.apiKey),
        senderEmail: resolved.fromEmail,
        senderName: resolved.fromName || DEFAULT_EMAIL_CONFIG.senderName,
        isEnabled: resolved.isEnabled,
        isConfigured: resolved.hasAnyProviderKey,
        hasValidSender: resolved.hasValidSender,
        envConfigured: resolved.envConfigured,
      };

      return new Response(
        JSON.stringify({ success: true, config: maskedConfig }),
        { headers: CORS_HEADERS }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({ success: false, message: err?.message || 'Error loading configuration' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return new Response(
    JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
    { status: 500, headers: CORS_HEADERS }
  );
};

/**
 * Save email provider configuration to SSOT key wcg_email_provider_config_v1
 */
export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const auth = await isAuthorizedAdmin(request, env);
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ success: false, message: 'Administrator permission required.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  try {
    const body: any = await request.json().catch(() => ({}));

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const row: any = await env.DB.prepare(
      'SELECT value FROM system_settings WHERE key = ? LIMIT 1'
    ).bind(UNIFIED_EMAIL_CONFIG_KEY).first().catch(() => null);

    let existingUnified: Record<string, any> = {};
    if (row && row.value) {
      try {
        existingUnified = JSON.parse(row.value) || {};
      } catch {}
    }

    const resolvedCurrent = await resolveEmailProviderConfig(env.DB, env);
    const rawProv = String(body.provider || existingUnified.provider || resolvedCurrent.provider || 'resend').toLowerCase().trim();
    const provider = rawProv === 'brevo' ? 'brevo' : rawProv === 'sendgrid' ? 'sendgrid' : 'resend';

    let finalApiKey = String(body.apiKey || '').trim();
    if (!finalApiKey || finalApiKey.includes('••••')) {
      finalApiKey =
        provider === 'brevo'
          ? String(existingUnified.brevoApiKey || existingUnified.brevo_api_key || (existingUnified.provider === 'brevo' ? existingUnified.apiKey : '') || resolvedCurrent.brevoApiKey || '').trim()
          : provider === 'sendgrid'
            ? String(existingUnified.sendgridApiKey || existingUnified.sendgrid_api_key || (existingUnified.provider === 'sendgrid' ? existingUnified.apiKey : '') || resolvedCurrent.sendgridApiKey || '').trim()
            : String(existingUnified.resendApiKey || existingUnified.resend_api_key || ((!existingUnified.provider || existingUnified.provider === 'resend') ? existingUnified.apiKey : '') || resolvedCurrent.resendApiKey || '').trim();
    }

    const allowExplicitOverride =
      String(env.ALLOW_LEGACY_EMAIL_SENDER || '').trim().toLowerCase() === 'true';
    const rawSenderInput = String(body.senderEmail ?? '').trim();
    let finalSenderEmail = '';
    if (rawSenderInput) {
      const senderCheck = validateSenderEmail(rawSenderInput, { allowExplicitOverride });
      if (!senderCheck.valid) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_SENDER_EMAIL',
            message: 'Sender email address is invalid or uses an unverified domain (webcodegame.vn / codegame.shop / .pages.dev).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      finalSenderEmail = senderCheck.email;
    }

    const brand = await getBrandIdentity(env.DB);
    const newConfig = {
      ...existingUnified,
      provider,
      apiKey: finalApiKey,
      ...(provider === 'brevo'
        ? { brevoApiKey: finalApiKey }
        : provider === 'sendgrid'
          ? { sendgridApiKey: finalApiKey }
          : { resendApiKey: finalApiKey }),
      senderEmail: finalSenderEmail,
      senderName: String(body.senderName || `${brand.brandName} - Event & Deal Alerts`).trim(),
      isEnabled: Boolean(body.isEnabled),
    };

    await env.DB.prepare(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).bind(UNIFIED_EMAIL_CONFIG_KEY, JSON.stringify(newConfig), new Date().toISOString()).run();

    const resolvedAfter = await resolveEmailProviderConfig(env.DB, env);
    const maskedConfig = {
      provider: newConfig.provider,
      apiKey: maskEmailSecret(finalApiKey || resolvedAfter.apiKey),
      senderEmail: newConfig.senderEmail || resolvedAfter.fromEmail,
      senderName: newConfig.senderName,
      isEnabled: newConfig.isEnabled,
      isConfigured: Boolean(finalApiKey || resolvedAfter.hasAnyProviderKey),
      hasValidSender: Boolean(newConfig.senderEmail || resolvedAfter.hasValidSender),
    };

    return new Response(
      JSON.stringify({ success: true, message: 'Email configuration saved successfully!', config: maskedConfig }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Error saving email configuration' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
