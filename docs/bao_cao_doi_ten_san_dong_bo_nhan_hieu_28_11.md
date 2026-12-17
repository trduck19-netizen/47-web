# Bao Cao Hoan Tat: Phan He Admin Doi Ten San & Dong Bo Nhan Hieu Toan San (Kem Thuong Hieu AI & Don Vi Tien Vi)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> [!TIP]
> **Trang thai trien khai truc tiep (Live Production — Commit `bf678b3`):**
> - **San Khach (Storefront & Seller Portal):** https://universal-mall-shop.pages.dev/ (EN: https://universal-mall-shop.pages.dev/en/, Seller Portal: https://universal-mall-shop.pages.dev/seller)
> - **Cong Quan Tri (Admin Console — Muc Doi Ten San):** https://admin-universal-mall.pages.dev/admin#/brand-identity

---

## 1. Phan Tich Nguyen Nhan Goc Re & Pham Vi Da Xu Ly (Root Cause)

Truoc dot nang cap nay, thuong hieu san (`Pine Universal Mall` / `Pine Mall`), thuong hieu AI (`Pine AI`), ten don vi tien vi (`Core`), va cac thuong hieu ke thua cu (`CodeGame.Shop`, `Codegame Mall`, `Shop Code Game`, `CODEGAME.SHOP`, `CODE GAME`) nam rai rac tren 3 tang (Edge Worker SSR/Email/Telegram, tu dien song ngu VI/EN/TH, va hang chuc component React), khien viec doi ten trong CMS Tab 9 chi doi cuc bo tieu de header ma khong dong bo ra toan san.

Trong qua trinh trien khai va kiem chung truc tiep tren Edge Worker + D1 that & Production, he thong con **bat duoc va va dut diem 3 nguyen nhan goc re thuc te**:
1. **Loai tru tinh `/manifest.json` trong `public/_routes.json` & nhanh `/` khong di qua SSR dong**: `"/manifest.json"` nam trong danh sach `exclude` nen Cloudflare Pages phuc vu file tinh bo qua Worker; dong thoi `GET /` truoc do phuc vu `env.ASSETS` tho va cache `s-maxage=3600`. Da go `"/manifest.json"` khoi `_routes.json`, dua `/`, `/en/`, `/seller`, `/en/seller` qua `renderSeoHtml()` voi khoa Worker Cache `${buildTag}/${CatalogEpoch}` kem `CDN-Cache-Control: no-store`.
2. **Ban ghi ke thua cu `CodeGame.Shop` + `/logo.png` tren D1 live `wcg_admin_content_v4` (pham vi thuc te):** Khi chua tung luu khoa SSOT moi `wcg_brand_identity_v1`, nhanh fallback nguoc sang `wcg_admin_content_v4` da lam hoi sinh ten cu `CodeGame.Shop` tren `/api/brand` va SSR shell. Da bo sung bo loc tieu de ke thua `isLegacyTitle` (`CODEGAME.SHOP`, `CODEGAME`, `CODEGAME MALL`, `SHOP CODE GAME`, `WEBCODEGAME`) va tu nang cap `/logo.png` → `/logo.webp` o duong brand fallback (`brand_service.ts`) & `brandRuntime.ts` *(luu y pham vi: `isLegacyTitle` khong tu dong loc payload cua `/api/sync-lite` / `/api/sync` doc tu `wcg_admin_content_v4`, viec don sach `wcg_admin_content_v4` duoc xu ly truc tiep o Nhom 3a)*.
3. **Bay `ETag` trung cheo ban build tren `/api/brand` va `/api/sync-lite`**: Khi deploy ban sua moi ma `CatalogEpoch` D1 khong doi, trinh duyet cu gui `If-None-Match: W/"brand-<epoch>"` nhan `304 Not Modified` va tiep tuc giu JSON thuong hieu cu. Da gan `__BUILD_ID__` vao ca `ETag` (`W/"brand-<build>-<epoch>"`, `W/"sync-lite-<build>-<epoch>"`) va `epochCacheKey` (`&_b=<build>`), da chung minh trinh duyet cu **tu phuc hoi khong can xoa cache (`selfHealedWithoutCacheClear: true`)**.

