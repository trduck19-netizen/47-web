# Bao Cao Trien Khai Tron Goi: 10 Danh Muc So SSOT (`5×2`), Co Quoc Gia Thanh Toan SVG Ben Ngoai San, Nang Cap Co SVG `LanguageSelector` & Migration D1 `0109` (`v1.2 Final`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat:** `16/12/2026`
- **Ke hoach goc:** [`docs/KE_HOACH_DANH_MUC_SO_VA_QUOC_GIA_THANH_TOAN_16_12.md`](KE_HOACH_DANH_MUC_SO_VA_QUOC_GIA_THANH_TOAN_16_12.md) (`v1.2 Final`)
- **Commit code cuoi da kiem chung & trien khai:** `31c5faf0` (`31c5faf003a54e94a946811eb2338d8d5b785045`)
- **Mien san xuat da trien khai dong bo:**
  - Web Khach: `https://universal-mall-shop.pages.dev` (Preview: `https://9da841f2.universal-mall-shop.pages.dev`, `X-Build-Id=31c5faf0`)
  - Web Quan Tri: `https://admin-universal-mall.pages.dev` (Preview: `https://ec4840b5.admin-universal-mall.pages.dev`, `X-Build-Id=31c5faf0`)
- **Trang thai nghiem thu:** **10/10 Cong Clean-Worktree PASS (`0` skipped, `DIRTY_FILES=0`) · `109/109` Suites PASS (`571` pass markers) · D1 `109/109` (`has_0109=true`) · Cold Review `SIGN_OFF: PASS` (`0 P0 / 0 P1 / 0 P2`) · Visual QA `5/5` WebP `VISUAL_INSPECTION: PASS` · Rule 15 `` `$0` `` (`0` goi npm moi, `0` CDN ngoai, `0` binding Cloudflare tra phi)**

---

## 1. Nguyen Nhan Goc Re & Pham Vi Trien Khai (5 Quyet Dinh & 6 Rang Buoc Cung `v1.2 Final`)

1. **Chuan hoa 10 Danh Muc So SSOT (`5×2` Desktop / `2×5` Mobile) + Nut `Tat ca`**:
   - Truoc dot nay, luoi danh muc ngoai san tron lan danh muc vat ly va thieu mot nguon chan ly duy nhat thuan TypeScript giua Frontend, API san pham Seller va SEO.
   - Da chuan hoa 10 danh muc san pham so (`software-keys`, `ai-tools`, `agent-resources`, `code-templates`, `work-templates`, `design-media`, `ebooks-courses`, `vouchers-cards`, `tickets-vip`, `other-digital`, gop The game/Giftcode vao `vouchers-cards`) trong [`src/config/digitalCategories.ts`](../src/config/digitalCategories.ts) (`0` import React/DOM), an mac dinh 3 danh muc vat ly cu (`Thoi trang`, `My pham`, `Thiet bi so`) trong Admin, giu nguyen `LEGACY_CATEGORY_ALIAS_MAP` cho san pham D1 cu va chan khong lam lot hang vat ly cu (`home_living`/`food_grocery`/`other`) vao `other-digital`.
2. **Inline SVG Flag `< 4 KiB` (`0 npm`, `0` CDN ngoai) cho Ca Co Quoc Gia Thanh Toan lan `LanguageSelector`**:
   - Windows khong hien thi mau cho ky tu co emoji Unicode (roi ve chu xam `US`/`VN`). Da xay dung [`src/components/common/CountryFlagSvg.tsx`](../src/components/common/CountryFlagSvg.tsx) (`4,072 B < 4 KiB` ma nguon tho; ho tro `22` quoc gia + `EU` + `GLOBAL`, vien tuong phan ro tren nen sang/toi, chuan `aria-hidden="true"` vs `role="img"`) va nang cap dong bo [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx) cho ca 6 ngon ngu (`US`, `CN`, `TH`, `VN`, `LA`, `RU`).
