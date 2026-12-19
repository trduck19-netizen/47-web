# KNOWN ISSUES ARCHIVE 2026 — Condensed English Summary (ISSUE-001 – ISSUE-450)

> **Historical Full Archive Reference (PLAN-01 v2 English-First Standardization):**
> The complete original Vietnamese archive of 452 historical issue entries (`ISSUE-001` through `ISSUE-433`, 6,898 lines, covering early 2026 through `2026-12-16`) is preserved losslessly in Git history at commit `de267803`.
> To inspect any historical Vietnamese entry verbatim, run:
> ```bash
> git show de267803:docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md
> ```
> Current active invariants (Topics A–D) and the 20 most recent active `ISSUE-*` entries (`<= 350` lines per `AGENTS.md`) are maintained in [`KNOWN_ISSUES.md`](../../KNOWN_ISSUES.md).

---

## Historical Issue Clusters & Permanent Lessons (ISSUE-001 – ISSUE-443)

| Issue Range | Domain Focus | Permanent Engineering Invariants Distilled |
| :--- | :--- | :--- |
| **`ISSUE-001` – `ISSUE-150`** | Early Storefront, D1 Hygiene & Checkout Foundations | Clean up all `__TEST_VERIFY__` records inside `finally` blocks; normalize D1 integer/string fields safely before `.trim()`; never hardcode default expiry dates or duplicate buy CTAs on mobile cards. |
| **`ISSUE-151` – `ISSUE-300`** | Catalog SSOT, Inventory Accounting & Admin UI Stability | Prefer explicit expiry dates over stale status flags; unify canonical slugs (single source of truth); avoid static offline counts that flicker against live D1 totals. |
| **`ISSUE-301` – `ISSUE-375`** | Edge Caching, React Hooks Rules & Seller Portal Concurrency | Avoid synthetic URLs or `no-store` mutations through `caches.default`; gate `/api/sync` calls behind active credentials; never call React Hooks below an early `return` (React Error `#310`, enforced by `npm run check:hooks`). |
| **`ISSUE-376` – `ISSUE-415`** | 5-Layer Guardrails, 6-Language i18n, AI RAG & Deal Hunter | Enforce `schema/d1_prod_schema.sql` as authoritative DDL for `node:sqlite` tests; keep `KNOWN_ISSUES.md <= 350` lines and `CHANGELOG.md <= 20` active entries; normalize JSON keys `.trim().toLowerCase()` before Tier-0 RBAC checks; wait for locale chunk readiness before committing in-app switches; never wrap pill selectors in unconstrained `shrink-0`. |
| **`ISSUE-416` – `ISSUE-425`** | Shopee UI Facelift, Edge Kill Switch, Business Logic Waves 1–4 & Geo-IP | Never combine `absolute` and `relative` on the same element; keep `overflow-visible` around sticky sort bars; normalize duplicate slashes (`//api/*`) and verify webhook signature headers at Edge before D1 reads; catch `malformed JSON` from `db.batch()` invariant guards; execute Auth (`401/403`) strictly before feature gates (`503`); keep `GOOGLE_CLIENT_ID` validation strictly fail-closed; execute Edge Geo-IP before `cfCache.match`. |
| **`ISSUE-426` – `ISSUE-434`** | Direct Crypto/Alipay, Modularization, Master Plan Waves 1–3, Full 6-Language Packs & Dual-Mode Discord Bot (`0106`) | Reset legacy secrets when switching crypto providers; route inter-shop SePay queries via `COALESCE(gateway_payee_seller_id, seller_id)`; preserve `src/App.tsx <= 1,500` lines and `functions/_worker.ts <= 3,600` lines; standardize session token on `pine_auth_token`; store new 6-language keys inside lazy domain packs (`src/locales/packs/*.json`) so `th-*.js < 650 KiB`; verify SePay Platform SaaS webhook secrets in constant time at Edge RAM; verify `X402_DIRECT` `eth_chainId` and seller payee ownership; use Lucide SVG icons instead of Unicode dingbats; minify `dist/_worker.js <= 8.20 MiB`; use real `seller_products` columns (`buyer_note_prompt`, `billing_mode`, `variants_json`) and `FxMinorConversionResult.amountMinor`; never exempt `/api/webhooks/discord/*` from D1 Billing Kill Switch; verify Ed25519 via Web Crypto with `0` D1 writes on spoofed signatures. |
| **`ISSUE-435`** | Wave P0 Device Limit (`0107`) & Phase 8 Universal QR (`0108`) | Keep `\/?$` on `sepay\|momo\|crypto\|alipay` (preserving `POST /api/seller/sepay/pay-debt` for `USER_API_KEY`) and apply `(\/\|$)` only to `qr-gateways`; exempt `POST /api/mcp/seller` from raw REST path checks; include `universal_qr_gateways` across `multi.ts`/Topbar/Checkout/CartDrawer when Platform Wallet is OFF; use global `'THAI_SLIP_OCR'` anti-replay namespace and keep `0108` `CHECK` + partial unique index `idx_qr_intents_pending_exact_amt`. |
| **`ISSUE-436`** | 10 SSOT Digital Categories & SVG Payment Country Flags (`0109`, `31c5faf0`) | Shard `?__geo=` across both SSR `cfCache` blocks with `Cache-Control: private, no-cache`; compute payment country flags strictly from `payeeSellerId`; split `sellerProductSanitizers.ts` (`_worker.js <= +15 KiB`); exempt persistent `localStorage` keys from `index.html` `wcg_->pine_` migration loop (or write directly to `pine_*`); keep legacy physical categories out of `other-digital` and use `flex-wrap` filter pills. |
| **`ISSUE-437`** | Discord Bot Hotfix (`8c2b88de`), `P0.5` Closure & Full `13 P1 + 6 P2` UI-FIX (`26c2faa4`) | Enforce paid status before Discord code decryption, split hold release into 2 `UPDATE`s preserving DM fallback, lock `boundSellerId` & `admin_locked`; keep Storefront `z-index` ladder (`65 < 68 < 70`), override `html.light header` on dark shells, keep compact `LanguageSelector` `whitespace-nowrap shrink-0`, and never synthesize retired `/game_icons/<slug>.webp` fallbacks. |
| **`ISSUE-438`** | Universal QR `v1.2` Security Hardening & 3 UI Fixes (`6428232d`, Entry 612) | Enforce strict webhook order (`ALREADY_PAID`/`CANCELLED` -> `MISSING_WEBHOOK_CURRENCY` -> `CURRENCY_MISMATCH` -> `GATEWAY_MISMATCH` -> `isLate` -> `UNDERPAID` -> `SETTLED`) without violating `0108` `CHECK`; enforce UTF-8 `65,536 B` cap & sanitized `500`; validate Thai slip currency/timestamps before burning `transRef`; keep `SPEC_LABEL_I18N_MAP` slash-free and clamp SVG chart Bezier control points. |
| **`ISSUE-439`** | Blank Unconfigured Shop Policies (`0110`), Mobile `My Store`, AI Hero Copy & Platform Features Page (`d3cacf96`, Entry 613) | Keep blank `warranty_policy`/`refund_policy`/`payment_guarantee_policy` empty (`""`, zero synthetic defaults) and preserve legacy locale keys; place new UI keys in `src/locales/packs/`, keep copy buttons non-`disabled` with external `<span role="status">` + `legacyCopy`, keep self-contained AI prompt with real MCP headers, and set `wordBreak: 'normal'` on prose `<pre className="font-mono">` blocks on Mobile. |
| **`ISSUE-440`** | Wave P0 Emergency Security Remediation (`b14c209f`, Entry 614) | Validate X402 transfer receipt before `eth_getBlockByNumber` and parse UTC timestamps explicitly (`parseUtcTimestampSec`); return `INTERACTIVE_SESSION_REQUIRED` on blocked API key paths, scope fallback `dev_*` device limits by `ip_address`, and use single-quoted SQLite literals (`!= ''`). |
| **`ISSUE-441`** | Wave P1 Pre-Activation 15/18 Items (`6d818d97`, Entry 615) | Exempt signed VMQ `GET` before gating `POST` in `isKillSwitchExemptWebhookRoute`; return `{ downgradedCount, cutoffIso }` in `downgradeExpiredProSellers` tolerating minimal SQLite fixtures; preserve `IS_GOOGLE_OAUTH_ENABLED` identifier in `AuthModal.tsx` (Suite `#71`); copy space-free `dist` via `robocopy` on Windows instead of `%TEMP%` junctions. |
| **`ISSUE-442`** | Wave P2 Hardening & Pre-Activation (`2b967c6c`, Entry 616) | Fetch `encrypted_api_key` via dedicated internal query in PA1 `action === 'test'` (never expose in shared JSON); whitelist custom MCP/Portal headers in global `OPTIONS` CORS (`functions/_worker.ts`); enforce normalized X402 enums (`BASE_USDC`/`ARB_USDC`/`BSC_USDT`) and real WebAuthn `authenticatorData`. |
| **`ISSUE-443`** | Wave 1 — Phase 9 CI/CD, 5 Ceilings & TS `1,222 -> 869` (Entry 617, Suite `#115`) | Keep `?pkg=` inline via `onHandlePkgIdParam` (Suite `#58`); preserve `>= 5,618` base locale leaf floor when moving pure Seller/Admin namespaces to packs; match 7/8/40-char `X-Build-Id` via `isBuildIdMatch` and fail closed via `hasSqliteTableStrict`. |

