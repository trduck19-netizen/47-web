# KẾ HOẠCH HỢP NHẤT (v1.1 Gold Master): 10 DANH MỤC SẢN PHẨM SỐ (SSOT) & TỰ ĐỘNG CHỌN / HIỂN THỊ CỜ QUỐC GIA THANH TOÁN BÊN NGOÀI SÀN (`47-WEB`)

- **Ngày lập & nâng chuẩn**: `16/12/2026` (**v1.1 Gold Master** — tích hợp đủ 6 ràng buộc cứng bảo vệ bundle `th-*.js`, trần `_worker.ts`, chống HTML Cache Poisoning gói `$0`, chống lách D4 bằng Crypto + `EUROZONE_ISO_SET`, chống N+1 D1 & RBAC `ISSUE-421/424`)
- **Mốc mã nguồn đối chiếu**: `HEAD a2301552` (sau P0 `0107` & Chặng 8.1 Universal QR `0108`; `functions/_worker.ts = 3.548` dòng; `th-*.js = 648.49 KiB / 650 KiB`; `dist/_worker.js = 7.08 MiB`)
- **Định danh phiên bản dự kiến**: **`Migration 0109`** & script `test:digital-categories-payment-country` *(kiểm pre-flight migration cao nhất thực tế `0108` -> `0109`; không xung đột với Chặng 8.2–8.5)*
- **Chi phí hạ tầng Cloudflare phát sinh**: **`$0`** *(100% D1 + Inline SVG Flags + `Intl.DisplayNames` + SSR `window.__WCG_GEO__`, `0` npm package mới, tuân thủ Rule 15)*

---

## Khung Ước Lượng Thời Gian & Gợi Ý Tối Ưu (Rule 7)

| Giai đoạn triển khai | Thời gian dự kiến | Gợi ý Model & Lệnh bổ trợ |
| :--- | :---: | :--- |
| **Chạy song song bằng `/swarm`** (`3` author worker tách file + `1` cold-reviewer + `1` shipper chạy Full Gates + deploy + CDP) | **`25–38 phút`** | `High / Pro` cho worker D1/Sync-Lite/Checkout & cold-reviewer; `Medium / High` cho UI SVG Flags & 6 locales. Chạy `/compact` trước rồi gọi `/swarm` để tối ưu tốc độ. |
| **Chạy tuần tự một luồng (`/goal`)** | **`45–65 phút`** | `High / Pro` + `/goal` để chạy xuyên suốt tới khi qua toàn bộ cổng phát hành, deploy 2 miền & chụp Visual QA. |

---

## 0. Bảng Quyết Định Đã Tự Chốt (`Auto-Grill` — Rule 8)

*(Không phát sinh chi phí Billing, không xóa dữ liệu thật, không thay đổi chính sách thu phí sàn nên toàn bộ quyết định kỹ thuật đã được tự chốt theo phương án tối ưu nhất)*

