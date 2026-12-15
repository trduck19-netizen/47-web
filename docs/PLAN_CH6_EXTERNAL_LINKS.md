# KẾ HOẠCH KỸ THUẬT CHẶNG 6 (v1.2 Final — Gold Master 100% Sau Phúc Thẩm Vòng 2): Sản Phẩm Gắn Liên Kết Sàn Ngoài & Tự Động Phân Loại Nguồn (`EXTERNAL_LINK`) Cho 47-Web

**Dự án:** `trduck19-netizen/47-web` (*Pine Universal Mall* — `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin`)
**Phiên bản:** `v1.2 Final` (Đạt **100% Gold Master** sau 2 vòng đối chiếu tới từng chữ ký hàm & dòng mã nguồn thật ngày `14/12/2026`)
**Đặc tính triển khai:** **Độc lập 100% thứ tự** — chạy mượt ngay trên mã nguồn hiện tại (trước hoặc sau Chặng 2–5 đều `0` lỗi biên dịch), `0` thư viện npm ngoài, giữ `dist/_worker.js` dưới `8.20 MiB` và giữ payload `/api/sync-lite` gọn nhẹ ~`49 KB`.

## Quy Tắc Bắt Buộc Khi Triển Khai Trên Repo `47-web`

1. **Sạch Working Tree (`ISSUE-414`):** Trước khi chạy Đợt 6.1 hoặc Đợt 6.2, kiểm tra `git status --short` đảm bảo `DIRTY_FILES=0`.
2. **Ngân sách Bundle & Lean Sync Payload:**
   - Giữ `dist/_worker.js` dưới ngưỡng cảnh báo `8.20 MiB` (trần cứng `10.00 MB` theo `scripts/check-lean-budgets.cjs`), dùng thuần Web `URL` API và `fetch` gốc (`0` SDK ngoài, tổng mã mới dưới `10 KB`).
   - **Bảo toàn Lean Step 4 (`/api/sync-lite` ~`49 KB`):** Tuyệt đối **KHÔNG** nhúng `external_url` thô vào payload công khai của `/api/sync-lite`, `loadAllStoreProductsD1` (cả query chính lẫn query fallback), `/api/products` hay `/api/stores/:slug/products`. Mặt tiền công khai chỉ nhận `fulfillment_mode`, `external_platform`, `external_domain` và trỏ nút mua tới `/api/out/${product.id}` (chỉ API riêng của chủ shop `GET /api/seller/products*` và Admin mới trả `external_url` đầy đủ để mở form chỉnh sửa).
3. **Tuân thủ các bất biến bảo mật, D1 & UI của dự án:**
   - `ISSUE-410`: Mọi lệnh `CREATE INDEX` trong migration phải tách thành câu lệnh riêng sau `ALTER TABLE`, đồng thời cập nhật đồng bộ `schema/d1_prod_schema.sql`.
   - `ISSUE-424`: Trên toàn bộ route có phân quyền (`/api/seller/*`, `/api/admin/*`, `/api/cart/*`), luôn chạy kiểm tra Auth/RBAC (`401` / `403`) **TRƯỚC** mọi kiểm tra tính năng hoặc trả lỗi `409 EXTERNAL_LISTING_REDIRECT_ONLY`.
   - Bảo toàn đúng **17 tab Kênh Người Bán** (`ALL_SELLER_TABS.length === 17` trong `scripts/tests/test_seller_portal_standalone.ts`).
4. **Đa ngôn ngữ (6 locales) & Kiểm chứng giao diện thực tế:**
   - Khai báo đủ khóa dịch cho cả **6 ngôn ngữ có sẵn trong `src/locales/`** (`vi`, `en`, `zh`, `th`, `lo`, `ru`), đạt `0` lỗi `npm run check:i18n`.
   - Kiểm chứng trực quan bằng **Chrome DevTools MCP** ở cả Desktop `1366×768` & Mobile `390×844`, trên `/` (VI) và `/en/` (EN) (`scripts/verify-visual-cdp.mjs`).
   - Chạy đủ toàn bộ `83+` bộ test qua `npm run test:quiet` trước khi chốt mỗi Đợt.

## Phần I. Bảng Quy Tắc Tự Động Nhận Diện & Phân Loại Sàn Ngoài

Hệ thống lưu đồng bộ **`seller_products.fulfillment_mode = 'EXTERNAL_LINK'`** VÀ **`seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`** (khớp hợp đồng dữ liệu kép của `src/components/seller/SellerProductEditorModal.tsx#L300–332`). Khi Seller chỉnh sửa một sản phẩm cũ chuyển **từ `EXTERNAL_LINK` quay ngược về chế độ giao nội sàn** (`AUTO_VAULT`, `WEBHOOK`, `MANUAL_SERVICE`, `SHIPPING`...), Backend bắt buộc **xóa sạch `external_url = NULL, external_platform = NULL, external_domain = NULL`** để thẻ sản phẩm không bị lưu bóng huy hiệu sàn ngoài cũ.

