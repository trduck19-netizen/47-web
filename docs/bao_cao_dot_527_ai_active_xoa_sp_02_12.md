# Báo Cáo Đợt 527 — Vá Kiểm Duyệt AI Tầng 1 Cho Gian Hàng `ACTIVE`, Hộp Thoại Xóa Sản Phẩm, Bộ Đếm Admin & Minh Bạch Cấu Hình Telegram

- **Ngày hoàn thành**: `02/12/2026`
- **Các commit đã triển khai**: `a2b4d08` (sửa toàn bộ logic backend/frontend) → `2acca54` (tăng tương phản nút đỏ trong modal xác nhận xóa sản phẩm)
- **Môi trường Production đã xác nhận (`X-Build-Id: 2acca54`)**:
  - Web Khách hàng & Seller Center: `https://universal-mall-shop.pages.dev`
  - Web Quản trị Admin: `https://admin-universal-mall.pages.dev`
- **Thư mục bằng chứng trực quan (`1366×768`)**: `docs/visual_evidence/dot_527_ai_active_xoa_sp_02_12/`

---

## 1. Giải Quyết Từng Hạng Mục Từ Đợt Kiểm Chứng Của Koda

### 1.1. Kiểm duyệt AI Tầng 1 trên luồng tạo & sửa sản phẩm của shop `ACTIVE`
- **Nguyên nhân gốc rễ cũ**: `functions/api/seller/products/index.ts` chỉ kích hoạt `evaluateSellerProductWithAi` khi `initialStatus === 'PENDING_REVIEW'`, nên sản phẩm của shop `ACTIVE` nhận thẳng `APPROVED` mà bỏ qua hoàn toàn Rule Engine lẫn bảng `ai_automation_logs`; `PUT /api/seller/products/:id` cũng chưa chạy Tầng 1.
- **Cách hoạt động mới sau khi sửa (`functions/api/seller/products/index.ts`, `functions/api/seller/products/[id].ts`, `functions/services/gemini_ai_service.ts`)**:
  - **Tầng 1 — Deterministic Rule Engine (`runDeterministicProductRules`)**: Chạy **đồng bộ trên MỌI thao tác tạo (`POST`) và sửa (`PUT`) sản phẩm của CẢ shop `ACTIVE` lẫn `TRIAL`**, không phụ thuộc `GEMINI_API_KEY`.
    - Đã bổ sung đầy đủ từ khóa lôi kéo ngoài sàn vào `OFF_PLATFORM_LURE`: `telegram` (`t.me/`, `telegram.me`, `\btelegram\b`), `zalo` (`zalo.me`, `inbox zalo`, `\bzalo\b`), `facebook` / `fb` / `messenger` (`facebook.com/`, `fb.com/`, `m.me/`, `\bfacebook\b`, `\bmessenger\b`, `ib/inbox/liên hệ fb|tele|zalo`).
    - Nếu vi phạm Tầng 1 (lôi kéo ngoài sàn, phishing/mã độc, quảng cáo lừa đảo, hoặc giá ngoài biên): **ép `status = 'REJECTED'` ngay lập tức** (tuyệt đối không duyệt hay đẩy lên gian hàng/Flash Sale), lưu `reject_reason`, vô hiệu hóa link bán chéo affiliate nếu đang sửa, và gọi đồng bộ `recordDeterministicRejectIfNeeded()` để ghi vào bảng `ai_automation_logs` (`model = 'rule_engine'`, `decision = 'REJECTED'`) + `admin_audit_logs`.
  - **Tầng 2 — Gemini AI Risk Scoring (`evaluateSellerProductWithAi`)**:
    - **Với shop `ACTIVE` tạo hoặc sửa sản phẩm sạch** (vượt qua Tầng 1): Tầng 2 Gemini **KHÔNG chạy** giữ hàng đợi; trạng thái kỳ vọng của sản phẩm sạch trên shop `ACTIVE` là **`APPROVED` ngay lập tức** (fast-path). Riêng trường hợp sản phẩm trước đó đang bị `REJECTED` được sửa lại sạch sẽ thì chuyển về `PENDING_REVIEW` và chạy Tầng 2 Gemini qua `context.waitUntil`.
    - **Với shop `TRIAL` tạo sản phẩm sạch (hoặc đổi giá)**: vào `PENDING_REVIEW` và chạy Tầng 2 Gemini qua `context.waitUntil` (nếu chưa cấu hình `GEMINI_API_KEY` sẽ an toàn giữ ở `PENDING_REVIEW`).
