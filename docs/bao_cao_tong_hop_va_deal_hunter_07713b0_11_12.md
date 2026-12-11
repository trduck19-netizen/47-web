# Báo Cáo Phát Hành Gộp: Vá Nhãn Theme/RAG/Ratchet (`4b6c075`) & Động Cơ Săn Giá Rẻ Shopee/TikTok `Deal Hunter` Migration `0084` — Universal Mall (`07713b0`, 11/12/2026)

> **Chuỗi commit phát hành (`f71bf9e..07713b0`)**: `624137c` → `11d842f` → `4b6c075` (4 hạng mục sửa lỗi hậu kiểm theme/RAG/ratchet) → **`07713b0`** (cụm song song `Deal Hunter Shopee & TikTok` + Migration `0084`, `HEAD` đang chạy live đồng thời trên `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> **Bằng chứng đếm máy & kiểm chứng**: [`docs/release_metrics_07713b0.json`](release_metrics_07713b0.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_07713b0.md`](cold_review_07713b0.md) · [`docs/tsc_ratchet_07713b0.log`](tsc_ratchet_07713b0.log) · [`docs/log_hygiene_07713b0.log`](log_hygiene_07713b0.log) · [`docs/deploy_all_07713b0.log`](deploy_all_07713b0.log) · [`docs/verify_pages_release_07713b0.log`](verify_pages_release_07713b0.log) · [`docs/live_security_probes_07713b0.log`](live_security_probes_07713b0.log) · [`docs/browser_qa_07713b0.log`](browser_qa_07713b0.log).

---

## 1. Tổng Hợp Phạm Vi Thay Đổi Đã Phát Hành (`4b6c075` + `07713b0`)

