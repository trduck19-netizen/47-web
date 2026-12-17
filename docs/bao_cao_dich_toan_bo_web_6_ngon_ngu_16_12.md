# Bao Cao Trien Khai & Nghiem Thu: Dich 100% Toan Bo Website Universal Mall Sang Du 6 Ngon Ngu (`en, zh, th, vi, lo, ru`) — Ngay 16/12/2026

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuan bao cao 6 muc (`AGENTS.md §2`) & Trich xuat tu dong khong chep tay (`Rule 14`)**  
> **Release SHA:** `3aff5cee` (`3851c433` → `49e0e26` → `1408bcfb` → `818be2a4` → `3aff5cee`)  
> **Trang thai Live:** Da deploy dong bo `universal-mall-shop.pages.dev` (`8fbff2ab`) va `admin-universal-mall.pages.dev` (`d6140f86`), D1 giu nguyen `105/105` migrations (`\$0` chi phi Cloudflare — Rule 15), bao toan `Pine Game Store` (`ACTIVE`).

---

## 1. Nguyen Nhan Goc Re & Muc Tieu Pham Vi
Truoc dot trien khai nay, he thong da ngon ngu cua san ton tai 3 nut co chai kien truc va do phu:
1. **Cham tran kich thuoc chunk tu dien goc (`th-DULTDiyG.js = 648.50 / 650.00 KiB`)**: Chi con du `1.50 KiB` truoc gioi han `650 KiB`/chunk cua Vite, khong the nap them hon `8,600` khoa dich moi vao `src/locales/*.json`; dong thoi `33` bo test cu doc truc tiep `src/locales/vi.json` (`>= 5,618` la) nen khong the cat xoa khoa nen.
2. **Khoa cung 2 ngon ngu VI/EN o Edge SSR, Kenh Nguoi Ban & Cong Quan Tri**: `functions/_worker.ts`, `index.html`, `sellerPortalTheme.ts`, `LanguageSelector.tsx`, `SellerPortalTopbar.tsx`, `d1_billing_guard_service.ts` va `edge_rate_limit_service.ts` chuyen huong 302 hoac gioi han `/{zh,th,lo,ru}/{admin,seller}` ve EN/VI, va thieu SSR 6 ngon ngu cho `/{lang}/gian-hang/<slug>`, trang `503` Kill Switch va JSON `429` Rate Limit.
3. **No da ngon ngu dien rong (`3,277` vi pham `i18n-baseline` tren `61` tep + `1,320` ternary `isEn ?` + `326` ham `tr(vi, en)` + `70` `t('...', 'VI')` fallback)**: Kenh Nguoi Ban (`25` tep, `17` tab), Web Khach/Phap ly (`58` tep) va Cong Quan Tri Admin (`72` tep UI, `31+` mo-dun) con chuoi tieng Viet ghi cung va nhanh nhi phan VI/EN.

---

## 2. Danh Sach Tep Da Sua & Kien Truc Trien Khai (4 Dot)

### Dot 1 (`3851c433`) — Kien Truc Goi Tu Dien Phan Khu Tai Luoi, Mo Khoa 6 Ngon Ngu Edge SSR/503/429 & Trang Gian Hang Cong Khai
- **Tu dien phan khu tai luoi (`src/context/LanguageContext.tsx`, `scripts/check-locale-parity.mjs`, `src/locales/packs/*-{en,zh,th,vi,lo,ru}.json`)**: Giu nguyen `100%` `6,729 × 6` khoa nen tai `src/locales/*.json` (`0` byte tang cho `th-DULTDiyG.js = 648.50 KiB`), tach toan bo khoa moi vao **6 goi phan khu luoi** (`storefront`, `seller`, `admin-core`, `admin-growth`, `admin-ops`, `admin-ops-b`) qua `import.meta.glob('../locales/packs/*.json')`, `resolveRequiredDomainPacks()` va `ensureDomainLocalePacks()`.
- **Edge SSR, `503` Kill Switch & `429` Rate Limit 6 ngon ngu (`functions/services/ssr_i18n_service.ts`, `functions/_worker.ts`, `functions/routes/seo_entity_resolvers.ts`, `functions/services/d1_billing_guard_service.ts`, `functions/services/edge_rate_limit_service.ts`, `index.html`)**: Bo 302 ep ve EN/VI; ho tro truc tiep `200 OK` kem `<html lang>`, `Content-Language` BCP-47 va `<title>` ban dia cho ca `/{lang}/admin`, `/{lang}/seller`, `/{lang}/gian-hang/<slug>` (6 ngon ngu); bao toan 301 giu tien to ngon ngu cho `/{lang}/ban-hang` & `/{lang}/seller-center`; mien tru `/{lang}/admin` cho du 6 ngon ngu trong Kill Switch `503`; giam `functions/_worker.ts` xuong **`3,536` dong** (`<= 3,600`).
- **Bo chuyen ngon ngu & Trang Gian Hang Cong Khai (`src/components/LanguageSelector.tsx`, `SellerPortalTopbar.tsx`, `SellerOnboardingLanding.tsx`, `SellerPortalApp.tsx`, `AdminApp.tsx`, `sellerPortalTheme.ts`, `storefrontMultilangText.ts`, `PublicStoreView.tsx`)**: Mo khoa du 6 ngon ngu tren Admin & Seller; dung `t('storefrontThemes.<id>')` va `formatCurrency(...)` tren `PublicStoreView.tsx`.

