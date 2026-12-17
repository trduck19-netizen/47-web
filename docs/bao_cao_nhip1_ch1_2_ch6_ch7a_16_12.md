# Bao Cao Nhip 1 (`Chang 1`, `Chang 2`, `Chang 6 EXTERNAL_LINK`, `Chang 7 Pha A`) — Trien Khai Song Song 3 Lan & Nghiem Thu Live (`7f62c9ac` → `39406cd5`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat:** `16/12/2026` (`UTC: 2026-12-15T20:03:30Z`)
- **Commit muc tieu / Live `X-Build-Id`:** `39406cd5` (`39406cd5c9499e758d4300a781da79b381c49cd1`)
- **Chuoi tich hop:** `7f62c9ac` → `lane1-core` (`0e622156`) → `lane2-ch6` (`d43170ca`) → `lane3-ch7a` (`0ca5c9e0`) → hop nhat & va hau kiem (`af4fdc08` → `761c196e` → `7eda09ee` → `39406cd5`)
- **Migration D1 moi:** `3` (`0093_lane1_mcp_trust_gate_v1`, `0094_lane2_external_link_products`, `0095_lane3_buyer_bounty_board` — `schema_migrations=95`) | **Goi npm moi:** `0` | **Binding tra phi (Rule 15):** `0`
- **Bao toan bat bien:** `ALL_SELLER_TABS.length === 17`, `Pine Game Store` (`ACTIVE`), `Platform Wallet OFF` (Non-Custodial)

---

## 1. Pham vi & Nguyen nhan goc re

1. **Lan 1 (`lane1-core` — Chang 1 Dot 1.1–1.3 & Chang 2 Dot 2.1–2.3):**
   - Cong Game/Giftcode mien phi cu (`/api/games*`, `/api/codes*`, `/api/code-reports`, `/api/game-icon`, `/game_icons/*`, UI `/games*`, `/free-codes*`, `/submit-code*`, Crawler) can chuyen sang `410 LEGACY_GAME_PORTAL_DISABLED` (tuan thu `ISSUE-424` Auth `401/403` truoc `410`), noi `SecurityLogsModule.tsx` vao D1 that (`WARN`, `snake_case → camelCase`), khoa quyen ghi nhay cam cua `wcg_sk_*`, va mo ha tang kham pha/giao dich AI Agent (`/.well-known/ucp`, `/llms.txt`, `Accept: text/markdown`, `POST /api/mcp/buyer`, `POST /api/mcp/seller`, `mcp_eligible` & Sandbox `sbx_*`).
   - Trong qua trinh kiem tra live Headless Chrome CDP phat hien `adminDataService` & `/api/sync` con kich hoat goi `/api/crawler/ingest-upcoming-games` / `/api/games` luc boot, `SafeNewsCover` roi ve `/game_icons/*.webp`, va cac san pham thuong mai that tren D1 (`Shadow Fight 4`, `Hiep Khach Hanh`) van luu `/game_icons/*.webp`; tat ca da duoc khac phuc sach tai `7eda09ee` → `39406cd5` voi kiem tra fail-closed `has_commercial_product = 1`.
2. **Lan 2 (`lane2-ch6` — Chang 6 Dot 6.1–6.2 `EXTERNAL_LINK`):**
   - Bo sung loai san pham lien ket san ngoai `EXTERNAL_LINK` (`0` thu vien ngoai, chong SSRF/shortlink mu/domain lua dao `scam_risk_service` co boc `isPepperSaltConfigured`), khoa 6 cua giao dich noi san (`multi.ts`, `seller-orders/index.ts`, `cart/items/*`, `resell.ts`, `deal-hunter/offers.ts`) + cong chuyen huong `GET`/`HEAD /api/out/:productId`, lam moi `bumpCatalogEpoch` o 4 route Admin va cap nhat giao dien 6 ngon ngu (`dataService.ts`, `SellerProductEditorModal.tsx`, `UniversalMallView.tsx`, `PublicStoreView.tsx`, `ExternalLinkConfirmDialog.tsx`).
