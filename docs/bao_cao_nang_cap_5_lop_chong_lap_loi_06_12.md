# Báo Cáo Nâng Cấp Hệ Thống 5 Lớp Chống Lặp Lại Lỗi (`Swiss-Cheese Engineering Guardrails`) — 06/12/2026

## 1. Phạm Vi & Nguyên Tắc An Toàn
- **Phạm vi tác động**: Chỉ nâng cấp kiến trúc ghi nhớ, bản chụp DDL kiểm thử, hooks chặn sớm và cổng kiểm tra tự động (`0` chỉnh sửa mã nguồn runtime `src/` hoặc `functions/`, giữ nguyên bản live `387393f` trên `universal-mall-shop` & `admin-universal-mall`).
- **Áp dụng 2 tầng**: Vừa khóa trực tiếp trong kho lưu trữ dự án `47 web da nganh`, vừa kích hoạt ở cấu hình toàn cục `C:\Users\farm2\.gemini\config\` kèm skill khởi tạo 1 lệnh `project-guardrails` cho mọi dự án khác trên máy.

## 2. Kết Quả Đo Lường Trước & Sau Nâng Cấp

| Hạng mục | Trước nâng cấp | Sau nâng cấp | Trạng thái |
| :--- | :--- | :--- | :--- |
| **`AGENTS.md` + `GEMINI.md` (Workspace)** | `55.059 B` (`GEMINI.md` bị cắt cụt `3.308 B`, `AGENTS.md` bị loại khỏi nạp tự động, link cũ `13 web code game`) | **`10.741 B`** (`8.718 B` + `2.023 B`, giảm **`80,5%`**, `0` link cũ) + 3 rule chuyên đề `.agents/rules/*.md` | **PASS** |
| **Rule toàn cục `~/.gemini/config/`** | Nạp lặp 2 lần (`GEMINI.md` + `AGENTS.md`) | Cất bản sao lặp vào `archive_duplicates/AGENTS.md.bak` (`1` bản duy nhất) | **PASS** |
| **`KNOWN_ISSUES.md`** | `988` dòng (vượt trần `800` dòng của `read_file`), xếp phẳng theo ngày | **`196` dòng** (Bảng Quy Chuẩn 4 Mảng A–D ở đầu + `19` ISSUE mới nhất; `ISSUE-375..300` lưu tại `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`) | **PASS** |
| **Bản chụp Schema D1 thật** | Chưa có (unit test tự viết `CREATE TABLE` giả định) | [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (**`142` bảng, `243` index**, `0` dòng dữ liệu) + [`d1-schema-test-helper.mjs`](../scripts/lib/d1-schema-test-helper.mjs) | **PASS** |
| **Chốt chặn sớm `PreToolUse` & `pre-commit`** | Chỉ kiểm ở cuối quy trình pre-deploy | Chặn tức thì `< 25ms` PowerShell `> *.log` UTF-16LE, `curl` trần, `Invoke-WebRequest` thiếu `-UseBasicParsing` + Git hook `.githooks/pre-commit` (`173/173` tệp `.log` trong `docs/` đạt UTF-8 sạch) | **PASS** |
| **Cổng TypeScript `tscPass2`** | Trần tổng cố định `<= 1601` | Giữ `<= 1601` + **`Per-File Diff-Zero`** (`0` lỗi trên file mới, cấm tăng lỗi trên file sửa đổi trong `git diff`) + **`npm run tsc:ratchet`** hạ trần một chiều (`scripts/tsc-baseline.json`) | **PASS** |

## 3. Bằng Chứng Kiểm Chứng Thực Tế
- Nhật ký kiểm chứng UTF-8: [`docs/guardrails_upgrade_verify_06_12.log`](guardrails_upgrade_verify_06_12.log) (`ALL_GATES_EXIT=0`).
- Bộ kiểm thử mới #47 [`scripts/tests/test_engineering_guardrails_v1.ts`](../scripts/tests/test_engineering_guardrails_v1.ts) (`npm run test:guardrails`): **`6/6 PASS`**.
- Hồi quy tương thích cổng phát hành [`scripts/tests/test_post_4b4e86c_handoff_fixes.ts`](../scripts/tests/test_post_4b4e86c_handoff_fixes.ts): **`8/8 PASS`**.
