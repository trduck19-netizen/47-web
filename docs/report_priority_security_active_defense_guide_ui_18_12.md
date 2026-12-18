# Release Report — Priority MCP Security, Edge Active Defense, Guide Protection Window Toggle & Live UI Fixes

- **Date:** 2026-12-18
- **Deployed Commits:** `e90d736f` -> `ef62f11e` (HEAD on `main`, `DIRTY_FILES = 0`)
- **D1 Migrations:** `0` new (`115/115` remote verified) | **New npm Packages:** `0` | **Cloudflare Billing Impact:** `$0 Free` (Rule 15 compliant)
- **Canonical Metrics Evidence:** [`docs/release_metrics_ef62f11e.json`](release_metrics_ef62f11e.json) | [`docs/release_verification_summary.json`](release_verification_summary.json)

---

## 1. Root Cause & Objectives
Following the full-repository audit and security threat-modeling review, six high-value gaps were consolidated into one atomic `$0 Free` release:
1. **`[P1-1]` Buyer MCP `AUTO_VAULT` Reservation DoS:** Unpaid `PENDING_PAYMENT` checkouts via `create_direct_order` and `create_bundle_direct_order` lacked per-buyer active-order and reserved-unit ceilings, allowing an abusive agent to exhaust live vault stock without paying.
2. **`[P1-2]` Edge Active Security Defense & Two-Way Warning Shield:** Automated scanner probes (`/.env`, `/wp-login.php`, `/phpmyadmin`), targeted internal secret probes, MCP abuse floods, and invalid SePay SaaS webhook probes lacked unified Edge RAM strike tracking, soft-bans, high-signal canary traps, structured `incident_id` + AI `STOP_IMMEDIATELY` warnings, and cooldown-gated Telegram Admin alerts (without triggering D1 write floods).
3. **`[P2-1b]` Bundle HITL `> 30%` Price-Drift & Re-Activation Bypass:** Changing a product's price could push an already-`ACTIVE` `PERCENT`, `FIXED_CORE`, or `FIXED_BUNDLE_PRICE` bundle over the `30%` deep-discount HITL threshold without pausing it, and `manage_digital_bundles(action: 'toggle', status: 'ACTIVE')` did not re-check the `> 30%` threshold.
4. **`[P2-2]` Admin MCP Timing/Write-Gate Hardening & EN Legal Titles:** Three master-token lookups in `mission_service.ts` used non-constant-time `.includes()`, Admin MCP lacked a fail-closed `admin_mcp_write_enabled` kill switch, `manage_platform_announcement` lacked `<`/`>` sanitization and catalog epoch bumping, and `/api/legal/terms-config` could emit legacy titles on non-VI requests.
5. **`[P2-3]` Guide Portal Digital-First Protection Window Toggle:** The Guide Portal previously showed hardcoded `48h/168h` escrow protection messaging on warranty/checkout guides even on digital-first storefronts where protection windows are optional.
6. **`[P3]` Live UI & Search Hygiene:** `FloatingAnnouncement` overlapped Storefront category card `#10` on Desktop `1366x768`, 5 Admin Dashboard labels still referenced legacy game copy, `AiMarketplaceKpiCard` truncated `disputeSla`, zero-result demand search queries could surface synthetic test tokens (`probe_*`/`zzz_*`/`xyz_*`/`__test_verify__*`), and `RecentBalanceChangesWidget` showed raw legacy ledger notes.

