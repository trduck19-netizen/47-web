# Báo Cáo Tổng Kết Đợt Vá Khẩn Cấp P0-HOTFIX, Chốt P0.5 & Vá Trọn Bộ 13 Lỗi P1 + 6 Nhóm P2 Giao Diện (16/12/2026)

> **Chuỗi commit đã kiểm chứng & triển khai production**:
> - **Bước 1 (`P0-HOTFIX` bảo mật Discord Bot — triển khai khẩn cấp lên live trước tiên)**: `8c2b88de` (code + Suite `#106` Check 10) & `1a9b1771` (log xác minh live)
> - **Bước 2 (`P0.5` — hoàn thiện parity `Migration 0107` & `Suite #107`)**: `4e299771`
> - **Bước 3 (`UI-FIX` trọn bộ `13` lỗi `P1` + `6` nhóm `P2` + Suite `#110`)**: `d54f6845` → `5026e818` → **`26c2faa4`** (SHA sản xuất hiện hành trên cả 2 miền Cloudflare Pages)
> - **Lưu ý hiện trạng repo**: `Migration 0107` (P0.5), `Migration 0108` (Chặng 8 Universal QR) và `Migration 0109` (10 Danh mục số + Cờ quốc gia thanh toán) đã được áp dụng thành công trước đó trên D1 `47webdanganh` (`schema_migrations = 109`); đợt này giữ nguyên `0` migration mới, `0` gói npm mới, `0` dịch vụ trả phí Cloudflare (`$0`, Rule 15), `ALL_SELLER_TABS.length === 17`, `src/App.tsx = 1,497 <= 1,500` dòng và bảo toàn nguyên vẹn `Pine Game Store` (`ACTIVE`).

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Xử Lý

### A. Bước 1 — Đợt `P0-HOTFIX` Bảo Mật Discord Bot (`8c2b88de`)
1. **`[P0 CRITICAL]` Nguy cơ giải mã kho code trên đơn chưa thanh toán (`functions/services/seller_discord_bot_service.ts`)**: Hàm `loadDeliveredCodesForSession` và nhánh `/my-order` chưa lọc cứng `so.status IN ('PAID','DELIVERED','COMPLETED') AND sc.status = 'SOLD'`, dẫn tới rủi ro giải mã code ở trạng thái `PENDING_PAYMENT`, `EXPIRED` hoặc `CANCELLED`.
2. **`[P1 HIGH]` Mất DM fallback sau phút 15 (`releaseExpiredDiscordBotHolds`)**: Một câu `UPDATE` duy nhất trước đây gộp cả quá hạn `interaction_token` (15 phút) lẫn đơn hết hạn vào `CANCELLED_EXPIRED`, khiến đơn thanh toán sau phút 15 không còn ở `delivery_status = 'PENDING'` để giao mã dự phòng qua DM.
3. **`[P1/P2]` Chưa khóa phạm vi gian hàng (`boundSellerId`)**: Các hàm `handleProductCheckoutEntry`, `createDiscordDirectOrder` và `dc:page:` chưa ép chặt `String(product.seller_id) === String(boundSellerId)` cho `BYO_BOT` và Linked Guild.
4. **`[P2]` Thiếu chặn `admin_locked` & `try/catch` giải mã secret (`functions/api/seller/discord-bot/actions.ts`)**: `sync_commands` và `test_owner_webhook` thiếu kiểm tra `admin_locked === 1` (`403 DISCORD_BOT_ADMIN_LOCKED`) và chưa bắt lỗi giải mã AES-GCM (`DISCORD_SECRET_DECRYPT_FAILED`).

### B. Bước 2 — Chốt Hoàn Thiện `P0.5` (`Migration 0107` & `Suite #107`, `4e299771`)
- Đối chiếu 100% các mục `P0.5` đã triển khai tại `abbcc9ee` trên `main` (`0107_api_key_device_limits_v1.sql`, `d1_prod_schema.sql`, `verify-and-apply-d1-migrations.mjs`, `store_api_service.ts`, `user_ai_api_service.ts`, `SellerCenterView.tsx`, `devices.ts`) và đóng nốt 2 khe hở sót lại:
  1. `src/components/UserAiKeysManager.tsx:267`: hạ giá trị reset form `setFormMaxDevices(3)` xuống `1`.
  2. `functions/api/seller/api-keys/[id].ts:90`: trả kèm mã lỗi `auth.errorCode` ở nhánh `POST` (Rotate) đồng nhất với Create/Patch.

