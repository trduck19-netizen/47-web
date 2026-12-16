# Báo Cáo Rà Soát Toàn Diện Lỗi & Vấn Đề Toàn Sàn `47-web` + Kế Hoạch Sửa Chi Tiết 5 Đợt (16/12/2026)

> **Phạm vi rà soát**: Toàn bộ kho mã nguồn `trduck19-netizen/47-web` tại commit `52c7487c` (6 trục chuyên sâu: Tài chính/Thanh toán, Bảo mật/Auth/Edge/MCP, Tích hợp tiền kích hoạt Bot/Vận chuyển/Email/Push/AI/R2, CSDL D1/Migration/Indexes/CI, Storefront/UX/SEO/6 ngôn ngữ, và Seller/Admin Portal + Hợp đồng API FE↔BE + phân loại `814` lỗi TypeScript + khảo sát chỉ đọc live `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev` & GitHub Actions).
>
> **Tiêu chuẩn kiểm chứng**: 100% vấn đề trong báo cáo đều đã được đối chiếu trực tiếp tại đúng tệp, số dòng, tên hàm và chạy kiểm tra tĩnh / biên dịch `node:sqlite` / `EXPLAIN QUERY PLAN` (loại bỏ hoàn toàn dương tính giả và gộp trùng giữa các trục). Không bao gồm các biến bí mật/token mà bạn sẽ tự điền sau — nhưng **đã kiểm tra sâu toàn bộ mã nguồn tiêu thụ các token/key đó để đảm bảo chỉ cần bạn điền khóa thật là chạy trơn tru 100% ngay lập tức**.
>
> **Tuân thủ Rule 15 (`$0` tuyệt đối)**: Toàn bộ kế hoạch sửa 5 Đợt giữ chi phí vận hành **`$0`** trên Cloudflare Free Tier (riêng các lỗi tiền kích hoạt R2 chỉ sửa mã nguồn sẵn sàng chuẩn `workerd`, không tự bật binding trả phí trong `wrangler.toml`).

---

## Tổng Quan Phân Loại Lỗi Đã Xác Minh (106 Vấn Đề Sau Gộp Trùng)

| Mức độ | Số lượng | Nhóm tác động chính | Đợt xử lý đề xuất |
| :--- | :---: | :--- | :--- |
| **P0 — Nghiêm trọng nhất (Critical)** | **16** | XSS lưu trữ SSR/JSON-LD, phá khóa API đối thủ 0đ qua Buyer MCP, double-spend X402, race hoàn trùng/double-charge Core & Affiliate, crash runtime thật (`ReferenceError` Giveaway/Admin), rò rỉ PII 50 email `To:`, Universal QR Checkout kẹt vĩnh viễn, và 6 lỗi tiền kích hoạt nổ 100% ngay khi điền key thật (ABA PayWay, NOWPayments, Airwallex, R2 Workers stream, Deal Hunter, Viettel Post) | **Đợt 1** |
| **P1 — Cao (High)** | **34** | 4 endpoint SQL sai cột thật & 3 câu SQL nháy kép `DQS=0` lỗi 500 trên D1 live, bypass TTL/xoay `JWT_SECRET`, không thu hồi key/passkey khi đổi pass/ban, bypass Kill-Switch/Rate-Limit D1, `X-Seller-Id` & `MARKETING→OWNER` RBAC, route `x402-renew` bị nuốt 404, thiếu form `tx_hash` X402, rơi `?gateway_return=`, `/gian-hang/:slug` thiếu 3 cổng thanh toán, `ShopeeCouponModal` sai `.tier`, Discord DM `flags: 64`, GHN/GHTK/Antom/KBank Slip OCR/Telegram spam group/Sourcing Bot/SLA dead code, hỏng tạo/xóa API key & crawl 401 trong Admin, bộ lọc giao dịch xóa nháp form | **Đợt 2 & Đợt 3** |
| **P2 — Trung bình (Medium)** | **36** | Thiếu 8 chỉ mục nóng gây Full Table Scan D1 (`seller_codes(order_id)`, `orders/status`, `ip_rate_limits`, cron 15 phút), CI Auto-Rollback chọn nhầm bản lỗi, `verify-and-apply-d1-migrations.mjs` ghi lặp & chèn `mbbanktest`, CORS/CSP thiếu header & directive Google/YouTube/Telegram 4 ngôn ngữ, Edge cache poisoning `HEAD`/query, `onShowToast` sai chữ ký ở 9 module Admin, `sessionStorage`/`X-Admin-Key` thiếu ở 7 module Admin, lỗi vòng lặp re-fetch, `UserProfileModal` tương phản Light Mode & thiếu Top Layer, `public/sw.js` bỏ qua `targetUrl` & lỗi offline, 6 khóa i18n bị thiếu | **Đợt 3 & Đợt 4** |
| **P3 — Thấp / Tinh chỉnh (Low)** | **20** | 36+ lời gọi `window.confirm`/`alert`/`prompt` bị chặn trong WebView/rule nội bộ, unlayered CSS `src/index.css` đè Tailwind mobile, preloader EN chớp trắng, mật khẩu `.trim()` không đồng nhất giữa 5 endpoint auth, `X-Device-Id` HTML email, PEM VAPID, `MoMo transId="0"`, `Alipay CN` ping false-positive, xóa mã chết & hạ nợ TS `< 700` | **Đợt 5** |

### Khảo sát hiện trạng Live & CI (16/12/2026)
- **Live Storefront & Admin (`X-Build-Id: 2b967c6c`)**: `GET /` HTTP `200`, `GET /api/health` HTTP `200` (`d1_ok: true`, `kv_ok: true`, `kill_switch_active: false`), `GET /api/auth/turnstile-config?scope=admin` HTTP `200`, `GET /robots.txt` & `GET /.well-known/ucp` HTTP `200`.
- **GitHub Actions CI**: Run `49893552809` trên commit Wave 3 (`52c7487c`) có job `Test & Clean Build` **PASS 100%** trên Linux (`117/117` bộ test + toàn bộ guardrails + clean build); chỉ dừng ở bước áp Migration D1 do bạn chưa nạp Secret `CLOUDFLARE_D1_API_TOKEN` (và `Daily Billing Sweep Cron` dừng do chưa nạp Secret `CRON_SECRET`) — đây thuộc nhóm token bạn sẽ điền sau nên được tách khỏi danh sách lỗi mã nguồn.

---

## PHẦN A — DANH MỤC ĐẦY ĐỦ 106 VẤN ĐỀ ĐÃ XÁC MINH

### I. NHÓM P0 — NGHIÊM TRỌNG NHẤT (16 LỖI)

#### A.1. Bảo mật & Rò rỉ dữ liệu nghiêm trọng (4 lỗi)
1. **[P0-01] Stored XSS trên thẻ SSR Meta/OG & phá khối `<script type="application/ld+json">` (Storefront)**
   - **Vị trí**: `functions/_worker.ts:2939-3014` (`replaceTitleAndMeta`), `functions/routes/seo_entity_resolvers.ts:355-378,422-444`, `functions/api/seller/index.ts:33-49,377-383,1175`, `functions/services/html_security_headers.ts:18,29`.
   - **Nguyên nhân**: Mô tả/tên/URL ảnh gian hàng lưu thô vào D1 và ghép trực tiếp không escape vào `<title>`, `<meta content="...">`, còn JSON-LD dùng `JSON.stringify(s)` không thay `<` bằng `\u003c`. Do CSP Storefront đang cho phép `script-src 'self' 'unsafe-inline'`, kẻ tấn công mở shop có thể chèn `</script><script>...` đánh cắp `pine_auth_token` của mọi khách/admin ghé `/gian-hang/:slug` và bị Edge cache 5 phút.
   - **Cách sửa**: Escape HTML attribute (`& < > " '`) cho toàn bộ biến chèn trong `replaceTitleAndMeta()`, thay `<` thành `\u003c` trong JSON-LD, và dùng `new URL()` chặn dấu nháy/ngoặc nhọn trong `sanitizeMediaUrl()`.

