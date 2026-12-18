# SHARED_PLANS.md — Cross-Platform Shared Plan Ledger (Cloud <-> PC <-> All Devices)

> **Purpose (SSOT):** Single authoritative ledger storing all pending, in-progress, and recently completed cross-platform implementation plans for `47-web` directly in Git (`main`), so any AI session on **Antigravity Cloud / GitHub**, **PC**, or **any other device** can read full context, progress status, and technical constraints immediately without relying on local-only scratch files.

---

## 0. Rules for Reading, Executing & Updating Plans

1. **Sync & Read Before Executing (All Platforms):**
   - Always run `git fetch origin --prune` and fast-forward pull (`git pull --ff-only origin main`) before reading this file.
   - Check the **Status** column and `[ ]` / `[x]` checkboxes below to confirm whether a plan is `COMPLETED`, `READY_TO_RUN`, `WAITING_USER_CHOICE`, `IN_PROGRESS`, or `ON_HOLD_BILLING`.
   - When the user requests executing any plan on **Cloud or any device**, read the corresponding detail section below, check any open questions, execute strictly within the locked technical constraints, verify all release gates, and push to `main`.
2. **Rules for Updating This File:**
   - **On local desktop (PC):** **Only edit and push `docs/SHARED_PLANS.md` when explicitly instructed by the user** (do not overwrite unprompted).
   - **During Cloud wave execution (or when requested by the user):** Check off `[x]` completed waves, record exact verified `Commit SHA` values, and preserve all other plans intact.

---

## 1. Current Plans Summary Table

| ID | Plan Name | Status | Preconditions / Notes | Estimate |
| :--- | :--- | :---: | :--- | :---: |
| **`PLAN-01`** | **100% English-First Codebase Standardization (`PLAN-01 v2`, Option Pa A keeping 7 user-facing `/vi/` locale packs)** | `[x] COMPLETED` | Executed Waves 0–5 (`e70b64d5`, `3701ed36`, `7c877299`, `2ddf092a`, `f35b0a57`, Wave 5 final docs/gate/Suite `#125`) | `3–5 hours` *(5 Waves)* |
| **`PLAN-02`** | **Cinematic Fullscreen Login Portal (`ECHOID Style`) Synced with Admin Brand Identity** | `[x] COMPLETED` | Shipped in Commit `#1` `16f097cc` + Suite `#124` (`124/124` PASS) across Storefront/Seller & Admin Portal | `15–25 mins` |
| **`PLAN-03`** | **Phase 10C Cloudflare Paid Infrastructure Bindings (`Workers Paid`, `R2`, `Vectorize`, `AI`, `Queues`)** | `[ ] PAUSED — Pending explicit Billing approval (Rule 15)` | Requires explicit user confirmation of paid Cloudflare Billing (**Rule 15**) | Per item |
| **`PLAN-04`** | **Storefront Button/Shortcut Deduplication & "Order History" Redesign (6 Languages)** | `[x] COMPLETED` | Shipped across `fb5c540d` -> `c18ce547` -> `8b57cfb8` -> `720630d2` + Suite `#126` (`127/127` PASS, live deployed & verified) | `25-40 mins` *(3 Waves)* |
| **`PLAN-05`** | **Seller Portal "AI & API Connect" 4-Tier UX, 1-Tap Copy MCP & Gemini `[P1-3]` `ABA_PAYWAY` Currency Guard** | `[x] COMPLETED` | Shipped together in `fb5c540d` -> `8b57cfb8` -> `720630d2` + Suite `#127` & Suite `#116` (`127/127` PASS, live deployed & verified) | `20-30 mins` |
| **`PLAN-06`** | **MCP `2025-03-26` Power-Ups, HITL Write Guards, Static OpenAPI 3.1 & Hardened Outbound Event Webhooks** | `[x] COMPLETED (9ed88fb4)` | Shipped in `149292ab` + `d207612c` + `9ed88fb4` (Migration `0113`, Suite `#128`, `130/130` PASS, live `build_id=9ed88fb4`) | `45-75 mins` *(4 Waves)* |
| **`PLAN-07`** | **Seller Telegram Bot Traditional In-Chat Direct Checkout & 6-Language Support (`vi, en, zh, th, lo, ru`)** | `[x] COMPLETED (9ed88fb4)` | Shipped in `149292ab` + `2cb324ee` + `f2a7a905` + `9ed88fb4` (Migration `0114`, Suite `#129`, `130/130` PASS, live `build_id=9ed88fb4`) | `50-80 mins` *(4 Waves)* |
| **`PLAN-08`** | **Dedicated SEO Product Sales Page (`/san-pham/:id`), Seller Content/Warranty Controls & Default `AUTO_VAULT` Codes** | `[x] COMPLETED (9ed88fb4)` | Shipped in `149292ab` + `d07d5e2e` + `f2a7a905` + `27434b0b` + `9ed88fb4` (Migration `0115`, Suite `#130`, `130/130` PASS, live `build_id=9ed88fb4`) | `60-90 mins` *(4 Waves)* |
| **`PLAN-09`** | **Full-Repository 9-Layer Code Audit & Remediation (Autonomous Cloud Execution + Super-Union)** | `[x] COMPLETED (7d041f36)` | Completed all 4 Cloud phases + zero-loss super-union (`42436a1d` Wave A, `0b5cb583` Wave B, `c0a5c9e5` merge, `63b5a732` TS `524 -> 502`, `7d041f36` live via CI Run `50185358317`, `132/132` suites / `18/18` unified Suite `#132`, `0` prod CVEs, `7/7` WebP live QA, report `docs/report_plan09_full_9layer_audit_17_12.md`) | `45-75 mins` *(4 Phases)* |
| **`PLAN-10`** | **Dedicated 6-Language Guide Subdomain (`guide-universal-mall.pages.dev`, 22 Guides) & AI Quick-Execute Hub (`/ai`)** | `[x] COMPLETED (110a016c)` | Shipped in `110a016c` (`$0 Free` 3rd Pages site auto-created & deployed via CI Run `50229891660`, `133/133` suites incl. Suite `#133`, `144`-URL sitemap, `6` AI endpoints, `6/6` WebP live QA, report `docs/report_plan10_guide_subdomain_6lang_ai_18_12.md`) | `45-75 mins` *(4 Waves)* |
| **`PLAN-11`** | **Full 3-Portal MCP/API Coverage (`22` Buyer / `22` Seller / `12` Admin Tools), Shared Resources, A2A Card, 7 WebMCP Tools & Granular Scope Toggles** | `[x] COMPLETED (1df9fbda)` | Shipped in `2e670c2c` -> `cbfa7056` -> `57d3ada7` -> `f169f429` -> `95dde1ed` -> `1df9fbda` (`$0 Free`, `0` new D1 migrations [`115/115`], `134/134` suites incl. Suite `#134`, `14/14` clean-worktree gates, Build-Once 3-origin deploy, `12/12` WebP Visual QA PASS, report `docs/report_plan11_full_3portal_mcp_and_toggles_18_12.md`) | `45-75 mins` *(4 Lanes)* |
| **`PLAN-12`** | **Complete TypeScript Debt Zero Closure (`338 -> 0` Across `992` Files, `0` Cheats, `tsc-baseline.json = 0`) & Hidden Runtime Bug Remediation** | `[x] COMPLETED` | Executed on top of `1d3752db` (`0` new D1 migrations [`115/115`], `$0 Free`, Google OAuth kept OFF, `338 -> 0` TS errors across `87 -> 0` files with `0` cheats, `scripts/tsc-baseline.json` locked at `0`, `136/136` suites PASS, report `docs/report_ts_debt_zero_closure_18_12.md`) | `20-35 mins` *(6 Steps)* |

