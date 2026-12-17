# Bao Cao Phat Hanh Hop Nhat: Hau Kiem Phong Thu `fb59add` & Ra Mat Trung Tam Cong Tac 7 Tinh Nang Hang So (Dot 1) — 05/12/2026

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Commit ma nguon trien khai live**: `84465ed` (gom `a9acf9b` + `84465ed`, `X-Build-Id: 84465ed` tren ca 2 du an Pages)
- **Moi truong live**:
  - Web Khach: https://universal-mall-shop.pages.dev (Deployment `44999408.universal-mall-shop.pages.dev`)
  - Web Quan tri: https://admin-universal-mall.pages.dev (Deployment `c5d602e1.admin-universal-mall.pages.dev`)
- **Ranh gioi an toan da bao toan 100%**:
  - `0` tep chinh sua trong `apps/scamer/**`
  - Khong xoay/thu hoi khoa D1 `key_system_master`
  - Giu nguyen **Peer Market Pilot TAT** (`enabled: false, allow_create: false`)
  - Toan bo **7 co tinh nang hang so moi TAT mac dinh** tren production (`enabled: false`), 4 tinh nang Dot 2 bi khoa o ca API & UI
  - `0` du lieu test ton du tren CSDL D1 production; khong cham san pham that cua shop `anhlinh`

---

## 1. Ma Tran Khac Phuc Hau Kiem `fb59add` (Koda `§1–§5`, Muse `P1/P2`, `A1–A5`, `C9`)

| Hang muc | Noi dung da trien khai | Tep chinh | Bang chung kiem chung |
| --- | --- | --- | --- |
| **Muse P1** | Hop nhat hop dong quyen so huu lease `lease_owner_token` + CAS nguyen tu + rao `NOT NULL` trong `db.batch()` + nha voucher ben vung (`voucher_released_at`) + guard khong bao gio ghi de `SETTLED`/`COMPENSATED` + chuyen ghi audit sang bang D1 that `security_logs` | `functions/migrations/0079_post_fb59add_and_digital_features_v1.sql`, `functions/services/pay_core_reaper_service.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts` | `test:post-fb59add-digital` (`F1.1`, `F1.2`), `test:post-audit-2981b5b`, `test:post-audit-3aa639a` |
| **Koda §4 (A4)** | Boc `try/catch` rieng cho Pha 2 `pay_core_reaper` trong `billing-sweep.ts` de tra cau truc HTTP `500` + `failed_phases: ['pay_core_reaper']` ma khong danh sap cac pha sau | `functions/api/cron/billing-sweep.ts` | `test:post-fb59add-digital` (`F2`) |
| **Muse P2 + Koda §3 (A3)** | Hop nhat logic thong ke game/giftcode vao helper SSOT `catalog_stats_service.ts` (timeout `2500ms`, tong hop SQL co dieu kien `ACTIVE`/`EXPIRED`, checkpoint chong nhay so `wcg_catalog_stats_checkpoint_v1`, `stale: true` + `Cache-Control: no-store` khi degraded) | `functions/services/catalog_stats_service.ts`, `functions/api/stats.ts`, `functions/api/admin/dashboard/stats.ts` | `test:post-fb59add-digital` (`F3`) + live `docs/live_api_audit_84465ed.log` (`593` game / `14.370` tong / `12.026` active, `stale=false`) |
| **Koda §5 (A5)** | Loai bo `.catch(() => {})` im lang o fallback forfeit trong `scam_risk_service.ts` (`SPONSORED_FORFEIT_FAILED`) va 6 diem goi ROAS (`logSponsoredRoasSyncError` ghi `SPONSORED_ROAS_SYNC_ERROR` vao `security_logs`) | `functions/services/sponsored_slots_service.ts`, `functions/services/scam_risk_service.ts`, `pay-core.ts`, `seller_sepay_service.ts`, `seller_momo_service.ts`, `resolve-report.ts`, `admin/seller-disputes/[id]/resolve.ts`, `multi.ts` | `test:post-fb59add-digital` (`F4`) |
| **Koda §1–§2 (A1/A2)** | Dinh chinh `#546` trong `CHANGELOG.md` (bo so `37/37, 122` khong co tep log bat bien rieng) va siet chinh xac mo ta pham vi placeholder `/en/ads` trong `docs/bao_cao_hau_kiem_3aa639a_05_12.md` | `CHANGELOG.md`, `docs/bao_cao_hau_kiem_3aa639a_05_12.md` | Kiem tra truc tiep trong diff tai lieu & live `/en/ads` |
| **C9** | Sua ngu phap so it tieng Anh `"1 scam report"` (thay vi `"1 scam reports"`) khi co dung 1 bao cao rui ro | `src/components/ShopRiskBanner.tsx`, `src/locales/vi.json`, `src/locales/en.json`, `scripts/tests/test_cart_risk_browser.mjs` | `test:post-fb59add-digital` (`F4`) + `docs/cart_risk_browser.log` (`CART_BROWSER_EXIT=0`) |

