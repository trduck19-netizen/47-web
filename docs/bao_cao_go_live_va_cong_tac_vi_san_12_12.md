# Bao Cao Trien Khai Go-Live Readiness P0/P1 & Cong Tac Tat/Bat Vi San Fail-Closed (`platform_wallet_enabled = false`) Tren SHA `76b0e21`

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat**: `2026-12-12` (`UTC: 2026-12-12T10:44:44Z`)
- **Commit code san xuat**: `76b0e21` (`76b0e21f0589c507bb1818b8ded6e904a61811ef`) — hop nhat tu chuoi `e6a5fa7` (`P0-1/P0-2/P0-3`, sitemap dong, `-710 KB` `_worker.js`), `abbcea2` (`UI an Vi San 3 cong & 6-locale parity`), `b404318` (`Kill-switch Vi San & khoa 8 mang khop noi`), `bbef413` (`tich hop _worker/sync-lite, Suite #77 & ratchet TSC 1550→1543`) va `76b0e21` (`auth-first truoc kill-switch tren pay-debt.ts & seller-link.ts`).
- **Moi truong phat hanh**:
  - Client Storefront: `https://universal-mall-shop.pages.dev` (Preview: `https://dc52f8fa.universal-mall-shop.pages.dev`, `X-Build-Id=76b0e21`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Preview: `https://0a56fbd9.admin-universal-mall.pages.dev`, `X-Build-Id=76b0e21`)
  - CSDL Cloudflare D1: `47webdanganh` (`90/90` migrations, Migration moi `0090_platform_wallet_kill_switch_golive`)

---

## 1. Nguyen Nhan Goc Re & Pham Vi Bao Toan Du Lieu

1. **Tach roi hoan toan rui ro thanh khoan Vi San (`CORE`) khoi Go-Live**: Truoc dot nay, cac luong thanh toan Vi San (`orders/create`, `orders/create-qr`, `seller-orders`, `pay-core`, Affiliate, hoan tien `REFUND_CORE`, `pay-debt`, Sponsored `/purchase` & `/bids`, Deal Hunter `core_cashback`, Missions `WALLET_BALANCE`, Bot Telegram `b:core:`/`c:core:`, va webhook nap SePay ca nhan) deu mac dinh mo va nam rai rac, dong thoi thieu cong tac fail-closed tu D1 (`wcg_marketplace_config_v1`) de dua toan san ve che do **Direct-Only (`DIRECT_SEPAY` `0%` phi & `DIRECT_MOMO`)**.
2. **4 lo hong Go-Live P0/P1 can dong dong thoi**:
   - **P0-1 (`POST /api/seller` & `/sitemap.xml`)**: Shop tu khoi tao `DORMANT` khi hoan tat ho so sach (`SAFE risk=0`) can chuyen ngay sang `TRIAL`; `/sitemap.xml` can tu dong phat sinh URL `/gian-hang/*`, `/store?pkg=*`, `/san-gia` va day du `6` ngon ngu (`vi, en, zh, lo, th, ru`).
   - **P0-2 (`functions/api/auth/login.ts`)**: Ke tan cong gui `isAdminLogin=false` tren tai khoan `ADMIN`/`SUPER_ADMIN` khi `ADMIN_TURNSTILE_ENABLED=true, GUEST_TURNSTILE_ENABLED=false` co the ne Turnstile; dong thoi thieu khoa Dual-Axis Rate Limit (`ip` + `acct:`) fail-closed `503` va con phu thuoc header ngoai `cf-connecting-ip`.
   - **P0-3 (`functions/services/email_service.ts`)**: `reset-password.ts` & `verify-email.ts` can dung chung 1 dich vu email cau hinh qua D1 `wcg_email_provider_config_v1` + Env priority (loai bo hoan toan dau vet MailChannels va ten mien cu `@webcodegame.vn` / `@codegame.shop`).
   - **Seam & Security Ordering (`functions/_worker.ts`, `sync-lite.ts`, `pay-debt.ts`, `seller-link.ts`)**: Trong qua trinh hau kiem `bbef413`, probe bao mat `P7_SELLER_PAY_DEBT_AUTH` phat hien `POST /api/seller/sepay/pay-debt` kiem `assertPlatformWalletEnabled` *truoc* `verifyStoreApiAccess`, khien nguoi dung chua dang nhap nhan `503 PLATFORM_WALLET_DISABLED` thay vi `401`. Da dao thu tu kiem auth len dau o ca `pay-debt.ts` va `seller-link.ts` (`76b0e21`).
   - **Lean `_worker.js`**: Di chuyen bang nhan tinh sang `src/config/homepageSectionsLabels.ts` giam `_worker.js` tu `8.30 MiB` (`cedaf50`) xuong `7.66 MiB` (`8,034,417 B`).
