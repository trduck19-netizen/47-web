# Bao Cao Kiem Thu Truc Quan & Khac Phuc Tron Bo Dot Phat Hanh Ngay 12/12/2026 (`0a7fadb` → `cbad0f4`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Moc truoc va (Pre-Fix Live):** `0a7fadb` (tai lieu `b213191`) — phat hien **1 P0 (`Minified React error #310` o `/seller`)**, **4 nhom P1** va **3 nhom P2**.  
> **Moc sau va dang chay Live (Post-Fix Production):** **`cbad0f4`** (chuoi va `e9f48c8 → 2503a00 → c9bfc02 → 7878493 → cbad0f4`, `X-Build-Id=cbad0f4`)  
> **Mien Live da kiem chung:** `https://universal-mall-shop.pages.dev` (`4cf386fc.universal-mall-shop.pages.dev`) & `https://admin-universal-mall.pages.dev` (`308768ef.admin-universal-mall.pages.dev`)  
> **Moi truong Tier B (Full-Stack co lap):** `wrangler pages dev dist` (`dist/` cua `cbad0f4` o `127.0.0.1:8799`) + SQLite D1 cuc bo tu `schema/d1_prod_schema.sql` (`91/91` bang, du lieu tong hop gan tien to thu nghiem, don sach sau kiem thu)  
> **Ghi chu cong cu trinh duyet (`GEMINI.md §1`):** Phien hien tai chua ket noi MCP `chrome-devtools`; toan bo kiem thu truc quan, tuong tac DOM, do console/mang va chup anh duoc thuc thi bang **Chrome Headless that qua giao thuc CDP WebSocket** o ca hai khung nhin Desktop (`1366×768`) va Mobile (`390×844`), ket hop hai luot kiem toan pixel doc lap 19 anh `.webp` qua subagent `research` (`1dfbadcc` truoc va, `8faf92ea` hau kiem sau va tren `7878493` va `cbad0f4`).

---

## 1. Tom Tat Doi Chieu Truoc Va Sau Khi Khac Phuc (`0a7fadb` → `cbad0f4`)

| Hang muc kiem thu | Truoc va (`0a7fadb`) | Sau va (`cbad0f4`) | Bang chung xac nhan |
| :--- | :--- | :--- | :--- |
| **Kenh Nguoi Ban sau dang nhap (`V-11..V-15`)** | **Sap P0 React `#310`** (`visibleTabs=0`, ErrorBoundary chu Viet cung) | **PASS 100%** (`visibleTabs=14`, an 3 tab Vi, `DORMANT → TRIAL`, luu & F5 Crypto/Alipay, Bot Telegram) | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp) .. [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) |
| **Chan tai phat Hook-After-Return (AST CI Guard)** | Chua co rao AST kiem thu tu Hook | **DAT (`HOOK_AFTER_RETURN_COUNT=0`)** qua `scripts/check-react-hooks-order.mjs` nhung trong `scripts/build.cjs` + Suite `#80` | [test_post_qa_12_12_fixes.ts](scripts/tests/test_post_qa_12_12_fixes.ts) |
| **Be mat Storefront & Footer khi Vi San TAT (`V-04`, `V-05`, `V-08`)** | Sot chu `Core Wallet`, `168h physical`, `LUCKY WHEEL & CORE REWARDS`, `earn Core wallet cashback`, `Direct SePay & MoMo`, thieu Crypto/Alipay o Footer & popup Mobile de nut | **PASS 100%** (`slide1CoreLeak=false`, `live copy matches=0`, Footer hien du `Crypto (USDT)` & `Alipay`, 0 chu `Core Wallet`, Mobile `left-2.5 right-16 max-w-[292px]` thoang FAB) | [02_live_en_mobile.webp](docs/visual_evidence/full_day_qa_12_12/02_live_en_mobile.webp), [03_live_lang_dropdown_vi_4th.webp](docs/visual_evidence/full_day_qa_12_12/03_live_lang_dropdown_vi_4th.webp), [05_live_wallet_off_pc.webp](docs/visual_evidence/full_day_qa_12_12/05_live_wallet_off_pc.webp) |
| **Seller KPIs, Topbar Gateway & Telegram Bot (`V-11`, `V-14`, `V-15`)** | Landing ro `Fashion/Beauty` & `Core Wallet`; KPI hien `0 Core`; Topbar hien `"No payout gateway"` du bat Crypto/Alipay; Bot subtext ghi `Physical` | **PASS 100%**: KPI hien **`0 VND`** (`zeroCoreKpi=0`), Topbar hien **`Crypto & Alipay`** xanh (`cryptoAlipayPill=true`), Bot ghi **`Digital variants / custom bundles / buyer notes`**, blocker kiem du 4 cong | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp), [13_seller_crypto_alipay_config.webp](docs/visual_evidence/full_day_qa_12_12/13_seller_crypto_alipay_config.webp), [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) |
| **Buyer Checkout & Admin Portal (`V-16..V-20`)** | Checkout EN hien `Core` & ten nganh tieng Viet; Admin hien `"4 focused groups"` & `TRIAL Max Product Price (Core)` | **PASS 100%**: Checkout EN hien `VND 100,000` / `Software, AI & SaaS Tools` / `$3.95` / `¥28.31` / khoa toi thieu `3,000 VND`; Admin hien **`5 focused groups`** & **`TRIAL Max Product Price (VND)`** | [15_checkout_crypto_alipay_usd.webp](docs/visual_evidence/full_day_qa_12_12/15_checkout_crypto_alipay_usd.webp), [19_admin_promo_quotas.webp](docs/visual_evidence/full_day_qa_12_12/19_admin_promo_quotas.webp) |
| **10-Gate Clean-Worktree & Live Security Probes** | Chua chay lai cho chuoi va | **10/10 Gates PASS (`80/80` suites, `470` pass markers), `36/36` route chinh sach `200`, Live HTTP Security Probes `8/8` PASS** | [release_verification_summary.json](docs/release_verification_summary.json), [live_security_probes_cbad0f4.log](docs/live_security_probes_cbad0f4.log) |
| **Tong hop Console / PageError / Mang 4xx-5xx (`V-21`)** | `localConsole=10` (crash React `#310`) | **Live `0/0/0` & Local `0/0/0`** (`0` loi console, `0` pageerror, `0` loi mang bat thuong) | [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log) |

