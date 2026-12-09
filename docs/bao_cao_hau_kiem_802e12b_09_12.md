# Báo Cáo Hậu Kiểm & Gia Cố Sau Build `802e12b` (`§1`–`§15`, Trừ `§12` Chờ Token) — Universal Mall (`c03f233`, 09/12/2026)

> **Chuỗi commit code/test/ratchet**: `6a3efd7` → `0e7c283` → `640b8a0` → **`c03f233`** (`HEAD` phát hành đã triển khai live đồng thời trên `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> **Bằng chứng đếm máy & kiểm chứng**: [`docs/release_metrics_c03f233.json`](release_metrics_c03f233.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_c03f233.md`](cold_review_c03f233.md) · [`docs/deploy_all_c03f233.log`](deploy_all_c03f233.log) · [`docs/verify_pages_release_c03f233.log`](verify_pages_release_c03f233.log) · [`docs/live_security_probes_c03f233.log`](live_security_probes_c03f233.log) · [`docs/ai_logs_pre0082_count_c03f233.log`](ai_logs_pre0082_count_c03f233.log) · [`docs/browser_qa_c03f233.log`](browser_qa_c03f233.log).

---

## 1. Bảng Đối Chiếu Khép Kín Toàn Bộ `§1`–`§15` & Phạm Vi Không Chạm (Non-Goals)

