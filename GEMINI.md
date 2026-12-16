# GEMINI.md — Phụ Lục Đặc Thù Cho Tác Nhân Antigravity

> Toàn bộ 19 Quy Tắc Cốt Lõi dùng chung đã được nạp trực tiếp từ [`AGENTS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/AGENTS.md) (không sao chép lặp tại đây để bảo toàn ngân sách `20.000` tokens và tránh lệch phiên bản). Dưới đây chỉ ghi các ràng buộc công cụ riêng của môi trường Antigravity:

### 1. Kiểm Thử Trực Quan Trình Duyệt & Lưu Bằng Chứng WebP (Rules 16 & 17)
- Với mọi tính năng mới hoặc thay đổi giao diện/luồng người dùng, **BẮT BUỘC** ưu tiên dùng **Chrome DevTools MCP** (skill `chrome-devtools`) kiểm chứng trên cả khung nhìn Desktop `1366×768` và Mobile `390×844`, trên cả `/` (VI) và `/en/` (EN):
  - `list_console_messages`: `0` lỗi console / `pageerror`.
  - `list_network_requests`: `0` request `4xx`/`5xx` bất thường.
  - `evaluate_script`: `overflowPx <= 0` (`scrollWidth <= clientWidth`) và `0` ảnh vỡ (`naturalWidth === 0`).
  - `take_snapshot` + `click`/`fill` thao tác thật cho tính năng/UI vừa đổi, sau đó **tải lại trang (F5)** xác nhận trạng thái/dữ liệu được giữ nguyên.
- **Chống bỏ qua ngầm:** Nếu phiên hiện tại chưa kết nối được MCP `chrome-devtools`, phải báo rõ nguyên nhân cho người dùng (cấm lờ đi hoặc đánh dấu đạt); chỉ dùng `browser` subagent hoặc script Chromium E2E làm phương án dự phòng có ghi chú minh bạch.
- Nếu xuất ảnh chụp kiểm chứng từ trình duyệt để đưa vào báo cáo: nén chuẩn **WebP (`<= 350 KB`/ảnh)** và lưu kèm log vào `docs/visual_evidence/<slug_ngay>/` (cấm đặt trong `public/` hoặc `src/`, kiểm tra sạch secret theo Rule 10).

### 2. Quy Chuẩn Chuyên Đề Theo Ngữ Cảnh (`.agents/rules/`)
Khi can thiệp vào các mảng dưới đây, chủ động đọc thêm quy chuẩn chuyên sâu tương ứng:
- **CSDL D1, Giao dịch `db.batch()`, Tên cột thật & Concurrency**: [`.agents/rules/d1-schema-and-concurrency.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/d1-schema-and-concurrency.md)
- **Giao diện `<dialog>` Top Layer, Focus, Light/Dark Admin & i18n**: [`.agents/rules/ui-top-layer-and-i18n.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/ui-top-layer-and-i18n.md)
- **8 Cổng Phát Hành, Clean Worktree, Wrangler & Cloudflare Tokens**: [`.agents/rules/release-gates-and-cloudflare.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/release-gates-and-cloudflare.md)

### 3. Lộ Trình Đã Chốt & Quy Ước Xuất File Sau Thảo Luận
- **Kế hoạch tổng thể đã lưu (nhắc người dùng theo tiến độ khi cần):** Master Plan Chặng `0 → 8` (`Migration 0106..0110`, P0 Device Limit, Universal QR Core `v1.2`, 10 Danh mục số & Cờ quốc gia, 3 Đợt Vá Bảo Mật `P0→P2` `Suite #112–#114`) và **Lộ trình hợp nhất 3 Wave `$0`** (Wave 1: Chặng 9 CI/CD Auto-Rollback + giải tỏa 5 trần + TS `< 900` `Suite #115`; Wave 2: Chặng 10A tách 3 siêu tệp + fail-closed tài chính + Universal QR Pha 2 + TS `814` `Suite #116`; Wave 3: Chặng 10B Auto-Shop anti-spam & Bot Telegram săn nguồn hàng API → `/api/mcp/seller` `Migration 0111` `Suite #117`) đã hoàn tất 100% trên `main` (`docs/KE_HOACH_1_LAN_TOAN_BO_47WEB_16_12.md`, báo cáo `docs/bao_cao_trien_khai_3_wave_ch9_ch10a_ch10b_16_12.md`); riêng **Chặng 10C** (`Workers Paid`, `R2`, `Vectorize`, `AI`, `Queues`) giữ nguyên chờ xác nhận Billing (**Rule 15**).
- **Quy ước sau thảo luận:** Sau mỗi phiên thảo luận/đánh giá kỹ thuật trên dự án `47-web`, luôn xuất sẵn 1 tệp `.md` tổng hợp kết quả vào `docs/`.
