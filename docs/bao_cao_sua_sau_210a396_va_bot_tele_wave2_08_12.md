# Bao Cao Trien Khai & Hau Kiem Sau `210a396` (§1–§7) + Seller Telegram Bot Wave 2 (Serverless \$0 VPS) — Release `8fd7b5d` (08/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Tom tat ngan gon**: Hoan thanh tron ven ca 2 luong (1) Va dut diem toan bo 7 hang muc `§1`–`§7` cua yeu cau hau kiem sau `210a396` va (2) Ra mat **Seller Telegram Bot Wave 2** (Mini App `initData` nhan dien khach khong can VPS, Chu shop nap kho `/stock` & `/stock_block` ma hoa AES-256-GCM ngay tren Telegram, Nut bao loi don `rp:`/`rpr:` 2 buoc nguyen tu + Nut nhac khi co hang lai `w:on`/`w:off` + Migration D1 `0081`), qua **3 vong + 1 phu luc Phan bien ngu canh lanh (`PASS: 0 P0 / 0 P1 / 0 P2 / 0 LOW`)**, **8/8 cong Clean-Worktree (`59/59` suite, `292` pass markers, `0` failed, `tscPass2=1,581/1,581` `0` regression, `leanMatchesDeployExact=true`)**, ap Migration D1 `0081` (`81/81`), trien khai dong thoi 2 mien Pages (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`), va xac minh live bang ca **Chromium CDP** lan **Browser QA thuc te** (`0` console errors, `0` CSP errors, `0px` tran ngang).

---

## 1. Nguyen Nhan Goc Re & Pham Vi Trien Khai

- **Vung Cam & Bao Toan Hang Muc Chu So Huu**:
  - `apps/scamer/**` va CSDL Scamer: **`0` tep chinh sua** (`git diff --name-only ebfc818..8fd7b5d -- apps/scamer` rong).
  - Mo ta san pham / `K2` / `description_en`: giu nguyen `0` sua doi.
  - Co P2P Pilot (`enabled=false, allow_create=false`), `7/7` co Digital OFF, `key_system_master`, du lieu thu live, va cac muc thuoc chu so huu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, phien dang nhap `muse3tesst`): giu nguyen hoan toan.

### A. Luong 1 — Sua dut diem `§1`–`§7` sau `210a396`
1. **`§1` (P0) `/en/` nhay ve tieng Viet khi di `/en/news` → Back hoac trinh duyet tu dich de DOM**:
   - *Nguyen nhan goc*: Tuyen `/en/news` & cac tuyen `/en/*` phu chua qua nhanh SSR `isDynamicShellPath` trong `functions/_worker.ts` nen tra `<html lang="vi">`; trang `/en/*` chua co tin hieu `notranslate` khoanh vung theo EN; `setLanguage('en')` la no-op khi `language === 'en'` nen bam lai `"English"` khong ep React ve lai DOM bi Chrome Auto-Translate de; `FloatingAnnouncement` kiem tra `home_only` chua tinh `/en/`; `NewsView` `popstate` chay ca tren tuyen khong phai tin tuc.
   - *Khac phuc*: Phu SSR `<html lang="en" translate="no">`, `<meta name="google" content="notranslate" />`, `Content-Language: en` va `og:locale="en_US"` cho moi tuyen `/en/*` (loai tru `/en/admin*`, 301 `/en/ban-hang*`/`/en/seller-center*` va file tinh `/\.[a-zA-Z0-9]+$/`), dong thoi giu `index.html` tieng Viet sach `0` global `notranslate` de bao toan bat bien `Suite #48 I1.1`; bo sung `applyDocumentLocaleGuard` (EN-scoped) & `localeRenderNonce` trong `LanguageContext.tsx` + `App.tsx`; chuan hoa `/en/` trong `FloatingAnnouncement.tsx` va guard tuyen trong `NewsView.tsx`.
