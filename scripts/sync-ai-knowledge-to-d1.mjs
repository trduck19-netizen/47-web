#!/usr/bin/env node
/**
 * scripts/sync-ai-knowledge-to-d1.mjs
 *
 * Offline Knowledge Extractor & D1 Upserter for Universal Mall AI RAG (Wave 2 — Step 4).
 * Reads all 5 authoritative bilingual policy/FAQ modules in `src/data/` WITHOUT bundling
 * them into `dist/_worker.js` (preserves Lean Step 6 Worker budget <= 10 MiB).
 *
 * Usage:
 *   node --import tsx scripts/sync-ai-knowledge-to-d1.mjs --dry-run
 *   node --import tsx scripts/sync-ai-knowledge-to-d1.mjs --local
 *   cmd /c "set CLOUDFLARE_API_TOKEN=&& node --import tsx scripts/sync-ai-knowledge-to-d1.mjs --remote"
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  ALL_COMMERCE_POLICY_TYPES,
  buildCommercePolicyDocument,
  COMMERCE_POLICIES_CATALOG,
} from '../src/data/commercePoliciesData';
import { buildPrivacyPolicyDocument } from '../src/data/privacyPolicyData';
import { buildSellerRulesDocument } from '../src/data/sellerRulesData';
import { buildSupportCenterBundle } from '../src/data/supportCenterData';
import { buildTermsDocument } from '../src/data/termsOfServiceData';
import { normalizeVietnameseSearchText } from '../functions/services/ai_knowledge_service';

const DEFAULT_BRAND_VARS = {
  brandName: 'Pine Universal Mall',
  coreUnitName: 'Core',
  hotline: 'Universal Mall Online Support Channel (/ho-tro)',
  supportEmail: 'Support Center (/ho-tro)',
  zaloUrl: '',
  telegramUrl: '',
  siteUrl: 'https://universal-mall-shop.pages.dev',
};

function sanitizeRagChunkForStep8(text) {
  return String(text || '')
    .replace(/\bwcg_ai_usr_[*a-z0-9_]*/gi, 'Personal API Key (prefix wcg-ai-usr)')
    .replace(/\bwcg_ai_[*a-z0-9_]*/gi, 'Platform API Key (prefix wcg-ai)')
    .replace(/\s+/g, ' ')
    .trim();
}

function sqlQuote(val) {
  if (val === null || val === undefined) return 'NULL';
  return `'${String(val).replace(/'/g, "''")}'`;
}

function hashContent(parts) {
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
}