---

## 2. Kien Truc & Danh Muc Tep Da Tao / Chinh Sua

### 2.1. Cac tep tao moi (7 tep)
| Tep | Vai tro |
| :--- | :--- |
| `functions/services/brand_service.ts` | Nguon chan ly duy nhat (SSOT `wcg_brand_identity_v1`), tu suy dien `shortName`/`sellerPortalName`/`adminPortalName`/`aiBrandName`, dong bo 2 chieu sang `wcg_admin_content_v4` & ten Gian Hang Chinh Hang (`seller_universal_mall`), tang `CatalogEpoch`, sinh `manifest.json` dong & script Zero-FOUC `window.__WCG_BRAND__`. |
| `functions/api/brand.ts` | `GET /api/brand` sieu nhe (< 1 KB), `ETag` gan `__BUILD_ID__` + `CatalogEpoch`, ho tro `304 Not Modified` va `?fresh=1`. |
| `functions/api/admin/brand.ts` | `GET`/`PUT`/`POST /api/admin/brand` bao ve boi quyen `BRAND_MANAGE`, validate dau vao, ho tro khoi phuc mac dinh `{ reset: true }`, ghi `logAdminAudit` va xoa Edge Cache (`/api/brand`, `/manifest.json`). |
| `src/utils/brandRuntime.ts` | Bo nho runtime dong bo phia client (`pine_brand_identity_cache_v1` — tranh xung dot di tru `wcg_*`), doc tuc thi `window.__WCG_BRAND__` chong nhay chu (Zero-FOUC). |
| `src/context/BrandContext.tsx` | React Provider dong bo tuc thi moi be mat UI, favicon, meta `og:site_name` / `apple-mobile-web-app-title`, va dong bo da tab qua `BroadcastChannel` (`BRAND_UPDATED`). |
| `src/admin/modules/BrandIdentityModule.tsx` | Phan he Admin **Doi Ten San & Thuong Hieu** (`React.lazy()`, **`31.00 kB` / `5.90 kB` gzip** theo log vite), 100% song ngu VI/EN, goi y don vi tien (`Core`/`Xu`/`Point`/`Coin`/`Gem`), bang pham vi 7 kenh chuan Rule 9 `table-fixed w-full`, va **Live Preview 5 be mat** theo thoi gian thuc. |
| `scripts/tests/test_brand_identity_sync.ts` | Bo kiem thu hoi quy 12 kich ban (`12/12 PASS`, da noi vao `npm test`). |

### 2.2. Cac nhom tep cot loi da nang cap
- **Edge Worker, Routing, Sync & Cache:** `_worker.ts`, `_routes.json`, `sync-lite.ts`, `cache_service.ts`, `mission_service.ts`.
- **Email, Telegram & Don hang backend (11 tep):** `reset-password.ts`, `verify-email.ts`, `_emailHelper.ts`, `send.ts`, `settings.ts`, `unsubscribe.ts`, `create-qr.ts`, `admin.ts (Telegram)`, `webhook.ts (Telegram)`, `telegram_service.ts`, `escrow_service.ts`.
- **He sinh thai i18n, Preloader & Formatter:** `LanguageContext.tsx` (tu noi suy 10 bien thuong hieu vao ca `t()`, Proxy `t.section.key`, `tStatic()`), `textUtils.ts` (`formatCore()` doi dong don vi vi tren 86 diem goi), `crossTabSync.ts`, `index.html`, `main.tsx`, `dataService.ts`, `growthService.ts`, `vi.json`, `en.json`, `th.json`.
- **Giao dien Khach, Modal, Cong Nguoi Ban & Cong Admin (26 tep):** `UniversalMallView.tsx`, `App.tsx`, `CyberLoader.tsx`, `LanguageSeoHead.tsx`, `AdminSidebar.tsx`, `AdminApp.tsx`, `AdminTopbar.tsx`, `AdminLoginGuard.tsx`, `ContentCMSModule.tsx` (kem banner phim tat 1 cham sang `#/brand-identity`), `ApiKeysModule.tsx` (dang ky quyen `BRAND_MANAGE` theo Rule 8), `SellerPortalSidebar.tsx`, `SellerOnboardingLanding.tsx`, `SellerCenterView.tsx`, `PublicStoreView.tsx`, va toan bo Modal/View chia se, tai app, vi, tin tuc, giveaway, ho tro, van chuyen.
- **Bao ve an toan ky thuat:** Giu nguyen 100% ten cot D1 (`price_core`, `fee_debt_core`), endpoint API (`/pay-core`), gia tri enum (`currencyMode: 'VND' | 'CORE'`), va tinh tu tieng Anh `"6 Core Pillars of Our Architecture"` (`en.solutions.pillarsTitle`).
- **Tai lieu ghi nho & Log tho (Chot Chan 3):** `CHANGELOG.md` (dung 20 dot hien hanh `#475–#494`, da xoay `#474` vao `CHANGELOG_ARCHIVE_2026.md`), `KNOWN_ISSUES.md` (`ISSUE-346`).

