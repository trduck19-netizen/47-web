# Báo Cáo Triển Khai & Kiểm Chứng: Đối Soát Liên Shop Trực Tiếp (Zero Platform Custody — Migration `0092`)

- **Ngày thực hiện (UTC+7)**: `13/12/2026`
- **Commit code đã xác minh & triển khai**: `848ac330` (`848ac33005670f99b914da5a19ae8fbd60b08aa0`, hợp nhất từ `de829ac1` + vá audit `848ac330`)
- **D1 Database**: `47webdanganh` (`92/92` migrations — đã áp dụng & xác minh `0092_intershop_affiliate_direct_settlement_v1`)
- **Miền triển khai trực tiếp**:
  - Storefront (`universal-mall-shop`): `https://universal-mall-shop.pages.dev` (Deployment mới: `https://9411aed6.universal-mall-shop.pages.dev`)
  - Admin Console (`admin-universal-mall`): `https://admin-universal-mall.pages.dev` (Deployment mới: `https://62f69db9.admin-universal-mall.pages.dev`)

---

## 1. Tóm Tắt Kiến Trúc & Thay Đổi Chính (`de829ac1` → `848ac330`)

1. **Migration D1 `0092` & Chế Độ Đối Soát 2 Chiều (`functions/migrations/0092_intershop_affiliate_direct_settlement_v1.sql`, `functions/services/seller_affiliate_service.ts`)**:
   - Mở rộng `seller_affiliate_partnerships` thêm 5 cột (`settlement_mode`, `reseller_credit_limit_vnd`, `open_reseller_debt_vnd`, `open_supplier_commission_owed_vnd`, `settlement_paused`) và `seller_orders` thêm 4 cột (`gateway_payee_seller_id`, `affiliate_settlement_mode`, `affiliate_credit_reserved_vnd`, `affiliate_partnership_id`).
   - Tạo bảng sổ cái `seller_affiliate_settlements` + 4 index (`idx_sas_debtor_status`, `idx_sas_creditor_status`, `idx_sas_partnership`, `idx_so_gateway_payee_status`) và bật cờ `affiliate_direct_settlement_enabled = true` trong `system_settings` (`wcg_marketplace_config_v1`) ngay cả khi `platform_wallet_enabled = false`.
   - Hỗ trợ đầy đủ 2 chế độ:
     - `SUPPLIER_DIRECT`: Người mua thanh toán trực tiếp qua 4 cổng của NCC Shop A (**SePay**, **MoMo**, **Crypto**, **Alipay**) với `0%` phí sàn (`supplierPayout + resellerPayout === sellingPrice`), `0` chạm Ví Core; tự động xuất kho `AUTO_VAULT` từ Shop A và ghi 1 bản ghi sổ cái `OWED` (`debtor=Shop A`, `creditor=Shop B`) chống trùng webhook.
     - `RESELLER_DIRECT`: Người mua thanh toán qua cổng của Shop B trong hạn mức `reseller_credit_limit_vnd`; đặt trước hạn mức nguyên tử (`open_reseller_debt_vnd`), quá hạn mức trả `409 AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED`, hết hạn đơn giải phóng qua `checkAndExpireSellerOrdersD1`, khi thanh toán thành công không cộng đúp nợ và tạo sổ cái `OWED` (`debtor=Shop B`, `creditor=Shop A`).
   - Khóa RBAC 2 chiều (`mark-paid` chỉ dành cho `debtor`, `confirm` chỉ dành cho `creditor`, `403` cho vai trò sai hoặc người ngoài, Admin `void` giải phóng công nợ mở nguyên tử) và kill-switch Admin `affiliate_direct_settlement_enabled = false` fail-closed `403`.
2. **Định Tuyến SePay & Giỏ Hỗn Hợp (`multi.ts`, `multi/[id].ts`, `gateway-init.ts`, `verify-sepay.ts`, `functions/api/seller/sepay/transactions.ts`, `seller_gateway_shared.ts`)**:
   - Giỏ hàng hỗn hợp tách sạch theo `payee_seller_id = COALESCE(gateway_payee_seller_id, seller_id)`.
   - Khắc phục triệt để trong commit `848ac330`: `verify-sepay.ts` và luồng xử lý ngoại lệ thủ công `seller/sepay/transactions.ts` truy vấn đơn theo `COALESCE(gateway_payee_seller_id, seller_id)` và lấy mã kho từ `(effectiveCodeSellerId, effectiveCodeProductId)` của NCC thay vì `seller_id` của reseller.
