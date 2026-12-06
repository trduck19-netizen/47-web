# GEMINI.md — Phụ Lục Đặc Thù Cho Tác Nhân Antigravity

> Toàn bộ 19 Quy Tắc Cốt Lõi dùng chung đã được nạp trực tiếp từ [`AGENTS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/AGENTS.md) (không sao chép lặp tại đây để bảo toàn ngân sách `20.000` tokens và tránh lệch phiên bản). Dưới đây chỉ ghi các ràng buộc công cụ riêng của môi trường Antigravity:

### 1. Kiểm Thử Trực Quan Trình Duyệt & Lưu Bằng Chứng WebP (Rules 16 & 17)
- Khi thêm tính năng mới hoặc sửa lỗi tác động tới giao diện/luồng người dùng, **BẮT BUỘC** kiểm chứng trên trình duyệt thực tế (`browser` subagent hoặc script Chromium E2E) ở khung nhìn `1366×768` trên cả `/` (VI) và `/en/` (EN): xác nhận `overflowPx <= 0`, `0` ảnh vỡ, `0` lỗi console nghiêm trọng.
- Nếu xuất ảnh chụp kiểm chứng từ `browser` subagent để đưa vào báo cáo: nén chuẩn **WebP (`<= 350 KB`/ảnh)** và lưu kèm log vào `docs/visual_evidence/<slug_ngay>/` (cấm đặt trong `public/` hoặc `src/`, kiểm tra sạch secret theo Rule 10).

### 2. Quy Chuẩn Chuyên Đề Theo Ngữ Cảnh (`.agents/rules/`)
Khi can thiệp vào các mảng dưới đây, chủ động đọc thêm quy chuẩn chuyên sâu tương ứng:
- **CSDL D1, Giao dịch `db.batch()`, Tên cột thật & Concurrency**: [`.agents/rules/d1-schema-and-concurrency.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/d1-schema-and-concurrency.md)
- **Giao diện `<dialog>` Top Layer, Focus, Light/Dark Admin & i18n**: [`.agents/rules/ui-top-layer-and-i18n.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/ui-top-layer-and-i18n.md)
- **8 Cổng Phát Hành, Clean Worktree, Wrangler & Cloudflare Tokens**: [`.agents/rules/release-gates-and-cloudflare.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/release-gates-and-cloudflare.md)
