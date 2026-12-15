# Báo Cáo Nhịp 1 (`Chặng 1`, `Chặng 2`, `Chặng 6 EXTERNAL_LINK`, `Chặng 7 Pha A`) — Triển Khai Song Song 3 Làn & Nghiệm Thu Live (`7f62c9ac` → `39406cd5`)

- **Ngày hoàn tất:** `16/12/2026` (`UTC: 2026-12-15T20:03:30Z`)
- **Commit mục tiêu / Live `X-Build-Id`:** `39406cd5` (`39406cd5c9499e758d4300a781da79b381c49cd1`)
- **Chuỗi tích hợp:** `7f62c9ac` → `lane1-core` (`0e622156`) → `lane2-ch6` (`d43170ca`) → `lane3-ch7a` (`0ca5c9e0`) → hợp nhất & vá hậu kiểm (`af4fdc08` → `761c196e` → `7eda09ee` → `39406cd5`)
- **Migration D1 mới:** `3` (`0093_lane1_mcp_trust_gate_v1`, `0094_lane2_external_link_products`, `0095_lane3_buyer_bounty_board` — `schema_migrations=95`) | **Gói npm mới:** `0` | **Binding trả phí (Rule 15):** `0`
- **Bảo toàn bất biến:** `ALL_SELLER_TABS.length === 17`, `Pine Game Store` (`ACTIVE`), `Platform Wallet OFF` (Non-Custodial)

---

## 1. Phạm vi & Nguyên nhân gốc rễ

1. **Làn 1 (`lane1-core` — Chặng 1 Đợt 1.1–1.3 & Chặng 2 Đợt 2.1–2.3):**
   - Cổng Game/Giftcode miễn phí cũ (`/api/games*`, `/api/codes*`, `/api/code-reports`, `/api/game-icon`, `/game_icons/*`, UI `/games*`, `/free-codes*`, `/submit-code*`, Crawler) cần chuyển sang `410 LEGACY_GAME_PORTAL_DISABLED` (tuân thủ `ISSUE-424` Auth `401/403` trước `410`), nối `SecurityLogsModule.tsx` vào D1 thật (`WARN`, `snake_case → camelCase`), khóa quyền ghi nhạy cảm của `wcg_sk_*`, và mở hạ tầng khám phá/giao dịch AI Agent (`/.well-known/ucp`, `/llms.txt`, `Accept: text/markdown`, `POST /api/mcp/buyer`, `POST /api/mcp/seller`, `mcp_eligible` & Sandbox `sbx_*`).
   - Trong quá trình kiểm tra live Headless Chrome CDP phát hiện `adminDataService` & `/api/sync` còn kích hoạt gọi `/api/crawler/ingest-upcoming-games` / `/api/games` lúc boot, `SafeNewsCover` rơi về `/game_icons/*.webp`, và các sản phẩm thương mại thật trên D1 (`Shadow Fight 4`, `Hiệp Khách Hành`) vẫn lưu `/game_icons/*.webp`; tất cả đã được khắc phục sạch tại `7eda09ee` → `39406cd5` với kiểm tra fail-closed `has_commercial_product = 1`.
2. **Làn 2 (`lane2-ch6` — Chặng 6 Đợt 6.1–6.2 `EXTERNAL_LINK`):**
   - Bổ sung loại sản phẩm liên kết sàn ngoài `EXTERNAL_LINK` (`0` thư viện ngoài, chống SSRF/shortlink mù/domain lừa đảo `scam_risk_service` có bọc `isPepperSaltConfigured`), khóa 6 cửa giao dịch nội sàn (`multi.ts`, `seller-orders/index.ts`, `cart/items/*`, `resell.ts`, `deal-hunter/offers.ts`) + cổng chuyển hướng `GET`/`HEAD /api/out/:productId`, làm mới `bumpCatalogEpoch` ở 4 route Admin và cập nhật giao diện 6 ngôn ngữ (`dataService.ts`, `SellerProductEditorModal.tsx`, `UniversalMallView.tsx`, `PublicStoreView.tsx`, `ExternalLinkConfirmDialog.tsx`).
