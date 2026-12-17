# Bao Cao Trien Khai — Gian Hang Bot Telegram Rieng Cho Nguoi Ban (Serverless \$0 VPS) & Bang Quan Tri Toan Quyen (08/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Chuoi Commit Phat Hanh**: `e47a3a1` (Loi Backend, D1 Migration `0080`, Seller Portal, Admin Full-Governance, Mini App Deep-Link, Bo Test #57 & 3 Vong Phan Bien Ngu Canh Lanh) → `44b7e29` (Tach Chunk `locale-vi`/`locale-en` trong `vite.config.ts`) → **`dc76f1f`** (Mo Khung Telegram Web Mini App Trong `html_security_headers.ts` Chi Cho Storefront `/gian-hang/*` & `/en/gian-hang/*`).
- **Pham Vi Bao Toan**: `0` chinh sua/truy van `apps/scamer/**` hay bang Scamer; giu nguyen du lieu thu live (`UTUYTU`, 3 SaaS leads, 3 `seller_codes`), giu nguyen khoa `key_system_master`, giu nguyen TAT `7/7` co Digital & `3` cong tac P2P Pilot (`enabled=false, allow_create=false`), khong tao VPS/chi phi phat sinh (`\$0`), chua bat Broadcast (lui sang Phase 2 theo thiet ke da duyet).

---

## 1. Kien Truc & Tinh Nang Da Trien Khai

### 1.1. CSDL Cloudflare D1 (`0080_seller_telegram_bot_v1`, `schema_migrations = 80/80`)
- Tao moi **6 bang** + **6 chi muc** (`scripts/verify-and-apply-d1-migrations.mjs`, dong bo ban chup chuan `schema/d1_prod_schema.sql`):
  1. `seller_telegram_bots` (moi shop `ACTIVE` toi da 1 bot; `bot_public_id` ngau nhien chong doan `seller_id`; `bot_token_encrypted` ma hoa AES-256-GCM fail-closed qua `MARKETPLACE_CODE_KEY`; `webhook_secret_hash` luu SHA-256; trang thai duyet `PENDING_APPROVAL | APPROVED | REJECTED`, co khoa nong `admin_locked`, chong chiem quyen bot san `TELEGRAM_BOT_TOKEN`).
  2. `seller_telegram_product_overrides` (ghi de an/hien kenh hien thi tung san pham).
  3. `seller_telegram_customers` (luu dinh danh khach chat Telegram + lien ket tuy chon `linked_member_id`).
  4. `seller_telegram_bot_orders` (anh xa don hang tao tu bot, trang thai gui ma `PENDING | SENDING | SENT | FAILED` chong gui dup/dem trung).
  5. `seller_telegram_webhook_dedup` (chong xu ly trung `update_id` + don TTL 7 ngay).
  6. `seller_telegram_link_tokens` (ma lien ket 1 lan het han 15 phut de noi Vi Core Web ↔ Telegram).
- Khoi tao **2 cong tac mac dinh** trong `system_settings`:
  - `seller_telegram_bot_global_enabled = true` (cho phep he thong hoat dong).
  - `seller_telegram_bot_require_approval = true` (nguoi ban cau hinh & gui duyet; chi mo webhook sau khi Admin duyet).

### 1.2. Mo Hinh Lai 2-Trong-1 (`Hybrid Chat + Telegram Mini App`, `functions/services/seller_telegram_bot_service.ts`)
- **Phan loai kenh san pham minh bach (SSOT)**: Ham dung chung `classifyProductTelegramChannel()` gan nhan ro rang tren ca Seller Portal lan menu Bot:
  - `BOT_CHAT_DIRECT`: Hang so `AUTO_VAULT` khong co bien the/ghi chu mua → chot don & giao ma tu dong truc tiep ngay trong chat Telegram (VietQR SePay truc tiep, MoMo truc tiep, hoac Vi Core 2 buoc co bao ve gia `quotedPrice` va hop dong `HOLD` so cai gop `fee_core = 0`).
  - `MINI_APP_REDIRECT`: Hang vat ly, hang co bien the/ghi chu bat buoc, giao tay, subscription hoac san pham affiliate → mo nut Telegram Web App / Mini App tro thang `/gian-hang/:slug?product=:id&src=tg_bot`.
  - `HIDDEN`: San pham bi shop an khoi kenh Telegram (chi ban Web).
