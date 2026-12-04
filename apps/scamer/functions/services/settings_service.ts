import type { PiiDisplayMode } from './normalizer_service';

export interface ScamerBrandConfig {
  siteName: string;
  taglineVi: string;
  taglineEn: string;
  supportEmail: string;
  telegramBotUsername: string;
  pinnedNoticeVi: string;
  pinnedNoticeEn: string;
}

export const DEFAULT_BRAND_CONFIG: ScamerBrandConfig = {
  siteName: 'Scamer',
  taglineVi: 'Kiểm tra trước, chuyển tiền sau — Tổng hợp cảnh báo đa nguồn',
  taglineEn: 'Verify before you transfer — Multi-source anti-scam hub',
  supportEmail: 'support@scamer.example.com',
  telegramBotUsername: 'scamer_check_bot',
  pinnedNoticeVi:
    'Cảnh giác: Mọi yêu cầu chuyển thêm tiền do sai nội dung chuyển khoản, xác minh tài khoản hoặc mở khóa đơn đều là 100% LỪA ĐẢO!',
  pinnedNoticeEn:
    'Warning: Any request to send extra money for wrong transfer memo, account verification, or unlocking an order is 100% SCAM!',
};

export async function getSettingJson<T>(db: D1Database, key: string, fallback: T): Promise<T> {
  try {
    const row = await db
      .prepare('SELECT value FROM scamer_settings WHERE key = ?')
      .bind(key)
      .first<{ value: string }>();
    if (!row || typeof row.value !== 'string') return fallback;
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export async function setSettingJson(
  db: D1Database,
  key: string,
  value: unknown,
  updatedBy: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO scamer_settings (key, value, updated_at, updated_by)
       VALUES (?, ?, datetime('now'), ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = datetime('now'),
         updated_by = excluded.updated_by`
    )
    .bind(key, JSON.stringify(value), updatedBy)
    .run();
}

export async function getDisplayPiiMode(db: D1Database): Promise<PiiDisplayMode> {
  const mode = await getSettingJson<string>(db, 'display_pii_mode', 'MASKED_LIST_EXACT_MATCH');
  return mode === 'FULL_PUBLIC' ? 'FULL_PUBLIC' : 'MASKED_LIST_EXACT_MATCH';
}

export async function setDisplayPiiMode(
  db: D1Database,
  mode: PiiDisplayMode,
  updatedBy: string
): Promise<PiiDisplayMode> {
  const safe: PiiDisplayMode = mode === 'FULL_PUBLIC' ? 'FULL_PUBLIC' : 'MASKED_LIST_EXACT_MATCH';
  await setSettingJson(db, 'display_pii_mode', safe, updatedBy);
  return safe;
}

export async function getBrandConfig(db: D1Database): Promise<ScamerBrandConfig> {
  const stored = await getSettingJson<Partial<ScamerBrandConfig>>(db, 'brand_config', {});
  return {
    siteName: String(stored.siteName || DEFAULT_BRAND_CONFIG.siteName).trim().slice(0, 60),
    taglineVi: String(stored.taglineVi || DEFAULT_BRAND_CONFIG.taglineVi).trim().slice(0, 180),
    taglineEn: String(stored.taglineEn || DEFAULT_BRAND_CONFIG.taglineEn).trim().slice(0, 180),
    supportEmail: String(stored.supportEmail || DEFAULT_BRAND_CONFIG.supportEmail).trim().slice(0, 120),
    telegramBotUsername: String(stored.telegramBotUsername || DEFAULT_BRAND_CONFIG.telegramBotUsername)
      .replace(/^@/, '')
      .trim()
      .slice(0, 64),
    pinnedNoticeVi: String(stored.pinnedNoticeVi ?? DEFAULT_BRAND_CONFIG.pinnedNoticeVi).trim().slice(0, 400),
    pinnedNoticeEn: String(stored.pinnedNoticeEn ?? DEFAULT_BRAND_CONFIG.pinnedNoticeEn).trim().slice(0, 400),
  };
}

export async function saveBrandConfig(
  db: D1Database,
  patch: Partial<ScamerBrandConfig>,
  updatedBy: string
): Promise<ScamerBrandConfig> {
  const cur = await getBrandConfig(db);
  const next: ScamerBrandConfig = {
    siteName: patch.siteName !== undefined ? String(patch.siteName).trim().slice(0, 60) || cur.siteName : cur.siteName,
    taglineVi: patch.taglineVi !== undefined ? String(patch.taglineVi).trim().slice(0, 180) : cur.taglineVi,
    taglineEn: patch.taglineEn !== undefined ? String(patch.taglineEn).trim().slice(0, 180) : cur.taglineEn,
    supportEmail: patch.supportEmail !== undefined ? String(patch.supportEmail).trim().slice(0, 120) : cur.supportEmail,
    telegramBotUsername:
      patch.telegramBotUsername !== undefined
        ? String(patch.telegramBotUsername).replace(/^@/, '').trim().slice(0, 64)
        : cur.telegramBotUsername,
    pinnedNoticeVi:
      patch.pinnedNoticeVi !== undefined ? String(patch.pinnedNoticeVi).trim().slice(0, 400) : cur.pinnedNoticeVi,
    pinnedNoticeEn:
      patch.pinnedNoticeEn !== undefined ? String(patch.pinnedNoticeEn).trim().slice(0, 400) : cur.pinnedNoticeEn,
  };
  await setSettingJson(db, 'brand_config', next, updatedBy);
  return next;
}
