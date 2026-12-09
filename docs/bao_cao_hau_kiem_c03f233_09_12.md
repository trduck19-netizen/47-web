# Báo Cáo Hậu Kiểm Sau `c03f233` (4 Hạng Mục `§2`–`§5`: Đổi Ngôn Ngữ Mạng Chậm, Log Ratchet TSC Theo Commit, Tổng Log Giám Sát & Đồng Nhất Theme 6 Ngôn Ngữ) — Universal Mall (`eff5f21`, 09/12/2026)

> **Chuỗi commit code/test**: `09c3c5f` → `8f08c1a` → **`eff5f21`** (`HEAD` phát hành đã triển khai live đồng thời trên `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> **Bằng chứng đếm máy & kiểm chứng**: [`docs/release_metrics_eff5f21.json`](release_metrics_eff5f21.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_eff5f21.md`](cold_review_eff5f21.md) · [`docs/tsc_ratchet_eff5f21.log`](tsc_ratchet_eff5f21.log) · [`docs/log_hygiene_eff5f21.log`](log_hygiene_eff5f21.log) · [`docs/deploy_all_eff5f21.log`](deploy_all_eff5f21.log) · [`docs/verify_pages_release_eff5f21.log`](verify_pages_release_eff5f21.log) · [`docs/live_security_probes_eff5f21.log`](live_security_probes_eff5f21.log) · [`docs/browser_qa_eff5f21.log`](browser_qa_eff5f21.log).

---

## 1. Bảng Đối Chiếu Khép Kín Toàn Bộ 4 Hạng Mục (`§2`–`§5`)

| Mục | Nguyên Nhân Gốc Rễ | Bản Vá Đã Triển Khai & Bằng Chứng | Trạng Thái |
| :--- | :--- | :--- | :--- |
| **§2 (INFO-2)** | `LanguageContext.tsx` dùng `Promise.race(..., setTimeout(1500))` rồi vẫn gọi `commitLangSwitch()`/`commitUrlSync()` khi chunk chưa về → chớp tiếng Việt ngắn trên mạng chậm >1,5s | Tăng ngưỡng chặn trên trạng thái bận `IN_APP_LOCALE_SWITCH_TIMEOUT_MS = 8000` và **hoãn hẳn commit cho tới khi `loadedDict && isLocaleChunkLoaded(targetLang)`** trên cả `setLanguage` lẫn `syncLanguageFromUrl` (kèm `pendingSwitchTimerRef` đối chiếu đúng danh tính timer + `aria-busy` ở `LanguageSelector`). Live CDP trì hoãn chunk `th-*.js` `2200ms` khi bấm chuyển `/zh/ → TH` xác nhận **`midSamplesViFlash = 0`** ở `600ms/1200ms/1750ms` và chuyển nguyên tử sang `/th/` khi chunk về. | **CLOSED** |
| **§3 (INFO-4)** | `npm run tsc:ratchet` trước đây chỉ in JSON ra terminal khi hạ trần và không xuất log kiểm toán riêng cho từng commit code trong vòng | Nâng cấp [`scripts/update-tsc-baseline.mjs`](../scripts/update-tsc-baseline.mjs) thêm `--verify-only`, `--write-log`, `--log-file`, `--base-sha`, rào crash `tsc`, `inBaseline=`, vệ sinh đường dẫn qua `formatLogPathLabel` và thêm script `npm run tsc:ratchet:log`. Xuất & commit [`docs/tsc_ratchet_eff5f21.log`](tsc_ratchet_eff5f21.log) ghi đầy đủ **5 commit** (`640b8a0..eff5f21`) và bảng **9/9 file TS/TSX** thay đổi (`delta=+0`, `1564 <= 1564`, `PER_FILE_DIFF_ZERO_PASSED=true`). | **CLOSED** |
| **§4 (INFO-5)** | Số tổng `134/134` log giám sát trước đây chỉ chạy ra stdout sau deploy, chưa ghi trực tiếp vào một tệp log committed trong `docs/` | Mở rộng `MONITORED_RE` trong [`scripts/check-docs-logs-utf8.mjs`](../scripts/check-docs-logs-utf8.mjs) phủ đủ `browser_qa_`, `live_security_probes_`, `ai_logs_pre0082_count_`, `tsc_ratchet_`, `log_hygiene_`, thêm cờ `--sha <sha>`, kiểm vệ sinh cả chính file `--log-file` xuất ra và in trực tiếp `MONITORED_TOTAL_CHECKED` + `HYGIENE_STRICT_CHECKED` + `UTF8_LOG_GUARD_EXIT=0`. Xuất & commit [`docs/log_hygiene_eff5f21.log`](log_hygiene_eff5f21.log) in thẳng **`checked=151, failed=0`** (`HYGIENE_STRICT_CHECKED=20`, `sha=eff5f21`). | **CLOSED** |
| **§5 (Theme 6 Ngôn Ngữ)** | `App.tsx:508` khởi tạo `useState(true)` (tối), tách rời với `UniversalMallView` (`isShopeeDark`), thiếu đồng bộ 2 chiều `THEME_UPDATED`/`storage`, và `SellerPortalApp` không đồng bộ lớp `light` (gây lệch theme giữa các tab/ngôn ngữ như `/zh/` vs `/lo/`, `/th/`, `/ru/`, `/en/`) | Dựng SSOT [`src/utils/storefrontTheme.ts`](../src/utils/storefrontTheme.ts) mặc định **Sáng (`light`) đồng nhất trên cả 6 ngôn ngữ** (không phụ thuộc locale, chỉ tối khi người dùng chủ động chọn), đồng bộ `html.classList` (`light`/`dark`) + `<meta name="color-scheme">` + CSS `:root:has(> head > meta[name="color-scheme"][content="light"|"dark"])` (giữ `0` `.style.*` trong `index.html` theo CSP §4(d1)), đồng bộ same-tab/cross-tab (`STOREFRONT_THEME_EVENT` + `THEME_UPDATED` + `storage`/`localStorage.clear()`), đồng thời cô lập hoàn toàn Admin (`pine_theme`) và Seller Portal (`allow_dark_mode=false`). Live CDP xác nhận **12/12 PASS** (cả 6 ngôn ngữ dưới OS Dark lẫn OS Light đều `light`, `mallBg=rgb(245, 245, 245)`). | **CLOSED** |