- **Bằng chứng kiểm live trên production (`a2b4d08`, Shop `ACTIVE` `sel_1796225503863_sh5km`)**:
  - Tạo **`__TEST_VERIFY__ AI Mod Telegram 527`** (`sprod_1796225713880_gix2n`, mô tả `"Liên hệ Telegram @test123 để mua"`): `POST /api/seller/products` → **HTTP `201`**, `status: "REJECTED"`, `ai_rule_flags: ["OFF_PLATFORM_LURE"]`, hiển thị badge **`Từ Chối`** + lý do tại bảng Seller Center và ghi dòng `rule_engine | REJECTED · 0/100` trong **Nhật Ký AI**.
  - Tạo **`__TEST_VERIFY__ AI Mod Clean 527`** (`sprod_1796225754232_fcy44`, mô tả `"Giftcode số hợp lệ giao tự động qua sàn"`): `POST /api/seller/products` → **HTTP `201`**, `status: "APPROVED"`, badge **`Đã Duyệt`** ngay.
  - Sửa **`sprod_1796225754232_fcy44`** thành `"Nhắn Messenger fb.com/testshop để mua"`: `PUT /api/seller/products/sprod_1796225754232_fcy44` → **HTTP `200`**, `status: "REJECTED"`, `ai_rule_flags: ["OFF_PLATFORM_LURE"]`, bảng lật ngay sang **`Từ Chối`** và ghi dòng `rule_engine | REJECTED · 0/100` thứ 2 trong **Nhật Ký AI**.

### 1.2. Sửa nút "Xóa" sản phẩm trong Seller Center & Xóa 2 sản phẩm test tồn dư trên Shop 02
- **Nguyên nhân lỗi**: `handleDeleteProduct` trong `src/components/seller/SellerCenterView.tsx` gọi `window.confirm(...)` — trình duyệt/Playwright tự động hủy hộp thoại native (`false`), làm bấm nút **Xóa** không có phản hồi nào.
- **Giải pháp**: Thay `window.confirm` bằng hộp thoại xác nhận trong ứng dụng (`pendingDeleteProduct`, song ngữ VI/EN trong `vi.json`/`en.json`), sau đó sửa độ tương phản nút xác nhận sang `bg-rose-600 hover:bg-rose-700 text-white` ở commit `2acca54`. Bổ sung hiển thị `reject_reason` ngay dưới badge `Từ Chối` trong bảng sản phẩm Seller & Admin.
- **Kiểm chứng live (`2acca54`)**: Tạo `__TEST_VERIFY__ Modal Contrast` (`sprod_1796226232052_up101`), bấm **Xóa** → mở modal `"Xác nhận xóa sản phẩm"` với nút đỏ **`Xóa sản phẩm`** rõ nét → bấm xác nhận → `DELETE /api/seller/products/sprod_1796226232052_up101` trả **HTTP `200`** (`"Đã xóa sản phẩm thành công."`) và sản phẩm biến mất khỏi danh sách. (Trước đó trên `a2b4d08` cũng đã bấm xóa thành công qua modal cả `sprod_1796225713880_gix2n` và `sprod_1796225754232_fcy44`).
- **Xử lý 2 sản phẩm test tồn dư của Koda trên Shop 02 (`sel_1796196164598_l0rd5`)**: Đã xóa mềm (`deleted_at IS NOT NULL`, `is_paused = 1`) cả **`Test AI Mod Telegram`** (`sprod_1796221736735_e5zj6`) và **`Test AI Mod Clean 526`** (`sprod_1796221917652_4jhtt`) kèm bump `catalog_epoch`, xác nhận `/api/sync-lite?nocache=1` không còn hiển thị ngoài trang chủ/Flash Sale.

### 1.3. Hai hạng mục phụ kèm theo
1. **Xóa/thu hồi tin nhắn CSKH (`buyer02` — `ORD-QR-S-231504-IUT`)**:
   - **Theo thiết kế bảo toàn bằng chứng đối soát**: Tài khoản Khách mua (`BUYER`) và Gian hàng (`SELLER`) không có chức năng xóa hoặc thu hồi tin nhắn đã gửi (`src/components/chat/ChatThreadPane.tsx:896-925` chỉ hiển thị nút **"Chép nội dung"**), nhằm tránh một bên xóa dấu vết khiếu nại. Phía **Admin** (`viewerRole === 'ADMIN'`) có nút ẩn tin nhắn vi phạm (`<EyeOff />` gọi `moderateHide`, vừa nâng hiển thị lên `opacity-50 group-hover:opacity-100`) khi Quản trị tối cao bật chế độ giám sát và cấp quyền `canModerateHide`.
2. **Tab "Sản Phẩm" trong Admin `SellerModerationModule` từng luôn hiện `(0)`**:
   - **Nguyên nhân**: `src/admin/modules/SellerModerationModule.tsx:89` từng đặt mặc định `productStatusFilter = 'PENDING_REVIEW'`, khiến API chỉ tải hàng chờ duyệt (`0` dòng) trong khi `<option value="">` lại render `Tất cả (${products.length})` thành **`Tất cả (0)`**.
   - **Giải pháp**: Cập nhật `GET /api/admin/seller-products` trả kèm `counts` (`total`, `pending_review`, `approved`, `rejected`) và sắp xếp `PENDING_REVIEW` → `REJECTED` → `APPROVED`; đổi mặc định `productStatusFilter = ''` (**Tất cả**). Kiểm live xác nhận vừa mở tab đã hiển thị **`Sản Phẩm (13)`** và 4 tùy chọn bộ lọc đúng số thật: **`Tất cả (13)`**, **`Chờ Duyệt (0)`**, **`Đã Duyệt (13)`**, **`Bị Từ Chối (0)`**.

