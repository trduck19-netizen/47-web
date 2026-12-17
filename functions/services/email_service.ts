/**
 * Unified Transactional & Notification Email Service (SSOT)
 *
 * Resolution priority:
 * 1. Cloudflare Env Secrets (`RESEND_API_KEY`, `BREVO_API_KEY`, `SENDGRID_API_KEY`, `EMAIL_FROM`)
 * 2. Unified D1 `system_settings['wcg_email_provider_config_v1']`
 *    (+ read-only compatibility fallback from `wcg_email_settings_v1`,
 *     `wcg_email_service_config`, `wcg_admin_email_config_v4` — NEVER write to those 3 legacy keys)
 *
 * Fail-Closed:
 * - Zero hardcoded legacy domains (`webcodegame.vn`, `codegame.shop`, `.pages.dev`, `onboarding@resend.dev`)
 * - Zero MailChannels fallback
 * - Returns `503 EMAIL_SENDER_NOT_CONFIGURED` if no verified `fromEmail` is configured
 */

export const UNIFIED_EMAIL_CONFIG_KEY = 'wcg_email_provider_config_v1';

export const LEGACY_EMAIL_READONLY_KEYS = [
  'wcg_email_settings_v1',
  'wcg_email_service_config',
  'wcg_admin_email_config_v4',
] as const;

export type EmailProviderId = 'resend' | 'brevo' | 'sendgrid';

export interface EmailEnv {
  DB?: D1Database;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_PROVIDER?: string;
  ALLOW_LEGACY_EMAIL_SENDER?: string;
}

export interface EmailNotificationPreferences {
  notify_on_new_code: boolean;
  notify_on_order_completed: boolean;
  notify_on_deposit_success: boolean;
  batch_size: number;
  daily_limit: number;
}

export interface ResolvedEmailConfig {
  provider: EmailProviderId;
  apiKey: string;
  resendApiKey: string;
  brevoApiKey: string;
  sendgridApiKey: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  isEnabled: boolean;
  hasAnyProviderKey: boolean;
  hasValidSender: boolean;
  senderErrorCode?: 'EMAIL_SENDER_NOT_CONFIGURED';
  senderRejectedReason?: 'EMPTY' | 'INVALID_FORMAT' | 'UNVERIFIED_LEGACY_DOMAIN';
  envConfigured: {
    resend: boolean;
    brevo: boolean;
    sendgrid: boolean;
    emailFrom: boolean;
  };
  preferences: EmailNotificationPreferences;
}

export interface TransactionalEmailPayload {
  to: string | string[];
  toName?: string;
  subject: string;
  html: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
}

export interface SendEmailResult {
  success: boolean;
  provider?: string;
  messageId?: string;
  status?: number;
  code?: 'EMAIL_SENDER_NOT_CONFIGURED' | 'EMAIL_PROVIDER_NOT_CONFIGURED' | 'EMAIL_SEND_FAILED' | 'EMAIL_DISABLED' | 'INVALID_RECIPIENT';
  error?: string;
}

const DEFAULT_PREFERENCES: EmailNotificationPreferences = {
  notify_on_new_code: true,
  notify_on_order_completed: true,
  notify_on_deposit_success: true,
  batch_size: 50,
  daily_limit: 1000,
};

export function maskEmailSecret(rawKey: unknown): string {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  if (clean.length > 8) {
    return `${clean.substring(0, 4)}••••${clean.substring(clean.length - 4)}`;
  }
  return '••••••••';
}

export function isLegacyOrUnverifiedSenderDomain(email: string): boolean {
  const atIdx = email.lastIndexOf('@');
  if (atIdx < 0) return true;
  const domain = email.slice(atIdx + 1).trim().toLowerCase();
  if (!domain) return true;
  return (
    domain === 'webcodegame.vn' ||
    domain.endsWith('.webcodegame.vn') ||
    domain === 'codegame.shop' ||
    domain.endsWith('.codegame.shop') ||
    domain === 'pages.dev' ||
    domain.endsWith('.pages.dev')
  );
}

