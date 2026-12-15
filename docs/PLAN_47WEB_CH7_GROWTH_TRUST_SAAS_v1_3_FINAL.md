# KẾ HOẠCH CHẶNG 7 (v1.3 Final Gold Master — Khép Đủ 3 Vòng Phúc Thẩm Tầng Checkout & Sponsored `313312db`): Tăng Trưởng Tự Nhiên, Lá Chắn Tín Nhiệm, Săn Hàng, Mở Rộng `digital_bundle_service` & `Seller Pro SaaS` Cho 47-Web

**QUY TẮC BẮT BUỘC & PHÂN NHÓM THỨ TỰ TRIỂN KHAI RẠCH RÒI DÀNH CHO ANTI:**

1. **Tên tệp chuẩn trong repo:** Lưu nguyên văn tệp này tại **`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`** (khớp chính xác 100% với đường dẫn tham chiếu trong toàn bộ `Mẫu 10A → Mẫu 10E`).
2. **Phân tách cứng 2 Pha theo đúng trạng thái thật của repo (`HEAD 313312db`):**
   - **PHA A — CHẠY ĐỘC LẬP ĐƯỢC NGAY TRÊN `HEAD 313312db` (`0` phụ thuộc Chặng 0–5):**
     - **Đợt 7.2 (`Mẫu 10A`):** Khóa trực tiếp `if (storeAuth.authType === 'STORE_API_KEY')` trả `403 INTERACTIVE_SESSION_REQUIRED` (an toàn ngay cả khi chạy Pha A trước Chặng 1.3) + khóa rủi ro `fraud_banned` / `BLOCKED` cho `PUT /api/seller/(momo|crypto|alipay)` đồng bộ với `sepay/index.ts#L211–242`, thêm `'CRYPTO_WALLET'` vào cả `ScamIdType` (`L14`) lẫn `ALLOWED_SCAM_ID_TYPES` (`L17`), và mở Huy hiệu SVG Edge `GET /stores/:slug/trust-badge.svg` (`sellers.name`, `s-maxage=60`, miễn trừ trong `public/sw.js#L95`).
     - **Đợt 7.3 (`Mẫu 10B`):** Bảng Săn Hàng Số Theo Yêu Cầu (`/api/bounties/*`) chạy thuần Web + D1 ngay hôm nay (không đụng `functions/api/seller/deal-hunter/offers.ts`), nối trực tiếp `bounty_quote_token` + cột `bounty_id` / `bounty_proposal_id` trên `seller_orders` vào **`functions/api/seller-orders/multi.ts`** (luồng thanh toán trực tiếp Non-Custodial thật khi `Platform Wallet OFF`, chỉ cho phép giỏ 1 món `quantity === 1`), `seller_gateway_shared.ts` & `functions/api/seller-orders/multi/[id]/pay-core.ts`, và khai báo tường minh trong `resolveUserAiEndpointPolicy`.
   - **PHA B — BẮT BUỘC CHẠY SAU KHI HOÀN TẤT `docs/MASTER_PLAN_47WEB.md` (Chặng 0 → Chặng 5):**
     - **Đợt 7.1 (`Mẫu 10C` — `Try-Before-You-Pay`):** Chạy sau **Đợt 4.5**, **Đợt 5.1**, **Đợt 5.2** (đặt `PUT /api/seller/products/:id/trial-preview` phía trước nhánh `:id` trong `seller_portal_routes.ts`, chỉ kiểm trần `15 MB`/tệp preview bằng stream counter, không tham chiếu sớm `r2_used_bytes` của Đợt 7.5).
     - **Đợt 7.4 (`Mẫu 10D` — Mở rộng `digital_bundle_service.ts` đa định dạng & Web Push PWA RFC 8291):** Chạy sau **Đợt 4.5**, **Đợt 5.1**, **Đợt 5.4** (tôn trọng `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)`, mở `deliveryMode` tại `digital_bundle_service.ts#L234–240` và mở `GET /api/user/push-subscriptions/vapid-public-key` + nút UI bật/tắt Push).
     - **Đợt 7.5 (`Mẫu 10E` — `Seller Pro SaaS` B2B):** Chạy sau **Đợt 5.1** (thêm `target_seller_id` trên `sponsored_ad_vouchers` kiểm trong **`previewAdVoucher` (`L1710`, `L1910`)** + câu CAS **`L1988–1997`**, phát hành voucher `PRO` với **`discount_pct = 100`** kèm trần `max_discount_core` để `finalCore === 0` đi qua mượt `prepareAtomicDebitParts` (`L909`) khi `Platform Wallet OFF`; nối khóa CAS `r2_used_bytes` cho cả upload bản chính Đợt 5.1 lẫn upload `preview_r2_key` Đợt 7.1; đăng ký Webhook B2B riêng).
3. **Bảo toàn tuyệt đối các quy chuẩn & bất biến thực tế của `47-web`:**
   - **Đăng ký Route đúng vị trí trong `functions/_worker.ts` & các Sub-Router:** Vì `_worker.ts` điều phối thủ công qua `seller_portal_routes.ts` và `seller_gateways_routes.ts` trước `env.ASSETS.fetch(request)`, mọi route mới bắt buộc đặt đúng vị trí ưu tiên trước các nhánh tham số động `:id` / `:sellerId` và trước SPA fallback.
   - **Đường dẫn Migration chuẩn:** Đặt tại **`functions/migrations/0093_*.sql`** (nối tiếp số thứ tự hiện tại trong `functions/migrations/`), tách riêng mọi `CREATE UNIQUE INDEX` sau `CREATE TABLE` / `ALTER TABLE` theo `ISSUE-410` và cập nhật đồng bộ `schema/d1_prod_schema.sql`.
   - **Ngân sách & Bảo mật:** `0` thư viện npm ngoài (`dist/_worker.js < 8.20 MiB / 10.00 MB`); tuân thủ `ISSUE-424` (Auth/RBAC `401/403` trước `402/409/422/503`), **Rule 10** (Fail-Closed khi thiếu Secret) và **Rule 15** (xác nhận Billing Cloudflare trước khi bật dịch vụ đám mây mới).
   - **Bảo toàn UI, 6 Locales & Test:** Giữ nguyên `ALL_SELLER_TABS.length === 17` (`scripts/tests/test_seller_portal_standalone.ts` L156, L189); cập nhật đủ **6 tệp ngôn ngữ** (`vi, en, zh, th, lo, ru`); chạy đủ **cả hai cổng** `npm run check:i18n` VÀ **`npm run check:locale-parity`**; chạy đủ test suite (`npm run test:quiet` hoặc `npm test`) và kiểm chứng giao diện qua **Chrome DevTools MCP** (`1366×768` & `390×844`, `/` & `/en/`).