2. **[P0-02] Phá hoại gian hàng đối thủ & xóa sạch Store API Keys với chi phí 0đ qua Buyer MCP `report_order`**
   - **Vị trí**: `functions/routes/mcp_buyer_routes.ts:1106-1153` (`report_order`), `functions/services/mcp_rpc_service.ts:203-283` (`evaluateAndSyncSellerMcpTrust`), `schema/d1_prod_schema.sql:671`.
   - **Nguyên nhân**: Tool `report_order` không kiểm tra trạng thái đơn (cho phép báo lỗi cả đơn `PENDING_PAYMENT` chưa trả 1 đồng nào), sau đó gọi ngay `evaluateAndSyncSellerMcpTrust()`. Do tài khoản mới mặc định có `trust_score = 70`, chỉ cần 2 tài khoản rác tạo đơn chưa thanh toán rồi báo lỗi là đối thủ lập tức bị cách ly MCP 24h và **vô hiệu hóa toàn bộ `seller_api_keys` (`is_active = 0`)**.
   - **Cách sửa**: Chặn `report_order` chỉ cho đơn `PAID | PROCESSING | SHIPPING | DELIVERED` chưa `released_at`, và lọc `AND so.paid_at IS NOT NULL` trong `evaluateAndSyncSellerMcpTrust()`.

3. **[P0-03] Authenticated SSRF trên Web Push VAPID (Tiền kích hoạt & Live)**
   - **Vị trí**: `functions/services/web_push_vapid_service.ts:264-272, 371-399` (`handleUserPushSubscriptionsRoute`, `sendWebPushToMember`).
   - **Nguyên nhân**: Chỉ kiểm `endpoint.startsWith('https://')`, không qua `validateOutboundHttpsUrlWithDns()` và không đặt `redirect: 'manual'`. Khi bật khóa VAPID, mọi thành viên có thể đăng ký tới 20 URL nội bộ/tùy ý và ép Edge Worker bắn POST kèm redirect tới đích bất kỳ.
   - **Cách sửa**: Giới hạn allowlist tên miền dịch vụ Web Push chuẩn (`fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`) + `validateOutboundHttpsUrlWithDns()` cả lúc lưu lẫn lúc gửi + `redirect: 'manual'`.

4. **[P0-04] Lộ tối đa 50 địa chỉ email khách hàng trong header `To:` khi gửi Email Broadcast (Vi phạm PII)**
   - **Vị trí**: `functions/api/admin/notifications/broadcast.ts:175-186`, `functions/services/email_service.ts:464-559` (`dispatchSingleProvider`).
   - **Nguyên nhân**: Truyền cả mảng `to: batch` (50 email) vào 1 lần gọi Resend/Brevo/SendGrid, khiến mọi người nhận đều thấy rõ địa chỉ email riêng tư của 49 người còn lại.
   - **Cách sửa**: Dùng `personalizations` tách từng người trên SendGrid, `/emails/batch` (hoặc gửi lẻ/`bcc`) trên Resend, và `messageVersions` (hoặc gửi lẻ/`bcc`) trên Brevo.

#### A.2. Lỗi Tài chính & Race Condition Nghiêm trọng (3 lỗi)
5. **[P0-05] Double-Spend `tx_hash` X402 chéo giữa Gia hạn thuê bao và Đơn hàng sàn + thiếu `UNIQUE` trên `seller_billing_cycles.matched_sepay_tx_id`**
   - **Vị trí**: `functions/services/billing_service.ts:970-1050`, `functions/services/seller_crypto_service.ts:2146-2259`, `schema/d1_prod_schema.sql:1399-1417, 3041, 3245, 3313`.
   - **Nguyên nhân**: Gia hạn thuê bao chỉ ghi `seller_billing_cycles.matched_sepay_tx_id` mà không ghi `seller_crypto_transactions`; ngược lại `x402-verify` chỉ kiểm `seller_crypto_transactions`. Cùng 1 giao dịch USDC on-chain có thể dùng để trả 1 chu kỳ thuê bao rồi tái sử dụng trả tiếp 1 đơn hàng sàn miễn phí; ngoài ra 2 request gia hạn đồng thời cũng đua qua được `SELECT` vì thiếu unique index.
   - **Cách sửa**: Thêm partial unique index `uq_sbc_matched_tx` trên `seller_billing_cycles(matched_sepay_tx_id)` (Migration `0112`), đồng bộ ghi/kiểm tra chéo nguyên tử `(network, LOWER(tx_hash))` trong cùng `db.batch()` ở cả 2 luồng.

6. **[P0-06] `pay-core.ts` trừ tiền kép đa gian hàng & hoàn trùng cọc vốn sỉ Affiliate khi có webhook chạy song song**
   - **Vị trí**: `functions/api/seller-orders/multi/[id]/pay-core.ts:837-1074, 1383-1391, 1606-1628, 1795-1857`.
   - **Nguyên nhân**: Pha 1 khóa `seller_parent_orders` ngay cả khi trạng thái đã chuyển `PARTIALLY_PAID` mà không kiểm tra lại mọi đơn con trong `totalToPay` vẫn đang `PENDING_PAYMENT`; Pha 3 không kiểm `changes() = 1` cho đơn `physical`/`R2_FILE`/`MANUAL_SERVICE` và hoàn `affiliate_wholesale_reserved_core` theo snapshot cũ dù webhook cổng trực tiếp vừa tiêu thụ khoản cọc đó trả cho NCC (tạo Core ảo).
   - **Cách sửa**: Thêm rào kiểm số đơn con đang `PENDING_PAYMENT` đúng bằng danh sách tính tiền trong Pha 1; ở Pha 3 xác nhận từng đơn con chuyển trạng thái `payment_channel = 'CORE'` và chỉ hoàn cọc vốn sỉ khi `WHERE status = 'PENDING_PAYMENT' AND affiliate_wholesale_reserved_core = ?`.

7. **[P0-07] Race hoàn trùng vốn sỉ Affiliate (tạo Core miễn phí) & mất vốn sỉ vĩnh viễn giữa `gateway-init.ts` và `checkAndExpireSellerOrdersD1`**
   - **Vị trí**: `functions/api/seller-orders/multi/[id]/gateway-init.ts:478-560, 910-992`, `functions/services/d1_core_commerce_service.ts:1837, 1994-2037`.
   - **Nguyên nhân**: Trong lúc chờ API cổng ngoài phản hồi, cron hết hạn hoàn cọc vốn sỉ về `members.balance` và đặt `affiliate_wholesale_reserved_core = 0`; sau đó nếu API cổng lỗi, `rollbackAffiliateReserve` lại cộng tiền lần 2 không kiểm trạng thái đơn. Ngược lại, trong `checkAndExpireSellerOrdersD1`, bước hoàn vốn sỉ chạy ở batch riêng *sau* khi đơn đã `EXPIRED` (nếu batch 2 lỗi hoặc có reserve xen giữa lúc đọc, vốn sỉ của đại lý mất vĩnh viễn).
   - **Cách sửa**: Gộp hoàn kho + hoàn vốn sỉ + `wallet_transactions` vào **cùng 1 `db.batch()` nguyên tử** với lệnh `UPDATE seller_orders SET status = 'EXPIRED'`, đọc giá trị cột trực tiếp trong SQL; ở `gateway-init.ts` bọc rollback trong `db.batch()` có rào `status = 'PENDING_PAYMENT' AND affiliate_wholesale_reserved_core >= ?`.

#### A.3. Crash Runtime & Gãy Luồng Mua Cốt Lõi (4 lỗi)
8. **[P0-08] Thanh toán Universal QR trên `ProductCheckoutModal` không bao giờ polling, không giao mã và báo lỗi 400 với hàng vật lý**
   - **Vị trí**: `src/components/ProductCheckoutModal.tsx:1198-1205, 1308-1386, 4000-4010`, `src/components/checkout/UniversalQrPaymentBox.tsx`.
   - **Nguyên nhân**: `handleCreateUniversalQrOrder` đặt `setQrStatus('waiting')` nhưng **quên gọi `startQrPolling(...)`**; callback `onPaid` của `UniversalQrPaymentBox` chỉ hiện toast mà không tải đơn/mở màn hình `completedOrder` giao mã; đồng thời bỏ sót hoàn toàn kiểm tra & gửi `shipping_*` cho sản phẩm vật lý.
   - **Cách sửa**: Bổ sung validation/trường `shipping_*`, gọi `startQrPolling(orderData.parent_order.id, expiresAtMs, true)` ngay sau `gateway-init`, và tải đầy đủ đơn vào `setCompletedOrder(...)` trong `onPaid`.

9. **[P0-09] Crash `ReferenceError: clm is not defined` trong `loadAllGiveawaysD1()`**
   - **Vị trí**: `functions/services/d1_service.ts:6205-6235`.
   - **Nguyên nhân**: 8 biến `clm`, `tot`, `coverUrl`, `iconUrl`, `desc`, `rew`, `startTime`, `endTime` được trả về trong object `.map()` nhưng **chưa từng được khai báo** trong hàm — bất kỳ chiến dịch nào tồn tại trong bảng `giveaways` đều làm `loadAllGiveawaysD1()` ném `ReferenceError` và trả về rỗng.
   - **Cách sửa**: Khai báo tính toán đầy đủ 8 biến từ `meta`/`gw`/`fallback` trước câu `return` tại dòng 6222.

