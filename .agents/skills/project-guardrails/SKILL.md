---
name: project-guardrails
description: Khởi tạo, kiểm toán hoặc nâng cấp Hệ Thống 5 Lớp Chống Lặp Lại Lỗi (Swiss-Cheese Engineering Guardrails) cho bất kỳ dự án mới hoặc hiện có nào: (1) Bộ nhớ 3 tầng AGENTS.md/GEMINI.md không bị tràn token, (2) KNOWN_ISSUES.md phân nhóm theo chuyên đề + lưu trữ tự động <= 20 mục, (3) Bản chụp Schema CSDL thật (D1/SQLite SSOT) cho unit test, (4) Chốt chặn sớm PreToolUse + Git pre-commit hook (chống UTF-16LE .log, curl trần, lộ secret), và (5) Cổng TypeScript Bánh cóc một chiều (Per-File Diff-Zero + Auto-Ratchet). Kích hoạt khi người dùng muốn áp dụng bộ quy chuẩn chống lặp lỗi cho dự án mới.
---

# Project Guardrails Starter Kit (5-Layer Swiss-Cheese Defense)

Skill toàn cục này giúp nhân bản nhanh kiến trúc **5 Lớp Chống Lặp Lại Lỗi** sang bất kỳ dự án nào trên máy chỉ bằng 1 lệnh khởi tạo không phá hủy dữ liệu cũ.

## Lớp bảo vệ đã tự động kích hoạt Toàn Cục (Mọi dự án trên máy đều hưởng sẵn)

Ngay cả khi chưa chạy script khởi tạo cho repo mới, mọi phiên làm việc trên máy đã tự động có sẵn:
1. **Luật toàn cục đã khử trùng lặp**: `C:\Users\farm2\.gemini\config\GEMINI.md` (chỉ nạp 1 lần, không còn nạp đúp với `AGENTS.md`).
2. **Chốt chặn `PreToolUse` toàn cục**: `C:\Users\farm2\.gemini\config\hooks.json` + `C:\Users\farm2\.gemini\config\pre_tool_guard.cjs` tự động chặn trước khi lệnh chạy:
   - Dùng `>` / `>>` / `Out-File` thiếu `-Encoding utf8` của PowerShell ghi file `.log` gây lỗi UTF-16LE BOM.
   - Gõ `curl` trần hoặc `Invoke-WebRequest` thiếu `-UseBasicParsing` gây treo máy nền.
   - Chạy trình cài đặt UAC tương tác (`winget install`, `msiexec`).
   - Lệnh Git xóa lịch sử (`git reset --hard`, `git clean -fd`, `git push --force`) — bắt buộc hỏi xác nhận người dùng.

---

## Cách khởi tạo 5 Lớp Bảo Vệ vào một Dự án Mới (1 lệnh)

Chạy script khởi tạo đi kèm skill tại thư mục gốc của dự án đích:

```powershell
node "C:/Users/farm2/.gemini/config/skills/project-guardrails/scripts/init-guardrails.mjs" --target="."
```

Nếu dự án sử dụng **Cloudflare D1**, truyền thêm tên database để tạo sẵn công cụ xuất Schema thật (`schema/d1_prod_schema.sql`) và bộ nạp unit test `node:sqlite`:

```powershell
node "C:/Users/farm2/.gemini/config/skills/project-guardrails/scripts/init-guardrails.mjs" --target="." --d1="<ten_database_d1>"
```

### Những gì script sẽ tạo ra (chế độ an toàn — không ghi đè file đã có nếu không truyền `--force`):
1. **`AGENTS.md` + `GEMINI.md` + `.agents/rules/`**: Khung bộ nhớ 3 tầng gọn nhẹ (`< 12 KB` tổng cộng, không bao giờ bị cắt cụt ở trần `24 KB` của Antigravity).
2. **`KNOWN_ISSUES.md` + `CHANGELOG.md` + `docs/archive/`**: Tách **Bảng Quy Chuẩn Bất Biến Theo Chuyên Đề (A–D)** ở đầu file khỏi danh sách tối đa `20` sự cố gần nhất.
3. **`.githooks/pre-commit` + `scripts/pre-commit-guard.mjs`**: Tự động kích hoạt `git config core.hooksPath .githooks` để kiểm tra giới hạn 20 mục, mã hóa UTF-8 log và quét rò rỉ khóa bí mật trước mỗi lần `git commit`.
4. **`scripts/update-tsc-baseline.mjs`** *(nếu có `tsconfig.json`)*: Cổng bánh cóc một chiều cho TypeScript (`scripts/tsc-baseline.json`) — cấm tuyệt đối phát sinh lỗi TS mới trên file sửa đổi/tạo mới.
5. **`scripts/export-d1-schema.mjs` + `scripts/lib/d1-schema-test-helper.mjs`** *(nếu truyền `--d1`)*: Trích xuất DDL thật từ `sqlite_master` của D1 về `schema/d1_prod_schema.sql` để mọi unit test bắt lỗi sai tên cột ngay tức thì.
