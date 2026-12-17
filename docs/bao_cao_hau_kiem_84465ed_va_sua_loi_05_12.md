# Bao Cao Xu Ly Hau Kiem Hop Nhat `84465ed` / `395e1d2` Tren Nen `e698a7a` → `4b4e86c` (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tom Tat Phat Hanh & Ranh Gioi An Toan
- **Commit ma da xac minh & trien khai:** `b536537` → **`4b4e86c`** (day len `origin/main` TRUOC khi trien khai live).
- **Moi truong Production (Cloudflare Pages):**
  - Web Khach: `https://universal-mall-shop.pages.dev` (ban `be63536a`, `X-Build-Id: 4b4e86c`, `DEPLOY_SHOP_UPLOADED=104`, D1 health `15–21 ms` — *dinh chinh 06/12 theo dung mau `[20,21,15,16,16]` trong `docs/verify_pages_release_4b4e86c.log`*)
  - Web Quan Tri: `https://admin-universal-mall.pages.dev` (ban `d522dc8f`, `X-Build-Id: 4b4e86c`, `DEPLOY_ADMIN_UPLOADED=104`, D1 health `7–12 ms` — *dinh chinh 06/12 theo dung mau `[12,10,7,11,7]` trong `docs/verify_pages_release_4b4e86c.log`*)
  - D1 Shared: `schema_migrations total=79` (`0` migration D1 moi, `D1_MIGRATE_VERIFY_EXIT=0`)
- **Ranh gioi an toan duoc bao toan tuyet doi:**
  - `0` chinh sua trong `apps/scamer/**`.
  - Khong xoay/thu hoi khoa D1 `key_system_master`.
  - Giu nguyen **TAT toan bo 7 co tinh nang hang so** (`/api/digital/features`: ca 7 `false`, `no-store`; `/api/digital/bundles` & `/api/digital/catalog/test/offers` tra `403 FEATURE_DISABLED`; `/api/admin/digital-features` unauth tra `401`).
  - Giu nguyen **TAT toan bo 3 cong tac P2P Pilot** (`/api/peer-market/config`: `enabled=false, allow_create=false`).
  - Khong tu y thay doi bat ky hang muc nhom **§B** nao cho quyet dinh chu so huu.

---

## 2. Ket Qua Xu Ly Tung Hang Muc (`M1–M7` + `K1–K4`)