export function validateSenderEmail(
  rawEmail: unknown,
  options?: { allowExplicitOverride?: boolean }
): {
  valid: boolean;
  email: string;
  code?: 'EMAIL_SENDER_NOT_CONFIGURED';
  reason?: 'EMPTY' | 'INVALID_FORMAT' | 'UNVERIFIED_LEGACY_DOMAIN';
} {
  const clean = String(rawEmail || '').trim();
  if (!clean) {
    return { valid: false, email: '', code: 'EMAIL_SENDER_NOT_CONFIGURED', reason: 'EMPTY' };
  }
  if (/[\s<>\r\n]/.test(clean) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { valid: false, email: '', code: 'EMAIL_SENDER_NOT_CONFIGURED', reason: 'INVALID_FORMAT' };
  }
  if (!options?.allowExplicitOverride && isLegacyOrUnverifiedSenderDomain(clean)) {
    return {
      valid: false,
      email: '',
      code: 'EMAIL_SENDER_NOT_CONFIGURED',
      reason: 'UNVERIFIED_LEGACY_DOMAIN',
    };
  }
  return { valid: true, email: clean };
}

function normalizeProvider(raw: unknown): EmailProviderId {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'brevo') return 'brevo';
  if (s === 'sendgrid') return 'sendgrid';
  return 'resend';
}

function safeJsonParse(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, any>;
      }
    } catch {}
  }
  return null;
}

async function readEmailSettingsRows(
  db?: D1Database | null
): Promise<Record<string, Record<string, any>>> {
  const map: Record<string, Record<string, any>> = {};
  if (!db) return map;
  const allKeys = [UNIFIED_EMAIL_CONFIG_KEY, ...LEGACY_EMAIL_READONLY_KEYS];
  try {
    const placeholders = allKeys.map(() => '?').join(', ');
    const res = await db
      .prepare(`SELECT key, value FROM system_settings WHERE key IN (${placeholders})`)
      .bind(...allKeys)
      .all<{ key: string; value: string }>();
    for (const row of res?.results || []) {
      const parsed = safeJsonParse(row?.value);
      if (row?.key && parsed) {
        map[row.key] = parsed;
      }
    }
  } catch {
    // Fallback to single-key reads if a minimal test mock lacks IN(...) support
    for (const key of allKeys) {
      try {
        const row = await db
          .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
          .bind(key)
          .first<{ value: string }>();
        const parsed = safeJsonParse(row?.value);
        if (parsed) map[key] = parsed;
      } catch {}
    }
  }
  return map;
}

function extractKeysFromD1Entry(entry: Record<string, any> | undefined): {
  provider?: EmailProviderId;
  resendApiKey: string;
  brevoApiKey: string;
  sendgridApiKey: string;
  senderEmail: string;
  senderName: string;
  replyTo: string;
  isEnabled?: boolean;
  preferences?: Partial<EmailNotificationPreferences>;
} {
  if (!entry) {
    return {
      resendApiKey: '',
      brevoApiKey: '',
      sendgridApiKey: '',
      senderEmail: '',
      senderName: '',
      replyTo: '',
    };
  }
  const provider = entry.provider ? normalizeProvider(entry.provider) : undefined;
  const genericApiKey = String(entry.apiKey || '').trim();

  const resendApiKey = String(
    entry.resendApiKey ||
      entry.resend_api_key ||
      ((!provider || provider === 'resend') ? genericApiKey : '') ||
      ''
  ).trim();
  const brevoApiKey = String(
    entry.brevoApiKey ||
      entry.brevo_api_key ||
      (provider === 'brevo' ? genericApiKey : '') ||
      ''
  ).trim();
  const sendgridApiKey = String(
    entry.sendgridApiKey ||
      entry.sendgrid_api_key ||
      (provider === 'sendgrid' ? genericApiKey : '') ||
      ''
  ).trim();

  const senderEmail = String(
    entry.senderEmail || entry.sender_email || entry.fromEmail || ''
  ).trim();
  const senderName = String(
    entry.senderName || entry.sender_name || entry.fromName || ''
  ).trim();
  const replyTo = String(entry.replyTo || entry.reply_to || '').trim();

  return {
    provider,
    resendApiKey,
    brevoApiKey,
    sendgridApiKey,
    senderEmail,
    senderName,
    replyTo,
    isEnabled: typeof entry.isEnabled === 'boolean'
      ? entry.isEnabled
      : typeof entry.is_enabled === 'boolean'
        ? entry.is_enabled
        : undefined,
    preferences: {
      notify_on_new_code:
        entry.notify_on_new_code !== undefined ? Boolean(entry.notify_on_new_code) : undefined,
      notify_on_order_completed:
        entry.notify_on_order_completed !== undefined
          ? Boolean(entry.notify_on_order_completed)
          : undefined,
      notify_on_deposit_success:
        entry.notify_on_deposit_success !== undefined
          ? Boolean(entry.notify_on_deposit_success)
          : undefined,
      batch_size:
        typeof entry.batch_size === 'number' && Number.isFinite(entry.batch_size)
          ? Math.max(1, Math.min(200, Math.round(entry.batch_size)))
          : undefined,
      daily_limit:
        typeof entry.daily_limit === 'number' && Number.isFinite(entry.daily_limit)
          ? Math.max(10, Math.round(entry.daily_limit))
          : undefined,
    },
  };
}

