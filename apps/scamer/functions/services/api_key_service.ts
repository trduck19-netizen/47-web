/**
 * Scamer API Keys & Scope Registry (Rule 8 & Rule 10)
 * - Stores SHA-256 hash only (`key_hash`), never raw key
 * - Prefix format: `scm_live_xxxx••••xxxx`
 * - Raw key shown ONCE on creation
 */

import { randomHex, sha256Hex } from './normalizer_service';
import { writeAuditLog } from './audit_service';

export type ScamerApiScope =
  | 'LOOKUP_READ'
  | 'GDV_READ'
  | 'REPORTS_INGEST'
  | 'ADMIN_MODERATION'
  | 'ADMIN_SYNC'
  | 'SOURCES_MANAGE'
  | 'ADMIN_SETTINGS'
  | 'ADMIN_FULL';

export interface ScamerScopeDef {
  scope: ScamerApiScope;
  labelVi: string;
  labelEn: string;
  descriptionVi: string;
  descriptionEn: string;
  privileged?: boolean;
}

export const ALL_SCAMER_API_SCOPES: readonly ScamerScopeDef[] = [
  {
    scope: 'LOOKUP_READ',
    labelVi: 'Tra cứu định danh (Public Lookup)',
    labelEn: 'Identifier Lookup Read',
    descriptionVi: 'Gọi API tra cứu STK, SĐT, Website, MXH, Crypto và đọc kết luận rủi ro.',
    descriptionEn: 'Query bank accounts, phones, websites, social profiles, crypto wallets, and risk verdicts.',
  },
  {
    scope: 'GDV_READ',
    labelVi: 'Tra cứu Quỹ Bảo Hiểm / GDV',
    labelEn: 'Trusted GDV Directory Read',
    descriptionVi: 'Đọc danh sách và xác thực thông tin chính chủ của Giao Dịch Viên có Quỹ Bảo Hiểm.',
    descriptionEn: 'Read verified Escrow/GDV profiles and verify official identifiers.',
  },
  {
    scope: 'REPORTS_INGEST',
    labelVi: 'Nạp dữ liệu tố cáo (Partner Push)',
    labelEn: 'Reports Batch Ingestion',
    descriptionVi: 'Đẩy hồ sơ tố cáo từ nguồn đối tác / CSV / Bot vào hệ thống chống trùng lặp.',
    descriptionEn: 'Push structured scam reports from partner feeds or bots into deduplication pipeline.',
    privileged: true,
  },
  {
    scope: 'ADMIN_MODERATION',
    labelVi: 'Kiểm duyệt tố cáo & Khiếu nại',
    labelEn: 'Reports & Disputes Moderation',
    descriptionVi: 'Duyệt, từ chối, gắn cờ CONFIRMED_SCAM / CLEARED và xử lý khiếu nại.',
    descriptionEn: 'Approve, reject, flag CONFIRMED_SCAM / CLEARED, and resolve disputes.',
    privileged: true,
  },
  {
    scope: 'ADMIN_SYNC',
    labelVi: 'Điều khiển đồng bộ đa nguồn',
    labelEn: 'Multi-Source Sync Control',
    descriptionVi: 'Kích hoạt đồng bộ connector các nguồn, xem lịch sử chạy và import hàng loạt.',
    descriptionEn: 'Trigger source connectors, inspect sync logs, and run batch imports.',
    privileged: true,
  },
  {
    scope: 'SOURCES_MANAGE',
    labelVi: 'Tạo & cấu hình nguồn quét mới',
    labelEn: 'Dynamic Crawl Sources Management',
    descriptionVi: 'Tự nhận diện cấu trúc, quét thử, tạo mới, sửa và xóa các nguồn quét động.',
    descriptionEn: 'Auto-detect structure, preview, create, edit, and delete dynamic crawl sources.',
    privileged: true,
  },
  {
    scope: 'ADMIN_SETTINGS',
    labelVi: 'Cài đặt hệ thống & PII',
    labelEn: 'System Settings & PII Policy',
    descriptionVi: 'Thay đổi chế độ hiển thị PII, tên thương hiệu, CMS cảnh báo và Bot Telegram.',
    descriptionEn: 'Update PII display mode, dynamic brand config, warning CMS, and Telegram bot.',
    privileged: true,
  },
  {
    scope: 'ADMIN_FULL',
    labelVi: 'Toàn quyền quản trị (Full Admin)',
    labelEn: 'Full Administrator Access',
    descriptionVi: 'Mở toàn bộ quyền quản trị kể cả quản lý khóa API và tài khoản quản trị.',
    descriptionEn: 'Full administrative permissions including API key and admin management.',
    privileged: true,
  },
] as const;