3. **Pham vi bao toan tuyet doi (Khong cham / Khong xoa du lieu live)**:
   - Tuyet doi khong sua `apps/scamer/**`, `functions/services/cart_service.ts`, `key_system_master`, cac bang Scamer, du an cu va file `GEMINI.md` dang chinh sua san trong workspace.
   - Du lieu live D1 `47webdanganh` giu nguyen `100%`: `4` gian hang `ACTIVE` (bao gom `Pine Game Store` `sel_1796908804351_w5l85` giu `expires_at = NULL`, `is_auto_provisioned = 0`), san pham `"Test"` (`sprod_1796904711186_hy6mi` `APPROVED`), va `0` thay doi DDL tren [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql).

---

## 2. Danh Sach Tep Da Sua & Kien Truc Ap Dung (`153` tep tren `cedaf50..76b0e21`, `+7,532 / -1,713` dong)

- **Lop Cong Tac Vi San & Backend (`b404318`, `e6a5fa7`, `bbef413`, `76b0e21`)**:
  - [`functions/migrations/0090_platform_wallet_kill_switch_golive.sql`](functions/migrations/0090_platform_wallet_kill_switch_golive.sql) & [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs): Cap nhat idempotent `$.platform_wallet_enabled = false` trong `wcg_marketplace_config_v1` ma bao toan toan bo cau hinh Migration `0089`.
  - [`functions/services/platform_wallet_gate.ts`](functions/services/platform_wallet_gate.ts): Reader fail-closed `readPlatformWalletEnabledStrict(db)` (tra `false` voi `UNINITIALIZED` / `CORRUPT_DATA` / `READ_ERROR`) + `assertPlatformWalletEnabled()`.
  - Cac tuyen khoa `8` mang khop noi Vi San: [`functions/_worker.ts`](functions/_worker.ts), [`functions/api/sync-lite.ts`](functions/api/sync-lite.ts), [`functions/api/brand.ts`](functions/api/brand.ts), [`functions/api/seller/portal-config.ts`](functions/api/seller/portal-config.ts), [`functions/api/admin/seller-config.ts`](functions/api/admin/seller-config.ts) (`SUPER_ADMIN` toggle + tang `CatalogEpoch`), [`functions/api/orders/create.ts`](functions/api/orders/create.ts), [`functions/api/orders/create-qr.ts`](functions/api/orders/create-qr.ts), [`functions/api/seller-orders/index.ts`](functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](functions/api/seller-orders/multi/[id]/pay-core.ts), [`functions/api/seller-orders/multi/[id]/gateway-init.ts`](functions/api/seller-orders/multi/[id]/gateway-init.ts), [`functions/api/seller/sepay/pay-debt.ts`](functions/api/seller/sepay/pay-debt.ts), [`functions/api/telegram/seller-link.ts`](functions/api/telegram/seller-link.ts), [`functions/api/seller/affiliate/*`](functions/api/seller/affiliate/listings/index.ts), [`functions/api/sponsored/_router.ts`](functions/api/sponsored/_router.ts), [`functions/api/deal-hunter/config.ts`](functions/api/deal-hunter/config.ts), [`functions/api/missions/*`](functions/api/missions/index.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/pay_core_reaper_service.ts`](functions/services/pay_core_reaper_service.ts).
  - P0-1/P0-2/P0-3: [`functions/api/auth/login.ts`](functions/api/auth/login.ts), [`functions/services/email_service.ts`](functions/services/email_service.ts), [`functions/api/auth/reset-password.ts`](functions/api/auth/reset-password.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/seller/index.ts`](functions/api/seller/index.ts), [`functions/api/sitemap.ts`](functions/api/sitemap.ts), [`src/config/homepageSectionsLabels.ts`](src/config/homepageSectionsLabels.ts).
