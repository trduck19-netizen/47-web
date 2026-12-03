# CHANGELOG.md — Nhật Ký Thay Đổi & Lịch Sử Sửa Lỗi Dự Án

Toàn bộ các cập nhật, tính năng mới, và lịch sử sửa lỗi được ghi lại chi tiết tại đây.
Mỗi mục sửa lỗi đều ghi nhận **Nguyên nhân gốc rễ (Root Cause)**, **Giải pháp thành công (Solution)**, và **Giải pháp đã thất bại (Failed Attempts)** nhằm đảm bảo không bao giờ lặp lại sai lầm trong tương lai.

---

## [2026-12-03]

### 530. Vá Đợt 1 — Chuẩn Hóa Trọng Số §5 v1.4 (`20/40/+20`), Khóa `CLEARED` `HTTP 409` Cho `INTERNAL_BAN_LINK`, Sửa Nút `Suspend`/`Unsuspend` + Tính Điểm Liên Kết Chéo, Cứng Hóa CSV Allowlist (`NCSC`/`VNEID`) & Migration `0070` Chuẩn Bị Đợt 2 (03/12/2026)
- **Nguyên nhân gốc rễ (từ kiểm chứng Koda sau bản `b09f8de`)**:
  1. `assessShopRisk` trước đó cộng `25 + 12*(n-1)` theo từng báo cáo thay vì gom theo từng identifier `id_hash` chuẩn §5 v1.4 (`1–2` = 20đ, `>= 3` = 40đ, `>= 2` nguồn độc lập +20đ, tối đa 60đ/identifier, trần 99).
  2. `resolveReviewQueueItem` ghi sẵn `newTier: 'SAFE'` trước khi `assessShopRisk` chạy lại và không chặn `CLEARED` khi shop còn `INTERNAL_BAN_LINK`/`fraud_ban`, đồng thời `assessShopRisk` sinh queue `PENDING` mới lặp vô tận.
  3. `SellerModerationModule.tsx` dùng `if (!confirm(...))` (bị popup blocker/automation hủy im lặng) VÀ gọi nhầm `/api/admin/sellers/:id/suspend` cho cả nút `Unsuspend`; backend `suspend.ts`/`unsuspend.ts` chưa nối mạch tính lại điểm các shop liên kết chéo qua `shop_identifier_links`.
  4. `importScamCsvBatch` từng coi `'OFFICIAL'` / `'OFFICIAL_SOURCE'` là chính thức mà chưa siết allowlist `NCSC`/`VNEID`; harness test thiếu đủ cột `seller_disputes` làm log xuất hiện lỗi giả Migration `0044`.
- **Giải pháp áp dụng (Solution)**:
  1. *Công thức §5 v1.4 & D1 Migration `0070`*: Chuyển `scam_risk_service.ts` + `ScamRiskModule.tsx` + `vi.json`/`en.json` sang `community_tier_1_2_weight = 20`, `community_tier_3_plus_weight = 40`, `community_multi_source_bonus = 20` (`schema_formula_version: 2` chặn config cũ trong D1 đè defaults mới). Áp dụng [`functions/migrations/0070_scam_risk_dot2_prep.sql`](functions/migrations/0070_scam_risk_dot2_prep.sql) (`70/70` verified) bổ sung cột chuẩn bị Đợt 2 và tái tạo sạch `risk_admin_overrides` với `PRIMARY KEY (shop_id, id_hash, source)`.
  2. *Khóa `CLEARED` & Chống lặp Queue*: Chặn `CLEARED` bằng `HTTP 409` (`CANNOT_CLEAR_INTERNAL_BAN_LINK`) và vô hiệu hóa nút trên UI kèm gợi ý song ngữ khi còn `fraud_ban` / `INTERNAL_BAN_LINK`; ghi log `ADMIN_CLEARED` SAU `assessShopRisk` với đúng tier/score thực tế; chặn tạo queue `PENDING` lặp cho cùng snapshot đã xử lý.
  3. *Sửa `Suspend`/`Unsuspend` & Tính Điểm Chéo*: Thay `window.confirm` trong [`SellerModerationModule.tsx`](src/admin/modules/SellerModerationModule.tsx) bằng Modal React xác nhận `fraud_ban`, gọi đúng `POST /api/admin/sellers/:id/unsuspend`, và gắn `reassessCrossLinkedShopsForSeller` vào cả [`suspend.ts`](functions/api/admin/sellers/[id]/suspend.ts) lẫn [`unsuspend.ts`](functions/api/admin/sellers/[id]/unsuspend.ts).
  4. *Cứng hóa CSV & Test*: Allowlist `NCSC`/`VNEID` (bỏ qua hoàn toàn cột `is_official` trong CSV); bổ sung đủ 4 ca §5 v1.4 và dọn sạch harness `seller_disputes` trong [`test_scam_risk_dot1.ts`](scripts/tests/test_scam_risk_dot1.ts).

### 529. Triển Khai Đợt 1 — Hệ Thống Cảnh Báo Lừa Đảo Khi Mua Hàng (Migration `0069_scam_risk_v1`, Chuẩn Hóa & Băm `PEPPER_SALT`, Chấm Điểm Rủi Ro & Admin `ScamRiskModule`) (03/12/2026)
- **Mục tiêu & Phạm vi (Đợt 1 ONLY — Chưa triển khai banner mua hàng Đợt 2–3 & Cloudflare Queues)**:
  1. Dựng hoàn chỉnh 9 bảng/cột CSDL cho hệ thống cảnh báo lừa đảo trên Cloudflare D1 mà không lưu STK/SĐT thô hay `evidence_url` cộng đồng.
  2. Xây dựng bộ chuẩn hóa định danh (ghép 76 ngân hàng/329 alias chính thức NAPAS/VietQR từ `bank_alias_map` thành `BANK_BIN:ACCOUNT_NUMBER`, SĐT chuẩn bỏ `+84/84/0`, trích ID Facebook/TikTok bỏ tracking params, lowercase domain/email) và băm 1 chiều `SHA-256(normalized_value + PEPPER_SALT)` (`hash_version = 1`), bắt buộc Fail-Closed khi thiếu `PEPPER_SALT`.
  3. Cài đặt Engine chấm điểm rủi ro: cộng điểm cộng đồng + nội bộ có **chặn trần tại 99** (`Math.min(sum, 99)`), chỉ bật `BLOCKED` qua **2 cờ cứng** (`OFFICIAL_SOURCE`, `INTERNAL_BAN_LINK`), tính thời gian phân rã 12 tháng giảm 50% / 24 tháng về 0%, áp dụng `risk_admin_overrides` (`CLEARED` snapshot), và bắt buộc `INTERNAL_BAN_LINK` quét cả lịch sử liên kết cũ `is_active IN (0, 1)` của shop bị `fraud_banned = 1` trong khi báo cáo cộng đồng chỉ tính `is_active = 1`.
  4. Triển khai Admin UI **Cảnh Báo Lừa Đảo** (`ScamRiskModule.tsx` — Lazy Load, 100% song ngữ VI/EN Rule 12, bảng `table-fixed w-full` Rule 9) gồm Cấu hình ngưỡng/trọng số (`wcg_scam_risk_config_v1`), Import CSV hàng loạt (tối đa 5.000 dòng, batch 500 `db.batch`), Tra cứu thủ công, Duyệt hàng chờ (`risk_review_queue`), Backfill theo con trỏ 50–100 shop/lô (kèm helper `scam_sync_state` `IDLE` early-exit sẵn sàng cho Cron Đợt 2), và Nhật ký quyết định (`risk_decision_logs`).
  5. Gắn hook đồng bộ realtime trên `POST`/`PUT /api/seller`, `PUT /api/seller/sepay`, và `POST /api/admin/sellers/:id/suspend` (`fraud_banned = 1`); đăng ký quyền `SCAM_RISK_MANAGE` trên `mission_service.ts` và `ApiKeysModule.tsx` (Rule 8).
- **Giải pháp & File tạo/sửa**:
  - *CSDL & Dữ liệu BIN chính thức*: [`functions/migrations/0069_scam_risk_v1.sql`](functions/migrations/0069_scam_risk_v1.sql), [`functions/data/vietqr_banks_official.ts`](functions/data/vietqr_banks_official.ts), [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs).
  - *Backend Engine, API & Hooks*: [`functions/services/scam_risk_service.ts`](functions/services/scam_risk_service.ts), [`functions/api/admin/scam-risk/config.ts`](functions/api/admin/scam-risk/config.ts), [`import-csv.ts`](functions/api/admin/scam-risk/import-csv.ts), [`lookup.ts`](functions/api/admin/scam-risk/lookup.ts), [`queue.ts`](functions/api/admin/scam-risk/queue.ts), [`backfill.ts`](functions/api/admin/scam-risk/backfill.ts), [`logs.ts`](functions/api/admin/scam-risk/logs.ts), [`functions/_worker.ts`](functions/_worker.ts), [`functions/api/seller/index.ts`](functions/api/seller/index.ts), [`functions/api/seller/sepay/index.ts`](functions/api/seller/sepay/index.ts), [`functions/api/admin/sellers/[id]/suspend.ts`](functions/api/admin/sellers/[id]/suspend.ts), [`functions/services/mission_service.ts`](functions/services/mission_service.ts).
  - *Frontend Admin & Test*: [`src/admin/modules/ScamRiskModule.tsx`](src/admin/modules/ScamRiskModule.tsx), [`src/admin/modules/ApiKeysModule.tsx`](src/admin/modules/ApiKeysModule.tsx), [`src/admin/components/AdminSidebar.tsx`](src/admin/components/AdminSidebar.tsx), [`src/admin/components/AdminTopbar.tsx`](src/admin/components/AdminTopbar.tsx), [`src/admin/AdminApp.tsx`](src/admin/AdminApp.tsx), [`src/locales/vi.json`](src/locales/vi.json), [`src/locales/en.json`](src/locales/en.json), [`scripts/tests/test_scam_risk_dot1.ts`](scripts/tests/test_scam_risk_dot1.ts).
- **Kiểm chứng cục bộ**: `npm run test:scam-risk` (`11/11 PASS` trên `node:sqlite` chạy SQL thật Migration `0069`), `npm run check:i18n` (`49/49` file PASS), `npm run check:rule10` (`TOTAL_VIOLATIONS=0`), Migration `0069_scam_risk_v1` đã chạy và xác nhận `69/69` trên D1 live (`docs/d1_migration_verify.log`).

## [2026-12-02]

### 528. Ghi Đủ Quyết Định Layer 1 (`APPROVED` & `REJECTED`) Vào `ai_automation_logs`, Mở Quyền `AI_AUTOMATION_MANAGE` Cho Role `ADMIN`, Đồng Bộ `Nhật Ký AI` Khi Bấm "Làm Mới", Đồng Bộ Hiển Thị Tồn Kho Seller–Admin & Tẩy Giá Trị Chat ID Khỏi Tài Liệu (02/12/2026)
- **Nguyên nhân gốc rễ (Root Cause — từ kiểm chứng Koda sau bản `2acca54`)**:
  1. `ADMIN_DEFAULT_OPERATIONAL_SCOPES` trong `functions/services/mission_service.ts` thiếu `'AI_AUTOMATION_MANAGE'`, làm tài khoản `ADMIN` (khác `SUPER_ADMIN`) gặp `HTTP 403` bị nuốt lặng lẽ tại `SellerModerationModule.fetchAiModData()`, đồng thời nút **Làm mới** ở `SellerModerationModule.tsx` chỉ gọi `fetchProducts()` mà bỏ qua `fetchAiModData()` -> gây tình trạng `Nhật Ký AI (0)`. Ngoài ra sản phẩm sạch của shop `ACTIVE` vượt Tầng 1 (`APPROVED`) trước đó chưa ghi dòng `APPROVED` vào `ai_automation_logs`.
  2. `SellerModerationModule.tsx` luôn hiển thị `p.in_stock_count` (số mã kho `seller_codes`), trong khi sản phẩm `SHIPPING` hoặc `MANUAL_SERVICE` lưu tồn kho tại `p.stock_quantity` (khiến Seller Center hiện `Kho: 20` còn Admin hiện `Kho: 0`).
  3. Giá trị số chat ID Telegram cũ vẫn xuất hiện trong `docs/bao_cao_dot_527_ai_active_xoa_sp_02_12.md`, `TelegramModule.tsx` (placeholder) và `test_ai_dot2_automation.ts`.
