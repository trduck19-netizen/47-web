# Báo Cáo Kiểm Thử Trực Quan & Khắc Phục Trọn Bộ Đợt Phát Hành Ngày 12/12/2026 (`0a7fadb` → `cbad0f4`)

> **Mốc trước vá (Pre-Fix Live):** `0a7fadb` (tài liệu `b213191`) — phát hiện **1 P0 (`Minified React error #310` ở `/seller`)**, **4 nhóm P1** và **3 nhóm P2**.  
> **Mốc sau vá đang chạy Live (Post-Fix Production):** **`cbad0f4`** (chuỗi vá `e9f48c8 → 2503a00 → c9bfc02 → 7878493 → cbad0f4`, `X-Build-Id=cbad0f4`)  
> **Miền Live đã kiểm chứng:** `https://universal-mall-shop.pages.dev` (`4cf386fc.universal-mall-shop.pages.dev`) & `https://admin-universal-mall.pages.dev` (`308768ef.admin-universal-mall.pages.dev`)  
> **Môi trường Tier B (Full-Stack cô lập):** `wrangler pages dev dist` (`dist/` của `cbad0f4` ở `127.0.0.1:8799`) + SQLite D1 cục bộ từ `schema/d1_prod_schema.sql` (`91/91` bảng, dữ liệu tổng hợp gắn tiền tố thử nghiệm, dọn sạch sau kiểm thử)  
> **Ghi chú công cụ trình duyệt (`GEMINI.md §1`):** Phiên hiện tại chưa kết nối MCP `chrome-devtools`; toàn bộ kiểm thử trực quan, tương tác DOM, đo console/mạng và chụp ảnh được thực thi bằng **Chrome Headless thật qua giao thức CDP WebSocket** ở cả hai khung nhìn Desktop (`1366×768`) và Mobile (`390×844`), kết hợp hai lượt kiểm toán pixel độc lập 19 ảnh `.webp` qua subagent `research` (`1dfbadcc` trước vá, `8faf92ea` hậu kiểm sau vá trên `7878493` và `cbad0f4`).

---

## 1. Tóm Tắt Đối Chiếu Trước Và Sau Khi Khắc Phục (`0a7fadb` → `cbad0f4`)

