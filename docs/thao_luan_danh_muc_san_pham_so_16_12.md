# Đánh Giá & Góp Ý Cơ Cấu Danh Mục Con Cho Sàn Sản Phẩm Số (`47-web`)

- **Ngày thảo luận**: `16/12/2026`
- **Mốc mã nguồn đối chiếu**: `HEAD a2301552` (`src/data/industryPresets.ts`, `src/config/homepageSections.ts`, `src/config/sellerIndustries.ts`, `functions/api/seller/products/index.ts`, `functions/services/r2_digital_delivery_service.ts`, `functions/services/seller_discord_bot_service.ts`, `wrangler.toml`)

---

## 1. Nhận Xét Chung Về 8 Danh Mục Đề Xuất Trong Bảng

Bộ 8 danh mục đề xuất (`software-keys`, `code-templates`, `ai-tools`, `work-templates`, `design-media`, `ebooks-courses`, `vouchers-cards`, `tickets-vip`) đạt khoảng **85% độ phù hợp** cho một sàn thương mại sản phẩm số hiện đại: phân tách rõ ràng, tên ngắn gọn dễ dịch sang 6 ngôn ngữ (`en, vi, zh, th, lo, ru`), và bám đúng nhóm mặt hàng số có nhu cầu thật.

Tuy nhiên, khi đối chiếu trực tiếp với hạ tầng và mã nguồn hiện hành của `47-web`, có **4 điểm cần điều chỉnh trước khi chốt**:

---

## 2. 4 Điểm Cần Vá & Bổ Sung Khi Đối Chiếu Với Mã Nguồn Thật `47-web`

### 2.1. Đừng chôn lợi thế độc quyền của `47-web` ("Tài nguyên AI Agent / API / MCP")
- Hiện `47-web` đã xây sẵn nhóm `agent_consumables` (`src/data/industryPresets.ts`, `src/config/sellerIndustries.ts`) cùng các cơ chế hiếm trên thị trường: `REMOTE_MCP`, `X402_DIRECT`, `WEBHOOK`, thuê theo giờ, Auto-RFQ và `/api/mcp/buyer`.
- Trong bảng 8 mục, mục `3. Công cụ AI (ai-tools)` đang gộp chung cả tệp Prompt/công cụ phổ thông với gói lượt gọi MCP/API/Proxy → làm mờ ngách B2B/Developer/AI Agent.
- **Góp ý**: Giữ `ai-tools` cho Prompt/Workflow/công cụ AI phổ thông và tách riêng **`API, Proxy & Agent` (`agent-resources`, ánh xạ từ `agent_consumables`)** để đón đúng luồng khách dev & AI Agent.

### 2.2. Đối khớp cơ chế giao tự động với hạ tầng đang chạy thật (tránh hứa vượt hiện trạng)
- **Tải file R2 ký số (`R2_FILE`)**: Dịch vụ `functions/services/r2_digital_delivery_service.ts` (`Migration 0099`, tối đa `250 MiB/file`, HMAC signed URL 15 phút) đã hoàn thiện mã nguồn, **nhưng `wrangler.toml` hiện chưa gắn binding `DIGITAL_ASSETS_BUCKET`** (vẫn nằm trong Chặng 10C chờ bật Cloudflare R2 theo Rule 15). Nếu chưa bật R2, 5/8 danh mục (`2, 3, 4, 5, 6`) cần mặc định cho phép **`AUTO_VAULT` (giao link tải/Notion/Figma/mã kích hoạt 0s)** song song với `R2_FILE` để người bán đăng bán được ngay.
- **Mục `8. Vé & Nhóm VIP` ("Bot tự mở Role")**: `seller_discord_bot_service.ts` (`Migration 0106`) và `seller_telegram_bot_service.ts` hiện hỗ trợ bán hàng trong chat và mở ticket bảo hành, **chưa có luồng tự cấp/thu hồi Role Discord theo thời hạn gói hoặc sinh link mời 1 lần Telegram VIP**. Giai đoạn đầu nên mô tả đúng cơ chế hiện có: **Vé QR ECDSA / Mã kích hoạt / Link mời 1 lần (`AUTO_VAULT` / `WEBHOOK`)**, sau đó nâng cấp tự mở/gỡ Role ở pha kế tiếp.
- **Không khóa cứng 1 danh mục = 1 cơ chế giao**: Mỗi danh mục chỉ nên gợi ý `defaultFulfillmentMode`, còn người bán vẫn tự chọn linh hoạt giữa `AUTO_VAULT`, `R2_FILE`, `REMOTE_MCP`, `WEBHOOK`, `MANUAL_SERVICE`, `EXTERNAL_LINK`.

### 2.3. Có nên thêm mục `Khác` cho sản phẩm đặc thù? — **CÓ, RẤT CẦN THIẾT**
- Hiện `src/config/sellerIndustries.ts` có `id: 'other'` nhưng đang gắn nhãn **vật lý** (`defaultProductType: 'physical'`).
- Nên thêm **`Dịch vụ & Sản phẩm số khác` (`other-digital`, `defaultProductType: 'digital'`)** ở cuối danh sách vì 3 lý do:
  1. **Chứa sản phẩm số đặc thù không khớp 8–9 nhóm chính**: dịch vụ số làm theo yêu cầu (`MANUAL_SERVICE` có SLA như thiết kế riêng, tối ưu SEO, cài đặt server), tên miền (Domain), Dataset/dữ liệu chuyên ngành, Mod/Plugin game, bộ âm thanh/nhạc bản quyền, gói thuê theo giờ.
  2. **Tránh rác phân loại**: Không để người bán ép nhét sản phẩm lạ vào sai danh mục làm lệch bộ lọc & Hybrid Search.
  3. **Phễu dữ liệu mở rộng**: Khi Admin thấy một ngách trong `other-digital` đạt đủ mật độ sản phẩm (ví dụ `>= 15–20` sản phẩm), mới tách thành danh mục chính thức dựa trên nhu cầu thật.

