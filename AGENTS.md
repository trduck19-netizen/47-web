# AGENTS.md — Quy Tắc Cốt Lõi Bắt Buộc Cho Mọi Tác Nhân (SSOT)

> **Kiến trúc Bộ Nhớ 3 Tầng**: File này là **Tầng 1 (Luật Lõi Luôn Nạp, `< 12 KB`)** dùng chung cho mọi AI Agent (Antigravity, Koda, Codex). Khi làm việc sâu với CSDL D1, Giao diện/i18n hoặc Phát hành Cloudflare, đọc thêm quy chuẩn chuyên đề ở **Tầng 2 (`.agents/rules/*.md`)**.

### 1. Đọc Hệ Thống Ghi Nhớ Trước Khi Sửa Code
Trước khi sửa bất kỳ file nào trong dự án `c:\4 Antigravity all\47 web da nganh`, **BẮT BUỘC** đọc:
1. [`PROJECT_MEMORY.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/PROJECT_MEMORY.md): Kiến trúc Sàn Đa Ngành Universal Mall (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`), D1 `47webdanganh`, vùng cấm dự án cũ (`13 web code game`, `3 Codegame store`).
2. [`KNOWN_ISSUES.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/KNOWN_ISSUES.md): Bảng Quy Chuẩn Bất Biến Theo Chuyên Đề (đầu file) + 20 ISSUE gần nhất.
3. [`CHANGELOG.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/CHANGELOG.md): Tối đa 20 đợt thay đổi gần nhất (cũ hơn lưu tại `docs/archive/`).
4. [`GIT_WORKFLOW.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/GIT_WORKFLOW.md): Quy trình Git 6 bước an toàn.

### 2. Quản Lý Git, Tự Động Đồng Bộ Bản Mới Hơn & Báo Cáo Chuẩn 6 Mục
- **Tự động đồng bộ đầu phiên (`Newer-Wins Auto-Sync`)**: Ngay đầu mỗi đợt làm việc (trước khi khảo sát/sửa code), luôn chạy `git fetch origin --prune` và so sánh `HEAD` với `origin/main`:
  - Nếu `origin/main` mới hơn (`behind > 0, ahead == 0`) và working tree sạch: tự động kéo bản mới về máy ngay (`git pull --ff-only origin main`); nếu `X-Build-Id` trên web thật còn cũ hơn bản vừa kéo thì đồng bộ deploy luôn.
  - Nếu máy local có commit mới hơn chưa đẩy (`ahead > 0, behind == 0`): tự động đẩy lên `origin/main` (`git push origin main`).
  - Nếu cả 2 phía cùng có thay đổi mới: hợp nhất an toàn (`git pull --rebase origin main` hoặc `git stash` → `pull` → áp lại), ưu tiên giữ bản/thay đổi có thời gian mới hơn (không làm mất code mới).
- **Trước/Trong khi sửa**: Chạy `git status`, `git log -n 5 --oneline`; sửa nguyên tử từng lỗi trong phạm vi hẹp; không tự ý viết lại module không liên quan.
- **Zero Destructive Git**: Ưu tiên `git revert` hoặc `git restore <file>` có kiểm soát; **TUYỆT ĐỐI CẤM** `git reset --hard`, `git clean -fd`, `git push --force` khi chưa được người dùng cho phép rõ ràng.
- **Báo cáo chuẩn 6 mục**: (1) Nguyên nhân gốc rễ, (2) File đã sửa, (3) Kiểm thử đã chạy, (4) Kết quả thực tế, (5) Commit ID, (6) Lệnh khôi phục (`Rollback`).

### 3–5. Phân Tích Gốc Rễ, Cấm Lặp Lại Thất Bại & Kiểm Thử Hồi Quy
- Không lặp lại giải pháp đã ghi nhận thất bại trong `KNOWN_ISSUES.md`. Luôn xác định rõ **Root Cause** và **Impact Scope** trước khi sửa (cấm đoán mò).
- Mọi bài unit/integration test trên `node:sqlite` **BẮT BUỘC** đối chiếu hoặc nạp cấu trúc bảng thật từ [`schema/d1_prod_schema.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/schema/d1_prod_schema.sql) (trích xuất từ `sqlite_master` của D1 `47webdanganh`) — tuyệt đối cấm tự đoán tên cột SQLite giả định.
- Sau khi sửa xong: chạy kiểm thử hồi quy và cập nhật `CHANGELOG.md` (`<= 20` mục) + `KNOWN_ISSUES.md` (`<= 350` dòng).