10. **[P0-10] Crash trắng màn hình `ReferenceError: PowerOff is not defined` trên `GiveawaysView.tsx`**
    - **Vị trí**: `src/components/GiveawaysView.tsx:886, 2105`.
    - **Nguyên nhân**: Render `<PowerOff />` khi sự kiện Giveaway đang tạm đóng/tạm dừng nhưng chưa import `PowerOff` từ `lucide-react`.
    - **Cách sửa**: Import `PowerOff` từ `lucide-react` ở đầu `GiveawaysView.tsx`.

11. **[P0-11] 3 lỗi `ReferenceError`/`TypeError` khi thao tác trong Admin (`NewsModule`, `CrawlerModule`, `adminDataService`)**
    - **Vị trí**: `src/admin/modules/NewsModule.tsx:4333` (`handleDelete` chưa định nghĩa trong modal xóa tin spam), `src/admin/modules/CrawlerModule.tsx:160` (`fetchD1Data` chưa định nghĩa khi khôi phục bản ghi xóa mềm), `src/admin/services/adminDataService.ts:6731` (`this.saveGame` không tồn tại — đúng là `saveGames` — khi chuyển Game sắp ra mắt sang Game hoạt động, kèm fallback `/game_icons/${ug.slug}.webp` ở dòng 6720).
    - **Cách sửa**: Đấu nối đúng `handleDeleteArticle(article.id)` ở `NewsModule`, gọi hàm refresh thật của `CrawlerModule`, sửa `this.saveGames(...)` (bỏ URL fallback tự ghép `/game_icons/${slug}.webp`) trong `adminDataService.ts`.

#### A.4. Lỗi Tiền Kích Hoạt Chắc Chắn Hỏng 100% Khi Điền Key/Binding Thật (5 lỗi)
12. **[P0-12] `R2Bucket.put()` truyền stream không xác định độ dài (`TransformStream`/`tee()`) → Crash 100% trên Cloudflare Workers thật (`workerd`)**
    - **Vị trí**: `functions/services/r2_digital_delivery_service.ts:171-207, 560-571`, `functions/services/product_trial_service.ts:244-251`.
    - **Nguyên nhân**: `workerd` bắt buộc `ReadableStream` truyền vào `bucket.put()` phải có độ dài cố định (`FixedLengthStream`) hoặc upload dạng multipart; `capped.tee()` ném ngay `TypeError: Provided ReadableStream must have a known length` (test Node không bắt được do mock tự viết).
    - **Cách sửa**: Dùng `FixedLengthStream(contentLength)` khi có `Content-Length` hợp lệ, và dùng `createMultipartUpload()`/`uploadPart()`/`complete()` (hoặc `Uint8Array` cho file preview `<= 15 MiB`) khi chunked.

13. **[P0-13] ABA PayWay Dynamic QR sai chuỗi ký HMAC-SHA512 & crash HTTP 502 trên `data:image/png` / `abamobilebank://`**
    - **Vị trí**: `functions/services/seller_universal_qr_service.ts:1152-1204, 1277-1293, 1377-1380`.
    - **Nguyên nhân**: Preimage HMAC-SHA512 thiếu `callback_url`, `lifetime`, `qr_image_template` (chắc chắn bị ABA trả `Wrong Hash`), và `sanitizeUniversalQrExternalUrl()` chỉ cho `http:`/`https:` nên ném 502 khi ABA trả `qrImage` dạng `data:image/png;base64,...` và `abapay_deeplink` dạng `abamobilebank://...`.
    - **Cách sửa**: Bổ sung đúng thứ tự trường vào preimage HMAC-SHA512 theo chuẩn ABA PayWay v1; cho phép ảnh `data:image/(png|jpeg|webp);base64,...` có giới hạn dung lượng cho `qrImageUrl` và tách trường deeplink riêng.

14. **[P0-14] NOWPayments IPN khóa vĩnh viễn đơn đã thanh toán 100% vào trạng thái `UNDERPAID` ($0.00)**
    - **Vị trí**: `functions/services/seller_crypto_service.ts:1077-1106, 1298-1343, 1582-1602`.
    - **Nguyên nhân**: `Number(null) === 0` làm `actually_paid_at_fiat: null` ở IPN `confirmed` bị tính là `0`, còn `outcome_amount` (đã trừ phí 0.5–1%) bị kiểm trước tỷ lệ `actually_paid / pay_amount`. Khi IPN `finished` tới sau, dòng 1306 không cho nâng cấp từ `UNDERPAID` nên đơn kẹt vĩnh viễn.
    - **Cách sửa**: Ưu tiên tỷ lệ `actually_paid / pay_amount * price_amount`, yêu cầu `val != null && Number(val) > 0` cho các trường fiat, và cho phép IPN `finished` có `paidUsdCents` đủ nâng cấp khỏi `UNDERPAID`.

15. **[P0-15] Airwallex Dynamic QR `/confirm` thiếu đối tượng phương thức `[pmType]: { flow: 'qrcode' }` và trả `null` QR**
    - **Vị trí**: `functions/services/seller_universal_qr_service.ts:1089-1150`.
    - **Nguyên nhân**: `payment_method_type` không được bắt buộc khi lưu cấu hình, `/confirm` gửi thiếu `[pmType]: { flow: 'qrcode' }` bị Airwallex trả 400, và code bỏ qua `!confirmRes.ok` trả intent rỗng không có QR lẫn link.
    - **Cách sửa**: Bắt buộc/suy luận `payment_method_type`, truyền đúng `{ payment_method: { type: pmType, [pmType]: { flow: 'qrcode' } } }` và fail-closed khi `/confirm` lỗi hoặc thiếu `qrcode`/`url`.

16. **[P0-16] Deal Hunter (`SHOPEE_OPENAPI`/`ACCESSTRADE`/`TIKTOK_PARTNER`) & Vận chuyển Viettel Post chắc chắn lỗi khi bật khóa thật**
    - **Vị trí**: `functions/services/deal_hunter_service.ts:218-225, 1254-1263, 1376-1486, 1937-1952`; `functions/services/shipping_carrier_service.ts:723-735, 1154-1177`.
    - **Nguyên nhân**:
      - Deal Hunter: `SHOPEE_OPENAPI`/`ACCESSTRADE` trả shortlink (`s.shopee.vn`/`shope.ee`/`go.isclix.com`) bị `buildOutboundAffiliateLink` ném HTTP 400 `SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL` làm sập `/api/deal-hunter/resolve` (kèm `discount: 0` bị tính giá = `0`); `TIKTOK_PARTNER` thiếu bắt buộc `timestamp` + chữ ký HMAC-SHA256 `sign` và gửi nhầm `api_secret` vào `x-tts-access-token`.
      - Viettel Post: `getPrice` thiếu `PRODUCT_TYPE: 'HH'`, `NATIONAL_TYPE: 1`, `SENDER_DISTRICT`, `RECEIVER_DISTRICT`; `createOrderNlp` thiếu `PRODUCT_TYPE: 'HH'` và `ORDER_SERVICE_ADD: ''`.
    - **Cách sửa**: Thêm `shope.ee`, yêu cầu `productLink` / xử lý pre-wrapped link an toàn cho `PLATFORM_POOL`, fix `discount > 0`, triển khai ký HMAC-SHA256 v2 cho TikTok Shop; bổ sung đủ trường bắt buộc & tra cứu mã quận/huyện VTP v2.

---

### II. NHÓM P1 — LỖI MỨC CAO (34 LỖI)

