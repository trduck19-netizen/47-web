import { normalizeWarrantyHours } from '../../../services/contract_sla_service';
import { encryptCode, hashCode } from '../../../services/marketplace_service';

export const MAX_INITIAL_CODES = 500;
export const INITIAL_CODES_BATCH_SIZE = 100;
export const MAX_WARRANTY_POLICY_TEXT_LEN = 2000;
export const MAX_USAGE_GUIDE_TEXT_LEN = 3000;

export function generateSecureHexId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${Date.now()}_${hex}`;
}

export type InitialCodesParseResult =
  | { ok: true; codes: string[]; duplicateCount: number }
  | { ok: false; errorCode: string; error: string };

export function parseInitialCodesInput(raw: unknown): InitialCodesParseResult {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, codes: [], duplicateCount: 0 };
  }

  let rawLines: string[] = [];
  if (Array.isArray(raw)) {
    rawLines = raw.map((item) => String(item ?? '').trim()).filter((line) => line.length > 0);
  } else if (typeof raw === 'string') {
    rawLines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } else {
    return {
      ok: false,
      errorCode: 'INVALID_INITIAL_CODES',
      error: 'initial_codes must be an array of strings or newline-separated text.',
    };
  }

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const code of rawLines) {
    if (seen.has(code)) continue;
    seen.add(code);
    deduped.push(code);
  }

  if (deduped.length > MAX_INITIAL_CODES) {
    return {
      ok: false,
      errorCode: 'INITIAL_CODES_LIMIT_EXCEEDED',
      error: `Maximum ${MAX_INITIAL_CODES} unique initial codes per request.`,
    };
  }

  return {
    ok: true,
    codes: deduped,
    duplicateCount: rawLines.length - deduped.length,
  };
}

export function sanitizeOptionalGuideText(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim().slice(0, MAX_USAGE_GUIDE_TEXT_LEN);
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeOptionalWarrantyPolicyText(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim().slice(0, MAX_WARRANTY_POLICY_TEXT_LEN);
  return trimmed.length > 0 ? trimmed : null;
}

export interface ResolvedWarrantyConfig {
  warrantyHours: number;
  warrantyType: string;
  warrantyPolicyText: string | null;
}

export function resolveWarrantyConfigForCreate(body: Record<string, any>): ResolvedWarrantyConfig {
  const rawHoursProvided =
    body.warranty_hours !== undefined && body.warranty_hours !== null && body.warranty_hours !== '';
  const rawTypeStr = typeof body.warranty_type === 'string' ? body.warranty_type.trim() : '';
  const rawTypeUpper = rawTypeStr.toUpperCase();

  const isExplicitlyDisabled =
    body.warranty_enabled === false ||
    (rawHoursProvided && normalizeWarrantyHours(body.warranty_hours, 24) === 0) ||
    ((rawTypeUpper === 'NONE' || rawTypeUpper === '0H') && body.warranty_enabled !== true);

  if (isExplicitlyDisabled) {
    return {
      warrantyHours: 0,
      warrantyType: 'NONE',
      warrantyPolicyText: null,
    };
  }

  const warrantyHours = rawHoursProvided ? normalizeWarrantyHours(body.warranty_hours, 24) : 24;
  if (warrantyHours <= 0) {
    return {
      warrantyHours: 0,
      warrantyType: 'NONE',
      warrantyPolicyText: null,
    };
  }

  const warrantyType =
    rawTypeStr && rawTypeUpper !== 'NONE' && rawTypeUpper !== '0H'
      ? rawTypeStr.slice(0, 40)
      : `${warrantyHours}H`;

  return {
    warrantyHours,
    warrantyType,
    warrantyPolicyText: sanitizeOptionalWarrantyPolicyText(body.warranty_policy_text),
  };
}

export function resolveWarrantyConfigForUpdate(
  body: Record<string, any>,
  existing: Record<string, any>
): ResolvedWarrantyConfig {
  if (body.warranty_enabled === false) {
    return {
      warrantyHours: 0,
      warrantyType: 'NONE',
      warrantyPolicyText: null,
    };
  }

  const rawHoursProvided =
    body.warranty_hours !== undefined && body.warranty_hours !== null && body.warranty_hours !== '';
  const rawTypeStr = typeof body.warranty_type === 'string' ? body.warranty_type.trim() : '';
  const rawTypeUpper = rawTypeStr.toUpperCase();
  const existingPolicyText = sanitizeOptionalWarrantyPolicyText(existing?.warranty_policy_text);

  if (rawHoursProvided) {
    const parsedH = normalizeWarrantyHours(body.warranty_hours, 24);
    if (parsedH <= 0) {
      return {
        warrantyHours: 0,
        warrantyType: 'NONE',
        warrantyPolicyText: null,
      };
    }
    const warrantyType =
      rawTypeStr && rawTypeUpper !== 'NONE' && rawTypeUpper !== '0H'
        ? rawTypeStr.slice(0, 40)
        : `${parsedH}H`;
    const warrantyPolicyText =
      body.warranty_policy_text !== undefined
        ? sanitizeOptionalWarrantyPolicyText(body.warranty_policy_text)
        : existingPolicyText;
    return {
      warrantyHours: parsedH,
      warrantyType,
      warrantyPolicyText,
    };
  }

  if ((rawTypeUpper === 'NONE' || rawTypeUpper === '0H') && body.warranty_enabled !== true) {
    return {
      warrantyHours: 0,
      warrantyType: 'NONE',
      warrantyPolicyText: null,
    };
  }

  if (body.warranty_enabled === true) {
    const existingH = normalizeWarrantyHours(existing?.warranty_hours, 24);
    const effectiveH = existingH > 0 ? existingH : 24;
    const warrantyType =
      rawTypeStr && rawTypeUpper !== 'NONE' && rawTypeUpper !== '0H'
        ? rawTypeStr.slice(0, 40)
        : `${effectiveH}H`;
    const warrantyPolicyText =
      body.warranty_policy_text !== undefined
        ? sanitizeOptionalWarrantyPolicyText(body.warranty_policy_text)
        : existingPolicyText;
    return {
      warrantyHours: effectiveH,
      warrantyType,
      warrantyPolicyText,
    };
  }

  const existingH = normalizeWarrantyHours(existing?.warranty_hours, 24);
  const existingTypeClean = String(existing?.warranty_type || '').trim();
  const existingTypeUpper = existingTypeClean.toUpperCase();
  if (existingH <= 0 || existingTypeUpper === 'NONE' || existingTypeUpper === '0H') {
    return {
      warrantyHours: 0,
      warrantyType: 'NONE',
      warrantyPolicyText: null,
    };
  }

  const warrantyType =
    rawTypeStr && rawTypeUpper !== 'NONE' && rawTypeUpper !== '0H'
      ? rawTypeStr.slice(0, 40)
      : existingTypeClean || `${existingH}H`;
  const warrantyPolicyText =
    body.warranty_policy_text !== undefined
      ? sanitizeOptionalWarrantyPolicyText(body.warranty_policy_text)
      : existingPolicyText;

  return {
    warrantyHours: existingH,
    warrantyType,
    warrantyPolicyText,
  };
}

export async function prepareEncryptedSellerCodeStatements(params: {
  db: D1Database;
  sellerId: string;
  productId: string;
  codes: string[];
  secretKey: string;
  nowIso: string;
}): Promise<{
  batchId: string;
  statements: D1PreparedStatement[];
  skippedDuplicateCount: number;
}> {
  const { db, sellerId, productId, codes, secretKey, nowIso } = params;
  const batchId = generateSecureHexId('bat');
  if (codes.length === 0) {
    return { batchId, statements: [], skippedDuplicateCount: 0 };
  }

  const existingHashesRows = await db
    .prepare('SELECT code_hash FROM seller_codes WHERE seller_id = ? AND deleted_at IS NULL')
    .bind(sellerId)
    .all<{ code_hash: string }>();

  const existingHashSet = new Set(
    (existingHashesRows.results || []).map((r) => r.code_hash).filter(Boolean)
  );
  const inputHashSet = new Set<string>();
  const statements: D1PreparedStatement[] = [];
  let skippedDuplicateCount = 0;

  for (let idx = 0; idx < codes.length; idx++) {
    const rawCode = codes[idx];
    const codeHash = await hashCode(rawCode);
    if (inputHashSet.has(codeHash) || existingHashSet.has(codeHash)) {
      skippedDuplicateCount++;
      continue;
    }
    inputHashSet.add(codeHash);

    const encrypted = await encryptCode(rawCode, secretKey);
    const codeId = `${generateSecureHexId('scd')}_${idx}`;
    statements.push(
      db
        .prepare(`
          INSERT INTO seller_codes (
            id, seller_id, product_id, code_encrypted, code_hash,
            status, batch_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'IN_STOCK', ?, ?, ?)
        `)
        .bind(codeId, sellerId, productId, encrypted, codeHash, batchId, nowIso, nowIso)
    );
  }

  return { batchId, statements, skippedDuplicateCount };
}

export async function syncSellerProductCodeStock(
  db: D1Database,
  productId: string,
  nowIso: string
): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) as cnt FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL")
    .bind(productId)
    .first<{ cnt: number }>();
  const actualStock = Number(row?.cnt || 0);
  await db
    .prepare('UPDATE seller_products SET stock_quantity = ?, updated_at = ? WHERE id = ?')
    .bind(actualStock, nowIso, productId)
    .run();
  return actualStock;
}
