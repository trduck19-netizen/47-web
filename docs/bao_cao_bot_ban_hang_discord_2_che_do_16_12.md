# Bao Cao Trien Khai Bot Ban Hang Discord 2 Che Do Serverless (`$0`) — SHA `7ac4206b` (16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Phien ban kien truc**: `v1.2 Final — Grilled Gold Master` (Mode 1 `PLATFORM_SHARED` Cho Chung + `/link-shop` & Mode 2 `BYO_BOT` Thuong Hieu Rieng)  
> **Commit code san xuat**: `7ac4206b` (`46` tep, `+8,403 / -18` dong)  
> **CSDL D1 `47webdanganh`**: Migration `0106_seller_discord_bot_dual_mode_v1.sql` (`schema_migrations = 106/106`, `dc_0106_tbl = 5/5`, `dc_0106_idx = 5/5`)  
> **Moi truong live**:
> - Storefront: `https://universal-mall-shop.pages.dev` (`https://c074a112.universal-mall-shop.pages.dev`, `X-Build-Id: 7ac4206b`)
> - Admin Console: `https://admin-universal-mall.pages.dev` (`https://e8930c81.admin-universal-mall.pages.dev`, `X-Build-Id: 7ac4206b`)

---

## 1. Nguyen Nhan Goc Re & Muc Tieu Trien Khai

- Nhu cau mo rong kenh ban hang sang Discord (ca **Che do 1 — Bot chinh thuc cua san** phuc vu Cho Chung / DM 1-1 lan gan rieng server cong dong `/link-shop`, va **Che do 2 — BYO Bot thuong hieu rieng** cua tung gian hang) voi chi phi van hanh **$0** (khong thue VPS WebSocket Gateway, khong cai `discord.js` hay `tweetnacl`, khong bat them binding tra phi Cloudflare theo Rule 15).
- Giu vung toan bo cac bat bien kien truc cua san Universal Mall:
  - `+0` dong vao `functions/_worker.ts` (`3,547 <= 3,600`), `+0` dong vao `src/App.tsx` (`1,494 <= 1,500`), `+0` byte vao `src/locales/*.json` (`th-DCZmrbbW.js = 648.49 KiB < 650 KiB`), `wrangler.toml` nguyen ven.
  - Giu `ALL_SELLER_TABS.length === 17` (gan thanh chuyen kenh lazy-load `Bot Telegram | Bot Discord` kem alias `#/discord-bot`), giu `Platform Wallet OFF` va khong cham vao gian hang that `Pine Game Store` (`sel_1796908804351_w5l85`).
  - Bao mat Fail-Closed: **khong** mien tru `/api/webhooks/discord/*` khoi Cau Dao D1 (`503` o Edge voi `0` D1 reads), `0` D1 writes khi chu ky Ed25519 gia mao, va kiem live `approval_status`/`admin_locked` tu D1 sau khi Ed25519 hop le (`0s` hieu luc khoa toan cau).

---

## 2. Danh Sach Tep Da Tao & Sua Doi (`7ac4206b`)

### 2.1. CSDL D1 & Script Migration (`3` tep)
- [`functions/migrations/0106_seller_discord_bot_dual_mode_v1.sql`](../functions/migrations/0106_seller_discord_bot_dual_mode_v1.sql): Tao 5 bang (`seller_discord_bots`, `seller_discord_guild_links`, `seller_discord_link_tokens`, `seller_discord_bot_sessions`, `seller_discord_bot_updates`), 5 index tach rieng va 3 khoa `system_settings` (`seller_discord_bots_global_enabled`, `seller_discord_bot_require_approval`, `seller_discord_byo_require_pro`).
- [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql): Dong bo SSOT 5 bang + 5 index cho unit test `node:sqlite`.
- [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs): Bo sung kiem tra/ap dung/xac minh idempotent cho `0106` (`has_0106`, `dc_0106_tbl=5/5`, `dc_0106_idx=5/5`, `has_0106_state`).