### Dot 2 (`49e0e26`) — 100% Kenh Nguoi Ban (`25` tep, `17` tab)
- Dich tron ven `SellerCenterView.tsx` (`224` khoa, `-71` loi TS, `0` `t('...', 'VI')`), `SellerDealHunterManager.tsx` (`141` khoa, bo hoan toan ham `tr(vi, en)`), cung `15` bang dieu khien phu (`SellerPortalApp`, `SellerProductEditorModal`, `SellerStorefrontStudio`, `SellerAlipayPanel`, `SellerCryptoPanel`, `SellerMomoPanel`, `SellerTelegramBotManager`, `SellerDigitalBundlesPanel`, `SellerSepayManager`, `SellerPortalSidebar`, `SellerAffiliateManager`, `SellerDailyBillingManager`, `SellerMessagesTab`, `SellerPromoExtensionPanel`, `SellerSponsoredManager`, `SellerSaasProCard`).
- Gop **`465` khoa × `6` ngon ngu** vao `src/locales/packs/seller-{lang}.json` (`seller-th.json = 43.6 KiB << 650 KiB`) va khoa toan bo `25/25` tep vao `STRICT_NO_TERNARY_FILES` trong `scripts/check-hardcoded-i18n.cjs`.

### Dot 3 (`1408bcfb`) — 100% Web Khach, Phap Ly & Tien Ich (`58` tep)
- Xoa sach **100% (`25/25`) tep no `i18n-baseline` cua Web Khach** (`GiveawaysView`, `MyReceivedCodesModal`, `GrowthCenterModal`, `UtilitiesView`, `EmailSubscriptionModal`, `PlatformSolutionsView` ×2, `MissionDetailModal`, `DownloadAppModal`, `AdminView`, `AllUpcomingGamesModal`, `GameEventsList`, `GameDownloadSection`, `LuckyWheelSection`, `TelegramView`, `TodayCodesView`, `MissionsView`, `ShareModal`, `StorefrontView`, `CodePlaygroundModal`, `SubmitCodeModal`, `BookmarkDrawer`, `ProductModal`, `TelegramHomeBanner`, `EventCountdownBadge`).
- Hoan thien 6 ngon ngu tren `UniversalMallView`, `MallFooter`, `MarketingNotificationToast`, `StoreView`, `PeerMarketView`, `PeerOfferChatCard`, `SponsoredAdsPortalView`, `SupportCenterView`, `LegalDocumentShell`, `LanguageSeoHead`, `TurnstileWidget`, `NewsDetailModal`, `ProductCheckoutModal`, `UserWalletModal`, `ErrorBoundary`, `appRoutingHelpers.ts` va `src/App.tsx` (**`1,493` dong `<= 1,500`**).
- Gop **`1,206` khoa × `6` ngon ngu** vao `src/locales/packs/storefront-{lang}.json` (`storefront-th.json = 123.1 KiB << 650 KiB`).

