#!/usr/bin/env node
/**
 * scripts/audit-config-readiness.mjs
 *
 * Permanent Shift-Left Guard (Catalog Tier 13 / S1.2 / S1.3 / S1.4):
 * 1. Every `env.X` read in `functions/**` and `workers/**` MUST be documented in `.env.example`
 *    (either as `KEY=` or as a commented binding `# KEY=`).
 * 2. ZERO static string-literal fallbacks on `env.*(SECRET|KEY|PEPPER|SALT|TOKEN)`
 *    (explicit allowlist strictly for non-secret identifier labels like `RECEIPT_SIGNING_KEY_ID`).
 * 3. ZERO non-comment `Math.random()` calls inside `functions/**` and `workers/**`
 *    (use `functions/services/secure_random.ts` backed by `crypto.getRandomValues`).
 * 4. ZERO `VITE_PASSWORD_PEPPER` declarations in `.env.example`, `vite.config.*`, or `src/**`.
 *
 * Usage:
 *   node scripts/audit-config-readiness.mjs [--summary]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_NON_SECRET_KEY_LABELS = new Set([
  'RECEIPT_SIGNING_KEY_ID', // Public JWKS `kid` label (default 'mall-receipt-v1'), not cryptographic material
]);

const STATIC_SECRET_FALLBACK_RE =
  /\b(?:env|context\.env|c\.env)(?:\s+as\s+any)?\??\.([A-Z0-9_]*(?:SECRET|KEY|PEPPER|SALT|TOKEN)[A-Z0-9_]*)\s*(?:\|\||\?\?)\s*['"`]([^'"`]+)['"`]/;

const ENV_PROP_RE = /\b(?:env|context\.env|c\.env)(?:\s+as\s+any)?\??\.([A-Z][A-Z0-9_]{1,})\b/g;

function walkCodeFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCodeFiles(full, out);
    else if (/\.(ts|mts|mjs|js|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function isCommentOnlyLine(line) {
  return /^\s*(\/\/|\/\*|\*)/.test(line);
}

export function runConfigReadinessAudit(rootDir = DEFAULT_ROOT) {
  const root = path.resolve(rootDir);
  const rel = (p) => path.relative(root, p).replace(/\\/g, '/');

  const envExamplePath = path.join(root, '.env.example');
  const documentedEnvKeys = new Set();
  const envExampleExists = fs.existsSync(envExamplePath);
  let envExampleText = '';
  if (envExampleExists) {
    envExampleText = fs.readFileSync(envExamplePath, 'utf8');
    for (const m of envExampleText.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]{1,})\s*=/gm)) {
      documentedEnvKeys.add(m[1]);
    }
  }

  const backendFiles = [
    ...walkCodeFiles(path.join(root, 'functions')),
    ...walkCodeFiles(path.join(root, 'workers')),
  ];

  const referencedEnvKeys = new Set();
  const staticSecretFallbacks = [];
  const mathRandomViolations = [];

  for (const file of backendFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const lines = src.split(/\r?\n/);
    const relPath = rel(file);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isCommentOnlyLine(line)) continue;

      for (const m of line.matchAll(ENV_PROP_RE)) {
        referencedEnvKeys.add(m[1]);
      }

      const fb = line.match(STATIC_SECRET_FALLBACK_RE);
      if (fb && !ALLOWED_NON_SECRET_KEY_LABELS.has(fb[1])) {
        staticSecretFallbacks.push({
          file: relPath,
          line: i + 1,
          key: fb[1],
          snippet: line.trim().slice(0, 120),
        });
      }

      if (/\bMath\.random\s*\(\s*\)/.test(line)) {
        mathRandomViolations.push({
          file: relPath,
          line: i + 1,
          snippet: line.trim().slice(0, 120),
        });
      }
    }
  }

  const undocumentedEnvKeys = envExampleExists
    ? [...referencedEnvKeys].filter((k) => !documentedEnvKeys.has(k)).sort()
    : [];

  const vitePepperViolations = [];
  if (envExampleExists && /\bVITE_PASSWORD_PEPPER\b/.test(envExampleText)) {
    vitePepperViolations.push({ file: '.env.example', line: 0 });
  }
  for (const viteCfg of ['vite.config.ts', 'vite.config.js', 'vite.config.mjs']) {
    const p = path.join(root, viteCfg);
    if (fs.existsSync(p) && /\bVITE_PASSWORD_PEPPER\b/.test(fs.readFileSync(p, 'utf8'))) {
      vitePepperViolations.push({ file: viteCfg, line: 0 });
    }
  }
  for (const file of walkCodeFiles(path.join(root, 'src'))) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!isCommentOnlyLine(lines[i]) && /\bVITE_PASSWORD_PEPPER\b/.test(lines[i])) {
        vitePepperViolations.push({ file: rel(file), line: i + 1 });
      }
    }
  }

  const ok =
    undocumentedEnvKeys.length === 0 &&
    staticSecretFallbacks.length === 0 &&
    mathRandomViolations.length === 0 &&
    vitePepperViolations.length === 0;

  return {
    ok,
    scannedBackendFiles: backendFiles.length,
    referencedEnvKeysCount: referencedEnvKeys.size,
    documentedEnvKeysCount: documentedEnvKeys.size,
    undocumentedEnvKeys,
    staticSecretFallbacks,
    mathRandomViolations,
    vitePepperViolations,
  };
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const summaryOnly = process.argv.includes('--summary');
  const res = runConfigReadinessAudit(process.cwd());
  if (res.ok) {
    console.log(
      `[check:config-readiness] PASS backendFiles=${res.scannedBackendFiles} envKeys=${res.referencedEnvKeysCount} documented=${res.documentedEnvKeysCount} undocumented=0 staticSecretFallbacks=0 mathRandom=0 vitePepper=0`
    );
    process.exit(0);
  }
  console.error(
    `[check:config-readiness] FAIL undocumented=${res.undocumentedEnvKeys.length} staticSecretFallbacks=${res.staticSecretFallbacks.length} mathRandom=${res.mathRandomViolations.length} vitePepper=${res.vitePepperViolations.length}`
  );
  if (!summaryOnly) {
    if (res.undocumentedEnvKeys.length) {
      console.error('  Undocumented env keys in .env.example:', res.undocumentedEnvKeys.join(', '));
    }
    for (const v of res.staticSecretFallbacks) {
      console.error(`  Static secret fallback: ${v.file}:${v.line} (${v.key}) -> ${v.snippet}`);
    }
    for (const v of res.mathRandomViolations) {
      console.error(`  Backend Math.random(): ${v.file}:${v.line} -> ${v.snippet}`);
    }
    for (const v of res.vitePepperViolations) {
      console.error(`  Forbidden VITE_PASSWORD_PEPPER: ${v.file}${v.line ? `:${v.line}` : ''}`);
    }
  }
  process.exit(1);
}
