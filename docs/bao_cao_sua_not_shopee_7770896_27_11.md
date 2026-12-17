# Bao Cao Nghiem Thu Sua Not Dot Chuan Hoa Giao Dien Shopee — 3 Viec (`7770896` + `8ce261d`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Ghi chu luu tru trong Repo (Viec 6 — 28/11/2026):** Ban bao cao da dinh chinh day du 3 trich dan nay truoc do chi nam o thu muc Artifact cuc bo ngoai Git tai thoi diem `8ce261d`; nay duoc commit chinh thuc vao [`docs/bao_cao_sua_not_shopee_7770896_27_11.md`](./bao_cao_sua_not_shopee_7770896_27_11.md) de doi chieu truc tiep tren repository (da luoc bo khoi carousel duong dan anh cuc bo tren may dev).

## §1. Chuoi Commit & Diff Stats

- **Commit code & log goc (`C_code`):** [`7770896`](https://github.com/trduck19-netizen/47-web/commit/7770896d7e669610033957883c958be4267e1972)
  - **SHA day du:** `7770896d7e669610033957883c958be4267e1972`
  - **Parent SHA day du:** `ec548342c12a06bbfe42ce72988289bfdb952382` (`ec54834`)
  - **Thong diep:** `fix(ui): resolve light-theme bare classes, localize CartDrawerModal errors with 23-file i18n guard, and enforce LF logs`
  - **Diff stats:** **`13 files changed, 191 insertions(+), 148 deletions(-)`** (tao moi `.gitattributes`, gop chung toan bo code + tai lieu + `docs/build_success.log` + `docs/i18n_full_check.log` + `docs/tsc_full_check.log`; 2 file `docs/test_full_check.log` va `docs/rule10_scan.log` da chay lai moi va co noi dung trung khop byte voi `ec54834`).
- **Commit bo sung log `--all` tach biet:** [`8ce261d`](https://github.com/trduck19-netizen/47-web/commit/8ce261dfd91b0f2005bc431af61250cafdbe7f13) (`8ce261dfd91b0f2005bc431af61250cafdbe7f13`, parent `7770896`)
  - **Noi dung:** Chay moi `node scripts/check-hardcoded-i18n.cjs --all` voi lookback ternary tach dong, luu `docs/check_hardcoded_i18n_all.log` (`119` file, `2.959` vi pham tai thoi diem `7770896`, `502.273 B` LF) kem `docs/build_success.log` (`18.966 B` LF, `Injected Build ID: 7770896`).
- **Trien khai Live tai thoi diem vong `7770896` (`X-Build-Id: 7770896`, HTTP `200`):**
  - Web Khach VI & EN: `https://universal-mall-shop.pages.dev/` & `https://universal-mall-shop.pages.dev/en/` (preview: `https://5a2b8f67.universal-mall-shop.pages.dev`)
  - Cong Quan tri: `https://admin-universal-mall.pages.dev/admin` (preview: `https://fe57edfd.admin-universal-mall.pages.dev`)
- **Tuan thu pham vi cam (tai vong `7770896`):** `0` thay doi tren `functions/`, Admin, Manh 4 (`SellerCenterView`, `SellerAffiliateManager`), PA1, Game Zone, D1, va khong cham muc 74 (`StoreView.tsx`).

---

## §2. Chi Tiet Tung Viec 1–3 & Ket Qua Do Sau Sua (Da Dinh Chinh Du 3 Trich Dan)

### Viec 1 — Go toan bo class toi cung dang tran (`ProductCheckoutModal` + `ProductDetailModal`)
- **Vi tri da sua (du 33 dong bat buoc + 10 dong icon/khung phu tro = 43 dong, giu nguyen `border` / `border-t`):**
  1. `src/components/ProductDetailModal.tsx` *(dinh chinh trich dan 1: duong dan thuc te nam tai `src/components/ProductDetailModal.tsx`, khong phai `src/components/mall/`)*:
     - **3 dong bat buoc:** `L903` (`text-emerald-700 dark:text-emerald-500`), `L909` (`text-emerald-700 dark:text-emerald-500`), `L927` (`text-emerald-700 dark:text-emerald-400`).
     - **4 dong icon phu tro:** `L858` (`BadgeCheck`), `L917` (`ShieldCheck`), `L1059` (`Star` `text-amber-500 dark:text-amber-400`), `L1100` (`MapPin` `text-slate-500 dark:text-slate-400`).
  2. `src/components/ProductCheckoutModal.tsx`:
     - **30 dong bat buoc:** `L1421` (giu `border`), `L1437`, `L1439`, `L1448`, `L1513`, `L1832`, `L2192`, `L2202`, `L2213`, `L2224` (dong bo ca `border border-emerald-200 dark:border-emerald-500/30`), `L2239`, `L2315`, `L2327`, `L2332` (giu `border`), `L2333`, `L2339` (giu `border-t`), `L2346`, `L2350`, `L2356`, `L2414`, `L2425`, `L2433` (giu `border`), `L2434`, `L2446`, `L2470`, `L2483`, `L2492`, `L2509`, `L2516`, `L2559` (kem vien `L2211`, `L2222`, `L2323`, `L2349`, `L2440`).
     - **6 dong icon/khung expired phu tro:** `L1465`, `L1975`, `L1996`, `L2019` (`text-rose-600 dark:text-rose-400`), `L2535`, `L2536` (`bg-rose-50/100` + `text-rose-700 dark:text-rose-400`).
     - **Mien tru co chu dich:** hop thong bao loi anh QR nen toi `L2283–L2295` (`bg-slate-900`, giu `L2284 text-amber-400`, `L2285 text-amber-200`, `L2294 text-emerald-300` dung ngu canh toi).
- **Ket qua do sau sua:**
  - Chay regex mo rong `(?<!dark:)\b(text-slate-300|text-amber-300|text-indigo-300|text-rose-300|text-emerald-400|text-primary-light|bg-slate-900/80|text-amber-200|text-amber-400|text-slate-400|text-emerald-500|text-rose-400)\b`:
    - `src/components/ProductDetailModal.tsx`: **`0` khop**.
    - `src/components/ProductCheckoutModal.tsx`: **`0` khop class tran nen sang ngoai vung mien tru `L2283–L2295`** (chi con `L2284, L2285` trong hop toi `bg-slate-900` va 2 chuoi `dark:hover:text-slate-300` o `L2327, L2425` la bien the `dark:` hop le).
  - Kiem chunk live tren CDN tai vong `7770896` (`HTTP 200`): `assets/ProductCheckoutModal-DnwYdIyt.js` (**`96.095 B`** UTF-8, do that qua `arrayBuffer().byteLength` / `Buffer.byteLength`) va `assets/ProductDetailModal-DQaUjQFt.js` (**`75.305 B`** UTF-8, do that qua `arrayBuffer().byteLength` / `Buffer.byteLength`) *(dinh chinh trich dan 3: thay cho so dem `text.length` UTF-16 cu `94.827` / `75.276`)*.
  - **Kiem bang mat trinh duyet that (`1280×800`, che do sang):** Mo `ProductDetailModal` tren `Goi Nap Test Idempotency` xac nhan pill `Con hang` (`text-emerald-700`), sao danh gia, 3 the bao chung (`ShieldCheck`) sac net tren nen trang. *(Phien trinh duyet o trang thai khach vang lai de khong tao them tai khoan test vao D1 `members = 18`, nen `ProductCheckoutModal` o vong do xac minh qua regex tinh + bundle live).*

### Viec 2 — Viet/Anh hoa 8 chuoi loi `CartDrawerModal` + mo rong `check:i18n` len 23 file
- **Vi tri da sua:**
  1. `src/locales/vi.json` (`L251–260`) & `src/locales/en.json` (`L251–260`): them 8 khoa doi xung `cart.errors.*` → doi xung tu dien tai `7770896` dat **`2.101 / 2.101`** khoa (dem flatten truc tiep 2 tu dien, `0` lech).
  2. `src/components/cart/CartDrawerModal.tsx` (`L270, L274, L286, L288, L323, L327, L348, L350`): chuyen ca 8 chuoi sang `t('cart.errors.*')`.
  3. `scripts/check-hardcoded-i18n.cjs`: them `'src/components/cart/CartDrawerModal.tsx'` vao `IN_SCOPE_UI_FILES` (`L38`, nang tu 22 → **23 file**), nang cap lookback 4 dong noi chuoi (`L156–161`) nhan dien dung ternary `isEn` tach dong, va in danh sach 23 file quet ra log tai **`L234`** *(dinh chinh trich dan 2: dong lenh `console.log` in danh sach file la `L234`, khong phai `L233`)*.
- **Ket qua do sau sua:**
  - Grep truc tiep 8 chuoi tieng Viet cu trong `CartDrawerModal.tsx`: **`0` khop (`old8_hits: 0`)**.
  - `npm run check:i18n`: **`23/23 PASSED`**, log ghi ro `src/components/cart/CartDrawerModal.tsx` trong `[DANH SACH FILE QUET]`.
  - **Ghi nhan gioi han da biet:** Guard `check-hardcoded-i18n.cjs` chi quet 3 mau JSX (text, attr, template literal), khong quet chuoi thuan truyen vao ham JS (`throw new Error(...)`, `setCheckoutError(...)`); loi HTTP tu `/api/seller-orders/multi` & `pay-core` van uu tien `data.error` tieng Viet tra ve tu server.

### Viec 3 — Dinh chinh so lieu, them `.gitattributes` & giai trinh nguon so lieu hoi quy `"partners 220/5"`
- `.gitattributes` (`L1`): `docs/*.log text eol=lf` → ep chuan LF cho toan bo file `.log`.
- `CHANGELOG.md` & `KNOWN_ISSUES.md`: sua cau phan trang o muc `488` (`pageSize=24` giu nguyen tu `a1c39a3`), them muc `489` & `ISSUE-341`; dinh chinh kich thuoc `docs/tsc_full_check.log` tai `a779653` do bang `git cat-file -s` la **`246.343 B`**.
- **Giai trinh ro endpoint cho con so hoi quy `"partners 220/5"`:**
  - Cap so **`220 / 5`** den tu endpoint danh rieng cho Chu gian hang nguon (Supplier Store Owner): **`GET /api/seller/affiliate/partners`** (`functions/api/seller/affiliate/partners/index.ts:16-80`), xac thuc qua `verifyStoreApiAccess(request, env, { requiredRole: 'OWNER' })` bang Bearer session token hoac Store API key cua chu Shop B.
  - Tren dong doi tac `APPROVED` `sap_mwug5g1i_7cixz`, SQL subquery tren bang `seller_orders` (`is_affiliate_order = 1 AND deleted_at IS NULL`) tra ve:
    - `total_revenue_core: 220` (`COALESCE(SUM(o.price_core), 0)` voi `o.status = 'COMPLETED'`).
    - `total_orders_count: 5` (`COUNT(*)` tong don lien shop cua cap doi tac, gom 3 don hoan tat + 2 don hoan tien).
  - Cac tuyen `GET /api/admin/affiliate` (chi tra 3 dong `partnerships` va the KPI `3/1/0/1/0`), `/api/sync` va `/api/sync-lite` khong chua 2 truong tong hop nay nen kiem tu ngoai khong dung token chu Shop B se khong thay chuoi `220`.

---

## §3. Bang Chung Log Tai Vong `7770896` + `8ce261d`

| Hang muc | Ket qua do truc tiep tu file log tai `7770896` / `8ce261d` | File log trong repo | Kich thuoc tai thoi diem do (`disk` == `git cat-file -s`) |
|---|---|---|---|
| **Bo test (`npm test`)** | **`225/225` PASS**, `exit 0` (`12` icons + `10` products + `112` suppliers + `71` sync-epoch + `20` intershop) | `docs/test_full_check.log` | **`6.776` B** (`7770896`) |
| **I18N Guard (`check:i18n`)** | **`23/23` PASS (`0` vi pham)**, in ro `src/components/cart/CartDrawerModal.tsx` | `docs/i18n_full_check.log` | **`1.521` B** (`7770896`) |
| **Audit `--all` 119 file** | Quet **`119` file**, **`2.959` vi pham** (chay moi voi lookback ternary tach dong) | `docs/check_hardcoded_i18n_all.log` | **`502.273` B** (`8ce261d`) |
| **TypeScript (`tsc`)** | `homepage_exit=0` (`HOMEPAGE_TSC_OK`); `full_tsc_exit=2`, tong **`1.717`** loi (`TS6133 = 483`) | `docs/tsc_full_check.log` | **`246.337` B** (`7770896`) |
| **Bao mat Rule 10** | `ZERO_RULE10_VIOLATIONS` | `docs/rule10_scan.log` | **`78` B** (`7770896`) |
| **Build & Lean Guard** | Pre **`5/5`** + Post **`4/4` PASS**; `Injected Build ID: 7770896` | `docs/build_success.log` | **`18.966` B** (`8ce261d`) |

*(Luu y: Tai commit `9837e04` ke tiep, cac file log tren da duoc cap nhat len so do moi cua vong sua loi nho — xem [`docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`](./bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md)).*

---

## §4. Khoi Phuc An Toan

```bash
git revert 8ce261d 7770896 --no-edit && git push origin main && npm run deploy:all
```
