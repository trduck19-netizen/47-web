# Đánh Giá Đối Chiếu Mã Nguồn Thật: Kế Hoạch Độc Lập Chặng 7 (`v1.0 Gold Master`)

- **Ngày đánh giá:** `14/12/2026`
- **Commit đối chiếu (`HEAD`):** `313312db` (trên nhánh `main` của `trduck19-netizen/47-web`)
- **Phán quyết nhanh:** **CHƯA SẴN SÀNG ĐỂ TRIỂN KHAI NGAY (`NOT READY FOR EXECUTION`)** — Ý tưởng của cả 5 đợt trong Chặng 7 rất sắc và đánh đúng bài toán tăng trưởng cho sàn Non-Custodial (`0%` phí đơn hàng, `Platform Wallet OFF`), **nhưng bản kế hoạch đang chứa 3 nhóm lỗi nặng khi đối chiếu mã nguồn thật**:
  1. **Phụ thuộc "ma" vào Chặng 2–5 (`docs/MASTER_PLAN_47WEB.md`):** Kế hoạch ghi có thể chạy *"độc lập từng đợt ngay sau khi working tree sạch"*, nhưng hầu hết các Đợt (`7.1`, `7.3`, `7.4`, `7.5` và một phần `7.2`) lại gọi thẳng hàm, bảng, cột, R2 bucket và MCP tool của Chặng 2–5 vốn **chưa tồn tại trong mã nguồn hiện tại**.
  2. **Chồng chéo / va chạm với 4 hệ thống đang chạy live:** Làm trùng `digital_bundle_campaigns`, đụng trực tiếp đấu giá quảng cáo `sponsored_slots_service.ts`, hiểu nhầm vai trò `billing_service.ts`, và gọi `scam_risk_service.ts#lookupIdentifierRisk` sai phạm vi `ScamIdType`.
  3. **7 lỗi kỹ thuật chi tiết trong thiết kế & bộ prompt `Mẫu 10A → 10E`:** Nếu copy chạy thẳng sẽ đụng lỗi thiếu path (`functions/api/deal-hunter/offers.ts`), lỗi đường dẫn migration, lỗi TTL cache CDN Edge cho SVG Badge, lỗ hổng regex SĐT/STK ở Bounty, lỗi Web Push VAPID trên Capacitor WebView & Chrome `empty-payload`, race condition hạn mức R2, và thiếu `npm run test:quiet` / `npm run check:locale-parity`.

---

## 1. Bảng Đối Chiếu Nhanh: Những Gì Kế Hoạch Giả Định vs Thực Tế Repo (`313312db`)

