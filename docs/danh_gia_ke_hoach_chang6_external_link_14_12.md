# Đánh Giá Kế Hoạch Kỹ Thuật Chặng 6 (`EXTERNAL_LINK` — Liên Kết Sàn Ngoài) Đối Chiếu Mã Nguồn 47-Web

> **Ngày đánh giá:** `14/12/2026`  
> **Đối tượng rà soát:** Bản đề xuất *KẾ HOẠCH KỸ THUẬT CHẶNG 6 (v1.0 — Bản Độc Lập)* đối chiếu trực tiếp với mã nguồn & schema thật (`schema/d1_prod_schema.sql`, `functions/_worker.ts`, `functions/services/*`, `functions/api/*`, `src/components/*`, `src/locales/*`).

---

## 1. Kết Luận Nhanh

- **Về hướng đi sản phẩm & bảo mật tổng thể: RẤT TỐT & KHẢ THI.**
  - Ý tưởng mở `EXTERNAL_LINK` (Shopee, Amazon, TikTok Shop, Lazada, Tiki, Gumroad, Steam...), giữ `0` thư viện ngoài, chống Open Redirect bằng định danh `GET /api/out/:productId` (không nhận `?url=`), chặn shortlink mù `bit.ly` / subdomain spoof `shopee.vn.evil.com`, kiểm `ISSUE-410`/`ISSUE-424`, giữ nguyên **17 tab Seller Portal** và dịch đủ **6 ngôn ngữ trong `src/locales/`** (`vi`, `en`, `zh`, `th`, `lo`, `ru` đã xác thực có thật trên repo) là rất sát với kiến trúc của `47-web`.
- **Trạng thái bản v1.0 hiện tại: CẦN VÁ `6` ĐIỂM LỆCH MÃ NGUỒN & `4` BẪY VẬN HÀNH TRƯỚC KHI GIAO ANTI CODE.**
  - Nếu giao nguyên bản v1.0 cho Anti thực thi, hệ thống sẽ gặp **lỗi compile sai đường dẫn hàm SSRF**, **100% link `/api/out/:id` trả `404`** (do sai tên trạng thái sản phẩm `'ACTIVE'` vs `'APPROVED'`), sản phẩm bị **chìm xuống đáy trang hoặc báo hết hàng** vì cơ chế `stock_quantity = 0` trong `d1_service.ts`/`dataService.ts`, và **bỏ sót cửa đặt đơn thật (`seller-orders/multi.ts`, `cart/index.ts`)**.

---

## 2. 6 Điểm Lệch Trực Tiếp Với Mã Nguồn & Schema Thật Của `47-web`

### Lệch 1 (P0 — Gãy `404` Toàn Bộ): Sản phẩm trên `47-web` dùng `status = 'APPROVED'`, KHÔNG PHẢI `'ACTIVE'`
- **Trong Chặng 6 v1.0:** Viết tới 5–6 vị trí là *"sản phẩm `status = 'ACTIVE'`"* (Phần II.2, Phần II.3, Tầng 2, Tầng 3, Mẫu 9A, Mẫu 9B).
- **Thực tế mã nguồn:**
  - `schema/d1_prod_schema.sql` (`L1669`): `seller_products.status` mặc định `'PENDING_REVIEW'`, khi duyệt chuyển thành **`'APPROVED'`** (`functions/api/seller/products/index.ts#L386`, `functions/api/products/[id].ts#L29`, `functions/api/stores/[slug]/products.ts#L78`, `functions/services/d1_service.ts#L8023`).
  - `'ACTIVE'` (cùng `'TRIAL'`) là trạng thái của bảng gian hàng **`sellers`**, không phải `seller_products`.
- **Cách vá:** Sửa toàn bộ truy vấn sản phẩm công khai, `/api/out/:productId`, Storefront và test sang **`UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL`**; đồng thời thống nhất điều kiện shop ở cả Storefront lẫn `/api/out/:id` là **`UPPER(s.status) IN ('ACTIVE', 'TRIAL') AND COALESCE(s.fraud_banned, 0) = 0 AND COALESCE(s.is_vacation, 0) = 0`**.

