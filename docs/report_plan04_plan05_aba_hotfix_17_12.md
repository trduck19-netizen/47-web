# Release Report — `PLAN-04` (Storefront Dedup & Order History), `PLAN-05` (Seller AI & API Connect), and Gemini `[P1-3]` `ABA_PAYWAY` Currency Guard (2026-12-17)

- **Release Commits:** `fb5c540d` -> `c18ce547` -> `8b57cfb8` -> **`720630d2`**
- **Canonical Metrics JSON:** [`docs/release_metrics_720630d2.json`](release_metrics_720630d2.json)
- **Migrations / Packages / Billing:** `0` new D1 migrations (`112/112` preserved), `0` new `npm` packages, `0` paid Cloudflare Rule 15 bindings (`$0`), `ALL_SELLER_TABS.length === 17`, `Pine Game Store` untouched (`ACTIVE`).

---

## 1. Root Cause & Scope Delivered

1. **Wave 0 — Gemini `[P1-3]` `ABA_PAYWAY` Strict Currency Guard:**
   - Updated `functions/services/seller_universal_qr_service.ts` so `ABA_PAYWAY` enforces `requireCurrency: true`, `fallbackNativeCurrency: 'KHR'`, and `missingCurrency: true` (never falling back to `gateway.settlement_currency`).
   - Added empty-secret fail-closed assertions across `AIRWALLEX`, `ABA_PAYWAY`, and `SETU_UPI` in `scripts/tests/test_ch10a_refactor_and_universal_qr_p2.ts` (**Suite `#116`**, `7/7 PASS`).
2. **Waves 1–2 — `PLAN-04` Storefront Deduplication & 6-Language "Order History" Redesign:**
   - Reduced default Hero shortcuts from `8 -> 4` (`shortcut_protection_168h`, `shortcut_digital_deals` with `'✨'`, `shortcut_vouchers`, `shortcut_deal_hunter`) in `grid-cols-2 sm:grid-cols-4`, added one-time D1 reconciliation (`dedup_v1_preserved`) in `src/config/homepageSections.ts`, bumped ETag to `W/"sections-v2-${currentEpoch}"` in `functions/api/homepage-sections.ts`, removed `All (N packs)` & duplicate Desktop Topbar `Messages`, hid default `vouchers_section`, and updated Footer Col 4 to `"Help Center & FAQ"` (preserving `/ho-tro-truc-tuyen`).
   - Renamed `"My Code Vault"` -> `"Order History"` across all 6 languages (`vi, en, zh, th, lo, ru`), and redesigned `src/components/MyReceivedCodesModal.tsx` using native centered Top Layer `<AccessibleModalShell>`, explicit Light/Dark contrast, 3 tabs (`My Orders` default, `Recurring Plans`, `Mission Rewards & Perks`), Guest CTA card, 4 KPIs, search + 5 status filters, 3-tier order cards (revealable code box hidden on empty/`REFUNDED`, `buyer-r2-download-btn`, lazy `<ShippingTrackingModal>`), and `Load More` pagination. Locked in **Suite `#126`** (`scripts/tests/test_plan04_storefront_dedup_order_history.ts`, `7/7 PASS`).
3. **Wave 3 — `PLAN-05` Seller "AI & API Connect" 4-Tier UX & 1-Tap Copy MCP:**
   - Added compact 1-line `compactWhenEmpty` mode in `src/components/shared/UserAiApprovalsCard.tsx` and collapsible mode in `src/components/seller/SellerRemoteMcpCard.tsx`.
   - Rebuilt `src/components/seller/SellerCenterView.tsx` `#/api-keys` into 4 vertical tiers (compact HITL -> Quick AI & API Connect with 1-tap `Create Key & Copy MCP`, Web Crypto `generateUniqueDeviceId()`, RAM-only `sessionActiveRawKey`, 3 `flex-wrap` method tabs `MCP JSON | REST API / n8n | Prompt /llms.txt`, `wcg_sk_` prefix -> Keys & Devices table with `Rotate & Copy MCP` -> collapsible Advanced Settings) with `<AccessibleModalShell>` modals and 6-language `"AI & API Connect"` labels.
   - Resolved two P1 UI defects caught during independent visual inspection (`8b57cfb8`): non-overlapping `flex` raw-key copy layout (`modalGap=8px`) and `flex-wrap` 3-tab row (`all3TabsInViewport=true` on Mobile `390x844`), locked in **Suite `#127`** (`scripts/tests/test_plan05_seller_ai_mcp_connect_ux.ts`, `6/6 PASS`).