3. **Lan 3 (`lane3-ch7a` — Chang 7 Pha A Dot 7.2–7.3):**
   - Khep kin khoa `wcg_sk_*` & `fraud_banned`/`BLOCKED` tren `momo`/`crypto`/`alipay`/`sepay`, bo sung `'CRYPTO_WALLET'` vao `scam_risk_service.ts`, dung `GET /stores/:slug/trust-badge.svg` (XML escape, CSP `sandbox`, `s-maxage=60`, mien tru `sw.js`), va dung Bang San Hang So `/api/bounties/*` (`bounty_content_guard.ts`, `buyer_bounty_service.ts`, noi `seller-orders/multi.ts`, `pay-core.ts`, `settleDirectGatewayOrders`, `checkAndExpireSellerOrdersD1`).

---

## 2. Cac tep & Hang muc da trien khai

| Hang muc | Tep chinh da tao / sua doi | Chot ky thuat & Lien ket cheo |
| :--- | :--- | :--- |
| **D1 Migrations `0093`–`0095`** | `functions/migrations/0093_lane1_mcp_trust_gate_v1.sql`, `0094_lane2_external_link_products.sql`, `0095_lane3_buyer_bounty_board.sql`, `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs` | Danh so noi tiep sach `0093–0095`; tach rieng `CREATE INDEX`/`CREATE UNIQUE INDEX` sau `ALTER TABLE` (`ISSUE-410`); kiem tra & hau kiem dong bo ca local lan remote D1 (`95/95`). |
| **Lan 1 (`410` + Admin + MCP)** | `functions/services/legacy_gate_service.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/routes/mcp_buyer_routes.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/services/mcp_rpc_service.ts`, `functions/routes/game_icon_routes.ts`, `functions/game_icons/[file].ts`, `functions/services/store_api_service.ts`, `functions/services/user_ai_api_service.ts`, `src/admin/modules/SecurityLogsModule.tsx`, `src/admin/services/adminDataService.ts`, `src/utils/newsImageUtils.tsx` | Auth `401/403` truoc `410`/`503` (`ISSUE-424`); `get_product_details` dem `seller_codes` that; `get_vault_item`, `seller_sync_vault_codes`, `seller_dynamic_pricing`, `seller_affiliate_auto_resell`; `create_direct_order` & `seller_upsert_product` noi kiem soat `EXTERNAL_LINK`; `SecurityLogsModule` `IN_SCOPE` `0` vi pham. |
| **Lan 2 (`EXTERNAL_LINK`)** | `functions/services/external_link_service.ts`, `functions/api/out/[productId].ts`, `src/utils/externalLinkClassifier.ts`, `src/components/mall/ExternalLinkConfirmDialog.tsx`, `src/components/seller/SellerProductEditorModal.tsx`, `src/services/dataService.ts`, `functions/api/seller-orders/{index,multi}.ts`, `functions/api/cart/*`, `functions/api/admin/{seller-products,sellers}/*` | `external_link_service.ts` `< 8 KB` (`8,026 B`); chan `EXTERNAL_LINK` truoc `bounty_quote_token`; loc bot prefetch o `/api/out/:id`; `bumpCatalogEpoch` du 4 route Admin; khong lo `external_url` tho tren `/api/sync-lite`. |
| **Lan 3 (`Trust Badge` + `Bounties`)** | `functions/routes/trust_badge_routes.ts`, `functions/routes/bounty_routes.ts`, `functions/services/bounty_content_guard.ts`, `functions/services/buyer_bounty_service.ts`, `functions/services/scam_risk_service.ts`, `functions/services/d1_service.ts`, `src/components/bounty/BuyerBountyModal.tsx`, `src/components/seller/SellerBountyProposalsPanel.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/SellerCenterView.tsx` | `ALL_SELLER_TABS.length === 17`; chan `EXTERNAL_LINK` (`400 EXTERNAL_LINK_BOUNTY_FORBIDDEN`) o proposal; `checkAndExpireSellerOrdersD1` goi `revertExpiredBountyOrders`; `src/locales/{vi,en,zh,lo,th,ru}.json` dat `6,586 × 6`. |
| **Bo kiem thu hoi quy moi** | `scripts/tests/test_ch1_legacy_gone_and_security.ts`, `test_ch2_mcp_ucp_trust_gate.ts`, `test_ch6_external_links.ts`, `test_ch7a_trust_badge_and_bounties.ts`, `package.json` | Su dung `createProdSchemaD1Harness()` + don dep `finally` (`0` ban ghi ton du); nang tong `scripts.test` len `88` suite. |