Bộ nhận diện sàn dùng chung hàm đối chiếu chính xác hậu tố tên miền (`host === domain || host.endsWith('.' + domain)`) ở cả Frontend (`0ms` preview) và Backend (nguồn sự thật duy nhất khi ghi D1):

| Mã sàn (`external_platform`) | Tên hiển thị | Tên miền gốc chấp nhận | Shortlink chính chủ (`OFFICIAL_MARKETPLACE_SHORTENERS`) | Chính sách duyệt & Hiển thị |
| :--- | :--- | :--- | :--- | :--- |
| `SHOPEE` | Shopee | `shopee.vn`, `shopee.sg`, `shopee.co.th`, `shopee.com.my`, `shopee.ph`, `shopee.tw`, `shopee.com.br`, `shopee.co.id` | `shp.ee`, `s.shopee.vn`, `vn.shp.ee` | Theo luồng chuẩn shop `ACTIVE` (shop `TRIAL` qua `PENDING_REVIEW`); mở tab mới giữ nguyên ref affiliate |
| `AMAZON` | Amazon | `amazon.com`, `amazon.co.jp`, `amazon.co.uk`, `amazon.de`, `amazon.sg`, `amazon.ca`, `amazon.com.au` | `amzn.to`, `a.co` | Theo luồng chuẩn; mở tab mới dẫn tới sản phẩm Amazon |
| `TIKTOK_SHOP` | TikTok Shop | `tiktok.com`, `shop.tiktok.com` | `vt.tiktok.com`, `vm.tiktok.com` | Theo luồng chuẩn; mở tab mới dẫn tới TikTok Shop |
| `LAZADA` | Lazada | `lazada.vn`, `lazada.sg`, `lazada.co.th`, `lazada.com.my`, `lazada.com.ph`, `lazada.co.id` | `s.lazada.vn`, `lzd.co` | Theo luồng chuẩn; mở tab mới dẫn tới Lazada |
| `TIKI` | Tiki | `tiki.vn` | `ti.ki` | Theo luồng chuẩn; mở tab mới dẫn tới Tiki |
| `ALIEXPRESS` | AliExpress | `aliexpress.com`, `vi.aliexpress.com` | `s.click.aliexpress.com`, `a.aliexpress.com` | Theo luồng chuẩn; mở tab mới dẫn tới AliExpress |
| `EBAY` | eBay | `ebay.com`, `ebay.co.uk`, `ebay.de`, `ebay.com.au` | `ebay.to` | Theo luồng chuẩn; mở tab mới dẫn tới eBay |
| `ETSY` | Etsy | `etsy.com` | `etsy.me` | Theo luồng chuẩn; mở tab mới dẫn tới Etsy |
| `GUMROAD` | Gumroad | `gumroad.com` (bao gồm `*.gumroad.com`) | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Gumroad |
| `LEMON_SQUEEZY` | Lemon Squeezy | `lemonsqueezy.com` (bao gồm `*.lemonsqueezy.com`) | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Lemon Squeezy |
| `STEAM` | Steam | `store.steampowered.com` | `s.team` | Theo luồng chuẩn; mở tab mới dẫn tới Steam |
| `GOOGLE_PLAY` | Google Play | `play.google.com` | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Google Play |
| `APP_STORE` | App Store | `apps.apple.com` | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Apple App Store |
| `OTHER_EXTERNAL` | Web ngoài | Tên miền HTTPS cổng `443` ngoài danh sách đen & sạch trên `scam_risk_service.ts` | *(Cấm shortlink mù)* | **Bắt buộc `PENDING_REVIEW` (Admin duyệt tay)** kể cả shop `ACTIVE`; khách bấm hiện hộp nhắc tên miền 1 chạm |

**Danh sách chặn cứng dịch vụ rút gọn mù bên thứ 3 (`BLIND_SHORTENER_HOSTS`):**
`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl`. Khi gặp các host này, API trả ngay `400 BLIND_SHORTENER_NOT_ALLOWED`.

## Phần II. Toàn Bộ Chốt Kỹ Thuật Khớp 100% Chữ Ký Hàm & Dòng Mã Nguồn Thật

### 1. Trạng Thái `seller_products.status = 'APPROVED'` & Đồng Bộ Đủ 4 Cổng `bumpCatalogEpoch`
- **Khớp schema thật (`schema/d1_prod_schema.sql#L1669`):** Toàn bộ truy vấn hiển thị sản phẩm công khai và cổng `GET`/`HEAD /api/out/:productId` thống nhất kiểm tra:
  - Trên `seller_products sp`: **`UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL`**.
  - Trên `sellers s`: **`UPPER(s.status) IN ('ACTIVE', 'TRIAL') AND COALESCE(s.fraud_banned, 0) = 0 AND COALESCE(s.is_vacation, 0) = 0 AND s.deleted_at IS NULL`**.