### Lệch 2 (P0 — Lỗi Biên Dịch): Sai tên tệp xuất hàm `validateOutboundHttpsUrlWithDns`
- **Trong Chặng 6 v1.0:** Ghi `validateOutboundHttpsUrlWithDns (ssrf_service.ts)`.
- **Thực tế mã nguồn:**
  - `functions/services/ssrf_service.ts` (`L235`, `L279`) chỉ export **`isSafeExternalUrl`** và **`resolveAndValidateHostDns`**.
  - Hàm **`validateOutboundHttpsUrlWithDns`** nằm ở **`functions/services/supplier_connector_service.ts` (`L283`)** — và lưu ý hàm này hiện cho phép thêm cổng `8443`, nên `external_link_service.ts` vẫn phải siết thêm `url.port === '' || url.port === '443'` sau khi gọi (hoặc dùng trực tiếp `isSafeExternalUrl` + `resolveAndValidateHostDns` từ `ssrf_service.ts`).

### Lệch 3 (P0 — Thiếu Tệp Nguồn Mặt Tiền & Bẫy `fulfillment_mode` / Tồn Kho `= 0`)
- **Thực tế mặt tiền Storefront:**
  - Trang chủ lấy danh mục thật qua **`/api/sync-lite` → `loadAllStoreProductsD1`** (`functions/services/d1_service.ts#L7881–8029`, xác nhận tại `src/components/mall/UniversalMallView.tsx#L652`), KHÔNG lấy từ `/api/products`. Kế hoạch v1.0 bỏ sót hoàn toàn `d1_service.ts`, `functions/api/stores/[slug]/products.ts`, `functions/api/products/index.ts#L161–201`, `functions/api/products/[id].ts#L79–85`, `src/components/seller/SellerProductEditorModal.tsx#L137–140`, `src/components/seller/SellerCenterView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductDetailModal.tsx#L471–473` và `src/services/dataService.ts#L3157–3162`.
  - Bảng `seller_products` đang dùng cột **`fulfillment_mode`** (`AUTO_VAULT | WEBHOOK | MANUAL_SERVICE | SHIPPING`), còn `delivery_mode` nằm ở `seller_product_digital_configs` và hầu hết câu query mặt tiền (`d1_service.ts`, `stores/[slug]/products.ts`, `products/index.ts`, `products/[id].ts`) **chưa JOIN `seller_product_digital_configs`**.
  - `functions/services/search_service.ts` (`L217–253`) hiện mới truy vấn bảng `store_products`, chưa truy vấn `seller_products`.
- **Rủi ro kép:**
  1. Nếu chỉ lưu `'EXTERNAL_LINK'` vào `seller_product_digital_configs.delivery_mode`, toàn bộ query mặt tiền sẽ không nhận diện được (hoặc buộc phải `LEFT JOIN` thêm ở các query nóng).
  2. Tất cả các query mặt tiền đều tính tồn kho từ `seller_codes WHERE status = 'IN_STOCK'`, đồng thời `src/services/dataService.ts` (`L3157–3162`) **tự động sắp xếp sản phẩm `stock_quantity = 0` xuống cuối danh sách**!
- **Cách vá:**
  1. Lưu đồng bộ **`seller_products.fulfillment_mode = 'EXTERNAL_LINK'`** cùng **`seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`** (khớp cách `SellerProductEditorModal.tsx#L300–332` đang gửi cả 2 trường).
  2. Cập nhật biểu thức `CASE` tính `stock_quantity` / `in_stock_count` ở `d1_service.ts`, `products/index.ts`, `products/[id].ts`, `stores/[slug]/products.ts` (hoặc gán cờ `is_external_link: true` để `dataService.ts` và UI không xếp loại "Hết hàng").
  3. **Tối ưu Lean Step 4 (`/api/sync-lite`):** **KHÔNG** đưa `external_url` thô (có thể dài vài trăm ký tự UTM) vào payload `/api/sync-lite` (đang tối ưu ~`49 KB`); mặt tiền chỉ cần `fulfillment_mode`, `external_platform`, `external_domain`, `outbound_click_count` và dẫn thẳng link tới `/api/out/${product.id}`.