## 2. Modified & Added Files (`48` Files, `+2,767 / -214` Lines)
- **`[P1-1]` Buyer MCP Anti-DoS Cap:** `functions/routes/mcp_buyer_routes.ts` (`<= 3` pending checkouts, `<= 10` unpaid reserved units, `quantity <= 5` on `create_direct_order`, real `seller_orders` row counts).
- **`[P1-2]` Edge Active Defense:** `functions/services/active_defense_service.ts` (new, `556` lines), `functions/_worker.ts` (`3,185 <= 3,200` lines, `zeroDb: true` on SePay platform-saas invalid secret alert preserving Suite `#105`), `functions/api/admin/seller-config.ts`, `functions/services/marketplace_service.ts`.
- **`[P2-1b]` Bundle HITL Drift & Toggle Guard:** `functions/services/digital_bundle_service.ts`, `functions/api/seller/products/[id].ts`, `functions/routes/mcp_seller_routes.ts`, `functions/services/mcp_seller_extended_tools.ts`.
- **`[P2-2]` Admin MCP & Legal Hardening:** `functions/services/mission_service.ts`, `functions/routes/mcp_admin_routes.ts`, `functions/api/legal/terms-config.ts`.
- **`[P2-3]` Guide Protection Window Toggle (Default OFF):** `functions/api/brand.ts`, `functions/routes/guide_routes.ts`, `src/guide/GuidePortalApp.tsx`, `src/admin/modules/SellerMarketplaceConfigPanel.tsx`, `src/admin/modules/SellerModerationModule.tsx`, `src/locales/packs/guide-{en,vi,zh,th,lo,ru}.json` (`646` leaves x 6), `src/locales/packs/admin-ops-{en,vi,zh,th,lo,ru}.json` (`+12` keys x 6), `public/ai-guide/{buyer-mcp.md,playbook.json,quickstart.md}`.
- **`[P3]` Live UI Fixes, Search Hygiene & Cloud Agent Config:** `src/components/FloatingAnnouncement.tsx`, `src/locales/packs/admin-core-{en,vi,zh,th,lo,ru}.json`, `src/admin/components/AiMarketplaceKpiCard.tsx`, `src/admin/components/RecentBalanceChangesWidget.tsx` (pure-ASCII `stripAccents()`), `functions/services/hybrid_search_service.ts`, `.agents/environment.json` (new).
- **Regression Suite `#137` & Suite Alignment:** `scripts/tests/test_priority_security_active_defense_guide_ui_18_12.ts` (new, `6/6 PASS`), `package.json`, `scripts/tests/test_plan09_full_audit_remediation.ts`, `scripts/tests/test_plan10_guide_subdomain_6lang_ai.ts`, `scripts/tests/test_plan11_full_mcp_api_coverage_and_granular_toggles.ts`.

## 3. Tests & Verification Gates Executed
- **10-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree` on `ef62f11e`):** `14/14` gates PASS (`0` failed, `0` skipped, `dirtyFiles = 0`).
- **Full Regression Suite:** **`137/137` suites PASS** (`652` checkmarks + `22` sub-checkmarks = `674` pass markers, `0` failed), including new **Suite `#137`** (`6/6 PASS`).
- **Static, Security & Budget Guards:**
  - `tscPass1`: `0` errors; **`tscPass2`: `0` errors** (`111` changed TS files, `perFileDiffZeroPassed = true`, `ratchetGatePassed = true`).
  - `npm run check:f12-en`: PASS (`scannedDistFiles = 210`, `violations = 0`).
  - `check:rule10 = 0`, `check:i18n = 0/0`, `check:locale-parity = 0` (`5,765` leaf keys x `6` languages), `check:no-vietnamese = 0`, `check:legal-neutrality = 0`, `check:hooks = 0`.
  - `check:lean`: PASS (`AdminApp-BOU1si4x.js = 224.12 KiB < 600 KiB`, margin `375.88 KiB`; `dist/_worker.js = 6.39 MiB <= 8.20 MiB`; `th-BsK95qIE.js = 552.67 KiB < 650 KiB`; `dist = 22.53 MiB / 262 files`; **`leanMatchesDeployExact = true`**).
  - `cartRiskBrowser = PASS`, `reportIntegrity = PASS`, `guardrails = PASS`, `utf8LogGuard = PASS` (`374/374` scratch, `376/376` deploy docs).

## 4. Observed Live Production Results
- **3-Origin Build-Once Deploy ([`docs/deploy_all_ef62f11e.log`](deploy_all_ef62f11e.log)):** `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true` (`3fbef26e165f512b5891479eb4e0431f32fbce2b558489be08e7ec59f84736a9`), `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`):
  - Storefront: `https://5b7ebef9.universal-mall-shop.pages.dev` (`https://universal-mall-shop.pages.dev`, `161` uploaded)
  - Admin Console: `https://5cdb5166.admin-universal-mall.pages.dev` (`https://admin-universal-mall.pages.dev`, `161` uploaded)
  - Guide Portal: `https://2b8200a2.guide-universal-mall.pages.dev` (`https://guide-universal-mall.pages.dev`, `161` uploaded)