2. **`§2` (P1) Mau thuan so bai viet (`3 ↔ 10 ↔ 253 ↔ 692`), thieu anh dai dien & phan trang `/en/news` ro tieng Viet**:
   - *Giai thich ground-truth cac con so*:
     - **`10`**: So bai viet dang luu dong trong ban ghi D1 `system_settings.wcg_news_articles_v1` (tra ve boi `GET /api/news?limit=1`).
     - **`3`**: So the xem truoc hien thi tren trang chu (`homeNewsArticles = publishedNewsArticles.slice(0, 3)`).
     - **`253`**: Tong so bai viet xuat ban hop nhat trong `newsService.getPublishedArticles()` = **`10` bai D1 + `243` bai kho luu tru hop nhat `DEFAULT_NEWS_ARTICLES`** (tren `/news` chia thanh **`1` bai Hero noi bat + `252` bai luoi phan trang = `42` trang × `6` bai**, het loi trang 43 rong).
     - **`692`**: Tong so ma giftcode dinh kem trong `253` bai viet do (khong phai tong so bai viet).
   - *Khac phuc*: Thong nhat 1 nguon dem duy nhat `newsService.getPublishedArticles()` (`253`) tren ca Trang chu (`"Showing 3 latest of 253 articles"` / `"Hien thi 3 bai moi nhat tren 253 bai"`), nut `"View all 253 articles"` / `"Xem tat ca 253 bai viet"`, Breadcrumb va `/en/news` (`"Showing 1 - 6 of 252 articles • Page 1 / 42"`); gan `<SafeNewsCover>` kem `altText` song ngu cho ca 3 the tin trang chu va Viet–Anh hoa 100% chuoi phan trang `NewsView.tsx`.
3. **`§3` (P1) Nut `"Tim san pham tuong tu"` trong dialog gian hang `/gian-hang/:slug`**:
   - *Khac phuc*: Them nut `data-testid="public-store-find-similar-btn"` vao `PublicStoreView.tsx`, dong `<dialog>` dong bo (`productDialogRef.current.close()`) truoc khi chuyen giao `onFindSimilar(adaptedProduct)` len `UniversalMallView.tsx` (chuyen effect dong bo `<dialog>` sang `useLayoutEffect`), bao dam **cu bam #1** dong gon dialog gian hang va mo ngay `SimilarProductsModal` khong chong Top Layer.
4. **`§4` (P1/P2) Hardening Seller Bot & CSP**:
   - **`§4(a)`**: Khoa chat `test_owner_notify` theo dung `bot.owner_notify_chat_id` da luu trong D1, yeu cau chat ca nhan da tung `/start` (`OWNER_CHAT_NOT_STARTED`, chan gia mao tu Mini App bang gia tri `'miniapp_only'`), va gioi han ben vung `5` lan / `10` phut luu tren D1 `security_logs` (khong dung `Map` noi bo isolate).
   - **`§4(b)`**: Doi `bot_token` qua `PUT /api/seller/telegram-bot` xoa sach `approved_by`, `approved_at`, `approval_note`, `webhook_synced_at` va xoa `seller_telegram_owner_sessions` cu (ke ca khi `DELETE`).
   - **`§4(c)`**: Xoa `/gian-hang/*` khong phan biet host khoi `public/_headers` (giao hoan toan cho Edge Worker `html_security_headers.ts` khoa `!isAdminHost` khop 100% danh sach admin host cua `_worker.ts:510`), go `'unsafe-eval'` va `https://my.sepay.vn` thua khoi CSP.
   - **`§4(d)`**: Gioi han tan suat theo tung chat tren D1 (`20` cap nhat / `60s`) bang **1 cau SQL nguyen tu `UPDATE ... RETURNING rate_window_count`**, phat toi da 1 thong bao o moc thu 21 (`0` cuoc goi Telegram API thua khi flood callback hoac tin nhan).
   - **`§4(e)` (Minh bach trang thai `@BotFather` live)**: Da xay dung script tai su dung `0` bi mat [`scripts/tests/e2e_live_seller_telegram_bot.mjs`](../scripts/tests/e2e_live_seller_telegram_bot.mjs) (da va dung duong dan Admin `POST /api/admin/seller-telegram-bots/:sellerId/approve`). **Chua chay live toi `api.telegram.org` trong dot nay** vi chua co bot token thu tam tu `@BotFather` do chu so huu cung cap — khong bia ket qua. Chu so huu co the chay ngay bang 1 lenh:
     ```powershell
     $env:TEST_TG_BOT_TOKEN="<botfather_temp_token>"; $env:TEST_TG_OWNER_CHAT_ID="<numeric_chat_id>"; $env:TEST_SELLER_TOKEN="<seller_jwt>"; $env:TEST_ADMIN_TOKEN="<admin_jwt>"; $env:TEST_SELLER_ID="<seller_id>"; $env:E2E_LOG_OUT="docs/e2e_live_seller_bot.log"; node scripts/tests/e2e_live_seller_telegram_bot.mjs
     ```
