# Bao Cao Trien Khai Dot P0 (Migration `0107`, Suite `#107`) & Chang 8 — Universal QR Payment Core `v1.2 Final` (Migration `0108`, Suite `#108`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat:** `16/12/2026`
- **Commit ma nguon da xac minh (`HEAD`):** `a384d728` (`a384d728ce82d45b899a9e27c486347f11742430`)
- **Chuoi commit nguyen tu (tu `origin/main` `4051bb87`):**
  - `d849f6a1` — Dong bo `GEMINI.md` va lo trinh `docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md`
  - `abbcc9ee` — **Dot P0 (`0107`, Suite `#107`)**: gioi han mac dinh `1` thiet bi linh hoat `1..50` (uu tien `X-Device-Id` theo Q1) cho ca Buyer & Seller API/MCP, va copy `raw_key` Create/Rotate, API & Modal quan ly thiet bi Seller, khung Copy Seller MCP JSON 1 cham
  - `a2301552` — **Chang 8.1 (`0108`)**: bo ba DDL D1 Universal QR (`3` bang, `7` chi muc, `CHECK(preset_code)`), `fx_rate_service.ts` `21` tien te `BigInt` (`60s` RAM cache), Admin `GET/PUT /api/admin/fx-rates`
  - `f1137f25` — **Chang 8.2**: xuat helper SSOT EMVCo, `emvco_qr_builder.ts` (`8` chuan QR `0 npm`), `seller_universal_qr_service.ts` (`4` engine, thuan-TS RFC-1321 `md5Hex`, `9` preset + `CUSTOM`, chong SSRF & Prototype Pollution, `verifyThaiSlipReceiver`, RAM bad-sig/cache `60s`)
  - `51d0fff4` — **Chang 8.3**: API Seller/Admin/Webhook/Verify-Slip, `universal_qr_routes.ts` (`+0` dong `_worker.ts`), quyet toan nhom don `DIRECT_UNIVERSAL_QR` + `directPendingSoExpr`, khoa `wcg_sk_*` 403, mien tru Cau Dao D1 co dieu kien (Q2), `billing-sweep.ts`, `gateway-init.ts`, `stores/[slug]/index.ts`
  - `9699e3ea` — **Chang 8.4**: `UniversalQrPaymentBox.tsx` gan vao ca `ProductCheckoutModal` & `CartDrawerModal`, lazy `SellerUniversalQrPanel.tsx` (sub-tab #5 giu `ALL_SELLER_TABS.length === 17`), lazy `AdminUniversalQrPanel.tsx` (sub-tab #5), dong bo Bot Telegram/Discord, goi ngon ngu tai luoi `6` ngon ngu (`+0` byte `src/locales/th.json`)
  - `21840953` — **Chang 8.5 (`Suite #108`)**: bo kiem chung `test_universal_qr_payment_core_v1.ts` (`7/7 PASS`) + mo luong tao don `DIRECT_UNIVERSAL_QR` trong `functions/api/seller-orders/multi.ts`
  - `412ec79d` — Thu hep regex khoa `USER_API_KEY` trong `store_api_service.ts` de giu `/api/seller/sepay/pay-debt` (`Suite #60` `18/18 PASS`)
  - `1b520ce4` — Ghi nhan cong Universal QR dang bat trong `SellerPortalApp`, `SellerPortalTopbar` va banner `seller-no-gateway-blocker` cua `SellerCenterView`
  - `a384d728` — Bo sung `storeUniversalQrGateways` / `canUseUniversalQr` vao nhanh fallback & guard cua `ProductCheckoutModal` va `CartDrawerModal` khi Vi San TAT
- **Pham vi dung theo cam ket:** Hoan tat tron ven **Dot P0** va **Chang 8**, trien khai production, kiem chung live + truc quan + Linux CI xanh, **KHONG tu cat tag `v*`** va **DUNG SACH truoc Chang 9 & Chang 10**.

---

## 1. Cac Quyet Dinh Da Chot (`/grill-me` Q1–Q4) & Tinh Toan Ven Bat Bien

| Hang muc | Quy chuan da chot & kiem chung thuc te |
| :--- | :--- |
| **Q1 — Gioi han thiet bi API Key** | Mac dinh `max_devices = 1`, chinh linh hoat `1..50` cho ca Buyer (`user_ai_api_keys`) & Seller (`seller_api_keys`). Neu co `X-Device-Id`, doi chieu uu tien theo `device_id` (roaming Wi-Fi ↔ 4G giu 1 slot; 2 `X-Device-Id` chung NAT bi chan `403 DEVICE_LIMIT_EXCEEDED`); thieu `X-Device-Id` dung fallback `dev_<sha256(UA)>` + IP; `is_blocked = 1` chan tren `ipMatch \|\| deviceMatch`. |
| **Q2 — Cau Dao D1 Webhook QR** | `POST /api/webhooks/qr/:slug/seller/:sellerId` chi mien tru tai Edge khi co header chu ky/xac thuc hop le HOAC payload JSON/form hop le `<= 64 KB`; rac khong chu ky tra `503` tai Edge voi `0` D1 reads/writes; tang ung dung khoa them RAM bad-sig flood `> 8/60s → 429` (`Retry-After`). |
| **Q3 — Doi tuong mo Universal QR** | Mo cho ca shop `ACTIVE` va `TRIAL`, chan `PENDING` / `DORMANT` / `SUSPENDED` / `REJECTED` / `fraud_banned`. `Pine Game Store` (`ACTIVE`) giu nguyen trang thai goc (`0` ban ghi sua doi). |
| **Bat bien kien truc & Rule 15** | `0` goi `npm` moi, `0` binding tra phi (`\$0`, `wrangler.toml` nguyen ven), `ALL_SELLER_TABS.length === 17`, `i18n-baseline = 0/0` du `6` ngon ngu (`vi, en, zh, th, lo, ru`), `check:rule10 = 0`, `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `dist/_worker.js = 7.17 MiB <= 8.20 MiB`. |

---

## 2. Ket Qua 10-Gate Clean-Worktree & So Lieu Tu Dong (`docs/release_metrics_a384d728.json`)

Toan bo so lieu duoi day trich xuat truc tiep tu [`docs/release_metrics_a384d728.json`](release_metrics_a384d728.json) va [`docs/release_verification_summary.json`](release_verification_summary.json) (chay tren detached clean worktree `HEAD a384d728`, `DIRTY_FILES = 0`, `10/10` cong PASS, `0` skipped):

| Cong kiem chung | Ket qua | Chi tiet do thuc te | Tep bang chung |
| :--- | :---: | :--- | :--- |
| **1. `tscPass1`** | PASS | `exitCode = 0` (`0` loi) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **2. `tscPass2` + Ratchet** | PASS | **`1,223 <= 1,224`** (`delta = -378` vs `1,601`, `157` tep TS/TSX kiem `perFileDiffZeroPassed = true`, `0` hoi quy) | [`docs/tsc_ratchet_a384d728.log`](tsc_ratchet_a384d728.log) |
| **3. `check:rule10`** | PASS | `0` lo bi mat (`exitCode = 0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **4. `check:i18n`** | PASS | `IN_SCOPE 183/183`, toan san `206/206` = **`0/0`** vi pham | [`docs/i18n_check.log`](i18n_check.log) |
| **5. `check:locale-parity`** | PASS | `6,729 × 6` goc + `6` goi phan khu × `6` ngon ngu khop `100%` | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **6. `check:lean`** | PASS | `AdminApp-B4tyYmrg.js = 236.26 KiB` (`241,926 B`, du `363.74 KiB`), `th-CaTs5ft3.js = 648.49 KiB`, `_worker.js = 7,517,866 B (7.17 MiB)`, `dist = 2,651 files / 78.12 MiB`, **`leanMatchesDeployExact = true`** | [`docs/lean_check.log`](lean_check.log) |
| **7. `fullTestSuite`** | PASS | **`108/108` suites PASS** (`549` `✅` + `22` `✓` = `571` pass markers, `0` failed; Suite `#107` `8/8`, Suite `#108` `7/7`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **8. `cartRiskBrowser`** | PASS | `exitCode = 0` | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **9. `reportIntegrity`** | PASS | `exitCode = 0` | [`docs/report_integrity_check.log`](report_integrity_check.log) |
| **10. `utf8LogGuard`** | PASS | `313/313` file verify sach UTF-8 (`0` failed); `315/315` file luc deploy | [`docs/utf8_log_guard.log`](utf8_log_guard.log) |

---

## 3. Trien Khai Production & Hau Kiem Live (`HEAD a384d728`)

- **Build-Once Deploy ([`docs/deploy_all_a384d728.log`](deploy_all_a384d728.log)):**
  - `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIRTY_WARNINGS = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,651/2,651` tep, digest `1363703661217824fb4c5d243026544c6c02c4a8919533966539000779c939ec`), `DEPLOY_ALL_EXIT = 0`.
  - **D1 `47webdanganh` (`108/108`):** `has_0107=true`, `sak_0107_col=true`, `sak_0107_tbl=true`, `sak_0107_idx=2/2`, `has_0107_state=true`, `has_0108=true`, `uqr_0108_tbl=3/3`, `uqr_0108_idx=7/7`, `has_0108_state=true`.
  - **Cloudflare Pages:**
    - `universal-mall-shop`: `https://33f0bce0.universal-mall-shop.pages.dev` (`120` tep tai len)
    - `admin-universal-mall`: `https://f473c695.admin-universal-mall.pages.dev` (`120` tep tai len)
- **Live Probes:**
  - [`docs/live_security_probes_a384d728.log`](live_security_probes_a384d728.log): **`LIVE_SECURITY_PROBES_EXIT=0`** (`8/8` PASS).
  - [`docs/live_policy_links_a384d728.log`](live_policy_links_a384d728.log): **`36/36 HTTP 200`**, `14/14` sitemap, Anti-Fake MOIT PASS.
  - [`docs/live_p0_ch8_probes_a384d728.log`](live_p0_ch8_probes_a384d728.log): **`9/9 PASS`** — `/api/health` tra `200` + `X-Build-Id=a384d728` tren ca 2 ten mien; `/api/webhooks/qr/{payos,moota}/seller/*` tra `200 { ok: true, status: "ready" }`; 4 tuyen quan tri/seller chua dang nhap tra `401`; `GET /api/stores/pine-game-store` tra `200` (`status=ACTIVE`, `uqr_count=0`, khong dong cham du lieu that).

---

## 4. Kiem Chung Truc Quan Headless Chrome CDP & Bang Chung WebP

- **Minh bach cong cu kiem thu (`GEMINI.md §1`):** Phien lam viec hien tai chua gan MCP `chrome-devtools`, nen toan bo kiem thu truc quan duoc thuc hien bang **Headless Chrome CDP** tren ca live production (`/` & `/en/`, Desktop `1366×768` & Mobile `390×844`) lan may chu xem truoc cuc bo phuc vu dung goi `dist/` da xac minh (`HEAD a384d728`) voi mock API co trang thai (kiem ca thao tac bam that + F5 reload), ket hop **subagent `research` doc lap** kiem dinh truc tiep toan bo `14` anh WebP.
- **Ket qua do tu dong ([`docs/visual_cdp_p0_ch8_a384d728.log`](visual_cdp_p0_ch8_a384d728.log)):** `VISUAL_CDP_P0_CH8_EXIT=0` — `14/14` anh WebP (`17.5–94.0 KB <= 350 KB`) luu tai [`docs/visual_evidence/p0_ch8_universal_qr_16_12/`](visual_evidence/p0_ch8_universal_qr_16_12/), `0px` tran ngang (`overflowPx=0`), `0` anh vo, `0` ky tu loi font `▯`/`☐`, `0` loi console/pageerror:
  - Live Storefront (`live_home_{vi,en}_{desktop,mobile}.webp`): `4/4 PASS`.
  - Dot P0 Seller `#/api-keys` (`p0_seller_apikeys_{desktop,rawkey_modal,mobile}.webp`): xac minh khung Copy MCP 1 cham (`/api/mcp/seller`), modal hien thi khoa that `wcg_sk_...` + nut Copy Key & Copy MCP JSON, va F5 reload giu nguyen khoa vua tao.
  - Chang 8 Seller `#/sepay -> Universal QR` (`ch8_seller_uqr_{desktop,mobile}.webp`): xac minh Topbar hien huy hieu **`Universal QR Global`** (da va loi bao do gia `No payout gateway`), thanh `5` sub-tab 1 hang khong rot dong, bang `table-fixed` (`tabIndex="0"`) hien du 2 cong (`PromptPay Thailand (EasySlip)` & `Moota Bank BCA (IDR)`).
  - Chang 8 Admin `#/seller-sepay -> Universal QR` (`ch8_admin_uqr_{dark,light,gateways_light}_desktop.webp`): xac minh Dark Mode & **Light Mode that** (qua nut chuyen theme Topbar), du 21 tien te FX, 0 anh avatar vo, va bang kiem duyet `Hot Lock` 2 cong Universal QR.
  - Chang 8 Buyer Checkout (`ch8_checkout_uqr_{desktop,mobile}.webp`): xac minh `ProductCheckoutModal` mo duoc truc tiep cho shop chi dung Universal QR luc Vi San TAT va hien thi `UniversalQrPaymentBox` kem ma QR quet that + dong ho dem nguoc + ghi chu `P47QA108XYZ` + so tien `135.82 THB`.
- **Ghi nhan toi uu nho khong chan phat hanh (de gom vao dot UI polish ke tiep):** Tren Mobile `390×844` trong `UniversalQrPaymentBox`, chuoi `135.82 THB` o dong so tien co the xuong dong giua `TH` / `B` (chi can them `whitespace-nowrap shrink-0` o luot don UI tiep theo).

---

## 5. Lenh Khoi Phuc An Toan (`Rollback`)

- **Rollback Cloudflare Pages (tuc thi qua Dashboard / Wrangler):** Chon deployment lien truoc `a384d728` (hoac redeploy commit `7ac4206b` / `4051bb87` tren `universal-mall-shop` & `admin-universal-mall`).
- **Rollback ma nguon Git (khong destructive):**
  ```bash
  git revert --no-commit 4051bb87..a384d728 && git commit -m "revert: rollback P0 device limits and Ch8 Universal QR"
  ```
- **Ghi chu D1:** Migration `0107` & `0108` chi dung thao tac cong them (`ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), tuong thich nguoc hoan toan voi phien ban code truoc do — khong can `DROP TABLE` gay mat du lieu.
