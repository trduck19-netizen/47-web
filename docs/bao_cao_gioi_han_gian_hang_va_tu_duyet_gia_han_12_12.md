# Báo Cáo Phát Hành: Giới Hạn Gian Hàng 5 Trạng Thái, Hạn Mức 5/4 & 20/9, Tự Kích Hoạt Clock 7 Ngày, Tự Duyệt Gia Hạn Promo Bằng AI + Audit Hậu Kiểm 48h (12/12/2026)

> **Mã phát hành (Target SHA)**: `cedaf50` (trên chuỗi `b4b1a49` → `2693ea6` → `a1e92cb` → `9434763` → `cedaf50`) · **Số liệu chuẩn hóa**: [`docs/release_metrics_cedaf50.json`](release_metrics_cedaf50.json) · **Trạng thái cổng kiểm tra**: `10/10` Clean-Worktree PASS (`DIRTY_FILES=0`, `0` skipped) · **Live**: `PRODUCTION_VERIFY_EXIT=0`

---

## 1. Nguyên nhân gốc rễ & Phạm vi nghiệp vụ (Root Cause & Scope)

Trước bản phát hành này, sàn **Pine Universal Mall** chưa có vòng đời gian hàng phân tầng tự động (`DORMANT` → `TRIAL` → `EXTENDED` → `EXPIRED` / `ACTIVE`), thiếu cơ chế cấp sẵn gian hàng ẩn `DORMANT` khi thành viên mới đăng ký (Email/OAuth) và kích hoạt đếm ngược 7 ngày ở lần mở bán hoặc cấu hình nhận tiền đầu tiên, cũng như thiếu quy trình gia hạn thời gian dùng thử tự động bằng bài đăng quảng bá kèm hậu kiểm chống gian lận sau 48 giờ:

1. **Vòng đời gian hàng 5 trạng thái & cấp sẵn `DORMANT` không làm rác chợ công khai**:
   - Mọi thành viên mới đăng ký qua Email (`POST /api/auth/register`) hoặc Google OAuth (`authenticateWithGoogle` khi `auto_provision_default_shop_on_register=true`) cần được tạo sẵn 1 gian hàng `DORMANT` (`is_auto_provisioned=1`, `trial_clock_started_at=NULL`, `expires_at=NULL`) nhưng **ẩn tuyệt đối** khỏi `/api/products`, `/api/stores/:slug` và toàn bộ danh mục công khai (`d1_service.ts` / SQL `status IN ('ACTIVE','APPROVED','TRIAL')`).
   - Khi người bán nộp hồ sơ nâng cấp qua `POST /api/seller`, hệ thống phải nâng cấp tại chỗ chính dòng `DORMANT` đó (`201`, giữ duy nhất 1 `sellers.id` mỗi `owner_member_id`).
   - Khi người bán thực hiện **thêm sản phẩm đầu tiên** (`POST /api/seller/products`) hoặc **cấu hình phương thức thanh toán đầu tiên** (`PUT /api/seller` có ngân hàng, `POST /api/seller/sepay`, `POST /api/seller/momo`), `activateDormantSellerClockIfNeeded()` lật nguyên tử `DORMANT → TRIAL` và bắt đầu đồng hồ `default_trial_initial_days = 7` ngày (idempotent ở các lần gọi sau).