---

## 3. Kiem Thu Da Chay & Bang Chung Do Luong Thuc Te

### 3.1. Cong chat luong trong Repo (trich xuat truc tiep tu `docs/*.log` tai `bf678b3`)
| Hang muc kiem tra | Tep bang chung tho (LF) | Ket qua thuc te |
| :--- | :--- | :--- |
| **Toan bo Unit & Regression Suite (`npm test`)** | `docs/test_full_check.log` (`9.008 B`) | **`311/311 PASS`** (`0 FAIL`; rieng `Brand Identity Sync Suite`: **`12/12 PASS`**) |
| **Kiem soat i18n trong yeu (`npm run check:i18n`)** | `docs/i18n_full_check.log` (`1.845 B`) | **`30/30 PASSED`** (`0` vi pham, bao gom `BrandIdentityModule.tsx`) |
| **Doi xung tu dien song ngu** | `src/locales/vi.json` / `src/locales/en.json` | **`2.790 / 2.790`** khoa la (`0` lech; `th.json`: `238` khoa) |
| **Quet i18n toan bo repo (`--all`, 126 `.tsx`)** | `docs/check_hardcoded_i18n_all.log` | **`2.892`** (**net `−3`** so voi `2.895` o `6588932`): `ImageUploadInput.tsx` `4 → 0` (`−4`), `DownloadAppModal.tsx` `27 → 28` (`+1`), `EmailSubscriptionModal.tsx` `25 → 26` (`+1`), `PlatformSolutionsView.tsx` `37 → 36` (`−1`) |
| **TypeScript (`tsc --noEmit`)** | `docs/tsc_full_check.log` | `tsconfig.homepage.json`: **`exit=0` (`HOMEPAGE_TSC_OK`)**; toan du an `tsconfig.json`: `exit=2`, **`1.678` loi** (net `−11` so voi `1.689` o `6588932` va `−10` tu `99464ef` → `bf678b3`; *luu y minh bach:* go 12 dong loi nhung co **2 dong loi `TS2339` tai `ImageUploadInput.tsx:152`** do doi tu dong `140` cu khi refactor, duoc xu ly dut diem o Nhom 3b; `TS6133=466`) |
| **Quet bao mat Rule 10** | `docs/rule10_scan.log` (`146 B`) | **`TOTAL_VIOLATIONS=0`** |
| **Build & Lean Guard (`npm run build`)** | `docs/build_success.log` (`19.685 B`) | **Pre `5/5` + Post `4/4 PASS`** · `BrandIdentityModule`: **`31.00 kB`** (**`5.90 kB` gzip** — theo vite listing) · `UniversalMallView`: **`414.64 kB`** (`97.73 kB` gzip) · `AdminApp`: **`568.94 KB`** (Check 6.1, `< 600 KB`) · `_worker.js`: **`6.93 MB`** (`<= 10.00 MB`) · `dist/`: **`69.09 MB`** (`<= 85.00 MB`) |