5. **`§5` (RC-4 Ve sinh bao cao & `leanMatchesDeployExact=true`)**:
   - Luu day du ban ghi Cold Review goc tai [`docs/cold_review_8fd7b5d.md`](cold_review_8fd7b5d.md), log Browser QA live tai [`docs/browser_qa_8fd7b5d.log`](browser_qa_8fd7b5d.log), log CDP live tai [`docs/cdp_verify_8fd7b5d.log`](cdp_verify_8fd7b5d.log), va bang chung WebP (`42.85 KiB`) tai [`docs/visual_evidence/post_210a396_wave2_08_12/live_8fd7b5d_admin_seller_bots.webp`](visual_evidence/post_210a396_wave2_08_12/live_8fd7b5d_admin_seller_bots.webp).
   - Trien khai chuan **Build-Once** (`run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out ...` → `deploy-all.mjs --use-verified-dist dist --manifest ...` → `extract-release-metrics.mjs 8fd7b5d --write --require-exact`), dat **`leanMatchesDeployExact: true`** (trung khop tuyet doi tung byte va ma bam SHA-256 tren toan bo `2,581` tep `dist/`).
6. **`§6` (Tra loi thang banner vi + SePay loi doi soat)**:
   - **`§6(a)` (Doi chieu chinh xac file + dong + dieu kien kich hoat banner vi)**: Trong toan bo ma nguon hien tai **KHONG ton tai** banner "lech 2 nguon vi" nao. Chi co dung 2 banner loi doc D1:
     1. `src/admin/modules/DashboardModule.tsx:390-401`: hien khi `d1WalletState.status === 'error'` (`syncError`), tuc `GET /api/admin/wallets/transactions` loi mang hoac HTTP != `200`.
     2. `src/admin/modules/WalletModule.tsx:527-550` (`data-testid="wallet-d1-error-banner"`): hien khi `d1Error` khac rong (`GET /api/admin/wallets/transactions` loi).
     - Khi ca 2 API tra `HTTP 200`, ca 2 banner deu khong kich hoat — hoan toan trung khop quan sat live (`#/dashboard` & `#/wallet` deu hien thi `80.000 Core`, `0` banner loi).
   - **`§6(b)`**: `functions/api/admin/wallets/transactions.ts` tra `sepayReceivedVnd: null` kem `sepayReconciliationStatus: 'error'` khi truy van `sepay_transactions` gap loi SQL thuc te (chi tra `0` + `'table_missing'` khi bang chua ton tai), Dashboard hien thi `SePay: — (loi doi soat)` / `SePay: — (reconcile error)`.
7. **`§7` (Hoan thien tieu tiet)**:
   - **`§7(a)`**: `popstate` deep-link `?pkg=` cho `waitBounded(fetchShopRiskBatches(...), 600)` kem chot `popStateSeqRef` huy ngay khi chuyen tuyen/mo san pham khac/unmount (`src/App.tsx`).
   - **`§7(b)`**: Chip vi Dashboard xoa sach so lieu cu ve `"—"` khi `d1WalletState.status === 'error'`.
   - **`§7(c)`**: Cap nhat ban sao VI thanh `"Hien thi {shown} bai moi nhat tren {total} bai"`.

### B. Luong 2 — Seller Telegram Bot Wave 2 (100% Serverless \$0 VPS + Migration D1 `0081`)
1. **Migration D1 `0081_seller_telegram_bot_wave2.sql`** (`scripts/verify-and-apply-d1-migrations.mjs`, `schema/d1_prod_schema.sql`):
   - Bo sung `rate_window_started_at`, `rate_window_count` vao `seller_telegram_customers`; tao 2 bang moi `seller_telegram_owner_sessions` va `seller_telegram_stock_watches` + 3 chi muc (`idx_stos_expires`, `idx_stsw_seller_product_status`, `idx_stsw_seller_user`).