2. **Hạn mức động theo tầng (`5/4` ↔ `20/9` ↔ `ACTIVE` không giới hạn sản phẩm) & Gỡ trần đơn dùng thử (`default_trial_order_max = 0`)**:
   - Mức `TRIAL` cơ bản (`<= 30` ngày còn lại): tối đa **5 sản phẩm**, **4 ảnh/sản phẩm**, không còn trần đơn `200` (`default_trial_order_max = 0` — mua bán đơn `50,000 Core` bình thường).
   - Tự động mở khóa **tầng `EXTENDED`** ngay khi `remaining_days > 30` (`trial_extended_threshold_days = 30`): **20 sản phẩm**, **9 ảnh/sản phẩm**.
   - Nếu thời hạn tụt về `<= 30` ngày (hoặc Admin hạ `max_products_override` / `max_images_per_product_override`), các sản phẩm và ảnh đang có vẫn được giữ nguyên (cho phép sửa/giảm ảnh), chỉ chặn tạo mới hoặc thêm ảnh vượt quá hạn mức mới (`PRODUCT_LIMIT_REACHED`, `MAX_IMAGES_EXCEEDED`).
   - 4 gian hàng `ACTIVE` hiện hữu — bao gồm **Pine Game Store** (`sel_1796908804351_w5l85`) — giữ nguyên `status='ACTIVE'`, `expires_at=NULL`, `is_auto_provisioned=0` (`max_products=0` không giới hạn, `max_images_per_product=10`).

3. **Tự duyệt gia hạn bằng bài đăng quảng bá (`PUM-XXXXXX`) + AI chấm điểm + Rolling Cap 60 ngày + Audit hậu kiểm 48 giờ**:
   - Cung cấp `GET/POST /api/seller/promo-extensions` sinh mã xác thực `PUM-XXXXXX`, tạo 3 mẫu bài đăng mẫu theo ngôn ngữ (`vi`/`en`), tiếp nhận URL TikTok (oEmbed), YouTube (metadata + trang chi tiết) và bài viết Blog/Web.
   - Tầng 1 chặn sớm: thiếu mã `PUM-XXXXXX`, tự trỏ domain sàn, Facebook/Instagram login wall (`PLATFORM_LOGIN_WALL_UNSUPPORTED`), trùng URL (`normalized_url_hash`), vượt giới hạn gian hàng mỗi tác giả (`promo_max_shops_per_author = 2`, `AUTHOR_SHOP_CAP_EXCEEDED`), và nghi ngờ prompt injection (`PROMPT_INJECTION_DETECTED`).
   - Tầng 2 chấm điểm lai (`HYBRID_AI` qua Gemini + `RULE_FALLBACK` tất định khi thiếu khóa AI): từ chối bài `< 40` điểm, quy đổi `3 / 5 / 7 / 10 / 14` ngày theo ngưỡng điểm, cộng dồn nguyên tử và chặn trần cuộn `now + 60 ngày` (`promo_max_cap_days = 60`).
   - Khi hết hạn (`expires_at <= now`), `POST /api/seller-orders`, `POST /api/seller-orders/multi` và `pay-core` chặn đơn mới bằng `403 SELLER_TRIAL_EXPIRED`, cron `/api/cron/billing-sweep` chuyển `TRIAL → EXPIRED` (giữ nguyên rút tiền & `autoReleaseDueEscrow`), và nộp bài promo hợp lệ tự mở khóa lại `EXPIRED → TRIAL`.
   - Cron 48 giờ `auditApprovedPromoSubmissions()` hậu kiểm liên kết đã duyệt: trả `404` hoặc mất mã `PUM-XXXXXX` sẽ thu hồi số ngày đã cộng và cộng gậy (`promo_abuse_strikes`, gậy thứ 3 khóa vĩnh viễn tính năng promo `promo_extension_banned=1`); lỗi tạm thời `503` được lên lịch thử lại không phạt oan; cảnh báo `3d`, `24h`, `downgrade_30d`, `expired` chống gửi trùng qua `seller_billing_alert_logs`.

4. **Phạm vi bảo toàn**: Không chỉnh sửa `apps/scamer/**`, `functions/services/cart_service.ts`, `key_system_master`, bảng Scamer hay `GEMINI.md` (giữ nguyên trạng unstaged trên workspace).

---

## 2. Tệp đã sửa & Bổ sung (`42` tệp qua `2693ea6`, `a1e92cb`, `9434763`, `cedaf50`)

