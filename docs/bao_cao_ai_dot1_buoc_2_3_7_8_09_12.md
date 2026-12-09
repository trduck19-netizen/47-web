# Báo Cáo Triển Khai Đợt 1 Chuẩn Hóa Hệ Thống AI Sản Xuất (Bước 2, 3, 7, 8) — 09/12/2026

> **SHA Mã Nguồn Đã Triển Khai:** `f8f9844` (`f8f9844de81bc5817a64fce207a2a8d3b48bc6ad`, chuỗi 6 commit nguyên tử `4cd525a → f5dd2d7 → 23c1ac2 → 65b72ed → 2fa03c6 → f8f9844`)  
> **Miền Sản Xuất Live:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (`5994ac8f`, `123` files uploaded) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (`442707f1`, `123` files uploaded)  
> **Phạm Vi Bảo Toàn:** Thêm 1 migration D1 không phá vỡ `0082_ai_observability_and_guardrails_v1` (`schema_migrations = 82/82`, giữ nguyên toàn bộ `7` bản ghi lịch sử tiền-`0082` trong `ai_automation_logs`), `0` gói npm mới, `0` chỉnh sửa `apps/scamer/**` hay bảng Scamer, giữ nguyên `key_system_master`, Cloudflare Secrets (`GEMINI_API_KEY`, `LANGFUSE_*` tùy chọn), `7/7` cờ Digital OFF & P2P Pilot OFF. Ngoài phạm vi Đợt 1: RAG/Vectorize (Bước 4), MCP/Function Calling (Bước 5), Prompt Caching tường minh `cachedContent` (Bước 9), và định tuyến đa model (Bước 10).  
> **Phản Biện Độc Lập Ngữ Cảnh Lạnh:** 4 vòng tại [`docs/cold_review_f8f9844.md`](cold_review_f8f9844.md) — đóng sạch toàn bộ 23 điểm P0–P2 (`1 P0 / 13 P1 / 9 P2`) và 11 điểm LOW (tổng 34 điểm) → **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 1. Nguyên Nhân Gốc Rễ (`Root Cause`)

1. **Bước 2 — Chỉ dẫn hệ thống chưa tách rời & phân mảnh phiên bản model:**
   - Các điểm gọi Gemini (`gemini_ai_service.ts`, `ai-suggest.ts`, `ai-generate-image.ts`, `sponsored_slots_service.ts`) nhồi chung chỉ dẫn hệ thống với dữ liệu người dùng trong 1 khối văn bản (dễ bị ghi đè vai trò), thiếu quy tắc từ chối lịch sự `OUT_OF_SCOPE`, và 2 endpoint Homepage AI vẫn giữ cứng model cũ `gemini-1.5-flash`.
   - Khi kiểm tra trên `schema/d1_prod_schema.sql` thật của D1 `47webdanganh`, phát hiện lỗi live tồn đọng: `gemini_ai_service.ts` truy vấn `chat_messages WHERE is_hidden = 0` nhưng cột `is_hidden` không tồn tại trên D1 live (tin đã ẩn lưu `{"moderated":true}` trong `metadata_json`), khiến `.catch(() => ({ results: [] }))` âm thầm trả `conversation_history: []` cho AI CSKH.
2. **Bước 3 — Thiếu quan sát token, dấu vết (`trace_id`) & bản chụp đầu vào/đầu ra:**
   - Bảng `ai_automation_logs` chưa lưu `trace_id`, `prompt_tokens`, `output_tokens`, `cached_tokens`, `total_tokens`, `input_snapshot`, `output_snapshot`, `guardrail_flags`, `http_status`; Admin chưa có giao diện xem token/trace chi tiết và chưa có cầu nối tùy chọn sang Langfuse.
3. **Bước 7 — Dữ liệu bên ngoài chưa qua lớp phòng thủ Prompt Injection:**
   - Nội dung khách hàng/người bán/nhà quảng cáo (tin nhắn, tiêu đề hội thoại, tên shop, mô tả sản phẩm, tin tài trợ, prompt trang chủ) đi thẳng vào prompt LLM không được chuẩn hóa NFKC/lọc ký tự ẩn, không bọc thẻ `<untrusted_data>` cô lập và không có cơ chế ngắn mạch hoặc khóa cứng `AUTO_APPROVE` khi phát hiện tấn công tiêm lệnh.
4. **Bước 8 — Thiếu khuôn JSON cứng (`responseSchema`) & chốt soát câu trả lời trước khi tới tay khách:**
   - Phản hồi Gemini chỉ dựa trên mô tả text tự do thay vì `generationConfig.responseSchema` + `thinkingConfig: { thinkingBudget: 0 }` + bộ kiểm định runtime; chưa có lớp hậu kiểm tất định chặn rò bí mật/system prompt, link giả mạo ngoài sàn, SĐT/email/STK ngân hàng/số thẻ, lời hứa hoàn tiền/mã giảm giá trái phép và mã đơn ảo (`ORD-`/`CGM-`/`UTL-`).