3. **Soft-Boost theo `CF-IPCountry` (`$0`), Loc Cung Theo Y Muon & Pre-Select Cong Thanh Toan**:
   - Edge SSR (`functions/services/geo_language_service.ts` & `functions/_worker.ts`) tiem `window.__WCG_GEO__` (loc nghiem ngat `/^[A-Z]{2}$/`, loai `'XX'`/`'T1' → null`, anh xa `EUROZONE_ISO_SET → 'EU'`) kem **khoa chong HTML Cache Poisoning `$0`**: phan manh `?__geo=` tren ca 2 khoi `cfCache` va bat buoc `Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` + `Vary: CF-IPCountry, Cookie`.
   - Tuyet doi **khong** dua `CF-IPCountry` vao JSON cong khai `/api/sync-lite`.
   - Khach moi vao san mac dinh xem `Tat ca quoc gia` (uu tien mem san pham ho tro khu vuc khach); chi loc cung khi khach bam chon la co (ben qua `F5` nho mien tru `wcg_buyer_payment_country_v1` khoi vong doi tien to `wcg_ → pine_` cua `index.html`) va tu chon san cong thanh toan khop trong `ProductCheckoutModal` & `CartDrawerModal`.
4. **Chong Treo Co Gia (`MANUAL`), Tinh Theo `payeeSellerId` & An Co Tren `EXTERNAL_LINK`**:
   - `PUT /api/seller/payment-country` bat buoc `OWNER` + `MEMBER_SESSION` (chan `wcg_sk_*`/`wcg_ai_usr_*` voi `403 INTERACTIVE_SESSION_REQUIRED`), kiem Auth `401/403` truoc `admin_lock` (`ISSUE-424`), va chan cung `HTTP 400 PAYMENT_COUNTRY_GATEWAY_REQUIRED` kem goi y mo cong neu `payeeSellerId` chua bat cong noi dia/tien te khop dung quoc gia ghim (tuyet doi cam muon Crypto/x402 toan cau xac thuc co noi dia).
   - Neu ve sau shop tat cong hoac bi Admin khoa (`POST /api/admin/sellers/:id/payment-country-lock`), tang hien thi tu dong roi ve `AUTO`.
   - San pham ban lai lien shop (`SUPPLIER_DIRECT`/`RESELLER_DIRECT`) tinh co theo dung `payeeSellerId` (ca tren `/api/sync-lite` lan `/api/stores/:slug`, khoa co UQR khi doi tac tam ngung); san pham `EXTERNAL_LINK` luon an co (`null`).
5. **Bao Toan Toan Bo 6 Rang Buoc Ky Thuat Cung**:
   - `th-CaTs5ft3.js`: **`648.49 KiB < 650 KiB`** (`+0 B` trong `src/locales/*.json`; 100% khoa moi dat vao 18 goi luoi `src/locales/packs/{storefront,seller,admin-ops}-{vi,en,zh,th,lo,ru}.json`, ten 22 quoc gia dung `Intl.DisplayNames`).
   - `functions/_worker.ts`: **`3,550 <= 3,600`** dong (`+0` route, 2 endpoint moi gan vao `functions/routes/seller_gateways_routes.ts`).
   - `dist/_worker.js`: **`7,532,847 B` (`7.18 MiB`)**, chi tang **`+14,981 B` (`+14.63 KiB <= 15.00 KiB`)** so voi moc `a384d728` (`7,517,866 B`) nho tach `src/config/sellerProductSanitizers.ts`, `/*#__PURE__*/` va hop nhat `invalidateSellerPaymentCountryCache`.
   - `ALL_SELLER_TABS.length === 17` giu nguyen (`SellerPaymentCountryCard` nhung trong `SellerSepayManager.tsx`).
   - `Pine Game Store` (`sel_1796908804351_w5l85`) nguyen ven `ACTIVE`, `0` thao tac thu nghiem tren gian hang nay.

---

## 2. Danh Sach Tep Da Tao / Sua Doi