| Ma | Hang muc | Tep da sua / bo sung | Trang thai & Bang chung xac minh |
|---|---|---|---|
| **M1 (P1)** | Nha luot dung voucher nguyen tu trong 1 `db.batch()` + giu attempt retryable khi loi | [`functions/services/voucher_helper.ts`](../functions/services/voucher_helper.ts), [`functions/services/pay_core_reaper_service.ts`](../functions/services/pay_core_reaper_service.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts) | **DA XONG.** Hop nhat `releasePlatformVoucherAtomic()` chay 1 `db.batch()` (rao `NOT NULL` ownership/status/ton tai voucher → giam `usage_count` theo `COUNT(1)` thuc → xoa `voucher_redemptions` → dong `COMPENSATED` + mo lai `PENDING_PAYMENT`). Test `M1.1`, `M1.2`, `M1.3` PASS (tiem loi tai `UPDATE vouchers.usage_count` o Reaper & nhanh debit-fail checkout, thieu voucher, `alreadyRedeemed`, 2 Reaper dong thoi & terminal guard). |
| **M2 (P1)** | Chuan hoa kiem dinh du 5 pha trong workflow Cron (phan biet `skipped` vs `missing`) | [`.github/workflows/billing-sweep-cron.yml`](../.github/workflows/billing-sweep-cron.yml) | **DA XONG PHAN WORKFLOW.** Kiem du 5 pha (`billing_sweep`, `pay_core_reaper`, `peer_market_sweep`, `sponsored_sweep`, `digital_watch_sweep`), fail khi thieu pha hoac HTTP != `200`. Test `M2` chay truc tiep doan parser trich tu file `.yml` tren 3 fixture (200 skipped, 200 thieu pha, 500 loi pha 5) PASS. *(Cau hinh `CRON_SECRET` tren GitHub Secrets va token D1 CI `code: 7403` giu nguyen o nhom §B cho chu so huu.)* |
| **M3** | Khoa nguyen tu `max_uses_per_buyer` + version/window luc chot don `pick_bundle` | [`functions/services/digital_bundle_service.ts`](../functions/services/digital_bundle_service.ts), [`functions/api/seller-orders/multi.ts`](../functions/api/seller-orders/multi.ts), [`src/services/digitalFeaturesService.ts`](../src/services/digitalFeaturesService.ts), [`src/components/digital/PickBundleModal.tsx`](../src/components/digital/PickBundleModal.tsx) | **DA XONG.** Rao `COUNT(CONVERTED) < max_uses_per_buyer` + `buyer_member_id` + `version` + `[starts_at, ends_at]` + `total_quota` nam trong 1 `db.batch()`, hoan toan bo giu ma va tra **`409 BUNDLE_BUYER_LIMIT_REACHED`** song ngu VI/EN. Test `M3` (tuan tu + dong thoi voi `max_uses_per_buyer=1`, nguoi mua thu 2 thanh cong) PASS + Chrome CDP fixture `PickBundleModal` hien loi `409` PASS. |
| **M4** | Con tro quay vong San ma chong bo doi + Cron dung dung `batch_limit` Admin | [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts), [`functions/api/cron/billing-sweep.ts`](../functions/api/cron/billing-sweep.ts) | **DA XONG (0 migration D1).** Con tro `digital_watch_cron_cursor_v1` trong `system_settings` duyet theo `r.id ASC` quay vong; `billing-sweep.ts` bo cung `50` va doc `batch_limit` Admin; hook su kien khong cham con tro Cron. Test `M4` (12 quy tac, `batch_limit=5 → 6`, 11 quy tac dau khong khop, quy tac 12 nhan bao) PASS. |
| **M5** | Gop chuyen trang thai khop + `INSERT` thong bao San ma trong 1 `db.batch()` | [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts) | **DA XONG.** CAS `last_condition_met = 0 → 1` (rao `NOT NULL`) + `INSERT INTO digital_watch_notifications` chay 1 `db.batch()` khi `notify_in_app=1`. Test `M5` (tiem loi `INSERT` rollback → retry dung 1 ban tin, 2 luong song song dung 1 ban tin, khop→het khop→khop lai dung 2 ban tin, quy tac `notify_in_app=0` giu nguyen) PASS + Chrome CDP hop thong bao San ma hien dung 1 ban tin sau retry PASS. |
| **M6 (P2)** | Khac phuc menu doi ngon ngu Web Khach bi thanh tim kiem de o `668×519` + kiem chan trang | [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx), [`src/index.css`](../src/index.css) | **DA XONG.** Dung Native Popover API (`popover="auto"`) Top Layer + CSS Anchor Positioning (`@supports (position-area: block-end)`) + fallback toa do `position: fixed` trong `toggle` + `focusgroup="menu nomemory"` + phim `ArrowDown`/`Enter`/`Escape`. Xac minh truc tiep bang Chrome CDP tren ca fixture lan **production live** (`668×519` & `1366×768`): bam chuot vao `Tieng Viet` dau trang trung truc tiep nut (`hitSelf=true`, URL `/`, `lang=vi`, o tim kiem rong), bam chan trang `English` ↔ `Tieng Viet` doi chuan xac, `0px` tran ngang, `0` loi console. |
| **M7 (P2)** | Khu nhay so cu `2503` tren Admin Dashboard & bao toan gia tri `0` hop le | [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts), [`src/admin/modules/DashboardModule.tsx`](../src/admin/modules/DashboardModule.tsx) | **DA XONG.** Luu anh chup may chu gan nhat trong `adminDataService.getCachedServerDashboardStats()`; tai dau hien `'...'` thay vi nhay `2503`; roi sang module khac roi quay lai giu ngay `14370 / 12.026` (`0` nhay `2503` du API tre `700ms`); dung `Number.isFinite(...)` bao toan gia tri **`0`** hop le; phan biet ro nguon tuoi / anh chup cu (`stale`) / loi tai cuc bo. Xac minh Chrome CDP PASS du 4 kich ban. |
| **K1 / A1** | Khac phuc log UTF-16LE dot `84465ed` & chot chan UTF-8 tu dong | `docs/*_84465ed.log` (5 tep), [`scripts/check-docs-logs-utf8.mjs`](../scripts/check-docs-logs-utf8.mjs), [`scripts/deploy-all.mjs`](../scripts/deploy-all.mjs) | **DA XONG.** Chuyen 5 log `84465ed` sang UTF-8 (`git grep` bat du `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` khong can `iconv`); them `--log-file` UTF-8 truc tiep trong `deploy-all.mjs`; `npm run check:utf8-logs` dat **`50/50`** tep (`0` loi). |
| **K2 / A2** | Doi chieu chinh xac tep nguon cho so `AdminApp KB` | [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs), [`CHANGELOG.md`](../CHANGELOG.md) | **DA XONG.** `check-lean-budgets.cjs` in ro ten chunk + dung luong byte + KB nhi phan; da dinh chinh trich nguon khop tung tep cho `#551`, `#552` va dot `#553`. |
| **K3 / A3** | Dieu tra du lieu chi doc gia gach Hiep Khach Hanh (`99 → 199 → 99₫`) | [`docs/k3_hkh_price_d1_forensics.log`](k3_hkh_price_d1_forensics.log) | **DA DONG BANG DU LIEU D1 THUC.** Truy van chi doc D1 xac nhan `seller_products` (`updated_at=2026-11-27T08:13:42.488Z`), `store_products` (`updated_at=null`), `wcg_admin_store_products_v4` (`updated_at=2026-12-04 15:19:37`) deu giu nguyen `price=90, original_price=99`, `0` ban ghi sua gia trong `security_logs` ngay 05/12, `0` code bien doi `99→199`, va live `/api/products/sprod_1795767222488_bfar8` tra dung `90 / 99₫`. |
| **K4 / A4** | Dong bo nhan so dem & chip ung vien P2P trong `PeerMarketModule` | [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx), [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json) | **DA XONG.** Tieu de hien thi ro **`0 / 2 da chon`** (`0 / 2 selected`), them dong giai thich khi chua chon shop nao, gan `aria-pressed` & huy hieu `Da cap quyen` / `Chua chon` tren tung chip ung vien; giu nguyen 3 cong tac P2P TAT. Xac minh Chrome CDP `1280×720` PASS (`0px` tran ngang). |

