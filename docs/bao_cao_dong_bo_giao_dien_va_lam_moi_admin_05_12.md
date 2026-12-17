# Bao Cao Dot Phat Hanh: Dong Bo Giao Dien Web Khach/Seller & Lam Moi Cong Quan Tri (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien:** 05/12/2026
- **Chuoi Commit Ma Nguon Da Trien Khai:** `7bb7cff` → `6bc26b2` → **`e698a7a`** (tren nen `395e1d2`)
- **Moi truong Live Production:**
  - Web Khach (Storefront & Seller): `https://universal-mall-shop.pages.dev` (ban trien khai `https://4e935131.universal-mall-shop.pages.dev`, `X-Build-Id: e698a7a`)
  - Cong Quan Tri (Admin Console): `https://admin-universal-mall.pages.dev` (ban trien khai `https://6d249bd9.admin-universal-mall.pages.dev`, `X-Build-Id: e698a7a`)
- **Ranh gioi an toan da bao toan 100%:**
  - `0` tep chinh sua trong `apps/scamer/**`
  - `0` thay doi schema/migration D1 (`79/79` giu nguyen)
  - Khong xoay khoa `key_system_master`, giu nguyen 7 co tinh nang hang so & Peer Market Pilot o trang thai **TAT** tren live
  - Ngan sach tinh gon: `AdminApp` chunk `594.27 KB < 600 KB`, `dist/_worker.js` `6.92 MB <= 10 MB`, `dist/` `70.58 MB <= 85 MB`

---

## 1. Tong Hop Hang Muc Da Trien Khai

### A. Dong Bo Giao Dien Web Khach & Seller (`A1–A8`)
1. **A1 — Loi `<dialog>` Top Layer, Toast Popover & Dieu phoi lop:**
   - Tao [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx) su dung native `<dialog>` + `showModal()`, khoa cuon nen chuan CSS (`dialog:modal { overscroll-behavior: contain; }` trong [`src/index.css`](../src/index.css)), fallback light-dismiss bang `getBoundingClientRect()` cho Safari, dong `Escape` tung lop, va tra focus ve nut kich hoat.
   - Chuyen 6 modal/drawer trong yeu len `AccessibleModalShell`: `ProductDetailModal`, `CartDrawerModal`, `AuthModal`, `ProductCheckoutModal` (gom ca hop xac nhan chenh lech gia long nhau), `WishlistDrawerModal`, `MallGuaranteeModal`; dieu phoi dong cheo trong [`src/App.tsx`](../src/App.tsx).
   - Nang [`src/components/Toast.tsx`](../src/components/Toast.tsx) len Popover API (`popover="manual"`) tu tai noi phia tren `<dialog>` Top Layer; tu an `MarketingNotificationToast` & `FloatingAnnouncement` khi modal dang mo.
2. **A2 — Trai nghiem `ProductDetailModal` Di Dong (`390×844`):**
   - Dao khoi tom tat mua hang (gia, ton kho, toc do giao, bao chung, chon goi, so luong) len dau tren man hinh `< lg` (`order-1 lg:order-2`) truoc thu vien anh.
   - Ghim thanh CTA day `[data-testid="mobile-sticky-cta-bar"]` ho tro `env(safe-area-inset-bottom)` va `scroll-padding-bottom`, dong bo hanh dong mua/dang nhap/cuon canh bao rui ro.
3. **A3 — Nguon Su That Duy Nhat (SSOT) Giao Hang & Bao Chung `48H–168H`:**
   - Tao [`src/utils/fulfillmentAndEscrowPolicy.ts`](../src/utils/fulfillmentAndEscrowPolicy.ts) tach bach: (1) toc do giao (`AUTO_VAULT` / `MANUAL_ON_DEMAND` / `SUPPLIER_API` / `PHYSICAL_COURIER`), (2) thoi han/bao hanh goi, va (3) khung giu tien Vi Core (`48h` hang so / `168h` hang vat ly, `0₫` voi Direct SePay/MoMo/Peer).
   - Loai bo hoan toan mau thuan `"Standard processing"` ben duoi `"Instant (automated)"` trong `ProductDetailModal.tsx`, dong bo Hero Banner + the phu `48H–168H` trong `UniversalMallView.tsx`, `vi.json`, `en.json`.
4. **A4 — Kiem Toan San Pham Test Cong Khai & Chong Ro Ri Cache Cu:**
   - Tao [`scripts/audit-public-test-artifacts.mjs`](../scripts/audit-public-test-artifacts.mjs) kiem tra chi doc 5 endpoint cong khai (`/api/sync-lite`, `/api/products`, `/api/search?q=Test`, `/api/search?q=Goi`, `/api/sponsored/active`) — xac nhan **`0` san pham test cong khai** (chi con 2 goi that `anhlinh`).
   - Bo sung kiem soat phien ban cache `pine_catalog_epoch_v1` trong [`src/services/dataService.ts`](../src/services/dataService.ts).