1. **Migration D1 & Lõi nghiệp vụ Backend (`22` tệp trong `9434763`)**:
   - [`functions/migrations/0089_seller_quotas_and_promo_extension_v1.sql`](../functions/migrations/0089_seller_quotas_and_promo_extension_v1.sql): Bổ sung 7 cột trên bảng `sellers` (`is_auto_provisioned`, `trial_clock_started_at`, `expires_at`, `max_products_override`, `max_images_per_product_override`, `promo_abuse_strikes`, `promo_extension_banned`), `idx_sellers_status_expires`, bảng `seller_promo_codes` và `seller_promo_submissions` kèm 4 chỉ mục & bản ghi `schema_migrations`.
   - [`functions/services/seller_lifecycle_service.ts`](../functions/services/seller_lifecycle_service.ts) (`997` dòng) & [`functions/services/seller_promo_extension_service.ts`](../functions/services/seller_promo_extension_service.ts) (`2,406` dòng): Toàn bộ máy trạng thái vòng đời, hạn mức động, cảnh báo chống trùng, xác thực URL 2 tầng, chấm điểm lai + `RULE_FALLBACK`, gia hạn `now + 60d`, và audit hậu kiểm 48 giờ.
   - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts), [`functions/services/google_auth_service.ts`](../functions/services/google_auth_service.ts), [`functions/api/auth/register.ts`](../functions/api/auth/register.ts), [`functions/api/cron/billing-sweep.ts`](../functions/api/cron/billing-sweep.ts), [`functions/_worker.ts`](../functions/_worker.ts): Tích hợp cấu hình mặc định mới (`default_trial_order_max=0`), cấp sẵn `DORMANT`, sweep hết hạn + audit 48h và định tuyến API mới.
   - Endpoints Seller/Admin/Order (`13` tệp): [`functions/api/seller/index.ts`](../functions/api/seller/index.ts), [`functions/api/seller/products/index.ts`](../functions/api/seller/products/index.ts), [`functions/api/seller/products/[id].ts`](../functions/api/seller/products/%5Bid%5D.ts), [`functions/api/seller/sepay/index.ts`](../functions/api/seller/sepay/index.ts), [`functions/api/seller/momo/index.ts`](../functions/api/seller/momo/index.ts), [`functions/api/seller/promo-extensions/index.ts`](../functions/api/seller/promo-extensions/index.ts), [`functions/api/seller-orders/index.ts`](../functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](../functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts), [`functions/api/admin/seller-config.ts`](../functions/api/admin/seller-config.ts), [`functions/api/admin/sellers/[id]/quotas.ts`](../functions/api/admin/sellers/%5Bid%5D/quotas.ts), [`functions/api/admin/promo-extensions/index.ts`](../functions/api/admin/promo-extensions/index.ts), cùng [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs) & [`src/config/sellerIndustries.ts`](../src/config/sellerIndustries.ts).

2. **Giao diện Seller Portal, Admin & Từ điển 6 Ngôn Ngữ (`16` tệp trong `2693ea6` & `a1e92cb`)**:
   - [`src/components/seller/SellerPromoExtensionPanel.tsx`](../src/components/seller/SellerPromoExtensionPanel.tsx), [`src/components/seller/SellerCenterView.tsx`](../src/components/seller/SellerCenterView.tsx), [`src/components/seller/SellerPortalSidebar.tsx`](../src/components/seller/SellerPortalSidebar.tsx), [`src/components/seller/sellerPortalTheme.ts`](../src/components/seller/sellerPortalTheme.ts) (`ALL_SELLER_TABS` 16 → `17` với `'promo_extension'`), [`src/components/seller/SellerProductEditorModal.tsx`](../src/components/seller/SellerProductEditorModal.tsx), [`src/components/seller/SellerProductGalleryUploader.tsx`](../src/components/seller/SellerProductGalleryUploader.tsx).
   - [`src/admin/modules/AdminPromoExtensionsPanel.tsx`](../src/admin/modules/AdminPromoExtensionsPanel.tsx), [`src/admin/modules/SellerMarketplaceConfigPanel.tsx`](../src/admin/modules/SellerMarketplaceConfigPanel.tsx), [`src/admin/modules/SellerModerationModule.tsx`](../src/admin/modules/SellerModerationModule.tsx), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (nâng danh sách quét lên `91` file UI).
   - `src/locales/{vi,en,zh,lo,th,ru}.json`: Thêm `110` khóa đối xứng `sellerPromo`, sidebar & `adminMarketplace.quotasPromo` (`6,010` khóa lá đồng bộ `6/6` ngôn ngữ).