- **Live Release Parity ([`docs/verify_pages_release_ef62f11e.log`](verify_pages_release_ef62f11e.log)):** `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = ef62f11e` across all 3 origins; `shop_d1_ms = [12,0,0,0,0]`, `admin_d1_ms = [15,0,0,0,0]`, `guide_verified = true`.
- **Live HTTP & Headless Chromium CDP Audit ([`docs/visual_evidence/priority_security_active_defense_guide_ui_18_12/live_cdp_ef62f11e.log`](visual_evidence/priority_security_active_defense_guide_ui_18_12/live_cdp_ef62f11e.log)):** **`13/13 PASS` (`httpFailures = 0`, `cdpFailures = 0`, `runtimeExceptions = 0`)**:
  - `6/6` Live HTTP checks PASS: `/api/brand` returns `guide_protection_window_enabled = false`, `guide_digital_protection_hours = 48`, `guide_physical_protection_hours = 168`; `/api/legal/terms-config?doc=terms` returns `"Terms of Service"` (`v3.0`, `0` VI diacritics); Guide SSR `/guide/warranty-disputes-reviews` renders digital-first `<title>` (`Warranty, Claims & Disputes`) + `window.__WCG_GUIDE_CONFIG__`; `/api/mcp/admin` fails closed with `401`; `/.env` returns `404`; `/wp-login.php` returns `403` with `incident_id = INC-20261218-E4981E5F`.
  - `7/7` Headless Chromium CDP checks PASS (fallback per `GEMINI.md §1`, `0` console/network/runtime errors, `0px` overflow, `0` broken images):
    - `shop_en_desktop` (`1366x768`, incl. F5 reload): `FloatingAnnouncement` collapsed pill (`176x42px`, `collapsed = true`) + click-expand verified (`expandedAfterClick = true`), `63.5 KiB` ([`shop_en_desktop.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/shop_en_desktop.webp)).
    - `shop_en_mobile` (`390x844`): `lang=en`, `35.7 KiB` ([`shop_en_mobile.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/shop_en_mobile.webp)).
    - `shop_vi_desktop` (`1366x768`): `lang=vi`, `66.7 KiB` ([`shop_vi_desktop.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/shop_vi_desktop.webp)).
    - `guide_warranty_en_desktop` (`1366x768`, incl. F5 reload): `guide-protection-window-callout = 0`, `protectionWindowEnabled = false`, `hasHardcoded168 = false`, `68.3 KiB` ([`guide_warranty_en_desktop.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/guide_warranty_en_desktop.webp)).
    - `guide_warranty_vi_mobile` (`390x844`): `lang=vi`, `guide-protection-window-callout = 0`, `hasHardcoded168 = false`, `37.4 KiB` ([`guide_warranty_vi_mobile.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/guide_warranty_vi_mobile.webp)).
    - `admin_desktop` (`1366x768`): `22.1 KiB` ([`admin_desktop.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/admin_desktop.webp)).
    - `admin_mobile` (`390x844`): `19.9 KiB` ([`admin_mobile.webp`](visual_evidence/priority_security_active_defense_guide_ui_18_12/admin_mobile.webp)).
  - *Scope note:* Browser verification used local Headless Chromium CDP fallback (transparently documented per `GEMINI.md §1`) because live `chrome-devtools` MCP server was not connected in this session; high-signal canary Telegram dispatch was verified via isolated `node:sqlite` + mock fetch tests in Suite `#137` to avoid triggering live admin alert spam or soft-banning the operator IP.

## 5. Commit IDs
- Implementation commits: `e90d736f` (core implementation + Suite `#137`), `ef62f11e` (Plan-09 over-stock fixture alignment).
- Docs & evidence commit: recorded on `main` immediately following `ef62f11e` (without `[skip ci]`).

## 6. Rollback Command
```bash
git revert --no-edit ef62f11e e90d736f && npm run build && node scripts/deploy-all.mjs
```