export async function resolveEmailProviderConfig(
  db?: D1Database | null,
  env?: EmailEnv | Record<string, any> | null
): Promise<ResolvedEmailConfig> {
  const d1Map = await readEmailSettingsRows(db);
  const unified = extractKeysFromD1Entry(d1Map[UNIFIED_EMAIL_CONFIG_KEY]);
  const legacySettings = extractKeysFromD1Entry(d1Map.wcg_email_settings_v1);
  const legacyService = extractKeysFromD1Entry(d1Map.wcg_email_service_config);
  const legacyAdminV4 = extractKeysFromD1Entry(d1Map.wcg_admin_email_config_v4);

  const allowExplicitOverride =
    String(env?.ALLOW_LEGACY_EMAIL_SENDER || '').trim().toLowerCase() === 'true';

  // Priority 1: Cloudflare Env Secrets
  const envResendKey = String(env?.RESEND_API_KEY || '').trim();
  const envBrevoKey = String(env?.BREVO_API_KEY || '').trim();
  const envSendgridKey = String(env?.SENDGRID_API_KEY || '').trim();
  const envFromRaw = String(env?.EMAIL_FROM || '').trim();

  // Priority 2: Unified D1 key, then read-only fallback across 3 legacy D1 keys
  const resendApiKey =
    envResendKey ||
    unified.resendApiKey ||
    legacySettings.resendApiKey ||
    legacyService.resendApiKey ||
    legacyAdminV4.resendApiKey ||
    '';

  const brevoApiKey =
    envBrevoKey ||
    unified.brevoApiKey ||
    legacySettings.brevoApiKey ||
    legacyService.brevoApiKey ||
    legacyAdminV4.brevoApiKey ||
    '';

  const sendgridApiKey =
    envSendgridKey ||
    unified.sendgridApiKey ||
    legacySettings.sendgridApiKey ||
    legacyService.sendgridApiKey ||
    legacyAdminV4.sendgridApiKey ||
    '';

  const envProviderRaw = String(env?.EMAIL_PROVIDER || '').trim();
  let provider: EmailProviderId;
  if (envProviderRaw) {
    provider = normalizeProvider(envProviderRaw);
  } else if (envResendKey || envBrevoKey || envSendgridKey) {
    provider = envResendKey ? 'resend' : envBrevoKey ? 'brevo' : 'sendgrid';
  } else {
    provider =
      unified.provider || legacySettings.provider || legacyService.provider || legacyAdminV4.provider || 'resend';
  }

  if (provider === 'resend' && !resendApiKey) {
    if (brevoApiKey) provider = 'brevo';
    else if (sendgridApiKey) provider = 'sendgrid';
  } else if (provider === 'brevo' && !brevoApiKey) {
    if (resendApiKey) provider = 'resend';
    else if (sendgridApiKey) provider = 'sendgrid';
  } else if (provider === 'sendgrid' && !sendgridApiKey) {
    if (resendApiKey) provider = 'resend';
    else if (brevoApiKey) provider = 'brevo';
  }

  const candidateSenders = [
    envFromRaw,
    unified.senderEmail,
    legacySettings.senderEmail,
    legacyService.senderEmail,
    legacyAdminV4.senderEmail,
  ].filter(Boolean);

  let fromEmail = '';
  let senderRejectedReason: 'EMPTY' | 'INVALID_FORMAT' | 'UNVERIFIED_LEGACY_DOMAIN' = 'EMPTY';
  for (const candidate of candidateSenders) {
    const check = validateSenderEmail(candidate, { allowExplicitOverride });
    if (check.valid) {
      fromEmail = check.email;
      break;
    }
    if (check.reason && senderRejectedReason === 'EMPTY') {
      senderRejectedReason = check.reason;
    }
  }

  const fromName =
    unified.senderName ||
    legacySettings.senderName ||
    legacyService.senderName ||
    legacyAdminV4.senderName ||
    '';

  const rawReplyTo = unified.replyTo || legacySettings.replyTo || '';
  const replyToCheck = validateSenderEmail(rawReplyTo, { allowExplicitOverride });
  const replyTo = replyToCheck.valid ? replyToCheck.email : '';

  const activeApiKey =
    provider === 'brevo'
      ? brevoApiKey
      : provider === 'sendgrid'
        ? sendgridApiKey
        : resendApiKey;

  const hasAnyProviderKey = Boolean(resendApiKey || brevoApiKey || sendgridApiKey);
  const hasEnvKey = Boolean(envResendKey || envBrevoKey || envSendgridKey);
  const isEnabled =
    unified.isEnabled !== undefined ? unified.isEnabled : hasEnvKey || hasAnyProviderKey;

  const preferences: EmailNotificationPreferences = {
    notify_on_new_code:
      unified.preferences?.notify_on_new_code ??
      legacySettings.preferences?.notify_on_new_code ??
      DEFAULT_PREFERENCES.notify_on_new_code,
    notify_on_order_completed:
      unified.preferences?.notify_on_order_completed ??
      legacySettings.preferences?.notify_on_order_completed ??
      DEFAULT_PREFERENCES.notify_on_order_completed,
    notify_on_deposit_success:
      unified.preferences?.notify_on_deposit_success ??
      legacySettings.preferences?.notify_on_deposit_success ??
      DEFAULT_PREFERENCES.notify_on_deposit_success,
    batch_size:
      unified.preferences?.batch_size ??
      legacySettings.preferences?.batch_size ??
      DEFAULT_PREFERENCES.batch_size,
    daily_limit:
      unified.preferences?.daily_limit ??
      legacySettings.preferences?.daily_limit ??
      DEFAULT_PREFERENCES.daily_limit,
  };

  return {
    provider,
    apiKey: activeApiKey,
    resendApiKey,
    brevoApiKey,
    sendgridApiKey,
    fromEmail,
    fromName,
    replyTo,
    isEnabled,
    hasAnyProviderKey,
    hasValidSender: Boolean(fromEmail),
    ...(fromEmail
      ? {}
      : {
          senderErrorCode: 'EMAIL_SENDER_NOT_CONFIGURED' as const,
          senderRejectedReason,
        }),
    envConfigured: {
      resend: Boolean(envResendKey),
      brevo: Boolean(envBrevoKey),
      sendgrid: Boolean(envSendgridKey),
      emailFrom: validateSenderEmail(envFromRaw, { allowExplicitOverride }).valid,
    },
    preferences,
  };
}