### Lệch 4 (P0 — Sai Tên Endpoint Đặt Đơn & Bỏ Sót Giỏ Hàng / Affiliate Resell)
- **Trong Chặng 6 v1.0:** Chỉ ghi chung chung chặn ở `POST /api/orders` và Buyer MCP.
- **Thực tế mã nguồn:**
  - `functions/api/orders/create.ts` chỉ xử lý bảng legacy `store_products` khi bật ví sàn.
  - Cổng tạo đơn thật cho `seller_products` ở chế độ Non-Custodial hiện tại là **`functions/api/seller-orders/multi.ts`** (`L385`, checkout trực tiếp SePay/MoMo/Crypto/Alipay) và **`functions/api/seller-orders/index.ts`** (`L230`).
  - Ngoài ra còn 3 luồng phải chặn cứng cho `EXTERNAL_LINK`:
    - **`functions/api/cart/index.ts`** & **`functions/api/cart/sync.ts`**: Không cho thêm / giữ sản phẩm `EXTERNAL_LINK` trong giỏ hàng.
    - **`functions/api/seller/products/[id]/resell.ts`** (`L40`): Cấm chủ shop bật `resell_enabled = 1` (bán lại ăn chia liên shop) trên sản phẩm `EXTERNAL_LINK`.
    - **`functions/api/seller/deal-hunter/offers.ts`**: Cấm đưa `EXTERNAL_LINK` vào săn deal/giảm giá nội sàn.

### Lệch 5 (Xung Đột `price_core <= 0` & Bộ Lọc AI Tự Duyệt `gemini_ai_service.ts`)
- **Thực tế mã nguồn:**
  - `functions/api/seller/products/index.ts` (`L186–192`), `[id].ts` (`L204–211`) và `runDeterministicProductRules` (`functions/services/gemini_ai_service.ts#L1515`) đều trả `400` / `hardReject` nếu `price_core <= 0`.
  - Nếu giao diện đổi thành *"Giá hiển thị tham khảo"* mà cho phép để trống/`0`, API sẽ lỗi nếu không xử lý rõ. (Khuyến nghị giữ bắt buộc nhập giá tham khảo `> 0`, hoặc nới riêng cho `EXTERNAL_LINK`).
- **Xung đột AI tự duyệt (`gemini_ai_service.ts#L1463`):** Mô tả sản phẩm `EXTERNAL_LINK` nếu viết câu kiểu *"mua ngoài"*, *"không qua sàn"* sẽ dính rule `OFF_PLATFORM_LURE`; ngoài ra AI moderation cho shop `TRIAL` cần được truyền rõ ngữ cảnh `fulfillment_mode === 'EXTERNAL_LINK'` để không tự từ chối oan vì lý do dẫn khách ra sàn ngoài.

### Lệch 6 (Tính Độc Lập Với Chặng 5 & Thiếu `bumpCatalogEpoch` Khi Admin Khóa Shop)
- **Chưa độc lập hẳn khỏi Chặng 5:** Mẫu 9A & 9B nhắc `R2_FILE` (Đợt 5.1) và `Hybrid Search @cf/baai/bge-m3` (Đợt 5.3). Nếu triển khai Chặng 6 **trước** Chặng 5, Anti cần xử lý mềm (không giả định cột/bảng hoặc `hybrid_search_service.ts` đã tồn tại).
- **Lỗ hổng cache khi Admin khóa shop:** `functions/api/admin/sellers/[id]/suspend.ts` (khóa shop `SUSPENDED` / `fraud_banned = 1`) và `unsuspend.ts` hiện **chưa gọi `bumpCatalogEpoch(env.DB)`** (khác với `quotas.ts#L201`). Nếu `/api/out/:productId` tin cache `caches.default` theo `catalogEpoch`, shop bị Admin khóa xong link `/api/out/:id` vẫn tiếp tục `302` tới khi có giao dịch khác làm tăng epoch! Cần bổ sung `bumpCatalogEpoch(env.DB)` vào `suspend.ts`, `unsuspend.ts` và `admin/seller-products/[id]/reject.ts`.

