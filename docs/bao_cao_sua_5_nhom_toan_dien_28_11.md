# Báo Cáo Tổng Kết Khắc Phục Toàn Diện 5 Nhóm (28/11/2026)

- **Chuỗi commit đã đẩy `origin/main`:** `0fe1469` → `a55bffe` (`a55bffe8af7415f77807ee294993e82eeb6a6829`) → `f2a1236` (`f2a12361d8b620d3070e059bb71c55ab4984aeaa`) → `c647866` (`c647866cb040b6e8d9053fc3a002e95edfbab8fc`) → **`0f83887`** (`0f838876452f07e7fd685e4a9c6894a4e21914df`)
- **Môi trường live đang chạy (`X-Build-Id: 0f83887`, `X-Build-Time: 2026-11-28T16:46:43.342Z`):**
  - Web Khách: `https://universal-mall-shop.pages.dev` (preview `https://0dcd19a0.universal-mall-shop.pages.dev`)
  - Web Quản Trị: `https://admin-universal-mall.pages.dev` (preview `https://3fd6f574.admin-universal-mall.pages.dev`)
- **Phạm vi tuân thủ:** Không sửa 8 tệp logo/favicon tĩnh, không sửa `functions/api/seller/webhooks/*`, không can thiệp 48 hạng mục bảo mật khác hoặc nhóm lỗi nhỏ đã hoãn, giữ nguyên Turnstile tạm tắt theo yêu cầu chủ sở hữu (`055cc0a`), giữ nguyên `anhlinh` (`2` sản phẩm thật), `muse-e2e-gan-b5yuod`, và bộ test 10 ảnh + `SHOP30K` trên `shop-test-m4-wl`.

---

## 1. Kết Quả Chi Tiết Theo Từng Nhóm

### Nhóm 1 — Đính Chính Tài Liệu, Bằng Chứng Ảnh Chụp & Trả Lời Câu Hỏi Mở
- **`CHANGELOG.md` `#499` & `#491` + `PROJECT_MEMORY.md:23`:** Đính chính `27/27` → **`26/26 PASS`** (đếm dòng `^PASS |` trong `docs/e2e_wrangler_10_images.log`), SHA đầy đủ `0fe1469301e465521847475d438e77c8e7e6f147`, `Injected Build ID: 055cc0a` cho bản dựng log tại `0fe1469`; xoay vòng `#480` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ đúng `20` mục hiện hành (`#481–#500`). Đính chính `69` → **`91` bảng D1 tại `8130471`**, hiện tại live D1 `47webdanganh` có **`94` bảng tính cả `sqlite_sequence` (`93` bảng thực bỏ `sqlite_%`)** và `58` migration đã chạy (`0057`, `0058`).
- **Lưu ảnh chụp vào repo:** Sao chép ảnh sidebar Admin thu gọn `1366×768` vào `docs/browser_evidence/0fe1469-admin-sidebar-1366x768.png` (`165.920` bytes).
- **Option B cho báo cáo `9837e04` (`docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`):** Chỉnh `§1.3` (`2 COMPLETED + 1 PAID + 2 REFUNDED`, tham chiếu dòng `L50-57`/`L59-65`) và `§5.3` (`L416` dùng `'Không thể kết nối đến máy chủ.'`).
- **Dọn liên kết cục bộ (local URI):** Chỉ `3` tệp nằm trong kho lưu trữ Git (`CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`) đã được quét và dọn sạch (`0` hit trong repo); `6` báo cáo artifact (`walkthrough.md`, `bao_cao_sua_sau_kiem_chung_d68c338_28_11.md`, `bao_cao_cong_sepay_rieng_gian_hang_28_11.md`, `bao_cao_tach_cong_quan_tri_gian_hang_seller_portal_28_11.md`, `bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`, `bao_cao_sua_not_pa1_7fff52c_26_11.md`) nằm ngoài repo Git (riêng báo cáo brand nay đã được đưa bản sạch đường dẫn tương đối vào `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` ở Vòng 3).
- **Trả lời câu hỏi mở (vì sao deploy mới không dính cache dù `CatalogEpoch` chưa bump khi deploy):**
  - `functions/api/brand.ts:34` gắn `ETag` dạng ``W/"brand-${buildTag}-${epoch}"`` (**không dùng Cloudflare Edge Cache API `caches.default`**, chỉ dùng `ETag`, `Cache-Control: public, max-age=0, must-revalidate` và `CDN-Cache-Control: no-store`).
  - `functions/api/sync-lite.ts:88-90` gắn `ETag` dạng ``W/"sync-lite-${buildTag}-${currentEpoch}"`` kèm khóa Edge Cache (`caches.default`) là `?_epoch=<epoch>&_b=<buildTag>`.
  - Vì vậy mỗi bản build/deploy mới tự động đổi `ETag` (và đổi khóa `caches.default` trên `/api/sync-lite`), nên `304 Not Modified` chỉ khớp khi trùng đồng thời cả `epoch` lẫn `buildId`; `wcg_catalog_epoch_v1` trên D1 phụ trách vô hiệu hóa cache tức thì khi Admin/Seller ghi dữ liệu runtime mà không cần deploy lại.

