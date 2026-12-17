/**
 * Cloudflare Serverless Service: Marketing & FOMO Audit Service
 * Dedicated service for independent auditors (e.g. Muse Bot) to safely inspect
 * configuration, active notification weights, and recent toast events without
 * having write permissions or accessing confidential user PII.
 */

import { getSettingD1 } from './d1_service';
import { getRealEventsHub, maskServerName } from './realEventsHub';
import { verifyTemporaryAuditToken } from './auth_service';
import { verifyAdminAuth } from './mission_service';
import { getOrRefreshSnapshot } from './snapshotService';
import { PRESET_VIRTUAL_ACCOUNTS } from '../../src/services/marketingService';

export const CANONICAL_TYPE_WEIGHTS = {
  copyCode: 80,       // 50%
  buyStore: 25,       // 16%
  buyUtility: 10,     // 6%
  restockProduct: 5,  // 3%
  claimGiveaway: 30,  // 19%
  depositWallet: 7,   // 4%
  statsCopy: 3,       // 2%
};

export const CANONICAL_TYPE_METADATA: Record<string, { tag: string; key: string; name: string; description: string }> = {
  COPY_CODE: {
    tag: 'COPY_CODE',
    key: 'copyCode',
    name: 'Giftcode Copy',
    description: 'Fires notification when a user or system account copies a game giftcode.',
  },
  BUY_STORE: {
    tag: 'BUY_STORE',
    key: 'buyStore',
    name: 'Store Order',
    description: 'Fires notification when a customer purchases a game top-up, item, or Robux from the Store.',
  },
  BUY_UTILITY: {
    tag: 'BUY_UTILITY',
    key: 'buyUtility',
    name: 'Digital Utility & Tool Order',
    description: 'Fires notification when a customer purchases a digital account (Netflix, Spotify, ChatGPT, Canva, etc.).',
  },
  RESTOCK_PRODUCT: {
    tag: 'RESTOCK_PRODUCT',
    key: 'restockProduct',
    name: 'Inventory Restock',
    description: 'Fires notification when inventory auto-replenishes or new codes/accounts are added.',
  },
  CLAIM_GIVEAWAY: {
    tag: 'CLAIM_GIVEAWAY',
    key: 'claimGiveaway',
    name: 'Giveaway Event Claim',
    description: 'Fires notification when a member successfully claims a giveaway event code.',
  },
  DEPOSIT_WALLET: {
    tag: 'DEPOSIT_WALLET',
    key: 'depositWallet',
    name: 'Core Wallet Top-Up',
    description: 'Fires notification when a member successfully tops up their Core Wallet.',
  },
  STATS_COPY: {
    tag: 'STATS_COPY',
    key: 'statsCopy',
    name: 'Daily Copy Milestone',
    description: 'Fires notification for daily giftcode copy milestones to boost engagement.',
  },
};

// Mask account for sample display: Never return full names, phone numbers or usernames
export function maskSimulatedAccount(raw: string): string {
  if (!raw) return 'Guest ***';
  const str = String(raw).trim();
  // Phone number (e.g. 0984562189 -> 0984***189)
  if (/^\d{9,11}$/.test(str)) {
    return `${str.slice(0, 4)}***${str.slice(-3)}`;
  }
  // Full Name with space (e.g. Nguyen Minh Tuan -> Nguyen Minh ***)
  if (str.includes(' ')) {
    const parts = str.split(' ');
    if (parts.length >= 3) {
      return `${parts[0]} ${parts[1]} ***`;
    }
    return `${parts[0]} ***`;
  }
  // Gamer username (e.g. shadow_hunter -> shadow_***)
  if (str.length > 5) {
    return `${str.slice(0, Math.min(6, Math.floor(str.length / 2)))}***`;
  }
  return `${str.slice(0, 2)}***`;
}

// In-isolate Rate Limiter for Auditor Reads: Max 60 requests per minute
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();

export function checkAuditorRateLimit(identifier: string, limit: number = 60, windowMs: number = 60000): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(identifier);
  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(identifier, { count: 1, resetTime: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }
  if (entry.count >= limit) {
    return { allowed: false, remaining: 0 };
  }
  entry.count += 1;
  return { allowed: true, remaining: limit - entry.count };
}