5. **A5 — Song Ngu Danh Muc `/en/store` & Popup Chao Mung:**
   - Tao [`src/utils/storeCategoryLocalization.ts`](../src/utils/storeCategoryLocalization.ts) anh xa 100% ID danh muc sang tieng Anh sach va gop muc trung `other` ("Hang So") vao `digital` ("Digital Goods") → con duy nhat 1 the `"Digital Goods"`, `0` nhan tieng Viet lot sang `/en/store`.
   - Mo rong [`src/types/floatingNotification.ts`](../src/types/floatingNotification.ts), [`src/components/FloatingAnnouncement.tsx`](../src/components/FloatingAnnouncement.tsx), va [`src/admin/modules/FloatingNotificationModule.tsx`](../src/admin/modules/FloatingNotificationModule.tsx) ho tro day du `title_en`/`message_en`/`ctaText_en`/`secondaryButtonText_en`, tu dich mau chao mung mac dinh, va gan `lang="vi"` cho thong bao tuy bien chua co ban dich EN.
6. **A6 — Thong Nhat The San Pham Tren Toan San:**
   - Tao [`src/utils/productCardPresenter.ts`](../src/utils/productCardPresenter.ts) thong nhat huy hieu tin cay (`Mall` / `Verified`), nhan giao hang, dinh dang tien te va nhan CTA trung thuc xuyen suot Trang chu, Flash Sale, Store Grid/List va `ProductCard.tsx`.
7. **A7 & A8 — Vung Cham Di Dong, Dang Nhap Admin & Go FOMO Toast Khoi Admin:**
   - Nang nut Tim kiem / Yeu thich / Gio hang tren header di dong len `44×44px` co `aria-label` VI/EN.
   - Mo rong nut an/hien mat khau tai [`src/admin/components/AdminLoginGuard.tsx`](../src/admin/components/AdminLoginGuard.tsx) len `40×40px` (`touch-target-44`) kem `aria-pressed` & `<label htmlFor>`.
   - Go hoan toan import va render `MarketingNotificationToast` khoi [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx).

### B. Lam Moi Giao Dien Cong Quan Tri (`B1–B6`)
1. **B1 — Vo Admin (`AdminTopbar.tsx`, `AdminSidebar.tsx`):** Uu tien do rong tieu de (`flex-1 min-w-0`), gom cong cu phu (Tao nhanh, Dong bo D1, Trang khach, PSEUDO) vao menu `"Them ⋯ / More ⋯"`; them `aria-current="page"` & tu cuon muc active tren Sidebar.
2. **B2 — Hop Thoai Dung Chung & Tinh Nang Hang So (`FormModal.tsx`, `ConfirmModal.tsx`, `DigitalFeaturesModule.tsx`):** Nang `FormModal` & `ConfirmModal` len `AccessibleModalShell` (mac dinh `autoFocus` nut Huy voi `danger`/`warning`); chuyen ca 3 modal cua `DigitalFeaturesModule` sang `FormModal`, mo rong vung bam `role="switch"` len `48×36px` kem `aria-describedby` giai thich khoa GD2, bo sung banner loi kem nut tai lai.
3. **B3 — Dashboard & Nhat Ky (`StatCard.tsx`, `DashboardModule.tsx`, `MultiLineAnalyticsChart.tsx`, `RecentBalanceChangesWidget.tsx`):** KPI dong deu chieu cao (`h-full`), che do `compact`, xoa `'so voi hom qua'` ghi cung; tach bach VND doanh thu don va Core nap vi; gop tieu de ngay tren danh sach bien dong so du tranh lap ngay tung dong.
4. **B4 — Don Hang, Kho Ma & Duyet San Pham (`ordersSyncFormat.ts`, `OrdersModule.tsx`, `DataTable.tsx`, `StatusBadge.tsx`, `CodeInventoryModule.tsx`, `SellerModerationModule.tsx`):** Thay ma ky thuat `COMPLETE_EMPTY` bang nhan van hanh VI/EN; thu gon 3 KPI don hang (`StatCard compact`) va chuyen bo loc phu sang panel `"Bo loc nang cao / Advanced Filters"` co badge dem; dua modal cau hinh API van chuyen len `FormModal`; can phai so tien/ton kho `tabular-nums` va thong nhat `StatusBadge`.
5. **B5 — Tach Lazy Cau Hinh San TMDT 4 Nhom (`SellerMarketplaceConfigPanel.tsx`):** Tach tab `config` thanh chunk lazy `React.lazy`, chia 4 nhom dieu huong ban phim (`role="tablist"`), gan don vi canh o nhap (`Core`, `VND`, `gio`, `SP`, `%`), dem so thay doi chua luu theo tung nhom, giu nguyen gia tri chua luu khi chuyen tab, validation tu focus o loi dau tien, thanh luu dinh duy nhat kem nut Hoan tac, ho tro du Light Mode & Dark Mode chuan Admin.

