import { ensureNotificationTablesD1 } from './_emailHelper';
import { getBrandIdentity } from '../../services/brand_service';
import { UNSUBSCRIBE_HTML_CSP } from '../../services/html_security_headers';
import { verifyMemberAuth } from '../../services/mission_service';

interface Env {
  DB?: any;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Handle email unsubscribe requests (requires valid unsubscribe_token for both GET & POST)
 */
export const onRequestGet = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const token = (url.searchParams.get('token') || '').trim();

  let unsubscribed = false;
  let targetEmail = '';

  if (env.DB && token) {
    await ensureNotificationTablesD1(env.DB);
    try {
      const found: any = await env.DB
        .prepare('SELECT email FROM email_subscribers WHERE unsubscribe_token = ? LIMIT 1')
        .bind(token)
        .first()
        .catch(() => null);
      if (found && found.email) {
        targetEmail = String(found.email);
        await env.DB
          .prepare('UPDATE email_subscribers SET is_active = 0, updated_at = ? WHERE unsubscribe_token = ?')
          .bind(new Date().toISOString(), token)
          .run();
        unsubscribed = true;
      }
    } catch (err) {
      console.warn('[Unsubscribe Error]', err);
    }
  }

  const brand = await getBrandIdentity(env.DB);
  const safeBrandName = escapeHtml(brand.brandName);
  const safeTargetEmail = escapeHtml(targetEmail);
  // Return escaped visual HTML status page protected against Reflected XSS with script-blocking CSP
  const html = `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Unsubscribe - ${safeBrandName}</title>
  <style>
    body {
      margin: 0; padding: 0;
      background: #030712; color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      display: flex; align-items: center; justify-content: center; min-height: 100vh;
    }
    .card {
      max-width: 460px; margin: 20px; padding: 36px 28px;
      background: #0f172a; border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 20px; text-align: center; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
    }
    .icon {
      width: 64px; height: 64px; border-radius: 50%;
      background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3);
      display: inline-flex; align-items: center; justify-content: center;
      font-size: 28px; margin-bottom: 20px;
    }
    h1 { font-size: 22px; font-weight: 800; margin: 0 0 12px; color: #f8fafc; }
    p { font-size: 14px; color: #94a3b8; line-height: 1.6; margin: 0 0 24px; }
    .email-box {
      font-family: monospace; background: rgba(0,0,0,0.4);
      padding: 6px 12px; border-radius: 6px; color: #38bdf8; display: inline-block; margin-bottom: 20px;
    }
    .btn {
      display: inline-block; padding: 12px 28px; border-radius: 12px;
      background: linear-gradient(135deg, #0284c7 0%, #2563eb 100%);
      color: #fff; text-decoration: none; font-weight: bold; font-size: 14px;
      box-shadow: 0 4px 15px rgba(37, 99, 235, 0.4);
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✓</div>
    <h1>${unsubscribed ? 'Unsubscribed Successfully' : 'Subscription Not Found'}</h1>
    ${safeTargetEmail ? `<div class="email-box">${safeTargetEmail}</div>` : ''}
    <p>
      ${unsubscribed
        ? `You will no longer receive automated event and promotion emails from ${safeBrandName}. You can re-subscribe anytime on the website.`
        : 'The link is invalid, missing the unsubscribe verification token, or you have already unsubscribed.'}
    </p>
    <a href="https://universal-mall-shop.pages.dev" class="btn">Back to ${safeBrandName} Home</a>
  </div>
</body>
</html>
  `;

  return new Response(html, {
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': UNSUBSCRIBE_HTML_CSP,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  });
};

export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;
  try {
    const body: any = await request.json().catch(() => ({}));
    const token = String(body.token || '').trim();
    const rawEmail = String(body.email || '').trim().toLowerCase();

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    await ensureNotificationTablesD1(env.DB);

    if (token) {
      const found: any = await env.DB
        .prepare('SELECT id FROM email_subscribers WHERE unsubscribe_token = ? LIMIT 1')
        .bind(token)
        .first()
        .catch(() => null);
      if (!found) {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_UNSUBSCRIBE_TOKEN', message: 'Invalid unsubscribe verification token.' }),
          { status: 404, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
        );
      }

      await env.DB
        .prepare('UPDATE email_subscribers SET is_active = 0, updated_at = ? WHERE unsubscribe_token = ?')
        .bind(new Date().toISOString(), token)
        .run();

      return new Response(
        JSON.stringify({ success: true, message: 'Unsubscribed from email notifications successfully.' }),
        { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    // Safe fallback for signed-in users clicking "Unsubscribe" directly inside the account UI
    const auth = await verifyMemberAuth(request, env as any).catch(() => ({ authorized: false, member: null as any }));
    const authedEmail = auth.authorized && auth.member?.email ? String(auth.member.email).trim().toLowerCase() : '';
    if (authedEmail && (!rawEmail || rawEmail === authedEmail)) {
      await env.DB
        .prepare('UPDATE email_subscribers SET is_active = 0, updated_at = ? WHERE LOWER(email) = ?')
        .bind(new Date().toISOString(), authedEmail)
        .run();

      return new Response(
        JSON.stringify({ success: true, message: 'Unsubscribed from email notifications successfully.' }),
        { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, code: 'UNSUBSCRIBE_TOKEN_REQUIRED', message: 'Missing unsubscribe verification token (unsubscribe_token).' }),
      { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Error processing unsubscribe request' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }
};