---

## 2. Details for `PLAN-01`: 100% English-First Codebase Standardization (`PLAN-01 v2` — `[x] COMPLETED`)

- **Status:** `[x] COMPLETED` *(Option Pa A locked and completed across Waves 0–5: Wave 0 `e70b64d5`, Wave 1 `3701ed36`, Wave 2 `7c877299`, Wave 3 `2ddf092a`, Wave 4 `f35b0a57`, Wave 5 final docs/gate/Suite `#125` commit)*
- **Locked Language Policy:**
  1. **`100%` Standard English (`EN`)** for all source code, comments, JSDoc, console/worker logs, API error codes & messages, AI rules (`AGENTS.md`, `GEMINI.md`, `.agents/**`), `.github/**`, `scripts/`, `tests/`, and active documentation under `docs/` *(no random mixing of 5 languages in source code, avoiding UTF-8 byte bloat, preventing rule files from exceeding the `22 KB` cap, keeping `dist/_worker.js` lean, and preserving AI token efficiency)*.
  2. **ASCII Vietnamese (`0` Vietnamese diacritics)** only where immutable identifiers cannot be renamed without breaking compatibility: D1 database name (`47webdanganh`), SEO-compatible routes (`/gian-hang/:slug`, `/dieu-khoan`, `/chinh-sach-bao-mat`, `/ban-hang`, `/dang-nhap`), already-applied D1 migration filenames (`0001..0112`), and Vietnamese bank proper names (`Ngan hang TMCP...` in `0069_scam_risk_v1.sql`).
  3. **Live Storefront & Portal UI Locales (`src/locales/`):**
     - **Selected Default — Option Pa A (`Recommended`):** Preserve the 7 user-facing Vietnamese locale pack files (`src/locales/vi.json` & `src/locales/packs/*-vi.json`) so end users continue to have all 6 storefront/portal languages (`EN` default + `ZH, TH, LO, RU, VI`) and `verify-pages-release.mjs` (`/vi/`) stays green.
     - **Option Pa B (Not Selected):** Removing `/vi/` from live UI was not requested and remains unselected.

### 2.1. Pre-Cleanup Baseline Audit (`b017085c`)
- **Measured scope prior to legacy removal (`b017085c`):** `953` files / `68,705` lines with Vietnamese diacritics, `202` ASCII-Vietnamese filenames, `56` files with Vietnamese URL slugs, **`14` Frontend files using `.includes("...Vietnamese...")`**, **`100` test files in `scripts/tests/`** containing Vietnamese strings, and **`27,638` lines** inside 3 historical archive files (`CHANGELOG_ARCHIVE_2026.md`, `KNOWN_ISSUES_ARCHIVE_2026.md`, `check_hardcoded_i18n_all.txt`).

### 2.2. Invariants & 3 Critique Rounds (All 5 Risks Locked)
- **Non-Goals:** Never rename D1 tables/columns, never alter DB status enums (`PAID`, `PENDING_PAYMENT`, etc.), never alter API/JSON keys, never alter security prefixes (`wcg_`, `pine_auth_token`), and never modify legacy projects outside this repository.
- **Round 1 (FE<->BE Contract & Regression Suites):** Refactored the `14` `src/` files using `.includes(vi)` to structured `errorCode` (`UPPER_SNAKE_CASE`) checks in **Wave 0** before translating backend error messages; updated corresponding tests in the same wave so `npm test` stayed `100%` green on every commit; updated comments/display labels inside `functions/migrations/*.sql` without altering applied DDL.
- **Round 2 (Byte Budgets, Worker & i18n):** English standardization reduced `AGENTS.md`/`GEMINI.md` byte footprints by `35–50%` and kept `dist/_worker.js` lean; all files written as UTF-8 without BOM (`check:utf8-logs` PASS), keeping `check:i18n = 0/0` & `check:locale-parity = 0`.
- **Round 3 (Token Efficiency, Git History & Rollback):** Condensed the `27,638`-line historical archives into compact English milestone indexes citing Git commit `de267803` for lossless historical retrieval, keeping each wave as an atomic green commit for straightforward `git revert <sha>`.

