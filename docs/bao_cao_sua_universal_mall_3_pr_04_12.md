# Báo Cáo Đợt Sửa Toàn Diện 3-PR Universal Mall (`A1–A8`, `B1–B5`)

- **Ngày phát hành**: `04/12/2026`
- **Phạm vi**: Universal Mall Storefront (`https://universal-mall-shop.pages.dev/`), Admin Portal (`https://admin-universal-mall.pages.dev/admin`), Backend Functions/D1 (`47webdanganh`) & CI GitHub Actions (`.github/workflows/ci-deploy-pages.yml`).
- **Ngoài phạm vi (giữ nguyên 100%)**: `apps/scamer/**` (`0` file thay đổi), toàn bộ nhóm **Đợt C** (để riêng đợt sau), và các hạng mục bác bỏ tại Mục 5 phương án (không xóa 20 dòng `store_products` thật, không ép `CodeInventoryModule` chỉ đọc `seller_products`, không nhân đôi scope `ALL_API_SCOPES`, không đổi `PASSWORD_PEPPER`/gỡ `bcrypt`, không xóa seed danh mục `0029`).
- **Mốc nền (Baseline)**: `main@257f421` (`X-Build-Id: 8fb594a`).

---

## 1. Danh Sách Commit Theo Đúng Thứ Tự 3 PR

| PR / Đợt | Commit | Nội dung chính |
|---|---|---|
| **PR 1 (`A1–A4, A7, A8`)** | `f73db45` | Cứng hóa webhook SePay & Telegram fail-closed (constant-time auth trước khi đọc body/ghi D1, giới hạn `64 KB` -> `413`), áp bộ HTML security headers cho toàn bộ response từ `_worker.ts` (bảo toàn 1 header CSP trên `/sync-bridge*`), gỡ `VITE_PASSWORD_PEPPER` khỏi Vite bundle & xóa `hashPassword` thừa client, hợp nhất bộ lọc hiển thị tin tức công khai + cách ly cache admin/public (`A7`), lọc allowlist giveaway & xóa sạch mã tĩnh dự phòng khỏi `src/data/giveaways.json` (`A8`). |
| **PR 2 (`A5, A6`)** | `517b55a` | Chuẩn hóa Migration `0073` thành nguồn chân lý duy nhất (`functions/migrations/migration_0073_spec.mjs`), chạy nguyên tử qua `db.batch()` với `INSERT INTO schema_migrations` đặt cuối cùng (không nuốt lỗi `.catch(() => {})`, skip `0` ghi nếu đã áp dụng), bổ sung `--verify-only` cho `scripts/verify-and-apply-d1-migrations.mjs`, và khóa cổng kiểm D1 trong `.github/workflows/ci-deploy-pages.yml` trước bước upload Pages + mở rộng bước verify live headers & `/api/news?status=DRAFT`. |
| **PR 3 (`B1–B5`)** | `b022db5` | Thống nhất hợp đồng KPI (`functions/services/kpi_service.ts`, sửa cột SQL thực tế trên `stats.ts` + HTTP `500` khi lỗi D1, tách `deposits` khỏi `revenue`, `ordersAuthoritative: true` xóa cache đơn cũ trong `adminDataService.ts`, bỏ `+14.8%` & `4.6k+`, bổ sung `deposits` & `requestSeqRef` vào `MultiLineAnalyticsChart`), khớp tồn kho nghiêm ngặt theo `id`/`sku` qua `src/utils/inventoryStockReconcile.ts` (`B1`), bảo toàn sản phẩm thật có chữ `"test"` trong tên (`B2`), đồng bộ quyền `capabilities` RBAC + cảnh báo có điều kiện Cloudflare Secret trong `ApiKeysModule.tsx` (`B4`), bổ sung tài liệu `history`, thay `$\rightarrow$` -> `→`, chuẩn hóa Rule 9 `table-fixed w-full` trên `CrawlerModule` & `GamesModule`, gỡ 17 hook `useModalEscape` trùng ở parent (`B5`). |
| **Hậu kiểm & Tinh chỉnh UI** | `8fb4f8a`, `0ea2ff9` | Đồng bộ ca assertion `B2` trong `test_post_2460494_sepay_cart.ts`, dọn 4 biến/import dư ở `sepay.ts` (giảm `tsc` dưới mốc nền 1.615), và bỏ `line-clamp-1` gây cắt phụ đề nạp ví trên `StatCard.tsx`. |

---

## 2. Đối Soát KPI & Nguyên Nhân Con Số `137.189 ₫` (`B3.4`)