### Nhóm 2 — Rate Limit `429` + `Retry-After` Cho Webhook SePay Gian Hàng (Option A)
- **Thay đổi mã nguồn:** `functions/services/d1_service.ts` (Migration `0057_seller_sepay_webhook_window_v1` thêm cột `unauth_fail_window_started_at TEXT`), `functions/services/seller_sepay_service.ts` (`SEPAY_WEBHOOK_FAIL_LIMIT_1H = 10`, `SEPAY_WEBHOOK_FAIL_WINDOW_MS = 3600000`, `evaluateSepayWebhookRateLimit`), `functions/api/webhooks/sepay/seller/[sellerId].ts` (trả `HTTP 429` + header `Retry-After` khi vượt ngưỡng `10` lần sai auth trong `3.600s`; tự reset về `0` khi hết cửa sổ hoặc xác thực hợp lệ), `functions/api/seller/sepay/rotate-key.ts` (reset `unauth_fail_window_started_at = NULL`).
- **Kiểm chứng:**
  - Live D1 xác nhận migration `0057_seller_sepay_webhook_window_v1` đã chạy lúc `2026-11-28 16:11:46 UTC`, `hasSepayWindowCol: true`.
  - Unit test `test:seller-sepay`: **`30/30 PASS`** (nâng từ `28`).
  - E2E HTTP trên `dist/_worker.js` qua Wrangler cô lập (`scripts/tests/e2e_wrangler_sepay_429.mjs`, log commit tại `docs/e2e_wrangler_sepay_429.log` — `1.366` B): 10 lần sai auth liên tiếp trả `[401×10]`, lần thứ 11 trả **`429`** kèm `Retry-After: 3600` (`RATE_LIMITED`), sau `POST /api/seller/sepay/rotate-key` (`200`) reset sạch cửa sổ (sai trả `401`, đúng trả `200`).

### Nhóm 3 — Dọn Chuỗi Kế Thừa `wcg_admin_content_v4`, Vá 3 Lỗi `tsc` & Khôi Phục Tóm Tắt `docs/tsc_full_check.log`
- **Migration `0058_clean_legacy_content_and_auth_indexes_v1` (`2026-11-28 16:11:47 UTC` trên live D1):**
  - Chuẩn hóa `wcg_admin_content_v4` (`announcement_banner`, `floating_notification` theo Option 3a-A, `footer_support.content`) từ `CodeGame.Shop` / `Web Code Game` sang `Pine Universal Mall`, đồng thời bảo toàn nguyên vẹn `t.me/webcodegame_vn` và `hotro@webcodegame.vn`.
  - Tạo index `idx_members_session_token` trên bảng `members` (đã xác nhận trong `sqlite_master`).
  - Kiểm chứng live `/api/sync-lite` (`260.196` B) & `/api/sync` (`1.116.347` B): **`0` `CodeGame.Shop`, `0` `"Web Code Game"`, `0` `/logo.png`** (chỉ còn 2 chuỗi handle hỗ trợ được giữ nguyên). Trình duyệt live `/` (VI) hiển thị `"Thông Báo Nổi Bật"` → `"🎁 Chào Mừng Đến Với Pine Universal Mall"`, footer `© 2026 Pine Universal Mall`, `0` lỗi console, `0` overflow ngang.