#### B.1. CSDL D1 Live 500, Nháy Kép `DQS=0` & Ghi Tài Chính Không Nguyên Tử (10 lỗi)
- **[P1-01]** `functions/api/admin/store/products/[id]/codes.ts:49,196,238,346`: Truy vấn `price` & `base_stock` không tồn tại trên `store_products` (đúng là `current_price`, `stock_quantity`) → HTTP 500 mọi lần GET, tồn kho không cập nhật khi POST/DELETE, và `IN (...)` vượt trần 100 tham số D1 nếu nhập >99 mã.
- **[P1-02]** `functions/api/admin/homepage-sections/upload-image.ts:255-266`: `INSERT INTO system_settings (..., description, ...)` sai cột (không có `description`) làm vỡ giới hạn quota TinyPNG 20/ngày & 500/tháng; `security_logs` thiếu `id`.
- **[P1-03]** `functions/api/admin/marketing/trigger.ts:64-78`: `INSERT INTO wcg_virtual_events (..., event_data, ...)` sai cột (không có `event_data`), trả HTTP 201 giả nhưng ghi 0 dòng.
- **[P1-04]** `functions/services/d1_settings_and_sync_service.ts:1756-1765`: `purgeOrphanedInventoryCodesD1` chọn cột `sku` không tồn tại trên `store_products`/`utilities`, im lặng bỏ qua dọn mã rác.
- **[P1-05]** Lỗi nháy kép `SQLITE_DQS=0` vỡ 500 trên Cloudflare D1 live + lỗi cú pháp:
  - `functions/api/seller/affiliate/catalog.ts:85`: `status = "ACTIVE"` → `'ACTIVE'`.
  - `functions/api/admin/seller-ratings/[id]/moderate.ts:67`: `datetime("now")` → `datetime('now')`.
  - `functions/api/sync.ts:2263` (`global_cooldown_seconds: 2700` lỗi dấu `:`) & `L2995-2997` (`"ENDED"` + xóa cha `giveaways` trước con `giveaway_codes`).
- **[P1-06]** Gọi sai chữ ký hàm & file import hỏng:
  - `functions/api/admin/homepage-sections.ts:121-130` & `functions/api/homepage-sections.ts:216-225`: gọi `logAdminAudit` với 8 đối số rời (chữ ký thật chỉ nhận 2 đối số `(db, entry)`), mất hoàn toàn log kiểm toán.
  - `functions/api/store/manage.ts:834`: gọi `recordSoftDelete(env.DB, 'store_product', productId)` 3 đối số (chữ ký thật 2 đối số), làm hỏng tombstone chống hồi sinh.
  - `functions/api/admin/store/first-purchase/[id].ts:1` & `functions/api/admin/utilities/first-purchase/[id].ts:1`: import sai `./first-purchase` (phải là `../first-purchase`).
- **[P1-07]** `functions/services/sponsored_slots_service.ts:2969-2996`: Batch gia hạn tự động thiếu `AND status IN ('ACTIVE','PAUSED_OOS')` và thiếu rào `changes() = 1` → có thể hồi sinh chiến dịch đã hủy hoặc trừ tiền mà không gia hạn.
- **[P1-08]** `functions/api/seller-orders/index.ts:741-1069`: Mua đơn lẻ bằng Core tách 4 lần ghi D1 rời rạc không có lease reaper, **không ghi `wallet_transactions`**, và hoàn voucher ngược thứ tự thay vì dùng `releasePlatformVoucherAtomic()`.
- **[P1-09]** `functions/api/seller-orders/multi.ts:1960-2089`: Trừ vốn sỉ Affiliate của đại lý (`UPDATE members SET balance = balance - ?`) chạy **bên ngoài** `db.batch()` tạo đơn → crash giữa chừng làm mất Core không có log/reaper.
- **[P1-10]** `functions/services/pay_core_reaper_service.ts:206-207, 545-556`: So sánh chuỗi `sc.updated_at < cutoffIso` (dấu cách `' '` < `'T'`) khiến mọi bản ghi `datetime('now')` trong ngày đều thỏa mãn ngay lập tức, vô hiệu hóa hoàn toàn cửa sổ ân hạn 10 phút.

#### B.2. Bảo mật Auth, Phiên, RBAC & Định tuyến (9 lỗi)
- **[P1-11]** `functions/services/auth_service.ts:480-513` & `functions/api/auth/verify-email.ts:115-128`: Khi `verifyToken()` báo token hết hạn >30 ngày hoặc sai chữ ký sau khi xoay `JWT_SECRET`, code vẫn rơi xuống nhánh `WHERE session_token = ?` và chấp nhận token cũ vĩnh viễn.
- **[P1-12]** Thu hồi chứng thực không đầy đủ: `admin/members/[id]/reset-password.ts` không thu hồi `user_ai_api_keys` & `member_passkeys`; `auth/reset-password.ts` & `auth/me.ts` không xóa `member_passkeys`; `admin/members/[id]/ban.ts` giữ nguyên cả hai.
- **[P1-13]** Bypass Cầu dao D1 Kill-Switch & Edge Rate Limit (`functions/_worker.ts:693-745,780`, `user_ai_api_service.ts:345-363,669-696`, `passkey_routes.ts:57-106`): `verifyUserAiApiAccess` chạy trước `enforceEdgeRateLimit` và ghi D1 `user_ai_api_call_logs` cho khóa giả trên route miễn Kill-Switch như `/api/health`; `POST /api/auth/passkey/login/options` không có rate-limit và luôn `INSERT` vào `webauthn_challenges` không giới hạn.
- **[P1-14]** `functions/services/store_api_service.ts:786-840, 887-961`: Nhánh fast-path `env.DB.batch` đọc shop sở hữu (gồm cả shop `DORMANT` tự cấp) *trước* `X-Seller-Id` và bọc nhánh chuyển shop/tài khoản phụ trong `if (!seller)` → chuyển shop đa gian hàng bị bỏ qua và nhân viên có shop `DORMANT` bị khóa khỏi shop của chủ.
- **[P1-15]** `functions/services/messaging_service.ts:232-237` + `SellerPortalApp.tsx:145`: `normalizeSellerChatSubRole` mặc định mọi vai trò khác `MANAGE_STOCK`/`VIEW_ORDERS` (gồm cả `MARKETING`) thành `'OWNER'` → nhân viên `MARKETING` leo thang đọc/trả lời kênh mật `SELLER_ADMIN`.
- **[P1-16]** `src/admin/AdminApp.tsx:196-203`: `clearAdminFlags()` không xóa `pine_admin_sync_key` (và các khóa legacy) khỏi `localStorage`/`sessionStorage` khi đăng xuất hoặc gặp 401/403.
- **[P1-17]** Route chết bị che khuất + IDOR chu kỳ: `functions/_worker.ts:2246,2254` gắn `handleSellerGatewaysRoutes` (`/api/billing/*` trả 404) *trước* `handleCh5Ch7Routes`, khiến `POST /api/billing/subscriptions/:id/x402-renew` luôn 404; ngoài ra `ch5_ch7_routes.ts:189-202` bỏ qua kiểm `subscription_id` khi truyền cả `cycle_id` và `amount_vnd > 0`, còn `billing_service.ts:1031-1086` giữ nguyên `period_end` quá khứ khi gia hạn X402 quá hạn.
- **[P1-18]** `functions/services/d1_backup_service.ts:339-358`: `POST /api/admin/dr-backup` (xuất toàn bộ 17 bảng lõi gồm `members`, `seller_codes`, `user_ai_api_keys`) chỉ yêu cầu quyền không phải Tier-0 (`MARKETPLACE_MANAGE`) thay vì `ADMIN_FULL`/`SYSTEM_MAINTENANCE_MANAGE`.
- **[P1-19]** `functions/routes/passkey_routes.ts:155-162,220,276-344` & `webauthn_service.ts:205,250-277`: Đăng ký Passkey không trích xuất/đối chiếu `attestedCredentialData` trong `authenticatorData` & bỏ `signCount`; đăng nhập không truyền `memberId` khi tiêu thụ challenge, bỏ sót điều kiện clone `previousSignCount > 0 && newSignCount === 0`, và kiểm nhầm `auth.authType === 'USER_AI_KEY'` (đúng là `auth.authSource === 'USER_API_KEY'`).

