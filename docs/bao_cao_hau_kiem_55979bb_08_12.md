# Báo Cáo Đóng Trọn Hậu Kiểm Sau Build `55979bb` (`§1`–`§5`) — 08/12/2026

> **SHA Mã Nguồn Đã Triển Khai:** `80969b7` (`80969b736aae9b99c0e53c872d60a49d92c40177`, chuỗi 4 commit nguyên tử `58fd029 → a5d2c66 → 1f86788 → 80969b7`)  
> **Miền Sản Xuất Live:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (`fc48e2f5`, `123` files uploaded) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (`59f66a0e`, `123` files uploaded)  
> **Phạm Vi Bảo Toàn:** `0` migration schema D1 mới (`schema_migrations = 81/81`), `0` chỉnh sửa `apps/scamer/**` hay bảng D1 Scamer, giữ nguyên `key_system_master`, Cloudflare Secrets, `7/7` cờ Digital OFF & P2P Pilot OFF (`enabled=false, allow_create=false`), giữ Admin Portal & Seller Center ở song ngữ chuẩn `vi`/`en`, không đụng 2 chủ đề tách riêng (mô tả EN / K2 và xoay mật khẩu test cũ).  
> **Phản Biện Độc Lập Ngữ Cảnh Lạnh:** 2 vòng tại [`docs/cold_review_80969b7.md`](cold_review_80969b7.md) — đóng sạch toàn bộ 6 điểm P0–P2 (0 P0 / 3 P1 / 3 P2) và 3 điểm LOW (tổng 9 điểm) → **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 1. Nguyên Nhân Gốc Rễ (`Root Cause`)

1. **`§1` Rò rỉ tiếng Việt ở `zh/lo/th/ru` dù từ điển đã đủ `5,276` khóa:**
   - Các tiện ích thuần (`fulfillmentAndEscrowPolicy.ts`, `productCardPresenter.ts`, `productPackageUtils.ts`, `storeCategoryLocalization.ts`, `textUtils.ts`, `floatingNotification.ts`) và các component (`NewsView.tsx`, `NewsDetailModal.tsx`, `FloatingAnnouncement.tsx`, `Toast.tsx`, widget tài trợ/wishlist/coupon/shipping) vẫn kiểm tra nhị phân `language === 'en'` / `isEn`, đẩy `zh/lo/th/ru` về tiếng Việt. Ngoài ra, 6 hook `useMemo` ở `StoreView`, `ProductDetailModal` và `UniversalMallView` chỉ phụ thuộc `[..., language]` (thiếu `t`), gây đóng băng fallback tiếng Việt khi nạp lạnh chunk locale.
   - `lo.json` còn khoảng trắng vỡ chữ (`ຕະຫຼາດອຸດສາຫະ ກຳ`) và 33 cụm tiếng Anh sót ở hero/footer; `ru.json` dùng chữ Cyrillic hoa `0С` (`VietQR 0С`) và câu đếm tin vụng (`Показаны еще статьи ...`).
2. **`§2` & `§3` Khe hở định tuyến `/{zh,lo,th,ru}/admin|seller` & Metadata Edge SSR:**
   - `_worker.ts` loại trừ `/{zh,lo,th,ru}/admin|seller` khỏi SSR còn `App.tsx`/`sellerPortalTheme.ts` chỉ nhận `vi`/`en`, khiến gõ tay URL rơi về gian hàng; SSR dùng `brand.taglineEn` cho cả `zh/lo/th/ru`, trả `Content-Language` mã ngắn thay vì BCP-47 (`zh-CN`, `lo-LA`, `th-TH`, `ru-RU`), và `index.html:196-200` vẫn giữ 3 thẻ `<link>` Google Fonts + `availableLanguage` chỉ có 2 ngôn ngữ.