| Hạng mục kiểm thử | Trước vá (`0a7fadb`) | Sau vá (`cbad0f4`) | Bằng chứng xác nhận |
| :--- | :--- | :--- | :--- |
| **Kênh Người Bán sau đăng nhập (`V-11..V-15`)** | **Sập P0 React `#310`** (`visibleTabs=0`, ErrorBoundary chữ Việt cứng) | **PASS 100%** (`visibleTabs=14`, ẩn 3 tab Ví, `DORMANT → TRIAL`, lưu & F5 Crypto/Alipay, Bot Telegram) | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp) .. [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) |
| **Chặn tái phát Hook-After-Return (AST CI Guard)** | Chưa có rào AST kiểm thứ tự Hook | **ĐẠT (`HOOK_AFTER_RETURN_COUNT=0`)** qua `scripts/check-react-hooks-order.mjs` nhúng trong `scripts/build.cjs` + Suite `#80` | [test_post_qa_12_12_fixes.ts](scripts/tests/test_post_qa_12_12_fixes.ts) |
| **Bề mặt Storefront & Footer khi Ví Sàn TẮT (`V-04`, `V-05`, `V-08`)** | Sót chữ `Core Wallet`, `168h physical`, `LUCKY WHEEL & CORE REWARDS`, `earn Core wallet cashback`, `Direct SePay & MoMo`, thiếu Crypto/Alipay ở Footer & popup Mobile đè nút | **PASS 100%** (`slide1CoreLeak=false`, `live copy matches=0`, Footer hiện đủ `Crypto (USDT)` & `Alipay`, 0 chữ `Core Wallet`, Mobile `left-2.5 right-16 max-w-[292px]` thoáng FAB) | [02_live_en_mobile.webp](docs/visual_evidence/full_day_qa_12_12/02_live_en_mobile.webp), [03_live_lang_dropdown_vi_4th.webp](docs/visual_evidence/full_day_qa_12_12/03_live_lang_dropdown_vi_4th.webp), [05_live_wallet_off_pc.webp](docs/visual_evidence/full_day_qa_12_12/05_live_wallet_off_pc.webp) |
| **Seller KPIs, Topbar Gateway & Telegram Bot (`V-11`, `V-14`, `V-15`)** | Landing rò `Fashion/Beauty` & `Core Wallet`; KPI hiện `0 Core`; Topbar hiện `"No payout gateway"` dù bật Crypto/Alipay; Bot subtext ghi `Physical` | **PASS 100%**: KPI hiện **`0 VND`** (`zeroCoreKpi=0`), Topbar hiện **`Crypto & Alipay`** xanh (`cryptoAlipayPill=true`), Bot ghi **`Digital variants / custom bundles / buyer notes`**, blocker kiểm đủ 4 cổng | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp), [13_seller_crypto_alipay_config.webp](docs/visual_evidence/full_day_qa_12_12/13_seller_crypto_alipay_config.webp), [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) |
| **Buyer Checkout & Admin Portal (`V-16..V-20`)** | Checkout EN hiện `Core` & tên ngành tiếng Việt; Admin hiện `"4 focused groups"` & `TRIAL Max Product Price (Core)` | **PASS 100%**: Checkout EN hiện `VND 100,000` / `Software, AI & SaaS Tools` / `$3.95` / `¥28.31` / khóa tối thiểu `3,000 VND`; Admin hiện **`5 focused groups`** & **`TRIAL Max Product Price (VND)`** | [15_checkout_crypto_alipay_usd.webp](docs/visual_evidence/full_day_qa_12_12/15_checkout_crypto_alipay_usd.webp), [19_admin_promo_quotas.webp](docs/visual_evidence/full_day_qa_12_12/19_admin_promo_quotas.webp) |
| **10-Gate Clean-Worktree & Live Security Probes** | Chưa chạy lại cho chuỗi vá | **10/10 Gates PASS (`80/80` suites, `470` pass markers), `36/36` route chính sách `200`, Live HTTP Security Probes `8/8` PASS** | [release_verification_summary.json](docs/release_verification_summary.json), [live_security_probes_cbad0f4.log](docs/live_security_probes_cbad0f4.log) |
| **Tổng hợp Console / PageError / Mạng 4xx-5xx (`V-21`)** | `localConsole=10` (crash React `#310`) | **Live `0/0/0` & Local `0/0/0`** (`0` lỗi console, `0` pageerror, `0` lỗi mạng bất thường) | [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log) |

---

## 2. Nguyên Nhân Gốc Rễ & Danh Sách Các Điểm Đã Khắc Phục (`e9f48c8 → cbad0f4`)

1. **P0 — `SellerPortalApp` vi phạm Rules of Hooks (`e9f48c8`):**
   - Trong `0a7fadb`, hook `useEffect` gọi `/api/seller/momo` nằm tại dòng `651` — phía sau 4 nhánh `return` sớm (`!currentUser`, `sellerSnapshot.loading`, `bootstrapError`, `!isApprovedWorkspace`), làm số lượng Hook thay đổi giữa render đang tải và render đã có shop → React `#310` đánh sập 100% Kênh Người Bán.
   - **Cách vá:** Đưa `useEffect` kiểm cổng (nay gọi song song `/api/seller/momo`, `/api/seller/crypto`, `/api/seller/alipay` bằng `Promise.allSettled`) lên trước lệnh `return` đầu tiên; nội địa hóa VI/EN cho `src/components/ErrorBoundary.tsx`; tạo chốt chặn AST TypeScript [`scripts/check-react-hooks-order.mjs`](scripts/check-react-hooks-order.mjs) (`npm run check:hooks`) tích hợp cứng vào `scripts/build.cjs`.