---

## 2. Nguyen Nhan Goc Re & Danh Sach Cac Diem Da Khac Phuc (`e9f48c8 → cbad0f4`)

1. **P0 — `SellerPortalApp` vi pham Rules of Hooks (`e9f48c8`):**
   - Trong `0a7fadb`, hook `useEffect` goi `/api/seller/momo` nam tai dong `651` — phia sau 4 nhanh `return` som (`!currentUser`, `sellerSnapshot.loading`, `bootstrapError`, `!isApprovedWorkspace`), lam so luong Hook thay doi giua render dang tai va render da co shop → React `#310` danh sap 100% Kenh Nguoi Ban.
   - **Cach va:** Dua `useEffect` kiem cong (nay goi song song `/api/seller/momo`, `/api/seller/crypto`, `/api/seller/alipay` bang `Promise.allSettled`) len truoc lenh `return` dau tien; noi dia hoa VI/EN cho `src/components/ErrorBoundary.tsx`; tao chot chan AST TypeScript [`scripts/check-react-hooks-order.mjs`](scripts/check-react-hooks-order.mjs) (`npm run check:hooks`) tich hop cung vao `scripts/build.cjs`.
2. **P1 — Tach sach noi dung `Core Wallet` & nganh hang vat ly khi Vi San TAT (`e9f48c8`, `2503a00`, `c9bfc02`, `7878493`, `cbad0f4`):**
   - `UniversalMallView.tsx`: Hero Slide 0 dung `escrowRewriteDigital48h`, Hero Slide 1 dung `digitalSlide1Badge` / `digitalSlide1Desc` (khong con `CORE REWARDS` hay `1,000 Core`), Hero Slide 2 & the phu dung `digitalSlide2*` / `digitalSide*`.
   - `SafeShoppingStepsStrip.tsx`, `DealHunterPageView.tsx`, `SellerOnboardingLanding.tsx`, `SellerTelegramBotManager.tsx`: chuyen sang luong so 0s, 48h & thanh toan truc tiep **SePay, MoMo, Crypto & Alipay** tren ca 6 bo tu dien (`en, vi, zh, th, lo, ru`, `6,363` khoa la doi xung).
   - `MallFooter.tsx`: them badge `Crypto (USDT)` va `Alipay`, dong thoi an `walletCore` & `topupWalletLink` khi `platformWalletEnabled = false`.
   - `FloatingAnnouncement.tsx` & `floatingNotification.ts`: loc chuoi `Core Wallet` mac dinh/cached va can khoang ho Mobile `left-2.5 right-16 max-w-[292px] bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px]` giu dong thoi hop dong Suite `#56`, `#70` va `#80`.