### C. Bước 3 — Đợt `UI-FIX` Trọn Bộ `13` Lỗi `P1` & `6` Nhóm `P2` (`d54f6845` → `5026e818` → `26c2faa4`)
- **`P1-1`**: `ProductCheckoutModal.tsx` hiện trùng 2 hộp cảnh báo vàng khi Ví Sàn TẮT và shop chưa mở cổng trực tiếp -> chặn hộp cảnh báo đầu bằng `platformWalletEnabled && ...`.
- **`P1-2`**: 14 thành phần UI Storefront & Admin (`GiveawaysView`, `GameEventsList`, `DashboardModule`, `PrivateCodesModule`, `NewsModule`, `AdminGameEventsSubModule`, `newsService`, `SearchableGameSelect`, `CodeInventoryModule`, `GamesModule`, `FloatingNotificationModule`, `BookmarkDrawer`, `CodePlaygroundModal`, `EmailSubscriptionModal`, `UserProfileModal`) tự dựng fallback `/game_icons/<slug>.webp` gây HTTP `410` -> chuyển toàn bộ về `/package-placeholder.svg` hoặc `/og-image.jpg` (bảo toàn `safeImageUrl.ts` cho Suite `#58`).
- **`P1-3`**: Bổ sung tuyến `/platform-solutions` trong `src/App.tsx` (`1,497 <= 1,500` dòng), `appRoutingHelpers.ts` và `MallFooter.tsx`.
- **`P1-4`**: Bổ sung prop `onDarkSurface` cho `LanguageSelector.tsx` (`variant="compact"` mặc định chữ tối `text-slate-800` trên nền `bg-slate-100` ở Light Mode + `whitespace-nowrap shrink-0`), truyền `onDarkSurface` tại `UniversalMallView` & `PlatformSolutionsView`, khóa `!bg-neutral-950/90 !border-neutral-800` chống quy tắc `html.light header` tẩy trắng header tối và tinh gọn header Mobile `390×844` của `PlatformSolutionsView` (`26c2faa4`) chống cắt ngang.
- **`P1-5`**: Chuyển `UserProfileModal.tsx` lên `z-[68]` (cao hơn Mobile Bottom Nav `z-[65]`, thấp hơn Sticky Header `z-[70]` theo hợp đồng `test_post_2460494_ui_polish`) và giữ nguyên URL `/en/account/ai-approvals` qua `appRoutingHelpers.ts` & `popstate` `App.tsx`.
- **`P1-6`**: Bổ sung đầy đủ 15 khóa `admShellExt.img*` (gồm 4 khóa `imgUploadTab*`) vào cả 6 gói `src/locales/packs/seller-{vi,en,zh,th,lo,ru}.json`.
- **`P1-7`**: Đổi `xl:flex-row` sang `2xl:flex-row` trên header `SellerAffiliateManager.tsx` để không bóp cột trái ở `1366×768`.
- **`P1-8 & P1-9`**: Thêm `min-w-[760px] lg:min-w-0` + `overflow-hidden` ô `<td>` tại `DataTable.tsx`; cân chỉnh lại tỷ lệ `%` cột (tổng `100%`) và `truncate` + `title` ở `SecurityLogsModule.tsx` & `WalletModule.tsx` (bảo toàn `OrdersModule` mượt trên Mobile & `0px` tràn ngang ở `1366×768`).
- **`P1-10`**: Mở rộng cột Thao Tác `NewsModule.tsx` lên `17%` (`25/13/7/8/10/10/10/17`), bỏ `min-w-[200px] max-w-[260px]` xung đột `table-fixed`, thu gọn nút theo `hidden xl:inline` + tương phản Light/Dark.
- **`P1-11 & P1-12`**: Chuyển hoàn toàn `EventSchedulerModule.tsx` (`225` dòng) và `ScamRiskModule.tsx` (`211` dòng) từ dark-only `bg-neutral-*` sang cặp lớp Light/Dark tường minh + `overflow-x-auto` (`min-w-[680px] lg:min-w-0`) cho toàn bộ 5 bảng `ScamRiskModule`.
- **`P1-13`**: Trên Mobile `< sm`, `AdminTopbar.tsx` dời nút đổi Theme vào menu Thêm, thu gọn nút tiện ích, đổi `<h1>` sang `truncate sm:line-clamp-2` (không còn ép `"Tổ / Qu"`), gỡ URL avatar ngoài `api.dicebear.com` sang `/og-image.jpg`; `AdminSidebar.tsx` & `AdminLayout.tsx` dùng `h-[100dvh]` (vừa khít drawer di động).
- **`P2-1..P2-6`**: Sửa tương phản & tràn badge `/events` (`GameEventsList.tsx`); gắn icon Lucide `<Smartphone />` cho `Cloud Phone` trên `/utilities` (`UtilitiesView.tsx`); nội địa hóa 6 ngôn ngữ toàn bộ chuỗi EN lọt ở 7 module Admin (`ScamRiskModule`, `EventSchedulerModule`, `AdminDealHunterModule`, `SponsoredSlotsModule`, `SupplierConnectorsModule`, `NewsModule`, `SecurityLogsModule`) trong `src/locales/packs/admin-{ops,ops-b,growth}-*.json` (`+0 B` vào `src/locales/*.json`); áp dụng `var(--font-multilingual-stack) !important` trong `src/index.css` cho tiếng Thái & Lào; đăng ký token `--color-danger-rgb` / `destructive` trong `tailwind.config.js` cho nút thùng rác Seller (`SellerCenterView.tsx`); sửa khóa `shopeePhysical.awaitingWaybillBadge` và thay sạch Dingbat `➔/✕/✓/✔/✦` ở 6 module Admin.