- **Webhook & API Bao Mat Fail-Closed**:
  - `POST /api/webhooks/telegram/seller/:botPublicId`: kiem tra `X-Telegram-Bot-Api-Secret-Token` qua SHA-256 + `timingSafeEqualStr` va gioi han toc do truoc khi doc body; ho tro `/start` (thoat HTML chong injection), `/menu`, `/orders`, `/support`, `/unlink`, gui lai/kiem tra don, thong bao chu shop khi co don moi & canh bao sap het kho (`cooldown` 6 gio nguyen tu).
  - `GET/PUT/DELETE /api/seller/telegram-bot` & `POST /api/seller/telegram-bot/actions`: phan quyen RBAC (`OWNER` moi duoc cau hinh token/webhook/cai dat; `MANAGE_STOCK`/`VIEW_ORDERS` chi doc; chan `DELETE` voi `403 BOT_ADMIN_LOCKED` khi bi Admin khoa nong).
  - `GET/POST /api/admin/seller-telegram-bots`: quan tri toan quyen (2 cong tac tong doc lap, loc SQL truoc `LIMIT 250`, Duyet / Tu choi / Bat-Tat / Khoa nong `admin_locked` D1-first + `deleteWebhook` / kiem tra `getWebhookInfo`, ghi nhat ky kiem toan `security_logs` va dang ky quyen Rule 8 `SELLER_TELEGRAM_BOT_MANAGE`).
  - `POST /api/telegram/seller-link`: sinh lien ket 1 lan 15 phut noi Vi Core (`ACTIVE`, `!fraud_banned`, `!is_vacation`).
- **Chinh Sach CSP Khung Mini App (`functions/services/html_security_headers.ts` & `public/_headers`)**:
  - Mo `frame-ancestors 'self' https://web.telegram.org https://webk.telegram.org https://webz.telegram.org;` va go `X-Frame-Options` **chi duy nhat** cho `/gian-hang/*` va `/en/gian-hang/*` tren mien Web Khach; giu chat `X-Frame-Options: DENY` + `frame-ancestors 'none'` o toan bo phan con lai (gom `/`, `/seller`, `/admin`, va ca `/gian-hang/*` tren mien Admin).

### 1.3. Giao Dien Song Ngu VI/EN, Nap Luoi & Chuan Modern Web
- **Cong Nguoi Ban (`src/components/seller/SellerTelegramBotManager.tsx`)**: Tab nap luoi `telegram_bot` trong `SellerCenterView` / `SellerPortalSidebar` (`15` tab, cap nhat `test_seller_portal_standalone.ts` `47/47 PASS`); bang phan loai kenh san pham `table-fixed w-full` trong `role="region" tabIndex={0}` chuan Rule 9; huong dan 4 buoc gan `@BotFather` + kiem tra webhook truc tiep.
- **Cong Quan Tri (`src/admin/modules/AdminSellerTelegramBotsModule.tsx`)**: Module nap luoi `seller-telegram-bots`, dung lop mau sang/toi tuong minh (`bg-white dark:bg-slate-900`), cong tac chuan `<input type="checkbox" switch>` + `accent-color`, modal chi tiet & tu choi/khoa nong qua `<AccessibleModalShell>` (`<dialog>` Top Layer), giu `AdminApp` chi `245.26 KiB < 600 KiB`.
- **Trang Gian Hang Cong Khai (`src/components/seller/PublicStoreView.tsx`)**: Tu mo nhanh modal san pham tu Mini App deep-link (`?product=:id`) va hien thi nut lien ket Vi Core ↔ `@bot` cua gian hang.
- **Toi Uu Dong Goi (`vite.config.ts`)**: Tach `locale-vi` (`247.54 kB`) va `locale-en` (`243.40 kB`) vao `manualChunks` rieng, dua chunk loi `index-CaepiE2e.js` tu `665.93 kB` xuong **`140.59 kB`** (`< 650 kB`).

---