---

## 3. Bang Chung 7-Gate Clean-Worktree & Hau Kiem Production (`4b4e86c`)

- **7-Gate Clean-Worktree (`docs/release_verification_summary.json`):**
  - `SHA=4b4e86c`, `cleanWorktree=true`, **`DIRTY_FILES=0` ca 7/7 cong**:
  - `1/7 tscPass1`: `exitCode=0` ([`docs/tsc_check_success.log`](tsc_check_success.log))
  - `2/7 tscPass2`: `1,601` loi nen (`delta=-11` so voi moc `1,612`, `0` loi moi tren cac tep sua; [`docs/tsc_full_check.log`](tsc_full_check.log)) — *luu y pham vi*: bo test phat hanh dat 100%, kiem kieu toan du an van con 1.601 loi nen lich su.
  - `3/7 check:rule10`: `exitCode=0`, `TOTAL_VIOLATIONS=0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log))
  - `4/7 check:i18n`: `exitCode=0`, `73/73` file sach ([`docs/i18n_check.log`](i18n_check.log))
  - `5/7 check:lean`: `exitCode=0`, `9/9 PASS`, `0` canh bao — `AdminApp 593.38 KB | AdminApp-Q3lV25Ys.js | 607624 B` (< 600 KB), `dist/_worker.js 6.94 MB`, `dist/ 70.82 MB` ([`docs/lean_check.log`](lean_check.log))
  - `6/7 npm test`: `exitCode=0`, **`44/44` suites PASS (`174` checkmarks passed, `0` failed)** ([`docs/test_suite_full.log`](test_suite_full.log))
  - `7/7 cartRiskBrowser`: `exitCode=0`, `PASS vi` & `PASS en` ([`docs/cart_risk_browser.log`](cart_risk_browser.log))
- **Trien khai & Hau kiem Live (100% log UTF-8):**
  - Deploy: [`docs/deploy_all_4b4e86c.log`](deploy_all_4b4e86c.log) (`DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=104`, `DEPLOY_ADMIN_UPLOADED=104`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`, `AdminApp 594.48 KB | AdminApp-B0JsFxMs.js | 608743 B`, `dist/_worker.js 6.94 MB`, `dist/ 70.60 MB`, `D1_MIGRATE_VERIFY_EXIT=0`)
  - Release Verify: [`docs/verify_pages_release_4b4e86c.log`](verify_pages_release_4b4e86c.log) (`PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=4b4e86c`, `shop_health` D1 `15–21 ms [20,21,15,16,16]`, `admin_health` D1 `7–12 ms [12,10,7,11,7]` *(dinh chinh 06/12)*, Queue `/health` `200`)
  - *Dinh chinh pham vi 06/12 (K3 & K4):* (a) Ket luan `K3` chi khang dinh chua thay bang chung sua gia `99 → 199` trong cac bang D1 da kiem (`seller_products`, `store_products`, `wcg_admin_store_products_v4`, `security_logs` — da lam sach PII trong ban cap nhat 06/12 cua `docs/k3_hkh_price_d1_forensics.log`); (b) truong `digitalCount: 0` trong `docs/visual_cdp_verify_e698a7a.log` do thanh sub-nav dau trang, khong phai danh sach the danh muc cua `StoreView` (da khac phuc bang phep do truc tiep `storeCategoryTabLabels` / `digitalGoodsTabCount=1` trong `docs/visual_cdp_verify_a199188.log`).
  - Policy Links: [`docs/verify_policy_links_4b4e86c.log`](verify_policy_links_4b4e86c.log) (`36/36` HTTP `200 OK`)
  - Public Artifacts Audit: [`docs/audit_public_test_artifacts_4b4e86c.log`](audit_public_test_artifacts_4b4e86c.log) (`0` san pham test cong khai)
  - Live API Ground-Truth: [`docs/live_api_audit_4b4e86c.log`](live_api_audit_4b4e86c.log) (`LIVE_API_AUDIT_ALL_OK=true`, `LIVE_API_AUDIT_EXIT=0`)
  - Live Chrome CDP: [`docs/visual_cdp_verify_4b4e86c.log`](visual_cdp_verify_4b4e86c.log) (`VISUAL_CDP_VERIFY_EXIT=0`, `LIVE_CONSOLE_ERRORS=0`)
  - UTF-8 Guard: `npm run check:utf8-logs` → `UTF8_LOG_GUARD_EXIT=0 (checked=50, failed=0)`