export const ALLOWED_SCAMER_SCOPE_SET = new Set<string>(ALL_SCAMER_API_SCOPES.map((s) => s.scope));

export const MODERATOR_DEFAULT_SCOPES: readonly ScamerApiScope[] = [
  'LOOKUP_READ',
  'GDV_READ',
  'ADMIN_MODERATION',
] as const;

export function hasScamerScope(grantedScopes: readonly string[], required: ScamerApiScope): boolean {
  if (grantedScopes.includes('ADMIN_FULL')) return true;
  return grantedScopes.includes(required);
}

export function sanitizeScopes(input: unknown): ScamerApiScope[] {
  if (!Array.isArray(input)) return ['LOOKUP_READ'];
  const out: ScamerApiScope[] = [];
  for (const s of input) {
    const clean = String(s || '').trim().toUpperCase();
    if (ALLOWED_SCAMER_SCOPE_SET.has(clean) && !out.includes(clean as ScamerApiScope)) {
      out.push(clean as ScamerApiScope);
    }
  }
  return out.length > 0 ? out : ['LOOKUP_READ'];
}

export async function createScamerApiKey(
  db: D1Database,
  opts: {
    name: string;
    scopes: unknown;
    rateLimitPerMin?: number;
    actorId?: string | null;
    actorName: string;
  }
): Promise<{
  id: string;
  name: string;
  rawKey: string;
  keyPrefix: string;
  scopes: ScamerApiScope[];
  rateLimitPerMin: number;
}> {
  const id = `key_${randomHex(10)}`;
  const secretHex = randomHex(16); // 32 hex chars
  const rawKey = `scm_live_${secretHex}`;
  const keyPrefix = `scm_live_${secretHex.slice(0, 4)}••••••••••••••••${secretHex.slice(-4)}`;
  const keyHash = await sha256Hex(rawKey);
  const scopes = sanitizeScopes(opts.scopes);
  const rateLimitPerMin = Math.max(10, Math.min(1200, Math.round(Number(opts.rateLimitPerMin || 120))));
  const cleanName = String(opts.name || 'API Key').trim().slice(0, 80);

  await db
    .prepare(
      `INSERT INTO scamer_api_keys (id, name, key_prefix, key_hash, scopes_json, rate_limit_per_min, is_active, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, datetime('now'), datetime('now'))`
    )
    .bind(id, cleanName, keyPrefix, keyHash, JSON.stringify(scopes), rateLimitPerMin, opts.actorName)
    .run();

  await writeAuditLog(db, {
    actorId: opts.actorId,
    actorName: opts.actorName,
    action: 'API_KEY_CREATED',
    entityType: 'api_key',
    entityId: id,
    details: { name: cleanName, key_prefix: keyPrefix, scopes, rate_limit_per_min: rateLimitPerMin },
  });

  return { id, name: cleanName, rawKey, keyPrefix, scopes, rateLimitPerMin };
}

export async function verifyScamerApiKey(
  db: D1Database,
  rawKeyInput: string
): Promise<{
  valid: boolean;
  keyId?: string;
  name?: string;
  scopes?: ScamerApiScope[];
  rateLimitPerMin?: number;
}> {
  const raw = String(rawKeyInput || '').trim();
  if (!raw.startsWith('scm_live_') || raw.length < 32) {
    return { valid: false };
  }
  const hash = await sha256Hex(raw);
  const row = await db
    .prepare(
      `SELECT id, name, scopes_json, rate_limit_per_min, is_active
       FROM scamer_api_keys WHERE key_hash = ?`
    )
    .bind(hash)
    .first<{
      id: string;
      name: string;
      scopes_json: string;
      rate_limit_per_min: number;
      is_active: number;
    }>();

  if (!row || Number(row.is_active) !== 1) return { valid: false };

  let scopes: ScamerApiScope[] = [];
  try {
    scopes = sanitizeScopes(JSON.parse(row.scopes_json || '[]'));
  } catch {
    scopes = [];
  }

  await db
    .prepare(
      `UPDATE scamer_api_keys
       SET last_used_at = datetime('now'), total_calls = COALESCE(total_calls, 0) + 1
       WHERE id = ?`
    )
    .bind(row.id)
    .run()
    .catch(() => {});

  return {
    valid: true,
    keyId: row.id,
    name: row.name,
    scopes,
    rateLimitPerMin: Number(row.rate_limit_per_min || 120),
  };
}
