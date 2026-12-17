# Bao Cao Phat Hanh Gop: Va Nhan Theme/RAG/Ratchet (`4b6c075`) & Dong Co San Gia Re Shopee/TikTok `Deal Hunter` Migration `0084` — Universal Mall (`07713b0`, 11/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuoi commit phat hanh (`f71bf9e..07713b0`)**: `624137c` → `11d842f` → `4b6c075` (4 hang muc sua loi hau kiem theme/RAG/ratchet) → **`07713b0`** (cum song song `Deal Hunter Shopee & TikTok` + Migration `0084`, `HEAD` dang chay live dong thoi tren `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> **Bang chung dem may & kiem chung**: [`docs/release_metrics_07713b0.json`](release_metrics_07713b0.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_07713b0.md`](cold_review_07713b0.md) · [`docs/tsc_ratchet_07713b0.log`](tsc_ratchet_07713b0.log) · [`docs/log_hygiene_07713b0.log`](log_hygiene_07713b0.log) · [`docs/deploy_all_07713b0.log`](deploy_all_07713b0.log) · [`docs/verify_pages_release_07713b0.log`](verify_pages_release_07713b0.log) · [`docs/live_security_probes_07713b0.log`](live_security_probes_07713b0.log) · [`docs/browser_qa_07713b0.log`](browser_qa_07713b0.log).

---

## 1. Tong Hop Pham Vi Thay Doi Da Phat Hanh (`4b6c075` + `07713b0`)