### 1.4. Các điểm code & tài liệu đính chính
- **Gỡ `DEFAULT_OWNER_CHAT_ID` hardcode (`functions/services/telegram_service.ts`)**: Đã xóa hoàn toàn hằng số `DEFAULT_OWNER_CHAT_ID` (chat ID cá nhân đã gỡ tại `functions/services/telegram_service.ts:797`), chỉ lấy `chatId` từ `env.TELEGRAM_CHAT_ID` hoặc cấu hình D1; bổ sung `sendTelegramMessageDetailed()` để `handleSupportChatAi` ghi rõ trạng thái `[TG_SENT]` / `[TG_UNCONFIGURED (...)]` / `[TG_FAILED (...)]` vào log `CSKH` thay vì trả `false` âm thầm. **Lưu ý vận hành**: Cảnh báo leo thang CSKH qua Telegram chỉ gửi đi được sau khi Wilson cấu hình `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` (trong Cloudflare Secrets hoặc mục Cài Đặt Telegram). *(Ghi chú: giá trị cũ đã xóa khỏi code và báo cáo hiện tại; lịch sử commit Git trước đó vẫn lưu trữ bản cũ theo chính sách bảo toàn lịch sử Git.)*
- **Bằng chứng Migration `0068_ai_automation_v1` trên D1 production (`docs/d1_migration_verify.log`)**: Lý do lệnh `wrangler d1 execute` trong `d1:migrate-verify` trả `code: 7403` là token `CLOUDFLARE_API_TOKEN` đang nạp trong shell chỉ có quyền Pages deploy (không có quyền D1 API). Đã truy vấn xác nhận trực tiếp trên D1 `47webdanganh` (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`) qua Cloudflare MCP API: **`SCHEMA_MIGRATIONS_COUNT=68`**, bản ghi `{"id":"0068_ai_automation_v1","executed_at":"2026-12-02 14:04:50"}`, bảng `ai_automation_logs` có đủ **13 cột** và **3 chỉ mục**.
- **Đính chính vị trí nút `"AI Soạn Trả Lời"`**: Nút được định nghĩa tại [`src/admin/modules/MessagesModule.tsx:807-821`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/MessagesModule.tsx#L807-L821) và truyền xuống qua prop `composerExtraActions` vào [`src/components/chat/ChatThreadPane.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ChatThreadPane.tsx).

---

## 2. Kết Quả Kiểm Chứng Tổng Hợp (`2acca54`)

| Hạng mục kiểm tra | Nguồn log / Công cụ | Kết quả thực tế |
|---|---|---|
| Bộ test AI Đợt 2 + Vá Đợt 527 | `npm run test:ai-dot2` (`docs/test_ai_dot2_02_12.log`) | **`29/29 checks passed`** |
| Hồi quy MoMo Phase 1 | `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`) | **`55/55 checks passed`** |
| Quét chuỗi cứng VI/EN (48 file) | `npm run check:i18n` (`docs/check_i18n_02_12.log`) | **`48/48` file PASS (`0` chuỗi cứng)** |
| Quét bí mật Rule 10 | `npm run check:rule10` (`docs/check_rule10_02_12.log`) | **`TOTAL_VIOLATIONS=0`** |
| Kiểm tra TypeScript | `npx tsc --noEmit` (`docs/tsc_check_02_12.log`) | **`0` lỗi mới** trên toàn bộ các file đã sửa |
| Clean Build + Lean Guard | `npm run build -- --require-clean` & `check:lean` (`docs/deploy_all_527_02_12.log`) | **ALL `9/9 PASS`**, `_worker.js 7.68 MB`, `dist/ 70.43 MB` |
| Xác nhận D1 Migration `0068` | Cloudflare MCP D1 (`docs/d1_migration_verify.log`) | **`68/68` migrations**, `0068_ai_automation_v1` + 13 cột `ai_automation_logs` |
| X-Build-Id Live Edge | `curl.exe -sSI /api/sync-lite` cả 2 domain | **`X-Build-Id: 2acca54`** |
| Chrome E2E `1366×768` + WebP | `docs/visual_evidence/dot_527_ai_active_xoa_sp_02_12/antigravity_visual_check.log` | **`0px` tràn ngang (`1269.6px <= 1366px`)**, ACTIVE Telegram/Facebook reject `REJECTED` + log `Nhật Ký AI (2)`, Delete Modal nút đỏ sắc nét `HTTP 200`, Admin mặc định `Tất cả (13)` |
| Dọn dữ liệu thử (`Rule 7`) | Cloudflare MCP D1 + `/api/sync-lite?nocache=1` | `members=0`, `sellers=0`, `activeTestProducts=0`, `ephemeralAiLogs=0`, `TEST_HITS=0` |