---

## 3. 4 Bẫy Kỹ Thuật & An Ninh Cần Khóa Chặt Thêm

1. **Bẫy 1 — Giải shortlink `s.shopee.vn` / `vt.tiktok.com` / `amzn.to` hay bị anti-bot chặn IP Cloudflare Workers:**
   - Các CDN lớn (Shopee, TikTok, Amazon) thường trả `403 Forbidden`, trang HTML thử thách hoặc JS redirect đối với IP từ Cloudflare Workers khi gọi `fetch` trực tiếp từ server.
   - **Cách vá:** Với tập shortlink **chính chủ đã định danh** (`OFFICIAL_MARKETPLACE_SHORTENERS`: `s.shopee.vn`, `shp.ee`, `amzn.to`, `vt.tiktok.com`...), chỉ chặn cứng `400` nếu server nhận được `30x Location` trỏ sai sàn khác hoặc vi phạm SSRF; còn nếu đầu kia chặn IP Workers (`403` / timeout `2500ms` / không có header `Location`), hãy cho phép giữ nguyên link chính chủ (nhưng lưu `external_domain` là domain shortlink chính chủ) thay vì làm tịt nút đăng của Seller!
2. **Bẫy 2 — Bot Preview / Prefetch làm phình ảo `outbound_click_count` & `Referrer-Policy`:**
   - Khi chia sẻ link lên Telegram/Zalo/Facebook hoặc trình duyệt preload/HEAD request, `/api/out/:productId` sẽ bị gọi tự động. Cần **không tăng `outbound_click_count`** nếu `method === 'HEAD'`, có header `Sec-Purpose: prefetch` / `Purpose: prefetch`, hoặc `User-Agent` khớp bot (`bot|crawler|spider|preview|facebookexternalhit|TelegramBot|ZaloBot|curl`).
   - Nên đổi header từ `Referrer-Policy: no-referrer-when-downgrade` sang **`Referrer-Policy: strict-origin`** hoặc **`origin`** để không làm lộ đường dẫn ID nội bộ `/api/out/<id>` sang trang ngoài.
   - Về `resolveEdgeGeoLanguageRedirect` (`functions/_worker.ts#L2716`): các route `/api/*` vốn đã trả response và thoát trước dòng `L2678`, nên chỉ cần đăng ký `GET /api/out/:productId` trước `L2678` là tự động không bị redirect Geo-IP.
3. **Bẫy 3 — Lạm dụng `OTHER_EXTERNAL` (Phishing / Malware) & Spam link Affiliate từ shop `DORMANT`/`TRIAL`:**
   - Mở `OTHER_EXTERNAL` cho *"mọi tên miền HTTPS hợp lệ"* tiềm ẩn nguy cơ kẻ xấu tạo shop `TRIAL` để rải link trang giả mạo / file `.exe`.
   - **Cách vá tận dụng hạ tầng sẵn có:**
     1) **Tái sử dụng ngay [`functions/services/scam_risk_service.ts`](../functions/services/scam_risk_service.ts)** (`ScamIdType = 'DOMAIN'`, `lookupIdentifierRisk`): tự động quét tên miền ngoài của `EXTERNAL_LINK` đối chiếu CSDL cảnh báo lừa đảo NCSC/VNeID sẵn có của sàn!
     2) **Khóa duyệt thủ công cho `OTHER_EXTERNAL`:** Mọi sản phẩm `OTHER_EXTERNAL` bắt buộc khởi tạo ở trạng thái **`PENDING_REVIEW`** (kể cả khi `sellers.status === 'ACTIVE'`), chỉ hiển thị sau khi Admin duyệt; đồng thời giới hạn hoặc kiểm soát chặt hạn mức số sản phẩm `EXTERNAL_LINK` đối với shop chưa kích hoạt đầy đủ (`TRIAL`/`DORMANT`).