| # | Quyết định | Phương án Đề cử đã tự chốt (Recommended) | Lý do (1 dòng) |
|---|---|---|---|
| **D1** | Số lượng & bộ `slug` danh mục số | **10 danh mục số chuẩn SSOT** (`software-keys`, `ai-tools`, `agent-resources`, `code-templates`, `work-templates`, `design-media`, `ebooks-courses`, `vouchers-cards`, `tickets-vip`, `other-digital`) + tab **`Tất cả` (`all`)** | Giữ đủ 8 mục đã chọn + tách riêng lợi thế độc quyền `API, Proxy & Agent` + bổ sung bể chứa đặc thù `other-digital`; xếp lưới đúng **`5 × 2`** vuông vức trên Desktop `1366×768`. |
| **D2** | Tương thích ngược dữ liệu D1 cũ | **Hợp nhất 1 SSOT (`src/config/digitalCategories.ts`) + `LEGACY_CATEGORY_ALIAS_MAP`** | Ánh xạ tự động `software_ai`, `accounts_keys`, `agent_consumables`, `evouchers`, `voucher_ticket`, `services`, `digital_service`, `gaming`, `entertainment`, `other` sang `slug` mới, không làm mất 1 sản phẩm cũ nào. |
| **D3** | Cơ chế chọn Quốc gia thanh toán của Shop | **3 chế độ: `AUTO` (mặc định) · `MANUAL` (chọn 1 quốc gia chủ lực) · `GLOBAL` (Toàn cầu)** | Mặc định tự động suy luận chính xác từ các cổng đang bật (SePay/MoMo → `VN`, Alipay/CNY QR → `CN`, Crypto hoặc `>= 2` quốc gia → `GLOBAL`), đồng thời cho chủ shop toàn quyền chọn quốc gia chủ lực hoặc Toàn cầu. |
| **D4** | Chống "treo cờ giả" (siết chặt v1.1) | **Xác thực cổng nội địa thật (`payment_country_verified`) + `EUROZONE_ISO_SET`** | `MANUAL = '<ISO>'` CHỈ `verified = true` khi `payeeSellerId` thực sự bật & không bị khóa ít nhất 1 cổng nội địa/tiền tệ khớp đúng quốc gia đó (shop chỉ bật Crypto chỉ được verified ở `'GLOBAL'`, cấm mượn Crypto verified cờ nội địa giả); map các nước Eurozone (`DE, FR, IT, ES, NL...`) sang `'EU'` (`EUR`). |
| **D5** | Hiển thị cờ & tên 22 quốc gia (bảo toàn `th-*.js`) | **Inline SVG (`CountryFlagSvg.tsx < 4 KiB`) + `Intl.DisplayNames` (`0 B` JSON) + Domain Packs** | Windows không render emoji cờ (`🇨🇳` -> `CN`); `th-*.js` đang ở `648.49/650 KiB` (chỉ dư `1.51 KiB`) nên dùng `Intl.DisplayNames` cho tên 22 nước, tách 100% khóa Seller vào `packs/seller-*.json`, Admin vào `packs/admin-ops-*.json`, Storefront mở rộng vào `packs/storefront-*.json` (`src/locales/*.json` tăng `< 800 B`). |
| **D6** | Chống Cache Poisoning trên gói `$0` | **`Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` cho HTML tiêm `__WCG_GEO__`** | Cloudflare Free bỏ qua `Vary: CF-IPCountry`; mọi HTML tiêm `window.__WCG_GEO__` (đã lọc `/^[A-Z]{2}$/` loại `'XX'`/`'T1'`) bắt buộc `private, no-cache` (hoặc phân mảnh cache key `?__geo=...`), tuyệt đối không đưa `CF-IPCountry` vào JSON `/api/sync-lite`. |
| **D7** | Trải nghiệm mặc định cho người mua mới | **Soft-boost theo quốc gia IP (`CF-IPCountry`) + lọc cứng khi khách chủ động bấm chọn** | Mới vào sàn không bị màn hình trống nếu quốc gia khách có ít shop; khi khách chủ động bấm cờ `🇨🇳` / `🇻🇳` / `🌐` sẽ lọc chuẩn sản phẩm hỗ trợ quốc gia đó và tự chọn sẵn cổng thanh toán khớp trong Checkout. |
| **D8** | Vị trí cấu hình trên Seller Portal | **Nhúng trong tab Cổng Thanh Toán (`gateways`) & Studio Gian Hàng sẵn có** | Bảo toàn tuyệt đối ràng buộc **`ALL_SELLER_TABS.length === 17`** (không tạo tab cấp 1 thứ 18). |

---

## 1. Tiêu Chí Xong Đo Được (`Definition of Done`)

1. **SSOT 10 Danh Mục Số**:
   - Tạo 1 nguồn chân lý duy nhất `src/config/digitalCategories.ts` dùng chung cho Storefront (`UniversalMallView.tsx`, `industryPresets.ts`), Trang chủ Admin (`homepageSections.ts`, `HomepageSectionsModule.tsx`) và Seller Editor (`sellerIndustries.ts`, `SellerProductEditorModal.tsx`).
   - Mọi sản phẩm cũ trong D1 mang `industry_id`/`category` cũ (`accounts_keys`, `software_ai`, `agent_consumables`, `voucher_ticket`, `digital_service`, `gaming`, `entertainment`, `evouchers`) đều lọc ra đúng danh mục mới thông qua `resolveCanonicalDigitalCategory()`.
   - Admin bật/tắt & sắp xếp được đủ 10 mục con (`cat_software_keys` .. `cat_other_digital`) trong `HomepageSectionsModule`.
