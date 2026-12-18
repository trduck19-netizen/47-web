import { secureRandomFloat } from './secure_random';
/**
 * Auto-Shop Anti-Spam Onboarding Guard Service (Phase 10B — Migration 0111)
 * Protects self-service seller registration against:
 *  - Reserved / official brand impersonation slugs (hard block 400 RESERVED_SHOP_SLUG)
 *  - Banned / suspended member accounts (hard block 403 ACCOUNT_BLOCKED_FROM_SHOP)
 *  - 24h IP & Device registration velocity floods (hard block 429 SHOP_ONBOARDING_RATE_LIMIT)
 *  - Soft risk signals (low trust_score, impersonation substrings -> QUEUED_REVIEW instead of AUTO approve)
 * Records auditable entries to `auto_shop_onboarding_logs` (and `security_logs` on blocks).
 */

export type AutoShopDecision = 'AUTO_APPROVED' | 'QUEUED_REVIEW' | 'BLOCKED_SPAM';

export interface AutoShopGuardResult {
  decision: AutoShopDecision;
  riskScore: number;
  reasons: string[];
  ipHash: string | null;
  deviceHash: string | null;
  blockCode?: string;
  blockStatus?: number;
  blockError?: string;
}

export const RESERVED_SHOP_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'super-admin',
  'superadmin',
  'root',
  'system',
  'support',
  'cskh',
  'helpdesk',
  'official',
  'universal-mall',
  'universalmall',
  'universal-mall-official',
  'pine-official',
  'pine-support',
  'pine-admin',
  'billing',
  'security',
  'verify',
  'staff',
  'moderator',
  'api',
  'webhooks',
  'auth',
  'login',
  'register',
  'checkout',
  'wallet',
  'escrow',
  'seller',
  'sellers',
  'store',
  'stores',
  'shop',
]);

const IMPERSONATION_SUBSTRINGS = [
  'universal-mall',
  'universalmall',
  'sepay-official',
  'momo-official',
  'vietcombank-cskh',
  'binance-support',
  'paypal-official',
  'admin-official',
  'cskh-chinh-thuc',
];

export const AUTO_SHOP_IP_24H_MAX = 3;
export const AUTO_SHOP_DEVICE_24H_MAX = 2;