3. **`§4` & `§5` Các hạng mục tồn đọng D1/API/Admin & Cổng phát hành:**
   - Dòng sổ cái bóng ma `tx_1794059441134` (+2.000 Core, `07/11/2026`) làm KPI `DEPOSIT` bị cộng thừa thành `80.000` thay vì `78.000 Core` (trong khi chuỗi số dư thực `TX-MANUAL-97104172` `27 → 2027` → `tx_adj_1794063345090_bv0p2` `2027 → 72027` chứng minh số dư thật chưa từng cộng đúp).
   - `GET /api/platform-leads` chưa áp `WHERE status = ?` cho `COUNT(*)`; `/api/platform-leads/visibility` chưa có rate limit IP; `POST /api/platform-leads` thiếu validate định dạng/whitelist `package_type`; các route `/api/platform-leads*` thiếu `405` + `Allow`; `POST /api/telegram/miniapp-auth` thiếu trục rate limit theo bot & dùng bucket `'unknown'`; `st:cancel` nuốt lỗi `.catch(() => {})`; `sepay-credit.ts` đọc số dư trước batch thay vì nguyên tử trong batch.
   - Admin `#/dashboard` truyền `transactions.length = 10` thay vì `total = 67` vào chân widget Biến Động Số Dư; `#/platform-leads` đọc 3 lead demo cứng trong `dataService.ts` thay vì D1; `#/api-keys` chưa gắn huy hiệu `Tier-0 / Tier-1 / Tier-2` và âm thầm đổi sang `NEWS_FULL` ở single-mode; `#/members` đổi vai trò chưa gọi `PUT /api/admin/members/:id`; 3 tài liệu còn nhãn `"Suite #59 8/8"`; `run-release-verification.mjs` chưa nối trực tiếp `check:locale-parity` & `check:report-integrity`, và `lean_check.log` chưa in byte từng chunk locale.

---

## 2. File Đã Sửa Đổi & Tạo Mới (`61` Tệp Trong 4 Commit Nguyên Tử)

- **Commit `58fd029` — Slice 1 (`i18n-storefront`, `25` tệp):**
  - `src/locales/{vi,en,zh,lo,th,ru}.json` (`+85` khóa lá đối xứng `5,276 → 5,361`, sửa `lo.json` & `ru.json`).
  - `src/context/LanguageContext.tsx` (xuất `translateForLanguage`), `src/utils/{fulfillmentAndEscrowPolicy,productCardPresenter,productPackageUtils,storeCategoryLocalization,textUtils}.ts`, `src/types/floatingNotification.ts`.
  - `src/components/{FloatingAnnouncement,NewsView,NewsDetailModal,ProductDetailModal,StoreView,Toast}.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/shipping/ShippingTrackingModal.tsx`, `src/components/sponsored/{FeaturedStoresStrip,SponsoredSlotCard}.tsx`, `src/components/voucher/ShopeeCouponModal.tsx`, `src/components/wishlist/WishlistDrawerModal.tsx`. (Đã kiểm toán `MallFooter.tsx`: duy nhất 1 điểm render `<MallFooter` trong `UniversalMallView.tsx` [dòng `4599` tại HEAD], `0` `isEn`.)
- **Commit `a5d2c66` — Slice 2 (`edge-routing`, `7` tệp):**
  - `functions/_worker.ts`, `functions/services/html_security_headers.ts`, `src/App.tsx`, `src/components/seller/sellerPortalTheme.ts`, `index.html`, `src/index.css`, `public/_headers`.
- **Commit `1f86788` — Slice 3 (`backend-d1`, `9` tệp, gồm `2` tệp mới):**
  - `functions/services/d1_ip_rate_limit.ts` *(mới)*, `docs/sepay_ghost_reconcile_08_12.log` *(mới)*, `functions/api/platform-leads/{index,visibility,[id]}.ts`, `functions/api/telegram/miniapp-auth.ts`, `functions/services/seller_telegram_bot_service.ts`, `functions/api/admin/sepay-credit.ts`, `functions/api/admin/members/[id].ts`.
- **Commit `80969b7` — Slice 4 (`admin-gates`, `20` tệp, gồm `2` tệp mới):**
  - `src/shared/apiScopeTiers.ts` *(mới)*, `scripts/tests/test_post_55979bb_full_closure.ts` *(mới — Suite `#62`)*, `src/admin/components/RecentBalanceChangesWidget.tsx`, `src/admin/modules/{ApiKeysModule,DashboardModule,MembersModule,PlatformLeadsModule}.tsx`, `src/admin/services/adminDataService.ts`, `src/services/dataService.ts`, `scripts/{check-lean-budgets.cjs,extract-release-metrics.mjs,run-release-verification.mjs}`, `scripts/tests/{cdp_verify_post_210a396.mjs,test_post_210a396_and_tg_wave2.ts,test_storefront_6_languages.ts}`, `package.json`, `CHANGELOG.md`, `docs/bao_cao_api_quan_tri_va_api_ca_nhan_08_12.md`, `docs/bao_cao_goi1_6_ngon_ngu_storefront_08_12.md`, `docs/cold_review_a242eba.md`.