2. **Quốc Gia Thanh Toán & Cờ Hiển Thị Bên Ngoài Sàn**:
   - **Migration `0109`** thêm 3 cột vào bảng `sellers`: `payment_country_mode TEXT NOT NULL DEFAULT 'AUTO'`, `payment_country_primary TEXT DEFAULT NULL`, `payment_country_admin_lock INTEGER NOT NULL DEFAULT 0` (kèm Bộ 3 Đồng Bộ D1: `0109_*.sql`, `verify-and-apply-d1-migrations.mjs`, `schema/d1_prod_schema.sql`).
   - API `loadAllStoreProductsD1` (`functions/services/d1_service.ts`), `/api/sync-lite` và `/api/stores/:slug` xuất gọn `payment_display_country` (`'VN'|'CN'|...|'GLOBAL'|null`), `payment_countries` (`string[]`), `payment_country_mode`, `payment_country_verified` tính theo **`payeeSellerId`** (chuẩn cho cả bán trực tiếp lẫn bán lại liên shop `SUPPLIER_DIRECT` / `RESELLER_DIRECT`).
   - Bên ngoài sàn (`ProductCard.tsx`, `ProductDetailModal.tsx`, `PublicStoreView.tsx`): hiển thị **lá cờ SVG màu sắc nét** (hoặc biểu tượng **🌐 Toàn cầu**) + tooltip danh sách cổng thanh toán đang hoạt động; KHÔNG gắn cờ cho sản phẩm `EXTERNAL_LINK`.
   - Trang chủ (`UniversalMallView.tsx`): có **thanh chọn Quốc gia thanh toán** (`Tự động theo IP` / `Tất cả` / `🌐 Toàn cầu` / các quốc gia đang có shop hoạt động như `🇻🇳 VN`, `🇨🇳 CN`, `🇹🇭 TH`, `🇱🇦 LA`, `🇷🇺 RU`...) với cơ chế soft-boost mặc định & lọc chính xác khi chọn; lưu tùy chọn vào `localStorage` (`wcg_buyer_payment_country_v1`) và đồng bộ pre-select cổng thanh toán tương ứng trong `ProductCheckoutModal.tsx` & `CartDrawerModal.tsx`.
   - Chủ shop chỉnh được `AUTO` / `MANUAL` (chọn 1 trong 22 quốc gia hỗ trợ) / `GLOBAL` qua `PATCH /api/seller/payment-country` (hoặc mở rộng `PUT /api/seller`), có kiểm tra cổng thật và lưu ngay vào D1; Admin có công tắc tổng & quyền khóa chống gắn cờ giả.
3. **Chất lượng, Đa ngôn ngữ & Kiểm chứng**:
   - Đủ 6 ngôn ngữ (`en, vi, zh, th, lo, ru`), `check:i18n = 0` (`i18n-baseline = 0`), `check:locale-parity = 0`, `check:hooks = 0`, `check:rule10 = 0`, `tsc:ratchet` không tăng (`<= 1,224`), `ALL_SELLER_TABS.length === 17`.
   - Viết **Suite `#109`** (`scripts/tests/test_digital_categories_and_payment_country.ts`) kiểm chứng đầy đủ E2E trên `node:sqlite` + `schema/d1_prod_schema.sql` + `0109`.
   - Qua toàn bộ cổng phát hành (`run-release-verification.mjs --clean-worktree`), `dist/_worker.js` tăng `<= 15 KiB` raw, deploy live 2 miền, kiểm chứng trực quan Desktop `1366×768` & Mobile `390×844` trên `/` (VI) & `/en/` (EN) xác nhận lá cờ SVG hiển thị rõ màu (không vỡ chữ trên Windows), `overflowPx <= 0`, `0` lỗi console/network.

---

## 2. Vùng Cấm — KHÔNG LÀM (`Non-Goals`)

- **KHÔNG** cài thêm package `npm` (không cài `country-flag-icons`, `world-flags-svg`, `flag-icons`).
- **KHÔNG** tải ảnh cờ từ CDN ngoài (như `flagcdn.com` hay `cdn.jsdelivr.net`) để bảo đảm tốc độ, CSP chặt và `0` lỗi mạng.
- **KHÔNG** thêm `CF-IPCountry` vào JSON trả về của `/api/sync-lite` (tránh cache poisoning Edge Cache `300s`).
- **KHÔNG** thay đổi số lượng tab cấp 1 trên Seller Portal (`ALL_SELLER_TABS.length === 17`) hay làm gãy Migration `0108` Universal QR.
- **KHÔNG** bật Cloudflare R2 / Workers Paid hay dịch vụ tính phí nào (Rule 15); **KHÔNG** xóa dữ liệu danh mục cũ trong D1.

---

## 3. Đối Chiếu Hiện Trạng Thật (Rule 19)