- **Đủ toàn bộ điểm làm mới `catalogEpoch` (0 độ trễ cache hai chiều Duyệt / Khóa):**
  - Bổ sung gọi `await bumpCatalogEpoch(env.DB)` vào đủ **4 route Admin**:
    1. `functions/api/admin/seller-products/[id]/approve.ts` *(để sản phẩm `OTHER_EXTERNAL` hoặc `TRIAL` vừa được Admin bấm duyệt hiện ngay lên mặt tiền và mở tức thì `/api/out/:id` không bị vướng cache `404` cũ)*
    2. `functions/api/admin/seller-products/[id]/reject.ts`
    3. `functions/api/admin/sellers/[id]/suspend.ts`
    4. `functions/api/admin/sellers/[id]/unsuspend.ts`
  - Và gọi `await bumpCatalogEpoch(env.DB)` khi tạo/sửa/đổi `is_paused`/xóa mềm sản phẩm tại `functions/api/seller/products/index.ts` & `functions/api/seller/products/[id].ts`.

### 2. Chữ Ký Chuẩn `ssrf_service.ts`, Guard `isPepperSaltConfigured` Cho `scam_risk_service.ts` & Fallback Shortlink `403`
- **SSRF đúng module lõi:** Import trực tiếp **`isSafeExternalUrl`** (`L235`) và **`resolveAndValidateHostDns`** (`L279`) từ **`functions/services/ssrf_service.ts`**, khóa cứng `url.protocol === 'https:' && (url.port === '' || url.port === '443')`, cấm `username`/`password`, cấm IP trần/localhost và chặn toàn bộ domain thuộc sàn (`*.pages.dev`, `codegame.shop`).
- **Đúng chữ ký 1-object của `lookupIdentifierRisk` kèm guard `PEPPER_SALT` (`functions/services/scam_risk_service.ts#L1963–1982`):**
  - Hàm `lookupIdentifierRisk` trong mã nguồn thật nhận **1 object duy nhất** và dòng `L1973` gọi `requirePepperSalt(params.env)` (ném `ScamRiskConfigError` nếu môi trường chưa đặt `PEPPER_SALT` từ 16 ký tự trở lên, ví dụ trong các unit test không cấu hình biến này).
  - Do đó `external_link_service.ts` **BẮT BUỘC** gọi qua guard chuẩn:
    ```ts
    if (isPepperSaltConfigured(env)) {
      const risk = await lookupIdentifierRisk({
        db: env.DB,
        env,
        idType: 'DOMAIN',
        rawValue: candidateHost,
      });
      // Nếu phát hiện domain lừa đảo đã xác nhận / rủi ro cao -> trả 400 SCAM_DOMAIN_BLOCKED + ghi security_logs
    }
    ```
  - Kiểm tra trên cả hostname gốc lẫn hostname sau bước giải shortlink.
- **Giải Shortlink chính chủ không kẹt Anti-Bot CDN & Offline Test:**
  - Với URL đã thuộc tên miền gốc chính thức (`shopee.vn`, `amazon.com`...): `0` lệnh `fetch` ra ngoài.
  - Với `OFFICIAL_MARKETPLACE_SHORTENERS`: đọc tối đa `3` hop với `redirect: 'manual'`, `AbortSignal.timeout(2500)`, hủy ngay `res.body?.cancel()`. Nếu có `Location` mà trỏ lệch ra ngoài hệ sinh thái sàn ban đầu hoặc vi phạm SSRF/scam → chặn cứng `400 SHORTLINK_DESTINATION_MISMATCH`; nếu CDN đầu kia chặn IP Workers (`403`/`429`/`5xx`/timeout/challenge không có `Location` lạ) → fallback mềm giữ nguyên link chính chủ. Cho phép inject mock `fetchImpl`/`dnsResolver` để unit test offline 100% chủ động.

### 3. Đủ Cả 2 Câu SQL Trong `d1_service.ts`, Giữ `snake_case` Trong `dataService.ts` & Khôi Phục Form Edit
- **Cả 2 câu query của `loadAllStoreProductsD1` (`functions/services/d1_service.ts`):**
  - Bổ sung `sp.fulfillment_mode, sp.external_platform, sp.external_domain` ở **cả query chính (`L7955–8029`) LẪN query fallback thứ 2 (`L8147–8158`)** (vẫn giữ nguyên nguyên tắc không đưa `external_url` thô vào payload công khai để bảo toàn `/api/sync-lite` ~`49 KB`; nếu query fallback rơi vào trường hợp DB tối giản chưa có cột mới trong test cổ thì bọc fallback an toàn trả `NULL`).
  - Ở phía Kênh Người Bán: đảm bảo cả `GET /api/seller/products` (`seller/products/index.ts`) và `GET /api/seller/products/[id]` trả đầy đủ `fulfillment_mode`, `external_url`, `external_platform`, `external_domain`, `outbound_click_count` cho chính chủ shop đó.
