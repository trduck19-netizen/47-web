# Bao Cao Tong Ket Dot Va Khan Cap P0-HOTFIX, Chot P0.5 & Va Tron Bo 13 Loi P1 + 6 Nhom P2 Giao Dien (16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuoi commit da kiem chung & trien khai production**:
> - **Buoc 1 (`P0-HOTFIX` bao mat Discord Bot — trien khai khan cap len live truoc tien)**: `8c2b88de` (code + Suite `#106` Check 10) & `1a9b1771` (log xac minh live)
> - **Buoc 2 (`P0.5` — hoan thien parity `Migration 0107` & `Suite #107`)**: `4e299771`
> - **Buoc 3 (`UI-FIX` tron bo `13` loi `P1` + `6` nhom `P2` + Suite `#110`)**: `d54f6845` → `5026e818` → **`26c2faa4`** (SHA san xuat hien hanh tren ca 2 mien Cloudflare Pages)
> - **Luu y hien trang repo**: `Migration 0107` (P0.5), `Migration 0108` (Chang 8 Universal QR) va `Migration 0109` (10 Danh muc so + Co quoc gia thanh toan) da duoc ap dung thanh cong truoc do tren D1 `47webdanganh` (`schema_migrations = 109`); dot nay giu nguyen `0` migration moi, `0` goi npm moi, `0` dich vu tra phi Cloudflare (`$0`, Rule 15), `ALL_SELLER_TABS.length === 17`, `src/App.tsx = 1,497 <= 1,500` dong va bao toan nguyen ven `Pine Game Store` (`ACTIVE`).

---

## 1. Nguyen Nhan Goc Re & Pham Vi Xu Ly

### A. Buoc 1 — Dot `P0-HOTFIX` Bao Mat Discord Bot (`8c2b88de`)
1. **`[P0 CRITICAL]` Nguy co giai ma kho code tren don chua thanh toan (`functions/services/seller_discord_bot_service.ts`)**: Ham `loadDeliveredCodesForSession` va nhanh `/my-order` chua loc cung `so.status IN ('PAID','DELIVERED','COMPLETED') AND sc.status = 'SOLD'`, dan toi rui ro giai ma code o trang thai `PENDING_PAYMENT`, `EXPIRED` hoac `CANCELLED`.
2. **`[P1 HIGH]` Mat DM fallback sau phut 15 (`releaseExpiredDiscordBotHolds`)**: Mot cau `UPDATE` duy nhat truoc day gop ca qua han `interaction_token` (15 phut) lan don het han vao `CANCELLED_EXPIRED`, khien don thanh toan sau phut 15 khong con o `delivery_status = 'PENDING'` de giao ma du phong qua DM.
3. **`[P1/P2]` Chua khoa pham vi gian hang (`boundSellerId`)**: Cac ham `handleProductCheckoutEntry`, `createDiscordDirectOrder` va `dc:page:` chua ep chat `String(product.seller_id) === String(boundSellerId)` cho `BYO_BOT` va Linked Guild.
4. **`[P2]` Thieu chan `admin_locked` & `try/catch` giai ma secret (`functions/api/seller/discord-bot/actions.ts`)**: `sync_commands` va `test_owner_webhook` thieu kiem tra `admin_locked === 1` (`403 DISCORD_BOT_ADMIN_LOCKED`) va chua bat loi giai ma AES-GCM (`DISCORD_SECRET_DECRYPT_FAILED`).

### B. Buoc 2 — Chot Hoan Thien `P0.5` (`Migration 0107` & `Suite #107`, `4e299771`)
- Doi chieu 100% cac muc `P0.5` da trien khai tai `abbcc9ee` tren `main` (`0107_api_key_device_limits_v1.sql`, `d1_prod_schema.sql`, `verify-and-apply-d1-migrations.mjs`, `store_api_service.ts`, `user_ai_api_service.ts`, `SellerCenterView.tsx`, `devices.ts`) va dong not 2 khe ho sot lai:
  1. `src/components/UserAiKeysManager.tsx:267`: ha gia tri reset form `setFormMaxDevices(3)` xuong `1`.
  2. `functions/api/seller/api-keys/[id].ts:90`: tra kem ma loi `auth.errorCode` o nhanh `POST` (Rotate) dong nhat voi Create/Patch.