3. **Giao Diện Seller/Admin 6 Ngôn Ngữ & Suite `#81` (`SellerAffiliateManager.tsx`, `InterShopAffiliateModule.tsx`, `ProductCheckoutModal.tsx`, `CartDrawerModal.tsx`, `src/locales/*.json`, `scripts/tests/test_intershop_affiliate_direct_settlement.ts`)**:
   - Cập nhật đồng bộ `6,470/6,470` khóa trên `6` ngôn ngữ (`vi`, `en`, `zh`, `lo`, `th`, `ru`).
   - Cập nhật Suite `#77` & `#79` theo kill-switch `affiliate_direct_settlement_enabled: false` và bổ sung Suite `#81` (`8/8` kịch bản E2E trên `schema/d1_prod_schema.sql` + `0092`).

---

## 2. Kết Quả Cổng Phát Hành 10 Bước (Clean-Worktree `848ac330`)

Trích xuất cơ học từ [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_848ac330.json`](docs/release_metrics_848ac330.json):

| Hạng mục kiểm chứng | Kết quả thực tế trên `848ac330` | Nguồn chứng thực |
|---|---|---|
| Clean Worktree & 10-Gate | **`10/10` PASS** (`dirtyFiles=0`, `0` skipped) | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 & Pass 2 (Ratchet) | `tscPass1=0`; `tscPass2=1,543 <= 1,543` (`baselineCurrent=1,601`, `114` TS files checked, `perFileDiffZeroPassed=true`) | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) · [`docs/tsc_full_check.log`](docs/tsc_full_check.log) |
| Kiểm tra i18n, Parity & Rule 10 Secrets | `check:i18n=0`; `check:locale-parity=0` (`6,470` lá × `6` ngôn ngữ); `check:rule10=0` (`0` lộ secret) | [`docs/i18n_check.log`](docs/i18n_check.log) · [`docs/locale_parity_check.log`](docs/locale_parity_check.log) · [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) |
| Bộ Test Tự Động (`npm test`) | **`81/81` bộ PASS** (`456` `✅` + `22` `✓` = `478` pass markers, **`0` fail**) | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Lean Budget & Build Parity (`leanMatchesDeployExact`) | **`leanMatchesDeployExact=true`**: `index-od96_h5F.js` = `177,953 B` (`173.78 KiB`); `AdminApp-CsoRcC_E.js` = **`263,198 B` (`257.03 KiB`)** [dư `342.97 KiB` < `600 KiB`]; `_worker.js` = `8,357,890 B` (`7.97 MiB`); `dist` = `2,601` files / `78,688,420 B` (`75.04 MiB`), digest `75620807...` | [`docs/lean_check.log`](docs/lean_check.log) · [`docs/release_metrics_848ac330.json`](docs/release_metrics_848ac330.json) |
| UTF-8 & Log Hygiene Guard | **`UTF8_LOG_GUARD_EXIT=0`**: `257/257` gate, `259/259` deploy, **`266/266` hậu kiểm (`22` strict hygiene, `0` failed)** | [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) |

---

## 3. Triển Khai D1, Cloudflare Pages & Kiểm Thử Live (`848ac330`)

1. **D1 `92/92` & Chụp Schema SSOT (`schema/d1_prod_schema.sql`)**:
   - [`docs/d1_migrate_0092_848ac330.log`](docs/d1_migrate_0092_848ac330.log): `D1_MIGRATE_VERIFY_EXIT=0`, `schema_migrations total=92`, `has_0092=true`, `sas_0092_tbl=true`, `sas_0092_idx=3/3`, `has_0092_state=true`.
   - Truy vấn chỉ đọc live D1 (`47webdanganh`) xác nhận đủ bảng/index `seller_affiliate_settlements`, 5 cột `0092` trên `seller_affiliate_partnerships`, các cột `0092` trên `seller_orders`, cấu hình `wcg_marketplace_config_v1` (`platform_wallet_enabled: false`, `affiliate_direct_settlement_enabled: true`) và **`0` bản ghi `__TEST_VERIFY__`** trên cả 5 bảng liên quan.
   - `npm run schema:export-d1` cập nhật [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql) đạt **`166` bảng / `317` index** (`137,938 B`, `0` `INSERT INTO`).
2. **Dual-Pages Deploy (`build-once` từ clean worktree)**:
   - [`docs/deploy_all_848ac330.log`](docs/deploy_all_848ac330.log): `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_SHOP_UPLOADED=139`, `DEPLOY_ADMIN_UPLOADED=139`, `DEPLOY_ALL_EXIT=0`; worktree phụ đã được gỡ sạch sau khi triển khai.
3. **Live HTTP Security Probes, Policy Links & Affiliate `curl.exe` Probes**:
   - **Live HTTP Security Probes `8/8 PASS`**: [`docs/live_security_probes_848ac330.log`](docs/live_security_probes_848ac330.log) (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=848ac330`, `ADMIN_X_BUILD_ID=848ac330`, `LIVE_SECURITY_PROBES_EXIT=0`).
   - **Policy Links & `/api/brand`**: [`docs/verify_policy_links_848ac330.log`](docs/verify_policy_links_848ac330.log) (`36/36` routes HTTP `200 OK`, `14/14` policy URLs trong `/sitemap.xml`, `Pine Universal Mall`, `Failures: 0`).
   - **Affiliate Direct `curl.exe` Probes**: [`docs/live_api_audit_affiliate_direct_848ac330.log`](docs/live_api_audit_affiliate_direct_848ac330.log) (mọi phản hồi mang `X-Build-Id=848ac330`):
     - `GET /api/seller/portal-config` → **`HTTP 200`** (`platform_wallet_enabled: false`, `affiliate_direct_settlement_enabled: true`)
     - `GET /api/sync-lite` → **`HTTP 200`** (`features.platform_wallet_enabled: false`)
     - `GET /api/seller/affiliate/settlements` → **`HTTP 401`** (chặn ẩn danh)
     - `POST /api/seller/affiliate/settlements/fake/confirm` → **`HTTP 401`** (chặn ẩn danh)

