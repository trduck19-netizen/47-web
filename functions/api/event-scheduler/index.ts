import {
  CORS_HEADERS,
  Env,
  verifyAiKeyAuth,
  verifyAdminAuth,
  hasScope,
} from '../../services/mission_service';
import {
  getSettingD1,
  setSettingD1,
  invalidateSettingMemoryCache,
} from '../../services/d1_service';
import { secureRandomFloat } from '../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

const SCHEDULE_STORAGE_KEY = 'wcg_event_schedules_v1';

export interface ScheduledEventRecord {
  id: string;
  title: string;
  subtitle?: string;
  type: 'GIVEAWAY' | 'FLASH_SALE_PRODUCT' | 'GLOBAL_ANNOUNCEMENT';
  target_id?: string;
  game_slug?: string;
  game_name?: string;
  target_name?: string;
  original_price?: number;
  sale_price?: number;
  discount_percent?: number;
  start_time: string;
  end_time: string;
  countdown_lead_hours?: number;
  show_top_banner: boolean;
  show_in_giveaways: boolean;
  show_in_store: boolean;
  show_in_game_detail: boolean;
  theme: 'fire' | 'cyber' | 'gold' | 'emerald';
  badge_label?: string;
  cta_text?: string;
  cta_link?: string;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

/**
 * Compute the real-time status of an event
 */
function calculateEventStatus(event: ScheduledEventRecord, nowMs: number = Date.now()): 'UPCOMING' | 'LIVE' | 'ENDED' | 'HIDDEN' {
  if (!event.is_active) {
    return 'ENDED';
  }

  const startMs = new Date(event.start_time).getTime();
  const endMs = new Date(event.end_time).getTime();

  if (isNaN(startMs) || isNaN(endMs)) {
    return 'ENDED';
  }

  if (nowMs >= endMs) {
    return 'ENDED';
  }

  if (nowMs >= startMs && nowMs < endMs) {
    return 'LIVE';
  }

  if (nowMs < startMs) {
    const leadHours = typeof event.countdown_lead_hours === 'number' ? event.countdown_lead_hours : 72;
    if (leadHours > 0) {
      const leadMs = leadHours * 3600 * 1000;
      if (nowMs < startMs - leadMs) {
        return 'HIDDEN';
      }
    }
    return 'UPCOMING';
  }

  return 'ENDED';
}

/**
 * Compute detailed countdown values
 */
function calculateCountdown(event: ScheduledEventRecord, nowMs: number = Date.now()) {
  const status = calculateEventStatus(event, nowMs);
  const startMs = new Date(event.start_time).getTime();
  const endMs = new Date(event.end_time).getTime();

  let targetMs = startMs;
  if (status === 'LIVE') {
    targetMs = endMs;
  }

  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);

  const days = Math.floor(totalSeconds / (3600 * 24));
  const hours = Math.floor((totalSeconds % (3600 * 24)) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    days,
    hours,
    minutes,
    seconds,
    totalRemainingMs: diff,
    isExpired: diff <= 0,
    status,
  };
}

/**
 * Verify Event Scheduler admin authorization (accepts API key with EVENT_SCHEDULER_FULL, ADMIN_FULL, FULL scope or Master Admin Secret)
 */
async function authorizeEventSchedulerRequest(
  request: Request,
  env: Env
): Promise<{ authorized: boolean; keyRecord?: any; error?: string }> {
  // 1. Check Admin Session / Sync Key / Scoped Key (EVENT_SCHEDULER_FULL)
  const adminCheck = await verifyAdminAuth(request, env, 'EVENT_SCHEDULER_FULL');
  if (adminCheck.authorized) {
    return {
      authorized: true,
      keyRecord: { id: 'admin_session', key_name: 'Administrator (Admin Session)', scope: 'ADMIN_FULL' },
    };
  }

  // 2. Check API key from headers (X-Api-Key or Authorization: Bearer <key>)
  if (env.DB) {
    const aiKeyCheck = await verifyAiKeyAuth(request, env.DB, env, 'EVENT_SCHEDULER_FULL');
    if (aiKeyCheck.authorized && aiKeyCheck.keyRecord) {
      const scope = aiKeyCheck.keyRecord.scope;
      if (hasScope(scope, 'EVENT_SCHEDULER_FULL')) {
        return {
          authorized: true,
          keyRecord: aiKeyCheck.keyRecord,
        };
      }
      return {
        authorized: false,
        error: `API key '${aiKeyCheck.keyRecord.key_name}' does not have EVENT_SCHEDULER_FULL permission (current scope: ${scope || 'NONE'}).`,
      };
    }
    if (aiKeyCheck.error) {
      return { authorized: false, error: aiKeyCheck.error };
    }
  }

  return {
    authorized: false,
    error: 'Access denied. Requires X-Api-Key or Authorization: Bearer header with EVENT_SCHEDULER_FULL permission.',
  };
}

/**
 * Load scheduled events list from D1
 */