### C. Buoc 3 — Dot `UI-FIX` Tron Bo `13` Loi `P1` & `6` Nhom `P2` (`d54f6845` → `5026e818` → `26c2faa4`)
- **`P1-1`**: `ProductCheckoutModal.tsx` hien trung 2 hop canh bao vang khi Vi San TAT va shop chua mo cong truc tiep -> chan hop canh bao dau bang `platformWalletEnabled && ...`.
- **`P1-2`**: 14 thanh phan UI Storefront & Admin (`GiveawaysView`, `GameEventsList`, `DashboardModule`, `PrivateCodesModule`, `NewsModule`, `AdminGameEventsSubModule`, `newsService`, `SearchableGameSelect`, `CodeInventoryModule`, `GamesModule`, `FloatingNotificationModule`, `BookmarkDrawer`, `CodePlaygroundModal`, `EmailSubscriptionModal`, `UserProfileModal`) tu dung fallback `/game_icons/<slug>.webp` gay HTTP `410` -> chuyen toan bo ve `/package-placeholder.svg` hoac `/og-image.jpg` (bao toan `safeImageUrl.ts` cho Suite `#58`).
- **`P1-3`**: Bo sung tuyen `/platform-solutions` trong `src/App.tsx` (`1,497 <= 1,500` dong), `appRoutingHelpers.ts` va `MallFooter.tsx`.
- **`P1-4`**: Bo sung prop `onDarkSurface` cho `LanguageSelector.tsx` (`variant="compact"` mac dinh chu toi `text-slate-800` tren nen `bg-slate-100` o Light Mode + `whitespace-nowrap shrink-0`), truyen `onDarkSurface` tai `UniversalMallView` & `PlatformSolutionsView`, khoa `!bg-neutral-950/90 !border-neutral-800` chong quy tac `html.light header` tay trang header toi va tinh gon header Mobile `390×844` cua `PlatformSolutionsView` (`26c2faa4`) chong cat ngang.
- **`P1-5`**: Chuyen `UserProfileModal.tsx` len `z-[68]` (cao hon Mobile Bottom Nav `z-[65]`, thap hon Sticky Header `z-[70]` theo hop dong `test_post_2460494_ui_polish`) va giu nguyen URL `/en/account/ai-approvals` qua `appRoutingHelpers.ts` & `popstate` `App.tsx`.
- **`P1-6`**: Bo sung day du 15 khoa `admShellExt.img*` (gom 4 khoa `imgUploadTab*`) vao ca 6 goi `src/locales/packs/seller-{vi,en,zh,th,lo,ru}.json`.
- **`P1-7`**: Doi `xl:flex-row` sang `2xl:flex-row` tren header `SellerAffiliateManager.tsx` de khong bop cot trai o `1366×768`.
- **`P1-8 & P1-9`**: Them `min-w-[760px] lg:min-w-0` + `overflow-hidden` o `<td>` tai `DataTable.tsx`; can chinh lai ty le `%` cot (tong `100%`) va `truncate` + `title` o `SecurityLogsModule.tsx` & `WalletModule.tsx` (bao toan `OrdersModule` muot tren Mobile & `0px` tran ngang o `1366×768`).
- **`P1-10`**: Mo rong cot Thao Tac `NewsModule.tsx` len `17%` (`25/13/7/8/10/10/10/17`), bo `min-w-[200px] max-w-[260px]` xung dot `table-fixed`, thu gon nut theo `hidden xl:inline` + tuong phan Light/Dark.
- **`P1-11 & P1-12`**: Chuyen hoan toan `EventSchedulerModule.tsx` (`225` dong) va `ScamRiskModule.tsx` (`211` dong) tu dark-only `bg-neutral-*` sang cap lop Light/Dark tuong minh + `overflow-x-auto` (`min-w-[680px] lg:min-w-0`) cho toan bo 5 bang `ScamRiskModule`.
- **`P1-13`**: Tren Mobile `< sm`, `AdminTopbar.tsx` doi nut doi Theme vao menu Them, thu gon nut tien ich, doi `<h1>` sang `truncate sm:line-clamp-2` (khong con ep `"To / Qu"`), go URL avatar ngoai `api.dicebear.com` sang `/og-image.jpg`; `AdminSidebar.tsx` & `AdminLayout.tsx` dung `h-[100dvh]` (vua khit drawer di dong).
- **`P2-1..P2-6`**: Sua tuong phan & tran badge `/events` (`GameEventsList.tsx`); gan icon Lucide `<Smartphone />` cho `Cloud Phone` tren `/utilities` (`UtilitiesView.tsx`); noi dia hoa 6 ngon ngu toan bo chuoi EN lot o 7 module Admin (`ScamRiskModule`, `EventSchedulerModule`, `AdminDealHunterModule`, `SponsoredSlotsModule`, `SupplierConnectorsModule`, `NewsModule`, `SecurityLogsModule`) trong `src/locales/packs/admin-{ops,ops-b,growth}-*.json` (`+0 B` vao `src/locales/*.json`); ap dung `var(--font-multilingual-stack) !important` trong `src/index.css` cho tieng Thai & Lao; dang ky token `--color-danger-rgb` / `destructive` trong `tailwind.config.js` cho nut thung rac Seller (`SellerCenterView.tsx`); sua khoa `shopeePhysical.awaitingWaybillBadge` va thay sach Dingbat `➔/✕/✓/✔/✦` o 6 module Admin.