4. **Bẫy 4 — Kiểm tra đồng bộ `is_paused` & `deleted_at`:**
   - Toàn bộ `/api/out/:productId`, `/api/stores/:slug/products`, `d1_service.ts` phải kiểm cả `COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL` để nút tạm ẩn của Seller ngắt chuyển hướng ngay (kèm `bumpCatalogEpoch` khi pause/unpause).

---

## 4. Khuyến Nghị Tiếp Theo

Kế hoạch Chặng 6 có cấu trúc rất rõ ràng và đi đúng hướng; chỉ cần chỉnh lại `6` điểm lệch mã nguồn (đặc biệt là **`status = 'APPROVED'`**, **`loadAllStoreProductsD1`**, **`fulfillment_mode`**, **`seller-orders/multi.ts`**, và **đúng đường dẫn hàm SSRF**) cùng `4` lớp phòng thủ ở Mục 3 là có thể đưa vào **Mẫu 9A / 9B** để Anti chạy mượt ngay.

---

## 5. Phúc Thẩm Bản Chặng 6 `v1.1 Final` (Đạt Chuẩn ~97% — Còn 4 Vi Chỉnh Nhỏ Khi Giao Anti)

Bản **`v1.1 Final`** vừa cập nhật đã xử lý gần như trọn vẹn toàn bộ 6 điểm lệch mã nguồn và 4 bẫy vận hành ở Mục 2–3 (`status = 'APPROVED'`, `ssrf_service.ts`, `scam_risk_service.ts`, giữ `price_core > 0` + giữ `stock_quantity = 0` không bịa `999`, khóa `resell`/`deal-hunter`, giữ `/api/sync-lite` ~49 KB, lọc bot prefetch, `Referrer-Policy: strict-origin`, `bumpCatalogEpoch`, fallback shortlink `403`, duyệt tay `OTHER_EXTERNAL` & `TRIAL`).

Khi kiểm tra sâu tới tận chữ ký hàm & dòng code của từng tệp được nhắc trong `v1.1 Final`, còn **4 chi tiết kỹ thuật nhỏ** nên chỉnh nốt để Anti khỏi vấp lỗi compile hoặc bug âm thầm:

1. **Sai chữ ký gọi `lookupIdentifierRisk` & bẫy `PEPPER_SALT` (`functions/services/scam_risk_service.ts#L1963–1982`):**
   - Bản `v1.1` viết `lookupIdentifierRisk(env.DB, 'DOMAIN', candidateHost)` (3 tham số rời).
   - Thực tế `lookupIdentifierRisk` nhận **1 object duy nhất** `{ db: env.DB, env, idType: 'DOMAIN', rawValue: candidateHost }` VÀ dòng `L1973` gọi `requirePepperSalt(params.env)` — sẽ ném lỗi `ScamRiskConfigError` nếu thiếu `PEPPER_SALT` (< 16 ký tự, ví dụ khi chạy unit test cục bộ). Cần kiểm tra `if (isPepperSaltConfigured(env))` trước khi gọi (hoặc truyền `PEPPER_SALT` trong test harness).
2. **Sai tên route/file thêm sản phẩm vào giỏ (`functions/api/cart/items/index.ts`, không phải `POST /api/cart/index.ts`):**
   - Trong repo, [`functions/api/cart/index.ts`](../functions/api/cart/index.ts) chỉ phục vụ `GET` và `DELETE` (kèm `loadLiveProductsMap` `L50`). Route **`POST` thêm vào giỏ thật là `functions/api/cart/items/index.ts`** (và `PUT /api/cart/items/[id]` tại `functions/api/cart/items/[id].ts`). Cần ghi đúng `cart/items/index.ts` & `cart/items/[id].ts` vào danh sách điểm chạm + kiểm tra lọc trong `loadLiveProductsMap`.