| Mảng kiểm tra | Hiện trạng thật tại `HEAD a2301552` | Khoảng trống cần xử lý |
|---|---|---|
| **Danh mục sản phẩm** | Tồn tại lệch ở 3 file: `src/data/industryPresets.ts` (`6` ngành số), `src/config/homepageSections.ts` (`cat_all` + `5` ngành số, thiếu `cat_agent_consumables`), `src/config/sellerIndustries.ts` (`6` ngành số + `other` kiểu vật lý). | Hợp nhất thành 1 SSOT `10` danh mục số + bảng ánh xạ ngược `LEGACY_CATEGORY_ALIAS_MAP`. |
| **Tiền tệ & Cổng thanh toán** | Đã có 4 cổng trực tiếp (`seller_sepay_configs`, `seller_momo_config`, `seller_crypto_config`, `seller_alipay_config`), bảng `seller_qr_gateways` (`Migration 0108` với `settlement_currency`), và 21 tiền tệ chuẩn trong `functions/services/fx_rate_service.ts` (`VND, USD, CNY, THB, BRL, SGD, MYR, PHP, IDR, KRW, JPY, KHR, TWD, HKD, EUR, GBP, CHF, PLN, TRY, INR, RUB`). | Chưa có bộ ánh xạ `gateway/currency -> countryCode`, chưa lưu tùy chọn `payment_country_mode / primary` trên bảng `sellers`, chưa xuất ra `sync-lite` & `ProductCard`. |
| **Nhận diện quốc gia khách (`CF-IPCountry`)** | `functions/services/geo_language_service.ts` đã đọc `CF-IPCountry` để điều hướng ngôn ngữ (`Vary: CF-IPCountry, Cookie`). | Chưa truyền `window.__WCG_GEO__` xuống trình duyệt cho bộ chọn Quốc gia thanh toán và Checkout auto-select. |
| **Hiển thị cờ** | `src/i18n/config.ts` đang dùng emoji (`🇺🇸`, `🇨🇳`, `🇻🇳`) → trên Windows hiển thị thành chữ `US`, `CN`, `VN`. | Cần `CountryFlagSvg.tsx` inline SVG màu sắc nét, siêu nhẹ (`< 4 KiB`), hiển thị chuẩn 100% trên mọi HĐH. |
| **Thẻ sản phẩm (`ProductCard.tsx`)** | Có Top-left Trust/Promo badge, Top-right `-XX%` discount, Micro-tag row (Fulfillment + Escrow), Price + Cart button. | Cần chèn 1 chip cờ nhỏ tinh tế ở hàng micro-tag hoặc góc dưới-trái vùng ảnh mà không đè chữ/badge khác, `overflowPx = 0` ở `390×844`. |

---

## 4. Kết Quả 3 Vòng Phản Biện Đa Góc Nhìn (Rule 8 — Đã Vá Sạch)

### Vòng 1 — Kiến Trúc, CSDL D1 & Bảo Mật
1. **Bẫy Cache Poisoning `/api/sync-lite`**:
   - *Phát hiện*: `/api/sync-lite` dùng `caches.default` chung 300s (`functions/api/sync-lite.ts:589`). Ghi quốc gia khách vào payload sẽ gây hiển thị nhầm cờ/quốc gia giữa khách VN ↔ CN ↔ RU.
   - *Điểm vá*: Payload `/api/sync-lite` chỉ chứa metadata công khai của Shop/Sản phẩm (`payment_display_country`, `payment_countries`, `payment_country_verified`). Quốc gia của người mua chỉ truyền qua SSR `window.__WCG_GEO__` trên HTML động (đã gắn `Vary: CF-IPCountry, Cookie`) + `localStorage`.
2. **Bẫy Affiliate Liên Shop (`SUPPLIER_DIRECT` vs `RESELLER_DIRECT`)**:
   - *Phát hiện*: Nếu sản phẩm bán lại chế độ `SUPPLIER_DIRECT` (Shop B bán hàng của Shop A, tiền về thẳng cổng Trung Quốc của Shop A) mà lại lấy cờ quốc gia của Shop B (`VN`) sẽ sai sự thật!
   - *Điểm vá*: Tính `payment_display_country` & `payment_countries` trong `loadAllStoreProductsD1` (`functions/services/d1_service.ts`) dựa trên **`payeeSellerId`** (Shop A nếu `SUPPLIER_DIRECT`, Shop B nếu `RESELLER_DIRECT`).