---

## 2. Tep Da Sua & Bo Sung
- **Backend & Tests (`8c2b88de`, `4e299771`)**: `functions/services/seller_discord_bot_service.ts`, `functions/api/seller/discord-bot/actions.ts`, `functions/api/seller/api-keys/[id].ts`, `src/components/UserAiKeysManager.tsx`, `scripts/tests/test_seller_discord_bot_dual_mode.ts`, `scripts/tests/test_p0_api_key_device_limit_and_mcp.ts`.
- **Storefront, Seller, Admin UI, Locale Packs & Suite `#110` (`d54f6845`, `5026e818`, `26c2faa4`)**: `73` tep UI/CSS/Tailwind/Locale Packs/Test (tong hop tai `git show --stat d54f6845 5026e818 26c2faa4`), bo sung moi [`scripts/tests/test_ui_fix_13p1_6p2_16_12.ts`](../scripts/tests/test_ui_fix_13p1_6p2_16_12.ts) va dang ky `test:ui-fix-13p1-6p2` trong `package.json`.

---

## 3. Kiem Thu Da Chay & Bang Chung Trong Repo
1. **10-Gate Clean-Worktree tren SHA `26c2faa4`** ([`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_26c2faa4.json`](release_metrics_26c2faa4.json), [`docs/tsc_ratchet_26c2faa4.log`](tsc_ratchet_26c2faa4.log)):
   - `DIRTY_FILES = 0`, **`10/10` cong PASS (`0` failed, `0` skipped)**.
   - `tscPass1`: `0` loi (`exitCode = 0`); `tscPass2`: **`1,222 <= 1,224`** (`baselineCurrent = 1,601`, `delta = -379`, `checkedChangedTsFiles = 204`, `perFileDiffZeroPassed = true`, `0` loi TS moi tren moi tep tao/sua).
   - `check:rule10`: `0` lo khoa; `check:i18n`: `0/0` vi pham (`IN_SCOPE 187/187`, toan san `209/209`); `check:locale-parity`: `PASS` (`6,729` khoa goc × `6` ngon ngu + `6` goi phan khu × `6`).
   - **Ngan sach Lean (`leanMatchesDeployExact = true`)**:
     - `AdminApp-BPWmRAQB.js`: **`237.05 KiB`** (`242,737 B`, du `362.95 KiB` so voi tran `600 KiB`)
     - `dist/_worker.js`: **`7.19 MiB`** (`7,536,209 B <= 8.20 MiB`)
     - `th-CaTs5ft3.js`: **`648.49 KiB`** (`664,055 B < 650 KiB`, **`+0 B`**)
     - Tong `dist`: `2,652` tep (`78.29 MiB`, manifest digest `97563e220b387dff...`)
   - **Toan bo bo kiem thu tu dong**: **`110/110` suites PASS** (`561 ✅ + 22 ✓ = 583` pass markers, `0` failed — gom Suite `#106` 10/10, Suite `#107` 8/8, Suite `#110` 11/11 va 2 Wrangler E2E suites).
   - `cartRiskBrowser`: `PASS`; `reportIntegrity`: `PASS`; `utf8LogGuard`: `PASS (323/323)`.
