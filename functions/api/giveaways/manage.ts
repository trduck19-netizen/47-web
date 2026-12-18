import {
  CORS_HEADERS,
  Env,
  verifyAiKeyAuth,
  verifyAdminAuth,
  hasScope,
} from '../../services/mission_service';
import {
  syncGiveawaysToD1,
  loadAllGiveawaysD1,
  getSettingD1,
  setSettingD1,
  invalidateSettingMemoryCache,
  deduplicatePoolCodes,
} from '../../services/d1_service';
import { recordSoftDelete } from '../../services/soft_delete_service';
import { invalidateCatalogEdgeCache } from '../../services/cache_service';
import { secureRandomFloat } from '../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * Verify Giveaway admin authorization (accepts API key with GIVEAWAYS_FULL, ADMIN_FULL, FULL scope or Master Admin Secret)
 */
async function authorizeGiveawayRequest(
  request: Request,
  env: Env
): Promise<{ authorized: boolean; keyRecord?: any; error?: string }> {
  // 1. Check Admin Cookie / Bearer JWT / Scoped Key (GIVEAWAYS_FULL)
  const adminCheck = await verifyAdminAuth(request, env, 'GIVEAWAYS_FULL');
  if (adminCheck.authorized) {
    return {
      authorized: true,
      keyRecord: { id: 'admin_session', key_name: 'Administrator (Admin Session)', scope: 'ADMIN_FULL' },
    };
  }

  // 2. Check API key from headers (X-Api-Key or Authorization: Bearer <key>)
  if (env.DB) {
    const aiKeyCheck = await verifyAiKeyAuth(request, env.DB, env, 'GIVEAWAYS_FULL');
    if (aiKeyCheck.authorized && aiKeyCheck.keyRecord) {
      const scope = aiKeyCheck.keyRecord.scope;
      if (hasScope(scope, 'GIVEAWAYS_FULL')) {
        return {
          authorized: true,
          keyRecord: aiKeyCheck.keyRecord,
        };
      }
      return {
        authorized: false,
        error: `API key '${aiKeyCheck.keyRecord.key_name}' does not have GIVEAWAYS_FULL permission (current scope: ${scope || 'NONE'}).`,
      };
    }
    if (aiKeyCheck.error) {
      return { authorized: false, error: aiKeyCheck.error };
    }
  }

  return {
    authorized: false,
    error: 'Access denied. Requires X-Api-Key or Authorization: Bearer header with GIVEAWAYS_FULL permission.',
  };
}

/**
 * Write Audit Log entry
 */
