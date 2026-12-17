# Bao Cao Dot Phat Hanh #549 — He Thong Vi Tri Tai Tro Tu Phuc Vu & Dau Gia Theo Ngay (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay phat hanh**: `05/12/2026`
- **Commit ma nguon da trien khai live**: `3aa639a` (chuoi 3 commit: `d732a04` → `aa249b4` → `3aa639a`)
- **Moi truong da cap nhat**:
  - **Web Khach (Storefront + Cong Doi Tac Ngoai + Cong Nguoi Ban)**: https://universal-mall-shop.pages.dev (deployment `https://6bc1b685.universal-mall-shop.pages.dev`, `X-Build-Id: 3aa639a`)
  - **Cong Doi Tac Ngoai VI / EN**: https://universal-mall-shop.pages.dev/quang-cao va https://universal-mall-shop.pages.dev/en/ads
  - **Cong Nguoi Ban Tab Tai Tro**: https://universal-mall-shop.pages.dev/seller#/sponsored va https://universal-mall-shop.pages.dev/en/seller#/sponsored
  - **Web Quan Tri (Admin Console)**: https://admin-universal-mall.pages.dev/#/sponsored-slots (deployment `https://70e52d17.admin-universal-mall.pages.dev`, `X-Build-Id: 3aa639a`)
- **Ranh gioi bao ve tuyet doi**: `0` thay doi trong `apps/scamer/**`, giu nguyen co Peer Market Pilot = TAT (`enabled: false, allow_create: false`), khong dung khoa `key_system_master`.

---

## 1. Tom Tat 8 Quyet Dinh Kien Truc Da Trien Khai Day Du (Giai Doan 1 + 2 + 3)

1. **3 Khu Vuc Hien Thi (Khong ban Hero Banner)**:
   - `FLASH_SALE_TOP`: toi da `4` slot ghim dau dai Flash Sale Trang chu (`60.000 Core/ngay`, san dau gia `50.000 Core`).
   - `CATEGORY_SEARCH_TOP`: toi da `4` slot ghim dau Ke Nganh Hang & Tim Kiem (`45.000 Core/ngay`, san dau gia `35.000 Core`).
   - `FEATURED_STORES_STRIP`: toi da `6` the ngang **"Gian Hang & Doi Tac Noi Bat"** (`50.000 Core/ngay`, san dau gia `40.000 Core`), da dang ky trong `HOMEPAGE_SECTIONS_REGISTRY` de bat/tat & sap xep vi tri trong Admin.
2. **Dinh Gia Lai (Hybrid Pricing)**:
   - **Goi Co Dinh**: `1 / 3 / 7 / 30` ngay giam `0% / 5% / 12% / 25%` + ap dung **Voucher Quang Cao** (`sponsored_ad_vouchers`).
   - **Dau Gia Theo Ngay**: Dau gia Core/ngay, gia cao xep truoc, Top `N` thang slot.
3. **Thanh Toan 2 Vi Nguyen Tu & Tu Gia Han**:
   - Ho tro **Vi Core Ca Nhan** (`members.balance`) va **So Du Doanh Thu Kha Dung Gian Hang** (`sellers.available_balance_core`, dieu khien boi cong tac Admin `allow_seller_revenue_wallet`), ghi so cai `seller_ledger` loai `'FEE'`/`'ADJUST'` giu sai so doi soat `0.00` + tuy chon **Tu gia han**.
4. **2 Nhom Nha Quang Cao Doc Lap**:
   - **Gian hang noi bo**: Tu dat mua/dau gia tai `/seller#/sponsored` (`/en/seller#/sponsored`).
   - **Doi tac ngoai**: Tu dat mua/dau gia tai `/quang-cao` (`/en/ads`) bang tai khoan thanh vien + Vi Core, khong can mo gian hang, co trinh nen anh WebP `<= 150 KB` phia trinh duyet va xem truoc the truc tiep.
5. **Chot Dau Gia Tu Dong & Hoan Tien 100% Mien Phi**:
   - Tam giu Escrow Core khi dat gia (chi tru phan chenh lech khi nang gia) → Cron `/api/cron/billing-sweep` (hoac nut chot thu cong Admin) tu xep hang Top `N` thang (hoa xet nguoi dat som hon) va hoan **100% Core mien phi tuc thi** ve dung vi goc cho moi nguoi thua.