3. **Bẫy SQLite / D1 & Chống treo cờ giả**:
   - *Điểm vá*: Migration `0109` dùng `ALTER TABLE sellers ADD COLUMN ...` có `DEFAULT` an toàn (tương thích ngược `100%` nếu rollback code); API cập nhật `payment_country_mode` xác thực strict whitelist 22 mã ISO + `'GLOBAL'`, kiểm tra quyền Seller sở hữu (`401`/`403`), kiểm tra `payment_country_admin_lock = 1` (`403 PAYMENT_COUNTRY_LOCKED_BY_ADMIN`), và tính `payment_country_verified` theo cổng đang thực sự bật & không bị khóa (`is_enabled = 1 AND admin_locked = 0`).

### Vòng 2 — Giao Diện (`1366×768` & `390×844`), Trình Duyệt Windows & Ca Biên
1. **Bẫy vỡ emoji cờ trên Windows**:
   - *Điểm vá*: Dùng 100% Inline SVG (`CountryFlagSvg.tsx`) thay vì emoji, kiểm chứng thực tế bằng chụp màn hình CDP trên Windows Chromium (`Cốc Cốc`/`Chrome`).
2. **Bẫy vỡ lưới danh mục & quá tải thẻ `ProductCard` trên Mobile `390×844`**:
   - *Điểm vá*:
     - Lưới 10 danh mục số dùng `grid-cols-2 sm:grid-cols-5` (đúng `5 × 2` trên Desktop `1366×768`, `2 × 5` gọn hoặc cuộn ngang thanh pill trên Mobile `390×844`), nút **Tất cả** đặt gọn cạnh tiêu đề/thanh sắp xếp.
     - Trên `ProductCard.tsx`: chip cờ thanh toán chỉ dài tối đa 1 cờ SVG `14×10px` + mã ngắn (`CN`, `VN`, `TH`, `Global`), dùng `shrink-0` và `truncate` + `title` tooltip đầy đủ để tuyệt đối không làm tràn chiều ngang (`overflowPx <= 0`).
3. **Ca biên quốc gia khách chưa có shop / sản phẩm `EXTERNAL_LINK` / shop chưa bật cổng nào**:
   - Nếu khách ở quốc gia chưa có cổng nội địa (VD `DE`/`AU`), mặc định hiển thị `Tất cả` và đẩy sản phẩm `GLOBAL` (Crypto/Quốc tế) lên trước — tuyệt đối không để màn hình trống 0 sản phẩm!
   - Sản phẩm `EXTERNAL_LINK` hoặc shop chưa bật cổng trực tiếp nào → `payment_display_country = null` (không hiển thị cờ sai).
   - Toàn bộ nhãn mới đồng bộ 100% trên 6 tệp `src/locales/{en,vi,zh,th,lo,ru}.json` (`check:i18n = 0`, `check:locale-parity = 0`).

### Vòng 3 — Hậu Vá, Lát Cắt Mẫu Sớm & Khả Năng Hoàn Tác
1. **Kiểm tra mâu thuẫn Vòng 1 ↔ Vòng 2**: Không mâu thuẫn — mọi cờ hiển thị đều bám `payeeSellerId` + `payment_country_verified`, và dữ liệu D1 cũ đều giữ nguyên nhờ `LEGACY_CATEGORY_ALIAS_MAP`.
2. **Lát cắt mẫu sớm (`Vertical Slice`) trước khi nhân loạt**:
   - **Lát cắt 1**: Tạo `src/config/digitalCategories.ts` + `functions/services/payment_country_service.ts` + `functions/migrations/0109_digital_categories_and_payment_country_v1.sql`, chạy kiểm chứng ngay trên `node:sqlite` (`schema/d1_prod_schema.sql` + `0109`) cho 4 tình huống cốt lõi: (a) Shop chỉ bật Alipay → suy luận `CN`, (b) Shop bật SePay + Crypto → suy luận `GLOBAL`, (c) Shop bật Alipay + Crypto nhưng chủ shop tự ghim `MANUAL: 'CN'` → hiển thị `CN` (`verified: true`), (d) Sản phẩm cũ `industry_id = 'accounts_keys'` & `'voucher_ticket'` ánh xạ đúng sang `software-keys` & `vouchers-cards`.
3. **Hoàn tác (`Rollback`)**:
   - Migration `0109` chỉ thêm 3 cột có `DEFAULT` vào bảng `sellers` (không sửa/xóa cột hay dữ liệu cũ) → nếu cần quay về `a2301552`, chỉ cần `git revert <commit_sha> && git push origin main` và redeploy Pages.

---

## 5. Kiến Trúc Chi Tiết & Danh Sách Tệp Thay Đổi

