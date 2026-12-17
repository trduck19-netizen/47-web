# Bao Cao Tong Hop Trien Khai 3 Wave `$0` (Chang 9, Chang 10A, Chang 10B) — `47-web` (16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi kiem chung**: Kiem chung cuc bo day du tren ma nguon & C-engine `node:sqlite` doi chieu `schema/d1_prod_schema.sql` (3 vong kiem thu doc lap cho moi Wave, tong cong `117/117` bo kiem thu tu dong, 7 cong guardrail, TypeScript Auto-Ratchet va `npm run build -- --require-clean`). Bao cao nay **khong** ghi nhan kiem chung HTTP live tren Cloudflare vi moi truong VM hien tai chi thao tac Git/build/test cuc bo; buoc ap Migration `0111` va deploy 2 site Pages se chay tu dong tren GitHub Actions sau khi cau hinh du 4 GitHub Secrets/Variables ben duoi.
>
> **Tuan thu Rule 15 (`$0` tuyet doi)**: Khong kich hoat goi tra phi Cloudflare (`Workers Paid`, `R2`, `Vectorize`, `Workers AI`, `Queues`); tep `wrangler.toml` giu nguyen trang, khong them goi `npm` moi, khong lo khoa bi mat (`check:rule10 = 0`).

---

## 1. Bang So Sanh Truoc → Sau Toan Bo Tran & Chi So He Thong

| Chi so / Nguong bao ve | Truoc (HEAD `95e7fe9c`) | Sau 3 Wave (HEAD `main`) | Tran muc tieu | Trang thai |
| :--- | ---: | ---: | ---: | :---: |
| `src/locales/th-*.js` (bundle goc) | `648.49 KiB` | **`554.61 KiB`** (`-93.88 KiB`) | `< 650.00 KiB` | DAT |
| `src/locales/lo-*.js` (bundle goc) | `621.27 KiB` | **`533.01 KiB`** (`-88.26 KiB`) | `< 650.00 KiB` | DAT |
| `src/App.tsx` (so dong) | `1,495` dong | **`1,305` dong** (`-190`) | `<= 1,500` dong | DAT |
| `functions/_worker.ts` (so dong) | `3,550` dong | **`3,120` dong** (`-430`) | `<= 3,600` dong | DAT |
| `functions/services/d1_service.ts` | `10,881` dong | **`6,365` dong** (`-4,516`) | `<= 6,500` dong | DAT |
| `functions/api/sync.ts` | `6,391` dong | **`3,377` dong** (`-3,014`) | `<= 3,800` dong | DAT |
| `src/admin/modules/CrawlerModule.tsx` | `5,870` dong | **`3,718` dong** (`-2,152`) | `<= 3,800` dong | DAT |
| No TypeScript (`scripts/tsc-baseline.json`) | `1,222` loi | **`814` loi** (`-408` loi) | `< 820` loi & `0` loi tep moi | DAT |
| `AdminApp` chunk | `237.28 KiB` | **`237.43 KiB`** (du `362.57 KiB`) | `< 600.00 KiB` | DAT |
| `dist/_worker.js` | `7.25 MiB` | **`7.31 MiB`** | `<= 8.20 MiB` (tran cung `10 MiB`) | DAT |
| Thu muc `dist/` | `78.47 MB` | **`77.97 MB`** | `<= 85.00 MB` | DAT |
| `CHANGELOG.md` / `KNOWN_ISSUES.md` | `20/20` & `20/20` | **`18/20` & `18/20`** (`140` dong) | `<= 20` muc & `<= 350` dong | DAT |
| `AGENTS.md + GEMINI.md` | `12,869 B` | **`<= 13,200 B`** | `<= 22,000 B` | DAT |
| Tong Migration D1 (`schema/d1_prod_schema.sql`) | `110` (`0069..0110`) | **`111`** (`0069..0111`) | Bo 3 dong bo D1 | DAT |
| Tong Automated Test Suites | `114` suites | **`117` suites** (`+3`: `#115`, `#116`, `#117`) | `100%` PASS | DAT |
| Quyen Tier-0 & Tab Seller bat bien | `28` & `17` | **`28` & `17`** | Khong lech hop dong | DAT |

---

## 2. Tom Tat Chi Tiet Tung Wave

