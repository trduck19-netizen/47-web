/**
 * AI Production Wave 2 — Step 4: D1-Backed Policy & FAQ RAG Service
 *
 * Design invariants:
 * - Zero heavy static policy imports in `_worker.js` (Lean Step 6 compliant).
 * - Full corpus (~80 bilingual policy/FAQ chunks) lives in D1 `ai_knowledge_chunks`
 *   populated by offline `scripts/sync-ai-knowledge-to-d1.mjs` and editable via Admin CRUD.
 * - Regular D1 table (NO FTS5 shadow tables polluting `schema/d1_prod_schema.sql`).
 * - Diacritic-aware normalization (`NFKD` + strip marks + `\u0111 -> d`) + curated e-commerce
 *   VI/EN synonym expansion + BM25/title/phrase hybrid scoring (< 2 ms in-isolate cache).
 * - Strict relative-path storefront citation allowlist so every citation URL passes Step 8.
 * - Prompt injection scanning on every Admin KB write (defense against KB poisoning).
 */

import { detectPromptInjection } from './ai_guardrails_service';
import { getSettingD1, setSettingD1 } from './d1_service';

export const AI_KB_EPOCH_SETTING_KEY = 'wcg_ai_kb_epoch_v1';
export const STOREFRONT_PUBLIC_ORIGIN = 'https://universal-mall-shop.pages.dev';

export type KnowledgeSourceDoc =
  | 'terms'
  | 'privacy'
  | 'seller_rules'
  | 'pricing'
  | 'payment'
  | 'delivery_refund'
  | 'complaint'
  | 'service_restrictions'
  | 'support_faq'
  | 'custom';

export const ALLOWED_KNOWLEDGE_SOURCE_DOCS = new Set<KnowledgeSourceDoc>([
  'terms',
  'privacy',
  'seller_rules',
  'pricing',
  'payment',
  'delivery_refund',
  'complaint',
  'service_restrictions',
  'support_faq',
  'custom',
]);