2. **P1 — Tách sạch nội dung `Core Wallet` & ngành hàng vật lý khi Ví Sàn TẮT (`e9f48c8`, `2503a00`, `c9bfc02`, `7878493`, `cbad0f4`):**
   - `UniversalMallView.tsx`: Hero Slide 0 dùng `escrowRewriteDigital48h`, Hero Slide 1 dùng `digitalSlide1Badge` / `digitalSlide1Desc` (không còn `CORE REWARDS` hay `1,000 Core`), Hero Slide 2 & thẻ phụ dùng `digitalSlide2*` / `digitalSide*`.
   - `SafeShoppingStepsStrip.tsx`, `DealHunterPageView.tsx`, `SellerOnboardingLanding.tsx`, `SellerTelegramBotManager.tsx`: chuyển sang luồng số 0s, 48h & thanh toán trực tiếp **SePay, MoMo, Crypto & Alipay** trên cả 6 bộ từ điển (`en, vi, zh, th, lo, ru`, `6,363` khóa lá đối xứng).
   - `MallFooter.tsx`: thêm badge `Crypto (USDT)` và `Alipay`, đồng thời ẩn `walletCore` & `topupWalletLink` khi `platformWalletEnabled = false`.
   - `FloatingAnnouncement.tsx` & `floatingNotification.ts`: lọc chuỗi `Core Wallet` mặc định/cached và căn khoảng hở Mobile `left-2.5 right-16 max-w-[292px] bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px]` giữ đồng thời hợp đồng Suite `#56`, `#70` và `#80`.
3. **P1/P2 — Đồng bộ tiền tệ `VND` cho Seller & Admin, Topbar `Crypto & Alipay`, Checkout & Focus `Esc` (`e9f48c8`, `cbad0f4`):**
   - `SellerCenterView.tsx`: dùng `formatSellerAmount` (`formatCurrencyVND` khi Ví Sàn TẮT) cho 3 thẻ KPI doanh thu/escrow, bảng giá sản phẩm và đơn hàng; ẩn banner đỏ `"Buyers cannot pay your shop yet!"` khi `cryptoActive || alipayActive`; truyền `{ unit: 'VND' }` vào `trialOrderMaxHint`.
   - `SellerPortalApp.tsx` & `SellerPortalTopbar.tsx`: tải song song trạng thái `momo`, `crypto`, `alipay` và hiển thị badge xanh `Crypto & Alipay` / `Crypto` / `Alipay` thay cho `"No payout gateway"`.
   - `SellerMarketplaceConfigPanel.tsx`: đổi nhãn `#cfg-trial-order-max` sang `adminMarketplace.quotasPromo.trialOrderMaxVnd` (`TRIAL Max Product Price (VND)`) khi Ví Sàn TẮT và cập nhật `"5 focused groups"`.
   - `ProductCheckoutModal.tsx`, `SellerProductGalleryUploader.tsx`, `AuthModal.tsx`: bản địa hóa danh mục EN & đơn vị tiền tệ trên `/en/`, cho phép đường dẫn ảnh nội bộ `/...`, mở rộng `pw.noGatewayTitle/Desc` đủ 4 cổng, và trả focus về nút mở sau `Esc`.

---

## 3. Kết Quả Kiểm Chứng Clean-Worktree 10-Gate, Deploy & Live Probes Trên `cbad0f4`