## 2. Qua Trinh Phan Bien Ngu Canh Lanh (3 Vong Doc Lap)
- **Vong 1 (`f2bbc065`)**: Phat hien `4 P0 / 8 P1 / 4 P2` (lach `admin_locked` qua `DELETE`, hop dong `HOLD` gop vs rong, chan `BANNED`/tu mua, thoat HTML `/start`, bao ve bien dong gia Core 2 buoc, loc SQL truoc `LIMIT`, phan loai affiliate, v.v.) → da khac phuc `16/16`.
- **Vong 2 (`d518c8e1`)**: Phat hien `0 P0 / 2 P1 / 2 P2` (so tab trong `test_seller_portal_standalone.ts`, noi Suite #57 vao `package.json`, kiem `fraud_banned`/`deleted_at`/`is_vacation`, chong dem trung `delivery_notify_status <> 'SENT'`, toast auto-dismiss) → da khac phuc `4/4`.
- **Vong 3 (`SIGN-OFF PASS`)**: **`0 P0 / 0 P1 / 0 P2`**.
- **Hau kiem Live phat hien & va ngay (`44b7e29` → `dc76f1f`)**: Probe song phat hien Worker `html_security_headers.ts` ghi de `public/_headers` lam `/gian-hang/*` van tra `X-Frame-Options: DENY` + `frame-ancestors 'none'` → da va truc tiep trong `html_security_headers.ts`, them ca kiem thu #10 vao Suite #57, chay lai tron bo 8 cong va tai trien khai sach `dc76f1f`.

---

## 3. Bang Chung Kiem Chung Tu Dong (Trich Nguyen Van Tu Log Da Commit)

Nguon may trich xuat: [`docs/release_metrics_dc76f1f.json`](release_metrics_dc76f1f.json), [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log), [`docs/verify_pages_release_dc76f1f.log`](verify_pages_release_dc76f1f.log), [`docs/live_invariants_dc76f1f.log`](live_invariants_dc76f1f.log).

| Hang Muc Kiem Chung | Ket Qua Thuc Te Tren `dc76f1f` | Tep Bang Chung UTF-8 |
| :--- | :--- | :--- |
| **8-Gate Clean Worktree** | **`8/8 PASS` (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1=0`; `tscPass2=1,581 <= 1,581` (`delta=-20` vs `1,601`, `checkedChangedTsFiles=26`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 & i18n Guard** | `check:rule10=0`; `check:i18n=0` (`77/77` tep sach, **`5,157/5,157`** khoa khop VI/EN) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Ngan Sach Tinh Gon (Lean)** | `AdminApp-Cn3zwmdO.js = 251,151 B (245.26 KiB < 600 KiB, margin=354.74 KiB / 363,249 B, sha256=d8f12d11708a09f0...)`; `_worker.js = 7,703,472 B (7.35 MiB <= 10 MiB)`; `dist = 2,579 files` (`75,032,560 B` verify / `74,359,681 B` deploy) | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log) |
| **Toan Bo Kiem Thu Hoi Quy** | **`57/57` bo PASS (`251` `✅` + `22` `✓` = `273` pass markers, `0` failed)**; Suite #57 `test_seller_telegram_bot.ts` `10/10 PASS` | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & UTF-8 Log** | `cartRiskBrowser=PASS`; `utf8LogGuard=PASS` (`98/98` verify, `99/99` deploy) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) |
| **D1 Remote Migration `0080`** | `D1_MIGRATE_VERIFY_EXIT=0`: `schema_migrations total=80`, `has_0080=true`, `seller_tg_tables=6/6`, `seller_tg_settings=2/2` | [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log) |
| **Dual Cloudflare Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,579/2,579`), Shop `28099542` (`0` static re-upload, da co o `44b7e29` + `_worker.js` moi), Admin `fd550720`, `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_dc76f1f.log`](deploy_all_dc76f1f.log) |
| **Hau Kiem Live 2 Mien** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=dc76f1f`, `shop_d1_ms: 6–10 ms`, `admin_d1_ms: 4–5 ms`); **`15/15` live invariants PASS** (`LIVE_INVARIANTS_EXIT=0`, khop ca CSP Mini App & SHA-256 live `AdminApp`) | [`docs/verify_pages_release_dc76f1f.log`](verify_pages_release_dc76f1f.log), [`docs/live_invariants_dc76f1f.log`](live_invariants_dc76f1f.log) |

*(Minh bach `leanMatchesDeployExact=false`: chenh lech do `__BUILD_TIME__` cua `_worker.js` giua lan chay 8 cong `04:43:17Z` va lan dong goi deploy `04:48:23Z` cung chenh dung luong `distBytes`; rieng `AdminApp-Cn3zwmdO.js` khop tuyet doi `251,151 B` va `sha256=d8f12d11708a09f0d69a5adbfa9c09824eee0eaa97a8a8ec0e59c44f4249f84e` tren ca 3 moi truong Verify, Deploy va Live.)*

---

## 4. Kiem Thu Truc Quan Trinh Duyet (Host-Verified Read-Only) & Bang Chung WebP

Da kiem duyet truc quan chi doc qua trinh duyet thuc tren `dc76f1f` (`af9df6bd`, `visited_origins: https://admin-universal-mall.pages.dev, https://universal-mall-shop.pages.dev`, `blocked_origins: none`) & `44b7e29` (`f26106a0`):
- **`/admin#/seller-telegram-bots` (`1366×768`, VI)** & **`/en/admin#/seller-telegram-bots` (`1366×768`, EN)**: HTTP `200`, `overflowPx <= 0`, `0` anh vo, `0` loi console; hien thi sac net 2 cong tac tong (`Global Switch = ON`, `Manual Approval = ON`), 4 the KPI (`0 / 0 / 0 / 0`), bo loc va bang 1 man hinh; ban EN `0` ro ri chu Viet trong module.
- **`/gian-hang/*` (`1366×768` VI/EN & Mobile `390×844`)**, **`/`**, **`/en/`**, **`/seller`**: HTTP `200`, `overflowPx <= 0`, `0` anh vo, `0` loi console.
- **7 anh WebP (`19.5–70.5 KB`, `<= 350 KB`) luu tai** [`docs/visual_evidence/seller_telegram_bot_dc76f1f_08_12/`](visual_evidence/seller_telegram_bot_dc76f1f_08_12/):
  - `01_admin_seller_tg_bots_vi_1366x768.webp` (`35.3 KB`)
  - `02_admin_seller_tg_bots_en_1366x768.webp` (`32.4 KB`)
  - `03_shop_mobile_vi_390x844.webp` (`46.6 KB`)
  - `04_shop_en_1366x768.webp` (`39.0 KB`)
  - `05_miniapp_mobile_390x844.webp` (`21.1 KB`)
  - `06_seller_center_1366x768.webp` (`70.5 KB`)
  - `07_miniapp_desktop_vi_1366x768.webp` (`19.5 KB`)

