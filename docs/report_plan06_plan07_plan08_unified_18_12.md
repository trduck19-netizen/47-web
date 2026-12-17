# Release Report -- Unified `PLAN-06` (MCP 2025-03-26, HITL, OpenAPI 3.1 & Webhooks), `PLAN-07` (6-Language Telegram Bot & In-Chat Checkout), and `PLAN-08` (Dedicated Product Sales Page & Seller Controls) (2026-12-18)

- **Release Commit Chain:** `149292ab` -> `d207612c` -> `2cb324ee` -> `d07d5e2e` -> `f2a7a905` -> `27434b0b` -> **`9ed88fb4`**
- **Canonical Metrics JSON:** [`docs/release_metrics_9ed88fb4.json`](release_metrics_9ed88fb4.json)
- **Migrations / Packages / Billing:** `3` additive D1 migrations (`0113`–`0115`, total `115/115` live verified), `0` new `npm` packages, `0` paid Cloudflare Rule 15 bindings (`$0`), `ALL_SELLER_TABS.length === 17`, `src/App.tsx <= 1,350` lines, `functions/_worker.ts <= 3,200` lines, `Pine Game Store` untouched (`ACTIVE`).

---

## 1. Root Cause & Scope Delivered

1. **Phase 0 -- Shared D1 Migrations `0113`–`0115` (`149292ab`):**
   - Created `functions/migrations/0113_seller_event_webhooks_v1.sql` (`seller_event_webhooks`, `seller_event_webhook_logs`), `0114_telegram_bot_6lang_and_checkout_wizard_v1.sql` (`seller_telegram_checkout_sessions`, `lang_code`, `checkout_mode`, `saved_shipping_address_json`), and `0115_product_warranty_and_usage_guide_v1.sql` (`seller_products.warranty_policy_text`, `usage_guide_text`), synchronized across `schema/d1_prod_schema.sql` and `scripts/verify-and-apply-d1-migrations.mjs`.
2. **`PLAN-06` -- MCP `2025-03-26`, HITL Execution, Static OpenAPI 3.1 & Outbound Event Webhooks (`d207612c`, Suite `#128` `7/7 PASS`):**
   - Upgraded Buyer/Seller MCP JSON-RPC to protocol `2025-03-26` (`CORS`, `DELETE 204`, `notifications/* 202`, `prompts/list` & `prompts/get`, `wrapUntrustedUserText`), expanding Seller MCP to exact `18` tools (no `bulk_update_products`) and Buyer MCP to `16` visible tools (+3 hidden callable aliases, no `send_message_to_shop`).
   - Wired real atomic `db.batch()` HITL execution (`SELLER_DEEP_VOUCHER_CREATE`, `SELLER_DISPUTE_REPLACEMENT_CODE` with AES-256-GCM encrypted code & masked summary) and atomic escrow/direct release (`confirmReceivedAndRelease`).
   - Closed 3 cold-review P1 items prior to landing: single-CAS R2 `download_count` increment exclusively in `GET /api/downloads/:grantId`, `delivered_code = null` masking on `REFUNDED`/`RESOLVED_REFUNDED`/`REFUNDED_SUPPLIER_ERROR` in both `list_my_orders` and `get_order_status`, and `/api/seller/event-webhook` added to `resolveUserAiEndpointPolicy` `forbidden` list alongside `MEMBER_SESSION` + `OWNER` (`403 INTERACTIVE_SESSION_REQUIRED`).
   - Added static OpenAPI `3.1.0` specs (`public/openapi/seller.json`, `public/openapi/buyer.json`, `/openapi/*` excluded from Worker routing, linked in `/llms.txt` & `/.well-known/ucp`), hardened Outbound Event Webhooks (HTTPS:443 + SSRF/DNS rebinding/platform-domain guards, `redirect: 'manual'`, AES-256-GCM signing secret, HMAC-SHA256 `X-Mall-Signature`, 5-fail 15m circuit breaker, 20-log rotation, `ctx.waitUntil` + 4s timeout), Buyer 1-Tap MCP + Test Ping (`UserAiKeysManager.tsx`), and Seller Event Webhooks UI (`SellerEventWebhookCard.tsx`).
