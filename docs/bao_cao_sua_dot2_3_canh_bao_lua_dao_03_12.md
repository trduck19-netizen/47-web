# Báo Cáo Triển Khai & Kiểm Chứng Sửa Lỗi Đợt 2–3 Hệ Thống Cảnh Báo Lừa Đảo (`03/12/2026`)

## 1. Thông Tin Phát Hành & Môi Trường Live
- **Web Khách hàng**: https://universal-mall-shop.pages.dev (`X-Build-Id: fef4aaa`, `X-Build-Time: 2026-12-03T15:50:17.561Z`)
- **Web Quản trị**: https://admin-universal-mall.pages.dev (`X-Build-Id: fef4aaa`, `X-Build-Time: 2026-12-03T15:50:17.561Z`)
- **Cloudflare Queue Consumer & Cron Worker**: https://scam-risk-queue-consumer.synqpe.workers.dev/health (`Version ID: c8d3434c-0ed6-4b6a-a869-07bc90e2505c`)
- **Database D1**: `47webdanganh` (Migration mới nhất đã áp dụng: `0071_scam_risk_dot2_appeals_and_sync`, `shop_risk_appeals` + `shop_risk_assessments.last_seller_refresh_at`)
- **Đồng bộ Secret Fingerprints** (tuyệt đối không lưu/in giá trị bí mật):
  - `PEPPER_SALT` (`pepper_fingerprint`): **`598598ed`** — Khớp 100% giữa `scam-risk-queue-consumer.synqpe.workers.dev/health`, `universal-mall-shop.pages.dev`, và `admin-universal-mall.pages.dev`.
  - `PASSWORD_PEPPER` (`auth_pepper_fingerprint`): **`2d1de0d4`** — Khớp 100% giữa `universal-mall-shop.pages.dev` và `admin-universal-mall.pages.dev`.

---

## 2. Chi Tiết Thay Đổi Theo Từng Nhóm (`§1–§8`)

1. **`§1` Chuẩn hóa giao diện & thông điệp v1.4**:
   - Gỡ bỏ hoàn toàn banner xanh và badge `SAFE 0/99` trên toàn bộ giao diện khách (`ShopRiskBanner.tsx`, `PublicStoreView.tsx`, `ProductCheckoutModal.tsx`, `ProductDetailModal.tsx`, `CartDrawerModal.tsx`), đồng thời xóa bỏ khóa `safeBannerDesc` và `tierSafeBadge` khỏi `vi.json` / `en.json`.
   - Chuẩn hóa nhãn checkbox `HIGH` sang đúng mẫu `"Tôi đã hiểu rủi ro"` (VI) / `"I have read this HIGH risk warning and acknowledge the risk before proceeding"` (EN), bảo toàn đầy đủ quyền khiếu nại và hoàn tiền của người mua.

2. **`§2` Cổng Trang Chủ, Tìm Kiếm, Yêu Thích & Mua Nhanh**:
   - `ProductDetailModal.tsx` tải `/api/marketplace/shop-risk` theo `seller_id`, khóa fail-safe trong lúc `isRiskChecking`, hiển thị `<ShopRiskBanner />` phía trên nút CTA, khóa Buy Now & Add-to-Cart khi `BLOCKED`, và khóa Buy Now khi `HIGH` chưa tick checkbox.
   - `UniversalMallView.tsx` (`handleAddProductToCart`) truyền đúng `seller_id` thật (loại bỏ fallback cứng `'admin_store'`); `functions/services/search_service.ts` trả đầy đủ `seller_id` cho kết quả `store_products`.

3. **`§3` Cô Lập Gian Hàng `BLOCKED` Trong Giỏ Hàng Đa Shop (`CartDrawerModal.tsx`)**:
   - Gian hàng `BLOCKED` bị vô hiệu hóa riêng từng thẻ (hiển thị banner đỏ `"Đã khóa — Không thanh toán"`, huy hiệu `BLOCKED · 100`, vô hiệu hóa nút tăng/giảm số lượng, nút `"Xóa món shop bị khóa"`), và không tính vào `eligibleTotalCore` / `eligibleItemCount`.
   - Các gian hàng `SAFE`/`HIGH` khác trong cùng giỏ hàng vẫn thanh toán bình thường; checkbox xác nhận `HIGH` hiển thị riêng cho đúng các shop `HIGH` đủ điều kiện.

