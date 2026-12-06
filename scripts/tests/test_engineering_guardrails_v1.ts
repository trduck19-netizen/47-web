/**
 * scripts/tests/test_engineering_guardrails_v1.ts
 *
 * Automated Verification Suite for the 5-Layer Swiss-Cheese Engineering Guardrails:
 * 1. Compacted 3-Tier Rules (`AGENTS.md` + `GEMINI.md` + `.agents/rules/*.md`) & zero legacy path links
 * 2. Topic-Structured `KNOWN_ISSUES.md` (`<= 20` active issues, `<= 400` lines, Sections A–D + lossless archive)
 * 3. Production D1 Schema Snapshot (`schema/d1_prod_schema.sql`) & `createProdSchemaD1Harness` column-drift trap
 * 4. Shift-Left `PreToolUse` (`scripts/pre-tool-guard.cjs`) & Git `pre-commit` (`scripts/pre-commit-guard.mjs`)
 * 5. TypeScript Per-File Diff-Zero + One-Way Auto-Ratchet (`evaluateTscPerFileDiffAndRatchet` + `scripts/tsc-baseline.json`)
 * 6. Global `project-guardrails` Starter Skill (`init-guardrails.mjs`) scaffolding in isolated temp dir
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { runPreCommitGuard } from '../pre-commit-guard.mjs';
import {
  TSC_PASS2_BASELINE_CURRENT,
  evaluateTscPass2Baseline,
  evaluateTscPerFileDiffAndRatchet,
} from '../run-release-verification.mjs';

const require = createRequire(import.meta.url);
const { evaluateCommand } = require('../pre-tool-guard.cjs');

const ROOT = process.cwd();
let passed = 0;

async function runCase(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ ${name}`);
}

async function main() {
  console.log('=== Engineering Guardrails 5-Layer Verification Suite ===');

  // 1. Rules Compaction & Scoped Rules
  await runCase('1. AGENTS.md + GEMINI.md fit under token/byte budget with zero stale 13-web links and 3 scoped rules', () => {
    const agentsBuf = fs.readFileSync(path.join(ROOT, 'AGENTS.md'));
    const geminiBuf = fs.readFileSync(path.join(ROOT, 'GEMINI.md'));
    assert.ok(agentsBuf.length < 16000, `AGENTS.md too large: ${agentsBuf.length} B`);
    assert.ok(geminiBuf.length < 8000, `GEMINI.md too large: ${geminiBuf.length} B`);
    assert.ok(agentsBuf.length + geminiBuf.length < 20000, 'Combined workspace rules must stay < 20 KB');

    const linkRe = /file:\/\/\/[^\s)]*13(?:%20|\s+)web(?:%20|\s+)code(?:%20|\s+)game/i;
    assert.equal(linkRe.test(agentsBuf.toString('utf8')), false, 'AGENTS.md must have 0 links to 13 web code game');
    assert.equal(linkRe.test(geminiBuf.toString('utf8')), false, 'GEMINI.md must have 0 links to 13 web code game');

    for (const ruleName of [
      'd1-schema-and-concurrency.md',
      'ui-top-layer-and-i18n.md',
      'release-gates-and-cloudflare.md',
    ]) {
      const p = path.join(ROOT, '.agents', 'rules', ruleName);
      assert.equal(fs.existsSync(p), true, `Missing scoped rule .agents/rules/${ruleName}`);
      assert.match(fs.readFileSync(p, 'utf8'), /trigger:\s*model_decision/);
    }
  });

  // 2. Topic-Structured KNOWN_ISSUES.md + Archive
  await runCase('2. KNOWN_ISSUES.md has Topic Invariants A-D, <= 20 active issues, <= 400 lines, and lossless archive', () => {
    const kiText = fs.readFileSync(path.join(ROOT, 'KNOWN_ISSUES.md'), 'utf8');
    const kiLines = kiText.split(/\r?\n/).length;
    const activeIssues = (kiText.match(/^###\s+ISSUE-\d+/gm) || []).length;
    assert.ok(kiLines <= 400, `KNOWN_ISSUES.md lines=${kiLines} exceeds 400`);
    assert.ok(activeIssues > 0 && activeIssues <= 20, `Active issues=${activeIssues} must be 1..20`);
    for (const h of ['### A.', '### B.', '### C.', '### D.']) {
      assert.equal(kiText.includes(h), true, `KNOWN_ISSUES.md missing ${h}`);
    }

    const archiveText = fs.readFileSync(path.join(ROOT, 'docs', 'archive', 'KNOWN_ISSUES_ARCHIVE_2026.md'), 'utf8');
    assert.match(archiveText, /### ISSUE-375:/, 'Archive must contain ISSUE-375');
    assert.match(archiveText, /### ISSUE-300:/, 'Archive must contain ISSUE-300');
  });

  // 3. Authoritative D1 Schema Snapshot (`schema/d1_prod_schema.sql`)
  await runCase('3. createProdSchemaD1Harness loads real D1 DDL (140+ tables) and catches hallucinated column names immediately', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      const cntRow = raw
        .prepare("SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .get() as { cnt: number };
      assert.ok(Number(cntRow.cnt) >= 140, `Expected >= 140 production tables, got ${cntRow.cnt}`);

      // Real production columns MUST succeed
      const realSellers = await db.prepare('SELECT id, owner_member_id, name, slug FROM sellers LIMIT 1').all();
      assert.equal(realSellers.success, true);
      const realWalletTx = await db
        .prepare('SELECT id, member_id, description, order_id FROM wallet_transactions LIMIT 1')
        .all();
      assert.equal(realWalletTx.success, true);
      const realVouchers = await db
        .prepare('SELECT id, seller_id, target_product_ids_json FROM seller_vouchers LIMIT 1')
        .all();
      assert.equal(realVouchers.success, true);

      // Historical hallucinated column names MUST throw immediately on first prepare/query!
      await assert.rejects(
        () => db.prepare('SELECT member_id FROM sellers LIMIT 1').all(),
        /no such column:\s*member_id/i
      );
      await assert.rejects(
        () => db.prepare('SELECT shop_name FROM sellers LIMIT 1').all(),
        /no such column:\s*shop_name/i
      );
      await assert.rejects(
        () => db.prepare('SELECT note FROM wallet_transactions LIMIT 1').all(),
        /no such column:\s*note/i
      );
      await assert.rejects(
        () => db.prepare('SELECT applicable_product_ids_json FROM seller_vouchers LIMIT 1').all(),
        /no such column:\s*applicable_product_ids_json/i
      );
    } finally {
      raw.close();
    }
  });

  // 4. PreToolUse & Pre-Commit Guards
  await runCase('4. PreToolUse and Pre-Commit guards block UTF-16LE logs, bare curl, and >20 memory bloat while allowing valid commands', () => {
    assert.equal(evaluateCommand('npm test > docs/test_out.log').decision, 'deny');
    assert.equal(evaluateCommand('curl https://universal-mall-shop.pages.dev').decision, 'deny');
    assert.equal(evaluateCommand('Invoke-WebRequest https://example.com').decision, 'deny');
    assert.equal(evaluateCommand('winget install Git.Git').decision, 'deny');
    assert.equal(evaluateCommand('git reset --hard HEAD~1').decision, 'ask');

    assert.equal(evaluateCommand('curl.exe --max-time 10 https://universal-mall-shop.pages.dev').decision, 'allow');
    assert.equal(evaluateCommand('cmd /c "npx tsc --noEmit > docs/tsc_check_success.log 2>&1"').decision, 'allow');
    assert.equal(evaluateCommand('git commit -m "fix: block > docs/foo.log and bare curl"').decision, 'allow');

    // Live repo must pass pre-commit guard
    const liveGuard = runPreCommitGuard({ rootDir: ROOT });
    assert.equal(liveGuard.ok, true, `Live repo failed pre-commit guard: ${liveGuard.errors.join(' | ')}`);

    // Temp fixture with 21 CHANGELOG entries + UTF-16LE log must fail
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrail-precommit-'));
    try {
      const twentyOne = Array.from({ length: 21 }, (_, i) => `### Entry ${i + 1}\n- test`).join('\n\n');
      fs.writeFileSync(path.join(tmpDir, 'CHANGELOG.md'), twentyOne, 'utf8');
      fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'docs', 'bad_utf16.log'),
        Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('utf16 log\n', 'utf16le')])
      );
      const badGuard = runPreCommitGuard({ rootDir: tmpDir, skipRule10Process: true });
      assert.equal(badGuard.ok, false);
      assert.ok(badGuard.errors.some((e: string) => e.includes('CHANGELOG.md has 21')));
      assert.ok(badGuard.errors.some((e: string) => e.includes('bad_utf16.log')));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  // 5. TypeScript Per-File Diff-Zero + One-Way Auto-Ratchet
  await runCase('5. TypeScript gate preserves backward-compatible <= 1601 check AND enforces per-file diff-zero + downward ratchet', () => {
    assert.equal(TSC_PASS2_BASELINE_CURRENT, 1601);
    assert.equal(evaluateTscPass2Baseline(1601).baselineGatePassed, true);
    assert.equal(evaluateTscPass2Baseline(1602).baselineGatePassed, false);

    const baselinePath = path.join(ROOT, 'scripts', 'tsc-baseline.json');
    assert.equal(fs.existsSync(baselinePath), true, 'Missing scripts/tsc-baseline.json');
    const realBaseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    assert.ok(realBaseline.maxTotalErrors <= 1601);

    const mockBaseline = {
      maxTotalErrors: 1601,
      byFile: {
        'src/legacy/FileA.tsx': 5,
        'src/legacy/FileB.tsx': 2,
      },
    };

    // Case A: Total errors lowered (1601 -> 1599), BUT FileB gained +1 error (2 -> 3) while FileA dropped 3 -> MUST FAIL!
    const offsetLoophole = evaluateTscPerFileDiffAndRatchet({
      totalErrors: 1599,
      byFile: { 'src/legacy/FileA.tsx': 2, 'src/legacy/FileB.tsx': 3 },
      changedFiles: ['src/legacy/FileA.tsx', 'src/legacy/FileB.tsx'],
      baselineData: mockBaseline,
    });
    assert.equal(offsetLoophole.ratchetGatePassed, false, 'Must block offsetting +1 error in modified FileB');
    assert.equal(offsetLoophole.perFileRegressions.length, 1);
    assert.equal(offsetLoophole.perFileRegressions[0].file, 'src/legacy/FileB.tsx');

    // Case B: Brand-new file introduces 1 TS error -> MUST FAIL!
    const newFileErr = evaluateTscPerFileDiffAndRatchet({
      totalErrors: 1600,
      byFile: { 'src/legacy/FileA.tsx': 4, 'src/features/BrandNew.tsx': 1 },
      changedFiles: ['src/features/BrandNew.tsx'],
      baselineData: mockBaseline,
    });
    assert.equal(newFileErr.ratchetGatePassed, false, 'Brand-new file must have strictly 0 TS errors');
    assert.equal(newFileErr.perFileRegressions[0].isNewFile, true);

    // Case C: Clean debt reduction (FileA 5 -> 2, new file 0 errors, total 1598) -> PASSES & canRatchetDown!
    const cleanPaydown = evaluateTscPerFileDiffAndRatchet({
      totalErrors: 1598,
      byFile: { 'src/legacy/FileA.tsx': 2, 'src/legacy/FileB.tsx': 2 },
      changedFiles: ['src/legacy/FileA.tsx', 'src/features/BrandNewClean.tsx'],
      baselineData: mockBaseline,
    });
    assert.equal(cleanPaydown.ratchetGatePassed, true);
    assert.equal(cleanPaydown.canRatchetDown, true);
  });

  // 6. Global Reusable Starter Skill (`init-guardrails.mjs`)
  await runCase('6. Global project-guardrails starter skill scaffolds cleanly in an isolated temp project', () => {
    const initScript = path.resolve(
      os.homedir(),
      '.gemini',
      'config',
      'skills',
      'project-guardrails',
      'scripts',
      'init-guardrails.mjs'
    );
    if (!fs.existsSync(initScript)) {
      console.log('    (Skipping global homedir check outside local developer machine)');
      return;
    }
    const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrail-starter-test-'));
    try {
      const res = spawnSync(process.execPath, [initScript, `--target=${tmpProj}`, '--d1=demo_d1_db'], {
        encoding: 'utf8',
        timeout: 15000,
      });
      assert.equal(res.status, 0, `init-guardrails.mjs failed: ${res.stderr || res.stdout}`);
      for (const rel of [
        'AGENTS.md',
        'GEMINI.md',
        'KNOWN_ISSUES.md',
        'CHANGELOG.md',
        '.agents/hooks.json',
        '.githooks/pre-commit',
        'scripts/pre-commit-guard.mjs',
        'scripts/export-d1-schema.mjs',
      ]) {
        assert.equal(fs.existsSync(path.join(tmpProj, rel)), true, `Starter kit did not create ${rel}`);
      }
    } finally {
      fs.rmSync(tmpProj, { recursive: true, force: true });
    }
  });

  console.log(`\n🎉 All ${passed}/6 Engineering Guardrail test suites PASSED!`);
}

main().catch((err) => {
  console.error('❌ Engineering Guardrails test failed:', err);
  process.exit(1);
});