4. **Release Infrastructure (`720630d2`):**
   - Raised `fullTestSuite` timeout in `scripts/run-release-verification.mjs` from `600s -> 900s` to accommodate `127+` suites cleanly on Windows, and ratcheted `scripts/tsc-baseline.json` downward **`529 -> 524`** (`-5` TS errors).

---

## 2. Canonical Verification Evidence (`SHA 720630d2`)

| Gate / Check | Result | Measured Value / Evidence File |
| :--- | :---: | :--- |
| **10-Gate Clean-Worktree** | **PASS (`10/10`, `0` skipped)** | `DIRTY_FILES=0`, [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Ratchet** | **PASS** | `tscPass1=0`, `tscPass2=524 <= 1,601`, `checkedChangedTsFiles=15`, `perFileDiffZeroPassed=true` |
| **Regression Suite (`--all`)** | **PASS** | **`127/127` suites (`647` + `22` = `669` pass markers, `0` failed)**, [`docs/test_suite_full.log`](test_suite_full.log) |
| **Security, i18n, Parity & English-First** | **PASS** | `check:rule10=0`, `check:i18n=0/0`, `check:locale-parity=5,763 x 6`, `check:no-vietnamese=0` (`7` VI packs) |
| **Lean Budgets & Exact Deploy Match** | **PASS** | `AdminApp-QtVcSA2I.js=223.93 KiB` (`229,309 B`), `_worker.js=5.83 MiB` (`6,113,384 B`), `th-BSkyQgVz.js=554.67 KiB`, `dist=246 files / 21.05 MiB` (`22,067,859 B`), **`leanMatchesDeployExact=true`** |
| **Build-Once Deploy (`deploy:all`)** | **PASS** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`ecb2acae9063b14c`), `D1=112/112`, Shop `6b260afe`, Admin `8f4c4cd8`, [`docs/deploy_all_720630d2.log`](deploy_all_720630d2.log) |
| **Live Production Probes** | **PASS** | `X-Build-Id=720630d2` (`shop_d1_ms=0..17`, `admin_d1_ms=0..24`), Security **`8/8 PASS`**, Policy Links **`36/36 HTTP 200`**, [`docs/verify_pages_release_720630d2.log`](verify_pages_release_720630d2.log), [`docs/live_security_probes_720630d2.log`](live_security_probes_720630d2.log), [`docs/live_policy_links_720630d2.log`](live_policy_links_720630d2.log) |
| **Visual & Interactive Browser QA** | **PASS (`12/12`, `15/15` WebP)** | Headless Chrome CDP fallback (`chrome-devtools` MCP unavailable in session; transparently documented per `GEMINI.md` section 1): `12/12 PASS`, `15/15` WebP (`25.7–65.9 KB <= 350 KB`), independent **`VISUAL_INSPECTION: PASS`** (`0 P0, 0 P1`), [`docs/visual_evidence/plan04_plan05_17_12/cdp_visual_qa_720630d2.log`](visual_evidence/plan04_plan05_17_12/cdp_visual_qa_720630d2.log) |

### Scoped Precision Statement (Rule 14.5)
- **Live production (`https://universal-mall-shop.pages.dev`, `X-Build-Id: 720630d2`)**: Verified Storefront (`/vi/` & `/en/`, Desktop `1366x768` & Mobile `390x844`, real Dark & Light theme SSOT), 4-tile shortcut strip, Topbar `"Order History"` centered Top Layer modal (Guest CTA, 3 tabs, tab switch, clean close, F5 language persistence), Footer `"Help Center & FAQ"` + `/ho-tro-truc-tuyen`, and live `/api/homepage-sections` (`v2` ETag).
- **Exact verified deployed `dist/` artifact (`720630d2`, digest `ecb2acae9063b14c`) on local preview + read-only fixture API**: Verified authenticated **Order History** (4 KPIs, search, 5 filters, reveal/copy code box, `buyer-r2-download-btn`, `Load More`, and visually confirmed zero code box on `REFUNDED` order `#ORD-QA-1002`) and **Seller Portal `#/api-keys`** (4 tiers, compact HITL, 1-tap `Create Key & Copy MCP`, non-overlapping `modalGap=8px`, 3 `flex-wrap` tabs `MCP JSON | REST API / n8n | Prompt /llms.txt`, `wcg_sk_` prefix, collapsible Advanced Settings, Dark & Light, Desktop `1366x768` & Mobile `390x844`, F5 reload) with zero live D1 mutations and zero touches to `Pine Game Store`.