| Nhom | Tep Chinh | Vai Tro |
| :--- | :--- | :--- |
| **SSOT & SVG Flag** | `src/config/digitalCategories.ts`, `src/config/sellerProductSanitizers.ts`, `src/components/common/CountryFlagSvg.tsx` | 10 danh muc so thuan TS + alias map; tach sanitizer chong phinh `_worker.js`; co SVG noi sinh `< 4 KiB` (`22` nuoc + `EU` + `GLOBAL`). |
| **Migration `0109` (Bo 3 D1)** | `functions/migrations/0109_digital_categories_and_payment_country_v1.sql`, `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs` | Them `payment_country_mode`, `payment_country_override`, `payment_country_admin_locked`, `payment_country_locked_reason` + chi muc tren `sellers` va dong bo xac minh tu dong `109/109`. |
| **Backend & Edge SSR** | `functions/services/payment_country_service.ts`, `functions/services/geo_language_service.ts`, `functions/api/seller/payment-country.ts`, `functions/api/admin/sellers/[id]/payment-country-lock.ts`, `functions/routes/seller_gateways_routes.ts`, `functions/_worker.ts`, `functions/services/d1_service.ts`, `functions/api/sync-lite.ts`, `functions/api/stores/[slug]/index.ts`, `functions/api/seller/products/{index,[id]}.ts`, `functions/api/seller/{sepay,momo,crypto,alipay,qr-gateways}/*` | Danh gia co chong treo gia theo `payeeSellerId` + `EUROZONE_ISO_SET → EU`; `O(1)` batch Map chong N+1 D1; `window.__WCG_GEO__` + khoa chong Cache Poisoning `$0`; lam moi `catalog_epoch` & Edge cache tuc thi. |
| **Storefront UI** | `src/utils/paymentCountryClient.ts`, `src/components/common/PaymentCountryBadge.tsx`, `src/components/LanguageSelector.tsx`, `src/components/ProductCard.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/StoreView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductCheckoutModal.tsx`, `src/components/cart/CartDrawerModal.tsx`, `src/types/game.ts`, `src/config/homepageSections*.ts`, `src/config/sellerIndustries.ts`, `src/data/industryPresets.ts`, `index.html` | Luoi 10 danh muc `5×2`/`2×5` + phu de 10 danh muc so + nut `Tat ca`; thanh loc quoc gia `flex-wrap` duoi `categories_grid`; badge co SVG + tooltip accessible; co SVG 6 ngon ngu; tu pre-select cong Checkout; ben loc `F5`. |
| **Seller / Admin & 18 Goi Locale** | `src/components/seller/SellerPaymentCountryCard.tsx`, `src/components/seller/SellerSepayManager.tsx`, `src/components/seller/SellerProductEditorModal.tsx`, `src/admin/modules/HomepageSectionsModule.tsx`, `src/admin/modules/SellerModerationModule.tsx`, `src/locales/packs/{storefront,seller,admin-ops}-{vi,en,zh,th,lo,ru}.json`, `scripts/check-hardcoded-i18n.cjs` | The cau hinh quoc gia thanh toan Seller (`AUTO`/`MANUAL`); cap nhat bo chon 10 danh muc & an mac dinh 3 muc vat ly trong Admin; nut khoa/mo co Admin (`table-fixed w-full`, `AccessibleModalShell`); `IN_SCOPE 187/187`. |
| **Kiem Thu & Phan Bien** | `scripts/tests/test_digital_categories_and_payment_country.ts`, `package.json`, `scripts/tests/test_ch3_x402_webmcp_passkeys.ts`, `scripts/tests/test_digital_subsections_en_default_geo_ip.ts`, `scripts/tests/test_multi_industry_seller_10_images.ts`, `docs/cold_review_31c5faf0.md` | **Suite `#109`** (`9/9 PASS`), cap nhat 3 bo test cu theo 10 danh muc so, dong sach `7/7` phat hien cua `cold-reviewer` (`SIGN_OFF: PASS`). |

---

## 3. Kiem Thu & 10 Cong Clean-Worktree Da Chay Tren SHA `31c5faf0`

Trich xuat tu dong tu [`docs/release_metrics_31c5faf0.json`](release_metrics_31c5faf0.json) va [`docs/release_verification_summary.json`](release_verification_summary.json) (`DIRTY_FILES=0`, `cleanWorktree=true`, **`10/10` PASS, `0` skipped**):