---

## 2. Trung Tam Cong Tac 7 Tinh Nang Hang So & 3 Tinh Nang Dot 1

1. **Migration D1 `0079_post_fb59add_and_digital_features_v1.sql` (`79/79` tren remote D1 `47webdanganh`)**:
   - Khoi tao 7 khoa `digital_feature.<key>` trong `system_settings` mac dinh TAT (`enabled: false, version: 1`).
   - Tao 7 bang moi: `digital_catalog_items`, `digital_offer_links`, `digital_watch_rules`, `digital_watch_notifications`, `digital_bundle_campaigns`, `digital_bundle_items`, `digital_bundle_quotes`.
   - Bo sung cot `bundle_campaign_id`, `bundle_quote_id` tren `seller_orders` va `lease_owner_token`, `voucher_released_at` tren `seller_core_payment_attempts`.
2. **Kien truc Cong Tac Quan Tri (`digital_feature_service.ts`, `/api/admin/digital-features/*`, `/api/digital/features`)**:
   - Doc truc tiep tu D1 (`bypassCache`), fail-closed `false` khi thieu/hong JSON hoac chua ho tro.
   - `PATCH /api/admin/digital-features/:key` yeu cau `expectedVersion`, cap nhat CAS + ghi `security_logs` (`DIGITAL_FEATURE_FLAG_UPDATED`) trong **1 `db.batch()`** duy nhat; tra `409 FEATURE_VERSION_CONFLICT` (+ trang thai moi nhat) khi xung dot dong thoi; khoa 4 tinh nang Dot 2 bang `409 FEATURE_NOT_IMPLEMENTED`.
   - Quyen RBAC tach biet theo **Rule 8**: `DIGITAL_FEATURES_READ` (GET) & `DIGITAL_FEATURES_MANAGE` (POST/PATCH), da dong bo `mission_service.ts` (`hasScope`, `ADMIN_DEFAULT_OPERATIONAL_SCOPES`) va `ApiKeysModule.tsx` (`ALL_API_SCOPES` + tai lieu Mau 14d).
   - Giao dien Admin `src/admin/modules/DigitalFeaturesModule.tsx` (`React.lazy` trong `AdminApp.tsx`, giu `AdminApp` o `591.30 KB < 600 KB`), bang `table-fixed w-full` tong 100% chuan Rule 9, du `useModalEscape` tren ca 3 modal.
3. **3 Tinh Nang Dot 1 Hoan Chinh (Backend + UI Lazy VI/EN)**:
   - **A. So sanh nguoi ban (`offer_compare`)**: `digital_offer_service.ts`, `GET /api/digital/catalog/:id/offers`, `OfferComparePanel.tsx` gan lazy vao `ProductDetailModal.tsx` (chi hien thi khi co BAT & co >= 2 shop duyet; tach rieng `Basic 7d` vs `VIP 7d`, `region`, `platform`, `duration_days` ≠ `warranty_hours`, loai shop `BLOCKED`, khu cong ton 2 lan cho reseller mirror, khong lo ma tho).
   - **B. San ma theo gia & ton kho (`digital_watch`)**: `digital_watch_service.ts`, `/api/digital/watch*`, `GET /api/seller/digital-watch-summary` (an danh 0 PII), hook su kien khi nap kho (`seller/products/[id]/codes.ts`) / sua gia (`seller/products/[id].ts`) + Pha 5 Cron (`billing-sweep.ts`, `limit=50`), `DigitalWatchModal.tsx` + tab San ma trong `WishlistDrawerModal.tsx` (xem/tam dung/xoa luon kha dung ke ca khi tat co).
   - **C. Combo tu chon (`pick_bundle`)**: `digital_bundle_service.ts`, `/api/seller/digital-bundles*`, `/api/digital/bundles*`, tich hop nguyen tu `bundle_quote_id` vao `POST /api/seller-orders/multi` (phan bo gia tung dong Hamilton chinh xac `SUM === total_payable_core`, chan cong don voucher, kiem doi gia `409 BUNDLE_QUOTE_STALE`, giu ma toan phan hoac hoan giu cho `409 BUNDLE_INSUFFICIENT_STOCK`, rao `NOT NULL` kiem co live luc chot don, don da tao van giao ma & hoan theo dong khi tat co sau do), `PickBundleModal.tsx` + `SellerDigitalBundlesPanel.tsx`.