### 3.2. Do do tre dong bo E2E tren Cloudflare Edge Worker + SQLite D1 that (`13/13 PASS` — do tay tuong tac, khong luu tep log rieng trong `docs/`)
Kich ban doi ten that sang `NovaX Hyper Mall` / `NovaX` / `NovaX AI` / `Xu`, kiem tra dong bo tuc thi tren tat ca 7 kenh, sau do khoi phuc nguyen trang bang `{ reset: true }` trong khoi `finally` (Rule 7 — Zero Test Artifacts):

| Thao tac / Kenh dong bo | Do tre do duoc | Ket qua xac minh |
| :--- | :---: | :--- |
| `PUT /api/admin/brand` (Luu ten san + AI + don vi `Xu`) | **`59.15 ms`** | `200 OK`, tu suy dien `NovaX Seller Center` & `NovaX Hyper Mall Admin` |
| `GET /api/brand` (Request ngay sau `PUT`) | **`6.99 ms`** | `200 OK`, tang `X-Catalog-Epoch` tuc thi (`ETag` `304`: **`5.98 ms`**) |
| `GET /manifest.json` (PWA dong) | **`6.69 ms`** | `200 OK`, `name: "NovaX Hyper Mall - ..."`, `short_name: "NovaX"` |
| `GET /` (SSR Tieng Viet) | **`12.48 ms`** | `200 OK`, `<title>` & `window.__WCG_BRAND__` chua `NovaX Hyper Mall` + `"coreUnitName":"Xu"`, `0` ten cu |
| `GET /seller` (SSR Cong Nguoi Ban) | **`13.37 ms`** | `200 OK`, `<title>` chua `NovaX Seller Center` + `window.__WCG_BRAND__` |
| `GET /en/` (SSR Tieng Anh) | **`13.64 ms`** | `200 OK`, `<title>` chua `NovaX Hyper Mall` + `"aiBrandName":"NovaX AI"` |
| `GET /admin` (SSR Cong Quan Tri) | **`13.73 ms`** | `200 OK`, `<title>` chua `NovaX Hyper Mall Admin` + `window.__WCG_BRAND__` |
| `GET /api/sync-lite` (Goi dong bo trang chu) | **`21.88 ms`** | `200 OK`, `brandIdentity.brandName = "NovaX Hyper Mall"`, `coreUnitName = "Xu"` |
| `PUT /api/admin/brand { reset: true }` (`finally`) | **`25.94 ms`** | Khoi phuc sach ve `Pine Universal Mall` / `Pine AI` / `Core` tren toan bo kenh |

### 3.3. Kiem chung truc tiep tren Production (`99464ef` & doi chieu `bf678b3`) — API, SSR & Trinh duyet thuc
- **Dot do HTTP/SSR goc tai `X-Build-Id: 99464ef` (epoch `1795845408072_c0cn`):**
  - `GET /api/brand` → `200 OK`, `ETag: W/"brand-99464ef-1795845408072_c0cn"`, `brandName: "Pine Universal Mall"`, `aiBrandName: "Pine AI"`, `coreUnitName: "Core"`, `logoUrl: "/logo.webp"`.
  - Gui `If-None-Match` kieu cu (`W/"brand-1795845408072_c0cn"`) → tra **`200 OK`** ban moi (xac nhan chong ket `304` cheo ban build); `GET /manifest.json` → `200 OK` dong (`X-Build-Id: 99464ef`).