| Cong | Ket Qua | So Lieu Trich Xuat That (`31c5faf0`) | Tep Log Bang Chung |
| :--- | :--- | :--- | :--- |
| `1/10` TSC Pass 1 (`tsconfig.homepage.json`) | **PASS** | `exitCode = 0` (`0` loi) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| `2/10` TSC Pass 2 + Per-File Ratchet | **PASS** | **`1,222 <= 1,224`** (`baselineCurrent=1,601`, `delta=-379`, `checkedChangedTsFiles=186`, `perFileDiffZeroPassed=true`) | [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/tsc_ratchet_31c5faf0.log`](tsc_ratchet_31c5faf0.log) |
| `3/10` Rule 10 Secrets Scan | **PASS** | `0` vi pham | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| `4/10` Hardcoded i18n (`check:i18n`) | **PASS** | `IN_SCOPE 187/187`, toan san `209/209` (`0/0` vi pham) | [`docs/i18n_check.log`](i18n_check.log) |
| `5/10` Locale Parity 6 Ngon Ngu | **PASS** | `6,729 × 6` khoa nen + `6` goi phan khu × `6` ngon ngu (`0` lech) | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| `6/10` Lean Budget & Exact Manifest | **PASS** | `_worker.js = 7,532,847 B (7.18 MiB, +14.63 KiB vs a384d728)` · `th-CaTs5ft3.js = 648.49 KiB (< 650 KiB)` · `AdminApp-CP5oLUWm.js = 236.32 KiB (margin 363.68 KiB)` · `dist = 2,652 files (78.25 MiB)` · **`leanMatchesDeployExact = true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_31c5faf0.json`](release_metrics_31c5faf0.json) |
| `7/10` Toan Bo Bo Kiem Thu (`--all`) | **PASS** | **`109/109` suites PASS** (`549 ✅ + 22 ✓ = 571` pass markers, `0` failed; Suite `#109` `9/9 PASS`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| `8/10` Cart Risk Browser | **PASS** | `exitCode = 0` | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| `9/10` Report Integrity | **PASS** | `exitCode = 0` | [`docs/report_integrity_check.log`](report_integrity_check.log) |
| `10/10` UTF-8 Log Guard | **PASS** | `exitCode = 0` (`317/317` tep sach, `0` BOM/UTF-16) | [`docs/utf8_log_guard.log`](utf8_log_guard.log) |

---

## 4. Ket Qua Thuc Te Tren Production Live & Kiem Chung Truc Quan (`31c5faf0`)

### 4.1. Trien Khai Build-Once, D1 `109/109` & Live HTTP Probes
- **Deploy Build-Once ([`docs/deploy_all_31c5faf0.log`](deploy_all_31c5faf0.log))**: `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,652/2,652`, `digest=6b27dbc1e8057c75`), `D1_MIGRATE_VERIFY_EXIT=0` (**`schema_migrations total=109`**, `has_0109=true`, `pc_0109_cols=true`, `pc_0109_idx=true`, `has_0109_state=true`), Shop `149` uploaded (`https://9da841f2.universal-mall-shop.pages.dev`), Admin `149` uploaded (`https://ec4840b5.admin-universal-mall.pages.dev`).
- **Live Security Probes ([`docs/live_security_probes_31c5faf0.log`](live_security_probes_31c5faf0.log))**: **`PROBES_PASSED=8/8, PROBES_FAILED=0`**, ca 2 mien tra `X-Build-Id=31c5faf0`.
- **Policy Links, Sitemap & Anti-Fake MOIT ([`docs/live_policy_links_31c5faf0.log`](live_policy_links_31c5faf0.log))**: **`36/36 routes HTTP 200 OK`**, `/sitemap.xml 14/14`, Anti-Fake MOIT PASS.
- **Live Probes `0109` ([`docs/live_probes_0109_31c5faf0.log`](live_probes_0109_31c5faf0.log))**: **`ok: true`** — `/en/` va `/vi/` tra `Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` + `window.__WCG_GEO__={"country":"VN","paymentCountry":"VN"}`; `/api/sync-lite` `leaksWcgGeo=false` va san pham that `sprod_1796904711186_hy6mi` tu suy dien `payment_display_country: "VN"` (`verified: true`); `Pine Game Store` nguyen ven `ACTIVE`; `PUT /api/seller/payment-country` & `POST /api/admin/sellers/sel_test/payment-country-lock` an danh tra `401`.