### 2.3. `PLAN-01 v2` Execution Checklist
- [x] **Pre-Wave:** Synced after 4-wave legacy game/news/giftcode removal (`de267803`) and established the exact remaining file list.
- [x] **Wave 0 (`e70b64d5` — Vertical Slice + `14` FE `.includes(vi)` Refactor):** Created `scripts/check-no-vietnamese.mjs` (`--scope=...`, Option Pa A 7-file allowlist, `0` diacritics) and migrated frontend error matching to structured `errorCode` checks.
- [x] **Wave 1 (`3701ed36` — Root, Rules, Skills, Workflows & Guardrails):** Standardized `AGENTS.md`, `GEMINI.md`, `PROJECT_MEMORY.md`, `KNOWN_ISSUES.md`, `CHANGELOG.md`, `README.md`, `GIT_WORKFLOW.md`, `.agents/**`, `.github/**`, `public/**`, `index.html`, and guardrail scripts/tests to `100%` English.
- [x] **Wave 2 (`7c877299` — Backend `functions/`, `schema/` & Backend Tests):** Standardized backend comments, logs, API errors, Telegram/Discord templates, and related backend tests (`npm test` `100%` PASS).
- [x] **Wave 3 (`2ddf092a` — Frontend `src/` outside `locales/` & UI Tests):** Standardized frontend comments, UI fallbacks, policy/marketing data, and UI tests (`check:i18n=0/0`, `tsc:ratchet` `perFileDiffZeroPassed=true`).
- [x] **Wave 4 (`f35b0a57` — `scripts/` & `apps/scamer/`):** Standardized CLI scripts, test assertions, and `apps/scamer/` to English/ASCII while preserving the 7 allowlisted VI locale packs (Option Pa A).
- [x] **Wave 5 (Final `docs/` Cleanup, Guard Gate & Suite `#125`):** Condensed historical archives citing `de267803`, translated active `docs/` & `cold_review_*.md` files, enforced `scripts/check-no-vietnamese.mjs` in guardrails + CI, added Suite `#125`, and verified full release gates.

---

## 3. Details for `PLAN-02`: Cinematic Fullscreen Login Portal (`ECHOID Style`) Synced with Admin Brand Identity (`[x] COMPLETED`)

- **Status:** `[x] COMPLETED` *(Shipped in Commit `#1` SHA `16f097cc` + regression Suite `#124` (`124/124` PASS))*
- **Scope Delivered:** Applied the `100vh`/`100svh` fullscreen cinematic login experience (`ECHOID` style — `#000` canvas, full-bleed CloudFront background video, crisp `border-radius: 0` geometry, self-hosted `Sora` + `JetBrains Mono`) to **BOTH**:
  1. **Storefront & Seller Login/Register/Forgot-OTP (`src/components/AuthModal.tsx`)** + direct route access via `/login`, `/dang-nhap`, `/en/login` in `src/App.tsx`.
  2. **Admin Portal Login (`src/admin/components/AdminLoginGuard.tsx`)** on `admin-universal-mall.pages.dev`.
  Achieved **100% automatic live sync** whenever Admin updates brand name, tagline, logo, or accent theme (`BrandIdentityModule` / `useBrand()`).

### 3.1. Technical Specifications & Immutable Assets
- **Media URLs (preserved verbatim):**
  - Video MP4: `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_133255_956f653f-5d80-4b06-abd5-0f46c98b60fa.mp4` (`autoPlay muted loop playsInline preload="auto"`, `position: absolute; inset: 0; z-index: -1; width/height: 100%; object-fit: cover; object-position: center`).
  - Poster PNG: `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_132328_5f9029c8-218f-4489-82b6-29ff2849920e.png` (static fallback when `prefers-reduced-motion: reduce`, collapsing animations/transitions to `0.01ms`).
- **Self-Hosted Fonts `Sora` (`200/300/400`) & `JetBrains Mono` (`300/400/500`) — Zero Google Fonts CDN:**
  - Never load `fonts.googleapis.com` or `fonts.gstatic.com` in `index.html` or CSP (preserves `scripts/tests/test_post_55979bb_full_closure.ts:467` and `CSP font-src 'self' data:;`).
  - Bundled self-hosted `.woff2` `latin + vietnamese` subsets (`<= 120 KB` total) inside `public/fonts/` with `@font-face` (`font-display: swap`).
- **CloudFront Video CSP Alignment (100% synchronized across both files):**
  - Added `media-src 'self' https://d8j0ntlcm91z4.cloudfront.net;` to `STANDARD_HTML_CSP` in **BOTH** `functions/services/html_security_headers.ts` and `public/_headers` (keeping exact string parity so `test_pr1_security_hardening.ts` & `test_seller_telegram_bot.ts` PASS).

