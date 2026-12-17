# Post-Release Remediation Report: ECHOID Login UI & `check:no-vietnamese` Guard (`8dc0a116`, 2026-12-17)

> **Release Status:** All **5 verified post-release defects** from `0a34f805` (plus the Light Mode first nav-link CSS leak caught during independent visual pixel review on `86c8061b`) have been fixed, verified through **10/10 Clean-Worktree release gates (`125/125` test suites PASS)**, deployed live to both `universal-mall-shop.pages.dev` and `admin-universal-mall.pages.dev` (`X-Build-Id: 8dc0a116`), and confirmed **`15/15 PASS`** on Headless Chrome CDP + **`VISUAL_INSPECTION: PASS`** across all `7/7` WebP screenshots (`0` new D1 migrations [`112/112`], `$0` Rule 15).

---

## 1. Root Cause Analysis
1. **Solid white navbar & dark-on-dark link bleed (`cinematicAuth.css`, `src/index.css:691-817`, `LanguageSelector.tsx`):**
   - `src/index.css:691-698` sets `--header-bg: rgba(255, 255, 255, 0.95)` whenever `<meta name="color-scheme" content="light">` is present (even under `html.dark`), and `header, .site-header` applies `background: var(--header-bg)`, `backdrop-filter`, `border-bottom`, and fixed height. `.cinematic-auth-nav` did not reset these properties, creating a solid white bar hiding white brand/nav text on Storefront Dark/Light and Admin Light.
   - `html.light header a:first-child { color: #0F172A }` (specificity `0,2,3`) matched both the brand anchor and the first `<a class="cinematic-auth-nav-link">` (`CUA HANG`) inside `<nav>`, turning it dark on a black canvas.
   - `LanguageSelector.tsx` only honored `onDarkSurface` on `variant="compact"`, rendering a white rounded pill inside the sharp dark ECHOID header in Light Mode.
2. **Broken Privacy Policy footer route (`CinematicAuthShell.tsx:344`):**
   - Hardcoded `${langPrefix}/chinh-sach-bao-mat` (non-existent route falling back to homepage) instead of the canonical `${langPrefix}/bao-mat` route (`Privacy Policy & Data Security (9 Sections)`).
3. **Duplicated Admin navbar CTA (`AdminLoginGuard.tsx:166-170`):**
   - Passed `t('admin.login.backToClient')` / `onGoToClientSite` to both `navLinks` and `primaryNavActionLabel`, rendering `"RETURN TO CLIENT STORE (PINE UNIVERSAL MALL)"` twice.
4. **Admin Mobile `390x844` `19px` horizontal overflow & mid-word wrap (`cinematicAuth.css:60-78`, `AdminLoginGuard.tsx:172`):**
   - `.cinematic-auth-shell` omitted `grid-template-columns: minmax(0, 1fr)`, allowing the `white-space: nowrap` Admin brand wordmark to widen the implicit CSS grid column to `409px` (`shellOverflowX = 19px`).
   - The `.font-mono` security notice inherited `src/index.css:561` `.font-mono { word-break: break-all }` on mobile, splitting `authenticate` into `authentic / ate`.
5. **Local `.gitignore` secret/scratch scan breaking PC `pre-commit` & `Suite #125` (`scripts/check-no-vietnamese.mjs`):**
   - Raw `fs.readdirSync` walked gitignored `.admin_credentials.secret`, `.test_vault.local.json`, and `scratch/*`, blocking local commits via `pre-commit-guard.mjs`, failing `Suite #125` T1 on PC, and echoing secret-file lines to stdout (Rule 10 risk).

---

## 2. Modified Files
- `src/components/auth/cinematicAuth.css`: Added `grid-template-columns: minmax(0, 1fr)`, explicit transparent/borderless resets on `.cinematic-auth-shell header.cinematic-auth-nav`, high-specificity `#ffffff` / `rgba(255,255,255,0.82)` overrides for `a.cinematic-auth-brand` and `.cinematic-auth-nav-link`, `min-width: 0; overflow: hidden` on brand container, and `max-width: calc(100% - 40px)` on mobile panel.
- `src/components/auth/CinematicAuthShell.tsx`: Fixed footer privacy link `${langPrefix}/chinh-sach-bao-mat` -> `${langPrefix}/bao-mat`.
- `src/admin/components/AdminLoginGuard.tsx`: Set `navLinks={[]}` (removing duplicate button) and added `style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}` on the security notice banner.
- `src/components/LanguageSelector.tsx`: Honored `onDarkSurface` styling (`rounded-none bg-black/45 border-white/25 text-white`) for `admin` and `header` variants.
- `src/components/AuthModal.tsx`: Switched panel width class from `w-screen` to `w-full`.
- `scripts/check-no-vietnamese.mjs`: Switched default repo scan to `git ls-files --cached --others --exclude-standard -z` plus hard exclusions for `scratch/`, `.cf/`, `*.secret`, `.env*`, and `.test_vault.*.json` (never reading or echoing secrets).
- `scripts/tests/test_plan02_cinematic_auth_shell.ts`: Added regression locks for transparent navbar reset, `a.cinematic-auth-brand` & `.cinematic-auth-nav-link` specificity, `minmax(0, 1fr)`, `/bao-mat`, `navLinks={[]}`, and `wordBreak: 'normal'`.
- `scripts/tests/test_plan01_english_first_guard.ts`: Added `T2b` confirming `*.secret`, `.env.local`, and `scratch/` are skipped and secret markers are never echoed to stdout.
- Documentation & evidence: `CHANGELOG.md` (Entry `628`, `20/20`), `docs/archive/CHANGELOG_ARCHIVE_2026.md` (archived Entry `#608`), `KNOWN_ISSUES.md` (`ISSUE-453`, `20/20`), `docs/release_metrics_8dc0a116.json`, `docs/deploy_all_8dc0a116.log`, `docs/verify_pages_release_8dc0a116.log`, `docs/live_security_probes_8dc0a116.log`, `docs/live_policy_links_8dc0a116.log`, and `docs/visual_evidence/echoid_auth_fix_17_12/` (`7` WebP screenshots + `cdp_visual_qa_8dc0a116.log`).

