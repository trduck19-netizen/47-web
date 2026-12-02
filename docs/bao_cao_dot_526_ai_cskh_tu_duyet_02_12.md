# Báo Cáo Đợt 526 — Triển Khai Đợt 2: AI CSKH 24/7 (Kèm Copilot & Telegram) & AI Tự Duyệt Sản Phẩm 2 Tầng (`GEMINI_API_KEY` + Rule Engine)

- **Ngày thực hiện**: `02/12/2026`
- **Commit mã nguồn đã triển khai**: `83b7337` (nối tiếp `3c715c6`)
- **Môi trường Production đã xác nhận (`X-Build-Id: 83b7337`)**:
  - Web Khách hàng: `https://universal-mall-shop.pages.dev`
  - Web Quản trị Admin: `https://admin-universal-mall.pages.dev`
- **Thư mục bằng chứng trực quan (`1366×768`)**: `docs/visual_evidence/dot_526_ai_cskh_product_mod_02_12/`

---

## 1. Tóm Tắt Những Gì Đã Hoàn Thành

### A. Hạ tầng AI & CSDL (`Migration 0068_ai_automation_v1`)
- Bổ sung Migration `0068_ai_automation_v1` (`functions/services/d1_service.ts` & `scripts/verify-and-apply-d1-migrations.mjs`) tạo bảng `ai_automation_logs` cùng chỉ mục truy vấn nhanh, đã áp và xác nhận trực tiếp trên D1 `f1c32d22-9ad3-41a7-93a4-e9025240c6b2`.
- Xây dựng dịch vụ lõi `functions/services/gemini_ai_service.ts`:
  - Lưu cấu hình runtime trong `system_settings` (`wcg_ai_automation_config_v1`).
  - Đọc khóa bí mật `env.GEMINI_API_KEY || env.AI_API_KEY` từ Cloudflare Secrets (tuân thủ `Rule 10`, không hardcode khóa; hoạt động an toàn ở chế độ dự phòng khi chưa cấu hình secret).
  - Gọi Gemini `generateContent` (`GEMINI_MODEL` mặc định `gemini-2.5-flash` -> fallback `gemini-2.0-flash`, `responseMimeType: 'application/json'`, timeout `10s`).
  - Khắc phục lỗi schema phát hiện khi test live (`sellers.reputation_score` thay vì `s.trust_score` trên bảng `sellers`).

### B. Module 1: AI CSKH 24/7 & Copilot Gợi Ý Admin
- **Backend (`functions/api/messages/_router.ts`, `functions/api/admin/messages/[id]/ai-draft.ts`, `functions/_worker.ts`)**:
  - Khi Khách mua hoặc Gian hàng mở hội thoại hỗ trợ Admin (`BUYER_ADMIN` / `SELLER_ADMIN`) hoặc gửi tin mới, hệ thống tự chạy `handleSupportChatAi` qua `context.waitUntil` không chặn phản hồi HTTP.
  - Tự tra cứu dữ liệu D1 thực tế của khách/gian hàng (đơn gần đây, số dư, `reputation_score`/`trust_score`, cấu hình thanh toán).
  - Nhường quyền (`SKIPPED`) nếu nhân sự Admin đã phản hồi trong 10 phút gần nhất; tự động trả lời (`[AI Trợ Lý]`) và giảm `admin_unread_count = 0` khi độ tin cậy `>= threshold` và không chứa ý định khiếu nại/hoàn tiền; tự động chuyển human Admin và gửi cảnh báo Telegram cho các ca nhạy cảm hoặc độ tin cậy thấp.
- **Giao diện Admin (`src/admin/modules/MessagesModule.tsx`, `src/components/chat/ChatThreadPane.tsx`)**:
  - Bổ sung thanh điều khiển AI CSKH 24/7 (trạng thái `GEMINI_API_KEY`, công tắc tự trả lời, ngưỡng độ tin cậy `75%`).
  - Bổ sung nút **"AI Soạn Trả Lời"** dạng icon gọn dưới `2xl` (`hidden 2xl:inline`, giữ `title` + `aria-label`) để ô nhập phản hồi luôn thoáng ở độ phân giải `1366×768`.

### C. Module 2: AI Tự Duyệt Sản Phẩm Gian Hàng 2 Tầng
- **Tầng 1 — Deterministic Rule Engine** (`runDeterministicProductRules` trong `gemini_ai_service.ts`):
  - Tự động phát hiện và từ chối ngay (`REJECTED`) các sản phẩm chứa từ khóa lôi kéo giao dịch ngoài sàn (Telegram/Zalo/FB), mã độc/hack/carding, quảng cáo lừa đảo, hoặc giá bán ngoài giới hạn hợp lệ — **hoạt động độc lập 100% kể cả khi chưa gắn `GEMINI_API_KEY`**.
  - Kiểm tra thêm dấu hiệu đăng trùng tên sản phẩm trong cùng gian hàng (`DUPLICATE_LISTING_SAME_SHOP`).