4. **`§4` Đồng Bộ `PEPPER_SALT` & Queue Tự Tính Điểm Tất Định (`RECOMPUTE_AFTER_CSV`)**:
   - Đã giải quyết triệt để nguyên nhân gốc rễ tụt điểm `80 -> 0 -> 80` (Worker từng giữ `PEPPER_SALT` khác với Pages và `RECOMPUTE_AFTER_CSV` gọi lại `backfill`).
   - Worker & Pages cùng chạy `PEPPER_SALT` fingerprint `598598ed`; `importScamCsvBatch` gửi `affectedHashes` vào Queue `RECOMPUTE_AFTER_CSV` để Consumer truy vấn trực tiếp `shop_identifier_links` theo `id_hash IN (...)` và chấm lại đúng các shop bị ảnh hưởng mà không tái băm hay `unlink` link cũ.
   - Kết quả đo trực tiếp trên production sau `import-csv` (`1,412 ms`): Queue tự tính lại đồng bộ xong cả 3 shop (`HIGH 80`, `CAUTION 60`, `BLOCKED 100`) trong **`15,782 ms`** **không cần bấm Backfill**, với `12/12` `shop_identifier_links` giữ nguyên `is_active = 1` và `unlinked_at = NULL` (`0` chập chờn link).

5. **`§5` `HIGH`-Only `order_risk_acknowledgements`, Điểm `BLOCKED = 100`, KPI & Liên Kết Email**:
   - `buildOrderRiskAckStatements` chỉ ghi `order_risk_acknowledgements` cho đơn thuộc shop `HIGH`; các shop `CAUTION` ghi log `CAUTION_BANNER_SHOWN` vào `risk_decision_logs` (đã xác minh live: đơn gộp 3 shop `CAUTION + HIGH + SAFE` sinh đúng 1 dòng `order_risk_acknowledgements` cho `HIGH` và 1 log `CAUTION_BANNER_SHOWN` cho `CAUTION`).
   - `assessShopRisk`, `getPublicShopRiskSummaries`, `ShopRiskBanner.tsx`, và `ScamRiskModule.tsx` thống nhất điểm `BLOCKED = 100` (`BLOCKED · 100`).
   - `config.ts` và `backfill` dùng `INNER JOIN` cho `tier_breakdown` để tổng `SAFE + CAUTION + HIGH + BLOCKED` bằng đúng `assessed_shops`, đồng thời trả `unassessed_shops` lên Admin KPI.
   - Bổ sung liên kết `EMAIL` chủ gian hàng vào `shop_identifier_links` ngay khi đăng ký, làm mới, hoặc backfill; hiển thị hộp giải thích công thức `20/40/+20` và phạm vi loại định danh CSV trên `ScamRiskModule.tsx`.

6. **`§6` Bốn Mảnh Đợt 2 Còn Thiếu & Giới Hạn Ngoài Phạm Vi Theo Kế Hoạch Đã Duyệt**:
   - **Đã triển khai & kiểm chứng**:
     1. *AI Lớp 1 quét SĐT/STK văn bản*: `extractPaymentIdentifiersFromText` + `checkProductTextAgainstScamReports` (`gemini_ai_service.ts`) gắn vào `POST`/`PUT /api/seller/products`; kiểm chứng live từ chối sản phẩm chứa STK trùng danh sách lừa đảo với lý do `SCAM_IDENTIFIER_MATCH_BANK_ACCOUNT` (`status: REJECTED`).
     2. *Seller Self-Refresh (`1/24h` + `HTTP 429`)*: `POST /api/seller/scam-risk/refresh` trả `200 OK` lần đầu và `429 SELLER_REFRESH_RATE_LIMITED` lần thứ 2 trong 24 giờ.
     3. *Luồng Khiếu nại `APPEALED` + SLA 3 ngày làm việc + Admin xử lý*: `POST /api/seller/scam-risk/appeal` (`201 Created`, tính `sla_deadline_at` qua 3 ngày làm việc bỏ cuối tuần), hiển thị trong bộ lọc `APPEALED` ở `ScamRiskModule.tsx`, hỗ trợ `Approve Appeal` (`APPROVED_CLEARED`) và `Reject Appeal` (`REJECTED_UPHELD`).
     4. *Vòng đời đồng bộ `EXPIRED`*: `full_snapshot_sync: true` trên `importScamCsvBatch` đánh dấu `'EXPIRED'` các bản ghi vắng mặt theo từng `source` (kiểm chứng live `expired_count = 2`); `assessShopRisk` chỉ chấm các bản ghi `status != 'EXPIRED'`.
   - **Ngoài phạm vi theo v1.4 gating (chưa mở)**:
     - **OCR trích SĐT/STK từ hình ảnh sản phẩm** (được loại trừ có chủ đích trong kế hoạch đã duyệt).
     - **Kết nối feed chính thức tự động NCSC / VNeID** (vẫn chờ xác thực/cấu hình nguồn đối tác; hiện chỉ nhận qua Import CSV Admin allowlist `NCSC`/`VNEID`).