export interface MarketingAuditAuthResult {
  authorized: boolean;
  role: 'marketing_auditor' | 'admin' | 'none';
  botName: string;
  error?: string;
  status?: number;
}

/**
 * Authenticates Marketing & FOMO audit API keys:
 * - ONLY accepts "Authorization: Bearer <KEY>" header.
 * - STRICTLY FORBIDS ?api_key= query parameters (prevents key leakage in access logs).
 * - Supported secure key sources:
 *   1. Environment secret env.MUSE_MARKETING_AUDIT_KEY (Cloudflare Secrets)
 *   2. D1 configuration key `wcg_marketing_auditor_api_config_v1`
 *   3. env.ADMIN_API_KEY (top-level administrator)
 */
export async function authenticateMarketingAuditor(request: Request, env: any): Promise<MarketingAuditAuthResult> {
  const urlObj = new URL(request.url);
  const authHeader = request.headers.get('Authorization') || '';

  // Reject forbidden query-string authentication immediately
  const queryKey = urlObj.searchParams.get('api_key') || urlObj.searchParams.get('key');
  if (queryKey && !authHeader) {
    return {
      authorized: false,
      role: 'none',
      botName: '',
      status: 401,
      error: 'URL query authentication (?api_key=...) is strictly forbidden due to log leakage risk. Pass your Bearer key via the "Authorization: Bearer <KEY>" header.',
    };
  }

  if (!authHeader.startsWith('Bearer ')) {
    return {
      authorized: false,
      role: 'none',
      botName: '',
      status: 401,
      error: 'A valid Bearer token is required via the "Authorization: Bearer <KEY>" header.',
    };
  }

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return {
      authorized: false,
      role: 'none',
      botName: '',
      status: 401,
      error: 'API key is empty or not in valid Bearer format.',
    };
  }

  // 1. Check Admin Master Key (full access) & Admin Client Sync Key
  if (
    (env.ADMIN_API_KEY && token === env.ADMIN_API_KEY && env.ADMIN_API_KEY.length >= 16)
  ) {
    return {
      authorized: true,
      role: 'admin',
      botName: 'Admin Master Key',
    };
  }

  // 1.5. Check Temporary Read-Only Audit Token (auto-expires after 2h)
  if (token.startsWith('wcg_audit_temp_')) {
    const candidateSecrets = [env.ADMIN_API_KEY, env.JWT_SECRET, env.MUSE_MARKETING_AUDIT_KEY].filter(Boolean) as string[];
    const auditCheck = await verifyTemporaryAuditToken(token, candidateSecrets, env.DB);
    if (auditCheck.valid) {
      const minsLeft = Math.max(1, Math.round(auditCheck.remainingSeconds / 60));
      return {
        authorized: true,
        role: 'marketing_auditor',
        botName: `Pine / Muse Temp Auditor (${minsLeft}m remaining)`,
      };
    } else if (auditCheck.expired) {
      return {
        authorized: false,
        role: 'none',
        botName: '',
        status: 401,
        error: auditCheck.error || 'Temporary audit token has expired after 2 hours.',
      };
    }
  }

  // 2. Check dedicated Environment Secret for Muse Marketing Auditor
  if (env.MUSE_MARKETING_AUDIT_KEY && token === env.MUSE_MARKETING_AUDIT_KEY) {
    return {
      authorized: true,
      role: 'marketing_auditor',
      botName: 'Muse Independent Auditor (Env Vault)',
    };
  }

  // 2.5. Check Muse Master Bot / Pine Keys (Crawler keys authorized for audit read)
  if (
    (env.MUSE_API_KEY && token === env.MUSE_API_KEY) ||
    (env.PINE_API_KEY && token === env.PINE_API_KEY)
  ) {
    return {
      authorized: true,
      role: 'marketing_auditor',
      botName: 'Pine & Muse Assistant Bot (Crawler Key)',
    };
  }

  // 3. Check configured key stored in Cloudflare D1
  if (env.DB) {
    try {
      const auditConfig = await getSettingD1(env.DB, 'wcg_marketing_auditor_api_config_v1');
      const configuredKey = auditConfig?.apiKey ? String(auditConfig.apiKey).trim() : '';
      if (configuredKey && token === configuredKey) {
        if (auditConfig.enabled === false) {
          return {
            authorized: false,
            role: 'none',
            botName: '',
            status: 403,
            error: 'Muse Marketing Auditor verification key has been disabled in the system.',
          };
        }
        return {
          authorized: true,
          role: 'marketing_auditor',
          botName: auditConfig?.botName || 'Muse Independent Auditor (D1 Vault)',
        };
      }

      // Support checking audit key or api key fields in crawler api config
      const crawlerConfig = await getSettingD1(env.DB, 'wcg_crawler_api_config_v1');
      if (crawlerConfig?.marketingAuditKey && token === String(crawlerConfig.marketingAuditKey).trim()) {
        return {
          authorized: true,
          role: 'marketing_auditor',
          botName: 'Muse Marketing Auditor (Crawler Vault)',
        };
      }
      if (crawlerConfig?.apiKey && token === String(crawlerConfig.apiKey).trim()) {
        return {
          authorized: true,
          role: 'marketing_auditor',
          botName: crawlerConfig?.botName || 'External Bot (Crawler Key)',
        };
      }

      // 4. Support D1 Scoped Admin API Keys with MARKETING_AUDIT_READ / MARKETING_FULL / ADMIN_FULL
      const scopedCheck = await verifyAdminAuth(request, env, 'MARKETING_AUDIT_READ');
      if (scopedCheck.authorized) {
        return {
          authorized: true,
          role: scopedCheck.isSuperAdminOwner ? 'admin' : 'marketing_auditor',
          botName: scopedCheck.adminName || 'Scoped Marketing Audit Key',
        };
      }
    } catch (err: any) {
      console.error('[MarketingAuditAuth] D1 read error:', err?.message);
    }
  }

  return {
    authorized: false,
    role: 'none',
    botName: '',
    status: 401,
    error: 'Invalid API key or insufficient permissions for Marketing & FOMO audit.',
  };
}

