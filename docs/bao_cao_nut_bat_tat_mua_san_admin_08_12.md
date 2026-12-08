# Báo Cáo Triển Khai Nút Bật/Tắt Hiển Thị Mục Thuê / Mua Sàn Trong Admin (`68e66dd` — 08/12/2026)

## 1. Mục tiêu & Nguyên nhân gốc rễ
- Người quản trị cần nút bật/tắt trực tiếp ngay tại trang **`Khách Thuê / Mua Sàn (Leads)`** (`https://admin-universal-mall.pages.dev/admin#/platform-leads`) để ẩn hoặc hiện công khai mục **Thuê / Mua Sàn (`Giải pháp mở sàn` — `/giai-phap-san` & `/en/giai-phap-san`)** trên Web Khách mà không cần sửa mã hay deploy lại.
- Trước đợt này, liên kết chân trang (`MallFooter.tsx`), trang giới thiệu (`UniversalMallView.tsx` → `PlatformSolutionsView`) và API đăng ký công khai `POST /api/platform-leads` / `/api/tenant-leads` luôn mở cố định.
- **Phạm vi an toàn**: `0` migration D1 mới (lưu bền vững trong bảng `system_settings` khóa `platform_solutions_public_enabled`, mặc định `true` khi chưa khởi tạo, ghi nhật ký kiểm toán `security_logs` trong cùng 1 `db.batch()` nguyên tử); `0` chỉnh sửa `apps/scamer/**`, giữ nguyên `key_system_master`, dữ liệu demo live, `7/7` cờ Digital OFF & P2P Pilot OFF.

## 2. Tệp đã tạo / sửa (`58f9f2e` → `68e66dd`)
- **Backend & Edge Worker**:
  - `functions/api/platform-leads/visibility.ts` *(mới)*: `GET` công khai (`Cache-Control: no-store`, `CDN-Cache-Control: no-store`, phân tách 3 trạng thái `OK` / `500 CORRUPT_SETTING` / `503 READ_ERROR`), `PUT`/`PATCH` khóa quyền `verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL')`, ghi nguyên tử `db.batch()` (`system_settings` + `security_logs` ghi đúng `actor_name` từ `key_name` + rào hậu điều kiện `json('{"bad_invariant')`).
  - `functions/api/platform-leads/index.ts`: Khóa `GET` & nhánh bypass `POST` bằng `PLATFORM_LEADS_FULL`; khi công tắc TẮT, chặn `POST` công khai bằng `403 PLATFORM_SOLUTIONS_DISABLED` (`503 VISIBILITY_UNAVAILABLE` khi lỗi đọc D1) trong khi Admin vẫn tạo lead bình thường; nhận đủ tên trường chuẩn và alias frontend (`plan_type`, `expected_domain`, `industry`).
  - `functions/services/mission_service.ts`: Bổ sung `'PLATFORM_LEADS_FULL'` vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES` để phiên `ADMIN` JWT giữ nguyên quyền trong khi chặn khóa API chỉ có `MISSIONS_FULL`.
  - `functions/_worker.ts`: Định tuyến `/api/platform-leads/visibility` & `/api/platform-solutions/visibility` **trước** wildcard `:id`, trả `405 METHOD_NOT_ALLOWED` (`Allow: GET, HEAD, PUT, PATCH, OPTIONS`) cho phương thức không hỗ trợ.
- **Giao diện Admin, Web Khách, Dịch vụ & Đa ngôn ngữ**:
  - `src/admin/modules/PlatformLeadsModule.tsx` *(lazy-loaded trong `AdminApp.tsx`)*: Thêm thẻ điều khiển sáng/tối tường minh (`bg-white dark:bg-slate-900`) ngay trên cùng `#/platform-leads` với công tắc `role="switch"` chuẩn Tailwind v3 (`h-6 w-11`, `translate-x-6` ↔ `translate-x-1`), trạng thái `loading | ready | error` + nút Thử lại, mốc cập nhật và nút Xem thử theo ngôn ngữ VI/EN.
  - `src/components/mall/MallFooter.tsx` & `src/components/mall/UniversalMallView.tsx`: Đọc `/api/platform-leads/visibility` 3 trạng thái `'loading' | 'on' | 'off'` (fail-closed `'off'` khi lỗi, không nháy form khi đang ẩn), ẩn mục `"Giải pháp mở sàn"` ở chân trang và hiển thị khung thông báo song ngữ (`platform-solutions-hidden-notice`) khi truy cập trực tiếp `/giai-phap-san` hoặc `/en/giai-phap-san`.
  - `src/services/dataService.ts` & `src/admin/services/adminDataService.ts`: `submitTenantLead()` gọi `/api/tenant-leads` trước và fail-closed khi nhận `403`/`503` (không ghi `localStorage` báo thành công giả); `adminDataService.createTenantLead()` truyền kèm header xác thực Admin (`Authorization`, `X-Admin-Key`).
  - `src/locales/vi.json`, `src/locales/en.json`: Thêm 19/19 khóa đối xứng `platformSolutionsToggle.*` (`5,203/5,203`).
  - `scripts/tests/test_post_210a396_and_tg_wave2.ts`: Mở rộng Bước 11 kiểm tra toàn diện `no-store`, `401`, khóa `MISSIONS_FULL` (`403`) vs `PLATFORM_LEADS_FULL` (`200` + `security_logs.actor_name`), `403`/`503` fail-closed, `201` Admin alias, `500 CORRUPT_SETTING`, `503 READ_ERROR` và kiểm tra tĩnh định tuyến/Tailwind v3/UI.