#### B.3. Thanh toán trực tiếp, Storefront Checkout & Đối tác Tiền kích hoạt (10 lỗi)
- **[P1-20]** `ProductCheckoutModal.tsx:4096-4208` & `CartDrawerModal.tsx:2555-2623`: `X402_DIRECT` hoàn toàn không có ô nhập `tx_hash` & nút gọi `POST /api/seller-orders/multi/:id/x402-verify` (`0` lời gọi trong `src/`), khách chuyển USDC on-chain xong bị kẹt chờ vô hạn.
- **[P1-21]** `App.tsx:302-309` & `CartDrawerModal.tsx:626-645`: Sau khi khách thanh toán xong trên MoMo/Crypto/Alipay và được chuyển về `/?gateway_return=...&order_id=...`, trang chủ không tự mở giỏ/màn hình nhận mã; và `CartDrawerModal` không xóa query string sau khi đọc.
- **[P1-22]** `src/components/seller/PublicStoreView.tsx:1015-1032, 3011-3081`: Gian hàng công khai `/gian-hang/:slug` bỏ sót hoàn toàn Universal QR, Crypto và Alipay (dù API đã trả đủ), báo sai "Shop chưa cấu hình cổng thanh toán" cho shop chỉ bật các cổng này.
- **[P1-23]** `src/components/voucher/ShopeeCouponModal.tsx:89-127` (+ `SponsoredSlotCard.tsx`): Kiểm tra `(found as any).tier === 'platform'` (thuộc tính thật là `found.voucherType`), cho phép áp tay mã Sàn ngay cả khi Ví Sàn TẮT; đồng thời thiếu kiểm `sellerId`, `usedCount`, hạn dùng, và hiển thị định dạng tiền EN (`VND ...`) trên `/vi/`.
- **[P1-24]** `ProductCheckoutModal.tsx:642-651, 1739-1751, 1826-1854`: Tái dùng `idempotencyKey` cũ khi khách đổi số lượng/gói/voucher hoặc bấm "Tạo mã QR mới" (trả về QR số tiền cũ), và bị treo ở trạng thái `'creating'` nếu kiểm tra rủi ro chặn sớm.
- **[P1-25]** `AuthModal.tsx` & `UserProfileModal.tsx`: Chưa có giao diện đăng ký/quản lý/đăng nhập Passkey dù 6 endpoint backend đã sẵn sàng; Google OAuth chỉ gọi `google.accounts.id.prompt()` (tịt ngòi trên Safari/Firefox/Incognito/sau 1 lần đóng) & thiếu `https://accounts.google.com` trong CSP `style-src` + lệch giữa `GOOGLE_CLIENT_ID` (`oauth/google.ts`) và `VITE_GOOGLE_CLIENT_ID` (`turnstile-config.ts`).
- **[P1-26]** Lỗi nghiệp vụ & đối tác thanh toán trên backend:
  - `LATE_PAID_REVIEW` (`seller_universal_qr_service.ts:2502-2541`, `qr-gateways/[id].ts:276-293`): mở lại đơn hết hạn giao hàng Affiliate với 0đ trả NCC / 0 nợ đại lý, bán lố `+1` kho vật lý, và pre-update `MANUAL_REVIEW` không có guard CAS.
  - `resolveDirectGatewayExceptionTransaction` (`seller_gateway_shared.ts:1766-1960`): luôn trả 409 khi duyệt giao đơn `EXPIRED_PAYMENT` (thiếu `'EXPIRED'` trong `WHERE`).
  - Thiếu khóa `PAYING_CORE` trên `x402-verify.ts`, `verify-qr-slip.ts` & `settleUniversalQrIntentAtomic`; `verify-qr-slip.ts` thiếu kiểm `expires_at`/`platform_voucher_code` và trả 200 giả khi `settled=false` sau khi đã đốt `transRef`; `verifyAndSettleX402DirectPayment` kẹt `PROCESSING` khi lỗi D1 tạm thời & không xử lý `settledCount === 0`.
  - `REMOTE_MCP` & `R2_FILE` hỏng trên `multi.ts`, `pay-core.ts` & `seller_sepay_service.ts`.
  - Antom (Alipay+) sai path sandbox (`/ams/sandbox/api/v1/payments/pay`), thiếu `env.terminalType`, nhận nhầm mọi webhook `resultStatus='S'` (gồm cả Refund) là `PAID`, và phản hồi không ký RSA2.
  - Thai Slip OCR (`seller_universal_qr_service.ts:900-916`) từ chối toàn bộ biên lai KBank thật có số tài khoản che chữ số cuối (`xxx-x-x4829-x`); OxaPay/VMQ/ECPay/Tpay trả JSON thay vì plain-text ACK (`ok`/`success`/`1|OK`/`TRUE`).
  - `billing_service.ts:1806-1868`: cron sweep ghi đè chu kỳ `PAID` thành `OVERDUE` & bắn nhầm `CUT_SERVICE`/`agent.revoke` khi thanh toán đến trong lúc đang chờ API SePay; Direct SePay bỏ qua `is_enabled = 0` & `verify-sepay.ts:119` báo nhầm đơn `EXPIRED` là đã thanh toán.

#### B.4. Tích hợp Bot, Vận chuyển, AI, SLA & Hợp đồng FE↔BE Seller/Admin (5 nhóm lớn — tương ứng 15 lỗi chi tiết, gộp thành 5 đầu mục P1)
- **[P1-27] Vận chuyển GHN & GHTK tiền kích hoạt**:
  - GHN (`shipping_carrier_service.ts:645-666, 1234-1238`): báo giá & ping thiếu `to_ward_code` và gán cứng quận `1485` (Hà Nội) cho 61 tỉnh thành thay vì dùng `resolveGhnDistrictAndWard`.
  - GHTK webhook (`webhooks/shipping/[carrier].ts:238-248`): chỉ parse JSON, từ chối HTTP 400 với `application/x-www-form-urlencoded` thực tế của GHTK; `admin/shipping/config.ts` thiếu gợi ý `?secret=`.
- **[P1-28] Bot Discord, Bot Telegram Platform & Bot Sourcing 10B tiền kích hoạt**:
  - Discord (`seller_discord_bot_service.ts:1834-1988, 1421-1545`): DM fallback gửi `flags: 64` (EPHEMERAL) lên kênh DM thường gây HTTP 400 `50035` 100%; lỗi tạo phiên MoMo/Alipay không giải phóng mã `seller_codes` đang `RESERVED`.
  - Telegram Platform (`api/telegram/webhook.ts:115-136, 388-403`): không lọc `chat.type === 'private'` nên spam menu trợ giúp vào mọi tin nhắn nhóm/kênh/tin sửa.
  - Sourcing Bot 10B (`seller_sourcing_bot_service.ts:495-573, 754-858`): `EXTERNAL_LINK` thất bại 100% do không lưu/truyền `external_url`; lỗi `__mcpToolError` khi sync kho mã bị nuốt làm đánh dấu đăng thành công với 0 mã.
- **[P1-29] AI Tạo ảnh, Contract SLA & R2 Đổi mã**:
  - `ai-generate-image.ts:212-216`: cứng URL model đã ngừng hỗ trợ `imagen-3.0-generate-002`, không có `env.IMAGE_AI_MODEL` hay fallback `imagen-4.0-generate-001`.
  - `contract_sla_service.ts:502-593`: `sweepBreachedDisputeSlas()` là mã chết chưa từng được gọi trong `billing-sweep.ts`.
  - `contract_sla_service.ts:286-294`: cấp lại quyền tải R2 dùng `order_id` giả (`${orderId}_repl_${ts}`), khiến khách không thấy trong Đơn hàng của tôi và không bị thu hồi khi hoàn tiền.
- **[P1-30] Hợp đồng FE↔BE bị gãy trong Admin & Seller**:
  - `EventSchedulerModule.tsx:474-563` & `PrivateCodesModule.tsx:323-410`: Tạo API Key đọc sai `data.raw_key` (đúng là `data.key.raw_key`) làm mất vĩnh viễn khóa 1 lần; Bật/tắt & Xóa gửi `POST { action }` thay vì `PATCH`/`DELETE /api/api-keys/:id` nên luôn lỗi 400.
  - `automation/status.ts` & `automation/test.ts`: đọc nhầm `telegram_settings_v1` (khóa thật `wcg_telegram_config_v1`) và chỉ đọc `env.RESEND_API_KEY` (bỏ qua D1 `wcg_email_provider_config_v1` + ping `/api-keys` lỗi 401 với Resend sending-only key).
  - `NewsModule.tsx:897, 1154, 1456`: 3 lệnh `POST /api/crawl-article` thiếu header xác thực Admin → luôn lỗi HTTP 401.
  - `SellerR2ReleasesPanel.tsx:88-90` & `SellerProductEditorModal.tsx:1192`: nhét thẳng tên file/changelog tiếng Việt Unicode vào header HTTP → trình duyệt ném `TypeError: non ISO-8859-1 code point` trước khi gửi request.
- **[P1-31] Chuyển shop đa gian hàng (`X-Seller-Id`) & Bộ lọc giao dịch xóa nháp form**:
  - `SellerMessagesTab.tsx`, `SellerPortalApp.tsx:141-149, 525-566`, `SellerCenterView.tsx:495-539`, `SellerSponsoredManager.tsx` + `sponsored/_router.ts`: thiếu `X-Seller-Id`, nhân viên `MARKETING` không dùng được tab Quảng cáo, và 4 request gateway không kiểm `subRole === 'OWNER'` bắn 8 lỗi 403 mỗi lần đổi tab.
  - 5 panel thanh toán (`SellerSepayManager`, `SellerMomoPanel`, `SellerCryptoPanel`, `SellerAlipayPanel`, `SellerSepayGatewayModule`): đưa `txFilter` vào deps `useCallback`/`useEffect` làm bấm lọc giao dịch lập tức reset về `'all'` và gọi lại `fetchConfig()` xóa trắng form đang sửa.