### Wave 1 — Chang 9 CI/CD Auto-Rollback, Giai Toa 5 Tran, TS `1,222 → 869` & Suite `#115` (`8bc20916`)
- **CI/CD & Auto-Rollback**: Cung hoa `scripts/verify-pages-release.mjs` (`ipv4first`, so khop `7/8/40`-char `X-Build-Id`, retry CDN propagation, phep thu `401 auth_me_unauth`) va `.github/workflows/ci-deploy-pages.yml` (6 cong kiem soat chat luong, truyen `VITE_*`, chup `prev_deployments`, tu dong rollback 2 site Pages khi hau kiem that bai kem canh bao D1/Workers).
- **Giai toa 5 tran**: Rut gon `functions/_worker.ts`, `src/App.tsx`, chuyen `11` namespace thuan Admin/Seller sang `src/locales/packs/{seller,admin-ops}-*.json` du 6 ngon ngu (giu `5,760 >= 5,618` khoa goc), xoay lich su `CHANGELOG.md`/`KNOWN_ISSUES.md` sang `docs/archive/`.
- **Fail-Closed & TS Ratchet**: Them `hasSqliteTableStrict()` trong `voucher_helper.ts`, siet no TS `1,222 → 869`, bo sung **Suite `#115`**.
- **Kiem thu 3 vong**: `test:ch9-cicd-hardening` (`7/7` × 3), `npm run test:quiet` (`115/115` PASS), build clean-worktree `--require-clean` PASS.

### Wave 2 — Chang 10A Tach 3 Sieu Tep, Fail-Closed Tai Chinh, Universal QR Pha 2, TS `869 → 814` & Suite `#116` (`a0c08a6d`)
- **Strangler-Facade 3 sieu tep**: Tach `d1_service.ts` (`10,881 → 6,365`), `functions/api/sync.ts` (`6,391 → 3,377`), `src/admin/modules/CrawlerModule.tsx` (`5,870 → 3,718`, giu du 4 bang `table-fixed w-full` va `useModalEscape` cho moi overlay).
- **Va Fail-Closed tai chinh**: `webhooks/sepay.ts` tra `503 SEPAY_CONFIG_READ_FAILED` khi D1 gap loi IO; `casLockNextInStockCode` & `ensurePeerMarketSchemaReady` truyen tiep loi D1 thay vi nuot bang `.catch(() => null)`.
- **Universal QR Pha 2 (`0` migration, `0` npm deps)**: Bo sung `LAK` (22 tien te FX), `LA: 'uqr_laoqr_lak'`, `LOCAL_LAOQR` (Tag 38 LAPNet AID `A0000005241010`, `53=418`, `58=LA`, CRC16), va 3 cong Engine 2 co xac thuc chu ky webhook: `AIRWALLEX` (`x-signature` + cua so `±300s`), `ABA_PAYWAY` (HMAC-SHA512 Base64), `SETU_UPI` (`x-setu-signature`).
- **Siet TS & Suite `#116`**: Ha `tsc-baseline.json` xuong **`814`** (`-55` loi, `0` loi tep moi), bo sung **Suite `#116`**.
- **Kiem thu 3 vong**: `test:ch10a-refactor-qr-p2` (`7/7` × 3), `npm run test:quiet` (`116/116` PASS), build clean-worktree `--require-clean` PASS.

### Wave 3 — Chang 10B Auto-Shop Anti-Spam, Bot Telegram API Sourcing → `/api/mcp/seller`, Migration `0111` & Suite `#117`
- **Migration `0111` Bo 3 Dong Bo D1**: Tao `functions/migrations/0111_ch10b_autoshop_and_sourcing_bot_v1.sql` (`seller_sourcing_configs`, `seller_sourcing_candidates`, `auto_shop_onboarding_logs`, 5 index tach rieng, 2 seed `system_settings`), dong bo `schema/d1_prod_schema.sql` va `scripts/verify-and-apply-d1-migrations.mjs`.
- **Auto-Shop Anti-Spam Guard**: `functions/services/auto_shop_guard_service.ts` + `functions/api/seller/index.ts` chan slug bao luu/gia mao (`400 RESERVED_SHOP_SLUG`), tai khoan tam ngung/khoa (`403 ACCOUNT_BLOCKED_FROM_SHOP`), gioi han 24h IP (`<= 3`) & thiet bi (`<= 2`) (`429 SHOP_ONBOARDING_RATE_LIMIT`), day tin hieu rui ro mem sang `QUEUED_REVIEW` va ghi `auto_shop_onboarding_logs`.
- **Bot Telegram API Sourcing → `/api/mcp/seller` (2 che do tuy chinh)**:
  - Trich xuat `executeSellerMcpToolDirect()` tu `functions/routes/mcp_seller_routes.ts` lam cau noi SSOT (`seller_upsert_product` + `seller_sync_vault_codes`).
  - `functions/services/seller_sourcing_bot_service.ts`: Chan SSRF (`http://`, IP noi bo/loopback/metadata, `redirect: 'manual'`), ma hoa AES-256-GCM khoa API nguon, tinh gia chong ban lo, ho tro song song `APPROVAL_REQUIRED` (mac dinh gui Inline Keyboard `src_ok:`/`src_no:` cho chu shop) va `AUTO_PUBLISH` (tu dong dang trong `daily_publish_limit`, phan vuot tran tu ha ve hang cho duyet), khoa CAS chong duyet trung.
  - `functions/services/seller_telegram_bot_service.ts`: Lenh chu shop `/source_scan`, `/source_mode [approval|auto]` va callback `src_ok:<id>`/`src_no:<id>` (tu choi nguoi ngoai voi `sourcing_owner_only_denied`).
  - `functions/routes/sourcing_bot_routes.ts` (`+0` dong `_worker.ts`): 5 endpoint Seller/Admin kiem tra `MEMBER_SESSION`, chan `wcg_sk_*` (`403 INTERACTIVE_SESSION_REQUIRED`), quan tri cong tac toan san & `admin_locked` tung gian hang.