6. **An Toan Tuyet Doi Cho Web Ngoai**:
   - Cong tac Admin chon che do kiem duyet (`HYBRID` / `AI_AUTO` `>= 90` diem / `MANUAL_ONLY`) rieng cho noi bo & doi tac ngoai; bo loc URL bat buoc `https://`, chan rut gon link (`bit.ly`, `tinyurl.com`, ...) va IP noi bo/SSRF (`127.0.0.1`, `192.168.x.x`, `localhost`); the gan nhan minh bach **`Tai tro • Web ngoai ↗`** va hop thoai native `<dialog>` canh bao **khong thuoc Bao chung 168 gio** truoc khi mo `target="_blank" rel="noopener noreferrer nofollow sponsored"`.
7. **Dieu Kien, Chong Doc Quyen, Tu Tam Dung Het Hang & Xu Ly Vi Pham**:
   - Shop noi bo bat buoc tang rui ro `SAFE` & Uy tin `>= 60` (tuy chinh + cong tac `allow_trial_sellers`); gioi han toi da `2` slot/nha quang cao/khu vuc; tu dong tam dung (`PAUSED_OOS`) & an tuc thi khi san pham het hang (tinh chuan ton kho thuc `seller_codes` cho hang so `AUTO_VAULT` va `stock_quantity` cho hang vat ly) va tu khoi phuc khi nap lai hang; vi pham / khoa shop / rui ro `HIGH`–`BLOCKED` bi go trong `0s` hoan `0d` (`FORFEITED_VIOLATION`); huy van hanh tu Admin hoan ty le thoi gian con lai (`CANCELLED_REFUNDED`).
8. **Tang Truong & Do Luong ROAS**:
   - Admin co nut **Tang Slot 0d** 2 cu nhap (`ADMIN_GRANT`) + quan ly Voucher Quang Cao; chong spam F5 `30` phut cho luot hien thi & luot bam (`sponsored_click_dedup_logs`); gan attribution don hang & doanh thu vao chien dich.

---

## 2. Bang Chung Kiem Chung Tu Dong (Trich Truc Tiep Tu Log Tho Tren Clean Worktree `3aa639a`)

| Cong Kiem Chung | Ket Qua Thuc Te | Tep Log Tho Trong Repo |
| --- | --- | --- |
| Clean Worktree & Git Status | `dirtyFiles=0` o dau phien (`cleanWorktree=true`, `SHA=3aa639a`). *Dinh chinh hau kiem §3 #5*: tai `3aa639a`, cong 6/7 & 7/7 ghi `DIRTY_FILES=1` do `e2e_wrangler_trust_visual.mjs` ghi `docs/trust_visual_check.log` vao temp worktree — da va triet de o Dot #550 (`fb59add`, dat `DIRTY_FILES=0` xuyen suot 7/7 cong). | `docs/release_verification_summary.json` |
| TypeScript Pass 1 (`tsconfig.homepage.json`) | `exitCode=0` (`0` loi) | `docs/tsc_check_success.log` |
| TypeScript Pass 2 (`tsconfig.json`) | `1,610` loi vs moc `1,612` (`delta=-2`, `0` loi o tep Sponsored) | `docs/tsc_full_check.log` |
| Rule 10 Security Scan | `exitCode=0`, `TOTAL_VIOLATIONS=0` | `docs/rule10_secrets_check.log` |
| i18n Hardcoded Guard (`check:i18n`) | `exitCode=0`, **`68/68` tep PASS** (`0` chuoi cung) | `docs/i18n_check.log` |
| Lean Architecture Guard (`check:lean`) | `exitCode=0`, **`9/9 PASS`**, `0` canh bao (`AdminApp 588.99 KB < 600 KB`, `dist/_worker.js 6.71 MB <= 10 MB`, `dist/ 70.43 MB <= 85 MB`) | `docs/deploy_all_3aa639a.log` |
| Full Regression Suite (`npm test`) | `exitCode=0`, **`40/40` suite PASS** (`146` checkmarks passed, `0` failed; gom `test:sponsored-slots` `10/10 PASS`, `test:seller-portal` `47/47 PASS`) | `docs/test_suite_full.log` (rolling) |
| Cart Risk Browser Smoke | `exitCode=0` | `docs/cart_risk_browser.log` (rolling) |
| Remote D1 Migration `0077` & Deploy All | `schema_migrations total=77`, `has_0077=true`, `sponsored_tables=6/6`, `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`. *Giai thich §5.6*: `DEPLOY_SHOP_UPLOADED=0`/`DEPLOY_ADMIN_UPLOADED=0` tren `3aa639a` la do toan bo **`109` tep frontend moi** (nang tong len `2561` tep) da duoc tai len 8 phut truoc o commit `aa249b4` (`docs/deploy_all_aa249b4.log`, deployments `7301c87c` / `f8d33e45`), con `3aa639a` chi sua 3 tep backend Worker `.ts` + 1 tep test nen Wrangler chi bien dich & trien khai `_worker.js` moi (`6bc1b685` / `70e52d17`). *Ghi chu minh bach §6*: `GEMINI_API_KEY` hien chua cau hinh tren Cloudflare Pages nen lop AI kiem duyet mac dinh dung cac lop xac dinh (allowlist + rule engine + scam DB). | `docs/deploy_all_aa249b4.log`, `docs/deploy_all_3aa639a.log` |
| Production Health & Policy Links Audit | `PRODUCTION_VERIFY_EXIT=0` (D1 Shop `7–10 ms`, Admin `7–8 ms`); **`36/36` route chinh sach HTTP `200 OK`** (`X-Build-Id=3aa639a`); `/sitemap.xml` co `/quang-cao` & `/en/ads` | `docs/prod_verify_3aa639a.log`, `docs/policy_links_verify_3aa639a.log` |