> **Ghi chú kỹ thuật về `/agent-desktop` trên môi trường Windows không tương tác**: Đã đọc đủ skill `agent-desktop` và `agent-desktop-windows`, chạy `agent-desktop.cmd version` (`1.4.0`) & `agent-desktop.cmd status` (`permissions.accessibility=granted`, `state_root_privacy.ok=true`). Tuy nhiên lệnh `agent-desktop.cmd list-windows` (headless) trả `INTERNAL: EnumWindows failed to enumerate top-level windows` — đúng ca biên đã ghi rõ trong `agent-desktop-windows/SKILL.md` (tiến trình nền chạy ngoài phiên desktop tương tác `WinSta0\Default`, tuân thủ nghiêm quy tắc không ép `--headed`). Toàn bộ kiểm chứng giao diện live đã được thực hiện trực tiếp bằng Headless Chrome CDP sạch có bằng chứng log & ảnh WebP dưới đây.

---

## 2. Rà Soát Đối Kháng Cold-Context (3 Vòng → `SIGN_OFF: PASS`)

Toàn bộ lịch sử kiểm toán ngữ cảnh lạnh được lưu tại [`docs/cold_review_eff5f21.md`](cold_review_eff5f21.md):
- **Tổng phát hiện qua 1 vòng cần khắc phục (`R1`, đếm máy)**: **4 điểm P0–P2 (`0 P0 / 1 P1 / 3 P2`) + 4 điểm LOW = 8 tổng** — **8/8 đã vá sạch** tại `8f08c1a`.
- **Vòng 2 (`8f08c1a`) & Vòng 3 (`eff5f21`)**: Chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 3. Kết Quả Kiểm Chứng 10 Cổng Clean-Worktree, Triển Khai & Hậu Kiểm Live (`eff5f21`)