---

## 2. Tệp Đã Sửa & Bổ Sung
- **Backend & Tests (`8c2b88de`, `4e299771`)**: `functions/services/seller_discord_bot_service.ts`, `functions/api/seller/discord-bot/actions.ts`, `functions/api/seller/api-keys/[id].ts`, `src/components/UserAiKeysManager.tsx`, `scripts/tests/test_seller_discord_bot_dual_mode.ts`, `scripts/tests/test_p0_api_key_device_limit_and_mcp.ts`.
- **Storefront, Seller, Admin UI, Locale Packs & Suite `#110` (`d54f6845`, `5026e818`, `26c2faa4`)**: `73` tệp UI/CSS/Tailwind/Locale Packs/Test (tổng hợp tại `git show --stat d54f6845 5026e818 26c2faa4`), bổ sung mới [`scripts/tests/test_ui_fix_13p1_6p2_16_12.ts`](../scripts/tests/test_ui_fix_13p1_6p2_16_12.ts) và đăng ký `test:ui-fix-13p1-6p2` trong `package.json`.

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trong Repo
1. **10-Gate Clean-Worktree trên SHA `26c2faa4`** ([`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_26c2faa4.json`](release_metrics_26c2faa4.json), [`docs/tsc_ratchet_26c2faa4.log`](tsc_ratchet_26c2faa4.log)):
   - `DIRTY_FILES = 0`, **`10/10` cổng PASS (`0` failed, `0` skipped)**.
   - `tscPass1`: `0` lỗi (`exitCode = 0`); `tscPass2`: **`1,222 <= 1,224`** (`baselineCurrent = 1,601`, `delta = -379`, `checkedChangedTsFiles = 204`, `perFileDiffZeroPassed = true`, `0` lỗi TS mới trên mọi tệp tạo/sửa).
   - `check:rule10`: `0` lộ khóa; `check:i18n`: `0/0` vi phạm (`IN_SCOPE 187/187`, toàn sàn `209/209`); `check:locale-parity`: `PASS` (`6,729` khóa gốc × `6` ngôn ngữ + `6` gói phân khu × `6`).
   - **Ngân sách Lean (`leanMatchesDeployExact = true`)**:
     - `AdminApp-BPWmRAQB.js`: **`237.05 KiB`** (`242,737 B`, dư `362.95 KiB` so với trần `600 KiB`)
     - `dist/_worker.js`: **`7.19 MiB`** (`7,536,209 B <= 8.20 MiB`)
     - `th-CaTs5ft3.js`: **`648.49 KiB`** (`664,055 B < 650 KiB`, **`+0 B`**)
     - Tổng `dist`: `2,652` tệp (`78.29 MiB`, manifest digest `97563e220b387dff...`)
   - **Toàn bộ bộ kiểm thử tự động**: **`110/110` suites PASS** (`561 ✅ + 22 ✓ = 583` pass markers, `0` failed — gồm Suite `#106` 10/10, Suite `#107` 8/8, Suite `#110` 11/11 và 2 Wrangler E2E suites).
   - `cartRiskBrowser`: `PASS`; `reportIntegrity`: `PASS`; `utf8LogGuard`: `PASS (323/323)`.