2. **Wave 2.1 — Telegram Mini App `initData` nhan dien khach an toan (`functions/api/telegram/miniapp-auth.ts`, `src/utils/telegramMiniApp.ts`, `PublicStoreView.tsx`)**:
   - Xac thuc `HMAC-SHA256("WebAppData", botToken)` dang timing-safe **truoc** khi kiem tra `auth_date` (`<= 24h`, future skew `<= 5m`), chan trung lap tham so (`DUPLICATE_PARAM`), cap phien pham vi rieng tung gian hang `tgma_v1.*` (tuyet doi khong cap Member JWT toan san).
   - **Va P0-1 tu Cold Review**: Cam hoan toan `auto_link: true` (`403 DIRECT_AUTOLINK_DISABLED`) de ngan kich ban chu shop doc hai tu ky `#tgWebAppData` chiem Vi Core cua khach; nut lien ket tren banner Mini App dieu huong qua luong chuan do khach khoi phat tu ung dung Telegram (`POST /api/telegram/seller-link` → `https://t.me/<bot>?start=link_<token>`), dong thoi chan chu shop dung `owner_notify_chat_id` chi tieu Vi Core trong `createTelegramBotDirectOrder`.
3. **Wave 2.2 — Chu shop nap kho `/stock` & `/stock_block` ngay tren Telegram (`seller_telegram_bot_service.ts`)**:
   - Chi mo cho chat ca nhan trung khop tuyet doi `bot.owner_notify_chat_id`; chi cho phep san pham so giao tu dong **`AUTO_VAULT`** khong phai affiliate (va P1-3 chong ghi de ton kho san pham `MANUAL`); ho tro toi da `100` muc/tin (`1` dong/ma voi `/stock`, nhieu dong ngan boi `|` hoac `---` voi `/stock_block`), ma hoa fail-closed AES-256-GCM qua `MARKETPLACE_CODE_KEY`, loc trung theo shop, ghi nguyen tu bang `db.batch()`, kiem toan vao `security_logs` (`0` ma goc plaintext).
4. **Wave 2.3 — Nut bao loi don `rp:`/`rpr:` & Nhac khi co hang lai `w:on`/`w:off` (`seller_telegram_bot_service.ts`, `codes.ts`, `SellerTelegramBotManager.tsx`)**:
   - Don da giao trong han bao hanh (`warranty_hours`, mac dinh `24h`, kiem tra chat o ca buoc 1 `rp:` lan buoc 2 `rpr:` — va P1-2) hien thi nut `🛠️ Bao loi / Ho tro don` → chon ly do → cap nhat nguyen tu `REPORTED` tren ca `seller_orders` & `seller_codes`, goi `checkAndFreezeBatchIfHighErrorRate`, va bao ngay ve `owner_notify_chat_id`.
   - Hang so `BOT_CHAT_DIRECT` het kho hien thi nut `🔔 Bao toi khi co hang` (`toi da 10`/khach/shop); khi chu shop nap hang qua `/stock` hoac Seller Portal `POST /api/seller/products/[id]/codes`, `notifySellerTelegramRestockWatchers()` truy van chuan `status IN ('APPROVED', 'ACTIVE') AND COALESCE(is_paused, 0) = 0` (va P1-1), gianh quyen nguyen tu `ACTIVE → NOTIFIED` (toi da 25 khach/dot, tu hoan `'ACTIVE'` neu gap loi mang tam thoi 429/5xx).

---

## 2. Danh Sach Tep Da Tao / Sua Doi (`ebfc818..8fd7b5d` — `33` tep, `+3,758 / -210` dong)

- **Backend, Migration & Schema (11 tep)**:
  - `functions/_worker.ts`, `functions/services/html_security_headers.ts`, `functions/services/seller_telegram_bot_service.ts`, `functions/api/telegram/miniapp-auth.ts` *(moi)*, `functions/api/seller/telegram-bot/index.ts`, `functions/api/seller/telegram-bot/actions.ts`, `functions/api/seller/products/[id]/codes.ts`, `functions/api/admin/wallets/transactions.ts`, `functions/migrations/0081_seller_telegram_bot_wave2.sql` *(moi)*, `schema/d1_prod_schema.sql`, `public/_headers`.
- **Frontend & i18n (15 tep)**:
  - `index.html`, `src/App.tsx`, `src/context/LanguageContext.tsx`, `src/components/FloatingAnnouncement.tsx`, `src/components/NewsView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/seller/SellerTelegramBotManager.tsx`, `src/utils/newsImageUtils.tsx`, `src/utils/telegramMiniApp.ts` *(moi)*, `src/admin/modules/DashboardModule.tsx`, `src/admin/modules/WalletModule.tsx`, `src/admin/services/adminDataService.ts`, `src/locales/vi.json`, `src/locales/en.json`.
