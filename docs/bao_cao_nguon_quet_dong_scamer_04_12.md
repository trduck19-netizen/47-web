# Báo Cáo Phát Hành: Động Cơ Quét Đa Nguồn Thực Tế & Hệ Thống Tạo Nguồn Quét Động Cho **Scamer** (`04/12/2026`)

## 1. Tóm Tắt Nhiệm Vụ & Kết Quả Thực Tế Trên Production

Triển khai hoàn chỉnh bản nâng cấp **Scamer Crawler v2** ([`apps/scamer/`](../apps/scamer/)) theo đúng 6 quyết định thiết kế đã chốt:

| Nguồn / Tính Năng | Cơ Chế Thực Thi | Kết Quả Đồng Bộ Live Thực Tế (`scamer-db`) |
| :--- | :--- | :--- |
| **`admin.vn` (`BUILTIN_ADMIN_VN`)** | Dual-Track HTML Crawler (quét Trang 1 + lùi dần 97 trang lịch sử qua `last_cursor`, kèm nút `Lô cũ` Backfill, đọc `.button-copy[data-value]`) | **`20` hồ sơ công khai đã duyệt** (`28` lượt nạp lũy kế), con trỏ đang ở **`Trang 4/97`** |
| **`adminvietnam.vn` (`BUILTIN_ADMINVIETNAM`)** | JSON API `/api/content.php?action=bootstrap` + đồng bộ GDV `/api/gdv.php?action=list` gắn `origin_type = 'EXTERNAL_SOURCE'` | Kết nối `OK` (`0` đơn tố cáo trên nguồn gốc), đồng bộ **`1` GDV nguồn ngoài (`AVN-1000` — Tớ Là Panda)** tách tab riêng trên `/quy-bao-hiem` |
| **`checkscam.com.vn` (`BUILTIN_CHECKSCAM_COM_VN`)** | Quét `/canh-bao` & `/ho-so/SC-*`, phân tách rạch ròi **`SOURCE_VERIFIED` (`Đã kiểm duyệt`)** với **`SOURCE_UNVERIFIED` (`Chờ duyệt`)**, lưu số che sao vào `scamer_masked_hints` + đồng bộ `/cam-nang/*` sang `DRAFT` | **`6` hồ sơ `Đã kiểm duyệt`** lên công khai + gợi ý trùng đầu–cuối (`VPBank 901*****868`, `MSB 800*****255`...), **`1` hồ sơ `Chờ duyệt` (`SC-2026-000058`)** nằm riêng ở Hàng đợi duyệt Admin, **`6` bài cẩm nang `DRAFT`** trong CMS |
| **`checkscam.vn` (`IMPORT_ONLY`)** | Không vượt Cloudflare WAF `HTTP 403`; bổ sung **Ô Dán Nhanh Thông Minh (`Smart Paste`)** + CSV/TSV Excel/JSON + nút **`Dò mở` (`Probe`)** | Nút `Dò mở` ghi nhận rõ `WAF_BLOCKED (HTTP 403)`; `Smart Paste` bóc tách xem trước chính xác đa bài phốt |
| **Tạo Nguồn Quét Mới Động (`+ Tạo nguồn quét mới`)** | Modal `<dialog>` 2 tầng (Cơ bản + Nâng cao), 6 adapter (`WP_REST_API`, `RSS_ATOM`, `SITEMAP_HTML`, `HTML_LIST_DETAIL`, `JSON_API`, `IMPORT_ONLY`), **Tự nhận diện cấu trúc**, **Quét thử 3 bài (0 ghi DB)** và **Xóa 2 chế độ** | Đã kiểm chứng trực tiếp tạo + tự nhận diện + xóa nguồn thử nghiệm trên trình duyệt live |

---