## 3. Kiểm thử & Phản biện ngữ cảnh lạnh (Cold Review)
- **Cold-Context Adversarial Review ([`docs/cold_review_68e66dd.md`](cold_review_68e66dd.md))**: Vòng 1 phát hiện 3 P1 (`verifyAdminAuth` mặc định `MISSIONS_FULL`, `submitTenantLead` nuốt `403`/thiếu header Admin, Tailwind v3 không có `translate-x-4.5`), 2 P2 và 3 LOW → vá trọn vẹn ở `68e66dd` → **Vòng 2 Sign-Off: PASS (`0 P0, 0 P1, 0 P2`)**.
- **8-Gate Clean-Worktree Build-Once ([`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_68e66dd.json`](release_metrics_68e66dd.json))**:
  - `DIRTY_FILES=0`, `cleanWorktree=true`, **`8/8` cổng PASS (`0` skipped)**:
    - `tscPass1=0`; **`tscPass2=1,580 <= 1,581`** (`delta=-21` vs `1,601`, `56` TS files checked, `perFileDiffZeroPassed=true`, `PlatformLeadsModule.tsx` `8 <= 9`).
    - `check:rule10=0`; `check:i18n=0` (`77/77`, `5,203/5,203` khóa VI/EN).
    - **`leanMatchesDeployExact=true`**: `AdminApp-CmEExGen.js = 251,888 B / 245.98 KiB` (dư `354.02 KiB < 600 KiB`), `_worker.js = 7,776,485 B / 7.42 MiB`, `dist = 2,581 files / 75,170,056 B / 71.69 MiB` (`digest=b319b7000af31750...`).
    - **`npm test`: `59/59` bộ PASS (`271` `✅` + `22` `✓` = `293` pass markers, `0` failed)**; `cartRiskBrowser` PASS; `utf8LogGuard` PASS (`9/9` scratch, `108/108` deploy).

## 4. Kết quả triển khai & Kiểm chứng Live thực tế
- **Dual-Pages Deploy ([`docs/deploy_all_68e66dd.log`](deploy_all_68e66dd.log))**: `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `56df44cf` (`116` files), Admin `b0dfb80b` (`116` files), `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Production Verify ([`docs/verify_pages_release_68e66dd.log`](verify_pages_release_68e66dd.log))**: `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=68e66dd` cả 2 miền, D1 `shop: 7–10 ms` / `admin: 7–10 ms`; live API `GET /api/platform-leads/visibility` & `/api/platform-solutions/visibility` trả `200` (`no-store`), `PUT` ẩn danh `401`, `POST` `405` (`Allow: GET, HEAD, PUT, PATCH, OPTIONS`).
- **Live Browser QA `1366×768` ([`docs/browser_qa_68e66dd.log`](browser_qa_68e66dd.log), ảnh WebP `47.08 KiB` tại [`docs/visual_evidence/platform_solutions_toggle_08_12/live_68e66dd_admin_toggle.webp`](visual_evidence/platform_solutions_toggle_08_12/live_68e66dd_admin_toggle.webp))**:
  - Bật/tắt 2 chiều thực tế trên `admin-universal-mall.pages.dev/admin#/platform-leads`: Tắt OFF → chân trang Web Khách còn `0` liên kết `/giai-phap-san`, mở trực tiếp `/giai-phap-san` & `/en/giai-phap-san` hiện thông báo tạm ẩn song ngữ (`formCount=0`) → Bật lại ON → liên kết chân trang (`1`) và trang `/giai-phap-san` (`formCount=1`) khôi phục tức thì.
  - `overflowPx=0`, `0` ảnh vỡ, `0` lỗi console; trạng thái cuối trên live xác nhận **`enabled: true`** (giữ nguyên hiển thị mặc định cho đến khi bạn tự gạt TẮT trong Admin).

## 5. Commit ID
- Triển khai ban đầu: `58f9f2e`
- Hardening sau Cold Review (bản live hiện tại): **`68e66dd`** (`68e66dd3678ad57c3ec798b9429704cb8a44b358`)

## 6. Lệnh khôi phục (`Rollback`)
```bash
git revert --no-commit 68e66dd 58f9f2e && git commit -m "revert(platform-leads): rollback visibility toggle" && npm run build && node scripts/deploy-all.mjs
```