---

## 3. Kiểm Thử Đã Chạy (`Tests Executed`)

1. **Đối soát D1 Production (`§4a`, Phương án A — không xóa cứng):** Thực thi 1 batch nguyên tử qua `wrangler d1 execute 47webdanganh --remote --file` (`tx_1794059441134`: `COMPLETED → DUPLICATE_GHOST` + ghi `security_logs` `sec_reconcile_ghost_tx_1794059441134`) và xác minh chỉ đọc → [`docs/sepay_ghost_reconcile_08_12.log`](sepay_ghost_reconcile_08_12.log).
2. **Phản biện độc lập ngữ cảnh lạnh (`§5a`):** 2 vòng độc lập bởi `cold-reviewer` → [`docs/cold_review_80969b7.md`](cold_review_80969b7.md).
3. **10-Gate Clean-Worktree Verification (`§4p, §4s, §5b, §5c`):**
   `node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch> --export-dist dist --manifest-out <scratch>/manifest.json` → [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/lean_check.log`](lean_check.log).
4. **Triển khai gói đã xác minh & Trích xuất số liệu chính xác (`Build-Once`):**
   `cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest.json --log-file docs/deploy_all_80969b7.log"` + `node scripts/extract-release-metrics.mjs 80969b7 --write --require-exact` → [`docs/deploy_all_80969b7.log`](deploy_all_80969b7.log), [`docs/release_metrics_80969b7.json`](release_metrics_80969b7.json).
5. **Kiểm chứng Live HTTP, Bảo mật, SSR 6 ngôn ngữ, Redirect 302, Chính sách & Trình duyệt thực CDP (`§1, §2, §3, §4t, §5e`):**
   - `node scripts/verify-pages-release.mjs 80969b7 --log-file docs/verify_pages_release_80969b7.log`
   - `node scripts/run-live-security-probes.mjs 80969b7` → [`docs/live_security_probes_80969b7.log`](live_security_probes_80969b7.log)
   - `node scripts/verify-policy-links.mjs --expected-sha=80969b7` → [`docs/verify_policy_links_80969b7.log`](verify_policy_links_80969b7.log)
   - Kiểm chứng 26 tuyến SSR 6 ngôn ngữ, `302` `/{zh,lo,th,ru}/admin|seller`, chỉ đọc `/en/admin` miền shop & hợp đồng API `405`/`400` → [`docs/live_6lang_ssr_verify_80969b7.log`](live_6lang_ssr_verify_80969b7.log)
   - Kiểm chứng Headless Chrome CDP thực tế (`1366×768` & `390×844`) trên `/zh/`, `/lo/`, `/ru/`, `/ru/news`, `/{zh,lo,th,ru}/store` (thẻ, chip danh mục, bấm mở `ProductDetailModal`, `FloatingAnnouncement` phiên sạch), chỉ đọc `/en/admin` miền shop → [`docs/visual_cdp_post_55979bb_80969b7.log`](visual_cdp_post_55979bb_80969b7.log) & 14 ảnh WebP tại [`docs/visual_evidence/post_55979bb_08_12/`](visual_evidence/post_55979bb_08_12/).

---

## 4. Kết Quả Thực Tế Đo Được (`Verified Proof`)

> Mọi con số dưới đây được trích nguyên văn từ [`docs/release_metrics_80969b7.json`](release_metrics_80969b7.json) và các tệp log UTF-8 đã commit trong `docs/`.

### A. 10 Cổng Kiểm Chứng Clean-Worktree (`DIRTY_FILES=0`, `10/10` PASS, `0` skipped)
- **Pass 1 (`tsc_check_success.log`):** `PASS1_EXIT=0` (`0` lỗi).
- **Pass 2 (`tsc_full_check.log`):** **`1,565`** lỗi (`<= 1,566`, `deltaVsCurrentBaseline = -36` so với trần cứng `1,601`, **`diffBaseSha = "55979bb"`**, `checkedChangedTsFiles = 42`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`, `canRatchetDown = true`, hạ chuẩn `scripts/tsc-baseline.json` từ `1,566 → 1,565`).
- **Rule 10 (`rule10_secrets_check.log`):** `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0`.
- **i18n (`i18n_check.log`):** `I18N_EXIT=0` (`77/77` tệp, `5,361/5,361` khóa, `0` chuỗi tiếng Việt ghi cứng).
- **Locale Parity (`locale_parity_check.log` — `§5b`):** `LOCALE_PARITY_EXIT=0` (`5,361/5,361` khóa lá trên cả `6/6` ngôn ngữ `vi, en, zh, lo, th, ru`, `0` thiếu/thừa/rỗng/lệch `{placeholder}`).
- **Lean Guard & Bảng Byte 8 Chunk (`lean_check.log` — `§5c`, `9/9 PASS`, `leanMatchesDeployExact = true`):**

| Chunk | Tên Tệp Đã Build | Kích Thước (Bytes) | Kích Thước (KiB) | SHA-256 (16 ký tự đầu) |
| :--- | :--- | ---: | ---: | :--- |
| `index` | `index-gFJSmjLx.js` | `162,039` | `158.24` | `d527aa57b26cf6c1` |
| `AdminApp` | `AdminApp-CcCrmLQn.js` | `257,200` | `251.17` | `20f3367b59cc349c` *(dư `348.83 KiB` / `357,200 B` < 600 KiB)* |
| `locale-vi` | `locale-vi-giTwMffR.js` | `306,398` | `299.22` | `bf1807bc5a993f39` |
| `locale-en` | `locale-en-b61lSYGX.js` | `256,233` | `250.23` | `a7c66b7d90fb8b6e` |
| `zh` | `zh-DihGR76p.js` | `252,969` | `247.04` | `d07502c7e6faf862` |
| `lo` | `lo-Itis8EJv.js` | `517,277` | `505.15` | `e570165e9021daa6` |
| `th` | `th-CJCLtffQ.js` | `541,961` | `529.26` | `287945638958f82d` |
| `ru` | `ru-CEL3Whdn.js` | `450,692` | `440.13` | `81e64f59aa80afd1` |
| `_worker.js` | `dist/_worker.js` | `7,884,000` | `7.52 MiB` | `32bb853a4efdb71f` *(<= 10 MiB)* |
| `dist/` | `2,587` files | `77,136,498` | `73.56 MiB` | Manifest `4ac6e8f97aa3817c` *(<= 85 MiB)* |

- **Full Test Suite (`test_suite_full.log`):** **`62/62`** bộ PASS (`306` `✅` + `22` `✓` = `328` pass markers, `0` failed; gồm **Suite `#62`** `10/10 PASS`, Suite `#61` `7/7 PASS`, Suite `#60` `17/17 PASS`, Suite `#59` `11/11 PASS`, guardrails `8/8 PASS`).
- **Cart Risk Browser (`cart_risk_browser.log`):** `CART_BROWSER_EXIT=0` (PASS).
- **Report Integrity (`report_integrity_check.log` — `§4p`):** `REPORT_INTEGRITY_EXIT=0` (PASS).
- **UTF-8 Log Guard (`utf8_log_guard.log`):** `UTF8_LOG_GUARD_EXIT=0` (`11/11` scratch, `119/119` lúc deploy, `0` failed, `selfLogEncoding = UTF-8`).

### B. Đối Soát D1 SePay (`§4a`), Deploy Dual-Pages, Live HTTP Security Probes & Chrome CDP
- **Đối soát D1 (`docs/sepay_ghost_reconcile_08_12.log`):** `success = true` (`4` queries, `changes = 2`, `rows_written = 3`). KPI `kpi_completed_deposit_sum`: **`80000 → 78000`**; `kpi_completed_rows`: `67 → 66`; `wallet_transactions_total_rows`: **`67 → 67`** (`0` xóa cứng); `reconcile_audit_rows`: `0 → 1` (`sec_reconcile_ghost_tx_1794059441134`). Chuỗi đối chiếu cho Koda: `TX-MANUAL-97104172` (`27 → 2027`, `COMPLETED`, `2026-11-07 13:50:40`) ➔ `tx_adj_1794063345090_bv0p2` (`+70000`, **`2027 → 72027`**, `COMPLETED`, `2026-11-07T14:55:45.090Z`).
- **Deploy Dual-Pages (`docs/deploy_all_80969b7.log`):** `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,587/2,587`, `digest=4ac6e8f97aa3817c...`), `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `fc48e2f5` (`123` uploaded), Admin `59f66a0e` (`123` uploaded), `DEPLOY_ALL_EXIT=0`.
- **Production Pages Release (`docs/verify_pages_release_80969b7.log`):** `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=80969b7` cả 2 miền, `shop_d1_ms: 6–6 ms [6,6,6,6,6]`, `admin_d1_ms: 7–8 ms [7,8,8,7,8]`, Queue `/health` `200`, `36/36` tuyến chính sách `200 OK` (`docs/verify_policy_links_80969b7.log`).
- **Live HTTP Security Probes (`docs/live_security_probes_80969b7.log` — `§5e`):** `SHOP_X_BUILD_ID=80969b7`, `ADMIN_X_BUILD_ID=80969b7`, **`PROBES_PASSED=8/8`**, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
- **Live 6-Lang SSR, 302 Redirects, Read-Only `/en/admin` & API 405/400 (`docs/live_6lang_ssr_verify_80969b7.log`):** `26/26 PASS` (`LIVE_6LANG_SSR_VERIFY_EXIT=0`):
  - `13/13` tuyến SSR `200 OK` đúng BCP-47 `Content-Language` (`vi-VN`, `en-US`, `zh-CN`, `lo-LA`, `th-TH`, `ru-RU`), `<title>` & `<meta description>` bản địa hóa, `7/7` `hreflang`, `0` Google Fonts (`index.html` + CSP), `availableLanguage` 6 ngôn ngữ.
  - `8/8` tuyến `/{zh,lo,th,ru}/admin*` & `/{zh,lo,th,ru}/{seller|ban-hang|seller-center}*` trả **`302`** + `Cache-Control: no-store` + `X-Robots-Tag: noindex` về `/en/admin*` và `/en/seller*` (giữ query).
  - `1/1` `/en/admin` miền shop (chỉ đọc HTTP): `200 OK`, `X-Build-Id=80969b7`, `Content-Language=en-US`, `html.lang=en`, `0` Google Fonts.
  - `4/4` API `/api/platform-leads*`: `405` đúng header `Allow` (`index`, `visibility`, `:id`) và `POST` trả `400 INVALID_FULL_NAME` trước khi ghi D1.
- **Live Headless Chrome CDP (`docs/visual_cdp_post_55979bb_80969b7.log` — `17/17 PASS`, `PROBES_FAILED=0`, `VISUAL_CDP_POST_55979BB_EXIT=0`, `14` ảnh WebP `17.64–87.36 KiB` `<= 350 KB` tại [`docs/visual_evidence/post_55979bb_08_12/`](visual_evidence/post_55979bb_08_12/)):**
  - `/zh/` (`1366×768`): `overflowPx=0`, `brokenImgs=0/10`, `consoleErrors=0`, `viLeaks=[]`, popup phiên sạch `FloatingAnnouncement` hiển thị 100% tiếng Trung (`"新通知 / 🎁 欢迎来到 Pine Universal Mall..."`).
  - `/lo/` (`1366×768`): `brokenSpacing=false` (`0` khoảng trắng lỗi `ອຸດສາຫະ ກຳ`), `enLeftovers=[]` ở hero & footer, `viLeaks=[]`, `overflowPx=0`, `brokenImgs=0/10`.
  - `/ru/` & `/ru/news` (`1366×768`): `bad0C=false`, `good0c=true` (`VietQR 0 с`), `awkwardOld=false`, `naturalNew=true` (`Показаны статьи ...`), `viLeaks=[]`.
  - `/zh/store`, `/lo/store`, `/th/store`, `/ru/store` (`1366×768` & `390×844` + bấm mở `ProductDetailModal`): đủ `9/9` chip lọc danh mục đã dịch chuẩn, `ProductDetailModal` mở thành công (`open=true`) với **`0` chuỗi tiếng Việt rò rỉ**, `overflowPx=0`, `brokenImgs=0`, `consoleErrors=0`.
  - `/en/admin` miền shop (`1366×768`, **CHỈ ĐỌC DOM — không điền/submit form**, `§4t`): `pathname=/en/admin`, `htmlLang=en`, `hasLoginInput=true`, `overflowPx=0`, `consoleErrors=0` (`live_shop_en_admin_readonly_1366x768.webp`, `17.64 KiB`).
- **Giới hạn kiểm chứng live trung thực (Admin Authenticated UI trên `https://admin-universal-mall.pages.dev`):**
  - Đã xác nhận trang đích `https://admin-universal-mall.pages.dev/admin#/dashboard` tải sạch (`hasTurnstile=false`, `hasPasswordInput=true`, `X-Build-Id=80969b7`, `AdminApp-CcCrmLQn.js` khớp manifest).
  - Tuy nhiên lời gọi đăng nhập bằng bộ thông tin thử cục bộ trả `HTTP 400 (LOGIN_FAILED)` (không cố vượt xác thực hay đoán mật khẩu). Do đó 4 màn hình sau đăng nhập trên live Admin (`#/dashboard` `78.000 Core` + `67 biến động`, `#/platform-leads` `0` demo lead, `#/api-keys` huy hiệu `Tier-0/1/2`, `#/members` modal đổi vai trò D1) **chưa được kiểm chứng trực tiếp bằng phiên đăng nhập live** — đã được kiểm chứng tự động ở tầng D1 thật (`docs/sepay_ghost_reconcile_08_12.log`) và hợp đồng mã nguồn/unit test (`Suite #62` `10/10 PASS`, `Suite #60` `17/17 PASS`).

---

## 5. Commit IDs & Thông Điệp

- `58fd029` — `feat(i18n): localize storefront policies, cards, chips, popups & 6-lang dicts (§1, §3d, §4k)`
- `a5d2c66` — `fix(edge): redirect extra-lang admin/seller routes, localize SSR tags & drop Google Fonts (§2, §3a-c)`
- `1f86788` — `fix(api): harden platform-leads, miniapp-auth dual rate limits, atomic sepay-credit & D1 reconcile (§4a,c,e,f,h,i,j,m,r)`
- `80969b7` — `feat(admin): add Tier-0/1/2 chips, D1 leads/roles, 10-gate verification & Suite #62 (§4d,g,l-q,s, §5b-d)` *(SHA sản xuất đã kiểm định & triển khai)*
- Commit tài liệu & bằng chứng phát hành `[skip ci]` ngay sau `80969b7` (ghi nhận `docs/cold_review_80969b7.md`, báo cáo này, bộ log UTF-8, `CHANGELOG.md`, `KNOWN_ISSUES.md` và `scripts/tsc-baseline.json` `1,566 → 1,565`).

---

## 6. Lệnh Khôi Phục (`Rollback`)

- **Đợt phát hành có `0` migration schema D1 mới (`schema_migrations = 81/81`):**
  1. **Hoàn tác mã nguồn & triển khai lại bản trước (`55979bb`):**
     ```powershell
     git revert --no-commit 80969b7 1f86788 a5d2c66 58fd029
     git commit -m "revert: rollback post-55979bb closure (58fd029..80969b7)"
     git push origin main
     cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
     ```
     *(Hoặc chọn rollback 1-click về deployment `c0c1a92b` / `5fa7bf36` của `55979bb` trên Cloudflare Pages Dashboard.)*
  2. **Hoàn tác riêng dòng đối soát SePay lịch sử `§4(a)` (chỉ chạy nếu muốn đưa `tx_1794059441134` lại `COMPLETED`):**
     ```sql
     UPDATE wallet_transactions
     SET status = 'COMPLETED'
     WHERE id = 'tx_1794059441134' AND status = 'DUPLICATE_GHOST';
     ```
     *(Thực thi qua file SQL + `wrangler d1 execute 47webdanganh --remote --file=...`.)*