- **10-Gate Clean-Worktree ([`docs/release_verification_summary.json`](docs/release_verification_summary.json), [`docs/release_metrics_cbad0f4.json`](docs/release_metrics_cbad0f4.json)):**
  - Trạng thái: **`10/10` cổng PASS (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)**.
  - `npm test`: **`80/80` bộ test PASS** (`448` `✅` + `22` `✓` = **`470` pass markers**, `0` failed; gồm **Suite `#80`** `5/5 PASS`).
  - TypeScript Ratchet: `tscPass1=0`, `tscPass2=1,543 <= 1,601` (`-58` vs `4b4e86c`, `diffBaseSha="b404318"`, `checkedChangedTsFiles=91`, **`perFileDiffZeroPassed=true`**).
  - Hooks / Bảo mật / Đa ngôn ngữ: `check:hooks` `HOOK_AFTER_RETURN_COUNT=0`, `check:rule10=0`, `check:i18n=0` (`95` UI files), `check:locale-parity=0` (`6,363/6,363 × 6`), `check:report-integrity=0`, `utf8LogGuard` PASS (`257/257` gate, `255/255` deploy).
  - Ngân sách Lean (`check:lean`): `index-BbZMWdg0.js = 173.78 KiB`, `AdminApp-ILuvju4d.js = 263,195 B / 257.03 KiB < 600 KiB` (dư `342.97 KiB`), `th-CAARPB76.js = 615.76 KiB < 650 KB`, `dist = 2,601 files / 74.85 MiB`. *(Ghi chú chính xác từ `release_metrics_cbad0f4.json`: `adminAppSha256` khớp tuyệt đối `42d8b006...`; `leanMatchesDeployExact=false` chỉ do chênh `36 B` đường dẫn thư mục build trong `_worker.js` `8,263,198 B` ở `%TEMP%\wcg-clean-verify-*` so với `8,263,162 B` ở sibling `wcg-deploy-cbad0f4`.)*