export interface AiKnowledgeChunkRecord {
  id: string;
  source_doc: KnowledgeSourceDoc;
  section_code: string;
  canonical_path_vi: string;
  canonical_path_en: string;
  title_vi: string;
  title_en: string;
  content_vi: string;
  content_en: string;
  keywords_ascii: string;
  priority: number;
  is_active: boolean;
  is_custom: boolean;
  content_hash: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface RetrievedKnowledgeHit {
  chunk_id: string;
  source_doc: KnowledgeSourceDoc;
  section_code: string;
  title: string;
  excerpt: string;
  citation_path: string;
  citation_url: string;
  score: number;
}

interface CachedKbSnapshot {
  epoch: string;
  fetchedAtMs: number;
  chunks: AiKnowledgeChunkRecord[];
}

const _kbCacheByDb = new WeakMap<object, CachedKbSnapshot>();
const _kbTableEnsuredDbs = new WeakSet<object>();
const KB_CACHE_TTL_MS = 5 * 60 * 1000;

// Compact (< 6 KB) built-in core policy fallback used ONLY when D1 `ai_knowledge_chunks` has 0 active rows
const COMPACT_CORE_FALLBACK_CHUNKS: AiKnowledgeChunkRecord[] = [
  {
    id: 'kb_fallback_escrow_delivery',
    source_doc: 'delivery_refund',
    section_code: 'Core-1',
    canonical_path_vi: '/chinh-sach-cung-cap-hoan-tien',
    canonical_path_en: '/en/delivery-refund-policy',
    title_vi: '48h Digital / 168h Physical Escrow & Instant 0s AUTO_VAULT Delivery',
    title_en: '48h Digital / 168h Physical Escrow & Instant 0s AUTO_VAULT Delivery',
    content_vi:
      'Core Wallet orders are protected by platform escrow: 48 hours for digital goods and 168 hours (7 days) for physical items. AUTO_VAULT digital items decrypt via AES-256-GCM and deliver instantly (0s) into Order History after payment. Physical parcels ship via integrated shipping carriers with live tracking.',
    content_en:
      'Core Wallet orders are protected by platform escrow: 48 hours for digital goods and 168 hours (7 days) for physical items. AUTO_VAULT digital items decrypt via AES-256-GCM and deliver instantly (0s) into Order History after payment. Physical parcels ship via integrated shipping carriers with live tracking.',
    keywords_ascii: 'escrow bao chung 48h 168h auto_vault tu ma giao ma hang so hang vat ly van chuyen carrier courier shipping tracking hoan tien bao hanh',
    priority: 95,
    is_active: true,
    is_custom: false,
    content_hash: 'fallback_v1_1',
    updated_by: 'system',
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'kb_fallback_payment_methods',
    source_doc: 'payment',
    section_code: 'Core-2',
    canonical_path_vi: '/chinh-sach-thanh-toan',
    canonical_path_en: '/en/payment-policy',
    title_vi: 'Core Wallet, Instant Payment Gateways & Direct Seller Gateway Rules',
    title_en: 'Core Wallet, Instant Payment Gateways & Direct Seller Gateway Rules',
    content_vi:
      'Pending payment orders (PENDING_PAYMENT) expire automatically after 15 minutes if unpaid. Supported instant bank/QR and e-wallet gateways follow provider minimum order thresholds, while smaller balances can settle via Core Wallet. Verified Direct Seller Gateways carry 0% platform fee with direct seller refund responsibility.',
    content_en:
      'Pending payment orders (PENDING_PAYMENT) expire automatically after 15 minutes if unpaid. Supported instant bank/QR and e-wallet gateways follow provider minimum order thresholds, while smaller balances can settle via Core Wallet. Verified Direct Seller Gateways carry 0% platform fee with direct seller refund responsibility.',
    keywords_ascii: 'thanh toan payment vi core instant qr bank wallet gateway 15 phut nap tien pending_payment direct 0%',
    priority: 95,
    is_active: true,
    is_custom: false,
    content_hash: 'fallback_v1_2',
    updated_by: 'system',
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'kb_fallback_pricing_vouchers',
    source_doc: 'pricing',
    section_code: 'Core-3',
    canonical_path_vi: '/chinh-sach-gia',
    canonical_path_en: '/en/pricing-policy',
    title_vi: 'Transparent Pricing & 2-Tier Voucher Stacking',
    title_en: 'Transparent Pricing & 2-Tier Voucher Stacking',
    content_vi:
      'Orders support 2-tier Shopee-style stacking: up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher (Platform or Store). Digital AUTO_VAULT shipping has zero shipping fee; physical carrier fees are itemized transparently before checkout.',
    content_en:
      'Orders support 2-tier Shopee-style stacking: up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher (Platform or Store). Digital AUTO_VAULT shipping has zero shipping fee; physical carrier fees are itemized transparently before checkout.',
    keywords_ascii: 'gia price fee phi ship voucher ma giam gia freeship 2 tang cong don khuyen mai',
    priority: 90,
    is_active: true,
    is_custom: false,
    content_hash: 'fallback_v1_3',
    updated_by: 'system',
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'kb_fallback_complaints_disputes',
    source_doc: 'complaint',
    section_code: 'Core-4',
    canonical_path_vi: '/chinh-sach-khieu-nai',
    canonical_path_en: '/en/complaint-policy',
    title_vi: 'Dispute Resolution, Warranty & Admin-Reviewed Refund Process',
    title_en: 'Dispute Resolution, Warranty & Admin-Reviewed Refund Process',
    content_vi:
      'If an item is defective, misdescribed, or a digital code fails within warranty, buyers submit an issue with continuous video proof (6-sided physical unboxing or uninterrupted code activation) via the Messaging Center. Admin reviews evidence before approving refunds or replacements.',
    content_en:
      'If an item is defective, misdescribed, or a digital code fails within warranty, buyers submit an issue with continuous video proof (6-sided physical unboxing or uninterrupted code activation) via the Messaging Center. Admin reviews evidence before approving refunds or replacements.',
    keywords_ascii: 'khieu nai tranh chap dispute complaint hoan tien refund bao loi doi ma video bang chung admin duyet',
    priority: 92,
    is_active: true,
    is_custom: false,
    content_hash: 'fallback_v1_4',
    updated_by: 'system',
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'kb_fallback_seller_rules',
    source_doc: 'seller_rules',
    section_code: 'Core-5',
    canonical_path_vi: '/quy-dinh-ban-hang',
    canonical_path_en: '/en/quy-dinh-ban-hang',
    title_vi: 'Seller Rules: Real Inventory, 2-Layer AI Mod, Trust Score & No Off-Platform Deals',
    title_en: 'Seller Rules: Real Inventory, 2-Layer AI Mod, Trust Score & No Off-Platform Deals',
    content_vi:
      'Sellers must list genuine stock only (0 stock displays OUT OF STOCK) and must never insert personal phones, external messaging apps, or external links to steer buyers off-platform. Listings pass 2-layer AI moderation; sellers start at 75 Trust Score; affiliate markup is capped at 500%.',
    content_en:
      'Sellers must list genuine stock only (0 stock displays OUT OF STOCK) and must never insert personal phones, external messaging apps, or external links to steer buyers off-platform. Listings pass 2-layer AI moderation; sellers start at 75 Trust Score; affiliate markup is capped at 500%.',
    keywords_ascii: 'gian hang nguoi ban seller ton kho that ai kiem duyet trust score lien shop affiliate scam risk ngoai san',
    priority: 88,
    is_active: true,
    is_custom: false,
    content_hash: 'fallback_v1_5',
    updated_by: 'system',
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'kb_fallback_privacy_security',
    source_doc: 'privacy',
    section_code: 'Core-6',
    canonical_path_vi: '/bao-mat',
    canonical_path_en: '/en/bao-mat',
    title_vi: 'Privacy Policy & Personal Account API Keys',
    title_en: 'Privacy Policy & Personal Account API Keys',
    content_vi:
      'Universal Mall never sells personal data. Passwords use server-side one-way salted hashing, AUTO_VAULT uses AES-256-GCM, and Personal AI API Keys store SHA-256 hashes only with payment permissions disabled by default (manual step-up enable required).',
    content_en:
      'Universal Mall never sells personal data. Passwords use server-side one-way salted hashing, AUTO_VAULT uses AES-256-GCM, and Personal AI API Keys store SHA-256 hashes only with payment permissions disabled by default (manual step-up enable required).',
    keywords_ascii: 'bao mat privacy api key personal api mat khau aes-256 sha-256 du lieu ca nhan tai khoan',
    priority: 85,
    is_active: true,
    is_custom: false,
    content_hash: 'fallback_v1_6',
    updated_by: 'system',
    created_at: '2026-12-09T00:00:00.000Z',
    updated_at: '2026-12-09T00:00:00.000Z',
  },
];

// Curated VI <-> EN e-commerce synonym groups for recall boost without embeddings cost
const SYNONYM_GROUPS: string[][] = [
  ['escrow', 'bao chung', 'giu tien', '48h', '168h', 'bao ho'],
  ['hoan tien', 'refund', 'tra hang', 'doi tra', 'boi hoan', 'huy don'],
  ['khieu nai', 'tranh chap', 'dispute', 'complaint', 'bao loi', 'report'],
  ['ship', 'van chuyen', 'giao hang', 'shipping', 'delivery', 'ghtk', 'ghn', 'viettel', 'van don', 'tracking'],
  ['vi', 'wallet', 'core', 'nap tien', 'topup', 'so du', 'rut tien', 'withdraw'],
  ['thanh toan', 'payment', 'checkout', 'vietqr', 'sepay', 'momo', 'chuyen khoan', 'qr'],
  ['voucher', 'ma giam gia', 'coupon', 'freeship', 'khuyen mai', 'discount', '2 tang'],
  ['auto_vault', 'tu ma', 'giao ma', 'key', 'ma the', 'hang so', 'digital', 'giftcode'],
  ['gian hang', 'nguoi ban', 'seller', 'shop', 'mo shop', 'ban hang', 'dang ban'],
  ['trust', 'uy tin', 'scam', 'lua dao', 'canh bao', 'risk', 'khoa tai khoan'],
  ['bao mat', 'privacy', 'api', 'api key', 'mat khau', 'password', 'xac thuc'],
  ['bao hanh', 'warranty', 'doi ma', 'ma loi', 'het han'],
  ['gia', 'price', 'phi', 'fee', 'hoa hong', 'commission', 'bieu phi'],
];

const STOP_WORDS = new Set<string>([
  'la', 'va', 'cua', 'cho', 'voi', 'tai', 'khi', 'thi', 'co', 'khong', 'nhu', 'the', 'nao',
  'toi', 'minh', 'ban', 'shop', 'oi', 'ad', 'admin', 'giup', 'duoc', 'hay', 'hoac', 'trong',
  'nay', 'do', 'cac', 'mot', 'nhung', 've', 'bi', 'ra', 'vao', 'len', 'xuong', 'a', 'an',
  'the', 'is', 'are', 'to', 'of', 'in', 'on', 'for', 'with', 'how', 'what', 'can', 'do', 'my',
  'your', 'and', 'or', 'at', 'by', 'from', 'it', 'this', 'that', 'please', 'help',
]);

export function normalizeVietnameseSearchText(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0110\u0111]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9_/\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeQuery(normalized: string): string[] {
  if (!normalized) return [];
  const rawTokens = normalized.split(/[\s/-]+/).filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
  return Array.from(new Set(rawTokens)).slice(0, 24);
}

function expandQueryTerms(normalized: string, baseTokens: string[]): { expandedTerms: string[]; matchedPhrases: string[] } {
  const expanded = new Set<string>(baseTokens);
  const matchedPhrases: string[] = [];

  for (const group of SYNONYM_GROUPS) {
    let hit = false;
    for (const phrase of group) {
      if (normalized.includes(phrase) || baseTokens.includes(phrase)) {
        hit = true;
        break;
      }
    }
    if (hit) {
      for (const phrase of group) {
        matchedPhrases.push(phrase);
        for (const t of phrase.split(/\s+/)) {
          if (t.length >= 2 && !STOP_WORDS.has(t)) expanded.add(t);
        }
      }
    }
  }

  return { expandedTerms: Array.from(expanded), matchedPhrases: Array.from(new Set(matchedPhrases)) };
}

export function isValidStorefrontRelativePath(rawPath: unknown): boolean {
  const p = String(rawPath ?? '').trim();
  if (!p.startsWith('/') || p.startsWith('//') || p.length > 160) return false;
  if (p.includes('..') || p.includes('\\') || /\s/.test(p)) return false;
  return /^\/[a-z0-9/_-]+(?:#[a-z0-9_-]+)?$/i.test(p);
}

export function buildOfficialCitationUrl(relativePath: string): string {
  const clean = isValidStorefrontRelativePath(relativePath) ? relativePath.trim() : '/ho-tro';
  return `${STOREFRONT_PUBLIC_ORIGIN}${clean}`;
}

export async function ensureAiKnowledgeTable(db: D1Database): Promise<void> {
  if (db && typeof db === 'object' && _kbTableEnsuredDbs.has(db)) {
    return;
  }
  try {
    await db
      .prepare(`
        CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
          id TEXT PRIMARY KEY,
          source_doc TEXT NOT NULL,
          section_code TEXT NOT NULL DEFAULT '',
          canonical_path_vi TEXT NOT NULL,
          canonical_path_en TEXT NOT NULL,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          content_vi TEXT NOT NULL,
          content_en TEXT NOT NULL,
          keywords_ascii TEXT NOT NULL DEFAULT '',
          priority INTEGER NOT NULL DEFAULT 50,
          is_active INTEGER NOT NULL DEFAULT 1,
          is_custom INTEGER NOT NULL DEFAULT 0,
          content_hash TEXT NOT NULL DEFAULT '',
          updated_by TEXT DEFAULT 'system',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `)
      .run();
    let indexOk = true;
    await db
      .prepare('CREATE INDEX IF NOT EXISTS idx_ai_kb_active_doc ON ai_knowledge_chunks(is_active, source_doc, priority DESC)')
      .run()
      .catch((idxErr: any) => {
        indexOk = false;
        console.warn('[ai_kb] ensureAiKnowledgeTable CREATE INDEX failed:', String(idxErr?.message || idxErr));
      });
    if (indexOk && db && typeof db === 'object') {
      _kbTableEnsuredDbs.add(db);
    }
  } catch (tblErr: any) {
    console.warn('[ai_kb] ensureAiKnowledgeTable failed:', String(tblErr?.message || tblErr));
  }
}

export async function bumpAiKnowledgeEpoch(db: D1Database): Promise<string> {
  const nextEpoch = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  await setSettingD1(db, AI_KB_EPOCH_SETTING_KEY, nextEpoch).catch((epochErr: any) => {
    console.warn('[ai_kb] bumpAiKnowledgeEpoch setSettingD1 failed:', String(epochErr?.message || epochErr));
  });
  if (db && typeof db === 'object') {
    _kbCacheByDb.delete(db);
  }
  return nextEpoch;
}

function mapKnowledgeRow(r: any): AiKnowledgeChunkRecord {
  const rawDoc = String(r?.source_doc || 'custom').trim() as KnowledgeSourceDoc;
  const sourceDoc: KnowledgeSourceDoc = ALLOWED_KNOWLEDGE_SOURCE_DOCS.has(rawDoc) ? rawDoc : 'custom';
  return {
    id: String(r?.id || ''),
    source_doc: sourceDoc,
    section_code: String(r?.section_code || ''),
    canonical_path_vi: isValidStorefrontRelativePath(r?.canonical_path_vi) ? String(r.canonical_path_vi).trim() : '/ho-tro',
    canonical_path_en: isValidStorefrontRelativePath(r?.canonical_path_en) ? String(r.canonical_path_en).trim() : '/en/ho-tro',
    title_vi: String(r?.title_vi || ''),
    title_en: String(r?.title_en || ''),
    content_vi: String(r?.content_vi || ''),
    content_en: String(r?.content_en || ''),
    keywords_ascii: String(r?.keywords_ascii || ''),
    priority: Math.max(1, Math.min(100, Math.round(Number(r?.priority) || 50))),
    is_active: Number(r?.is_active ?? 1) === 1,
    is_custom: Number(r?.is_custom ?? 0) === 1,
    content_hash: String(r?.content_hash || ''),
    updated_by: String(r?.updated_by || 'system'),
    created_at: String(r?.created_at || ''),
    updated_at: String(r?.updated_at || ''),
  };
}

async function loadActiveKnowledgeChunks(db: D1Database): Promise<AiKnowledgeChunkRecord[]> {
  await ensureAiKnowledgeTable(db);
  const now = Date.now();
  const epochRaw = await getSettingD1<string | null>(db, AI_KB_EPOCH_SETTING_KEY, null, false).catch(() => null);
  const epoch = typeof epochRaw === 'string' && epochRaw ? epochRaw : 'v0';

  if (db && typeof db === 'object') {
    const cached = _kbCacheByDb.get(db);
    if (cached && cached.epoch === epoch && now - cached.fetchedAtMs < KB_CACHE_TTL_MS) {
      return cached.chunks;
    }
  }

  const res = await db
    .prepare(`
      SELECT
        id, source_doc, section_code, canonical_path_vi, canonical_path_en,
        title_vi, title_en, content_vi, content_en, keywords_ascii,
        priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
      FROM ai_knowledge_chunks
      WHERE is_active = 1
      ORDER BY priority DESC, id ASC
      LIMIT 1000
    `)
    .all<any>()
    .catch(() => ({ results: [] as any[] }));

  const rows = (res?.results || []).map(mapKnowledgeRow).filter((c) => c.id && (c.content_vi || c.content_en));
  const finalChunks = rows.length > 0 ? rows : COMPACT_CORE_FALLBACK_CHUNKS;

  if (db && typeof db === 'object') {
    _kbCacheByDb.set(db, { epoch, fetchedAtMs: now, chunks: finalChunks });
  }
  return finalChunks;
}

export async function retrieveKnowledgeChunks(
  db: D1Database,
  query: string,
  opts?: { lang?: 'vi' | 'en'; topK?: number; minScore?: number; sourceDoc?: string }
): Promise<{
  hits: RetrievedKnowledgeHit[];
  totalCorpusCount: number;
  usedFallbackCorpus: boolean;
}> {
  const lang: 'vi' | 'en' = opts?.lang === 'en' ? 'en' : 'vi';
  const topK = Math.max(1, Math.min(6, Number(opts?.topK) || 4));
  const minScore = Number.isFinite(Number(opts?.minScore)) ? Number(opts?.minScore) : 1.5;
  const sourceFilter = String(opts?.sourceDoc || '').trim().toLowerCase();

  const normalizedQuery = normalizeVietnameseSearchText(query);
  const baseTokens = tokenizeQuery(normalizedQuery);
  if (baseTokens.length === 0) {
    return { hits: [], totalCorpusCount: 0, usedFallbackCorpus: false };
  }

  const chunks = await loadActiveKnowledgeChunks(db);
  const usedFallbackCorpus = chunks === COMPACT_CORE_FALLBACK_CHUNKS;
  const filteredChunks =
    sourceFilter && sourceFilter !== 'all'
      ? chunks.filter((c) => c.source_doc === sourceFilter)
      : chunks;
  if (filteredChunks.length === 0) {
    return { hits: [], totalCorpusCount: chunks.length, usedFallbackCorpus };
  }

  const { expandedTerms, matchedPhrases } = expandQueryTerms(normalizedQuery, baseTokens);
  const baseTokenSet = new Set(baseTokens);

  // Build document representations & DF counts for BM25
  const docs = filteredChunks.map((chunk) => {
    const titleNorm = normalizeVietnameseSearchText(`${chunk.title_vi} ${chunk.title_en}`);
    const bodyNorm = normalizeVietnameseSearchText(`${chunk.content_vi} ${chunk.content_en} ${chunk.keywords_ascii}`);
    const titleTokenSet = new Set(titleNorm.split(/\s+/).filter(Boolean));
    const fullTokens = `${titleNorm} ${bodyNorm}`.split(/\s+/).filter(Boolean);
    const termFreq = new Map<string, number>();
    for (const tok of fullTokens) {
      termFreq.set(tok, (termFreq.get(tok) || 0) + 1);
    }
    return {
      chunk,
      titleNorm,
      titleTokenSet,
      bodyNorm,
      len: Math.max(1, fullTokens.length),
      termFreq,
    };
  });

  const N = docs.length;
  const avgDocLen = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, N);
  const docFreq = new Map<string, number>();
  for (const term of expandedTerms) {
    let df = 0;
    const allowSubstring = term.length >= 4;
    for (const d of docs) {
      if (d.termFreq.has(term) || (allowSubstring && (d.bodyNorm.includes(term) || d.titleNorm.includes(term)))) df++;
    }
    docFreq.set(term, df);
  }

  const k1 = 1.2;
  const b = 0.75;
  const scored: Array<{ chunk: AiKnowledgeChunkRecord; score: number }> = [];

  for (const d of docs) {
    let score = 0;
    for (const term of expandedTerms) {
      const df = docFreq.get(term) || 0;
      if (df === 0) continue;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const allowSubstring = term.length >= 4;
      const titleHit = d.titleTokenSet.has(term) || (allowSubstring && d.titleNorm.includes(term));
      const tf = d.termFreq.get(term) || (allowSubstring && (d.bodyNorm.includes(term) || d.titleNorm.includes(term)) ? 1 : 0);
      if (tf <= 0) continue;
      const isDirectQueryTerm = baseTokenSet.has(term);
      const weight = isDirectQueryTerm ? 1.0 : 0.45;
      const bm25 = idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (d.len / avgDocLen))));
      score += bm25 * weight;