---

## 3. Tests & Verification Executed
1. **10-Gate Clean-Worktree (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`, SHA `8dc0a116`, `DIRTY_FILES=0`):** All 10 gates including `125/125` regression suites (`Suite #124` `7/7`, `Suite #125` `7/7`, `Suite #110` `11/11`).
2. **Build-Once Clean-Worktree Deploy (`scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`):** Verified SHA-256 of `246/246` files, D1 `112/112` remote check, deployed `universal-mall-shop` & `admin-universal-mall`.
3. **Live Read-Only Verification:** `verify-pages-release.mjs --expected-sha=8dc0a116`, `run-live-security-probes.mjs`, `verify-policy-links.mjs`.
4. **Live Browser Visual Verification (Headless Chrome CDP fallback documented per `GEMINI.md` section 1):** Tested Desktop `1366x768` & Mobile `390x844` across Dark & Light modes on `/vi/dang-nhap`, `/en/login`, and `admin-universal-mall.pages.dev/admin` (including F5 reload persistence), plus independent pixel review by a read-only `research` subagent across all `7/7` WebP screenshots (`<= 350 KB` each).
5. **Post-Guards:** `check:no-vietnamese`, `check:guardrails`, `check:report-integrity`, `check:utf8-logs`, `check:log-hygiene`, `check:rule10`.

---

## 4. Observed Results (Verbatim from `docs/release_metrics_8dc0a116.json` & Live Logs)

| Check / Metric | Observed Value on `8dc0a116` | Evidence File |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **10/10 PASS (`0` skipped, `DIRTY_FILES=0`)** | `docs/release_verification_summary.json` |
| **Full Regression Suites** | **`125/125` PASS (`647` + `22` = `669`, `0` failed)** | `docs/test_suite_full.log` |
| **TypeScript Ratchet** | **`529 <= 1,601` (`704` changed TS files, `perFileDiffZeroPassed=true`)** | `docs/release_metrics_8dc0a116.json` |
| **English-First Guard (`check:no-vietnamese`)** | **PASS (`0` violations across `2,043` files, `7` VI packs preserved, PC secrets/scratch skipped)** | `scripts/check-no-vietnamese.mjs` |
| **Lean Bundle Budgets** | `AdminApp-Bbiz9gxp.js=223.93 KiB` (`margin 376.07 KiB`), `_worker.js=5.83 MiB` (`6,112,498 B`), `dist=20.97 MiB` (`246` files), **`leanMatchesDeployExact=true`** | `docs/release_metrics_8dc0a116.json` |
| **Dual-Pages Deploy (`deploy-all`)** | **`DEPLOY_ALL_EXIT=0`**, `DIRTY_PRE=0`, `DIRTY_POST=0`, D1 `112/112`, Shop `448a36c3` (`116`), Admin `4485e240` (`116`) | `docs/deploy_all_8dc0a116.log` |
| **Live Production Probes** | `verify-pages-release` **`PRODUCTION_VERIFY_EXIT=0`** (`X-Build-Id=8dc0a116`, `shop_d1_ms=0..13`, `admin_d1_ms=0..13`), Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`** | `docs/verify_pages_release_8dc0a116.log`, `docs/live_security_probes_8dc0a116.log`, `docs/live_policy_links_8dc0a116.log` |
| **Headless Chrome CDP & Pixel QA** | **`15/15 PASS`** (`headerBg=rgba(0,0,0,0)`, `brandColor=rgb(255,255,255)`, all nav links `rgba(255,255,255,0.82)` in Dark & Light, `privacy=/bao-mat`, `overflow=0/0`, `wordBreak=normal`, `brokenImgs=0`, F5 persist) + **`VISUAL_INSPECTION: PASS`** (`7/7` WebP `17.6–38.1 KB`) | `docs/visual_evidence/echoid_auth_fix_17_12/cdp_visual_qa_8dc0a116.log` |

---

## 5. Commit IDs
- Primary fix batch: `86c8061b` — `fix(auth,guard): fix ECHOID transparent navbar/mobile overflow/privacy route & skip gitignored secrets in check:no-vietnamese`
- Light-Mode nav-link contrast lock (deployed live SHA): **`8dc0a116`** — `fix(auth): lock .cinematic-auth-nav-link contrast against html.light header a:first-child`
- Docs & verified evidence commit: committed immediately following 6/6 post-guards PASS and pushed to `origin/main` (without `[skip ci]` to trigger GitHub Actions Linux CI).

---

## 6. Rollback Command
```bash
git revert --no-edit 8dc0a116 86c8061b && npm run deploy:all
```