- **Deploy Dual-Pages & Live Verification Probes:**
  - [`docs/deploy_all_cbad0f4.log`](docs/deploy_all_cbad0f4.log): `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=91`), Shop `4cf386fc` (`134` uploaded), Admin `308768ef` (`134` uploaded), `DEPLOY_ALL_EXIT=0`.
  - [`docs/verify_pages_release_cbad0f4.log`](docs/verify_pages_release_cbad0f4.log): `PRODUCTION_VERIFY_EXIT=0`, `EXPECTED_BUILD_ID=cbad0f4`, `shop_d1_ms: 0–7 ms [7,0,0,0,0]`, `admin_d1_ms: 0–7 ms [7,0,0,0,0]`, Queue Worker HTTP `200`.
  - [`docs/verify_policy_links_cbad0f4.log`](docs/verify_policy_links_cbad0f4.log): **`36/36` routes HTTP `200 OK`**, `14/14` URL trong `/sitemap.xml`, `0` badge BCT giả, `Failures: 0`.
  - **Live HTTP Security Probes ([`docs/live_security_probes_cbad0f4.log`](docs/live_security_probes_cbad0f4.log)):** **`PROBES_PASSED=8/8`**, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=cbad0f4`, `ADMIN_X_BUILD_ID=cbad0f4`, `LIVE_SECURITY_PROBES_EXIT=0`.
  - **`curl.exe` fail-closed probes trên `cbad0f4`:** `CRYPTO_GET=401`, `ALIPAY_GET=401`, `PROMO_GET=401`, `CRYPTO_WH=404`, `ALIPAY_WH=404`, `ADMIN_CRYPTO=401`, `ADMIN_ALIPAY=401`.

---

## 4. Kết Quả 21 Kịch Bản Visual QA (`V-01 → V-21`, `cbad0f4` Live + `dist/` Cục Bộ)

> Chi tiết log: [`docs/full_day_visual_qa_12_12.log`](docs/full_day_visual_qa_12_12.log) (**21/21 ALL PASS**, `0` console error, `0` pageerror, `0` unexpected 4xx/5xx).

| Mã ca | Hạng mục kiểm thử | Kết quả sau vá | Số liệu đo thực tế trên `cbad0f4` | Bằng chứng |
| :--- | :--- | :---: | :--- | :--- |
| **V-01** | Trang chủ Live `/`, Geo-IP & `/en/` PC (`1366×768`) + Mob (`390×844`) | **PASS** | `/` Geo-IP→`/vi/`; `/en/` `lang="en"`, PC `overflow=0px`, Mob `overflow=0px`, `brokenImgs=0/0` | [01_live_en_pc.webp](docs/visual_evidence/full_day_qa_12_12/01_live_en_pc.webp), [02_live_en_mobile.webp](docs/visual_evidence/full_day_qa_12_12/02_live_en_mobile.webp) |
| **V-01B** | Ma trận Edge Geo-IP `CF-IPCountry` (7 quốc gia) | **PASS** (`7/7`) | `US/XX → 200 (EN)`; `VN → 302 /vi/`, `CN → /zh/`, `TH → /th/`, `LA → /lo/`, `RU → /ru/` | [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log) |
| **V-02** | Dropdown chọn ngôn ngữ (`compact`) & vị trí Tiếng Việt | **PASS** | `options=6`, `order=[en,zh,th,vi,lo,ru]`, `viIndex=3` (thứ 4); Hero Slide 1 sạch `Core` | [03_live_lang_dropdown_vi_4th.webp](docs/visual_evidence/full_day_qa_12_12/03_live_lang_dropdown_vi_4th.webp) |
| **V-03** | Chuyển Tiếng Việt & F5 tải lại giữ nguyên trạng thái | **PASS** | `/vi/` giữ `lang="vi"` sau `Page.reload`, `overflow=0px` | [07_live_vi_route_pc.webp](docs/visual_evidence/full_day_qa_12_12/07_live_vi_route_pc.webp) |
| **V-04** | Danh mục sản phẩm số trên `/en/` | **PASS** | `overflow=0px`, `bannedHits=0` (chỉ còn 5 ngành số) | [04_live_subcategories_pc.webp](docs/visual_evidence/full_day_qa_12_12/04_live_subcategories_pc.webp) |
| **V-05** | Trạng thái Ví Sàn TẮT trên Storefront Live (Hero Slide 1 + Footer) | **PASS** | `topbarWallet=0`, `guestWallet=0`, **`slide1CoreLeak=false`**, **`live copy matches=0`**, Footer có `Crypto (USDT)` & `Alipay` *(gỡ chú thích: `05` cuộn tại Footer bên dưới `3 Safe Steps`, nội dung `3 Safe Steps` kiểm trực tiếp trong DOM `V-05` & Suite `#80`)* | [05_live_wallet_off_pc.webp](docs/visual_evidence/full_day_qa_12_12/05_live_wallet_off_pc.webp) |
| **V-06** | `AuthModal` ẩn Google OAuth, `Esc` đóng & khôi phục focus | **PASS** | `googleBtns=0`, `googleReqs=0`, `escClosed=true`, `focusRestored=topbar-login-btn` | [06_live_auth_modal_no_google.webp](docs/visual_evidence/full_day_qa_12_12/06_live_auth_modal_no_google.webp) |
| **V-07** | Đối xứng định tuyến `/vi/` & `/en/` | **PASS** | `/vi/` `lang="vi"` ↔ `/en/` `lang="en"` | [07_live_vi_route_pc.webp](docs/visual_evidence/full_day_qa_12_12/07_live_vi_route_pc.webp) |
| **V-08** | Deal Hunter Shopee & TikTok Live | **PASS** | `rendered=true`, `overflow=0px`, hết chữ `Core wallet cashback` | [08_live_deal_hunter_pc.webp](docs/visual_evidence/full_day_qa_12_12/08_live_deal_hunter_pc.webp) |
| **V-09** | Cổng đăng nhập Admin Console Live | **PASS** | `inputs=3`, `overflow=0px`, hiển thị rõ form đăng nhập | [09_live_admin_login_pc.webp](docs/visual_evidence/full_day_qa_12_12/09_live_admin_login_pc.webp) |
| **V-11** | Seller Portal sau đăng nhập (`DORMANT`, ẩn 3 tab Ví, KPI `VND`) | **PASS** | `DORMANT=true`, `visibleTabs=14`, `hiddenWalletTabs=3/3`, **`zeroCoreKpi=0`** (hiện `0 VND`), `walletInTopbar=false`, `overflow=0px` | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp) |
| **V-12** | Tạo SP đầu tiên qua UI `software_ai` + `MANUAL_SERVICE` (`DORMANT → TRIAL`) | **PASS** | `UI modal=true`, **`uiCreated=true`**, `sellerStatus=TRIAL`, quota `2/5 · 4 ảnh` | [11_seller_trial_product_ai_manual.webp](docs/visual_evidence/full_day_qa_12_12/11_seller_trial_product_ai_manual.webp) |
| **V-13** | Gia hạn quảng bá — UI & API chặn URL lỗi 404 | **PASS** | `UI promoUi=true`, `guard=true`; `API guard status=400 (success=false)` | [12_seller_promo_extension_guard.webp](docs/visual_evidence/full_day_qa_12_12/12_seller_promo_extension_guard.webp) |
| **V-14** | Cấu hình Crypto & Alipay qua UI + F5 Reload + Topbar Pill | **PASS** | **`UI F5 Crypto=true, Alipay=true`**, **`noGatewayTopbar=false`**, **`cryptoAlipayPill=true`**, `seededApiFallback=false` | [13_seller_crypto_alipay_config.webp](docs/visual_evidence/full_day_qa_12_12/13_seller_crypto_alipay_config.webp) |
| **V-15** | Bot Telegram Gian Hàng khi Ví Sàn TẮT | **PASS** | `Telegram Bot UI=true`, `overflow=0px`, `walletHits=0`, `Digital variants / custom bundles / buyer notes` | [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) |
| **V-16** | Checkout Buyer Crypto & Alipay USD (`100k VND`) | **PASS** | `walletPill=false`, `noCoreVnd=true`, `enCat=true`, `crypto=$3.95`, `alipayUSD=$3.95` | [15_checkout_crypto_alipay_usd.webp](docs/visual_evidence/full_day_qa_12_12/15_checkout_crypto_alipay_usd.webp) |
| **V-17** | Checkout Alipay CNY (`¥28.31`) & Khóa đơn tối thiểu (`3,000 VND`) | **PASS** | `100k CNY=¥28.31 (true)`; đơn `3k`: `crypto` (`$0.12`) & `alipay` (`¥0.85`) khóa đúng kèm gợi ý | [16_checkout_alipay_cny_min_order.webp](docs/visual_evidence/full_day_qa_12_12/16_checkout_alipay_cny_min_order.webp) |
| **V-18** | Admin 4 Tab Cổng (`SePay`, `MoMo`, `Crypto`, `Alipay`) Dark & Light Mode | **PASS** | Dark `overflow<=0` (`Alipay` active); Light `active=true`, `overflow=0px`, cột `Lock` đủ | [17_admin_gateways_4tabs_dark.webp](docs/visual_evidence/full_day_qa_12_12/17_admin_gateways_4tabs_dark.webp), [18_admin_gateways_light_mode.webp](docs/visual_evidence/full_day_qa_12_12/18_admin_gateways_light_mode.webp) |
| **V-19** | Admin chặn FX vượt biên (`999999`) & Lock Modal `Esc` | **PASS** | `vnd_per_usd=999999 → 400`; `Lock modal open=true, EscClosed=true` | *(API + Crypto Admin UI)* |
| **V-20** | Admin Marketplace `Quotas & Extensions` (`VND`) | **PASS** | `5/4, 30d → 20/9, cap=60d`, `5 focused groups`, `TRIAL Max Product Price (VND)` | [19_admin_promo_quotas.webp](docs/visual_evidence/full_day_qa_12_12/19_admin_promo_quotas.webp) |
| **V-21** | Giám sát Console, PageError & Mạng 4xx/5xx | **PASS** | `liveConsole=0`, `livePageErr=0`, `liveNet4xx5xx=0`, `localConsole=0`, `localPageErr=0`, `localUnexpectedNet=0` | [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log) |