---

## 2. File Đã Sửa Đổi & Tạo Mới (`29` Tệp Code/Test Trong `3292e2d..f8f9844` + Bản Chụp Schema & Tài Liệu Phát Hành)

- **Tệp tạo mới (`4` tệp lõi):**
  - `functions/migrations/0082_ai_observability_and_guardrails_v1.sql` — 9 cột quan sát + chỉ mục `idx_ai_logs_trace_id` + ghi nhận `schema_migrations`.
  - `functions/services/ai_guardrails_service.ts` — Bộ chuẩn hóa NFKC/zero-width/soft-hyphen/tag, phát hiện Prompt Injection 5 nhóm VI+EN, `wrapUntrustedData`, `SUPPORT_CSKH`/`PRODUCT_MOD`/`HOMEPAGE_SUGGEST`/`SPONSORED_AD` `responseSchema`, validator runtime, `inspectAndGuardSupportReply` (URL-trước-PII, chống dương tính giả tiếng Việt), `inspectHomepageOutputText`, `redactSensitiveTraceText`, và cầu nối Langfuse HTTPS/SSRF-safe `sendLangfuseTraceIfConfigured`.
  - `src/admin/components/AiTraceLogsModal.tsx` — Hộp thoại Top Layer `<AccessibleModalShell>`, `table-fixed w-full` (`0px` tràn ngang `1366×768`), lớp sáng/tối tường minh, KPI theo module, `AbortController` + bộ đếm tuần tự chống race, và khung soi trace tiền/hậu `0082`.
  - `scripts/tests/test_ai_production_guardrails_wave1.ts` — **Suite `#63`** (`57/57` assertions trên `node:sqlite` + `schema/d1_prod_schema.sql` thật).
- **Backend AI, D1 & Endpoints (`16` tệp):**
  - `functions/services/gemini_ai_service.ts`, `functions/services/d1_service.ts`, `functions/services/sponsored_slots_service.ts`, `scripts/verify-and-apply-d1-migrations.mjs`.
  - `functions/api/admin/ai/{logs,config}.ts`, `functions/api/admin/messages/[id]/ai-draft.ts`, `functions/api/admin/seller-products/{[id]/ai-review,ai-scan-pending}.ts`, `functions/api/admin/homepage-sections/{ai-suggest,ai-generate-image}.ts`, `functions/api/messages/_router.ts`, `functions/api/seller/products/{index,[id]}.ts`.
- **Frontend Admin, 6 Ngôn Ngữ & Suite Hồi Quy (`9` tệp):**
  - `src/admin/modules/{MessagesModule,SellerModerationModule}.tsx`, `src/locales/{vi,en,zh,lo,th,ru}.json` (`+27` khóa đối xứng `aiAutomation.*`: `5,361 → 5,388`), `package.json`, `scripts/tests/{test_storefront_6_languages,test_post_55979bb_full_closure}.ts`.
- **Cập nhật sau triển khai D1 (`0` thay đổi mã nguồn runtime đã deploy):**
  - `schema/d1_prod_schema.sql` (re-export từ live D1 `47webdanganh` hậu `0082`: `150` bảng, `253` chỉ mục), tương thích hóa nâng cấp tiền/hậu `0082` trong `scripts/tests/test_ai_production_guardrails_wave1.ts` (`57/57 PASS`, `0` lỗi TS).

---

## 3. Kiểm Thử Đã Chạy (`Tests Executed`)

1. **Phản biện độc lập ngữ cảnh lạnh (`4` vòng):** `4cd525a` → `f5dd2d7` → `23c1ac2` → `65b72ed` (`SIGN_OFF: PASS`) tại [`docs/cold_review_f8f9844.md`](cold_review_f8f9844.md), đếm tổng bằng máy qua `node scripts/check-release-report-integrity.mjs --summary docs/cold_review_f8f9844.md`.
2. **10-Gate Clean-Worktree Verification trên `f8f9844` (`Build-Once`):**
   `node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch> --export-dist dist --manifest-out <scratch>/manifest_f8f9844.json` → [`docs/release_verification_summary.json`](release_verification_summary.json).
3. **Triển khai Đồng Thời 2 Trang Pages & Nâng Cấp D1 `0082`:**
   `cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest_f8f9844.json --log-file docs/deploy_all_f8f9844.log"` + `node scripts/extract-release-metrics.mjs f8f9844 --write --require-exact` → [`docs/deploy_all_f8f9844.log`](deploy_all_f8f9844.log), [`docs/release_metrics_f8f9844.json`](release_metrics_f8f9844.json).