```mermaid
flowchart LR
  subgraph SSOT["1. SSOT Danh Mục & Quốc Gia Thanh Toán"]
    DC["src/config/digitalCategories.ts\n(10 danh mục + LEGACY_CATEGORY_ALIAS_MAP)"]
    PC["functions/services/payment_country_service.ts\n(22 nước + GLOBAL + resolveSellerPaymentCountry)"]
    SVG["src/components/common/CountryFlagSvg.tsx\n(22 cờ SVG + Globe < 4 KiB)"]
  end

  subgraph Backend["2. D1 Migration 0109 & Edge API"]
    M109["0109_digital_categories_and_payment_country_v1.sql\n(sellers.payment_country_mode / primary / admin_lock)"]
    D1["d1_service.ts (loadAllStoreProductsD1)\nTính theo payeeSellerId -> sync-lite & stores/:slug"]
    SSR["_worker.ts / seo_entity_resolvers.ts\nTiêm window.__WCG_GEO__ (Vary: CF-IPCountry, Cookie)"]
    API["PUT /api/seller/payment-country\nPOST /api/admin/sellers/:id/payment-country-lock"]
  end

  subgraph Frontend["3. Storefront, Seller & Admin (6 Ngôn Ngữ)"]
    Mall["UniversalMallView.tsx\nLưới 10 danh mục (5x2) + Thanh chọn Quốc gia thanh toán"]
    Card["ProductCard.tsx & PublicStoreView.tsx\nHiển thị cờ SVG (CN/VN/TH/Global) + Tooltip cổng"]
    Chk["ProductCheckoutModal.tsx & CartDrawerModal.tsx\nTự pre-select cổng khớp quốc gia khách chọn"]
    Seller["SellerGateways / SellerProductEditorModal\nChọn 10 ngành số + Cài đặt AUTO / Quốc gia chủ lực / GLOBAL"]
    Admin["HomepageSectionsModule & SellerModerationModule\nBật/tắt 10 danh mục + Khóa cờ gian hàng sai sự thật"]
  end

  M109 --> D1
  PC --> D1 & API
  DC --> Mall & Seller & Admin
  SVG --> Mall & Card & Chk & Seller
  D1 --> Mall & Card
  SSR --> Mall & Chk
```

### Bảng Quy Tắc Suy Luận Quốc Gia Tự Động (`resolveSellerPaymentCountry`)

| Cổng thanh toán đang bật & không bị khóa của `payeeSellerId` | Kết quả `AUTO` | Ghi chú |
|---|---|---|
| Chỉ có **Alipay** (`seller_alipay_config`) hoặc QR `CNY` (`seller_qr_gateways`) | **`CN`** (🇨🇳 Trung Quốc) | Tự động hiển thị lá cờ Trung Quốc bên ngoài sàn |
| Chỉ có **VietQR SePay** và/hoặc **MoMo** hoặc QR `VND` | **`VN`** (🇻🇳 Việt Nam) | Tự động hiển thị lá cờ Việt Nam |
| Chỉ có QR `THB` (PromptPay/SlipOK) | **`TH`** (🇹🇭 Thái Lan) | Đồng bộ 100% với 21 tiền tệ trong `fx_rate_service.ts` |
| Chỉ có QR 1 quốc gia khác (`SGD→SG`, `MYR→MY`, `IDR→ID`, `PHP→PH`, `KHR→KH`, `RUB→RU`, `BRL→BR`, `INR→IN`, `JPY→JP`, `KRW→KR`, `TWD→TW`, `HKD→HK`, `EUR→EU`, `GBP→GB`, `CHF→CH`, `PLN→PL`, `TRY→TR`, `USD→US`, `LAK→LA`) | **Mã ISO tương ứng** | Sẵn sàng ngay cho toàn bộ Chặng 8 Universal QR! |
| Có bật **Crypto** (`seller_crypto_config` / `X402_DIRECT`) HOẶC có **≥ 2 quốc gia khác nhau** | **`GLOBAL`** (🌐 Toàn cầu) | Hiển thị huy hiệu Toàn cầu + tooltip liệt kê đủ cờ các quốc gia hỗ trợ |
| Chủ shop chọn thủ công `MANUAL` (`CN`/`VN`/`TH`/...) | **Quốc gia chủ shop chọn** | `payment_country_verified = true` **CHỈ KHI** shop có ít nhất 1 cổng nội địa/tiền tệ khớp đúng quốc gia đó đang bật & không bị khóa (cấm mượn ví Crypto toàn cầu để verified cờ quốc gia nội địa) |
| Chủ shop chọn thủ công `GLOBAL` | **`GLOBAL`** | `payment_country_verified = true` nếu có ít nhất 1 cổng trực tiếp đang bật |
| Chưa bật cổng trực tiếp nào (hoặc sản phẩm `EXTERNAL_LINK`) | **`null`** | Không gắn cờ thanh toán nội sàn |