---

## 4. Kiểm Chứng Trình Duyệt & Các Điểm Công Khai Minh Bạch (Rule 14.5 & Rule 17)

1. **Sai lệch độ dài SHA 7 vs 8 ký tự trong `scripts/verify-pages-release.mjs`**:
   - [`docs/verify_pages_release_848ac330.log`](docs/verify_pages_release_848ac330.log) kết thúc với `PRODUCTION_VERIFY_EXIT=1` **chỉ vì dòng 36 của `scripts/verify-pages-release.mjs` cắt cứng `expectedBuild.slice(0, 7)` (`848ac33`)**, trong khi `git rev-parse --short HEAD` và header `X-Build-Id` thực tế từ server là **8 ký tự (`848ac330`)**. Toàn bộ các kiểm tra HTTP thành phần đều đạt trên `848ac330`: `/` (`200`, `en`), `/vi/` (`200`, `vi`), `/en/` (`200`, `en`), Admin `/` (`302`), `/api/health` 5 mẫu × 2 miền (`200`, `d1_ok=true`, Shop `0–7 ms`, Admin `0–6 ms`), Queue Worker (`200`). Không sửa script trong pha đóng băng phát hành của `848ac330`.
2. **Visual QA (Headless Chrome CDP dự phòng theo `GEMINI.md §1`) & Kiểm toán Pixel (`10/10` `.webp`)**:
   - Do phiên swarm không gắn kết nối MCP `chrome-devtools`, kiểm chứng trực quan thực hiện qua Headless Chrome CDP + kiểm toán pixel độc lập trên **10 ảnh `.webp`** (`17,818 B` – `84,640 B`, tất cả `<= 350 KiB`) tại [`docs/visual_evidence/intershop_direct_13_12/`](docs/visual_evidence/intershop_direct_13_12/) và [`docs/visual_evidence/intershop_direct_13_12/visual_qa_848ac330.log`](docs/visual_evidence/intershop_direct_13_12/visual_qa_848ac330.log):
     - `10/10` lượt quét (`1366×768` & `390×844` trên `/`, `/vi/`, `/en/`, `/seller`, `https://admin-universal-mall.pages.dev/`): `overflowPx=0`, `brokenImgs=0` (đã cuộn kiểm tra cả ảnh `loading="lazy"` ở cuối trang mobile), `consoleErr=0`, `runtimeExc=0`, `net4xx5xx=0`, `STRAY_QA_CHROME=0`.
     - **Ghi nhận hiện trạng & phạm vi giới hạn**:
       - Route `/` bị Geo-IP tự động từ IP Việt Nam chuyển hướng sang `/vi/` (`lang=vi`) là hành vi dự kiến; `/en/` chuẩn hóa về `/` (`lang=en`).
       - Trên khung nhìn Mobile `390×844` (`storefront_*_390x844.webp`), nút Chat cố định góc dưới phải có sẵn từ trước chạm nhẹ lên nhãn `"Xem Tất Cả >"` / `"See All >"` của dải Flash Sale ở vị trí cuộn `y=0`, kèm vài nhãn ngắn bị cắt dấu `...` trên thẻ nhỏ.
       - Ảnh chụp `/seller` và `admin-universal-mall.pages.dev` là màn hình cổng đăng nhập khi chưa xác thực; toàn bộ luồng nghiệp vụ đã đăng nhập trên Tab Affiliate Seller (`#/affiliate`) và Admin (`#/intershop-affiliate`) được kiểm chứng đầy đủ qua **Suite `#81`** (`8/8` ca trên `schema/d1_prod_schema.sql` + `0092`) và rà soát mã nguồn.