- **Tầng 2 — Gemini Risk Scoring & Quản trị Admin (`functions/api/seller/products/index.ts`, `[id].ts`, `functions/api/admin/seller-products/[id]/ai-review.ts`, `ai-scan-pending.ts`, `functions/api/admin/ai/config.ts`, `logs.ts`)**:
  - Tự đánh giá khi sản phẩm mới/sửa chuyển vào `PENDING_REVIEW`; tự duyệt `APPROVED` nếu `safety_score >= autoApproveScore` và không dính cờ cảnh báo, hoặc đẩy về duyệt tay khi nằm ở vùng xám / chưa gắn `GEMINI_API_KEY`.
  - Bổ sung card điều khiển AI, nút **`AI Quét Hàng Chờ`**, nút **`AI Chấm`** từng dòng, và bảng **`Nhật Ký Quyết Định AI`** chuẩn `Rule 9` (`table-fixed w-full`) vào `src/admin/modules/SellerModerationModule.tsx`.
  - Đăng ký quyền API `AI_AUTOMATION_MANAGE` đồng bộ theo `Rule 8` vào `mission_service.ts` và `ApiKeysModule.tsx`.

---

## 2. Kết Quả Kiểm Chứng Cục Bộ & Live Production (`83b7337`)

| Hạng mục kiểm tra | Lệnh / Công cụ / Tệp Log | Kết quả thực tế |
|---|---|---|
| Unit & Mock AI Đợt 2 | `npx tsx scripts/tests/test_ai_dot2_automation.ts` (`docs/test_ai_dot2_02_12.log`) | **`21/21 checks passed`** |
| Hồi quy MoMo Phase 1 | `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`) | **`55/55 checks passed`** |
| Khóa cứng i18n (48 file UI) | `npm run check:i18n` (`docs/check_i18n_02_12.log`) | **`48/48` file PASS, `0` chuỗi cứng** |
| Quét bí mật Rule 10 | `npm run check:rule10` (`docs/check_rule10_02_12.log`) | **`TOTAL_VIOLATIONS=0`** |
| Kiểm tra TypeScript | `npx tsc --noEmit` (`docs/tsc_check_02_12.log`) | **`0` lỗi mới** trên các file đã sửa |
| Lean Guard Pre + Post Build | `npm run build -- --require-clean` (`docs/deploy_all_02_12.log`) | **Pre `5/5 PASS`, Post `4/4 PASS`**, `_worker.js 7.67 MB`, `dist/ 70.42 MB` |
| X-Build-Id Edge Live | `curl.exe -sSI https://universal-mall-shop.pages.dev/api/sync-lite` & `admin-universal-mall.pages.dev` | **`X-Build-Id: 83b7337`** khớp cả 2 domain |
| Chrome `1366×768` Admin CSKH + Moderation (VI & EN) | Browser Subagent (`antigravity_visual_check.log`) | **`0px` tràn ngang (`1269.6px <= 1366px`)**, **`47/47` API `/api/*` HTTP `200`**, Layer 1 reject `sprod_..._ltk3e`, Clean card hold `50/100` (`GEMINI_API_KEY` chưa cấu hình), 0 lỗi JS Admin Portal |
| Dọn sạch dữ liệu thử (`Rule 7`) | Cloudflare MCP D1 + `GET /api/sync-lite?nocache=1` | `members=0`, `sellers=0`, `seller_products=0`, `chat_conversations=0`, `chat_messages=0`, `ai_automation_logs=0`, `TEST_HITS=0` |

> **Lưu ý cấu hình vận hành (khi sẵn sàng bật AI Gemini thật)**:
> Hiện cả hai project Cloudflare Pages (`universal-mall-shop` và `admin-universal-mall`) chưa cấu hình biến bí mật `GEMINI_API_KEY`. Tầng Rule Engine chặn lừa đảo/ngoài sàn và chế độ dự phòng an toàn vẫn chạy bình thường. Khi bạn thêm `GEMINI_API_KEY` vào **Settings → Variables and Secrets** của 2 project Pages trên Cloudflare Dashboard, badge sẽ tự chuyển xanh sang chế độ chấm điểm & soạn trả lời bằng Gemini thực tế mà không cần sửa code.
