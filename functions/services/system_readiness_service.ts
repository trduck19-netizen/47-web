/**
 * functions/services/system_readiness_service.ts
 *
 * Configuration Activation Readiness (catalog Tier 13).
 *
 * Reports, per integration group, whether each Cloudflare secret / variable / binding is
 * configured and (for secrets) strong enough to activate the feature fail-closed paths.
 *
 * SECURITY CONTRACT (Rule 10): this module NEVER returns, logs, hashes, or fingerprints any value.
 * Output is limited to booleans (`configured`, `strong`) and fixed status enums.
 */

export type ReadinessItemKind = 'secret' | 'value' | 'flag' | 'binding';
export type ReadinessItemStatus = 'ok' | 'missing' | 'weak' | 'optional_missing' | 'misconfigured' | 'off';
export type ReadinessGroupStatus = 'ok' | 'warn' | 'error';

export interface ReadinessItemSpec {
  /** Logical identifier shown in the UI (first env key). */
  id: string;
  /** Any of these env keys satisfies the item. */
  keys: string[];
  kind: ReadinessItemKind;
  required?: boolean;
  /** Minimum trimmed length for secrets to be considered strong. */
  minLength?: number;
}

export interface ReadinessGroupSpec {
  id: string;
  items: ReadinessItemSpec[];
}

export interface ReadinessItemResult {
  id: string;
  keys: string[];
  kind: ReadinessItemKind;
  required: boolean;
  configured: boolean;
  strong: boolean | null;
  status: ReadinessItemStatus;
}

export interface ReadinessGroupResult {
  id: string;
  status: ReadinessGroupStatus;
  items: ReadinessItemResult[];
}

export interface SystemReadinessReport {
  overall: ReadinessGroupStatus;
  generated_at: string;
  summary: { ok: number; warn: number; error: number };
  groups: ReadinessGroupResult[];
}

const STRONG_SECRET = 16;