4. **Kiểm Chứng Live HTTP, Bảo Mật & Trình Duyệt Thực (`1366×768`, chỉ đọc):**
   - `node scripts/verify-pages-release.mjs f8f9844 --log-file docs/verify_pages_release_f8f9844.log` → [`docs/verify_pages_release_f8f9844.log`](verify_pages_release_f8f9844.log).
   - `node scripts/run-live-security-probes.mjs f8f9844` → [`docs/live_security_probes_f8f9844.log`](live_security_probes_f8f9844.log).
   - Kiểm thử trực quan trình duyệt chỉ đọc (đối chiếu `BROWSER_HOST_FACTS`) trên `/`, `/en/`, `/admin#/dashboard` và `/admin#/marketplace` (`AiTraceLogsModal` + soi chi tiết bản ghi tiền-`0082`) → [`docs/browser_qa_f8f9844.log`](browser_qa_f8f9844.log) & [`docs/visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp`](visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp).
   - Re-export `schema/d1_prod_schema.sql` (`npm run schema:export-d1`) và chạy lại Suite `#63` (`57/57 PASS`, `0` lỗi TS) + `check:utf8-logs` + `check:report-integrity` + `check:guardrails` + `check:rule10`.

---

## 4. Kết Quả Thực Tế Đo Được (`Verified Proof`)

> Mọi số liệu dưới đây được trích nguyên văn từ [`docs/release_metrics_f8f9844.json`](release_metrics_f8f9844.json) và các tệp log UTF-8 đã commit trong `docs/`.