- **Chuẩn hóa đọc `snake_case` + `camelCase` trong `src/services/dataService.ts` (`L3150–3166`):**
  - Vì `getStoreProducts()` (`L3150–3156`) trải phẳng `...p` giữ nguyên các trường `snake_case` từ `/api/sync-lite` (`stock_quantity`, `fulfillment_mode`, `external_platform`, `external_domain`), trong `.sort()` (`L3157–3162`) phải kiểm tra an toàn cả hai dạng:
    `const isExtA = String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK';`
    `const aInStock = isExtA || Number(a.stock_quantity ?? (a as any).stockQuantity ?? 0) > 0;`
    (tương tự cho `b`). Cách này giữ `stock_quantity = 0` trung thực với kho mã nội bộ mà sản phẩm sàn ngoài **không bao giờ bị đẩy nhầm xuống cuối trang**!
- **Khôi phục đầy đủ trạng thái khi bấm "Sửa" sản phẩm cũ (`src/components/seller/SellerProductEditorModal.tsx#L137–140`):**
  - Khi mở modal sửa một sản phẩm đang có `fulfillment_mode === 'EXTERNAL_LINK'` (hoặc `delivery_mode === 'EXTERNAL_LINK'`), nạp đúng mode `'EXTERNAL_LINK'`, điền sẵn `external_url` cũ vào ô nhập và hiển thị ngay huy hiệu sàn đã nhận diện.

### 4. Khóa Đúng Tên File Giỏ Hàng (`cart/items/*`), Đặt Đơn (`seller-orders/*`), Resell, Deal Hunter & Luật AI `OFF_PLATFORM_LURE`
- **Khóa đúng tên tệp thực tế của 6 cửa giao dịch nội sàn (tuân thủ `ISSUE-424` kiểm Auth `401/403` trước):**
  1. **`functions/api/seller-orders/multi.ts` (`L385`)**: chặn `409 EXTERNAL_LISTING_REDIRECT_ONLY` kèm `{ external_platform, external_domain, outbound_path: '/api/out/' + productId }`.
  2. **`functions/api/seller-orders/index.ts` (`L230`)**: chặn `409 EXTERNAL_LISTING_REDIRECT_ONLY`.
  3. **Hệ thống Giỏ hàng đúng cấu trúc thư mục thật:**
     - **`functions/api/cart/items/index.ts`** (`POST` thêm vào giỏ) & **`functions/api/cart/items/[id].ts`** (`PUT` đổi số lượng): chặn cứng `409 EXTERNAL_LISTING_REDIRECT_ONLY`.
     - **`functions/api/cart/sync.ts`** & hàm **`loadLiveProductsMap` trong `functions/api/cart/index.ts` (`L50`)**: tự động lọc bỏ êm các sản phẩm có `fulfillment_mode === 'EXTERNAL_LINK'` (trường hợp sản phẩm cũ trong giỏ vừa được chủ shop đổi sang link ngoài) để không làm lỗi giỏ hàng chứa các món hàng số khác của người mua.
  4. **`functions/api/seller/products/[id]/resell.ts` (`L40`)**: chặn `400 EXTERNAL_LINK_RESELL_FORBIDDEN` (và ép `resell_enabled = 0` khi lưu `EXTERNAL_LINK`).
  5. **`functions/api/seller/deal-hunter/offers.ts`**: chặn `400 EXTERNAL_LINK_DEAL_FORBIDDEN`.
  6. **Cổng MCP / RFQ (tương thích mềm nếu đã có trong repo):** chặn `create_direct_order` (`409`) và ép `rfq_enabled = 0`.
- **Giữ `price_core > 0`, tinh chỉnh `gemini_ai_service.ts` (`L1463`) & Duyệt tay `OTHER_EXTERNAL` / `TRIAL`:**
  - Giữ bắt buộc nhập **Giá niêm yết tham khảo `price_core > 0`**.
  - Tại `functions/services/gemini_ai_service.ts` (`L1463`): khi `fulfillment_mode === 'EXTERNAL_LINK'`, miễn trừ `OFF_PLATFORM_LURE` riêng cho việc nhắc tên sàn thương mại điện tử đích, nhưng **VẪN CHẶN CỨNG** SĐT, Zalo, Telegram, Facebook cá nhân hoặc số tài khoản ngân hàng chèn trong mô tả.
  - Mọi sản phẩm `OTHER_EXTERNAL` hoặc sản phẩm `EXTERNAL_LINK` của shop `TRIAL` bắt buộc vào `status = 'PENDING_REVIEW'` (trần tối đa `5` sản phẩm `EXTERNAL_LINK` trên mỗi shop `TRIAL`).