export const SYSTEM_READINESS_GROUPS: ReadinessGroupSpec[] = [
  {
    id: 'core_security',
    items: [
      { id: 'JWT_SECRET', keys: ['JWT_SECRET'], kind: 'secret', required: true, minLength: STRONG_SECRET },
      { id: 'PASSWORD_PEPPER', keys: ['PASSWORD_PEPPER'], kind: 'secret', required: true, minLength: STRONG_SECRET },
      { id: 'MARKETPLACE_CODE_KEY', keys: ['MARKETPLACE_CODE_KEY'], kind: 'secret', required: true, minLength: STRONG_SECRET },
      { id: 'PEPPER_SALT', keys: ['PEPPER_SALT'], kind: 'secret', required: true, minLength: STRONG_SECRET },
      { id: 'ADMIN_API_KEY', keys: ['ADMIN_API_KEY'], kind: 'secret', required: true, minLength: STRONG_SECRET },
      { id: 'CRON_SECRET', keys: ['CRON_SECRET'], kind: 'secret', required: true, minLength: STRONG_SECRET },
      { id: 'SYNC_SECRET', keys: ['SYNC_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
      { id: 'ADMIN_SYNC_SECRET', keys: ['ADMIN_SYNC_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
    ],
  },
  {
    id: 'turnstile',
    items: [
      { id: 'TURNSTILE_SECRET_KEY', keys: ['TURNSTILE_SECRET_KEY', 'CF_TURNSTILE_SECRET'], kind: 'secret' },
      { id: 'TURNSTILE_SITE_KEY', keys: ['TURNSTILE_SITE_KEY', 'VITE_TURNSTILE_SITE_KEY'], kind: 'value' },
      { id: 'TURNSTILE_ENABLED', keys: ['REGISTER_TURNSTILE_ENABLED', 'TURNSTILE_ENABLED'], kind: 'flag' },
      { id: 'ADMIN_TURNSTILE_ENABLED', keys: ['ADMIN_TURNSTILE_ENABLED'], kind: 'flag' },
      { id: 'GUEST_TURNSTILE_ENABLED', keys: ['GUEST_TURNSTILE_ENABLED'], kind: 'flag' },
    ],
  },
  {
    id: 'payments_webhooks',
    items: [
      { id: 'SEPAY_API_KEY', keys: ['SEPAY_API_KEY'], kind: 'secret' },
      { id: 'SEPAY_WEBHOOK_SECRET', keys: ['SEPAY_WEBHOOK_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
      { id: 'SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET', keys: ['SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
      { id: 'SHIPPING_WEBHOOK_SECRET', keys: ['SHIPPING_WEBHOOK_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
    ],
  },
  {
    id: 'ai',
    items: [
      { id: 'GEMINI_API_KEY', keys: ['GEMINI_API_KEY', 'AI_API_KEY'], kind: 'secret' },
      { id: 'IMAGE_AI_API_KEY', keys: ['IMAGE_AI_API_KEY'], kind: 'secret' },
      { id: 'LANGFUSE_SECRET_KEY', keys: ['LANGFUSE_SECRET_KEY'], kind: 'secret' },
    ],
  },
  {
    id: 'bots',
    items: [
      { id: 'TELEGRAM_BOT_TOKEN', keys: ['TELEGRAM_BOT_TOKEN'], kind: 'secret' },
      { id: 'TELEGRAM_WEBHOOK_SECRET', keys: ['TELEGRAM_WEBHOOK_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
      { id: 'TELEGRAM_ADMIN_CHAT_ID', keys: ['TELEGRAM_ADMIN_CHAT_ID', 'TELEGRAM_CHAT_ID'], kind: 'value' },
      { id: 'DISCORD_PLATFORM_PUBLIC_KEY', keys: ['DISCORD_PLATFORM_PUBLIC_KEY'], kind: 'value' },
      { id: 'DISCORD_PLATFORM_BOT_TOKEN', keys: ['DISCORD_PLATFORM_BOT_TOKEN'], kind: 'secret' },
    ],
  },
  {
    id: 'email',
    items: [
      { id: 'EMAIL_PROVIDER_KEY', keys: ['RESEND_API_KEY', 'SENDGRID_API_KEY', 'BREVO_API_KEY'], kind: 'secret' },
      { id: 'EMAIL_FROM', keys: ['EMAIL_FROM'], kind: 'value' },
    ],
  },
  {
    id: 'shipping',
    items: [
      { id: 'GHTK_API_TOKEN', keys: ['GHTK_API_TOKEN'], kind: 'secret' },
      { id: 'GHN_API_TOKEN', keys: ['GHN_API_TOKEN'], kind: 'secret' },
      { id: 'GHN_SHOP_ID', keys: ['GHN_SHOP_ID'], kind: 'value' },
      { id: 'VIETTEL_POST_TOKEN', keys: ['VIETTEL_POST_TOKEN'], kind: 'secret' },
    ],
  },
  {
    id: 'workers_bindings',
    items: [
      { id: 'DB', keys: ['DB'], kind: 'binding', required: true },
      { id: 'D1_GUARD_KV', keys: ['D1_GUARD_KV'], kind: 'binding' },
      { id: 'SCAM_SYNC_QUEUE', keys: ['SCAM_SYNC_QUEUE'], kind: 'binding' },
      { id: 'DIGITAL_ASSETS_BUCKET', keys: ['DIGITAL_ASSETS_BUCKET'], kind: 'binding' },
      { id: 'D1_GUARD_WORKER_URL', keys: ['D1_GUARD_WORKER_URL'], kind: 'value' },
      { id: 'D1_GUARD_CRON_SECRET', keys: ['D1_GUARD_CRON_SECRET'], kind: 'secret', minLength: STRONG_SECRET },
    ],
  },
  {
    id: 'push_backup_receipts',
    items: [
      { id: 'VAPID_PRIVATE_KEY', keys: ['VAPID_PRIVATE_KEY'], kind: 'secret' },
      { id: 'VAPID_PUBLIC_KEY', keys: ['VAPID_PUBLIC_KEY'], kind: 'value' },
      { id: 'BACKUP_ENCRYPTION_KEY', keys: ['BACKUP_ENCRYPTION_KEY'], kind: 'secret', minLength: STRONG_SECRET },
      { id: 'BACKUP_R2_BUCKET', keys: ['BACKUP_R2_BUCKET'], kind: 'binding' },
      { id: 'RECEIPT_SIGNING_PRIVATE_KEY', keys: ['RECEIPT_SIGNING_PRIVATE_KEY'], kind: 'secret' },
      { id: 'MCP_CREDENTIAL_MASTER_KEY', keys: ['MCP_CREDENTIAL_MASTER_KEY'], kind: 'secret', minLength: STRONG_SECRET },
    ],
  },
];

function isFlagOn(raw: unknown): boolean {
  const v = String(raw ?? '').trim().toLowerCase();
  return v === 'true' || v === '1' || v === 'on';
}

function evaluateItem(env: Record<string, unknown>, spec: ReadinessItemSpec): ReadinessItemResult {
  const required = Boolean(spec.required);
  let configured = false;
  let strong: boolean | null = null;

  if (spec.kind === 'binding') {
    configured = spec.keys.some((k) => env[k] !== undefined && env[k] !== null && typeof env[k] === 'object');
  } else if (spec.kind === 'flag') {
    configured = spec.keys.some((k) => isFlagOn(env[k]));
  } else {
    const present = spec.keys
      .map((k) => (typeof env[k] === 'string' ? (env[k] as string).trim() : ''))
      .filter((v) => v.length > 0);
    configured = present.length > 0;
    if (spec.kind === 'secret' && spec.minLength) {
      strong = configured ? present.some((v) => v.length >= (spec.minLength as number)) : false;
    }
  }

  let status: ReadinessItemStatus;
  if (spec.kind === 'flag') status = configured ? 'ok' : 'off';
  else if (!configured) status = required ? 'missing' : 'optional_missing';
  else if (strong === false) status = 'weak';
  else status = 'ok';

  return { id: spec.id, keys: [...spec.keys], kind: spec.kind, required, configured, strong, status };
}

function groupStatus(items: ReadinessItemResult[]): ReadinessGroupStatus {
  if (items.some((i) => i.status === 'missing' || i.status === 'misconfigured' || (i.required && i.status === 'weak'))) {
    return 'error';
  }
  if (items.some((i) => i.status === 'weak')) return 'warn';
  return 'ok';
}

export function buildSystemReadinessReport(
  env: Record<string, unknown>,
  nowIso: string = new Date().toISOString()
): SystemReadinessReport {
  const safeEnv = env || {};
  const groups: ReadinessGroupResult[] = SYSTEM_READINESS_GROUPS.map((g) => {
    const items = g.items.map((spec) => evaluateItem(safeEnv, spec));

    // Cross-item activation rules: a feature flag ON without its dependencies cannot work.
    if (g.id === 'turnstile') {
      const secret = items.find((i) => i.id === 'TURNSTILE_SECRET_KEY');
      const siteKey = items.find((i) => i.id === 'TURNSTILE_SITE_KEY');
      const anyFlagOn = items.some((i) => i.kind === 'flag' && i.configured);
      if (anyFlagOn) {
        if (secret && !secret.configured) secret.status = 'misconfigured';
        if (siteKey && !siteKey.configured) siteKey.status = 'misconfigured';
      }
    }
    if (g.id === 'shipping') {
      const ghnToken = items.find((i) => i.id === 'GHN_API_TOKEN');
      const ghnShop = items.find((i) => i.id === 'GHN_SHOP_ID');
      if (ghnToken?.configured && ghnShop && !ghnShop.configured) ghnShop.status = 'misconfigured';
    }

    return { id: g.id, status: groupStatus(items), items };
  });

  const summary = { ok: 0, warn: 0, error: 0 };
  for (const g of groups) summary[g.status] += 1;
  const overall: ReadinessGroupStatus = summary.error > 0 ? 'error' : summary.warn > 0 ? 'warn' : 'ok';
  return { overall, generated_at: nowIso, summary, groups };
}