### 3.2. Layout, Motion & Brand Identity Sync (`useBrand()`)
- **3-Row Shell (`grid-template-rows: auto 1fr auto`, `100vh`/`100svh`, `min-height: 640px`, compact handling at `max-height: 640px`):**
  - **Dual Desktop Scrim (`>= 721px`):** Horizontal `transparent 0% -> 45% -> rgba(0,0,0,0.45) 72% -> rgba(0,0,0,0.72) 100%` + vertical `rgba(0,0,0,0.55) 0% -> transparent 22% -> 78% -> rgba(0,0,0,0.65) 100%`. Mobile (`<= 720px`): vertical `rgba(0,0,0,0.6) 0% -> rgba(0,0,0,0.25) 30% -> rgba(0,0,0,0.75) 100%`.
  - **Top Navbar:** Left shows `brand.logoUrl` (when configured) + `brand.shortName || brand.brandName` (`Sora 200`, `letter-spacing: 0.16em`). Right on Desktop (`>= 901px`) shows real platform links (`JetBrains Mono 400`, uppercase), language switcher, `1px` bordered CTA button, and close `X` control (in modal mode). Mobile (`<= 900px`) uses a `44x44` hamburger button (3 `22x1px` bars morphing into `X` over `0.45s cubic-bezier(0.16, 1, 0.3, 1)`) opening a fullscreen circular-reveal menu (`clip-path: circle(3% at calc(100% - 42px) 42px)` -> `circle(150% ...)`, `0.7s`, staggered `70ms` item slide-in, `role="dialog"`, `aria-modal`, `Escape`/backdrop close with focus restoration).
  - **Form Container:** Desktop (`>= 721px`) right-aligned `width: min(34vw, 620px); min-width: 380px` (`<= 1100px`: `min(70vw, 520px)`). **Mobile (`<= 720px`)** rendered inside a frosted dark glass panel (`rgba(6,6,10,0.72)` + `backdrop-filter: blur(18px)`) **vertically centered (`margin-block: auto`, `20px` horizontal margin)** to prevent bottom-edge browser clipping.
  - **`useBrand()` Live Sync (`BrandContext.tsx` / `wcg_brand_identity_v1`):**
    - Storefront/Seller: `brand.shortName || brand.brandName` (H1 scales via `clamp(36px,4.4vw,76px)` for `> 10` characters to keep `0px` horizontal overflow) + `brand.taglineVi`/`brand.taglineEn`.
    - Admin: `brand.adminPortalName || brand.brandName` + `[ ADMIN SECURITY GATE ]` chip.
    - Dynamic `--brand-accent` mapped from `brand.themeAccent` (`orange: #F97316`, `blue: #38BDF8`, `red: #F43F5E`, `green: #10B981`, `purple: #A855F7`) applied cleanly to chips, focused input underlines, primary button, and `focus-visible` outlines.
    - Transparent `1px` underline inputs, `border-radius: 0`, font size `clamp(16px, 0.95vw, 18px)` (`>= 16px` preventing iOS auto-zoom).
    - Dynamic legal footer displaying `brand.brandName` + real `${langPrefix}/chinh-sach-bao-mat` & `${langPrefix}/dieu-khoan` links.

### 3.3. Preserved Regression Test Contracts
- **`AuthModal.tsx`:** Preserved full-viewport `<AccessibleModalShell>` (`<dialog>` Top Layer), `0` hooks after `return null` (`check:hooks=0`), `id="auth-modal-title"`, `data-testid="auth-forgot-password-btn"`, `/dieu-khoan` link, Turnstile widget, and automatic hiding of Google OAuth when `VITE_GOOGLE_CLIENT_ID` is empty.
- **`AdminLoginGuard.tsx`:** Preserved `htmlFor="admin-login-identifier"` (`id="admin-login-identifier"`), `htmlFor="admin-login-password"` (`id="admin-login-password"`), `aria-pressed={showPassword}`, `touch-target-44` + `min-w-[40px] min-h-[40px]` on the password visibility toggle, and `scope="admin"` passed to Turnstile.
- **6 Languages:** All new keys added across all 6 language packs (`vi, en, zh, lo, th, ru`) inside `src/locales/packs/`, keeping `th-*.js < 650 KiB`, `check:i18n=0/0`, and `check:locale-parity=0`.

### 3.4. `PLAN-02` Execution Checklist (`16f097cc`, Suite `#124`)
- [x] Self-hosted `.woff2` `Sora` & `JetBrains Mono` in `public/fonts/` + added `media-src` in both `html_security_headers.ts` & `public/_headers` (`16f097cc`).
- [x] Created `src/components/auth/cinematicAuth.css` & `src/components/auth/CinematicAuthShell.tsx` (`16f097cc`).
- [x] Integrated into `src/components/AuthModal.tsx`, `src/App.tsx` (`/login`, `/dang-nhap`, `/en/login`), & `src/admin/components/AdminLoginGuard.tsx` + added 6-language keys in `src/locales/packs/` (`16f097cc`).
- [x] Added regression Suite `#124` (`test_plan02_cinematic_auth_shell.ts`, `124/124` PASS), verified Desktop `1366x768` & Mobile `390x844` with live brand-identity sync, passed release gates, and deployed via `main` (`16f097cc`).

---

## 4. Details for `PLAN-03`: Phase 10C Cloudflare Paid Bindings (`[ ] PAUSED — Pending explicit Billing approval (Rule 15)`)

- **Status:** `[ ] PAUSED — Pending explicit Billing approval (Rule 15)` *(strictly follows **Rule 15** — execute only after explicit owner confirmation of Cloudflare paid billing)*
- **Planned Scope Upon Activation:** Upgrade to `Workers Paid` (`$5/month`), attach live bindings for `R2` (large digital product file delivery), `Vectorize` + `Workers AI` (semantic hybrid search), and expanded `Queues`.

---

## 5. Details for `PLAN-04` & `PLAN-05`: Storefront Dedup, 6-Language "Order History", Seller "AI & API Connect" & `ABA_PAYWAY` Guard (`[x] COMPLETED`)