### 5. Cổng `GET` / `HEAD /api/out/:productId`: Lọc Bot Prefetch Không Phình Ảo Click & `Referrer-Policy: strict-origin`
- Đăng ký `GET` và `HEAD /api/out/:productId` trong `functions/_worker.ts` trước nhánh SPA/Geo-IP `L2678` (tuyệt đối không nhận `?url=` tự do).
- Đọc đích qua `caches.default` gắn `catalogEpoch`; áp bucket `outbound_redirect` trong `edge_rate_limit_service.ts`.
- **Chỉ cộng `outbound_click_count`** qua `ctx.waitUntil` khi `request.method === 'GET'`, không có header `Purpose: prefetch` / `Sec-Purpose: prefetch` / `X-Purpose: preview` / `Moz-Prefetch`, và `User-Agent` không khớp mẫu bot/preview (`bot|crawler|spider|preview|facebookexternalhit|Facebot|TelegramBot|Zalo|Twitterbot|Slackbot|WhatsApp|Discordbot|curl|wget`, không phân biệt hoa thường).
- Trả `302 Found` tới `external_url` với `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

## Phần III. Migration D1 & Danh Mục Điểm Chạm Đầy Đủ

### 1. Migration D1 Mới (Chuẩn `ISSUE-410`)

```sql
-- Bổ sung metadata liên kết sàn ngoài trực tiếp trên seller_products
ALTER TABLE seller_products ADD COLUMN external_url TEXT;
ALTER TABLE seller_products ADD COLUMN external_platform TEXT;
ALTER TABLE seller_products ADD COLUMN external_domain TEXT;
ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;

-- Tách riêng câu lệnh CREATE INDEX sau ALTER TABLE theo đúng quy chuẩn ISSUE-410
CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status
  ON seller_products(external_platform, status);
```

### 2. Toàn Bộ Điểm Chạm Chính Xác Trong Repo

- **Backend & D1:**
  - `migrations/<next>_external_link_products.sql` & `schema/d1_prod_schema.sql`
  - `functions/services/external_link_service.ts` *(tệp mới < 8 KB)*
  - `functions/services/ssrf_service.ts` *(`isSafeExternalUrl` `L235`, `resolveAndValidateHostDns` `L279`)*
  - `functions/services/scam_risk_service.ts` *(`isPepperSaltConfigured`, `lookupIdentifierRisk({ db, env, idType: 'DOMAIN', rawValue })` `L1963–1982`)*
  - `functions/services/gemini_ai_service.ts` *(`L1463`, `L1515`)*
  - `functions/services/d1_service.ts` *(`loadAllStoreProductsD1`: cả query chính `L7955–8029` VÀ query fallback `L8147–8158`)*
  - `functions/services/search_service.ts` *(`L217–253`: mở rộng tìm kiếm `seller_products` `APPROVED` + lọc `?external_platform=...`)*
  - `functions/api/seller/products/index.ts` & `functions/api/seller/products/[id].ts` *(lưu kép `fulfillment_mode` + `delivery_mode`, trả đủ `external_*` ở nhánh `GET` của chủ shop, xóa `external_* = NULL` khi đổi ngược về mode nội sàn, gọi `bumpCatalogEpoch`)*
  - `functions/api/products/index.ts` (`L161–201`), `functions/api/products/[id].ts` (`L79–85`), `functions/api/stores/[slug]/products.ts` (`L78`)
  - `functions/api/seller-orders/multi.ts` (`L385`), `functions/api/seller-orders/index.ts` (`L230`)
  - `functions/api/cart/items/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/index.ts` (`loadLiveProductsMap` `L50`), `functions/api/cart/sync.ts`
  - `functions/api/seller/products/[id]/resell.ts` (`L40`), `functions/api/seller/deal-hunter/offers.ts`
  - `functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts` *(đủ 4 nơi gọi `bumpCatalogEpoch(env.DB)`)*
  - `functions/_worker.ts` *(đăng ký `GET` & `HEAD /api/out/:productId` trước `L2678`)*
- **Frontend & Đa ngôn ngữ (6 Locales):**
  - `src/utils/externalLinkClassifier.ts`
  - `src/services/dataService.ts` *(`L3150–3166`: kiểm an toàn `fulfillment_mode` snake_case + `fulfillmentMode` camelCase trong `.sort()`)*
  - `src/components/seller/SellerProductEditorModal.tsx` *(`L137–140` khôi phục state `'EXTERNAL_LINK'` + `external_url` khi mở form sửa; `L300–332` gửi payload)*
  - `src/components/seller/SellerCenterView.tsx` *(giữ nguyên `ALL_SELLER_TABS.length === 17`)*
  - `src/components/mall/UniversalMallView.tsx` (`L652`), `src/components/seller/PublicStoreView.tsx`, `src/components/ProductDetailModal.tsx` (`L471–473`)
  - `src/locales/vi.json`, `en.json`, `zh.json`, `th.json`, `lo.json`, `ru.json`

## Phần IV. Bộ Mẫu Prompt Copy-Paste Giao Việc Cho Anti (Bản v1.2 Final — Chốt 100%)

> **Hướng dẫn thực thi:** Lưu tệp này vào repo tại `docs/PLAN_CH6_EXTERNAL_LINKS.md`, sau đó copy lần lượt **Mẫu 9A** rồi **Mẫu 9B** giao cho Anti chạy.

### Mẫu 9A — Đợt 6.1: Backend, D1 Migration, Bộ nhận diện sàn 0-SDK, Khóa 6 Cửa Giao dịch & Cổng `/api/out/:productId`

```text
Kiểm tra `git status --short` đảm bảo working tree sạch (`DIRTY_FILES=0`). Đọc `docs/PLAN_CH6_EXTERNAL_LINKS.md` (bản v1.2 Final) và triển khai tầng Backend cho tính năng Sản phẩm gắn liên kết sàn ngoài (`EXTERNAL_LINK`) với `0` thư viện npm ngoài, `0` lỗi TypeScript mới:

