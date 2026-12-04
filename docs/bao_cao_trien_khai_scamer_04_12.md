# Báo Cáo Triển Khai Hệ Thống Tổng Hợp & Tra Cứu Lừa Đảo **Scamer** (`04/12/2026`)

## 1. Tóm Tắt Nhiệm Vụ & Kiến Trúc Đã Triển Khai

Triển khai mới hoàn toàn hệ thống độc lập **Scamer** đặt trong [`apps/scamer/`](../apps/scamer/) (0 byte ảnh hưởng tới bundle và CSDL của Sàn `universal-mall-shop`), gồm:

| Thành Phần | Địa Chỉ Live / Định Danh | Trạng Thái |
| :--- | :--- | :--- |
| **Trang Công Khai (mẫu `checkscam.vn`)** | https://scamer.pages.dev/ (VI) & https://scamer.pages.dev/en/ (EN) | `200 OK` |
| **Cổng Quản Trị Độc Lập (10 Module)** | https://admin-scamer.pages.dev/ | `200 OK` |
| **Cron Sync Worker (4 giờ/lần)** | https://scamer-sync-worker.synqpe.workers.dev/health | `200 OK` |
| **CSDL Cloudflare D1 Độc Lập** | `scamer-db` (`2342ca5b-80ba-4135-aa8e-7381def909fa`, APAC, 18 bảng, 329 alias NAPAS/VietQR) | `2/2` Migrations Verified |
| **Đồng Bộ `PEPPER_SALT` Fingerprint** | `e2558c30` (khớp 100% trên cả `scamer`, `admin-scamer` và `scamer-sync-worker`) | Verified |

### Tính Năng Cốt Lõi Đã Hoàn Thành
- **Trang Công Khai (`scamer.pages.dev`)**:
  - Tra cứu đa định danh 10 loại: `BANK_ACCOUNT` (76 ngân hàng/329 alias NAPAS VietQR, hỗ trợ tra cứu không cần chọn ngân hàng qua `account_number_hash`), `PHONE`, `WEBSITE`, `FACEBOOK`, `ZALO`, `TELEGRAM`, `TIKTOK`, `CRYPTO`, `EMAIL`, `NAME_ALIAS`.
  - Quét / tải ảnh mã **VietQR** (`/tra-cuu/qr`): giải mã chuẩn EMVCo/NAPAS cục bộ ngay trong trình duyệt (`BarcodeDetector` + `jsqr` lazy-loaded), không tải ảnh QR riêng tư lên máy chủ.
  - Danh sách tố cáo tổng hợp đa nguồn (`admin.vn`, `adminvietnam.vn`, `checkscam.com.vn`, `checkscam.vn`, Cộng đồng, Chính thức), trang chi tiết kèm Lightbox ảnh WebP & nút **Khiếu nại / Yêu cầu gỡ bài** (SLA 3 ngày làm việc).
  - Biểu mẫu gửi tố cáo 3 phân loại (`/gui-to-cao`) tự động nén ảnh bằng chứng WebP `<= 350 KB` tại trình duyệt + mã theo dõi tiến độ `RPT-XXXXXX` (`/theo-doi-don`).
  - Danh sách **Quỹ Bảo Hiểm / Giao Dịch Viên Uy Tín — Admin CS** (`/quy-bao-hiem`, `/gdv/:slug`) hỗ trợ đối chiếu chống Fake Admin (Real vs Fake).
  - Bản tin cảnh báo thủ đoạn mới (`/canh-bao`), hướng dẫn **Bot Check Telegram** (`/bot-check`, lệnh `/check`, `/gdv`) và Chính sách / Miễn trừ trách nhiệm (`/chinh-sach`).
  - Chế độ PII mặc định `MASKED_LIST_EXACT_MATCH` (che một phần ngoài danh sách, tra cứu khớp chính xác qua `id_hash`, `reporter_contact` luôn bí mật tuyệt đối) kèm công tắc `FULL_PUBLIC` trong Admin.
  - Song ngữ **100% Tiếng Việt (`/`) và Tiếng Anh (`/en/`)** (Rule 12).
