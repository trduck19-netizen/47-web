import { getSigningSecret } from './auth_service';
import { assertNoBountyContactLeak } from './bounty_content_guard';

export interface BountyQuotePayload {
  v: 1;
  bounty_id: string;
  proposal_id: string;
  seller_id: string;
  product_id: string;
  buyer_member_id: string;
  offered_price_core: number;
  iat: number;
  exp: number;
}

export interface BountyServiceResult<T = Record<string, any>> {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  error_en?: string;
  data?: T;
}

const BOUNTY_QUOTE_TTL_MS = 30 * 60 * 1000;
const ensuredBountyDbs = new WeakSet<object>();

function genId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function signBountyQuoteToken(
  payload: Omit<BountyQuotePayload, 'v' | 'iat' | 'exp'>,
  env: any,
  ttlMs: number = BOUNTY_QUOTE_TTL_MS
): Promise<string> {
  const secret = getSigningSecret(env);
  const now = Date.now();
  const fullPayload: BountyQuotePayload = {
    v: 1,
    ...payload,
    iat: now,
    exp: now + ttlMs,
  };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `bqt_v1.${payloadB64}.${sigB64}`;
}

export async function verifyBountyQuoteToken(
  rawToken: unknown,
  env: any,
  expectedBuyerMemberId: string
): Promise<BountyServiceResult<BountyQuotePayload>> {
  const token = String(rawToken || '').trim();
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'bqt_v1' || !parts[1] || !parts[2]) {
    return {
      ok: false,
      status: 400,
      code: 'BOUNTY_QUOTE_INVALID',
      error: 'Invalid Bounty quote token.',
      error_en: 'Invalid bounty quote token format.',
    };
  }

  let secret = '';
  try {
    secret = getSigningSecret(env);
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'SERVER_SIGNING_CONFIG_ERROR',
      error: 'Server signing key configuration is not ready.',
      error_en: 'Server signing secret is not configured.',
    };
  }

  const sigBytes = fromBase64Url(parts[2]);
  if (!sigBytes) {
    return {
      ok: false,
      status: 400,
      code: 'BOUNTY_QUOTE_INVALID',
      error: 'Invalid Bounty quote token signature.',
      error_en: 'Malformed bounty quote token signature.',
    };
  }

  const key = await importHmacKey(secret);
  const expectedSigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(parts[1]));
  const expectedSigBytes = new Uint8Array(expectedSigBuf);
  if (!timingSafeEqualBytes(sigBytes, expectedSigBytes)) {
    return {
      ok: false,
      status: 403,
      code: 'BOUNTY_QUOTE_SIGNATURE_INVALID',
      error: 'Invalid or tampered Bounty quote token signature.',
      error_en: 'Bounty quote token signature verification failed.',
    };
  }

  const payloadBytes = fromBase64Url(parts[1]);
  if (!payloadBytes) {
    return {
      ok: false,
      status: 400,
      code: 'BOUNTY_QUOTE_INVALID',
      error: 'Corrupted Bounty quote token payload.',
      error_en: 'Corrupted bounty quote token payload.',
    };
  }

  let parsed: BountyQuotePayload | null = null;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    parsed = null;
  }

  if (
    !parsed ||
    parsed.v !== 1 ||
    !parsed.bounty_id ||
    !parsed.proposal_id ||
    !parsed.seller_id ||
    !parsed.product_id ||
    !parsed.buyer_member_id ||
    !Number.isFinite(Number(parsed.offered_price_core)) ||
    Number(parsed.offered_price_core) < 1
  ) {
    return {
      ok: false,
      status: 400,
      code: 'BOUNTY_QUOTE_INVALID',
      error: 'Invalid Bounty quote token contents.',
      error_en: 'Invalid bounty quote token fields.',
    };
  }

  if (String(parsed.buyer_member_id) !== String(expectedBuyerMemberId)) {
    return {
      ok: false,
      status: 403,
      code: 'BOUNTY_TOKEN_OWNER_MISMATCH',
      error: 'This Bounty quote token does not belong to your account.',
      error_en: 'Bounty quote token does not belong to the authenticated buyer.',
    };
  }

  if (Number(parsed.exp) <= Date.now()) {
    return {
      ok: false,
      status: 409,
      code: 'BOUNTY_QUOTE_EXPIRED',
      error: 'Bounty quote token has expired (30-minute limit). Please select a proposal again.',
      error_en: 'Bounty quote token has expired. Please request a fresh quote.',
    };
  }

  return { ok: true, status: 200, data: parsed };
}