3. **Bẫy tên biến `fulfillment_mode` (snake_case) trong `src/services/dataService.ts#L3150–3166`:**
   - Mẫu 9B nhắc kiểm `fulfillmentMode === 'EXTERNAL_LINK'` trong `dataService.ts`, nhưng `getStoreProducts()` (`L3150–3156`) đang giữ nguyên các trường **snake_case** từ `/api/sync-lite` (`...p`, `stock_quantity`, `created_at`). Trong `.sort()` (`L3157–3162`) phải kiểm `String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'` để tránh điều kiện `undefined` đẩy nhầm sản phẩm sàn ngoài xuống cuối danh sách. Ngoài ra ở [`SellerProductEditorModal.tsx`](../src/components/seller/SellerProductEditorModal.tsx#L137-L140), khi mở form sửa sản phẩm cũ nhớ khôi phục đúng mode `'EXTERNAL_LINK'` + nạp lại `external_url`.
4. **Thêm 2 vị trí SQL/Epoch phụ còn sót trong `d1_service.ts` & `approve.ts`:**
   - Trong `loadAllStoreProductsD1` (`functions/services/d1_service.ts`), ngoài query chính `L7955–8029` còn có **query fallback thứ 2** ở `L8147–8158` — cần bổ sung đồng thời `fulfillment_mode`, `external_platform`, `external_domain` ở cả hai chỗ.
   - Tệp `functions/api/admin/seller-products/[id]/approve.ts` hiện cũng **chưa gọi `bumpCatalogEpoch(env.DB)`** — bổ sung cùng với `reject.ts`, `suspend.ts`, `unsuspend.ts` để sản phẩm `OTHER_EXTERNAL` hoặc `TRIAL` vừa được Admin bấm duyệt sẽ lên ngay mặt tiền và chạy được `/api/out/:id` ngay lập tức.

---

## 6. Kết Luận Phúc Thẩm Cuối Cùng (Bản Chặng 6 `v1.2 Final` Lúc `13:04`): **OK — ĐẠT CHUẨN 100% GOLD MASTER**

Bản **`v1.2 Final`** đã xử lý triệt để **cả 4 vi chỉnh** ở Mục 5 (và bổ sung thêm cơ chế xóa sạch `external_* = NULL` khi Seller chuyển sản phẩm từ `EXTERNAL_LINK` quay về mode giao nội sàn):
- Đã sửa đúng chữ ký 1-object cho `lookupIdentifierRisk` (`scam_risk_service.ts#L1963–1982`) kèm guard `isPepperSaltConfigured(env)` *(mẹo nhỏ cho Anti khi code: kiểm tra `risk.reports.some(r => r.status === 'ACTIVE' && Number(r.report_count || 0) > 0)` vì kết quả trả về dạng `{ reports, linked_shops, overrides }` tại `L2022–2031`)*.
- Đã trỏ đúng toàn bộ bộ 4 tệp giỏ hàng thực tế (`cart/items/index.ts`, `cart/items/[id].ts`, `cart/sync.ts`, `cart/index.ts#L50`).
- Đã xử lý đúng `snake_case` + `camelCase` trong `src/services/dataService.ts#L3150–3166`, khôi phục state trong `SellerProductEditorModal.tsx#L137–140` khi sửa sản phẩm cũ, bổ sung cả 2 câu SQL trong `loadAllStoreProductsD1` (`d1_service.ts`) và đủ 4 route Admin `bumpCatalogEpoch` (`approve.ts`, `reject.ts`, `suspend.ts`, `unsuspend.ts`).

-> Bản `v1.2 Final` đã **hoàn hảo để lưu thành `docs/PLAN_CH6_EXTERNAL_LINKS.md`** và giao cho Anti chạy bất cứ lúc nào (hoàn toàn độc lập với thứ tự của Chặng 2–5).