async function dispatchSingleProvider(
  provider: EmailProviderId,
  apiKey: string,
  fromEmail: string,
  fromName: string,
  replyTo: string,
  recipients: string[],
  toName: string | undefined,
  subject: string,
  html: string
): Promise<SendEmailResult> {
  const cleanKey = apiKey.trim();
  const displayFromName = fromName.trim() || 'Universal Mall';

  if (provider === 'resend') {
    try {
      if (recipients.length > 1) {
        const batchPayload = recipients.map((email) => {
          const item: Record<string, any> = {
            from: `${displayFromName} <${fromEmail}>`,
            to: [email],
            subject,
            html,
          };
          if (replyTo) item.reply_to = replyTo;
          return item;
        });

        const res = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cleanKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(batchPayload),
          signal: AbortSignal.timeout(10000),
        });
        const data: any = await res.json().catch(() => null);
        if (!res.ok) {
          return {
            success: false,
            provider: 'Resend',
            status: 503,
            code: 'EMAIL_SEND_FAILED',
            error: data?.message || data?.error || `Resend batch error status ${res.status}`,
          };
        }
        const firstId = Array.isArray(data?.data) ? data.data[0]?.id : data?.id;
        return { success: true, provider: 'Resend', messageId: firstId };
      }

      const bodyPayload: Record<string, any> = {
        from: `${displayFromName} <${fromEmail}>`,
        to: recipients,
        subject,
        html,
      };
      if (replyTo) bodyPayload.reply_to = replyTo;

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          provider: 'Resend',
          status: 503,
          code: 'EMAIL_SEND_FAILED',
          error: data?.message || data?.error || `Resend error status ${res.status}`,
        };
      }
      return { success: true, provider: 'Resend', messageId: data?.id };
    } catch (err: any) {
      return {
        success: false,
        provider: 'Resend',
        status: 503,
        code: 'EMAIL_SEND_FAILED',
        error: err?.message || 'Network error connecting to Resend',
      };
    }
  }

  if (provider === 'brevo') {
    try {
      const bodyPayload: Record<string, any> =
        recipients.length > 1
          ? {
              sender: { name: displayFromName, email: fromEmail },
              subject,
              htmlContent: html,
              messageVersions: recipients.map((email) => ({
                to: [{ email }],
              })),
            }
          : {
              sender: { name: displayFromName, email: fromEmail },
              to: recipients.map((email) => (toName ? { email, name: toName } : { email })),
              subject,
              htmlContent: html,
            };
      if (replyTo) bodyPayload.replyTo = { email: replyTo };

      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': cleanKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok && res.status !== 202) {
        return {
          success: false,
          provider: 'Brevo',
          status: 503,
          code: 'EMAIL_SEND_FAILED',
          error: data?.message || data?.error || `Brevo error status ${res.status}`,
        };
      }
      const msgId = data?.messageId || (Array.isArray(data?.messageIds) ? data.messageIds[0] : undefined);
      return { success: true, provider: 'Brevo', messageId: msgId };
    } catch (err: any) {
      return {
        success: false,
        provider: 'Brevo',
        status: 503,
        code: 'EMAIL_SEND_FAILED',
        error: err?.message || 'Network error connecting to Brevo',
      };
    }
  }

  // SendGrid
  try {
    const bodyPayload: Record<string, any> = {
      personalizations:
        recipients.length > 1
          ? recipients.map((email) => ({ to: [{ email }] }))
          : [
              {
                to: recipients.map((email) => (toName ? { email, name: toName } : { email })),
              },
            ],
      from: { email: fromEmail, name: displayFromName },
      subject,
      content: [{ type: 'text/html', value: html }],
    };
    if (replyTo) bodyPayload.reply_to = { email: replyTo };

    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok && res.status !== 202) {
      return {
        success: false,
        provider: 'SendGrid',
        status: 503,
        code: 'EMAIL_SEND_FAILED',
        error: `SendGrid error status ${res.status}`,
      };
    }
    return { success: true, provider: 'SendGrid' };
  } catch (err: any) {
    return {
      success: false,
      provider: 'SendGrid',
      status: 503,
      code: 'EMAIL_SEND_FAILED',
      error: err?.message || 'Network error connecting to SendGrid',
    };
  }
}