3. **`PLAN-07` -- 6-Language Backend Telegram Bot Dictionaries & In-Chat Direct Checkout Wizard (`2cb324ee`, Suite `#129` `8/8 PASS`):**
   - Added 6 symmetric backend-only dictionaries (`functions/locales/telegram-bot-{vi,en,zh,th,lo,ru}.json`, `109` keys each, natural accented VI in `telegram-bot-vi.json`, keeping `src/locales/packs/` untouched) and aligned `check-no-vietnamese.mjs` (`7 -> 8` allowlisted VI packs), `check-locale-parity.mjs` (`backendTelegramBotSummary`), `test_plan01_english_first_guard.ts`, and `AGENTS.md` Rule 12.
   - Extracted `functions/services/telegram_bot_i18n.ts` and `functions/services/telegram_bot_checkout_wizard.ts` implementing the 15m D1-backed in-chat wizard (`<= 64B` UTF-8 callbacks, strict `session.step` & `AWAIT_SLIP` locking keeping `bw:cancel`, `<= 3` pending cap, `/` immediate exit, owner `/stock` priority, live D1 recomputation in `db.batch()`, 1-tap `bw:addr:saved`, `AUTO_VAULT` `<= 3,500`-char `(1/N)` splitting, `R2_FILE` `dl:<grantId>` with `seller_orders` PAID/DELIVERED/COMPLETED join, Thai Slip OCR `<= 1 MiB` + 5s timeout + strict `https://api.telegram.org/file/bot` host + THB/timestamp guards, single idempotent settlement via `settleUniversalQrIntentAtomic`), wired `notifySellerTelegramBotOrderShipped`, dual-wrote `lang_code` + legacy `preferred_lang = vi|en`, and updated `SellerTelegramBotManager.tsx` for 6 languages + 3 `checkout_mode` options (`HYBRID_CHAT_FIRST`, `CHAT_ONLY`, `MINI_APP_ONLY`).
4. **`PLAN-08` -- Dedicated `/san-pham/:id` SEO Product Page, Seller Content/Warranty Controls & Default `AUTO_VAULT` Codes (`d07d5e2e`, Suite `#130` `7/7 PASS`):**
   - Made `AUTO_VAULT` the default digital fulfillment mode with `<= 500` initial codes (`<= 100`-stmt D1 batching keeping Batch 1 `<= 101 <= 128`, AES-256-GCM `encryptCode` + `hashCode`, fail-closed `503` without `MARKETPLACE_CODE_KEY`, `require_initial_codes: true` enforced on create/switch/unpause while preserving legacy API/MCP compatibility, ignoring raw `body.stock_quantity` on `AUTO_VAULT`, and resyncing `stock_quantity` via `syncSellerProductCodeStock()`).
   - Fixed the `0H` warranty defect (`warranty_enabled === false || warranty_hours === 0 -> 0 / 'NONE' / NULL`), added `warranty_policy_text` & `usage_guide_text` round-trip (`whitespace-pre-line`, zero `dangerouslySetInnerHTML`), added SSR + SPA routes for `/{lang}/san-pham/:id`, `/{lang}/product/:id`, and `/?pkg=:id` (`seller_products LEFT JOIN sellers` first with `store_products` fallback, JSON-LD `Product` + `Offer` + `BreadcrumbList`, safe `decodeURIComponent`, strictly excluding `/san-pham-cam-ban`), removed fabricated badge/voucher/warranty copy, fixed Buy Box `Subtotal - Discount === Total`, and added `ProductSellerTrustCard` + `ProductRelatedGrid` + `openAuthModalStandalone()` auth return.