3. **Làn 3 (`lane3-ch7a` — Chặng 7 Pha A Đợt 7.2–7.3):**
   - Khép kín khóa `wcg_sk_*` & `fraud_banned`/`BLOCKED` trên `momo`/`crypto`/`alipay`/`sepay`, bổ sung `'CRYPTO_WALLET'` vào `scam_risk_service.ts`, dựng `GET /stores/:slug/trust-badge.svg` (XML escape, CSP `sandbox`, `s-maxage=60`, miễn trừ `sw.js`), và dựng Bảng Săn Hàng Số `/api/bounties/*` (`bounty_content_guard.ts`, `buyer_bounty_service.ts`, nối `seller-orders/multi.ts`, `pay-core.ts`, `settleDirectGatewayOrders`, `checkAndExpireSellerOrdersD1`).

---

## 2. Các tệp & Hạng mục đã triển khai

| Hạng mục | Tệp chính đã tạo / sửa đổi | Chốt kỹ thuật & Liên kết chéo |
| :--- | :--- | :--- |
| **D1 Migrations `0093`–`0095`** | `functions/migrations/0093_lane1_mcp_trust_gate_v1.sql`, `0094_lane2_external_link_products.sql`, `0095_lane3_buyer_bounty_board.sql`, `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs` | Đánh số nối tiếp sạch `0093–0095`; tách riêng `CREATE INDEX`/`CREATE UNIQUE INDEX` sau `ALTER TABLE` (`ISSUE-410`); kiểm tra & hậu kiểm đồng bộ cả local lẫn remote D1 (`95/95`). |
| **Làn 1 (`410` + Admin + MCP)** | `functions/services/legacy_gate_service.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/routes/mcp_buyer_routes.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/services/mcp_rpc_service.ts`, `functions/routes/game_icon_routes.ts`, `functions/game_icons/[file].ts`, `functions/services/store_api_service.ts`, `functions/services/user_ai_api_service.ts`, `src/admin/modules/SecurityLogsModule.tsx`, `src/admin/services/adminDataService.ts`, `src/utils/newsImageUtils.tsx` | Auth `401/403` trước `410`/`503` (`ISSUE-424`); `get_product_details` đếm `seller_codes` thật; `get_vault_item`, `seller_sync_vault_codes`, `seller_dynamic_pricing`, `seller_affiliate_auto_resell`; `create_direct_order` & `seller_upsert_product` nối kiểm soát `EXTERNAL_LINK`; `SecurityLogsModule` `IN_SCOPE` `0` vi phạm. |
| **Làn 2 (`EXTERNAL_LINK`)** | `functions/services/external_link_service.ts`, `functions/api/out/[productId].ts`, `src/utils/externalLinkClassifier.ts`, `src/components/mall/ExternalLinkConfirmDialog.tsx`, `src/components/seller/SellerProductEditorModal.tsx`, `src/services/dataService.ts`, `functions/api/seller-orders/{index,multi}.ts`, `functions/api/cart/*`, `functions/api/admin/{seller-products,sellers}/*` | `external_link_service.ts` `< 8 KB` (`8,026 B`); chặn `EXTERNAL_LINK` trước `bounty_quote_token`; lọc bot prefetch ở `/api/out/:id`; `bumpCatalogEpoch` đủ 4 route Admin; không lộ `external_url` thô trên `/api/sync-lite`. |
| **Làn 3 (`Trust Badge` + `Bounties`)** | `functions/routes/trust_badge_routes.ts`, `functions/routes/bounty_routes.ts`, `functions/services/bounty_content_guard.ts`, `functions/services/buyer_bounty_service.ts`, `functions/services/scam_risk_service.ts`, `functions/services/d1_service.ts`, `src/components/bounty/BuyerBountyModal.tsx`, `src/components/seller/SellerBountyProposalsPanel.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/SellerCenterView.tsx` | `ALL_SELLER_TABS.length === 17`; chặn `EXTERNAL_LINK` (`400 EXTERNAL_LINK_BOUNTY_FORBIDDEN`) ở proposal; `checkAndExpireSellerOrdersD1` gọi `revertExpiredBountyOrders`; `src/locales/{vi,en,zh,lo,th,ru}.json` đạt `6,586 × 6`. |
| **Bộ kiểm thử hồi quy mới** | `scripts/tests/test_ch1_legacy_gone_and_security.ts`, `test_ch2_mcp_ucp_trust_gate.ts`, `test_ch6_external_links.ts`, `test_ch7a_trust_badge_and_bounties.ts`, `package.json` | Sử dụng `createProdSchemaD1Harness()` + dọn dẹp `finally` (`0` bản ghi tồn dư); nâng tổng `scripts.test` lên `88` suite. |