- **Lop Giao Dien 3 Cong & Song Ngu 6 Thu Tieng (`abbcea2`, `bbef413`)**:
  - [`src/context/BrandContext.tsx`](src/context/BrandContext.tsx), [`src/utils/brandRuntime.ts`](src/utils/brandRuntime.ts), thanh dieu huong & modal checkout tren Storefront, Seller Center, Admin Portal + `6` tu dien [`src/locales/*.json`](src/locales/vi.json) (`6,050` khoa doi xung `6/6`).
- **Bo Kiem Thu Hoi Quy & Suite `#77` (`bbef413`)**:
  - [`scripts/tests/test_platform_wallet_kill_switch_and_golive.ts`](scripts/tests/test_platform_wallet_kill_switch_and_golive.ts) (Suite `#77` `T1..T10` tren `schema/d1_prod_schema.sql` that), [`package.json`](package.json), [`scripts/tests/test_multi_industry_seller_10_images.ts`](scripts/tests/test_multi_industry_seller_10_images.ts), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](scripts/tests/test_post_84465ed_handoff_fixes.ts), [`scripts/tests/test_post_55979bb_full_closure.ts`](scripts/tests/test_post_55979bb_full_closure.ts), [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json) (`1,550 → 1,543`).

---

## 3. Cac Kiem Thu Da Chay (`10/10` Cong Clean-Worktree + `77/77` Bo Test + D1 `90/90` + Live Probes + Chrome CDP)

