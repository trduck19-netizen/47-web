import {
  isTurnstileCheckEnabled,
  isAdminTurnstileEnabled,
  isGuestLoginTurnstileEnabled,
  TurnstileEnv,
} from '../../services/turnstile_service';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<TurnstileEnv & Record<string, any>> = async (context) => {
  const url = new URL(context.request.url);
  const scope = url.searchParams.get('scope');
  const clientEnabled = isTurnstileCheckEnabled(context.env);
  const adminEnabled = isAdminTurnstileEnabled(context.env);
  const guestLoginEnabled = isGuestLoginTurnstileEnabled(context.env);
  const enabled =
    scope === 'admin'
      ? adminEnabled
      : scope === 'guest_login'
        ? guestLoginEnabled
        : clientEnabled;
  const siteKey = String(
    (context.env as any)?.TURNSTILE_SITE_KEY || (context.env as any)?.VITE_TURNSTILE_SITE_KEY || ''
  ).trim();
  const secretConfigured = Boolean(
    String((context.env as any)?.TURNSTILE_SECRET_KEY || (context.env as any)?.CF_TURNSTILE_SECRET || '').trim()
  );
  // T13.2: surface explicit misconfiguration when a Turnstile toggle is ON without its keys.
  const misconfigured = Boolean(enabled && (!secretConfigured || !siteKey));
  const googleClientId = String(
    (context.env as any)?.GOOGLE_CLIENT_ID || (context.env as any)?.VITE_GOOGLE_CLIENT_ID || ''
  ).trim();
  return new Response(
    JSON.stringify({
      success: true,
      enabled,
      registerEnabled: clientEnabled,
      adminEnabled,
      guestLoginEnabled,
      siteKey,
      secretConfigured,
      misconfigured,
      googleClientId,
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};