### 2.2. Backend Serverless Discord (`16` tep)
- [`functions/services/discord_crypto_utils.ts`](../functions/services/discord_crypto_utils.ts): Xac thuc chu ky `Ed25519` thuan Web Crypto API, cua so chong replay `300s`, kiem quyen BigInt `MANAGE_GUILD`/`ADMINISTRATOR`, chuan hoa 6 ngon ngu (`vi, en, zh, th, lo, ru`), validator `discord.com` Webhook URL, bo loc `@everyone`/`@here` va an tien to bi mat.
- [`functions/services/edge_rate_limit_service.ts`](../functions/services/edge_rate_limit_service.ts): Export `checkEdgeRamAuthRateLimit` cho throttling chu ky sai thuan RAM (`0` D1 write).
- [`functions/services/seller_discord_bot_service.ts`](../functions/services/seller_discord_bot_service.ts): Loi nghiep vu 2 che do — Cho Chung `getPublicReadDb` xep hang thong minh, `/link-shop` CAS 1 lan 10 phut SHA-256, Mode 2 RAM cache 5m + negative cache 60s + `PING` passthrough khi `PENDING_APPROVAL`, thanh toan chon thong minh 1 cong vs >= 2 cong (`SePay VietQR`, `MoMo`, `Crypto X402_DIRECT` Modal `type: 9` + `202` Recheck, `Alipay` server `payUrl`), giu cho 15 phut dung chung `checkAndExpireSellerOrdersD1()`, tu dong giao ma Ephemeral `PATCH @original` + xoa token + DM fallback, Modal **"Bao loi / Bao hanh (SLA 24h)"** ghi nguyen tu vao `seller_disputes`, va 3 loai canh bao Discord Webhook chu shop.
- [`functions/api/webhooks/discord/platform.ts`](../functions/api/webhooks/discord/platform.ts) & [`functions/api/webhooks/discord/seller/[botPublicId].ts`](../functions/api/webhooks/discord/seller/[botPublicId].ts): Endpoint Interactions Mode 1 & Mode 2.
- [`functions/api/seller/discord-bot/index.ts`](../functions/api/seller/discord-bot/index.ts) & [`functions/api/seller/discord-bot/actions.ts`](../functions/api/seller/discord-bot/actions.ts): API Seller OWNER (`ISSUE-424` Auth-First, chan `wcg_ai_usr_*`/`wcg_sk_*`, `409 DISCORD_PLATFORM_BOT_RESERVED`, cong `seller_discord_byo_require_pro`).
- [`functions/api/admin/seller-discord-bots/index.ts`](../functions/api/admin/seller-discord-bots/index.ts): API Quan tri Tier-0 (`SELLER_DISCORD_BOT_MANAGE`) cho chinh sach 3 cong tac, dong bo 8 lenh Bot san, duyet/tu choi/khoa/mo khoa BYO Bot va go server.
- [`functions/routes/discord_bot_routes.ts`](../functions/routes/discord_bot_routes.ts) & [`functions/routes/seller_gateways_routes.ts`](../functions/routes/seller_gateways_routes.ts): Sub-router gan vao luong gateway (`+0` dong `functions/_worker.ts`).
- Hook doi soat & quet het han: [`functions/services/seller_sepay_service.ts`](../functions/services/seller_sepay_service.ts), [`functions/services/seller_gateway_shared.ts`](../functions/services/seller_gateway_shared.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/[id]/pay-core.ts), [`functions/services/billing_service.ts`](../functions/services/billing_service.ts), [`functions/services/mission_service.ts`](../functions/services/mission_service.ts), [`functions/services/d1_billing_guard_service.ts`](../functions/services/d1_billing_guard_service.ts).

