# Báo Cáo Triển Khai — Mở Khóa Tạm Thời Khởi Tạo & Xoay Khóa `ADMIN_API_KEY` (Toàn Quyền Quản Trị Tối Cao) Trong Trang Quản Trị (04/12/2026)

## 1. Nguyên Nhân Gốc Rễ (Root Cause)
1. **Giao diện Quản trị bị khóa cứng (`src/admin/modules/ApiKeysModule.tsx`)**:
   - Thẻ Spotlight **`ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)`** trước đây chỉ hiển thị trạng thái khóa tĩnh (`Cloudflare Pages Secret`) và chặn thao tác tạo mới/đổi khóa trên giao diện quản trị (`if (keyItem.is_master) return`).
   - Đồng thời danh mục checkbox đa năng (`MULTI` & `Set Quyền`) ẩn lựa chọn `ADMIN_FULL` và dùng `window.confirm` (dễ bị trình duyệt tự động hoặc trình chặn popup hủy).
2. **Backend chặn chỉnh sửa `key_system_master` & thiếu đồng bộ `authenticateAdmin()`**:
   - `functions/api/api-keys/[id].ts` chặn cứng `HTTP 400` khi `keyId === 'key_system_master'`, và có một lỗi tiềm ẩn `SET raw_key = ?` khi xoay khóa thông thường (trái với Rule 10.1 yêu cầu `raw_key = ''` trong D1).
   - `functions/services/auth_service.ts` (`authenticateAdmin()`) trước đó chỉ so khớp `env.ADMIN_API_KEY` và phiên `members`, chưa đối chiếu mã băm SHA-256 trong bảng `mission_ai_api_keys` (khiến khóa tạo từ Web Admin không dùng được trên một số endpoint như `/api/db-status`, `/api/admin/temporary-token`, `/api/admin/audit-counters`).

---

## 2. Danh Sách File Đã Sửa & Tạo Mới
- **Backend API & Xác thực**:
  - [`functions/api/api-keys/index.ts`](../functions/api/api-keys/index.ts): Bổ sung đọc trạng thái `key_system_master` từ D1 trong `GET /api/api-keys` (chỉ trả `key_prefix`, không lộ `raw_key`) và hỗ trợ khởi tạo mới `is_master: true` trong `POST /api/api-keys` bằng WebCrypto CSPRNG (`24` bytes / `48` hex chars), lưu băm SHA-256 (`raw_key = ''`), ghi `security_logs` và rào quyền `SUPER_ADMIN` / `OWNER_MASTER` (chặn `403` với `ADMIN` thường — Rule 10.3).
  - [`functions/api/api-keys/[id].ts`](../functions/api/api-keys/[id].ts): Mở khóa `PATCH /api/api-keys/key_system_master` (tạo lại/xoay khóa, bật/tắt) và `DELETE /api/api-keys/key_system_master` (thu hồi sạch khỏi D1 khi sau này chuyển sang Cloudflare Pages Secret); vá `SET raw_key = ''` cho thao tác xoay khóa thường.
  - [`functions/api/api-keys/set-permissions.ts`](../functions/api/api-keys/set-permissions.ts): Bổ sung import `computeSha256` và rào quyền `SUPER_ADMIN` khi gán `ADMIN_FULL`.
  - [`functions/services/mission_service.ts`](../functions/services/mission_service.ts): Cấp vai trò `OWNER_MASTER` / `isSuperAdminOwner: true` / `scope: 'FULL'` cho bản ghi `key_system_master`.
  - [`functions/services/auth_service.ts`](../functions/services/auth_service.ts): Bổ sung kiểm tra mã băm SHA-256 trên `mission_ai_api_keys` trong `authenticateAdmin()`.
  - [`functions/api/sync.ts`](../functions/api/sync.ts), [`functions/api/admin/temporary-token.ts`](../functions/api/admin/temporary-token.ts), [`functions/api/admin/audit-counters.ts`](../functions/api/admin/audit-counters.ts), [`functions/api/notifications/logs.ts`](../functions/api/notifications/logs.ts), [`functions/api/notifications/subscribers.ts`](../functions/api/notifications/subscribers.ts), [`functions/api/giveaways/simulate.ts`](../functions/api/giveaways/simulate.ts): Đồng bộ nhận diện header `X-Admin-Key` / `X-Api-Key` / `Authorization: Bearer` / `X-Sync-Key` qua `authenticateAdmin()`.