3. **Kiểm thử tích hợp, Schema SSOT & Đăng ký Suite `#76` (`4` tệp trong `cedaf50`)**:
   - [`scripts/tests/test_seller_quotas_and_promo_extension.ts`](../scripts/tests/test_seller_quotas_and_promo_extension.ts) (**Suite #76**, `T1..T9` trên `createProdSchemaD1Harness()`), [`scripts/tests/test_seller_portal_standalone.ts`](../scripts/tests/test_seller_portal_standalone.ts) (cập nhật `17` tab + roundtrip `#/promo-extension` / `#/gia-han`), [`package.json`](../package.json) (`test:seller-quotas-promo` trong chuỗi `test`), [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (xuất mới từ remote D1 `47webdanganh`: `159` bảng / `307` chỉ mục / `129,556 B` / `0` `INSERT INTO` leaks).

---

## 3. Kiểm thử đã chạy

1. **Chuỗi kiểm thử đơn vị, tích hợp & Wrangler E2E cục bộ (`npm test`: `76/76` bộ PASS)**:
   - Chạy **Suite #76** (`npm run test:seller-quotas-promo`, `9/9` checks `T1..T9` kiểm chứng cả trước và sau khi xuất lại `schema/d1_prod_schema.sql`) và toàn bộ `76` suite (`421` `✅` + `22` `✓` = `443` pass markers, `0` failed), gồm cả `test:e2e-wrangler-messages` (`14/14` PASS) và `test:e2e-wrangler-trust` (`SUMMARY: ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`).
2. **10 Cổng Xác Minh Phát Hành Clean-Worktree (`run-release-verification.mjs --clean-worktree --ratchet` trên `cedaf50`)**:
   - Chạy trên worktree git tách rời sạch (`DIRTY_FILES=0`) qua 10 cổng: `tscPass1`, `tscPass2` + `--ratchet`, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean` + `build --require-clean`, `npm test` (`76/76`), `test:cart-risk-browser`, `check:report-integrity`, `check:utf8-logs`.
3. **Áp dụng D1 `0089`, Build-Once Dual Deploy & Kiểm chứng Production Live chỉ đọc (`0` ghi dữ liệu thử lên D1 live)**:
   - Chạy `node scripts/verify-and-apply-d1-migrations.mjs --remote` (`89/89`), đối chiếu `wcg_marketplace_config_v1` & `Pine Game Store`, xuất `schema/d1_prod_schema.sql`.
   - Deploy Build-Once qua `--use-verified-dist` + `--manifest` từ worktree sạch `cedaf50`.
   - Chạy `verify-pages-release.mjs cedaf50`, `verify-policy-links.mjs --expected-sha=cedaf50`, `run-live-security-probes.mjs cedaf50`, `promo_quotas_live_probes` (`HTTP` + remote D1 chỉ đọc), và **Headless Chrome CDP** (phương án dự phòng minh bạch theo `GEMINI.md §1` do MCP `chrome-devtools` chưa được mount trong phiên) trên `/`, `/en/`, `/seller`, `/en/seller` (Desktop `1366×768` + `F5` & Mobile `390×844`).

---

## 4. Kết quả thực tế

Toàn bộ số liệu dưới đây được trích xuất trực tiếp từ [`docs/release_metrics_cedaf50.json`](release_metrics_cedaf50.json) và các log UTF-8 lưu trong `docs/`:

- **10/10 Cổng Clean-Worktree trên `cedaf50` ([`docs/release_verification_summary.json`](release_verification_summary.json), `DIRTY_FILES=0`, `0` skipped)**:
  - **TypeScript**: `tscPass1=0`; `tscPass2=1,550 <= 1,601` (`delta=-51` so với `1,601`, `delta=-62` so với `1,612`; `diffBaseSha="b4b1a49"`, `checkedChangedTsFiles=78`, `perFileDiffZeroPassed=true`, `0` hồi quy, siết trần `1,551 → 1,550`, [`docs/tsc_ratchet_cedaf50.log`](tsc_ratchet_cedaf50.log)).
  - **An toàn khóa & Đa ngôn ngữ**: `check:rule10=0` (`TOTAL_VIOLATIONS=0`, [`docs/rule10_secrets_check.log`](rule10_secrets_check.log)); `check:i18n=0` (`91` file UI quét sạch, `0` chuỗi tiếng Việt ghi cứng ngoài từ điển, [`docs/i18n_check.log`](i18n_check.log)); `check:locale-parity=0` (`6,010/6,010` khóa lá đối xứng qua `vi, en, zh, lo, th, ru`, `0` lỗi, [`docs/locale_parity_check.log`](locale_parity_check.log)).
  - **Lean Budget & Parity (`leanMatchesDeployExact=true`)**: `index-Cau_M45_.js = 163,913 B / 160.07 KiB`, `AdminApp-BlbX-Au4.js = 263,309 B / 257.14 KiB < 600 KiB` (dư `351,091 B / 342.86 KiB`), `locale-vi-CoXb0BNo.js = 344,446 B / 336.37 KiB`, `locale-en-mbGaiJrD.js = 288,553 B / 281.79 KiB`, `zh-BYN_-3Yf.js = 284,980 B / 278.3 KiB`, `lo-YSYjM0Zf.js = 578,486 B / 564.93 KiB`, `th-BNqsQjiX.js = 604,306 B / 590.14 KiB`, `ru-DoD1H-3N.js = 499,658 B / 487.95 KiB`, `_worker.js = 8,705,603 B / 8.3 MiB`, `dist = 2,597 files / 78,627,155 B / 74.98 MiB` (SHA-256 manifest digest `dce5e48e795da140d72f5c0d5ef50dd65306bb1fd3798956d371e76b96ccff85`, [`docs/lean_check.log`](lean_check.log), [`docs/build_success.log`](build_success.log)).
  - **Regression & Guardrails**: `npm test` `76/76` bộ PASS (`421` `✅` + `22` `✓` = `443` pass markers, `0` failed, [`docs/test_suite_full.log`](test_suite_full.log)), `cartRiskBrowser=PASS` ([`docs/cart_risk_browser.log`](cart_risk_browser.log)), `trust_visual_check=PASS` ([`docs/trust_visual_check.log`](trust_visual_check.log)), `check:report-integrity=0` ([`docs/report_integrity_check.log`](report_integrity_check.log)), `utf8LogGuard=0` (`checked=11, failed=0` cổng verify trong [`docs/utf8_log_guard.log`](utf8_log_guard.log); `checked=237, failed=0` trong [`docs/log_hygiene_cedaf50.log`](log_hygiene_cedaf50.log)).
- **Dual-Pages Deploy & Remote D1 `89/89` ([`docs/deploy_all_cedaf50.log`](deploy_all_cedaf50.log))**:
  - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=89`, `has_0089=true`, `has_0089_state=true`), `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
  - `universal-mall-shop`: `https://7e13516f.universal-mall-shop.pages.dev` (`Uploaded 130 files`, `2464 already uploaded`).
  - `admin-universal-mall`: `https://0bb43c31.admin-universal-mall.pages.dev` (`Uploaded 130 files`, `2464 already uploaded`).