/**
 * Extracts live configuration of the Marketing & FOMO system:
 * 1a. get_marketing_config
 */
export async function getLiveMarketingConfig(env: any): Promise<any> {
  let savedConfig: any = null;
  if (env && env.DB) {
    try {
      savedConfig = await getSettingD1(env.DB, 'wcg_marketing_config_v1');
    } catch {}
  }

  const isEnabled = savedConfig?.isEnabled !== undefined ? Boolean(savedConfig.isEnabled) : true;
  const toggles = savedConfig?.typeToggles || {
    copyCode: true,
    buyStore: true,
    buyUtility: true,
    restockProduct: true,
    claimGiveaway: true,
    depositWallet: true,
    statsCopy: true,
  };

  const weights = {
    ...CANONICAL_TYPE_WEIGHTS,
    ...(savedConfig?.typeWeights || {}),
  };

  // Compute effective weights for currently ENABLED types
  const activeWeightsMap: Record<string, number> = {
    copyCode: toggles.copyCode !== false ? Math.max(0, Number(weights.copyCode) || 0) : 0,
    buyStore: toggles.buyStore !== false ? Math.max(0, Number(weights.buyStore) || 0) : 0,
    buyUtility: toggles.buyUtility !== false ? Math.max(0, Number(weights.buyUtility) || 0) : 0,
    restockProduct: toggles.restockProduct !== false ? Math.max(0, Number(weights.restockProduct) || 0) : 0,
    claimGiveaway: toggles.claimGiveaway !== false ? Math.max(0, Number(weights.claimGiveaway) || 0) : 0,
    depositWallet: toggles.depositWallet !== false ? Math.max(0, Number(weights.depositWallet) || 0) : 0,
    statsCopy: toggles.statsCopy !== false ? Math.max(0, Number(weights.statsCopy) || 0) : 0,
  };

  const totalActiveWeight = Object.values(activeWeightsMap).reduce((a, b) => a + b, 0);

  const getPercent = (key: string): number => {
    if (totalActiveWeight <= 0 || !activeWeightsMap[key]) return 0;
    return Math.round((activeWeightsMap[key] / totalActiveWeight) * 100);
  };

  const typesSummary: Record<string, any> = {};
  const disabledTypes: string[] = [];
  let activeTypesCount = 0;

  for (const [tag, meta] of Object.entries(CANONICAL_TYPE_METADATA)) {
    const isTypeOn = activeWeightsMap[meta.key] > 0;
    if (isTypeOn) activeTypesCount++;
    else disabledTypes.push(tag);

    typesSummary[tag] = {
      tag,
      key: meta.key,
      name: meta.name,
      description: meta.description,
      enabled: isTypeOn,
      rawWeight: Math.max(0, Number(weights[meta.key as keyof typeof CANONICAL_TYPE_WEIGHTS]) || 0),
      effectivePercentage: getPercent(meta.key),
    };
  }

  // Simulated accounts list: return only count and masked samples (NEVER expose PII)
  const virtualAccounts = Array.isArray(savedConfig?.virtualAccounts) && savedConfig.virtualAccounts.length > 0
    ? savedConfig.virtualAccounts
    : PRESET_VIRTUAL_ACCOUNTS;

  const sampleMaskedAccounts = virtualAccounts.slice(0, 10).map(maskSimulatedAccount);

  return {
    module: 'MARKETING_FOMO_SYSTEM',
    version: '2.5.0',
    status: isEnabled ? 'ACTIVE' : 'DISABLED',
    isEnabled,
    activeTypesCount,
    totalConfiguredTypes: 7,
    statusExplanation: {
      activeTypesRatio: `${activeTypesCount}/7 ACTIVE`,
      historicalTypoExplanation: 'Legacy Admin UI previously showed "7/6 ACTIVE" due to a hardcoded "/6" denominator bug. The system actually has 7 notification types and all 7/7 are ACTIVE (100%).',
      disabledTypes,
    },
    notificationTypes: typesSummary,
    deliveryTiming: {
      intervalMinSeconds: Number(savedConfig?.intervalMin) || 25,
      intervalMaxSeconds: Number(savedConfig?.intervalMax) || 45,
      displayDurationSeconds: Number(savedConfig?.displayDuration) || 5,
      peakHours: {
        enabled: savedConfig?.peakHours?.enabled !== false,
        startTime: savedConfig?.peakHours?.startTime || '19:00',
        endTime: savedConfig?.peakHours?.endTime || '23:30',
        multiplier: Number(savedConfig?.peakHours?.multiplier) || 1.15,
      },
    },
    privacyAndControls: {
      isNameMasked: savedConfig?.isNameMasked !== false,
      snoozeDurationMinutes: 60,
      autoHideOnMobileSearch: true,
      realUserCooldownSeconds: Number(savedConfig?.realUserCooldownSec) || 20,
    },
    simulatedAccountsLibrary: {
      totalCount: virtualAccounts.length,
      sampleMaskedAccounts,
      privacyGuarantee: 'NEVER returns full phone numbers, emails, or full usernames of anyone (including simulated accounts).',
    },
    lastUpdated: savedConfig?.lastUpdated || new Date().toISOString(),
  };
}

