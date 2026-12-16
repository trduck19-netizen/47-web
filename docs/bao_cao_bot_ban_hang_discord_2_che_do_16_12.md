# Báo Cáo Triển Khai Bot Bán Hàng Discord 2 Chế Độ Serverless (`$0`) — SHA `7ac4206b` (16/12/2026)

> **Phiên bản kiến trúc**: `v1.2 Final — Grilled Gold Master` (Mode 1 `PLATFORM_SHARED` Chợ Chung + `/link-shop` & Mode 2 `BYO_BOT` Thương Hiệu Riêng)  
> **Commit code sản xuất**: `7ac4206b` (`46` tệp, `+8,403 / -18` dòng)  
> **CSDL D1 `47webdanganh`**: Migration `0106_seller_discord_bot_dual_mode_v1.sql` (`schema_migrations = 106/106`, `dc_0106_tbl = 5/5`, `dc_0106_idx = 5/5`)  
> **Môi trường live**:
> - Storefront: `https://universal-mall-shop.pages.dev` (`https://c074a112.universal-mall-shop.pages.dev`, `X-Build-Id: 7ac4206b`)
> - Admin Console: `https://admin-universal-mall.pages.dev` (`https://e8930c81.admin-universal-mall.pages.dev`, `X-Build-Id: 7ac4206b`)

---

## 1. Nguyên Nhân Gốc Rễ & Mục Tiêu Triển Khai

- Nhu cầu mở rộng kênh bán hàng sang Discord (cả **Chế độ 1 — Bot chính thức của sàn** phục vụ Chợ Chung / DM 1-1 lẫn gắn riêng server cộng đồng `/link-shop`, và **Chế độ 2 — BYO Bot thương hiệu riêng** của từng gian hàng) với chi phí vận hành **$0** (không thuê VPS WebSocket Gateway, không cài `discord.js` hay `tweetnacl`, không bật thêm binding trả phí Cloudflare theo Rule 15).
- Giữ vững toàn bộ các bất biến kiến trúc của sàn Universal Mall:
  - `+0` dòng vào `functions/_worker.ts` (`3,547 <= 3,600`), `+0` dòng vào `src/App.tsx` (`1,494 <= 1,500`), `+0` byte vào `src/locales/*.json` (`th-DCZmrbbW.js = 648.49 KiB < 650 KiB`), `wrangler.toml` nguyên vẹn.
  - Giữ `ALL_SELLER_TABS.length === 17` (gắn thanh chuyển kênh lazy-load `Bot Telegram | Bot Discord` kèm alias `#/discord-bot`), giữ `Platform Wallet OFF` và không chạm vào gian hàng thật `Pine Game Store` (`sel_1796908804351_w5l85`).
  - Bảo mật Fail-Closed: **không** miễn trừ `/api/webhooks/discord/*` khỏi Cầu Dao D1 (`503` ở Edge với `0` D1 reads), `0` D1 writes khi chữ ký Ed25519 giả mạo, và kiểm live `approval_status`/`admin_locked` từ D1 sau khi Ed25519 hợp lệ (`0s` hiệu lực khóa toàn cầu).

---

## 2. Danh Sách Tệp Đã Tạo & Sửa Đổi (`7ac4206b`)

### 2.1. CSDL D1 & Script Migration (`3` tệp)
- [`functions/migrations/0106_seller_discord_bot_dual_mode_v1.sql`](../functions/migrations/0106_seller_discord_bot_dual_mode_v1.sql): Tạo 5 bảng (`seller_discord_bots`, `seller_discord_guild_links`, `seller_discord_link_tokens`, `seller_discord_bot_sessions`, `seller_discord_bot_updates`), 5 index tách riêng và 3 khóa `system_settings` (`seller_discord_bots_global_enabled`, `seller_discord_bot_require_approval`, `seller_discord_byo_require_pro`).
- [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql): Đồng bộ SSOT 5 bảng + 5 index cho unit test `node:sqlite`.
- [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs): Bổ sung kiểm tra/áp dụng/xác minh idempotent cho `0106` (`has_0106`, `dc_0106_tbl=5/5`, `dc_0106_idx=5/5`, `has_0106_state`).