- **Live Read-Only Probes & Headless Chrome CDP**:
  - [`docs/verify_pages_release_cedaf50.log`](verify_pages_release_cedaf50.log): `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=cedaf50`, `shop_d1_ms: 0–8 ms`, `admin_d1_ms: 0–9 ms`, `queue_worker_health = 200`.
  - [`docs/verify_policy_links_cedaf50.log`](verify_policy_links_cedaf50.log): `36/36 routes HTTP 200 OK`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `0` unofficial BCT badge tokens.
  - [`docs/live_security_probes_cedaf50.log`](live_security_probes_cedaf50.log): `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
  - [`docs/promo_quotas_live_probes_cedaf50.log`](promo_quotas_live_probes_cedaf50.log): `PROMO_QUOTAS_LIVE_PROBES_PASSED=10/10`, `PROMO_QUOTAS_LIVE_PROBES_EXIT=0` (Shop/Admin `/api/health` `200`, 5 tuyến promo/quotas trả `401` khi chưa đăng nhập; D1 live xác nhận `active_count=4`, `Pine Game Store` `sel_1796908804351_w5l85` ở trạng thái `ACTIVE`, `expires_at=null`, `is_auto_provisioned=0`; `migrations_total=89`; `default_trial_order_max=0`, `trial_products=5`, `trial_imgs=4`, `trial_days=7`, `ext_threshold=30`, `ext_products=20`, `ext_imgs=9`, `promo_cap=60`).
  - [`docs/browser_qa_promo_quotas_cedaf50.log`](browser_qa_promo_quotas_cedaf50.log): `BROWSER_QA_PASSED=6/6`, `BROWSER_QA_EXIT=0` trên `/` (PC `1366×768` + `F5`, Mobile `390×844`), `/en/` (PC `1366×768` + `F5`, Mobile `390×844`), `/seller` & `/en/seller` (PC `1366×768`); tất cả `overflowPx=0`, `broken=0`, `consoleErrors=0`, `pageErrors=0`, `badResponses=0`. *(Lưu ý phạm vi: trình duyệt headless kiểm chứng trên màn hình công khai và vỏ `/seller` chưa đăng nhập; toàn bộ luồng nghiệp vụ có xác thực `DORMANT`/`TRIAL`/`EXTENDED`/`EXPIRED`, AI promo scoring & audit 48h được xác minh đầy đủ qua Suite `#76` `9/9` trên `d1_prod_schema.sql` thật).*