2. **Triển khai đồng bộ 2 miền Cloudflare Pages & Live Probes (`26c2faa4`)**:
   - [`docs/deploy_all_26c2faa4.log`](deploy_all_26c2faa4.log): `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 109`), `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_ALL_EXIT=0`.
     - Client Storefront: `https://613dc205.universal-mall-shop.pages.dev` → `https://universal-mall-shop.pages.dev` (`121` files uploaded)
     - Admin Console: `https://e25924bb.admin-universal-mall.pages.dev` → `https://admin-universal-mall.pages.dev` (`121` files uploaded)
   - [`docs/live_security_probes_26c2faa4.log`](live_security_probes_26c2faa4.log): **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`)**, `SHOP_X_BUILD_ID=26c2faa4`, `ADMIN_X_BUILD_ID=26c2faa4`.
   - [`docs/live_policy_links_26c2faa4.log`](live_policy_links_26c2faa4.log): **`36/36` tuyến HTTP `200 OK`**, `Failures: 0`, Sitemap & Anti-Fake MOIT `PASS`.
3. **Kiểm chứng trực quan trình duyệt Live (`26c2faa4`, Desktop `1366×768` & Mobile `390×844`, Light & Dark, VI & EN)**:
   - *Ghi chú công cụ (`GEMINI.md §1`)*: Phiên này chưa kết nối được MCP `chrome-devtools`, nên sử dụng **Headless Chrome CDP trực tiếp** làm phương án dự phòng có ghi nhận minh bạch và lưu toàn bộ bằng chứng WebP vào repo.
   - [`docs/visual_qa_26c2faa4.log`](visual_qa_26c2faa4.log): **`11/11` ngữ cảnh PASS** (`/vi/`, `/en/` Dark & Mobile, `/platform-solutions`, `/vi/giai-phap-san` Mobile `390×844`, `/events`, `/utilities`, `/giveaways`, `/seller`, `admin-universal-mall` Desktop & Mobile): `overflowPx = 0`, `0` ảnh vỡ (`66/66` ảnh nạp thành công), `0` HTTP `410` `/game_icons/`, `0` console error, `0` lỗi mạng `4xx`/`5xx`, `0` ký tự vỡ font (`▯`), thao tác chuyển ngôn ngữ `VI → EN` + **tải lại F5** giữ bền `lang="en"` (`interactiveF5PersistPassed = true`).
   - Toàn bộ `11` ảnh chụp nén WebP (`16.2–64.5 KB <= 350 KB`) lưu tại [`docs/visual_evidence/ui_fix_13p1_16_12/`](visual_evidence/ui_fix_13p1_16_12/) đã được tác nhân độc lập (`UI-FIX 13-P1 Live Screenshot Inspector`) kiểm duyệt từng pixel đạt **`VISUAL_INSPECTION: PASS`** (đợt kiểm đầu phát hiện lỗi cắt ngang header Mobile `390px` ở `PlatformSolutionsView` trên `5026e818` và đã vá dứt điểm ở `26c2faa4`).
   - *Phạm vi chưa đăng nhập phiên Admin/Seller nội bộ*: Các màn hình sau đăng nhập Admin/Seller (`NewsModule`, `EventSchedulerModule`, `ScamRiskModule`, `SecurityLogsModule`, `WalletModule`, `AdminTopbar` sau login) được kiểm chứng tự động qua `Suite #110` + `tsc` + `check:i18n` + `check:locale-parity` + `110/110` suites và lớp vỏ Login/Onboarding live không đụng phiên thật.

---

## 4. Kết Quả Thực Tế
- Lỗ hổng bảo mật `P0` Discord Bot đã được vá và đóng trực tiếp trên production ngay từ Bước 1 (`8c2b88de`).
- Toàn bộ `P0.5` (`Migration 0107`), `13` lỗi `P1` và `6` nhóm `P2` giao diện (cộng thêm lỗi cắt header Mobile `390px` của `PlatformSolutionsView` phát hiện trong quá trình kiểm duyệt pixel) đã được xử lý triệt để, chạy xanh **`110/110`** suites và live đồng bộ trên cả `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev` tại bản build **`26c2faa4`**.
- Không cắt tag `v*` / không chạy `npm run release`, giữ nguyên trạng thái sẵn sàng cho bước tiếp theo.

---

## 5. Danh Sách Commit ID
- `8c2b88de` — `fix(security): P0-HOTFIX Discord Bot paid-status code guard, DM fallback preservation, boundSellerId & admin_locked`
- `1a9b1771` — `docs(release): record P0-HOTFIX 8c2b88de clean-worktree, live deploy & probes logs`
- `4e299771` — `fix(p0.5): set UserAiKeysManager reset default max_devices=1 and propagate rotate errorCode`
- `d54f6845` — `fix(ui): resolve all 13 P1 and 6 P2 storefront/seller/admin UI, Light/Dark, i18n & 410 icon bugs (Suite #110)`
- `5026e818` — `fix(ui): place UserProfileModal at z-[68] (above bottom nav z-[65], below sticky header z-[70])`
- `26c2faa4` — `fix(ui): prevent PlatformSolutionsView 390px mobile header clipping & LanguageSelector nowrap`

---

## 6. Lệnh Khôi Phục (`Rollback`)
- Hoàn tác riêng cụm `UI-FIX` (vẫn giữ nguyên bản vá bảo mật `P0-HOTFIX` `8c2b88de` và `P0.5` `4e299771`):
  ```bash
  git revert --no-edit 26c2faa4 5026e818 d54f6845
  ```
- Hoặc khôi phục đồng thời bản deploy trước trên Cloudflare Pages Dashboard (`universal-mall-shop` & `admin-universal-mall` -> Deployment `8c2b88de`) mà không cần động tới D1 (`0` thay đổi schema D1 trong đợt này).