### 2.3. Giao Dien 6 Ngon Ngu, Dang Ky Quyen & Bo Test `#106` (`27` tep)
- [`src/components/seller/SellerDiscordBotManager.tsx`](../src/components/seller/SellerDiscordBotManager.tsx) & [`src/admin/components/AdminSellerDiscordBotsPanel.tsx`](../src/admin/components/AdminSellerDiscordBotsPanel.tsx): Giao dien 2 che do Seller + Admin (`role="tablist"`, `role="switch"` + thuoc tinh native `switch`, `table-fixed w-full`, `AccessibleModalShell` native `<dialog>`, `0` Dingbat, `0` `window.confirm`).
- [`src/components/seller/SellerTelegramBotManager.tsx`](../src/components/seller/SellerTelegramBotManager.tsx), [`src/components/seller/sellerPortalTheme.ts`](../src/components/seller/sellerPortalTheme.ts), [`src/admin/modules/AdminSellerTelegramBotsModule.tsx`](../src/admin/modules/AdminSellerTelegramBotsModule.tsx), [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx) (`SELLER_DISCORD_BOT_MANAGE` Rule 8).
- 18 goi ngon ngu doi xung 6 thu tieng (`en, vi, zh, th, lo, ru`): `src/locales/packs/seller-*.json`, `src/locales/packs/admin-ops-*.json`, `src/locales/packs/admin-growth-*.json`.
- [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`IN_SCOPE 180/180`), [`scripts/tests/test_seller_discord_bot_dual_mode.ts`](../scripts/tests/test_seller_discord_bot_dual_mode.ts) (Suite `#106`, `9/9` checks), [`package.json`](../package.json).

---

## 3. Kiem Thu Da Chay & Bang Chung Trich Xuat Tu Dong (`docs/release_metrics_7ac4206b.json`)