async function sha256ShortHex(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export function isReservedOrImpersonationSlug(slug: string): boolean {
  const s = String(slug || '').trim().toLowerCase();
  if (!s) return true;
  if (RESERVED_SHOP_SLUGS.has(s)) return true;
  if (/^(admin|superadmin|super-admin|cskh|support|official|system)[-_]/.test(s)) return true;
  if (/[-_](admin|official|cskh|support|staff)$/.test(s) && s.includes('universal')) return true;
  return false;
}

export async function evaluateAutoShopOnboardingGuard(params: {
  db: D1Database;
  request: Request;
  member: {
    id: string;
    status?: string | null;
    trust_score?: number | null;
    fraud_banned?: number | null;
    email_verified?: number | null;
  };
  requestedSlug: string;
  requestedName?: string;
}): Promise<AutoShopGuardResult> {
  const { db, request, member, requestedSlug } = params;
  const slugLower = String(requestedSlug || '').trim().toLowerCase();
  const reasons: string[] = [];
  let riskScore = 0;

  const rawIp = String(
    request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for')?.split(',')[0] ||
      ''
  ).trim();
  const rawDevice = String(
    request.headers.get('x-device-id') || request.headers.get('X-Device-Id') || ''
  ).trim();

  const ipHash = rawIp ? await sha256ShortHex(`autoshop:ip:${rawIp}`) : null;
  const deviceHash = rawDevice ? await sha256ShortHex(`autoshop:dev:${rawDevice}`) : null;

  // 1. Account banned / suspended hard block
  const statusUp = String(member.status || 'ACTIVE').toUpperCase().trim();
  if (statusUp === 'BANNED' || statusUp === 'SUSPENDED' || Number(member.fraud_banned || 0) === 1) {
    reasons.push('MEMBER_BANNED_OR_SUSPENDED');
    return {
      decision: 'BLOCKED_SPAM',
      riskScore: 100,
      reasons,
      ipHash,
      deviceHash,
      blockCode: 'ACCOUNT_BLOCKED_FROM_SHOP',
      blockStatus: 403,
      blockError: 'Account is suspended or restricted and cannot open a new shop.',
    };
  }

  // 2. Reserved / official impersonation slug hard block
  if (isReservedOrImpersonationSlug(slugLower)) {
    reasons.push('RESERVED_OR_IMPERSONATION_SLUG');
    return {
      decision: 'BLOCKED_SPAM',
      riskScore: 100,
      reasons,
      ipHash,
      deviceHash,
      blockCode: 'RESERVED_SHOP_SLUG',
      blockStatus: 400,
      blockError: 'This shop URL slug is reserved by the system. Please choose a different slug.',
    };
  }

  // 3. 24h IP & Device velocity check (only when real IP/Device headers are present)
  const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  if (ipHash) {
    try {
      const ipCountRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM auto_shop_onboarding_logs
           WHERE ip_hash = ? AND created_at >= ? AND decision IN ('AUTO_APPROVED', 'QUEUED_REVIEW')`
        )
        .bind(ipHash, cutoffIso)
        .first<{ cnt?: number }>();
      if (Number(ipCountRow?.cnt || 0) >= AUTO_SHOP_IP_24H_MAX) {
        reasons.push('IP_24H_VELOCITY_EXCEEDED');
        return {
          decision: 'BLOCKED_SPAM',
          riskScore: 90,
          reasons,
          ipHash,
          deviceHash,
          blockCode: 'SHOP_ONBOARDING_RATE_LIMIT',
          blockStatus: 429,
          blockError: 'Your IP address has reached the shop creation limit for the last 24 hours. Please try again later.',
        };
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (!msg.includes('no such table')) throw err;
    }
  }

  if (deviceHash) {
    try {
      const devCountRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM auto_shop_onboarding_logs
           WHERE device_hash = ? AND created_at >= ? AND decision IN ('AUTO_APPROVED', 'QUEUED_REVIEW')`
        )
        .bind(deviceHash, cutoffIso)
        .first<{ cnt?: number }>();
      if (Number(devCountRow?.cnt || 0) >= AUTO_SHOP_DEVICE_24H_MAX) {
        reasons.push('DEVICE_24H_VELOCITY_EXCEEDED');
        return {
          decision: 'BLOCKED_SPAM',
          riskScore: 90,
          reasons,
          ipHash,
          deviceHash,
          blockCode: 'SHOP_ONBOARDING_RATE_LIMIT',
          blockStatus: 429,
          blockError: 'Your device has reached the shop creation limit for the last 24 hours.',
        };
      }
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (!msg.includes('no such table')) throw err;
    }
  }

  // 4. Soft risk signals (force QUEUED_REVIEW instead of AUTO_APPROVED)
  if (typeof member.trust_score === 'number' && Number.isFinite(member.trust_score) && member.trust_score < 30) {
    riskScore += 45;
    reasons.push('LOW_MEMBER_TRUST_SCORE');
  }

  if (IMPERSONATION_SUBSTRINGS.some((sub) => slugLower.includes(sub))) {
    riskScore += 50;
    reasons.push('SUSPICIOUS_BRAND_SUBSTRING');
  }

  riskScore = Math.min(100, Math.max(0, riskScore));
  const decision: AutoShopDecision = riskScore >= 40 ? 'QUEUED_REVIEW' : 'AUTO_APPROVED';

  return {
    decision,
    riskScore,
    reasons,
    ipHash,
    deviceHash,
  };
}

export async function recordAutoShopOnboardingLog(
  db: D1Database,
  params: {
    memberId: string;
    requestedSlug: string;
    guard: AutoShopGuardResult;
    finalDecision?: AutoShopDecision;
    sellerId?: string | null;
    actorName?: string;
    actorEmail?: string;
  }
): Promise<void> {
  const id = `asol_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  const decision = params.finalDecision || params.guard.decision;
  try {
    await db
      .prepare(
        `INSERT INTO auto_shop_onboarding_logs (
           id, member_id, ip_hash, device_hash, requested_slug,
           risk_score, risk_reasons_json, decision, seller_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        params.memberId,
        params.guard.ipHash,
        params.guard.deviceHash,
        params.requestedSlug,
        params.guard.riskScore,
        JSON.stringify(params.guard.reasons),
        decision,
        params.sellerId || null,
        nowIso
      )
      .run();
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (!msg.includes('no such table')) {
      console.warn('[auto_shop_guard] log insert error:', msg);
    }
  }

  if (decision === 'BLOCKED_SPAM') {
    const secId = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
         VALUES (?, ?, ?, 'AUTO_SHOP_ONBOARDING_BLOCKED', ?, 'WARN', ?, datetime('now'))`
      )
      .bind(
        secId,
        params.actorName || params.memberId,
        params.actorEmail || '',
        params.memberId,
        JSON.stringify({
          requested_slug: params.requestedSlug,
          risk_score: params.guard.riskScore,
          reasons: params.guard.reasons,
          block_code: params.guard.blockCode || 'BLOCKED_SPAM',
        })
      )
      .run()
      .catch(() => {});
  }
}
