import { ensureNotificationTablesD1 } from './_emailHelper';
import { verifyAdminAuth, verifyMemberAuth } from '../../services/mission_service';

interface Env {
  DB?: any;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  [k: string]: any;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Subscribe or update email notification preferences
 */
export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  try {
    // Require authenticated member session or admin key so unauthenticated callers cannot overwrite another user's preferences or leak user_id
    const memberAuth = await verifyMemberAuth(request, env as any);
    const adminAuth = memberAuth.authorized
      ? { authorized: false }
      : await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
    if (!memberAuth.authorized && !adminAuth.authorized) {
      return new Response(
        JSON.stringify({ success: false, code: 'UNAUTHORIZED', message: 'Please sign in to subscribe or update email notification settings.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const requestedEmail = String(body.email || '').trim().toLowerCase();
    const callerEmail = String(memberAuth.member?.email || '').trim().toLowerCase();
    const email = requestedEmail || callerEmail;

    // Basic email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      return new Response(
        JSON.stringify({ success: false, message: 'Invalid email address.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Non-admin callers may only manage their own verified member email
    if (!adminAuth.authorized && callerEmail && email !== callerEmail) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN', message: 'You can only update notification preferences for your own account email.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const userId = adminAuth.authorized
      ? (body.userId ? String(body.userId).trim() : null)
      : (memberAuth.member?.id ? String(memberAuth.member.id).trim() : null);
    const notifyFollowedCodes = body.notifyFollowedCodes !== false ? 1 : 0;
    const notifyGiveaways = body.notifyGiveaways !== false ? 1 : 0;
    const notifySales = body.notifySales !== false ? 1 : 0;
    
    let subscribedGames: string[] = [];
    if (Array.isArray(body.subscribedGames)) {
      subscribedGames = Array.from(
        new Set(body.subscribedGames.map((item: unknown) => String(item).trim()).filter(Boolean))
      );
    }

    const nowIso = new Date().toISOString();

    if (env.DB) {
      await ensureNotificationTablesD1(env.DB);

      // Check if email already exists
      const existing: any = await env.DB.prepare(
        'SELECT * FROM email_subscribers WHERE email = ? LIMIT 1'
      ).bind(email).first().catch(() => null);

      if (existing) {
        if (!adminAuth.authorized && existing.user_id && userId && String(existing.user_id) !== userId) {
          return new Response(
            JSON.stringify({ success: false, code: 'FORBIDDEN', message: 'This email address already belongs to another account.' }),
            { status: 403, headers: CORS_HEADERS }
          );
        }
        // Update existing subscription
        let mergedGames = subscribedGames;
        if (body.mergeGames === true) {
          try {
            const oldGames = JSON.parse(existing.subscribed_games || '[]');
            if (Array.isArray(oldGames)) {
              mergedGames = Array.from(new Set([...oldGames, ...subscribedGames]));
            }
          } catch {}
        }

        await env.DB.prepare(`
          UPDATE email_subscribers 
          SET user_id = COALESCE(?, user_id),
              notify_followed_codes = ?,
              notify_giveaways = ?,
              notify_sales = ?,
              subscribed_games = ?,
              is_active = 1,
              updated_at = ?
          WHERE id = ?
        `).bind(
          userId,
          notifyFollowedCodes,
          notifyGiveaways,
          notifySales,
          JSON.stringify(mergedGames),
          nowIso,
          existing.id
        ).run();

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Email notification settings updated successfully!',
            subscriber: {
              id: existing.id,
              email,
              userId: adminAuth.authorized ? (userId || existing.user_id) : userId,
              notifyFollowedCodes: Boolean(notifyFollowedCodes),
              notifyGiveaways: Boolean(notifyGiveaways),
              notifySales: Boolean(notifySales),
              subscribedGames: mergedGames,
              isActive: true,
            },
          }),
          { headers: CORS_HEADERS }
        );
      } else {
        // Create new subscriber using fail-closed WebCrypto
        if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
          return new Response(
            JSON.stringify({ success: false, error: 'WebCrypto is unavailable to generate a secure token. Fail-closed.' }),
            { status: 500, headers: CORS_HEADERS }
          );
        }
        const tokenBytes = new Uint8Array(16);
        crypto.getRandomValues(tokenBytes);
        const subBytes = new Uint8Array(4);
        crypto.getRandomValues(subBytes);
        const subId = `sub_${Date.now()}_${Array.from(subBytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
        const unsubToken = `unsub_${Date.now()}_${Array.from(tokenBytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;

        await env.DB.prepare(`
          INSERT INTO email_subscribers 
          (id, email, user_id, notify_followed_codes, notify_giveaways, notify_sales, subscribed_games, unsubscribe_token, is_active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).bind(
          subId,
          email,
          userId,
          notifyFollowedCodes,
          notifyGiveaways,
          notifySales,
          JSON.stringify(subscribedGames),
          unsubToken,
          nowIso,
          nowIso
        ).run();

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Subscribed to email notifications successfully!',
            subscriber: {
              id: subId,
              email,
              userId,
              notifyFollowedCodes: Boolean(notifyFollowedCodes),
              notifyGiveaways: Boolean(notifyGiveaways),
              notifySales: Boolean(notifySales),
              subscribedGames,
              isActive: true,
            },
          }),
          { headers: CORS_HEADERS }
        );
      }
    }

    return new Response(
      JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Error processing email subscription' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * Fetch subscription status for email / userId
 */
export const onRequestGet = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const memberAuth = await verifyMemberAuth(request, env as any);
  const adminAuth = memberAuth.authorized ? null : await verifyAdminAuth(request, env as any);
  if (!memberAuth.authorized && !adminAuth?.authorized) {
    return new Response(
      JSON.stringify({ success: false, code: 'UNAUTHORIZED', message: 'Please sign in to view notification subscription status.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  const url = new URL(request.url);
  let email = (url.searchParams.get('email') || '').trim().toLowerCase();
  let userId = (url.searchParams.get('userId') || '').trim();

  if (memberAuth.authorized && memberAuth.member) {
    const ownEmail = String(memberAuth.member.email || '').trim().toLowerCase();
    const ownId = String(memberAuth.member.id || '').trim();
    if (email && ownEmail && email !== ownEmail) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN', message: 'Not permitted to query another email\'s subscription.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    if (userId && ownId && userId !== ownId) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN', message: 'Not permitted to query another account\'s subscription.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    if (!email && !userId) {
      email = ownEmail;
      userId = ownId;
    }
  }

  if (!email && !userId) {
    return new Response(
      JSON.stringify({ success: false, message: 'Missing email or userId.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (env.DB) {
    await ensureNotificationTablesD1(env.DB);
    let record: any = null;
    if (email) {
      record = await env.DB.prepare('SELECT * FROM email_subscribers WHERE email = ? LIMIT 1').bind(email).first().catch(() => null);
    } else if (userId) {
      record = await env.DB.prepare('SELECT * FROM email_subscribers WHERE user_id = ? LIMIT 1').bind(userId).first().catch(() => null);
    }

    if (record) {
      let games = [];
      try { games = JSON.parse(record.subscribed_games || '[]'); } catch {}

      return new Response(
        JSON.stringify({
          success: true,
          subscriber: {
            id: record.id,
            email: record.email,
            userId: record.user_id,
            notifyFollowedCodes: Boolean(record.notify_followed_codes),
            notifyGiveaways: Boolean(record.notify_giveaways),
            notifySales: Boolean(record.notify_sales),
            subscribedGames: games,
            isActive: Boolean(record.is_active),
          },
        }),
        { headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: true, subscriber: null }),
      { headers: CORS_HEADERS }
    );
  }

  return new Response(
    JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
    { status: 500, headers: CORS_HEADERS }
  );
};