| Hang muc kiem chung | Ket qua thuc te | Bang chung trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10` PASS** (`0` skipped) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Toan bo Test Suites** (`run-smart-tests.mjs --all`) | **`106/106` PASS** (`549 ✅ + 22 ✓ = 571` pass markers, `0` failed; Suite `#106` `9/9`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **TypeScript Pass 1 & Pass 2 Auto-Ratchet** | `tscPass1=0`; `tscPass2=1,224 <= 1,224` (`checkedChangedTsFiles=119`, `perFileDiffZeroPassed=true`, `delta=-377`) | [`docs/tsc_ratchet_7ac4206b.log`](tsc_ratchet_7ac4206b.log) |
| **Bao mat Rule 10 & i18n 6 Ngon Ngu** | `check:rule10=0`; `check:i18n=0` (`IN_SCOPE 180/180`, toan san `203/203` = `0/0`); `check:locale-parity=0` (`6,729 × 6` goc + `6` goi × `6`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Ngan sach Lean (`leanMatchesDeployExact=true`)** | `AdminApp-CQUQy9K4.js = 236.26 KiB` (du `363.74 KiB`); `_worker.js = 7.08 MiB` (`7,419,194 B <= 8.20 MiB`); `th-DCZmrbbW.js = 648.49 KiB (< 650 KiB)`; `dist = 2,648 files (77.91 MiB)` | [`docs/release_metrics_7ac4206b.json`](release_metrics_7ac4206b.json), [`docs/lean_check.log`](lean_check.log) |
| **D1 Migration & Deploy 2 Cloudflare Pages** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `D1 schema_migrations=106` (`dc_0106_tbl=5/5`, `dc_0106_idx=5/5`), Shop `c074a112` (`158` files), Admin `e8930c81` (`158` files) | [`docs/deploy_all_7ac4206b.log`](deploy_all_7ac4206b.log) |
| **Live Probes (Bao mat, Policy & Discord)** | Security `8/8 PASS`; Policy Links `36/36 HTTP 200` + Sitemap `14/14` + MOIT sach; Discord Probes `11/11 PASS` (`X-Build-Id=7ac4206b`, `/api/health` `200`, `POST /api/webhooks/discord/platform` `503`, unauth APIs `401`) | [`docs/live_security_probes_7ac4206b.log`](live_security_probes_7ac4206b.log), [`docs/live_policy_links_7ac4206b.log`](live_policy_links_7ac4206b.log), [`docs/live_discord_probes_7ac4206b.log`](live_discord_probes_7ac4206b.log) |
| **UTF-8 Log Hygiene Guard** | `MONITORED_TOTAL_CHECKED=314`, `HYGIENE_STRICT_CHECKED=18`, `failed=0` | [`docs/log_hygiene_7ac4206b.log`](log_hygiene_7ac4206b.log) |
| **Kiem Chung Truc Quan CDP (Du phong `GEMINI.md §1`)** | **`8/8` kich ban PASS** tren Desktop `1366×768` & Mobile `390×844` (VI & EN, thao tac tao ma `/link-shop` + F5 giu tab + doi cong tac Seller Pro Admin: `0` console error, `0` failed requests, `0px` overflow, `0` anh loi, `0` ky tu vo); tham dinh doc lap **`7/7` anh WebP PASS** (`34.2–77.9 KB <= 350 KB`) | [`docs/visual_evidence/discord_bot_dual_mode_16_12/cdp_qa_7ac4206b.log`](visual_evidence/discord_bot_dual_mode_16_12/cdp_qa_7ac4206b.log) |

> *Ghi chu minh bach (`GEMINI.md §1`)*: Phien nay chua gan MCP `chrome-devtools`, do do da su dung phuong an du phong **Headless Chrome CDP truc tiep** tren ca ban live `universal-mall-shop.pages.dev` va goi build san xuat `dist/` voi du lieu mock co lap (0 ghi de du lieu live), ket hop subagent doc lap kiem duyet thi giac ca `7/7` anh WebP.

---

## 4. Huong Dan 2 Phut Kich Hoat Bot Chinh Thuc Cua San (Che Do 1)

Hien tai toan bo he thong da live va san sang o che do **Fail-Closed an toan** (`503 DISCORD_PLATFORM_BOT_NOT_CONFIGURED`). De kich hoat Bot Discord chinh thuc cua san (Che do 1 — Cho Chung + `/link-shop`), chu san chi can lam dung 3 buoc mien phi:

1. **Tao 1 Discord Application mien phi** tai `https://discord.com/developers/applications` → **New Application** (vi du: `Pine Universal Mall Bot`):
   - Tab **General Information**: copy **`APPLICATION ID`** va **`PUBLIC KEY`** (64 ky tu hex).
   - Tab **Bot** → **Reset Token** → copy **`BOT TOKEN`** (giu bi mat).
2. **Dan 3 bien vao Cloudflare Pages** (cho ca 2 du an `universal-mall-shop` va `admin-universal-mall` → **Settings → Environment variables → Production**):
   - `DISCORD_PLATFORM_APP_ID` = Application ID (Plaintext)
   - `DISCORD_PLATFORM_PUBLIC_KEY` = Public Key 64 hex (Plaintext)
   - `DISCORD_PLATFORM_BOT_TOKEN` = Bot Token (**Encrypt / Secret**)
   - Bam **Retry deployment** (hoac cho deploy ke tiep de Worker nap 3 bien).
3. **Gan Interactions Endpoint & Dong bo 8 lenh Slash**:
   - Quay lai Discord Developer Portal → Tab **General Information** → o **`INTERACTIONS ENDPOINT URL`** → dan:  
     `https://universal-mall-shop.pages.dev/api/webhooks/discord/platform` → bam **Save Changes** (Discord gui PING Ed25519 va nhan `200 OK` ngay).
   - Mo **Admin Portal** (`https://admin-universal-mall.pages.dev/admin#/seller-telegram-bots`) → chon tab **`Bot Discord`** → bam nut **"Dong bo 8 lenh Slash Bot San"** → Hoan tat!

---

## 5. Lenh Khoi Phuc An Toan (`Rollback`)

- **Hoan tac ma nguon**: `git revert --no-edit 7ac4206b` (5 bang D1 `0106` hoan toan doc lap, khong `ALTER TABLE` len bang cu nen rollback tuc thi khong anh huong du lieu giao dich).
- **Ngat khan cap tren Live (0 giay)**: Mo Admin Portal → `Bot Telegram / Bot Discord` → tat cong tac **"Bat tinh nang Bot Discord toan san"** (`seller_discord_bots_global_enabled = false`).