---

## 5. Kết Quả Hậu Kiểm Pixel Độc Lập 19 Ảnh WebP Sau Vá `cbad0f4` (Subagent `8faf92ea`)

> **Ngân sách WebP (`<= 350 KB`):** **19/19 PASS** (`15.85 KB` – `83.33 KB`). **0** ErrorBoundary, **0** ảnh vỡ, **0** overflow ngang, **0** lỗi tương phản, **0** lỗi P0/P1 còn sót.

| # | Tệp ảnh & Liên kết | Kích thước | Xác nhận hình ảnh thực tế từ `8faf92ea` | Trạng thái |
| :-: | :--- | :-: | :--- | :---: |
| 01 | [01_live_en_pc.webp](docs/visual_evidence/full_day_qa_12_12/01_live_en_pc.webp) | `68.79 KB` | EN Desktop `1366×768`: Hero Slide 0 `48h digital & direct SePay, MoMo, Crypto & Alipay`, 5 ngành số | **PASS** |
| 02 | [02_live_en_mobile.webp](docs/visual_evidence/full_day_qa_12_12/02_live_en_mobile.webp) | `83.33 KB` | EN Mobile `390×844`: toast `max-w-[292px]` đặt gọn góc trái, tách khỏi Chat FAB & Bottom Nav | **PASS** |
| 03 | [03_live_lang_dropdown_vi_4th.webp](docs/visual_evidence/full_day_qa_12_12/03_live_lang_dropdown_vi_4th.webp) | `73.10 KB` | **ĐÃ VÁ:** Dropdown `VN Tiếng Việt` đứng thứ 4; Hero Slide 1 hiện **`DAILY LUCKY WHEEL & GIFTCODES`** (hết `CORE REWARDS` / `1,000 Core`) | **PASS** |
| 04 | [04_live_subcategories_pc.webp](docs/visual_evidence/full_day_qa_12_12/04_live_subcategories_pc.webp) | `68.79 KB` | 5 ngành hàng số gọn gàng, 0 `Fashion` / `Beauty` / `Core Wallet` | **PASS** |
| 05 | [05_live_wallet_off_pc.webp](docs/visual_evidence/full_day_qa_12_12/05_live_wallet_off_pc.webp) | `56.87 KB` | **ĐÃ VÁ (Footer):** Hiện đầy đủ **`Crypto (USDT)`**, **`Alipay`**, **`0s Digital Vault`**, 0 `Core Wallet` / `Top up Core Wallet` / `168h physical` | **PASS** |
| 06 | [06_live_auth_modal_no_google.webp](docs/visual_evidence/full_day_qa_12_12/06_live_auth_modal_no_google.webp) | `15.85 KB` | Modal đăng nhập căn giữa, ẩn hoàn toàn nút Google OAuth | **PASS** |
| 07 | [07_live_vi_route_pc.webp](docs/visual_evidence/full_day_qa_12_12/07_live_vi_route_pc.webp) | `70.80 KB` | Tuyến `/vi/` `VN VI`: `Bảo hành mã số 48h & thanh toán trực tiếp SePay, MoMo, Crypto, Alipay`, 5 ngành số VI | **PASS** |
| 08 | [08_live_deal_hunter_pc.webp](docs/visual_evidence/full_day_qa_12_12/08_live_deal_hunter_pc.webp) | `58.21 KB` | `SHOPEE & TIKTOK DEAL HUNTER` sạch chữ `Core`, focus outline chuẩn | **PASS** |
| 09 | [09_live_admin_login_pc.webp](docs/visual_evidence/full_day_qa_12_12/09_live_admin_login_pc.webp) | `17.38 KB` | Cổng Admin tối hiển thị đầy đủ 3 trường nhập, tương phản cao | **PASS** |
| 10 | [10_seller_dormant_17tabs.webp](docs/visual_evidence/full_day_qa_12_12/10_seller_dormant_17tabs.webp) | `64.04 KB` | **ĐÃ VÁ:** Thoát hoàn toàn ErrorBoundary; `DORMANT`, 14 tab, 3 thẻ KPI hiện **`0 VND`** (hết `0 Core`) | **PASS** |
| 11 | [11_seller_trial_product_ai_manual.webp](docs/visual_evidence/full_day_qa_12_12/11_seller_trial_product_ai_manual.webp) | `63.20 KB` | **ĐÃ VÁ:** `TRIAL`, `Used 2/5 products · Max 4 images/product`, 3 thẻ KPI hiện **`0 VND`** | **PASS** |
| 12 | [12_seller_promo_extension_guard.webp](docs/visual_evidence/full_day_qa_12_12/12_seller_promo_extension_guard.webp) | `57.46 KB` | Trang Gia hạn `7/60 days`, hạn mức nâng 30d → `20/9`, mã xác thực sạch | **PASS** |
| 13 | [13_seller_crypto_alipay_config.webp](docs/visual_evidence/full_day_qa_12_12/13_seller_crypto_alipay_config.webp) | `52.21 KB` | **ĐÃ VÁ:** Topbar hiện pill xanh **`Crypto & Alipay`** (không còn `"No payout gateway"`), `Direct Alipay Gateway` `Active` | **PASS** |
| 14 | [14_seller_telegram_bot_no_wallet.webp](docs/visual_evidence/full_day_qa_12_12/14_seller_telegram_bot_no_wallet.webp) | `83.32 KB` | **ĐÃ VÁ:** Pill **`Crypto & Alipay`**, `Digital variants / custom bundles / buyer notes`, thông báo trực tiếp đủ 4 cổng, 0 `Core Wallet` | **PASS** |
| 15 | [15_checkout_crypto_alipay_usd.webp](docs/visual_evidence/full_day_qa_12_12/15_checkout_crypto_alipay_usd.webp) | `26.39 KB` | Checkout `Software, AI & SaaS Tools`, `VND 100,000`, `Crypto (USDT) ($3.95)`, `Alipay (支付宝) ($3.95)` | **PASS** |
| 16 | [16_checkout_alipay_cny_min_order.webp](docs/visual_evidence/full_day_qa_12_12/16_checkout_alipay_cny_min_order.webp) | `26.55 KB` | Đơn `VND 3,000` khóa đúng Crypto `($0.12)` & Alipay `(¥0.85)`, cảnh báo `VND 51,000` / `VND 3,550` rõ ràng | **PASS** |
| 17 | [17_admin_gateways_4tabs_dark.webp](docs/visual_evidence/full_day_qa_12_12/17_admin_gateways_4tabs_dark.webp) | `52.35 KB` | Admin Dark Mode 4 tab cổng (`Alipay` active), cột `Lock` lọt trọn viewport | **PASS** |
| 18 | [18_admin_gateways_light_mode.webp](docs/visual_evidence/full_day_qa_12_12/18_admin_gateways_light_mode.webp) | `53.43 KB` | Admin Light Mode 4 tab cổng (`Crypto` active), tương phản sáng/tối chuẩn | **PASS** |
| 19 | [19_admin_promo_quotas.webp](docs/visual_evidence/full_day_qa_12_12/19_admin_promo_quotas.webp) | `69.01 KB` | **ĐÃ VÁ:** `5 focused groups`, nhãn **`TRIAL Max Product Price (VND)`**, hiển thị đầy đủ ô `5`, `4`, `30`, `20`, `9`, `60` | **PASS** |