      if (titleHit) {
        score += (isDirectQueryTerm ? 1.6 : 0.6);
      }
    }

    // Exact phrase & domain bigram bonuses
    for (const phrase of matchedPhrases) {
      if (phrase.includes(' ')) {
        if (d.titleNorm.includes(phrase)) score += 2.2;
        else if (d.bodyNorm.includes(phrase)) score += 1.1;
      }
    }

    // Small priority tie-breaker (up to +0.5)
    if (score > 0) {
      score += (d.chunk.priority / 100) * 0.5;
    }

    if (score >= minScore) {
      scored.push({ chunk: d.chunk, score: Math.round(score * 100) / 100 });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score || bItem.chunk.priority - a.chunk.priority);

  const hits: RetrievedKnowledgeHit[] = scored.slice(0, topK).map(({ chunk, score }) => {
    const title = lang === 'en' ? chunk.title_en || chunk.title_vi : chunk.title_vi || chunk.title_en;
    const rawBody = lang === 'en' ? chunk.content_en || chunk.content_vi : chunk.content_vi || chunk.content_en;
    const citationPath = lang === 'en' ? chunk.canonical_path_en || chunk.canonical_path_vi : chunk.canonical_path_vi;
    return {
      chunk_id: chunk.id,
      source_doc: chunk.source_doc,
      section_code: chunk.section_code,
      title: title.slice(0, 140),
      excerpt: rawBody.slice(0, 620),
      citation_path: citationPath,
      citation_url: buildOfficialCitationUrl(citationPath),
      score,
    };
  });

  return { hits, totalCorpusCount: chunks.length, usedFallbackCorpus };
}