- **Do doi chieu lai tren build `bf678b3`:**
  - `GET /api/brand` → `200 OK`, `ETag: W/"brand-bf678b3-1795851953810_mw8i"`, `X-Catalog-Epoch: 1795851953810_mw8i` (INM kieu cu → `200 OK`, INM hien tai → `304 Not Modified`, `?fresh=1` → `200 OK`); `GET /manifest.json` → `200 OK` (`X-Build-Id: bf678b3`).
  - *Trang thai D1 tai thoi diem `bf678b3`:* `wcg_brand_identity_v1` chua ton tai trong `system_settings` (0 dong — API phuc vu mac dinh tu code sau khi `{ reset: true }` o test §3.2 hoac chi tao khi Admin luu lan dau); ten gian hang `seller_universal_mall` giu `"Universal Mall Official Store"` vi dong bo ten chi chay khi `PUT /api/admin/brand` (luc do chua bam luu tren production).
- **Xac minh trinh duyet thuc (`1366×768`, khong xoa cache — `selfHealedWithoutCacheClear: true`):**
  - Da kiem tren 4 be mat (`https://universal-mall-shop.pages.dev/`, `/en/`, `/seller` & `/en/seller`, va `https://admin-universal-mall.pages.dev/admin`): ca 4 be mat tu dong hien thi chuan `Pine Universal Mall` / `Pine Seller Center` / `Pine Universal Mall Admin`, **0** chu `CodeGame.Shop`, **0** tran ngang (`boundingBoxWidth = 1356 <= 1366`), **0** loi HTTP 4xx/5xx, **0** console error tren Storefront & Seller Portal (rieng trang Admin co 1 thong bao CSP inline style cu tren `/sync-bridge:7` khong lien quan tinh nang thuong hieu).
  - *Pham vi chua thao tac truc tiep tren production:* khong dang nhap va khong ghi du lieu thu nghiem truc tiep len D1 production de tuan thu tuyet doi Rule 7 (Zero Test Artifacts); toan bo luong ghi/doi ten/khoi phuc thuc te da duoc kiem chung day du tren Edge Worker + SQLite D1 cuc bo (`13/13 PASS`).

### 3.4. Kiem chung truc quan & tuong tac ben trong trang Quan tri da dang nhap (`1366×768`)
Da dang nhap truc tiep vao ban build trien khai tren Edge Worker + SQLite D1 cuc bo (`http://127.0.0.1:8789/admin#/brand-identity`) de kiem tra truc quan toan bo ben trong giao dien quan tri (khong ghi du lieu test len D1 production):
- **Tuong tac doi ten that & dong bo sang Web Khach:** Go `NovaX Hyper Mall` + bam chip **`Xu`** → ca **5 be mat Live Preview** cap nhat tuc thi truoc khi luu; bam **Luu & Ap Dung Toan San Ngay** (`200 OK`) → Sidebar/Topbar Admin doi ngay sang `NovaX Hyper Mall`, mo Web Khach `/` thay dong loat `NovaX Hyper Mall`, `Vong Quay Xu`, `Vi Xu` (**0** chu `Core` sot); bam **Khoi Phuc Mac Dinh** khoi phuc sach ve `Pine Universal Mall` / `Pine AI` / `Core`.
- **Kiem chung lien ket CMS Tab 9 & Quyen API Rule 8:** Banner phim tat o Tab 9 CMS dan 1 cham sang `#/brand-identity`; quyen `BRAND_MANAGE` xuat hien day du trong Danh muc Scope & Modal Tao Khoa API.
- **5 diem tinh chinh giao dien da phat hien & va dut diem trong `bf678b3`:**
  1. Sua `item.badge > 0` thanh kiem tra kieu chuoi/so trong `AdminSidebar.tsx` → hien thi ro nhan **`BRAND`** (va `VI+EN`, `BOT`, `SHOPEE`, `HOT`), dong thoi giam them **`-10`** loi TypeScript.
  2. Them `whitespace-nowrap shrink-0` cho 3 nut `Tao Nhanh` / `Dong Bo` / `Xem Web Khach ↗` tren `AdminTopbar.tsx` → gon 1 dong tai `1366px`.
  3. Chuan hoa song ngu VI/EN 100% cho `ImageUploadInput.tsx` & doi `VND` → `VND` trong bang 7 kenh ban EN → **0** chu tieng Viet sot trong `/en/admin#/brand-identity`.
  4. Sua tieu de Muc 1 `BrandIdentityModule.tsx` gon 1 dong.
  5. Chuyen `overflow-x-hidden` → `overflow-x-clip` tai `BrandIdentityModule.tsx:267` & `src/index.css:584` de khung Live Preview dinh cuon muot.