export async function sendViaProviderConfig(
  config: {
    provider: EmailProviderId;
    apiKey: string;
    senderEmail: string;
    senderName?: string;
    replyTo?: string;
    allowExplicitOverride?: boolean;
  },
  payload: TransactionalEmailPayload
): Promise<SendEmailResult> {
  const recipients = (Array.isArray(payload.to) ? payload.to : [payload.to])
    .map((e) => String(e || '').trim())
    .filter((e) => e.includes('@'));

  if (recipients.length === 0) {
    return {
      success: false,
      status: 400,
      code: 'INVALID_RECIPIENT',
      error: 'No valid recipient email address provided.',
    };
  }

  const cleanKey = String(config.apiKey || '').trim();
  if (!cleanKey) {
    return {
      success: false,
      status: 503,
      code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      error: 'Email provider API key is not configured.',
    };
  }

  const senderValidation = validateSenderEmail(payload.fromEmail || config.senderEmail, {
    allowExplicitOverride: config.allowExplicitOverride,
  });
  if (!senderValidation.valid) {
    return {
      success: false,
      status: 503,
      code: 'EMAIL_SENDER_NOT_CONFIGURED',
      error: 'Valid sender email address (EMAIL_FROM / senderEmail) is not configured.',
    };
  }

  return dispatchSingleProvider(
    config.provider,
    cleanKey,
    senderValidation.email,
    payload.fromName || config.senderName || 'Universal Mall',
    payload.replyTo || config.replyTo || '',
    recipients,
    payload.toName,
    payload.subject,
    payload.html
  );
}