- **Status:** `[x] COMPLETED` *(Shipped in `fb5c540d` -> `c18ce547` -> `8b57cfb8` -> `720630d2`, Suites `#116`, `#126`, `#127` — `127/127` suites PASS, deployed live on `universal-mall-shop` & `admin-universal-mall`, report [`docs/report_plan04_plan05_aba_hotfix_17_12.md`](report_plan04_plan05_aba_hotfix_17_12.md))*
- **Core Objectives:**
  1. **Wave 0 (`ABA_PAYWAY` `[P1-3]` Security Hotfix):** Enforced `requireCurrency: true` & `missingCurrency: true` on `ABA_PAYWAY` webhooks (no fallback to `gateway.settlement_currency`) + fail-closed empty-secret assertions across `AIRWALLEX`, `ABA_PAYWAY`, and `SETU_UPI` in Suite `#116`.
  2. **Wave 1–2 (`PLAN-04` — Storefront Deduplication & 6-Language "Order History" Redesign):**
     - **Kept:** Brand Logo + `Mall Home` + `Back to Mall`, standard Footer navigation links, and all 6 MOIT policy links (`/ho-tro-truc-tuyen`).
     - **Deduplicated:** Reduced default enabled shortcuts under Hero from `8 -> 4` non-duplicate items (`shortcut_protection_168h`, `shortcut_digital_deals` with icon fixed `⚡ -> ✨`, `shortcut_vouchers`, `shortcut_deal_hunter`) in `grid-cols-2 sm:grid-cols-4`; reconciled untouched legacy 8-shortcut + `vouchers_section` D1 payloads (`dedup_v1_preserved`) + bumped `ETag` to `W/"sections-v2-${currentEpoch}"`; removed trailing `All (N packs)` hot-link & redundant Desktop Topbar `Messages`; refined Footer Col 4 to `"Help Center & FAQ"`.
     - **Redesigned `MyReceivedCodesModal.tsx` & 6-Language Rename:** Synced `"Order History"` across all 6 languages (`vi, en, zh, th, lo, ru`), upgraded to centered Top Layer `<AccessibleModalShell>`, explicit Light/Dark contrast, 3 tabs (`My Orders` default, `Recurring Plans`, `Mission Rewards & Perks`), Guest CTA card, 4-tile KPI strip, search + 5 status filters, 3-tier order cards with masked/revealable key box hidden on empty/`REFUNDED`, preserved `buyer-r2-download-btn`, lazy `<ShippingTrackingModal>`, and `Load More` pagination.
  3. **Wave 3 (`PLAN-05` — Seller "AI & API Connect" 4-Tier UX & 1-Tap Copy MCP):** Added compact 1-line `UserAiApprovalsCard` (`compactWhenEmpty`), collapsible `SellerRemoteMcpCard`, 4-tier `SellerCenterView.tsx` `#/api-keys` (compact HITL -> Quick AI & API Connect with 1-tap `Create Key & Copy MCP`, Web Crypto `X-Device-Id`, RAM-only `sessionActiveRawKey`, 3 `flex-wrap` tabs `MCP JSON | REST API / n8n | Prompt /llms.txt`, `wcg_sk_` prefix -> Keys & Devices table with `Rotate & Copy MCP` -> collapsible Advanced Settings), non-overlapping `<AccessibleModalShell>` key modals, and 6-language `"AI & API Connect"` labels.
- **Execution Checklist:**
  - [x] **Wave 0 (`fb5c540d`):** `ABA_PAYWAY` `requireCurrency: true` & empty-secret assertions (`Suite #116`).
  - [x] **Wave 1 (`fb5c540d`, `c18ce547`):** Storefront deduplication, D1 one-time reconciliation (`dedup_v1_preserved`), and `sections-v2-` ETag sync.
  - [x] **Wave 2 (`fb5c540d`):** 6-language `"Order History"` rename & `<AccessibleModalShell>` 3-tab redesign (`Suite #126`).
  - [x] **Wave 3 (`fb5c540d`, `8b57cfb8`):** Seller `"AI & API Connect"` 4-tier UX, 1-tap Copy MCP, modal copy gap & mobile tab wrap (`Suite #127`).
  - [x] **Wave 4 (`720630d2`):** `10/10` Clean-Worktree (`127/127` PASS), Build-Once deploy, live probes, 15-screenshot CDP Visual QA (`VISUAL_INSPECTION: PASS`), docs & `origin/main` push.

---

## 6. Details for `PLAN-06`, `PLAN-07` & `PLAN-08`: MCP/Webhooks, Telegram Bot 6-Lang Direct Checkout & Dedicated Product Sales Page (`[x] COMPLETED`)

- **Status:** `[x] COMPLETED (9ed88fb4)` *(Shipped in `149292ab` -> `d207612c` -> `2cb324ee` -> `d07d5e2e` -> `f2a7a905` -> `27434b0b` -> `9ed88fb4`, Migrations `0113`–`0115` [`115/115`], Suites `#128`–`#130` [`130/130` PASS], `21/21` WebP `VISUAL_INSPECTION: PASS`, live verified at `build_id=9ed88fb4`, report [`docs/report_plan06_plan07_plan08_unified_18_12.md`](report_plan06_plan07_plan08_unified_18_12.md))*
- **Summary:** Delivered `PLAN-06` (MCP `2025-03-26`, HITL write tools, static `public/openapi/*.json`, hardened Outbound Event Webhooks — Migration `0113`), `PLAN-07` (6-language Seller Telegram Bot dictionaries + traditional in-chat checkout wizard & Universal QR delivery — Migration `0114`), and `PLAN-08` (Dedicated `/san-pham/:id` SEO Product Page, Seller-controlled honest warranty/content + default `AUTO_VAULT` initial codes — Migration `0115`).

---

## 7. Details for `PLAN-09`: Full-Repository 9-Layer Code Audit & Remediation (`[x] COMPLETED`)