| Mục | Nội Dung & Nguyên Nhân Gốc Rễ | Bản Vá Đã Triển Khai & Bằng Chứng | Trạng Thái |
| :--- | :--- | :--- | :--- |
| **§1** | Dịch sai đa nghĩa `"ship"` → thuyền (`船舶`, `ເຮືອ`, `(เรือ)`) + 3 khóa `"ເຮືອ"` thừa ở `lo.json` & lỗi dịch máy `lo`/`th` | Sửa nguồn `vi`/`en` sang `(Giao Hàng)`/`(Delivery)`; sửa `zh` (`实物商品（快递配送）`), `lo` (`ສິນຄ້າວັດຖຸ (ຈັດສົ່ງ)` + `shippingFrom`/`specShipsFrom`/`fulfillBtn` + bỏ `ລ່າສັດ`), `th` (`สินค้าจริง (จัดส่ง)` + bỏ `ราชการ`); **giữ nguyên 100% `ru.json:803` (`"🚚 С доставкой"`)**; khóa bằng Suite `#65` & live Browser/CDP QA (`0` chuỗi sai). | **CLOSED** |
| **§2** | Cắt cụt `"瞬间0"` ở `zh.json` & đơn vị không đồng nhất ở `th`/`ru` | Sửa `zh.json` sang `"极速0秒"` (3 khóa) & `"极速0秒数字"` (`:2334`); sửa `th.json` sang `"VietQR 0 วิ"`, `"ช่วยเหลือ 24/7"`, `"คุ้มครอง 48/168 ชม."`; chuẩn hóa toàn bộ `ru.json` sang `0с`. `check:locale-parity` PASS `5,440/5,440 × 6`. | **CLOSED** |
| **§3** | Chớp tiếng Việt khung đầu khi vào `/zh/`, `/lo/`, `/th/`, `/ru/` trên trình duyệt sạch chưa cache | Xuất `ensureInitialLocaleReady(3500)` trong `LanguageContext.tsx`, `await` trong `src/main.tsx` trước `root.render()`, khóa `#app-preloader` bằng `window.__PINE_LOCALE_BOOT_PENDING__` + `isLocaleReady` (`index.html`/`App.tsx`), thêm `langSwitchSeqRef` + `isMountedRef` chống race đổi ngôn ngữ/`popstate`. CDP profile mới tắt cache xác nhận **`viFlashHits = []`** trên cả `zh/lo/th/ru`. | **CLOSED** |
| **§4** | Bypass rate limit IP-less bằng cách xoay `User-Agent` / `X-Forwarded-For` / `True-Client-IP` | Trong `functions/services/d1_ip_rate_limit.ts`, chỉ tin `CF-Connecting-IP` làm IP xác thực; mọi yêu cầu thiếu `CF-Connecting-IP` (`ua:`, `fp:`, `xff:`, `noip:`) đều phải tiêu thụ bể trần dùng chung **`noip:pool` (`<actionType>:NOIP_POOL`) trước** khi tạo bucket con (chặn 429 ở request thứ 31 dù xoay UA/XFF, `0` dòng junk D1, giữ nguyên `100%` Suite `#62` & `0` truy vấn thừa trên Cloudflare Edge). | **CLOSED** |
| **§5** | Lọt mã màu ANSI ESC (`\x1b`) và đường dẫn máy trạm cá nhân trong log phát hành & summary JSON | Tạo [`scripts/lib/log-sanitizer.mjs`](../scripts/lib/log-sanitizer.mjs) (strip ANSI CSI/OSC, ẩn đường dẫn người dùng Windows/POSIX/JSON-escaped/bare-home & `<REPO_ROOT>`), nối vào `run-release-verification.mjs`, `deploy-all.mjs`, `check-lean-budgets.cjs` và mở rộng `check-docs-logs-utf8.mjs --check-hygiene` (`npm run check:log-hygiene`). Xác minh `0` ANSI, `0` đường dẫn máy trạm trên toàn bộ `134/134` log giám sát & `docs/release_verification_summary.json`. | **CLOSED** |
| **§6** | Sai số dòng trích dẫn `MallFooter` trong `docs/bao_cao_hau_kiem_55979bb_08_12.md:29` | Đính chính sang anchor biểu tượng `<MallFooter` (`UniversalMallView.tsx:4599`). | **CLOSED** |
| **§7** | Bề mặt SSRF IPv6 / redirect 3xx / DNS rebinding trên cầu nối Langfuse (`ai_guardrails_service.ts`) | Thay bằng bộ phân tích IPv6 RFC 4291 8-hextet fail-closed (chặn IPv4-mapped/compatible, 6to4, Teredo, NAT64, ULA, link-local, malformed), chặn dấu chấm cuối & cổng khác `443`, khóa `redirect: 'manual'` (`LANGFUSE_REDIRECT_BLOCKED`), và kiểm DoH `A`+`AAAA` (`typeof Status === 'number' && Number.isInteger(Status)` thuộc `0/3`, fail-closed `LANGFUSE_DNS_PRIVATE_OR_UNRESOLVED`) cho mọi host ngoài `OFFICIAL_LANGFUSE_HOSTS`. | **CLOSED** |
| **§8 & §14** | Các khối `.catch(() => {})` / `catch {}` nuốt lỗi lặng lẽ ở luồng kiểm duyệt AI & kho RAG | Gỡ sạch `.catch(() => {})` câm ở `ensureAiLogsTable`, nhánh REJECT trùng scammer (`throwOnWriteError: true` + `console.error` + fallback `security_logs` + cờ `auditLogFailed: true` mà vẫn trả `matched: true`), 6 điểm `logAdminAudit`/Langfuse, `invalidateExplicitCacheHandle`, `admin_unread_count` (`gemini_ai_service.ts`) và `ensureAiKnowledgeTable`/`bumpAiKnowledgeEpoch` (`ai_knowledge_service.ts`). | **CLOSED** |
| **§9** | `idx_ai_logs_trace_id` (`0082`) & `idx_ai_logs_routing_tier` (`0083`) chạy ngoài rào kiểm bảng `ai_automation_logs` | Bảo vệ bằng `aiLogsTableEnsuredInBatch` trong `scripts/verify-and-apply-d1-migrations.mjs`: giữ `ALTER TABLE` trong `if (tableSet.has('ai_automation_logs'))`, còn `CREATE INDEX` & dấu `schema_migrations` trong `if (tableSet.has('ai_automation_logs') || aiLogsTableEnsuredInBatch)` — an toàn tuyệt đối trên cả D1 mới tinh lẫn D1 cũ không có bảng. | **CLOSED** |
| **§10(a)** | Thiếu file log D1 commit xác nhận số lượng `ai_automation_logs` tiền-`0082` | Xuất log chỉ đọc UTF-8 [`docs/ai_logs_pre0082_count_c03f233.log`](ai_logs_pre0082_count_c03f233.log) từ D1 live `47webdanganh`: `TOTAL_ROWS=7`, `PRE_0082_ROWS=7` (`6 PRODUCT_MOD` + `1 CSKH`, `0 HOMEPAGE_AI`). | **CLOSED** |
| **§11 & §15** | `tsc-baseline.json` còn trần cũ `1,565` (`canRatchetDown: true`) & Suite `#62` chưa ghim cứng SHA | Chạy ratchet tại `c03f233` hạ `scripts/tsc-baseline.json` `1,565 → 1,564` (`filesWithDebtCount: 169`, `baselineSha: "640b8a0"`, `canRatchetDown: false`) và ghim `PINNED_TSC_BASELINE_SHA = '640b8a0'` + `maxTotalErrors <= 1564` trong Suite `#62`. | **CLOSED** |
| **§12** | Kiểm thử E2E thật với bot `@BotFather` | Giữ trạng thái **OPEN** (không chặn đợt này) chờ chủ sở hữu tạo bot test và cung cấp token ngoài kênh chat. | **OPEN (Owner)** |
| **§13** | Mục quản lý AI/RAG/Router khó tìm trên Admin & gõ `"AI"` trên Sidebar dính `"Tài Trợ"` / `"Thương Mại"` | Tạo module lazy-loaded **`Trung Tâm AI & Kho RAG`** (`#/ai-control-center`, alias `#/ai-center`, `#/ai-rag`, `#/ai`, bảo toàn `?tab=` + `hashchange`) gắn thẳng lên Sidebar trái + thẻ truy cập nhanh trong `#/automation-center`; sửa bộ lọc `matchesAdminSidebarQuery` (gõ `"AI"` trả đúng 6 mục AI, `slot_tai_tro_shown=false`, giữ type-ahead & fallback non-Latin); đưa đủ `AiControlCenterModule.tsx` & `AutomationCenterModule.tsx` vào `check:i18n` (`80/80` file UI). | **CLOSED** |