3. **P1/P2 — Dong bo tien te `VND` cho Seller & Admin, Topbar `Crypto & Alipay`, Checkout & Focus `Esc` (`e9f48c8`, `cbad0f4`):**
   - `SellerCenterView.tsx`: dung `formatSellerAmount` (`formatCurrencyVND` khi Vi San TAT) cho 3 the KPI doanh thu/escrow, bang gia san pham va don hang; an banner do `"Buyers cannot pay your shop yet!"` khi `cryptoActive || alipayActive`; truyen `{ unit: 'VND' }` vao `trialOrderMaxHint`.
   - `SellerPortalApp.tsx` & `SellerPortalTopbar.tsx`: tai song song trang thai `momo`, `crypto`, `alipay` va hien thi badge xanh `Crypto & Alipay` / `Crypto` / `Alipay` thay cho `"No payout gateway"`.
   - `SellerMarketplaceConfigPanel.tsx`: doi nhan `#cfg-trial-order-max` sang `adminMarketplace.quotasPromo.trialOrderMaxVnd` (`TRIAL Max Product Price (VND)`) khi Vi San TAT va cap nhat `"5 focused groups"`.
   - `ProductCheckoutModal.tsx`, `SellerProductGalleryUploader.tsx`, `AuthModal.tsx`: ban dia hoa danh muc EN & don vi tien te tren `/en/`, cho phep duong dan anh noi bo `/...`, mo rong `pw.noGatewayTitle/Desc` du 4 cong, va tra focus ve nut mo sau `Esc`.

---

## 3. Ket Qua Kiem Chung Clean-Worktree 10-Gate, Deploy & Live Probes Tren `cbad0f4`

- **10-Gate Clean-Worktree ([`docs/release_verification_summary.json`](docs/release_verification_summary.json), [`docs/release_metrics_cbad0f4.json`](docs/release_metrics_cbad0f4.json)):**
  - Trang thai: **`10/10` cong PASS (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)**.
  - `npm test`: **`80/80` bo test PASS** (`448` `✅` + `22` `✓` = **`470` pass markers**, `0` failed; gom **Suite `#80`** `5/5 PASS`).
  - TypeScript Ratchet: `tscPass1=0`, `tscPass2=1,543 <= 1,601` (`-58` vs `4b4e86c`, `diffBaseSha="b404318"`, `checkedChangedTsFiles=91`, **`perFileDiffZeroPassed=true`**).
  - Hooks / Bao mat / Da ngon ngu: `check:hooks` `HOOK_AFTER_RETURN_COUNT=0`, `check:rule10=0`, `check:i18n=0` (`95` UI files), `check:locale-parity=0` (`6,363/6,363 × 6`), `check:report-integrity=0`, `utf8LogGuard` PASS (`257/257` gate, `255/255` deploy).
  - Ngan sach Lean (`check:lean`): `index-BbZMWdg0.js = 173.78 KiB`, `AdminApp-ILuvju4d.js = 263,195 B / 257.03 KiB < 600 KiB` (du `342.97 KiB`), `th-CAARPB76.js = 615.76 KiB < 650 KB`, `dist = 2,601 files / 74.85 MiB`. *(Ghi chu chinh xac tu `release_metrics_cbad0f4.json`: `adminAppSha256` khop tuyet doi `42d8b006...`; `leanMatchesDeployExact=false` chi do chenh `36 B` duong dan thu muc build trong `_worker.js` `8,263,198 B` o `%TEMP%\wcg-clean-verify-*` so voi `8,263,162 B` o sibling `wcg-deploy-cbad0f4`.)*