---

## 3. Kiểm thử & Cổng phát hành (`39406cd5`)

1. **10-Gate Clean-Worktree (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`):**

| Cổng / Hạng mục | Kết quả đo thực tế (`docs/release_metrics_39406cd5.json`) | Bằng chứng |
| :--- | :--- | :--- |
| Clean Worktree & Gates | `DIRTY_FILES=0`, `cleanWorktree=true`, **`10/10` PASS (`0` skipped)** | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 (`functions`) | Exit **`0`** | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) |
| TypeScript Pass 2 + Ratchet | **`1,311 <= 1,601`** (`effectiveMaxTotal=1,312`, `checkedChangedTsFiles=140`, `perFileDiffZeroPassed=true`) | [`docs/tsc_ratchet_39406cd5.log`](docs/tsc_ratchet_39406cd5.log) |
| Quét bí mật Rule 10 | `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0` | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) |
| Đa ngôn ngữ `check:i18n` | `IN_SCOPE 100/100` (`0` vi phạm), ratchet `3,277/3,277` (`0` hồi quy) | [`docs/i18n_check.log`](docs/i18n_check.log) |
| Đối xứng Từ điển `localeParity` | **`6,586` khóa × `6` ngôn ngữ (`vi/en/zh/lo/th/ru`)**, thiếu `0` | [`docs/locale_parity_check.log`](docs/locale_parity_check.log) |
| Ngân sách Tinh gọn (`Lean`) | `AdminApp-CxarT5cd.js=263,628 B (257.45 KiB)`, margin `342.55 KiB`, `_worker.js=8,550,960 B (8.15 MiB)`, `dist=2,604 files (75.32 MiB)` | [`docs/lean_check.log`](docs/lean_check.log) |
| Toàn bộ Test Suite | **`88/88` bộ PASS (`488 ✅ + 22 ✓ = 510` pass markers, `0` thất bại)** | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Browser / Integrity / UTF-8 | `cartRiskBrowser=PASS`, `reportIntegrity=PASS`, `utf8LogGuard=PASS (284/284)` | [`docs/report_integrity_check.log`](docs/report_integrity_check.log) |
| Hygiene Log Phát Hành | `checked=290, failed=0, hygieneChecked=19` | [`docs/log_hygiene_39406cd5.log`](docs/log_hygiene_39406cd5.log) |

---

## 4. Kết quả triển khai & Đối soát Live (`39406cd5`)

1. **Remote D1 `47webdanganh` & Dual-Pages Deploy (`docs/deploy_all_39406cd5.log`):**
   - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,604/2,604` tệp, `leanMatchesDeployExact=true`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=95`, `has_0093=true`, `has_0094=true`, `has_0095=true`, `bounty_0095_tbl=2/2`, `bounty_0095_idx=3/3`), `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
   - **Shop:** `https://b3ad9951.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED=104`) | **Admin:** `https://05120f98.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED=104`).