---

## 4. Cac Muc Nhom §B Con Cho Chu So Huu (Khong Tu Thuc Hien)
- **B12 (`CRON_SECRET`) & B2 (Token CI D1 `code: 7403`):** Chu so huu doi chieu `CRON_SECRET` trong GitHub Actions Secrets khop Cloudflare Pages production, sau do chay thu 1 lan `workflow_dispatch` + 1 lan lich `*/15` cua `Daily Billing Sweep Cron` de lay bang chung HTTP 200 du 5 pha; dong thoi cap quyen D1 cho token CI khi san sang.
- **B1 (`GEMINI_API_KEY`), B3 (`A1 504 / A3 500`), B4 (Cong thuc diem lua dao), B5 (P2P giu TAT), B6–B9, B11:** Giu nguyen cho quyet dinh chu so huu.
- **B10 (`tomar@synqp.com`):** Ghi nhan tu `docs/k3_hkh_price_d1_forensics.log` rang ban ghi dang ky ngay `2026-12-05 05:56:48 UTC` mang `actor_name = "Gem"` (`usr_1796450208760_lxqm`) — khong phai do Anti tao; giu nguyen cho chu so huu quyet dinh.

---

## 5. Huong Dan Khoi Phuc An Toan (Rollback)
- Do ban phat hanh co **0 migration D1 moi** va giu nguyen 7 co hang so + 3 cong tac P2P TAT:
  1. Neu can khoi phuc ma nguon: chay `git revert 4b4e86c b536537` (khong dung `git reset --hard`) roi trien khai lai bang `node scripts/deploy-all.mjs`.
  2. Rieng nhanh thanh toan Vi Core: kiem tra truoc `SELECT id, status FROM seller_core_payment_attempts WHERE status NOT IN ('SETTLED', 'COMPENSATED')` truoc khi doi phien ban.
  3. Rieng tung tinh nang hang so (khi bat ve sau): tat rieng co trong Admin → Trung Tam Tinh Nang Hang So (bao toan toan bo don da tao va luot dung da ghi).