### 2.2. Backend Serverless Discord (`16` tệp)
- [`functions/services/discord_crypto_utils.ts`](../functions/services/discord_crypto_utils.ts): Xác thực chữ ký `Ed25519` thuần Web Crypto API, cửa sổ chống replay `300s`, kiểm quyền BigInt `MANAGE_GUILD`/`ADMINISTRATOR`, chuẩn hóa 6 ngôn ngữ (`vi, en, zh, th, lo, ru`), validator `discord.com` Webhook URL, bộ lọc `@everyone`/`@here` và ẩn tiền tố bí mật.
- [`functions/services/edge_rate_limit_service.ts`](../functions/services/edge_rate_limit_service.ts): Export `checkEdgeRamAuthRateLimit` cho throttling chữ ký sai thuần RAM (`0` D1 write).
- [`functions/services/seller_discord_bot_service.ts`](../functions/services/seller_discord_bot_service.ts): Lõi nghiệp vụ 2 chế độ — Chợ Chung `getPublicReadDb` xếp hạng thông minh, `/link-shop` CAS 1 lần 10 phút SHA-256, Mode 2 RAM cache 5m + negative cache 60s + `PING` passthrough khi `PENDING_APPROVAL`, thanh toán chọn thông minh 1 cổng vs >= 2 cổng (`SePay VietQR`, `MoMo`, `Crypto X402_DIRECT` Modal `type: 9` + `202` Recheck, `Alipay` server `payUrl`), giữ chỗ 15 phút dùng chung `checkAndExpireSellerOrdersD1()`, tự động giao mã Ephemeral `PATCH @original` + xóa token + DM fallback, Modal **"Báo lỗi / Bảo hành (SLA 24h)"** ghi nguyên tử vào `seller_disputes`, và 3 loại cảnh báo Discord Webhook chủ shop.
- [`functions/api/webhooks/discord/platform.ts`](../functions/api/webhooks/discord/platform.ts) & [`functions/api/webhooks/discord/seller/[botPublicId].ts`](../functions/api/webhooks/discord/seller/[botPublicId].ts): Endpoint Interactions Mode 1 & Mode 2.
- [`functions/api/seller/discord-bot/index.ts`](../functions/api/seller/discord-bot/index.ts) & [`functions/api/seller/discord-bot/actions.ts`](../functions/api/seller/discord-bot/actions.ts): API Seller OWNER (`ISSUE-424` Auth-First, chặn `wcg_ai_usr_*`/`wcg_sk_*`, `409 DISCORD_PLATFORM_BOT_RESERVED`, cổng `seller_discord_byo_require_pro`).
- [`functions/api/admin/seller-discord-bots/index.ts`](../functions/api/admin/seller-discord-bots/index.ts): API Quản trị Tier-0 (`SELLER_DISCORD_BOT_MANAGE`) cho chính sách 3 công tắc, đồng bộ 8 lệnh Bot sàn, duyệt/từ chối/khóa/mở khóa BYO Bot và gỡ server.
- [`functions/routes/discord_bot_routes.ts`](../functions/routes/discord_bot_routes.ts) & [`functions/routes/seller_gateways_routes.ts`](../functions/routes/seller_gateways_routes.ts): Sub-router gắn vào luồng gateway (`+0` dòng `functions/_worker.ts`).
- Hook đối soát & quét hết hạn: [`functions/services/seller_sepay_service.ts`](../functions/services/seller_sepay_service.ts), [`functions/services/seller_gateway_shared.ts`](../functions/services/seller_gateway_shared.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/[id]/pay-core.ts), [`functions/services/billing_service.ts`](../functions/services/billing_service.ts), [`functions/services/mission_service.ts`](../functions/services/mission_service.ts), [`functions/services/d1_billing_guard_service.ts`](../functions/services/d1_billing_guard_service.ts).