7. **`§7` Dọn Sạch Dữ Liệu Thử Theo Rule 7**:
   - Đã xóa sạch toàn bộ dữ liệu thử tạm `__TEST_VERIFY__` / `test_verify_*` cùng toàn bộ `10` bản ghi `sir_*` TEST cũ, gian hàng thử `sel_1796307373554_hvhe9` (`dot2-test-9917`), và 3 tài khoản test `dot2check9917` (`usr_1796307345440_eb34`), `dot2buyer9917` (`usr_1796307571035_z0ku`), `dot1fix4240b` (`usr_1796291171548_0rn8`) mà **không xóa `risk_decision_logs` theo `event_type`**.
   - Backfill lại 14 gian hàng thật (`processed: 14`): **`14/14 SAFE 0/99`**, `unassessed_shops = 0`, `open_queue_count = 0`, `reports_count = 0`, `appeals = 0`, `order_risk_acknowledgements = 0`, `orphan_sra = 0`, `orphan_sil = 0`, `test_keys = 0`.

8. **`§8` Kiểm Tra Đồng Bộ `PASSWORD_PEPPER` & Đăng Nhập `buyer02`**:
   - Xác nhận cả `universal-mall-shop.pages.dev` và `admin-universal-mall.pages.dev` dùng chung `auth_pepper_fingerprint: 2d1de0d4`.
   - Đã reset mật khẩu `usr_1796196809255_qoh2` (`buyer02` / `momo-test-1202-b02`) 1 lần qua `POST /api/admin/members/usr_1796196809255_qoh2/reset-password` (`200 OK`, `auth_pepper_fingerprint: "2d1de0d4"`), sau đó kiểm chứng `POST /api/auth/login` thành công `200 OK` cho cả `momo-test-1202-b02` lẫn `momo-test-20261202-buyer02@example.com` (không ghi mật khẩu vào tài liệu/git).

---

## 3. Bằng Chứng Log & Ảnh Chụp Thực Tế (`1366x768`)

| Hạng mục kiểm chứng | Kết quả thực tế | Tệp bằng chứng |
|---|---|---|
| Full Regression Test (`npm test`) | **Exit 0 — 20/20 suites PASS** | [`docs/test_all_scam_risk_fixes_03_12.log`](docs/test_all_scam_risk_fixes_03_12.log) |
| Scam Risk Đợt 1 (`test:scam-risk`) | **Exit 0 — 7/7 checks PASS** | [`docs/test_scam_risk_dot1_fixes.log`](docs/test_scam_risk_dot1_fixes.log) |
| Scam Risk Đợt 2–3 & Queues | **Exit 0 — PASS** | [`docs/test_scam_risk_dot2_3_fixes.log`](docs/test_scam_risk_dot2_3_fixes.log) |
| i18n Hardcode Guard (`npm run check:i18n`) | **Exit 0 — 50/50 files PASS (0 vi phạm)** | [`docs/check_i18n_fixes.log`](docs/check_i18n_fixes.log) |
| Rule 10 Secrets Scan (`npm run check:rule10`) | **Exit 0 — `TOTAL_VIOLATIONS=0`** | [`docs/check_rule10_fixes.log`](docs/check_rule10_fixes.log) |
| Lean Budget Guard (`npm run check:lean`) | **Exit 0 — 9/9 PASS (`0` cảnh báo)** | [`docs/check_lean_fixes.log`](docs/check_lean_fixes.log) |
| Homepage TypeScript (`tsc -p tsconfig.homepage.json`) | **Exit 0 (`0` lỗi)** | [`docs/tsc_homepage_fixes.log`](docs/tsc_homepage_fixes.log) |
| Full TypeScript Scan (`tsc --noEmit`) | **0 lỗi** trong các file scam-risk mới/sửa (`findstr` = 0 hit) | [`docs/tsc_check_fixes.log`](docs/tsc_check_fixes.log) |
| Clean Build (`--require-clean`) | **Exit 0** (`AdminApp 571.41 KB`, `_worker.js 7.88 MB`) | [`docs/build_scam_risk_fixes_03_12.log`](docs/build_scam_risk_fixes_03_12.log) |
| Deploy Worker + Pages | **Exit 0** (`scam-risk-queue-consumer` + 2 Pages) | [`docs/deploy_all_scam_risk_fixes_03_12.log`](docs/deploy_all_scam_risk_fixes_03_12.log) |
| Visual Check Log (`1366x768`, 8 WebP) | **5/5 UI checks PASS (`27.14–53.69 KB`/ảnh)** | [`docs/antigravity_visual_check.log`](docs/antigravity_visual_check.log) |

**Thư mục ảnh bằng chứng Rule 17 (`.webp <= 350 KB`)**:
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/01_safe_product_modal_zero_banner.webp` (`27.14 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/02_high_product_modal_warning.webp` (`30.48 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/03_cart_drawer_blocked_plus_safe.webp` (`45.49 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/04_seller_center_refresh_appeal_sla.webp` (`41.78 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/05_admin_queue_appealed_sla_actions.webp` (`48.47 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/06_admin_kpi_breakdown.webp` (`49.68 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/07_admin_assessments_blocked_100.webp` (`53.69 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/08_admin_config_formula_20_40_20.webp` (`49.68 KB`)
