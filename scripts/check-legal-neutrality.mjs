#!/usr/bin/env node
/**
 * scripts/check-legal-neutrality.mjs
 *
 * Permanent repository guardrail enforcing EU & Global legal neutrality:
 * - Zero Vietnam-specific laws, decrees, circulars, statutes, or article citations
 * - Zero Vietnam government agency, portal, license, or court lock-in in user-facing copy/legal docs
 * - Zero Vietnam-exclusive legal/geographic claims in legal data modules, SSR legal SEO,
 *   AI KB fallback prose, and non-allowlisted 6-language locale values
 *
 * Exports:
 *   - FORBIDDEN_LEGAL_PATTERNS
 *   - scanProseForLegalNeutrality(text, options)
 *   - runLegalNeutralityCheck(options)
 *
 * Usage:
 *   node scripts/check-legal-neutrality.mjs
 *   node scripts/check-legal-neutrality.mjs --json
 *   node scripts/check-legal-neutrality.mjs --summary
 *   node scripts/check-legal-neutrality.mjs --scope=legal-core
 *   node scripts/check-legal-neutrality.mjs --scope=all
 *   node scripts/check-legal-neutrality.mjs --scope=src/data/privacyPolicyData.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_REPO_ROOT = process.cwd();

// Legal data modules (strict prose rules including regional-courier & currency exclusivity)
const LEGAL_DATA_FILES = [
  'src/data/termsOfServiceData.ts',
  'src/data/privacyPolicyData.ts',
  'src/data/sellerRulesData.ts',
  'src/data/commercePoliciesData.ts',
  'src/data/supportCenterData.ts',
  'src/data/legalTypes.ts',
];

// Edge SSR SEO & AI KB fallback files (strict legal prose rules with narrow technical allowlists)
const LEGAL_SEO_AND_KB_FILES = [
  'functions/routes/seo_entity_resolvers.ts',
  'functions/services/ai_knowledge_service.ts',
  'functions/api/legal/terms-config.ts',
  'scripts/sync-ai-knowledge-to-d1.mjs',
];

// Legal UI, Brand/Compliance runtime & Admin/Config files
const LEGAL_UI_AND_BRAND_FILES = [
  'src/components/mall/MallFooter.tsx',
  'src/utils/brandRuntime.ts',
  'functions/services/brand_service.ts',
  'src/admin/modules/BrandIdentityModule.tsx',
  'src/admin/modules/ContentCMSModule.tsx',
  'src/i18n/storefrontMultilangText.ts',
  'src/config/sellerIndustries.ts',
];

const LEGAL_COMPONENTS_DIR = 'src/components/legal';
const ROOT_LOCALE_FILES = [
  'src/locales/vi.json',
  'src/locales/en.json',
  'src/locales/zh.json',
  'src/locales/lo.json',
  'src/locales/th.json',
  'src/locales/ru.json',
];
const LOCALE_PACKS_DIR = 'src/locales/packs';
const FUNCTIONS_LOCALES_DIR = 'functions/locales';

// All non-ASCII patterns use Unicode escapes so this script passes `check:no-vietnamese` with 0 hits.
// Boundary helpers for Unicode words (since JS `\b` only recognizes ASCII [A-Za-z0-9_]).
const VI_WORD_LEFT = '(?<![A-Za-z\\u00c0-\\u1ef90-9])';
const VI_WORD_RIGHT = '(?![A-Za-z\\u00c0-\\u1ef90-9])';

/**
 * Pattern definitions grouped by compliance category:
 *  - `laws_statutes`: Specific country laws, decrees, circulars, statutes, article citations
 *  - `vn_agencies`: Vietnam government agencies, portals, licenses, courts
 *  - `vn_geo_claims`: Vietnam-exclusive geographic/jurisdictional claims
 *  - `vn_legal_exclusivity`: Regional-only courier/currency exclusivity inside legal docs & legal SEO
 */