---

## 3. Bang Chung Kiem Chung Thuc Te (Trich Tu Log Tho Tren `84465ed`)

| Cong / Kiem chung | Ket qua | Tep bang chung tho |
| --- | --- | --- |
| **Clean-Worktree 7-Gate** | `DIRTY_FILES=0` o ca **7/7 cong** (`cleanWorktree=true`, `sha=84465ed`) | `docs/release_verification_summary.json` |
| **TypeScript Pass 1 & 2** | `tscPass1`: `EXIT 0`; `tscPass2`: `1,610` loi (`delta = -2` so voi moc `1,612`; `0` loi moi o 49 tep sua/tao) | `docs/tsc_check_success.log`, `docs/tsc_full_check.log` |
| **Rule 10 Secrets & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n`: **`73/73` file PASS (`0` chuoi tieng Viet ghi cung)** | `docs/rule10_secrets_check.log`, `docs/i18n_check.log` |
| **Build & Lean Guard** | `9/9 PASS`: `AdminApp 591.30 KB (< 600 KB)`, `dist/_worker.js 6.92 MB (<= 10 MB)`, `dist/ 70.52 MB (<= 85 MB)` | `docs/build_success.log`, `docs/lean_check.log` |
| **Toan bo Test Suite (`npm test`)** | **`42/42` bo PASS (`166` checkmarks passed, `0` failed)**, gom `test:post-fb59add-digital` (`11/11 PASS`) & `test:pr2-d1-ci` (`23/23 PASS`) | `docs/test_suite_full.log` |
| **E2E Trinh duyet Cart Risk VI/EN** | `CART_BROWSER_EXIT=0` (xac nhan hien thi dung `"1 scam report"` so it tren ban EN) | `docs/cart_risk_browser.log` |
| **Trien khai D1 & Pages (`deploy:all`)** | Remote D1 `79/79` (`has_0079=true, digital_tables=7/7, digital_flags=7/7, attempt_lease_owner=true, so_bundle_cols=true`); `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=101`, `DEPLOY_ADMIN_UPLOADED=101`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` | `docs/deploy_all_84465ed.log` |
| **Live Production & 36 Policy Links** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=84465ed` ca 2 mien, D1 `9–11 ms` / `7–12 ms`, Queue `/health` `200`); `36/36` lien ket chinh sach `200 OK`, `moitStatus="NONE"` | `docs/verify_pages_release_84465ed.log`, `docs/verify_policy_links_84465ed.log` |
| **Live API Ground-Truth Audit** | `/api/stats`: `593` game / `14.370` tong / `12.026` active (`stale=false`); `/api/digital/features`: du 7 co `false` (`no-store`); `/api/digital/bundles` & `/catalog/test/offers`: `403 FEATURE_DISABLED`; `/api/admin/digital-features`: unauth `401`; Peer Market Pilot: `enabled=false, allow_create=false` | `docs/live_api_audit_84465ed.log` |
| **Trinh duyet thuc (Live + Chrome CDP)** | Live Storefront `/` (`1366×768`), `/en/` & `/en/ads` (`1280×720`), Admin (`1366×768`): `0px` tran ngang, `0` loi console, `/en/ads` hien thi dung placeholder EN; Chrome CDP kiem `DigitalFeaturesModule` o `1280×720` & `1366×768` (VI & EN): `0px` tran ngang (`1270<=1280`, `1356<=1366`), 7 cong tac (4 nut Dot 2 khoa), bam `Escape` dong modal cai dat sach se, `0` loi | `docs/admin_digital_ui_cdp_84465ed.log` |

---

## 4. Nhom Muc Thuoc Quyet Dinh Chu So Huu (Giu Nguyen Chua Tu Thay Doi)

Cac muc thuoc **Nhom B** trong danh sach tong hop van duoc giu nguyen dung hien trang van hanh, cho chu san quyet dinh khi san sang:
1. Bat thu nghiem tung cong tac trong 3 tinh nang Dot 1 (`offer_compare`, `digital_watch`, `pick_bundle`) truc tiep tai **Quan tri → Ban hang → Tinh nang hang so** (sau khi chuan bi nhom shop/SKU thu nghiem).
2. Cau hinh `GEMINI_API_KEY`, dat `CRON_SECRET` trong GitHub Actions Secrets, nang quyen token D1 cho CI (`7403`), va cac hang muc van hanh/doi tac ngoai (`MOIT` ho so BCT `online.gov.vn`, MoMo relay, cau hinh giao dien tung shop, tai khoan `tomar@synqp.com`, xoay mat khau `B11`).