### 6 Ràng Buộc Kỹ Thuật Bắt Buộc (`v1.1 Gold Master`)
1. **Bảo toàn trần `th-*.js < 650 KiB` (hiện `648.49 KiB`, dư `1.51 KiB`)**: Cấm đưa khóa Seller, Admin hay 22 tên quốc gia vào `src/locales/*.json`; đặt 100% khóa Seller vào `src/locales/packs/seller-*.json`, Admin vào `src/locales/packs/admin-ops-*.json`, nhãn mở rộng Storefront vào `src/locales/packs/storefront-*.json` (`src/locales/*.json` tăng `< 800 B`/ngôn ngữ); tên 22 quốc gia dùng `Intl.DisplayNames([lang], { type: 'region' })` có fallback ISO + nhãn ngắn `'GLOBAL'`/`'EU'`.
2. **Bảo toàn trần `functions/_worker.ts <= 3.600` dòng (hiện `3.548` dòng)**: Mount `PUT /api/seller/payment-country` & `POST /api/admin/sellers/:id/payment-country-lock` trong `functions/routes/seller_gateways_routes.ts` (`+0` dòng route vào `_worker.ts`); đặt helper `window.__WCG_GEO__` trong `functions/services/geo_language_service.ts` (regex `/^[A-Z]{2}$/`, loại trừ `'XX'` và `'T1'` → `null`).
3. **Chống HTML Cache Poisoning gói `$0`**: Không ỷ lại vào `Vary: CF-IPCountry`; mọi HTML tiêm `window.__WCG_GEO__` dùng `Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` (hoặc phân mảnh cache key nội bộ theo `?__geo=${country || 'NONE'}`); không đưa `CF-IPCountry` vào JSON `/api/sync-lite`.
4. **Siết chặt D4 + `EUROZONE_ISO_SET`**: `MANUAL = '<ISO>'` chỉ verified khi có cổng nội địa/tiền tệ khớp chính xác quốc gia đó (shop chỉ bật Crypto chỉ được verified `'GLOBAL'`); ánh xạ các nước Eurozone (`AT, BE, CY, DE, EE, ES, FI, FR, GR, HR, IE, IT, LT, LU, LV, MT, NL, PT, SI, SK, BG`) sang `'EU'` (`EUR`).
5. **SSOT xuyên Frontend + Functions, Chống N+1 D1 & Invalidate Cache Tức Thì**: `src/config/digitalCategories.ts` thuần TS (`0` React/DOM) dùng chung cho Frontend và `POST/PUT /api/seller/products` + Store API + SEO; `loadAllStoreProductsD1` gom trạng thái cổng 1 lần theo danh sách `seller_id` vào `Map` RAM (`O(N_sellers)`, kiểm an toàn nếu `seller_qr_gateways` chưa có trong test fixture); gọi `bumpCatalogEpoch(env.DB)` + `invalidateCatalogEdgeCache(ctx, request, env, ['/api/sync-lite', ...], { forceImmediate: true })` từ `functions/services/cache_service.ts` ngay khi đổi `payment-country`, bật/tắt cổng, hoặc khóa/mở khóa từ Admin.
6. **Pre-flight Migration & RBAC `ISSUE-421/424`**: Tạo `0109` nối tiếp sau `0107`/`0108`; `PUT /api/seller/payment-country` ép `OWNER` + `MEMBER_SESSION` (chặn `wcg_sk_*` / `wcg_ai_usr_*`), kiểm Auth `401/403` trước khi kiểm `admin_lock`; tạo `functions/api/admin/sellers/[id]/payment-country-lock.ts` tái sử dụng scope quản trị Seller sẵn có (hoặc đăng ký đủ `mission_service.ts` + `ApiKeysModule.tsx` theo Rule 8).