---

## 5. Pham Vi Kiem Thu Thu Cong Danh Cho Chu So Huu (Voi Token `@BotFather` That)
Vi moi truong CI khong chua token bot Telegram that cua nguoi ban:
- **Da kiem chung tu dong 100%**: ma hoa/giai ma token AES-256-GCM, chong chiem quyen bot san, vong doi duyet/tu choi/khoa nong Admin, webhook signature + dedup, phan loai kenh `BOT_CHAT_DIRECT`/`MINI_APP_REDIRECT`/`HIDDEN`, checkout Vi Core 2 buoc + SePay + MoMo + giao ma + thong bao chu shop + canh bao ton kho thap, va CSP khung Mini App live tren edge.
- **Chu so huu kiem tra truc tiep 1 luot (~3 phut)**:
  1. Tao 1 bot thu bang `@BotFather` (`/newbot`) → lay token.
  2. Vao **Kenh Nguoi Ban (`/seller#/telegram-bot`)** → dan token, dien loi chao `/start` va luu cau hinh (trang thai se la *Cho duyet*).
  3. Vao **Admin (`https://admin-universal-mall.pages.dev/admin#/seller-telegram-bots`)** → bam **Duyet** (he thong se tu dang ky `setWebhook` voi Telegram API va tra `getWebhookInfo` thanh cong).
  4. Mo bot tren Telegram go `/start`, xem danh muc san pham, bam thu nut Mini App mo `/gian-hang/<slug>` va kiem tra thanh toan thu.

---

## 6. Lenh Khoi Phuc (`Rollback`)
```bash
git revert --no-edit dc76f1f 44b7e29 e47a3a1
npm run build
# Sau do trien khai lai qua scripts/deploy-all.mjs (6 bang moi cua Migration 0080 khong anh huong du lieu cu, khong can DROP TABLE)
```