- **Status:** `[x] COMPLETED (42436a1d, 0b5cb583, c0a5c9e5, 63b5a732, 7d041f36)` *(Full blueprint: [`docs/plans/plan_09_full_codebase_9layer_audit_and_fix.md`](plans/plan_09_full_codebase_9layer_audit_and_fix.md); unified findings ledger: [`docs/audit_9layer_findings_plan09.md`](audit_9layer_findings_plan09.md); Cloud Super-Union 6-item report: [`docs/report_plan09_full_9layer_audit_17_12.md`](report_plan09_full_9layer_audit_17_12.md); earlier `1b3c4044` report: [`docs/report_plan09_full_9layer_audit_18_12.md`](report_plan09_full_9layer_audit_18_12.md); live evidence: [`docs/plan09_live_verify_17_12.log`](plan09_live_verify_17_12.log) & [`docs/visual_evidence/plan09_audit_17_12/`](visual_evidence/plan09_audit_17_12/))*
- **Target Execution Environment:** Executed autonomously on **Antigravity Cloud** (zero local Wrangler OAuth dependency; verified commits pushed to `origin/main` for GitHub Actions CI Run `50185358317` test, D1 `115/115` migrate-verify, Cloudflare Pages auto-deploy, and live `X-Build-Id=7d041f36` + real Headless Chromium CDP visual verification).
- **9 Audit Layers Covered:**
  1. Static Types (`tsc:ratchet 524 -> 519 -> 502`, `97` debt files, `perFileDiffZeroPassed=true`), React Hooks (`check:hooks=0`), and silent `catch` blocks on financial/order/webhook paths.
  2. D1 Schema parity (`schema/d1_prod_schema.sql`, Migrations `0113..0115`), atomic `db.batch()` entry/exit guards, `CHECK`/`UNIQUE` safety, `<= 100`-param chunking, and query projection/indexing.
  3. Edge Security (`P0/P1` priority): Auth/RBAC/IDOR, `/api/sync` sensitive key lock (`401` on `wcg_crawler_api_config_v1` / `wcg_admin_sepay_v4` / `pine_admin_sepay_v4` & unauth POST), payment & bot webhook signature/currency/amount/timestamp/dedup, SSRF + DNS (`ssrf_service.ts`), AI/MCP Prompt Injection + HITL, SQLi/XSS/CSP parity, `check:rule10=0`.
  4. Business Logic & Edge Cases: pending order expiry (`REMOTE_MCP` no phantom `+1` stock), `REFUNDED` code/R2 revocation, `platformWalletEnabled=false`, Telegram 64B `callback_data` & 3500-char chunking, `AUTO_VAULT` AES-256-GCM atomicity, strict `warranty_hours = 0`.
  5. 6-Language i18n & English-First Codebase (`check:i18n=0/0`, `check:locale-parity=0`, `check:no-vietnamese=0`, `productReviews.starsLabel`, `common.refresh`, `telegram-bot-*.json`).
  6. UI/UX, Responsive (`1366x768` & `390x844`), Light/Dark contrast, `/logo.webp` (`0` `/logo.png` 404s), mobile product sticky CTA (`0px` overlap + `QuickChatWidget` `hideMobileFab`), `/login` mobile drawer CloseWatcher `Escape` guard, Seller `<AccessibleModalShell>`, and honest scope reporting on headless vs PC visual checks.
  7. Performance & Lean Budgets (`check:lean 9/9`, `dist/_worker.js=6.18 MiB`, `AdminApp=224.24 KiB < 600 KiB`, `/openapi/*.json` CORS + Cache-Control, `ETag`/`Cache-Control` + `304 Not Modified` on `/api/products/:id`).
  8. SEO, Routes & Global Policy Compliance (`/product/:id` & `/vi/san-pham/:id` SSR/JSON-LD without colliding with `/san-pham-cam-ban`, `/sitemap.xml` `0` `/store?pkg=` / `0` retired `/game/` or `/news/`, `/llms.txt`, `/.well-known/ucp`, neutral global legal `v3.0`).
  9. Dependencies (`npm audit --omit=dev = 0 vulnerabilities`, `0` `@capacitor/*`/`@types/*` in prod `dependencies`, never `--force`) & CI/Guardrails (`.github/workflows/ci-docs-guardrails.yml`, `ci-deploy-pages.yml` hardening, `check:guardrails`, `check:log-hygiene`, `check:report-integrity`, `check:legal-neutrality`).