### Danh sách tệp dự kiến thay đổi (chia 3 luồng độc lập nếu chạy `/swarm`)
- **Luồng 1 — Schema, Service & Edge API**:
  - `[NEW]` `functions/migrations/0109_digital_categories_and_payment_country_v1.sql`
  - `[NEW]` `functions/services/payment_country_service.ts`
  - `[NEW]` `functions/api/seller/payment-country.ts` & `functions/api/admin/sellers/[id]/payment-country-lock.ts`
  - `[MODIFY]` `scripts/verify-and-apply-d1-migrations.mjs`, `functions/services/geo_language_service.ts`, `functions/services/d1_service.ts`, `functions/api/sync-lite.ts`, `functions/api/stores/[slug]/index.ts`, `functions/api/seller/products/index.ts`, `functions/api/seller/products/[id].ts`, `functions/routes/seller_gateways_routes.ts` (`+0` dòng route vào `_worker.ts`), `functions/_worker.ts` (chỉ gọi helper tiêm `window.__WCG_GEO__`).
- **Luồng 2 — SSOT Danh mục, Inline SVG Flags & Storefront/Checkout UI**:
  - `[NEW]` `src/config/digitalCategories.ts` (thuần TS, `0` React/DOM — dùng chung Frontend & Functions)
  - `[NEW]` `src/components/common/CountryFlagSvg.tsx` (`< 4 KiB`)
  - `[NEW]` `src/components/common/PaymentCountryBadge.tsx` (dùng `Intl.DisplayNames([lang], { type: 'region' })`)
  - `[MODIFY]` `src/data/industryPresets.ts`, `src/config/homepageSections.ts`, `src/config/sellerIndustries.ts`, `src/components/ProductCard.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductCheckoutModal.tsx`, `src/components/cart/CartDrawerModal.tsx`.
- **Luồng 3 — Seller Portal, Admin & Domain Packs 6 Ngôn Ngữ (`i18n = 0`, `th-*.js < 650 KiB`)**:
  - `[MODIFY]` `src/components/seller/SellerProductEditorModal.tsx`, `src/components/seller/SellerCenterView.tsx` (giữ cứng `ALL_SELLER_TABS.length === 17`), `src/admin/modules/HomepageSectionsModule.tsx`, `src/admin/modules/SellerModerationModule.tsx`.
  - `[MODIFY]` `src/locales/packs/seller-*.json`, `src/locales/packs/admin-ops-*.json`, `src/locales/packs/storefront-*.json` (và tối đa `< 800 B`/ngôn ngữ ở `src/locales/*.json` nếu cần), đăng ký file TSX mới vào `scripts/check-hardcoded-i18n.cjs`.
- **Luồng 4 — Kiểm chứng & Phát hành**:
  - `[NEW]` `scripts/tests/test_digital_categories_and_payment_country.ts` + `[MODIFY]` `package.json`.

---

## 6. Kế Hoạch Kiểm Chứng (Verification Plan)

1. **Automated Tests**:
   - `npm run test:digital-categories-payment-country` (**Suite `#109`**): kiểm tra DDL `0109`, suy luận `AUTO` (`Alipay -> CN`, `SePay -> VN`, `SePay + Alipay -> GLOBAL`, `Crypto -> GLOBAL`, `QR THB -> TH`), chế độ `MANUAL`/`GLOBAL`, `payment_country_verified`, `SUPPLIER_DIRECT` lấy cờ theo `payeeSellerId`, `admin_lock = 1` chặn `403`, ánh xạ ngược `LEGACY_CATEGORY_ALIAS_MAP`, SSR `window.__WCG_GEO__` không rò vào `/api/sync-lite`.
   - `npm run check:hooks`, `npm run check:i18n`, `npm run check:locale-parity`, `npm run check:rule10`, `node scripts/update-tsc-baseline.mjs --verify-only`.
   - Full Release Gates (`run-release-verification.mjs --clean-worktree`) + `npm run check:lean` (`dist/_worker.js` tăng `<= 15 KiB`).
2. **Live Deploy & Visual QA (`1366×768` & `390×844`, `/` & `/en/`)**:
   - Áp dụng D1 `0109`, cập nhật `schema/d1_prod_schema.sql`, deploy đồng thời `universal-mall-shop` & `admin-universal-mall`.
   - Kiểm chứng trình duyệt (Chrome DevTools MCP hoặc Headless CDP dự phòng): xác nhận lưới **10 danh mục `5 × 2`** cân đối, **lá cờ SVG hiển thị đúng màu trên Windows** trên `ProductCard` & bộ lọc quốc gia thanh toán, bấm lọc quốc gia và đổi ngôn ngữ `VI ↔ EN` hoạt động chuẩn, `overflowPx <= 0`, `0` lỗi console/network.