---

## 3. Kiem Chung Truc Quan Trinh Duyet That & Don Sach Rule 7

- **Du lieu kiem thu tam thoi (`__TEST_VERIFY__`)**: Da mo tam 4 chien dich gan tien to `__TEST_VERIFY__` (`sp_test_verify_z1` o `FLASH_SALE_TOP`, `sp_test_verify_z2` o `CATEGORY_SEARCH_TOP`, `sp_test_verify_z3_shop` & `sp_test_verify_z3_ext` o `FEATURED_STORES_STRIP`) dung 2 san pham so `AUTO_VAULT` that tren D1 (`stock_quantity=0`, ton kho `seller_codes` that `2` & `1`).
- **Ket qua kiem tra truc quan Chromium tren `https://universal-mall-shop.pages.dev`**:
  1. **Trang chu VI (`1366×768`)**: Hien thi du ca 3 khu vuc tai tro, dung nhan `Tai tro` va `Tai tro • Web ngoai ↗`; bam the doi tac ngoai mo dung native `<dialog data-sponsored-leave-dialog="true">` (`open=""`, `role=null`, `aria-modal=null`, canh bao Bao chung 168 gio, `rel="noopener noreferrer nofollow sponsored"`), bam **"Quay lai San"** dong sach; tran ngang `0px`, `0` loi console/page.
  2. **Trang `/quang-cao` VI (`1366×768`)**: Mo duoc tu lien ket chan trang **"Quang cao & Dat Slot Top"**, hien thi du 3 the khu vuc & slot trong (`3/4`, `3/4`, `4/6`), bo tao the + xem truoc truc tiep; bam **"Thu hop thoai canh bao roi san"** mo va dong `<dialog>` chinh xac; tran ngang `0px`, `0` loi console/page.
  3. **Trang chu EN (`/en/`, `1280×720`)**: Dung nhan `Sponsored`, `Sponsored • External Site ↗`, tieu de `Featured Stores & Partners`, `0` chuoi tieng Viet sot trong thanh phan tai tro, tran ngang `0px`.
  4. **Trang `/en/ads` EN (`1280×720`)**: Toan bo tieu de, 3 khu vuc (`Homepage Flash Sale Top`, `Category Shelf & Search Top`, `Featured Stores & Partners Strip`), trinh tao the & xem truoc hien thi chuan tieng Anh, `0px` tran ngang, `0` loi console/page.
- **Doi soat don sach Rule 7 sau khi chup kiem chung**:
  - Da xoa sach `4` ban ghi `sponsored_campaigns` va `5` ban ghi `sponsored_click_dedup_logs` mang tien to `sp_test_verify_%` tren remote D1.
  - Xac nhan truc tiep: `residual_test_campaigns = 0`, `residual_test_logs = 0`, va `GET https://universal-mall-shop.pages.dev/api/sponsored/active` tra `{"success":true,"enabled":true,"zones":{"FLASH_SALE_TOP":[],"CATEGORY_SEARCH_TOP":[],"FEATURED_STORES_STRIP":[]}}`.

---

## 4. Quy Trinh Khoi Phuc An Toan (Rollback)
- Khoi phuc khong pha huy lich su:
  ```bash
  git revert 3aa639a aa249b4 d732a04 --no-edit
  npm run deploy:all
  ```
- Hoac tat khan cap toan bo tinh nang ma khong can rollback code: vao **Admin → Vi Tri Tai Tro (`/#/sponsored-slots`) → Tat cong tac he thong** (`PUT /api/admin/sponsored/config` voi `{"enabled": false}`).
