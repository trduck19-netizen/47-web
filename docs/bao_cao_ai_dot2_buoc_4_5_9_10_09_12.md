# Báo Cáo Triển Khai Đợt 2 Chuẩn Hóa Hệ Thống AI Sản Xuất (Các Bước 4, 5, 9, 10) — Universal Mall (`802e12b`, 09/12/2026)

> **Chuỗi commit code/test/schema**: `7ce6e39` → `b0ffc18` → `d955d09` → `e9d1e0e` → **`802e12b`** (`HEAD` phát hành đã triển khai live trên cả `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`, hoàn thiện **10/10 tiêu chí AI Production** trên Universal Mall).
> **Bằng chứng đếm máy & kiểm chứng**: [`docs/release_metrics_802e12b.json`](release_metrics_802e12b.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_802e12b.md`](cold_review_802e12b.md) · [`docs/deploy_all_802e12b.log`](deploy_all_802e12b.log) · [`docs/ai_kb_sync_802e12b.log`](ai_kb_sync_802e12b.log) · [`docs/verify_pages_release_802e12b.log`](verify_pages_release_802e12b.log) · [`docs/live_security_probes_802e12b.log`](live_security_probes_802e12b.log) · [`docs/ai_knowledge_live_probe_802e12b.log`](ai_knowledge_live_probe_802e12b.log) · [`docs/browser_qa_802e12b.log`](browser_qa_802e12b.log).

---

## 1. Mục Tiêu, Nguyên Nhân Gốc Rễ & Phạm Vi Không Chạm (Non-Goals)

Sau Đợt 1 (`f8f9844`, hoàn thiện Bước 2, 3, 7, 8 — đạt 6/10 tiêu chí), hệ thống AI Universal Mall còn 4 khoảng trống cuối để hoàn thiện **10/10 tiêu chí AI Production**:
1. **Bước 4 — RAG Kho Chính Sách & FAQ (D1 `ai_knowledge_chunks`)**: AI CSKH trước đó chỉ có vài dòng quy tắc cứng trong system prompt, chưa tra cứu được 97 mục chính sách/điều khoản/FAQ chính thức kèm đường dẫn trích dẫn chính xác, đồng thời không được phép import trực tiếp tệp dữ liệu pháp lý nặng vào `_worker.js` (tránh vi phạm Lean Step 6).
2. **Bước 5 & Bước 6 — Function Calling Có Kiểm Quyền (Zero IDOR)**: AI CSKH chỉ đọc 5 đơn gần nhất tĩnh, không thể tra đơn cũ hơn, không kiểm tra được tồn kho `AUTO_VAULT` thực tế, không xem lịch sử Ví Core / công nợ gian hàng, và chưa có công cụ tạo phiếu chuyển Admin thẩm định thủ công (human-in-the-loop).
3. **Bước 9 — Context Caching (Tiết Kiệm Token & An Toàn Billing)**: Cần tối ưu tiền tố tĩnh bất biến cho **Implicit Caching miễn phí (`$0`)** bật mặc định, đồng thời bổ sung công tắc **Explicit `cachedContents` tắt mặc định (`explicit_context_cache_enabled = false`)** để tránh phát sinh phí lưu trữ Paid Tier ngoài ý muốn.
4. **Bước 10 — Định Tuyến Đa Model Theo Độ Khó & Nâng Cấp Gemini 3.x**: Model `gemini-2.5-flash` đã chính thức ngừng hỗ trợ (01/12/2026); cần nâng cấp lên 2 tầng **`gemini-3.5-flash-lite`** (`LITE`, `thinkingLevel: minimal/low`, bỏ `temperature`) + **`gemini-3.6-flash`** (`STRONG`, `thinkingLevel: low/medium`, nâng cấp tự động 1 lần `LITE → STRONG` khi độ tin cậy thấp) + **`gemini-2.5-flash-lite`** (`FALLBACK`).

**Phạm vi giữ nguyên tuyệt đối (Non-Goals)**:
- `0` công cụ AI ghi dữ liệu tài chính (không tự hoàn tiền, không cộng/trừ ví, không mở khóa shop).
- `0` gói npm bên thứ ba mới, `0` bảng ảo FTS5 làm phình `schema/d1_prod_schema.sql`, `0` chỉnh sửa `apps/scamer/**`.
- Giữ nguyên `explicit_context_cache_enabled: false` (TẮT mặc định), giữ nguyên `key_system_master`, Cloudflare Secrets, `7/7` cờ Digital OFF, P2P Pilot OFF và toàn bộ bản ghi lịch sử tiền-`0082`/`0083` trong `ai_automation_logs`.

---

## 2. Chi Tiết Thay Đổi Đã Triển Khai

### 2.1. Migration D1 `0083` & Bản Chụp Schema SSOT (`151` bảng)
- [`functions/migrations/0083_ai_rag_tools_cache_routing_v2.sql`](../functions/migrations/0083_ai_rag_tools_cache_routing_v2.sql), [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs):
  - Tạo bảng thường `ai_knowledge_chunks` (`17` cột) + chỉ mục `idx_ai_kb_active_doc`.
  - Bổ sung 4 cột quan sát cho `ai_automation_logs` (`routing_tier`, `tools_used`, `rag_sources`, `cache_mode`) + chỉ mục `idx_ai_logs_routing_tier` (khởi tạo strictly sau `ALTER TABLE`), ghi bản ghi `0083_ai_rag_tools_cache_routing_v2` vào `schema_migrations(id)` (`83/83`).
  - Xuất lại [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) từ live D1 `47webdanganh`: `151` bảng, `255` chỉ mục (`117,132` bytes).

### 2.2. Bước 4 — RAG D1, Đồng Bộ Ngoại Tuyến `97` Đoạn & Endpoint `/api/admin/ai/knowledge`
- [`functions/services/ai_knowledge_service.ts`](../functions/services/ai_knowledge_service.ts): Chuẩn hóa tiếng Việt (`NFKD`, `đ → d`), đồng nghĩa song ngữ VI/EN, chấm điểm lai BM25 + `titleTokenSet` đối xứng (`allowSubstring` chỉ cho từ `>= 4` ký tự), cache theo isolate vô hiệu hóa qua `wcg_ai_kb_epoch_v1`, bộ dự phòng gọn `< 6 KB`, phòng thủ đầu độc KB (quét cả 6 trường gồm `section_code`/`keywords_ascii`, chặn mọi mức `injCheck.detected`), khóa đường dẫn nội bộ tương đối (`/chinh-sach-...`) và tách quyền sở hữu `is_custom` (`POST` `409` nếu trùng, `PUT` `404` nếu thiếu và giữ nguyên `is_custom`).
- [`functions/api/admin/ai/knowledge.ts`](../functions/api/admin/ai/knowledge.ts) & [`functions/_worker.ts`](../functions/_worker.ts): Mở tuyến `/api/admin/ai/knowledge` (`OPTIONS/GET/POST/PUT/DELETE`, bảo vệ bởi `AI_AUTOMATION_MANAGE`) hỗ trợ `?test_query=` xem trước truy xuất RAG trực tiếp.
- [`scripts/sync-ai-knowledge-to-d1.mjs`](../scripts/sync-ai-knowledge-to-d1.mjs): Trích xuất ngoại tuyến `97` đoạn chính sách & FAQ song ngữ từ 5 tệp nguồn `src/data/*` (giữ `0` import tĩnh trong `_worker.js`), chuẩn hóa chuỗi tránh dương tính giả Step 8 (`0/97` cảnh báo PII/Secret), chia batch 25 dòng (`5` batch, `300,302` bytes) và bảo toàn bản chỉnh sửa Admin (`WHERE is_custom = 0 AND updated_by = 'sync-script'`).

### 2.3. Bước 5 & 6 — 5 Công Cụ Function Calling Kiểm Quyền Máy Chủ
- [`functions/services/ai_tools_service.ts`](../functions/services/ai_tools_service.ts): Khai báo & thực thi 5 công cụ bị khóa danh tính từ `AiToolExecutionContext` (không bao giờ nhận `member_id`/`seller_id` từ LLM):
  1. `lookup_my_order` (hỗ trợ cả `seller_orders` & `orders`, đọc `delivered_codes NOT IN ('', '[]')`, tra `shipping_orders` theo cả `id` & `order_code`, che tuyệt đối `delivered_code`/`replacement_code`/SĐT/địa chỉ, lọc injection trên tên sản phẩm/mã vận đơn/hãng vận chuyển, chống IDOR trả đồng nhất `{ found: false }`).
  2. `check_product_availability` (đếm thật `seller_codes` `IN_STOCK` cho `AUTO_VAULT`, lọc `s.deleted_at IS NULL AND COALESCE(s.fraud_banned, 0) = 0`, chặn wildcard trần `"%%%"`, lọc injection).
  3. `lookup_my_wallet_transactions` (loại `DUPLICATE_GHOST` cho `BUYER_ADMIN`, trả tóm tắt số dư & công nợ SePay/MoMo cho `SELLER_ADMIN`).
  4. `search_platform_policies` (gọi RAG D1 trả nguồn trích dẫn chính thức).
  5. `create_admin_escalation_request` (chỉ tạo phiếu chờ duyệt `PENDING_ADMIN_REVIEW` vào `security_logs` có khử trùng 10 phút, ép `forceEscalate = true`, báo lỗi thật nếu D1 ghi thất bại, và bị khóa hoàn toàn ở chế độ Admin Copilot Draft `allowEscalationTicketTool: false` kèm kiểm duyệt `declaredToolNames` phía máy chủ).

### 2.4. Bước 9 & Bước 10 — Context Caching 2 Chế Độ, Multi-Model Router & Giao Diện 3 Tab
- [`functions/services/ai_cache_service.ts`](../functions/services/ai_cache_service.ts): Chế độ A Implicit Prefix Caching (`$0`, luôn bật), Chế độ B Explicit `cachedContents` (tắt mặc định, cổng tối thiểu `4,096` token trên Gemini 3.x / `2,048` trên 2.5, tự phục hồi khi `404/400` hết hạn, negative backoff 10 phút chống lặp 400).
- [`functions/services/ai_router_service.ts`](../functions/services/ai_router_service.ts) & [`functions/services/gemini_ai_service.ts`](../functions/services/gemini_ai_service.ts): Định tuyến `LITE` (`gemini-3.5-flash-lite`) vs `STRONG` (`gemini-3.6-flash`) vs `FALLBACK` (`gemini-2.5-flash-lite`), bỏ qua pin `gemini-2.5-flash` cũ, chuẩn tham số Gemini 3.x (`thinkingLevel`, bỏ `temperature`, kẹp `minimal → low` cho `3.8/4.x`), bảo toàn nguyên vẹn `thoughtSignature` & cân bằng 1:1 `functionCall`/`functionResponse`, nâng cấp tự động 1 lần `LITE → STRONG` bảo toàn `executedToolTranscript` (bỏ qua khi `toolForceEscalate` hoặc `blockReason`), và mở rộng đồng bộ [`sponsored_slots_service.ts`](../functions/services/sponsored_slots_service.ts), [`ai/config.ts`](../functions/api/admin/ai/config.ts), [`ai-draft.ts`](../functions/api/admin/messages/[id]/ai-draft.ts), [`ai-suggest.ts`](../functions/api/admin/homepage-sections/ai-suggest.ts), [`ai-generate-image.ts`](../functions/api/admin/homepage-sections/ai-generate-image.ts).
- [`src/admin/components/AiTraceLogsModal.tsx`](../src/admin/components/AiTraceLogsModal.tsx), [`src/locales/{vi,en,zh,lo,th,ru}.json`](../src/locales/vi.json) & [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs): Nâng cấp hộp thoại 3 tab (`Nhật ký Trace & Token`, `Kho Tri Thức RAG` kèm tìm kiếm/thử RAG/Thêm/Sửa/Bật lại/Xóa có xác nhận nội tuyến, `Định Tuyến & Cache` hiển thị công khai `$0` & `$1.00 / 1M token / giờ`), 5 thẻ KPI, `table-fixed w-full`, Light/Dark tường minh, reset đủ 5 cờ loading khi chuyển tab/đóng modal, đồng bộ `5,434/5,434` khóa trên cả 6 ngôn ngữ và đưa vào chốt chặn i18n (`78/78` file).
- [`scripts/tests/test_ai_production_wave2_rag_tools_routing.ts`](../scripts/tests/test_ai_production_wave2_rag_tools_routing.ts) (**Suite `#64`**, `62/62 PASS`) & [`scripts/tests/test_ai_production_guardrails_wave1.ts`](../scripts/tests/test_ai_production_guardrails_wave1.ts) (**Suite `#63`**, `57/57 PASS`).

---

## 3. Rà Soát Đối Kháng Cold-Context (5 Vòng → `SIGN_OFF: PASS`)

Toàn bộ lịch sử kiểm toán ngữ cảnh lạnh được lưu tại [`docs/cold_review_802e12b.md`](cold_review_802e12b.md):
- **Tổng phát hiện qua 3 vòng `FAIL` (`R1 → R3`, đếm máy)**: **18 điểm P0–P2 (`0 P0 / 8 P1 / 10 P2`) + 9 điểm LOW = 27 tổng** — **27/27 đã vá sạch** qua các commit `b0ffc18`, `d955d09`, `e9d1e0e`.
- **Vòng 4 (`e9d1e0e`) & Vòng 5 (`802e12b`)**: Đạt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** (đóng nốt 2 góp ý assertion test Vòng 4 tại `802e12b`, giữ 1 góp ý mô tả test không chặn `LOW-R5-1`).

---

## 4. Kết Quả Kiểm Chứng 10 Cổng Clean-Worktree, Triển Khai & Hậu Kiểm Live (`802e12b`)

Số liệu trích xuất nguyên văn từ [`docs/release_metrics_802e12b.json`](release_metrics_802e12b.json) và các tệp log UTF-8 đã commit:

| Hạng Mục | Kết Quả Thực Tế (`802e12b`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1=0`; **`tscPass2=1,564 <= 1,565`** (`delta=-37` vs `1,601`, `diffBaseSha="80969b7"`, `27` file TS thay đổi, `perFileDiffZeroPassed=true`, `0` regressions) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 Secrets / i18n / 6-Lang** | `check:rule10=0`; `check:i18n=0` (`78/78` file UI); `check:locale-parity=0` (`5,434/5,434 × 6`: `vi, en, zh, lo, th, ru`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-C-JPaV_R.js = 162,039 B (158.24 KiB)`, **`AdminApp-DhmC2uyP.js = 257,250 B (251.22 KiB < 600 KiB`, dư `348.78 KiB`)**, **`_worker.js = 8,049,256 B (7.68 MiB <= 10 MiB)`**, `dist = 2,588 files / 77,377,015 B (73.79 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_802e12b.json`](release_metrics_802e12b.json) |
| **Full Regression Suites** | **`64/64` bộ PASS** (`306` `✅` + `22` `✓` = `328` pass markers, `0` failed; gồm **Suite `#64` `62/62 PASS`** & **Suite `#63` `57/57 PASS`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **D1 `0083` + Dual Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (**`83/83`**, `has_0083=true`, `ai_kb_tbl=true`, `ai_kb_idx=true`, `ai_0083_cols=true`, `ai_routing_idx=true`), Shop `9d8a76ec`, Admin `03c861a7`, `DEPLOY_ALL_EXIT=0` | [`deploy_all_802e12b.log`](deploy_all_802e12b.log) |
| **Đồng Bộ 97 Đoạn RAG Live** | `totalChunks=97`, `batches=5`, `sqlBytes=300302`, `num_tables=151`, **`AI_KB_SYNC_EXIT=0`** | [`ai_kb_sync_802e12b.log`](ai_kb_sync_802e12b.log) |
| **Live Pages & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=802e12b`, `shop_d1_ms: 8–17 ms`, `admin_d1_ms: 8–24 ms`); Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`); `/api/admin/ai/knowledge` unauth trả **`HTTP 401`** trên cả 2 miền | [`verify_pages_release_802e12b.log`](verify_pages_release_802e12b.log), [`live_security_probes_802e12b.log`](live_security_probes_802e12b.log), [`ai_knowledge_live_probe_802e12b.log`](ai_knowledge_live_probe_802e12b.log) |
| **Browser QA (`1366×768`)** | **`BROWSER_QA_EXIT=0`**: `/` (`vi`), `/en/` (`en`), `/admin#/messages` mở `<AiTraceLogsModal>` — Tab 1 (`5` KPI, `table-fixed`), Tab 2 (`GET /api/admin/ai/knowledge` **`200 OK`**, **`97/97 đang bật`**, `?test_query=48h` trả `4` kết quả, top score `15.85` kèm URL trích dẫn chính thức), Tab 3 (`GET /api/admin/ai/config` **`200 OK`**, `explicit_context_cache_enabled=false`, hiển thị nguyên vẹn `$0`/`$1.00`), `overflowPx=0`, `0` ảnh vỡ, `0` lỗi console | [`browser_qa_802e12b.log`](browser_qa_802e12b.log), [`admin_ai_rag_tab2_802e12b_1366x768.webp`](visual_evidence/ai_dot2_09_12/admin_ai_rag_tab2_802e12b_1366x768.webp), [`admin_ai_config_tab3_1366x768.webp`](visual_evidence/ai_dot2_09_12/admin_ai_config_tab3_1366x768.webp) |

---

## 5. Lệnh Khôi Phục An Toàn (`Rollback`)

- **Tắt nhanh runtime (0s, không cần redeploy)**: Mở Admin → `<AiTraceLogsModal>` → Tab **Định Tuyến & Cache**, tắt từng công tắc `rag_enabled`, `tool_calling_enabled`, `smart_routing_enabled` (riêng `explicit_context_cache_enabled` đã TẮT mặc định).
- **Hoàn tác mã nguồn an toàn (Zero Destructive Git)**:
  ```bash
  git revert --no-commit 802e12b e9d1e0e d955d09 b0ffc18 7ce6e39
  git commit -m "revert(ai): rollback Wave 2 AI Production (Steps 4,5,9,10) to Wave 1 f8f9844"
  ```
  *(Migration `0083` chỉ mang tính bổ sung additive — hoàn toàn tương thích ngược với mã Đợt 1 `f8f9844`, không cần `DROP TABLE`.)*
