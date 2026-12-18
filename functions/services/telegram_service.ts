/**
 * Telegram Service for Pine Universal Mall
 * Centralized service for Telegram Bot API communication, D1 schema maintenance,
 * deduplication, message chunking, and strict HTML formatting.
 */

export interface TelegramConfig {
  botToken?: string;
  groupId?: string;
  botUsername?: string;
  groupLink?: string;
  webhookSecret?: string;
  adminChatId?: string;
  notifyKey?: string;
}

export interface NotifyCodeItem {
  code: string;
  rewards?: string;
  expiry?: string;
}

export interface NotifyPayload {
  kind: 'new_code' | 'event' | 'news' | 'digest';
  game_slug: string;
  game_name: string;
  title?: string;
  codes?: NotifyCodeItem[];
  expiry?: string | null;
  how_to?: string | null;
  game_url?: string;
  source_name?: string;
  source_url?: string;
  thread_id?: number | null;
  target_chat_ids?: string[]; // For direct message (DM) alerts
}

let schemaChecked = false;

/**
 * Initialize D1 tables for Telegram integration per specification:
 * 1. telegram_subscriptions
 * 2. telegram_posted_log
 * 3. telegram_link_tokens
 */
export async function ensureTelegramSchema(db: D1Database): Promise<void> {
  if (schemaChecked) return;
  try {
    // 1. telegram_subscriptions
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS telegram_subscriptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        chat_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        notify_types TEXT NOT NULL DEFAULT 'new_code,expiring,event',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_tg_sub_chat_slug ON telegram_subscriptions(chat_id, game_slug);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_sub_slug ON telegram_subscriptions(game_slug);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_sub_user ON telegram_subscriptions(user_id);').run().catch(() => {});

    // 2. telegram_posted_log
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS telegram_posted_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        ref_key TEXT NOT NULL,
        target TEXT NOT NULL,
        thread_id INTEGER,
        content_snippet TEXT,
        posted_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_posted_ref_key ON telegram_posted_log(ref_key);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_posted_posted_at ON telegram_posted_log(posted_at);').run().catch(() => {});

    // 3. telegram_link_tokens
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS telegram_link_tokens (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        expires_at TEXT NOT NULL,
        used_at TEXT
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_tokens_user ON telegram_link_tokens(user_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_tokens_expires ON telegram_link_tokens(expires_at);').run().catch(() => {});

    // 4. telegram_messages (Stores all incoming webhook messages from groups & users)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS telegram_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL,
        chat_id TEXT NOT NULL,
        user_id TEXT,
        username TEXT,
        first_name TEXT,
        last_name TEXT,
        text TEXT,
        reply_to_message_id INTEGER,
        message_thread_id INTEGER,
        raw_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_msg_created_at ON telegram_messages(created_at);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_msg_chat_user ON telegram_messages(chat_id, user_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_msg_msg_id ON telegram_messages(chat_id, message_id);').run().catch(() => {});

    // 5. telegram_admin_log (Stores group moderation actions by admins and AI agents)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS telegram_admin_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT,
        caller_identity TEXT,
        payload_summary TEXT,
        success INTEGER NOT NULL DEFAULT 1,
        result_json TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_admin_log_created_at ON telegram_admin_log(created_at);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_admin_log_action ON telegram_admin_log(action);').run().catch(() => {});

    // 6. telegram_pending_dm (Queue for DM alerts outside 09:00 - 22:00 quiet hours)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS telegram_pending_dm (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT,
        chat_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        code TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_pending_chat ON telegram_pending_dm(chat_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_tg_pending_created ON telegram_pending_dm(created_at);').run().catch(() => {});

    // Add Telegram link columns to members table if missing
    try {
      const colsQuery: any = await db.prepare("PRAGMA table_info('members');").all();
      const cols = new Set((colsQuery.results || []).map((r: any) => r.name));
      if (!cols.has('telegram_chat_id')) {
        await db.prepare('ALTER TABLE members ADD COLUMN telegram_chat_id TEXT;').run().catch(() => {});
      }
      if (!cols.has('telegram_username')) {
        await db.prepare('ALTER TABLE members ADD COLUMN telegram_username TEXT;').run().catch(() => {});
      }
      if (!cols.has('telegram_linked_at')) {
        await db.prepare('ALTER TABLE members ADD COLUMN telegram_linked_at TEXT;').run().catch(() => {});
      }
    } catch {}

    schemaChecked = true;
  } catch (err) {
    console.warn('[ensureTelegramSchema error]', err);
  }
}

/**
 * Escape sensitive HTML characters in plain text
 */
export function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Normalize code list: supports both string arrays ['CODE1'] and object arrays [{ code: 'CODE1' }]
 */
export function normalizeCodes(codes: any[] | undefined): NotifyCodeItem[] {
  if (!Array.isArray(codes)) return [];
  return codes
    .map((c) => {
      if (typeof c === 'string') return { code: c.trim() };
      if (c && typeof c === 'object') {
        const codeStr = String(c.code || '').trim();
        const rewards = c.rewards ? String(c.rewards).trim() : undefined;
        const expiry = c.expiry ? String(c.expiry).trim() : undefined;
        return { code: codeStr, rewards, ...(expiry ? { expiry } : {}) };
      }
      return { code: '' };
    })
    .filter((c) => c.code.length > 0);
}

/**
 * Format Telegram group post per Section 4 standard
 */
export function formatTelegramPost(payload: NotifyPayload): string {
  const { kind, game_name, title, codes, expiry, how_to, game_url, source_name, source_url } = payload;
  const escapedGame = escapeHtml(game_name || 'Game');
  const safeGameUrl = game_url || `https://universal-mall-shop.pages.dev/${payload.game_slug ? `code/${payload.game_slug}` : ''}`;
  const normCodes = normalizeCodes(codes);

  if (kind === 'event') {
    // Event post template:
    // 📅 <Title> — <Event Name>
    // <1–2 concise participation lines>
    // ⏰ Schedule: <time, if present>
    // 🔗 View details for <Title>: <url>
    // 📌 Source: <source name + link>
    const eventTitle = escapeHtml(title || 'New Event');
    const lines: string[] = [`📅 <b>${escapedGame} — ${eventTitle}</b>`];
    if (how_to && how_to.trim()) {
      lines.push(escapeHtml(how_to.trim()));
    }
    if (expiry && expiry.trim()) {
      lines.push(`⏰ Schedule: ${escapeHtml(expiry.trim())}`);
    }
    lines.push(`🔗 View ${escapedGame}: <a href="${safeGameUrl}">${safeGameUrl}</a>`);
    if (source_name && source_name.trim()) {
      const srcName = escapeHtml(source_name.trim());
      if (source_url && source_url.trim()) {
        lines.push(`📌 Source: <a href="${source_url.trim()}">${srcName}</a>`);
      } else {
        lines.push(`📌 Source: ${srcName}`);
      }
    }
    return lines.join('\n');
  }

  if (kind === 'digest') {
    // Digest template:
    // • <Title> — <CODE> (expires <date>): <url>
    const codeList = normCodes.map((c) => `<code>${escapeHtml(c.code)}</code>`).join(', ');
    const expiryStr = expiry ? ` (exp. ${escapeHtml(expiry)})` : '';
    return `• <b>${escapedGame}</b> — ${codeList || 'New Code Available'}${expiryStr}: <a href="${safeGameUrl}">${safeGameUrl}</a>`;
  }

  // Default: New Code Group Post
  // 🎮 <Title> — <Event Name>
  // <code><CODE 1></code> — <short reward>
  // <code><CODE 2></code> — <short reward>
  // ⏰ Expires: <date, if present>
  // 👉 <1-line instructions, if present>
  // 🔗 View all codes for <Title>: <url>
  // 📌 Source: <source name>
  const subTitle = title && title.trim() ? ` — ${escapeHtml(title.trim())}` : '';
  const lines: string[] = [`🎮 <b>${escapedGame}${subTitle}</b>`];

  if (normCodes.length > 0) {
    for (const c of normCodes) {
      if (!c.code) continue;
      const codeHtml = `<code>${escapeHtml(c.code)}</code>`;
      const rewardHtml = c.rewards && c.rewards.trim() ? ` — ${escapeHtml(c.rewards.trim())}` : '';
      lines.push(`${codeHtml}${rewardHtml}`);
    }
  }

  if (expiry && expiry.trim()) {
    lines.push(`⏰ Expires: ${escapeHtml(expiry.trim())}`);
  }
  if (how_to && how_to.trim()) {
    lines.push(`👉 ${escapeHtml(how_to.trim())}`);
  }
  lines.push(`🔗 View all ${escapedGame}: <a href="${safeGameUrl}">${safeGameUrl}</a>`);
  if (source_name && source_name.trim()) {
    lines.push(`📌 Source: ${escapeHtml(source_name.trim())}`);
  }

  return lines.join('\n');
}

/**
 * Format private DM alert for followers (concise compared to group posts)
 */
export function formatTelegramDm(payload: NotifyPayload, brandName?: string): string {
  const { game_name, title, codes, expiry, game_url } = payload;
  const escapedGame = escapeHtml(game_name || 'Game');
  const escapedBrand = escapeHtml(brandName || 'Pine Universal Mall');
  const safeGameUrl = game_url || `https://universal-mall-shop.pages.dev/${payload.game_slug ? `code/${payload.game_slug}` : ''}`;
  const normCodes = normalizeCodes(codes);

  const lines: string[] = [`🔔 <b>Alert from ${escapedBrand}</b>`, `🎮 <b>${escapedGame}</b>`];
  if (title && title.trim()) {
    lines.push(`⚡ ${escapeHtml(title.trim())}`);
  }
  if (normCodes.length > 0) {
    for (const c of normCodes) {
      if (c.code) {
        lines.push(`New code: <code>${escapeHtml(c.code)}</code>`);
      }
    }
  }
  if (expiry && expiry.trim()) {
    lines.push(`⏰ Expires: ${escapeHtml(expiry.trim())}`);
  }
  lines.push(`👉 View details & claim: <a href="${safeGameUrl}">${safeGameUrl}</a>`);
  return lines.join('\n');
}

/**
 * Format new-code follower DM (Section 2.5 Wave 2)
 * 🎮 New codes available for <Title>!
 * <code><CODE 1></code> — <short reward, if present>
 * <code><CODE 2></code> — <short reward, if present>
 * ⏰ Expires: <date, if present>
 * 🔗 View all codes: <url>
 */
export function formatFollowerDm(payload: {
  game_name: string;
  game_slug?: string;
  codes: Array<{ code: string; rewards?: string; expiry?: string } | string>;
  game_url?: string;
  expiry?: string;
}): string {
  const escapedGame = escapeHtml(payload.game_name || 'Game');
  const safeGameUrl = payload.game_url || `https://universal-mall-shop.pages.dev/game/${payload.game_slug || ''}`;
  const lines: string[] = [`🎮 <b>New code alert for ${escapedGame}!</b>`];

  const normCodes = normalizeCodes(payload.codes);
  let commonExpiry = payload.expiry?.trim() || '';

  for (const c of normCodes) {
    if (!c.code) continue;
    let codeLine = `<code>${escapeHtml(c.code)}</code>`;
    if (c.rewards && c.rewards.trim()) {
      codeLine += ` — ${escapeHtml(c.rewards.trim())}`;
    }
    lines.push(codeLine);
    if (!commonExpiry && c.expiry && c.expiry.trim()) {
      commonExpiry = c.expiry.trim();
    }
  }

  if (commonExpiry) {
    lines.push(`⏰ Expires: ${escapeHtml(commonExpiry)}`);
  }

  lines.push(`🔗 View all: <a href="${safeGameUrl}">${safeGameUrl}</a>`);
  return lines.join('\n');
}

/**
 * Format morning digest message flushing pending queue (Section 2.5 Wave 2)
 * One summary message per user, grouped by item, one line per code:
 * • <Title> — <CODE> (exp. <date>): <url>
 */
export function formatDigestDm(
  items: Array<{
    game_slug: string;
    game_name?: string;
    code: string;
    rewards?: string;
    expiry?: string;
    game_url?: string;
  }>
): string {
  // Group by item slug
  const byGame = new Map<string, typeof items>();
  for (const item of items) {
    const slug = item.game_slug || 'unknown';
    if (!byGame.has(slug)) {
      byGame.set(slug, []);
    }
    byGame.get(slug)!.push(item);
  }

  const blocks: string[] = [];
  for (const [, gameItems] of byGame) {
    const first = gameItems[0];
    const gameTitle = escapeHtml(first.game_name || first.game_slug);
    const safeUrl = first.game_url || `https://universal-mall-shop.pages.dev/game/${first.game_slug}`;
    const lines: string[] = [];

    for (const it of gameItems) {
      let line = `• ${gameTitle} — <code>${escapeHtml(it.code)}</code>`;
      if (it.expiry && it.expiry.trim()) {
        line += ` (exp. ${escapeHtml(it.expiry.trim())})`;
      }
      line += `: <a href="${safeUrl}">${safeUrl}</a>`;
      lines.push(line);
    }
    blocks.push(lines.join('\n'));
  }

  return blocks.join('\n\n');
}

/**
 * Generate deduplication ref_key per Section 3.2
 */
export function generateRefKey(payload: NotifyPayload): string {
  const slug = (payload.game_slug || 'general').toLowerCase().trim();
  if (payload.kind === 'digest') {
    const today = new Date().toISOString().slice(0, 10);
    return `${slug}|digest|${today}`;
  }
  const normCodes = normalizeCodes(payload.codes);
  if (normCodes.length > 0) {
    const codeList = normCodes.map((c) => c.code.toUpperCase()).sort().join(',');
    return `${slug}|${codeList}|${payload.title ? payload.title.trim().toLowerCase() : ''}`;
  }
  return `${slug}|event|${payload.title ? payload.title.trim().toLowerCase() : ''}`;
}

/**
 * Check if a post already exists within the last 7 days
 */
export async function isDuplicatePost(db: D1Database, refKey: string): Promise<boolean> {
  try {
    const row: any = await db.prepare(`
      SELECT id FROM telegram_posted_log 
      WHERE ref_key = ? 
        AND posted_at >= datetime('now', '-7 days')
      LIMIT 1
    `).bind(refKey).first();
    return Boolean(row && row.id);
  } catch (err) {
    console.warn('[isDuplicatePost check error]', err);
    return false;
  }
}

/**
 * Insert posted entry into telegram_posted_log
 */
export async function recordPostedLog(
  db: D1Database,
  messageId: string,
  kind: string,
  refKey: string,
  target: string,
  threadId?: number | null,
  snippet?: string
): Promise<void> {
  try {
    await db.prepare(`
      INSERT INTO telegram_posted_log (message_id, kind, ref_key, target, thread_id, content_snippet, posted_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    `).bind(
      messageId,
      kind,
      refKey,
      target,
      threadId ?? null,
      snippet ? snippet.slice(0, 200) : null
    ).run();
  } catch (err) {
    console.error('[recordPostedLog error]', err);
  }
}

/**
 * Split message into chunks if exceeding 4096 characters
 */
export function chunkMessage(text: string, maxLen = 4000): string[] {
  if (text.length <= maxLen) return [text];
  const lines = text.split('\n');
  const chunks: string[] = [];
  let currentChunk = '';

  for (const line of lines) {
    if ((currentChunk + '\n' + line).length > maxLen) {
      if (currentChunk) chunks.push(currentChunk.trim());
      currentChunk = line;
    } else {
      currentChunk = currentChunk ? currentChunk + '\n' + line : line;
    }
  }
  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }
  return chunks;
}

/**
 * Send message via Telegram Bot API with a single retry on network error
 */
export async function sendTelegramApiMessage(
  botToken: string,
  chatId: string | number,
  text: string,
  options?: {
    parse_mode?: string;
    message_thread_id?: number | null;
    disable_web_page_preview?: boolean;
  }
): Promise<{ ok: boolean; message_id?: number; error?: string }> {
  if (!botToken || !chatId) {
    return { ok: false, error: 'Missing TELEGRAM_BOT_TOKEN or chatId' };
  }

  const chunks = chunkMessage(text);
  let lastMessageId: number | undefined;

  for (const chunk of chunks) {
    const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
    const body: Record<string, any> = {
      chat_id: chatId,
      text: chunk,
      parse_mode: options?.parse_mode || 'HTML',
      disable_web_page_preview: options?.disable_web_page_preview ?? false,
    };
    if (typeof options?.message_thread_id === 'number') {
      body.message_thread_id = options.message_thread_id;
    }

    let success = false;
    let lastError = '';

    // Attempt delivery (max 2 tries = 1 initial + 1 network retry)
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data: any = await res.json();
        if (data.ok && data.result) {
          success = true;
          lastMessageId = data.result.message_id;
          break;
        } else {
          lastError = data.description || `HTTP ${res.status}`;
          // Do not retry if error is caused by invalid thread_id
          if (lastError.includes('message thread not found')) {
            break;
          }
        }
      } catch (err: any) {
        lastError = err?.message || 'Telegram API connection error';
      }
    }

    if (!success) {
      return { ok: false, error: lastError };
    }
  }

  return { ok: true, message_id: lastMessageId };
}

/**
 * Retrieve current Webhook status from Telegram
 */
export async function getTelegramWebhookInfo(botToken: string): Promise<any> {
  if (!botToken) return { ok: false, error: 'Missing bot token' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`);
    return await res.json();
  } catch (err: any) {
    return { ok: false, error: err?.message || 'getWebhookInfo connection error' };
  }
}

/**
 * Register or update Webhook via Telegram Bot API
 */
export async function setTelegramWebhook(
  botToken: string,
  webhookUrl: string,
  secretToken?: string
): Promise<any> {
  if (!botToken) return { ok: false, error: 'Missing bot token' };
  try {
    const body: Record<string, any> = {
      url: webhookUrl,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: false,
    };
    if (secretToken) {
      body.secret_token = secretToken;
    }
    const res = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await res.json();
  } catch (err: any) {
    return { ok: false, error: err?.message || 'setWebhook connection error' };
  }
}

/**
 * Check allowed DM delivery hours (09:00 - 22:00 UTC+7)
 */
export function isWithinVietnamNotificationWindow(): boolean {
  const now = new Date();
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const hour = vnTime.getUTCHours();
  return hour >= 9 && hour < 22;
}

/**
 * Manage Telegram integration config (merged from env vars and D1 system_settings)
 */
export interface TelegramConfig {
  bot_token: string;
  group_id: string;
  bot_username: string;
  group_link: string;
  webhook_secret: string;
  admin_chat_id: string;
  notify_key: string;
}

export async function getEffectiveTelegramConfig(env: any): Promise<TelegramConfig> {
  let dbConfig: Partial<TelegramConfig> = {};
  if (env?.DB) {
    try {
      const row: any = await env.DB.prepare(
        "SELECT value FROM system_settings WHERE key = 'wcg_telegram_config_v1' LIMIT 1"
      ).first();
      if (row?.value) {
        dbConfig = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
      }
    } catch (e) {
      console.warn('[TelegramService] Error reading wcg_telegram_config_v1 from D1:', e);
    }
  }

  let effectiveGroupLink = (env?.TELEGRAM_GROUP_LINK || dbConfig.group_link || '').trim();
  if (effectiveGroupLink.toLowerCase().includes('bot') || /webcodegame_vn/i.test(effectiveGroupLink)) {
    effectiveGroupLink = '';
  }

  return {
    bot_token: (env?.TELEGRAM_BOT_TOKEN || dbConfig.bot_token || '').trim(),
    group_id: (env?.TELEGRAM_GROUP_ID || dbConfig.group_id || '').trim(),
    bot_username: (env?.TELEGRAM_BOT_USERNAME || dbConfig.bot_username || '').trim().replace(/^@/, ''),
    group_link: effectiveGroupLink,
    webhook_secret: (env?.TELEGRAM_WEBHOOK_SECRET || dbConfig.webhook_secret || '').trim(),
    admin_chat_id: (env?.TELEGRAM_ADMIN_CHAT_ID || dbConfig.admin_chat_id || '').trim(),
    notify_key: (env?.TELEGRAM_NOTIFY_KEY || dbConfig.notify_key || '').trim(),
  };
}

export async function saveTelegramConfigToDb(env: any, config: Partial<TelegramConfig>): Promise<boolean> {
  if (!env?.DB) return false;
  try {
    const existing = await getEffectiveTelegramConfig(env);
    const updated: TelegramConfig = {
      bot_token: config.bot_token !== undefined && !config.bot_token.includes('***') ? config.bot_token.trim() : existing.bot_token,
      group_id: config.group_id !== undefined ? config.group_id.trim() : existing.group_id,
      bot_username: config.bot_username !== undefined ? config.bot_username.trim().replace(/^@/, '') : existing.bot_username,
      group_link: config.group_link !== undefined ? config.group_link.trim() : existing.group_link,
      webhook_secret:
        config.webhook_secret !== undefined && !config.webhook_secret.includes('***')
          ? config.webhook_secret.trim()
          : existing.webhook_secret,
      admin_chat_id: config.admin_chat_id !== undefined ? config.admin_chat_id.trim() : existing.admin_chat_id,
      notify_key:
        config.notify_key !== undefined && !config.notify_key.includes('***')
          ? config.notify_key.trim()
          : existing.notify_key,
    };

    if (!updated.webhook_secret && updated.bot_token) {
      const randBytes = new Uint8Array(16);
      crypto.getRandomValues(randBytes);
      updated.webhook_secret = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }

    await env.DB.prepare(`
      INSERT INTO system_settings (key, value, updated_at) 
      VALUES ('wcg_telegram_config_v1', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).bind(JSON.stringify(updated)).run();

    return true;
  } catch (e) {
    console.error('[TelegramService] Failed to save config to D1:', e);
    return false;
  }
}

/**
 * -------------------------------------------------------------
 * TELEGRAM ADMIN MODERATION HELPERS FOR AI AGENT & ADMINS (API MANAGE)
 * -------------------------------------------------------------
 */

export interface TelegramAdminLogEntry {
  action: string;
  target_type: string;
  target_id?: string;
  caller_identity?: string;
  payload_summary?: string;
  success: boolean;
  result_json?: string;
  error_message?: string;
}

export async function recordTelegramAdminLog(db: D1Database, entry: TelegramAdminLogEntry): Promise<void> {
  if (!db) return;
  try {
    await db.prepare(`
      INSERT INTO telegram_admin_log (action, target_type, target_id, caller_identity, payload_summary, success, result_json, error_message, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).bind(
      entry.action,
      entry.target_type,
      entry.target_id || null,
      entry.caller_identity || 'unknown',
      entry.payload_summary || null,
      entry.success ? 1 : 0,
      entry.result_json || null,
      entry.error_message || null
    ).run();
  } catch (err: any) {
    console.error('[recordTelegramAdminLog error]', err?.message);
  }
}

export async function saveTelegramWebhookMessage(db: D1Database, msg: any): Promise<boolean> {
  if (!db || !msg || !msg.message_id) return false;
  try {
    const messageId = Number(msg.message_id);
    const chatId = String(msg.chat?.id || '');
    const userId = msg.from?.id ? String(msg.from.id) : null;
    const username = msg.from?.username || null;
    const firstName = msg.from?.first_name || null;
    const lastName = msg.from?.last_name || null;
    const text = msg.text || msg.caption || '';
    const replyToId = msg.reply_to_message?.message_id ? Number(msg.reply_to_message.message_id) : null;
    const threadId = msg.message_thread_id ? Number(msg.message_thread_id) : null;
    let rawJson: string | null = null;
    try {
      rawJson = JSON.stringify(msg);
    } catch {}

    await db.prepare(`
      INSERT INTO telegram_messages (message_id, chat_id, user_id, username, first_name, last_name, text, reply_to_message_id, message_thread_id, raw_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).bind(
      messageId,
      chatId,
      userId,
      username,
      firstName,
      lastName,
      text,
      replyToId,
      threadId,
      rawJson
    ).run();
    return true;
  } catch (err: any) {
    console.error('[saveTelegramWebhookMessage error]', err?.message);
    return false;
  }
}

export async function callTelegramBotApi(
  botToken: string,
  method: string,
  payload?: any
): Promise<{ ok: boolean; result?: any; error?: string; error_code?: number; description?: string }> {
  if (!botToken) return { ok: false, error: 'Missing Bot Token' };
  try {
    const url = `https://api.telegram.org/bot${botToken}/${method}`;
    const options: RequestInit = {
      method: payload !== undefined ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
    };
    if (payload !== undefined) {
      options.body = JSON.stringify(payload);
    }
    const res = await fetch(url, options);
    const data: any = await res.json().catch(() => null);
    if (!data) {
      return { ok: false, error: `Failed to parse Telegram API JSON (${res.status})` };
    }
    if (!data.ok) {
      return {
        ok: false,
        error: data.description || 'Telegram Bot API error',
        error_code: data.error_code,
        description: data.description,
      };
    }
    return { ok: true, result: data.result };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Connection error to Telegram API' };
  }
}

/**
 * Legacy Store & Order Notification Compatibility
 */
export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_GROUP_ID?: string;
  DB?: D1Database;
}

export async function getTelegramCredentials(env: TelegramEnv): Promise<{ botToken: string; chatId: string }> {
  let botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  let chatId = (env.TELEGRAM_ADMIN_CHAT_ID || env.TELEGRAM_CHAT_ID || env.TELEGRAM_GROUP_ID || '').trim();

  if ((!botToken || !chatId) && env.DB) {
    try {
      const unifiedRow: any = await env.DB.prepare(
        "SELECT value FROM system_settings WHERE key = 'wcg_telegram_config_v1' LIMIT 1"
      ).first();
      if (unifiedRow?.value) {
        const ucfg = typeof unifiedRow.value === 'string' ? JSON.parse(unifiedRow.value) : unifiedRow.value;
        if (!botToken && ucfg?.bot_token) botToken = String(ucfg.bot_token).trim();
        if (!chatId && (ucfg?.admin_chat_id || ucfg?.group_id)) {
          chatId = String(ucfg.admin_chat_id || ucfg.group_id).trim();
        }
      }
    } catch (e: any) {
      console.warn('[TelegramService] Cannot load wcg_telegram_config_v1 from D1:', e?.message);
    }
  }

  if ((!botToken || !chatId) && env.DB) {
    try {
      const stmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_news_schedule_config_v1' LIMIT 1");
      const row: any = await stmt.first();
      if (row?.value) {
        const cfg = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
        if (!botToken && cfg?.telegramBotToken) botToken = String(cfg.telegramBotToken).trim();
        if (!chatId && cfg?.telegramChatId) chatId = String(cfg.telegramChatId).trim();
      }
    } catch (e: any) {
      console.warn('[TelegramService] Cannot load config from D1:', e?.message);
    }
  }

  return { botToken, chatId };
}

export async function sendTelegramMessageDetailed(
  env: TelegramEnv,
  message: string
): Promise<{ ok: boolean; unconfigured?: boolean; error?: string }> {
  try {
    const { botToken, chatId } = await getTelegramCredentials(env);
    if (!botToken || !chatId) {
      const missing = [!botToken ? 'TELEGRAM_BOT_TOKEN' : '', !chatId ? 'TELEGRAM_CHAT_ID' : '']
        .filter(Boolean)
        .join(', ');
      return { ok: false, unconfigured: true, error: `Missing ${missing}` };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err: any) {
    console.warn('[TelegramService] Failed to send telegram message:', err?.message);
    return { ok: false, error: err?.message || 'Telegram request failed' };
  }
}

export async function sendTelegramMessage(env: TelegramEnv, message: string): Promise<boolean> {
  const res = await sendTelegramMessageDetailed(env, message);
  return res.ok;
}

export async function sendOutOfStockAlert(
  env: TelegramEnv,
  payload: { productId: string; productTitle: string; remainingStock: number }
): Promise<boolean> {
  const timeStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const msg = `🚨 <b>[OUT OF STOCK ALERT]</b>
📦 <b>Product:</b> ${escapeHtml(payload.productTitle)}
🆔 <b>Product ID:</b> <code>${escapeHtml(payload.productId)}</code>
⚠️ <b>Available Stock:</b> 0 codes (OUT OF STOCK)
⏰ <b>Timestamp:</b> ${timeStr} (GMT+7)

👉 <i>Please open the Admin Console to restock inventory!</i>`;

  return sendTelegramMessage(env, msg);
}

export async function sendNewOrderAlert(
  env: TelegramEnv,
  payload: {
    orderId: string;
    productTitle: string;
    quantity: number;
    totalAmount: number;
    buyerName: string;
  }
): Promise<boolean> {
  const timeStr = new Date(Date.now() + 7 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const formattedAmount = Number(payload.totalAmount || 0).toLocaleString('vi-VN');
  const msg = `💰 <b>[NEW ORDER COMPLETED]</b>
🧾 <b>Order ID:</b> <code>${escapeHtml(payload.orderId)}</code>
📦 <b>Product:</b> ${escapeHtml(payload.productTitle)} (x${payload.quantity})
💵 <b>Total Paid:</b> ${formattedAmount} VND
👤 <b>Customer:</b> ${escapeHtml(payload.buyerName)}
⏰ <b>Timestamp:</b> ${timeStr} (GMT+7)`;

  return sendTelegramMessage(env, msg);
}
