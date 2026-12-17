# Bao Cao Trien Khai Chang 0 (`Mau 1`): Nang Cap Harness Tiet Kiem Token & Chot Chan Chat Luong (15/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi & Nguyen tac an toan:** Trien khai thuan phan **Harness kiem tra & tu dong hoa** theo [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) (`Phan II — Chang 0` & `Mau 1`). **Khong sua logic nghiep vu (`src/**`, `functions/**`, `public/**`, `migrations/**`), khong tao migration D1 moi (`92/92`), khong deploy Cloudflare Pages, khong chay load-test vao Preview/Prod D1.**

---

## 1. Hang Muc Da Hoan Thanh (`7` Tep)

| Thanh phan | Tep thuc thi | Nang cap chinh |
| :--- | :--- | :--- |
| **Smart & Quiet Test Runner** | [`scripts/run-smart-tests.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/run-smart-tests.mjs), [`package.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/package.json) | Doc nguon duy nhat `package.json` `scripts.test` (`84` script: `82` unit + `2` Wrangler E2E); ho tro `--all`, `--changed`, `--quiet` (chi in **1 dong tong** `SMART_TEST_SUMMARY ... SMART_TEST_EXIT=0` khi PASS, bung stdout/stderr cua suite loi khi FAIL), `--dry-run`, `--no-fail-fast`; tu leo thang `--all` khi dung `CORE_ESCALATION_PATTERNS` (`functions/services/`, `functions/_worker.ts`, `schema/`, `package.json`, `tsconfig*.json`, harness loi) hoac file code chua anh xa; cap `TRUST_E2E_LOG_PATH` tam trong `os.tmpdir()` (don sach o `finally`) de khong lam ban [`docs/trust_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/trust_visual_check.log). Bo sung script `test:quiet`, `test:smart` va `test:ch0-harness`. |
| **Lean Guard `_worker.js`** | [`scripts/check-lean-budgets.cjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/check-lean-budgets.cjs) | Giu nguyen tran cung `10.00 MB` (`WORKER_HARD_LIMIT_MB = 10.0`), nang nguong canh bao theo doi len `8.20 MiB` (`WORKER_WARN_MIB = 8.20`) phu hop bundle thuc te `7.99 MiB`, bo sung canh bao tang dot bien `> +35.00 KB` (`WORKER_JUMP_WARN_BYTES = 35 * 1024`) doi chieu voi [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json) qua `evaluateWorkerBundleBudget()`. Bao toan `CANONICAL_LEAN_METRICS`. |
| **Full-Repo i18n Ratchet** | [`scripts/check-hardcoded-i18n.cjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/check-hardcoded-i18n.cjs), [`scripts/i18n-baseline.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/i18n-baseline.json) | Bao toan mang & `module.exports` `IN_SCOPE_UI_FILES` (`96/96` tep giu `0` vi pham) cung `STRICT_NO_TERNARY_FILES` (`13` tep); mo rong quet **100% `src/**/*.{tsx,jsx}`** (`191` tep) theo banh coc 1 chieu `scripts/i18n-baseline.json` (key chuan POSIX `/`, tran `0` cho moi tep tao moi, khoa chat `62` tep con no o `<= 3,282` vi pham); ho tro `--init-baseline`, `--update-baseline`, `--strict-all`. |
| **CDP Font Glyph & Duplicate SVG** | [`scripts/verify-visual-cdp.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-visual-cdp.mjs) | Boc `isMainModule` cho phep import test; them & export `AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR` va `auditPageGlyphsAndDuplicateSvgs(cdp)` phat hien ky tu loi font (`\uFFFD`, `▯` `\u25AF`, `☒` `\u2612`) trong text hien thi va phat hien 2 `<svg>` co cung chu ky hinh hoc nam lien ke trong cung `button` / `[role="button"]` (mien tru cum `>= 3` sao `lucide-star`); tich hop vao `scrollAndAuditEnHome` (`runLiveSuite`) va che do `--audit-html=`. |
| **Bo Kiem Thu Tu Dong Moi** | [`scripts/tests/test_ch0_harness_upgrades.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_ch0_harness_upgrades.ts) | **Suite `#84` (`5/5 PASS`)**: kiem chung parser + escalation + `--dry-run` cua `run-smart-tests.mjs`, cac nguong `check-lean-budgets.cjs`, cac ca `evaluateRepoI18nRatchet` + chuan hoa key baseline, va chay truc tiep tren **Headless Chrome CDP that** doi chieu trang sach (gom cum 5 sao `lucide-star` + text an) voi trang loi (`\uFFFD`, `▯`, `☒` + 2 `<svg>` trung lien ke). |

---

## 2. Ket Qua Kiem Chung Thuc Te (`40431933 → Chang 0`)

| Lenh / Cong | Ket qua do thuc te | Ghi chu pham vi |
| :--- | :--- | :--- |
| **`npm run test:ch0-harness`** | **PASS (`5/5 checks`)**, `exit=0` | Co chay that Headless Chrome CDP (`data:text/html` co lap) + don trinh duyet sach o `finally`. |
| **`npm run check:i18n`** | **PASS**, `exit=0` | `vi=6470 en=6470 matched=6470/6470`; `IN_SCOPE 96/96 (vi pham=0)`; toan san `191` tep / `62` tep no / `3,282/3,282` vi pham / `0` hoi quy. |
| **`npm run test:6lang`** | **PASS (`8/8 checks`)**, `exit=0` | Xac nhan bao toan tuong thich `IN_SCOPE_UI_FILES`. |
| **`npm run build`** | **PASS**, `exit=0` | `2496` modules; `HOOK_AFTER_RETURN_COUNT=0`; `Pre-build 5/5 PASS (0 warn)`; `Post-build 4/4 PASS (0 warn)`; `AdminApp-B7k7L19g.js = 263,293 B / 257.12 KiB (margin=342.88 KiB)`; `dist/_worker.js = 8,380,914 B / 7.99 MiB (delta=-0.05 KB)`; `dist = 74.43 MB`. |
| **`npm run test:quiet`** | **PASS (`84/84`)**, `exit=0` | `SMART_TEST_SUMMARY mode=all suites=84/84 totalPlan=84 failed=0 elapsedMs=454188 SMART_TEST_EXIT=0`; kiem tra `git status --short` xac nhan `docs/trust_visual_check.log` khong bi ghi de. |
| **`node scripts/run-smart-tests.mjs --changed --dry-run`** | **PASS**, `exit=0` | Khi `package.json` thay doi, tu leo thang `mode="escalated"`, `escalatedToAll=true`, `selectedCount=84`. |
| **`node scripts/update-tsc-baseline.mjs --verify-only`** | **PASS (`ok=true`)**, `exit=0` | `prevBaselineSha="313312db"`, `headSha="40431933"`, `maxTotalErrors=1450`, `currentTotalErrors=1450`, `checkedChangedTsFiles=34`, `perFileDiffZeroPassed=true` (`0` loi TS moi tren `test_ch0_harness_upgrades.ts`). |
| **5 Cong Bao Mat & Ve Sinh Tai Lieu** | **5/5 PASS**, `exit=0` | `check:guardrails`, `check:report-integrity`, `check:utf8-logs`, `check:log-hygiene`, `check:rule10` deu dat (`TOTAL_VIOLATIONS=0`, `UTF8_LOG_GUARD_EXIT=0`). |

---

## 3. Lenh Khoi Phuc (`Rollback`)

- Hoan tac an toan toan bo Chang 0: `git revert <ch0_commit_sha>` (`0` thay doi D1, `0` tac dong live Cloudflare Pages).
