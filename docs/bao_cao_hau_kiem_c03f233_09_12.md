# Bao Cao Hau Kiem Sau `c03f233` (4 Hang Muc `§2`–`§5`: Doi Ngon Ngu Mang Cham, Log Ratchet TSC Theo Commit, Tong Log Giam Sat & Dong Nhat Theme 6 Ngon Ngu) — Universal Mall (`eff5f21`, 09/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuoi commit code/test**: `09c3c5f` → `8f08c1a` → **`eff5f21`** (`HEAD` phat hanh da trien khai live dong thoi tren `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> **Bang chung dem may & kiem chung**: [`docs/release_metrics_eff5f21.json`](release_metrics_eff5f21.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_eff5f21.md`](cold_review_eff5f21.md) · [`docs/tsc_ratchet_eff5f21.log`](tsc_ratchet_eff5f21.log) · [`docs/log_hygiene_eff5f21.log`](log_hygiene_eff5f21.log) · [`docs/deploy_all_eff5f21.log`](deploy_all_eff5f21.log) · [`docs/verify_pages_release_eff5f21.log`](verify_pages_release_eff5f21.log) · [`docs/live_security_probes_eff5f21.log`](live_security_probes_eff5f21.log) · [`docs/browser_qa_eff5f21.log`](browser_qa_eff5f21.log).

---

## 1. Bang Doi Chieu Khep Kin Toan Bo 4 Hang Muc (`§2`–`§5`)

| Muc | Nguyen Nhan Goc Re | Ban Va Da Trien Khai & Bang Chung | Trang Thai |
| :--- | :--- | :--- | :--- |
| **§2 (INFO-2)** | `LanguageContext.tsx` dung `Promise.race(..., setTimeout(1500))` roi van goi `commitLangSwitch()`/`commitUrlSync()` khi chunk chua ve → chop tieng Viet ngan tren mang cham >1,5s | Tang nguong chan tren trang thai ban `IN_APP_LOCALE_SWITCH_TIMEOUT_MS = 8000` va **hoan han commit cho toi khi `loadedDict && isLocaleChunkLoaded(targetLang)`** tren ca `setLanguage` lan `syncLanguageFromUrl` (kem `pendingSwitchTimerRef` doi chieu dung danh tinh timer + `aria-busy` o `LanguageSelector`). Live CDP tri hoan chunk `th-*.js` `2200ms` khi bam chuyen `/zh/ → TH` xac nhan **`midSamplesViFlash = 0`** o `600ms/1200ms/1750ms` va chuyen nguyen tu sang `/th/` khi chunk ve. | **CLOSED** |
| **§3 (INFO-4)** | `npm run tsc:ratchet` truoc day chi in JSON ra terminal khi ha tran va khong xuat log kiem toan rieng cho tung commit code trong vong | Nang cap [`scripts/update-tsc-baseline.mjs`](../scripts/update-tsc-baseline.mjs) them `--verify-only`, `--write-log`, `--log-file`, `--base-sha`, rao crash `tsc`, `inBaseline=`, ve sinh duong dan qua `formatLogPathLabel` va them script `npm run tsc:ratchet:log`. Xuat & commit [`docs/tsc_ratchet_eff5f21.log`](tsc_ratchet_eff5f21.log) ghi day du **5 commit** (`640b8a0..eff5f21`) va bang **9/9 file TS/TSX** thay doi (`delta=+0`, `1564 <= 1564`, `PER_FILE_DIFF_ZERO_PASSED=true`). | **CLOSED** |
| **§4 (INFO-5)** | So tong `134/134` log giam sat truoc day chi chay ra stdout sau deploy, chua ghi truc tiep vao mot tep log committed trong `docs/` | Mo rong `MONITORED_RE` trong [`scripts/check-docs-logs-utf8.mjs`](../scripts/check-docs-logs-utf8.mjs) phu du `browser_qa_`, `live_security_probes_`, `ai_logs_pre0082_count_`, `tsc_ratchet_`, `log_hygiene_`, them co `--sha <sha>`, kiem ve sinh ca chinh file `--log-file` xuat ra va in truc tiep `MONITORED_TOTAL_CHECKED` + `HYGIENE_STRICT_CHECKED` + `UTF8_LOG_GUARD_EXIT=0`. Xuat & commit [`docs/log_hygiene_eff5f21.log`](log_hygiene_eff5f21.log) in thang **`checked=151, failed=0`** (`HYGIENE_STRICT_CHECKED=20`, `sha=eff5f21`). | **CLOSED** |
| **§5 (Theme 6 Ngon Ngu)** | `App.tsx:508` khoi tao `useState(true)` (toi), tach roi voi `UniversalMallView` (`isShopeeDark`), thieu dong bo 2 chieu `THEME_UPDATED`/`storage`, va `SellerPortalApp` khong dong bo lop `light` (gay lech theme giua cac tab/ngon ngu nhu `/zh/` vs `/lo/`, `/th/`, `/ru/`, `/en/`) | Dung SSOT [`src/utils/storefrontTheme.ts`](../src/utils/storefrontTheme.ts) mac dinh **Sang (`light`) dong nhat tren ca 6 ngon ngu** (khong phu thuoc locale, chi toi khi nguoi dung chu dong chon), dong bo `html.classList` (`light`/`dark`) + `<meta name="color-scheme">` + CSS `:root:has(> head > meta[name="color-scheme"][content="light"|"dark"])` (giu `0` `.style.*` trong `index.html` theo CSP §4(d1)), dong bo same-tab/cross-tab (`STOREFRONT_THEME_EVENT` + `THEME_UPDATED` + `storage`/`localStorage.clear()`), dong thoi co lap hoan toan Admin (`pine_theme`) va Seller Portal (`allow_dark_mode=false`). Live CDP xac nhan **12/12 PASS** (ca 6 ngon ngu duoi OS Dark lan OS Light deu `light`, `mallBg=rgb(245, 245, 245)`). | **CLOSED** |

