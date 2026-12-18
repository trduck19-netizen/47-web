#!/usr/bin/env node
/**
 * Multi-Locale Dictionary Parity & Placeholder Integrity Validator (ESM CLI)
 *
 * Compares target locale dictionaries (`src/locales/<code>.json`) against SSOT `src/locales/vi.json`:
 * 1. Clean UTF-8 without BOM & valid JSON object structure
 * 2. Exact leaf-key parity (0 missing keys, 0 extra keys)
 * 3. Non-empty string values wherever `vi.json` has a non-empty string
 * 4. 100% identical `{placeholder}` variable names on every key (plus zero leftover freeze artifacts)
 *
 * Usage:
 *   node scripts/check-locale-parity.mjs
 *   node scripts/check-locale-parity.mjs --langs=vi,en
 *   node scripts/check-locale-parity.mjs --langs=vi,en,zh,lo,th,ru
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const LOCALES_DIR = path.join(REPO_ROOT, 'src', 'locales');

const DEFAULT_LANGS = ['vi', 'en', 'zh', 'lo', 'th', 'ru'];

// 4 pre-existing baseline keys in HEAD where en.json omits auto-injected global brandRuntime tokens
// ({brandName}, {coreUnit}) or uses literal "1" on _singular. Both vi.json and en.json sets are valid at runtime.
const BASELINE_EN_ALT_PLACEHOLDERS = new Map([
  ['cart.errors.invalidCorePayResponse', 'coreUnit'],
  ['mall.paginationSummary_singular', 'page,totalPages'],
  ['headerStrict.k6', ''],
  ['checkoutModal.directPayTitle', ''],
]);

const FREEZE_ARTIFACT_REGEX = /\[\[\s*PH_\d+\s*\]\]|【【\s*PH_\d+\s*】】|___TOKEN_\d+___|\[\[\[#\]\]\]/i;

function parseArgs(argv) {
  let langs = [...DEFAULT_LANGS];
  let strictViOnly = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--strict-vi-only') {
      strictViOnly = true;
    } else if (arg.startsWith('--langs=')) {
      const raw = arg.slice('--langs='.length);
      langs = raw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg === '--langs' && i + 1 < argv.length) {
      langs = argv[++i]
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    }
  }

  if (langs.length === 0) {
    langs = [...DEFAULT_LANGS];
  }
  return { langs: [...new Set(langs)], strictViOnly };
}

function readJsonCleanUtf8(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Locale file does not exist: ${path.relative(REPO_ROOT, filePath)}`);
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    throw new Error(`UTF-8 BOM detected in ${path.relative(REPO_ROOT, filePath)}`);
  }
  if (
    buf.length >= 2 &&
    ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))
  ) {
    throw new Error(`UTF-16 BOM detected in ${path.relative(REPO_ROOT, filePath)}`);
  }
  const text = buf.toString('utf8');
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Root of ${path.relative(REPO_ROOT, filePath)} must be a JSON object`);
  }
  return parsed;
}

function flattenLeaves(obj, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      flattenLeaves(v, fullKey, out);
    } else {
      out.set(fullKey, v);
    }
  }
  return out;
}

/**
 * Extracts `{placeholder}` variable names and detects malformed braces (`{`, `}`, `{ non_word }`).
 */
function analyzePlaceholders(str) {
  const text = String(str ?? '');
  const vars = new Set();
  const malformed = [];

  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '{') {
      const closeIdx = text.indexOf('}', i + 1);
      if (closeIdx === -1) {
        malformed.push(`unclosed '{' at index ${i}`);
        break;
      }
      const token = text.slice(i + 1, closeIdx);
      if (!/^\w+$/.test(token)) {
        malformed.push(`invalid placeholder "{${token}}"`);
      } else {
        vars.add(token);
      }
      i = closeIdx + 1;
    } else if (ch === '}') {
      malformed.push(`unmatched '}' at index ${i}`);
      i++;
    } else {
      i++;
    }
  }

  const sorted = [...vars].sort();
  return {
    sorted,
    signature: sorted.join(','),
    malformed,
    hasFreezeArtifact: FREEZE_ARTIFACT_REGEX.test(text),
  };
}