export async function ensureBountySchema(db: D1Database): Promise<void> {
  if (!db || typeof db !== 'object' || ensuredBountyDbs.has(db)) return;
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS buyer_bounty_requests (
          id TEXT PRIMARY KEY,
          buyer_member_id TEXT NOT NULL,
          category_id TEXT NOT NULL,
          title TEXT NOT NULL,
          requirements_clean TEXT NOT NULL,
          required_format_hint TEXT,
          budget_max_core INTEGER NOT NULL,
          source_zero_query TEXT,
          status TEXT NOT NULL DEFAULT 'OPEN',
          accepted_proposal_id TEXT,
          matched_order_id TEXT,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )
      `)
      .run()
      .catch(() => {});

    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS buyer_bounty_proposals (
          id TEXT PRIMARY KEY,
          bounty_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          offered_price_core INTEGER NOT NULL,
          note_clean TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at TEXT NOT NULL
        )
      `)
      .run()
      .catch(() => {});

    await db
      .prepare(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_buyer_bounty_proposals_seller_unique ON buyer_bounty_proposals(bounty_id, seller_id)'
      )
      .run()
      .catch(() => {});

    const soInfo = await db.prepare('PRAGMA table_info(seller_orders)').all<{ name?: string }>().catch(() => null);
    const soCols = new Set((soInfo?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
    if (soCols.size > 0) {
      if (!soCols.has('bounty_id')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT').run().catch(() => {});
      }
      if (!soCols.has('bounty_proposal_id')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT').run().catch(() => {});
      }
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_seller_orders_bounty_id ON seller_orders(bounty_id)').run().catch(() => {});
    }

    ensuredBountyDbs.add(db);
  } catch {
    // ignore on mock DBs
  }
}

