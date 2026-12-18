import { verifyAdminAuth } from '../../services/mission_service';
import { getBrandIdentity } from '../../services/brand_service';
import { resolveEmailProviderConfig } from '../../services/email_service';
import {
  DEFAULT_EMAIL_CONFIG,
  EmailProviderConfig,
  dispatchEmail,
  buildCyberpunkEmailHtml,
  ensureNotificationTablesD1,
} from './_emailHelper';
import { secureRandomFloat } from '../../services/secure_random';

interface Env {
  DB?: any;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

async function isAuthorizedAdmin(request: Request, env: Env): Promise<{ authorized: boolean; adminId?: string }> {
  const auth = await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
  if (auth.authorized) {
    return { authorized: true, adminId: auth.adminId || auth.adminName || 'admin' };
  }
  return { authorized: false };
}

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Send notification emails (Test / Broadcast / Automated Event)
 */
export const onRequestPost = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const auth = await isAuthorizedAdmin(request, env);
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ success: false, message: 'Administrator permission required.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  try {
    const body: any = await request.json().catch(() => ({}));
    const type: 'CODE_DROP' | 'GIVEAWAY' | 'FLASH_SALE' | 'BROADCAST' | 'TEST' = body.type || 'BROADCAST';
    const targetGroup: 'ALL' | 'GIVEAWAY' | 'SALE' | 'GAME' = body.targetGroup || 'ALL';
    const gameSlug = String(body.gameSlug || '').trim();
    const gameName = String(body.gameName || '').trim();
    const testEmail = String(body.testEmail || '').trim().toLowerCase();

    const brand = await getBrandIdentity(env.DB);
    const title = String(body.title || `Notification from ${brand.brandName}`).trim();
    const subject = String(body.subject || title).trim();
    const description = String(body.description || body.message || 'There is a new update on the platform.').trim();
    const ctaText = body.ctaText ? String(body.ctaText).trim() : undefined;
    const ctaUrl = body.ctaUrl ? String(body.ctaUrl).trim() : undefined;
    const codes = Array.isArray(body.codes) ? body.codes : undefined;

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureNotificationTablesD1(env.DB);

    // Rate-limit broadcast: 1 broadcast per 60 seconds
    if (type === 'BROADCAST') {
      const recentBroadcast = await env.DB.prepare(
        "SELECT created_at FROM email_notification_logs WHERE type = 'BROADCAST' AND created_at >= datetime('now', '-60 seconds') LIMIT 1"
      ).first().catch(() => null);
      if (recentBroadcast) {
        return new Response(
          JSON.stringify({ success: false, message: 'A broadcast email campaign was just sent. Please wait 60 seconds before sending another.' }),
          { status: 429, headers: CORS_HEADERS }
        );
      }
    }

    // 1. Load SSOT email provider configuration (Cloudflare Secrets + D1 wcg_email_provider_config_v1)
    const resolvedEmail = await resolveEmailProviderConfig(env.DB, env as any);
    const config: EmailProviderConfig = {
      ...DEFAULT_EMAIL_CONFIG,
      provider: resolvedEmail.provider,
      apiKey: resolvedEmail.apiKey,
      senderEmail: resolvedEmail.fromEmail,
      senderName: resolvedEmail.fromName || DEFAULT_EMAIL_CONFIG.senderName,
      isEnabled: resolvedEmail.isEnabled,
    };

    if (!config.apiKey || !config.apiKey.trim()) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Email provider API key (Resend / Brevo) is not configured. Please add a key in Settings.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Filter recipient list
    interface Recipient {
      email: string;
      token: string;
    }
    const recipients: Recipient[] = [];

    if (type === 'TEST') {
      if (!testEmail) {
        return new Response(
          JSON.stringify({ success: false, message: 'Missing test recipient email.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      recipients.push({ email: testEmail, token: 'test_token' });
    } else {
      let query = 'SELECT email, unsubscribe_token, notify_followed_codes, notify_giveaways, notify_sales, subscribed_games FROM email_subscribers WHERE is_active = 1';
      const rows: any = await env.DB.prepare(query).all().catch(() => ({ results: [] }));
      const allSubs = rows?.results || [];

      for (const s of allSubs) {
        let match = false;
        if (targetGroup === 'ALL') {
          match = true;
        } else if (targetGroup === 'GIVEAWAY' || type === 'GIVEAWAY') {
          if (s.notify_giveaways === 1) match = true;
        } else if (targetGroup === 'SALE' || type === 'FLASH_SALE') {
          if (s.notify_sales === 1) match = true;
        } else if (targetGroup === 'GAME' || type === 'CODE_DROP') {
          if (s.notify_followed_codes === 1 && gameSlug) {
            try {
              const games = JSON.parse(s.subscribed_games || '[]');
              if (Array.isArray(games) && games.includes(gameSlug)) {
                match = true;
              }
            } catch {}
          }
        }

        if (match && s.email) {
          recipients.push({ email: s.email, token: s.unsubscribe_token || 'unsub' });
        }
      }
    }

    if (recipients.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'No subscribers found matching the selected audience.',
          recipientCount: 0,
          successCount: 0,
        }),
        { headers: CORS_HEADERS }
      );
    }

    // 3. Dispatch emails
    let successCount = 0;
    let failedCount = 0;
    let lastError = '';

    for (const r of recipients) {
      const unsubUrl = `https://universal-mall-shop.pages.dev/api/notifications/unsubscribe?token=${encodeURIComponent(r.token)}`;
      const html = buildCyberpunkEmailHtml({
        type,
        title,
        description,
        gameName,
        codes,
        ctaText,
        ctaUrl,
        unsubscribeUrl: unsubUrl,
        brandName: brand.brandName,
      });

      const res = await dispatchEmail(config, {
        to: r.email,
        subject,
        html,
      });

      if (res.success) {
        successCount++;
      } else {
        failedCount++;
        lastError = res.error || 'Send failed';
      }
    }

    // 4. Record send history log
    const logId = `log_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 8)}`;
    await env.DB.prepare(`
      INSERT INTO email_notification_logs 
      (id, type, title, subject, recipient_count, success_count, status, sent_by, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      logId,
      type,
      title,
      subject,
      recipients.length,
      successCount,
      successCount > 0 ? 'SENT' : 'FAILED',
      auth.adminId || 'ADMIN',
      lastError || null,
      new Date().toISOString()
    ).run().catch(() => {});

    return new Response(
      JSON.stringify({
        success: successCount > 0,
        message: successCount > 0
          ? `Successfully sent ${successCount}/${recipients.length} email(s)!`
          : `Send failed: ${lastError}`,
        recipientCount: recipients.length,
        successCount,
        failedCount,
        error: lastError || undefined,
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Error sending email' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
