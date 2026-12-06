# Báo Cáo Nâng Cấp Hệ Thống 5 Lớp Chống Lặp Lại Lỗi (`Swiss-Cheese Engineering Guardrails`) — 06/12/2026

## 1. Phạm Vi & Nguyên Tắc An Toàn
- **Phạm vi tác động**: Chỉ nâng cấp kiến trúc ghi nhớ, bản chụp DDL kiểm thử, hooks chặn sớm và cổng kiểm tra tự động (`0` chỉnh sửa mã nguồn runtime `src/` hoặc `functions/`, giữ nguyên bản live `387393f` trên `universal-mall-shop` & `admin-universal-mall`).
- **Áp dụng 2 tầng**: Vừa khóa trực tiếp trong kho lưu trữ dự án `47 web da nganh`, vừa kích hoạt ở cấu hình toàn cục `C:\Users\farm2\.gemini\config\` kèm skill khởi tạo 1 lệnh `project-guardrails` cho mọi dự án khác trên máy.

## 2. Kết Quả Đo Lường Trước & Sau Nâng Cấp

| Hạng mục | Trước nâng cấp | Sau nâng cấp | Trạng thái |
| :--- | :--- | :--- | :--- |
| **`AGENTS.md` + `GEMINI.md` (Workspace)** | `55.059 B` (`GEMINI.md` bị cắt cụt `3.308 B`, `AGENTS.md` bị loại khỏi nạp tự động, link cũ `13 web code game`) | **`10.741 B`** (`8.718 B` + `2.023 B`, giảm **`80,5%`**, `0` link cũ) + 3 rule chuyên đề `.agents/rules/*.md` | **PASS** |
| **Rule toàn cục `~/.gemini/config/`** | Nạp lặp 2 lần (`GEMINI.md` + `AGENTS.md`) | Cất bản sao lặp vào `archive_duplicates/AGENTS.md.bak` (`1` bản duy nhất) | **PASS** |
| **`KNOWN_ISSUES.md`** | `988` dòng (vượt trần `800` dòng của `read_file`), xếp phẳng theo ngày | **`196` dòng** tại mốc `ae9f75f` (Bảng Quy Chuẩn 4 Mảng A–D ở đầu + `19` ISSUE; lưu trữ `ISSUE-375..300` tại `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`). Ngưỡng hiện hành đồng bộ giữa `AGENTS.md` và `scripts/pre-commit-guard.mjs`: **`<= 20` ISSUE hoạt động & `<= 350` dòng** | **PASS** |
| **Bản chụp Schema D1 thật** | Chưa có (unit test tự viết `CREATE TABLE` giả định) | [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (**`142` bảng, `243` index**, `0` dòng dữ liệu) + [`d1-schema-test-helper.mjs`](../scripts/lib/d1-schema-test-helper.mjs) | **PASS** |
| **Chốt chặn sớm `PreToolUse` & `pre-commit`** | Chỉ kiểm ở cuối quy trình pre-deploy | Chặn tức thì `< 25ms` PowerShell `> *.log` UTF-16LE, `curl` trần, `Invoke-WebRequest` thiếu `-UseBasicParsing` + Git hook `.githooks/pre-commit` (tại mốc `ae9f75f`: `check:utf8-logs` kiểm `65` log phát hành giám sát, `pre-commit-guard` kiểm `173` tệp cấp 1 `docs/*.log`; tái kiểm độc lập 4 phạm vi tại [`utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log)) | **PASS** |
| **Cổng TypeScript `tscPass2`** | Trần tổng cố định `<= 1601` | Giữ `<= 1601` + **`Per-File Diff-Zero`** đối chiếu từ `baselineSha` (`b8f7b2d`, fail-closed trên shallow clone, CI `fetch-depth: 0`) + **`npm run tsc:ratchet`** hạ trần một chiều (`scripts/tsc-baseline.json`) | **PASS** |

## 3. Bằng Chứng Kiểm Chứng Thực Tế & Ghi Chú Minh Bạch (Hậu Kiểm Koda §2, §4, §5a)
- Nhật ký kiểm chứng UTF-8 tại mốc `ae9f75f`: [`docs/guardrails_upgrade_verify_06_12.log`](guardrails_upgrade_verify_06_12.log) (`ALL_GATES_EXIT=0`, ghi phần `check:utf8-logs` gồm `65` tệp log phát hành giám sát).
- Nhật ký kiểm toán UTF-8 tái lập độc lập 4 phạm vi (`scratch/gate_logs_075637c = 10`, `check:utf8-logs = 75`, `pre-commit-guard` `docs/*.log = 186`, đệ quy `docs/**/*.log = 201`, tất cả `0` lỗi): [`docs/utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log) (`UTF8_DOCS_FULL_AUDIT_EXIT=0`).
- **Ghi chú minh bạch về commit `ae9f75f`**: Khi chuyển mã 8 tệp `.log` UTF-16LE cũ trong `docs/` sang UTF-8+LF, commit `ae9f75f` có chuyển mã [`docs/scamer_live_verify.log`](scamer_live_verify.log) (nhật ký từ đợt 04/12 build `b1618d1`: `1.378 B` UTF-16LE CRLF → `658 B` UTF-8 LF) — chỉ chuyển bảng mã/ký tự xuống dòng, **0** thay đổi nội dung hay mã nguồn `apps/scamer/**`.
- Bộ kiểm thử [`scripts/tests/test_engineering_guardrails_v1.ts`](../scripts/tests/test_engineering_guardrails_v1.ts) (`npm run test:guardrails`): **`7/7 PASS`** (bổ sung ca #7 kiểm `baselineSha` bắt commit giữa + fail-closed shallow clone + chặn `KNOWN_ISSUES.md` 351 dòng).
- Hồi quy tương thích cổng phát hành [`scripts/tests/test_post_4b4e86c_handoff_fixes.ts`](../scripts/tests/test_post_4b4e86c_handoff_fixes.ts): **`8/8 PASS`**.