---

## 3. Kiem thu & Cong phat hanh (`39406cd5`)

1. **10-Gate Clean-Worktree (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`):**

| Cong / Hang muc | Ket qua do thuc te (`docs/release_metrics_39406cd5.json`) | Bang chung |
| :--- | :--- | :--- |
| Clean Worktree & Gates | `DIRTY_FILES=0`, `cleanWorktree=true`, **`10/10` PASS (`0` skipped)** | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 (`functions`) | Exit **`0`** | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) |
| TypeScript Pass 2 + Ratchet | **`1,311 <= 1,601`** (`effectiveMaxTotal=1,312`, `checkedChangedTsFiles=140`, `perFileDiffZeroPassed=true`) | [`docs/tsc_ratchet_39406cd5.log`](docs/tsc_ratchet_39406cd5.log) |
| Quet bi mat Rule 10 | `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0` | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) |
| Da ngon ngu `check:i18n` | `IN_SCOPE 100/100` (`0` vi pham), ratchet `3,277/3,277` (`0` hoi quy) | [`docs/i18n_check.log`](docs/i18n_check.log) |
| Doi xung Tu dien `localeParity` | **`6,586` khoa × `6` ngon ngu (`vi/en/zh/lo/th/ru`)**, thieu `0` | [`docs/locale_parity_check.log`](docs/locale_parity_check.log) |
| Ngan sach Tinh gon (`Lean`) | `AdminApp-CxarT5cd.js=263,628 B (257.45 KiB)`, margin `342.55 KiB`, `_worker.js=8,550,960 B (8.15 MiB)`, `dist=2,604 files (75.32 MiB)` | [`docs/lean_check.log`](docs/lean_check.log) |
| Toan bo Test Suite | **`88/88` bo PASS (`488 ✅ + 22 ✓ = 510` pass markers, `0` that bai)** | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Browser / Integrity / UTF-8 | `cartRiskBrowser=PASS`, `reportIntegrity=PASS`, `utf8LogGuard=PASS (284/284)` | [`docs/report_integrity_check.log`](docs/report_integrity_check.log) |
| Hygiene Log Phat Hanh | `checked=290, failed=0, hygieneChecked=19` | [`docs/log_hygiene_39406cd5.log`](docs/log_hygiene_39406cd5.log) |

---

## 4. Ket qua trien khai & Doi soat Live (`39406cd5`)

1. **Remote D1 `47webdanganh` & Dual-Pages Deploy (`docs/deploy_all_39406cd5.log`):**
   - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,604/2,604` tep, `leanMatchesDeployExact=true`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=95`, `has_0093=true`, `has_0094=true`, `has_0095=true`, `bounty_0095_tbl=2/2`, `bounty_0095_idx=3/3`), `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
   - **Shop:** `https://b3ad9951.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED=104`) | **Admin:** `https://05120f98.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED=104`).