---

### III. NHÓM P2 — LỖI MỨC TRUNG BÌNH (36 LỖI GOM THEO 8 NHÓM)

1. **[P2-01] 8 điểm nóng Full Table Scan D1 (`rowsRead` tăng vọt) & lỗi toán tử `orders/status.ts`**:
   - Thiếu index `seller_codes(order_id, status)` (quét toàn bảng trên 8 luồng thanh toán/reaper); `orders/status.ts:36,49,68,75` chạy `ensureSchemaUpgrades` + hết hạn + full-scan *trước* auth và lỗi ngoặc `(id = ? OR parent_order_code = ?) COLLATE NOCASE` làm tra cứu chữ thường trả `NOT_FOUND`; `login.ts:142` `DELETE` quét toàn bảng `ip_rate_limits` mỗi lần đăng nhập; cron 15 phút `escrow_service.ts`, `checkAndExpireOrdersD1`, `sponsored_slots_service.ts`, `seller_saas_service.ts`, `seller_discord_bot_service.ts` dùng wrapper `UPPER()`/`datetime()` hoặc thiếu composite index; `seller_crypto_service.ts` không lowercase `tx_hash` khi lưu làm `LOWER(tx_hash)` phá index unique; `voucher_helper.ts:284,353` quét toàn bảng `voucher_redemptions`.
2. **[P2-02] CI/CD Auto-Rollback & Script Migration D1**:
   - `.github/workflows/ci-deploy-pages.yml:205-222,364`: lấy `deployments[0]` thay vì `canonical_deployment.id` (nguy cơ rollback lần 2 quay lại đúng bản lỗi trước đó) + `POST .../rollback` thiếu `body: "{}"`.
   - `scripts/verify-and-apply-d1-migrations.mjs`: chạy lặp 249 câu (34 ghi) mỗi lần deploy, hồi sinh ưu đãi Deal Hunter đã xóa, chèn `'mbbanktest'`/`'nganhangquandoitest'` vào `bank_alias_map` production (chặn tự seed 300+ alias thật trên DB mới), `DROP TABLE risk_admin_overrides` mất dữ liệu cũ, và chuỗi `--command` dài 13.708 ký tự vượt trần 8.191 của `cmd.exe` Windows.
   - `billing-sweep-cron.yml` thiếu giám sát Phase 10 (`universal_qr_sweep`) & Phase 11 (`saas_pro_downgrade`); `d1-billing-guard-worker.ts:60` thiếu `try/catch` quanh `evaluateAndApplyD1Guard`; `scam_risk_service.ts:3731` ghi cứng `'QUEUE_RECOMPUTE'` làm kẹt trạng thái `RUNNING` của cron/CSV sync.
3. **[P2-03] Bảo mật Edge, CORS, CSP, Cache & SSRF chiều sâu**:
   - `_worker.ts:676` CORS preflight thiếu `X-File-Name`, `X-Release-Version`, `X-Release-Changelog`, `X-PAYMENT`, `X-Payment-Protocol`, `PAYMENT-SIGNATURE`, `X-Mall-Mode`, `X-Lang`, `X-Member-Id`, `X-Member-Email`, `Mcp-Session-Id`, `X-SePay-Key`.
   - CSP thiếu `https://www.youtube-nocookie.com` trong `frame-src` (chặn video Support Center) & `isTelegramMiniAppStorePathname` thiếu 4 tiền tố `/zh|th|lo|ru/gian-hang/`.
   - Edge cache poisoning: `agent_protocol_routes.ts` lưu response `HEAD` 0-byte vào `caches.default` làm hỏng `GET /.well-known/ucp` & `/llms.txt` 5 phút; `_worker.ts:2481` bỏ query string trên `/{lang}/store?pkg=...` gây trộn SEO/OG giữa các sản phẩm.
   - `POST /api/notifications/subscribe` không auth cho phép ghi đè email người khác & lộ `user_id`; Buyer MCP gọi `verifyUserAiApiAccess()` 2 lần giảm một nửa hạn mức 600/phút; `user_ai_api_service.ts:189` & `store_api_service.ts:671,873` bỏ sót `sourcing-*` cho phép khóa bên thứ 3 đọc GET; `_worker.ts:2689` stale-chunk nội suy `pathname` trong nháy đơn; `isPrivateIpv6` thiếu kiểm IPv6 chưa nén/NAT64 & Sourcing Bot `resp.json()` không giới hạn dung lượng; HITL bundle chưa khóa `payload_digest` của danh sách `selections`.
4. **[P2-04] Tài chính & Cổng thanh toán mức trung bình**:
   - `depositSepayD1` (`d1_core_commerce_service.ts:870-906`) thiếu rào kiểm member tồn tại trong batch; `completeQrOrderD1` dùng `orderId` thô thay vì `order.id` & thiếu trừ `stock_quantity` nhánh fallback; `Setu UPI` gom chung `clientID` & `X-Setu-Product-Instance-ID`; `PayOS` webhook thiếu kiểm `code === '00'`; `SaaS Pro SePay` regex tham lam `/SAASPRO[A-Z0-9]{6,16}/` nuốt ký tự ngân hàng phía sau; `adminSetBillingSubscriptionStatus` thiếu `billing_mode, current_period_end` trong `SELECT` tặng 48h miễn phí; `settleDirectGatewayOrders` không retry khi trùng mã `IN_STOCK`; `warranty_hours` không tồn tại trên `seller_orders` (bị ép cứng 48h/24h); `escrow_service.ts` hoàn tiền tranh chấp chưa xóa `delivered_code`/thu hồi R2/đảo ROAS; `X402_DIRECT` reuse mất HTTP 402 & header `X-Payment-*`; `seller_sepay_service.ts` cộng nợ phí sàn cho đơn Affiliate 0%; `withdraw.ts` lọt `NaN` gây 500 D1.
5. **[P2-05] Tích hợp Telegram/Email/Shipping/MCP mức trung bình**:
   - `/api/notifications/settings` ghi đè `sendgrid` thành `resend`; Telegram Platform thiếu `escapeHtml` trên cảnh báo, gọi hàm không tồn tại `setChatSlowModeDelay`, cho `set_webhook` không secret (sau đó tự 503), và `normalizeCodes` đánh rơi `expiry`; Admin supplier webhook test thiếu `webhookId`; GHTK dùng nhầm sandbox host cũ `services.ghtklab.com` & lệch mã `CARRIER_TIMEOUT` vs `TIMEOUT`; Seller MCP `create_product` hạ cấp `R2_FILE`/`REMOTE_MCP` thành `AUTO_VAULT`.
6. **[P2-06] Storefront UX, SEO 6 ngôn ngữ, Service Worker & Polling**:
   - `LanguageSeoHead` không cập nhật `canonical`/`hreflang` khi điều hướng SPA (thiếu prop `path`), đua thứ tự với `syncDocumentTitleAndUrl`, và mâu thuẫn `/en/*` giữa sitemap với `replaceState`.
   - SSR `seo_entity_resolvers.ts` thiếu `/tin-tuc/:slug`, thiếu chi tiết bài viết trên `/vi|en/news/:slug`, và trang con `/zh|th|lo|ru/*` rơi về metadata trang chủ.
   - `public/sw.js` `notificationclick` không gọi `client.navigate(targetUrl)`, `push` bỏ qua `tag`, và trả `undefined`/`null` cho `respondWith()` khi mất mạng.
   - Polling vô hạn trên `EXPIRED`/`CANCELLED`/`401`/`404` ở `CartDrawerModal` & `PublicStoreView` (kèm recreate interval mỗi giây); `ProductCheckoutModal` VietQR dùng `totalPrice` thay `finalGrandTotal` & MoMo thiếu validate ship; `AuthModal` kiểm pass `< 6` lệch backend `< 8`, chuỗi lỗi tiếng Việt cứng trong `authService.ts`, và race lúc tải `turnstile-config`; `dataService.ts` không đồng bộ logout đa tab trên 401/403; link chết `#/account` (`ProductDetailModal`), link cũ `/game/:slug` (`UserProfileModal`), toast bị che trên Mobile/`<dialog>` (`PublicStoreView`); `PublicStoreView` trộn lẫn `formatCurrency` & `formatCore`.
