export interface TurnstileEnv {
  TURNSTILE_SECRET_KEY?: string;
  CF_TURNSTILE_SECRET?: string;
  TURNSTILE_ENABLED?: string;
  REGISTER_TURNSTILE_ENABLED?: string;
  ADMIN_TURNSTILE_ENABLED?: string;
  GUEST_TURNSTILE_ENABLED?: string;
  ENVIRONMENT?: string;
}

export function isTurnstileCheckEnabled(env: TurnstileEnv): boolean {
  if (env.ENVIRONMENT === 'development' && !(env.TURNSTILE_SECRET_KEY || env.CF_TURNSTILE_SECRET)) {
    return false;
  }
  const flag = String(env.REGISTER_TURNSTILE_ENABLED ?? env.TURNSTILE_ENABLED ?? '').trim().toLowerCase();
  return flag === 'true' || flag === '1' || flag === 'on';
}

export function isAdminTurnstileEnabled(env: TurnstileEnv): boolean {
  const flag = String(env.ADMIN_TURNSTILE_ENABLED ?? '').trim().toLowerCase();
  return flag === 'true' || flag === '1' || flag === 'on';
}

export function isGuestLoginTurnstileEnabled(env: TurnstileEnv): boolean {
  const flag = String(env.GUEST_TURNSTILE_ENABLED ?? '').trim().toLowerCase();
  return flag === 'true' || flag === '1' || flag === 'on';
}

export async function verifyTurnstileRequest(
  env: TurnstileEnv,
  turnstileToken: unknown,
  clientIp: string,
  corsHeaders: Record<string, string>
): Promise<{ ok: true } | { ok: false; response: Response }> {
  const turnstileSecret = env.TURNSTILE_SECRET_KEY || env.CF_TURNSTILE_SECRET;
  if (!turnstileSecret) {
    if (env.ENVIRONMENT === 'development') {
      console.warn('[Turnstile] Dev mode bypass (ENVIRONMENT === development)');
      return { ok: true };
    }
    return {
      ok: false,
      response: new Response(
        JSON.stringify({
          success: false,
          message: 'Anti-bot security verification is not configured on the server. Please contact an administrator.',
        }),
        { status: 503, headers: corsHeaders }
      ),
    };
  }

  const cleanToken = typeof turnstileToken === 'string' ? turnstileToken.trim() : '';
  if (!cleanToken) {
    return {
      ok: false,
      response: new Response(
        JSON.stringify({ success: false, message: 'Cloudflare Turnstile anti-bot verification token is required.' }),
        { status: 400, headers: corsHeaders }
      ),
    };
  }

  try {
    const formData = new FormData();
    formData.append('secret', turnstileSecret);
    formData.append('response', cleanToken);
    formData.append('remoteip', clientIp);

    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
    });
    const outcome: any = await verifyRes.json();
    if (!outcome.success) {
      return {
        ok: false,
        response: new Response(
          JSON.stringify({ success: false, message: 'Anti-bot security verification failed or expired.' }),
          { status: 400, headers: corsHeaders }
        ),
      };
    }
    return { ok: true };
  } catch (err: any) {
    console.error('Turnstile verification network error:', err);
    return {
      ok: false,
      response: new Response(
        JSON.stringify({
          success: false,
          message: 'Security verification service is temporarily unavailable. Please try again later.',
        }),
        { status: 503, headers: corsHeaders }
      ),
    };
  }
}