| Thành phần kế hoạch Chặng 7 nhắc tới | Đợt dùng | Trạng thái thật trong `47-web` (`14/12/2026`) | Tác động nếu chạy ngay |
| :--- | :--- | :--- | :--- |
| `r2_digital_delivery_service.ts`, `seller_product_releases`, `digital_file_grants`, `DIGITAL_ASSETS_BUCKET`, `computeStreamSha256Hex` (Đợt 5.1) | 7.1, 7.4, 7.5 | **CHƯA CÓ** (`wrangler.toml` mới có `DB`, `SCAM_SYNC_QUEUE`, `D1_GUARD_KV`) | Tắc hoàn toàn **Đợt 7.1** và phần `R2_FILE` của **7.4, 7.5** |
| `seller_remote_mcp_service.ts`, `mall_provision_item`, `DYNAMIC_LEASE`, `seller-mcp-starter.mjs` `v2.0.1` (Đợt 4.5) | 7.1, 7.4 | **CHƯA CÓ** (mới nằm trong [`MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) `L470–883`) | Tắc nhánh `REMOTE_MCP_TRIAL` (**7.1**) và Pha 2 Combo (**7.4**) |
| `POST /api/mcp/buyer`, `POST /api/mcp/seller`, `create_direct_order`, `Auto-RFQ` (Chặng 2–4) | 7.1, 7.2, 7.3, 7.5 | **CHƯA CÓ** (`functions/api/*mcp*` = `0` tệp) | Các tool MCP `request_product_trial`, `post_buy_request` không có router mẹ |
| `sellers.mcp_eligible`, `sellers.seller_kyc_tier`, `seller_orders.contract_snapshot_json`, `seller_disputes.evidence_json` | 7.1, 7.2, 7.3 | **CHƯA CÓ** trong [`d1_prod_schema.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/schema/d1_prod_schema.sql) (`L1478–1495`, `L1593–1618`, `L1941–1968`) | Lỗi SQL `no such column` ở `trust-badge.svg` (**7.2**) và Bounty (**7.3**) |
| `zero_result_search_stats` (Đợt 5.3), `agent_action_approvals` / `AWAITING_HUMAN_APPROVAL` (Đợt 5.4), Passkeys `WebAuthn` (Đợt 3.2) | 7.3, 7.4 | **CHƯA CÓ** | Thiếu bảng nguồn thống kê `0` kết quả và đích duyệt lệnh AI |
| `npm run test:quiet` (Chặng 0) & thư mục `migrations/` | 7.1 → 7.5 | **CHƯA CÓ** `test:quiet` trong `package.json`; migration nằm tại `functions/migrations/` (đang ở `0092`) | Lệnh `npm run test:quiet` lỗi script not found; tạo sai thư mục migration |
| `@capacitor/android` app (`Deep-Link /account/approvals/:code`) | 7.4 | Mới có gói npm trong `package.json`; **chưa có** `capacitor.config.*` hay dự án `android/` | Không có native app / deep-link để kiểm chứng |
| **Đã có thật:** `scam_risk_service.ts`, `SCAM_SYNC_QUEUE`, `digital_bundle_service.ts`, `sponsored_slots_service.ts`, `seller_lifecycle_service.ts`, `edge_rate_limit_service.ts`, `settleDirectGatewayOrders`, `resolveUserAiEndpointPolicy`, `store_api_service.ts`, `test_seller_portal_standalone.ts` (`17` tab) | 7.1 → 7.5 | **ĐÃ TỒN TẠI LIVE** | Nhiều điểm bị kế hoạch thiết kế trùng hoặc gọi sai hàm/phạm vi |

---

## 2. Nhóm Vấn Đề Kiến Trúc — Va Chạm Với 4 Hệ Thống Đang Chạy Live

### 2.1. Đợt 7.4 ("Combo Hàng Số") vẽ lại hệ thống `Pick Bundle` đang có (`digital_bundle_service.ts`)
- **Thực tế trong code:** Đã có migration `0079`, 3 bảng `digital_bundle_campaigns`, `digital_bundle_items`, `digital_bundle_quotes` ([`d1_prod_schema.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/schema/d1_prod_schema.sql#L246-L295)), [`digital_bundle_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/digital_bundle_service.ts) (`1.085` dòng), API `/api/seller/digital-bundles/*` + `/api/digital/bundles/*` và cột `bundle_campaign_id`, `bundle_quote_id` trên `seller_orders`.
- **Vấn đề của Chặng 7:** Đợt 7.4 tạo thêm một hệ thống thứ hai (`seller_products.is_bundle = 1` + `product_bundle_items`) hoàn toàn tách rời `digital_bundle_service.ts`. Điều này dễ tạo hai UI/API Combo song song trong cùng Seller Portal và làm phức tạp `settleDirectGatewayOrders`.
- **Hướng sửa:** Xác định rõ *SKU Combo đóng gói cố định* dùng `is_bundle = 1` (mua 1 SKU ra nhiều định dạng) hay **nâng cấp trực tiếp `digital_bundle_campaigns`** hỗ trợ thêm `R2_FILE`/`REMOTE_MCP` để tránh trùng lặp.

### 2.2. Đợt 7.5 ("Tặng 2 ô `Tài trợ` cho shop `PRO`") xung đột trực tiếp với `Sponsored Slots & Daily Auction`
- **Thực tế trong code:** [`sponsored_slots_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/sponsored_slots_service.ts) (`3.902` dòng, migrations `0077`/`0078`) đang vận hành 9 bảng `sponsored_*` với 3 vị trí (`FLASH_SALE_TOP`, `CATEGORY_SEARCH_TOP`, `FEATURED_STORES_STRIP`), đã có sẵn ngưỡng `min_seller_reputation_score`, giới hạn `max_slots_per_advertiser = 2`, đấu giá hằng ngày (`sponsored_auction_bids`) và voucher quảng cáo (`sponsored_ad_vouchers`).
- **Vấn đề của Chặng 7:** Cấp cứng `2` ô *"Tài trợ"* đầu danh mục cho mọi shop đóng phí `PRO` (`reputation_score >= 85`) sẽ **chiếm chỗ `CATEGORY_SEARCH_TOP`** và **triệt tiêu động lực đấu giá trả phí của `sponsored_auction_bids`**.
- **Hướng sửa:** Không mở luồng `Tài trợ` riêng ngoài `sponsored_slots_service.ts`. Nếu muốn ưu đãi cho gói `PRO`, cấp **Ad Credit / `sponsored_ad_vouchers`** dùng chung hạ tầng đấu giá và quy chuẩn kiểm duyệt hiện có.

### 2.3. Đợt 7.5 hiểu nhầm vai trò `billing_service.ts` với `seller_lifecycle_service.ts`
- **Thực tế trong code:** [`billing_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/billing_service.ts#L1-L25) là máy quét thu tiền định kỳ **Buyer ↔ Seller** (`PREPAID_CYCLE` / `POSTPAID_DAILY` qua SePay của shop), không phải hệ thống thu phí thuê bao B2B của Sàn. Vòng đời dùng thử/gia hạn của gian hàng hiện nằm ở [`seller_lifecycle_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_lifecycle_service.ts) (`DORMANT` → `TRIAL` → `EXTENDED` → `EXPIRED` → `ACTIVE`, dùng `sellers.expires_at`).
- **Vấn đề của Chặng 7:** Nói *"đồng bộ mượt với chu kỳ quét của `billing_service.ts`"* dễ khiến Agent gắn nhầm logic SaaS vào bảng/hàm thu tiền chu kỳ của Buyer. Ngoài ra kế hoạch chưa nêu rõ **route Webhook nhận tiền B2B của Sàn** (`SAAS_OPERATOR_SEPAY_*` / `X402_B2B`) để tự động chuyển `seller_saas_invoices` sang `'PAID'` (vì toàn bộ webhook SePay Seller hiện tại đi qua `webhooks/sepay/seller/[sellerId].ts`).

### 2.4. Đợt 7.2 trùng một phần với `scam_risk_service.ts` nhưng đụng bẫy `ScamIdType`
- **Thực tế trong code:**
  - `functions/api/seller/sepay/index.ts` (`L211–242`, `L326–348`) và `functions/api/seller/index.ts` (`L602`) **đã gọi sẵn** `syncSellerPaymentIdentifiersAndAssess`; `seller-orders/index.ts` (`L159`) và `seller-orders/multi.ts` (`L1090`) **đã gọi sẵn** `enforceBuyerCheckoutRiskGate`.
  - Trong [`scam_risk_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts#L14), `ScamIdType` chỉ hỗ trợ `'BANK_ACCOUNT' | 'PHONE' | 'FACEBOOK' | 'TIKTOK' | 'DOMAIN' | 'EMAIL'`. Hàm `normalizeScamIdentifier` (`L622–656`) ép `'BANK_ACCOUNT'` phải có `bankName` thuộc danh mục NAPAS/VietQR (`MISSING_BANK` → lỗi `400`).
- **Vấn đề của Chặng 7:** Truyền địa chỉ ví `0x...` hay mã MoMo/Alipay vào `lookupIdentifierRisk` như kế hoạch viết sẽ **ném ngay `ScamRiskConfigError` (`400 INVALID_FORMAT` hoặc `MISSING_BANK`)**. Hơn nữa, `seller_momo_config`, `seller_crypto_config` và `seller_alipay_config` hiện chỉ lưu `partner_code`/`merchant_id`/`app_id` chứ chưa có cột SĐT ví hay địa chỉ ví `0x...` trước Đợt 3.1.
- **Điểm hở thật cần làm ở `7.2`:** Bổ sung khóa `fraud_banned = 1` / `BLOCKED` vào `PUT /api/seller/(momo|crypto|alipay)` giống `sepay/index.ts#L211-242`, và chỉ mở rộng `ScamIdType = 'CRYPTO_WALLET'` khi có trường ví on-chain.

---

## 3. Các Lỗi Kỹ Thuật Chi Tiết Cần Sửa Trong Từng Đợt (`7.1 → 7.5`)

1. **Đợt 7.1 (`R2_PREVIEW`, `trial_max_calls`, Web Session):**
   - **Signed URL R2 với 0 SDK:** `R2Bucket` binding trên Cloudflare Workers không có phương thức tạo S3 Presigned URL gốc (nếu không thêm R2 S3 keys + SigV4). Cần chỉ rõ dùng **Worker-proxied HMAC signed endpoint** `/api/trials/preview/:grantId?exp=...&sig=...` stream từ `env.DIGITAL_ASSETS_BUCKET.get(...)` tương đồng Đợt 5.1.
   - **Khoảng trống `trial_max_calls`:** Bảng `product_trial_grants` chưa có cột đếm lượt sử dụng (`trial_calls_used`), còn code mẫu `seller-mcp-starter.mjs` `v2.0.1` trong [`MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md#L603-L640) chỉ xử lý `expires_at`, chưa đọc `is_trial` hay `trial_max_calls`.
   - **Auth cho Web User:** `_worker.ts#L701` chỉ gọi `resolveUserAiEndpointPolicy` khi request dùng khóa `wcg_ai_usr_*`; route `POST /api/trials/products/:productId` vẫn phải tự gọi `verifyMemberAuth` cho khách dùng session/JWT trên Web.
2. **Đợt 7.2 (`trust-badge.svg` & `geo_language_service.ts`):**
   - `STATIC_EXTENSION_RE` trong [`geo_language_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/geo_language_service.ts#L31-L32) **đã miễn trừ sẵn `.svg`**; chỉ cần đăng ký route `GET /stores/:slug/trust-badge.svg` trong `functions/_worker.ts` trước nhánh SPA fallback.
   - **Rủi ro stale CDN tới `75` phút:** Thẻ `<img>` nhúng ở ngoài sàn gọi URL trần không có `?epoch=...`. Nếu trả `Cache-Control: public, max-age=300, s-maxage=900, stale-while-revalidate=3600`, Cloudflare CDN Edge có thể cache huy hiệu *"Verified"* tới 75 phút sau khi shop vừa bị Admin ban. Cần giảm `s-maxage=60, must-revalidate` + `ETag` theo `(catalogEpoch, status)`.
3. **Đợt 7.3 (Sai path `deal-hunter/offers.ts`, lọt SĐT/STK, kẹt trạng thái `MATCHED`):**
   - Sửa đường dẫn `functions/api/deal-hunter/offers.ts` thành **`functions/api/seller/deal-hunter/offers.ts`**.
   - [`gemini_ai_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/gemini_ai_service.ts#L1463) (`OFF_PLATFORM_LURE`) **chỉ bắt Telegram/Zalo/Facebook/Messenger/chuyển khoản ngoài**, không bắt SĐT, STK ngân hàng hay URL ngoài sàn chung chung — bắt buộc viết helper regex/validator riêng chặn đủ SĐT, STK và URL ngoài khi tạo/chào Bounty.
   - Không chuyển `buyer_bounty_requests.status = 'MATCHED'` ngay lúc mới cấp `bounty_quote_token` `30` phút (vì nếu Buyer không thanh toán trong 30 phút, yêu cầu sẽ kẹt chết ở `MATCHED`); chỉ đổi sang `'MATCHED'` khi đơn thật được tạo kèm hoàn về `'OPEN'` khi đơn hết hạn.
4. **Đợt 7.4 (Web Push VAPID trên Capacitor & Chrome `empty-payload`):**
   - Browser `PushManager` / VAPID **không ổn định / không hoạt động trong Capacitor Android WebView** (native Android app cần FCM qua plugin `@capacitor/push-notifications`, chỉ PWA/trình duyệt Android mới dùng Web Push VAPID). Cần tách rõ kênh Browser PWA (`WEB`) khỏi Capacitor Android.
   - Gửi `empty-payload tickle` mà [`public/sw.js`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sw.js) (hiện **chưa có** listener `push` / `notificationclick`) gọi `fetch('/api/...')` chậm hoặc lỗi không gọi `self.registration.showNotification(...)` trước khi `waitUntil` kết thúc sẽ khiến Chrome/Safari phạt thông báo `"This site has been updated in the background"` và có thể thu hồi quyền Push. Đồng thời cần khai báo thêm Cloudflare Secrets `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (Fail-Closed theo Rule 10).
5. **Đợt 7.5 (Race condition `r2_used_bytes`):**
   - Kiểm tra cộng dồn `r2_used_bytes + newFileSize <= r2_quota_bytes` ở tầng JS dính TOCTOU race condition khi upload song song nhiều tab/script. Phải dùng lệnh CAS nguyên tử `UPDATE sellers SET r2_used_bytes = r2_used_bytes + ? WHERE id = ? AND r2_used_bytes + ? <= r2_quota_bytes` trước khi upload R2 và trừ trả lại nếu upload thất bại.
6. **Quy ước Migration & Kiểm tra 6 Locales ở cả `Mẫu 10A → 10E`:**
   - Mọi migration mới phải đặt tại **`functions/migrations/0093+`**.
   - `npm run check:i18n` (`scripts/check-hardcoded-i18n.cjs`) chỉ quét `IN_SCOPE_UI_FILES` + `vi/en`; để kiểm đủ 6 tệp ngôn ngữ (`vi, en, zh, th, lo, ru`), toàn bộ `Mẫu 10A → 10E` cần bổ sung thêm lệnh **`npm run check:locale-parity`** (`scripts/check-locale-parity.mjs`), và thay `npm run test:quiet` bằng `npm test` nếu chưa chạy Chặng 0.

---

## 4. Đề Xuất Lộ Trình Sửa Bản Chặng 7 Trước Khi Lưu Vào Repo

| Phân nhóm lại | Đợt phù hợp | Điều kiện tiên quyết thực tế | Việc cần chỉnh trong bản thiết kế |
| :--- | :--- | :--- | :--- |
| **Có thể tách chạy trước (nếu bỏ phụ thuộc Chặng 2–5)** | **7.2 (rút gọn)** | Không phụ thuộc Chặng 2–5 | Khóa `momo/crypto/alipay` khi `BLOCKED`; bỏ cột chưa có (`seller_kyc_tier`, `mcp_eligible`); hạ CDN `s-maxage` của `/stores/:slug/trust-badge.svg` xuống `60s` |
| **Có thể tách chạy trước (thuần Web)** | **7.3 (`Buyer Bounty`)** | Chạy được trên `POST /api/bounties/*` (bỏ MCP nếu chưa qua Chặng 2); tự log `zero_result` hoặc tự mở ở mặt tiền | Sửa path `functions/api/seller/deal-hunter/offers.ts`; tự viết regex chặn SĐT/STK/URL; giữ trạng thái `OPEN` cho tới khi tạo đơn |
| **Bắt buộc chạy SAU Chặng 2–5 (`MASTER_PLAN_47WEB.md`)** | **7.1, 7.4, 7.5** | Bắt buộc có **Đợt 0** (`test:quiet`), **4.5** (`REMOTE_MCP`), **5.1** (`R2_FILE`), **5.2** (`seller_disputes.evidence_json`), **5.4** (`agent_action_approvals`) | **7.1:** dùng Worker HMAC download & đếm `trial_calls_used`; **7.4:** quyết định gộp/tách `digital_bundle_service.ts`, sửa kiến trúc `sw.js` + Capacitor FCM vs Web Push; **7.5:** bỏ ô `Tài trợ` trùng với `SponsoredSlots`, tách khỏi `billing_service.ts`, thêm Webhook B2B và CAS cho `r2_used_bytes` |

> **Khuyến nghị hành động:** Chưa lưu bản Chặng 7 `v1.0` hiện tại làm tài liệu chuẩn triển khai. Nếu bạn muốn dùng lộ trình này sau khi xong [`MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md), hãy gửi Gemini vá thành bản **`v1.1`** dựa trên đúng danh sách các mục trong tài liệu này rồi kiểm tra lại trước khi chốt lưu.