7. **[P2-07] Đa ngôn ngữ & Thiếu khóa i18n**:
   - `LanguageSelector.tsx:37,323,414,415` viết sai `t?.header?.language` (vì `t` là hàm) nên hiện chữ `'Language'` trên cả 6 ngôn ngữ.
   - 6 khóa i18n bị thiếu (hiện thẳng tên khóa ra giao diện): `peerMarket.pageTitle`, `common.login`, `peerMarket.errorTitle`, `home.reviews`, `home.sold`, `home.flashSale`.
8. **[P2-08] Giao diện Admin/Seller (Auth, Toast, Vòng lặp, Light Mode, Rule 9 & A11y)**:
   - 7 module Admin thiếu `sessionStorage` hoặc `X-Admin-Key` (`AdminTrustDrawer`, `GiftcodesModerationModule`, `CodeInventoryModule`, `DashboardModule`, `D1BillingGuardCard`, `MembersModule`, `HomepageSectionsModule`).
   - 9 module Admin gọi sai chữ ký `onShowToast` khiến mọi thông báo lỗi hiện thành **toast xanh thành công** (`ApiKeysModule`, `AutomationCenterModule`, `D1BillingGuardCard`, `SupplierConnectorsModule`, `CrawlerModule`, `VouchersModule`, `PlatformLeadsModule`, `MessagesModule`, `TranslationsModule`).
   - `TelegramModule` báo thành công giả khi `webhook_result.ok === false`; `FirstPurchaseModule` gửi Member ID vào trường `memberEmail` luôn 404; `PlatformLeadsModule:610-612` đọc nhầm `expectedDomain` (đúng `expected_domain`); `HASH_TO_TAB` thiếu `sourcing-bot` khiến F5 văng về Dashboard; 5 chỗ vòng lặp re-fetch xóa nháp form (`DashboardModule`, `SellerSepayGatewayModule`, `SellerSponsoredManager`, `SponsoredSlotsModule`, `SellerPromoExtensionPanel`); rò rỉ listener `storage` ở `MembersModule:166`.
   - Tương phản Light Mode kém/không đọc được chữ & thiếu Top Layer: `UserProfileModal` (`z-[68] < z-[70]` + chữ pastel), `UserWalletModal`, `CrawlerModals`, `UpcomingGamesSection`, `TemporaryAuditTokenManager`, `VouchersModule`, `PlatformLeadsModule`, `TranslationsModule`; 5 modal/drawer Seller Portal thiếu `useModalEscape`/`AccessibleModalShell`.

---

### IV. NHÓM P3 — TINH CHỈNH, VỆ SINH MÃ & CỨNG HÓA (20 LỖI)

1. **[P3-01]** 36+ lời gọi hộp thoại native `window.confirm` / `window.alert` / `window.prompt` trên Seller & Admin (vi phạm `KNOWN_ISSUES §1.B.3`, kẹt trong Telegram WebView).
2. **[P3-02]** Quy tắc CSS toàn cục không nằm trong `@layer` của `src/index.css:503-523,756-798` (`header`, `table { min-width: 580px }`, `img.object-cover { height: 100% !important }`) đè Tailwind trên Mobile.
3. **[P3-03]** `index.html:44` tắt preloader quá sớm trên `/` (EN) trước khi `storefront-en.json` tải xong gây chớp màn trắng; `document.title` bị ghi đè làm mất badge số tin nhắn chưa đọc.
4. **[P3-04]** Ký tự `đ` tiếng Việt lọt trong 3 khóa ở gói `storefront-{zh,th,lo,ru}.json`.
5. **[P3-05]** `FirstPurchaseModule.tsx:131-133` fallback về URL production cứng khi lỗi ở local/staging; `LuckyWheelAdminManager.tsx:294` bảng dùng `min-w-[750px]` thay vì `table-fixed w-full`; `TelegramModule` gửi custom test message bị backend bỏ qua.
6. **[P3-06]** Bảo mật & độ tin cậy P3 Backend: `X-Device-Id` chưa escape HTML trong email cảnh báo; oracle dò tài khoản/vai trò ở `login.ts:345` & `passkey_routes.ts:63`; mật khẩu `.trim()` không đồng nhất giữa 5 endpoint auth; `avatar_url` chưa kiểm tra scheme; `admin/history.ts` thiếu `X-Admin-Key` & so sánh `===` không hằng thời gian; `public/sw.js` cần chặn `//evil.com`; thiếu chính sách rate-limit cho `/api/mcp/stores/:slug`; crawler thiếu `AbortSignal.timeout(8000)`; `web_push_vapid_service.ts` chưa bóc vỏ PEM cho `VAPID_PRIVATE_KEY`.
7. **[P3-07]** Chi tiết thanh toán & vệ sinh mã chết: Universal QR thiếu `creditOrderSponsoredAttribution` & gọi trùng Discord notify sai cấu trúc; `testAlipayConnection` báo xanh giả trên HTTP 200 lỗi API `40002`; MoMo `transId: "0"` gây đụng khóa toàn sàn trên giao dịch thất bại; `settleSubscriptionCycleFromSepay` thiếu `s.product_id`; `d1_settings_and_sync_service.ts:537` `ALTER TABLE` default không hằng; `d1_service.ts:823` update cột `codes.game_name` không tồn tại; trùng nhánh `get_d1_quota_status` trong `sync_repair_and_maintenance_service.ts`; xóa tệp chết `functions/services/orderService.ts`; dọn lỗi TS `GrowthCenterModal`/`StorefrontView`/`snapshotService` & hạ nợ TS `< 700`.

---

## PHẦN B — KẾ HOẠCH TRIỂN KHAI SỬA TOÀN BỘ CHI TIẾT (5 ĐỢT NGUYÊN TỬ, `$0` TUYỆT ĐỐI)

Mỗi Đợt kết thúc bằng **1 bộ kiểm thử hồi quy mới (Suite `#118` → `#122`)**, kiểm thử **3 vòng độc lập** (3× suite mới + các suite liên quan + `npm run test:quiet` toàn sàn + `tsc:ratchet --verify-only` + đủ 7 cổng guardrail + `npm run build -- --require-clean`), rồi mới chốt 1 commit nguyên tử trên `main`.