```mermaid
flowchart TB
    subgraph PhaA["PHA A: Triển khai độc lập ngay trên HEAD 313312db (0 phụ thuộc Chặng 0–5)"]
        D72["Đợt 7.2 (Mẫu 10A): Chặn wcg_sk_* + khóa rủi ro momo/crypto/alipay, ALLOWED_SCAM_ID_TYPES & Badge SVG (sellers.name)"] --> D73["Đợt 7.3 (Mẫu 10B): Bảng Săn Hàng Số (nối seller-orders/multi.ts giỏ 1 món, multi/[id]/pay-core.ts, policy AI)"]
    end
    subgraph PhaB["PHA B: Triển khai nối tiếp sau khi hoàn tất Chặng 0 → Chặng 5"]
        D71["Đợt 7.1 (Mẫu 10C): Dùng thử 1 chạm (seller_portal_routes trước :id, trần 15 MB stream + Worker HMAC + starter v2.0.2)"] --> D74["Đợt 7.4 (Mẫu 10D): Mở rộng digital_bundle_service (L234–240, pick >= 2) & Web Push PWA (+vapid-public-key)"]
        D74 --> D75["Đợt 7.5 (Mẫu 10E): Seller Pro SaaS B2B (previewAdVoucher L1710 discount_pct=100, CAS r2_used_bytes, Webhook B2B)"]
    end
    PhaA --> PhaB
```

## Phần I. Bảng Khóa Sổ Toàn Bộ Điểm Đối Chiếu 3 Vòng Với Mã Nguồn Thật (`313312db`)

| Hạng mục đối chiếu | Thực tế chính xác trong `47-web` (`313312db`) | Thiết kế khóa cứng trong bản `v1.3 Final` |
| :--- | :--- | :--- |
| **Chặn `wcg_sk_*` sớm, `sellers.name`, `ALLOWED_SCAM_ID_TYPES` & `sw.js`** (Đợt 7.2) | `HEAD 313312db` chưa chạy Chặng 1.3 nên `wcg_sk_*` (`FULL`) vẫn lọt `PUT /api/seller/*`; bảng `sellers` dùng cột **`sellers.name`**; `scam_risk_service.ts#L17` kiểm `ALLOWED_SCAM_ID_TYPES`; `public/sw.js#L95` cache SWR `.svg` | Chặn trực tiếp `if (storeAuth.authType === 'STORE_API_KEY')` (`403 INTERACTIVE_SESSION_REQUIRED`) ngay ở `PUT /api/seller/(momo|crypto|alipay)` & `store_api_service.ts`; đọc `sellers.name`; thêm `'CRYPTO_WALLET'` vào cả `ScamIdType` (`L14`) lẫn `ALLOWED_SCAM_ID_TYPES` (`L17`); miễn trừ `/trust-badge.svg` ở `public/sw.js#L95` + CDN `s-maxage=60` |
| **Điểm nối Checkout Non-Custodial thật cho Bounty** (Đợt 7.3) | `functions/api/seller-orders/index.ts#L61–62` gọi **`assertPlatformWalletEnabled`** (chỉ chạy khi bật Ví Core)! Đơn trực tiếp Non-Custodial đi qua **`functions/api/seller-orders/multi.ts`**, và `pay-core` nằm ở `seller-orders/multi/[id]/pay-core.ts` | **Nối `bounty_quote_token` trực tiếp vào `functions/api/seller-orders/multi.ts`** (cho phép khi `items.length === 1 && quantity === 1`, trả `409 BOUNTY_SINGLE_ITEM_ONLY` nếu giỏ nhiều hơn 1 món; hỗ trợ thêm ở `index.ts` khi bật Ví Core); nối hook trạng thái vào `settleDirectGatewayOrders`, `expireMatchedPendingOrders` và `functions/api/seller-orders/multi/[id]/pay-core.ts` |
| **Vị trí route `trial-preview` & Thứ tự cột `r2_used_bytes`** (Đợt 7.1 vs 7.5) | `/api/seller/products/*` phân nhánh trong `seller_portal_routes.ts`; cột `r2_used_bytes` đến Đợt 7.5 mới thêm | Đặt `PUT /api/seller/products/:id/trial-preview` **phía trước** nhánh `:id` trong `seller_portal_routes.ts`; Đợt 7.1 chỉ kiểm trần `15 MB`/tệp preview bằng stream counter + CAS `trial_calls_used`, sang Đợt 7.5 mới thêm & gắn CAS `r2_used_bytes` cho cả release lẫn preview |
| **Ràng buộc `digital_bundle_*` & Public Key VAPID** (Đợt 7.4) | `digital_bundle_campaigns` có `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)` (`L253`); `digital_bundle_service.ts#L234–240` chặn `deliveryMode !== 'INVENTORY'` | Giữ `FIXED_COMBO` có từ **`2` đến `10` món**; mở `digital_bundle_service.ts#L234–240` cho `'INVENTORY' | 'R2_FILE' | 'REMOTE_MCP'`; mở `GET /api/user/push-subscriptions/vapid-public-key` + nút UI bật/tắt Push PWA |
| **Hàm `previewAdVoucher` (`L1710`) & `prepareAtomicDebitParts` (`L909`)** (Đợt 7.5) | Hàm thật trong `sponsored_slots_service.ts` là **`previewAdVoucher`** (`L1710`, gọi tại `L1910`, CAS tại `L1988–1997`), và `prepareAtomicDebitParts` (`L909`) đòi trừ Ví Core nếu `finalCore > 0` | Thêm `target_seller_id` trên `sponsored_ad_vouchers`, truyền `sellerId` kiểm tại **`previewAdVoucher` (`L1710`)** + câu CAS **`L1988–1997`**; cấp voucher `PRO` với **`discount_pct = 100`** (có trần `max_discount_core` khớp gói `1`/`3` ngày, `max_uses = 1`) để `finalCore === 0` chạy mượt khi `Platform Wallet OFF` |

## Phần II. Thiết Kế Kỹ Thuật Chi Tiết Pha A (Triển Khai Ngay Trên `HEAD 313312db`)

### Đợt 7.2 (Pha A — `Mẫu 10A`). Chặn `wcg_sk_*` Đổi Cổng Tiền, Khóa Rủi Ro `momo/crypto/alipay` & Huy Hiệu SVG Edge (`sellers.name`, `s-maxage=60`, Bypass `sw.js`)

#### 1. Khép kín bảo mật & kiểm tra rủi ro trên `momo / crypto / alipay` (An toàn ngay cả khi chạy trước Chặng 1.3)