Khảo sát trực tiếp (chỉ đọc) trên D1 production `47webdanganh` trước khi triển khai xác nhận:

| Bảng / Nguồn dữ liệu | Trạng thái thực tế trên D1 `47webdanganh` | Cách xử lý theo hợp đồng KPI mới (`kpi_service.ts`) |
|---|---|---|
| `orders` | `0` bản ghi | Doanh thu đơn hàng nền tảng = `0 ₫` |
| `seller_orders` (`deleted_at IS NULL`) | `0` bản ghi | Doanh thu đơn gian hàng = `0 ₫` (không bao giờ cộng kép `seller_parent_orders`) |
| `sepay_transactions` | `0` bản ghi | Tiền nạp SePay = `0 ₫` |
| `wallet_transactions` (`type='ORDER_PAYMENT'`, `status='COMPLETED'`) | `29` bản ghi cũ (`2026-10-12` → `2026-11-20`), tổng `-137.189 ₫` | **Nguyên nhân gốc rễ**: `29` đơn cũ này từng được lưu đệm trong `localStorage.pine_admin_orders_v4` và bị cơ chế Smart Merge cũ giữ lại vô thời hạn dù `orders` D1 đã về `0`. Nay `GET /api/sync` trả `orders: []`, `ordersAuthoritative: true` để xóa sạch bộ đệm cũ (chỉ bảo toàn đơn có `_pendingLocalSync: true`), đưa Dashboard về đúng **`0 ₫`**. |
| `wallet_transactions` (`type='DEPOSIT'`, `status='COMPLETED'`) | Tách riêng hoàn toàn khỏi doanh thu đơn hàng | Hiển thị thành chuỗi riêng **`Tiền Nạp Ví` (`deposits`)** trên `MultiLineAnalyticsChart` và phụ đề thẻ Doanh Thu (`Asia/Ho_Chi_Minh`, UTC+7). |

---

## 3. Phân Loại 20 Dòng `store_products` Trên D1 Thật (`B2`)

Kiểm tra chỉ đọc trên D1 `47webdanganh` xác nhận toàn bộ `20` dòng `store_products` đều là dữ liệu thật — **`0` dòng test, `0` dòng bị xóa**:

| Nhóm sản phẩm | Số lượng | Mã định danh / Ví dụ | Trạng thái kho hiện tại |
|---|---:|---|---|
| Gói số của gian hàng đã duyệt | `2` | `sprod_1795767321621_14zva` (*Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP*), `sprod_1795767222488_bfar8` (*Bộ Giftcode Hiệp Khách Hành VIP*) | `stock_quantity = 0`, `ic_total = 0` |
| Gói tiện ích VS Phone chính thức | `18` | `ut_vs_01_basic_1d` → `ut_vs_18_mvip_30d` (tạo `2026-11-19 16:50:15`, giá `11.240 ₫`–`472.086 ₫`, `is_active = 1`) | `stock_quantity = 0` |
| Sản phẩm test còn sót | `0` | — | Không xóa dòng nào |

---

## 4. Ghi Chú Bảo Mật & Vận Hành Quan Trọng Cho Chủ Sàn

1. **Khuyến nghị xoay mã Giveaway cũ (`A8`)**: Đợt PR 1 đã loại bỏ hoàn toàn các trường `codes_pool` / `claim_history` tĩnh khỏi `src/data/giveaways.json` (3 chiến dịch mẫu cũ từng chứa 19, 18 và 30 mã tĩnh; toàn bộ đã gỡ khỏi mã nguồn và không ghi mã thô trong log). Nếu bất kỳ đợt phát nào trong 3 chiến dịch cũ đó vẫn còn mã thật chưa thu hồi, chủ sàn nên xoay mã mới trực tiếp trong Admin.
2. **Mô tả chính xác cổng ủy quyền Admin liên miền (`login.ts:35–41`)**: Header `X-Internal-Auth-Hop-Proof` trong `functions/api/auth/login.ts` dùng băm **`SHA-256`** (`crypto.subtle.digest('SHA-256', ...)`), không phải HMAC.
3. **Bí mật CI cho cổng kiểm D1 (`A6`)**: Workflow `.github/workflows/ci-deploy-pages.yml` tự động chạy `verify-and-apply-d1-migrations.mjs --remote` trước khi upload Pages bằng `CLOUDFLARE_D1_API_TOKEN` (dự phòng sang `CLOUDFLARE_API_TOKEN`). Nếu `CLOUDFLARE_API_TOKEN` hiện tại trên GitHub Secrets chỉ có quyền `Cloudflare Pages: Edit`, chủ sàn cần thêm Secret `CLOUDFLARE_D1_API_TOKEN` có quyền `Account → D1 → Edit` trên GitHub Repository Settings để workflow CI tự chạy migration D1 không lỗi quyền.
4. **D1 `47webdanganh` sau kiểm tra `A5`**: Bảng tồn tại thực tế là `seller_media_assets` (`0` dòng), không có `seller_product_media`; cấu hình `wcg_admin_sepay_v4` và `wcg_master_state_v4.sepay` đều sạch trạng thái ngắt kết nối nên **không cần thêm Migration bù `0074`**.