2. **Trien khai dong bo 2 mien Cloudflare Pages & Live Probes (`26c2faa4`)**:
   - [`docs/deploy_all_26c2faa4.log`](deploy_all_26c2faa4.log): `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 109`), `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_ALL_EXIT=0`.
     - Client Storefront: `https://613dc205.universal-mall-shop.pages.dev` → `https://universal-mall-shop.pages.dev` (`121` files uploaded)
     - Admin Console: `https://e25924bb.admin-universal-mall.pages.dev` → `https://admin-universal-mall.pages.dev` (`121` files uploaded)
   - [`docs/live_security_probes_26c2faa4.log`](live_security_probes_26c2faa4.log): **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`)**, `SHOP_X_BUILD_ID=26c2faa4`, `ADMIN_X_BUILD_ID=26c2faa4`.
   - [`docs/live_policy_links_26c2faa4.log`](live_policy_links_26c2faa4.log): **`36/36` tuyen HTTP `200 OK`**, `Failures: 0`, Sitemap & Anti-Fake MOIT `PASS`.
3. **Kiem chung truc quan trinh duyet Live (`26c2faa4`, Desktop `1366×768` & Mobile `390×844`, Light & Dark, VI & EN)**:
   - *Ghi chu cong cu (`GEMINI.md §1`)*: Phien nay chua ket noi duoc MCP `chrome-devtools`, nen su dung **Headless Chrome CDP truc tiep** lam phuong an du phong co ghi nhan minh bach va luu toan bo bang chung WebP vao repo.
   - [`docs/visual_qa_26c2faa4.log`](visual_qa_26c2faa4.log): **`11/11` ngu canh PASS** (`/vi/`, `/en/` Dark & Mobile, `/platform-solutions`, `/vi/giai-phap-san` Mobile `390×844`, `/events`, `/utilities`, `/giveaways`, `/seller`, `admin-universal-mall` Desktop & Mobile): `overflowPx = 0`, `0` anh vo (`66/66` anh nap thanh cong), `0` HTTP `410` `/game_icons/`, `0` console error, `0` loi mang `4xx`/`5xx`, `0` ky tu vo font (`▯`), thao tac chuyen ngon ngu `VI → EN` + **tai lai F5** giu ben `lang="en"` (`interactiveF5PersistPassed = true`).
   - Toan bo `11` anh chup nen WebP (`16.2–64.5 KB <= 350 KB`) luu tai [`docs/visual_evidence/ui_fix_13p1_16_12/`](visual_evidence/ui_fix_13p1_16_12/) da duoc tac nhan doc lap (`UI-FIX 13-P1 Live Screenshot Inspector`) kiem duyet tung pixel dat **`VISUAL_INSPECTION: PASS`** (dot kiem dau phat hien loi cat ngang header Mobile `390px` o `PlatformSolutionsView` tren `5026e818` va da va dut diem o `26c2faa4`).
   - *Pham vi chua dang nhap phien Admin/Seller noi bo*: Cac man hinh sau dang nhap Admin/Seller (`NewsModule`, `EventSchedulerModule`, `ScamRiskModule`, `SecurityLogsModule`, `WalletModule`, `AdminTopbar` sau login) duoc kiem chung tu dong qua `Suite #110` + `tsc` + `check:i18n` + `check:locale-parity` + `110/110` suites va lop vo Login/Onboarding live khong dung phien that.

---

## 4. Ket Qua Thuc Te
- Lo hong bao mat `P0` Discord Bot da duoc va va dong truc tiep tren production ngay tu Buoc 1 (`8c2b88de`).
- Toan bo `P0.5` (`Migration 0107`), `13` loi `P1` va `6` nhom `P2` giao dien (cong them loi cat header Mobile `390px` cua `PlatformSolutionsView` phat hien trong qua trinh kiem duyet pixel) da duoc xu ly triet de, chay xanh **`110/110`** suites va live dong bo tren ca `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev` tai ban build **`26c2faa4`**.
- Khong cat tag `v*` / khong chay `npm run release`, giu nguyen trang thai san sang cho buoc tiep theo.

---

## 5. Danh Sach Commit ID
- `8c2b88de` — `fix(security): P0-HOTFIX Discord Bot paid-status code guard, DM fallback preservation, boundSellerId & admin_locked`
- `1a9b1771` — `docs(release): record P0-HOTFIX 8c2b88de clean-worktree, live deploy & probes logs`
- `4e299771` — `fix(p0.5): set UserAiKeysManager reset default max_devices=1 and propagate rotate errorCode`
- `d54f6845` — `fix(ui): resolve all 13 P1 and 6 P2 storefront/seller/admin UI, Light/Dark, i18n & 410 icon bugs (Suite #110)`
- `5026e818` — `fix(ui): place UserProfileModal at z-[68] (above bottom nav z-[65], below sticky header z-[70])`
- `26c2faa4` — `fix(ui): prevent PlatformSolutionsView 390px mobile header clipping & LanguageSelector nowrap`

---

## 6. Lenh Khoi Phuc (`Rollback`)
- Hoan tac rieng cum `UI-FIX` (van giu nguyen ban va bao mat `P0-HOTFIX` `8c2b88de` va `P0.5` `4e299771`):
  ```bash
  git revert --no-edit 26c2faa4 5026e818 d54f6845
  ```
- Hoac khoi phuc dong thoi ban deploy truoc tren Cloudflare Pages Dashboard (`universal-mall-shop` & `admin-universal-mall` -> Deployment `8c2b88de`) ma khong can dong toi D1 (`0` thay doi schema D1 trong dot nay).