- **Giải pháp áp dụng (Solution)**:
  1. Bổ sung `'AI_AUTOMATION_MANAGE'` vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES` (`mission_service.ts`); cập nhật `fetchAiModData()` tải 50 bản ghi, báo lỗi rõ nếu API từ chối, và gắn gọi `fetchAiModData()` trực tiếp vào nút **Làm mới**.
  2. Thêm `recordLayer1ProductPassForActiveShop()` (`gemini_ai_service.ts`) gọi đồng bộ trong `POST` & `PUT /api/seller/products` khi shop `ACTIVE` đạt kiểm duyệt Tầng 1 (`APPROVED`, `100/100`), bảo đảm cả `REJECTED` lẫn `APPROVED` đều ghi đầy đủ vào `Nhật Ký AI`.
  3. Tách helper dùng chung `resolveSellerProductStockCount()` (`src/config/sellerIndustries.ts`) cho cả `SellerCenterView.tsx` và `SellerModerationModule.tsx` để khớp 100% số tồn kho giữa gian hàng và Admin.
  4. Xóa sạch giá trị số chat ID cũ khỏi báo cáo Đợt 527, `TelegramModule.tsx` và `test_ai_dot2_automation.ts`.
- **Kiểm chứng cục bộ**: `npm run test:ai-dot2` (`32/32 PASS`), `npm run test:momo-p1` (`55/55 PASS`), `npm run check:i18n` (`48/48 PASS`), `npm run check:rule10` (`TOTAL_VIOLATIONS=0`), `0` lỗi TypeScript mới.

### 527. Vá Kiểm Duyệt AI Tầng 1 Cho Gian Hàng `ACTIVE` (Tạo & Sửa), Mở Rộng Từ Khóa Facebook/FB/Messenger, Thay Hộp Thoại Xóa Trong App (`SellerCenterView`), Gỡ Chat ID Hardcode (`telegram_service.ts`) & Mặc Định Lọc "Tất Cả" Trong Duyệt Sản Phẩm Admin (02/12/2026)
- **Bối cảnh & Nguyên nhân gốc rễ (Root Cause — từ kiểm chứng Koda sau bản `83b7337`)**:
  1. `functions/api/seller/products/index.ts` chỉ gọi `evaluateSellerProductWithAi` khi `initialStatus === 'PENDING_REVIEW'`, trong khi shop `ACTIVE` nhận thẳng `initialStatus = 'APPROVED'` — khiến sản phẩm chứa từ khóa Telegram/Zalo hoặc lừa đảo của shop `ACTIVE` lên thẳng Flash Sale mà không qua Rule Engine và không ghi vào `ai_automation_logs`; `PUT /api/seller/products/:id` cũng chưa chạy Tầng 1.
  2. Regex `OFF_PLATFORM_LURE` trong `gemini_ai_service.ts` mới có Telegram/Zalo, thiếu `facebook`/`fb`/`messenger`/`m.me/`.
  3. Nút **Xóa** sản phẩm trong `SellerCenterView.tsx` dùng `window.confirm(...)` — trình duyệt/tác nhân tự động tự hủy hộp thoại native (`false`), gây triệu chứng bấm không phản hồi.
  4. `SellerModerationModule.tsx` đặt mặc định `productStatusFilter = 'PENDING_REVIEW'` và hiển thị `Tất cả (${products.length})`, làm tab Sản Phẩm luôn hiện `Tất cả (0)` khi sàn chỉ có sản phẩm `APPROVED`.
  5. `functions/services/telegram_service.ts` chứa `DEFAULT_OWNER_CHAT_ID` hardcode và trả `false` lặng lẽ khi thiếu bot token/chat ID.
- **Giải pháp áp dụng (Solution)**:
  1. *Tầng 1 Rule Engine đồng bộ cho mọi shop `ACTIVE` & `TRIAL` (`gemini_ai_service.ts`, `seller/products/index.ts`, `[id].ts`, `SellerProductEditorModal.tsx`, `SellerCenterView.tsx`)*:
     - Bổ sung `facebook`, `fb`, `messenger`, `m.me/`, `fb.com/`, `\btelegram\b`, `\bzalo\b` vào `OFF_PLATFORM_LURE`.
     - Chạy `runDeterministicProductRules` đồng bộ ngay trong cả `POST` và `PUT /api/seller/products`: nếu vi phạm -> ép `status = 'REJECTED'`, lưu `reject_reason`, vô hiệu hóa link affiliate và ghi log ngay vào `ai_automation_logs` (`model = 'rule_engine'`) + `admin_audit_logs` kể cả khi chưa gắn `GEMINI_API_KEY`.
     - Với sản phẩm sạch: shop `ACTIVE` tiếp tục duyệt nhanh `APPROVED` ngay (Tầng 2 Gemini không chạy giữ tay); shop `TRIAL` (hoặc sản phẩm `REJECTED` được sửa sạch lại) vào `PENDING_REVIEW` và chạy Tầng 2 Gemini qua `waitUntil`.
  2. *Hộp thoại xác nhận Xóa trong ứng dụng (`SellerCenterView.tsx`, `vi.json`, `en.json`)*: Thay `window.confirm` bằng modal `pendingDeleteProduct` song ngữ VI/EN và hiển thị `reject_reason` ngay dưới badge `Từ Chối`.
  3. *Sửa bộ lọc & đếm trạng thái Duyệt Sản Phẩm Admin (`functions/api/admin/seller-products/index.ts`, `SellerModerationModule.tsx`)*: API trả kèm `counts` (`total`, `pending_review`, `approved`, `rejected`) + sắp xếp `PENDING_REVIEW` lên đầu; UI mặc định lọc `''` (Tất cả) để hiện toàn bộ sản phẩm thật ngay khi mở tab.
  4. *Gỡ `DEFAULT_OWNER_CHAT_ID` & minh bạch trạng thái Telegram (`telegram_service.ts`, `gemini_ai_service.ts`)*: Loại bỏ hoàn toàn chat ID cá nhân hardcode, chỉ đọc `env.TELEGRAM_CHAT_ID` hoặc D1; `sendTelegramMessageDetailed` trả lý do `TG_UNCONFIGURED`/`TG_FAILED` ghi trực tiếp vào log leo thang `CSKH`.
- **Kiểm chứng cục bộ (Verification)**:
  - `npm run test:ai-dot2` (`docs/test_ai_dot2_02_12.log`): **`29/29 checks passed`**.
  - `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`): **`55/55 checks passed`**.
  - `npm run check:i18n` (`docs/check_i18n_02_12.log`): **`48/48` file PASS, `0` chuỗi cứng**; `npm run check:rule10` (`docs/check_rule10_02_12.log`): **`TOTAL_VIOLATIONS=0`**.
  - `npx tsc --noEmit` (`docs/tsc_check_02_12.log`): **`0` lỗi mới** trên các file đã sửa.
  - Xác nhận Migration `0068_ai_automation_v1` (`docs/d1_migration_verify.log`): **`68/68` migrations** (`executed_at: 2026-12-02 14:04:50`), bảng `ai_automation_logs` có 13 cột & 3 index trên D1 production.

### 526. Triển Khai Đợt 2 — Hệ Thống AI CSKH 24/7 (Kèm Copilot & Leo Thang Telegram) & AI Tự Duyệt Sản Phẩm Gian Hàng 2 Tầng (`GEMINI_API_KEY` + Rule Engine) (02/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Hiện thực hóa kế hoạch Đợt 2 tự động hóa Admin giảm thao tác thủ công: (1) AI CSKH tự động trả lời hội thoại `BUYER_ADMIN` / `SELLER_ADMIN` dựa trên ngữ cảnh đơn hàng/ví D1 thật, có Copilot gợi ý trong `MessagesModule` và chuyển Admin + báo Telegram khi độ tin cậy thấp hoặc dính hoàn tiền/tranh chấp; (2) AI Tự Duyệt Sản Phẩm 2 tầng (Rule Engine chặn từ khóa lừa đảo/lôi kéo ngoài sàn + Gemini JSON Risk Scoring) tự động `APPROVED` / `REJECTED` hoặc giữ `PENDING_REVIEW`, kèm trang cấu hình & nhật ký AI trong `SellerModerationModule`.
- **Giải pháp áp dụng (Solution)**:
  1. *Hạ tầng AI & CSDL (`functions/services/gemini_ai_service.ts`, `functions/services/d1_service.ts`, `scripts/verify-and-apply-d1-migrations.mjs`)*:
     - Đăng ký Migration `0068_ai_automation_v1` tạo bảng `ai_automation_logs` và cấu hình runtime `wcg_ai_automation_config_v1` (`system_settings`).
     - Bọc lời gọi Gemini `generateContent` (`GEMINI_MODEL` mặc định `gemini-2.5-flash` -> fallback `gemini-2.0-flash`, timeout `10s`, `responseMimeType: 'application/json'`), chỉ đọc `GEMINI_API_KEY`/`AI_API_KEY` từ Cloudflare Secrets (`Rule 10`), hoạt động an toàn ở chế độ dự phòng khi chưa gắn secret.
  2. *AI CSKH 24/7 & Copilot (`functions/api/messages/_router.ts`, `functions/api/admin/messages/[id]/ai-draft.ts`, `src/admin/modules/MessagesModule.tsx`, `src/components/chat/ChatThreadPane.tsx`)*:
     - Tự động đánh giá tin nhắn khách/shop qua `context.waitUntil` (nhường quyền nếu nhân sự Admin vừa nhắn trong 10 phút gần nhất); auto-reply gắn nhãn `[AI Trợ Lý]` và hạ `admin_unread_count = 0` khi `confidence >= threshold` và không phải ca tranh chấp/hoàn tiền; leo thang qua `sendTelegramMessage` khi cần người duyệt.
     - Bổ sung thanh bật/tắt AI CSKH & nút **"AI Soạn Trả Lời"** trong `MessagesModule` (chuẩn `Rule 12` VI/EN).
  3. *AI Tự Duyệt Sản Phẩm & Phân Quyền (`functions/api/seller/products/*`, `functions/api/admin/seller-products/*`, `functions/api/admin/ai/*`, `functions/_worker.ts`, `SellerModerationModule.tsx`, `mission_service.ts`, `ApiKeysModule.tsx`)*:
     - Tự chấm sản phẩm khi rơi vào `PENDING_REVIEW` cùng 2 endpoint Admin: `POST /api/admin/seller-products/:id/ai-review` và `POST /api/admin/seller-products/ai-scan-pending`.
     - Bổ sung card AI Tự Duyệt, nút `AI Chấm` từng dòng, nút `AI Quét Hàng Chờ` và bảng `Nhật Ký Quyết Định AI` chuẩn `Rule 9` (`table-fixed w-full`); đăng ký scope `AI_AUTOMATION_MANAGE` chuẩn `Rule 8`.
  4. *Hotfix schema cột bảng `sellers` trên D1 thực tế & tối ưu khung soạn `1366×768` (`gemini_ai_service.ts`, `MessagesModule.tsx`, `test_ai_dot2_automation.ts`)*:
     - Đổi truy vấn `s.trust_score` -> `s.reputation_score` trên bảng `sellers` trong `evaluateSellerProductWithAi()` và `buildSupportAiContext()` (khắc phục triệt để `HTTP 500 D1_ERROR: no such column: s.trust_score` trên `POST /api/admin/seller-products/ai-scan-pending`).
     - Thu gọn nút `AI Soạn Trả Lời` thành dạng icon gọn dưới `2xl` (`hidden 2xl:inline`, giữ `title` + `aria-label`) giúp ô nhập phản hồi không bị chèn hẹp ở `1366×768` khi mở panel ngữ cảnh.
- **Kiểm chứng cục bộ (Verification)**:
  - `npx tsx scripts/tests/test_ai_dot2_automation.ts` (`docs/test_ai_dot2_02_12.log`): **`21/21 checks passed`** (mock Gemini + strict `s.trust_score` schema guard + unconfigured key fallback + Rule 8/9/10/12).
  - `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`): **`55/55 checks passed`**.
  - `npm run check:i18n` (`docs/check_i18n_02_12.log`): **`48/48` file PASS, `0` chuỗi cứng**; `npm run check:rule10` (`docs/check_rule10_02_12.log`): **`TOTAL_VIOLATIONS=0`**.
  - `npx tsc --noEmit` (`docs/tsc_check_02_12.log`): **0 lỗi mới** trên toàn bộ các file đã sửa.

### 525. Sửa Endpoint Đặt Lại Mật Khẩu Admin (`405`), Xóa Nút Nạp Ví Giả & Vá Thanh Toán Ví Core Gian Hàng (`ProductCheckoutModal`), Hợp Nhất `seller_orders` Vào "Đơn Hàng Code" (`sync.ts`/`OrdersModule`), & Chẩn Đoán Upstream `HTTP 403` MoMo Sandbox (02/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Sau kiểm thử thực tế bản `c11a968`, phát hiện 4 vấn đề cần xử lý trước khi nghiệm thu E2E: (1) `POST /api/admin/members/:id/reset-password` trả `405 Method not allowed`; (2) nút `sandboxTopupBtn` (`"🧪 [Thử Nghiệm Sandbox] Nạp Nhanh 1.000.000₫ Vào Ví Test"`) chỉ cộng tiền ảo trên `localStorage` trong khi D1 vẫn là `0 Core`, và bấm Mua Ngay trên sản phẩm gian hàng (`sprod_*`) gọi nhầm `/api/orders/create` gây lỗi sai `"Sản phẩm không tồn tại hoặc đã ngừng kinh doanh."`; (3) tab Admin "Đơn Hàng Code" (`OrdersModule.tsx`) hiển thị `0` đơn dù DB đã có đơn `CGM-P-*` chờ thanh toán; (4) `gateway-init` MoMo `test-payment.momo.vn` từ Cloudflare Edge trả về HTML `HTTP 403` nhưng chưa ghi nhận chi tiết upstream server/body.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - `functions/_worker.ts` thiếu `import` và nhánh định tuyến `pathname.endsWith('/reset-password')` bên trong khối `/api/admin/members/`, khiến request `POST` rơi xuống nhánh `/api/admin/members/:id` (`405`).
  - `ProductCheckoutModal.tsx` chứa nút nạp ví test chỉ sửa `localStorage` (`saveCurrentUser`), còn hàm `handlePayWithWallet()` không phân nhánh `isSellerProduct` nên đẩy thẳng ID `sprod_*` vào `dataService.createOrder()` (`/api/orders/create` chỉ tra bảng `products` cũ).
  - Bảng `orders` cũ trong D1 không chứa đơn gian hàng (`0` dòng), toàn bộ đơn gian hàng/đa shop (`CGM-P-*`) lưu ở `seller_orders` & `seller_parent_orders`, nhưng `functions/api/sync.ts` chỉ truy vấn `FROM orders`.
  - Các lời gọi `fetch` tới MoMo API v2 (`seller_momo_service.ts`, `test-connection.ts`) thiếu header `Accept: application/json` / `User-Agent` và nuốt phản hồi non-JSON HTML `403` qua `res.json().catch(() => ({}))`.
- **Giải pháp áp dụng (Solution)**:
  1. *Định tuyến Reset Password Admin (`functions/_worker.ts`)*: Import `adminMembersResetPasswordApi` và bổ sung nhánh `pathname.endsWith('/reset-password')` (`OPTIONS`/`POST`).
  2. *Bỏ nút nạp ảo & vá luồng Ví Core gian hàng (`ProductCheckoutModal.tsx`, `vi.json`, `en.json`)*: Xóa hoàn toàn nút `sandboxTopupBtn` và 3 khóa từ điển liên quan song ngữ VI/EN; bổ sung `executeSellerWalletCheckout()` trong `handlePayWithWallet()` định tuyến `isSellerProduct` qua `POST /api/seller-orders/multi` -> `POST /api/seller-orders/multi/:id/pay-core` kèm `refreshCurrentUserBalance()` khi máy chủ từ chối.
  3. *Hiển thị đơn gian hàng trong "Đơn Hàng Code" (`functions/api/sync.ts`, `src/admin/modules/OrdersModule.tsx`, `src/admin/types/adminTypes.ts`)*: Hợp nhất truy vấn `seller_orders LEFT JOIN seller_parent_orders` vào `responsePayload.orders` của `/api/sync` kể cả khi bảng `orders` cũ rỗng (`(d1OrdRes?.results?.length ?? 0) > 0 || (d1SellerOrdRes?.results?.length ?? 0) > 0`; map đủ `PENDING_PAYMENT` -> `PENDING`, `PAID`/`COMPLETED`, `EXPIRED`/`CANCELLED`, `REFUNDED`, `parentOrderCode`), bổ sung tìm kiếm `parentOrderCode` và ẩn nút hoàn tiền localStorage cho đơn `sord_*`.
  4. *Chuẩn hóa Header & Chẩn đoán MoMo Upstream (`seller_momo_service.ts`, `test-connection.ts`, `gateway-init.ts`)*: Thêm helper `buildMomoHttpHeaders()` (`Accept: application/json`, `User-Agent`) + `parseMomoApiResponse()` trích xuất `upstreamDiagnostics` (`httpStatus`, `server`, `cfRay`, `bodySnippet`) và trả qua `gateway_diagnostics` / `upstream_diagnostics`.
- **Kiểm chứng cục bộ (Verification)**:
  - `npm run test:momo-p1` (`docs/test_momo_phase1_02_12.log`): **`55/55 checks passed`**.
  - `npm test` (`docs/test_all_02_12.log`): **Exit `0`** (toàn bộ 17 suite).
  - `npm run check:i18n` (`docs/check_i18n_02_12.log`): **`48/48` file PASS, `0` chuỗi cứng**; `npm run check:rule10` (`docs/check_rule10_02_12.log`): **`TOTAL_VIOLATIONS=0`**.
  - `npx tsc --noEmit` (`docs/tsc_check_success.log`): **`TOTAL_TS_ERRORS=1640`** baseline (`0` lỗi mới).
  - `npm run build` & `npm run check:lean` (`docs/lean_guard_02_12.log`): **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`dist/_worker.js 7.62 MB`, `dist/ 70.35 MB`).

### 524. Vá 3 Nhánh Rò Rỉ Tuyến `/seller` & Chốt `no-store` Auth (`/api/auth/me`), Hỗ Trợ `MOMO_DIRECT` + Gợi Ý `< 1.000đ` Ở Checkout "Mua Ngay" (`ProductCheckoutModal` & `PublicStoreView`) & Dọn Tàn Dư `codegame.shop` Trong `_headers`/`sync-bridge.html` (02/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Sau phát hành `30de583`, rà soát thực tế phát hiện: (1) 3 nhánh đồng bộ theo sự kiện chưa chặn tuyến `/seller` (`BroadcastChannel` trong `dataService.ts`, `checkUserDepositStatus`, và `subscribeCrossTabEvents` ở `App.tsx`) cùng với `<AuthModal onSuccess>` phát trùng `WALLET_UPDATED`, `/api/auth/me` thiếu `Cache-Control: no-store`, `SellerPortalApp.tsx` còn `setTimeout` thủ công thay cho `AbortSignal.timeout(15000)`, và `sw.js` giữ cache `v12`; (2) Checkout **"Mua ngay"** ở `ProductCheckoutModal.tsx` mới chỉ có `Ví Core` & `VietQR SePay` (chưa tích hợp `MOMO_DIRECT` và chưa truyền `seller_momo_available` từ `d1_service.ts`/`sync-lite.ts`, đồng thời `PublicStoreView.tsx` chưa vô hiệu hóa nút MoMo khi `< 1.000đ`); (3) `public/_headers` và `public/sync-bridge.html` vẫn còn domain cũ `codegame.shop` / `web-code-game` / `admin-code-game-shop`.
- **Giải pháp áp dụng (Solution)**:
  1. *Chốt chặn A1 & `/seller` (`dataService.ts`, `App.tsx`, `functions/api/auth/me.ts`, `SellerPortalApp.tsx`, `public/sw.js`)*:
     - Thêm helper `isSellerPortalRoute()` trong `dataService.ts` để chặn `syncWithCloudflareKV()` ở `BroadcastChannel('pine_data_sync')` và chặn `checkUserDepositStatus()` khi đang ở `/seller`; bảo vệ `checkUserDepositStatus()` bằng `logoutEpoch` / `sessionGeneration` / `expectedUserId` trước mọi lần ghi `saveCurrentUser()`.
     - Mở rộng danh sách xả cache `QuotaExceededError` trong `persistUserMultiTier()` thêm 4 khóa nặng (`pine_admin_store_products_v4`, `pine_admin_utilities_v4`, `pine_admin_members_v4`, `pine_admin_orders_v4`) và xóa thêm khóa di sản trong `clearUserMultiTier()`.
     - Gắn `cache: 'no-store'` cho `fetch('/api/auth/me')` và header `'Cache-Control': 'no-store, no-cache, must-revalidate, private'` trên `functions/api/auth/me.ts`.
     - Trong `App.tsx`: kiểm tra `isSellerPortalPathname` ở `subscribeCrossTabEvents` trước khi gọi `refreshCurrentUserBalance()`, đối chiếu thêm `email`/`username` ở `handleUpdateUser`, và truyền `{ broadcast: false }` tại `<AuthModal onSuccess>` tránh phát đè sự kiện sau `saveSession()`.
     - Đổi timeout bootstrap trong `SellerPortalApp.tsx` sang `AbortSignal.timeout(15000)` (`AbortSignal.any`); nâng `CACHE_NAME` trong `public/sw.js` lên `pine-mall-pwa-v13`.
  2. *Hỗ trợ MoMo Direct & nút vô hiệu `< 1.000đ` ở "Mua ngay" (`d1_service.ts`, `sync-lite.ts`, `ProductCheckoutModal.tsx`, `PublicStoreView.tsx`, `vi.json`, `en.json`)*:
     - Truy vấn `seller_momo_config` + `direct_momo_global_enabled` + đối ứng affiliate trong `loadAllStoreProductsD1()` (`d1_service.ts`) để gắn `seller_momo_available` và chuyển tiếp qua `/api/sync-lite` (`seller_momo_available`).
     - Tích hợp trọn vẹn kênh `momo` (`POST /api/seller-orders/multi` với `payment_preference: 'MOMO'` -> `gateway-init` -> `startQrPolling`) vào `ProductCheckoutModal.tsx` (kèm fallback đọc `/api/stores/:slug` nếu cache cũ chưa có cờ); hiển thị nút `Ví MoMo Shop` ở trạng thái vô hiệu kèm gợi ý tối thiểu `1.000đ` (`sellerMomo.momoMinAmountHint`) khi đơn `< 1.000đ` trên cả `ProductCheckoutModal.tsx` lẫn `PublicStoreView.tsx`.
  3. *Dọn tàn dư tên cũ (`public/_headers`, `public/sync-bridge.html`)*:
     - Xóa sạch `https://*.codegame.shop`, `.web-code-game.pages.dev`, `.admin-code-game-shop.pages.dev` và các dòng domain trùng lặp.
- **Kiểm chứng thực tế (Verification)**:
  - `npm run test:momo-p1` (`docs/momo_p1_test.log`): **`51/51 checks passed`**.
  - `npm test` (`docs/test_full_check.log`): **Exit `0`** toàn bộ 17 suite.
  - `npm run check:i18n` (`docs/i18n_full_check.log`): **`48/48` file PASS, 0 chuỗi cứng**; `npm run check:rule10` (`docs/rule10_scan.log`): **`TOTAL_VIOLATIONS=0`**.
  - `npm run build` & `npm run check:lean` (`docs/lean_guard_check_success.log`): **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`dist/_worker.js 7.61 MB`, `dist/ 70.34 MB`).
  - `npx tsc --noEmit` (`docs/tsc_full_check.log`): `TOTAL_TS_ERRORS=1640` baseline (`0` lỗi mới; `SellerPortalApp.tsx=0`, `functions/api/auth/me.ts=0`, `functions/api/sync-lite.ts=0`).

### 523. Vá Triệt Để Chuyển Đổi Tài Khoản A1 Hai Chiều & `/seller` Timeout, Dọn Sạch 4 Nhánh Thương Hiệu Cũ (`App.tsx`), Đổi 4 Hộp Thoại SePay Sang Modal, Mở Hoàn Tiền MoMo 1-Click Cho Chủ Shop & Ép Clean Build (`--require-clean`) + Fix CSP `worker-src` (02/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Sau Đợt 522, kiểm tra sâu phát hiện: (1) lưu nguyên tử 3 tầng trong `persistUserMultiTier()` dùng 1 `try/catch` chung nên lỗi `QuotaExceededError` ở `localStorage` bỏ qua ghi `sessionStorage`/`cookie` dẫn tới F5 giữ nhầm tài khoản cũ, cùng với `getCurrentUser()` ghi ngược storage và luồng sync ngầm `/api/sync-lite` chạy thừa trên `/seller`; (2) còn 4 nhánh/hằng số cũ `admin-code-game-shop` / `WEB CODE GAME` / `isLegacyCodeGamePopup` trong `src/App.tsx`; (3) 4 `window.confirm`/`window.prompt` ở `SellerSepayManager.tsx`; (4) Chủ shop chưa có badge `CẦN HOÀN TIỀN` & nút `Hoàn MoMo 1-Click` ở `SellerMomoPanel.tsx`; (5) build deploy không khóa cây Git sạch; và (6) kiểm thử Chromium phát hiện `canvas-confetti` bị CSP chặn `blob:` Web Worker do thiếu `worker-src 'self' blob:`.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - `dataService.ts` đặt `localStorage`/`sessionStorage`/`cookie` chung một `try/catch`, lại lưu thêm bản sao `pine_persistent_account`, gọi `persistUserMultiTier()` bên trong `getCurrentUser()`, và không dọn cache gắn với tài khoản (`pine_orders`, `pine_claimed_giveaways`, `pine_admin_*`, `pine_my_mission_rewards_v1`) khi đổi phiên.
  - `public/_headers` thiếu directive `worker-src 'self' blob:`, khiến Chrome rơi về `script-src` và chặn Web Worker nội bộ của `canvas-confetti` mỗi khi đăng nhập/thao tác thưởng.
- **Giải pháp áp dụng (Solution)**:
  1. *A1 Nguyên tử hai chiều & hết nghẽn `/seller` (`dataService.ts`, `authService.ts`, `App.tsx`, `UserProfileModal.tsx`, `SellerPortalApp.tsx`, `SellerCenterView.tsx`)*:
     - Cô lập `try/catch` riêng từng tầng lưu trữ trong `persistUserMultiTier()`, bỏ ghi trùng `pine_persistent_account`, tự xả cache nặng không thiết yếu khi gặp `QuotaExceededError`; thêm `expireAuthCookies()`, `bumpSessionGeneration()` và xóa toàn bộ cache gắn tài khoản khi đăng xuất/đổi phiên.
     - Bỏ gọi `persistUserMultiTier()` trong `getCurrentUser()`; bỏ chạy `syncWithCloudflareKV()` / `refreshCurrentUserBalance()` trên route Seller Portal (`/seller`), tránh xung đột với `/api/seller/me`; chặn callback cũ trong `UserProfileModal` bằng `freshUser.id === expectedUserId`; bỏ phát `AUTH_UPDATED` trùng trong `App.tsx`; tăng timeout bootstrap `SellerPortalApp.tsx` từ `10s` lên `15s` và gắn `AbortSignal.timeout(15000)` + `cache: 'no-store'` cho 7 fetch dữ liệu chính trong `SellerCenterView.tsx`.
  2. *Dọn `App.tsx` & 4 Hộp Thoại SePay (`src/App.tsx`, `src/components/seller/SellerSepayManager.tsx`, `vi.json`, `en.json`)*:
     - Xóa sạch `admin-code-game-shop`, `admin-test-code-game-shop`, nhánh lọc `'WEB CODE GAME'` / `'WEB CODE'` và `isLegacyCodeGamePopup` trong `src/App.tsx`.
     - Thay toàn bộ 4 `window.confirm` / `window.prompt` ở `SellerSepayManager.tsx` (xoay khóa, gỡ token, thanh toán công nợ, đánh dấu đã hoàn) bằng hộp thoại `<form role="dialog">` trong ứng dụng song ngữ VI/EN kèm `AbortSignal.timeout(15000)`.
  3. *Chủ Shop Hoàn MoMo 1-Click & Badge `CẦN HOÀN TIỀN` (`functions/api/seller/momo/transactions.ts`, `functions/_worker.ts`, `SellerMomoPanel.tsx`)*:
     - Thêm endpoint `POST /api/seller/momo/transactions/:txId/refund` (`handleRefundSellerMomoTx`, quyền `OWNER`), gọi `refundMomoTransaction` API v2, cập nhật `status = 'REFUNDED'`, `exception_code = 'REFUNDED_BY_SELLER'` và ghi `SELLER_MOMO_TRANSACTION_REFUNDED` vào `security_logs`; cập nhật bộ lọc `success` bao gồm `'REFUNDED'`.
     - Hiển thị badge `CẦN HOÀN TIỀN` / `REFUND REQUIRED` và nút `Hoàn MoMo 1-Click` / `1-Click MoMo Refund` mở modal 2 chế độ (`refund` | `resolve`) trong `SellerMomoPanel.tsx`.
  4. *Build Sạch & Fix CSP Web Worker (`scripts/build.cjs`, `package.json`, `public/_headers`)*:
     - Thêm cờ `--require-clean` / `STRICT_CLEAN_BUILD=1` trong `scripts/build.cjs` và gắn `-- --require-clean` cho `deploy`, `deploy:admin`, `deploy:all` trong `package.json` để đảm bảo `X-Build-Id` khớp commit Git sạch.
     - Bổ sung `worker-src 'self' blob:` vào `public/_headers` xóa triệt để lỗi console CSP `canvas-confetti`.
- **Kiểm chứng thực tế (Verification)**:
  - `npm run test:momo-p1` (`docs/momo_p1_test.log`): **`47/47 checks passed`**.
  - `npm run test:e2e-wrangler-messages`: **`14/14 PASS`** (khi chạy cùng `npm test`: exit `0` toàn bộ suites trong `docs/test_full_check.log`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`): **`48/48` file PASS, 0 chuỗi cứng**; `npm run check:rule10` (`docs/rule10_scan.log`): **`TOTAL_VIOLATIONS=0`**.
  - `npm run build` & `npm run check:lean` (`docs/lean_guard_check_success.log`): **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`AdminApp 570.58 KB`, `dist/_worker.js 7.61 MB`, `dist/ 70.33 MB`).
  - `npx tsc --noEmit` (`docs/tsc_full_check.log`): `TOTAL_TS_ERRORS=1640` baseline (`SellerPortalApp.tsx=0`, `SellerSepayManager.tsx=0`, `SellerMomoPanel.tsx=0`, `functions/api/seller/momo/transactions.ts=0`).
  - Chromium thực (`1366x768`, `http://127.0.0.1:8798`, 8 ảnh WebP <= `57.71 KB` + IPN `200 OK` giao `MOMO-SANDBOX-001` 0 giây): `overflowPx=0`, `consoleErrors=0`, `nativeDialogTriggered=false`, `docs/visual_evidence/momo_a1_and_seller_refund_02_12/antigravity_visual_check.log`.

## [2026-12-02]

### 522. Vá Toàn Diện Lỗi Phiên Seller/MoMo (`A1–A6`), Nâng Cấp Modal Khóa/Hoàn Tiền 1-Click & Dọn Dấu Vết Thương Hiệu Cũ (`B1–B4`, Migration `0067`) (02/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý trọn bộ báo cáo lỗi Đợt 1 MoMo (`A1–A6`), nâng cấp hộp thoại `window.prompt` ở Admin Lock sang modal trong ứng dụng và dọn các tồn dư thương hiệu cũ `"CodeGame Shop"` / `webcodegame` (`B1–B4`) theo kế hoạch đã duyệt (`ke_hoach_sua_loi_momo_va_don_thuong_hieu_cu.md`).
- **Giải pháp áp dụng (Solution)**:
  1. *A1 — Chống tụt phiên Seller về Buyer & Kẹt skeleton `/seller` (`dataService.ts`, `authService.ts`, `App.tsx`, `SellerPortalApp.tsx`, `SellerCenterView.tsx`)*:
     - Sửa `SellerPortalApp.tsx:217-326`: tách lý do abort (`didTimeout`) để khi hết 10s không thoát sớm bỏ sót `loading: false`, hiển thị hộp lỗi + nút `Thử Lại`/`Đăng Nhập Lại` thay vì kẹt skeleton vô hạn.
     - Thu gọn payload cookie `pine_auth_user` (`buildCompactCookieUser`, `< 1 KB`) chống tràn giới hạn 4096B giữ lại cookie cũ; `authService.saveSession()` xóa sạch cả 3 tầng (`localStorage`, `sessionStorage`, `cookie`) trước khi ghi phiên mới và phát đồng thời `AUTH_UPDATED`/`AUTH_LOGOUT`; `dataService` bổ sung `sessionGeneration` ngăn `refreshCurrentUserBalance()` in-flight ghi đè tài khoản mới; `App.tsx` đồng bộ `prev.session_token !== u.session_token`, phát `AUTH_UPDATED` ở `<AuthModal>` Mall, và `SellerCenterView` xóa cache shop cũ khi đổi `currentUserId`.
  2. *A2–A3 — Fail-closed `< 1.000đ`, Lũy đẳng `gateway-init` 15 phút, Khóa IPN Nguyên Tử & Hoàn Tiền MoMo 1-Click (`seller_momo_service.ts`, `seller_gateway_shared.ts`, `gateway-init.ts`, `admin/seller-momo/index.ts`, `d1_service.ts`, `verify-and-apply-d1-migrations.mjs`)*:
     - `createMomoPaymentSession` ném `SellerGatewayConfigError('MOMO_MIN_AMOUNT', ..., 400)` khi `amountVnd < 1000` (không nâng thành `1000`).
     - Migration **`0067_seller_momo_sessions_and_refund_v1`** thêm bảng `seller_momo_payment_sessions` để `gateway-init` tái sử dụng `pay_url` còn hạn 15 phút (`reused: true`).
     - `processMomoIpnWebhook` chiếm slot nguyên tử bằng `INSERT OR IGNORE ... VALUES (..., 'PROCESSING', ...)` dựa trên `UNIQUE INDEX idx_smt_gateway_trans_id`, chỉ cộng phí/doanh số khi `settledCount > 0` (hoặc chờ cấp mã thủ công `anyManualCode`); `DUPLICATE_PAYMENT` gắn `exception_code = 'REFUND_REQUIRED'` + log `security_logs` + API Admin `POST /transactions/:txId/refund` gọi MoMo v2 `/v2/gateway/api/refund` & `:txId/resolve`.
  3. *A4–A6 & Modal Khóa/Mở Khóa Admin (`SellerMomoPanel.tsx`, `SellerSepayManager.tsx`, `AdminMomoGatewayPanel.tsx`, `SellerSepayGatewayModule.tsx`, `CartDrawerModal.tsx`, `SellerCenterView.tsx`, `vi.json`, `en.json`)*:
     - Gắn `AbortSignal.timeout(15000)` cho toàn bộ fetch của 4 panel cổng thanh toán, thêm màn lỗi + nút `Thử lại`, lưu tại chỗ kèm `fetchSellerInfoSilent`.
     - `CartDrawerModal`: vô hiệu hóa nút MoMo ngay khi tổng nhóm `< 1.000đ` kèm gợi ý tối thiểu `1.000đ` và loại bỏ nhấp nháy hộp vàng khi đang khởi tạo/chưa có `momo_allowed`.
     - `SellerCenterView`: thêm bộ đếm live *"Hệ thống sẽ nạp N mã"* + danh sách chip xem trước theo chuẩn `/[\r\n,]+/` trong modal Nạp Mã Vào Kho.
     - Đổi toàn bộ `window.prompt`/`window.confirm` ở `AdminMomoGatewayPanel`, `SellerSepayGatewayModule`, `SellerMomoPanel` sang modal dialog trong ứng dụng song ngữ VI/EN.
  4. *B1–B4 — Dọn dấu vết thương hiệu cũ (`index.html`, `_worker.ts`, `brand_service.ts`, `brandRuntime.ts`, `telegram_service.ts`, `TelegramView.tsx`, `TelegramHomeBanner.tsx`, `MallSupportModal.tsx`, `UserProfileModal.tsx`, `ContentCMSModule.tsx`, `adminDataService.ts`, JSON backup, `d1_service.ts`, `sepay.ts`, `refund.ts`, `sepay-credit.ts`, `SubmitCodeModal.tsx`, `App.tsx`, `AdminApp.tsx`, `public/sw.js`)*:
     - Gỡ fallback `https://t.me/webcodegame_vn` & `hotro@webcodegame.vn` (ẩn nút nhóm Telegram ngoài UI khi chưa có link Pine mới; lọc tại `brand_service`/`brandRuntime` không chạm dữ liệu thật trong D1); thay email nội bộ/log sang `@pine-mall.internal`/`@member.pine-mall.internal`; dọn nhánh domain `admin-code-game-shop` ở `App.tsx`/`AdminApp.tsx` và nâng `public/sw.js` lên `pine-mall-pwa-v12` (giữ nguyên fallback `EMAIL_FROM` chờ domain xác thực của chủ sàn).
- **Kiểm thử & Đo lường thực tế (trích trực tiếp từ `docs/*.log`)**:
  - `npm run test:momo-p1` (`docs/momo_p1_test.log`, `3.113` B): **`exit 0` — 42/42 checks passed** (gồm test mới A2, A3.1 reuse + `REFUND_REQUIRED` + 1-click refund, A3.2 concurrent IPN, Migration `0067`).
  - `npm test` (`docs/test_full_check.log`, `28.397` B): **`exit 0` — 17/17 suite PASS**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.672` B): **`exit 0` — 48/48 file PASS** (`0` chuỗi Việt ghi cứng).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`exit 0` — TOTAL_VIOLATIONS=0**.
  - `npm run build` (`docs/build_success.log`, `22.362` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **`exit 0` — 9/9 PASS** (`AdminApp 570.58 KB`, `dist/_worker.js 7.60 MB`, `dist/ 70.32 MB`).
  - `npx tsc --noEmit` (`docs/tsc_full_check.log`, `240.845` B): tổng `1.641` lỗi TS baseline (giảm từ `1.646`; `0` lỗi mới ở các file sửa).
  - **Kiểm thử trình duyệt thật (Chromium `1366×768`, server Wrangler cục bộ `127.0.0.1:8797`, 0 dữ liệu thật bị chạm)**: xác minh trọn chuỗi A1 (Buyer -> Logout -> Seller -> `/seller#/sepay` -> `/tai-khoan`), A4 lưu tại chỗ, A6 dán 3 dòng hiện đúng `3 mã` + nạp kho thành công, A5 đơn `200đ` khóa nút MoMo + đơn `1.000đ` nhận `payUrl` Sandbox thật `test-payment.momo.vn` + IPN giao mã `PASTE-LINE-02` trong `0s`, Admin modal khóa/mở khóa + badge `CẦN HOÀN TIỀN`, `/telegram` sạch `t.me/webcodegame_vn`, `/en/` & `/en/seller#/sepay` (`overflowPx = 0`, `0` console error). `7` ảnh WebP (`11.85–59.54 KB`) & log máy Anti lưu tại [`docs/visual_evidence/momo_fixes_and_brand_cleanup/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_fixes_and_brand_cleanup/antigravity_visual_check.log).

## [2026-12-01]

### 521. Đợt 1 Hệ Thống 3 Cổng Thanh Toán Gian Hàng: Tích Hợp Cổng MoMo Business Trực Tiếp (`MOMO_DIRECT`, API v2 HMAC-SHA256, Phí Shop Chịu, Rule 10.2 AES-256-GCM, Giao Diện Gom Cổng & Migration `0066`) (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai hoàn chỉnh **Đợt 1 (MoMo Business)** theo kế hoạch đã duyệt (`ke_hoach_them_3_cong_thanh_toan_momo_zalopay_vnpay.md`): cho phép mỗi gian hàng tự cấu hình Partner Code, Access Key & Secret Key nhận tiền thẳng về tài khoản MoMo Merchant của Shop (Zero Platform Custody — Sàn thu `0%` hoa hồng, Shop chịu phí cổng MoMo ước tính mặc định `1.5%`), gom chung trong mục **Cổng Thanh Toán Gian Hàng** (SePay VietQR | MoMo Business | ZaloPay/VNPay sắp mở), bắt buộc Migrate D1 `0066` trước khi deploy.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL `0066_seller_momo_v1` & Engine Chung (`functions/services/d1_service.ts`, `scripts/verify-and-apply-d1-migrations.mjs`, `marketplace_service.ts`, `seller_gateway_shared.ts`, `seller_momo_service.ts`)*:
     - Tạo bảng `seller_momo_config`, `seller_momo_transactions` (gồm `UNIQUE INDEX idx_smt_gateway_trans_id` chống xử lý trùng IPN, `idx_smt_shop_time`, `idx_smt_order`), bổ sung `gateway_fee_core`, `gateway_trans_id` trên `seller_orders` và `gateway_fee_core` trên `seller_parent_orders`.
     - Xây dựng `seller_gateway_shared.ts` mã hóa Fail-Closed AES-256-GCM (`MARKETPLACE_CODE_KEY`, prefix `enc_gw_v1:`, HTTP `500` nếu thiếu khóa >= 16 ký tự), hàm băm SHA-256, giới hạn rate limit `10` lần sai chữ ký/1 giờ → HTTP `429` (`Retry-After: 3600`), và bộ tất toán nguyên tử `settleDirectGatewayOrders` (giao mã số `0s`, hàng vật lý `PROCESSING` `168h`, Affiliate 3 bên, `0` Core đúc vào ví sàn).
     - Xây dựng `seller_momo_service.ts` chuẩn MoMo API v2 (`captureWallet` + IPN HMAC-SHA256 canonical), khớp đúng tiền sau Shop Voucher (chặn Mã Sàn), tính `gateway_fee_vnd` từ payload hoặc `momo_estimated_fee_pct`.
  2. *API Webhook, Quản Lý Gian Hàng, Admin Oversight & Checkout (`webhooks/momo/seller/[sellerId].ts`, `seller/momo/*`, `admin/seller-momo/index.ts`, `seller-orders/multi.ts`, `multi/[id].ts`, `multi/[id]/gateway-init.ts`, `stores/[slug]/index.ts`, `_worker.ts`, `mission_service.ts`, `ApiKeysModule.tsx`)*:
     - Webhook `GET/POST /api/webhooks/momo/seller/:sellerId` kiểm tra `admin_locked` (`403`), rate limit (`429`), chữ ký HMAC-SHA256 (`401`), `partnerCode`, quá hạn 15 phút (`EXPIRED_PAYMENT`), sai số tiền (`UNDERPAID`/`AMOUNT_MISMATCH`), idempotency `gateway_trans_id`.
     - Seller API `GET/PUT /api/seller/momo`, `POST /test-connection`, `POST /rotate-key` (chỉ hiển thị 1 lần và chỉ lưu `webhook_secret_hash`), `GET /transactions`; Admin API `GET /api/admin/seller-momo`, `PUT /policy`, `POST /:sellerId/lock` (trừ `-15` điểm Uy tín idempotent). Đăng ký scope Rule 8 **`SELLER_GATEWAYS_MANAGE`** (giữ tương thích ngược `SELLER_SEPAY_MANAGE`).
     - `POST /api/seller-orders/multi/:id/gateway-init` chặn tuyệt đối đơn có `platform_voucher_code` (fallback `CORE`/`QR_SEPAY`), trả `pay_url`/`qr_code_url` hoặc mã `fallback_methods` khi cổng lỗi; gắn `momo_available` / `available_gateways` vào `/api/stores/:slug` & `/api/seller-orders/multi*`.
  3. *Giao Diện Song Ngữ VI/EN Gom Cổng (`SellerSepayManager.tsx`, `SellerMomoPanel.tsx`, `SellerSepayGatewayModule.tsx`, `AdminMomoGatewayPanel.tsx` lazy-load, `PublicStoreView.tsx`, `CartDrawerModal.tsx`, `AdminTopbar.tsx`, `AdminApp.tsx`, `vi.json`, `en.json`)*:
     - Gom sub-tab thống nhất tại Admin & Seller Portal với độ tương phản rõ nét, giữ trạng thái tab đang chọn, tất cả bảng áp dụng Rule 9 `table-fixed w-full` (`0px` tràn ngang). Web Khách chỉ hiển thị nút **Thanh Toán Ví MoMo Shop** tại gian hàng có bật MoMo và hỗ trợ chuyển dự phòng `CORE`/`QR_SEPAY` + auto-poll `?gateway_return=momo`.
- **Kiểm thử, Migration & Đo lường thực tế (trích xuất trực tiếp từ `docs/*.log`)**:
  - **Remote D1 Migration `0066` (trước deploy, `docs/d1_migration_verify.log`, `539` B)**: xác minh trên `47webdanganh` tạo đủ `seller_momo_config`, `seller_momo_transactions`, các index + cột `gateway_fee_core`/`gateway_trans_id`, `schema_migrations` (`total=66, has_0065=1, has_0066=1`).
  - `npm test` (`docs/test_full_check.log`, `27.918` B): **`exit 0` — 17/17 suite PASS** (gồm `test:momo-p1` **`36/36 checks passed`**, `docs/momo_p1_test.log`, `2.634` B).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.672` B): **`48/48` file PASS** (`0` chuỗi Việt ghi cứng).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `tsc` (`docs/tsc_full_check.log`, `241.023` B): `tsconfig.homepage.json` `exit=0`; `tsconfig.json` `1.646` lỗi baseline (**`0` lỗi mới** ở các file Đợt 1 MoMo).
  - `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): Pre `5/5` + Post `4/4 PASS` (`AdminApp 571.28 KB`, `dist/_worker.js 7.58 MB`, `dist/ 70.28 MB`).
  - **Kiểm thử trực quan Chromium (`http://127.0.0.1:8796`, `1366×768` VI & EN)**: Seller lưu MoMo Sandbox (che prefix `ak_vis••••••••0011`) + kiểm tra ký HMAC -> Khách thấy nút MoMo ở `/gian-hang/momo-visual-shop` & không thấy ở `/gian-hang/no-momo-shop` -> đơn hàng + IPN MoMo ký HMAC-SHA256 tất toán `PAID` giao mã `0s` + ghi phí `1.500đ` -> Admin `MoMo Gian Hàng` thấy đủ `100.000đ` / `1.500đ` & khóa/mở khóa khẩn cấp; `0px` tràn ngang, `0` ảnh vỡ, `0` lỗi JS console; `8` ảnh WebP (`37.1–47.3 KB`) & log máy Anti lưu tại [`docs/visual_evidence/momo_phase1/`](docs/visual_evidence/momo_phase1/antigravity_visual_check.log).

### 520. Đợt 2 Hệ Thống Mã Giảm Giá 2 Tầng: Mã Shop `seller_vouchers`, Kiểm Duyệt Bắt Buộc Admin `PENDING -> APPROVED`, Seller Studio 5 Chế Độ Số, Tab 2 Kho Mã Web Khách & Gộp Mã Ví Core / Chỉ Mã Shop QR SePay (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Hoàn tất **Đợt 2** của kế hoạch đã duyệt (`ke_hoach_he_thong_ma_giam_gia_san_pham_so.md` v3): toàn bộ Mã Gian Hàng (`seller_vouchers`) tạo mới/sửa lõi phải qua Admin duyệt (`PENDING -> APPROVED | REJECTED | SUSPENDED`), Seller Studio 5 chế độ chuyên sản phẩm số (`Standard`, `Flash Drop`, `Khách mới`, `Combo SL >= 2`, `Mã Ẩn VIP >= 6 ký tự`), Tab 2 Web Khách công khai mã đã duyệt kèm nút vào shop, tách kênh thanh toán (**Ví Core**: gộp tối đa 1 Mã Shop/shop + 1 Mã Sàn; **QR SePay**: chỉ tối đa 1 Mã Shop, không trừ Mã Sàn), và áp dụng **Migration `0065`** lên D1 production trước khi deploy.
- **Giải pháp áp dụng (Solution)**:
  1. *Backend Kiểm Duyệt, Chính Sách, Chống Race & Bất Biến 5 Chế Độ (`voucher_helper.ts`, `api/admin/seller-vouchers/*`, `api/seller/vouchers/*`, `_worker.ts`, `mission_service.ts`, `ApiKeysModule.tsx`, `d1_service.ts`, `escrow_service.ts`)*:
     - Tạo API `GET/PUT /api/admin/seller-vouchers` & `PATCH/DELETE /api/admin/seller-vouchers/:id` (`APPROVE`, `APPROVE_AND_FEATURE`, `TOGGLE_FEATURE`, `REJECT`, `SUSPEND` kèm `admin_note`; khóa mềm nếu đã có lịch sử `seller_voucher_redemptions`), đăng ký scope Rule 8 **`ADMIN_SELLER_VOUCHERS_MANAGE`** vào `ALL_API_SCOPES` & `hasScope`.
     - Nâng cấp `validateSellerVoucherForItems`, `claimSellerVoucherSlot` (`UNIQUE INDEX idx_svr_voucher_member_slot`), `validateHiddenVoucherCode` (`>= 6` ký tự, chặn blacklist dễ đoán), `releaseSellerVoucherRedemptionsByOrder` trong `checkAndExpireSellerOrdersD1` khi đơn `PENDING_PAYMENT` hết hạn 15 phút; chuẩn hóa `grossOrderAmountCore` (giá trước giảm) ở 3 điểm `awardOrderCompletionTrust` trong `escrow_service.ts`.
  2. *API Kho Mã Công Khai, Trang Gian Hàng & Thanh Toán Đơn Lẻ / Giỏ Đa Shop (`api/vouchers/index.ts`, `api/stores/[slug]/index.ts`, `api/seller-orders/index.ts`, `api/seller-orders/multi.ts`, `api/seller-orders/multi/[id]/pay-core.ts`)*:
     - `GET /api/vouchers?include_shop_vouchers=1` và `GET /api/stores/:slug` chỉ trả về mã shop đã `admin_status = 'APPROVED'`, `is_active = 1`, `is_public = 1` và còn hiệu lực.
     - `POST /api/seller-orders` (mua lẻ Core) & `POST /api/seller-orders/multi` + `pay-core.ts` hỗ trợ `shop_vouchers` cho từng gian hàng + `platform_voucher_code` riêng cho Ví Core (ghi sổ cái `platform_voucher_ledger`, giữ nguyên doanh thu shop `gross - shop_discount`), đồng thời chặn `QR_PLATFORM_VOUCHER_NOT_ALLOWED` nếu chọn kênh QR SePay.
  3. *Giao Diện Song Ngữ VI/EN (`SellerVouchersManager.tsx`, `VouchersModule.tsx`, `voucherService.ts`, `ShopeeCouponModal.tsx`, `UniversalMallView.tsx`, `PublicStoreView.tsx`, `CartDrawerModal.tsx`, `vi.json`, `en.json`)*:
     - Seller Studio 5 chế độ + modal Sửa (chuyển lại `PENDING`), Admin 3 sub-tab (`Mã Sàn` / `Duyệt Mã Gian Hàng` / `Chính Sách Giảm Giá Sàn`), Web Khách Tab 2 (`Nổi Bật Sàn` + `"Vào Gian Hàng ➔"`), Storefront & `CartDrawerModal` tách kênh `Ví Core` (gộp 2 tầng) vs `QR SePay` (chỉ Mã Shop).
- **Kiểm thử, Migration & Đo lường thực tế (đo từ `docs/*.log`)**:
  - **Remote D1 Migration `0065` (trước deploy, `docs/d1_migration_verify.log`)**: chạy `38` câu DDL trên D1 thật `47webdanganh` (`schema_migrations`: `total=65, has_0065=1`, tạo `platform_voucher_ledger` & `seller_voucher_redemptions`, nâng cấp `seller_vouchers` `28` cột, grandfather `SHOP30K` → `APPROVED`, khóa mềm 4 mã mẫu cũ).
  - `npm test` (`docs/test_full_check.log`, `25.260` B): **`exit 0` — 16/16 suite PASS** (gồm `test:vouchers-p2` **`30/30 PASS`**, `docs/voucher_p2_test.log`, `2.132` B; `test:vouchers-p1` `19/19 PASS`; `test:intershop` `21/21 PASS`; `test:seller-10img` `18/18 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B): **`46/46 PASSED`** (`0` chuỗi cứng); `git grep -i freeship -- src/ functions/ schema.sql tests/`: **`0` kết quả**.
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `tsc` (`docs/tsc_full_check.log`, `241.023` B): `tsconfig.homepage.json` `exit=0`; `tsconfig.json` **`1.646` lỗi** (`0` lỗi mới trên code Đợt 2; `pay-core.ts` `TS6133` biến `mConfig`).
  - `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): Pre `5/5` + Post `4/4 PASS` (`AdminApp 571.29 KB`, `dist/_worker.js 7.48 MB`, `dist/ 70.13 MB`).
  - **Kiểm thử trực quan Chromium (`http://127.0.0.1:8796`, `1366×768` VI & EN)**: xác minh trọn luồng Seller tạo `VISSHOP10K` (`PENDING` ẩn trên `/gian-hang`) → Admin duyệt + ghim → Khách `/` Tab 2 thấy `VISSHOP10K` bấm `"Vào Gian Hàng"` → Giỏ QR khóa Mã Sàn → Giỏ Ví Core gộp `VISSHOP10K` + `DIGI15K` (`100.000 -> 75.000 Core`, giao mã `0s`, trừ `500.000 -> 425.000 Core`) → đơn thứ 2 bị chặn `per_user_limit = 1`; `overflowPx = 0`, `0` ảnh vỡ, `0` lỗi JS console; `9` ảnh WebP (`21.30–46.13 KB`) & log máy Antigravity lưu tại [`docs/visual_evidence/voucher_phase2/`](docs/visual_evidence/voucher_phase2/antigravity_visual_check.log).

### 519. Đợt 1 Hệ Thống Mã Giảm Giá 2 Tầng: Đưa Mã Sàn Lên D1, Dọn Sạch `freeship` & 4 Mã Mẫu Cũ, Tạo Sổ Cái `platform_voucher_ledger` & Migration `0065` (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai **Đợt 1** của kế hoạch 2 đợt đã duyệt (`ke_hoach_he_thong_ma_giam_gia_san_pham_so.md` v3): xóa bỏ hoàn toàn mã vận chuyển (`freeship`) và 4 mã mẫu tĩnh cũ, chuyển Admin & Web Khách sang lưu/đọc 100% Mã Sàn trên D1 (`vouchers`), ghi sổ cái trợ giá Sàn, chống race `per_user_limit`, và chuẩn hóa cấu trúc 2 tab (`Tab 1: Ưu Đãi Sàn & Sản Phẩm Số` + `Tab 2: Mã Gian Hàng`).
- **Giải pháp áp dụng (Solution)**:
  1. *Migration `0065_digital_voucher_ecosystem_v1` (`d1_service.ts`, `verify-and-apply-d1-migrations.mjs`, `schema.sql`, `migrate.ts`)*:
     - Mở rộng `vouchers` (`title`, `description`, `scope_type`, `target_category`, `per_user_limit`, `badge_text`, `updated_at`), mở rộng `voucher_redemptions` (`voucher_id`, `slot_no` + `UNIQUE INDEX idx_vr_voucher_member_slot`), tạo bảng sổ cái trợ giá Sàn **`platform_voucher_ledger`**, và chuẩn bị cột DDL cho Đợt 2 (`seller_vouchers.admin_status` kèm grandfather các dòng cũ đang `is_active = 1` sang `APPROVED`, `seller_voucher_redemptions`, `seller_orders`/`seller_parent_orders`). Khóa mềm `is_active = 0` với `v_free_01..v_disc_02` (chỉ xóa khi `0` tham chiếu để bảo toàn lịch sử đối soát).
  2. *Helper & Backend Mã Sàn (`functions/services/voucher_helper.ts`, `functions/api/vouchers/*`, `functions/api/orders/create.ts`, `functions/api/orders/create-qr.ts`)*:
     - Tạo `validatePlatformVoucher` (tính `min_order_amount` trên **giá gốc trước khi trừ mã giảm**), `claimPlatformVoucherSlot` (atomic quota + chống race `UNIQUE(voucher_id, member_id, slot_no)`), và **`recordPlatformVoucherSubsidy`** ghi tường minh vào `platform_voucher_ledger`.
     - Sửa `/api/vouchers` & `/api/vouchers/[id]` hỗ trợ đầy đủ trường mới và chặn tạo mã vận chuyển; tích hợp `validatePlatformVoucher` + `recordPlatformVoucherSubsidy` vào `orders/create.ts` & `orders/create-qr.ts`.
  3. *Dọn sạch toàn repo & Giao diện Tab 1 (`src/services/voucherService.ts`, `src/admin/modules/VouchersModule.tsx`, `src/components/voucher/ShopeeCouponModal.tsx`, `UniversalMallView.tsx`, `ProductCheckoutModal.tsx`, `vi.json`, `en.json`, `th.json`, `glossary.json`)*:
     - Xóa sạch `INITIAL_VOUCHERS` và toàn bộ từ khóa `freeship` trên 28+ file (kết quả `git grep -i freeship -- src/ functions/ schema.sql tests/` = `0`).
     - Nối `VouchersModule.tsx` vào D1 API thật (`/api/vouchers` & `/api/vouchers/:id`) thay cho lưu RAM tạm; thiết kế `ShopeeCouponModal.tsx` song ngữ 100% VI/EN với Tab 1 mặc định **Ưu Đãi Sàn & Sản Phẩm Số** + Tab 2 **Mã Gian Hàng (Shop)**.
- **Kiểm thử & Bằng chứng (đo trực tiếp từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `23.100` B): **`exit 0` — 15/15 suite PASS** (gồm `test:vouchers-p1` **`19/19 PASS`**).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B): **`46/46 PASSED`** (`0` chuỗi Việt cứng); `git grep -i freeship -- src/ functions/ schema.sql tests/`: **`0` kết quả**.
  - `tsc` (`docs/tsc_full_check.log`, `255.689` B): `tsconfig.homepage.json` `exit=0`; `tsconfig.json` tổng **`1.644` lỗi** (`0` lỗi trên các file sửa).
  - `npm run build` (`docs/build_success.log`, `22.140` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **`9` PASS, `0` warnings, `0` failures** (`AdminApp 571.29 KB`, `dist/_worker.js 7.41 MB`, `dist/ 70.00 MB`).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - Kiểm thử trực quan trình duyệt trên `http://127.0.0.1:8798` (`1366×768`, VI & EN): Admin tạo `TESTDIGI25` -> reload giữ nguyên từ D1 -> Web Khách mở Tab 1 mặc định thấy `TESTDIGI25` (`0` mã Freeship) -> xóa sạch `TESTDIGI25` qua UI (`overflowPx = 0`, `0` ảnh vỡ, `0` lỗi JS console); bằng chứng `5` ảnh WebP (`131.4 KB` tổng) & log máy Antigravity (`28.948` B) lưu tại `docs/visual_evidence/voucher_phase1/`.

### 518. Tích Hợp 6 Mẫu Giao Diện Lễ Hội Thế Giới + `auto_holiday` (Opt-in Chủ Gian Hàng, Khung Thẻ Ngoài Sàn & Lịch Bật/Tắt Toàn Sàn Admin) — Migration `0064` (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch đã duyệt ([`ke_hoach_them_6_mau_le_hoi_the_gioi.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/ke_hoach_them_6_mau_le_hoi_the_gioi.md)): đưa **6 mẫu giao diện Lễ Hội Thế Giới** (`lunar_tet`, `christmas_winter`, `black_friday`, `halloween_night`, `valentine_love`, `new_year_gala`) và chế độ tự đổi theo lịch **`auto_holiday`** vào sàn chính thức theo 3 nguyên tắc: (1) Sàn Tổng (`/`) giữ nguyên bố cục, chỉ đổi **khung viền & huy hiệu nổi bật trên thẻ sản phẩm** của shop bật lễ hội; (2) Mặc định TẮT — chỉ bật khi chủ gian hàng chủ động opt-in (`holiday_opt_in = 1`); (3) Admin có bảng bật/tắt toàn bộ và hẹn khung thời gian tự động Bật → Tắt trong `/admin#/marketplace`.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL `0064` & Cổng kiểm soát Admin (`d1_service.ts`, `verify-and-apply-d1-migrations.mjs`, `marketplace_service.ts`, `seller-config.ts`, `storefrontThemes.ts`)*:
     - Thêm Migration `0064_storefront_holiday_themes_v1` bổ sung `holiday_opt_in INTEGER NOT NULL DEFAULT 0`, `holiday_fx_enabled INTEGER NOT NULL DEFAULT 1`, `holiday_preset TEXT NOT NULL DEFAULT ''` trên `sellers`.
     - Mở rộng `wcg_marketplace_config_v1` & `PUT /api/admin/seller-config` (`holiday_themes_enabled`, `holiday_schedule_mode` `'always' | 'scheduled' | 'off'`, `holiday_active_from`, `holiday_active_until`, `holiday_allowed_presets`) kèm hàm dùng chung `evaluateAdminHolidayGate` & `resolveEffectiveStorefrontPresetId`. Khi Admin tắt hoặc ngoài lịch, giữ nguyên cấu hình Seller đã lưu trong DB và trả về Brand preset fallback (`sellers.banner_preset`).
  2. *API Đồng Bộ Sàn ↔ Shop & Seller Studio (`seller/index.ts`, `stores/[slug]/index.ts`, `sync-lite.ts`, `products/index.ts`, `SellerCenterView.tsx`, `SellerStorefrontStudio.tsx`)*:
     - Gắn `effective_banner_preset`, `holiday_opt_in`, `holiday_fx_enabled`, `holiday_active` vào `GET/PUT /api/seller` & `GET /api/stores/:slug`; bổ sung `seller_banner_preset` (đã qua Admin Gate + Seller Opt-in) vào `loadAllStoreProductsD1` (`/api/sync-lite` & `/api/products`).
     - Nâng cấp `SellerStorefrontStudio.tsx` với 2 nhóm chọn (6 Brand + 6 Lễ hội + `auto_holiday`), công tắc opt-in & FX, cảnh báo trạng thái Admin và khung xem trước kép (Thẻ ngoài Sàn Tổng `/` + Hero `/gian-hang`).
  3. *Giao Diện Admin, Sàn Tổng, Gian Hàng SVG/CSS & Song Ngữ (`SellerModerationModule.tsx`, `StorefrontHolidayFx.tsx`, `index.css`, `PublicStoreView.tsx`, `UniversalMallView.tsx`, `vi.json`, `en.json`)*:
     - Thêm thẻ Quản Lý Giao Diện Lễ Hội Toàn Sàn (kèm `datetime-local`, nút `Mở 7 ngày từ lúc này` / `Xóa mốc giờ` và trạng thái trực tiếp) trong `SellerModerationModule.tsx`.
     - Xây dựng `StorefrontHolidayFx.tsx` (`<HolidayEmblemSvg />` & `<HolidayParticlesLayer />`, 0 KB ảnh ngoài) và keyframe compositor-only trong `@media (prefers-reduced-motion: no-preference)` của `src/index.css`, tích hợp vào Hero/Cards `PublicStoreView.tsx` (kèm nút **Tạm dừng / Bật hiệu ứng** chuẩn WCAG) và viền thẻ + huy hiệu trên lưới Flash Sale / Sản phẩm `UniversalMallView.tsx`. Đồng bộ 100% `holidayThemes.*` trong `vi.json` & `en.json`.
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `21.325` B LF): **`exit 0` — 14/14 suite PASS** (`test:seller-portal 47/47 PASSED`, `test:e2e-wrangler-trust` 17/17 PASS tại [`docs/trust_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/trust_visual_check.log) `909` B LF gồm test opt-in, Admin off fallback, và Admin scheduled auto-enable).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B LF): **`46/46 PASSED`** (`0` chuỗi cứng).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B LF): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `npm run build` (`docs/build_success.log`, `22.140` B LF) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B LF): Pre `5/5` + Post `4/4 PASS` (`AdminApp 571.29 KB`, `dist/_worker.js 7.38 MB`, `dist/ 69.96 MB`).
  - `tsc` (`docs/tsc_full_check.log`, `239.956` B LF): tổng **`1.652` lỗi TS** (`0` lỗi mới).
  - Kiểm thử trực quan trình duyệt trên `http://127.0.0.1:8796` (`1366×768`, VI & EN): Admin Cấu Hình hẹn lịch `7 ngày`/`Luôn mở` & song ngữ EN; Seller Studio mặc định TẮT → bật `lunar_tet` + Live Preview + reload giữ nguyên; Sàn Tổng (`/` & `/en/`) giữ nguyên bố cục, thẻ SP Tết có khung viền & badge `TẾT VIP`; Gian Hàng (`/gian-hang/tet-vis-shop-17961` & `/en/...`) Hero lồng đèn, nút Pause/Play, Voucher `LIXI88` (`overflowPx = 0`, `0` ảnh vỡ, `0` lỗi JS console).

### 517. Khắc Phục Vòng Lặp Bào Điểm Chặn Chat, Idempotent Khóa SePay Admin, Migration D1 `0063` Chủ Động & 5 Vá Cứng Hệ Thống Uy Tín 2 Chiều (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý triệt để toàn bộ vấn đề còn tồn đọng sau rà soát commit `ab621ec` ([`ke_hoach_khac_phuc_uy_tin_sau_ab621ec.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/ke_hoach_khac_phuc_uy_tin_sau_ab621ec.md)): (High) chặn vòng lặp `block -> unblock -> block` bào điểm Buyer trong chat; (High) khóa SePay bởi Admin idempotent tuyệt đối tránh phạt `-15` nhiều lần; (Medium) script migration D1 `0063` chủ động trước khi deploy; và (Low) 5 điểm cứng hóa (ngưỡng `10.000` tùy chỉnh được trong Admin cho Đơn/Đánh giá & Daily Billing + fail-closed khi thiếu đơn, trần cặp 30 ngày nguyên tử 1 câu SQL, log thất bại hook uy tín có cấu trúc, chống tự đẩy điểm qua đối chiếu sở hữu/subaccount thực tế trong DB, và thống nhất biên điều chỉnh tay `[-50, 50]`).
- **Giải pháp áp dụng (Solution)**:
  1. *Chặn vòng lặp `CHAT_BLOCKED_BY_SELLER` & SePay Admin Lock idempotent (`trust_service.ts`, `messaging_service.ts`, `seller-sepay/index.ts`)*:
     - `applyTrustScoreChange` hỗ trợ `pairWindowLimit` nguyên tử qua 1 câu `INSERT OR IGNORE INTO trust_score_logs (...) SELECT ... WHERE (SELECT COUNT(*) ...) < ?` (đọc điểm DB trực tiếp và cập nhật tương đối `MAX(0, MIN(100, COALESCE(..., ?) + ?))`), áp dụng cửa sổ **`CHAT_BLOCK_COOLDOWN_DAYS = 30`** tối đa 1 lần phạt `-3` mỗi 30 ngày cho mỗi cặp `(buyer, seller)` và không chạy phạt khi phòng đã ở trạng thái `BLOCKED` (trả `trust_penalty_skipped`).
     - `POST /api/admin/seller-sepay/:sellerId/lock` thực hiện cập nhật có điều kiện `SET admin_locked = ?, ... WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 0`, dùng `idempotencyKey = sepay_admin_locked:${targetSellerId}:lock_${lockSeq}` (bỏ timestamp `Date.now()`), chỉ phạt `-15` đúng 1 lần khi chuyển `0 -> 1` và ghi `ADMIN_SELLER_SEPAY_LOCK_DUPLICATE_SKIPPED` nếu đã khóa sẵn.
  2. *Migration `0063` chủ động & Tự phục hồi D1 (`d1_service.ts`, `trust_service.ts`, `scripts/verify-and-apply-d1-migrations.mjs`, `package.json`)*:
     - Bổ sung `reputation_updated_at TEXT NOT NULL DEFAULT ''` vào `CREATE TABLE IF NOT EXISTS sellers` gốc và kiểm tra/tự bù cột này trong `ensureTrustSchemaReady`.
     - Tạo `scripts/verify-and-apply-d1-migrations.mjs` (`npm run d1:migrate-verify`, gom DDL theo batch ít gọi CLI, hỗ trợ `--local`/`--remote`/`--log=`) và gắn tự động vào `deploy*` + bộ `test:e2e-wrangler-trust`.
  3. *5 điểm cứng hóa & Cấu hình ngưỡng trong Admin Song ngữ VI/EN (`marketplace_service.ts`, `seller-config.ts`, `moderate.ts`, `billing_service.ts`, `escrow_service.ts`, `resolve.ts`, `test-connection.ts`, `trust.ts`, `AdminTrustDrawer.tsx`, `SellerModerationModule.tsx`, `vi.json`, `en.json`)*:
     - Thêm `trust_min_order_core` (`10000`) & `trust_daily_billing_min_vnd` (`10000`) có thể chỉnh qua `PUT /api/admin/seller-config` và UI tab Cấu Hình / Configuration của `SellerModerationModule.tsx` (100% song ngữ VI/EN qua `trust.adminConfig.*`). `moderate.ts` fail-closed nếu thiếu đơn hàng (`seller_orders`/`orders`); `billing_service.ts` đọc ngưỡng động và chỉ cộng `+1` từ kỳ #2 nếu `expected >= minBillingVnd`.
     - Bổ sung `isSelfDealingPair()` (kiểm `sellers.owner_member_id` & `seller_subaccounts` hoạt động), bắt buộc `amountCore` dạng số, thay `.catch(() => {})` ở toàn bộ hook uy tín bằng `logTrustHookFailure()`, và thống nhất biên điều chỉnh tay **`[-50, 50]`** (`ADMIN_ADJUST_MIN_DELTA` / `ADMIN_ADJUST_MAX_DELTA`, gợi ý `trust.admin.deltaRangeHint`).
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `21.076` B LF): **`exit 0` — 14/14 suite PASS** (`test:trust 65/65 PASS`, `test:seller-sepay` exit `0`, `test:messaging 21/21 PASS`, `test:daily-billing 27/27 PASS`, `test:e2e-wrangler-messages 14/14 PASS`, `test:e2e-wrangler-trust` — `ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`, `docs/trust_visual_check.log`, `660` B LF).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B LF): **`46/46 PASSED`** (`0` chuỗi tiếng Việt ghi cứng ngoài từ điển).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B LF): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `npm run build` (`docs/build_success.log`, `22.009` B LF) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B LF): Pre `5/5` + Post `4/4 PASS` (`AdminApp 571.25 KB`, `dist/_worker.js 7.34 MB`, `dist/ 69.88 MB`).
  - `tsc` (`docs/tsc_full_check.log`, `254.527` B LF): tổng **`1.652` lỗi TS** (`0` lỗi mới).
  - Kiểm thử trực quan trình duyệt trên `http://127.0.0.1:8795` (`1366×768`, VI & EN): Admin Cấu Hình đổi/reload/khôi phục ngưỡng `5000`/`10000` (`200`), `AdminTrustDrawer` hiển thị `min="-50" max="50"` + tăng `75 -> 85`, và Seller `/seller#/messages` + `/en/seller#/messages` thực hiện **Chặn → Mở khóa phòng → Chặn lại** giữ nguyên **`67/100 · Tiêu Chuẩn / Standard`** (`overflowPx <= 0`, `0` ảnh vỡ, `0` lỗi JS console nghiêm trọng).

### 516. Xây Dựng Hệ Thống Điểm Uy Tín 2 Chiều Gian Hàng & Người Mua (Event-Driven Trust & Reputation System, Migration `0063`, `TRUST_MANAGE`, Gate `POSTPAID_DAILY` & UI Song Ngữ VI/EN) (01/12/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai theo kế hoạch đã duyệt ([`ke_hoach_he_thong_uy_tin_2_chieu_shop_va_nguoi_mua.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/ke_hoach_he_thong_uy_tin_2_chieu_shop_va_nguoi_mua.md)): biến chỉ số `reputation_score` (`0–100`) của Gian hàng thành động cơ tính điểm thời gian thực theo sự kiện, đồng thời mở rộng Điểm Uy Tín Người Mua (`members.trust_score`, mặc định `70`) với chốt chặn `POSTPAID_DAILY >= 60`, chống cày điểm ảo (`>= 10.000 Core`, trần `<= 3` lần cộng/30 ngày mỗi cặp), phân quyền đặc biệt `TRUST_MANAGE` (chỉ `SUPER_ADMIN` / `OWNER_MASTER` / API Key được cấp), và vá lỗi `|| 100` biến điểm `0` thành `100` trên UI.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL & Động cơ lõi (`functions/services/d1_service.ts`, `functions/services/trust_service.ts`)*:
     - Thêm Migration `0063_trust_reputation_system_v1` (`members.trust_score DEFAULT 70`, `members.trust_updated_at`, `sellers.reputation_updated_at`, bảng `trust_score_logs` kèm `idempotency_key UNIQUE` & các index truy vấn lịch sử/trần 30 ngày).
     - Xây dựng `trust_service.ts` (`applyTrustScoreChange` idempotent & clamp `[0..100]`, `applyPairCappedPositiveTrust` với ngưỡng `10.000 Core` & trần `3` lần/30 ngày, `evaluatePostpaidTrustEligibility`, `getPartnerTrustSummary`, `getAdminTrustOverview`, `adminAdjustTrustScore`).
  2. *Gắn sự kiện nghiệp vụ & Chốt chặn (`seller/index.ts`, `escrow_service.ts`, `seller-ratings/[id]/moderate.ts`, `seller-disputes/[id]/resolve.ts`, `messaging_service.ts`, `billing_service.ts`, `seller-orders/index.ts`, `seller-orders/multi.ts`, `seller/sepay/test-connection.ts`, `admin/seller-sepay/index.ts`)*:
     - Shop đăng ký mới khởi tạo `75` điểm (giữ nguyên điểm shop cũ), xác minh Direct SePay `+3`, khóa khẩn cấp SePay `-15`, giải ngân Escrow hoàn tất `+1` cho cả Shop & Khách, duyệt đánh giá `4–5⭐` `+1` / `1–2⭐` `-3`, xử thua khiếu nại `REFUND` (`-6` + `-3` nếu thiếu phản hồi), `REPLACE` (`-2`), `REJECT` (`-5` cho Khách), chặn chat bởi Shop (`-3`), ẩn tin nhắn vi phạm (`-8`), gia hạn đúng hạn từ kỳ #2 (`+1`), quá hạn cắt dịch vụ (`-12`), và chặn `HTTP 403 POSTPAID_TRUST_THRESHOLD_REQUIRED` khi mua `POSTPAID_DAILY` nếu Khách `< 60` điểm hoặc còn nợ `OVERDUE_CUT_REQUIRED`.
  3. *API Quản trị, Rule 8 & Giao diện Song ngữ (`functions/api/admin/trust.ts`, `_worker.ts`, `mission_service.ts`, `ApiKeysModule.tsx`, `auth/me.ts`, `stores/[slug]/index.ts`, `trustTier.ts`, `PublicStoreView.tsx`, `SellerCenterView.tsx`, `SellerStorefrontStudio.tsx`, `UserProfileModal.tsx`, `useAdaptiveMessaging.ts`, `ConversationContextPanel.tsx`, `AdminTrustDrawer.tsx`, `SellerModerationModule.tsx`, `MembersModule.tsx`, `vi.json`, `en.json`)*:
     - Tạo `GET /api/admin/trust` & `POST /api/admin/trust/adjust`, đăng ký `TRUST_MANAGE` vào `ALL_API_SCOPES` (Rule 8) và `hasScope` (giữ tùy chọn A không đưa vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES`), trả `trust_score`/`reputation_tier` ở `/api/auth/me`, `/api/stores/:slug`, và `partner_trust` ở ngữ cảnh phòng chat.
     - Vá toàn bộ `|| 100` → `?? 75` / `resolveTrustScore`, hiển thị hạng uy tín (`Kim Cương` → `Rủi Ro Cao`) và tạo `AdminTrustDrawer.tsx` tải lười (`React.lazy`) trên Admin Gian Hàng & Thành Viên.
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `19.316` B LF): **`exit 0` — 13/13 suite PASS** (`test:trust 51/51 PASS`, `test:messaging 21/21 PASS`, `test:daily-billing 27/27 PASS`, `test:e2e-wrangler-messages 14/14 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.584` B LF): **`46/46 PASSED`** (đã bổ sung `AdminTrustDrawer.tsx`, `0` chuỗi ghi cứng).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B LF): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `docs/tsc_full_check.log` (`254.527` B LF — `homepage_exit=0` + `TOTAL_TS_ERRORS=1652`, **`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `22.009` B LF) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B LF): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.25 KB`, `dist/_worker.js 7.33 MB`, `dist/ 69.87 MB`).
  - **Kiểm thử trực quan trình duyệt (`1366×768` trên Wrangler D1 cục bộ `http://127.0.0.1:8793`, VI & EN)**:
    - Đã xác minh toàn bộ 5 bề mặt (`/gian-hang/visual-trust-shop` `75 -> 80/100`, `/gian-hang/zero-risk-shop` giữ nguyên `0/100 · Rủi Ro Cao / High Risk`, `UserProfileModal` `70/100 · Tiêu Chuẩn · Đủ chuẩn trả sau`, `/seller` `75/100`, `/seller#/messages` `Hồ Sơ Uy Tín Đối Tác`, và `/admin` `AdminTrustDrawer` `+5` cập nhật live `75 -> 80`); `overflowPx = 0`, `0` ảnh vỡ, `0` lỗi console JS.
    - Chính phiên kiểm trực quan này đã bắt được lệch ngưỡng `getTrustTierInfo` (`>= 70` vs `>= 75`, khiến `70/100` ở khung chat hiển thị `Tin Cậy` thay vì `Tiêu Chuẩn`), đã vá đồng bộ về `[90, 75, 60, 40]` trong `trust_service.ts`, bổ sung kiểm thử biên vào `test_trust_reputation.ts`, xác nhận lại trực quan cả VI/EN (`70/100 · Tiêu Chuẩn` / `Standard`), và bổ sung **Mục 16** vào `GEMINI.md` yêu cầu kiểm thử trực quan bắt buộc trước khi báo cáo.

## [2026-11-30]

### 515. Bổ Sung Nút Mở Khóa Phòng Chat Cho Bên Đã Khóa & Bảo Vệ Phân Quyền Mở Khóa (`messaging_service.ts`, `ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `SellerMessagesTab.tsx`, `QuickChatWidget.tsx`, VI/EN) (30/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Người mua (`/messages`, `QuickChatWidget`) và Gian hàng (`/seller#/messages`) đã có nút Chặn/Khóa hội thoại (`POST /api/messages/conversations/:id/block`), nhưng sau khi khóa lại không có nút Mở khóa và không thể tự mở lại do 3 điểm: (1) `unblockConversation` trong `messaging_service.ts` chặn `403 ADMIN_REQUIRED` cho mọi non-Admin; (2) `ChatThreadPane.tsx` chỉ hiện nút `<Unlock />` khi `viewerRole === 'ADMIN'` và thanh thông báo khóa bên dưới không có nút Mở khóa; (3) `MessagesCenterView.tsx`, `SellerMessagesTab.tsx`, `QuickChatWidget.tsx` chưa truyền prop `onUnblockConversation={thread.unblockThread}`.
- **Giải pháp áp dụng (Solution)**:
  1. *Backend phân quyền an toàn (`functions/services/messaging_service.ts`)*:
     - Ghi thêm `blocked_by_id` khi khóa phòng; mở rộng `unblockConversation` cho phép bên `BUYER`/`SELLER` **đã trực tiếp khóa phòng** (`conv.blocked_by_role === actor.role` sau `assertConversationAccess`) tự mở khóa lại (`200`, `status = 'OPEN'`).
     - Chặn cứng `HTTP 403`: `ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED` nếu phòng do Quản trị viên khóa (`blocked_by_role === 'ADMIN'`), và `ONLY_BLOCKER_CAN_UNBLOCK` nếu đối phương tìm cách mở khóa hộ; Admin có quyền `canBlockUnblock` vẫn mở khóa được mọi phòng kèm Security Audit Log.
  2. *Giao diện 3 cổng & Song ngữ VI/EN (`ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `SellerMessagesTab.tsx`, `QuickChatWidget.tsx`, `vi.json`, `en.json`)*:
     - Truyền `onUnblockConversation={thread.unblockThread}` trên cả 3 cổng Buyer/Widget/Seller.
     - Hiện nút **Mở khóa phòng** (`Unlock`) ở cả thanh tiêu đề lẫn **nút xanh nổi bật ngay trong khung thông báo khóa phía dưới** khi `canViewerUnblock` hợp lệ; khi bị Admin hoặc đối phương khóa thì hiển thị đúng thông báo giải thích song ngữ (`messaging.blockedByAdminNotice`, `messaging.blockedByPartnerNotice`).
  3. *Kiểm thử hồi quy (`scripts/tests/test_messaging_platform.ts`)*: Thêm Test #21 kiểm tra đủ 6 kịch bản khóa/mở khóa (`BUYER`, `SELLER`, `ADMIN` khóa & kiểm tra prop UI 4 tệp).
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `16.261` B): **`exit 0` — 12/12 suite PASS** (`test:messaging 21/21 PASS`, `test:daily-billing 27/27 PASS`, `test:e2e-wrangler-messages 14/14 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`**.
  - `docs/tsc_full_check.log` (`254.683` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng `1.652` lỗi cũ (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.30 MB`, `dist/ 69.81 MB`).

### 514. Vá Nốt 4 Nhóm Sau #513 (HTTP `403` Cho 3 Route AI/Upload Homepage, Script Rule 10 Độc Lập `.git`, Migration `0062` `members.admin_scopes` + Parse JSON Fail-Closed, Khóa Lock 2 Chiều Global↔Scoped & Đính Chính Số Call Site `#513`) (30/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Khắc phục triệt để 4 nhóm nhỏ còn lại sau kiểm toán `#513` (`d894874`), giữ lựa chọn **(1)** của Chủ web (duy trì allowlist 22 scope vận hành cho `ADMIN` thường + mở cơ chế cấp riêng qua `members.admin_scopes` + chặn `403` các scope đặc quyền/mới). Đợt này **không thêm chuỗi UI mới**.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 (`functions/api/admin/homepage-sections/ai-generate-image.ts`, `ai-suggest.ts`, `upload-image.ts`)*:
     - Đổi `{ status: 401 }` sang `{ status: auth.statusCode || 401 }` tại 3 nhánh `!auth.authorized` (lệch scope/JWT `ADMIN` thường trả `403`, thiếu token vẫn trả `401`).
  2. *Nhóm 2 (`scripts/check-rule10-secrets.cjs`)*:
     - Viết lại thuần Node.js `fs` (bỏ `git grep`, bỏ qua `.git/`, `node_modules/`, `dist/`, `.wrangler/`), quét cả file untracked và chạy độc lập ngoài thư mục `.git` (đã xác minh `exit 0` trong thư mục sao chép không có `.git` và bắt `UNTRACKED_LEAK_EXIT=1` khi có file untracked vi phạm).
  3. *Nhóm 3 (`functions/services/d1_service.ts`, `functions/services/mission_service.ts`)*:
     - Bổ sung cột `admin_scopes TEXT NOT NULL DEFAULT ''` vào `members` và Migration `0062_member_admin_scopes_v1` (chạy lazy an toàn trong `ensureSchemaUpgrades`).
     - Thêm `parseMemberAdminScopes` và siết `parseScopes` để chuỗi JSON sai định dạng / không phải mảng chuỗi fail-closed trả `[]` (`403`, không fallback tách chuỗi).
  4. *Nhóm 4 (`functions/services/billing_service.ts`, `CHANGELOG.md`)*:
     - Loại bỏ race `TOCTOU` giữa `global_billing_sweep` và scoped sweep: scoped sweep lấy lock `lockKey` trước rồi mới kiểm tra lại `global_billing_sweep` (nếu global đang giữ thì release `lockKey` ngay trong `finally` và trả `skippedBecauseLocked: true`), đồng thời global sweep chủ động bỏ qua các `seller_id`/`buyer_member_id` đang có lock scoped còn hiệu lực.
     - Đính chính `"155 call site"` → `"149 call site"` ở `#513`.
- **Kiểm thử & Đo lường thực tế (đo từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `16.148` B): **`exit 0` — 12/12 suite PASS** (`test:daily-billing 27/27 PASS` [+3 nhóm test `#25–#27`], `messaging 20/20`, `e2e-wrangler-messages 14/14`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0`, `RULE10_DONE`** (chạy sạch cả trong repo và thư mục không `.git`).
  - `docs/tsc_full_check.log` (`254.683` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng `1.652` lỗi cũ (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.81 MB`).

## [2026-11-29]

### 513. Khắc Phục 4 Nhóm Còn Lại Sau Kiểm Toán Billing SePay (`verifyAdminAuth` Scope Gate `403`, Máy Trạng Thái Thuê Bao & `ack-cut`, Lock Cho Scoped Sweep, Script Rule 10 & Đính Chính Số Log `#507–#510`) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý 4 nhóm còn lại sau kiểm toán 4 bản billing ngày 29/11/2026 (`4655439` → `cb3d07a` → `c1cee24` → `8c22d62`):
    - **Nhóm 1:** `verifyAdminAuth` bước 3 gán `scope: 'FULL'` cho mọi JWT `ADMIN` thường dù không có quyền `SELLER_SEPAY_MANAGE`, và route trả `401` thay vì `403` cho API Key/Admin JWT thiếu scope.
    - **Nhóm 2:** `adminSetBillingSubscriptionStatus` chưa chặn `CANCELLED` (trạng thái cuối) và nhánh resume về `ACTIVE` chưa xóa `shop_cut_acknowledged_at`; `acknowledgeShopCut` (#126) chưa kiểm `status === 'OVERDUE_CUT_REQUIRED'`; UI Admin/Seller chưa ẩn đúng nút thao tác.
    - **Nhóm 3:** `evaluateAndSweepBillingState` chỉ lấy lock D1 khi `isGlobalSweep`, khiến các lần quét có `scope` (`sellerId`/`buyerMemberId`) chạy song song có nguy cơ phát trùng cảnh báo.
    - **Nhóm 4 (Docs & Script):** `docs/rule10_scan.log` chỉ còn `RULE10_DONE` (`12` B) không có script sinh log trong repo, và `#507–#510` vẫn ghi `241.211` B (CRLF) thay vì `239.404` B (blob LF thật).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Phân quyền scope trong `verifyAdminAuth` (`functions/services/mission_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `settings/index.ts`, `security-logs/index.ts`, `audit-log.ts`, `automation/*`, `homepage-sections.ts`)*:
     - Bổ sung `ADMIN_DEFAULT_OPERATIONAL_SCOPES` (danh sách an toàn cho Admin vận hành qua 149 call site đã rà soát) và từ chối **`statusCode: 403`** cho JWT `ADMIN` thường (chưa có grant riêng) khi chạm các scope đặc quyền (`SELLER_SEPAY_MANAGE`, `API_KEYS_FULL`, `SYSTEM_SETTINGS_FULL`, `SYSTEM_SETTINGS_UPDATE`, `AUTOMATION_CENTER_FULL`, `SECURITY_LOGS_FULL`, `ADMIN_FULL`, hoặc scope mới ngoài allowlist) cũng như API Key hợp lệ thiếu scope. `SUPER_ADMIN` JWT, Master Secret và API Key đủ scope vẫn qua bình thường.
  2. *Nhóm 2 — Máy trạng thái thuê bao & UI (`functions/services/billing_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `functions/api/seller/billing/index.ts`, `AdminDailyBillingSubPanel.tsx`, `SellerDailyBillingManager.tsx`)*:
     - Chặn `HTTP 409` (`ALREADY_CANCELLED` / `INVALID_STATUS_TRANSITION`) mọi chuyển đổi rời khỏi `CANCELLED` hoặc sai chuyển tiếp; chỉ cho `PAUSED → ACTIVE` (và `ACTIVE | EXPIRING_SOON | OVERDUE_CUT_REQUIRED | SHOP_CONFIRMED_CUT → PAUSED | CANCELLED`), đặt `shop_cut_acknowledged_at = NULL` khi Admin mở lại `ACTIVE`.
     - Ràng buộc `acknowledgeShopCut` chỉ chấp nhận `status === 'OVERDUE_CUT_REQUIRED'` (`HTTP 409` cho trạng thái khác); cập nhật Admin UI không hiện nút Mở lại/Tạm dừng trên `CANCELLED` và Seller UI chỉ hiện nút `Xác nhận đã cắt` khi `status === 'OVERDUE_CUT_REQUIRED'`.
     - Đợt này **không thêm chuỗi UI mới** (dùng khóa VI/EN hiện có).
  3. *Nhóm 3 — Lock cho scoped sweep (`functions/services/billing_service.ts`)*:
     - Mở rộng lock D1 `billing_sweep_locks` cho mọi sweep theo từng key riêng (`seller_billing_sweep:<sellerId>`, `buyer_billing_sweep:<buyerMemberId>`, `scoped_billing_sweep:<sellerId>:<buyerMemberId>`) đồng thời nhường nếu `global_billing_sweep` đang chạy; lần gọi chồng chéo trả `skippedBecauseLocked: true` và không phát trùng cảnh báo.
  4. *Nhóm 4 — Script Rule 10 & Đính chính `CHANGELOG.md` (`scripts/check-rule10-secrets.cjs`, `package.json`, `docs/rule10_scan.log`, `CHANGELOG.md` #507–#510)*:
     - Tạo `scripts/check-rule10-secrets.cjs` (`npm run check:rule10`) chạy 3 pattern Rule 10 sinh log kiểm chứng vào `docs/rule10_scan.log` (`304` B); đính chính kích thước blob LF `239.404` B cho `#507–#510`.
- **Kiểm thử & Đo lường thực tế (đo đúng từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `15.166` B): **`exit 0` (12/12 suite PASS: `daily-billing 24/24 PASS` [+3 nhóm test mới cho Nhóm 1–3], `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `docs/tsc_full_check.log` (`254.687` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng **`1.652` lỗi** (**`0` lỗi mới** trên toàn bộ tệp tạo/sửa).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.81 MB`).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0` (`RULE10_DONE`)**.
  - *(Chưa deploy / chưa `git push` theo đúng chỉ thị của Chủ web.)*

### 512. Khắc Phục Toàn Diện Nhóm 2, 3, 4, 5 & Lỗi Trả Muộn Kỳ Cũ (`billing.*` Auto-Upgrade Webhook Mặc Định, Chặn `409` Resume, Migration `0061` Chống Trùng Chu Kỳ + Lock Quét + GitHub Cron, Giữ Hạn Kỳ Mới Khi Trả Muộn Memo Cũ & Chuẩn Hóa Log `tsc_full_check.log`) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch `#512` đã duyệt (`ke_hoach_khac_phuc_toan_dien_nhom_2_3_4_5_va_tra_muon_29_11.md`) để xử lý triệt để 4 nhóm tồn đọng kiểm toán và lỗi trả muộn kỳ cũ làm lệch `next_due_at`:
    - Nhóm 2: Shop tạo sẵn webhook mặc định `["order.paid"]` nhưng chưa từng bấm lưu cài đặt `#/billing` vẫn chưa được nâng cấp `'billing.*'`.
    - Nhóm 3: `POST /api/seller/billing/subscriptions/:id/resume` không kiểm tra trạng thái, cho phép bấm trên thuê bao `ACTIVE` để gia hạn miễn phí 1 chu kỳ.
    - Nhóm 4: Thiếu `UNIQUE(subscription_id, cycle_no)`, thiếu ràng buộc chỉ 1 chu kỳ `PENDING`, thiếu lock khi quét đồng thời và chưa có lịch cron trong repo.
    - Lỗi mới: Trả muộn kỳ cũ bằng `memo` cũ (`settleSubscriptionCycleFromSepay`) ghi đè `next_due_at` vượt qua kỳ `PENDING`/`OVERDUE` mới hơn hoặc mở khóa `ACTIVE` dù còn kỳ quá hạn.
    - Nhóm 5 & Đính chính Rule 14 Chốt Chặn 2/3: Blob LF thực của `docs/tsc_full_check.log` tại `#509/#510` trên Git là **`239.404` B** (không phải `241.211` B kích thước CRLF Windows) và trước đó thiếu phần `tsconfig.homepage.json --noEmit --listFiles` + `full_tsc_exit=`.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 2 (`functions/services/billing_service.ts`)*: Thêm `ensureDefaultShopWebhooksSubscribedToBilling(db, sellerId, explicitWebhookIds?)` gọi tại cả `validateProductBillingConfig` (khi bật `billing_mode !== 'ONE_TIME'`) và `dispatchBillingAlert` (khi `channels.webhook` bật và `webhook_ids` rỗng), tự nâng cấp webhook mặc định `['order.paid']` sang `['order.paid', 'billing.*']` nhưng tôn trọng danh sách sự kiện tùy chỉnh của Shop.
  2. *Nhóm 3 (`functions/services/billing_service.ts`, `functions/api/seller/billing/index.ts`, `src/components/seller/SellerDailyBillingManager.tsx`)*: Tạo `resumeSellerBillingSubscription` chặn `409 Conflict` (`ALREADY_ACTIVE` / `ALREADY_CANCELLED`) với `ACTIVE` / `EXPIRING_SOON` / `CANCELLED`; khi mở lại từ `PAUSED` / `OVERDUE_CUT_REQUIRED` / `SHOP_CONFIRMED_CUT`, chuyển kỳ `OVERDUE` cũ thành `WAIVED` và bảo toàn nguyên `next_due_at` tương lai nếu còn (UI đồng bộ ẩn nút Mở lại khi `ACTIVE`/`EXPIRING_SOON`/`CANCELLED`).
  3. *Nhóm 4 (`functions/services/d1_service.ts`, `functions/services/billing_service.ts`, `.github/workflows/billing-sweep-cron.yml`)*: Thêm Migration `0061_billing_cycle_uniqueness_and_lock_v1` tạo bảng `billing_sweep_locks`, `uq_sbc_sub_cycle_no (subscription_id, cycle_no)` và partial unique index `uq_sbc_sub_one_pending (subscription_id) WHERE status = 'PENDING'`; thêm `acquireBillingSweepLock`/`releaseBillingSweepLock` (TTL `55s`) bọc `evaluateAndSweepBillingState` toàn sàn; bắt lỗi `UNIQUE` trả kết quả idempotent trong cả sweep lẫn `createManualNextCycleForSubscription`; thêm workflow GitHub Actions chạy mỗi 15 phút gọi `/api/cron/billing-sweep` với `secrets.CRON_SECRET`.
  4. *Lỗi trả muộn kỳ cũ (`functions/services/billing_service.ts`)*: Trong `settleSubscriptionCycleFromSepay`, kiểm tra các chu kỳ `PENDING`/`OVERDUE` còn lại (`ORDER BY cycle_no ASC`); nếu còn, neo `current_period_*` & `next_due_at` đúng theo chu kỳ nợ/chờ cũ nhất (`oldestRemaining.due_at`) và giữ nguyên trạng thái cắt / không phát `billing.service_resumed` nếu số kỳ `OVERDUE` vẫn chạm ngưỡng.
- **Kiểm thử & Đo lường thực tế (đo đúng theo Git LF blob)**:
  - `npm test` (`docs/test_full_check.log`, `14.582` B): **`exit 0` (12/12 suite PASS: `daily-billing 21/21 PASS`, `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `docs/tsc_full_check.log` (`254.210` B LF — đã chuẩn hóa đủ Section 1 `npx tsc -p tsconfig.homepage.json --noEmit --listFiles` `homepage_exit=0` + Section 2 `npx tsc -p tsconfig.json --noEmit` `full_tsc_exit=2` + UTC timestamp): tổng `1.652` lỗi (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.80 MB`); `docs/rule10_scan.log` (`12` B): `RULE10_DONE` (`0` vi phạm).

### 511. Cập Nhật Quy Tắc 7 (`GEMINI.md`, `AGENTS.md`): Cho Phép Tạo Dữ Liệu Thử Có Tiền Tố Định Danh & Bắt Buộc Xóa Sạch Ngay Sau Kiểm Chứng (`finally` + Zero-Residual Check) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Chủ sở hữu yêu cầu làm rõ **Quy tắc 7** để tác nhân chủ động được phép tạo dữ liệu thử tạm thời phục vụ kiểm chứng E2E/giao diện (khi có quyền/phiên hợp lệ), đi kèm ràng buộc xóa sạch tức thì ngay sau khi kiểm chứng và đối soát 0 bản ghi tồn dư.
- **Thay đổi áp dụng**:
  - Cập nhật mục `### 🧹 7.` trong `GEMINI.md` và `AGENTS.md` theo chuẩn mới: cho phép tạo dữ liệu thử tạm gắn tiền tố nhận diện (`__TEST_VERIFY__`, `test_verify_`), bắt buộc xóa sạch trong khối `finally` / script dọn dẹp kể cả khi PASS hay FAIL, xóa cache liên quan nếu có, và đối soát 0 dữ liệu tồn dư trước khi báo cáo.
  - Xoay vòng mục `#491` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ `CHANGELOG.md` đúng `20` mục hoạt động (Rule 6 Step 1).

### 510. Bổ Sung Giám Sát Thu Tiền Theo Ngày & Cảnh Báo Cắt Dịch Vụ Toàn Sàn Trong Admin Console (`#/seller-sepay` → `AdminDailyBillingSubPanel`, `/api/admin/seller-sepay/billing*`, Quét Hạn Thủ Công & Tạm Dừng/Mở Lại Thuê Bao) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Theo yêu cầu Chủ web (`ke_hoach_bo_sung_giam_sat_thu_tien_theo_ngay_admin_29_11.md`), bổ sung góc nhìn quản trị toàn sàn cho hệ thống Thu Tiền Theo Ngày trực tiếp bên trong **SePay Gian Hàng** (`#/seller-sepay`) mà không làm phình Sidebar hoặc tăng chunk `AdminApp`.
- **Giải pháp áp dụng (Solution)**:
  1. *Service & Admin Endpoints (`functions/services/billing_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `cache_service.ts`, `ApiKeysModule.tsx`)*:
     - Thêm `getAdminBillingOverview` (tổng hợp KPI toàn sàn, danh sách `seller_billing_subscriptions` lọc theo `status`/`q` + `latest_cycle`, và tối đa `80` dòng `seller_billing_alert_logs`) cùng `adminSetBillingSubscriptionStatus` (`PAUSED`/`ACTIVE`/`CANCELLED`, giữ nguyên `seller_orders` gốc).
     - Nối `GET /api/admin/seller-sepay/billing`, `POST /api/admin/seller-sepay/billing/sweep` (quét hạn toàn sàn ngay), và `POST /api/admin/seller-sepay/billing/subscriptions/:id/status` dưới quyền `SELLER_SEPAY_MANAGE`, loại trừ khỏi `shouldBumpCatalogEpoch`, ghi Audit Log `admin_audit_logs` và cập nhật mô tả scope `SELLER_SEPAY_MANAGE` (Rule 8).
  2. *Giao Diện Admin Lazy-Load & Song Ngữ VI/EN (`AdminDailyBillingSubPanel.tsx`, `SellerSepayGatewayModule.tsx`, `vi.json`, `en.json`, `check-hardcoded-i18n.cjs`)*:
     - Tạo `AdminDailyBillingSubPanel.tsx` tải lười qua `React.lazy()` với 2 tab con trong `#/seller-sepay` (*Thuê bao Theo Ngày* & *Cảnh báo & Cắt Dịch Vụ*), bảng chuẩn Rule 9 `table-fixed w-full`, modal nhập lý do trong ứng dụng (không dùng `window.prompt`), đồng bộ `45/45` file i18n guard.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `HP_EXIT=0`, `TSC_TOTAL=1652` (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.27 MB`, `dist/ 69.79 MB`).
  - `npm test` (`docs/test_full_check.log`, `14.170` B): **`exit 0` (12/12 suite PASS: `daily-billing 17/17 PASS`, `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**; `docs/rule10_scan.log` (`154` B): `TOTAL_VIOLATIONS=0`.

### 509. Sửa 6 Lỗi Tích Hợp Thực Chiến Luồng Thu Tiền Theo Ngày Direct SePay (`billing.*` Webhook Auto-Upgrade, `POSTPAID_DAILY` Chu Kỳ #2+, Projection `sync-lite`, `POST /api/seller-orders`, `MANUAL_SERVICE` & Nút Tạo QR Đóng Sớm) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch kiểm toán & sửa lỗi `#509` đã duyệt (`ke_hoach_sua_loi_thu_tien_theo_ngay_29_11.md`) sau khi đối chiếu báo cáo `#508` với mã nguồn thực tế `4655439`.
- **Nguyên nhân & Giải pháp áp dụng (Solution)**:
  1. *Tự động gán `billing.*` cho Webhook được chọn (`billing_service.ts`, `supplier_connector_service.ts`, `seller/billing/index.ts`, `SellerDailyBillingManager.tsx`, `SellerAffiliateManager.tsx`)*:
     - Webhook tạo từ `#/affiliate` mặc định `events: ['order.paid']` khiến `dispatchSupplierFulfillmentWebhook` bỏ qua `billing.*` và `billing.test_alert`. Đã hỗ trợ khớp prefix `'billing.*'` + `billing.test_alert` khi chỉ định `webhookId`; bổ sung selector chọn `webhook_ids` & ô `postpaid_max_unpaid_cycles` ngay trong `SellerDailyBillingManager.tsx`, và tự động bổ sung `'billing.*'` vào `events_json` khi Shop lưu cài đặt Webhook.
  2. *Sửa `POSTPAID_DAILY` & `PREPAID_CYCLE` tịnh tiến chu kỳ (`billing_service.ts`)*:
     - Đánh dấu Kỳ #1 `PAID` khi đơn gốc đã thanh toán (chống thu trùng ngày đầu) và đặt hạn kỳ #2 cuối ngày 2 (`t2`); sửa `settleSubscriptionCycleFromSepay` để không nhảy cóc thêm 1 kỳ khi trả đúng hạn `PREPAID_CYCLE` và không kẹt mốc `due_at` cũ ở `POSTPAID_DAILY`; bổ sung thực thi `postpaid_max_unpaid_cycles` và lọc `tx.transferType === 'in'` trong `tryVerifyCycleViaSellerApiToken`.
  3. *Projection `sync-lite`, Đơn Ví Core `/gian-hang/:slug`, `MANUAL_SERVICE` & Đóng Sớm (`d1_service.ts`, `sync-lite.ts`, `seller-orders/index.ts`, `multi.ts`, `pay-core.ts`, `seller_sepay_service.ts`, `billing/index.ts`, `MyReceivedCodesModal.tsx`)*:
     - Bổ sung 5 cột `billing_*` vào `loadAllStoreProductsD1` và whitelist của `/api/sync-lite` (`functions/api/sync-lite.ts`); gắn gate Direct SePay + `enrollPaidOrderIntoDailyBillingIfApplicable` cho `POST /api/seller-orders`; hỗ trợ `MANUAL_SERVICE` dùng `stock_quantity` xuyên suốt `multi.ts` → `pay-core.ts` → `seller_sepay_service.ts`; thêm `POST /api/billing/subscriptions/:id/next-cycle` (idempotent) và tự tải danh sách thuê bao ngay khi mở `MyReceivedCodesModal`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.492` B): **`44/44 PASSED`**.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `HP_EXIT=0`, `TSC_TOTAL=1652` (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.522` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.26 MB`, `dist/ 69.76 MB`).
  - `npm test` (`docs/test_full_check.log`, `13.976` B): **`exit 0` (12/12 suite PASS: `icons 12/12`, `products 10/10`, `suppliers 118/118`, `sync-epoch 93/93`, `intershop 21/21`, `seller-sepay 30/30`, `seller-portal 40/40`, `brand 12/12`, `seller-10img 18/18`, `messaging 20/20`, `daily-billing 15/15`, `e2e-wrangler-messages 14/14`)**; `docs/rule10_scan.log` (`154` B): `TOTAL_VIOLATIONS=0`.

### 508. Hệ Thống Thu Tiền Theo Ngày / Chu Kỳ Vào Thẳng STK Shop (`Direct SePay` `SUB-QR-...`, Linh Hoạt `PREPAID_CYCLE` / `POSTPAID_DAILY`, Cảnh Báo Đa Kênh + HMAC Webhook Chủ Động Cắt Dịch Vụ) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai theo Implementation Plan đã duyệt (`ke_hoach_trien_khai_thu_tien_theo_ngay_sepay_29_11.md`): cho phép gian hàng bán dịch vụ bảo hành/thuê theo ngày ("dùng ngày nào thanh toán ngày đó") thu tiền thẳng vào STK Shop, Sàn tự động xác minh tiền về qua `Direct SePay` và phát cảnh báo + Webhook HMAC để Shop chủ động cắt dịch vụ ngay khi quá hạn (giữ nguyên vẹn đơn gốc `seller_orders` & Tủ mã).
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL D1 Migration `0060_seller_daily_billing_v1` (`functions/services/d1_service.ts`)*:
     - Mở rộng `seller_products` thêm `billing_mode` (`ONE_TIME` | `PREPAID_CYCLE` | `POSTPAID_DAILY`), `billing_interval_hours`, `billing_unit_price_core`, `billing_deposit_core`, `billing_grace_minutes` (kèm cold guard trong `ensureMarketplaceSchema`).
     - Tạo 4 bảng mới: `seller_billing_subscriptions`, `seller_billing_cycles` (mã duy nhất `SUB-QR-...`), `seller_billing_alert_settings`, `seller_billing_alert_logs` và 4 index.
  2. *Lõi Đối Soát SePay & Cảnh Báo Đa Kênh (`functions/services/billing_service.ts`, `seller_sepay_service.ts`, `webhooks/sepay/seller/[sellerId].ts`)*:
     - `settleDirectSepayTransfer` bắt mã `SUB-QR-...` / `SUBQR...`, gọi `settleSubscriptionCycleFromSepay` khớp STK & số tiền (xử lý `UNDERPAID`, `ACCOUNT_MISMATCH`, `DUPLICATE_PAYMENT`, tự động gia hạn + `billing.service_resumed` khi khách trả bù).
     - `evaluateAndSweepBillingState` sinh kỳ tự động, chạy **chống cắt oan** qua `fetchSepayRecentTransactions` (API Token chỉ-xem của Shop) trước khi chốt `OVERDUE_CUT_REQUIRED`, rồi điều phối 4 kênh (`inApp`, `chat` `SELLER_ADMIN`, `telegram` `sendTelegramApiMessage`, `webhook` HMAC-SHA256 `dispatchSupplierFulfillmentWebhook` với `action: "CUT_SERVICE"`).
  3. *API Routes, Cron Fail-Closed & Nối Đơn (`functions/api/seller/billing/index.ts`, `functions/api/billing/index.ts`, `functions/api/cron/billing-sweep.ts`, `_worker.ts`, `cache_service.ts`, `multi.ts`, `pay-core.ts`, `seller/products/*`)*:
     - Thêm `POST /api/cron/billing-sweep` bảo vệ bằng `CRON_SECRET` (`503` Fail-Closed nếu thiếu/ngắn, `401` sai secret), `validateProductBillingConfig` bắt buộc `Direct SePay` đang bật trước khi mở bán thu tiền ngày, và `enrollPaidOrderIntoDailyBillingIfApplicable` nối đơn hoàn tất.
  4. *Giao Diện Seller & Khách Hàng Song Ngữ VI/EN (`SellerDailyBillingManager.tsx`, `SellerPortalSidebar.tsx`, `sellerPortalTheme.ts`, `SellerCenterView.tsx`, `SellerProductEditorModal.tsx`, `ProductDetailModal.tsx`, `MyReceivedCodesModal.tsx`, `vi.json`, `en.json`, `test_daily_billing_sepay.ts`, `test_seller_portal_standalone.ts`, `test_intershop_affiliate.ts`)*:
     - Thêm tab `#/billing` lazy-loaded (`ALL_SELLER_TABS` 12 → 13) chuẩn Rule 9 `table-fixed w-full`, form tùy chỉnh 4 kênh & 5 nhóm sự kiện + test alert 1 chạm; tab **Dịch vụ định kỳ** cho Khách xem VietQR & nút **Tôi đã chuyển khoản — Kiểm tra ngay**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.492` B): **`44/44 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `hp=0`, `TSC_TOTAL_ERRS=1652` (**`0` lỗi mới** trên toàn repo & `0` lỗi trong toàn bộ tệp mới/sửa).
  - `npm run build` (`docs/build_success.log`, `21.520` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.25 MB`, `dist/ 69.74 MB`).
  - `npm test` (`docs/test_full_check.log`, `13.438` B): **`exit 0` (12/12 suite PASS: `icons 12/12`, `products 10/10`, `suppliers 118/118`, `sync-epoch 93/93`, `intershop 21/21`, `seller-sepay 30/30`, `seller-portal 40/40`, `brand 12/12`, `seller-10img 18/18`, `messaging 20/20`, `daily-billing 10/10`, `e2e-wrangler-messages 14/14`)**; `docs/rule10_scan.log` (`126` B): `TOTAL_VIOLATIONS=0`.

### 507. Clickable Thẻ Sản Phẩm Trong Tin Nhắn (Mở Ngay Mua Hàng + Fallback `seller_products`) & Làm Nổi Bật Danh Sách Hội Thoại Ở Kênh `Tất Cả` Trên 3 Cổng (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Thẻ `meta.product` trong [`ChatThreadPane.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ChatThreadPane.tsx) và danh sách *"Sản phẩm của Shop"* trong [`ConversationContextPanel.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ConversationContextPanel.tsx) chỉ render `<div>` tĩnh, đồng thời `GET /api/products/:id` mới truy vấn bảng `products` mà chưa fallback sang `seller_products`.
  - Cột danh sách hội thoại ở tab `Tất cả` trên cả 3 cổng dùng dòng phẳng `divide-y` thiếu nhãn phân loại kênh và thiếu viền thẻ nổi, khiến các phòng trong Dark Mode hòa lẫn vào nền.
- **Giải pháp áp dụng (Solution)**:
  1. *API Fallback `seller_products` & Metadata (`functions/api/products/[id].ts`, `functions/services/messaging_service.ts`)*:
     - Mở rộng `GET /api/products/:id` tự động truy vấn fallback sang `seller_products` JOIN `sellers` (`APPROVED`, chưa ẩn/xóa) và chuẩn hóa đầy đủ trường `StoreProduct` / `variants` tương thích `ProductDetailModal` & `ProductCheckoutModal`; bổ sung `seller_slug` vào `resolveContextProductFromD1` và `getConversationContextItems`.
  2. *Resolver & Routing Mua Ngay (`src/App.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/hooks/useAdaptiveMessaging.ts`, `ChatThreadPane.tsx`, `ConversationContextPanel.tsx`)*:
     - Nâng cấp `handleSelectProductById` và deep-link `?product=` trong `App.tsx` tự fallback gọi `/api/products/:id` rồi mở ngay `ProductDetailModal` tại chỗ cho Khách hàng (`/messages` và `QuickChatWidget`), hiện toast VI/EN nếu sản phẩm ngừng bán/xóa; thêm `openPublicProductPage` mở tab mới `/?product=<id>` cho Seller/Admin.
     - Biến thẻ sản phẩm trong bong bóng chat và panel Ngữ cảnh thành nút bấm tương tác kèm nhãn `Xem & Mua` / `View & Buy`.
  3. *Làm Nổi Bật Danh Sách Hội Thoại Ở Kênh `Tất cả` (`MessagesCenterView.tsx`, `QuickChatWidget.tsx`, `SellerMessagesTab.tsx`, `MessagesModule.tsx`, `vi.json`, `en.json`)*:
     - Trích helper `getConversationCardClassName` nâng cấp các dòng thành thẻ `rounded-xl` tách khối rõ ràng trên cả Sáng/Tối, viền trái dày + nền sáng nổi bật cho phòng đang chọn/chưa đọc, gắn nhãn kênh phân biệt màu (`Gian hàng`, `CSKH Sàn`, `Khách hàng`, `Khách ↔ CSKH`, `Shop ↔ CSKH`, `Giám sát`), huy hiệu `Đang xem`/`Đã khóa`, và bộ đếm số lượng trên từng tab lọc.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `hp=0`, **`1.652` lỗi** (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.335` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.15 MB`, `dist/ 69.60 MB`).
  - `npm test` (`docs/test_full_check.log`, `12.265` B): **`exit 0` (`test:messaging` `20/20 PASS`, `test:e2e-wrangler-messages` `14/14 PASS`)**; `docs/rule10_scan.log` (`126` B): `TOTAL_VIOLATIONS=0`.

### 506. Sửa Lỗi Cổng Admin Thiếu Số `(N)` Chưa Đọc Trên Tiêu Đề Tab & Kết Nối Công Tắc Cài Đặt (`AdminApp.tsx`, `MessagesModule.tsx`) (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - `src/admin/AdminApp.tsx` chưa gọi `useUnreadSummaryPolling` (`/api/admin/messages/unread-summary`) và `useChatNotificationSettings()`, nên `document.title` trong `AdminApp.tsx` bỏ sót tiền tố `(N) ` khi có tin nhắn chưa đọc và công tắc bật/tắt số tab trong `ChatSettingsPopover` không có tác dụng trên Admin Console; đồng thời `MessagesModule` chưa đẩy `onUnreadChanged` lên `AdminApp`.
- **Giải pháp áp dụng (Solution)**:
  - Bổ sung `getAdminPollingHeaders`, `useChatNotificationSettings()`, `useUnreadSummaryPolling({ enabled: isAuthenticated, apiPrefix: '/api/admin/messages', pausePolling: currentTab === 'messages', getHeaders: getAdminPollingHeaders })` trong `src/admin/AdminApp.tsx`, nối `(adminUnreadMessages > 0 && chatSettings.tabBadgeEnabled)` vào `document.title` và truyền `onUnreadChanged={setAdminUnreadMessages}` xuống `MessagesModule.tsx`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `241.237` B): `hp=0`, **`1.652` lỗi** (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.335` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS** (`AdminApp 571.17 KB`, `_worker.js 7.14 MB`, `dist/ 69.58 MB`).
  - `npm test` (`docs/test_full_check.log`, `12.168` B): **`exit 0` (11/11 suite PASS, `test:messaging` `19/19 PASS`, `test:e2e-wrangler-messages` `14/14 PASS`)**.

### 505. Toàn Quyền Chủ Web (`SUPER_ADMIN`) Giám Sát Tin Nhắn Toàn Sàn — Mặc Định Tắt, Tùy Chỉnh Quyền `ADMIN` Cấp Dưới, Mở Khóa Phòng (`Unblock`), Ẩn Tin Vi Phạm (`Moderate`) & Audit Log `security_logs` (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thiết lập chế độ **Giám Sát Toàn Sàn (`Owner Messaging Oversight`)** cho Chủ Web tại `#/messages` theo kế hoạch đã duyệt (`ke_hoach_toan_quyen_chu_web_giam_sat_tin_nhan_29_11.md`): mặc định **TẮT**, chỉ **`SUPER_ADMIN`** (hoặc Master Key / API Key có `MESSAGES_OVERSIGHT` / `ADMIN_FULL`) được bật/tắt & tùy chỉnh 3 quyền con cho nhân sự `ADMIN` cấp dưới (mặc định đều tắt 100%), và giữ phòng `BUYER_SELLER` luôn ở chế độ **chỉ xem + Khóa/Mở khóa + Ẩn tin** (tuyệt đối không nhắn chen ngang vào phòng Khách ↔ Shop).
- **Giải pháp áp dụng (Solution)**:
  1. *Phân Quyền & Scope `MESSAGES_OVERSIGHT` (`functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx` — Rule 8)*:
     - Mở rộng `verifyAdminAuth` trả rõ `adminRole` (`'OWNER_MASTER' | 'SUPER_ADMIN' | 'ADMIN' | 'API_KEY'`) và `isSuperAdminOwner`; đăng ký scope `MESSAGES_OVERSIGHT` vào `hasScope` và `ALL_API_SCOPES`.
  2. *API Giám Sát, Mở Khóa & Kiểm Duyệt (`functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`)*:
     - Lưu cấu hình tập trung `wcg_messaging_owner_oversight_v1` trong D1 `system_settings` (mặc định `{ enabled: false, adminPermissions: { canViewAllBuyerSeller: false, canBlockUnblock: false, canModerateHide: false } }`), thêm `GET/PUT /api/admin/messages/oversight-setting`, `POST /api/admin/messages/conversations/:id/unblock`, `POST /api/admin/messages/conversations/:id/messages/:msgId/moderate`.
     - Mọi thao tác Bật/Tắt/Phân quyền/Khóa/Mở khóa/Ẩn tin đều ghi Audit Log vào **`security_logs`**; giữ `POST .../messages` vào `BUYER_SELLER` trả cứng `403 DISPUTE_AUDIT_READONLY`.
  3. *Giao Diện Admin & Kiểm Duyệt (`src/admin/modules/MessagesModule.tsx`, `src/components/chat/ChatThreadPane.tsx`, `src/hooks/useAdaptiveMessaging.ts`)*:
     - Thêm công tắc `🛡️ Giám sát: Tắt/Bật` + popover tùy chỉnh quyền `ADMIN` dành riêng cho `SUPER_ADMIN`, banner nhắc tắt nhanh khi đang bật, tab `Khách ↔ Shop` (`ALL_BUYER_SELLER`), nút `🔓 Mở khóa phòng` và nút `Ẩn tin vi phạm` (có thanh xác nhận lý do trước khi ẩn).
  4. *Song Ngữ VI/EN & Mở Rộng Unit Test (`vi.json`, `en.json`, `test_messaging_platform.ts`)*:
     - Đồng bộ `vi.json` / `en.json` lên **`3.226 / 3.226`** khóa lá đối xứng (`check:i18n`: `43/43 PASSED`, `0` chuỗi cứng); bổ sung 3 bộ test mới (`Test 17–19`) nâng `test:messaging` từ `16/16` lên **`19/19 PASS`**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `12.168` B, **11/11 suite PASS, `exit 0`**): gồm `test:messaging` (**`19/19 PASS`**) và `test:e2e-wrangler-messages` (**`14/14 PASS`**, `docs/e2e_wrangler_messages.log`, `987` B).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**; `tsc` (`docs/tsc_full_check.log`, `241.237` B): `hp=0`, **`1.652`** lỗi (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.337` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES**; `docs/rule10_scan.log` (`53` B): `TOTAL_VIOLATIONS=0`.

### 504. Nâng Cấp Giao Diện Nhắn Tin App-Shell 1 Khung (`100dvh`) Đồng Bộ 3 Cổng, Bố Cục 3 Cột Ngữ Cảnh `/context`, `⚙️ Cài Đặt`, Câu Mẫu `⚡`, Emoji & Tiêu Đề Tab `(N)` (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Trên màn hình laptop tiêu chuẩn (`1366×768` có bookmark bar, chiều cao khả dụng ~`630–660px`), `/messages` vẫn giữ nguyên Sticky Search + Sub-nav (`~115px`), Breadcrumb thiếu nhãn `'messages'`, Footer 5 cột (`~500px`), cùng `min-h-[520px]` trên `MessagesCenterView` / `SellerMessagesTab` (`min-h-[460px]` trên `MessagesModule`), đẩy ô nhập tin nhắn tràn xuống dưới mép màn hình và phát sinh thanh cuộn dọc ngoài.
  - Ngoài ra ở bản v1, mũi tên `<` mobile hiển thị cả trên Desktop, dải 3 nút câu mẫu chiếm `~38px` cố định, thiếu chọn Đơn hàng/Sản phẩm 1 chạm, chia ngày, nút Copy tin nhắn, `↓ Tin mới`, lọc `Chưa đọc`, âm báo và tiêu đề tab `(N)`.
- **Giải pháp áp dụng (Solution)**:
  1. *Backend API Ngữ Cảnh `/context` (`functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`)*:
     - Bổ sung `getConversationContextItems(db, actor, conversationId)` cùng 3 tuyến `GET /api/messages/conversations/:id/context`, `/api/seller/messages/.../context`, `/api/admin/messages/.../context` kiểm tra quyền qua `assertConversationAccess(..., { write: false })` (anti-IDOR), trả selective projection tối đa 5 đơn `seller_orders` và 6 sản phẩm `APPROVED`.
  2. *App-Shell `100dvh` 1 Khung Đồng Bộ 3 Cổng (`src/App.tsx`, `UniversalMallView.tsx`, `SellerPortalApp.tsx`, `SellerCenterView.tsx`, `SellerMessagesTab.tsx`, `AdminLayout.tsx`, `MessagesModule.tsx`, `MessagesCenterView.tsx`)*:
     - Khách hàng (`/messages` & `/en/messages`): giữ Topbar gọn kèm nút **`← Về Sàn`**, ẩn Sticky Search/Sub-nav/Breadcrumb/Footer, khóa `h-dvh overflow-hidden flex flex-col`.
     - Seller Portal (`#/messages`) & Admin (`#/messages`): khóa `h-dvh overflow-hidden flex flex-col` + `flex-1 min-h-0`, gỡ bỏ toàn bộ `min-h-[520px]` / `min-h-[460px]`, giữ nguyên đáy an toàn Mobile Admin (`pb-20 sm:pb-3`) và thu gọn KPI bar Admin thành 1 dòng chuẩn Rule 9.
     - Bố cục 3 cột thông minh trên `>= 1280px` (`xl:` mở sẵn `ConversationContextPanel` ~`272–296px`, `< xl` trượt drawer qua nút `ⓘ`), thêm lọc **Chưa đọc (`unread`)**, chấm cam chưa đọc, và **1 nút `⚙️ Cài đặt` duy nhất** (`ChatSettingsPopover.tsx`) gom công tắc Âm báo Web Audio (`0 KB` tải file) & Tiêu đề tab `(N)` — giữ Header phòng chat sạch tinh.
  3. *Nâng Tầm Trải Nghiệm `ChatThreadPane.tsx` & Hooks (`src/hooks/useAdaptiveMessaging.ts`, `src/components/chat/ChatThreadPane.tsx`, `ConversationContextPanel.tsx`)*:
     - Ẩn nút `<` trên Desktop (`md:hidden`), bổ sung vạch chia ngày (`Hôm nay`/`Hôm qua`/`dd/MM/yyyy`), gom cụm tin liên tiếp 2 phút, nút Copy khi rê chuột, nút nổi **`↓ Tin mới`**, auto-focus ô nhập trên Desktop, và thanh soạn tin 1 dòng tự giãn với `paperclip` **`+ Đính kèm`**, `⚡ Câu mẫu` nổi, và `😊 Emoji`.
  4. *Song Ngữ VI/EN & Kiểm Thử Mở Rộng (`vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_messaging_platform.ts`, `e2e_wrangler_messages.mjs`)*:
     - Đồng bộ `vi.json` / `en.json` đạt **`3.205 / 3.205`** khóa lá đối xứng, đưa `ChatSettingsPopover.tsx` & `ConversationContextPanel.tsx` vào `IN_SCOPE_UI_FILES` (`43/43 PASSED`, `0` chuỗi cứng).
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.452` B): `homepage_exit=0`, `full_exit=2` tổng **`1.652` lỗi** (`0` lỗi mới, `TS6133 = 455`).
  - `npm run build` (`docs/build_success.log`, `21.336` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 570.58 KB`, `dist/_worker.js 7.12 MB`, `dist/ 69.54 MB`).
  - `npm test` (`docs/test_full_check.log`, `11.863` B, **11/11 suite PASS, `exit 0`**): gồm `test:messaging` (**`16/16 PASS`**) và `test:e2e-wrangler-messages` (**`14/14 PASS`** trong `docs/e2e_wrangler_messages.log`, `987` B).
  - `docs/rule10_scan.log` (`53` B): `TOTAL_VIOLATIONS=0`.

### 503. Tính Năng Nhắn Tin Web Động Phương Án A: D1 `chat_conversations` / `chat_messages` (Migration `0059`), 3 Cổng Khách (`/messages` + `QuickChatWidget`), Seller (`/seller#/messages`) & Admin (`#/messages`), Chặn/Báo Cáo, Scope `MESSAGES_MANAGE` (Rule 8) & Song Ngữ VI/EN (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai trọn vẹn hệ thống Nhắn tin web động theo **Phương án A** (D1 SQLite + Edge HTTP API + Smart Adaptive Polling + Cross-Tab `BroadcastChannel`) dựa trên kế hoạch chốt qua `/grill-me` và Mục bổ sung 6 (`ke_hoach_tinh_nang_nhan_tin_phuong_an_a_29_11.md`), giữ đúng 3 luồng giao dịch & hỗ trợ an toàn (`BUYER_SELLER`, `BUYER_ADMIN`, `SELLER_ADMIN`) — chưa mở `BUYER_BUYER`. Chốt 1 commit kèm log thô để người dùng kiểm tra trước khi deploy.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL D1 Migration `0059_platform_messaging_v1` & Lõi Nghiệp Vụ (`functions/services/d1_service.ts`, `functions/services/messaging_service.ts`, `functions/services/cache_service.ts`)*:
     - Tạo bảng `chat_conversations` (`participant_key` unique chống mở trùng phòng, `status`), `chat_messages` (`id AUTOINCREMENT`, `client_msg_id` idempotency) và 5 index.
     - `openOrCreateConversation` sinh UUID ở server (`crypto.randomUUID()`), chống tự chat gian hàng của mình, giới hạn tối đa **10 phòng mới / 60 phút / người gửi** (`HTTP 429` + `Retry-After: 3600`).
     - `sendChatMessage` lấy danh tính từ D1 xác thực, build thẻ `PRODUCT_CARD`/`ORDER_CARD` trực tiếp từ `seller_products`/`seller_orders`, chống spam **20 tin / 60 giây** (`429`), chèn đơn đọc `meta.last_row_id` và cập nhật `last_message_id` đơn điệu + cắt preview 120 ký tự, map chính xác 6 trường hợp `*_unread_count`.
     - Bổ sung `ensureMessagingSchemaReady(db)` (fast-path `SELECT 1` + single-flight `ensureSchemaUpgrades`), `blockConversation` / `reportConversation`, chế độ Admin `DISPUTE_AUDIT` chỉ đọc khi có `seller_disputes` / `seller_orders` `REPORTED`/`DISPUTED` / báo cáo `REPORTED`, và loại trừ `/api/messages/*`, `/api/seller/messages/*`, `/api/admin/messages/*` khỏi `shouldBumpCatalogEpoch`.
  2. *Edge Router, SSR & Rule 8 (`functions/api/messages/_router.ts`, `[[path]].ts`, `functions/_worker.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`)*:
     - Toàn bộ API chat trả `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`; tuyến Seller gọi `verifyStoreApiAccess(..., { requiredRole: 'ANY' })` và kiểm tra `storeAuth.role` (`OWNER` cả 2 kênh, `VIEW_ORDERS` chỉ `BUYER_SELLER`, `MANAGE_STOCK` bị `403`).
     - Bổ sung `/messages` & `/en/messages` vào `isDynamicShellPath` + `renderSeoHtml`; đăng ký scope `MESSAGES_MANAGE` vào `ALL_API_SCOPES` & `hasScope`.
  3. *Giao Diện Web Động & Cổng Seller/Admin (`useAdaptiveMessaging.ts`, `ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `QuickChatWidget.tsx`, `UniversalMallView.tsx`, `App.tsx`, `PublicStoreView.tsx`, `ProductDetailModal.tsx`, `MallSupportModal.tsx`, `MyReceivedCodesModal.tsx`, `SellerMessagesTab.tsx`, `SellerPortalApp.tsx`, `SellerPortalSidebar.tsx`, `SellerCenterView.tsx`, `sellerPortalTheme.ts`, `MessagesModule.tsx`, `AdminSidebar.tsx`, `AdminApp.tsx`, `crossTabSync.ts`)*:
     - Trang web động `/messages` & `/en/messages` + `QuickChatWidget` lazy-loaded dùng chung **1 nguồn poll `unread-summary` (`12s`)** tại `App.tsx` + `BroadcastChannel` `'CHAT_UPDATED'` (0 poll cho khách vãng lai, 0 poll khi ẩn tab), gắn nút **"Chat Ngay" / "Chat với Shop" / "Chat CSKH Sàn"** trên Gian hàng, Sản phẩm, Hỗ trợ và Đơn mua.
     - Lazy-load `SellerMessagesTab` (`/seller#/messages`) và `MessagesModule` (`#/messages` chuẩn Rule 9); nâng `ALL_SELLER_TABS` lên `12` tab (`test_seller_portal_standalone.ts`).
  4. *Song Ngữ VI/EN & Kiểm Thử Tự Động (`vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_messaging_platform.ts`, `e2e_wrangler_messages.mjs`, `package.json`)*:
     - Đồng bộ `vi.json` / `en.json` lên **`3.176 / 3.176`** khóa lá, đưa 5 file UI mới vào `IN_SCOPE_UI_FILES` (`41/41 PASSED`, `0` chuỗi cứng), thêm `test:messaging` & `test:e2e-wrangler-messages` nối vào `npm test`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run build` (`docs/build_success.log`, `21.109` B, `Injected Build ID: 1f628a9`) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 570.31 KB`, `dist/_worker.js 7.12 MB`, `dist/ 69.50 MB`).
  - `npm test` (`docs/test_full_check.log`, `11.670` B, **toàn bộ 11 suite PASS, `exit 0`**): gồm `test:messaging` (**`15/15 PASS`**) & `test:e2e-wrangler-messages` (**`12/12 PASS`** trên `docs/e2e_wrangler_messages.log`, `894` B, `18` dòng `PASS |`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.344` B): **`41/41 PASSED`**; `tsc` (`docs/tsc_full_check.log`, `254.233` B): `homepage_exit=0` (`HOMEPAGE_TSC_OK`), `full_tsc_exit=2` tổng **`1.652` lỗi** (**`0` lỗi mới** so với baseline `1f628a9`, `TS6133 = 455`).
  - `docs/rule10_scan.log` (`89` B): `TOTAL_VIOLATIONS=0`.

### 502. Sửa Nốt Đợt 5 Nhóm — Vòng 4 (`0b1dd88`, Docs-Only): Đưa Báo Cáo Tổng Kết Đã Đính Chính & Báo Cáo Vòng 3 Vào `docs/`, Đổi Tên Ảnh Brand Đúng Kích Thước `1024×576` (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện trọn vẹn 2 nhóm thuần tài liệu từ kiểm chứng Vòng 3 trên `0b1dd88` theo kế hoạch đã duyệt (`ke_hoach_sua_not_5_nhom_vong4_0b1dd88_29_11.md`), không chỉnh sửa mã nguồn hay test logic, xoay vòng `#482` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ đúng 20 mục hiện hành (`#483–#502`).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Đưa 2 báo cáo vào `docs/` (`docs/bao_cao_sua_5_nhom_toan_dien_28_11.md`, `docs/bao_cao_sua_not_5_nhom_vong3_29_11.md`)*:
     - Đưa bản báo cáo tổng kết đã đính chính đầy đủ 2 điểm ETag/Edge Cache (`functions/api/brand.ts:34` dùng `W/"brand-${buildTag}-${epoch}"` không dùng `caches.default`, `functions/api/sync-lite.ts:88-90` dùng `W/"sync-lite-${buildTag}-${currentEpoch}"` kèm khóa `?_epoch=<epoch>&_b=<buildTag>`) và phạm vi dọn local URI (chỉ 3 tệp trong repo `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`; 6 báo cáo artifact ngoài repo) vào `docs/bao_cao_sua_5_nhom_toan_dien_28_11.md` (`13.034` B pure LF).
     - Commit báo cáo chi tiết Vòng 3 nguyên vẹn vào `docs/bao_cao_sua_not_5_nhom_vong3_29_11.md` (`9.858` B pure LF).
  2. *Nhóm 2 — Đổi tên ảnh Brand đúng kích thước thật `1024×576` (`docs/browser_evidence/bf678b3-admin-brand-identity-1024x576.png`, `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`)*:
     - Dùng `git mv` đổi tên tệp ảnh (`237.908` B, kích thước PNG thật `1024×576`) từ `bf678b3-admin-brand-identity-1366x768.png` sang `bf678b3-admin-brand-identity-1024x576.png`, đồng thời sửa tham chiếu tại dòng `94` của `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` (`0` chuỗi `1366x768` còn sót cho ảnh này).
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`354/354 PASS`**; `npm run check:i18n` (`docs/i18n_full_check.log`, `2.136` B): **`36/36 PASSED`**; `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **Pre `5/5` + Post `4/4 PASS`**.