---

## 5. Bằng Chứng Kiểm Chứng Tự Động & Trực Quan (Trích Trực Tiếp Từ Log Thô)

| Hạng mục kiểm chứng | File log / Bằng chứng trong repo | Kết quả thực tế |
|---|---|---|
| **Full Test Suite (`npm test`)** | [`docs/test_suite_full.log`](test_suite_full.log) | **`FULL_SUITE_EXIT=0` — `31/31` suite PASS** (gồm `test:pr1-security` `80/80`, `test:pr2-d1-ci` `23/23`, `test:pr3-business-ui` `18/18`, `test:post-2460494-sepay-cart` `27/27`, `test:post-2460494-auth-csp` `19/19`, `test:post-2460494-ui-polish` `5/5`, Wrangler E2E Messages & Trust) |
| **Cart Risk Browser E2E (Chrome thực)** | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | **`CART_BROWSER_EXIT=0`** — PASS cả `vi` và `en` |
| **Rule 10 Security Scan** | [`docs/rule10_scan.log`](rule10_scan.log) | **`TOTAL_VIOLATIONS=0`** (0 khóa `wcg_*`, 0 token Telegram, 0 private key) |
| **i18n Guard Scanner** | [`docs/i18n_full_check.log`](i18n_full_check.log) | **`50/50` file giao diện PASS**, `apiKeys` đối xứng `95/95` khóa VI/EN |
| **Two-Pass TypeScript Check** | [`docs/tsc_full_check.log`](tsc_full_check.log) | Pass 1 (`tsconfig.homepage.json --listFiles`): **`exit 0`**; Pass 2 (`tsconfig.json`): **`1.612`** dòng `error TS` (giảm ròng **`-3`** so với mốc nền `1.615`; **`0` lỗi** trên toàn bộ 7 file mới + `sepay.ts`, `telegram/webhook.ts`, `DashboardModule.tsx`, `MultiLineAnalyticsChart.tsx`, `ApiKeysModule.tsx`) |
| **Build & Lean Guard** | [`docs/build_success.log`](build_success.log), [`docs/lean_guard_check_success.log`](lean_guard_check_success.log) | **`9/9 PASS`, 0 cảnh báo, 0 lỗi**: `AdminApp 580.52 KB` (`< 600 KB`), `dist/_worker.js 7.98 MB` (`<= 10 MB`), `dist/ 70.87 MB` (`<= 85 MB`) |
| **Headless Chrome Visual (`1280×720` & `1366×768`, VI/EN)** | [`docs/visual_evidence/remediation_3pr_04_12/`](visual_evidence/remediation_3pr_04_12/) (`9` ảnh WebP `23.6–74.7 KB`) | **`VISUAL_VERIFICATION_PASS=1`**: `CSP_VIOLATIONS=0`, `CONSOLE_EXCEPTIONS=0`, `docOverflow=0`, `maxTableOverflow=0` ở cả `1280×720` và `1366×768` với sidebar mở rộng; xác nhận Dashboard hiển thị `0 ₫` (không sót `137.189 ₫`, `+14.8%`, `4.6k+`), Modal Rotate Master hiện cảnh báo Cloudflare Secret có điều kiện, tab `history` hiển thị `/api/admin/history`, Crawler 0 `$\rightarrow$` |

---

## 6. Hướng Dẫn Khôi Phục An Toàn (Zero Destructive Commands)

Nếu cần hoàn tác bất kỳ PR nào, ưu tiên dùng `git revert` (tuyệt đối không dùng `git reset --hard`):

```bash
# Hoàn tác riêng PR 3 (và 2 commit tinh chỉnh đi kèm)
git revert 0ea2ff9 8fb4f8a b022db5

# Hoàn tác riêng PR 2
git revert 517b55a

# Hoàn tác riêng PR 1
git revert f73db45
```