- **Scripts & Kiem Thu (7 tep)**:
  - `package.json`, `scripts/verify-and-apply-d1-migrations.mjs`, `scripts/extract-release-metrics.mjs`, `scripts/tests/test_post_dc76f1f_8_fixes.ts`, `scripts/tests/test_post_210a396_and_tg_wave2.ts` *(moi — Suite #59)*, `scripts/tests/cdp_verify_post_210a396.mjs` *(moi)*, `scripts/tests/e2e_live_seller_telegram_bot.mjs` *(moi)*.

---

## 3. Kiem Thu & Phan Bien Da Chay

1. **Phan bien ngu canh lanh doc lap (Cold-Context Adversarial Review — [`docs/cold_review_8fd7b5d.md`](cold_review_8fd7b5d.md))**:
   - Vong 1 (`ebfc818..6362e31`): bat va va sach **1 P0 (`P0-1`), 3 P1 (`P1-1..P1-3`), 8 P2 (`P2-1..P2-8`), 6 LOW (`LOW-1..LOW-6`)**.
   - Vong 2 (`6362e31..7cef911`): bat them `NEW-P1-1` (redirect `/en/ban-hang*`/`/en/seller-center*`), `NEW-P2-1` (loai tru duoi file tinh duoi `/en/*`), `LOW-4` (`admin-code-game-shop`), `NEW-LOW-1..3`.
   - Vong 3 (`c1a6a8b`) + Phu luc (`9fe891b`): **`PASS` (`0` P0, `0` P1, `0` P2, `0` LOW)**.
2. **8-Gate Clean-Worktree Build-Once tren `8fd7b5d`** ([`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_8fd7b5d.json`](release_metrics_8fd7b5d.json)):
   - `tscPass1` (`tsconfig.homepage.json`), `tscPass2` (`tsconfig.json` + Per-File Diff-Zero Auto-Ratchet), `check:rule10`, `check:i18n`, `check:lean`, `npm test` (`59` suite gom Suite `#48`, `#57`, `#58`, `#59`), `test:cart-risk-browser`, `utf8LogGuard`.
3. **Trien khai Dual-Pages & Migration D1 `0081`** ([`docs/deploy_all_8fd7b5d.log`](deploy_all_8fd7b5d.log)):
   - Ap remote D1 `verify-and-apply-d1-migrations.mjs --remote` + tai goi `dist/` da xac minh manifest len `universal-mall-shop` va `admin-universal-mall`.
4. **Hau kiem Live Production**:
   - `scripts/verify-pages-release.mjs 8fd7b5d` ([`docs/verify_pages_release_8fd7b5d.log`](verify_pages_release_8fd7b5d.log)).
   - Live Headless Chromium CDP (`scripts/tests/cdp_verify_post_210a396.mjs`) tren `https://universal-mall-shop.pages.dev` & `https://admin-universal-mall.pages.dev` ([`docs/cdp_verify_8fd7b5d.log`](cdp_verify_8fd7b5d.log)).
   - Live Read-Only Browser QA (`1366×768` & Mobile `390×844`) tren ca 2 mien ([`docs/browser_qa_8fd7b5d.log`](browser_qa_8fd7b5d.log) + WebP [`live_8fd7b5d_admin_seller_bots.webp`](visual_evidence/post_210a396_wave2_08_12/live_8fd7b5d_admin_seller_bots.webp)).

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu JSON & Log UTF-8)