- **Vá TypeScript & log:** Bổ sung `originalSizeFormatted`/`compressedSizeFormatted` vào `CompressionResult` (`src/utils/imageCompressor.ts`) xử lý dứt `TS2339` ở `ImageUploadInput.tsx:152`; thêm `member?: { id: string; username?: string; email?: string; role?: string; }` vào `StoreAuthResult` (`functions/services/store_api_service.ts:53-58` & `:547-552`) xử lý dứt 3 lỗi `TS2551` ở `functions/api/seller/subaccounts/index.ts:106,158,159`; khôi phục block tóm tắt cuối `docs/tsc_full_check.log` (`homepage_exit=0`, `HOMEPAGE_TSC_OK`, `full_tsc_exit=2`, `total_tsc_errors=1652`, `current_ts6133_count=455` — giảm `11` lỗi so với `1.663` ở `0fe1469`).

### Nhóm 4 — Bổ Sung 5 Tuyến Ghi Vào `shouldBumpCatalogEpoch` (PA1)
- Bổ sung vào `functions/services/cache_service.ts`: `POST /api/seller`, `POST /api/seller/orders/:id/resolve-report`, `POST /api/admin/orders/:id/refund`, `DELETE /api/seller/codes/:id`, `DELETE /api/seller/affiliate/partners/:id` (nâng `test:sync-epoch` từ `85` lên **`93/93 PASS`**).
- Xác nhận live trên `0f83887`: `POST /api/seller` đẩy `X-Catalog-Epoch` của `/api/sync-lite?nocache=1` từ `1795884140104_6esu` lên `1795884501798_t3t4` trong `1,5s`.

### Nhóm 5 — Tối Ưu Tải Lạnh `/seller#/affiliate` & Modal Xóa Webhook Song Ngữ (0 Sửa Đổi `functions/api/seller/webhooks/*`)
- **Backend RTT:** `ensureMarketplaceSchema` single-flight + 1-RTT `db.batch` + tự đánh dấu đã đảm bảo sau `ensureSchemaUpgrades`; `authenticateCaller` ưu tiên kiểm tra chữ ký HMAC-SHA256 trong RAM trước khi fallback `session_token`; `verifyStoreApiAccess` gộp 3 truy vấn (`members`, `sellers`, `seller_subaccounts`) vào 1 RTT `db.batch` (kèm kiểm tra `Array.isArray(memEntry?.results)` tương thích D1 mock); `GET /api/seller` và `functions/api/seller/affiliate/requests.ts` chạy `db.batch` / `Promise.all`.
- **Frontend & Prefetch:** `src/App.tsx` và `src/services/dataService.ts` (`syncWithCloudflareKV`) bỏ qua fetch nền `/api/sync-lite` (`260 KB`) và `queryGames` trên route `/seller` (khi `!forceFresh`); `SellerPortalApp.tsx` gọi `prefetchSellerAffiliateData` song song với `GET /api/seller` khi hash là `#/affiliate`.
- **Modal xóa webhook song ngữ (`SellerAffiliateManager.tsx`, `vi.json`, `en.json`):** Thay `window.confirm` trong `handleDeleteWebhook` bằng modal `<div role="dialog" aria-modal="true">` dùng `sellerAffiliate.whDeleteModalTitle` (`"Xác Nhận Xóa Webhook"` / `"Confirm Delete Webhook"`), hỗ trợ phím `Escape` và khóa nút khi đang xóa.
- **Đo lường trình duyệt live (`0f83887`, shop `Shop Test Anti`, `1366×768`):**

| Kịch bản đo (`/seller#/affiliate` & `/seller`) | Kết quả thực tế | Cloudflare Ray PoP | Request `/api/sync-lite` & `/api/games` |
|---|---|---|---|
| **Tải `/seller` ban đầu (fresh load)** | Hoàn tất, `0` lỗi console | `HKG` | **`0` /api/sync-lite**, **`0` /api/games** |
| **Tải lạnh `/seller#/affiliate` (`about:blank` -> hash)** | **`931 ms`** (cắt từ `13–20s`) | `a61adefa6be75ea6-HKG` | **`0` /api/sync-lite**, **`0` /api/games** |
| **Tải lại ấm `/seller#/affiliate`** | **`720 ms`** | `a61adeffca775ea6-HKG` | **`0` /api/sync-lite**, **`0` /api/games** |
| **Xóa 3 webhook liên tiếp qua modal (`[TEST-MODAL-1..3]`)** | **3/3 PASS** (`2` EN + `1` VI), `HTTP 200`, `0` `window.confirm` | `HKG` | Cuối phiên: **`0` webhook sót lại** |