- **Không viết trùng phần đã chạy live:** Giữ nguyên `syncSellerPaymentIdentifiersAndAssess` tại `functions/api/seller/sepay/index.ts` (`L211–242`, `L326–348`) & `seller/index.ts` (`L602`), cùng `enforceBuyerCheckoutRiskGate` tại `seller-orders/index.ts` (`L159`) & `seller-orders/multi.ts` (`L1090`).
- **2 điểm nâng cấp chính xác:**
  1. Tại `PUT /api/seller/momo`, `PUT /api/seller/crypto` và `PUT /api/seller/alipay` (đồng thời áp dụng luôn tại tầng dùng chung `functions/services/store_api_service.ts#L205–218` để bảo vệ cả `sepay` ngay trên `HEAD 313312db` trước khi chạy Chặng 1.3):
     - Tuân thủ `ISSUE-424` chạy bước xác thực Auth/RBAC (`401/403`) trước.
     - **Kiểm tra trực tiếp `if (storeAuth.authType === 'STORE_API_KEY')`** với mọi yêu cầu ghi/sửa/xoay khóa (`request.method !== 'GET' && request.method !== 'HEAD'`) → từ chối cứng `403 INTERACTIVE_SESSION_REQUIRED` để khóa `wcg_sk_*` (kể cả `scope = 'FULL'`) không thể tự đổi cổng nhận tiền.
     - Kiểm tra nếu `COALESCE(seller.fraud_banned, 0) = 1` hoặc trạng thái đánh giá rủi ro của Seller đang là `BLOCKED` thì từ chối ngay `403 SELLER_PAYOUT_RISK_BLOCKED` và ghi `security_logs`. Tuyệt đối không truyền `partner_code`/`merchant_id`/`app_id` vào `lookupIdentifierRisk`.
  2. Trong `functions/services/scam_risk_service.ts`: bổ sung `'CRYPTO_WALLET'` vào **cả kiểu `ScamIdType` (`L14`) LẪN mảng hằng `ALLOWED_SCAM_ID_TYPES` (`L17`)** và nhánh chuẩn hóa trong `normalizeScamIdentifier` (`L613–656`: chấp nhận địa chỉ ví EVM `^0x[a-fA-F0-9]{40}$` chuẩn hóa chữ thường hoặc Tron `^T[1-9A-HJ-NP-Za-km-z]{33}$`, **không yêu cầu `bankName`**), bọc an toàn sau `if (isPepperSaltConfigured(env))`.

#### 2. Huy hiệu tín nhiệm động `GET /stores/:slug/trust-badge.svg`

- **Đăng ký điều tuyến & Miễn trừ Cache Service Worker:**
  - `STATIC_EXTENSION_RE` trong `functions/services/geo_language_service.ts` (`L31–32`) đã miễn trừ sẵn `.svg`. Đăng ký tường minh `GET /stores/:slug/trust-badge.svg` trong `functions/_worker.ts` trước nhánh `env.ASSETS.fetch(request)` / SPA fallback.
  - Tại `public/sw.js` (`L95`): bổ sung điều kiện loại trừ `!url.pathname.endsWith('/trust-badge.svg')` khỏi nhánh cache *Stale-while-revalidate* của tệp `.svg` để người dùng mở PWA nội bộ luôn thấy trạng thái shop mới nhất.
- **Truy vấn đúng cột thật trong `schema/d1_prod_schema.sql` (`L1941–1968`):**
  - Đọc đúng cột **`sellers.name`** (`SELECT id, name, slug, status, reputation_score, COALESCE(fraud_banned, 0) AS fraud_banned, COALESCE(is_vacation, 0) AS is_vacation, created_at FROM sellers WHERE slug = ? AND deleted_at IS NULL LIMIT 1`), kết hợp đếm số đơn `UPPER(status) IN ('PAID','COMPLETED')` trên `seller_orders` và tỷ lệ giải quyết `seller_disputes`.
