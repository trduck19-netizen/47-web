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
| **`PLAN-04`** | **Storefront Button/Shortcut Deduplication & "Order History" Redesign (6 Languages)** | `[ ] READY_TO_RUN` | Preserves current visual theme & sensible UX links; full technical spec in `docs/plans/plan_04_storefront_dedup_and_order_history.md` | `25-40 mins` *(3 Waves)* |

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

## 5. Details for `PLAN-04`: Storefront Button/Shortcut Deduplication & "Order History" Redesign (`[ ] READY_TO_RUN`)

- **Status:** `[ ] READY_TO_RUN` *(Full engineering specification, 3-round critique, file-by-file blueprint & verification plan stored at [`docs/plans/plan_04_storefront_dedup_and_order_history.md`](plans/plan_04_storefront_dedup_and_order_history.md))*
- **Core Objectives:**
  1. **Storefront Deduplication (Preserve Current Theme & Sensible UX Links):**
     - **Keep:** Brand Logo + `Mall Home` + `Back to Mall` (all return to Home), standard Footer navigation links (Seller Portal, Telegram, Download APK, Language Selector, Warranty), and all 6 MOIT policy links (`/ho-tro-truc-tuyen` required by `test_moit_compliance_and_policies.ts`).
     - **Deduplicate:** Reduce default enabled shortcuts under Hero from `8 -> 4` non-duplicate items (`shortcut_protection_168h`, `shortcut_digital_deals` with icon fixed `⚡ -> ✨`, `shortcut_vouchers`, `shortcut_deal_hunter`) in an adaptive `grid-cols-2 sm:grid-cols-4` row; reconcile untouched legacy 8-shortcut D1 `homepage_sections` payloads + bump `ETag` to `W/"sections-v2-${currentEpoch}"`; remove trailing `All (N packs)` hot-link under search box; remove redundant Desktop Topbar `Messages` button (retaining floating `QuickChatWidget`, Notifications Popover, and Mobile Bottom Nav Tab 4); set `vouchers_section` `defaultEnabled: false`.
  2. **Rename "My Code Vault" -> "Order History" Across 6 Languages (`vi, en, zh, th, lo, ru`) & Redesign `MyReceivedCodesModal.tsx`:**
     - Sync new `"Order History"` terminology across all 6 locale bundles (`src/locales/*.json`, `src/locales/packs/storefront-*.json`) and callers while keeping `check:no-vietnamese = 0`, `check:i18n = 0/0`, and `check:locale-parity = 0`.
     - Upgrade `MyReceivedCodesModal.tsx` (keeping component export & `onOpenReceivedCodes` prop intact) to native `<AccessibleModalShell>` centered Top Layer (removing `sm:pt-[180px]`), explicit Light/Dark contrast, **3 marketplace tabs** (`My Orders` default, `Recurring Plans`, `Mission Rewards & Perks`), Guest sign-in card, 4-tile KPI strip, search + 5 status filter pills, 3-tier e-commerce order cards (product thumbnail `cover_url`, parsed variant label, semantic status badge, revealable/copyable code box rendered only when non-empty & non-refunded, preserved `buyer-r2-download-btn`, physical shipment card opening `ShippingTrackingModal`, confirm/rate/chat/dispute actions), and working `Load More` pagination against `GET /api/my-seller-orders`.
- **Execution Checklist:**
  - [ ] **Wave 1 (Storefront Deduplication & D1 Reconciliation):** Update `src/config/homepageSections.ts`, `functions/api/homepage-sections.ts`, `src/components/mall/UniversalMallView.tsx`, and `scripts/tests/test_digital_subsections_en_default_geo_ip.ts` (Block 4).
  - [ ] **Wave 2 (6-Language Rename & `Order History` Redesign):** Update 6 locale pairs + `src/i18n/storefrontMultilangText.ts` and refactor `src/components/MyReceivedCodesModal.tsx` (preserving all existing APIs, R2 download, ratings, disputes, and hook ordering).
  - [ ] **Wave 3 (Suite `#126`, Browser QA & Deploy):** Add `scripts/tests/test_plan04_storefront_dedup_order_history.ts`, pass all release gates (`check:no-vietnamese`, `check:i18n`, `check:locale-parity`, `check:rule10`, `tsc:ratchet`, `npm test`, `npm run build`), visually verify Desktop `1366x768` & Mobile `390x844` (`/vi/` & `/en/`, Light & Dark), deploy via `node scripts/deploy-all.mjs`, mark `PLAN-04` `[x] COMPLETED`, and push to `main`.

---

## 6. Previously Completed Major Roadmaps (Quick Reference)
- **Master Plan Phases `0 -> 8` (`Migrations 0093..0110`)**: `100%` completed & live.
- **Consolidated 3-Wave `$0` Roadmap (`Phases 9, 10A, 10B`, `Migration 0111`, `Suites #115–#117`)**: `100%` completed & live.
- **5-Wave 106-Bug Sitewide Remediation Plan `$0` (`Migration 0112`, `Suites #118–#122`, TS `686 < 700`)**: `100%` completed & live (`docs/bao_cao_sua_106_loi_5_dot_16_12.md`).
- **4-Wave Legacy Game/News/Giftcode Cleanup (`Suite #123`, `4a5faa09` / `de267803`)**: `100%` completed & live.
- **Automated Cloud -> Cloudflare Deploy (`CI Test & Deploy Cloudflare Pages`)**: `100%` green since commit `42be63ea` (Skills & Rules synced at `b017085c`).