- **Quyen Rule 8 & Giao dien 6 ngon ngu**: Dang ky `SELLER_SOURCING_BOT_MANAGE` o Tier-1 (`apiScopeTiers.ts`, `ApiKeysModule.tsx`, `mission_service.ts`, 6 goi `admin-growth-*.json`); bo sung sub-tab `'sourcing'` (`SellerSourcingBotPanel.tsx`, `AdminSourcingBotsPanel.tsx`) chuan Rule 9 (`table-fixed w-full`, Light/Dark tuong minh) & 18 tep goi ngon ngu (`+0 B` trong `src/locales/*.json`).
- **Kiem thu 3 vong**:
  - Vong 1: `npm run test:ch10b-autoshop-sourcing` (`6/6` × 3 lan), 6 bo hoi quy lien quan (`#67`, `#57`, `seller-portal`, `#60`, `ch2-mcp`, `#40`), 5 cong guardrail, `tsc:ratchet --verify-only` (`814 <= 814`, `perFileDiffZeroPassed = true`), `npm run build` PASS.
  - Vong 2: `npm run test:quiet` → **`117/117` PASS (`failed = 0`, `elapsedMs = 335518`)**.
  - Vong 3 (hau commit clean-worktree): `npm run build -- --require-clean`, `test:ch10b-autoshop-sourcing`, `check:guardrails`, `check:rule10`, `tsc:ratchet --verify-only` PASS.

---

## 3. Huong Dan Cau Hinh 4 GitHub Secrets/Variables De Kich Hoat Auto-Deploy & Auto-Rollback

Vao **GitHub Repository → Settings → Secrets and variables → Actions** va cau hinh bo sung 4 muc sau (ben canh `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` da co):

1. **Repository Secret `CLOUDFLARE_D1_API_TOKEN`**: Cloudflare API Token co quyen `D1:Edit` de workflow tu chay `npm run d1:migrate-verify:deploy` (ap Migration `0111` an toan truoc khi deploy Pages).
2. **Repository Secret `CRON_SECRET`**: Chuoi bi mat khop voi Worker `CRON_SECRET` tren Cloudflare de cac workflow dinh ky (`billing-sweep`, doi soat) xac thuc thanh cong.
3. **Repository Variable `VITE_TURNSTILE_SITE_KEY`**: Site Key cong khai cua Cloudflare Turnstile (dua vao luc build Vite cho Storefront/Admin).
4. **Repository Variable `VITE_GOOGLE_CLIENT_ID`**: OAuth 2.0 Web Client ID cong khai cua Google Sign-In.

> **Luu y van hanh**: Giu nguyen quy trinh deploy cuc bo trong `AGENTS.md §6` cho toi khi lan chay dau tien cua `.github/workflows/ci-deploy-pages.yml` tren `main` cho ket qua xanh hoan toan sau khi bo sung 4 muc tren.

---

## 4. Hang Muc Bao Luu Theo Rule 15 (Cho Xac Nhan Billing)

- **Chang 10C (Ha tang tra phi Cloudflare — uoc tinh tu `$5`/thang `Workers Paid`)**: Chua bat `[[r2_buckets]]`, `[[vectorize]]`, `[ai]` (Workers AI), va chua day them paid Queues trong `wrangler.toml`. Toan bo ma nguon 3 Wave tren deu van hanh 100% o muc **`$0`** tren Cloudflare Free Tier.
