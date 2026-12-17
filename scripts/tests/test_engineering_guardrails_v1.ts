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
import { checkReleaseReportIntegrity, parseColdReviewTotals } from '../check-release-report-integrity.mjs';
import {
  TSC_PASS2_BASELINE_CURRENT,
  collectChangedFilesForDiffGate,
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

  // 2. Topic-Structured KNOWN_ISSUES.md + Archive (<= 350 lines per AGENTS.md)
  await runCase('2. KNOWN_ISSUES.md has Topic Invariants A-D, <= 20 active issues, <= 350 lines, and lossless archive', () => {
    const kiText = fs.readFileSync(path.join(ROOT, 'KNOWN_ISSUES.md'), 'utf8');
    const kiLines = kiText.split(/\r?\n/).length;
    const activeIssues = (kiText.match(/^###\s+ISSUE-\d+/gm) || []).length;
    assert.ok(kiLines <= 350, `KNOWN_ISSUES.md lines=${kiLines} exceeds 350 (AGENTS.md limit)`);
    assert.ok(activeIssues > 0 && activeIssues <= 20, `Active issues=${activeIssues} must be 1..20`);
    for (const h of ['### A.', '### B.', '### C.', '### D.']) {
      assert.equal(kiText.includes(h), true, `KNOWN_ISSUES.md missing ${h}`);
    }

    const archiveText = fs.readFileSync(path.join(ROOT, 'docs', 'archive', 'KNOWN_ISSUES_ARCHIVE_2026.md'), 'utf8');
    assert.match(archiveText, /### ISSUE-375:/, 'Archive must contain ISSUE-375');
    assert.match(archiveText, /### ISSUE-300:/, 'Archive must contain ISSUE-300');

    // Verify pre-commit guard rejects 351-line KNOWN_ISSUES.md
    const tmpKiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrail-ki350-'));
    try {
      const longKi = ['### A.', '### B.', '### C.', '### D.', '### ISSUE-1: test', ...Array(346).fill('line')].join('\n');
      fs.writeFileSync(path.join(tmpKiDir, 'KNOWN_ISSUES.md'), longKi, 'utf8');
      const res351 = runPreCommitGuard({ rootDir: tmpKiDir, skipRule10Process: true });
      assert.equal(res351.ok, false);
      assert.ok(res351.errors.some((e: string) => e.includes('351 lines (max 350')));
    } finally {
      fs.rmSync(tmpKiDir, { recursive: true, force: true });
    }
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

  // 7. Multi-commit baselineSha diff gate & shallow-clone fail-closed verification (§5 / Koda §1)
  await runCase('7. collectChangedFilesForDiffGate catches middle-commit files from baselineSha AND fails closed on shallow clones', () => {
    const runGit = (cwd: string, args: string[]) => {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
      assert.equal(r.status, 0, `git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
      return String(r.stdout || '').trim();
    };

    const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrail-diffgate-'));
    const repoA = path.join(tmpBase, 'origin-repo');
    const shallowB = path.join(tmpBase, 'shallow-clone');
    try {
      fs.mkdirSync(path.join(repoA, 'src'), { recursive: true });
      runGit(repoA, ['init']);
      runGit(repoA, ['config', 'user.email', 'test@example.com']);
      runGit(repoA, ['config', 'user.name', 'Test']);

      fs.writeFileSync(path.join(repoA, 'src', 'base.ts'), 'export const a = 1;\n', 'utf8');
      runGit(repoA, ['add', '.']);
      runGit(repoA, ['commit', '-m', 'base']);
      const baseSha = runGit(repoA, ['rev-parse', '--short', 'HEAD']);

      // Middle commit modifies src/mid.ts (would be MISSED by HEAD~1!)
      fs.writeFileSync(path.join(repoA, 'src', 'mid.ts'), 'export const m = 2;\n', 'utf8');
      runGit(repoA, ['add', '.']);
      runGit(repoA, ['commit', '-m', 'middle commit touching mid.ts']);

      // Final commit modifies ONLY src/last.ts
      fs.writeFileSync(path.join(repoA, 'src', 'last.ts'), 'export const l = 3;\n', 'utf8');
      runGit(repoA, ['add', '.']);
      runGit(repoA, ['commit', '-m', 'last commit touching last.ts']);

      const fullDiff = collectChangedFilesForDiffGate(repoA, { baselineSha: baseSha });
      assert.equal(fullDiff.ok, true, `Expected baselineSha diff to succeed: ${fullDiff.error || ''}`);
      assert.equal(fullDiff.diffBaseMode, 'baselineSha');
      assert.equal(fullDiff.scopeLimited, false);
      assert.ok(fullDiff.files.includes('src/mid.ts'), `Must include middle-commit file src/mid.ts, got ${JSON.stringify(fullDiff.files)}`);
      assert.ok(fullDiff.files.includes('src/last.ts'), `Must include final-commit file src/last.ts`);

      // Regression check on middle-commit file MUST fail ratchet even though last commit didn't touch it
      const midReg = evaluateTscPerFileDiffAndRatchet({
        totalErrors: 1601,
        byFile: { 'src/mid.ts': 1 },
        changedFiles: fullDiff.files,
        baselineData: { maxTotalErrors: 1601, byFile: {} },
        diffGateResult: fullDiff,
      });
      assert.equal(midReg.ratchetGatePassed, false, 'Middle-commit TS regression MUST fail ratchet');
      assert.deepEqual(midReg.checkedChangedTsFileList, ['src/last.ts', 'src/mid.ts']);

      // Shallow clone with depth=1 (contains ONLY HEAD, missing baselineSha)
      const fileUrl = `file:///${repoA.replace(/\\/g, '/')}`;
      runGit(tmpBase, ['clone', '--depth', '1', fileUrl, shallowB]);

      const strictShallow = collectChangedFilesForDiffGate(shallowB, { baselineSha: baseSha });
      assert.equal(strictShallow.ok, false, 'Strict baseline diff MUST fail closed on shallow clone missing baselineSha');
      assert.equal(strictShallow.diffBaseMode, 'baseline_missing');
      assert.match(String(strictShallow.error || ''), /TSC_BASELINE_ANCESTOR_MISSING/);

      const shallowEval = evaluateTscPerFileDiffAndRatchet({
        totalErrors: 1600,
        byFile: {},
        changedFiles: strictShallow.files,
        baselineData: { maxTotalErrors: 1601, byFile: {} },
        diffGateResult: strictShallow,
      });
      assert.equal(shallowEval.ratchetGatePassed, false, 'Ratchet gate MUST fail when diffGateResult.ok === false');

      // Explicit diagnostic fallback clearly marks scopeLimited: true
      const diagShallow = collectChangedFilesForDiffGate(shallowB, {
        baselineSha: baseSha,
        diagnosticHeadFallback: true,
      });
      assert.equal(diagShallow.ok, true);
      assert.equal(diagShallow.scopeLimited, true);
      assert.equal(diagShallow.diffBaseMode, 'working_tree_only_diagnostic_limited');
    } finally {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    }
  });

  // 8. RC-4 Release Report Integrity Gate (machine cold-review sum parity & committed live probe logs)
  await runCase('8. RC-4 Report Integrity Gate blocks sum/wording/multiline bypasses & failed/mismatched probe logs, passes when exact', () => {
    // P1-3: Fraction ratios like `7/8 P2` and `5/6 LOW` in real docs/cold_review_8fd7b5d.md MUST NOT double-count!
    const real8fdPath = path.join(ROOT, 'docs', 'cold_review_8fd7b5d.md');
    if (fs.existsSync(real8fdPath)) {
      const real8fdTotals = parseColdReviewTotals(fs.readFileSync(real8fdPath, 'utf8'));
      assert.equal(real8fdTotals.p0, 1);
      assert.equal(real8fdTotals.p1, 3);
      assert.equal(real8fdTotals.p2, 8, '7/8 P2 denominator must NOT be double-counted as +8 P2');
      assert.equal(real8fdTotals.low, 6, '5/6 LOW denominator must NOT be double-counted as +6 LOW');
      assert.equal(real8fdTotals.totalP0P2, 12);
      assert.equal(real8fdTotals.totalAll, 18);
    }

    const sampleColdReviewBad = [
      '# Cold Review Sample',
      '| V\u00f2ng | SHA | K\u1ebft Qu\u1ea3 | Ghi Ch\u00fa |',
      '| **V\u00f2ng 1** | `aaa1111` | `FAIL (6 P0 / 4 P1 / 2 P2)` | fix 1 |',
      '| **V\u00f2ng 2** | `bbb2222` | `FAIL (3 P0 / 2 P1 / 2 P2)` | fix 2 |',
      '| **V\u00f2ng 3** | `ccc3333` | `FAIL (1 P0 / 2 P1 / 3 P2)` | fix 3 |',
      '| **V\u00f2ng 4** | `ddd4444` | `FAIL (0 P0 / 2 P1 / 2 P2)` | fix 4 |',
      '| **V\u00f2ng 5** | `eee5555` | `FAIL (0 P0 / 0 P1 / 4 P2)` | fix 5 |',
      '| **V\u00f2ng 6** | `fff6666` | `FAIL (0 P0 / 0 P1 / 2 P2)` | fix 6 |',
      '| **V\u00f2ng 7** | `9999999` | **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** | X\u00e1c nh\u1eadn \u0111\u00f3ng ho\u00e0n to\u00e0n to\u00e0n b\u1ed9 31 \u0111i\u1ec3m. |',
    ].join('\n');

    const totals = parseColdReviewTotals(sampleColdReviewBad);
    assert.equal(totals.failingRoundCount, 6);
    assert.equal(totals.p0, 10);
    assert.equal(totals.p1, 10);
    assert.equal(totals.p2, 15);
    assert.equal(totals.totalP0P2, 35);

    const tmpReportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrail-rc4-'));
    try {
      fs.mkdirSync(path.join(tmpReportDir, 'docs'), { recursive: true });
      fs.mkdirSync(path.join(tmpReportDir, 'schema'), { recursive: true });
      fs.writeFileSync(path.join(tmpReportDir, 'schema', 'd1_prod_schema.sql'), 'CREATE TABLE demo (id TEXT PRIMARY KEY);\n', 'utf8');
      fs.writeFileSync(path.join(tmpReportDir, 'docs', 'cold_review_9999999.md'), sampleColdReviewBad, 'utf8');
      // Multi-line citation + alternative wordings + failed live probe log
      fs.writeFileSync(
        path.join(tmpReportDir, 'docs', 'live_security_probes_9999999.log'),
        [
          'SHOP_X_BUILD_ID=WRONGSHA',
          'ADMIN_X_BUILD_ID=UNKNOWN',
          '[FAIL] P1_MIGRATE_LOCKED | expected=403 actual=200',
          'PROBES_PASSED=0/8',
          'PROBES_FAILED=8',
          'LIVE_SECURITY_PROBES_EXIT=1',
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpReportDir, 'docs', 'bao_cao_demo_08_12.md'),
        [
          '- Cold review ([`docs/cold_review_9999999.md`](cold_review_9999999.md)):',
          '  - \u0110\u00f3ng s\u1ea1ch 31 l\u1ed7i; t\u1ed5ng: 31 \u0111i\u1ec3m (3 P1 / 2 P2 / 4 LOW); fixed 31 issues; V\u00f2ng 1–6: 31 \u0111i\u1ec3m.',
          '- Live HTTP Security Probes ([`docs/live_security_probes_9999999.log`](live_security_probes_9999999.log)): `GET /api/migrate -> 403`.',
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpReportDir, 'CHANGELOG.md'),
        [
          '### 1. Demo release',
          '- Cold review ([`docs/cold_review_9999999.md`](docs/cold_review_9999999.md)) \u0111\u00f3ng s\u1ea1ch 31 \u0111i\u1ec3m.',
          '- live probes PASS (`/api/migrate 403`).',
        ].join('\n'),
        'utf8'
      );

      const failRes = checkReleaseReportIntegrity(tmpReportDir);
      assert.equal(failRes.ok, false, 'Must FAIL on sum mismatch, multi-line/wording bypasses, failed probe log & build-id mismatch');
      assert.ok(failRes.errors.some((e: string) => e.includes('cold_review_9999999.md:9') && e.includes('35')));
      assert.ok(failRes.errors.some((e: string) => e.includes('bao_cao_demo_08_12.md:2') && e.includes('31 l\u1ed7i')));
      assert.ok(failRes.errors.some((e: string) => e.includes('bao_cao_demo_08_12.md:2') && e.includes('fixed 31 issues')));
      assert.ok(failRes.errors.some((e: string) => e.includes('bao_cao_demo_08_12.md:2') && e.includes('V\u00f2ng 1–6: 31 \u0111i\u1ec3m')));
      assert.ok(failRes.errors.some((e: string) => e.includes('bao_cao_demo_08_12.md:2') && e.includes('Severity Breakdown Mismatch')));
      assert.ok(failRes.errors.some((e: string) => e.includes('Failed Live Probe Log')));
      assert.ok(failRes.errors.some((e: string) => e.includes('Live Probe Build-ID Mismatch')));
      assert.ok(failRes.errors.some((e: string) => e.includes('CHANGELOG.md:2') && e.includes('35')));
      assert.ok(failRes.errors.some((e: string) => e.includes('CHANGELOG.md:3') && e.includes('Missing Live Probe Log')));

      // Pre-commit guard MUST also block on these RC-4 failures
      const preCommitFail = runPreCommitGuard({ rootDir: tmpReportDir, skipRule10Process: true });
      assert.equal(preCommitFail.ok, false, 'runPreCommitGuard must block RC-4 violations');

      // Fix sum to 35 (10 P0 / 10 P1 / 15 P2) + valid passing live probe log with matching X-Build-Id -> MUST PASS!
      fs.writeFileSync(
        path.join(tmpReportDir, 'docs', 'cold_review_9999999.md'),
        sampleColdReviewBad.replace('31 \u0111i\u1ec3m', '35 \u0111i\u1ec3m (10 P0 / 10 P1 / 15 P2)'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpReportDir, 'docs', 'live_security_probes_9999999.log'),
        [
          'SHOP_X_BUILD_ID=9999999',
          'ADMIN_X_BUILD_ID=9999999',
          '[PASS] P1_MIGRATE_LOCKED | expected=403 actual=403',
          'PROBES_PASSED=1/1',
          'PROBES_FAILED=0',
          'LIVE_SECURITY_PROBES_EXIT=0',
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpReportDir, 'docs', 'bao_cao_demo_08_12.md'),
        [
          '- Cold review ([`docs/cold_review_9999999.md`](cold_review_9999999.md)):',
          '  - \u0110\u00f3ng d\u1ee9t \u0111i\u1ec3m 35 \u0111i\u1ec3m (10 P0 / 10 P1 / 15 P2).',
          '- Live HTTP Security Probes ([`docs/live_security_probes_9999999.log`](live_security_probes_9999999.log)): `GET /api/migrate -> 403`.',
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpReportDir, 'CHANGELOG.md'),
        [
          '### 1. Demo release',
          '- Cold review ([`docs/cold_review_9999999.md`](docs/cold_review_9999999.md)) \u0111\u00f3ng s\u1ea1ch 35 \u0111i\u1ec3m (10 P0 / 10 P1 / 15 P2).',
          '- live probes PASS ([`docs/live_security_probes_9999999.log`](docs/live_security_probes_9999999.log)).',
        ].join('\n'),
        'utf8'
      );

      const passRes = checkReleaseReportIntegrity(tmpReportDir);
      assert.equal(passRes.ok, true, `Expected PASS after fixing counts & valid probe log: ${passRes.errors.join(' | ')}`);
      const preCommitPass = runPreCommitGuard({ rootDir: tmpReportDir, skipRule10Process: true });
      assert.equal(preCommitPass.ok, true, `Expected pre-commit PASS: ${preCommitPass.errors.join(' | ')}`);
    } finally {
      fs.rmSync(tmpReportDir, { recursive: true, force: true });
    }
  });

  console.log(`\n🎉 All ${passed}/8 Engineering Guardrail test suites PASSED!`);
}

main().catch((err) => {
  console.error('❌ Engineering Guardrails test failed:', err);
  process.exit(1);
});