5. **Integration & Round-1 Visual QA Fixes (`f2a7a905`, `27434b0b`, `9ed88fb4`):**
   - Aligned mock SQL column mapping in `test_intershop_affiliate.ts`, PLAN-07 wizard payment assertions in `test_platform_wallet_kill_switch_and_golive.ts`, and extracted `useAppProductPageNavigation` into `src/hooks/useAppRouteAndProductActions.ts` keeping `src/App.tsx <= 1,350` lines (`tscPass2 = 522 <= 524`, `0` per-file regressions).
   - Fixed all 4 P0/P1 UI defects caught by independent Round-1 pixel inspection (`9ed88fb4`): closed the top 2-column sticky Buy Box `grid-cols-12` before rendering `product-detail-info-block` (`order-3 lg:col-span-12` sibling container), replaced `shrink-0` with `w-full sm:w-auto min-w-0 max-w-full` on 390px mobile `#/api-keys`, and wrapped SQLite integer `0/1` flags with `Boolean(...)` + `!= null` checks in `SellerEventWebhookCard.tsx` and `SellerTelegramBotManager.tsx`.

---

## 2. Canonical Verification Evidence (`SHA 9ed88fb4`)

| Gate / Check | Result | Measured Value / Evidence File |
| :--- | :---: | :--- |
| **10-Gate Clean-Worktree** | **PASS (`10/10`, `0` skipped)** | `DIRTY_FILES=0`, [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Ratchet** | **PASS** | `tscPass1=0`, `tscPass2=522 <= 524` (`deltaVsCurrentBaseline=-1,079`), `checkedChangedTsFiles=66`, `perFileDiffZeroPassed=true`, `canRatchetDown=true` |
| **Regression Suite (`--all`)** | **PASS** | **`130/130` suites (`647` + `22` = `669` pass markers, `0` failed)**, [`docs/test_suite_full.log`](test_suite_full.log) |
| **Security, i18n, Parity & English-First** | **PASS** | `check:rule10=0`, `check:i18n=0/0`, `check:locale-parity=5,763 x 6` + 6 packs + `109 x 6` TG bot, `check:no-vietnamese=0` (`2,080` files, `8` VI packs) |
| **Lean Budgets & Exact Deploy Match** | **PASS** | `AdminApp-BrLsF9Pq.js=223.93 KiB` (`229,309 B`, margin `376.07 KiB`), `_worker.js=6.10 MiB` (`6,398,090 B`), `th-BSkyQgVz.js=554.67 KiB`, `dist=250 files / 21.43 MiB` (`22,472,701 B`), **`leanMatchesDeployExact=true`** |
| **Build-Once Deploy (`deploy:all`)** | **PASS** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`80d5fc98dc183b04`), **`D1=115/115`** (`0113`–`0115` live verified), Shop `https://c5c21d6e.universal-mall-shop.pages.dev` (`116` uploaded), Admin `https://56260883.admin-universal-mall.pages.dev` (`116` uploaded), [`docs/deploy_all_9ed88fb4.log`](deploy_all_9ed88fb4.log) |
| **Live Production Probes** | **PASS** | `X-Build-Id=9ed88fb4` (`shop_d1_ms=0..8`, `admin_d1_ms=0..7`), Security **`8/8 PASS`**, Policy Links **`36/36 HTTP 200`**, PLAN-06/07/08 Live Probes **`8/8 PASS`**, [`docs/verify_pages_release_9ed88fb4.log`](verify_pages_release_9ed88fb4.log), [`docs/live_security_probes_9ed88fb4.log`](live_security_probes_9ed88fb4.log), [`docs/live_policy_links_9ed88fb4.log`](live_policy_links_9ed88fb4.log), [`docs/live_plan06_07_08_probes_9ed88fb4.log`](live_plan06_07_08_probes_9ed88fb4.log) |
| **Visual & Interactive Browser QA** | **PASS (`18/18`, `21/21` WebP)** | Headless Chrome CDP fallback (`chrome-devtools` MCP unavailable in session; transparently documented per `GEMINI.md` section 1): `18/18 PASS`, `21/21` WebP (`28.4–99.2 KB <= 350 KB`, `0` PNGs), independent **`VISUAL_INSPECTION: PASS`** (`21/21`, `0 P0, 0 P1`), [`docs/visual_evidence/plan06_07_08_17_12/cdp_visual_qa_9ed88fb4.log`](visual_evidence/plan06_07_08_17_12/cdp_visual_qa_9ed88fb4.log) |