### 2.3. Giao Diện 6 Ngôn Ngữ, Đăng Ký Quyền & Bộ Test `#106` (`27` tệp)
- [`src/components/seller/SellerDiscordBotManager.tsx`](../src/components/seller/SellerDiscordBotManager.tsx) & [`src/admin/components/AdminSellerDiscordBotsPanel.tsx`](../src/admin/components/AdminSellerDiscordBotsPanel.tsx): Giao diện 2 chế độ Seller + Admin (`role="tablist"`, `role="switch"` + thuộc tính native `switch`, `table-fixed w-full`, `AccessibleModalShell` native `<dialog>`, `0` Dingbat, `0` `window.confirm`).
- [`src/components/seller/SellerTelegramBotManager.tsx`](../src/components/seller/SellerTelegramBotManager.tsx), [`src/components/seller/sellerPortalTheme.ts`](../src/components/seller/sellerPortalTheme.ts), [`src/admin/modules/AdminSellerTelegramBotsModule.tsx`](../src/admin/modules/AdminSellerTelegramBotsModule.tsx), [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx) (`SELLER_DISCORD_BOT_MANAGE` Rule 8).
- 18 gói ngôn ngữ đối xứng 6 thứ tiếng (`en, vi, zh, th, lo, ru`): `src/locales/packs/seller-*.json`, `src/locales/packs/admin-ops-*.json`, `src/locales/packs/admin-growth-*.json`.
- [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`IN_SCOPE 180/180`), [`scripts/tests/test_seller_discord_bot_dual_mode.ts`](../scripts/tests/test_seller_discord_bot_dual_mode.ts) (Suite `#106`, `9/9` checks), [`package.json`](../package.json).

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trích Xuất Tự Động (`docs/release_metrics_7ac4206b.json`)

