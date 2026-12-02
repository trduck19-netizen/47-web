# Báo Cáo Đợt 528 — Khắc Phục `Nhật Ký AI (0)`, Ghi Đủ Layer 1 `APPROVED` + `REJECTED`, Đồng Bộ Tồn Kho Seller–Admin (`Kho: 20`) & Tẩy Giá Trị Chat ID

- **Ngày hoàn thành**: `02/12/2026`
- **Commit mã nguồn đã triển khai**: `3aa788a` (`X-Build-Id: 3aa788a`)
- **Môi trường Production đã xác nhận**:
  - Web Khách hàng & Seller Center: `https://universal-mall-shop.pages.dev`
  - Web Quản trị Admin: `https://admin-universal-mall.pages.dev`
- **Thư mục bằng chứng trực quan (`1366×768`)**: `docs/visual_evidence/dot_528_ai_logs_stock_parity_02_12/`

---

## 1. Nguyên Nhân Gốc Rễ & Giải Pháp Đã Áp Dụng

### 1.1. Sửa lỗi `Nhật Ký AI` hiện `(0)` & bổ sung ghi log `APPROVED` cho Layer 1
- **Hai nguyên nhân phối hợp gây ra `Nhật Ký AI (0)` ở bản `2acca54`**:
  1. `ADMIN_DEFAULT_OPERATIONAL_SCOPES` trong [`functions/services/mission_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/mission_service.ts#L310-L334) từng chưa chứa `'AI_AUTOMATION_MANAGE'`, khiến tài khoản quản trị `role = 'ADMIN'` (khác `SUPER_ADMIN`) bị trả `HTTP 403` khi gọi `/api/admin/ai/logs` — trong khi `SellerModerationModule.fetchAiModData()` bỏ qua im lặng khi `!logsRes.ok`. Đồng thời nút **"Làm mới"** ở `SellerModerationModule.tsx` trước đó chỉ gọi `fetchProducts()`, không gọi lại `fetchAiModData()`.
  2. Luồng Layer 1 cho shop `ACTIVE` trước đó chỉ gọi `recordDeterministicRejectIfNeeded()` khi bị từ chối, chưa ghi dòng `APPROVED` cho sản phẩm sạch vượt Tầng 1.
- **Giải pháp đã triển khai**:
  - Cấp `'AI_AUTOMATION_MANAGE'` vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES` trong `mission_service.ts`.
  - Cập nhật `fetchAiModData()` tại `src/admin/modules/SellerModerationModule.tsx` tải 50 bản ghi, lấy tổng `aiModLogsTotal`, báo toast lỗi rõ ràng nếu HTTP không `200`, và gọi đồng bộ cả `fetchProducts()` + `fetchAiModData()` ngay khi bấm **"Làm mới"**.
  - Bổ sung `recordLayer1ProductPassForActiveShop()` trong [`functions/services/gemini_ai_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/gemini_ai_service.ts) gọi đồng bộ trong `POST /api/seller/products` và `PUT /api/seller/products/:id` khi shop `ACTIVE` đạt kiểm duyệt Tầng 1 (`decision = 'APPROVED'`, `score = 100`).

### 1.2. Tẩy giá trị chat ID Telegram khỏi file báo cáo & mã nguồn hiện tại
- Đã xóa giá trị số chat ID cũ khỏi:
  - [`docs/bao_cao_dot_527_ai_active_xoa_sp_02_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/bao_cao_dot_527_ai_active_xoa_sp_02_12.md) (thay bằng `"chat ID cá nhân đã gỡ tại functions/services/telegram_service.ts:797"`)
  - [`src/admin/modules/TelegramModule.tsx:548`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/TelegramModule.tsx#L548) (placeholder mẫu đổi thành `"Ví dụ: 123456789"`)
  - [`scripts/tests/test_ai_dot2_automation.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_ai_dot2_automation.ts) (thay kiểm tra chuỗi cứng bằng regex kiểm định cấu trúc)
- **Lưu ý về lịch sử Git**: Lệnh quét `git grep` trên toàn bộ mã nguồn hiện hành (`functions/`, `src/`, `scripts/`, `CHANGELOG.md`, `KNOWN_ISSUES.md`, các báo cáo Đợt 527/528) xác nhận **0 kết quả** (`CHAT_ID_SCRUBBED_CLEAN`). Tuy nhiên, giá trị cũ vẫn tồn tại trong lịch sử commit Git các đợt trước (cũng như tệp lưu trữ cũ `docs/archive/CHANGELOG_ARCHIVE_2026.md`) do giữ nguyên lịch sử `origin/main` tránh làm đứt tham chiếu các commit đã phát hành.

### 1.3. Đồng bộ hiển thị số tồn kho giữa Admin và Seller Center (`Kho: 20`)
- **Nguyên nhân**: `SellerCenterView.tsx` đọc `stock_quantity` cho `SHIPPING`/`MANUAL_SERVICE` và `in_stock_count` (`seller_codes`) cho `AUTO_VAULT`/`WEBHOOK`, còn `SellerModerationModule.tsx` trước đó chỉ đọc `in_stock_count` (`0`).
- **Giải pháp**: Xuất hàm dùng chung `resolveSellerProductStockCount()` tại [`src/config/sellerIndustries.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/config/sellerIndustries.ts) và sử dụng đồng nhất ở cả `SellerCenterView.tsx` lẫn `SellerModerationModule.tsx`.

---

## 2. Kết Quả Kiểm Chứng Cục Bộ & Live Production (`3aa788a`)

| Hạng mục kiểm tra | Nguồn log / Công cụ | Kết quả thực tế |
|---|---|---|
| Bộ test AI Đợt 2 + Vá Đợt 528 | `npm run test:ai-dot2` (`docs/test_ai_dot2_02_12.log`) | **`32/32 checks passed`** |
| Hồi quy MoMo Phase 1 | `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`) | **`55/55 checks passed`** |
| Quét chuỗi cứng VI/EN (48 file) | `npm run check:i18n` (`docs/check_i18n_02_12.log`) | **`48/48` file PASS (`0` chuỗi cứng)** |
| Quét bí mật Rule 10 | `npm run check:rule10` (`docs/check_rule10_02_12.log`) | **`TOTAL_VIOLATIONS=0`** |
| Quét chat ID trên code & báo cáo | `git grep` trên `functions/ src/ scripts/` + báo cáo 527/528 | **`0 matches`** (`CHAT_ID_SCRUBBED_CLEAN`) |
| Kiểm tra TypeScript | `npx tsc --noEmit` (`docs/tsc_check_02_12.log`) | **`0` lỗi mới** trên toàn bộ file đã sửa |
| Clean Build + Lean Guard | `npm run build -- --require-clean` & `check:lean` (`docs/deploy_all_528_02_12.log`) | **`9/9 PASS`**, `_worker.js 7.68 MB`, `dist/ 70.43 MB` |
| X-Build-Id Live Edge | `curl.exe -sSI /api/sync-lite` cả 2 domain | **`X-Build-Id: 3aa788a`** |
| Live E2E `1366×768` (Shop `ACTIVE` + tài khoản `role='ADMIN'`) | `docs/visual_evidence/dot_528_ai_logs_stock_parity_02_12/antigravity_visual_check.log` | `sprod_1796228879397_a3f3e` (**`REJECTED · 0/100`**, `Kho: 20`) & `sprod_1796228905319_hh5w3` (**`APPROVED · 100/100`**, `Kho: 20`), Admin `GET /api/admin/ai/logs` `HTTP 200` (kể cả sau khi bấm `Làm mới`), `0px` tràn ngang (`1269.6px <= 1366px`) |
| Dọn sạch D1 sau kiểm (`Rule 7`) | Cloudflare MCP D1 + `GET /api/sync-lite?nocache=1` | `members=0`, `sellers=0`, `products=0`, `aiLogs=0`, `TEST_HITS=0` |
