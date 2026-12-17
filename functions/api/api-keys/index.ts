import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  computeSha256,
  formatScopes,
  parseScopes,
  containsTier0RestrictedScope,
} from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function generateSecureRandomKey(prefix: string): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

// Seed initial default keys if not present
async function ensureDefaultPresetKeys(env: Env) {
  if (!env.DB) return;

  const existingRows = await env.DB.prepare('SELECT id, scope FROM mission_ai_api_keys').all<any>();
  const list = existingRows?.results || [];

  const nowIso = new Date().toISOString();
  // 30 days expiration default for presets, or permanent for master
  const expires30d = new Date(Date.now() + 30 * 86400000).toISOString();
  const expires90d = new Date(Date.now() + 90 * 86400000).toISOString();

  // 1. Preset News Full Key
  const hasNews = list.some((r) => String(r.scope).toUpperCase() === 'NEWS_FULL');
  if (!hasNews) {
    const rawKey = generateSecureRandomKey('wcg_news');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_news_full', 'News Full Access', ?, ?, 'NEWS_FULL', 'Full access to write, edit, permanently delete, and schedule SEO news articles.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 2. Preset Missions Full Key
  const hasMissions = list.some((r) => String(r.scope).toUpperCase() === 'MISSIONS_FULL');
  if (!hasMissions) {
    const rawKey = generateSecureRandomKey('wcg_mis');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_missions_full', 'Missions Full Access', ?, ?, 'MISSIONS_FULL', 'Full access to create mission campaigns, load reward code stock, and approve/reject submissions.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 3. Preset AI Pine Review Key
  const hasReview = list.some((r) => ['MISSIONS_REVIEW', 'REVIEW_ONLY'].includes(String(r.scope).toUpperCase()));
  if (!hasReview) {
    const rawKey = generateSecureRandomKey('wcg_ai');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_missions_review', 'Pine AI Missions Reviewer', ?, ?, 'MISSIONS_REVIEW', 'Dedicated for Pine AI to inspect pending mission submissions and submit automated review results.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires30d, nowIso).run().catch(() => {});
  }

  // 4. Preset Admin Full Key
  const hasAdmin = list.some((r) => ['ADMIN_FULL', 'FULL'].includes(String(r.scope).toUpperCase()) && r.id !== 'ak_1793169536801_vjxp');
  if (!hasAdmin) {
    const rawKey = generateSecureRandomKey('wcg_adm');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_admin_full', 'Master Admin & Sync Full Access', ?, ?, 'ADMIN_FULL', 'Full high-level administrative access to invoke all admin APIs and perform two-way data sync.', '', '', 1, '', ?)
    `).bind(keyHash, keyPrefix, nowIso).run().catch(() => {});
  }

  // 5. Preset Versatile Multi-Scope Key (Single key for configuring all scopes)
  const hasMulti = list.some((r) => r.id === 'ak_preset_multi_versatile');
  if (!hasMulti) {
    const rawKey = generateSecureRandomKey('wcg_multi');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    const multiScope = 'NEWS_FULL,MISSIONS_FULL,GAMES_FULL,GIVEAWAYS_FULL,EVENT_SCHEDULER_FULL,STORE_FULL,MEMBERS_FULL,SYNC_FULL,API_KEYS_FULL';
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_multi_versatile', 'Universal Versatile Key', ?, ?, ?, 'Versatile API key allowing administrators to use a single key to flexibly configure and assign all platform scopes.', '', '', 1, '', ?)
    `).bind(keyHash, keyPrefix, multiScope, nowIso).run().catch(() => {});
  }

  // 6. Preset Giveaways Full Key (Full Giveaway Management)
  const hasGiveaways = list.some((r) => String(r.scope).toUpperCase() === 'GIVEAWAYS_FULL' || r.id === 'ak_preset_giveaways_full');
  if (!hasGiveaways) {
    const rawKey = generateSecureRandomKey('wcg_gw');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_giveaways_full', 'Giveaways Full Access', ?, ?, 'GIVEAWAYS_FULL', 'Full access to manage giveaway campaigns, create/edit/delete drops, load giftcode stock, toggle events, and reset cooldowns.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 7. Preset Event Scheduler Full Key (Full Event Scheduler & Countdown Access)
  const hasEventScheduler = list.some((r) => String(r.scope).toUpperCase() === 'EVENT_SCHEDULER_FULL' || r.id === 'ak_preset_event_scheduler_full');
  if (!hasEventScheduler) {
    const rawKey = generateSecureRandomKey('wcg_ev');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_event_scheduler_full', 'Event Scheduler & Countdown Full Access', ?, ?, 'EVENT_SCHEDULER_FULL', 'Full access to schedule automated countdowns, plan code drops/flash sales, toggle status, and pin banners.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 8. Preset Telegram Full Key (Full Telegram Management)
  const hasTelegram = list.some((r) => String(r.scope).toUpperCase() === 'TELEGRAM_FULL' || r.id === 'ak_preset_telegram_full');
  if (!hasTelegram) {
    const rawKey = generateSecureRandomKey('wcg_tg');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_telegram_full', 'Telegram Full & Management', ?, ?, 'TELEGRAM_FULL', 'Full access to operate Telegram bots and groups via POST /api/telegram/manage and broadcast automated alerts.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 9. Preset Universal Mall Master Key (Full Multi-Industry Platform Access)
  const hasUniversalMall = list.some((r) => r.id === 'ak_preset_universal_admin_master');
  if (!hasUniversalMall) {
    const rawKey = generateSecureRandomKey('wcg_mall');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    const mallScopes = 'UNIVERSAL_MALL_FULL,ADMIN_FULL,PRODUCTS_FULL,CATEGORIES_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL,ORDERS_FULL,MEMBERS_FULL,WALLET_MANAGE,SEPAY_FULL,MARKETPLACE_MANAGE,STORE_FULL,SYNC_FULL';
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_universal_admin_master', 'Universal Mall Platform Master', ?, ?, ?, 'Full access to operate the entire multi-industry platform: Products, Categories, Vouchers, Carrier Shipping, B2B Leads, Orders, Wallets, and SePay Gateway.', '', '', 1, '', ?)
    `).bind(keyHash, keyPrefix, mallScopes, nowIso).run().catch(() => {});
  }

  // 10. Preset Products & Categories Key (Full Multi-Industry Products & Categories)
  const hasProductsManage = list.some((r) => r.id === 'ak_preset_products_manage');
  if (!hasProductsManage) {
    const rawKey = generateSecureRandomKey('wcg_prd');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_products_manage', 'Products & Categories Full Access', ?, ?, 'PRODUCTS_FULL,CATEGORIES_FULL,STORE_FULL', 'Full access to create/edit/delete multi-industry products (physical & digital), manage SKU variants, images, specs, and industry hierarchy.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 11. Preset Vouchers & Shipping Key (Full Vouchers & Carrier Shipping)
  const hasVouchersShipping = list.some((r) => r.id === 'ak_preset_vouchers_shipping');
  if (!hasVouchersShipping) {
    const rawKey = generateSecureRandomKey('wcg_shp');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_vouchers_shipping', 'Vouchers & Shipping Full Access', ?, ?, 'VOUCHERS_FULL,SHIPPING_FULL,ORDERS_FULL', 'Full access to manage 2-tier vouchers (Platform & Shop) and create/track carrier shipments (GHTK, GHN, Viettel Post).', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 12. Preset Platform Leads Key (Full B2B Platform Leads Access)
  const hasPlatformLeads = list.some((r) => r.id === 'ak_preset_platform_leads');
  if (!hasPlatformLeads) {
    const rawKey = generateSecureRandomKey('wcg_lead');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_platform_leads', 'B2B Platform Leads Full Access', ?, ?, 'PLATFORM_LEADS_FULL', 'Full access to query, receive, and process enterprise leads registered for multi-industry e-commerce platform leasing (Platform Solutions).', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }
}

/**
 * GET /api/api-keys
 * List all system API keys with permission scopes and expiration metadata
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    let adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      // Allow standard ADMIN sessions to view the list with restricted capabilities (canManageMasterKey=false),
      // while STRICTLY BLOCKING lower-privilege API keys (MISSIONS_FULL, NEWS_FULL, etc.) from escalating into /api/api-keys.
      const sessionFallback = await verifyAdminAuth(request, env, 'NEWS_FULL');
      if (sessionFallback.authorized && sessionFallback.adminRole === 'ADMIN') {
        adminCheck = sessionFallback;
      }
    }
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied. Requires API_KEYS_FULL permission or an administrator account.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // Ensure preset keys exist so user sees all scopes ready to copy
    await ensureDefaultPresetKeys(env);

    const result = await env.DB.prepare(
      `SELECT id, key_name, key_prefix, scope, description, expires_at, is_active, last_used_at, created_at 
       FROM mission_ai_api_keys 
       ORDER BY created_at ASC`
    ).all<any>();

    const allRows = result?.results || [];
    const d1MasterRow = allRows.find((r: any) => r.id === 'key_system_master') || null;
    const regularKeys = allRows.filter((r: any) => r.id !== 'key_system_master');
    const hasCloudflareEnvKey = Boolean(env.ADMIN_API_KEY && env.ADMIN_API_KEY.trim().length >= 16);

    // System Master Key: supports temporary creation/rotation directly from Web Admin (stored as SHA-256 hash in D1, zero raw_key)
    // while remaining compatible when migrating later to Cloudflare Pages Secret.
    const masterKeyInfo = {
      id: 'key_system_master',
      key_name: d1MasterRow?.key_name || 'ADMIN_API_KEY (Supreme Master Admin Access)',
      key_prefix: d1MasterRow?.key_prefix || '',
      scope: 'ADMIN_FULL',
      description:
        d1MasterRow?.description ||
        'Supreme permission: full system sync, D1/KV database management, and access to all admin APIs.',
      is_master: true,
      has_admin_generated_key: Boolean(d1MasterRow),
      has_cloudflare_env_key: hasCloudflareEnvKey,
      is_active: d1MasterRow ? Number(d1MasterRow.is_active ?? 1) : 1,
      expires_at: d1MasterRow?.expires_at || '', // Permanent default
      last_used_at: d1MasterRow?.last_used_at || '',
      created_at: d1MasterRow?.created_at || '2026-01-01T00:00:00.000Z',
    };

    const callerHasSuperPrivilege =
      adminCheck.adminRole === 'SUPER_ADMIN' ||
      adminCheck.adminRole === 'OWNER_MASTER' ||
      adminCheck.scope === 'FULL' ||
      adminCheck.scope === 'ADMIN_FULL';

    return new Response(
      JSON.stringify({
        success: true,
        master_key: masterKeyInfo,
        keys: regularKeys,
        capabilities: {
          canManageMasterKey: callerHasSuperPrivilege,
          canCreateAdminFull: callerHasSuperPrivilege,
          actorRole:
            adminCheck.adminRole ||
            (adminCheck.scope === 'FULL' || adminCheck.scope === 'ADMIN_FULL' ? 'OWNER_MASTER' : 'ADMIN'),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading API keys list.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/api-keys
 * Create a new API key with scopes and time-based expiration
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied. Requires API_KEYS_FULL permission or SUPER_ADMIN.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      id: requestedId,
      is_master = false,
      key_name,
      scope,
      scopes,
      description = '',
      expires_at = '',
      validity_days = 0,
    } = body;

    const isMasterKeyCreate = Boolean(is_master || requestedId === 'key_system_master');
    const resolvedKeyName = isMasterKeyCreate
      ? String(key_name || 'ADMIN_API_KEY (Supreme Master Admin Access)').trim()
      : typeof key_name === 'string'
      ? key_name.trim()
      : '';

    if (!resolvedKeyName) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please provide a name for the API key.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Validate and format scope
    let validScope = isMasterKeyCreate ? 'ADMIN_FULL' : 'NEWS_FULL';
    if (!isMasterKeyCreate) {
      if (scopes !== undefined && Array.isArray(scopes) && scopes.length > 0) {
        validScope = formatScopes(scopes);
      } else if (scope) {
        validScope = formatScopes(scope);
      }
    }

    const parsedScopesUpper = parseScopes(validScope);
    const grantsPrivilegedAccess =
      isMasterKeyCreate || containsTier0RestrictedScope(parsedScopesUpper);

    // Prevent privilege escalation (Rule 10.3): only SUPER_ADMIN, OWNER_MASTER, or ADMIN_FULL keys may issue Tier-0 / ADMIN_FULL keys
    if (grantsPrivilegedAccess) {
      const callerHasSuperPrivilege =
        adminCheck.adminRole === 'SUPER_ADMIN' ||
        adminCheck.adminRole === 'OWNER_MASTER' ||
        adminCheck.scope === 'FULL' ||
        adminCheck.scope === 'ADMIN_FULL';
      if (!callerHasSuperPrivilege) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'FORBIDDEN_TIER0_SCOPE',
            message: 'Only SUPER_ADMIN (Platform Owner) or Master Key may create keys with Tier-0 / ADMIN_FULL permissions.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    // Calculate expiration timestamp
    let finalExpiresAt = (expires_at || '').trim();
    if (!finalExpiresAt && Number(validity_days) > 0) {
      finalExpiresAt = new Date(Date.now() + Number(validity_days) * 86400000).toISOString();
    }

    // Generate random 24 bytes (48 hex chars) via WebCrypto CSPRNG
    const randomBytes = new Uint8Array(24);
    crypto.getRandomValues(randomBytes);
    const randomHex = Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('');

    let prefixTag = 'wcg_sec_';
    if (isMasterKeyCreate) prefixTag = 'wcg_adm_';
    else if (validScope.includes(',')) prefixTag = 'wcg_multi_';
    else if (validScope === 'NEWS_FULL') prefixTag = 'wcg_news_';
    else if (validScope === 'MISSIONS_FULL') prefixTag = 'wcg_mis_';
    else if (validScope === 'GIVEAWAYS_FULL') prefixTag = 'wcg_gw_';
    else if (validScope === 'EVENT_SCHEDULER_FULL') prefixTag = 'wcg_ev_';
    else if (validScope === 'MISSIONS_REVIEW' || validScope === 'REVIEW_ONLY') prefixTag = 'wcg_ai_';
    else if (validScope === 'ADMIN_FULL' || validScope === 'FULL') prefixTag = 'wcg_adm_';
    else prefixTag = 'wcg_multi_';

    const rawKey = `${prefixTag}${randomHex}`;
    const keyPrefix = `${rawKey.substring(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    const keyHash = await computeSha256(rawKey);

    const idBytes = new Uint8Array(4);
    crypto.getRandomValues(idBytes);
    const idSuffix = Array.from(idBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const id = isMasterKeyCreate ? 'key_system_master' : `ak_${Date.now()}_${idSuffix}`;
    const nowIso = new Date().toISOString();
    const resolvedDesc =
      description?.trim() ||
      (isMasterKeyCreate
        ? 'ADMIN_API_KEY (Supreme Master Admin Access) created from Web Admin — stored as SHA-256 hash in D1; can be migrated to Cloudflare Secret later.'
        : '');

    if (isMasterKeyCreate) {
      await env.DB.prepare(`
        INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
        VALUES ('key_system_master', ?, ?, ?, 'ADMIN_FULL', ?, ?, '', 1, '', ?)
        ON CONFLICT(id) DO UPDATE SET
          key_name = excluded.key_name,
          api_key_hash = excluded.api_key_hash,
          key_prefix = excluded.key_prefix,
          scope = 'ADMIN_FULL',
          description = excluded.description,
          expires_at = excluded.expires_at,
          raw_key = '',
          is_active = 1,
          created_at = excluded.created_at
      `).bind(
        resolvedKeyName,
        keyHash,
        keyPrefix,
        resolvedDesc,
        finalExpiresAt,
        nowIso
      ).run();

      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
        VALUES (?, ?, ?, 'MASTER_ADMIN_API_KEY_GENERATED', 'key_system_master', 'WARN', ?, ?)
      `).bind(
        `sec_${Date.now()}_${idSuffix}`,
        adminCheck.adminName || 'Super Admin',
        'admin-portal',
        JSON.stringify({ key_name: resolvedKeyName, scope: 'ADMIN_FULL', key_prefix: keyPrefix, storage: 'D1_SHA256' }),
        nowIso
      ).run().catch(() => null);
    } else {
      await env.DB.prepare(`
        INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, '', 1, '', ?)
      `).bind(
        id,
        resolvedKeyName,
        keyHash,
        keyPrefix,
        validScope,
        resolvedDesc,
        finalExpiresAt,
        nowIso
      ).run();
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: isMasterKeyCreate
          ? 'Created new ADMIN_API_KEY (Supreme Master Admin Access) successfully.'
          : 'API key created successfully.',
        key: {
          id,
          key_name: resolvedKeyName,
          scope: validScope,
          description: resolvedDesc,
          expires_at: finalExpiresAt,
          key_prefix: keyPrefix,
          raw_key: rawKey,
          is_master: isMasterKeyCreate,
          has_admin_generated_key: isMasterKeyCreate ? true : undefined,
          is_active: 1,
          created_at: nowIso,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error creating new API key.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