---

## 2. Nhật Ký Kiểm Thử & Sai Số Tệp Log (So Khớp Disk vs Git HEAD `0f83887`)

| Tệp / Bộ kiểm thử | Kết quả | Dung lượng Disk (Bytes) | Dung lượng `git cat-file -s` (Bytes) | Ghi chú |
|---|---|---|---|---|
| `npm test` (`docs/test_full_check.log`) | **`353/353 PASS`** (9 suites) | `9.343` | `9.343` | `12+10+118+93+21+30+39+12+18` |
| `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`) | **`26/26 PASS`** | `1.451` | `1.451` | Wrangler local Worker + SQLite D1 |
| `npm run check:i18n` (`docs/i18n_full_check.log`) | **`35/35 PASSED`** | `2.095` | `2.095` | `0` chuỗi tiếng Việt ghi cứng |
| `tsc` (`docs/tsc_full_check.log`) | `hp=0`, `full=2` (`1.652` lỗi) | `252.439` | `252.439` | Pure LF; bản CRLF tạm trước đây dài `254.426` B (chênh `1.987` B ký tự `\r`); `TS6133=455` |
| `npm run build` (`docs/build_success.log`) | **`exit=0`** (`Injected: c647866`) | `19.983` | `19.983` | `0` cảnh báo uncommitted |
| `npm run check:lean` (`docs/lean_guard_check_success.log`) | **Pre `5/5` + Post `4/4 PASS`** | `2.059` | `2.059` | `AdminApp 569.88 KB`, `_worker.js 7.05 MB`, `dist/ 69.36 MB` |
| Rule 10 Scan (`docs/rule10_scan.log`) | **`TOTAL_VIOLATIONS=0`** | `130` | `130` | `0` secret rò rỉ |

---

## 3. Backlog & Giới Hạn / Điểm Bị Chặn (Trung Thực)

1. **Đo đa vùng ngoài PoP `HKG`:** Máy chủ kiểm thử hiện tại đi ra mạng qua một nhà cung cấp định tuyến cố định về PoP Cloudflare `HKG`, do đó chưa thể đo trực tiếp RTT trình duyệt từ khu vực/PoP ngoài `HKG`. Hiệu năng ngoài `HKG` được rút gọn dựa trên việc loại bỏ ~10 D1 RTT tuần tự ở auth/schema/stats + bỏ tải `260 KB` `/api/sync-lite` & `/api/games` trên `/seller`.
2. **Dòng test tạm `test-5g-mx0n9gx6` (`usr_1795884501181_w3fl`, trạng thái `PENDING`, `0` sản phẩm):** Được tạo qua `POST /api/auth/register` + `POST /api/seller` trong lúc kiểm chứng live `X-Catalog-Epoch` bật sau `1,5s`. Đến cuối phiên, plugin MCP Cloudflare chuyển sang trạng thái chờ đăng nhập lại và `CLOUDFLARE_API_TOKEN` cục bộ không có quyền xóa D1 (`code 10000`), nên dòng `PENDING` này chưa được xóa cứng khỏi bảng `sellers`/`members` (không hiển thị công khai vì đang `PENDING` và `0` sản phẩm). Có thể xóa ngay sau khi kết nối lại tài khoản plugin Cloudflare.
3. **Đồ họa ảnh tĩnh `/logo.webp`:** Giữ nguyên theo ràng buộc không chạm 8 tệp logo/favicon tĩnh (chỉ toàn bộ chữ hiển thị trong UI/CMS/metadata đã sạch sang `Pine Universal Mall`).
4. **Hạng mục giữ nguyên ở Backlog theo phạm vi:** Token revocation (thu hồi JWT stateless tức thì khi đổi mật khẩu/đăng xuất), danh sách các lỗi nhỏ đã thống nhất hoãn từ vòng trước, và giữ Cloudflare Turnstile tạm tắt (`TURNSTILE_ENABLED` off) theo yêu cầu chủ sở hữu cho tới khi được yêu cầu bật lại.