- **Execution Checklist:**
  - [x] **Phase 0 (Baseline):** Synced `origin/main` and captured all baseline gate outputs prior to editing.
  - [x] **Phase 1 (9-Layer Read-Only Audit):** Produced evidence-backed ledger `docs/audit_9layer_findings_plan09.md` (`P0/P1/P2/P3` with `file:line` + repro across all 9 layers).
  - [x] **Phase 2 — Wave A (`42436a1d` / `4e86347a` — `P0/P1` Security, D1 & Logic Fixes):** Patched all verified Wave A findings + added regression Suite `#132` (`scripts/tests/test_plan09_full_audit_remediation.ts`), verified by 3x adversarial critique.
  - [x] **Phase 2 — Wave B (`0b5cb583` / `2c83f73d` — `P1/P2` Static, UI, i18n, SEO, Perf & CI/Deps Fixes):** Patched all verified Wave B findings, eliminated all prod `npm audit` advisories (`0 vulnerabilities`), and verified by 3x adversarial critique (including live Headless Chromium visual/keyboard checks).
  - [x] **Phase 3 (Super-Union Merge `c0a5c9e5`, TS Ratchet `63b5a732` `519 -> 502`, Live Deploy `7d041f36` & Visual QA):** Merged both Cloud and `origin/main` remediation sets with `0` conflict markers, passed **`132/132` suites (`18/18` unified Suite `#132`)**, deployed live via CI Run [`50185358317`](https://github.com/trduck19-netizen/47-web/actions/runs/50185358317) (`X-Build-Id=7d041f36`, D1 `115/115`), verified all live read-only HTTP/security/SEO/ETag checks + `7/7` visually inspected WebP screenshots (`docs/visual_evidence/plan09_audit_17_12/`), and published `docs/report_plan09_full_9layer_audit_17_12.md`, `CHANGELOG.md` (`#633`), & `KNOWN_ISSUES.md` (`ISSUE-458`).

---

## 8. Details for `PLAN-10`: Dedicated 6-Language Guide Subdomain (`guide-universal-mall.pages.dev`) & AI Quick-Execute Hub (`/ai`) (`[x] COMPLETED`)

- **Status:** `[x] COMPLETED (110a016c)` *(Standard 6-Item Report: [`docs/report_plan10_guide_subdomain_6lang_ai_18_12.md`](report_plan10_guide_subdomain_6lang_ai_18_12.md); live verification log: [`docs/plan10_live_verify_18_12.log`](plan10_live_verify_18_12.log); visual evidence: [`docs/visual_evidence/plan10_guide_subdomain/`](visual_evidence/plan10_guide_subdomain/); CI Run [`50229891660`](https://github.com/trduck19-netizen/47-web/actions/runs/50229891660))*
- **Scope Delivered (`110a016c`, `48` files, `0` new D1 migrations [`115/115`], `0` new npm packages, `$0 Free` Cloudflare Pages 3rd site)**:
  1. **Dedicated 3rd Cloudflare Pages Site (`guide-universal-mall.pages.dev`) & Edge SSR (`functions/routes/guide_routes.ts` `12,055 B` minified)**: Host-aware SSR across all 6 languages (`en, vi, zh, th, lo, ru`), canonical + 7-tag `hreflang`, `TechArticle` + `HowTo` JSON-LD, `1` CSP + `X-Frame-Options: DENY`, `/huong-dan` -> `301 /vi/huong-dan` (`Vary: Accept`), `/admin` -> `302 https://admin-universal-mall.pages.dev/admin`, AI-bot `robots.txt`, `144`-URL `/sitemap.xml`, D1-optional resilience (`env.DB ? ... : DEFAULT_BRAND_IDENTITY`), and Storefront `/llms.txt` & `/.well-known/ucp` cross-links.
  2. **Machine-Readable AI Endpoints & Content Negotiation (`public/ai-guide/*`)**: Served `/ai.md`, `/ai/buyer-mcp.md`, `/ai/seller-mcp.md`, and `/ai/playbook.json` with `Access-Control-Allow-Origin: *`, plus `Accept: text/markdown` negotiation on guide articles (`200` / `%ZZ -> 400` / unknown slug -> `404`).
  3. **6-Language 22-Guide Portal & Flagship `/ai` Quick-Execute Hub (`src/guide/*`, `src/locales/packs/guide-*.json` `633x6`, 9th allowlisted VI pack)**: Lazy-loaded `GuidePortalApp` (`88.58 KiB`) covering 22 articles across 5 tracks, interactive `/ai` Hub (34 MCP `2025-03-26` tools, 1-click Master Prompt, Buyer/Seller/Per-Shop MCP JSON generator using `wcg_ai_usr_CHANGE_ME`, `X-Mall-Mode: sandbox` toggle, 6 prompts, webhooks & error matrix), `Ctrl+K` Search Modal (`type="text" inputMode="search"`, single-press `Escape`), mobile drawer, and cross-portal links from Storefront/Seller/Support/Features.
  4. **3-Site CI Auto-Deploy, Suite `#133` & Live Post-Deploy QA**: Automated `$0 Free` `guide-universal-mall` project creation/deploy/verify/rollback in `.github/workflows/ci-deploy-pages.yml` and `scripts/{deploy-all,verify-pages-release}.mjs`, passed **`133/133` suites**, `PRODUCTION_VERIFY_EXIT = 0` across all 3 origins (`X-Build-Id = 110a016c`), `PROBES_FAILED = 0`, and `6/6` visually inspected WebP screenshots (`77.4–86.5 KB <= 350 KB`, `0` errors, `0px` overflow).
- **Execution Checklist:**
  - [x] **Wave 1 (`110a016c`):** Edge Worker `guide_routes.ts`, machine-readable `public/ai-guide/*`, Storefront `llms.txt` & UCP cross-links, and 3-site CI/verification pipeline.
  - [x] **Wave 2 (`110a016c`):** `GuidePortalApp`, `AiQuickExecuteHub`, `GuideSearchModal`, `guideCatalog`, `guideRouting`, and 6 lazy `guide-*.json` locale packs (`633` keys x 6, 9-file VI allowlist).
  - [x] **Wave 3 (`110a016c`):** Cross-portal links (`MallFooter`, `SupportCenterView`, `SellerPortalTopbar`, `PlatformFeaturesView`), **Suite `#133`**, and 2-round adversarial critique remediation (`#134`).
  - [x] **Wave 4 (`110a016c` + CI Run `50229891660`):** 3-site CI auto-deploy (`universal-mall-shop`, `admin-universal-mall`, `guide-universal-mall`), live HTTP/AI/sitemap probes (`PROBES_FAILED = 0`), real Headless Chromium CDP live QA (`6/6` WebP `VISUAL_INSPECTION: PASS`), English report, and memory updates.

---

## 9. Details for `PLAN-11`: Full 3-Portal MCP/API Coverage & Granular Scope Toggle UX (`[x] COMPLETED`)

- **Status:** `[x] COMPLETED (1df9fbda)` *(Commits: `2e670c2c` Lane 1 Core, `cbfa7056` Lane 3 Seller MCP, `57d3ada7` Lane 4 Admin MCP, `f169f429` Lane 2 Buyer MCP, `95dde1ed` unified Suite `#134`, `1df9fbda` Guide Portal 22+22 parity; Standard 6-Item Report: [`docs/report_plan11_full_3portal_mcp_and_toggles_18_12.md`](report_plan11_full_3portal_mcp_and_toggles_18_12.md); machine metrics: [`docs/release_metrics_1df9fbda.json`](release_metrics_1df9fbda.json); visual evidence: [`docs/visual_evidence/plan11_mcp_3portal_18_12/`](visual_evidence/plan11_mcp_3portal_18_12/))*
- **Scope Delivered (`0` new D1 migrations [`115/115`], `0` new npm packages, `$0 Free`, `Pine Game Store` untouched `ACTIVE`):**
  1. **Lane 1 (`2e670c2c`):** MCP `2025-03-26` `annotations` across all 3 portals, 4 shared zero-D1-read `resources/list` + `resources/read` URIs (`-32002` unknown), `/.well-known/ucp` (`22` FX currencies + `admin_endpoint` + `a2a_agent_card`), `public/.well-known/agent.json`, `public/openapi/admin.json` (`3.1.0`), 7 read-only `WebMCP` tools, and hardened `resolveUserAiEndpointPolicy`.
  2. **Lane 2 (`f169f429`):** Buyer MCP expanded to `22` annotated tools (`+6` multi-action tools), safe 4-scope default (`profile`, `shopping`, `digital`, `sponsored_read`), web-only `PATCH /api/user/ai-keys/:id`, expandable 12-scope toggle grid (`UserAiKeysManager.tsx`), `payment_country` search, variant + atomic 2-tier voucher `per_user_limit`/`usage_limit=0` + `DIRECT_UNIVERSAL_QR`/`MOMO`/`ALIPAY` checkout, `get_vault_item` `REFUNDED` mask + `R2_FILE`/`REMOTE_MCP`, `bounty_board`, and `customer_messages` 10/min cap.
  3. **Lane 3 (`cbfa7056`):** Seller MCP expanded to `22` annotated tools (`+4` multi-action tools), 10 granular CSV scopes (`READ_ONLY` safe default, `normalizeSellerKeyScopeInput` preventing single-token `PRODUCTS`/`ORDERS` escalation), web-only `MEMBER_SESSION` `PATCH /api/seller/api-keys/:id`, `FIXED_BUNDLE_PRICE` `maxPickTotal >30%` Level-4 HITL `SELLER_DEEP_BUNDLE_CREATE` + atomic web approval, masked `list_vault_codes`, `SellerApiKeyScopeToggles.tsx`, and `bulk_update_products` strictly absent.
  4. **Lane 4 (`57d3ada7`), Suite `#134` (`95dde1ed`) & Guide Parity (`1df9fbda`):** Admin MCP server (`/api/mcp/admin`, 6 read-only triage + 6 opt-in moderation tools, ISO `'T'` SLA breach detection, single-pass `verifyAdminAuthAnyScope`, `X-Admin-Key` CORS, `pine-game-store` `403 PROTECTED_STORE` across all 4 shop-targeting tools, zero wallet-adjust/payout tools), `ADMIN_MCP_READ` + Rule 8 `ALL_API_SCOPES` parity (`TIER0=28`), `AdminMcpQuickConnectCard.tsx`, unified **Suite `#134`** (`134/134` PASS), and Guide Portal `22+22` parity (`Suite #133` `6/6` PASS).

---

## 10. Details for `PLAN-12`: TypeScript Debt Zero Closure (`338 -> 0`) & Hidden Runtime Bug Fixes (`[x] COMPLETED`)
- **Objective:** Drive remaining TypeScript debt from `338` errors (`87` files on `1d3752db`) down to **`0`** across the full repository (`992` files) without disabling checks or introducing `@ts-ignore`/`@ts-expect-error`/new `: any`/`as any`/`as unknown as`, while fixing every real hidden bug exposed during type resolution and keeping Google OAuth OFF and `PLAN-03` paused.
- **Delivered Scope (`0` new D1 migrations [`115/115`], `0` new npm packages, `$0 Free`):**
  1. **Zero Errors & Baseline Lock:** `tsc --noEmit` exited `0` (`0` errors across `992` files / `665,865` lines) and `scripts/tsc-baseline.json` ratcheted to `"maxTotalErrors": 0, "filesWithDebtCount": 0, "byFile": {}`.
  2. **Hidden Runtime Bugs Fixed:** Fixed positional `invalidateCatalogEdgeCache` args (`functions/api/store/manage.ts`), `logAdminAudit` `actorName`/`adminId`/`adminName` keys across admin/store APIs, missing `dataService.saveClaimedCode()` for Lucky Wheel drops, `TelegramHomeBanner`/`TelegramView` `authService.getToken()` & `dataService.getCurrentUser()` auth lookups, `FloatingNotificationModule` Event Spotlight entity field mappings, ES2020 `Object.prototype.hasOwnProperty` in `Toast.tsx`, `StorefrontView.tsx` `INDUSTRY_PRESETS`, and admin modal/card props (`maxWidth`, `variant`, `subtext`, `color="sky"`).
  3. **Full Verification:** `136/136` regression suites PASS (`failed = 0`), `check:i18n = 0/0`, `check:locale-parity = 0`, `check:no-vietnamese = 0`, `check:legal-neutrality = 0`, `check:hooks = 0`, `check:rule10 = 0`, `check:f12-en = PASS (210/210)`, and Lean Guard build PASS (`AdminApp = 224.12 KiB`, `dist/_worker.js = 6.37 MiB`).

---

## 11. Previously Completed Major Roadmaps (Quick Reference)
- **Master Plan Phases `0 -> 8` (`Migrations 0093..0110`)**: `100%` completed & live.
- **Consolidated 3-Wave `$0` Roadmap (`Phases 9, 10A, 10B`, `Migration 0111`, `Suites #115–#117`)**: `100%` completed & live.
- **5-Wave 106-Bug Sitewide Remediation Plan `$0` (`Migration 0112`, `Suites #118–#122`, TS `686 < 700`)**: `100%` completed & live (`docs/bao_cao_sua_106_loi_5_dot_16_12.md`).
- **4-Wave Legacy Game/News/Giftcode Cleanup (`Suite #123`, `4a5faa09` / `de267803`)**: `100%` completed & live.
- **Automated Cloud -> Cloudflare Deploy (`CI Test & Deploy Cloudflare Pages`)**: `100%` green since commit `42be63ea` (Skills & Rules synced at `b017085c`, 3-site `guide-universal-mall` live since `110a016c`).