export async function listKnowledgeChunksAdmin(
  db: D1Database,
  opts?: { sourceDoc?: string; q?: string; includeInactive?: boolean; limit?: number }
): Promise<{ chunks: AiKnowledgeChunkRecord[]; total: number; activeCount: number; customCount: number }> {
  await ensureAiKnowledgeTable(db);
  const limit = Math.max(1, Math.min(200, Number(opts?.limit) || 100));
  const sourceDoc = String(opts?.sourceDoc || '').trim();
  const hasDocFilter = Boolean(sourceDoc && sourceDoc !== 'ALL' && ALLOWED_KNOWLEDGE_SOURCE_DOCS.has(sourceDoc as KnowledgeSourceDoc));
  const includeInactive = opts?.includeInactive !== false;
  const searchNorm = normalizeVietnameseSearchText(opts?.q || '');

  const whereParts: string[] = [];
  const binds: any[] = [];
  if (hasDocFilter) {
    whereParts.push('source_doc = ?');
    binds.push(sourceDoc);
  }
  if (!includeInactive) {
    whereParts.push('is_active = 1');
  }
  const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

  const sqlLimit = searchNorm ? Math.max(limit, 500) : limit;
  const [rowsRes, statsRes] = await Promise.all([
    db
      .prepare(`
        SELECT
          id, source_doc, section_code, canonical_path_vi, canonical_path_en,
          title_vi, title_en, content_vi, content_en, keywords_ascii,
          priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
        FROM ai_knowledge_chunks
        ${whereClause}
        ORDER BY is_custom DESC, priority DESC, id ASC
        LIMIT ?
      `)
      .bind(...binds, sqlLimit)
      .all<any>()
      .catch(() => ({ results: [] as any[] })),
    db
      .prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as active_cnt,
          SUM(CASE WHEN is_custom = 1 THEN 1 ELSE 0 END) as custom_cnt
        FROM ai_knowledge_chunks
      `)
      .first<any>()
      .catch(() => null),
  ]);

  let chunks = (rowsRes?.results || []).map(mapKnowledgeRow);
  if (searchNorm) {
    chunks = chunks
      .filter((c) => {
        const hay = normalizeVietnameseSearchText(
          `${c.id} ${c.section_code} ${c.title_vi} ${c.title_en} ${c.content_vi} ${c.content_en} ${c.keywords_ascii}`
        );
        return hay.includes(searchNorm);
      })
      .slice(0, limit);
  }

  const hasStats = Boolean(statsRes && typeof statsRes === 'object');
  return {
    chunks,
    total: hasStats ? Number(statsRes.total ?? 0) : chunks.length,
    activeCount: hasStats ? Number(statsRes.active_cnt ?? 0) : chunks.filter((c) => c.is_active).length,
    customCount: hasStats ? Number(statsRes.custom_cnt ?? 0) : chunks.filter((c) => c.is_custom).length,
  };
}

export interface UpsertKnowledgeChunkInput {
  id?: string;
  mode?: 'create' | 'update';
  source_doc?: string;
  section_code?: string;
  canonical_path_vi: string;
  canonical_path_en?: string;
  title_vi: string;
  title_en?: string;
  content_vi: string;
  content_en?: string;
  keywords_ascii?: string;
  priority?: number;
  is_active?: boolean;
  is_custom?: boolean;
  updated_by?: string;
}

export async function upsertKnowledgeChunkAdmin(
  db: D1Database,
  input: UpsertKnowledgeChunkInput
): Promise<{ ok: boolean; chunk?: AiKnowledgeChunkRecord; error?: string; statusCode?: number }> {
  await ensureAiKnowledgeTable(db);

  const titleVi = String(input.title_vi || '').trim().slice(0, 180);
  const titleEn = String(input.title_en || titleVi).trim().slice(0, 180);
  const contentVi = String(input.content_vi || '').trim().slice(0, 2400);
  const contentEn = String(input.content_en || contentVi).trim().slice(0, 2400);
  if (!titleVi || !contentVi) {
    return { ok: false, error: 'Missing knowledge title or content (title_vi, content_vi).', statusCode: 400 };
  }

  const pathVi = String(input.canonical_path_vi || '/ho-tro').trim();
  const pathEn = String(input.canonical_path_en || (pathVi.startsWith('/en') ? pathVi : `/en${pathVi}`)).trim();
  if (!isValidStorefrontRelativePath(pathVi) || !isValidStorefrontRelativePath(pathEn)) {
    return {
      ok: false,
      error: 'Citation path must be a valid internal path starting with "/" (e.g., /chinh-sach-gia).',
      statusCode: 400,
    };
  }

  const rawSectionCode = String(input.section_code || 'Custom').trim().slice(0, 40);
  const rawKeywords = String(input.keywords_ascii || '').trim().slice(0, 500);

  // Defense against KB poisoning: scan ALL prompt-visible fields (including section_code & keywords_ascii) and block ANY detected severity
  const injCheck = detectPromptInjection(
    `${rawSectionCode}\n${titleVi}\n${titleEn}\n${contentVi}\n${contentEn}\n${rawKeywords}`,
    'PRODUCT_MOD'
  );
  if (injCheck.detected) {
    return {
      ok: false,
      error: `Knowledge content contains unsafe instruction patterns (${injCheck.flags.join(', ')}) and was rejected.`,
      statusCode: 400,
    };
  }

  const sectionCode = rawSectionCode.replace(/[<>]/g, '').trim().slice(0, 40) || 'Custom';
  const rawDoc = String(input.source_doc || 'custom').trim() as KnowledgeSourceDoc;
  const sourceDoc: KnowledgeSourceDoc = ALLOWED_KNOWLEDGE_SOURCE_DOCS.has(rawDoc) ? rawDoc : 'custom';
  const requestedId = String(input.id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);

  const existingRow = requestedId
    ? await db
        .prepare('SELECT id, is_custom, source_doc FROM ai_knowledge_chunks WHERE id = ? LIMIT 1')
        .bind(requestedId)
        .first<{ id: string; is_custom: number; source_doc: string }>()
        .catch(() => null)
    : null;

  if (input.mode === 'create' && existingRow) {
    return {
      ok: false,
      error: 'Knowledge entry ID already exists. Use PUT to update or leave id blank to create a new entry.',
      statusCode: 409,
    };
  }
  if (input.mode === 'update' && !existingRow) {
    return {
      ok: false,
      error: 'Knowledge entry to update was not found.',
      statusCode: 404,
    };
  }

  const cleanId = requestedId || `kb_custom_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const keywordsAscii = normalizeVietnameseSearchText(
    rawKeywords || `${titleVi} ${titleEn} ${sectionCode} ${sourceDoc}`
  ).slice(0, 500);
  const priority = Math.max(1, Math.min(100, Math.round(Number(input.priority ?? 65) || 65)));
  const isActive = input.is_active !== false ? 1 : 0;
  // Server-enforced ownership: POST creates custom chunks (`is_custom = 1`); PUT strictly preserves existing `is_custom`
  const isCustom =
    existingRow !== null
      ? Number(existingRow.is_custom) === 1
        ? 1
        : 0
      : input.mode === 'create'
        ? 1
        : input.is_custom !== undefined
          ? input.is_custom
            ? 1
            : 0
          : 1;
  const updatedBy = String(input.updated_by || 'Admin').trim().slice(0, 80);
  const nowIso = new Date().toISOString();

  // Compute deterministic content hash
  const hashBytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${titleVi}|${titleEn}|${contentVi}|${contentEn}|${pathVi}|${pathEn}`))
  );
  const contentHash = Array.from(hashBytes.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');

  await db
    .prepare(`
      INSERT INTO ai_knowledge_chunks (
        id, source_doc, section_code, canonical_path_vi, canonical_path_en,
        title_vi, title_en, content_vi, content_en, keywords_ascii,
        priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        source_doc = excluded.source_doc,
        section_code = excluded.section_code,
        canonical_path_vi = excluded.canonical_path_vi,
        canonical_path_en = excluded.canonical_path_en,
        title_vi = excluded.title_vi,
        title_en = excluded.title_en,
        content_vi = excluded.content_vi,
        content_en = excluded.content_en,
        keywords_ascii = excluded.keywords_ascii,
        priority = excluded.priority,
        is_active = excluded.is_active,
        is_custom = excluded.is_custom,
        content_hash = excluded.content_hash,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `)
    .bind(
      cleanId,
      sourceDoc,
      sectionCode,
      pathVi,
      pathEn,
      titleVi,
      titleEn,
      contentVi,
      contentEn,
      keywordsAscii,
      priority,
      isActive,
      isCustom,
      contentHash,
      updatedBy,
      nowIso,
      nowIso
    )
    .run();

  await bumpAiKnowledgeEpoch(db);

  const saved = await db
    .prepare(`
      SELECT
        id, source_doc, section_code, canonical_path_vi, canonical_path_en,
        title_vi, title_en, content_vi, content_en, keywords_ascii,
        priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
      FROM ai_knowledge_chunks WHERE id = ? LIMIT 1
    `)
    .bind(cleanId)
    .first<any>()
    .catch(() => null);

  return { ok: true, chunk: saved ? mapKnowledgeRow(saved) : undefined, statusCode: 200 };
}

export async function deleteKnowledgeChunkAdmin(
  db: D1Database,
  chunkId: string
): Promise<{ ok: boolean; deleted?: boolean; error?: string; statusCode?: number }> {
  await ensureAiKnowledgeTable(db);
  const cleanId = String(chunkId || '').trim();
  if (!cleanId) return { ok: false, error: 'Missing knowledge entry ID.', statusCode: 400 };

  const existing = await db
    .prepare('SELECT id, is_custom FROM ai_knowledge_chunks WHERE id = ? LIMIT 1')
    .bind(cleanId)
    .first<{ id: string; is_custom: number }>()
    .catch(() => null);

  if (!existing) {
    return { ok: false, error: 'Knowledge entry not found.', statusCode: 404 };
  }

  if (Number(existing.is_custom) === 1) {
    await db.prepare('DELETE FROM ai_knowledge_chunks WHERE id = ?').bind(cleanId).run();
  } else {
    // System-synced policy chunks are soft-disabled instead of hard-deleted so re-sync respects intent or admin can re-enable
    await db
      .prepare('UPDATE ai_knowledge_chunks SET is_active = 0, updated_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), cleanId)
      .run();
  }

  await bumpAiKnowledgeEpoch(db);
  return { ok: true, deleted: true, statusCode: 200 };
}