- **Cổng Quản Trị (`admin-scamer.pages.dev`)**:
  - Xác thực máy chủ PBKDF2 100.000 vòng + `PASSWORD_PEPPER` + JWT HMAC-SHA256 đối soát `session_version` trong D1 (tự thu hồi phiên cũ khi đổi mật khẩu).
  - 10 module tải lười (`React.lazy()`): Tổng quan, Duyệt tố cáo, Hồ sơ tố cáo, Kho định danh hợp nhất, Quỹ bảo hiểm GDV, Khiếu nại & Gỡ bài, Đồng bộ 4 nguồn & Batch Import (CSV/JSON tối đa 5.000 dòng, có Dry Run), Bản tin CMS, Bot Telegram & Khóa API phân quyền Scope SHA-256 (Rule 8 & 10), và Cài đặt hệ thống (Công tắc PII, Đổi tên thương hiệu/thông báo ghim động, Audit Logs).
  - 100% bảng quản trị áp dụng `table-fixed w-full` chuẩn Rule 9 (`0px` tràn ngang tại `1366×768` với sidebar mở rộng).

---

## 2. Lỗi Phát Hiện Trong Kiểm Chứng Live & Khắc Phục (Root Cause)
1. **Chuyển trạng thái `PENDING -> APPROVED` bị giữ `CLEARED`**: Khi cộng đồng gửi đơn `PENDING` (`0` đơn duyệt), `recomputeIdentifierMetrics` ban đầu gán `risk_status = 'CLEARED'` và chặn ghi đè sau khi duyệt. Đã sửa tách biệt trạng thái `PENDING` (`risk_score = 0`) khỏi cờ giải oan thủ công `CLEARED` kèm `cleared_note` (`apps/scamer/functions/services/report_service.ts`, `_worker.ts`), bổ sung 2 ca test hồi quy (`Suite 2: 15/15 PASS`).
2. **Phân tích số tiền viết tắt tiếng Việt & SĐT che sao trên `admin.vn`**: Nâng cấp `parseVietnameseAmountVnd` (`"2,5 triệu" -> 2.500.000`, `"300k" -> 300.000`) và bỏ qua SĐT che `*` (`090500****`) hoặc trường `"Người tố cáo"` trong `apps/scamer/functions/services/connectors/registry.ts`.
3. **Tinh chỉnh giao diện sau kiểm chứng ảnh chụp**: Nới rộng chọn ngân hàng trên Hero Search (`sm:w-52`) để không xuống dòng và đồng bộ nhãn nguồn qua `t('sources.<key>')` trong cả Public và Admin để 100% song ngữ ở chế độ EN.

---

## 3. Bằng Chứng Kiểm Thử & Đo Lường Thực Tế (Trích Trực Tiếp Từ Log Trong Repo)