1. Đọc đúng các điểm chạm thật đã đối chiếu: `schema/d1_prod_schema.sql`, `functions/services/ssrf_service.ts`, `functions/services/scam_risk_service.ts` (`L1963–1982`), `functions/services/gemini_ai_service.ts` (`L1463–1520`), `functions/services/d1_service.ts` (`loadAllStoreProductsD1` cả `L7955–8029` và `L8147–8158`), `functions/services/search_service.ts` (`L217–253`), `functions/services/edge_rate_limit_service.ts`, `functions/services/cache_service.ts`, `functions/api/seller/products/index.ts`, `functions/api/seller/products/[id].ts`, `functions/api/products/index.ts`, `functions/api/products/[id].ts`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/index.ts`, `functions/api/cart/items/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/index.ts` (`L50`), `functions/api/cart/sync.ts`, `functions/api/seller/products/[id]/resell.ts`, `functions/api/seller/deal-hunter/offers.ts`, `functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts` và `functions/_worker.ts`.

2. Tạo migration D1 mới thêm `external_url TEXT`, `external_platform TEXT`, `external_domain TEXT`, `outbound_click_count INTEGER NOT NULL DEFAULT 0` trên `seller_products`; tách riêng `CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status ON seller_products(external_platform, status)` sau `ALTER TABLE` đúng `ISSUE-410`, và cập nhật đồng bộ `schema/d1_prod_schema.sql`.

3. Tạo `functions/services/external_link_service.ts` (< 8 KB, 0 SDK ngoài):
   - Dùng trực tiếp `isSafeExternalUrl` + `resolveAndValidateHostDns` từ `functions/services/ssrf_service.ts` (ép cứng `https:` và `port === '' || port === '443'`, cấm `username`/`password`, cấm IP trần/localhost, chặn toàn bộ domain thuộc sàn `*.pages.dev`, `codegame.shop`).
   - Quét chống lừa đảo đúng chữ ký 1-object của `scam_risk_service.ts` có bọc guard `PEPPER_SALT`: `if (isPepperSaltConfigured(env)) { const risk = await lookupIdentifierRisk({ db: env.DB, env, idType: 'DOMAIN', rawValue: host }); ... }` — nếu dính domain scam trả `400 SCAM_DOMAIN_BLOCKED` + ghi `security_logs` (không để văng `ScamRiskConfigError` khi môi trường test thiếu `PEPPER_SALT`).
   - Chặn cứng shortlink mù bên thứ 3 (`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl`) trả `400 BLIND_SHORTENER_NOT_ALLOWED`.
   - Khớp chính xác hậu tố hostname (`host === d || host.endsWith('.' + d)`, cấm `.includes()`) cho `SHOPEE`, `AMAZON`, `TIKTOK_SHOP`, `LAZADA`, `TIKI`, `ALIEXPRESS`, `EBAY`, `ETSY`, `GUMROAD`, `LEMON_SQUEEZY`, `STEAM`, `GOOGLE_PLAY`, `APP_STORE` và `OTHER_EXTERNAL`.
   - Với `OFFICIAL_MARKETPLACE_SHORTENERS` (`shp.ee`, `s.shopee.vn`, `vn.shp.ee`, `amzn.to`, `a.co`, `vt.tiktok.com`, `vm.tiktok.com`, `s.lazada.vn`, `lzd.co`, `ti.ki`, `s.click.aliexpress.com`, `a.aliexpress.com`, `ebay.to`, `etsy.me`, `s.team`): kiểm tối đa 3 hop với `redirect: 'manual'`, `AbortSignal.timeout(2500)`, hủy `res.body?.cancel()`. Nếu nhận `Location` trỏ lệch khỏi hệ sinh thái sàn ban đầu hoặc vi phạm SSRF/scam thì chặn `400 SHORTLINK_DESTINATION_MISMATCH`; nếu CDN chặn IP Workers (`403`/`429`/`5xx`/timeout/challenge không có `Location` lạ) thì fallback mềm giữ nguyên link chính chủ. Cho phép inject mock `fetch`/`dnsResolver` trong unit test offline.

4. Cập nhật luồng sản phẩm, kiểm duyệt & khóa đủ 6 cửa giao dịch nội sàn (tuân thủ `ISSUE-424` kiểm Auth/RBAC `401/403` TRƯỚC):
   - Tại `seller/products/index.ts` & `[id].ts` (và `/api/mcp/seller` nếu có): lưu đồng bộ `seller_products.fulfillment_mode = 'EXTERNAL_LINK'` VÀ `seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`, luôn tự tính `external_platform`/`external_domain` ở Server (bỏ qua nhãn từ client), giữ bắt buộc `price_core > 0`, ép `resell_enabled = 0` (và `rfq_enabled = 0` nếu cột tồn tại). Khi Seller đổi một sản phẩm cũ từ `EXTERNAL_LINK` quay về mode giao nội sàn thì xóa sạch `external_url = NULL, external_platform = NULL, external_domain = NULL`. Đảm bảo nhánh `GET` của chủ shop trả đủ `external_url`, `external_platform`, `external_domain`, `outbound_click_count` để mở form sửa. Mọi sản phẩm `OTHER_EXTERNAL` hoặc sản phẩm `EXTERNAL_LINK` của shop `TRIAL` bắt buộc vào `status = 'PENDING_REVIEW'` (giới hạn tối đa 5 sản phẩm `EXTERNAL_LINK` trên shop `TRIAL`).
   - Tại `gemini_ai_service.ts` (`L1463`): khi `fulfillment_mode === 'EXTERNAL_LINK'`, miễn trừ `OFF_PLATFORM_LURE` riêng cho việc nhắc tên sàn đích, nhưng VẪN CHẶN CỨNG SĐT/Zalo/Telegram/STK ngân hàng cá nhân trong mô tả.
   - Khóa cứng `EXTERNAL_LINK` tại: `seller-orders/multi.ts` (`409 EXTERNAL_LISTING_REDIRECT_ONLY` kèm `outbound_path`), `seller-orders/index.ts` (`409`), `cart/items/index.ts` (`POST` trả `409`), `cart/items/[id].ts` (`PUT` trả `409`), `cart/sync.ts` + `loadLiveProductsMap` trong `cart/index.ts` (`L50`, lọc bỏ êm các ID `EXTERNAL_LINK` để không làm gãy giỏ hàng còn lại), `seller/products/[id]/resell.ts` (`400 EXTERNAL_LINK_RESELL_FORBIDDEN`), `seller/deal-hunter/offers.ts` (`400`) và Buyer MCP `create_direct_order` (nếu có).
   - Xuất `fulfillment_mode`, `external_platform`, `external_domain` (KHÔNG xuất `external_url` thô vào `/api/sync-lite` để giữ Lean ~49 KB; giữ `stock_quantity = 0` đúng kho thật) ở **cả 2 câu query** (`L7955–8029` và query fallback `L8147–8158`) của `loadAllStoreProductsD1` (`d1_service.ts`), cùng `products/index.ts`, `products/[id].ts`, `stores/[slug]/products.ts`; mở rộng `search_service.ts` tìm kiếm `seller_products` có `UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused,0) = 0 AND sp.deleted_at IS NULL` + lọc `?external_platform=...`.
   - Bổ sung `await bumpCatalogEpoch(env.DB)` vào đủ cả 4 route Admin (`admin/seller-products/[id]/approve.ts`, `reject.ts`, `admin/sellers/[id]/suspend.ts`, `unsuspend.ts`) và khi pause/unpause/delete ở `seller/products/[id].ts`.

5. Mở `GET` & `HEAD /api/out/:productId` trong `functions/_worker.ts` (trước `L2678`, không nhận `?url=`): chỉ chuyển hướng khi `sp.fulfillment_mode = 'EXTERNAL_LINK' AND UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused,0) = 0 AND sp.deleted_at IS NULL` VÀ `UPPER(s.status) IN ('ACTIVE','TRIAL') AND COALESCE(s.fraud_banned,0) = 0 AND COALESCE(s.is_vacation,0) = 0 AND s.deleted_at IS NULL` (cache qua `caches.default` gắn `catalogEpoch`); áp `edge_rate_limit_service.ts`; chỉ cộng `outbound_click_count` qua `ctx.waitUntil` khi là `GET` thật của người dùng (bỏ qua `HEAD`, header `Purpose/Sec-Purpose: prefetch`, và `User-Agent` bot/preview Telegram/Zalo/Facebook/curl); trả `302` kèm `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