### 2.4. Đồng bộ SSOT 3 tệp + Tương thích ngược D1 & Bố cục Trang chủ
- Hiện danh mục đang nằm rải rác và lệch ID ở 3 nơi:
  - `src/data/industryPresets.ts` (`software_ai`, `agent_consumables`, `accounts_keys`, `evouchers`, `services`, `gaming`)
  - `src/config/homepageSections.ts` (`cat_all`, `cat_software_ai`, `cat_accounts_keys`, `cat_evouchers`, `cat_services`, `cat_gaming` — đang thiếu `cat_agent_consumables`)
  - `src/config/sellerIndustries.ts` (`software_ai`, `agent_consumables`, `accounts_keys`, `voucher_ticket`, `digital_service`, `entertainment`, `other`)
- Khi chuyển sang bộ `slug` chuẩn mới, **bắt buộc hợp nhất về 1 SSOT + bảng `LEGACY_CATEGORY_ALIAS_MAP`** để sản phẩm đã lưu trong D1 (`software_ai`, `accounts_keys`, `voucher_ticket`, `digital_service`, `gaming`, `entertainment`) không bị ẩn khỏi bộ lọc.
- **Bố cục UI (`1366×768` & `390×844`)**: Với **10 danh mục số** (tách nút `Tất cả` ra cạnh thanh sắp xếp), lưới danh mục xếp vừa khít **`5 cột × 2 hàng`** trên Desktop (không bị lẻ ô) và cuộn ngang / `2 cột` gọn trên Mobile; đồng thời giữ cơ chế Bật/Tắt từng danh mục trong Admin (`HomepageSectionsModule`).
- **Phân tầng rủi ro kiểm duyệt**: Nhóm `software-keys` (tài khoản/key), `vouchers-cards` (thẻ nạp) và `other-digital` (sản phẩm đặc thù) có rủi ro tranh chấp cao hơn nhóm template/code → nên đặt mức kiểm duyệt AI (`ai-scan`) và bảo hành mặc định chặt hơn.

---

## 3. Bộ 10 Danh Mục Số Đề Xuất Hoàn Chỉnh (SSOT Cho `47-web`)

| # | Tên hiển thị ngắn (VI) | Nhãn `en` gốc (6 ngôn ngữ) | Mã `slug` chuẩn | Cơ chế giao gợi ý mặc định (linh hoạt đổi) | Ánh xạ từ dữ liệu D1 cũ |
|---|---|---|---|---|---|
| 1 | **Phần mềm & Key** | `Software & Keys` | `software-keys` | `AUTO_VAULT` (Kho key D1 0s) · Liveness ECDSA | `accounts_keys` |
| 2 | **Công cụ AI & Prompt** | `AI Tools & Prompts` | `ai-tools` | `AUTO_VAULT` / `R2_FILE` / `EXTERNAL_LINK` | `software_ai` |
| 3 | **API, Proxy & Agent** | `API & Agent Credits` | `agent-resources` | `REMOTE_MCP` / `WEBHOOK` / `X402_DIRECT` / `AUTO_VAULT` | `agent_consumables` |
| 4 | **Code & Web mẫu** | `Code & Templates` | `code-templates` | `R2_FILE` (Link ký số SHA-256) / `AUTO_VAULT` | *(mới)* |
| 5 | **Mẫu làm việc** | `Work Templates` | `work-templates` | `R2_FILE` / `AUTO_VAULT` (Notion, Sheets, Docs) | *(mới)* |
| 6 | **Đồ họa & Media** | `Design & Media` | `design-media` | `R2_FILE` / `AUTO_VAULT` (Figma, Preset, Audio/Video) | *(mới)* |
| 7 | **Sách & Khóa học** | `Ebooks & Courses` | `ebooks-courses` | `R2_FILE` / `AUTO_VAULT` (Mã khóa học / LMS) | `services`, `digital_service` |
| 8 | **Thẻ nạp, eSIM & Voucher** | `Cards, eSIM & Vouchers` | `vouchers-cards` | `AUTO_VAULT` 0s (Thẻ game, Gift Card, eSIM QR, E-Voucher) | `evouchers`, `voucher_ticket`, `gaming`, `entertainment` |
| 9 | **Vé & Nhóm VIP** | `Tickets & VIP` | `tickets-vip` | `AUTO_VAULT` (Vé QR ECDSA / Link mời 1 lần) · `WEBHOOK` | *(mới)* |
| 10 | **Dịch vụ & Sản phẩm số khác** | `Other Digital & Services` | `other-digital` | `MANUAL_SERVICE` (SLA) / `AUTO_VAULT` / `R2_FILE` / `EXTERNAL_LINK` | `other` (bản số) |

*(Nút **Tất cả / All Digital (`all`)** đặt làm tab mặc định ở thanh lọc phía trên để lưới danh mục bên dưới chia đúng `5 × 2` cân đối.)*