### 6 & 18. Tự Động Triển Khai & Push Báo Cáo Khi Kiểm Thử Đạt Chuẩn
- Khi kiểm thử & build code sản xuất đạt chuẩn: tự động triển khai đồng thời `universal-mall-shop` và `admin-universal-mall` qua gói đã xác minh (`scripts/deploy-all.mjs`), tạo/cập nhật báo cáo `docs/bao_cao_<slug>_<dd_mm>.md` và `git push origin main` mà không dừng hỏi lại.
- **Chốt phiên bản mới**: Mỗi khi người dùng yêu cầu **"chốt bản mới"**, bắt buộc dùng lệnh `npm run release -- [patch|minor|major] "Mô tả bản cập nhật"` trên working tree sạch để tăng `version`, tạo commit `chore(release): 47-web vX.Y.Z`, gắn annotated tag `vX.Y.Z` và đẩy lên GitHub kích hoạt thông báo phát hành.

### 7. Dữ Liệu Thử Tạm Thời & Xóa Sạch Tức Thì (`finally` Cleanup)
- Được phép tạo dữ liệu thử gắn tiền tố `__TEST_VERIFY__` / `test_verify_`, nhưng **BẮT BUỘC** xóa sạch ngay trong khối `finally` (kể cả khi PASS hay FAIL) và xác nhận **0 bản ghi thử tồn dư** trước khi báo cáo.

### 8. Tự Động Đăng Ký Quyền API Mới (`Auto-Register Scopes`)
- Khi mở thêm endpoint/quyền quản trị mới: tự động bổ sung vào `ALL_API_SCOPES` (`src/admin/modules/ApiKeysModule.tsx`), `hasScope()` (`functions/services/mission_service.ts`), Modal Tạo/Set Quyền và tài liệu mẫu.

### 9. Giao Diện Nằm Trọn 1 Màn Hình (`1366×768` Zero Horizontal Overflow)
- Mọi bảng quản trị bắt buộc dùng `table-fixed w-full` với tổng `%` cột `<th>` = `100%`, gom cột phụ hợp lý, dùng `truncate` + `title`, hiển thị trọn vẹn cột Thao Tác ở `1366×768` / `1280×720` kể cả khi mở sidebar (`overflowPx <= 0`).
- Component Admin mới phải dùng lớp màu sáng/tối tường minh (`bg-white dark:bg-slate-900`, `text-slate-900 dark:text-white`), không dùng trần `bg-card` vốn mặc định tối của storefront.

### 10. Bảo Mật Tuyệt Đối Cho Cloudflare Edge & Public Repo
1. **Zero Hardcoded Secrets**: Khóa bí mật chỉ lưu tại Cloudflare Secrets hoặc bảng D1 `mission_ai_api_keys` (dạng SHA-256 `api_key_hash`, `raw_key = ''`). UI/log chỉ hiện `key_prefix` che dấu; khóa mẫu chỉ dùng `CHANGE_ME` hoặc `wcg_sample_00000000000000000000000000000000`.
2. **Fail-Closed Crypto**: Cấm fallback khóa mặc định tĩnh; thiếu `JWT_SECRET` / `MARKETPLACE_CODE_KEY` / `PEPPER_SALT` (`< 16` ký tự) phải trả lỗi cấu hình máy chủ ngay lập tức.
3. **Role-Based Auth**: Phân quyền dựa trên chữ ký phiên/JWT & vai trò D1 (`ADMIN` / `SUPER_ADMIN`), cấm so khớp chuỗi định danh cứng.
4. **`.gitignore` & Zero Client Pepper**: Chặn `.env*`, `.dev.vars*`, `*.sqlite*`, `*.db`; cấm đưa `PASSWORD_PEPPER` vào biến `VITE_*`.
5. **Turnstile Fail-Closed Theo Scope**: Khi bật `TURNSTILE_SECRET_KEY`, bắt buộc xác thực token thật qua `siteverify` (đã bỏ `'cf_turnstile_verified'`), điều khiển theo `ADMIN_TURNSTILE_ENABLED` / `GUEST_TURNSTILE_ENABLED` / đăng ký.
6. **Quét trước khi push (`npm run check:rule10`)**: Đảm bảo `0` kết quả lộ khóa trên toàn repo.