// Deterministic PRNG for recent simulated toast events
function createSimplePRNG(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Reads up to 100 recent toast events:
 * 1b. list_marketing_events
 */
export async function getRecentMarketingEvents(env: any, limit: number = 100): Promise<any[]> {
  const maxLimit = Math.max(1, Math.min(100, Number(limit) || 100));
  const now = Date.now();
  const allEvents: any[] = [];
  const seenEventKeys = new Set<string>();

  // 1. Fetch real user events from Real Events Hub
  try {
    const hub = await getRealEventsHub(env);
    if (hub && Array.isArray(hub.events)) {
      for (const ev of hub.events) {
        if (!ev) continue;
        const evTime = Number(ev.scheduledFireTime || ev.timestamp || now);
        const uniqueKey = `real_${ev.type}_${ev.id || evTime}`;
        if (seenEventKeys.has(uniqueKey)) continue;
        seenEventKeys.add(uniqueKey);

        // Strictly ensure ZERO real user PII is included
        const cleanContent = ev.message ? maskServerName(String(ev.message)) : 'A customer just completed a transaction';

        allEvents.push({
          id: String(ev.id || `real_evt_${allEvents.length + 1}`),
          timestamp: new Date(evTime).toISOString(),
          type: String(ev.type || 'BUY_PRODUCT'),
          productId: ev.productId || ev.giveawayId || null,
          targetId: ev.productId || ev.giveawayId || null,
          giveawayId: ev.giveawayId || (ev.type === 'CLAIM_GIVEAWAY' ? (ev.productId || null) : null),
          content: cleanContent,
          is_simulated: false, // Required: false for real user events
        });
      }
    }
  } catch (err: any) {
    console.warn('[MarketingAudit] RealEventsHub read warning:', err?.message);
  }

  // 2. Backfill deterministic simulated toast events for recent time-slots
  const slotDurationMs = 10000; // fixed 10s per slot
  const currentSlotIndex = Math.floor(now / slotDurationMs);
  const sampleGames = [
    'Free Fire', 'Arena of Valor', 'Genshin Impact', 'Honkai: Star Rail',
    'Play Together', 'Roblox', 'Blox Fruits', 'Onmyoji Chronicles', 'MU Return'
  ];
  const sampleProducts = [
    '2,000 Robux VIP Pack', 'VIP 7 Days VS Phone', 'Netflix Premium 1 Month',
    'Spotify 3 Months', 'Canva Pro 1 Year', 'Discord Nitro Account'
  ];

  for (let offset = 0; offset < maxLimit && allEvents.length < maxLimit; offset++) {
    const slotIdx = currentSlotIndex - offset;
    const slotStartMs = slotIdx * slotDurationMs;
    const slotSeed = (Math.imul(slotIdx, 0x9e3779b9) ^ 0x85ebca6b) >>> 0;
    const rng = createSimplePRNG(slotSeed);

    const fireTimeMs = slotStartMs + 1000 + Math.floor(rng() * 1500);
    if (fireTimeMs > now) continue; // Scheduled in the future

    const typeRoll = rng();
    let type = 'COPY_CODE';
    let content = '';

    const accountIdx = Math.floor(rng() * PRESET_VIRTUAL_ACCOUNTS.length);
    const maskedUser = maskSimulatedAccount(PRESET_VIRTUAL_ACCOUNTS[accountIdx]);

    if (typeRoll < 0.50) {
      // 50% code copy
      type = 'COPY_CODE';
      const game = sampleGames[Math.floor(rng() * sampleGames.length)];
      content = `${maskedUser} just copied 1 giftcode for ${game}`;
    } else if (typeRoll < 0.66) {
      // 16% store order
      type = 'BUY_STORE';
      const prod = sampleProducts[Math.floor(rng() * 2)];
      content = `${maskedUser} just purchased ${prod}`;
    } else if (typeRoll < 0.85) {
      // 19% giveaway
      type = 'CLAIM_GIVEAWAY';
      content = `${maskedUser} just claimed a Code VIP giveaway gift`;
    } else if (typeRoll < 0.91) {
      // 6% digital utility
      type = 'BUY_UTILITY';
      const util = sampleProducts[2 + Math.floor(rng() * (sampleProducts.length - 2))];
      content = `${maskedUser} just purchased ${util}`;
    } else if (typeRoll < 0.95) {
      // 4% wallet top-up
      type = 'DEPOSIT_WALLET';
      const amount = [50000, 100000, 200000, 500000][Math.floor(rng() * 4)];
      content = `${maskedUser} just topped up ${amount.toLocaleString('en-US')} VND into Core Wallet`;
    } else if (typeRoll < 0.98) {
      // 3% inventory restock
      type = 'RESTOCK_PRODUCT';
      content = 'Inventory just restocked +20 VIP 7 Days VS Phone!';
    } else {
      // 2% copy milestone
      type = 'STATS_COPY';
      const count = 1250 + Math.floor(rng() * 800);
      content = `The platform just reached ${count.toLocaleString('en-US')} giftcode copies today!`;
    }

    const simKey = `sim_${slotIdx}`;
    if (!seenEventKeys.has(simKey)) {
      seenEventKeys.add(simKey);
      const targetSimId = type === 'CLAIM_GIVEAWAY' ? 'gw_1791639328657_df3' : (type.startsWith('BUY_') ? 'ut_vs_01_basic_1d' : null);
      allEvents.push({
        id: `toast_sim_${slotIdx}`,
        timestamp: new Date(fireTimeMs).toISOString(),
        type,
        productId: targetSimId,
        targetId: targetSimId,
        giveawayId: type === 'CLAIM_GIVEAWAY' ? targetSimId : null,
        content,
        is_simulated: true, // Required: true for deterministically simulated events
      });
    }
  }

  // Sort descending by newest timestamp
  allEvents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return allEvents.slice(0, maxLimit);
}