### A. 10 Cổng Kiểm Chứng Clean-Worktree (`DIRTY_FILES=0`, `10/10` PASS, `0` skipped)
- **Pass 1 (`tsc_check_success.log`):** `PASS1_EXIT=0` (`0` lỗi).
- **Pass 2 (`tsc_full_check.log`):** **`1,564`** lỗi (`<= 1,565`, `delta = -37` so với mốc cứng `1,601`, `diffBaseSha = "80969b7"`, `checkedChangedTsFiles = 20`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`, `ai-generate-image.ts` giảm `1 → 0`, `canRatchetDown = true`).
- **Rule 10 (`rule10_secrets_check.log`):** `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0`.
- **i18n (`i18n_check.log`):** `I18N_EXIT=0` (`77/77` tệp, `5,388/5,388` khóa, `0` chuỗi tiếng Việt ghi cứng).
- **Locale Parity (`locale_parity_check.log`):** `LOCALE_PARITY_EXIT=0` (`5,388/5,388` khóa lá trên cả `6/6` ngôn ngữ `vi, en, zh, lo, th, ru`).
- **Lean Guard & Bảng Byte 8 Chunk (`lean_check.log`, `leanMatchesDeployExact = true`):**

| Chunk | Tên Tệp Đã Build | Kích Thước (Bytes) | Kích Thước (KiB) | SHA-256 (16 ký tự đầu) |
| :--- | :--- | ---: | ---: | :--- |
| `index` | `index-6jyRegTo.js` | `162,039` | `158.24` | `a7fd286575990352` |
| `AdminApp` | `AdminApp-DVuwvUBw.js` | `257,250` | `251.22` | `e2e9a4a72a421461` *(dư `348.78 KiB` / `357,150 B` < 600 KiB)* |
| `locale-vi` | `locale-vi-52xQE0Ax.js` | `307,801` | `300.59` | `6dd6ff4a5d0f7102` |
| `locale-en` | `locale-en-CJxTchBO.js` | `257,417` | `251.38` | `1e96fab38dfc8a05` |
| `zh` | `zh-CNQGv-W_.js` | `254,145` | `248.19` | `07baafa8fe92294a` |
| `lo` | `lo-C6SI3mba.js` | `519,141` | `506.97` | `479825fefca7bd9a` |
| `th` | `th-CDv1Pmfg.js` | `543,968` | `531.22` | `a31b8727f3ec1e3f` |
| `ru` | `ru-DrDDNPYr.js` | `452,416` | `441.81` | `ccd0c2ba6eaed6f3` |
| `_worker.js` | `dist/_worker.js` | `7,950,409` | `7.58 MiB` | `903e8172ecb68c59` *(<= 10 MiB)* |
| `dist/` | `2,588` files | `77,231,216` | `73.65 MiB` | Manifest `91f134da08a87f68` *(<= 85 MiB)* |

- **Toàn bộ Bộ Kiểm Thử (`test_suite_full.log`):** **`63/63`** suites PASS (`306` `✅` + `22` `✓` = `328` pass markers, `0` failed; bổ sung Suite `#63` đạt `57/57` sau khi đồng bộ snapshot schema hậu `0082`).
- **Cart Risk Browser (`cart_risk_browser.log`):** PASS.
- **Report Integrity (`report_integrity_check.log`):** PASS (`exitCode = 0`).
- **UTF-8 Log Guard (`utf8_log_guard.log`):** PASS (`11/11` scratch, `122/122` docs khi deploy).

### B. Triển Khai D1 `82/82`, Dual-Pages Live, Live Security Probes & Trình Duyệt Thực
- **Deploy (`docs/deploy_all_f8f9844.log`):** `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,588/2,588` tệp, `digest=91f134da08a87f68...`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=82`, `has_0082=true`, `ai_0082_cols=true`, `ai_trace_idx=true`), Shop `5994ac8f` (`123` files), Admin `442707f1` (`123` files), `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Health & Headers (`docs/verify_pages_release_f8f9844.log`):** `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=f8f9844` trên cả 2 miền, `shop_d1_ms: 7–11 ms` (`[9,8,8,7,11]`), `admin_d1_ms: 7–11 ms` (`[7,8,9,11,10]`), `/api/health` & Queue worker `200 OK`.
- **Live HTTP Security Probes (`docs/live_security_probes_f8f9844.log`):** live probes PASS `8/8` (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=f8f9844`, `ADMIN_X_BUILD_ID=f8f9844`, `LIVE_SECURITY_PROBES_EXIT=0`).
- **Trình Duyệt Thực `1366×768` (`docs/browser_qa_f8f9844.log`, xác nhận qua `BROWSER_HOST_FACTS`):**
  - `/` (`200`, `lang="vi"`), `/en/` (`200`, `lang="en"`), `/admin#/dashboard` (`200`) đều đạt `overflowPx <= 0`, `0` ảnh vỡ, `0` lỗi console.
  - `/admin#/marketplace` → Tab `"Sản Phẩm (2)"` → nút `"Soi Trace & Token"` mở `<AiTraceLogsModal>`: `GET /api/admin/ai/logs?module=PRODUCT_MOD&limit=50` trả `200 OK` (`6` bản ghi `PRODUCT_MOD` lịch sử tiền-`0082`, KPI `6` lượt gọi / `0` token / `2 ms` / `0` chặn); bấm `"Soi"` trên `ailog_1796407918883_oaoab` gọi `GET /api/admin/ai/logs?id=ailog_1796407918883_oaoab` trả `200 OK`, hiển thị sạch không crash (`modal 1022.4px`, `table 973.6px` trong khung `1366px`, `0px` tràn ngang, `0` ảnh vỡ, `0` lỗi console). Ảnh bằng chứng WebP (`45,178 B` / `44.12 KiB`): [`docs/visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp`](visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp).
- **Ghi chú giới hạn môi trường live:** Luồng gọi thật Gemini/Langfuse đầu-cuối phụ thuộc biến bí mật Cloudflare (`GEMINI_API_KEY`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` — chưa kích hoạt tự động do giữ nguyên Cloudflare Secrets theo phạm vi); toàn bộ contract REST Gemini (`system_instruction`, `responseSchema`, `thinkingBudget: 0`, `usageMetadata`), guardrails đầu vào/đầu ra và Langfuse REST bridge đã được kiểm chứng đầy đủ bằng mock HTTP & `node:sqlite` trên bản chụp schema D1 thật trong Suite `#63` (`57/57 PASS`).

---

## 5. Commit ID

- **Production Deployed SHA:** `f8f9844` (`f8f9844de81bc5817a64fce207a2a8d3b48bc6ad`)
  - `4cd525a` — `feat(ai): harden Gemini stack Wave 1 (Steps 2,3,7,8: system_instruction, D1/Langfuse trace, injection & output guardrails, 0082)`
  - `f5dd2d7` — `fix(ai): close all Round 1 audit findings (0082 index order, UI races, secret/URL/injection guardrails, Langfuse SSRF/drain, thinkingBudget, Suite #63)`
  - `23c1ac2` — `fix(ai): close all Round 2 audit findings (VI false-positive guardrails, URL-before-PII order, IPv6 SSRF, draft abort)`
  - `65b72ed` — `fix(ai): close Round 3 edge cases (capitalized promo code, non-ASCII VNĐ boundary, HYBRID allowlist ad log)`
  - `2fa03c6` — `test(i18n): update Suite #61 6-locale parity floor to >= 5,388 leaf keys matching vi`
  - `f8f9844` — `test(release): align Suite #62 baselineSha check with ratcheted tsc-baseline.json`

---

## 6. Lệnh Khôi Phục (`Rollback`)

Migration `0082` chỉ bổ sung `9` cột nullable/default và `1` chỉ mục đọc nên tương thích ngược 100% với bản trước (`80969b7`) mà không cần hạ schema D1:

```bash
git revert --no-commit 4cd525a..f8f9844
git commit -m "revert(ai): rollback Wave 1 AI guardrails & observability to 80969b7"
# Sau đó build-once và triển khai lại 2 dự án Cloudflare Pages qua scripts/deploy-all.mjs
```