async function getTableColumnsSafe(db: D1Database, tableName: string): Promise<Set<string>> {
  try {
    const info = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name?: string }>();
    return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

async function hasTableSafe(db: D1Database, tableName: string): Promise<boolean> {
  try {
    const row = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
      .bind(tableName)
      .first<{ name?: string }>();
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

export async function listBounties(
  db: D1Database,
  options: {
    categoryId?: string;
    query?: string;
    mineMemberId?: string | null;
    sellerId?: string | null;
    limit?: number;
  }
): Promise<any[]> {
  await ensureBountySchema(db);
  const nowIso = new Date().toISOString();
  const limit = Math.min(100, Math.max(1, Number(options.limit || 30)));
  const categoryId = String(options.categoryId || '').trim();
  const q = String(options.query || '').trim().toLowerCase();

  if (options.mineMemberId) {
    const rowsRes = await db
      .prepare(`
        SELECT r.*,
               (SELECT COUNT(*) FROM buyer_bounty_proposals p WHERE p.bounty_id = r.id) AS proposal_count
        FROM buyer_bounty_requests r
        WHERE r.buyer_member_id = ?
        ORDER BY r.created_at DESC
        LIMIT ?
      `)
      .bind(options.mineMemberId, limit)
      .all<any>();
    const rows = rowsRes?.results || [];
    if (rows.length === 0) return [];

    const bountyIds = rows.map((r) => String(r.id));
    const placeholders = bountyIds.map(() => '?').join(',');
    const propRes = await db
      .prepare(`
        SELECT p.*, s.name AS seller_name, s.slug AS seller_slug, s.reputation_score AS seller_reputation_score,
               sp.name AS product_name, sp.cover_url AS product_cover_url, sp.price_core AS product_price_core
        FROM buyer_bounty_proposals p
        JOIN sellers s ON s.id = p.seller_id
        JOIN seller_products sp ON sp.id = p.product_id
        WHERE p.bounty_id IN (${placeholders})
        ORDER BY p.offered_price_core ASC, p.created_at ASC
      `)
      .bind(...bountyIds)
      .all<any>();

    const propByBounty = new Map<string, any[]>();
    for (const p of propRes?.results || []) {
      const bid = String(p.bounty_id);
      const arr = propByBounty.get(bid) || [];
      arr.push(p);
      propByBounty.set(bid, arr);
    }

    return rows.map((r) => ({
      ...r,
      proposals: propByBounty.get(String(r.id)) || [],
    }));
  }

  let sql = `
    SELECT r.*,
           (SELECT COUNT(*) FROM buyer_bounty_proposals p WHERE p.bounty_id = r.id) AS proposal_count
  `;
  const binds: any[] = [];
  if (options.sellerId) {
    sql += `,
           mp.id AS my_proposal_id,
           mp.status AS my_proposal_status,
           mp.offered_price_core AS my_offered_price_core,
           mp.product_id AS my_product_id
    `;
  }
  sql += `
    FROM buyer_bounty_requests r
  `;
  if (options.sellerId) {
    sql += `
    LEFT JOIN buyer_bounty_proposals mp ON mp.bounty_id = r.id AND mp.seller_id = ?
    `;
    binds.push(options.sellerId);
  }
  sql += `
    WHERE r.status = 'OPEN' AND r.expires_at > ?
  `;
  binds.push(nowIso);

  if (categoryId && categoryId !== 'all') {
    sql += ' AND r.category_id = ?';
    binds.push(categoryId);
  }
  if (q) {
    sql += ' AND (LOWER(r.title) LIKE ? OR LOWER(r.requirements_clean) LIKE ?)';
    binds.push(`%${q}%`, `%${q}%`);
  }
  sql += ' ORDER BY r.created_at DESC LIMIT ?';
  binds.push(limit);

  const res = await db.prepare(sql).bind(...binds).all<any>();
  return res?.results || [];
}

export async function getBountyDetail(
  db: D1Database,
  bountyId: string,
  viewer: { memberId?: string | null; sellerId?: string | null }
): Promise<BountyServiceResult> {
  await ensureBountySchema(db);
  const bounty = await db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM buyer_bounty_proposals p WHERE p.bounty_id = r.id) AS proposal_count
       FROM buyer_bounty_requests r
       WHERE r.id = ?
       LIMIT 1`
    )
    .bind(bountyId)
    .first<any>();

  if (!bounty) {
    return { ok: false, status: 404, code: 'BOUNTY_NOT_FOUND', error: 'Bounty request not found.' };
  }

  let proposals: any[] = [];
  if (viewer.memberId && String(viewer.memberId) === String(bounty.buyer_member_id)) {
    const propRes = await db
      .prepare(`
        SELECT p.*, s.name AS seller_name, s.slug AS seller_slug, s.reputation_score AS seller_reputation_score,
               sp.name AS product_name, sp.cover_url AS product_cover_url, sp.price_core AS product_price_core
        FROM buyer_bounty_proposals p
        JOIN sellers s ON s.id = p.seller_id
        JOIN seller_products sp ON sp.id = p.product_id
        WHERE p.bounty_id = ?
        ORDER BY p.offered_price_core ASC, p.created_at ASC
      `)
      .bind(bountyId)
      .all<any>();
    proposals = propRes?.results || [];
  } else if (viewer.sellerId) {
    const propRes = await db
      .prepare(`
        SELECT p.*, sp.name AS product_name, sp.cover_url AS product_cover_url
        FROM buyer_bounty_proposals p
        JOIN seller_products sp ON sp.id = p.product_id
        WHERE p.bounty_id = ? AND p.seller_id = ?
        LIMIT 1
      `)
      .bind(bountyId, viewer.sellerId)
      .all<any>();
    proposals = propRes?.results || [];
  }

  return {
    ok: true,
    status: 200,
    data: { bounty, proposals },
  };
}

export async function createBountyRequest(
  db: D1Database,
  buyerMemberId: string,
  input: {
    category_id?: string;
    title?: string;
    requirements?: string;
    requirements_clean?: string;
    required_format_hint?: string;
    budget_max_core?: number;
    source_zero_query?: string;
    expires_in_days?: number;
  }
): Promise<BountyServiceResult> {
  await ensureBountySchema(db);
  const title = String(input.title || '').trim();
  const requirementsClean = String(input.requirements_clean ?? input.requirements ?? '').trim();
  const categoryId = String(input.category_id || 'digital').trim().slice(0, 64) || 'digital';
  const requiredFormatHint = input.required_format_hint ? String(input.required_format_hint).trim().slice(0, 200) : null;
  const sourceZeroQuery = input.source_zero_query ? String(input.source_zero_query).trim().slice(0, 200) : null;
  const budgetMaxCore = Math.round(Number(input.budget_max_core || 0));

  if (title.length < 3 || title.length > 160) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BOUNTY_TITLE',
      error: 'Bounty request title must be between 3 and 160 characters.',
      error_en: 'Bounty title must be between 3 and 160 characters.',
    };
  }
  if (requirementsClean.length < 5 || requirementsClean.length > 2000) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BOUNTY_REQUIREMENTS',
      error: 'Bounty request description must be between 5 and 2000 characters.',
      error_en: 'Bounty requirements must be between 5 and 2000 characters.',
    };
  }
  if (!Number.isFinite(budgetMaxCore) || budgetMaxCore < 1 || budgetMaxCore > 500_000_000) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BOUNTY_BUDGET',
      error: 'Invalid maximum budget.',
      error_en: 'Invalid max budget.',
    };
  }

  const guard = assertNoBountyContactLeak({
    title,
    requirements_clean: requirementsClean,
    required_format_hint: requiredFormatHint || '',
    source_zero_query: sourceZeroQuery || '',
  });
  if (!guard.ok && guard.violation) {
    return {
      ok: false,
      status: 422,
      code: guard.violation.code,
      error: guard.violation.reason,
      error_en: 'Contact details, external links, or off-platform lures are prohibited in bounty requests.',
    };
  }

  const openCountRow = await db
    .prepare("SELECT COUNT(*) AS cnt FROM buyer_bounty_requests WHERE buyer_member_id = ? AND status = 'OPEN'")
    .bind(buyerMemberId)
    .first<{ cnt?: number }>()
    .catch(() => ({ cnt: 0 }));
  if (Number(openCountRow?.cnt || 0) >= 10) {
    return {
      ok: false,
      status: 429,
      code: 'BOUNTY_OPEN_LIMIT_REACHED',
      error: 'You can have at most 10 open bounty requests at the same time.',
      error_en: 'You can have at most 10 open bounty requests at a time.',
    };
  }

  const days = Math.min(30, Math.max(1, Math.round(Number(input.expires_in_days || 7))));
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + days * 24 * 60 * 60 * 1000).toISOString();
  const id = genId('bnty');

  await db
    .prepare(`
      INSERT INTO buyer_bounty_requests (
        id, buyer_member_id, category_id, title, requirements_clean,
        required_format_hint, budget_max_core, source_zero_query,
        status, accepted_proposal_id, matched_order_id, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', NULL, NULL, ?, ?, ?)
    `)
    .bind(
      id,
      buyerMemberId,
      categoryId,
      title,
      requirementsClean,
      requiredFormatHint,
      budgetMaxCore,
      sourceZeroQuery,
      expiresAt,
      nowIso,
      nowIso
    )
    .run();

  const created = await db.prepare('SELECT * FROM buyer_bounty_requests WHERE id = ? LIMIT 1').bind(id).first<any>();
  return { ok: true, status: 201, data: { bounty: created } };
}

export async function cancelBountyRequest(
  db: D1Database,
  bountyId: string,
  buyerMemberId: string
): Promise<BountyServiceResult> {
  await ensureBountySchema(db);
  const existing = await db
    .prepare('SELECT * FROM buyer_bounty_requests WHERE id = ? LIMIT 1')
    .bind(bountyId)
    .first<any>();
  if (!existing) {
    return { ok: false, status: 404, code: 'BOUNTY_NOT_FOUND', error: 'Bounty request not found.' };
  }
  if (String(existing.buyer_member_id) !== String(buyerMemberId)) {
    return { ok: false, status: 403, code: 'FORBIDDEN', error: 'You do not have permission to cancel this bounty request.' };
  }
  const nowIso = new Date().toISOString();
  const res: any = await db
    .prepare(
      "UPDATE buyer_bounty_requests SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND buyer_member_id = ? AND status = 'OPEN'"
    )
    .bind(nowIso, bountyId, buyerMemberId)
    .run();
  if (Number(res?.meta?.changes ?? res?.changes ?? 0) !== 1) {
    return {
      ok: false,
      status: 409,
      code: 'BOUNTY_CANNOT_CANCEL',
      error: 'Only bounty requests in OPEN status can be cancelled.',
    };
  }
  return { ok: true, status: 200, data: { id: bountyId, status: 'CANCELLED' } };
}

export async function submitBountyProposal(
  db: D1Database,
  seller: { id: string; owner_member_id: string; status: string; fraud_banned?: number; is_vacation?: number },
  bountyId: string,
  input: {
    product_id?: string;
    offered_price_core?: number;
    note?: string;
    note_clean?: string;
  }
): Promise<BountyServiceResult> {
  await ensureBountySchema(db);
  const sellerStatus = String(seller.status || '').toUpperCase();
  if (Number(seller.fraud_banned || 0) === 1 || (sellerStatus !== 'ACTIVE' && sellerStatus !== 'TRIAL')) {
    return {
      ok: false,
      status: 403,
      code: 'SELLER_NOT_ELIGIBLE_FOR_BOUNTY',
      error: 'Your shop is not active and cannot submit bounty proposals.',
    };
  }

  const bounty = await db
    .prepare('SELECT * FROM buyer_bounty_requests WHERE id = ? LIMIT 1')
    .bind(bountyId)
    .first<any>();
  if (!bounty) {
    return { ok: false, status: 404, code: 'BOUNTY_NOT_FOUND', error: 'Bounty request not found.' };
  }
  const nowIso = new Date().toISOString();
  if (bounty.status !== 'OPEN' || String(bounty.expires_at) <= nowIso) {
    return {
      ok: false,
      status: 409,
      code: 'BOUNTY_NOT_OPEN',
      error: 'This bounty request is closed or expired.',
    };
  }
  if (String(bounty.buyer_member_id) === String(seller.owner_member_id)) {
    return {
      ok: false,
      status: 403,
      code: 'SELF_BOUNTY_PROHIBITED',
      error: 'You cannot submit a proposal for your own bounty request.',
    };
  }

  const productId = String(input.product_id || '').trim();
  const offeredPriceCore = Math.round(Number(input.offered_price_core || 0));
  const noteClean = String(input.note_clean ?? input.note ?? '').trim().slice(0, 600);

  if (!productId) {
    return { ok: false, status: 400, code: 'PRODUCT_ID_REQUIRED', error: 'Please select a linked product from your shop.' };
  }
  if (!Number.isFinite(offeredPriceCore) || offeredPriceCore < 1) {
    return { ok: false, status: 400, code: 'INVALID_OFFERED_PRICE', error: 'Invalid offered price.' };
  }
  if (offeredPriceCore > Number(bounty.budget_max_core)) {
    return {
      ok: false,
      status: 400,
      code: 'BOUNTY_PRICE_EXCEEDS_BUDGET',
      error: 'Offered price cannot exceed the buyer maximum budget.',
    };
  }

  const guard = assertNoBountyContactLeak({ note_clean: noteClean });
  if (!guard.ok && guard.violation) {
    return {
      ok: false,
      status: 422,
      code: guard.violation.code,
      error: guard.violation.reason,
      error_en: 'Contact details, external links, or off-platform lures are prohibited in proposals.',
    };
  }

  const spCols = await getTableColumnsSafe(db, 'seller_products');
  const fulfillmentSelect = spCols.has('fulfillment_mode') ? ', fulfillment_mode' : '';
  const deliveryTypeSelect = spCols.has('delivery_type') ? ', delivery_type' : '';

  const product = await db
    .prepare(
      `SELECT id, seller_id, name, status, COALESCE(is_paused, 0) AS is_paused, deleted_at, price_core${fulfillmentSelect}${deliveryTypeSelect}
       FROM seller_products
       WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
       LIMIT 1`
    )
    .bind(productId, seller.id)
    .first<any>();

  if (!product || String(product.status || '').toUpperCase() !== 'APPROVED' || Number(product.is_paused || 0) === 1) {
    return {
      ok: false,
      status: 400,
      code: 'BOUNTY_PRODUCT_NOT_ELIGIBLE',
      error: 'The selected product does not belong to your shop, is not approved, or is currently paused.',
    };
  }

  const fm = String(product.fulfillment_mode || '').toUpperCase();
  const dt = String(product.delivery_type || '').toUpperCase();
  if (fm === 'EXTERNAL_LINK' || dt === 'EXTERNAL') {
    return {
      ok: false,
      status: 400,
      code: 'EXTERNAL_LINK_BOUNTY_FORBIDDEN',
      error: 'External redirect products (EXTERNAL_LINK) cannot be used in Bounty proposals.',
    };
  }

  const proposalId = genId('bprop');
  try {
    await db
      .prepare(`
        INSERT INTO buyer_bounty_proposals (
          id, bounty_id, seller_id, product_id, offered_price_core, note_clean, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)
      `)
      .bind(proposalId, bountyId, seller.id, product.id, offeredPriceCore, noteClean || null, nowIso)
      .run();
  } catch (err: any) {
    if (/UNIQUE constraint failed/i.test(String(err?.message || ''))) {
      return {
        ok: false,
        status: 409,
        code: 'BOUNTY_PROPOSAL_ALREADY_EXISTS',
        error: 'Your shop has already submitted a proposal for this bounty request.',
      };
    }
    throw err;
  }

  const created = await db.prepare('SELECT * FROM buyer_bounty_proposals WHERE id = ? LIMIT 1').bind(proposalId).first<any>();
  return { ok: true, status: 201, data: { proposal: created } };
}

export async function issueBountyQuoteToken(
  db: D1Database,
  env: any,
  bountyId: string,
  proposalId: string,
  buyerMemberId: string
): Promise<BountyServiceResult> {
  await ensureBountySchema(db);
  const nowIso = new Date().toISOString();

  const bounty = await db
    .prepare('SELECT * FROM buyer_bounty_requests WHERE id = ? LIMIT 1')
    .bind(bountyId)
    .first<any>();
  if (!bounty) {
    return { ok: false, status: 404, code: 'BOUNTY_NOT_FOUND', error: 'Bounty request not found.' };
  }
  if (String(bounty.buyer_member_id) !== String(buyerMemberId)) {
    return { ok: false, status: 403, code: 'FORBIDDEN', error: 'Only the bounty owner can accept a proposal.' };
  }
  if (bounty.status !== 'OPEN' || String(bounty.expires_at) <= nowIso) {
    return { ok: false, status: 409, code: 'BOUNTY_NOT_OPEN', error: 'This bounty request is no longer open.' };
  }

  const spCols = await getTableColumnsSafe(db, 'seller_products');
  const fmSelect = spCols.has('fulfillment_mode') ? ', sp.fulfillment_mode' : '';

  const proposal = await db
    .prepare(`
      SELECT p.*, sp.status AS product_status, COALESCE(sp.is_paused, 0) AS product_paused, sp.deleted_at AS product_deleted_at${fmSelect},
             s.status AS seller_status, COALESCE(s.fraud_banned, 0) AS seller_fraud_banned, s.deleted_at AS seller_deleted_at
      FROM buyer_bounty_proposals p
      JOIN seller_products sp ON sp.id = p.product_id
      JOIN sellers s ON s.id = p.seller_id
      WHERE p.id = ? AND p.bounty_id = ?
      LIMIT 1
    `)
    .bind(proposalId, bountyId)
    .first<any>();

  if (!proposal) {
    return { ok: false, status: 404, code: 'BOUNTY_PROPOSAL_NOT_FOUND', error: 'Bounty proposal not found.' };
  }
  if (proposal.status !== 'PENDING') {
    return { ok: false, status: 409, code: 'BOUNTY_PROPOSAL_NOT_PENDING', error: 'This bounty proposal is no longer available.' };
  }
  if (
    proposal.product_deleted_at ||
    String(proposal.product_status || '').toUpperCase() !== 'APPROVED' ||
    Number(proposal.product_paused || 0) === 1 ||
    String(proposal.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK'
  ) {
    return { ok: false, status: 409, code: 'BOUNTY_PRODUCT_UNAVAILABLE', error: 'The proposed product is no longer available.' };
  }
  const sStatus = String(proposal.seller_status || '').toUpperCase();
  if (proposal.seller_deleted_at || Number(proposal.seller_fraud_banned || 0) === 1 || (sStatus !== 'ACTIVE' && sStatus !== 'TRIAL')) {
    return { ok: false, status: 409, code: 'BOUNTY_SELLER_UNAVAILABLE', error: 'The proposing shop is currently inactive.' };
  }

  let token = '';
  try {
    token = await signBountyQuoteToken(
      {
        bounty_id: bounty.id,
        proposal_id: proposal.id,
        seller_id: proposal.seller_id,
        product_id: proposal.product_id,
        buyer_member_id: buyerMemberId,
        offered_price_core: Number(proposal.offered_price_core),
      },
      env
    );
  } catch {
    return {
      ok: false,
      status: 500,
      code: 'SERVER_SIGNING_CONFIG_ERROR',
      error: 'Server signing key configuration is not ready.',
    };
  }

  // Keep buyer_bounty_requests.status = 'OPEN' until actual checkout order creation!
  return {
    ok: true,
    status: 200,
    data: {
      bounty_id: bounty.id,
      proposal_id: proposal.id,
      product_id: proposal.product_id,
      seller_id: proposal.seller_id,
      offered_price_core: Number(proposal.offered_price_core),
      bounty_quote_token: token,
      expires_in_seconds: Math.round(BOUNTY_QUOTE_TTL_MS / 1000),
      bounty_status: bounty.status,
    },
  };
}

/**
 * Column-guarded lifecycle helper: revert MATCHED -> OPEN (or EXPIRED) when linked orders expire or cancel unpaid.
 */
export async function revertExpiredBountyOrders(
  db: D1Database,
  expiredOrderIds: string[],
  nowIso: string = new Date().toISOString()
): Promise<number> {
  const cleanIds = Array.from(new Set(expiredOrderIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return 0;

  const [hasBountyTable, soCols] = await Promise.all([
    hasTableSafe(db, 'buyer_bounty_requests'),
    getTableColumnsSafe(db, 'seller_orders'),
  ]);
  if (!hasBountyTable || !soCols.has('bounty_id')) return 0;

  const placeholders = cleanIds.map(() => '?').join(',');
  const linkedRes = await db
    .prepare(
      `SELECT id, bounty_id, status
       FROM seller_orders
       WHERE id IN (${placeholders})
         AND bounty_id IS NOT NULL`
    )
    .bind(...cleanIds)
    .all<{ id: string; bounty_id: string; status: string }>()
    .catch(() => ({ results: [] as any[] }));

  let reverted = 0;
  for (const row of linkedRes?.results || []) {
    const upperStatus = String(row.status || '').toUpperCase();
    if (upperStatus !== 'EXPIRED' && upperStatus !== 'CANCELLED') continue;
    const res: any = await db
      .prepare(`
        UPDATE buyer_bounty_requests
        SET status = CASE WHEN expires_at > ? THEN 'OPEN' ELSE 'EXPIRED' END,
            accepted_proposal_id = NULL,
            matched_order_id = NULL,
            updated_at = ?
        WHERE id = ? AND matched_order_id = ? AND status = 'MATCHED'
      `)
      .bind(nowIso, nowIso, row.bounty_id, row.id)
      .run()
      .catch(() => null);
    reverted += Number(res?.meta?.changes ?? res?.changes ?? 0);
  }
  return reverted;
}

/**
 * Column-guarded lifecycle helper: mark Bounty COMPLETED & Proposal ACCEPTED when linked order becomes PAID/COMPLETED.
 */
export async function completeBountyForPaidOrders(
  db: D1Database,
  paidOrderIds: string[],
  nowIso: string = new Date().toISOString()
): Promise<number> {
  const cleanIds = Array.from(new Set(paidOrderIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return 0;

  const [hasBountyTable, hasPropTable, soCols] = await Promise.all([
    hasTableSafe(db, 'buyer_bounty_requests'),
    hasTableSafe(db, 'buyer_bounty_proposals'),
    getTableColumnsSafe(db, 'seller_orders'),
  ]);
  if (!hasBountyTable || !soCols.has('bounty_id')) return 0;

  const hasPropCol = soCols.has('bounty_proposal_id');
  const placeholders = cleanIds.map(() => '?').join(',');
  const linkedRes = await db
    .prepare(
      `SELECT id, bounty_id${hasPropCol ? ', bounty_proposal_id' : ', NULL AS bounty_proposal_id'}, status
       FROM seller_orders
       WHERE id IN (${placeholders})
         AND bounty_id IS NOT NULL`
    )
    .bind(...cleanIds)
    .all<{ id: string; bounty_id: string; bounty_proposal_id?: string | null; status: string }>()
    .catch(() => ({ results: [] as any[] }));

  let completed = 0;
  for (const row of linkedRes?.results || []) {
    const upperStatus = String(row.status || '').toUpperCase();
    if (!['PAID', 'COMPLETED', 'PROCESSING', 'DELIVERED'].includes(upperStatus)) continue;

    const reqRes: any = await db
      .prepare(`
        UPDATE buyer_bounty_requests
        SET status = 'COMPLETED',
            accepted_proposal_id = COALESCE(accepted_proposal_id, ?),
            matched_order_id = COALESCE(matched_order_id, ?),
            updated_at = ?
        WHERE id = ? AND status IN ('OPEN', 'MATCHED')
      `)
      .bind(row.bounty_proposal_id || null, row.id, nowIso, row.bounty_id)
      .run()
      .catch(() => null);
    completed += Number(reqRes?.meta?.changes ?? reqRes?.changes ?? 0);

    if (hasPropTable && row.bounty_proposal_id) {
      await db
        .prepare(`
          UPDATE buyer_bounty_proposals
          SET status = 'ACCEPTED'
          WHERE id = ? AND bounty_id = ? AND status = 'PENDING'
        `)
        .bind(row.bounty_proposal_id, row.bounty_id)
        .run()
        .catch(() => {});
    }
  }
  return completed;
}