---

## 3. Scoped Precision Statement & Visual Evidence Archive (Rule 14.5 & `GEMINI.md` Section 1)

- **Headless Chrome CDP Fallback Notice (`GEMINI.md` section 1):** `chrome-devtools` MCP was not connected in this session; verification ran via Headless Chrome CDP across Desktop `1366x768` and Mobile `390x844` (Light & Dark modes, VI & EN) with independent pixel-by-pixel inspection (`VISUAL_INSPECTION: PASS` on all `21/21` WebP files under [`docs/visual_evidence/plan06_07_08_17_12/`](visual_evidence/plan06_07_08_17_12/)).
- **Part A -- Live Production (`https://universal-mall-shop.pages.dev` & `https://admin-universal-mall.pages.dev`, `X-Build-Id: 9ed88fb4`, `10/10` WebP PASS):** Verified live `/vi/san-pham/sprod_1795767222488_bfar8` (Desktop Dark/Light + F5, Mobile Dark/Light, confirmed `stickyOverlapsInfo=false` and unobstructed full-width Seller Trust Card, Description tabs, Reviews, Related Products), `/en/product/sprod_1795767222488_bfar8` (Desktop/Mobile + F5 `lang=en`), `/?pkg=sprod_1795767222488_bfar8` modal mode, `/vi/san-pham-cam-ban` policy route preservation, live MCP 401 `-32001` gate, `/openapi/{seller,buyer}.json` (`3.1.0`), `/llms.txt`, and `/.well-known/ucp`.
- **Part B -- Exact Verified Deployed `dist/` Artifact (`9ed88fb4`, digest `80d5fc98dc183b04`) on Local Preview + Read-Only Fixture API (`11/11` WebP PASS):** Because legacy `.test_vault.local.json` demo accounts returned `401` on cleaned production D1 (and zero live DB mutations are permitted on `Pine Game Store`), authenticated UI surfaces were verified on the exact SHA-256 verified deployed `dist/` bundle (`PLAN-06` Buyer `UserAiKeysManager` unobstructed + `MCP OK (6ms)`, `PLAN-06` Seller `#/api-keys` 390px mobile wrap with `0` clipping & Outbound Event Webhooks with `0` stray literal `0` leak, `PLAN-07` Seller Telegram Bot 6-lang + 3 `checkout_mode` with `0` stray literal `0` leak, `PLAN-08` Seller Create Product Modal default `AUTO_VAULT`, initial codes textarea, optional usage guide & unified Yes/No Warranty toggle).

---

## 4. Safe Rollback Commands

- **Cloudflare Pages Instant Rollback:** Promote the previous known-good Pages deployment (`720630d2`) via Cloudflare Pages Dashboard or API on `universal-mall-shop` and `admin-universal-mall` (Migrations `0113`–`0115` are strictly additive `CREATE TABLE IF NOT EXISTS` / nullable `ALTER TABLE ADD COLUMN`, remaining 100% backward-compatible with `720630d2`).
- **Git History-Safe Revert (no destructive resets):**
  ```bash
  git revert --no-commit 9ed88fb4 27434b0b f2a7a905 d07d5e2e 2cb324ee d207612c
  git commit -m "revert: roll back PLAN-06, PLAN-07, and PLAN-08 application changes"
  ```