- **Deploy Dual-Pages & Live Verification Probes:**
  - [`docs/deploy_all_cbad0f4.log`](docs/deploy_all_cbad0f4.log): `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=91`), Shop `4cf386fc` (`134` uploaded), Admin `308768ef` (`134` uploaded), `DEPLOY_ALL_EXIT=0`.
  - [`docs/verify_pages_release_cbad0f4.log`](docs/verify_pages_release_cbad0f4.log): `PRODUCTION_VERIFY_EXIT=0`, `EXPECTED_BUILD_ID=cbad0f4`, `shop_d1_ms: 0–7 ms [7,0,0,0,0]`, `admin_d1_ms: 0–7 ms [7,0,0,0,0]`, Queue Worker HTTP `200`.
  - [`docs/verify_policy_links_cbad0f4.log`](docs/verify_policy_links_cbad0f4.log): **`36/36` routes HTTP `200 OK`**, `14/14` URL trong `/sitemap.xml`, `0` badge BCT gia, `Failures: 0`.
  - **Live HTTP Security Probes ([`docs/live_security_probes_cbad0f4.log`](docs/live_security_probes_cbad0f4.log)):** **`PROBES_PASSED=8/8`**, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=cbad0f4`, `ADMIN_X_BUILD_ID=cbad0f4`, `LIVE_SECURITY_PROBES_EXIT=0`.
  - **`curl.exe` fail-closed probes tren `cbad0f4`:** `CRYPTO_GET=401`, `ALIPAY_GET=401`, `PROMO_GET=401`, `CRYPTO_WH=404`, `ALIPAY_WH=404`, `ADMIN_CRYPTO=401`, `ADMIN_ALIPAY=401`.

---

## 4. Ket Qua 21 Kich Ban Visual QA (`V-01 → V-21`, `cbad0f4` Live + `dist/` Cuc Bo)

> Chi tiet log: [`docs/full_day_visual_qa_12_12.log`](docs/full_day_visual_qa_12_12.log) (**21/21 ALL PASS**, `0` console error, `0` pageerror, `0` unexpected 4xx/5xx).

| Ma ca | Hang muc kiem thu | Ket qua sau va | So lieu do thuc te tren `cbad0f4` | Bang chung |
| :--- | :--- | :---: | :--- | :--- |
| **V-01** | Trang chu Live `/`, Geo-IP & `/en/` PC (`1366×768`) + Mob (`390×844`) | **PASS** | `/` Geo-IP→`/vi/`; `/en/` `lang="en"`, PC `overflow=0px`, Mob `overflow=0px`, `brokenImgs=0/0` | [01_live_en_pc.webp](docs/visual_evidence/full_day_qa_12_12/01_live_en_pc.webp), [02_live_en_mobile.webp](docs/visual_evidence/full_day_qa_12_12/02_live_en_mobile.webp) |
| **V-01B** | Ma tran Edge Geo-IP `CF-IPCountry` (7 quoc gia) | **PASS** (`7/7`) | `US/XX → 200 (EN)`; `VN → 302 /vi/`, `CN → /zh/`, `TH → /th/`, `LA → /lo/`, `RU → /ru/` | [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log) |
| **V-02** | Dropdown chon ngon ngu (`compact`) & vi tri Tieng Viet | **PASS** | `options=6`, `order=[en,zh,th,vi,lo,ru]`, `viIndex=3` (thu 4); Hero Slide 1 sach `Core` | [03_live_lang_dropdown_vi_4th.webp](docs/visual_evidence/full_day_qa_12_12/03_live_lang_dropdown_vi_4th.webp) |
| **V-03** | Chuyen Tieng Viet & F5 tai lai giu nguyen trang thai | **PASS** | `/vi/` giu `lang="vi"` sau `Page.reload`, `overflow=0px` | [07_live_vi_route_pc.webp](docs/visual_evidence/full_day_qa_12_12/07_live_vi_route_pc.webp) |
| **V-04** | Danh muc san pham so tren `/en/` | **PASS** | `overflow=0px`, `bannedHits=0` (chi con 5 nganh so) | [04_live_subcategories_pc.webp](docs/visual_evidence/full_day_qa_12_12/04_live_subcategories_pc.webp) |
| **V-05** | Trang thai Vi San TAT tren Storefront Live (Hero Slide 1 + Footer) | **PASS** | `topbarWallet=0`, `guestWallet=0`, **`slide1CoreLeak=false`**, **`live copy matches=0`**, Footer co `Crypto (USDT)` & `Alipay` *(go chu thich: `05` cuon tai Footer ben duoi `3 Safe Steps`, noi dung `3 Safe Steps` kiem truc tiep trong DOM `V-05` & Suite `#80`)* | [05_live_wallet_off_pc.webp](docs/visual_evidence/full_day_qa_12_12/05_live_wallet_off_pc.webp) |
| **V-06** | `AuthModal` an Google OAuth, `Esc` dong & khoi phuc focus | **PASS** | `googleBtns=0`, `googleReqs=0`, `escClosed=true`, `focusRestored=topbar-login-btn` | [06_live_auth_modal_no_google.webp](docs/visual_evidence/full_day_qa_12_12/06_live_auth_modal_no_google.webp) |
| **V-07** | Doi xung dinh tuyen `/vi/` & `/en/` | **PASS** | `/vi/` `lang="vi"` ↔ `/en/` `lang="en"` | [07_live_vi_route_pc.webp](docs/visual_evidence/full_day_qa_12_12/07_live_vi_route_pc.webp) |
| **V-08** | Deal Hunter Shopee & TikTok Live | **PASS** | `rendered=true`, `overflow=0px`, het chu `Core wallet cashback` | [08_live_deal_hunter_pc.webp](docs/visual_evidence/full_day_qa_12_12/08_live_deal_hunter_pc.webp) |
| **V-09** | Cong dang nhap Admin Console Live | **PASS** | `inputs=3`, `overflow=0px`, hien thi ro form dang nhap | [09_live_admin_login_pc.webp](docs/visual_evidence/full_day_qa_12_12/09_live_admin_login_pc.webp) |
| **V-11** | Seller Portal sau dang nhap (`DORMANT`, an 3 tab Vi, KPI `VND`) | **PASS** | `DORMANT=true`, `visibleTabs=14`, `hiddenWalletTabs=3/3`, **`zeroCoreKpi=0`** (hien `0 VND`), `walletInTopbar=false`, `overflow=0px` | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp) |
| **V-12** | Tao SP dau tien qua UI `software_ai` + `MANUAL_SERVICE` (`DORMANT → TRIAL`) | **PASS** | `UI modal=true`, **`uiCreated=true`**, `sellerStatus=TRIAL`, quota `2/5 · 4 anh` | [11_seller_trial_product_ai_manual.webp](docs/visual_evidence/full_day_qa_12_12/11_seller_trial_product_ai_manual.webp) |
| **V-13** | Gia han quang ba — UI & API chan URL loi 404 | **PASS** | `UI promoUi=true`, `guard=true`; `API guard status=400 (success=false)` | [12_seller_promo_extension_guard.webp](docs/visual_evidence/full_day_qa_12_12/12_seller_promo_extension_guard.webp) |
| **V-14** | Cau hinh Crypto & Alipay qua UI + F5 Reload + Topbar Pill | **PASS** | **`UI F5 Crypto=true, Alipay=true`**, **`noGatewayTopbar=false`**, **`cryptoAlipayPill=true`**, `seededApiFallback=false` | [13_seller_crypto_alipay_config.webp](docs/visual_evidence/full_day_qa_12_12/13_seller_crypto_alipay_config.webp) |
| **V-15** | Bot Telegram Gian Hang khi Vi San TAT | **PASS** | `Telegram Bot UI=true`, `overflow=0px`, `walletHits=0`, `Digital variants / custom bundles / buyer notes` | [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) |
| **V-16** | Checkout Buyer Crypto & Alipay USD (`100k VND`) | **PASS** | `walletPill=false`, `noCoreVnd=true`, `enCat=true`, `crypto=$3.95`, `alipayUSD=$3.95` | [15_checkout_crypto_alipay_usd.webp](docs/visual_evidence/full_day_qa_12_12/15_checkout_crypto_alipay_usd.webp) |
| **V-17** | Checkout Alipay CNY (`¥28.31`) & Khoa don toi thieu (`3,000 VND`) | **PASS** | `100k CNY=¥28.31 (true)`; don `3k`: `crypto` (`$0.12`) & `alipay` (`¥0.85`) khoa dung kem goi y | [16_checkout_alipay_cny_min_order.webp](docs/visual_evidence/full_day_qa_12_12/16_checkout_alipay_cny_min_order.webp) |
| **V-18** | Admin 4 Tab Cong (`SePay`, `MoMo`, `Crypto`, `Alipay`) Dark & Light Mode | **PASS** | Dark `overflow<=0` (`Alipay` active); Light `active=true`, `overflow=0px`, cot `Lock` du | [17_admin_gateways_4tabs_dark.webp](docs/visual_evidence/full_day_qa_12_12/17_admin_gateways_4tabs_dark.webp), [18_admin_gateways_light_mode.webp](docs/visual_evidence/full_day_qa_12_12/18_admin_gateways_light_mode.webp) |
| **V-19** | Admin chan FX vuot bien (`999999`) & Lock Modal `Esc` | **PASS** | `vnd_per_usd=999999 → 400`; `Lock modal open=true, EscClosed=true` | *(API + Crypto Admin UI)* |
| **V-20** | Admin Marketplace `Quotas & Extensions` (`VND`) | **PASS** | `5/4, 30d → 20/9, cap=60d`, `5 focused groups`, `TRIAL Max Product Price (VND)` | [19_admin_promo_quotas.webp](docs/visual_evidence/full_day_qa_12_12/19_admin_promo_quotas.webp) |
| **V-21** | Giam sat Console, PageError & Mang 4xx/5xx | **PASS** | `liveConsole=0`, `livePageErr=0`, `liveNet4xx5xx=0`, `localConsole=0`, `localPageErr=0`, `localUnexpectedNet=0` | [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log) |