| Hang muc kiem chung | Ket qua thuc te (`8fd7b5d`) | Tep bang chung |
| :--- | :--- | :--- |
| **8-Gate Clean-Worktree** | **`8/8` PASS** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 / Pass 2** | `tscPass1=0`; **`tscPass2=1,581 <= 1,581`** (`delta=-20` vs `1,601`, `51` TS files checked, **`perFileDiffZeroPassed=true`**, `0` regressions) | [`docs/release_metrics_8fd7b5d.json`](release_metrics_8fd7b5d.json) |
| **Regression Suites (`npm test`)** | **`59/59` PASS** (`270` `✅` + `22` `✓` = **`292` pass markers**, **`0` failed**) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Rule 10 & i18n** | `check:rule10` = **`0` ro ri**; `check:i18n` = **`77/77` tep sach** (`5,183 / 5,183` khoa VI/EN doi xung) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Lean Budgets & Exact Parity** | **`leanMatchesDeployExact=true`** (`AdminApp-MjotiWoj.js = 251,582 B / 245.69 KiB < 600 KiB`, du `354.31 KiB`; `_worker.js = 7,764,570 B / 7.40 MiB`; `dist = 2,581 files / 75,145,970 B / 71.66 MiB`; SHA-256 & manifest digest `4ae36efdbec46e26...` khop tuyet doi) | [`docs/release_metrics_8fd7b5d.json`](release_metrics_8fd7b5d.json) |
| **D1 Migration `0081` & Deploy** | `D1_MIGRATE_VERIFY_EXIT=0` (**`schema_migrations total=81`**, `has_0081=true`, `seller_tg_wave2_tables=2/2`, `stc_rate_cols=true`); `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, Shop `a7ef11aa` (`110` files), Admin `a2fe4fbc` (`110` files), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_8fd7b5d.log`](deploy_all_8fd7b5d.log) |
| **Live Production Verify** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=8fd7b5d` ca 2 mien, `shop_d1_ms: 7–8 ms`, `admin_d1_ms: 8–10 ms`, Queue worker `/health` `200`) | [`docs/verify_pages_release_8fd7b5d.log`](verify_pages_release_8fd7b5d.log) |
| **Live Chromium CDP** | `CDP_VERIFY_POST_210A396_PASS=1`: `/en/` & `/en/news` SSR `lang=en` + `notranslate` + CSP khong `'unsafe-eval'`/`my.sepay.vn`, 3 thumbnail tin nap sach (`253` bai thong nhat), `/en/` → `/en/news` → Back → bam lai English → reload giu 100% EN, `/gian-hang/anhlinh` click #1 mo `SimilarProductsModal`, `0` loi CSP/runtime | [`docs/cdp_verify_8fd7b5d.log`](cdp_verify_8fd7b5d.log) |
| **Live Browser QA (Host-Verified)** | `BROWSER_QA_EXIT=0`: `/` VI (`"Hien thi 3 bai moi nhat tren 253 bai"`), `/en/` & `/en/news` (`"Showing 1 - 6 of 252 articles • Page 1 / 42"`, Back + Reload giu EN), `/gian-hang/anhlinh` Desktop `1366×768` & Mobile `390×844` (`overflowPx=0`, click #1 mo `SimilarProductsModal`), Admin `#/dashboard` (`80.000 Core`), `#/wallet` (`80.000 Core`, `0` banner loi), `#/seller-telegram-bots` (`200 OK`, `overflowPx=0`), `0` console/CSP errors | [`docs/browser_qa_8fd7b5d.log`](browser_qa_8fd7b5d.log) |

---

## 5. Danh Sach Commit ID

1. `5514ea3` — `fix(post-210a396): EN SSR+notranslate locale lock, unified news count/pagination/thumbs, PublicStore Find Similar, Bot LOWs, SePay error badge & exact-metrics guard (§1-§7)`
2. `6362e31` — `feat(telegram-bot-wave2): Mini App initData auth, owner /stock import, order report and restock watch, migration 0081, Suite 59, CDP verifier`
3. `7cef911` — `fix(security-hardening): resolve all cold-review P0/P1/P2/LOW findings across Mini App auth, /stock AUTO_VAULT guard, restock APPROVED query, rpr warranty, atomic rate-limit and EN SSR`
4. `c1a6a8b` — `fix(cold-review-r2): exclude /en/ban-hang, /en/seller-center and static extensions from dynamic shell, align admin hosts, clear owner sessions on DELETE, harden popstate and fallback altText`
5. `9fe891b` — `fix(i18n-guard): scope notranslate guard strictly to /en/* SSR and EN runtime to preserve Suite 48 I1.1 zero-global-notranslate invariant`
6. **`8fd7b5d`** *(SHA phat hanh san xuat)* — `test(suite59): normalize CRLF in readRepo helper for Windows clean-worktree portability`

---

## 6. Lenh Khoi Phuc An Toan (`Rollback`)

- **Hoan tac ma nguon khong pha huy lich su (`git revert`)**:
  ```bash
  git revert --no-commit 5514ea3^..a2319da
  git commit -m "revert(post-210a396-wave2): rollback 5514ea3..a2319da to pre-release state ebfc818"
  ```