async function logGiveawayAudit(
  db: D1Database | undefined,
  giveawayId: string,
  giveawayTitle: string,
  action: string,
  actor: string,
  details: string
) {
  if (!db) return;
  try {
    const id = `gw_audit_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();
    await db.prepare(`
      INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at)
      VALUES (?, ?, ?, '', '', ?, ?, ?, ?)
    `).bind(id, giveawayId, giveawayTitle, action, actor, details, nowIso).run().catch(() => {});
  } catch {}
}

/**
 * Sync comprehensively into wcg_master_state_v4 and purge all edge/snapshot caches
 */
async function syncPublicGiveawayState(env: Env, updatedList: any[]): Promise<void> {
  if (!env.DB) return;
  try {
    const currentMaster: any = (await getSettingD1(env.DB, 'wcg_master_state_v4', null, true).catch(() => null)) || {};
    currentMaster.giveaways = updatedList;
    currentMaster.timestamp = Date.now();
    await setSettingD1(env.DB, 'wcg_master_state_v4', currentMaster).catch(() => {});
    invalidateSettingMemoryCache('wcg_master_state_v4');

    // Automatically remove existing campaign IDs from deletion tombstones (un-tombstone)
    const existingDelGw = (await getSettingD1<string[]>(env.DB, 'wcg_deleted_giveaways', [], true).catch(() => [])) || [];
    const activeIds = new Set(updatedList.map((g: any) => g?.id).filter(Boolean));
    if (Array.isArray(existingDelGw) && existingDelGw.some((id: string) => activeIds.has(id))) {
      const cleanedDelGw = existingDelGw.filter((id: string) => !activeIds.has(id));
      await setSettingD1(env.DB, 'wcg_deleted_giveaways', cleanedDelGw);
      invalidateSettingMemoryCache('wcg_deleted_giveaways');
    }

    (globalThis as any).__wcg_public_sync_cache = null;
    (globalThis as any).__wcg_metrics_snapshot = null;
    await env.DB.prepare('DELETE FROM system_snapshots').run().catch(() => {});
  } catch {}
}

/**
 * GET /api/giveaways/manage
 * List all giveaway campaigns with detailed code pools, real stock counts, and simulation settings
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

    const auth = await authorizeGiveawayRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const targetId = url.searchParams.get('id');
    const statusParam = (url.searchParams.get('status') || 'ALL').toUpperCase();
    const searchParam = (url.searchParams.get('search') || url.searchParams.get('q') || '').trim().toLowerCase();

    // Load full campaign list with detailed codes from D1
    const allGws = await loadAllGiveawaysD1(env.DB, true, true);

    // Filter by specific ID if provided
    if (targetId) {
      const found = allGws.find((g: any) => g.id === targetId);
      if (!found) {
        return new Response(
          JSON.stringify({ success: false, message: `Giveaway campaign not found with ID: ${targetId}` }),
          { status: 404, headers: CORS_HEADERS }
        );
      }
      return new Response(
        JSON.stringify({ success: true, giveaway: found }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // Filter by status and search query
    let filtered = allGws;
    if (statusParam === 'ACTIVE') {
      filtered = filtered.filter((g: any) => g.is_active !== false && g.is_active !== 0 && g.status !== 'ENDED');
    } else if (statusParam === 'INACTIVE' || statusParam === 'PAUSED') {
      filtered = filtered.filter((g: any) => g.is_active === false || g.is_active === 0 || g.status === 'PAUSED');
    }

    if (searchParam) {
      filtered = filtered.filter((g: any) =>
        String(g.title || '').toLowerCase().includes(searchParam) ||
        String(g.game_slug || '').toLowerCase().includes(searchParam) ||
        String(g.game_name || '').toLowerCase().includes(searchParam)
      );
    }

    // Compute summary statistics
    let totalStock = 0;
    let totalClaimed = 0;
    let activeCount = 0;

    for (const gw of allGws) {
      const rem = Number(gw.remaining_codes || (Array.isArray(gw.codes_pool) ? gw.codes_pool.length : 0));
      const clm = Number(gw.claimed_codes || 0);
      totalStock += rem;
      totalClaimed += clm;
      if (gw.is_active !== false && gw.is_active !== 0) activeCount++;
    }

    return new Response(
      JSON.stringify({
        success: true,
        total: allGws.length,
        filtered_count: filtered.length,
        active_count: activeCount,
        total_remaining_stock: totalStock,
        total_claimed_codes: totalClaimed,
        giveaways: filtered,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error processing GET giveaway request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/giveaways/manage
 * Create or fully update a giveaway campaign (supports loading initial code stock on create)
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

    const auth = await authorizeGiveawayRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      title,
      game_slug,
      game_name,
      description = '',
      rewards = 'Random Code',
      codes = [],
      codes_pool = [],
      use_template = true,
      min_account_age_days = 0,
      max_per_user = 1,
      max_per_ip = 1,
      cooldown_minutes = 60,
      cooldown_hours,
      global_cooldown_seconds = 0,
      enable_auto_simulation = true,
      simulation_idle_threshold_minutes = 0,
      virtual_remaining_addition = 20,
      virtual_remaining_current,
      virtual_claimed_offset = 0,
      show_claimed_count = true,
      custom_banner_enabled = true,
      custom_banner_text = 'Join our community group here',
      custom_banner_link = 'https://zalo.me/g/qdtlmj2tebfa0baraedg',
      custom_success_msg = '',
      custom_cooldown_msg = '',
      custom_out_of_stock_msg = '',
      enable_waiting_room = true,
      waiting_users_min = 25,
      waiting_users_max = 85,
      start_time = '',
      end_time = '',
      is_active = true,
      cover_image_url = '',
      packages = [],
    } = body;

    if (!title || !title.trim()) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing required field: title (campaign title).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanGameSlug = String(game_slug || '').trim().toLowerCase() || 'game-vip';
    const cleanGameName = String(game_name || '').trim() || title.trim();

    // Generate stable ID or reuse supplied ID
    const id = body.id ? String(body.id).trim() : `gw_${cleanGameSlug}_${Date.now().toString(36)}`;

    // Normalize and deduplicate incoming giftcode pool (trim(), toUpperCase())
    const rawCodes = Array.isArray(codes) && codes.length > 0 ? codes : (Array.isArray(codes_pool) ? codes_pool : []);
    const incomingCodes: string[] = [];
    const seenBatchSet = new Set<string>();
    let rejectedDuplicatesCount = 0;

    for (const c of rawCodes) {
      const clean = String(c || '').trim();
      if (!clean) continue;
      const normalized = clean.toUpperCase();
      if (seenBatchSet.has(normalized)) {
        rejectedDuplicatesCount++;
      } else {
        seenBatchSet.add(normalized);
        incomingCodes.push(clean);
      }
    }

    // Compute cooldown
    const cdMinutes = cooldown_minutes !== undefined && cooldown_minutes !== null
      ? Number(cooldown_minutes)
      : (cooldown_hours !== undefined ? Number(cooldown_hours) * 60 : 60);
    const cdHours = cooldown_hours !== undefined ? Number(cooldown_hours) : Number((cdMinutes / 60).toFixed(2));

    // Load existing campaign if updating
    const existingList = (await getSettingD1<any[]>(env.DB, 'wcg_admin_giveaways_v4', [], true).catch(() => [])) || [];
    const existingItem = Array.isArray(existingList) ? existingList.find((g: any) => g && g.id === id) : null;
    const existingPool = Array.isArray(existingItem?.codes_pool) ? existingItem.codes_pool : [];

    const isExplicitClear = body.clear_pool === true || (Array.isArray(body.codes) && body.codes.length === 0) || (Array.isArray(body.codes_pool) && body.codes_pool.length === 0);
    const finalPool = isExplicitClear ? [] : deduplicatePoolCodes(incomingCodes.length > 0 ? incomingCodes : existingPool);
    const safeClaimed = Number(existingItem?.claimed_codes || body.claimed_codes || 0);
    const totalCount = finalPool.length + safeClaimed;

    const gwRecord: any = {
      id,
      title: title.trim(),
      game_slug: cleanGameSlug,
      game_name: cleanGameName,
      description: String(description || '').trim(),
      rewards: String(rewards || '').trim(),
      codes_pool: finalPool,
      total_codes: totalCount,
      remaining_codes: finalPool.length,
      claimed_codes: safeClaimed,
      use_template: use_template !== false,
      min_account_age_days: Number(min_account_age_days) || 0,
      max_per_user: Number(max_per_user) || 1,
      max_per_ip: Number(max_per_ip) || 1,
      cooldown_minutes: cdMinutes,
      cooldown_hours: cdHours,
      global_cooldown_seconds: Number(global_cooldown_seconds) || 0,
      last_global_claim_at: existingItem?.last_global_claim_at || '',
      last_claimer_name: existingItem?.last_claimer_name || '',
      enable_auto_simulation: enable_auto_simulation !== false,
      simulation_idle_threshold_minutes: Number(simulation_idle_threshold_minutes) || 0,
      virtual_remaining_addition: Math.max(0, Number(virtual_remaining_addition !== undefined ? virtual_remaining_addition : 20)),
      virtual_remaining_current: Math.max(0, Number(virtual_remaining_current !== undefined ? virtual_remaining_current : (virtual_remaining_addition || 20))),
      virtual_claimed_offset: Number(virtual_claimed_offset) || 0,
      show_claimed_count: show_claimed_count !== false,
      custom_banner_enabled: custom_banner_enabled !== false,
      custom_banner_text: String(custom_banner_text || 'Join our community group here').trim(),
      custom_banner_link: String(custom_banner_link || 'https://zalo.me/g/qdtlmj2tebfa0baraedg').trim(),
      custom_success_msg: String(custom_success_msg || '').trim(),
      custom_cooldown_msg: String(custom_cooldown_msg || '').trim(),
      custom_out_of_stock_msg: String(custom_out_of_stock_msg || '').trim(),
      enable_waiting_room: enable_waiting_room !== false,
      waiting_users_min: Number(waiting_users_min) || 25,
      waiting_users_max: Number(waiting_users_max) || 85,
      start_time: String(start_time || '').trim() || new Date().toISOString().split('T')[0],
      end_time: String(end_time || '').trim(),
      is_active: is_active !== false && is_active !== 0,
      cover_image_url: String(cover_image_url || '').trim(),
      packages: Array.isArray(packages) ? packages : [],
      updated_at: new Date().toISOString(),
    };

    // 1. Persist to D1 (auto-loads codes into giveaway_codes table)
    try {
      await syncGiveawaysToD1(env.DB, [gwRecord]);
    } catch (d1Err: any) {
      return new Response(
        JSON.stringify({
          success: false,
          message: `Error writing to D1: ${d1Err?.message || 'Unable to save to giveaways table'}`,
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // 2. Update metadata in system_settings (wcg_admin_giveaways_v4)
    const updatedList = Array.isArray(existingList) ? [...existingList] : [];
    const idx = updatedList.findIndex((g: any) => g && g.id === id);
    if (idx >= 0) {
      updatedList[idx] = gwRecord;
    } else {
      updatedList.unshift(gwRecord);
    }
    await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', updatedList);
    invalidateSettingMemoryCache('wcg_admin_giveaways_v4');

    // 3. Update wcg_master_state_v4 & purge edge cache so public /api/sync reflects immediately
    await syncPublicGiveawayState(env, updatedList);

    // 5. Remove from deletion tombstones if present
    const delList: any = await getSettingD1(env.DB, 'wcg_deleted_giveaways', [], true).catch(() => []);
    if (Array.isArray(delList) && delList.includes(id)) {
      const filteredDel = delList.filter((item: string) => item !== id);
      await setSettingD1(env.DB, 'wcg_deleted_giveaways', filteredDel);
      invalidateSettingMemoryCache('wcg_deleted_giveaways');
    }

    // 6. MANDATORY VERIFICATION READ-BACK CHECK
    const verifiedList = await loadAllGiveawaysD1(env.DB, true, true);
    const verifiedItem = verifiedList.find((g: any) => g && g.id === id);
    if (!verifiedItem) {
      return new Response(
        JSON.stringify({
          success: false,
          message: `D1 write verification failed: campaign "${id}" could not be read back after write.`,
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // 7. Write audit log
    const actor = auth.keyRecord?.key_name || 'API Client';
    const actionDesc = existingItem ? 'Updated Giveaway campaign' : 'Created Giveaway campaign';
    await logGiveawayAudit(
      env.DB,
      id,
      gwRecord.title,
      existingItem ? 'UPDATE_GIVEAWAY' : 'CREATE_GIVEAWAY',
      actor,
      `${actionDesc} "${gwRecord.title}", remaining pool: ${finalPool.length}, claimed: ${safeClaimed}`
    );

    const resultMessage = rejectedDuplicatesCount > 0
      ? `${actionDesc} successfully! (Automatically removed ${rejectedDuplicatesCount} duplicate code(s))`
      : `${actionDesc} successfully!`;

    return new Response(
      JSON.stringify({
        success: true,
        message: resultMessage,
        rejected_duplicates_count: rejectedDuplicatesCount,
        total_unique_codes: finalPool.length,
        giveaway: verifiedItem,
      }),
      { status: existingItem ? 200 : 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error processing POST giveaway request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/giveaways/manage
 * Quick actions: Add giftcodes, Toggle active, Reset cooldown, Adjust simulation
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await authorizeGiveawayRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const action = String(body.action || '').toUpperCase().trim();

    // BATCH ACTION: OPEN / CLOSE SELECTED CAMPAIGNS (BATCH_TOGGLE_ACTIVE)
    if (action === 'BATCH_TOGGLE_ACTIVE') {
      const ids: string[] = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
      if (ids.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: 'Invalid campaign ID list.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const nextActive = body.is_active !== undefined ? Boolean(body.is_active) : false;
      const nextActiveInt = nextActive ? 1 : 0;
      const dbStatus = nextActive ? 'ACTIVE' : 'ENDED';
      const targetIdSet = new Set(ids);
      const actor = auth.keyRecord?.key_name || 'Admin';

      let existingList: any[] = await loadAllGiveawaysD1(env.DB, true, true);

      let updatedCount = 0;
      const nowIso = new Date().toISOString();
      const stmts: D1PreparedStatement[] = [];

      existingList.forEach((gw: any) => {
        if (gw && targetIdSet.has(gw.id)) {
          gw.is_active = nextActiveInt;
          gw.status = nextActive ? 'ACTIVE' : 'PAUSED';
          gw.updated_at = nowIso;
          updatedCount++;
          stmts.push(
            env.DB!.prepare(`
              UPDATE giveaways
              SET is_active = ?, status = ?, updated_at = ?
              WHERE id = ?
            `).bind(nextActiveInt, dbStatus, nowIso, gw.id)
          );
        }
      });

      if (stmts.length > 0) {
        const batchResults = await env.DB.batch(stmts);
        const allOk = batchResults.every((r) => r.success);
        if (!allOk) {
          throw new Error('Error executing batch update on D1 SQLite');
        }
      }

      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        'batch',
        `Batch (${updatedCount} campaigns)`,
        'BATCH_TOGGLE_ACTIVE',
        actor,
        `${nextActive ? 'Reopened' : 'Paused'} ${updatedCount} campaign(s). ${nextActive ? 'Users can claim codes.' : 'Real codes remain in pool while storefront shows Out of Stock.'}`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `${nextActive ? 'Reopened' : 'Closed'} ${updatedCount} campaign(s) successfully.`,
          updated_count: updatedCount,
          is_active: nextActive,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const targetId = String(body.id || body.giveaway_id || '').trim();

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please provide a campaign ID (id or giveaway_id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let existingList: any[] = (await getSettingD1(env.DB, 'wcg_admin_giveaways_v4', [], true).catch(() => [])) || [];
    let targetIndex = existingList.findIndex((g: any) => g && g.id === targetId);

    if (targetIndex < 0 || existingList.length < 10) {
      existingList = await loadAllGiveawaysD1(env.DB, true, true);
      targetIndex = existingList.findIndex((g: any) => g && g.id === targetId);
    }

    if (targetIndex < 0) {
      return new Response(
        JSON.stringify({ success: false, message: `Giveaway campaign not found with ID: ${targetId}` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const currentGw = existingList[targetIndex];
    const actor = auth.keyRecord?.key_name || 'API Client';

    // 1. Add codes to pool (action: ADD_CODES | RESTOCK)
    if (action === 'ADD_CODES' || action === 'RESTOCK' || Array.isArray(body.codes)) {
      const rawIncoming: any[] = (Array.isArray(body.codes) ? body.codes : (Array.isArray(body.codes_pool) ? body.codes_pool : []));

      const oldPool = Array.isArray(currentGw.codes_pool) ? currentGw.codes_pool : [];
      const existingSet = new Set(oldPool.map((c: any) => String(c).trim().toUpperCase()));

      const uniqueToAdd: string[] = [];
      const seenBatchSet = new Set<string>();
      let rejectedDuplicatesCount = 0;

      for (const item of rawIncoming) {
        const clean = String(item || '').trim();
        if (!clean) continue;
        const normalized = clean.toUpperCase();
        if (existingSet.has(normalized) || seenBatchSet.has(normalized)) {
          rejectedDuplicatesCount++;
        } else {
          seenBatchSet.add(normalized);
          uniqueToAdd.push(clean);
        }
      }

      if (uniqueToAdd.length === 0) {
        return new Response(
          JSON.stringify({
            success: true,
            message: `No new codes added. All ${rejectedDuplicatesCount} submitted code(s) already existed in the pool or were duplicates.`,
            added_count: 0,
            rejected_duplicates_count: rejectedDuplicatesCount,
            total_remaining_codes: oldPool.length,
            giveaway: currentGw,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Insert directly into giveaway_codes table in D1
      const BATCH_SIZE = 50;
      for (let j = 0; j < uniqueToAdd.length; j += BATCH_SIZE) {
        const slice = uniqueToAdd.slice(j, j + BATCH_SIZE);
        const stmts: D1PreparedStatement[] = slice.map((codeVal) => {
          const codeId = `gc_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
          return env.DB!.prepare(`
            INSERT INTO giveaway_codes (id, giveaway_id, code_content, status, created_at)
            VALUES (?, ?, ?, 'AVAILABLE', datetime('now'))
          `).bind(codeId, targetId, codeVal);
        });
        await env.DB.batch(stmts).catch((e) => console.warn('[Batch insert codes error]', e?.message));
      }

      // Update codes_pool in metadata
      const newPool = [...oldPool, ...uniqueToAdd];
      currentGw.codes_pool = newPool;
      currentGw.remaining_codes = newPool.length;
      currentGw.total_codes = newPool.length + Number(currentGw.claimed_codes || 0);
      currentGw.updated_at = new Date().toISOString();

      // Update remaining_codes in D1 giveaways table
      await env.DB.prepare(`
        UPDATE giveaways
        SET remaining_codes = ?, total_codes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).bind(newPool.length, currentGw.total_codes, targetId).run().catch(() => {});

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'RESTOCK_CODES',
        actor,
        `Added ${uniqueToAdd.length} new code(s) to pool (skipped ${rejectedDuplicatesCount} duplicate(s)). Current pool total: ${newPool.length} code(s).`
      );

      const msg = rejectedDuplicatesCount > 0
        ? `Added ${uniqueToAdd.length} code(s) to "${currentGw.title}" successfully! (Removed ${rejectedDuplicatesCount} duplicate(s))`
        : `Added ${uniqueToAdd.length} code(s) to "${currentGw.title}" successfully!`;

      return new Response(
        JSON.stringify({
          success: true,
          message: msg,
          added_count: uniqueToAdd.length,
          rejected_duplicates_count: rejectedDuplicatesCount,
          total_remaining_codes: newPool.length,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 1.1 Deduplicate campaign code pool (action: DEDUPLICATE_CODES)
    if (action === 'DEDUPLICATE_CODES') {
      const currentPool = Array.isArray(currentGw.codes_pool) ? currentGw.codes_pool : [];
      const seenSet = new Set<string>();
      const dedupedPool: string[] = [];
      let removedCount = 0;

      for (const item of currentPool) {
        const clean = String(item || '').trim();
        if (!clean) continue;
        const norm = clean.toUpperCase();
        if (seenSet.has(norm)) {
          removedCount++;
        } else {
          seenSet.add(norm);
          dedupedPool.push(clean);
        }
      }

      currentGw.codes_pool = dedupedPool;
      currentGw.remaining_codes = dedupedPool.length;
      currentGw.total_codes = dedupedPool.length + Number(currentGw.claimed_codes || 0);
      currentGw.updated_at = new Date().toISOString();

      if (env.DB) {
        await env.DB.prepare(`
          UPDATE giveaways
          SET remaining_codes = ?, total_codes = ?, updated_at = datetime('now')
          WHERE id = ?
        `).bind(dedupedPool.length, currentGw.total_codes, targetId).run().catch(() => {});

        // Delete old AVAILABLE codes and reinsert exact deduplicated codes
        await env.DB.prepare("DELETE FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE'").bind(targetId).run().catch(() => {});

        const BATCH_SIZE = 50;
        for (let j = 0; j < dedupedPool.length; j += BATCH_SIZE) {
          const slice = dedupedPool.slice(j, j + BATCH_SIZE);
          const stmts: D1PreparedStatement[] = slice.map((codeVal) => {
            const codeId = `gc_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
            return env.DB!.prepare(`
              INSERT INTO giveaway_codes (id, giveaway_id, code_content, status, created_at)
              VALUES (?, ?, ?, 'AVAILABLE', datetime('now'))
            `).bind(codeId, targetId, codeVal);
          });
          await env.DB.batch(stmts).catch(() => {});
        }
      }

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'DEDUPLICATE_CODES',
        actor,
        `Deduplicated code pool: reduced from ${currentPool.length} to ${dedupedPool.length} code(s) (removed ${removedCount} duplicate(s)).`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Pool deduplicated successfully! Removed ${removedCount} duplicate(s). Pool now has ${dedupedPool.length} unique code(s).`,
          original_count: currentPool.length,
          removed_duplicates_count: removedCount,
          total_remaining_codes: dedupedPool.length,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 1.2 Delete specific codes from pool (action: DELETE_POOL_CODES)
    if (action === 'DELETE_POOL_CODES') {
      const codesToDelete = Array.isArray(body.codes) ? body.codes.map((c: any) => String(c).trim().toUpperCase()) : [];
      if (codesToDelete.length === 0) {
        return new Response(JSON.stringify({ success: false, message: 'Invalid list of codes to delete.' }), { status: 400, headers: CORS_HEADERS });
      }
      const toDeleteSet = new Set(codesToDelete);
      const currentPool = Array.isArray(currentGw.codes_pool) ? currentGw.codes_pool : [];
      const updatedPool = currentPool.filter((c: any) => !toDeleteSet.has(String(c).trim().toUpperCase()));
      const deletedCount = currentPool.length - updatedPool.length;

      currentGw.codes_pool = updatedPool;
      currentGw.remaining_codes = updatedPool.length;
      currentGw.total_codes = updatedPool.length + Number(currentGw.claimed_codes || 0);
      currentGw.updated_at = new Date().toISOString();

      if (env.DB) {
        await env.DB.prepare("DELETE FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE'").bind(targetId).run().catch(() => {});
        if (updatedPool.length > 0) {
          const BATCH_SIZE = 50;
          for (let j = 0; j < updatedPool.length; j += BATCH_SIZE) {
            const slice = updatedPool.slice(j, j + BATCH_SIZE);
            const stmts = slice.map((codeVal: string) => {
              const codeId = `gc_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
              return env.DB!.prepare(`
                INSERT INTO giveaway_codes (id, giveaway_id, code_content, status, created_at)
                VALUES (?, ?, ?, 'AVAILABLE', datetime('now'))
              `).bind(codeId, targetId, codeVal);
            });
            await env.DB.batch(stmts).catch(() => {});
          }
        }
        await env.DB.prepare(`
          UPDATE giveaways
          SET remaining_codes = ?, total_codes = ?, updated_at = datetime('now')
          WHERE id = ?
        `).bind(updatedPool.length, currentGw.total_codes, targetId).run().catch(() => {});
      }

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'DELETE_POOL_CODES',
        actor,
        `Deleted ${deletedCount} code(s) from pool. Remaining: ${updatedPool.length} code(s).`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Deleted ${deletedCount} code(s) from "${currentGw.title}" successfully.`,
          deleted_count: deletedCount,
          total_remaining_codes: updatedPool.length,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 1.3 Clear entire code pool (action: CLEAR_POOL)
    if (action === 'CLEAR_POOL') {
      const currentPool = Array.isArray(currentGw.codes_pool) ? currentGw.codes_pool : [];
      const deletedCount = currentPool.length;

      currentGw.codes_pool = [];
      currentGw.remaining_codes = 0;
      currentGw.total_codes = Number(currentGw.claimed_codes || 0);
      currentGw.clear_pool = true;
      currentGw.updated_at = new Date().toISOString();

      if (env.DB) {
        await env.DB.prepare("DELETE FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE'").bind(targetId).run().catch(() => {});
        await env.DB.prepare(`
          UPDATE giveaways
          SET remaining_codes = 0, total_codes = claimed_codes, updated_at = datetime('now')
          WHERE id = ?
        `).bind(targetId).run().catch(() => {});
      }

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'CLEAR_POOL',
        actor,
        `Cleared all ${deletedCount} code(s) from pool.`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Cleared all codes from "${currentGw.title}" pool.`,
          deleted_count: deletedCount,
          total_remaining_codes: 0,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. Toggle active status (action: TOGGLE_ACTIVE)
    if (action === 'TOGGLE_ACTIVE') {
      const isCurrentlyActive = currentGw.is_active !== 0 && currentGw.is_active !== false && currentGw.is_active !== '0' && currentGw.status !== 'PAUSED' && currentGw.status !== 'ENDED';
      const nextActive = body.is_active !== undefined ? Boolean(body.is_active) : !isCurrentlyActive;
      const nextActiveInt = nextActive ? 1 : 0;
      const dbStatus = nextActive ? 'ACTIVE' : 'ENDED';
      const nowIso = new Date().toISOString();

      currentGw.is_active = nextActiveInt;
      currentGw.status = nextActive ? 'ACTIVE' : 'PAUSED';
      currentGw.updated_at = nowIso;

      // 1. Update D1 SQLite in one statement satisfying CHECK (status IN ('ACTIVE', 'ENDED'))
      const updateResult = await env.DB.prepare(`
        UPDATE giveaways
        SET is_active = ?, status = ?, updated_at = ?
        WHERE id = ?
      `).bind(nextActiveInt, dbStatus, nowIso, targetId).run();

      if (!updateResult.success) {
        throw new Error(`Error updating D1 SQLite for event ${targetId}`);
      }

      // 2. Read back and verify actual persisted value in D1 before returning success (Anti False-Positive)
      const verified = await env.DB.prepare(`
        SELECT id, is_active, status FROM giveaways WHERE id = ?
      `).bind(targetId).first<{ id: string; is_active: number; status: string }>();

      if (!verified || verified.is_active !== nextActiveInt) {
        throw new Error(`D1 write verification failed: expected is_active=${nextActiveInt}, but DB returned ${verified?.is_active}`);
      }

      // 3. Update wcg_admin_giveaways_v4 and wcg_master_state_v4
      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'TOGGLE_ACTIVE',
        actor,
        `Changed campaign status to: ${nextActive ? 'ACTIVE' : 'PAUSED'}`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `${nextActive ? 'Activated' : 'Paused'} campaign "${currentGw.title}".`,
          is_active: nextActive,
          status: currentGw.status,
          updated_at: nowIso,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 3. Reset site-wide cooldown (action: RESET_COOLDOWN)
    if (action === 'RESET_COOLDOWN') {
      currentGw.last_global_claim_at = '';
      currentGw.updated_at = new Date().toISOString();

      await env.DB.prepare(`
        UPDATE giveaways
        SET last_global_claim_at = '', updated_at = datetime('now')
        WHERE id = ?
      `).bind(targetId).run().catch(() => {});

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'RESET_COOLDOWN',
        actor,
        `Cleared site-wide cooldown. Users can claim the next code immediately.`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Reopened "${currentGw.title}" immediately. Users can claim the next code now!`,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4. Open claiming immediately (action: OPEN_NOW | OPEN_CAMPAIGN)
    if (action === 'OPEN_NOW' || action === 'OPEN_CAMPAIGN') {
      const todayDate = new Date().toISOString().split('T')[0];
      currentGw.start_time = todayDate;
      currentGw.is_active = true;
      currentGw.status = 'ACTIVE';
      currentGw.last_global_claim_at = '';
      currentGw.updated_at = new Date().toISOString();

      await env.DB.prepare(`
        UPDATE giveaways
        SET start_time = ?, is_active = 1, status = 'ACTIVE', last_global_claim_at = '', updated_at = datetime('now')
        WHERE id = ?
      `).bind(todayDate, targetId).run().catch(() => {});

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      await logGiveawayAudit(
        env.DB,
        targetId,
        currentGw.title,
        'OPEN_NOW',
        actor,
        `Opened claiming immediately for "${currentGw.title}" (start_time set to ${todayDate}, status ACTIVE, cooldown cleared).`
      );

      return new Response(
        JSON.stringify({
          success: true,
          message: `Opened "${currentGw.title}" immediately! Users can claim codes right now.`,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 5. Update display simulation metrics & config (action: ADJUST_METRICS | UPDATE_CONFIG)
    if (action === 'ADJUST_METRICS' || action === 'UPDATE_CONFIG') {
      if (body.virtual_remaining_addition !== undefined) {
        currentGw.virtual_remaining_addition = Math.max(0, Number(body.virtual_remaining_addition));
        currentGw.virtual_remaining_current = currentGw.virtual_remaining_addition;
      }
      if (body.virtual_claimed_offset !== undefined) {
        currentGw.virtual_claimed_offset = Number(body.virtual_claimed_offset);
      }
      if (body.max_per_user !== undefined) currentGw.max_per_user = Number(body.max_per_user);
      if (body.max_per_ip !== undefined) currentGw.max_per_ip = Number(body.max_per_ip);
      if (body.cooldown_minutes !== undefined) currentGw.cooldown_minutes = Number(body.cooldown_minutes);
      if (body.global_cooldown_seconds !== undefined) currentGw.global_cooldown_seconds = Number(body.global_cooldown_seconds);
      if (body.start_time !== undefined) currentGw.start_time = String(body.start_time || '').trim();
      if (body.end_time !== undefined) currentGw.end_time = String(body.end_time || '').trim();
      if (body.is_active !== undefined) {
        currentGw.is_active = Boolean(body.is_active);
        currentGw.status = currentGw.is_active ? 'ACTIVE' : 'PAUSED';
      }
      if (body.status !== undefined) currentGw.status = String(body.status).toUpperCase();
      if (body.game_slug !== undefined) currentGw.game_slug = String(body.game_slug || '').trim();
      if (body.game_name !== undefined) currentGw.game_name = String(body.game_name || '').trim();
      if (body.cover_image_url !== undefined) currentGw.cover_image_url = String(body.cover_image_url || '').trim();
      if (body.game_icon_url !== undefined) currentGw.game_icon_url = String(body.game_icon_url || '').trim();
      if (body.title !== undefined) currentGw.title = String(body.title || '').trim();
      if (body.description !== undefined) currentGw.description = String(body.description || '').trim();
      if (body.rewards !== undefined) currentGw.rewards = String(body.rewards || '').trim();
      if (body.clear_pool === true || (Array.isArray(body.codes_pool) && body.codes_pool.length === 0)) {
        currentGw.codes_pool = [];
        currentGw.remaining_codes = 0;
        currentGw.total_codes = Number(currentGw.claimed_codes || 0);
        currentGw.clear_pool = true;
      } else if (Array.isArray(body.codes_pool)) {
        const cleanPool = deduplicatePoolCodes(body.codes_pool);
        currentGw.codes_pool = cleanPool;
        currentGw.remaining_codes = cleanPool.length;
        currentGw.total_codes = cleanPool.length + Number(currentGw.claimed_codes || 0);
      }

      currentGw.updated_at = new Date().toISOString();
      await syncGiveawaysToD1(env.DB, [currentGw]);

      existingList[targetIndex] = currentGw;
      await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', existingList);
      invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
      await syncPublicGiveawayState(env, existingList);

      return new Response(
        JSON.stringify({
          success: true,
          message: `Updated configuration for "${currentGw.title}" successfully.`,
          giveaway: currentGw,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: false,
        message: `Invalid action: "${action}". Supported actions: ADD_CODES, DEDUPLICATE_CODES, DELETE_POOL_CODES, CLEAR_POOL, TOGGLE_ACTIVE, RESET_COOLDOWN, OPEN_NOW, ADJUST_METRICS, UPDATE_CONFIG.`,
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error processing PUT giveaway request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/giveaways/manage
 * Permanently delete a giveaway campaign (Tombstone Deletion Pattern - prevents data resurrection)
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await authorizeGiveawayRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const queryId = url.searchParams.get('id');
    const body: any = await request.json().catch(() => ({}));
    const targetId = String(queryId || body.id || '').trim();

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please provide the campaign ID to delete (?id=... or body.id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Delete from D1 tables
    await env.DB.prepare('DELETE FROM giveaway_codes WHERE giveaway_id = ?').bind(targetId).run().catch(() => {});
    await env.DB.prepare('DELETE FROM giveaways WHERE id = ?').bind(targetId).run().catch(() => {});

    // 2. Add to tombstones list to prevent resurrection
    const delList: any = (await getSettingD1(env.DB, 'wcg_deleted_giveaways').catch(() => [])) || [];
    const delSet = new Set(Array.isArray(delList) ? delList : []);
    delSet.add(targetId);
    await setSettingD1(env.DB, 'wcg_deleted_giveaways', Array.from(delSet));
    invalidateSettingMemoryCache('wcg_deleted_giveaways');

    // 3. Remove from system_settings metadata & sync globally
    const existingList: any[] = (await getSettingD1(env.DB, 'wcg_admin_giveaways_v4', [], true).catch(() => [])) || [];
    const targetGw = existingList.find((g: any) => g && g.id === targetId);
    const filteredList = existingList.filter((g: any) => g && g.id !== targetId);
    await setSettingD1(env.DB, 'wcg_admin_giveaways_v4', filteredList);
    invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
    await syncPublicGiveawayState(env, filteredList);

    // 4. Write audit log & Soft-Delete History
    const actor = auth.keyRecord?.key_name || 'API Client';
    if (env.DB) {
      await recordSoftDelete(env.DB, {
        recordType: 'giveaway',
        recordId: targetId,
        recordSlug: targetGw?.game_slug || targetId,
        title: targetGw?.title || targetId,
        actor,
        deleteReason: 'Deleted giveaway campaign via DELETE /api/giveaways/manage',
        originalData: targetGw || { id: targetId },
        context,
        request,
        env,
        additionalPurgeUrls: [
          'https://universal-mall-shop.pages.dev/api/giveaways',
          'https://universal-mall-shop.pages.dev/api/giveaways/manage',
          'https://universal-mall-shop.pages.dev/api/sync',
        ],
      });
    }

    await logGiveawayAudit(
      env.DB,
      targetId,
      targetId,
      'DELETE_GIVEAWAY',
      actor,
      `Permanently deleted giveaway campaign "${targetId}" and added to Tombstones.`
    );

    (globalThis as any).__wcg_public_sync_cache = null;
    await invalidateCatalogEdgeCache(context as any, request, env, [
      'https://universal-mall-shop.pages.dev/api/giveaways',
      'https://universal-mall-shop.pages.dev/api/giveaways/manage',
      'https://universal-mall-shop.pages.dev/api/sync',
    ]).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        message: `Permanently deleted giveaway campaign "${targetId}".`,
        deleted_id: targetId,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error processing DELETE giveaway request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