---

## Preserved Regression Anchor Entries

### ISSUE-375: Edge `500`/`404`/`401` Storms (`cache_service.ts`, `_worker.ts`, `adminDataService.init()`), React Error #310 Hook After `return null`, and SWR Risk Revalidation Trap (2026-12-04)
- **Root Cause & Mandatory Guardrails (Release #537)**:
  1. *Never call `caches.default.delete` with synthetic URLs (`/__edge_cache_v/...`) or attach `CDN-Cache-Control: no-store` through Cache API*: Synthetic cache keys and cross-domain purges caused `500`/`404` edge analytics errors. Store only valid `Cache-Control: public, max-age=...` entries and invalidate via catalog epoch keys.
  2. *Never call `fetchFromCloudflareKV()` (`/api/sync`) inside `adminDataService.init()` before authentication*: Importing the module on the Admin Login page triggered unauthenticated `401` bursts with an empty `Authorization: Bearer ` header. Always gate calls behind `hasActiveAdminCredentials()` and target same-origin `/api/sync`.
  3. *React Rules of Hooks (`FloatingAnnouncement.tsx`) — Never place `useEffect` below `if (!isVisible) return null;`*: Changing hook counts across renders triggers **React Error #310** and crashes the page ErrorBoundary. Place all hooks unconditionally above the first early `return` (now enforced repo-wide by `npm run check:hooks`).

### ISSUE-300: Expiry Timestamp Precedence Over D1 Status in `isCodeExpired` & Canonical Slug Single Source of Truth
- **Symptoms & Risks**:
  - Prioritizing D1 `status: 'active'` ahead of `expires_at` caused expired codes to be counted as active, distorting available counts and misleading users.
  - Maintaining multiple duplicate slugs for a single catalog entry fragmented inventory and forced brittle hardcoded slug checks.
  - Using static offline fallback counts that diverged from live D1 totals caused visible count flicker during initial page load.
- **Resolution**: Always evaluate `expires_at` precedence first, consolidate duplicate records onto one canonical slug SSOT, and hydrate counts strictly from authoritative D1/epoch state.

### ISSUE-444: Wave 2 Monolith Split (`d1_service`/`sync`/`CrawlerModule`), Fail-Closed Finance & Universal QR Phase 2 (`LOCAL_LAOQR`/`AIRWALLEX`/`ABA_PAYWAY`/`SETU_UPI`, Suite `#116`)
- **Resolution**: Keep migration/anchor re-exports intact during Strangler-Facade decomposition; separate production vs sandbox allowlists on Engine 2 QR providers; enforce `+/-300s` replay windows and register webhook signature headers in `isKillSwitchExemptWebhookRoute`.

### ISSUE-445: Wave 3 — Phase 10B Auto-Shop Anti-Spam & Telegram API Sourcing Bot (`0111`, Suite `#117`)
- **Resolution**: Enforce `auth.authType === 'MEMBER_SESSION'` on sensitive Seller sourcing routes (blocking `wcg_sk_*`), use real D1 columns (`mission_ai_api_keys.scope`, `seller_subaccounts`, `seller_telegram_bots.seller_id`), preserve acyclic DAG imports and `WHERE status = 'PENDING_APPROVAL'` CAS locks.

### ISSUE-446: Wave 1/5 — Fixing 16 Sitewide P0 Bugs (Entry 620, Suite `#118`)
- **Resolution**: Use dynamic `node:crypto` imports for `esbuild` Edge compatibility and fixed-length/multipart R2 streams in `workerd`; align queries with `seller_orders` real columns (`released_at`, `reported_at`), record X402 cross-table claims atomically inside `db.batch()`, isolate multi-recipient emails, and restore stock atomically on order expiration.

### ISSUE-447: Wave 2/5 — Fixing 26 Core P1 Bugs (Entry 621, Suite `#119`)
- **Resolution**: Keep `pine_edge_tok_`/`wcg_edge_tok_` signed tokens strictly fail-closed (`createSignedToken(memberId, jwtSecret)` with no `session_token` fallback); run SePay webhook rate-limit and `webhook_key_hash` checks before `is_enabled`; disambiguate `db.batch()` `malformed JSON` errors by re-reading live balances to separate `BALANCE_RACE_CONFLICT` from stock/bounty conflicts.

### ISSUE-448: Wave 3/5 — Pre-Activation Integrations, FE<->BE Contracts & Migration `0112` (Entry 622, Suite `#120`)
- **Resolution**: Hoist `resolveGhnDistrictAndWard` to module scope; use real `seller_disputes.seller_sla_deadline_at` column and `s.*` in `resolveSponsoredSellerForMember`; project `tablesAvailableBy0112` during cold D1 applies and keep narrow `onShowToast` callback signatures.

### ISSUE-449: Wave 4/5 — Edge Security, P2 Finance, 6-Language SEO/SW, i18n & Top Layer/Light Mode (Entry 623, Suite `#121`)
- **Resolution**: Execute `UPDATE digital_file_grants SET status = 'REVOKED', updated_at = ?` (no phantom `revoked_reason` column) and assert column state directly on `node:sqlite`; avoid `__test_verify__%` IDs inside in-memory `completeQrOrderD1` fixtures (`ensureSchemaUpgrades` purges them); use `src/components/ui/AccessibleModalShell.tsx` (`disableDismiss`) and keep `formatStorePrice` aligned with Suite `#55`.

### ISSUE-450: Wave 5/5 — Remove `81/81` Native Dialogs, P3 Hardening & TS Ratchet `795 -> 686` (Entry 624, Suite `#122`)
- **Resolution**: Pass `{ operation, source, parentOrderId }` to `logSponsoredRoasSyncError`; keep `hostStack` in `src/utils/appDialog.ts` failing closed when unmounted; retain `window.__PINE_LOCALE_BOOT_PENDING__ = true` on `/` for lazy `storefront-en.json`; refine type definitions (`NewsArticle.excerpt?: string`, typed fallback catches) to eliminate TS debt at `+0 B`.

---

*For complete per-issue details across all 452 historical entries (`ISSUE-001` – `ISSUE-433`), inspect `git show de267803:docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`.*