### Dot 4A (`818be2a4` + `3aff5cee`) — 100% Cong Quan Tri Admin (`72` tep UI, `31+` mo-dun), Ratchet `0/0` & Suite `#104`
- Dich sach toan bo **81/81** tep `.tsx` trong `src/admin/**` (khung `AdminApp`, `AdminTopbar`, `AdminSidebar`, `AdminLayout`, `AdminLoginGuard`, `Dashboard`, `Orders`, `Members`, `SellerModeration`, `Products`, `Wallet`, `SePay`, `CodeInventory`, `ApiKeys` giu nguyen `ALL_API_SCOPES` 89 quyen & Rule 10, `AdminDealHunter` xoa sach `194` `tr()`, `Marketing`, `FloatingNotification`, `PlatformLeads`, `Growth`, `Telegram`, `FirstPurchase`, `EmailNotification`, `Translations`, `Crawler`, `News`, `PrivateCodes`, `UpcomingGames`, `ContentCMS`, `EventScheduler`, `Utilities`, `Missions`, `Games`, `AdminGameEvents`, `GiftcodesModeration`, `FreeCodes`, cung toan bo UI primitives & modals).
- Gop **`6,944` khoa × `6` ngon ngu** chia can bang vao 4 goi luoi:
  - `admin-core-{lang}.json`: `1,675` khoa (`th = 158.5 KiB`)
  - `admin-growth-{lang}.json`: `2,033` khoa (`th = 228.6 KiB`)
  - `admin-ops-{lang}.json`: `1,724` khoa (`th = 170.6 KiB`)
  - `admin-ops-b-{lang}.json`: `1,512` khoa (`th = 142.8 KiB`)
- Khoa `178/178` tep `IN_SCOPE_UI_FILES`, siet **`scripts/i18n-baseline.json`: `3,277 → 0` vi pham (`0` tep con no tren toan bo `201/201` tep giao dien)**, siet **`scripts/tsc-baseline.json`: `1,311 → 1,224` (`-87` loi TS)**, bo sung **Suite `#104`** (`scripts/tests/test_full_site_6_lang_i18n_16_12.ts`, `7/7 PASS`) va cap nhat `11` kiem thu chuoi nguon cu (`3aff5cee`).

---