- **Trien khai lai ban da hoan tac (khong can xoa bang Migration `0081` — cac cot/bang moi hoan toan additive & tuong thich nguoc voi code cu)**:
  ```bash
  node scripts/run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out .verified-dist-manifest.json
  node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json --log-file docs/deploy_all_rollback.log
  ```

---

## 7. Phu Luc Dot Hoan Thien Sau Hau Kiem `8fd7b5d` → `a2319da` (`0adf7b4` → `a2319da`)

- **4 hang muc hoan thien da trien khai & xac minh live**:
  1. **Rate Limit IP nguyen tu cho `POST /api/telegram/miniapp-auth`** (`functions/api/telegram/miniapp-auth.ts`, `functions/api/auth/login.ts`): Bo sung chot `30` luot / `60` giay theo IP (`CF-Connecting-IP`) dung 1 cau SQL `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` tren `ip_rate_limits` (`action_type='TG_MINIAPP_AUTH'`) luu moc **mili-giay** khop `login.ts`/`reset-password.ts`, chay truoc truy van `sellers`/`seller_telegram_bots`/giai ma AES, tra `429 RATE_LIMITED` + `Retry-After` (`Access-Control-Expose-Headers: Retry-After`), fail-closed `503 RATE_LIMIT_UNAVAILABLE` khi D1 loi; dong thoi khoanh vung cau don `login.ts:133` chi xoa `WHERE action_type = 'LOGIN'` de khong xoa nham action khac (va phat hien **P1-1 Cold Review**).
  2. **Lam ro nhan phan trang `/news` & `/en/news`** (`NewsView.tsx`, `vi.json`, `en.json` — `5,184 / 5,184` khoa): Khi co Hero Banner (`1` bai moi nhat), hien thi `"Hien thi 1 - 6 tren 252 bai tiep theo (tong 253 bai gom bai noi bat)"` / `"Showing 1 - 6 of 252 more articles (253 total with featured)"`.
  3. **Hien thi luon SePay tren chip Vi dau trang Dashboard** (`DashboardModule.tsx:299`): Doi dieu kien sang `sepayVnd !== null` de chip `[data-testid="dashboard-deposits-alltime-chip"]` luon hien thi ro `"Nap vi (luy ke): 80.000 Core · SePay: 0 ₫"` ke ca khi SePay bang `0 ₫` (van hien mau vang `· SePay: — (loi doi soat)` khi loi SQL that).
  4. **Chuan hoa ten bien moi truong `TEST_*` cho script E2E `@BotFather`** (khop 100% `scripts/tests/e2e_live_seller_telegram_bot.mjs:23-30`).
- **Bang chung xac minh `a2319da`**:
  - Cold Review 2 vong (`PASS: 0 P0 / 0 P1 / 0 P2 / 0 LOW`): [`docs/cold_review_a2319da.md`](cold_review_a2319da.md)
  - 8-Gate Clean-Worktree (`8/8` PASS, `59/59` suite, `292` pass markers, `tscPass2=1,581/1,581`, **`leanMatchesDeployExact=true`**, `AdminApp-1CTfyHmG.js=251,582 B`, `_worker.js=7,767,905 B`, `dist=2,581 files / 75,149,698 B`): [`docs/release_metrics_a2319da.json`](release_metrics_a2319da.json)
  - Dual-Pages Deploy (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, D1 `81/81`, Shop `9a84026a`, Admin `54b73038`) & Live Verify (`X-Build-Id=a2319da`, `shop_d1_ms: 8–10 ms`, `admin_d1_ms: 7–9 ms`): [`docs/deploy_all_a2319da.log`](deploy_all_a2319da.log), [`docs/verify_pages_release_a2319da.log`](verify_pages_release_a2319da.log)
  - Live CDP (`CDP_VERIFY_POST_210A396_PASS=1`) & Live Browser QA (`BROWSER_QA_EXIT=0`, `0` console errors, `0px` overflow, xac nhan song `"Showing 1 - 6 of 252 more articles (253 total with featured)"`, ban VI tuong ung, va chip `"Nap vi (luy ke): 80.000 Core · SePay: 0 ₫"`): [`docs/cdp_verify_a2319da.log`](cdp_verify_a2319da.log), [`docs/browser_qa_a2319da.log`](browser_qa_a2319da.log), [`live_a2319da_dashboard_sepay_chip.webp`](visual_evidence/post_210a396_wave2_08_12/live_a2319da_dashboard_sepay_chip.webp) (`41.47 KiB`).