**Phạm vi giữ nguyên tuyệt đối (Non-Goals):** `0` chỉnh sửa `apps/scamer/**`, giữ nguyên `src/locales/ru.json:803` (`"🚚 С доставкой"`), `0` đụng 2 chủ đề tách riêng (mô tả EN 2 gói & xoay mật khẩu test cũ), `0` migration D1 mới (`schema_migrations` giữ `83/83`), `0` gói npm mới, giữ nguyên `key_system_master`, Cloudflare Secrets, `explicit_context_cache_enabled = false`, `7/7` cờ Digital OFF và P2P Pilot OFF.

---

## 2. Rà Soát Đối Kháng Cold-Context (3 Vòng → `SIGN_OFF: PASS`)

Toàn bộ lịch sử kiểm toán ngữ cảnh lạnh được lưu tại [`docs/cold_review_c03f233.md`](cold_review_c03f233.md):
- **Tổng phát hiện qua 2 vòng cần khắc phục (`R1 → R2`, đếm máy)**: **12 điểm P0–P2 (`0 P0 / 7 P1 / 5 P2`) + 6 điểm LOW = 18 tổng** — **18/18 đã vá sạch** tại `0e7c283` và `640b8a0`.
- **Vòng 3 (`c03f233`)**: Chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 3. Kết Quả Kiểm Chứng 10 Cổng Clean-Worktree, Triển Khai & Hậu Kiểm Live (`c03f233`)

Toàn bộ số liệu được trích xuất tự động từ [`docs/release_metrics_c03f233.json`](release_metrics_c03f233.json) và các tệp log UTF-8 sạch đã commit:

| Hạng Mục | Kết Quả Thực Tế (`c03f233`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1=0`; **`tscPass2=1,564 <= 1,564`** (`delta=-37` vs `1,601`, `diffBaseSha="640b8a0"`, `checkedChangedTsFiles=1`, `perFileDiffZeroPassed=true`, `0` regressions, **`canRatchetDown=false`**) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 / i18n / 6-Lang / Hygiene** | `check:rule10=0`; `check:i18n=0` (`80/80` file UI); `check:locale-parity=0` (`5,440/5,440 × 6`); `check:report-integrity=0`; `check:log-hygiene=0` (`0` ANSI ESC, `0` host path) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`utf8_log_guard.log`](utf8_log_guard.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-F762vmSd.js = 162,239 B (158.44 KiB)`, **`AdminApp-DY7EYf8S.js = 259,040 B (252.97 KiB < 600 KiB`, dư `347.03 KiB`)**, `locale-vi = 303.87 KiB`, `locale-en = 254.16 KiB`, `zh = 250.97 KiB`, `lo = 511.16 KiB`, `th = 535.88 KiB`, `ru = 445.79 KiB`, **`_worker.js = 8,058,921 B (7.69 MiB <= 10 MiB)`**, `dist = 2,589 files / 77,398,200 B (73.81 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_c03f233.json`](release_metrics_c03f233.json) |
| **Full Regression Suites** | **`65/65` bộ PASS** (`315` `✅` + `22` `✓` = `337` pass markers, `0` failed; gồm **Suite `#65` `9/9 PASS`**, Suite `#64` `62/62`, Suite `#63` `57/57`, Suite `#62` `10/10`) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Dual Pages Deploy & D1 `83/83`** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=1c6fe7c46f2fde57...`), `D1_MIGRATE_VERIFY_EXIT=0` (`83/83`), Shop `244ff79b` (`124` files), Admin `21f9f8a4` (`124` files), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_c03f233.log`](deploy_all_c03f233.log) |
| **Live Pages, Security Probes & D1 Audit** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=c03f233`, `shop_d1_ms: 8–19 ms [9,8,10,11,19]`, `admin_d1_ms: 8–10 ms [10,10,9,8,9]`); live probes PASS **`8/8`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`); D1 `ai_automation_logs` read-only `TOTAL_ROWS=7, PRE_0082_ROWS=7` (`AI_LOGS_COUNT_EXIT=0`) | [`verify_pages_release_c03f233.log`](verify_pages_release_c03f233.log), [`live_security_probes_c03f233.log`](live_security_probes_c03f233.log), [`ai_logs_pre0082_count_c03f233.log`](ai_logs_pre0082_count_c03f233.log) |
| **Browser QA + No-Cache CDP (`1366×768` & `390×844`)** | **`BROWSER_QA_EXIT=0`**: Storefront `/zh/`, `/lo/`, `/th/`, `/ru/` đúng bản dịch `§1`–`§2` (`0` `船舶`/`ເຮືອ`/`(เรือ)`/`瞬间0`, giữ `С доставкой`), **`viFlashHits=0`** trên cả 4 ngôn ngữ ở CDP profile mới tắt cache (`desktop1366OverflowPx=0`, `mobile390OverflowPx=0`, `0` ảnh vỡ, `0` lỗi console); Admin Sidebar có `Trung Tâm AI & Kho RAG`, tìm `"AI"` loại sạch `Slot Tài Trợ`, `#/automation-center` có thẻ AI, `#/ai-control-center` đủ 3 tab (`7` rows, `97/97` + `48h` `4` hits top score `15.85`, 3 models, `explicit_context_cache_enabled=false`, `$0`/`$1.00`) | [`browser_qa_c03f233.log`](browser_qa_c03f233.log), [`live_c03f233_zh_nocache_1366x768.webp`](visual_evidence/post_802e12b_09_12/live_c03f233_zh_nocache_1366x768.webp), [`live_c03f233_admin_ai_center_1366x768.webp`](visual_evidence/post_802e12b_09_12/live_c03f233_admin_ai_center_1366x768.webp) |

---

## 4. Lệnh Khôi Phục An Toàn (`Rollback`)

Hoàn tác 100% chuỗi mã nguồn mà không cần đụng schema D1 (`83/83` giữ nguyên):

```bash
git revert --no-commit c03f233 640b8a0 0e7c283 6a3efd7
git commit -m "revert(audit): rollback post-802e12b audit fixes to 802e12b"
```