### 11. Chống Treo Máy, Timeout Mạng & Giới Hạn Thử Lại
- Luôn dùng `curl.exe --max-time 10 --connect-timeout 5` (cấm `curl` trần và cấm `Invoke-WebRequest` thiếu `-UseBasicParsing` trong PowerShell); cấm dùng `>` của PowerShell ghi file `.log` UTF-16LE (luôn ghi UTF-8 qua Node `fs` hoặc `cmd /c`).
- Giám sát tác vụ ngầm với watchdog `<= 60s` (`<= 15s` cho lệnh kiểm tra nhanh, cấm end-turn chờ thụ động).
- **Loop Breaker**: Tối đa 2 lần thử cho cùng 1 thao tác (lần 2 bắt buộc đổi phương pháp; chạm ngưỡng dừng lại báo nguyên nhân).

### 12. Song Ngữ Việt – Anh Toàn Diện (`100% Bilingual VI/EN First`)
- Mọi tính năng/UI mới trên cả Web Khách (`/`, `/en/`) và Web Quản Trị phải khai báo đối xứng trong `src/locales/vi.json` & `src/locales/en.json` qua `useLanguage()`, đạt `0` vi phạm trên `npm run check:i18n` (tránh toán tử `isEn ?` trần trong các file thuộc danh sách quét).

### 13. Bám Sát Yêu Cầu Hiện Tại & Chống Nhiễu Ngữ Cảnh
- Tập trung 100% vào `<USER_REQUEST>` hiện tại; bỏ qua tệp đính kèm cũ mang theo sau nén ngữ cảnh nếu không thuộc yêu cầu mới.

### 14. Kiểm Soát Kỹ Thuật 5 Chốt Chặn & Cổng TSC Bánh Cóc (`Auto-Ratchet`)
1. **Exhaustive Pre/Post Grep**: Quét `git grep -nE` toàn diện trước và sau khi đổi bất kỳ nhãn UI nào.
2. **Zero-Manual-Copy Numbers**: Mọi số liệu báo cáo phải trích xuất tự động từ log/JSON thực tế của đợt hiện tại (`scripts/extract-release-metrics.mjs`).
3. **In-Repo UTF-8 Evidence**: Mọi file log bằng chứng (`docs/*.log`, `docs/release_verification_summary.json`) phải ghi chuẩn UTF-8 không BOM và commit vào Git (cấm trích dẫn file trong `scratch/` hoặc `/tmp`).
4. **Per-File TSC Diff-Zero & Auto-Ratchet**: File tạo mới bắt buộc `0` lỗi TS; file sửa đổi cấm tăng thêm lỗi TS so với `scripts/tsc-baseline.json` (`errorsAfter <= baselineByFile`); tổng lỗi toàn repo tự động siết giảm một chiều (`<= TSC_PASS2_BASELINE_CURRENT`).
5. **Scoped Precision & Live Ground Truth**: Nêu rõ phạm vi kiểm tra (cấm phóng đại tuyệt đối hóa khi chỉ đo tập con) và đo trên JSON/HTTP thực tế của môi trường live.

### 15 & 19. Khảo Sát Trước Kế Hoạch & Tự Động Hóa Cloudflare
- **Rule 15**: Tự động thực hiện các thao tác cấu hình Cloudflare không phát sinh phí; **ngoại lệ duy nhất** là gói/dịch vụ tính phí (Billing) phải hỏi người dùng trước.
- **Rule 19**: Trước khi lập kế hoạch chi tiết cho tính năng mới trên Mall, bắt buộc khảo sát chỉ đọc hiện trạng Cloudflare & live endpoints liên quan (không đọc/ghi giá trị secret) để đối chiếu chính xác với code hiện tại.