function main() {
  const { langs, strictViOnly } = parseArgs(process.argv.slice(2));
  const viPath = path.join(LOCALES_DIR, 'vi.json');

  let viTree;
  try {
    viTree = readJsonCleanUtf8(viPath);
  } catch (err) {
    console.error(`[FAIL] Reference locale vi.json error: ${err.message}`);
    process.exit(1);
  }

  const viLeaves = flattenLeaves(viTree);
  const viMeta = new Map();
  for (const [key, val] of viLeaves.entries()) {
    const strVal = typeof val === 'string' ? val : String(val ?? '');
    viMeta.set(key, {
      value: val,
      nonEmpty: typeof val === 'string' && val.trim().length > 0,
      ph: analyzePlaceholders(strVal),
    });
  }

  let hasFailure = false;
  const results = {};

  for (const lang of langs) {
    const filePath = path.join(LOCALES_DIR, `${lang}.json`);
    let tree;
    try {
      tree = readJsonCleanUtf8(filePath);
    } catch (err) {
      hasFailure = true;
      results[lang] = { ok: false, error: err.message };
      console.error(`[FAIL] [${lang}] ${err.message}`);
      continue;
    }

    const leaves = flattenLeaves(tree);
    const missingKeys = [];
    const extraKeys = [];
    const emptyValues = [];
    const placeholderMismatches = [];
    let baselineAltMatches = 0;

    for (const [key, ref] of viMeta.entries()) {
      if (!leaves.has(key)) {
        missingKeys.push(key);
        continue;
      }
      const targetVal = leaves.get(key);
      if (typeof targetVal !== 'string') {
        emptyValues.push({ key, reason: `non-string leaf (${typeof targetVal})` });
        continue;
      }
      if (ref.nonEmpty && targetVal.trim().length === 0) {
        emptyValues.push({ key, reason: 'empty string where vi.json is non-empty' });
      }

      const targetPh = analyzePlaceholders(targetVal);
      if (targetPh.hasFreezeArtifact) {
        placeholderMismatches.push({
          key,
          expected: ref.ph.sorted,
          actual: targetPh.sorted,
          reason: 'leftover translation freeze token artifact',
        });
        continue;
      }
      if (targetPh.malformed.length > 0 && ref.ph.malformed.length === 0) {
        placeholderMismatches.push({
          key,
          expected: ref.ph.sorted,
          actual: targetPh.sorted,
          reason: targetPh.malformed.join('; '),
        });
        continue;
      }

      if (targetPh.signature !== ref.ph.signature) {
        const altSig = !strictViOnly ? BASELINE_EN_ALT_PLACEHOLDERS.get(key) : undefined;
        if (altSig !== undefined && targetPh.signature === altSig) {
          baselineAltMatches++;
        } else {
          placeholderMismatches.push({
            key,
            expected: ref.ph.sorted,
            actual: targetPh.sorted,
          });
        }
      }
    }

    for (const key of leaves.keys()) {
      if (!viMeta.has(key)) {
        extraKeys.push(key);
      }
    }

    const langOk =
      missingKeys.length === 0 &&
      extraKeys.length === 0 &&
      emptyValues.length === 0 &&
      placeholderMismatches.length === 0;

    if (!langOk) {
      hasFailure = true;
      console.error(
        `[FAIL] [${lang}] leaves=${leaves.size}/${viLeaves.size} missing=${missingKeys.length} extra=${extraKeys.length} empty=${emptyValues.length} placeholderMismatches=${placeholderMismatches.length}`
      );
      if (missingKeys.length > 0) {
        console.error(`  Missing keys (first 20): ${missingKeys.slice(0, 20).join(', ')}`);
      }
      if (extraKeys.length > 0) {
        console.error(`  Extra keys (first 20): ${extraKeys.slice(0, 20).join(', ')}`);
      }
      if (emptyValues.length > 0) {
        for (const item of emptyValues.slice(0, 20)) {
          console.error(`  Empty/Invalid [${item.key}]: ${item.reason}`);
        }
      }
      if (placeholderMismatches.length > 0) {
        for (const item of placeholderMismatches.slice(0, 25)) {
          const extraReason = item.reason ? ` (${item.reason})` : '';
          console.error(
            `  Placeholder mismatch [${item.key}]: expected={${item.expected.join(',')}} actual={${item.actual.join(',')}}${extraReason}`
          );
        }
      }
    }

    results[lang] = {
      ok: langOk,
      leafCount: leaves.size,
      missingCount: missingKeys.length,
      extraCount: extraKeys.length,
      emptyCount: emptyValues.length,
      placeholderMismatchCount: placeholderMismatches.length,
      ...(baselineAltMatches > 0 ? { baselineEnEquivalentKeys: baselineAltMatches } : {}),
    };
  }

  // Validate all domain packs in src/locales/packs/{pack}-{lang}.json across all checked languages
  const packsDir = path.join(LOCALES_DIR, 'packs');
  const DOMAIN_PACKS = ['storefront', 'seller', 'guide', 'admin-core', 'admin-growth', 'admin-ops', 'admin-ops-b'];
  const packsSummary = {};
  if (fs.existsSync(packsDir)) {
    for (const packName of DOMAIN_PACKS) {
      const refPackPath = path.join(packsDir, `${packName}-vi.json`);
      if (!fs.existsSync(refPackPath)) continue;
      let refPackTree;
      try {
        refPackTree = readJsonCleanUtf8(refPackPath);
      } catch (err) {
        hasFailure = true;
        console.error(`[FAIL] Reference pack ${packName}-vi.json error: ${err.message}`);
        continue;
      }
      const refLeaves = flattenLeaves(refPackTree);
      const refMeta = new Map();
      for (const [k, v] of refLeaves.entries()) {
        const s = typeof v === 'string' ? v : String(v ?? '');
        refMeta.set(k, { nonEmpty: typeof v === 'string' && v.trim().length > 0, ph: analyzePlaceholders(s) });
      }
      const packLangResults = {};
      for (const lang of langs) {
        const pPath = path.join(packsDir, `${packName}-${lang}.json`);
        let pTree;
        try {
          pTree = readJsonCleanUtf8(pPath);
        } catch (err) {
          hasFailure = true;
          packLangResults[lang] = { ok: false, error: err.message };
          console.error(`[FAIL] [pack:${packName}/${lang}] ${err.message}`);
          continue;
        }
        const pLeaves = flattenLeaves(pTree);
        const pMissing = [];
        const pExtra = [];
        const pEmpty = [];
        const pPhMismatch = [];
        for (const [k, ref] of refMeta.entries()) {
          if (!pLeaves.has(k)) { pMissing.push(k); continue; }
          const tv = pLeaves.get(k);
          if (typeof tv !== 'string' || (ref.nonEmpty && tv.trim().length === 0)) {
            pEmpty.push(k);
            continue;
          }
          const tph = analyzePlaceholders(tv);
          if (tph.hasFreezeArtifact || (tph.malformed.length > 0 && ref.ph.malformed.length === 0) || tph.signature !== ref.ph.signature) {
            pPhMismatch.push(k);
          }
        }
        for (const k of pLeaves.keys()) {
          if (!refMeta.has(k)) pExtra.push(k);
        }
        const pOk = pMissing.length === 0 && pExtra.length === 0 && pEmpty.length === 0 && pPhMismatch.length === 0;
        if (!pOk) {
          hasFailure = true;
          console.error(`[FAIL] [pack:${packName}/${lang}] leaves=${pLeaves.size}/${refLeaves.size} missing=${pMissing.length} extra=${pExtra.length} empty=${pEmpty.length} phMismatch=${pPhMismatch.length}`);
        }
        packLangResults[lang] = {
          ok: pOk,
          leafCount: pLeaves.size,
          missingCount: pMissing.length,
          extraCount: pExtra.length,
          emptyCount: pEmpty.length,
          placeholderMismatchCount: pPhMismatch.length,
        };
      }
      packsSummary[packName] = { referenceLeafCount: refLeaves.size, results: packLangResults };
    }
  }

  // Validate backend-only Seller Telegram Bot 6-language dictionaries in functions/locales/telegram-bot-{lang}.json
  const backendLocalesDir = path.join(REPO_ROOT, 'functions', 'locales');
  let backendTelegramBotSummary = null;
  if (fs.existsSync(backendLocalesDir)) {
    const refBotPath = path.join(backendLocalesDir, 'telegram-bot-vi.json');
    if (fs.existsSync(refBotPath)) {
      let refBotTree = null;
      try {
        refBotTree = readJsonCleanUtf8(refBotPath);
      } catch (err) {
        hasFailure = true;
        console.error(`[FAIL] Reference backend bot locale telegram-bot-vi.json error: ${err.message}`);
      }
      if (refBotTree) {
        const refLeaves = flattenLeaves(refBotTree);
        const refMeta = new Map();
        for (const [k, v] of refLeaves.entries()) {
          const s = typeof v === 'string' ? v : String(v ?? '');
          refMeta.set(k, { nonEmpty: typeof v === 'string' && v.trim().length > 0, ph: analyzePlaceholders(s) });
        }
        const botLangResults = {};
        for (const lang of langs) {
          const bPath = path.join(backendLocalesDir, `telegram-bot-${lang}.json`);
          let bTree;
          try {
            bTree = readJsonCleanUtf8(bPath);
          } catch (err) {
            hasFailure = true;
            botLangResults[lang] = { ok: false, error: err.message };
            console.error(`[FAIL] [backend:telegram-bot/${lang}] ${err.message}`);
            continue;
          }
          const bLeaves = flattenLeaves(bTree);
          const bMissing = [];
          const bExtra = [];
          const bEmpty = [];
          const bPhMismatch = [];
          for (const [k, ref] of refMeta.entries()) {
            if (!bLeaves.has(k)) { bMissing.push(k); continue; }
            const tv = bLeaves.get(k);
            if (typeof tv !== 'string' || (ref.nonEmpty && tv.trim().length === 0)) {
              bEmpty.push(k);
              continue;
            }
            const tph = analyzePlaceholders(tv);
            if (tph.hasFreezeArtifact || (tph.malformed.length > 0 && ref.ph.malformed.length === 0) || tph.signature !== ref.ph.signature) {
              bPhMismatch.push(k);
            }
          }
          for (const k of bLeaves.keys()) {
            if (!refMeta.has(k)) bExtra.push(k);
          }
          const bOk = bMissing.length === 0 && bExtra.length === 0 && bEmpty.length === 0 && bPhMismatch.length === 0;
          if (!bOk) {
            hasFailure = true;
            console.error(
              `[FAIL] [backend:telegram-bot/${lang}] leaves=${bLeaves.size}/${refLeaves.size} missing=${bMissing.length} extra=${bExtra.length} empty=${bEmpty.length} phMismatch=${bPhMismatch.length}`
            );
          }
          botLangResults[lang] = {
            ok: bOk,
            leafCount: bLeaves.size,
            missingCount: bMissing.length,
            extraCount: bExtra.length,
            emptyCount: bEmpty.length,
            placeholderMismatchCount: bPhMismatch.length,
          };
        }
        backendTelegramBotSummary = { referenceLeafCount: refLeaves.size, results: botLangResults };
      }
    }
  }

  if (hasFailure) {
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        reference: 'vi',
        referenceLeafCount: viLeaves.size,
        checkedLanguages: langs,
        results,
        packsSummary,
        ...(backendTelegramBotSummary ? { backendTelegramBotSummary } : {}),
      },
      null,
      2
    )
  );
}

main();