![Giao dien truc quan ben trong phan he Doi Ten San & Thuong Hieu da dang nhap (nhan BRAND, Topbar 1 dong, Live Preview 5 be mat)](browser_evidence/bf678b3-admin-brand-identity-1024x576.png)

---

## 4. Huong Dan Su Dung Nhanh Cho Quan Tri Vien

1. Truy cap **https://admin-universal-mall.pages.dev/admin** → nhin ngay muc noi bat dau nhom **Noi Dung & Hien Thi** tren thanh Sidebar: **Doi Ten San & Thuong Hieu** (nhan `BRAND`, hoac mo nhanh tu banner loi tat tai **Tab 9 — Noi dung CMS**).
2. Nhap **Ten san moi** (vi du: `NovaX Mall`):
   - Khi bat **Tu dong dan xuat thong minh (`autoDerive`)**, he thong tu dong de xuat dong bo **Ten rut gon**, **Cong Nguoi Ban**, **Cong Quan Tri**, **Thuong hieu AI** (thay cho `Pine AI`) va **Ban quyen**.
   - Tai o **Ten don vi Tien Vi**, ban co the chon nhanh chip `Core` / `Xu` / `Point` / `Coin` / `Gem` hoac go ten bat ky (toi da 14 ky tu) de doi dong loat nhan hien thi so du & thanh toan tren toan san.
   - Bat/tat tuy chon **Dong bo ten Gian Hang Chinh Hang** neu muon ten Official Store tu doi theo.
3. Quan sat ngay **Live Preview 5 be mat** o cot phai (Header San Khach, The Tim Kiem Google / SEO, Cong Nguoi Ban, Cong Quan Tri & Nhan AI, Vi Tien & Don Vi) roi bam **Luu & Dong Bo Toan San**. Moi tab dang mo va trang SSR/PWA se cap nhat tuc thi ma khong can deploy lai.

---

## 5. Chuoi Commit ID & Cach Khoi Phuc An Toan (Zero Destructive)

- **Chuoi Commit tren nhanh `main` (da push GitHub & deploy live):**
  - *(Commit trung gian truoc dot brand: `da3cb85` — sua marketplace: bind `owner_member_id` subaccount, cho phep bao cao don PAID, bump epoch PUT/PATCH `/api/seller`; `6588932` — docs-only, xoay CHANGELOG)*
  1. `05184b1` — `feat(brand): add Admin Brand Identity console with full-stack brand, AI, and wallet unit sync`
  2. `1ab855e` — `fix(brand): route dynamic manifest.json, sanitize legacy CodeGame.Shop fallback, and epoch-key SSR shell`
  3. `99464ef` — `fix(brand): scope /api/brand and /api/sync-lite ETag and Edge Cache keys by __BUILD_ID__`
  4. `bf678b3` — `fix(admin): render Sidebar BRAND badge, single-line Topbar, bilingual ImageUploadInput, and sticky Live Preview`
- **Cach khoi phuc an toan neu can:**
  - *Khoi phuc du lieu thuong hieu ve mac dinh ngay trong 1 giay (khong can doi code):* Bam nut **Khoi phuc mac dinh** trong trang **Doi Ten San & Thuong Hieu** (goi `PUT /api/admin/brand` voi `{ "reset": true }`).
  - *Khoi phuc ma nguon an toan (khong dung lenh pha huy lich su):*
    ```bash
    git revert --no-commit bf678b3 99464ef 1ab855e 05184b1
    git commit -m "revert(brand): rollback brand identity sync suite"
    npm run deploy:all && git push origin main
    ```