async function loadSchedules(db: D1Database): Promise<ScheduledEventRecord[]> {
  try {
    const raw = await getSettingD1<ScheduledEventRecord[]>(db, SCHEDULE_STORAGE_KEY, [], true);
    if (Array.isArray(raw)) {
      return raw;
    }
  } catch (err: any) {
    console.warn('[EventSchedulerApi] Load error:', err?.message);
  }
  return [];
}

/**
 * Save scheduled events list to D1
 */
async function persistSchedules(db: D1Database, schedules: ScheduledEventRecord[]): Promise<void> {
  await setSettingD1(db, SCHEDULE_STORAGE_KEY, schedules);
  invalidateSettingMemoryCache(SCHEDULE_STORAGE_KEY);
}

/**
 * GET /api/event-scheduler
 * Query scheduled events list or a single event with real-time countdown status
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

    const auth = await authorizeEventSchedulerRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const targetId = url.searchParams.get('id');
    const statusParam = (url.searchParams.get('status') || 'ALL').toUpperCase();
    const typeParam = (url.searchParams.get('type') || 'ALL').toUpperCase();
    const searchParam = (url.searchParams.get('search') || url.searchParams.get('q') || '').trim().toLowerCase();

    const allSchedules = await loadSchedules(env.DB);
    const nowMs = Date.now();

    // Attach real-time status and countdown
    const enriched = allSchedules.map((item) => {
      const status = calculateEventStatus(item, nowMs);
      const countdown = calculateCountdown(item, nowMs);
      return {
        ...item,
        status,
        countdown,
      };
    });

    // Filter by ID if provided
    if (targetId) {
      const found = enriched.find((s) => s.id === targetId);
      if (!found) {
        return new Response(
          JSON.stringify({ success: false, message: `Event not found with ID: ${targetId}` }),
          { status: 404, headers: CORS_HEADERS }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          event: found,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // Apply filters
    const filtered = enriched.filter((item) => {
      if (statusParam !== 'ALL' && item.status !== statusParam) return false;
      if (typeParam !== 'ALL' && item.type !== typeParam) return false;
      if (searchParam) {
        const matchTitle = item.title.toLowerCase().includes(searchParam);
        const matchGame = (item.game_name || '').toLowerCase().includes(searchParam);
        const matchTarget = (item.target_name || '').toLowerCase().includes(searchParam);
        if (!matchTitle && !matchGame && !matchTarget) return false;
      }
      return true;
    });

    // Aggregate statistics
    let liveCount = 0;
    let upcomingCount = 0;
    let endedCount = 0;

    enriched.forEach((item) => {
      if (item.status === 'LIVE') liveCount++;
      else if (item.status === 'UPCOMING') upcomingCount++;
      else if (item.status === 'ENDED') endedCount++;
    });

    return new Response(
      JSON.stringify({
        success: true,
        total: filtered.length,
        summary: {
          total_events: enriched.length,
          live: liveCount,
          upcoming: upcomingCount,
          ended: endedCount,
        },
        events: filtered,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: 'Internal server error: ' + (err?.message || 'Unknown error') }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/event-scheduler
 * Create or fully update a countdown event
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

    const auth = await authorizeEventSchedulerRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, message: 'Invalid JSON request body.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const title = String(body.title || '').trim();
    if (!title) {
      return new Response(
        JSON.stringify({ success: false, message: 'Event title must not be empty.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    const eventId = String(body.id || '').trim() || `ev_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;

    // Compute start_time and end_time
    let startTime = String(body.start_time || '').trim();
    let endTime = String(body.end_time || '').trim();

    if (!startTime) {
      // Default to starting in 1 hour if omitted
      startTime = new Date(Date.now() + 3600 * 1000).toISOString();
    }
    if (!endTime) {
      // Default to ending 24 hours after start
      const sMs = new Date(startTime).getTime();
      endTime = new Date((isNaN(sMs) ? Date.now() : sMs) + 24 * 3600 * 1000).toISOString();
    }

    const recordToSave: ScheduledEventRecord = {
      id: eventId,
      title,
      subtitle: body.subtitle ? String(body.subtitle).trim() : undefined,
      type: ['GIVEAWAY', 'FLASH_SALE_PRODUCT', 'GLOBAL_ANNOUNCEMENT'].includes(body.type)
        ? body.type
        : 'GIVEAWAY',
      target_id: body.target_id ? String(body.target_id).trim() : undefined,
      game_slug: body.game_slug ? String(body.game_slug).trim() : undefined,
      game_name: body.game_name ? String(body.game_name).trim() : undefined,
      target_name: body.target_name ? String(body.target_name).trim() : undefined,
      original_price: typeof body.original_price === 'number' ? body.original_price : undefined,
      sale_price: typeof body.sale_price === 'number' ? body.sale_price : undefined,
      discount_percent: typeof body.discount_percent === 'number' ? body.discount_percent : undefined,
      start_time: startTime,
      end_time: endTime,
      countdown_lead_hours: typeof body.countdown_lead_hours === 'number' ? body.countdown_lead_hours : 72,
      show_top_banner: body.show_top_banner !== false,
      show_in_giveaways: body.show_in_giveaways !== false,
      show_in_store: body.show_in_store !== false,
      show_in_game_detail: body.show_in_game_detail !== false,
      theme: ['fire', 'cyber', 'gold', 'emerald'].includes(body.theme) ? body.theme : 'fire',
      badge_label: body.badge_label ? String(body.badge_label).trim() : 'COMING SOON',
      cta_text: body.cta_text ? String(body.cta_text).trim() : 'Claim Now',
      cta_link: body.cta_link ? String(body.cta_link).trim() : '',
      is_active: body.is_active !== false,
      created_at: body.created_at || nowIso,
      updated_at: nowIso,
    };

    const currentList = await loadSchedules(env.DB);
    const existingIndex = currentList.findIndex((item) => item.id === eventId);

    if (existingIndex >= 0) {
      currentList[existingIndex] = {
        ...currentList[existingIndex],
        ...recordToSave,
        created_at: currentList[existingIndex].created_at || recordToSave.created_at,
      };
    } else {
      currentList.unshift(recordToSave);
    }

    await persistSchedules(env.DB, currentList);

    const nowMs = Date.now();
    const finalEvent = {
      ...recordToSave,
      status: calculateEventStatus(recordToSave, nowMs),
      countdown: calculateCountdown(recordToSave, nowMs),
    };

    return new Response(
      JSON.stringify({
        success: true,
        message: existingIndex >= 0 ? 'Countdown event updated successfully.' : 'Countdown event created successfully.',
        event: finalEvent,
        actor: auth.keyRecord?.key_name || 'Admin',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: 'Error saving event: ' + (err?.message || 'Unknown error') }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/event-scheduler
 * Quick actions: TOGGLE_ACTIVE, EXTEND_TIME, TRIGGER_LIVE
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

    const auth = await authorizeEventSchedulerRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, message: 'Invalid JSON request body.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const targetId = String(body.id || '').trim();
    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing event id field for action.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const currentList = await loadSchedules(env.DB);
    const existingIndex = currentList.findIndex((item) => item.id === targetId);

    if (existingIndex < 0) {
      return new Response(
        JSON.stringify({ success: false, message: `Event not found with ID: ${targetId}` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const action = String(body.action || '').toUpperCase().trim();
    const event = { ...currentList[existingIndex] };
    const nowIso = new Date().toISOString();
    let actionDesc = '';

    switch (action) {
      case 'TOGGLE_ACTIVE': {
        event.is_active = typeof body.is_active === 'boolean' ? body.is_active : !event.is_active;
        event.updated_at = nowIso;
        actionDesc = event.is_active ? 'Event activated' : 'Event paused';
        break;
      }

      case 'EXTEND_TIME': {
        const addMinutes = Number(body.extend_minutes || body.additional_minutes || 60);
        const currentEndMs = new Date(event.end_time).getTime();
        const baseMs = isNaN(currentEndMs) || currentEndMs < Date.now() ? Date.now() : currentEndMs;
        event.end_time = new Date(baseMs + addMinutes * 60 * 1000).toISOString();
        event.is_active = true;
        event.updated_at = nowIso;
        actionDesc = `Extended event by ${addMinutes} minutes (Ends at: ${event.end_time})`;
        break;
      }

      case 'TRIGGER_LIVE': {
        const durationMinutes = Number(body.duration_minutes || 120);
        event.start_time = nowIso;
        event.end_time = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
        event.is_active = true;
        event.updated_at = nowIso;
        actionDesc = `Triggered event LIVE immediately (Duration: ${durationMinutes} minutes)`;
        break;
      }

      default:
        return new Response(
          JSON.stringify({
            success: false,
            message: `Invalid action: "${action}". Supported actions: TOGGLE_ACTIVE, EXTEND_TIME, TRIGGER_LIVE.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
    }

    currentList[existingIndex] = event;
    await persistSchedules(env.DB, currentList);

    const nowMs = Date.now();
    const finalEvent = {
      ...event,
      status: calculateEventStatus(event, nowMs),
      countdown: calculateCountdown(event, nowMs),
    };

    return new Response(
      JSON.stringify({
        success: true,
        message: actionDesc,
        event: finalEvent,
        actor: auth.keyRecord?.key_name || 'Admin',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: 'Error processing action: ' + (err?.message || 'Unknown error') }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/event-scheduler
 * Permanently delete a countdown event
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

    const auth = await authorizeEventSchedulerRequest(request, env);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    let targetId = url.searchParams.get('id');

    if (!targetId) {
      const body = await request.json().catch(() => null);
      if (body?.id) {
        targetId = String(body.id).trim();
      }
    }

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing id parameter for event to delete.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const currentList = await loadSchedules(env.DB);
    const existing = currentList.find((item) => item.id === targetId);

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: `Event not found with ID: ${targetId}` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const updatedList = currentList.filter((item) => item.id !== targetId);
    await persistSchedules(env.DB, updatedList);

    return new Response(
      JSON.stringify({
        success: true,
        message: `Permanently deleted event "${existing.title}" successfully.`,
        deleted_id: targetId,
        actor: auth.keyRecord?.key_name || 'Admin',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: 'Error deleting event: ' + (err?.message || 'Unknown error') }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