export const FORBIDDEN_LEGAL_PATTERNS = [
  // === Group 1: Specific laws, decrees, circulars, statutes, articles ===
  {
    id: 'law_decree_en',
    group: 'laws_statutes',
    label: 'Decree',
    regex: /\bDecree\b/i,
  },
  {
    id: 'law_nghi_dinh_vi',
    group: 'laws_statutes',
    label: 'Nghi dinh (VI decree)',
    regex: new RegExp(`${VI_WORD_LEFT}Ngh\\u1ecb\\s+\\u0111\\u1ecbnh${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'law_nd_cp',
    group: 'laws_statutes',
    label: 'ND-CP',
    regex: new RegExp(`${VI_WORD_LEFT}N(?:\\u0110|D)-CP${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'law_circular_en',
    group: 'laws_statutes',
    label: 'Regulatory Circular citation',
    regex: /\b(?:Circular\s+(?:No\.?\s*)?\d+|(?:Ministry|Government|MOIT)\s+Circular|TT-(?:BCT|BTTTT|BTC|NHNN))\b/i,
  },
  {
    id: 'law_thong_tu_vi',
    group: 'laws_statutes',
    label: 'Thong tu (VI circular)',
    regex: new RegExp(`${VI_WORD_LEFT}Th\\u00f4ng\\s+t\\u01b0${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'law_decree_numbers',
    group: 'laws_statutes',
    label: 'Vietnam decree number (13/2023, 52/2013, 85/2021, 98/2020, 17/2022, 147/2024, 117/2025)',
    regex: /\b(?:13\/2023|52\/2013|85\/2021|98\/2020|17\/2022|147\/2024|117\/2025)\b/,
  },
  {
    id: 'law_penal_civil_code_en',
    group: 'laws_statutes',
    label: 'Penal Code / Civil Code',
    regex: /\b(?:Penal\s+Code|Civil\s+Code)\b/i,
  },
  {
    id: 'law_bo_luat_vi',
    group: 'laws_statutes',
    label: 'Bo luat (VI legal code)',
    regex: new RegExp(`${VI_WORD_LEFT}B\\u1ed9\\s+lu\\u1eadt${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'law_penal_articles_en',
    group: 'laws_statutes',
    label: 'Article 174/175/291',
    regex: /\b(?:Article|Art\.)\s*(?:174|175|291)\b/i,
  },
  {
    id: 'law_dieu_articles_vi',
    group: 'laws_statutes',
    label: 'Dieu 174/175/291',
    regex: new RegExp(`${VI_WORD_LEFT}\\u0110i\\u1ec1u\\s+(?:174|175|291)\\b`, 'i'),
  },
  {
    id: 'law_cybersecurity_en',
    group: 'laws_statutes',
    label: 'Cybersecurity Law',
    regex: /\bCybersecurity\s+Law\b/i,
  },
  {
    id: 'law_luat_an_ninh_vi',
    group: 'laws_statutes',
    label: 'Luat An ninh',
    regex: new RegExp(`${VI_WORD_LEFT}Lu\\u1eadt\\s+An\\s+ninh${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'law_pdpl_pdpd_bvdlcn',
    group: 'laws_statutes',
    label: 'Personal Data Protection Law / PDPL / PDPD / BVDLCN',
    regex: /\b(?:Personal\s+Data\s+Protection\s+Law|PDPL|PDPD|BVDLCN)\b/i,
  },
  {
    id: 'law_luat_bvdl_vi',
    group: 'laws_statutes',
    label: 'Luat Bao ve du lieu',
    regex: new RegExp(
      `${VI_WORD_LEFT}Lu\\u1eadt\\s+B\\u1ea3o\\s+v\\u1ec7\\s+d\\u1eef\\s+li\\u1ec7u${VI_WORD_RIGHT}`,
      'i'
    ),
  },
  {
    id: 'law_decree_zh',
    group: 'laws_statutes',
    label: 'ZH decree (faling)',
    regex: /\u6cd5\u4ee4/,
  },
  {
    id: 'law_decree_ru',
    group: 'laws_statutes',
    label: 'RU decree (ukaz, exact Russian declensions only)',
    regex:
      /(?<![\u0400-\u04ff])\u0443\u043a\u0430\u0437(?:\u0430|\u0443|\u043e\u043c|\u0435|\u044b|\u043e\u0432|\u0430\u043c|\u0430\u043c\u0438|\u0430\u0445)?(?![\u0400-\u04ff])/i,
  },
  {
    id: 'law_decree_th',
    group: 'laws_statutes',
    label: 'TH royal decree',
    regex: /\u0e1e\u0e23\u0e30\u0e23\u0e32\u0e0a\u0e01\u0e24\u0e29\u0e0e\u0e35\u0e01\u0e32/,
  },
  {
    id: 'law_decree_lo',
    group: 'laws_statutes',
    label: 'LO decree/ordinance',
    regex: /\u0ea5\u0eb1\u0e94\u0e96\u0eb0\u0e9a\u0eb1\u0e99\u0e8d\u0eb1\u0e94|\u0e94(?:\u0eb3|\u0ecd\u0eb2)\u0ea5\u0eb1\u0e94/,
  },

  // === Group 2: Vietnam agencies, licenses, portals, courts ===
  {
    id: 'agency_moit',
    group: 'vn_agencies',
    label: 'MOIT',
    // Case-insensitive in prose & JSON values; uppercase standalone word in TS/MJS code
    // (permits internal backward-compatible identifiers like moitStatus, BrandMoitStatus, data-moit-official-badge).
    regex: /\bMOIT\b/i,
    codeRegex: /\bMOIT\b/,
  },
  {
    id: 'agency_bo_cong_thuong_vi',
    group: 'vn_agencies',
    label: 'Bo Cong Thuong',
    regex: new RegExp(`${VI_WORD_LEFT}B\\u1ed9\\s+C\\u00f4ng\\s+Th\\u01b0\\u01a1ng${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'agency_ministry_trade_en',
    group: 'vn_agencies',
    label: 'Ministry of Industry and Trade',
    regex: /\bMinistry\s+of\s+Industry\s+and\s+Trade\b/i,
  },
  {
    id: 'agency_online_gov_vn',
    group: 'vn_agencies',
    label: 'online.gov.vn',
    regex: /online\.gov\.vn/i,
  },
  {
    id: 'agency_g1_g234',
    group: 'vn_agencies',
    label: 'G1/G234 or G1/G2 license',
    regex: /\bG1\/G2(?:34)?\b/i,
  },
  {
    id: 'agency_btttt_abei_ptth',
    group: 'vn_agencies',
    label: 'BTTTT / ABEI / PTTH&TTDT / BVHTTDL',
    regex: /\b(?:BTTTT|ABEI|BVHTTDL)\b|PTTH&TT(?:D|\u0110)T/i,
  },
  {
    id: 'agency_ncsc_vneid_viac',
    group: 'vn_agencies',
    label: 'NCSC / VNeID / VIAC',
    regex: /\b(?:NCSC|VNeID|VIAC)\b/i,
  },
  {
    id: 'agency_cccd_cmnd_dkkd',
    group: 'vn_agencies',
    label: 'CCCD / CMND / DKKD',
    regex: new RegExp(
      `\\b(?:CCCD|CMND)\\b|${VI_WORD_LEFT}\\u0110KKD${VI_WORD_RIGHT}`,
      'i'
    ),
  },
  {
    id: 'agency_so_ke_hoach_vi',
    group: 'vn_agencies',
    label: 'So Ke hoach',
    regex: new RegExp(`${VI_WORD_LEFT}S\\u1edf\\s+K\\u1ebf\\s+ho\\u1ea1ch${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'agency_peoples_court_sr_chxhcn',
    group: 'vn_agencies',
    label: "People's Court / Socialist Republic / CHXHCN",
    regex: /\bPeople['\u2019]s\s+Court\b|\bSocialist\s+Republic\b|\bCHXHCN\b/i,
  },
  {
    id: 'agency_moit_zh',
    group: 'vn_agencies',
    label: 'ZH Ministry of Industry and Trade',
    regex: /\u5de5\u4e1a\u8d38\u6613\u90e8/,
  },
  {
    id: 'agency_moit_ru',
    group: 'vn_agencies',
    label: 'RU MOIT',
    regex: /(?<![\u0400-\u04ff])\u041c\u041e\u0418\u0422(?![\u0400-\u04ff])/i,
  },
  {
    id: 'agency_moit_th',
    group: 'vn_agencies',
    label: 'TH Ministry of Industry',
    regex: /\u0e01\u0e23\u0e30\u0e17\u0e23\u0e27\u0e07\u0e2d\u0e38\u0e15\u0e2a\u0e32\u0e2b\u0e01\u0e23\u0e23\u0e21/,
  },
  {
    id: 'agency_moit_lo',
    group: 'vn_agencies',
    label: 'LO Ministry of Industry and Commerce',
    regex: /\u0e81\u0eb0\u0e8a\u0ea7\u0e87\u0ead\u0eb8\u0e94\u0eaa\u0eb2\u0eab\u0eb0\u0e81(?:\u0eb3|\u0ecd\u0eb2)/,
  },

  // === Group 3: Vietnam-exclusive legal/geographic claims ===
  {
    id: 'geo_vietnam_en',
    group: 'vn_geo_claims',
    label: 'Vietnam',
    regex: /\bVietnam\b/i,
  },
  {
    id: 'geo_viet_nam_vi',
    group: 'vn_geo_claims',
    label: 'Viet Nam (VI)',
    regex: new RegExp(`${VI_WORD_LEFT}Vi\\u1ec7t\\s+Nam${VI_WORD_RIGHT}`, 'i'),
  },
  {
    id: 'geo_vietnamese_prose',
    group: 'vn_geo_claims',
    label: 'Vietnamese (in legal docs / SEO / non-allowlisted prose)',
    regex: /\bVietnamese\b/i,
    legalProseOrNonAllowlistedOnly: true,
  },
  {
    id: 'geo_vietnam_zh',
    group: 'vn_geo_claims',
    label: 'ZH Vietnam',
    regex: /\u8d8a\u5357/,
  },
  {
    id: 'geo_vietnam_ru',
    group: 'vn_geo_claims',
    label: 'RU Vietnam',
    regex: /\u0412\u044c\u0435\u0442\u043d\u0430\u043c/i,
  },
  {
    id: 'geo_vietnam_th',
    group: 'vn_geo_claims',
    label: 'TH Vietnam',
    regex: /\u0e40\u0e27\u0e35\u0e22\u0e14\u0e19\u0e32\u0e21/,
  },
  {
    id: 'geo_vietnam_lo',
    group: 'vn_geo_claims',
    label: 'LO Vietnam',
    regex: /\u0eab\u0ea7\u0ebd\u0e94\u0e99\u0eb2\u0ea1/,
  },
  {
    id: 'geo_vn_cities',
    group: 'vn_geo_claims',
    label: 'Hanoi / Ho Chi Minh / Quan 1 / District 1',
    regex: new RegExp(
      `\\bHanoi\\b|${VI_WORD_LEFT}H\\u00e0\\s+N\\u1ed9i${VI_WORD_RIGHT}|\\bHo\\s+Chi\\s+Minh\\b|${VI_WORD_LEFT}H\\u1ed3\\s+Ch\\u00ed\\s+Minh${VI_WORD_RIGHT}|${VI_WORD_LEFT}Qu\\u1eadn\\s+1(?![0-9])|\\bDistrict\\s+1\\b`,
      'i'
    ),
  },
  {
    id: 'geo_gio_viet_nam',
    group: 'vn_geo_claims',
    label: 'Gio Viet Nam (Vietnam Time)',
    regex: new RegExp(`${VI_WORD_LEFT}Gi\\u1edd\\s+Vi\\u1ec7t\\s+Nam${VI_WORD_RIGHT}`, 'i'),
  },

  // === Group 3b: Regional-only courier/currency claims inside legal docs & legal SEO ===
  {
    id: 'legal_excl_couriers_currency',
    group: 'vn_legal_exclusivity',
    label: 'GHTK / Viettel Post / 0 VND / Vietnamese Dong in legal docs or legal SEO',
    regex: /\b(?:GHTK|Viettel\s+Post|0\s*VND|Vietnamese\s+Dong)\b/i,
    strictLegalOnly: true,
  },
];

// Explicit narrow allowlist for JSON locale LEAF keys (ONLY for `vn_geo_claims` group — NEVER for `laws_statutes` or `vn_agencies`!).
const ALLOWED_LOCALE_GEO_LEAF_KEYS = new Set([
  'botLangVi',
  'welcomeViLabel',
  'titleVi',
  'titleViLabel',
  'descriptionVi',
  'badgeVi',
  'imageAltVi',
  'imageAltViPlaceholder',
  'placeholderTitleVi',
  'altTextVi',
  'switchLang',
  'bannerViLabel',
  'taglineViLabel',
  'descViLabel',
  'fieldTitleVi',
  'bundleTitleVi',
  'warrantyViLabel',
  'kbFieldTitleVi',
  'kbFieldContentVi',
  'cms_phAddendumVi',
  'trmArchitectureHint',
  'ordCarrierVnpost',
  'langVi',
  'langName_vi',
  'vietnamese',
  'vi',
]);

// Key path prefixes where `vn_geo_claims` allowlisting is strictly forbidden (except taglineViLabel bilingual input label)
const NEVER_ALLOWLIST_LOCALE_PREFIXES = [
  'legalIdentity.',
  'termsPage.',
  'privacyPage.',
  'sellerRulesPage.',
  'commercePolicies.',
  'supportCenterPage.',
  'shopRisk.',
  'footer.',
  'mall.footer.',
  'hero.',
];

// Explicit footer/legal locale keys that must also reject `0 VND`
const ZERO_VND_FORBIDDEN_LOCALE_KEYS = new Set(['mall.footer.peerMarketLink']);

function normalizeRel(rootDir, absPath) {
  return path.relative(rootDir, absPath).replace(/\\/g, '/');
}

function isStrictLegalFile(relPath) {
  return (
    relPath.startsWith('src/data/') ||
    relPath === 'functions/routes/seo_entity_resolvers.ts' ||
    relPath === 'functions/services/ai_knowledge_service.ts' ||
    relPath === 'functions/api/legal/terms-config.ts' ||
    relPath === 'scripts/sync-ai-knowledge-to-d1.mjs'
  );
}

function isAllowedLocaleGeoKey(keyPath, leafKey) {
  if (keyPath === 'brandIdentity.taglineViLabel') return true;
  if (keyPath.startsWith('brandIdentity.')) return false;
  for (const prefix of NEVER_ALLOWLIST_LOCALE_PREFIXES) {
    if (keyPath.startsWith(prefix)) return false;
  }
  if (ALLOWED_LOCALE_GEO_LEAF_KEYS.has(leafKey)) return true;
  if (/^spBank[A-Z]/.test(leafKey)) return true;
  if (/^(?:titleVi|descriptionVi|badgeVi|imageAltVi)/.test(leafKey)) return true;
  return false;
}

/**
 * Narrow technical line-level allowlist for non-legal code lines inside TS/TSX/MJS files.
 * Never suppresses `laws_statutes` or `vn_agencies` hits.
 */
function isAllowedTechnicalCodeLine(relPath, lineText, rule) {
  if (rule.group === 'laws_statutes' || rule.group === 'vn_agencies') {
    return false;
  }

  // Canonical route slugs / language metadata (supports both JS and JSON-LD quoted keys)
  if (/"?availableLanguage"?\s*:/.test(lineText)) return true;
  if (/\b(?:normalizeVietnamese|removeVietnamese|stripVietnamese)[A-Za-z0-9_]*/.test(lineText)) {
    return true;
  }

  // Technical i18n comments in multilang helper & AI search normalizer (not user-facing prose)
  if (
    rule.id === 'geo_vietnamese_prose' &&
    (relPath === 'src/i18n/storefrontMultilangText.ts' ||
      relPath === 'functions/services/ai_knowledge_service.ts') &&
    /^\s*(?:\/\/|\*)/.test(lineText)
  ) {
    return true;
  }

  // Search synonym table & ascii keyword index in AI knowledge service (not user-facing prose)
  if (
    relPath === 'functions/services/ai_knowledge_service.ts' &&
    rule.id === 'legal_excl_couriers_currency' &&
    (/^\s*\[['"]ship['"]/.test(lineText) || /^\s*keywords_ascii\s*:/.test(lineText))
  ) {
    return true;
  }

  return false;
}

/**
 * Scans arbitrary rendered prose (legal documents, offline HTML, RAG chunks) for forbidden patterns.
 * Applies ALL pattern groups strictly with zero code-identifier exemptions.
 */
export function scanProseForLegalNeutrality(text, options = {}) {
  const label = options.label || 'prose';
  const raw = String(text || '');
  const violations = [];
  for (const rule of FORBIDDEN_LEGAL_PATTERNS) {
    const match = raw.match(rule.regex);
    if (match) {
      const idx = match.index ?? 0;
      const start = Math.max(0, idx - 40);
      const end = Math.min(raw.length, idx + match[0].length + 60);
      violations.push({
        label,
        group: rule.group,
        ruleId: rule.id,
        match: match[0],
        preview: raw.slice(start, end).replace(/\s+/g, ' ').trim(),
      });
    }
  }
  return violations;
}

function buildLineIndexMap(rawText) {
  const lines = rawText.split(/\r?\n/);
  const map = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*"([^"]+)"\s*:/);
    if (m) {
      if (!map.has(m[1])) map.set(m[1], []);
      map.get(m[1]).push(i + 1);
    }
  }
  return map;
}

function scanJsonLocaleFile(relPath, rawText) {
  const violations = [];
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    violations.push({
      file: relPath,
      line: 1,
      key: '(json-parse)',
      group: 'laws_statutes',
      ruleId: 'invalid_json',
      match: err?.message || 'JSON parse error',
      preview: 'Invalid JSON syntax',
    });
    return violations;
  }

  const lineIndex = buildLineIndexMap(rawText);
  const keyCursor = new Map();

  function resolveApproxLine(leafKey) {
    const list = lineIndex.get(leafKey);
    if (!list || list.length === 0) return 1;
    const idx = keyCursor.get(leafKey) || 0;
    keyCursor.set(leafKey, idx + 1);
    return list[Math.min(idx, list.length - 1)];
  }

  function walk(node, prefix, leafKey) {
    if (typeof node === 'string') {
      const line = resolveApproxLine(leafKey);
      const val = node;
      const allowGeo = isAllowedLocaleGeoKey(prefix, leafKey);

      for (const rule of FORBIDDEN_LEGAL_PATTERNS) {
        if (rule.strictLegalOnly) {
          // Enforce `0 VND` on explicitly protected footer/legal locale keys
          if (ZERO_VND_FORBIDDEN_LOCALE_KEYS.has(prefix) && /\b0\s*VND\b/i.test(val)) {
            violations.push({
              file: relPath,
              line,
              key: prefix,
              group: rule.group,
              ruleId: rule.id,
              match: (val.match(/\b0\s*VND\b/i) || ['0 VND'])[0],
              preview: val.slice(0, 140),
            });
          }
          continue;
        }
        if (rule.group === 'vn_geo_claims' && allowGeo) {
          continue;
        }
        const m = val.match(rule.regex);
        if (m) {
          violations.push({
            file: relPath,
            line,
            key: prefix,
            group: rule.group,
            ruleId: rule.id,
            match: m[0],
            preview: val.slice(0, 140),
          });
        }
      }
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walk(node[i], `${prefix}[${i}]`, leafKey);
      }
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        walk(v, prefix ? `${prefix}.${k}` : k, k);
      }
    }
  }

  walk(parsed, '', '');
  return violations;
}

function scanCodeFile(relPath, rawText) {
  const violations = [];
  const strictLegal = isStrictLegalFile(relPath);
  const lines = rawText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    for (const rule of FORBIDDEN_LEGAL_PATTERNS) {
      if (rule.strictLegalOnly && !strictLegal) continue;
      if (isAllowedTechnicalCodeLine(relPath, lineText, rule)) continue;

      const activeRegex = rule.codeRegex || rule.regex;
      const m = lineText.match(activeRegex);
      if (m) {
        violations.push({
          file: relPath,
          line: i + 1,
          group: rule.group,
          ruleId: rule.id,
          match: m[0],
          preview: lineText.trim().slice(0, 140),
        });
      }
    }
  }
  return violations;
}

function collectScopeFiles(rootDir, scope = 'all') {
  const out = new Set();

  const addIfExists = (rel) => {
    const abs = path.resolve(rootDir, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      out.add(normalizeRel(rootDir, abs));
    }
  };

  const addDirFiles = (relDir, extFilter) => {
    const absDir = path.resolve(rootDir, relDir);
    if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return;
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        addDirFiles(normalizeRel(rootDir, full), extFilter);
      } else if (entry.isFile() && extFilter.test(entry.name)) {
        out.add(normalizeRel(rootDir, full));
      }
    }
  };

  if (scope === 'legal-core' || scope === 'all') {
    for (const f of LEGAL_DATA_FILES) addIfExists(f);
    for (const f of LEGAL_SEO_AND_KB_FILES) addIfExists(f);
    for (const f of LEGAL_UI_AND_BRAND_FILES) addIfExists(f);
    addDirFiles(LEGAL_COMPONENTS_DIR, /\.(?:ts|tsx)$/);

    if (scope === 'all') {
      for (const f of ROOT_LOCALE_FILES) addIfExists(f);
      addDirFiles(LOCALE_PACKS_DIR, /\.json$/);
      addDirFiles(FUNCTIONS_LOCALES_DIR, /\.json$/);
    }
  } else {
    // Explicit comma-separated custom paths (supports isolated synthetic temp fixtures)
    for (const item of String(scope)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      const abs = path.isAbsolute(item) ? item : path.resolve(rootDir, item);
      if (!fs.existsSync(abs)) continue;
      const st = fs.statSync(abs);
      if (st.isFile()) {
        out.add(path.isAbsolute(item) ? abs : normalizeRel(rootDir, abs));
      } else if (st.isDirectory()) {
        addDirFiles(abs, /\.(?:ts|tsx|mjs|cjs|js|json)$/);
      }
    }
  }

  return Array.from(out).sort();
}

export function runLegalNeutralityCheck(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_REPO_ROOT);
  const scope = options.scope || 'all';
  const filesToScan = collectScopeFiles(rootDir, scope);

  const violations = [];
  const violatingFileSet = new Set();
  const byGroup = {
    laws_statutes: 0,
    vn_agencies: 0,
    vn_geo_claims: 0,
    vn_legal_exclusivity: 0,
  };

  for (const relOrAbs of filesToScan) {
    const abs = path.isAbsolute(relOrAbs) ? relOrAbs : path.join(rootDir, relOrAbs);
    const displayPath = path.isAbsolute(relOrAbs) ? relOrAbs.replace(/\\/g, '/') : relOrAbs;
    let text;
    try {
      text = fs.readFileSync(abs, 'utf8');
    } catch {
      continue;
    }

    const fileHits = displayPath.endsWith('.json')
      ? scanJsonLocaleFile(displayPath, text)
      : scanCodeFile(displayPath, text);

    if (fileHits.length > 0) {
      violatingFileSet.add(displayPath);
      for (const hit of fileHits) {
        violations.push(hit);
        byGroup[hit.group] = (byGroup[hit.group] || 0) + 1;
      }
    }
  }

  return {
    ok: violations.length === 0,
    scope,
    scannedFiles: filesToScan.length,
    violatingFiles: violatingFileSet.size,
    totalViolations: violations.length,
    byGroup,
    violations,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const asSummary = args.includes('--summary');
  const scopeArg = args.find((a) => a.startsWith('--scope='));
  const rootArg = args.find((a) => a.startsWith('--root='));
  const maxListArg = args.find((a) => a.startsWith('--max-list='));

  const scope = scopeArg ? scopeArg.slice('--scope='.length).trim() || 'all' : 'all';
  const rootDir = rootArg ? rootArg.slice('--root='.length).trim() : DEFAULT_REPO_ROOT;
  const maxList = maxListArg ? Number.parseInt(maxListArg.slice('--max-list='.length), 10) || 40 : 40;

  const result = runLegalNeutralityCheck({ rootDir, scope });

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          ...result,
          violations: asSummary ? undefined : result.violations,
        },
        null,
        2
      )
    );
  } else if (result.ok) {
    console.log(
      `[check:legal-neutrality] PASS scope=${result.scope} scannedFiles=${result.scannedFiles} violatingFiles=0 totalViolations=0`
    );
  } else {
    console.error(
      `[check:legal-neutrality] FAIL scope=${result.scope} scannedFiles=${result.scannedFiles} violatingFiles=${result.violatingFiles} totalViolations=${result.totalViolations} byGroup=${JSON.stringify(result.byGroup)}`
    );
    if (!asSummary) {
      for (const v of result.violations.slice(0, maxList)) {
        const loc = v.key ? `${v.file}:${v.line} [${v.key}]` : `${v.file}:${v.line}`;
        console.error(`  - (${v.group}/${v.ruleId}) ${loc} match="${v.match}" -> ${v.preview}`);
      }
      if (result.violations.length > maxList) {
        console.error(`  ... and ${result.violations.length - maxList} more violations`);
      }
    }
  }

  process.exitCode = result.ok ? 0 : 1;
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  (import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href ||
    process.argv[1].endsWith('check-legal-neutrality.mjs'));

if (isDirectEntry) {
  runCli();
}