2. **Probes bảo mật, Policy Links & Endpoint 3 Làn (`X-Build-Id: 39406cd5`):**
   - **Live HTTP Security Probes ([`docs/live_security_probes_39406cd5.log`](docs/live_security_probes_39406cd5.log)):** `SHOP_X_BUILD_ID=39406cd5`, `ADMIN_X_BUILD_ID=39406cd5`, **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`)**.
   - **Chính sách & Sitemap & Brand ([`docs/verify_policy_links_39406cd5.log`](docs/verify_policy_links_39406cd5.log)):** **`36/36` route HTTP 200** (`X-Build-Id=39406cd5`), `/sitemap.xml` `14/14` URL, Anti-Fake MOIT sạch.
   - **Endpoint 3 Làn ([`docs/live_nhip1_endpoints_39406cd5.log`](docs/live_nhip1_endpoints_39406cd5.log)):** `19/19 PASS` (`SHOP_HEALTH=200`, `ADMIN_HEALTH=200`, `/.well-known/ucp=200`, `/llms.txt=200`, `/api/games=410`, `/api/codes/today=410`, `/game_icons/physical-default.webp=200`, `/game_icons/nonexistent-legacy-game.webp=410`, `/api/code-reports` unauth `401`, `/api/mcp/{buyer,seller}` unauth `401`, `/api/sync-lite` `200` `games=0/codes=0` & không lộ `external_url`, `/api/out/*` `404`, `/api/cart/items` `401`, `/api/seller-orders` & `/pay-core` unauth `401`, `/stores/anhlinh/trust-badge.svg=200` + CSP `sandbox` + `s-maxage=60`, `/api/bounties=200` / `POST` unauth `401`).
3. **Kiểm chứng trình duyệt (`docs/visual_qa_nhip1_39406cd5.log` & `docs/visual_evidence/nhip1_16_12/`):**
   - *Lưu ý công cụ theo `GEMINI.md §1`:* Phiên tác nhân này không gắn sẵn MCP `chrome-devtools`, nên đã dùng **Headless Chrome CDP** trực tiếp làm phương án dự phòng minh bạch.
   - Đạt **`VISUAL_QA_NHIP1_EXIT=0`** trên cả `/` (VI) & `/en/` (EN) ở `1366×768` & `390×844` và `/admin` (`1366×768`): `overflowPx=0`, `brokenImgs=0`, `glyphs=0`, `dupSvg=0`, `CONSOLE_ERRORS=0`, `NET_4XX_5XX=0`, `F5_RELOAD_PERSISTENCE=PASS`, cùng `5` ảnh WebP (`18.1–77.9 KB`).
   - *Ghi nhận độc lập:* `verify-visual-cdp.mjs --live` dừng ở kiểm tra pre-existing `translate="no"` trên thẻ `<html>` (có từ `7f62c9ac`, không thuộc phạm vi sửa của Nhịp 1).

---

## 5. Mã Commit & Tệp Bằng Chứng

- **Commit chính:** `0e622156` (`lane1-core`), `d43170ca` (`lane2-ch6`), `0ca5c9e0` (`lane3-ch7a`), `af4fdc08` (hợp nhất), `761c196e` (F1–F4), `7eda09ee` → `39406cd5` (vá live 410 & fail-closed).
- **Tài liệu & Log trong repo:** [`docs/release_metrics_39406cd5.json`](release_metrics_39406cd5.json), [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/deploy_all_39406cd5.log`](deploy_all_39406cd5.log), [`docs/live_security_probes_39406cd5.log`](live_security_probes_39406cd5.log), [`docs/verify_policy_links_39406cd5.log`](verify_policy_links_39406cd5.log), [`docs/live_nhip1_endpoints_39406cd5.log`](live_nhip1_endpoints_39406cd5.log), [`docs/visual_qa_nhip1_39406cd5.log`](visual_qa_nhip1_39406cd5.log), [`docs/tsc_ratchet_39406cd5.log`](tsc_ratchet_39406cd5.log), [`docs/log_hygiene_39406cd5.log`](log_hygiene_39406cd5.log).

---

## 6. Lệnh Khôi phục (`Rollback`)

- Hoàn tác an toàn các commit từ `7f62c9ac..39406cd5` trên `main` bằng `git revert --no-commit 7f62c9ac..39406cd5` rồi commit và triển khai lại qua `node scripts/deploy-all.mjs` (không dùng `git reset --hard`, lưu ý các cột `0093`–`0095` đã thêm trên D1 là additive an toàn với bản trước đó).