---

## 2. Ket Qua Kiem Dinh Tu Dong & Do Luong Thuc Te (`e698a7a`)

| Cong / Hang Muc | Ket Qua | So Lieu Thuc Te Tu Log Tho | Tep Log Bang Chung |
|---|---|---|---|
| **1. `tsc` Pass 1 (`tsconfig.homepage.json`)** | PASS | Exit code `0`, `DIRTY_FILES=0` | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **2. `tsc` Pass 2 (Full Repo)** | PASS | `1,601` loi vs moc `1,612` (**giam `-11` loi**), `ts7016=0`, `ts2339CodeInv=0` | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **3. Rule 10 Secrets Scan** | PASS | `TOTAL_VIOLATIONS=0`, `DIRTY_FILES=0` | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **4. i18n Hardcoded Scanner** | PASS | `73/73` tep sach `0` chuoi tieng Viet cung | [`docs/i18n_check.log`](i18n_check.log) |
| **5. Lean Guard & Build** | PASS | `AdminApp 594.27 KB < 600 KB`, `_worker.js 6.92 MB`, `dist/ 70.58 MB`, `0` warnings | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_e698a7a.log`](deploy_all_e698a7a.log) |
| **6. Full Test Suite (`npm test`)** | PASS | **`43/43` suite PASS (`166` checkmarks passed, `0` failed)**, gom `test:ui-sync-admin` `8/8` | [`docs/test_suite_full.log`](test_suite_full.log) |
| **7. Cart Risk Browser (Chromium)** | PASS | PASS `vi` + PASS `en` tren native `<dialog>` Top Layer | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **8. Deploy Cloudflare Pages (`deploy:all`)** | PASS | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, Shop `102` tep (`4e935131`), Admin `102` tep (`6d249bd9`), `DIRTY_POST=0` | [`docs/deploy_all_e698a7a.log`](deploy_all_e698a7a.log) |
| **9. Live Release Parity & Health** | PASS | `X-Build-Id=e698a7a` ca 2 mien; D1 `shop 7–8 ms`, `admin 4–6 ms`; Queue `/health` `200` | [`docs/verify_pages_release_e698a7a.log`](verify_pages_release_e698a7a.log) |
| **10. 36 Route Chinh Sach & MOIT Guard** | PASS | `36/36` HTTP `200 OK`, `14/14` sitemap URLs, `0` huy hieu BCT gia | [`docs/verify_policy_links_e698a7a.log`](verify_policy_links_e698a7a.log) |
| **11. Kiem Toan San Pham Test Cong Khai** | PASS | `0` san pham test tren 5 endpoint cong khai (`2` goi that `anhlinh`) | [`docs/audit_public_test_artifacts_e698a7a.log`](audit_public_test_artifacts_e698a7a.log) |
| **12. Chrome CDP Truc Quan & Tuong Tac** | PASS | `0` console errors, `0px` tran ngang moi viewport (`390×844`, `1280×720`, `1366×768`) | [`docs/visual_cdp_verify_e698a7a.log`](visual_cdp_verify_e698a7a.log) |

### Bang So Sanh Do Dac Truoc → Sau (Chrome CDP Thuc Te)
| Chi So UI/UX | Truoc | Sau (`e698a7a`) |
|---|---|---|
| Mobile Header Touch Targets (`390×844`) | Search `28px`, Cart/Wishlist `36px` | **Search `44×44px`, Wishlist `44×44px`, Cart `44×44px`** |
| Mobile `ProductDetailModal` CTA (`390×844`) | Bi day duoi 3–4 man cuon, header de | **Native `<dialog>` Top Layer (`top=0`), thanh CTA ghim day `97px` (`747→844px`)** |
| `/en/store` danh muc tieng Viet / trung `"Digital Goods"` | Lot nhan VI + 2 the `"Digital Goods"` | **`0` nhan VI, dung `1` `"Digital Goods"`** |
| Admin Login (`1280×720`) | FOMO toast xuat hien, mat mat khau `16×16px` | **`0` FOMO toast, mat mat khau `40×40px` + `aria-pressed`** |
| Admin Topbar do rong tieu de (`1280×720`, mo sidebar) | `213px` (bi cat chu) | **`567px` (hien thi tron tieu de)** |
| Admin Orders vi tri dau bang `<thead>` (`1280×720`) | `y = 441px`, lo `COMPLETE_EMPTY` | **`y = 281px` (`< 320px`), `0` `COMPLETE_EMPTY`** |
| Admin Digital Features Switch & Modal Focus | `fixed inset-0`, chua tra focus | **Switch `48×36px`, `<dialog>` tra focus ve dung nut `Chi tiet` khi bam `Escape`** |
| Admin Platform Config (`1280×720` Light Mode) | 1 form dai, nen toi lech Light Mode | **4 nhom `role="tablist"`, Light/Dark chuan, giu thay doi chua luu giua cac tab** |