> **Ghi chu ky thuat ve `/agent-desktop` tren moi truong Windows khong tuong tac**: Da doc du skill `agent-desktop` va `agent-desktop-windows`, chay `agent-desktop.cmd version` (`1.4.0`) & `agent-desktop.cmd status` (`permissions.accessibility=granted`, `state_root_privacy.ok=true`). Tuy nhien lenh `agent-desktop.cmd list-windows` (headless) tra `INTERNAL: EnumWindows failed to enumerate top-level windows` — dung ca bien da ghi ro trong `agent-desktop-windows/SKILL.md` (tien trinh nen chay ngoai phien desktop tuong tac `WinSta0\Default`, tuan thu nghiem quy tac khong ep `--headed`). Toan bo kiem chung giao dien live da duoc thuc hien truc tiep bang Headless Chrome CDP sach co bang chung log & anh WebP duoi day.

---

## 2. Ra Soat Doi Khang Cold-Context (3 Vong → `SIGN_OFF: PASS`)

Toan bo lich su kiem toan ngu canh lanh duoc luu tai [`docs/cold_review_eff5f21.md`](cold_review_eff5f21.md):
- **Tong phat hien qua 1 vong can khac phuc (`R1`, dem may)**: **4 diem P0–P2 (`0 P0 / 1 P1 / 3 P2`) + 4 diem LOW = 8 tong** — **8/8 da va sach** tai `8f08c1a`.
- **Vong 2 (`8f08c1a`) & Vong 3 (`eff5f21`)**: Chot **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 3. Ket Qua Kiem Chung 10 Cong Clean-Worktree, Trien Khai & Hau Kiem Live (`eff5f21`)

So lieu trich xuat nguyen van tu [`docs/release_metrics_eff5f21.json`](release_metrics_eff5f21.json) va cac tep log UTF-8 sach da commit:

| Hang Muc | Ket Qua Thuc Te (`eff5f21`) | Tep Bang Chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Ratchet Log** | `tscPass1=0`; **`tscPass2=1,564 <= 1,564`** (`delta=-37` vs `1,601`, `diffBaseSha="640b8a0"`, **`checkedChangedTsFiles=9`**, `perFileDiffZeroPassed=true`, `0` regressions, `canRatchetDown=false`) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_eff5f21.log`](tsc_ratchet_eff5f21.log) |
| **Rule 10 / i18n / 6-Lang / Hygiene** | `check:rule10=0`; `check:i18n=0` (`80/80` file UI); `check:locale-parity=0` (`5,440/5,440 × 6`); `check:report-integrity=0`; log hygiene truc tiep **`checked=151, failed=0`** (`HYGIENE_STRICT_CHECKED=20`, `sha=eff5f21`, `0` ANSI, `0` host path) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`log_hygiene_eff5f21.log`](log_hygiene_eff5f21.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-DnQ5zTtt.js = 162,788 B (158.97 KiB)`, **`AdminApp-Bw0Ovp1R.js = 259,040 B (252.97 KiB < 600 KiB`, du `347.03 KiB`)**, **`_worker.js = 8,058,921 B (7.69 MiB <= 10 MiB)`**, `dist = 2,589 files / 77,398,707 B (73.81 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_eff5f21.json`](release_metrics_eff5f21.json) |
| **Full Regression Suites** | **`65/65` bo PASS** (`318` `✅` + `22` `✓` = `340` pass markers, `0` failed; gom **Suite `#65` `12/12 PASS`** & **CSP Suite `19/19 PASS`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Dual Pages Deploy & D1 `83/83`** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=8572031caf79dbf4...`), `D1_MIGRATE_VERIFY_EXIT=0` (`83/83`), Shop `87a5db0b` (`118` files), Admin `ea31a4e4` (`118` files), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_eff5f21.log`](deploy_all_eff5f21.log) |
| **Live Pages & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=eff5f21`, `shop_d1_ms: 13–25 ms [18,17,14,13,25]`, `admin_d1_ms: 6–10 ms [8,6,6,7,10]`); live probes PASS **`8/8`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_eff5f21.log`](verify_pages_release_eff5f21.log), [`live_security_probes_eff5f21.log`](live_security_probes_eff5f21.log) |
| **Live 6-Locale Theme & Slow-Switch CDP (`1366×768`)** | **`BROWSER_QA_EXIT=0`**: **12/12** locale × OS-scheme (`vi/en/zh/lo/th/ru` × `dark`/`light`) dong nhat 100% theme Sang (`html.light`, `meta color-scheme=light`, `mallBg=rgb(245, 245, 245)`, `viFlashHits=0`, `overflowPx=0`, `0` anh vo); chuyen ngon ngu `/zh/ → TH` co tre mang **`2200ms`** (`>1500ms` cu) giu nguyen tieng Trung (`ariaBusy=true`, **`midSamplesViFlash=0`**) roi nhay nguyen tu sang `/th/` (`0` loi console) | [`browser_qa_eff5f21.log`](browser_qa_eff5f21.log), [`live_eff5f21_zh_light_1366x768.webp`](visual_evidence/post_c03f233_09_12/live_eff5f21_zh_light_1366x768.webp), [`live_eff5f21_th_slow_switch_1366x768.webp`](visual_evidence/post_c03f233_09_12/live_eff5f21_th_slow_switch_1366x768.webp) |

---

## 4. Lenh Khoi Phuc An Toan (`Rollback`)

```bash
git revert --no-commit eff5f21 8f08c1a 09c3c5f
git commit -m "revert(audit): rollback post-c03f233 INFO-2/4/5 and storefront theme SSOT to c03f233"
```