### 4.2. Kiem Chung Truc Quan Trinh Duyet (`1366×768` & `390×844`, `/vi/` & `/en/`)
> **Ghi chu minh bach theo `GEMINI.md §1`:** Phien lam viec hien tai chua gan may chu MCP `chrome-devtools`; da tu dong chuyen sang phuong an du phong **Headless Chromium CDP that** dieu khien truc tiep mien live `https://universal-mall-shop.pages.dev` tren du 4 khung nhin + kiem tra tuong tac bam chon loc co & tai lai trang (`F5`), xuat 5 anh WebP (`<= 350 KB`) va gui subagent chi doc doc lap (`0109 Visual QA Inspector v2`) tham dinh tung diem anh (**`VISUAL_INSPECTION: PASS`**).

| Anh WebP (`docs/visual_evidence/0109_categories_payment_country_16_12/`) | Dung Luong | Khung Nhin | Chi So DOM & Ket Qua Tham Dinh Doc Lap |
| :--- | :---: | :---: | :--- |
| [`vi_desktop_1366x768.webp`](visual_evidence/0109_categories_payment_country_16_12/vi_desktop_1366x768.webp) | `67.1 KB` | `1366×768` (`/vi/`) | **PASS** — 10 danh muc so `5×2` + `(10 Danh Muc So Chinh Hang)`, thanh loc quoc gia co SVG mau ro, the `"Test"` hien badge co `VN` sac net khong bi che, `overflow=0`, `clipRight=0`, `brokenImgs=0`, `consoleErrs=0`, `netErrs=0`. |
| [`vi_desktop_1366x768_lang_dropdown_svg.webp`](visual_evidence/0109_categories_payment_country_16_12/vi_desktop_1366x768_lang_dropdown_svg.webp) | `71.4 KB` | `1366×768` (`/vi/`) | **PASS** — Dropdown `NGON NGU` mo hien thi du **6 co SVG mau sac net** (`US, CN, TH, VN, LA, RU`, `dropdownSvgs=13`), chu Thai (`ไทย · Thai`) & Lao (`ລາວ · Lao`) ro net, `0` ky tu vo `▯`. |
| [`en_desktop_1366x768.webp`](visual_evidence/0109_categories_payment_country_16_12/en_desktop_1366x768.webp) | `64.5 KB` | `1366×768` (`/en/`) | **PASS** — 10 danh muc so EN `5×2` + `(10 Official Digital Categories)`, thanh loc `All countries / Global / Vietnam 1`, the `"Test"` hien badge co `VN` khong bi che, `overflow=0`, `clipRight=0`. |
| [`vi_mobile_390x844.webp`](visual_evidence/0109_categories_payment_country_16_12/vi_mobile_390x844.webp) | `78.7 KB` | `390×844` (`/vi/`) | **PASS** — Luoi `2×5` can doi, thanh loc `flex-wrap` khong cat chu phai (`filterBarMaxClipRightPx=0`), the `"Test"` & badge co `VN` hien thi tron ven khong bi che, `overflow=0`. |
| [`en_mobile_390x844.webp`](visual_evidence/0109_categories_payment_country_16_12/en_mobile_390x844.webp) | `74.8 KB` | `390×844` (`/en/`) | **PASS** — Luoi `2×5` EN, thanh loc `flex-wrap` khong cat chu phai (`filterBarMaxClipRightPx=0`), the `"Test"` & badge co `VN` hien thi tron ven, `overflow=0`. |

- **Kiem chung ben trang thai qua `F5` ([`visual_qa_31c5faf0.json`](visual_evidence/0109_categories_payment_country_16_12/visual_qa_31c5faf0.json))**: Bam chip `payment-country-chip-VN` → luu `VN` → `Page.reload()` (`F5`) → giu nguyen `vnPressedAfterReload="true"`, `pineAfterReload="VN"`, `badgesAfterReload=1`.

