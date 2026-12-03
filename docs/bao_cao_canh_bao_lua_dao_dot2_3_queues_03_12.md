# Báo Cáo Phát Hành Đợt 2–3 — Banner Cảnh Báo Rủi Ro Mua Hàng & Cloudflare Queues (`03/12/2026`)

## 1. Thông Tin Triển Khai
- **Commit code**: `b1fcd93` (`feat: implement buyer checkout scam-risk banners and Cloudflare Queues async sync`)
- **Cloudflare Queue**: `scam-risk-sync-queue` (Queue ID: `6d62ec06e05a409f9dd21562092dbb0d`)
- **Cloudflare Queue Consumer + Cron Worker**: `https://scam-risk-queue-consumer.synqpe.workers.dev` (Cron: `0 */6 * * *`, Version ID: `55f248e5-13c5-49ab-85c7-68ec157e6a59`, `/health` xác nhận `pepper_configured: true`, `queue_producer_bound: true`)
- **Web Khách**: `https://universal-mall-shop.pages.dev` (`X-Build-Id: b1fcd93`, `SCAM_SYNC_QUEUE -> scam-risk-sync-queue`)
- **Web Quản Trị**: `https://admin-universal-mall.pages.dev` (`X-Build-Id: b1fcd93`, `SCAM_SYNC_QUEUE -> scam-risk-sync-queue`)

## 2. Hạng Mục Đã Triển Khai
1. **Làm sạch & Cung cấp Dữ liệu Rủi Ro Người Mua (Zero PII)**:
   - API mới [`GET /api/marketplace/shop-risk`](functions/api/marketplace/shop-risk.ts) (`Cache-Control: no-store`) và trường `store.risk_summary` trong [`GET /api/stores/:slug`](functions/api/stores/[slug]/index.ts) dùng chung helper `getPublicShopRiskSummaries()` ([`scam_risk_service.ts`](functions/services/scam_risk_service.ts)): chỉ trả `risk_tier`, `risk_score`, `hard_blocked`, `requires_acknowledgement`, `caution_advisory`, `signal_count`, `signal_types`, `has_official_flag`, `has_internal_ban_link`; tuyệt đối không trả STK/SĐT thô, `masked_value`, `id_hash` hay `evidence_url`.
2. **Banner Mua Hàng & Khóa Rủi Ro Đợt 2–3**:
   - Thành phần dùng chung song ngữ [`ShopRiskBanner.tsx`](src/components/ShopRiskBanner.tsx) gắn trên cả 3 điểm chạm mua hàng: [`PublicStoreView.tsx`](src/components/seller/PublicStoreView.tsx) (header gian hàng + modal chi tiết sản phẩm), [`ProductCheckoutModal.tsx`](src/components/ProductCheckoutModal.tsx) (Ví Core / VietQR / MoMo Direct), và [`CartDrawerModal.tsx`](src/components/cart/CartDrawerModal.tsx) (theo từng thẻ gian hàng trong giỏ).
   - Chặn backend đồng bộ trên cả [`POST /api/seller-orders/multi`](functions/api/seller-orders/multi.ts) lẫn [`POST /api/seller-orders`](functions/api/seller-orders/index.ts): `BLOCKED` trả `HTTP 403 SCAM_RISK_BLOCKED`, `HIGH` thiếu xác nhận trả `HTTP 400 RISK_ACKNOWLEDGEMENT_REQUIRED`, `HIGH`/`CAUTION` hợp lệ chèn nguyên tử bản ghi `order_risk_acknowledgements` (kèm `ip_hash` SHA-256).
3. **Cloudflare Queues Producer, Consumer & Cron**:
   - Pages Producer binding [`wrangler.toml`](wrangler.toml) (`SCAM_SYNC_QUEUE`), Worker Consumer + Cron [`wrangler.queue.toml`](wrangler.queue.toml) + [`workers/scam-sync-worker.ts`](workers/scam-sync-worker.ts).
   - Đẩy Queue bất đồng bộ từ `import-csv.ts`, `sync-queue.ts`, `seller/index.ts`, `seller/sepay/index.ts`, `suspend.ts`, `unsuspend.ts`, và hiển thị trạng thái Queue/Cron kèm nút **Đẩy Queue Chấm Lại Toàn Sàn** trong [`ScamRiskModule.tsx`](src/admin/modules/ScamRiskModule.tsx).

## 3. Kết Quả Kiểm Thử & Kiểm Chứng Thực Tế
- **Kiểm thử tự động**:
  - `npm run test:scam-risk`: **7/7 PASS**
  - `npm run test:scam-risk-queues`: **PASS** (`PublicShopRiskSummary` zero PII, Checkout gate 403/400/200, `order_risk_acknowledgements` + IP SHA-256, Queue consumer + Cron `IDLE` guard, VI/EN symmetry)
  - `npm run check:i18n`: **PASS** (`50/50` files UI cốt lõi, 0 chuỗi tiếng Việt ghi cứng)
  - `npm run check:rule10`: **PASS** (`TOTAL_VIOLATIONS=0`)
  - Typecheck các file thêm/sửa: `Modified-file TS errors: 0`
  - `npm run build -- --require-clean`: **PASS** (`dist/_worker.js` `7.84 MB`, Lean Guard Pre 5/5 & Post 4/4 PASS)
  - Giai đoạn kiểm thử trước khi commit (đã chạy trên cùng mã code cuối): `test:e2e-wrangler-messages` (**14/14 PASS**), cùng 12 bộ `test:icons`..`test:ai-dot2`; ghi nhận 2 lỗi có sẵn từ trước khi sửa trong repo là `test:intershop` (#10 mock-SQL thiếu cột `reject_reason` của Đợt 2 AI Mod) và `test:e2e-wrangler-trust` (`verify-and-apply-d1-migrations.mjs` trên DB local chưa đủ bảng).
- **Kiểm chứng Production Live & Rule 7**:
  - Live `POST /api/seller-orders/multi`: `BLOCKED` -> `403 SCAM_RISK_BLOCKED`, `HIGH` chưa tick -> `400 RISK_ACKNOWLEDGEMENT_REQUIRED`, `HIGH` đã tick -> `200 OK` và D1 `order_risk_acknowledgements` ghi `ora_1796305340696_8ihupy` (`risk_tier = 'HIGH'`, `risk_score = 80`, `ip_hash_len = 64`).
  - Live Cloudflare Queue: `POST /api/seller` đẩy `REASSESS_SELLER` qua `SCAM_SYNC_QUEUE`, Worker `scam-risk-queue-consumer` nhận và xử lý thành công sau ~6 giây (`shop_risk_assessments.computed_by = 'CF_QUEUE_SELLER_REGISTER'`).
  - Chromium `1366x768`: Xác minh hiển thị VI/EN trên `ProductCheckoutModal` (`/`, `/en/`) và `PublicStoreView` (`/gian-hang/<slug>`, `/en/gian-hang/<slug>`) cho `CAUTION` (`60/99`), `HIGH` (`80/99` + khóa/mở nút theo checkbox), `BLOCKED` (`99/99` + khóa cả Thêm Giỏ & Mua), `0px` tràn ngang (`1356px <= 1366px`).
  - Rule 7 Cleanup: Đã xóa 100% dữ liệu thử `test_verify_*` (`rem_members=0`, `rem_sellers=0`, `rem_prods=0`, `rem_orders=0`, `rem_parent_orders=0`, `rem_ora=0`, `rem_sra=0`, `rem_sil=0`, `rem_rdl=0`), bảo toàn nguyên vẹn 14 gian hàng hiện có.