| Đợt | Trọng tâm | Phạm vi sửa chính | Migration / Suite | Tiêu chí nghiệm thu (Exit Criteria) |
| :--- | :--- | :--- | :--- | :--- |
| **Đợt 1 (P0 Khẩn cấp)** | Đóng 100% 16 lỗi P0 (XSS, phá khóa MCP, SSRF Push, PII Email, Double-spend X402, Race `pay-core`/Affiliate, Universal QR checkout, 4 crash `ReferenceError`, 5 lỗi tiền kích hoạt nổ 100%) | `_worker.ts`, `seo_entity_resolvers.ts`, `seller/index.ts`, `mcp_buyer_routes.ts`, `mcp_rpc_service.ts`, `web_push_vapid_service.ts`, `broadcast.ts`, `email_service.ts`, `billing_service.ts`, `seller_crypto_service.ts`, `pay-core.ts`, `gateway-init.ts`, `d1_core_commerce_service.ts`, `ProductCheckoutModal.tsx`, `d1_service.ts`, `GiveawaysView.tsx`, `NewsModule.tsx`, `CrawlerModule.tsx`, `adminDataService.ts`, `r2_digital_delivery_service.ts`, `product_trial_service.ts`, `seller_universal_qr_service.ts`, `deal_hunter_service.ts`, `shipping_carrier_service.ts` | Không migration (hoặc gộp index `uq_sbc_matched_tx` vào Đợt 3) + **Suite `#118`** | 16/16 kịch bản P0 có test tự động chặn tái diễn; `118/118` PASS; `0` lỗi TS tệp sửa/mới; `check:rule10 = 0`; `build --require-clean` PASS |
| **Đợt 2 (P1 Lõi, SQL D1, Auth & Checkout)** | Vá toàn bộ 4 lỗi cột SQL thật, 3 lỗi `DQS=0`, 3 luồng tài chính non-atomic, 9 lỗ hổng Auth/Session/RBAC/Routing (`x402-renew`, `X-Seller-Id`, `MARKETING→OWNER`, Passkey/JWT) và 7 lỗi thanh toán/Storefront (`X402_DIRECT` UI, `?gateway_return=`, `PublicStoreView`, `ShopeeCouponModal`, Antom, KBank OCR, plain-text ACK, `REMOTE_MCP`/`R2_FILE`) | `admin/store/products/[id]/codes.ts`, `upload-image.ts`, `marketing/trigger.ts`, `d1_settings_and_sync_service.ts`, `affiliate/catalog.ts`, `seller-ratings/moderate.ts`, `sync.ts`, `homepage-sections.ts`, `store/manage.ts`, `first-purchase/[id].ts`, `sponsored_slots_service.ts`, `seller-orders/index.ts`, `multi.ts`, `pay_core_reaper_service.ts`, `auth_service.ts`, `verify-email.ts`, `reset-password.ts`, `me.ts`, `ban.ts`, `store_api_service.ts`, `messaging_service.ts`, `AdminApp.tsx`, `seller_gateways_routes.ts`, `ch5_ch7_routes.ts`, `d1_backup_service.ts`, `passkey_routes.ts`, `webauthn_service.ts`, `ProductCheckoutModal.tsx`, `CartDrawerModal.tsx`, `PublicStoreView.tsx`, `ShopeeCouponModal.tsx`, `AuthModal.tsx`, `UserProfileModal.tsx`, `seller_alipay_service.ts`, `seller_gateway_shared.ts`, `seller_sepay_service.ts`, `verify-sepay.ts`, `verify-qr-slip.ts`, `x402-verify.ts` | **Suite `#119`** | Toàn bộ SQL đối chiếu `schema/d1_prod_schema.sql` qua `node:sqlite`; `119/119` PASS; `0` regression Auth/Checkout/RBAC |
| **Đợt 3 (P1/P2 Tích hợp, Hợp đồng FE↔BE & Migration `0112` Indexes/CI)** | Hoàn thiện tiền kích hoạt GHN/GHTK/Discord/Telegram/Sourcing/AI/SLA/Automation Center, sửa 100% hợp đồng FE↔BE Seller & Admin (`ApiKeys`, `crawl-article`, Unicode upload, `X-Seller-Id`, 5 bộ lọc giao dịch, `getAdminAuthHeaders` 7 module, `onShowToast` 9 module, `FirstPurchase`, `PlatformLeads`, `sourcing-bot` hash, vòng lặp re-fetch), đồng bộ **Migration `0112`** (8 composite/partial indexes + `uq_sbc_matched_tx`) và sửa CI Auto-Rollback + `verify-and-apply-d1-migrations.mjs` | `shipping_carrier_service.ts`, `webhooks/shipping/[carrier].ts`, `seller_discord_bot_service.ts`, `api/telegram/webhook.ts`, `seller_sourcing_bot_service.ts`, `ai-generate-image.ts`, `contract_sla_service.ts`, `billing-sweep.ts`, `automation/{status,test}.ts`, `notifications/settings.ts`, `mcp_seller_routes.ts`, `EventSchedulerModule.tsx`, `PrivateCodesModule.tsx`, `NewsModule.tsx`, `SellerR2ReleasesPanel.tsx`, `SellerProductEditorModal.tsx`, `SellerMessagesTab.tsx`, `SellerSponsoredManager.tsx`, `SellerPortalApp.tsx`, 5 payment panels, 7 admin auth files, 9 admin toast files, `0112_perf_indexes_and_x402_unique.sql`, `d1_prod_schema.sql`, `verify-and-apply-d1-migrations.mjs`, `ci-deploy-pages.yml`, `billing-sweep-cron.yml`, `d1-billing-guard-worker.ts`, `scam_risk_service.ts` | **Migration `0112`** (Bộ 3 đồng bộ D1) + **Suite `#120`** | `EXPLAIN QUERY PLAN` xác nhận `SEARCH ... USING INDEX` trên toàn bộ 8 truy vấn nóng; `verify-and-apply-d1-migrations.mjs` chạy 0 ghi lặp khi đã áp đủ; `120/120` PASS |
| **Đợt 4 (P2 Bảo mật Edge, SEO 6 Ngôn Ngữ, SW, i18n & Light Mode)** | Vá CORS `_worker.ts`, CSP Google/YouTube/Telegram 6 ngôn ngữ, `HEAD` & `/store?pkg=` Edge cache, `/api/notifications/subscribe`, Buyer MCP double-verify, `isPrivateIpv6` số học, HITL `payload_digest`, các lỗi tài chính P2 (`depositSepayD1`, `completeQrOrderD1`, `Setu`, `PayOS`, `SaaS Pro`, `escrow_service`, `withdraw.ts`, `warranty_hours`), `LanguageSeoHead` + SSR 6 ngôn ngữ, `public/sw.js`, dừng polling vô hạn, sửa `LanguageSelector` + 6 khóa i18n thiếu, nâng `UserProfileModal` lên Top Layer & sửa Light Mode + Escape ở toàn bộ modal Seller/Admin | `_worker.ts`, `html_security_headers.ts`, `public/_headers`, `agent_protocol_routes.ts`, `seo_entity_resolvers.ts`, `notifications/subscribe.ts`, `ssrf_service.ts`, `agent_hitl_service.ts`, `escrow_service.ts`, `withdraw.ts`, `LanguageSeoHead.tsx`, `public/sw.js`, `CartDrawerModal.tsx`, `PublicStoreView.tsx`, `AuthModal.tsx`, `authService.ts`, `dataService.ts`, `ProductDetailModal.tsx`, `UserProfileModal.tsx`, `UserWalletModal.tsx`, `LanguageSelector.tsx`, 6 gói locale `packs/`, 8 tệp Admin/Seller Light Mode & Modal Escape | **Suite `#121`** | `check:i18n = 0/0`, `check:locale-parity = 0`, `0` khóa i18n thiếu trên toàn `src/`, `th-*.js < 570 KiB`, `AdminApp < 600 KiB`, `121/121` PASS |
| **Đợt 5 (P3 Polish, Loại bỏ Native Dialogs, CSS Hygiene & Nợ TS `< 700`)** | Thay thế 36+ `window.confirm`/`alert`/`prompt` bằng `ConfirmModal`/`AccessibleModalShell`/`onShowToast`, bọc `@layer` trong `src/index.css`, giữ preloader EN, đồng bộ tiền tệ `PublicStoreView`, sửa 12 lỗi P3 backend (password `.trim()`, `avatar_url`, `admin/history.ts`, `/api/mcp/stores/` rate-limit, crawler timeout, PEM VAPID, MoMo `"0"`, Alipay CN ping, xóa `orderService.ts` & dead code), và siết `tsc-baseline.json` từ `814 → < 700` | 18 tệp UI chứa native dialogs, `src/index.css`, `index.html`, `storefront-{zh,th,lo,ru}.json`, `FirstPurchaseModule.tsx`, `LuckyWheelAdminManager.tsx`, `TelegramModule.tsx`, 5 tệp auth, `admin/history.ts`, `edge_rate_limit_service.ts`, `sync_crawler_actions_service.ts`, `web_push_vapid_service.ts`, `seller_momo_service.ts`, `seller_alipay_service.ts`, `sync_repair_and_maintenance_service.ts`, xóa `orderService.ts`, `scripts/tsc-baseline.json` | **Suite `#122`** | `0` lời gọi `window.confirm/alert/prompt` toàn repo; `tsc-baseline < 700`; `122/122` PASS; `build --require-clean` PASS & `git push origin main` |

---

## Quyết Định Cần Bạn Xác Nhận Trước Khi Tôi Thực Thi Sửa Lỗi

1. **Phạm vi thực hiện**: Bạn muốn tôi triển khai **trọn gói cả 5 Đợt trong 1 lần** (mỗi Đợt 1 commit nguyên tử + kiểm thử 3 vòng như lần trước), hay chỉ chạy trước **Đợt 1 + Đợt 2 (P0 + P1 lõi)**?
2. **Chính sách URL tiếng Anh (`/en/*` so với `/` không tiền tố)** ở lỗi SEO `[P2-06]`: Bạn ưu tiên **(a — Khuyên dùng)** `301` `/en/* → /*` và chỉ liệt kê URL gốc không tiền tố cho EN trong `sitemap.xml` (chuẩn 100% Google canonical & self-referencing hreflang), hay **(b)** giữ nguyên `/en/*` độc lập với `hreflang="en"` trỏ vào `/en/*` (bỏ đoạn `replaceState` cắt `/en/` trong `LanguageContext.tsx`)?
3. **Nâng cấp `UserProfileModal` lên Top Layer `<dialog>` (`AccessibleModalShell`)** ở Đợt 4: Xác nhận cho phép chuyển sang Top Layer (chấm dứt triệt để việc header `z-[70]` đè lên modal và cắt đỉnh, đồng thời sửa Light Mode tương phản cao) và cập nhật các assertion cũ nếu có trên `z-[68]`?