export function buildAllPlatformKnowledgeChunks() {
  const chunks = [];

  const pushChunk = ({
    id,
    source_doc,
    section_code,
    canonical_path_vi,
    canonical_path_en,
    title_vi,
    title_en,
    content_vi,
    content_en,
    priority,
  }) => {
    const cleanVi = sanitizeRagChunkForStep8(content_vi).slice(0, 2200);
    const cleanEn = sanitizeRagChunkForStep8(content_en).slice(0, 2200);
    if (!cleanVi && !cleanEn) return;
    const tVi = sanitizeRagChunkForStep8(title_vi).slice(0, 180);
    const tEn = sanitizeRagChunkForStep8(title_en || tVi).slice(0, 180);
    const keywords = normalizeVietnameseSearchText(`${tVi} ${tEn} ${section_code} ${source_doc}`).slice(0, 500);
    chunks.push({
      id,
      source_doc,
      section_code: String(section_code || '').slice(0, 40),
      canonical_path_vi,
      canonical_path_en,
      title_vi: tVi,
      title_en: tEn,
      content_vi: cleanVi,
      content_en: cleanEn,
      keywords_ascii: keywords,
      priority: Math.max(1, Math.min(100, Math.round(priority || 60))),
      content_hash: hashContent([tVi, tEn, cleanVi, cleanEn, canonical_path_vi, canonical_path_en]),
    });
  };

  // 1. Five Independent Commerce Policies (pricing, payment, delivery_refund, complaint, service_restrictions)
  for (const policyType of ALL_COMMERCE_POLICY_TYPES) {
    const meta = COMMERCE_POLICIES_CATALOG[policyType];
    const docVi = buildCommercePolicyDocument(policyType, 'vi', DEFAULT_BRAND_VARS);
    const docEn = buildCommercePolicyDocument(policyType, 'en', DEFAULT_BRAND_VARS);
    const pathVi = meta.canonicalPathVi;
    const pathEn = `/en${meta.aliasPaths?.[0] || meta.canonicalPathVi}`;

    for (let i = 0; i < docVi.articles.length; i++) {
      const aVi = docVi.articles[i];
      const aEn = docEn.articles[i] || aVi;
      const bodyVi = [aVi.summary, ...(aVi.clauses || []).map((c) => c.text)].filter(Boolean).join(' ');
      const bodyEn = [aEn.summary, ...(aEn.clauses || []).map((c) => c.text)].filter(Boolean).join(' ');
      pushChunk({
        id: `kb_policy_${policyType}_art_${aVi.index || i + 1}`,
        source_doc: policyType,
        section_code: `${docVi.pageTitle} - Section ${aVi.index || i + 1}`,
        canonical_path_vi: `${pathVi}#${aVi.id}`,
        canonical_path_en: `${pathEn}#${aEn.id}`,
        title_vi: aVi.title,
        title_en: aEn.title,
        content_vi: bodyVi,
        content_en: bodyEn,
        priority: policyType === 'delivery_refund' || policyType === 'payment' || policyType === 'complaint' ? 88 : 80,
      });
    }

    for (let i = 0; i < (docVi.faqs || []).length; i++) {
      const fVi = docVi.faqs[i];
      const fEn = (docEn.faqs || [])[i] || fVi;
      pushChunk({
        id: `kb_policy_${policyType}_faq_${i + 1}`,
        source_doc: policyType,
        section_code: `${docVi.pageTitle} FAQ #${i + 1}`,
        canonical_path_vi: pathVi,
        canonical_path_en: pathEn,
        title_vi: fVi.question,
        title_en: fEn.question,
        content_vi: fVi.answer,
        content_en: fEn.answer,
        priority: 82,
      });
    }
  }

  // 2. Support Center FAQs (18 practical buyer/seller/wallet/dispute/security Q&As)
  const supVi = buildSupportCenterBundle('vi', DEFAULT_BRAND_VARS);
  const supEn = buildSupportCenterBundle('en', DEFAULT_BRAND_VARS);
  for (let cIdx = 0; cIdx < supVi.categories.length; cIdx++) {
    const catVi = supVi.categories[cIdx];
    const catEn = supEn.categories[cIdx] || catVi;
    for (let qIdx = 0; qIdx < catVi.items.length; qIdx++) {
      const qVi = catVi.items[qIdx];
      const qEn = catEn.items[qIdx] || qVi;
      pushChunk({
        id: `kb_faq_${String(qVi.id || `${catVi.id}_${qIdx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        source_doc: 'support_faq',
        section_code: `FAQ - ${catVi.title}`,
        canonical_path_vi: '/ho-tro',
        canonical_path_en: '/en/ho-tro',
        title_vi: qVi.question,
        title_en: qEn.question,
        content_vi: qVi.answer,
        content_en: qEn.answer,
        priority: 90,
      });
    }
  }

  // 3. Seller Rules (8 sections)
  const srVi = buildSellerRulesDocument('vi', DEFAULT_BRAND_VARS);
  const srEn = buildSellerRulesDocument('en', DEFAULT_BRAND_VARS);
  for (let i = 0; i < srVi.articles.length; i++) {
    const aVi = srVi.articles[i];
    const aEn = srEn.articles[i] || aVi;
    pushChunk({
      id: `kb_seller_rules_${aVi.index || i + 1}`,
      source_doc: 'seller_rules',
      section_code: `Seller Rules - Section ${aVi.index || i + 1}`,
      canonical_path_vi: `/quy-dinh-ban-hang#${aVi.id}`,
      canonical_path_en: `/en/quy-dinh-ban-hang#${aEn.id}`,
      title_vi: aVi.title,
      title_en: aEn.title,
      content_vi: [aVi.summary, ...(aVi.clauses || []).map((c) => c.text)].filter(Boolean).join(' '),
      content_en: [aEn.summary, ...(aEn.clauses || []).map((c) => c.text)].filter(Boolean).join(' '),
      priority: 78,
    });
  }

  // 4. Privacy Policy (9 sections)
  const privVi = buildPrivacyPolicyDocument('vi', DEFAULT_BRAND_VARS);
  const privEn = buildPrivacyPolicyDocument('en', DEFAULT_BRAND_VARS);
  for (let i = 0; i < privVi.articles.length; i++) {
    const aVi = privVi.articles[i];
    const aEn = privEn.articles[i] || aVi;
    pushChunk({
      id: `kb_privacy_${aVi.index || i + 1}`,
      source_doc: 'privacy',
      section_code: `Privacy Policy - Section ${aVi.index || i + 1}`,
      canonical_path_vi: `/bao-mat#${aVi.id}`,
      canonical_path_en: `/en/bao-mat#${aEn.id}`,
      title_vi: aVi.title,
      title_en: aEn.title,
      content_vi: [aVi.summary, ...(aVi.clauses || []).map((c) => c.text)].filter(Boolean).join(' '),
      content_en: [aEn.summary, ...(aEn.clauses || []).map((c) => c.text)].filter(Boolean).join(' '),
      priority: 74,
    });
  }

  // 5. Terms of Service (22 articles)
  const tosVi = buildTermsDocument('vi', DEFAULT_BRAND_VARS);
  const tosEn = buildTermsDocument('en', DEFAULT_BRAND_VARS);
  for (let i = 0; i < tosVi.articles.length; i++) {
    const aVi = tosVi.articles[i];
    const aEn = tosEn.articles[i] || aVi;
    pushChunk({
      id: `kb_terms_${aVi.index || i + 1}`,
      source_doc: 'terms',
      section_code: `Terms of Service - Article ${aVi.index || i + 1}`,
      canonical_path_vi: `/dieu-khoan#${aVi.id}`,
      canonical_path_en: `/en/dieu-khoan#${aEn.id}`,
      title_vi: aVi.title,
      title_en: aEn.title,
      content_vi: [aVi.summary, ...(aVi.clauses || []).map((c) => c.text)].filter(Boolean).join(' '),
      content_en: [aEn.summary, ...(aEn.clauses || []).map((c) => c.text)].filter(Boolean).join(' '),
      priority: 72,
    });
  }

  return chunks;
}

export function generateKnowledgeSyncSql(chunks) {
  const nowIso = new Date().toISOString();
  const epochVal = `${Date.now()}_sync_${chunks.length}`;
  const statements = [];

  for (const c of chunks) {
    statements.push(`INSERT INTO ai_knowledge_chunks (
  id, source_doc, section_code, canonical_path_vi, canonical_path_en,
  title_vi, title_en, content_vi, content_en, keywords_ascii,
  priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
) VALUES (
  ${sqlQuote(c.id)}, ${sqlQuote(c.source_doc)}, ${sqlQuote(c.section_code)}, ${sqlQuote(c.canonical_path_vi)}, ${sqlQuote(c.canonical_path_en)},
  ${sqlQuote(c.title_vi)}, ${sqlQuote(c.title_en)}, ${sqlQuote(c.content_vi)}, ${sqlQuote(c.content_en)}, ${sqlQuote(c.keywords_ascii)},
  ${c.priority}, 1, 0, ${sqlQuote(c.content_hash)}, 'sync-script', ${sqlQuote(nowIso)}, ${sqlQuote(nowIso)}
) ON CONFLICT(id) DO UPDATE SET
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
  content_hash = excluded.content_hash,
  updated_by = excluded.updated_by,
  updated_at = excluded.updated_at
WHERE ai_knowledge_chunks.is_custom = 0 AND ai_knowledge_chunks.updated_by = 'sync-script';`);
  }

  statements.push(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_ai_kb_epoch_v1', ${sqlQuote(JSON.stringify(epochVal))}, ${sqlQuote(nowIso)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`
  );

  return statements.join('\n');
}

export function generateKnowledgeSyncBatches(chunks, batchSize = 25) {
  const nowIso = new Date().toISOString();
  const epochVal = `${Date.now()}_sync_${chunks.length}`;
  const batches = [];
  for (let i = 0; i < chunks.length; i += batchSize) {
    const slice = chunks.slice(i, i + batchSize);
    const stmts = slice.map(
      (c) => `INSERT INTO ai_knowledge_chunks (
  id, source_doc, section_code, canonical_path_vi, canonical_path_en,
  title_vi, title_en, content_vi, content_en, keywords_ascii,
  priority, is_active, is_custom, content_hash, updated_by, created_at, updated_at
) VALUES (
  ${sqlQuote(c.id)}, ${sqlQuote(c.source_doc)}, ${sqlQuote(c.section_code)}, ${sqlQuote(c.canonical_path_vi)}, ${sqlQuote(c.canonical_path_en)},
  ${sqlQuote(c.title_vi)}, ${sqlQuote(c.title_en)}, ${sqlQuote(c.content_vi)}, ${sqlQuote(c.content_en)}, ${sqlQuote(c.keywords_ascii)},
  ${c.priority}, 1, 0, ${sqlQuote(c.content_hash)}, 'sync-script', ${sqlQuote(nowIso)}, ${sqlQuote(nowIso)}
) ON CONFLICT(id) DO UPDATE SET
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
  content_hash = excluded.content_hash,
  updated_by = excluded.updated_by,
  updated_at = excluded.updated_at
WHERE ai_knowledge_chunks.is_custom = 0 AND ai_knowledge_chunks.updated_by = 'sync-script';`
    );
    batches.push(stmts.join('\n'));
  }
  batches.push(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_ai_kb_epoch_v1', ${sqlQuote(JSON.stringify(epochVal))}, ${sqlQuote(nowIso)}) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`
  );
  return batches;
}

function main() {
  const args = process.argv.slice(2);
  const isRemote = args.includes('--remote');
  const isLocal = args.includes('--local');
  const useOAuth = args.includes('--use-oauth');
  const isDryRun = args.includes('--dry-run') || (!isRemote && !isLocal);

  const chunks = buildAllPlatformKnowledgeChunks();
  const byDoc = {};
  for (const c of chunks) {
    byDoc[c.source_doc] = (byDoc[c.source_doc] || 0) + 1;
  }
  const sql = generateKnowledgeSyncSql(chunks);
  const batches = generateKnowledgeSyncBatches(chunks, 25);

  console.log(`[AI-KB-SYNC] Mode=${isRemote ? 'REMOTE' : isLocal ? 'LOCAL' : 'DRY_RUN'} totalChunks=${chunks.length} batches=${batches.length} sqlBytes=${Buffer.byteLength(sql, 'utf8')}`);
  console.log(`[AI-KB-SYNC] Breakdown=${JSON.stringify(byDoc)}`);

  if (isDryRun) {
    console.log('AI_KB_SYNC_EXIT=0');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wcg-ai-kb-sync-'));
  try {
    const env = { ...process.env };
    if (useOAuth) {
      delete env.CLOUDFLARE_API_TOKEN;
    }
    const modeFlag = isRemote ? '--remote' : '--local';
    for (let idx = 0; idx < batches.length; idx++) {
      const sqlFile = path.join(tmpDir, `sync_ai_kb_batch_${idx + 1}.sql`);
      fs.writeFileSync(sqlFile, `${batches[idx]}\n`, 'utf8');
      console.log(`[AI-KB-SYNC] Applying batch ${idx + 1}/${batches.length} (${Buffer.byteLength(batches[idx], 'utf8')} bytes)...`);
      const wranglerArgs = ['-y', 'wrangler', 'd1', 'execute', '47webdanganh', modeFlag, '-y', `--file=${sqlFile}`];
      const res =
        process.platform === 'win32'
          ? spawnSync('cmd', ['/c', 'npx', ...wranglerArgs], { env, encoding: 'utf8', timeout: 60000 })
          : spawnSync('npx', wranglerArgs, { env, encoding: 'utf8', timeout: 60000 });
      if (res.stdout) process.stdout.write(res.stdout);
      if (res.stderr) process.stderr.write(res.stderr);
      if (res.status !== 0) {
        throw new Error(`wrangler d1 execute batch ${idx + 1}/${batches.length} exited with ${res.status}`);
      }
    }
    console.log('AI_KB_SYNC_EXIT=0');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main();
}