| Hang Muc Kiem Chung | Nguon Bang Chung Trong Repo | Pham Vi & Lenh Chay Thuc Te |
| :--- | :--- | :--- |
| 10-Gate Clean-Worktree (`76b0e21`) | [`docs/release_verification_summary.json`](docs/release_verification_summary.json), [`docs/release_metrics_76b0e21.json`](docs/release_metrics_76b0e21.json) | `node scripts/run-release-verification.mjs --clean-worktree --ratchet --export-dist=dist --manifest-out=.verified-dist-manifest.json` (`DIRTY_FILES=0`) |
| TypeScript Diff-Zero & Ratchet | [`docs/tsc_ratchet_76b0e21.log`](docs/tsc_ratchet_76b0e21.log), [`docs/tsc_check_success.log`](docs/tsc_check_success.log), [`docs/tsc_full_check.log`](docs/tsc_full_check.log) | `node scripts/update-tsc-baseline.mjs --verify-only --write-log --base-sha=cedaf50 --log-file=docs/tsc_ratchet_76b0e21.log` |
| Bo Hoi Quy Day Du (`77/77` + `#77`) | [`docs/test_suite_full.log`](docs/test_suite_full.log), [`docs/cart_risk_browser.log`](docs/cart_risk_browser.log) | `npm test` (`77` script) & `test:cart-risk-browser` trong clean worktree (`431 ✅ + 22 ✓ = 453` pass markers) |
| Kiem Tra Bi Mat, i18n, Parity, Lean & Log | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log), [`docs/i18n_check.log`](docs/i18n_check.log), [`docs/locale_parity_check.log`](docs/locale_parity_check.log), [`docs/lean_check.log`](docs/lean_check.log), [`docs/log_hygiene_76b0e21.log`](docs/log_hygiene_76b0e21.log) | `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, `check-docs-logs-utf8.mjs --check-hygiene --sha 76b0e21` |
| D1 Migration `0090` & Build-Once Deploy | [`docs/d1_migrate_0090_76b0e21.log`](docs/d1_migrate_0090_76b0e21.log), [`docs/deploy_all_76b0e21.log`](docs/deploy_all_76b0e21.log) | `verify-and-apply-d1-migrations.mjs --remote` & `deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json` tu detached worktree `76b0e21` |
| Xac Minh Live Release, Policy & Bao Mat | [`docs/verify_pages_release_76b0e21.log`](docs/verify_pages_release_76b0e21.log), [`docs/verify_policy_links_76b0e21.log`](docs/verify_policy_links_76b0e21.log), [`docs/live_security_probes_76b0e21.log`](docs/live_security_probes_76b0e21.log), [`docs/golive_wallet_probes_76b0e21.log`](docs/golive_wallet_probes_76b0e21.log) | `verify-pages-release.mjs 76b0e21`, `verify-policy-links.mjs --expected-sha=76b0e21`, `run-live-security-probes.mjs 76b0e21`, probe doc chi doc Vi San & D1 (`G1..G9`) |
| Trinh Duyet Headless Chrome CDP (Du phong `GEMINI.md §1`) | [`docs/browser_qa_golive_76b0e21.log`](docs/browser_qa_golive_76b0e21.log), [`docs/visual_evidence/go_live_wallet_switch_12_12/`](docs/visual_evidence/go_live_wallet_switch_12_12/) | Headless Chrome CDP (`chrome-devtools` MCP khong gan trong phien worker) kiem `/`, `/en/` (`1366×768` + `F5` & `390×844`) va `/seller`, `/en/seller` (`1366×768`) + `6` anh WebP `<= 350 KB` |

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu [`docs/release_metrics_76b0e21.json`](docs/release_metrics_76b0e21.json) & Log Live)

- **10-Gate Clean-Worktree (`10/10` PASS, `0` skipped, `DIRTY_FILES=0`)**:
  - `tscPass1 = 0`, **`tscPass2 = 1,543 <= 1,543`** (`delta = -58` so voi moc `1,601`, `delta = -7` so voi `cedaf50` `1,550`, `perFileDiffZeroPassed = true`, `checkedChangedTsFiles = 114` tren dai `cedaf50..76b0e21`, `canRatchetDown = false`).
  - `check:rule10 = 0` (`TOTAL_VIOLATIONS=0`), `check:i18n = 0`, `check:locale-parity = 0` (`6,050/6,050 × 6` ngon ngu: `vi, en, zh, lo, th, ru`), `check:report-integrity = 0`.
  - **`leanMatchesDeployExact = true`** (SHA-256 `2,597/2,597` tep khop tuyet doi `43489e032f7d86ec22714b5e7212c4ea2c364ea3d00b3e55a2013e38f4c46239`):
    - `_worker.js = 8,034,417 B / 7.66 MiB` (`<= 10 MiB`, giam tu `8.30 MiB` tren `cedaf50`)
    - `AdminApp-BFFpDWdb.js = 263,195 B / 257.03 KiB` (`< 600 KiB`, du `342.97 KiB`)
    - `index-BWM7TUFN.js = 171,976 B / 167.95 KiB`
    - `th-CnJJ_WKc.js = 609,072 B / 594.80 KiB` (`< 650 KB`), `lo-3Ubo8XaP.js = 583,146 B / 569.48 KiB`, `ru-BAgZV1st.js = 503,341 B / 491.54 KiB`, `locale-vi-LF8BSzW9.js = 347,511 B / 339.37 KiB`, `locale-en-D_ETAm59.js = 291,185 B / 284.36 KiB`, `zh-D-Z2Lx16.js = 287,552 B / 280.81 KiB`
    - `dist = 2,597` files / `78,010,683 B` / `74.40 MiB`.
  - **`npm test` `77/77` bo PASS (`431 ✅ + 22 ✓ = 453` pass markers, `0` failed; Suite `#77` `10/10`)**, `cartRiskBrowser = PASS`, `utf8LogGuard` PASS (`checked=236, failed=0` verify; `checked=244, failed=0` tai [`docs/log_hygiene_76b0e21.log`](docs/log_hygiene_76b0e21.log)).