export async function sendTransactionalEmail(
  db: D1Database | null | undefined,
  env: EmailEnv | Record<string, any> | null | undefined,
  payload: TransactionalEmailPayload
): Promise<SendEmailResult> {
  const resolved = await resolveEmailProviderConfig(db, env);
  const allowExplicitOverride =
    String(env?.ALLOW_LEGACY_EMAIL_SENDER || '').trim().toLowerCase() === 'true';

  const recipients = (Array.isArray(payload.to) ? payload.to : [payload.to])
    .map((e) => String(e || '').trim())
    .filter((e) => e.includes('@'));

  if (recipients.length === 0) {
    return {
      success: false,
      status: 400,
      code: 'INVALID_RECIPIENT',
      error: 'No valid recipient email address provided.',
    };
  }

  if (!resolved.hasAnyProviderKey) {
    return {
      success: false,
      status: 503,
      code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      error: 'Email sending API key is not configured (RESEND_API_KEY / BREVO_API_KEY / SENDGRID_API_KEY).',
    };
  }

  const explicitFromCheck = payload.fromEmail
    ? validateSenderEmail(payload.fromEmail, { allowExplicitOverride })
    : null;
  const effectiveFromEmail = explicitFromCheck?.valid ? explicitFromCheck.email : resolved.fromEmail;

  if (!effectiveFromEmail) {
    return {
      success: false,
      status: 503,
      code: 'EMAIL_SENDER_NOT_CONFIGURED',
      error: 'Valid sender email address (EMAIL_FROM / senderEmail) is not configured.',
    };
  }

  const allCandidates: Array<{ provider: EmailProviderId; key: string }> = [
    { provider: 'resend', key: resolved.resendApiKey },
    { provider: 'brevo', key: resolved.brevoApiKey },
    { provider: 'sendgrid', key: resolved.sendgridApiKey },
  ];
  const candidates = allCandidates.filter((c) => Boolean(c.key));

  candidates.sort((a, b) => {
    if (a.provider === resolved.provider && b.provider !== resolved.provider) return -1;
    if (b.provider === resolved.provider && a.provider !== resolved.provider) return 1;
    return 0;
  });

  let lastResult: SendEmailResult = {
    success: false,
    status: 503,
    code: 'EMAIL_SEND_FAILED',
    error: 'No active email provider succeeded',
  };

  for (const candidate of candidates) {
    const res = await dispatchSingleProvider(
      candidate.provider,
      candidate.key,
      effectiveFromEmail,
      payload.fromName || resolved.fromName || 'Universal Mall',
      payload.replyTo || resolved.replyTo || '',
      recipients,
      payload.toName,
      payload.subject,
      payload.html
    );
    if (res.success) {
      return res;
    }
    console.warn(`[Email] ${candidate.provider} send failed:`, res.error);
    lastResult = res;
  }

  return lastResult;
}