- **Frontend Quản trị & Từ điển Song ngữ (Rule 9 & Rule 12)**:
  - [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx): Mở khóa thẻ Spotlight **`ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)`** với nút **`+ Tạo Mới ADMIN_API_KEY`**, **`Tạo Lại Khóa Mới`**, công tắc **Bật/Tắt**, nút **Thu Hồi**, nút tạo nhanh 1-click ở thanh Presets, mở khóa `ADMIN_FULL` trong Modal Tạo/Set Quyền, hộp thoại xác nhận nội bộ (thay `window.confirm`) và hộp thoại hiển thị mã đầy đủ 1 lần duy nhất.
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json): Khai báo song song đầy đủ khóa dịch VI/EN dưới `apiKeys.*`.
- **Kiểm thử & Tài liệu**:
  - [`scripts/tests/test_master_admin_api_key_unlock.ts`](../scripts/tests/test_master_admin_api_key_unlock.ts), [`package.json`](../package.json), [`CHANGELOG.md`](../CHANGELOG.md), [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md), [`docs/archive/CHANGELOG_ARCHIVE_2026.md`](archive/CHANGELOG_ARCHIVE_2026.md).

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trong Repo
- **Kiểm thử chuyên biệt `ADMIN_API_KEY`** (`npm run test:master-api-key`): **`8/8 PASS`** trên `node:sqlite` (khởi tạo `201`, lưu `raw_key = ''`, rào `403` chống leo thang đặc quyền của `ADMIN` thường, xác thực `OWNER_MASTER` trên toàn bộ dịch vụ, xoay khóa vô hiệu khóa cũ tức thì, bật/tắt và thu hồi sạch khỏi D1).
- **Toàn bộ 25 suite hồi quy** ([`docs/test_suite_full.log`](test_suite_full.log)): **`exit 0` — 25/25 suite PASS** (bao gồm `test:e2e-wrangler-messages` `14/14 PASS` và `test:e2e-wrangler-trust` `PASS`).
- **Kiểm tra bảo mật Rule 10** ([`docs/rule10_scan.log`](rule10_scan.log)): **`TOTAL_VIOLATIONS=0`** (`0` khóa lộ trên cả 3 biểu thức quét).
- **Kiểm tra đa ngôn ngữ Rule 12** (`npm run check:i18n`): **`50/50` file giao diện cốt lõi PASS** (`0` chuỗi tiếng Việt ghi cứng).
- **Kiểm tra kiểu TypeScript** ([`docs/tsc_full_check.log`](tsc_full_check.log)): `tsconfig.homepage.json` `exit=0`; `tsconfig.json` giảm từ `1.636` xuống **`1.619`** lỗi baseline toàn repo, **`0` lỗi TypeScript** tại toàn bộ các file chỉnh sửa trong đợt này.
- **Build & Lean Guard** ([`docs/build_success.log`](build_success.log), [`docs/deploy_all.log`](deploy_all.log)): **`exit 0`**, `Injected Build ID: 6864afe`, Lean Guard Pre `5/5 PASS` & Post `4/4 PASS` (`AdminApp 572.18 KB` < `600 KB`, `ApiKeysModule 153.27 kB`, `dist/_worker.js 7.95 MB` <= `10 MB`, `dist/ 70.81 MB` <= `85 MB`).
- **Kiểm chứng Live Production & Dọn Sạch Rule 7** ([`docs/verify_pages_release.log`](verify_pages_release.log), [`docs/live_master_api_key_verify.log`](live_master_api_key_verify.log)):
  - `verify-pages-release.mjs 6864afe`: **`5/5 PASS`** (`PRODUCTION_VERIFY_EXIT=0`, khớp `X-Build-Id: 6864afe` trên cả `universal-mall-shop.pages.dev` và `admin-universal-mall.pages.dev`).
  - Vòng đời live E2E trên D1 `47webdanganh`: `GET /api/api-keys` (`200`), `GET /api/db-status` (`200`, `118` bảng), `GET /api/admin/temporary-token` (`200`), `GET /api/admin/audit-counters` (`200`), `GET /api/admin/settings` (`200`), `PATCH /api/api-keys/key_system_master` xoay khóa (`200`, khóa cũ lập tức bị từ chối `403`, khóa mới `200`, `d1_raw_key_length = 0`), `DELETE /api/api-keys/key_system_master` (`200`).
  - Đối soát dọn sạch Rule 7 (`finally`): `residual_test_keys = 0`, `total_non_empty_raw_keys_in_d1 = 0`.

---

## 4. Commit ID & URL Môi Trường Live
- **Commit code & triển khai (`X-Build-Id`)**: `6864afe` — `feat(admin-api-keys): temporarily unlock ADMIN_API_KEY creation and rotation in Admin Portal`
- **Web Quản Trị Live**: https://admin-universal-mall.pages.dev/admin (Mục **Quản Lý Khóa API & Phân Quyền**)
- **Web Khách Live**: https://universal-mall-shop.pages.dev/

---

## 5. Hướng Dẫn Sử Dụng & Chuyển Sang Cloudflare Sau Này
1. **Tạo mới ngay trên Trang Quản Trị**:
   - Đăng nhập tài khoản Chủ Sàn (`SUPER_ADMIN`) tại `https://admin-universal-mall.pages.dev/admin` -> mở mục **Quản Lý Khóa API & Phân Quyền**.
   - Tại thẻ đầu tiên **`ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)`**, bấm nút **`+ Tạo Mới ADMIN_API_KEY`** (hoặc **`Tạo Lại Khóa Mới`** nếu muốn cấp lại mã khác) và sao chép mã đầy đủ hiển thị 1 lần trong hộp thoại.
2. **Khi chuyển sang vận hành chính thức trên Cloudflare sau này**:
   - Đặt biến bí mật `ADMIN_API_KEY` trong **Cloudflare Pages -> Settings -> Environment Variables (Secret)** cho `universal-mall-shop` và `admin-universal-mall`.
   - Quay lại thẻ **`ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)`** trên Web Quản Trị và bấm nút thùng rác (**Thu hồi khóa tạm trên Web Admin**) để xóa bản băm tạm thời khỏi D1 mà không cần sửa code.

---

## 6. Cách Khôi Phục (Rollback)
```bash
git revert 6864afe
npm run deploy:all
git push origin main
```