## 3. Kiem Thu Da Chay
1. **10-Gate Clean-Worktree Release Verification** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`): `tscPass1`, `tscPass2` + Per-File Auto-Ratchet, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, toan bo `104/104` bo kiem thu (`run-smart-tests.mjs --all`), `test:cart-risk-browser`, `check:report-integrity`, `check:utf8-logs`.
2. **Build-Once Dual-Pages Deploy** (`node scripts/deploy-all.mjs --use-verified-dist=dist --manifest=.verified-dist-manifest.json`, OAuth cuc bo, `DIRTY_PRE=0`, `DIRTY_POST=0`, xac minh D1 `105/105`).
3. **Live HTTP Probes & Policy Links** (`scripts/run-live-security-probes.mjs`, `scripts/verify-policy-links.mjs`).
4. **Live 6-Language Edge SSR & Headless Chromium CDP Visual QA** (du phong minh bach cho `chrome-devtools` MCP chua gan phien theo `GEMINI.md §1`): ma tran `24` URL SSR 6 ngon ngu + `28` luot truy cap truc quan `Desktop 1366×768` & `Mobile 390×844` + thao tac that doi ngon ngu `/seller (en)` → `/th/seller (th)` kem **F5 reload** + chup `6` anh bang chung WebP `<= 350 KiB`.

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu JSON/Log Trong Repo)

| Hang Muc Kiem Chung | Ket Qua Do Thuc Te (`3aff5cee`) | Tep Bang Chung Trong Repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10` PASS** (`0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/release_metrics_3aff5cee.json`](release_metrics_3aff5cee.json) |
| **Toan Bo Bo Kiem Thu (`npm test`)** | **`104/104` suites PASS** (`536 ✅ + 22 ✓ = 558` markers, `0` failed; gom **Suite `#104`** `7/7`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cong `check:i18n` & Baseline Ratchet** | **`0/0` vi pham** (`3,277 → 0`, `IN_SCOPE 178/178`, toan san `201/201`, `0` tep con no) | [`docs/i18n_check.log`](i18n_check.log) · [`scripts/i18n-baseline.json`](../scripts/i18n-baseline.json) |
| **Cong `check:locale-parity`** | **PASS `6/6` ngon ngu** (`6,729 × 6` nen + `6` goi phan khu × `6` = **`+8,630+` khoa moi**, `0` thieu/rong/lech placeholder) | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **TypeScript Auto-Ratchet (`tscPass1`/`2`)** | `tscPass1=0`; `tscPass2=1,224 <= 1,224` (**`-87` loi so voi `1,311`**, `-377` vs `1,601`, `perFileDiffZeroPassed=true`, `85` tep doi) | [`docs/tsc_ratchet_3aff5cee.log`](tsc_ratchet_3aff5cee.log) |
| **Ngan Sach Kich Thuoc (`Lean`)** | `AdminApp-DJIOfePd.js = 236.13 KiB` (margin `363.87 KiB`), `index = 180.97 KiB`, `th-DULTDiyG.js = 648.50 KiB < 650 KiB`, `_worker.js = 8.41 MiB <= 10.00 MB`, `dist = 2,646` tep (`79.11 MiB`), `leanMatchesDeployExact = true` | [`docs/lean_check.log`](lean_check.log) · [`docs/release_metrics_3aff5cee.json`](release_metrics_3aff5cee.json) |
| **Bao Mat Rule 10 & Log UTF-8** | `rule10 = 0`; `utf8LogGuard = PASS` (`300/300` gate, `306/306` monitored, `18/18` strict hygiene, `failed=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) · [`docs/log_hygiene_3aff5cee.log`](log_hygiene_3aff5cee.log) |
| **Deploy Dong Bo 2 Du An Pages** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `D1 105/105`, Shop `8fbff2ab` (`177` files) & Admin `d6140f86` (`177` files) | [`docs/deploy_all_3aff5cee.log`](deploy_all_3aff5cee.log) |
| **Live Security & Policy Probes** | `PROBES_PASSED=8/8`, `PROBES_FAILED=0`; `verify-policy-links`: **`36/36 HTTP 200 OK`**, `Failures=0` | [`docs/live_security_probes_3aff5cee.log`](live_security_probes_3aff5cee.log) · [`docs/live_policy_links_3aff5cee.log`](live_policy_links_3aff5cee.log) |
| **Live 6-Lang SSR + Chromium CDP** | SSR **`24/24 OK`**; CDP **`28/28 PASS`** (`1366×768` & `390×844`: `overflowPx=0`, `brokenImgs=0`, `console/page/net errors=0`, chuyen `/seller → /th/seller` + **F5** giu nguyen `th`) + `6` anh WebP (`22.7–65.4 KiB`) | [`docs/visual_evidence/i18n_6lang_full_16_12/live_6lang_cdp_qa_3aff5cee.log`](visual_evidence/i18n_6lang_full_16_12/live_6lang_cdp_qa_3aff5cee.log) |

> **Luu y pham vi kiem tra (`GEMINI.md §1` & `Rule 14`):** Phien chay khong gan MCP `chrome-devtools`, nen kiem chung truc quan live duoc thuc hien bang **Headless Chromium CDP that** tren production (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`). Cac anh WebP kiem chung luu tai [`docs/visual_evidence/i18n_6lang_full_16_12/`](visual_evidence/i18n_6lang_full_16_12/): `home_th_desktop.webp` (`65.4 KiB`), `store_pine_zh_desktop.webp` (`42.6 KiB`), `store_pine_lo_desktop.webp` (`49.2 KiB`), `seller_th_desktop.webp` (`50.2 KiB`), `admin_ru_desktop.webp` (`22.7 KiB`), `home_ru_mobile.webp` (`37.9 KiB`). Rieng du lieu UGC do chu shop tu nhap trong D1 (nhu ten/mo ta san pham cua `Pine Game Store`) duoc giu nguyen ven theo thiet ke (khong tu dong sua DB that).

---

## 5. Commit IDs
- Dot 1 (Kien truc goi phan khu + Edge SSR/503/429 + Public Storefront): `3851c433`
- Dot 2 (100% Kenh Nguoi Ban — `25` tep, `465` khoa × `6`): `49e0e26`
- Dot 3 (100% Web Khach, Phap ly & Tien ich — `58` tep, `1,206` khoa × `6`): `1408bcfb`
- Dot 4A (100% Cong Quan Tri Admin — `72` tep, `6,944` khoa × `6`, `i18n 3,277→0`, `tsc 1,311→1,224`, Suite `#104`): `818be2a4`
- Dong bo 11 kiem thu nguon cu sang goi 6 ngon ngu (Release SHA da deploy): `3aff5cee`

---

## 6. Lenh Khoi Phuc (`Rollback`)
Vi dot trien khai khong co migration D1 moi (`105/105` khong doi), hoan tac an toan 100% bang `git revert` chuoi 5 commit ma nguon (cam `git reset --hard`) va deploy lai tu ban sach:
```bash
git revert --no-commit 3aff5cee 818be2a4 1408bcfb 49e0e26 3851c433
git commit -m "revert(i18n): rollback full-site 6-language waves 1-4A to pre-3851c433"
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist=dist --manifest=.verified-dist-manifest.json
```
Hoac khoi phuc tuc thi tren Cloudflare Pages Dashboard → **Deployments** → **Rollback** ve ban `43a58c65` (`5553d279` Shop / `855054bb` Admin).