- **D1 `90/90` & Dual-Pages Deploy (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`)**:
  - `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=90`, `has_0090=true`, `has_0090_state=true`).
  - `universal-mall-shop`: `https://dc52f8fa.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED=0` trung khop manifest); `admin-universal-mall`: `https://0a56fbd9.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED=0`).
- **Live Verification & Headless Chrome CDP**:
  - [`docs/verify_pages_release_76b0e21.log`](docs/verify_pages_release_76b0e21.log): `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=76b0e21`, `shop_d1_ms: 0–7 ms`, `admin_d1_ms: 0–7 ms`, queue worker `200`.
  - [`docs/verify_policy_links_76b0e21.log`](docs/verify_policy_links_76b0e21.log): `36/36 routes HTTP 200 OK`, `/sitemap.xml 14/14`, Anti-Fake MOIT `0`.
  - Live HTTP Security Probes ([`docs/live_security_probes_76b0e21.log`](docs/live_security_probes_76b0e21.log)): **`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`** (bao gom `P7_SELLER_PAY_DEBT_AUTH` tra `401`).
  - Go-Live Wallet & D1 Live Read-Only Probes ([`docs/golive_wallet_probes_76b0e21.log`](docs/golive_wallet_probes_76b0e21.log)): **`PROBES_PASSED=9/9`, `GOLIVE_PROBES_EXIT=0`**:
    - `/api/brand`: `features.platform_wallet_enabled = false`, `X-Build-Id=76b0e21`.
    - `/api/seller/portal-config`: `portal_config.platform_wallet_enabled = false`, `highlights.direct_sepay_fee_pct = 0`.
    - `/api/sync-lite`: `features.platform_wallet_enabled = false`.
    - `/api/deal-hunter/config`: `core_cashback = false`, `4` co che con lai (`internal_shop_match`, `cross_platform_compare`, `hidden_vouchers`, `video_live_deals`) deu `true`.
    - `/api/missions`: `0` nhiem vu `WALLET_BALANCE`; `/sitemap.xml`: HTTP `200` (`locCount=95`, co `/gian-hang/`, `/store?pkg=`, `/san-gia` & `6` locale); SSR `/` & `/en/`: co `window.__WCG_FEATURES__={"platformWalletEnabled":false}`.
    - Endpoint bi khoa/auth-first: `/api/orders/create=503`, `/api/orders/create-qr=503`, `/api/seller-orders=503`, `/api/seller/sepay/pay-debt=401`, `/api/telegram/seller-link=401`, `/api/sponsored/purchase=401`, `/api/sponsored/bids=401`.
    - D1 Live `47webdanganh`: `active_sellers = 4`, `Pine Game Store` (`sel_1796908804351_w5l85`) `ACTIVE` (`expires_at = NULL`, `is_auto_provisioned = 0`), san pham `"Test"` (`sprod_1796904711186_hy6mi`) `APPROVED`, `platform_wallet_enabled = false`, `migrations_total = 90`.
  - Headless Chrome CDP Fallback (`GEMINI.md §1`, `docs/browser_qa_golive_76b0e21.log`): **`6/6 PASS` (`CDP1..CDP6`)** tren `/`, `/en/` (`1366×768` + `F5` & Mobile `390×844`) va `/seller`, `/en/seller` (`1366×768`) voi `walletBtns = 0`, `platformWalletEnabled = false`, `overflowPx = 0`, `broken = 0`, `consoleErrors = 0`, `badResponses = 0`; `6` anh WebP luu tai [`docs/visual_evidence/go_live_wallet_switch_12_12/`](docs/visual_evidence/go_live_wallet_switch_12_12/) (`66.16 KiB`, `61.37 KiB`, `35.28 KiB`, `32.44 KiB`, `44.66 KiB`, `41.11 KiB`, moi anh `<= 350 KB`).

---

## 5. Checklist Go-Live Ngoai Ma Nguon (Danh Cho Chu So Huu)

Cac hang muc cau hinh Cloudflare Secrets / Dashboard ben ngoai repository khong thuoc pham vi AI tu dat:
1. **`RESEND_API_KEY` & `EMAIL_FROM`**: Thiet lap trong Cloudflare Pages Secrets cho ca `universal-mall-shop` va `admin-universal-mall` (hoac cau hinh trong Admin → `wcg_email_provider_config_v1`) de kich hoat gui email OTP dat lai mat khau / xac minh email that qua `email_service.ts`.
2. **`TURNSTILE_SECRET_KEY` & `VITE_TURNSTILE_SITE_KEY`**: Xac nhan cap khoa Cloudflare Turnstile production khop domain thuc te truoc khi bat `ADMIN_TURNSTILE_ENABLED=true` / `GUEST_TURNSTILE_ENABLED=true`.
3. **`VITE_GOOGLE_CLIENT_ID`**: Xac nhan Google OAuth Client ID & Authorized Origins da khai bao du `https://universal-mall-shop.pages.dev` va `https://admin-universal-mall.pages.dev`.
4. **Quy trinh Bat/Tat lai Vi San khi san sang van hanh**: Dang nhap tai khoan **`SUPER_ADMIN`** tai `admin-universal-mall.pages.dev` → cau hinh Vi San (hoac API `PUT /api/admin/seller-config` truong `platform_wallet_enabled: true`). Thay doi co hieu luc tuc thoi, tu dong lam moi `CatalogEpoch` va `GET /api/brand` ma **khong can deploy lai code**.

---

## 6. Commit ID & Lenh Khoi Phuc (`Rollback`)

- **Chuoi Commit Code Trong Dot (`5` commit)**:
  - `e6a5fa7`: `feat(golive): harden login Turnstile, unify email_service, DORMANT->TRIAL, worker -710KB, sitemap & CI`
  - `abbcea2`: `feat(ui): hide Platform Wallet when OFF across 3 portals, fix checkout/COD & 6-locale parity`
  - `b404318`: `feat(wallet-gate): add Fail-Closed platform wallet kill-switch and lock 8 Core couplings`
  - `bbef413`: `feat(golive-wallet): integrate seams, Suite #77 T1-T10 & ratchet TSC 1550->1543`
  - **`76b0e21` (Build/Deploy Target — `76b0e21f0589c507bb1818b8ded6e904a61811ef`)**: `fix(wallet-gate): require auth before wallet kill-switch on pay-debt and seller-link`
- **Commit Docs & Bang Chung**: Duoc tao sau bao cao bang thong diep `[skip ci]` (xem `git log -n 1 --oneline docs/bao_cao_go_live_va_cong_tac_vi_san_12_12.md`).
- **Lenh Rollback an toan**:
  ```powershell
  # Hoan nguyen sach toan bo chuoi commit code Go-Live ve truoc dot (cedaf50) ma khong dung git reset --hard:
  git revert --no-commit 76b0e21 bbef413 b404318 abbcea2 e6a5fa7
  git commit -m "revert(golive): rollback platform wallet kill-switch and go-live readiness"
  ```
- **Rollback cau hinh Vi San qua Admin (`SUPER_ADMIN`)**: Bat/tat truc tiep `platform_wallet_enabled` trong cau hinh san tren Admin Portal (khong can rollback migration DDL vi `0090` chi cap nhat co JSON idempotent tai `wcg_marketplace_config_v1`).