2. **Probes bao mat, Policy Links & Endpoint 3 Lan (`X-Build-Id: 39406cd5`):**
   - **Live HTTP Security Probes ([`docs/live_security_probes_39406cd5.log`](docs/live_security_probes_39406cd5.log)):** `SHOP_X_BUILD_ID=39406cd5`, `ADMIN_X_BUILD_ID=39406cd5`, **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`)**.
   - **Chinh sach & Sitemap & Brand ([`docs/verify_policy_links_39406cd5.log`](docs/verify_policy_links_39406cd5.log)):** **`36/36` route HTTP 200** (`X-Build-Id=39406cd5`), `/sitemap.xml` `14/14` URL, Anti-Fake MOIT sach.
   - **Endpoint 3 Lan ([`docs/live_nhip1_endpoints_39406cd5.log`](docs/live_nhip1_endpoints_39406cd5.log)):** `19/19 PASS` (`SHOP_HEALTH=200`, `ADMIN_HEALTH=200`, `/.well-known/ucp=200`, `/llms.txt=200`, `/api/games=410`, `/api/codes/today=410`, `/game_icons/physical-default.webp=200`, `/game_icons/nonexistent-legacy-game.webp=410`, `/api/code-reports` unauth `401`, `/api/mcp/{buyer,seller}` unauth `401`, `/api/sync-lite` `200` `games=0/codes=0` & khong lo `external_url`, `/api/out/*` `404`, `/api/cart/items` `401`, `/api/seller-orders` & `/pay-core` unauth `401`, `/stores/anhlinh/trust-badge.svg=200` + CSP `sandbox` + `s-maxage=60`, `/api/bounties=200` / `POST` unauth `401`).
3. **Kiem chung trinh duyet (`docs/visual_qa_nhip1_39406cd5.log` & `docs/visual_evidence/nhip1_16_12/`):**
   - *Luu y cong cu theo `GEMINI.md §1`:* Phien tac nhan nay khong gan san MCP `chrome-devtools`, nen da dung **Headless Chrome CDP** truc tiep lam phuong an du phong minh bach.
   - Dat **`VISUAL_QA_NHIP1_EXIT=0`** tren ca `/` (VI) & `/en/` (EN) o `1366×768` & `390×844` va `/admin` (`1366×768`): `overflowPx=0`, `brokenImgs=0`, `glyphs=0`, `dupSvg=0`, `CONSOLE_ERRORS=0`, `NET_4XX_5XX=0`, `F5_RELOAD_PERSISTENCE=PASS`, cung `5` anh WebP (`18.1–77.9 KB`).
   - *Ghi nhan doc lap:* `verify-visual-cdp.mjs --live` dung o kiem tra pre-existing `translate="no"` tren the `<html>` (co tu `7f62c9ac`, khong thuoc pham vi sua cua Nhip 1).

---

## 5. Ma Commit & Tep Bang Chung

- **Commit chinh:** `0e622156` (`lane1-core`), `d43170ca` (`lane2-ch6`), `0ca5c9e0` (`lane3-ch7a`), `af4fdc08` (hop nhat), `761c196e` (F1–F4), `7eda09ee` → `39406cd5` (va live 410 & fail-closed).
- **Tai lieu & Log trong repo:** [`docs/release_metrics_39406cd5.json`](release_metrics_39406cd5.json), [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/deploy_all_39406cd5.log`](deploy_all_39406cd5.log), [`docs/live_security_probes_39406cd5.log`](live_security_probes_39406cd5.log), [`docs/verify_policy_links_39406cd5.log`](verify_policy_links_39406cd5.log), [`docs/live_nhip1_endpoints_39406cd5.log`](live_nhip1_endpoints_39406cd5.log), [`docs/visual_qa_nhip1_39406cd5.log`](visual_qa_nhip1_39406cd5.log), [`docs/tsc_ratchet_39406cd5.log`](tsc_ratchet_39406cd5.log), [`docs/log_hygiene_39406cd5.log`](log_hygiene_39406cd5.log).

---

## 6. Lenh Khoi phuc (`Rollback`)

- Hoan tac an toan cac commit tu `7f62c9ac..39406cd5` tren `main` bang `git revert --no-commit 7f62c9ac..39406cd5` roi commit va trien khai lai qua `node scripts/deploy-all.mjs` (khong dung `git reset --hard`, luu y cac cot `0093`–`0095` da them tren D1 la additive an toan voi ban truoc do).