## 2. Lỗi Phát Hiện Qua Kiểm Thử & Cách Khắc Phục
1. **Biên từ Unicode `\b` trong `parseVietnameseAmountVnd`**: Ký tự `ỷ` (`1,5 tỷ`) và `đ` (`11.161.000đ`) không thuộc tập ASCII `\w` của JS Regex khiến `\b` cuối chuỗi không khớp → thay bằng `(?![a-zA-ZÀ-ỹ0-9])`.
2. **Tách STK 10 số đầu `09` khỏi SĐT trong `Smart Paste`**: Phát hiện trực tiếp khi kiểm tra trình duyệt (`STK MBBank: 0999888777` đi cùng `SĐT: 0900111222`) → bổ sung `capturedBankNumbers` không cho nhánh SĐT tự do bắt trùng STK đã nhận diện, kèm ca test hồi quy trong Suite 4 (`25/25 PASS`).

---

## 3. Bằng Chứng Kiểm Thử & Đo Lường Thực Tế

| Hạng Mục Kiểm Chứng | Tệp Log / Bằng Chứng Trong Repo | Kết Quả Thực Tế |
| :--- | :--- | :--- |
| **Migration `0003` (`scamer-db`)** | [`docs/scamer_d1_migration_0003_verify.log`](scamer_d1_migration_0003_verify.log) | `migrations=3/3`, `tables=19`, `bank_aliases=329` |
| **Rule 10 Security Scan** | [`docs/scamer_check_rule10.log`](scamer_check_rule10.log) | `TOTAL_VIOLATIONS=0` (`80` files Scamer + toàn bộ root repo) |
| **Rule 12 Song Ngữ VI/EN** | [`docs/scamer_check_i18n.log`](scamer_check_i18n.log) | `PASSED (28/28 files clean, 0 hardcoded Vietnamese strings)` + đối xứng `vi.json`/`en.json` |
| **TypeScript Strict (`tsc --noEmit`)** | [`docs/scamer_tsc_check.log`](scamer_tsc_check.log) | `exit 0` (`0` lỗi) |
| **5 Bộ Kiểm Thử SQLite (`node:sqlite`)** | [`docs/scamer_tests.log`](scamer_tests.log) | **5/5 suite PASS — 86/86 kiểm chứng** (`17 + 15 + 21 + 25 + 8`) |
| **Build & Lean Guard (`apps/scamer`)** | [`docs/scamer_build.log`](scamer_build.log) | `ScamerAdminApp 14.96 kB`, `SourceSyncImportModule 32.85 kB`, `dist/_worker.js 0.25 MB`, `dist/ 0.83 MB` (`PASSED`) |
| **Kiểm Chứng Trình Duyệt (`1366×768` VI & EN)** | [`docs/visual_evidence/scamer_crawler_v2_04_12/visual_check_summary.log`](visual_evidence/scamer_crawler_v2_04_12/visual_check_summary.log) + 11 ảnh WebP (`15.76–50.03 KB`) | Public (4 mục VI/EN) & Admin (6 mục tương tác VI/EN): `overflowPx=0`, `tableOverflowCount=0`, `brokenImages=0`, `consoleErrors=0` |
| **Đối Soát Live & Dọn Sạch Rule 7** | [`docs/scamer_live_verify.log`](scamer_live_verify.log) | `test_admins=0`, `test_sources=0`, `test_reports=0`; giữ nguyên `26` hồ sơ thật đã duyệt, `1` đơn nguồn ngoài chờ xác minh, `1` GDV nguồn ngoài, `6` bài nháp CMS |

---

## 4. Commit Phát Hành & Khôi Phục
- **Commit phát hành mã nguồn**: `b1618d1`
- **Live `X-Build-Id` đối soát**: `b1618d1` (khớp 100% trên cả `scamer.pages.dev/api/health` và `admin-scamer.pages.dev/api/health`, `pepper_fingerprint: e2558c30` khớp `scamer-sync-worker`)
- **Cách khôi phục (Rollback)**: `git revert b1618d1` và chạy lại deploy cho `apps/scamer/`.