6. Viết bộ test đầy đủ trên `createProdSchemaD1Harness()` kiểm chứng toàn bộ các nhánh trên (bao gồm cả 2 trường hợp có và không có `PEPPER_SALT` với `scam_risk_service.ts`, chặn `shopee.vn.evil.com`/`bit.ly`/cổng `8443`, fallback shortlink `403`, xóa `external_* = NULL` khi đổi mode ngược lại, khóa `cart/items/*` + lọc êm `cart/sync.ts`, lọc bot prefetch, và cả `approve.ts` lẫn `suspend.ts` cập nhật tức thì `/api/out/:id` nhờ `bumpCatalogEpoch`). Chạy đủ `npm run test:quiet` xanh toàn bộ rồi báo cáo gọn 6 mục.
```

### Mẫu 9B — Đợt 6.2: Giao diện Seller Portal (Giữ nguyên 17 Tab), Mặt tiền Storefront, `dataService.ts` (`snake_case`) & 6 Ngôn ngữ + CDP

```text
Đảm bảo Đợt 6.1 đã PASS sạch và `DIRTY_FILES=0`. Đọc `docs/PLAN_CH6_EXTERNAL_LINKS.md` (bản v1.2 Final) và triển khai tầng Frontend + Đa ngôn ngữ cho tính năng Liên kết sàn ngoài (`EXTERNAL_LINK`):