Số liệu trích xuất nguyên văn từ [`docs/release_metrics_eff5f21.json`](release_metrics_eff5f21.json) và các tệp log UTF-8 sạch đã commit:

| Hạng Mục | Kết Quả Thực Tế (`eff5f21`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Ratchet Log** | `tscPass1=0`; **`tscPass2=1,564 <= 1,564`** (`delta=-37` vs `1,601`, `diffBaseSha="640b8a0"`, **`checkedChangedTsFiles=9`**, `perFileDiffZeroPassed=true`, `0` regressions, `canRatchetDown=false`) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_eff5f21.log`](tsc_ratchet_eff5f21.log) |
| **Rule 10 / i18n / 6-Lang / Hygiene** | `check:rule10=0`; `check:i18n=0` (`80/80` file UI); `check:locale-parity=0` (`5,440/5,440 × 6`); `check:report-integrity=0`; log hygiene trực tiếp **`checked=151, failed=0`** (`HYGIENE_STRICT_CHECKED=20`, `sha=eff5f21`, `0` ANSI, `0` host path) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`log_hygiene_eff5f21.log`](log_hygiene_eff5f21.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-DnQ5zTtt.js = 162,788 B (158.97 KiB)`, **`AdminApp-Bw0Ovp1R.js = 259,040 B (252.97 KiB < 600 KiB`, dư `347.03 KiB`)**, **`_worker.js = 8,058,921 B (7.69 MiB <= 10 MiB)`**, `dist = 2,589 files / 77,398,707 B (73.81 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_eff5f21.json`](release_metrics_eff5f21.json) |
| **Full Regression Suites** | **`65/65` bộ PASS** (`318` `✅` + `22` `✓` = `340` pass markers, `0` failed; gồm **Suite `#65` `12/12 PASS`** & **CSP Suite `19/19 PASS`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Dual Pages Deploy & D1 `83/83`** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=8572031caf79dbf4...`), `D1_MIGRATE_VERIFY_EXIT=0` (`83/83`), Shop `87a5db0b` (`118` files), Admin `ea31a4e4` (`118` files), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_eff5f21.log`](deploy_all_eff5f21.log) |
| **Live Pages & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=eff5f21`, `shop_d1_ms: 13–25 ms [18,17,14,13,25]`, `admin_d1_ms: 6–10 ms [8,6,6,7,10]`); live probes PASS **`8/8`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_eff5f21.log`](verify_pages_release_eff5f21.log), [`live_security_probes_eff5f21.log`](live_security_probes_eff5f21.log) |
| **Live 6-Locale Theme & Slow-Switch CDP (`1366×768`)** | **`BROWSER_QA_EXIT=0`**: **12/12** locale × OS-scheme (`vi/en/zh/lo/th/ru` × `dark`/`light`) đồng nhất 100% theme Sáng (`html.light`, `meta color-scheme=light`, `mallBg=rgb(245, 245, 245)`, `viFlashHits=0`, `overflowPx=0`, `0` ảnh vỡ); chuyển ngôn ngữ `/zh/ → TH` có trễ mạng **`2200ms`** (`>1500ms` cũ) giữ nguyên tiếng Trung (`ariaBusy=true`, **`midSamplesViFlash=0`**) rồi nhảy nguyên tử sang `/th/` (`0` lỗi console) | [`browser_qa_eff5f21.log`](browser_qa_eff5f21.log), [`live_eff5f21_zh_light_1366x768.webp`](visual_evidence/post_c03f233_09_12/live_eff5f21_zh_light_1366x768.webp), [`live_eff5f21_th_slow_switch_1366x768.webp`](visual_evidence/post_c03f233_09_12/live_eff5f21_th_slow_switch_1366x768.webp) |

---

## 4. Lệnh Khôi Phục An Toàn (`Rollback`)

```bash
git revert --no-commit eff5f21 8f08c1a 09c3c5f
git commit -m "revert(audit): rollback post-c03f233 INFO-2/4/5 and storefront theme SSOT to c03f233"
```