1. **Khép kín các hạng mục kiểm tra sau `eff5f21` (`624137c → 11d842f → 4b6c075`):**
   - **Đảo ngược nhãn theme & i18n Modal Tài khoản ([`src/components/UserProfileModal.tsx`](../src/components/UserProfileModal.tsx)):** Khắc phục lỗi `isDarkMode ? 'Chế Độ Sáng' : 'Chế Độ Tối'` và nút `'Chuyển Tối'` / `'Chuyển Sáng'` bị ngược hoàn toàn + hardcode tiếng Việt; chuyển toàn bộ sang nhóm khóa `userProfileTheme.*` đối xứng trên cả 6 ngôn ngữ (`vi/en/zh/lo/th/ru`), tách rõ trạng thái hiện tại và nút hành động ngược chiều, đồng thời bỏ bọc `<div className="shrink-0">` (`<LanguageSelector variant="pill" className="max-w-full min-w-0" />`) giữ `0px` tràn ngang trên cả desktop `1366×768` lẫn mobile `375×812`.
   - **Làm rõ nhãn nút chuyển theme Topbar Storefront ([`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx)):** Đổi `title` và `aria-label` từ danh từ ngắn `"Tối"`/`"Dark"` sang nhãn hành động rõ nghĩa `mall.footer.switchToLight` / `mall.footer.switchToDark` (`"Chuyển sang chế độ Sáng / Tối"`, `"Switch to Light / Dark Mode"`) kèm `aria-hidden="true"` cho biểu tượng SVG; chỉnh dịch chuẩn `zh`/`th`/`ru`/`lo` ở `mall.footer.themeLight`/`themeDark`.
   - **Bảo toàn giá trị `0` ở bộ đếm RAG ([`functions/services/ai_knowledge_service.ts`](../functions/services/ai_knowledge_service.ts)):** Thay toán tử `||` bằng kiểm tra `hasStats` + `?? 0` (`total`, `activeCount`, `customCount`) để bảng rỗng (`NULL`) hoặc khi `active_cnt = 0` không rơi nhầm sang `chunks.length`; đối chiếu D1 live xác nhận `ai_knowledge_chunks` đang có `97/97` active (`inactive=0`).
   - **Báo lỗi tường minh `git log` / `git rev-parse` trong `update-tsc-baseline.mjs`:** `listCommitsInRange()` trả về `{ ok, commits, error }` (làm phẳng chuỗi lỗi nhiều dòng, sanitize đường dẫn máy trạm, có fallback chuỗi rỗng), phát `console.warn` + `COMMITS_IN_RANGE=ERROR` + `GIT_LOG_ERROR=...` thay vì trả `[]` im lặng; bổ sung **Check #13** vào **Suite `#65`** (`13/13 PASS`).
2. **Động cơ Săn Giá Rẻ Shopee & TikTok `Deal Hunter` + Migration `0084` (`07713b0`):**
   - Áp dụng Migration `0084_deal_hunter_multi_platform_v1` lên D1 `47webdanganh` (`84/84`, `6/6` bảng `deal_hunter_*`, `11/11` cài đặt mặc định), bổ sung API công khai/người bán/quản trị/webhook được đấu nối trong `functions/_worker.ts`, trang Storefront `/san-gia` (`/{en,zh,lo,th,ru}/san-gia`), portal Admin (`AdminDealHunterModule` `React.lazy`), portal Gian hàng (`SellerDealHunterManager`), phân quyền `DEAL_HUNTER_MANAGE` / `DEAL_HUNTER_SETTLE`, và bộ kiểm thử **Suite `#63`** (`12/12 PASS` trên schema D1 thật).

---

## 2. Rà Soát Đối Kháng Cold-Context (`4b6c075`, 3 Vòng → `SIGN_OFF: PASS`)

Toàn bộ lịch sử kiểm toán ngữ cảnh lạnh được lưu tại [`docs/cold_review_07713b0.md`](cold_review_07713b0.md):
- **Tổng phát hiện ở Vòng 2 (đếm máy)**: **1 điểm P0–P2 (`0 P0 / 1 P1 / 0 P2`) + 1 LOW = 2 tổng** *(cộng 3 `LOW` ở `R1` đã vá ở `11d842f`)* — toàn bộ đã vá sạch tại `4b6c075`.
- **Vòng 3 (`4b6c075`)**: Chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2 / 0 LOW)`** kèm kiểm chứng DOM Headless Chromium thực tế 24/24 trạng thái (`0px` tràn ngang, `0` pill bị cắt).

---

## 3. Kết Quả Kiểm Chứng 10 Cổng Clean-Worktree, Triển Khai & Hậu Kiểm Live (`07713b0`)

Số liệu trích xuất nguyên văn từ [`docs/release_metrics_07713b0.json`](release_metrics_07713b0.json) và các tệp log UTF-8 sạch đã commit:

| Hạng Mục | Kết Quả Thực Tế (`07713b0`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Ratchet Log** | `tscPass1=0`; **`tscPass2=1,563 <= 1,564`** (`delta=-38` vs `1,601`, `diffBaseSha="640b8a0"`, **`checkedChangedTsFiles=43`**, `perFileDiffZeroPassed=true`, `0` regressions, `AdminSidebar.tsx` giảm `1 → 0`) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_07713b0.log`](tsc_ratchet_07713b0.log) |
| **Rule 10 / i18n / 6-Lang / Hygiene** | `check:rule10=0`; `check:i18n=0` (`80/80` file UI); `check:locale-parity=0` (`5,551/5,551 × 6`); `check:report-integrity=0`; log hygiene trực tiếp **`checked=157, failed=0`** (`HYGIENE_STRICT_CHECKED=20`, `sha=07713b0`, `0` ANSI, `0` host path) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`log_hygiene_07713b0.log`](log_hygiene_07713b0.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-Do-WGwjV.js = 163,267 B (159.44 KiB)`, **`AdminApp-DyVHZrrV.js = 260,113 B (254.02 KiB < 600 KiB`, dư `345.98 KiB`)**, **`_worker.js = 8,252,790 B (7.87 MiB <= 10 MiB)`**, `dist = 2,593 files / 77,857,424 B (74.25 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_07713b0.json`](release_metrics_07713b0.json) |
| **Full Regression Suites** | **`66/66` bộ PASS** (`331` `✅` + `22` `✓` = `353` pass markers, `0` failed; gồm **Suite `#65` `13/13`**, **Deal Hunter `#63` `12/12`**, **Suite `#60` `17/17`**, **Seller Portal `48/48`**, **Suite `#61` `7/7`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Dual Pages Deploy & D1 `84/84`** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=dec0820314b7e28e...`), `D1_MIGRATE_VERIFY_EXIT=0` (`84/84`, `has_0084=true`, `deal_hunter_tables=6/6`, `deal_hunter_settings=11/11`), Shop `b744ff3f` (`133` uploaded), Admin `29ba6d74` (`133` uploaded), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_07713b0.log`](deploy_all_07713b0.log) |
| **Live Pages & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=07713b0`, `shop_d1_ms: 9–20 ms [14,20,15,17,9]`, `admin_d1_ms: 4–8 ms [8,4,6,4,4]`); live probes PASS **`8/8`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_07713b0.log`](verify_pages_release_07713b0.log), [`live_security_probes_07713b0.log`](live_security_probes_07713b0.log) |
| **Live 6-Locale Theme, Topbar & Deal Hunter CDP (`1366×768` & `375×812`)** | **`BROWSER_QA_EXIT=0`**: **6/6** locale (`vi/en/zh/lo/th/ru`) đồng nhất Sáng (`html.light`, `meta color-scheme=light`, `overflowPx=0`, `brokenImgs=0`); Topbar VI/EN hiện đúng action `"Chuyển sang chế độ Tối / Sáng"` & `"Switch to Dark / Light Mode"`; `/san-gia` (`1366×768` & `375×812`), `/en/san-gia`, `/zh/san-gia` `overflowPx=0`, `brokenImgs=0`, `/api/deal-hunter/config` `200`, 3 route bảo vệ trả `401`, `CONSOLE_ERRORS=0` | [`browser_qa_07713b0.log`](browser_qa_07713b0.log), [`live_07713b0_shop_theme_light_1366x768.webp`](visual_evidence/post_eff5f21_deal_hunter_11_12/live_07713b0_shop_theme_light_1366x768.webp), [`live_07713b0_deal_hunter_sangia_1366x768.webp`](visual_evidence/post_eff5f21_deal_hunter_11_12/live_07713b0_deal_hunter_sangia_1366x768.webp) |

---

## 4. Lệnh Khôi Phục An Toàn (`Rollback`)

> Lưu ý: Migration `0084` chỉ thêm bảng/cài đặt mới (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`), không phá hủy dữ liệu cũ nên hoàn tác mã nguồn không cần xóa bảng D1.

```bash
git revert --no-commit 07713b0 4b6c075 11d842f 624137c
git commit -m "revert(release): rollback deal-hunter 07713b0 and theme/rag/ratchet fixes 4b6c075 to eff5f21"
```