1. **Khep kin cac hang muc kiem tra sau `eff5f21` (`624137c → 11d842f → 4b6c075`):**
   - **Dao nguoc nhan theme & i18n Modal Tai khoan ([`src/components/UserProfileModal.tsx`](../src/components/UserProfileModal.tsx)):** Khac phuc loi `isDarkMode ? 'Che Do Sang' : 'Che Do Toi'` va nut `'Chuyen Toi'` / `'Chuyen Sang'` bi nguoc hoan toan + hardcode tieng Viet; chuyen toan bo sang nhom khoa `userProfileTheme.*` doi xung tren ca 6 ngon ngu (`vi/en/zh/lo/th/ru`), tach ro trang thai hien tai va nut hanh dong nguoc chieu, dong thoi bo boc `<div className="shrink-0">` (`<LanguageSelector variant="pill" className="max-w-full min-w-0" />`) giu `0px` tran ngang tren ca desktop `1366×768` lan mobile `375×812`.
   - **Lam ro nhan nut chuyen theme Topbar Storefront ([`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx)):** Doi `title` va `aria-label` tu danh tu ngan `"Toi"`/`"Dark"` sang nhan hanh dong ro nghia `mall.footer.switchToLight` / `mall.footer.switchToDark` (`"Chuyen sang che do Sang / Toi"`, `"Switch to Light / Dark Mode"`) kem `aria-hidden="true"` cho bieu tuong SVG; chinh dich chuan `zh`/`th`/`ru`/`lo` o `mall.footer.themeLight`/`themeDark`.
   - **Bao toan gia tri `0` o bo dem RAG ([`functions/services/ai_knowledge_service.ts`](../functions/services/ai_knowledge_service.ts)):** Thay toan tu `||` bang kiem tra `hasStats` + `?? 0` (`total`, `activeCount`, `customCount`) de bang rong (`NULL`) hoac khi `active_cnt = 0` khong roi nham sang `chunks.length`; doi chieu D1 live xac nhan `ai_knowledge_chunks` dang co `97/97` active (`inactive=0`).
   - **Bao loi tuong minh `git log` / `git rev-parse` trong `update-tsc-baseline.mjs`:** `listCommitsInRange()` tra ve `{ ok, commits, error }` (lam phang chuoi loi nhieu dong, sanitize duong dan may tram, co fallback chuoi rong), phat `console.warn` + `COMMITS_IN_RANGE=ERROR` + `GIT_LOG_ERROR=...` thay vi tra `[]` im lang; bo sung **Check #13** vao **Suite `#65`** (`13/13 PASS`).
2. **Dong co San Gia Re Shopee & TikTok `Deal Hunter` + Migration `0084` (`07713b0`):**
   - Ap dung Migration `0084_deal_hunter_multi_platform_v1` len D1 `47webdanganh` (`84/84`, `6/6` bang `deal_hunter_*`, `11/11` cai dat mac dinh), bo sung API cong khai/nguoi ban/quan tri/webhook duoc dau noi trong `functions/_worker.ts`, trang Storefront `/san-gia` (`/{en,zh,lo,th,ru}/san-gia`), portal Admin (`AdminDealHunterModule` `React.lazy`), portal Gian hang (`SellerDealHunterManager`), phan quyen `DEAL_HUNTER_MANAGE` / `DEAL_HUNTER_SETTLE`, va bo kiem thu **Suite `#63`** (`12/12 PASS` tren schema D1 that).

---

## 2. Ra Soat Doi Khang Cold-Context (`4b6c075`, 3 Vong → `SIGN_OFF: PASS`)

Toan bo lich su kiem toan ngu canh lanh duoc luu tai [`docs/cold_review_07713b0.md`](cold_review_07713b0.md):
- **Tong phat hien o Vong 2 (dem may)**: **1 diem P0–P2 (`0 P0 / 1 P1 / 0 P2`) + 1 LOW = 2 tong** *(cong 3 `LOW` o `R1` da va o `11d842f`)* — toan bo da va sach tai `4b6c075`.
- **Vong 3 (`4b6c075`)**: Chot **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2 / 0 LOW)`** kem kiem chung DOM Headless Chromium thuc te 24/24 trang thai (`0px` tran ngang, `0` pill bi cat).

---

## 3. Ket Qua Kiem Chung 10 Cong Clean-Worktree, Trien Khai & Hau Kiem Live (`07713b0`)

So lieu trich xuat nguyen van tu [`docs/release_metrics_07713b0.json`](release_metrics_07713b0.json) va cac tep log UTF-8 sach da commit:

| Hang Muc | Ket Qua Thuc Te (`07713b0`) | Tep Bang Chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Ratchet Log** | `tscPass1=0`; **`tscPass2=1,563 <= 1,564`** (`delta=-38` vs `1,601`, `diffBaseSha="640b8a0"`, **`checkedChangedTsFiles=43`**, `perFileDiffZeroPassed=true`, `0` regressions, `AdminSidebar.tsx` giam `1 → 0`) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_07713b0.log`](tsc_ratchet_07713b0.log) |
| **Rule 10 / i18n / 6-Lang / Hygiene** | `check:rule10=0`; `check:i18n=0` (`80/80` file UI); `check:locale-parity=0` (`5,551/5,551 × 6`); `check:report-integrity=0`; log hygiene truc tiep **`checked=157, failed=0`** (`HYGIENE_STRICT_CHECKED=20`, `sha=07713b0`, `0` ANSI, `0` host path) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`log_hygiene_07713b0.log`](log_hygiene_07713b0.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-Do-WGwjV.js = 163,267 B (159.44 KiB)`, **`AdminApp-DyVHZrrV.js = 260,113 B (254.02 KiB < 600 KiB`, du `345.98 KiB`)**, **`_worker.js = 8,252,790 B (7.87 MiB <= 10 MiB)`**, `dist = 2,593 files / 77,857,424 B (74.25 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_07713b0.json`](release_metrics_07713b0.json) |
| **Full Regression Suites** | **`66/66` bo PASS** (`331` `✅` + `22` `✓` = `353` pass markers, `0` failed; gom **Suite `#65` `13/13`**, **Deal Hunter `#63` `12/12`**, **Suite `#60` `17/17`**, **Seller Portal `48/48`**, **Suite `#61` `7/7`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Dual Pages Deploy & D1 `84/84`** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=dec0820314b7e28e...`), `D1_MIGRATE_VERIFY_EXIT=0` (`84/84`, `has_0084=true`, `deal_hunter_tables=6/6`, `deal_hunter_settings=11/11`), Shop `b744ff3f` (`133` uploaded), Admin `29ba6d74` (`133` uploaded), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_07713b0.log`](deploy_all_07713b0.log) |
| **Live Pages & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=07713b0`, `shop_d1_ms: 9–20 ms [14,20,15,17,9]`, `admin_d1_ms: 4–8 ms [8,4,6,4,4]`); live probes PASS **`8/8`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_07713b0.log`](verify_pages_release_07713b0.log), [`live_security_probes_07713b0.log`](live_security_probes_07713b0.log) |
| **Live 6-Locale Theme, Topbar & Deal Hunter CDP (`1366×768` & `375×812`)** | **`BROWSER_QA_EXIT=0`**: **6/6** locale (`vi/en/zh/lo/th/ru`) dong nhat Sang (`html.light`, `meta color-scheme=light`, `overflowPx=0`, `brokenImgs=0`); Topbar VI/EN hien dung action `"Chuyen sang che do Toi / Sang"` & `"Switch to Dark / Light Mode"`; `/san-gia` (`1366×768` & `375×812`), `/en/san-gia`, `/zh/san-gia` `overflowPx=0`, `brokenImgs=0`, `/api/deal-hunter/config` `200`, 3 route bao ve tra `401`, `CONSOLE_ERRORS=0` | [`browser_qa_07713b0.log`](browser_qa_07713b0.log), [`live_07713b0_shop_theme_light_1366x768.webp`](visual_evidence/post_eff5f21_deal_hunter_11_12/live_07713b0_shop_theme_light_1366x768.webp), [`live_07713b0_deal_hunter_sangia_1366x768.webp`](visual_evidence/post_eff5f21_deal_hunter_11_12/live_07713b0_deal_hunter_sangia_1366x768.webp) |

---

## 4. Lenh Khoi Phuc An Toan (`Rollback`)

> Luu y: Migration `0084` chi them bang/cai dat moi (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`), khong pha huy du lieu cu nen hoan tac ma nguon khong can xoa bang D1.

```bash
git revert --no-commit 07713b0 4b6c075 11d842f 624137c
git commit -m "revert(release): rollback deal-hunter 07713b0 and theme/rag/ratchet fixes 4b6c075 to eff5f21"
```