---

## 5. Commit ID

- **i18n 6 ngôn ngữ (`110` khóa)**: `2693ea6` — `feat(i18n): add 110 symmetric sellerPromo, sidebar & adminMarketplace.quotasPromo keys across 6 locales`
- **Giao diện Seller Portal & Admin (`10` tệp)**: `a1e92cb` — `feat(seller-admin-ui): add dynamic quotas, lifecycle banners, and promo auto-extension UI`
- **Backend Migration `0089`, Vòng đời, Quotas & AI Promo (`22` tệp)**: `9434763` — `feat(seller): add D1 0089 lifecycle quotas, DORMANT auto-provision, and AI promo auto-extension`
- **Suite `#76`, Schema SSOT & Tích hợp (`4` tệp — Build/Deploy Target)**: `cedaf50` — `test(seller): Suite #76, Migration 0089 schema SSOT & integration`

---

## 6. Lệnh khôi phục (Rollback)

Khi cần hoàn tác an toàn (không phá hủy lịch sử Git, không động tới dữ liệu 4 shop `ACTIVE` hiện hữu và giữ nguyên `GEMINI.md`):

```bash
# 1. Tạo commit đảo ngược sạch cả 4 commit tính năng theo thứ tự ngược lại
git revert --no-commit cedaf50 9434763 a1e92cb 2693ea6
git commit -m "revert(seller): rollback 0089 lifecycle quotas & promo auto-extension"

# 2. (Tuỳ chọn trên D1 nếu cần tắt hành vi tức thì mà không DROP cột 0089)
# Tắt auto_provision_default_shop_on_register=false & promo_auto_approve_enabled=false qua /admin#/seller-config
# hoặc triển khai lại mã nguồn bản hoàn tác bằng Build-Once:
node scripts/run-release-verification.mjs --clean-worktree --out-dir docs --export-dist .verified-dist-rollback --manifest-out .verified-dist-manifest.rollback.json
node scripts/deploy-all.mjs --use-verified-dist .verified-dist-rollback --manifest .verified-dist-manifest.rollback.json --log-file docs/deploy_all_rollback.log
```
