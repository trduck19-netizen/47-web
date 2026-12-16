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
- **Kế hoạch tổng thể đã lưu (nhắc người dùng theo tiến độ khi cần):** Master Plan Chặng `0 → 6` ([`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md)), Chặng `7` ([`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md)) và Discord Bot (`Migration 0106`, `Suite #106`) đã hoàn tất trên `main` (`HEAD 4051bb87`). **Lộ trình hợp nhất tiếp theo** (Đợt P0 vá copy API Key `raw_key` + khung Copy MCP 1 chạm + giới hạn mặc định `1` thiết bị linh hoạt `1..50` `Migration 0107`/`Suite #107` → Chặng 8 Universal QR `v1.2 Final` `Migration 0108`/`Suite #108` → Chặng 9 CI/CD & Auto-Rollback → Chặng 10) lưu tại [`docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md); chỉ triển khai từng Đợt khi có lệnh rõ ràng.
- **Quy ước sau thảo luận:** Sau mỗi phiên thảo luận/đánh giá kỹ thuật trên dự án `47-web`, luôn xuất sẵn 1 tệp `.md` tổng hợp kết quả vào `docs/`.