1. Tạo `src/utils/externalLinkClassifier.ts` dùng chung quy tắc khớp hậu tố hostname với `external_link_service.ts` để preview huy hiệu sàn tức thì (`0ms`), và cập nhật `src/services/dataService.ts` (`L3150–3166`):
   - Ánh xạ đầy đủ `fulfillment_mode` / `fulfillmentMode`, `external_platform` / `externalPlatform`, `external_domain` / `externalDomain`, `outbound_click_count` / `outboundClickCount`.
   - Trong `.sort()` (`L3157–3162`), bắt buộc kiểm tra an toàn cả `snake_case` gốc từ `/api/sync-lite` lẫn `camelCase`: `String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'` để luôn xếp sản phẩm `EXTERNAL_LINK` ngang nhóm còn hàng (không bị `undefined` đẩy xuống đáy danh sách dù `stock_quantity === 0`, và không bịa số tồn kho giả).

2. Cập nhật `src/components/seller/SellerProductEditorModal.tsx` (`L137–140`, `L300–332`) và `src/components/seller/SellerCenterView.tsx` (BẮT BUỘC giữ nguyên `ALL_SELLER_TABS.length === 17` để bảo toàn `scripts/tests/test_seller_portal_standalone.ts`):
   - Tại `L137–140` (khởi tạo form khi bấm Sửa sản phẩm cũ): khôi phục đúng mode `'EXTERNAL_LINK'` và nạp lại `external_url` đã lưu của sản phẩm để Seller chỉnh sửa không bị reset nhầm về `'AUTO_VAULT'`.
   - Khi chọn `EXTERNAL_LINK` (`L300–332`), gửi đồng bộ `fulfillment_mode: 'EXTERNAL_LINK'` và `delivery_mode: 'EXTERNAL_LINK'`, ẩn khung nạp kho mã `AUTO_VAULT`/`INVENTORY` và khóa nút Resell; hiện ô nhập URL `https://...` kèm huy hiệu "Tự động nhận diện: [Tên Sàn] (`domain`)" ở chế độ readonly (báo lỗi ngay nếu dán `http://`, cổng lạ hoặc `bit.ly`/`tinyurl.com`; ghi chú rõ nếu thuộc `OTHER_EXTERNAL` sẽ chờ Admin duyệt); đổi nhãn giá thành "Giá niêm yết tham khảo" (vẫn yêu cầu `> 0`).
   - Hiển thị huy hiệu sàn ngoài + lượt click rời sàn (`outbound_click_count`) trên bảng sản phẩm của Seller.

3. Cập nhật mặt tiền công khai tại `src/components/mall/UniversalMallView.tsx` (`L652`), `src/components/seller/PublicStoreView.tsx` và `src/components/ProductDetailModal.tsx` (`L471–473`) cho mọi khách truy cập không bắt buộc đăng nhập:
   - Hiển thị Huy hiệu Sàn nổi bật (`Shopee`, `Amazon`, `TikTok Shop`, `Lazada`, `Tiki`, `AliExpress`, `Steam`, `Gumroad`... hoặc `Web ngoài`) kèm tên miền đích (`↗ shopee.vn`) thay cho nhãn đếm tồn kho mã số, tuyệt đối không báo "Hết hàng" khi `stock_quantity === 0`.
   - Thêm dải Chip lọc nhanh theo Nguồn / Sàn (`Tất cả`, `Mua trực tiếp trên sàn`, cùng các sàn ngoài đang thực sự có ít nhất `1` sản phẩm hiển thị — tự ẩn sàn có `0` sản phẩm để gọn đẹp trên Mobile `390x844`).
   - Thay cụm nút Thêm vào giỏ / Mua nội sàn của sản phẩm `EXTERNAL_LINK` bằng nút mở liên kết ngoài (`Mua tại Shopee ↗` / `Xem trên Amazon ↗`...) trỏ tới `/api/out/${product.id}` với `target="_blank" rel="noopener noreferrer nofollow sponsored"` (khách vãng lai bấm mở ngay không bắt đăng nhập). Riêng với `OTHER_EXTERNAL`, bật hộp xác nhận gọn 1 chạm báo rõ tên miền đích trước khi mở tab mới.

4. Khai báo đầy đủ toàn bộ khóa dịch mới vào cả **6 tệp ngôn ngữ** `src/locales/vi.json`, `en.json`, `zh.json`, `th.json`, `lo.json`, `ru.json` (`0` lỗi `npm run check:i18n`, `0` lỗi TypeScript mới).

5. Chạy đủ `npm run test:quiet` (xác nhận cả `test_seller_portal_standalone.ts` PASS), `npm run check:i18n`, kiểm tra ngân sách `dist/_worker.js` (< 8.20 MiB) và kiểm chứng trực quan bằng Chrome DevTools MCP ở cả Desktop `1366x768` & Mobile `390x844` trên `/` (VI) và `/en/` (EN) không có lỗi cắt chữ, lỗi font hay trùng SVG trước khi báo cáo chuẩn 6 mục.
```