---

## 5. Chuoi Commit & Bang Chung Da Luu Trong Repo

- **Chuoi commit code tren `main` (tu moc `99e64522`):**
  1. `aaa12331` — `feat(ssot): add 10 digital categories SSOT and inline SVG CountryFlagSvg (<4 KiB)`
  2. `6fce3597` — `feat(backend): Migration 0109 payment country flags, Edge SSR geo & 10 digital categories (Suite #109)`
  3. `20062fb4` — `feat(storefront-ui): 10 digital categories 5x2 grid, payment country badge/filter/auto-select & SVG flags`
  4. `2a31a2f3` — `feat(portal-admin-i18n): add Seller payment country config, 10-category editor/admin controls, 6-locale packs & updated legacy tests`
  5. `bbe87543` — `test(suite78): align category icon check with renderDigitalCategoryIcon`
  6. `98e71f50` — `perf(worker): extract sellerProductSanitizers & deduplicate cache invalidation (delta +14.60 KiB <= 15 KiB)`
  7. `e0797cd2` — `fix(cold-review): seal second SSR cache geo-shard, affiliate payee flag, physical filter & P2 fixes`
  8. `90a483e0` — `fix(qr-gateways): pass request origin to serializeSellerQrGatewayPublic (Suite #108)`
  9. `89538b46` — `feat(storefront): show Payment Country filter bar under 5x2 categories & SVG badges on Flash Sale + StoreView`
  10. `bc574847` — `fix(storage): exempt wcg_buyer_payment_country_v1 from index.html wcg_->pine_ boot migration (F5 persistence)`
  11. `31c5faf0` — `fix(ui): wrap mobile payment country filter chips and show 10-category header subtitle (6 langs)`
- **Bang chung UTF-8 trong `docs/`:** `release_metrics_31c5faf0.json`, `release_verification_summary.json`, `tsc_ratchet_31c5faf0.log`, `log_hygiene_31c5faf0.log`, `deploy_all_31c5faf0.log`, `live_security_probes_31c5faf0.log`, `live_policy_links_31c5faf0.log`, `live_probes_0109_31c5faf0.log`, `cold_review_31c5faf0.md`, va `visual_evidence/0109_categories_payment_country_16_12/`.

---

## 6. Quy Trinh Khoi Phuc (`Rollback`)

Migration `0109` hoan toan cong them cot moi co `DEFAULT` an toan (`payment_country_mode DEFAULT 'AUTO'`, `payment_country_override DEFAULT NULL`, `payment_country_admin_locked DEFAULT 0`), tuong thich nguoc 100% voi ban truoc `99e64522` (khong can xoa cot D1 khi hoan tac):

```powershell
# 1. Hoan tac an toan toan bo chuoi thay doi ve moc on dinh truoc 0109 (99e64522) bang git revert (Zero Destructive Git)
git revert --no-commit 99e64522..HEAD
git commit -m "revert: rollback Migration 0109 digital categories & payment country flags"

# 2. Kiem chung & trien khai lai dong bo 2 mien Pages
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```

---

### Modern Web Guidance

Applied upstream guidance from `icons` and `tooltip` during implementation of `CountryFlagSvg.tsx` and `PaymentCountryBadge.tsx`:
- `icons`: `"Mark decorative SVGs with aria-hidden=\"true\" and give the containing control its own accessible name"` and `"Whichever method you choose, make sure that all icons have a contrast of at least 3:1 against their backgrounds in light and dark color schemes."`
- `tooltip`: `"Dismissible: Users must be able to dismiss the tooltip without moving pointer hover or keyboard focus (e.g., by pressing the Escape key)."` / `"Hoverable: The pointer must be able to move over the tooltip content itself without the tooltip disappearing."` / `"Do not add aria-haspopup or a live region to any hint."` / `"DO NOT move focus into the target when interest is shown (no autofocus, no focus() in an interest listener)."`