- **Khóa chết Stored XSS & Stale CDN `60 giây`:**
  - Escape XML toàn bộ `sellers.name` (`&`, `<`, `>`, `"`, `'`, cắt tối đa 32 ký tự) và gắn cứng `Content-Type: image/svg+xml; charset=utf-8`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: public, max-age=60, s-maxage=60, must-revalidate` + `ETag`. Nhúng hộp sao chép mã HTML/Markdown vào khung Hồ sơ Gian hàng sẵn có (giữ nguyên `ALL_SELLER_TABS.length === 17`, đủ 6 locales).

### Đợt 7.3 (Pha A — `Mẫu 10B`). Bảng "Săn Hàng Số Theo Yêu Cầu" (`/api/bounties/*`, Nối Trực Tiếp `seller-orders/multi.ts` Cho Chế Độ `Platform Wallet OFF`)

#### 1. Kiến trúc API, Phân quyền `resolveUserAiEndpointPolicy` & Điều tuyến `_worker.ts`

- **Đăng ký route & Bảo toàn hệ thống cũ:** Đăng ký tường minh `/api/bounties` và `/api/bounties/*` trong `functions/_worker.ts` trước `env.ASSETS.fetch(request)`. Giữ nguyên không đụng `functions/api/seller/deal-hunter/offers.ts`.
- **Khai báo tường minh trong `resolveUserAiEndpointPolicy` (`functions/services/user_ai_api_service.ts#L160–254`):**
  - Chặn cứng `FORBIDDEN` đối với khóa `wcg_ai_usr_*` trên các nhánh dành riêng cho Seller chào thầu (`POST /api/bounties/:id/proposals`), và khai báo `{ kind: 'SCOPED', scope: 'shopping' }` cho các thao tác Buyer trên `/api/bounties*` để không bao giờ rơi xuống `PUBLIC` (`L253`). Trên Web xác thực qua `verifyMemberAuth` / `verifyStoreApiAccess` (`ISSUE-424` Auth `401/403` trước `409/422`).
- **Bộ lọc độc lập `functions/services/bounty_content_guard.ts`:** Chặn độc lập SĐT (kể cả viết cách/chấm `098.xxx.xxxx`, `+84...`), STK ngân hàng (`8–19` số kèm tên ngân hàng/`stk`/`vietqr`), địa chỉ ví `0x...`, email, URL/domain ngoài và từ khóa kéo khách (`zalo`, `telegram`, `tele`, `discord`, `facebook`, `inbox riêng`) → trả `422 CONTACT_LEAK_PROHIBITED`.

#### 2. Khớp nối `bounty_quote_token` vào Đúng Cổng Đặt Đơn Non-Custodial (`functions/api/seller-orders/multi.ts`)

1. **Mở rộng `seller_orders` liên kết 1-1 với Bounty:** Trong migration `functions/migrations/0093_buyer_bounty_board.sql`, thêm `ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT;` và `ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT;` (kèm index `idx_seller_orders_bounty_id`).
2. **Điểm đặt đơn Non-Custodial thực tế (`functions/api/seller-orders/multi.ts`):**
   - Trong codebase thật, `functions/api/seller-orders/index.ts` (`L61–62`) gọi `assertPlatformWalletEnabled` (chỉ phục vụ Ví Core đang tắt mặc định), còn **100% đơn thanh toán trực tiếp Non-Custodial (`Direct SePay / MoMo / Crypto / Alipay` khi `Platform Wallet OFF`) đi qua `POST /api/seller-orders/multi`** (`functions/api/seller-orders/multi.ts`).
   - Vì vậy, **bắt buộc tích hợp `bounty_quote_token` trực tiếp vào `functions/api/seller-orders/multi.ts`** (và có thể hỗ trợ tương tự tại `seller-orders/index.ts` khi bật Ví Core):
     - Khi request có `bounty_quote_token`, bắt buộc giỏ đặt hàng chỉ có đúng `1` mặt hàng (`items.length === 1`) và `quantity === 1` khớp chính xác `product_id`, `seller_id`, `buyer_member_id` trong chữ ký `HMAC-SHA256` còn hạn `30 phút` (nếu `items.length !== 1 || quantity !== 1` trả `409 BOUNTY_SINGLE_ITEM_ONLY`).
     - Ghi đè đơn giá thanh toán của mặt hàng đó bằng `offered_price_core` từ token và thực hiện CAS nguyên tử `UPDATE buyer_bounty_requests SET status = 'MATCHED', accepted_proposal_id = ?1, matched_order_id = ?2, updated_at = ?3 WHERE id = ?4 AND status = 'OPEN'` cùng lúc ghi dòng `seller_orders` gắn `bounty_id` & `bounty_proposal_id` (nếu CAS `changes === 0` trả `409 BOUNTY_ALREADY_MATCHED`).
3. **Đồng bộ vòng đời tự động 2 chiều:**
   - **Khi đơn thanh toán thành công:** Nối hook vào cả **`settleDirectGatewayOrders`** (`functions/services/seller_gateway_shared.ts`) LẪN **`functions/api/seller-orders/multi/[id]/pay-core.ts`**: khi đơn có `bounty_id IS NOT NULL` chốt `'PAID'`/`'COMPLETED'`, tự chuyển `buyer_bounty_requests.status = 'COMPLETED'` và `buyer_bounty_proposals.status = 'ACCEPTED'`.
   - **Khi đơn hết hạn hoặc hủy chưa thanh toán:** Nối hook vào **`expireMatchedPendingOrders`** (`functions/services/seller_gateway_shared.ts`) và nhánh hủy đơn chờ thanh toán: hoàn trạng thái `UPDATE buyer_bounty_requests SET status = 'OPEN', matched_order_id = NULL, updated_at = ? WHERE id = ? AND matched_order_id = ? AND status = 'MATCHED'` (nếu `expires_at` của Bounty còn hạn, ngược lại sang `'EXPIRED'`).

#### 3. Migration `functions/migrations/0093_buyer_bounty_board.sql` (Tuân thủ `ISSUE-410`)

```sql
CREATE TABLE IF NOT EXISTS buyer_bounty_requests (
  id TEXT PRIMARY KEY,
  buyer_member_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  title TEXT NOT NULL,
  requirements_clean TEXT NOT NULL,
  required_format_hint TEXT,
  budget_max_core INTEGER NOT NULL,
  source_zero_query TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN', -- 'OPEN' | 'MATCHED' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED'
  accepted_proposal_id TEXT,
  matched_order_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_status_cat
  ON buyer_bounty_requests(status, category_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_buyer
  ON buyer_bounty_requests(buyer_member_id, status);

CREATE TABLE IF NOT EXISTS buyer_bounty_proposals (
  id TEXT PRIMARY KEY,
  bounty_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  offered_price_core INTEGER NOT NULL,
  note_clean TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyer_bounty_proposals_seller_unique
  ON buyer_bounty_proposals(bounty_id, seller_id);

ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT;
ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT;

CREATE INDEX IF NOT EXISTS idx_seller_orders_bounty_id
  ON seller_orders(bounty_id);
```

## Phần III. Thiết Kế Kỹ Thuật Chi Tiết Pha B (Triển Khai Sau Khi Hoàn Tất `MASTER_PLAN_47WEB.md` Chặng 0 → Chặng 5)

### Đợt 7.1 (Pha B — `Mẫu 10C`). Cổng "Dùng Thử 1 Chạm Trước Khi Mua" (Đặt Đúng Trong `seller_portal_routes.ts`, Không Tham Chiếu Sớm `r2_used_bytes`)

- **Điều kiện tiên quyết bắt buộc:** Đã hoàn tất **Đợt 4.5** (`REMOTE_MCP`), **Đợt 5.1** (`R2_FILE` & `DIGITAL_ASSETS_BUCKET`) và **Đợt 5.2** (`seller_disputes.evidence_json`).
- **Vị trí điều tuyến chính xác:** Đăng ký tường minh `POST /api/trials/products/:productId` và `GET /api/trials/preview/:grantId` trong `functions/_worker.ts` trước `env.ASSETS.fetch(request)`, và đặt nhánh khớp **`PUT /api/seller/products/:id/trial-preview` phía trước nhánh bắt `/api/seller/products/:id`** bên trong `functions/routes/seller_portal_routes.ts`.
- **3 chốt kỹ thuật chuẩn xác:**
  1. **Xác thực kép rõ ràng (`verifyMemberAuth` + `wcg_ai_usr_*`):** Gọi tường minh `verifyMemberAuth` cho phiên Web/JWT (và hỗ trợ khóa `wcg_ai_usr_*` có `scope = 'shopping'` trong `resolveUserAiEndpointPolicy`), tuân thủ `ISSUE-424` (Auth `401/403` trước; bắt buộc `COALESCE(trust_score, 0) >= 60` + xác thực tài khoản cho `REMOTE_MCP_TRIAL`; khóa `UNIQUE(product_id, buyer_member_id)` + `edge_rate_limit_service.ts` + `trial_daily_shop_quota`; từ chối `INVENTORY` và `EXTERNAL_LINK`).
  2. **Upload & Tải `R2_PREVIEW` không phụ thuộc sớm cột của Đợt 7.5:**
     - **Lúc Seller upload tệp mẫu (`PUT /api/seller/products/:id/trial-preview`):** Đếm số byte thực tế qua `TransformStream` khóa trần cứng **`15 MB`/tệp** + tính `computeStreamSha256Hex`, ghi vào prefix cô lập `sellers/${sellerId}/products/${productId}/preview/${safeName}` và lưu `preview_size_bytes` trên `seller_product_digital_configs` (**chưa tham chiếu `sellers.r2_used_bytes`**).
     - **Lúc Buyer tải bản xem trước (`GET /api/trials/preview/:grantId?exp=...&sig=...`):** Xác thực chữ ký Worker-proxied `HMAC-SHA256` hạn `10 phút`, chạy CAS nguyên tử `UPDATE product_trial_grants SET trial_calls_used = trial_calls_used + 1 WHERE id = ? AND trial_calls_used < trial_max_calls AND expires_at > ?`, rồi stream thẳng từ `env.DIGITAL_ASSETS_BUCKET.get(preview_r2_key)` (`Cache-Control: private, no-store`).
  3. **Khép vòng đếm `trial_max_calls` trên `public/templates/seller-mcp-starter.mjs` (`v2.0.1 → v2.0.2`):** Thêm `remaining_calls INTEGER` trên `shop_leases` (và `DEMO_INVENTORY`) cùng hàm helper `verifyAndConsumeLeaseToken(env, token)` khi `mall_provision_item` nhận `is_trial: true, trial_max_calls`.

### Đợt 7.4 (Pha B — `Mẫu 10D`). Nâng Cấp `digital_bundle_service.ts` (Khớp `CHECK >= 2`, Mở `L234–240`) & Web Push PWA (`+vapid-public-key`)

- **Điều kiện tiên quyết bắt buộc:** Đã hoàn tất **Đợt 4.5**, **Đợt 5.1** và **Đợt 5.4** (`agent_action_approvals`).
- **1. Nâng cấp trực tiếp `functions/services/digital_bundle_service.ts` khớp 100% ràng buộc Schema hiện có:**
  - **Tôn trọng `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)`** tại `schema/d1_prod_schema.sql#L253`: Gói Combo cố định (`FIXED_COMBO`, nơi `required_pick_count` bằng đúng tổng số món active trong chiến dịch) bắt buộc có từ **`2` đến `10` sản phẩm**.
  - **Mở khóa `deliveryMode` tại `functions/services/digital_bundle_service.ts` (`L234–240`):** Thay điều kiện chặn `deliveryMode !== 'INVENTORY'` bằng cho phép `deliveryMode IN ('INVENTORY', 'R2_FILE', 'REMOTE_MCP')` đối với các sản phẩm cùng `seller_id` (tiếp tục chặn `'EXTERNAL_LINK'` và gói thuê tự gia hạn `< 24h`).
  - **Giao hàng 2 pha trong `settleDirectGatewayOrders`** cho đơn có `bundle_campaign_id`: Pha 1 khóa CAS mã `INVENTORY` + cấp `digital_file_grants` cho món `R2_FILE` + chốt đơn `PAID` trong `db.batch()`; Pha 2 gọi `mall_provision_item` theo khóa chống lặp riêng từng món `${orderId}:bundle:${childProductId}:provision`. Mở thêm tool `list_digital_bundles` & `create_bundle_direct_order` trên `POST /api/mcp/buyer`.
- **2. Cụm API & UI Bật/Tắt Web Push PWA (`WEB_PWA` RFC 8291, đăng ký tường minh trong `_worker.ts`):**
  - Mở đủ 3 endpoint dưới `/api/user/push-subscriptions*` đăng ký tường minh trong `functions/_worker.ts` (gọi `verifyMemberAuth` trước theo `ISSUE-424`, và thêm `/^\/api\/user\/push-subscriptions(\/|$)/` vào danh sách `FORBIDDEN` của `wcg_ai_usr_*`):
    1. **`GET /api/user/push-subscriptions/vapid-public-key`:** Trả `{ enabled: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY), vapidPublicKey: env.VAPID_PUBLIC_KEY || null }` để Frontend lấy `applicationServerKey` gọi `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
    2. **`POST /api/user/push-subscriptions`:** Lưu/cập nhật endpoint Push (`503 WEB_PUSH_NOT_CONFIGURED` nếu thiếu cặp Secret `VAPID_*` theo **Rule 10**).
    3. **`DELETE /api/user/push-subscriptions`:** Hủy đăng ký Push.
  - Bổ sung công tắc UI **"Thông báo đẩy trình duyệt (PWA)"** trong khung Cài đặt Tài khoản / Thông báo Gian hàng (giữ nguyên `ALL_SELLER_TABS.length === 17`, đủ 6 locales), mã hóa payload nhẹ `< 180 bytes` chuẩn **RFC 8291 (`aes128gcm` Web Crypto ECDH P-256)** và listener `push` + `notificationclick` luôn hiển thị `showNotification(...)` an toàn trong `public/sw.js`.

### Đợt 7.5 (Pha B — `Mẫu 10E`). `Seller Pro SaaS` B2B (Khóa `target_seller_id` Trong `previewAdVoucher` Với `discount_pct = 100`, CAS `r2_used_bytes` & Webhook B2B Riêng)

- **Điều kiện tiên quyết bắt buộc:** Đã hoàn tất **Đợt 5.1** (`R2_FILE`).
- **Vị trí điều tuyến chính xác:** Đăng ký `/api/seller/saas/*` trong `functions/_worker.ts` / `functions/routes/seller_portal_routes.ts` và đăng ký **`POST /api/webhooks/sepay/platform-saas`** trực tiếp trong `functions/_worker.ts` (hoặc đặt đầu `functions/routes/seller_gateways_routes.ts` **trước** nhánh `/api/webhooks/sepay/seller/:sellerId`) trước `env.ASSETS.fetch(request)`.
- **3 chốt kỹ thuật khép sạch vòng phúc thẩm 3:**
  1. **Khóa chủ sở hữu `target_seller_id` trong `previewAdVoucher` (`L1710`) & Đặt `discount_pct = 100` tương thích `prepareAtomicDebitParts` (`L909`) khi `Platform Wallet OFF`:**
     - Thêm `ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL;` (kèm index `idx_sponsored_ad_vouchers_target_seller`).
     - Tại `functions/services/sponsored_slots_service.ts`: truyền thêm `sellerId` vào hàm **`previewAdVoucher`** (`L1710`, được gọi tại `L1910`) để kiểm tra `if (voucher.target_seller_id && voucher.target_seller_id !== sellerId)` → từ chối `403 VOUCHER_NOT_OWNED`, đồng thời thêm điều kiện `AND (target_seller_id IS NULL OR target_seller_id = ?)` vào câu CAS trừ lượt sử dụng tại **`L1988–1997`**.
     - Vì `prepareAtomicDebitParts` (`sponsored_slots_service.ts#L909`) chỉ bỏ qua bước trừ Ví Core khi `amount <= 0` (`finalCore === 0`), phiếu ưu đãi tặng kèm gói `PRO` bắt buộc phát hành với **`discount_pct = 100`** kèm trần `max_discount_core` vừa khít giá gói vị trí quảng cáo cố định `1` hoặc `3` ngày (`max_uses = 1`). Nhờ đó `finalCore === 0`, shop `PRO` đặt chỗ quảng cáo cố định chạy mượt `100%` ngay cả khi `Platform Wallet OFF` (vẫn tuân thủ `min_seller_reputation_score`, `max_slots_per_advertiser = 2` và không can thiệp xếp hạng AI MCP).
  2. **Backfill & Khóa CAS nguyên tử `sellers.r2_used_bytes` cho CẢ Upload Bản Chính (Đợt 5.1) LẪN Upload Preview (Đợt 7.1):**
     - Trong migration Đợt 7.5, sau khi thêm `r2_quota_bytes` và `r2_used_bytes`, chạy câu `UPDATE sellers` backfill tổng dung lượng hiện có từ `seller_product_releases.file_size_bytes` cộng `COALESCE(seller_product_digital_configs.preview_size_bytes, 0)` (nếu Đợt 7.1 đã chạy).
     - Gắn helper CAS nguyên tử `UPDATE sellers SET r2_used_bytes = r2_used_bytes + ?1 WHERE id = ?2 AND r2_used_bytes + ?1 <= r2_quota_bytes` + đếm byte thật qua `TransformStream` + hoàn trả khi lỗi/xóa nháp vào **cả `r2_digital_delivery_service.ts` (Đợt 5.1) lẫn nhánh upload `preview_r2_key` của `product_trial_service.ts` (Đợt 7.1)**.
  3. **Tách hẳn khỏi `billing_service.ts`, Webhook B2B độc lập & Hạ cấp không mất dữ liệu:**
     - `POST /api/webhooks/sepay/platform-saas` xác thực hằng thời gian `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET` (Fail-Closed theo **Rule 10**), chốt CAS `seller_saas_invoices` sang `'PAID'`, nâng `r2_quota_bytes` (`10 GiB`) và cấp `sponsored_ad_vouchers` (`discount_pct = 100`, gắn `target_seller_id`). Khi hết hạn `PRO` quá `72 giờ`, hạ `r2_quota_bytes` về `200 MB` (chỉ chặn upload mới vượt hạn mức, **bảo toàn 100% quyền tải `digital_file_grants` của mọi đơn `PAID` cũ**).

## Phần IV. Bộ Mẫu Prompt Copy-Paste Giao Việc Cho Anti (Bản Chuẩn 100% `v1.3 Final`)

### Mẫu 10A (Pha A — Chạy Độc Lập Được Ngay) — Đợt 7.2: Chặn `wcg_sk_*`, Khóa Rủi Ro `momo/crypto/alipay`, `ALLOWED_SCAM_ID_TYPES` & Huy Hiệu SVG (`sellers.name`, Bypass `sw.js`)

```markdown
Đảm bảo working tree sạch (`DIRTY_FILES=0`). Đọc `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Phần II — Đợt 7.2, Pha A không phụ thuộc Chặng 0–5) và triển khai với `0` thư viện ngoài, `0` lỗi TypeScript mới:

1. Khép kín cổng bảo mật & kiểm tra rủi ro Seller tương đồng `functions/api/seller/sepay/index.ts` (`L211–242`):
   - Tại `PUT /api/seller/momo`, `PUT /api/seller/crypto` và `PUT /api/seller/alipay` (kèm chốt chặn dùng chung ở `functions/services/store_api_service.ts#L205–218` để an toàn ngay cả khi chạy Pha A trước Chặng 1.3), tuân thủ `ISSUE-424` (Auth/RBAC `401/403` trước), **kiểm tra trực tiếp `if (storeAuth.authType === 'STORE_API_KEY')` trả `403 INTERACTIVE_SESSION_REQUIRED`** cho mọi `method !== 'GET' && method !== 'HEAD'`, và từ chối `403 SELLER_PAYOUT_RISK_BLOCKED` + ghi `security_logs` nếu `COALESCE(seller.fraud_banned, 0) = 1` hoặc trạng thái rủi ro của shop là `BLOCKED`.
   - Không truyền `partner_code`/`merchant_id`/`app_id` vào `lookupIdentifierRisk`; trong `functions/services/scam_risk_service.ts`, thêm `'CRYPTO_WALLET'` vào **cả kiểu `ScamIdType` (`L14`) LẪN mảng `ALLOWED_SCAM_ID_TYPES` (`L17`)** và nhánh `normalizeScamIdentifier` (`L613–656`: chuẩn hóa địa chỉ ví EVM `0x...` / Tron không đòi `bankName`, bọc sau `if (isPepperSaltConfigured(env))`).
2. Tạo `functions/routes/trust_badge_routes.ts`, đăng ký tường minh `GET /stores/:slug/trust-badge.svg` trong `functions/_worker.ts` trước `env.ASSETS.fetch(request)`, và loại trừ `!url.pathname.endsWith('/trust-badge.svg')` khỏi rule cache `.svg` tại `public/sw.js` (`L95`):
   - Truy vấn đúng cột thật **`sellers.name`** trong `schema/d1_prod_schema.sql` (`L1941–1945`: `name`, `slug`, `status`, `reputation_score`, `fraud_banned`, `is_vacation`, số đơn `PAID`/`COMPLETED` từ `seller_orders`, tỷ lệ tranh chấp từ `seller_disputes`).
   - Escape XML nghiêm ngặt `sellers.name` và gắn cứng `Content-Type: image/svg+xml; charset=utf-8`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: public, max-age=60, s-maxage=60, must-revalidate` + `ETag`. Nhúng hộp copy mã HTML/Markdown vào khung Hồ sơ Gian hàng sẵn có (giữ nguyên `ALL_SELLER_TABS.length === 17`, đủ 6 ngôn ngữ `vi, en, zh, th, lo, ru`).
3. Viết test chặn `wcg_sk_*` `FULL` gọi `PUT /api/seller/(momo|crypto|alipay)`, chặn khi `fraud_banned = 1`, kiểm tra `'CRYPTO_WALLET'` qua `ALLOWED_SCAM_ID_TYPES`, chống XSS `<script onload=...>` trên SVG và header `s-maxage=60` trên `createProdSchemaD1Harness()`. Chạy `npm run check:i18n`, `npm run check:locale-parity`, chạy đủ toàn bộ test suite (`npm run test:quiet` hoặc `npm test`), kiểm chứng Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`) và báo cáo 6 mục.
```

### Mẫu 10B (Pha A — Chạy Độc Lập Được Ngay) — Đợt 7.3: Bảng Săn Hàng Số (`/api/bounties/*`, Nối Đủ `seller-orders/multi.ts`, `seller_gateway_shared.ts` & Policy AI)

```markdown
Đảm bảo working tree sạch (`DIRTY_FILES=0`). Đọc `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Phần II — Đợt 7.3, Pha A thuần Web không phụ thuộc Chặng 0–5) và triển khai:

1. Tạo migration tại `functions/migrations/0093_buyer_bounty_board.sql` (hoặc số thứ tự kế tiếp trong `functions/migrations/`) cho `buyer_bounty_requests`, `buyer_bounty_proposals` và thêm 2 cột `bounty_id`, `bounty_proposal_id` trên `seller_orders` (tách riêng `CREATE UNIQUE INDEX` theo `ISSUE-410`, cập nhật đồng bộ `schema/d1_prod_schema.sql`). Giữ nguyên không sửa `functions/api/seller/deal-hunter/offers.ts`.
2. Tạo `functions/services/bounty_content_guard.ts`, `functions/services/buyer_bounty_service.ts`, đăng ký tường minh `/api/bounties` & `/api/bounties/*` trong `functions/_worker.ts` trước `env.ASSETS.fetch(request)`, và khai báo tường minh `/api/bounties*` trong `resolveUserAiEndpointPolicy` (`functions/services/user_ai_api_service.ts#L160–254`: gán `SCOPED('shopping')` cho thao tác Buyer và `FORBIDDEN` trên route Seller chào thầu để không rơi xuống `PUBLIC` `L253`):
   - Tuân thủ `ISSUE-424` (Auth `401/403` trước `409/422`); `bounty_content_guard.ts` chặn độc lập SĐT (kể cả viết cách/chấm), STK ngân hàng, địa chỉ ví, email, URL/domain ngoài và Zalo/Telegram/Facebook (`422 CONTACT_LEAK_PROHIBITED`); lời chào Seller bắt buộc trỏ tới `product_id` thật đang `APPROVED`, `is_paused = 0`, `deleted_at IS NULL` của chính `seller_id` đó (chặn `EXTERNAL_LINK` nếu cột đã có).
   - Khi Buyer chọn lời chào: cấp `bounty_quote_token` ký `HMAC-SHA256` hạn `30 phút` nhưng **giữ `buyer_bounty_requests.status = 'OPEN'`**. Nối nhận `bounty_quote_token` trực tiếp vào **`functions/api/seller-orders/multi.ts`** (vì `seller-orders/index.ts#L61` khóa `assertPlatformWalletEnabled` khi `Platform Wallet OFF`; yêu cầu `items.length === 1 && quantity === 1`, trả `409 BOUNTY_SINGLE_ITEM_ONLY` nếu giỏ nhiều hơn 1 món; hỗ trợ tương tự ở `seller-orders/index.ts` khi bật Ví Core): khi tạo đơn thành công mới khóa CAS `OPEN -> MATCHED` kèm `bounty_id`, `bounty_proposal_id` trên `seller_orders`; nối hook vào **`settleDirectGatewayOrders`**, **`functions/api/seller-orders/multi/[id]/pay-core.ts`** (đổi sang `'COMPLETED'` khi đơn `PAID`) và **`expireMatchedPendingOrders`** / hủy đơn (hoàn `'MATCHED' -> 'OPEN'` nếu đơn hết hạn/hủy chưa thanh toán).
3. Nối nút "Đăng Yêu Cầu Tìm Hàng" trên màn hình tìm kiếm `0` kết quả của `UniversalMallView.tsx` và khung chào hàng trong 17 tab Seller Portal hiện có (`ALL_SELLER_TABS.length === 17`, đủ 6 ngôn ngữ). Viết test tạo đơn Bounty thành công qua `seller-orders/multi.ts` khi `Platform Wallet OFF`, chặn giỏ `> 1` món, chặn SĐT/STK/URL, chống dùng token chéo tài khoản, hoàn `'MATCHED' -> 'OPEN'` khi `expireMatchedPendingOrders` chạy và chốt `'COMPLETED'` khi `PAID` trên `createProdSchemaD1Harness()`. Chạy `npm run check:i18n`, `npm run check:locale-parity`, chạy đủ test suite (`npm run test:quiet` hoặc `npm test`), kiểm chứng Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`) và báo cáo 6 mục.
```

### Mẫu 10C (Pha B — Chỉ Chạy Sau Khi Hoàn Tất Chặng 0 → Chặng 5) — Đợt 7.1: Cổng Dùng Thử 1 Chạm (`seller_portal_routes.ts` Trước `:id`, Trần `15 MB` Stream & `Starter v2.0.2`)

```markdown
Xác nhận `git status` sạch (`DIRTY_FILES=0`) VÀ các Đợt 4.5 (`REMOTE_MCP`), 5.1 (`R2_FILE`), 5.2 (`seller_disputes.evidence_json`) trong `docs/MASTER_PLAN_47WEB.md` đã hoàn tất. Đọc `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Phần III — Đợt 7.1) và triển khai:

1. Tạo migration mới trong `functions/migrations/` bổ sung `trial_mode`, `trial_duration_seconds`, `trial_max_calls`, `trial_daily_shop_quota`, `preview_r2_key`, `preview_file_name`, `preview_size_bytes` trên `seller_product_digital_configs` và bảng `product_trial_grants` (có cột `trial_calls_used INTEGER NOT NULL DEFAULT 0`, tách riêng `CREATE UNIQUE INDEX` trên `(product_id, buyer_member_id)` theo `ISSUE-410`, cập nhật `schema/d1_prod_schema.sql`).
2. Tạo `functions/services/product_trial_service.ts`, đăng ký tường minh `POST /api/trials/products/:productId` & `GET /api/trials/preview/:grantId` trong `functions/_worker.ts`, và đặt **`PUT /api/seller/products/:id/trial-preview` phía trước nhánh khớp `/api/seller/products/:id` trong `functions/routes/seller_portal_routes.ts`** (cùng tool `request_product_trial` trên `POST /api/mcp/buyer`, khai báo `SCOPED('shopping')` trong `resolveUserAiEndpointPolicy`):
   - Gọi tường minh `verifyMemberAuth` cho phiên Web/JWT (và hỗ trợ `wcg_ai_usr_*`), tuân thủ `ISSUE-424`; bắt buộc `COALESCE(trust_score, 0) >= 60` + xác thực tài khoản cho `REMOTE_MCP_TRIAL`, khóa 1 lần/thành viên/sản phẩm + `edge_rate_limit_service.ts` + `trial_daily_shop_quota`, cấm `INVENTORY`/`EXTERNAL_LINK`.
   - Khi Seller upload `preview_r2_key`: đếm byte thực tế qua `TransformStream` khóa trần cứng **`15 MB`/tệp** + `computeStreamSha256Hex` lưu vào prefix cô lập `sellers/${sellerId}/products/${productId}/preview/${safeName}` (không tham chiếu sớm `sellers.r2_used_bytes` của Đợt 7.5). Khi Buyer gọi `GET /api/trials/preview/:grantId?exp=...&sig=...`: xác thực HMAC hạn `10 phút`, chạy CAS `trial_calls_used < trial_max_calls` rồi stream từ `env.DIGITAL_ASSETS_BUCKET.get(preview_r2_key)` (`Cache-Control: private, no-store`).
   - Với `REMOTE_MCP_TRIAL`: gọi `mall_provision_item` (`order_id = "TRIAL-" + grantId`, `expires_at`, `{ is_trial: true, trial_max_calls }`) và nâng `public/templates/seller-mcp-starter.mjs` lên **`v2.0.2`** bổ sung `remaining_calls` + helper `verifyAndConsumeLeaseToken` (chạy `node --check public/templates/seller-mcp-starter.mjs`).
3. Nhúng cấu hình Dùng thử vào `SellerProductEditorModal.tsx` (`ALL_SELLER_TABS.length === 17`, đủ 6 ngôn ngữ). Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`) và báo cáo 6 mục.
```

### Mẫu 10D (Pha B — Chỉ Chạy Sau Khi Hoàn Tất Chặng 0 → Chặng 5) — Đợt 7.4: Mở Rộng `digital_bundle_service.ts` (`L234–240`, `pick >= 2`) & Web Push PWA (`+vapid-public-key`)

```markdown
Xác nhận `git status` sạch (`DIRTY_FILES=0`) VÀ các Đợt 4.5, 5.1, 5.4 đã hoàn tất. Đọc `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Phần III — Đợt 7.4) và triển khai:

1. Nâng cấp trực tiếp `functions/services/digital_bundle_service.ts` và `settleDirectGatewayOrders` (`seller_gateway_shared.ts`) mà không tạo bảng Combo trùng lặp:
   - Mở điều kiện tại `functions/services/digital_bundle_service.ts` (`L234–240`) cho phép `deliveryMode IN ('INVENTORY', 'R2_FILE', 'REMOTE_MCP')` đối với các sản phẩm cùng `seller_id` (chặn `EXTERNAL_LINK` và gói thuê `< 24h`), đồng thời giữ gói `FIXED_COMBO` có từ **`2` đến `10` món** để khớp nguyên ràng buộc `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)` trên `digital_bundle_campaigns` (`schema/d1_prod_schema.sql#L253`).
   - Giao hàng 2 pha cho đơn có `bundle_campaign_id`: Pha 1 khóa CAS mã `INVENTORY` + cấp `digital_file_grants` cho món `R2_FILE` + chốt đơn `PAID` trong `db.batch()`; Pha 2 gọi `mall_provision_item` theo khóa chống lặp riêng `${orderId}:bundle:${childProductId}:provision`. Mở thêm tool `list_digital_bundles` & `create_bundle_direct_order` trên `POST /api/mcp/buyer`.
2. Tạo migration trong `functions/migrations/` cho `user_push_subscriptions` (`platform = 'WEB_PWA'`, tách riêng `CREATE UNIQUE INDEX` theo `ISSUE-410`), tạo `functions/services/web_push_vapid_service.ts` và đăng ký tường minh trong `functions/_worker.ts` đủ 3 route `GET /api/user/push-subscriptions/vapid-public-key`, `POST /api/user/push-subscriptions`, `DELETE /api/user/push-subscriptions` (`verifyMemberAuth` trước theo `ISSUE-424`, chặn `FORBIDDEN` cho `wcg_ai_usr_*`, Fail-Closed `503 WEB_PUSH_NOT_CONFIGURED` khi thiếu `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` theo Rule 10):
   - Ký JWT `VAPID` (`ES256`) và mã hóa payload JSON nhẹ `< 180 bytes` theo **RFC 8291 (`aes128gcm` Web Crypto ECDH P-256 + HKDF-SHA-256)**; cập nhật `public/sw.js` thêm listener `push` + `notificationclick` luôn hiển thị `self.registration.showNotification(...)` (có nhánh fallback không chờ mạng).
   - Bổ sung công tắc UI bật/tắt "Thông báo đẩy trình duyệt (PWA)" trong Cài đặt Tài khoản / Gian hàng (giữ nguyên `ALL_SELLER_TABS.length === 17`, đủ 6 ngôn ngữ).
3. Viết test giao Bundle đa định dạng (2–10 món, kể cả 1 món `REMOTE_MCP` timeout) và test RFC 8291 Web Push + endpoint `vapid-public-key` trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`) và báo cáo 6 mục.
```

### Mẫu 10E (Pha B — Chỉ Chạy Sau Khi Hoàn Tất Chặng 0 → Chặng 5) — Đợt 7.5: `Seller Pro SaaS` B2B (`previewAdVoucher` `L1710` `discount_pct = 100`, CAS `r2_used_bytes` & Webhook B2B)

```markdown
Xác nhận `git status` sạch (`DIRTY_FILES=0`) VÀ Đợt 5.1 (`R2_FILE`) đã hoàn tất. Đọc `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Phần III — Đợt 7.5) và triển khai mô hình SaaS B2B giữ nguyên `0%` hoa hồng đơn hàng & `Platform Wallet OFF`:

1. Tạo migration trong `functions/migrations/` thêm `saas_plan_tier` (`'FREE'`), `saas_plan_expires_at`, `r2_quota_bytes` (`209715200`), `r2_used_bytes` trên `sellers` (kèm câu `UPDATE` backfill tổng `file_size_bytes` hiện có trên `seller_product_releases` + `preview_size_bytes` nếu có), thêm `ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL;`, và tạo bảng `seller_saas_invoices` (tách riêng `CREATE UNIQUE INDEX` theo `ISSUE-410`, cập nhật `schema/d1_prod_schema.sql`).
2. Tạo `functions/services/seller_saas_service.ts` (tách hẳn khỏi `billing_service.ts` của Buyer, giữ nguyên `seller_lifecycle_service.ts`), đăng ký tường minh cụm `/api/seller/saas/*` trong `functions/_worker.ts` / `functions/routes/seller_portal_routes.ts` (`ISSUE-424`, chặn `wcg_sk_*` khi `method !== 'GET'/'HEAD'` và chặn `wcg_ai_usr_*`) cùng Webhook B2B **`POST /api/webhooks/sepay/platform-saas`** trong `functions/_worker.ts` (hoặc đặt đầu `functions/routes/seller_gateways_routes.ts` **trước** nhánh `/api/webhooks/sepay/seller/:sellerId`; xác thực hằng thời gian `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET`, Fail-Closed theo Rule 10, điều khiển qua cờ `SAAS_BILLING_ENABLED`):
   - Trong `functions/services/sponsored_slots_service.ts`, truyền `sellerId` vào hàm **`previewAdVoucher`** (`L1710`, gọi tại `L1910`) kiểm tra `if (voucher.target_seller_id && voucher.target_seller_id !== sellerId)` từ chối `403 VOUCHER_NOT_OWNED`, và thêm điều kiện `(target_seller_id IS NULL OR target_seller_id = ?)` vào câu CAS trừ lượt tại **`L1988–1997`**. Khi hóa đơn `PRO` chốt CAS sang `'PAID'`, nâng `r2_quota_bytes` (`10 GiB`), bật ưu tiên thông báo Bounty sớm và phát hành voucher gắn cứng `target_seller_id` với **`discount_pct = 100`** (kèm `max_discount_core` khớp gói vị trí cố định `1`/`3` ngày, `max_uses = 1`) để `finalCore === 0` đi qua mượt `prepareAtomicDebitParts` (`L909`) ngay cả khi `Platform Wallet OFF` (không mở ô `Tài trợ` riêng, không can thiệp xếp hạng AI MCP).
   - Nối helper CAS nguyên tử `UPDATE sellers SET r2_used_bytes = r2_used_bytes + ?1 WHERE id = ?2 AND r2_used_bytes + ?1 <= r2_quota_bytes` + đếm byte thật qua `TransformStream` + hoàn trả khi lỗi/xóa nháp vào **cả `r2_digital_delivery_service.ts` (Đợt 5.1) lẫn nhánh upload `preview_r2_key` (Đợt 7.1 nếu đã bật)**.
   - Khi hết hạn `PRO` quá `72 giờ` ân hạn: hạ `r2_quota_bytes` về `200 MB` (chặn upload mới vượt trần), bảo toàn 100% tệp R2 đã phát hành và quyền tải `digital_file_grants` của mọi đơn `PAID` cũ.
3. Nhúng thẻ dung lượng R2 & gói SaaS vào tab sẵn có trên Seller Portal (`ALL_SELLER_TABS.length === 17`, đủ 6 ngôn ngữ). Viết test đặt chỗ Sponsored Slot bằng voucher `PRO` (`discount_pct = 100`, `finalCore = 0`) thành công khi `Platform Wallet OFF`, chặn dùng trộm voucher chéo `target_seller_id` ở `previewAdVoucher` + CAS `L1988`, chống race condition `r2_used_bytes` song song, Webhook B2B và tải tệp cũ sau khi hết hạn `PRO` trên `createProdSchemaD1Harness()`. Chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm tra ngân sách `dist/_worker.js`, kiểm chứng Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`) và báo cáo 6 mục.
```