---

## 5. Ket Qua Hau Kiem Pixel Doc Lap 19 Anh WebP Sau Va `cbad0f4` (Subagent `8faf92ea`)

> **Ngan sach WebP (`<= 350 KB`):** **19/19 PASS** (`15.85 KB` – `83.33 KB`). **0** ErrorBoundary, **0** anh vo, **0** overflow ngang, **0** loi tuong phan, **0** loi P0/P1 con sot.

| # | Tep anh & Lien ket | Kich thuoc | Xac nhan hinh anh thuc te tu `8faf92ea` | Trang thai |
| :-: | :--- | :-: | :--- | :---: |
| 01 | [01_live_en_pc.webp](docs/visual_evidence/full_day_qa_12_12/01_live_en_pc.webp) | `68.79 KB` | EN Desktop `1366×768`: Hero Slide 0 `48h digital & direct SePay, MoMo, Crypto & Alipay`, 5 nganh so | **PASS** |
| 02 | [02_live_en_mobile.webp](docs/visual_evidence/full_day_qa_12_12/02_live_en_mobile.webp) | `83.33 KB` | EN Mobile `390×844`: toast `max-w-[292px]` dat gon goc trai, tach khoi Chat FAB & Bottom Nav | **PASS** |
| 03 | [03_live_lang_dropdown_vi_4th.webp](docs/visual_evidence/full_day_qa_12_12/03_live_lang_dropdown_vi_4th.webp) | `73.10 KB` | **DA VA:** Dropdown `VN Tieng Viet` dung thu 4; Hero Slide 1 hien **`DAILY LUCKY WHEEL & GIFTCODES`** (het `CORE REWARDS` / `1,000 Core`) | **PASS** |
| 04 | [04_live_subcategories_pc.webp](docs/visual_evidence/full_day_qa_12_12/04_live_subcategories_pc.webp) | `68.79 KB` | 5 nganh hang so gon gang, 0 `Fashion` / `Beauty` / `Core Wallet` | **PASS** |
| 05 | [05_live_wallet_off_pc.webp](docs/visual_evidence/full_day_qa_12_12/05_live_wallet_off_pc.webp) | `56.87 KB` | **DA VA (Footer):** Hien day du **`Crypto (USDT)`**, **`Alipay`**, **`0s Digital Vault`**, 0 `Core Wallet` / `Top up Core Wallet` / `168h physical` | **PASS** |
| 06 | [06_live_auth_modal_no_google.webp](docs/visual_evidence/full_day_qa_12_12/06_live_auth_modal_no_google.webp) | `15.85 KB` | Modal dang nhap can giua, an hoan toan nut Google OAuth | **PASS** |
| 07 | [07_live_vi_route_pc.webp](docs/visual_evidence/full_day_qa_12_12/07_live_vi_route_pc.webp) | `70.80 KB` | Tuyen `/vi/` `VN VI`: `Bao hanh ma so 48h & thanh toan truc tiep SePay, MoMo, Crypto, Alipay`, 5 nganh so VI | **PASS** |
| 08 | [08_live_deal_hunter_pc.webp](docs/visual_evidence/full_day_qa_12_12/08_live_deal_hunter_pc.webp) | `58.21 KB` | `SHOPEE & TIKTOK DEAL HUNTER` sach chu `Core`, focus outline chuan | **PASS** |
| 09 | [09_live_admin_login_pc.webp](docs/visual_evidence/full_day_qa_12_12/09_live_admin_login_pc.webp) | `17.38 KB` | Cong Admin toi hien thi day du 3 truong nhap, tuong phan cao | **PASS** |
| 10 | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp) | `64.04 KB` | **DA VA:** Thoat hoan toan ErrorBoundary; `DORMANT`, 14 tab, 3 the KPI hien **`0 VND`** (het `0 Core`) | **PASS** |
| 11 | [11_seller_trial_product_ai_manual.webp](docs/visual_evidence/full_day_qa_12_12/11_seller_trial_product_ai_manual.webp) | `63.20 KB` | **DA VA:** `TRIAL`, `Used 2/5 products · Max 4 images/product`, 3 the KPI hien **`0 VND`** | **PASS** |
| 12 | [12_seller_promo_extension_guard.webp](docs/visual_evidence/full_day_qa_12_12/12_seller_promo_extension_guard.webp) | `57.46 KB` | Trang Gia han `7/60 days`, han muc nang 30d → `20/9`, ma xac thuc sach | **PASS** |
| 13 | [13_seller_crypto_alipay_config.webp](docs/visual_evidence/full_day_qa_12_12/13_seller_crypto_alipay_config.webp) | `52.21 KB` | **DA VA:** Topbar hien pill xanh **`Crypto & Alipay`** (khong con `"No payout gateway"`), `Direct Alipay Gateway` `Active` | **PASS** |
| 14 | [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) | `83.32 KB` | **DA VA:** Pill **`Crypto & Alipay`**, `Digital variants / custom bundles / buyer notes`, thong bao truc tiep du 4 cong, 0 `Core Wallet` | **PASS** |
| 15 | [15_checkout_crypto_alipay_usd.webp](docs/visual_evidence/full_day_qa_12_12/15_checkout_crypto_alipay_usd.webp) | `26.39 KB` | Checkout `Software, AI & SaaS Tools`, `VND 100,000`, `Crypto (USDT) ($3.95)`, `Alipay (支付宝) ($3.95)` | **PASS** |
| 16 | [16_checkout_alipay_cny_min_order.webp](docs/visual_evidence/full_day_qa_12_12/16_checkout_alipay_cny_min_order.webp) | `26.55 KB` | Don `VND 3,000` khoa dung Crypto `($0.12)` & Alipay `(¥0.85)`, canh bao `VND 51,000` / `VND 3,550` ro rang | **PASS** |
| 17 | [17_admin_gateways_4tabs_dark.webp](docs/visual_evidence/full_day_qa_12_12/17_admin_gateways_4tabs_dark.webp) | `52.35 KB` | Admin Dark Mode 4 tab cong (`Alipay` active), cot `Lock` lot tron viewport | **PASS** |
| 18 | [18_admin_gateways_light_mode.webp](docs/visual_evidence/full_day_qa_12_12/18_admin_gateways_light_mode.webp) | `53.43 KB` | Admin Light Mode 4 tab cong (`Crypto` active), tuong phan sang/toi chuan | **PASS** |
| 19 | [19_admin_promo_quotas.webp](docs/visual_evidence/full_day_qa_12_12/19_admin_promo_quotas.webp) | `69.01 KB` | **DA VA:** `5 focused groups`, nhan **`TRIAL Max Product Price (VND)`**, hien thi day du o `5`, `4`, `30`, `20`, `9`, `60` | **PASS** |

---

## 6. Nhat Ky Dinh Kem & Lenh Khoi Phuc (`Rollback`)

- **Nhat ky xac thuc tai `docs/`:**
  - [release_verification_summary.json](docs/release_verification_summary.json) · [release_metrics_cbad0f4.json](docs/release_metrics_cbad0f4.json)
  - [deploy_all_cbad0f4.log](docs/deploy_all_cbad0f4.log) · [verify_pages_release_cbad0f4.log](docs/verify_pages_release_cbad0f4.log) · [verify_policy_links_cbad0f4.log](docs/verify_policy_links_cbad0f4.log) · [live_security_probes_cbad0f4.log](docs/live_security_probes_cbad0f4.log) · [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log)
- **Rollback (`0` migration D1 moi, van nguyen `91/91`):**
  - Ma nguon: `git revert cbad0f4 7878493 c9bfc02 2503a00 e9f48c8` roi chay lai kiem chung & deploy goi sach len 2 mien Pages.
  - Khoi phuc tuc thoi tren Cloudflare Pages (neu can ha khan ve ban truoc do): tro production deployment cua `universal-mall-shop` ve `ce5891c6` va `admin-universal-mall` ve `58a8240a`.