| Hạng mục kiểm chứng | Kết quả thực tế | Bằng chứng trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10` PASS** (`0` skipped) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Toàn bộ Test Suites** (`run-smart-tests.mjs --all`) | **`106/106` PASS** (`549 ✅ + 22 ✓ = 571` pass markers, `0` failed; Suite `#106` `9/9`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **TypeScript Pass 1 & Pass 2 Auto-Ratchet** | `tscPass1=0`; `tscPass2=1,224 <= 1,224` (`checkedChangedTsFiles=119`, `perFileDiffZeroPassed=true`, `delta=-377`) | [`docs/tsc_ratchet_7ac4206b.log`](tsc_ratchet_7ac4206b.log) |
| **Bảo mật Rule 10 & i18n 6 Ngôn Ngữ** | `check:rule10=0`; `check:i18n=0` (`IN_SCOPE 180/180`, toàn sàn `203/203` = `0/0`); `check:locale-parity=0` (`6,729 × 6` gốc + `6` gói × `6`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Ngân sách Lean (`leanMatchesDeployExact=true`)** | `AdminApp-CQUQy9K4.js = 236.26 KiB` (dư `363.74 KiB`); `_worker.js = 7.08 MiB` (`7,419,194 B <= 8.20 MiB`); `th-DCZmrbbW.js = 648.49 KiB (< 650 KiB)`; `dist = 2,648 files (77.91 MiB)` | [`docs/release_metrics_7ac4206b.json`](release_metrics_7ac4206b.json), [`docs/lean_check.log`](lean_check.log) |
| **D1 Migration & Deploy 2 Cloudflare Pages** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `D1 schema_migrations=106` (`dc_0106_tbl=5/5`, `dc_0106_idx=5/5`), Shop `c074a112` (`158` files), Admin `e8930c81` (`158` files) | [`docs/deploy_all_7ac4206b.log`](deploy_all_7ac4206b.log) |
| **Live Probes (Bảo mật, Policy & Discord)** | Security `8/8 PASS`; Policy Links `36/36 HTTP 200` + Sitemap `14/14` + MOIT sạch; Discord Probes `11/11 PASS` (`X-Build-Id=7ac4206b`, `/api/health` `200`, `POST /api/webhooks/discord/platform` `503`, unauth APIs `401`) | [`docs/live_security_probes_7ac4206b.log`](live_security_probes_7ac4206b.log), [`docs/live_policy_links_7ac4206b.log`](live_policy_links_7ac4206b.log), [`docs/live_discord_probes_7ac4206b.log`](live_discord_probes_7ac4206b.log) |
| **UTF-8 Log Hygiene Guard** | `MONITORED_TOTAL_CHECKED=314`, `HYGIENE_STRICT_CHECKED=18`, `failed=0` | [`docs/log_hygiene_7ac4206b.log`](log_hygiene_7ac4206b.log) |
| **Kiểm Chứng Trực Quan CDP (Dự phòng `GEMINI.md §1`)** | **`8/8` kịch bản PASS** trên Desktop `1366×768` & Mobile `390×844` (VI & EN, thao tác tạo mã `/link-shop` + F5 giữ tab + đổi công tắc Seller Pro Admin: `0` console error, `0` failed requests, `0px` overflow, `0` ảnh lỗi, `0` ký tự vỡ); thẩm định độc lập **`7/7` ảnh WebP PASS** (`34.2–77.9 KB <= 350 KB`) | [`docs/visual_evidence/discord_bot_dual_mode_16_12/cdp_qa_7ac4206b.log`](visual_evidence/discord_bot_dual_mode_16_12/cdp_qa_7ac4206b.log) |

> *Ghi chú minh bạch (`GEMINI.md §1`)*: Phiên này chưa gắn MCP `chrome-devtools`, do đó đã sử dụng phương án dự phòng **Headless Chrome CDP trực tiếp** trên cả bản live `universal-mall-shop.pages.dev` và gói build sản xuất `dist/` với dữ liệu mock cô lập (0 ghi đè dữ liệu live), kết hợp subagent độc lập kiểm duyệt thị giác cả `7/7` ảnh WebP.

---

## 4. Hướng Dẫn 2 Phút Kích Hoạt Bot Chính Thức Của Sàn (Chế Độ 1)

Hiện tại toàn bộ hệ thống đã live và sẵn sàng ở chế độ **Fail-Closed an toàn** (`503 DISCORD_PLATFORM_BOT_NOT_CONFIGURED`). Để kích hoạt Bot Discord chính thức của sàn (Chế độ 1 — Chợ Chung + `/link-shop`), chủ sàn chỉ cần làm đúng 3 bước miễn phí:

1. **Tạo 1 Discord Application miễn phí** tại `https://discord.com/developers/applications` → **New Application** (ví dụ: `Pine Universal Mall Bot`):
   - Tab **General Information**: copy **`APPLICATION ID`** và **`PUBLIC KEY`** (64 ký tự hex).
   - Tab **Bot** → **Reset Token** → copy **`BOT TOKEN`** (giữ bí mật).
2. **Dán 3 biến vào Cloudflare Pages** (cho cả 2 dự án `universal-mall-shop` và `admin-universal-mall` → **Settings → Environment variables → Production**):
   - `DISCORD_PLATFORM_APP_ID` = Application ID (Plaintext)
   - `DISCORD_PLATFORM_PUBLIC_KEY` = Public Key 64 hex (Plaintext)
   - `DISCORD_PLATFORM_BOT_TOKEN` = Bot Token (**Encrypt / Secret**)
   - Bấm **Retry deployment** (hoặc chờ deploy kế tiếp để Worker nạp 3 biến).
3. **Gắn Interactions Endpoint & Đồng bộ 8 lệnh Slash**:
   - Quay lại Discord Developer Portal → Tab **General Information** → ô **`INTERACTIONS ENDPOINT URL`** → dán:  
     `https://universal-mall-shop.pages.dev/api/webhooks/discord/platform` → bấm **Save Changes** (Discord gửi PING Ed25519 và nhận `200 OK` ngay).
   - Mở **Admin Portal** (`https://admin-universal-mall.pages.dev/admin#/seller-telegram-bots`) → chọn tab **`Bot Discord`** → bấm nút **"Đồng bộ 8 lệnh Slash Bot Sàn"** → Hoàn tất!

---

## 5. Lệnh Khôi Phục An Toàn (`Rollback`)

- **Hoàn tác mã nguồn**: `git revert --no-edit 7ac4206b` (5 bảng D1 `0106` hoàn toàn độc lập, không `ALTER TABLE` lên bảng cũ nên rollback tức thì không ảnh hưởng dữ liệu giao dịch).
- **Ngắt khẩn cấp trên Live (0 giây)**: Mở Admin Portal → `Bot Telegram / Bot Discord` → tắt công tắc **"Bật tính năng Bot Discord toàn sàn"** (`seller_discord_bots_global_enabled = false`).