---

## 6. Nhật Ký Đính Kèm & Lệnh Khôi Phục (`Rollback`)

- **Nhật ký xác thực tại `docs/`:**
  - [release_verification_summary.json](docs/release_verification_summary.json) · [release_metrics_cbad0f4.json](docs/release_metrics_cbad0f4.json)
  - [deploy_all_cbad0f4.log](docs/deploy_all_cbad0f4.log) · [verify_pages_release_cbad0f4.log](docs/verify_pages_release_cbad0f4.log) · [verify_policy_links_cbad0f4.log](docs/verify_policy_links_cbad0f4.log) · [live_security_probes_cbad0f4.log](docs/live_security_probes_cbad0f4.log) · [full_day_visual_qa_12_12.log](docs/full_day_visual_qa_12_12.log)
- **Rollback (`0` migration D1 mới, vẫn nguyên `91/91`):**
  - Mã nguồn: `git revert cbad0f4 7878493 c9bfc02 2503a00 e9f48c8` rồi chạy lại kiểm chứng & deploy gói sạch lên 2 miền Pages.
  - Khôi phục tức thời trên Cloudflare Pages (nếu cần hạ khẩn về bản trước đó): trỏ production deployment của `universal-mall-shop` về `ce5891c6` và `admin-universal-mall` về `58a8240a`.