| Hạng Mục Kiểm Chứng | Tệp Bằng Chứng Trong Repo | Kết Quả Thực Tế |
| :--- | :--- | :--- |
| **D1 Migrations (`scamer-db`)** | [`docs/scamer_d1_migration_verify.log`](scamer_d1_migration_verify.log) | `migrations=2/2`, `tables=18`, `bank_aliases=329` |
| **Rule 10 Security Scan** | [`docs/scamer_check_rule10.log`](scamer_check_rule10.log) & [`docs/root_rule10_after_scamer.log`](root_rule10_after_scamer.log) | `TOTAL_VIOLATIONS=0` (`77` files Scamer + toàn bộ root repo `exit 0`) |
| **Rule 12 Bilingual i18n Guard** | [`docs/scamer_check_i18n.log`](scamer_check_i18n.log) | `PASSED (28/28 files clean, 0 hardcoded Vietnamese strings)` + đối xứng 100% `vi.json`/`en.json` |
| **TypeScript Strict Check** | [`docs/scamer_tsc_check.log`](scamer_tsc_check.log) | `exit 0` (`0` lỗi trên toàn bộ `src/`, `functions/`, `workers/`) |
| **5 Test Suites SQLite Thật (`node:sqlite`)** | [`docs/scamer_tests.log`](scamer_tests.log) | **5/5 suite PASS — 72/72 kiểm chứng** (`17 + 15 + 21 + 11 + 8`) |
| **Build & Lean Guard (`apps/scamer`)** | [`docs/scamer_build.log`](scamer_build.log) | `ScamerAdminApp 14.96 kB`, `dist/_worker.js 0.17 MB (176.6 kb)`, `dist/ 0.71 MB` (`PASSED`) |
| **Hồi Quy Lean Guard Sàn Chính** | [`docs/root_lean_regression_after_scamer.log`](root_lean_regression_after_scamer.log) | `9/9 PASS`, `0` warnings, `0` bytes thêm vào `universal-mall-shop` |
| **Kiểm Chứng Trực Quan Trình Duyệt (`1366×768`)** | [`docs/visual_evidence/scamer_launch_04_12/visual_check_summary.log`](visual_evidence/scamer_launch_04_12/visual_check_summary.log) + 11 ảnh WebP (`28.73–46.37 KB`) | Public (7 tuyến VI/EN) & Admin (10/10 module sidebar mở rộng VI + EN): `overflowPx=0`, `tableOverflowCount=0`, `brokenImages=0`, `consoleErrors=0` |
| **Đối Soát Live Production & Dọn Sạch Rule 7** | [`docs/scamer_live_verify.log`](scamer_live_verify.log) | `scamer.pages.dev` & `admin-scamer.pages.dev` đều trả `HTTP 200`, `X-Build-Id: 887960e`, `pepper_fingerprint: e2558c30` (khớp `scamer-sync-worker`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `has_test_verify_reports: false`, `has_test_verify_gdv: false`, `has_reporter_contact_leak: false` (`8` hồ sơ thật / `16` định danh sạch từ `admin.vn`) |

### Phạm Vi Chưa Kiểm Chứng Môi Trường Bên Thứ Ba (Minh Bạch Theo Quy Tắc)
- **Bot Telegram live & Turnstile live**: Đã kiểm chứng toàn bộ logic Webhook secret, `/check`, `/gdv` qua unit test (`Suite 5: 8/8 PASS`) và cấu trúc Fail-Closed; chưa kết nối token Bot Telegram thật (`telegram_configured: false`) do chưa có `TELEGRAM_BOT_TOKEN` và `TURNSTILE_SECRET_KEY` riêng cho `scamer` (chủ sở hữu chỉ cần gắn secret qua Cloudflare Dashboard là hoạt động ngay).
- **`checkscam.vn` automated fetch**: Bị Cloudflare WAF `HTTP 403` từ phía nguồn nên giữ cố định ở chế độ `IMPORT_ONLY` (nạp qua Admin CSV/JSON Import hoặc API `/api/v1/ingest`), không vượt chống bot.

---

## 4. Thông Tin Phát Hành, Commit & Cách Khôi Phục

- **Commit phát hành mã nguồn**: `887960e` (`887960ee261341300d2e378ad1c12fe9659eea1a`)
- **Live `X-Build-Id` đối soát**: `887960e` (`build_time: 2026-12-04T06:14:20.421Z`, khớp 100% trên cả `scamer.pages.dev/api/health` và `admin-scamer.pages.dev/api/health`; bản deploy preview: `https://7206ca01.scamer.pages.dev`, `https://57388c94.admin-scamer.pages.dev`; `scamer-sync-worker` Version ID: `bbf6838e-79be-4e8e-8d6f-586eba70c826`)
- **Tệp thông tin đăng nhập quản trị cục bộ (gitignored)**: `.scamer_admin_credentials.secret` trên máy chủ phát triển (không lưu trong Git theo Rule 10).
- **Cách khôi phục (Rollback)**:
  - Hoàn tác mã nguồn an toàn: `git revert 887960e` và triển khai lại.
  - Hệ thống `scamer` nằm tách biệt hoàn toàn trong `apps/scamer/` và D1 `scamer-db`, không ảnh hưởng tới `universal-mall-shop` hay `47webdanganh`.
