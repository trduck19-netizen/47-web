# Release Report Package 1 — Expanding Storefront to 6 Lazy-Loaded Languages (`vi`, `en`, `zh`, `lo`, `th`, `ru`) & Multilingual Edge SSR (08/12/2026)

> **Deployed Source SHA:** `55979bb` (`55979bb88051b4922e2b5c261b8a4a943a613b1a`, commit chain `052ea69 → 55979bb`)  
> **Live Production Domains:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (`c0c1a92b`) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (`5fa7bf36`)  
> **Preserved Boundaries:** `0` new D1 migrations (`schema_migrations = 81/81`), `0` edits to `apps/scamer/**`, keeping Admin Portal (`src/admin/**`) in standard bilingual `vi`/`en` and keeping Seller Center in bilingual `vi`/`en` (language scope; `src/components/seller/PublicStoreView.tsx` only updates the public Storefront view for 6 languages), preserving `key_system_master`, Cloudflare Secrets, live demo data, `7/7` Digital flags OFF, and P2P Pilot OFF.
> **Erratum (Post-`55979bb` Audit):** On build `55979bb`, `index.html:196-200` still retained 3 `<link>` tags loading Google Fonts (`Inter` + `Noto Sans Thai`) that had not yet been completely removed — resolved conclusively (removing all Google Fonts `<link>` tags and tightening CSP in `public/_headers` + `html_security_headers.ts`) in the post-`55979bb` audit round.

---

## 1. Root Cause & Architectural Goals

1. **Binary `VI/EN` assumption on Storefront & risk of URL overwrite back to `/`:**
   - Multiple storefront components and routing flows (`src/App.tsx`, `src/context/LanguageContext.tsx`, `UniversalMallView.tsx`, `StoreView.tsx`, `PublicStoreView.tsx`, `ProductDetailModal.tsx`, `MallFooter.tsx`, `AuthModal.tsx`, `UserWalletModal.tsx`, `CyberLoader.tsx`, `PickBundleModal.tsx`, `MarketingNotificationToast.tsx`) previously relied on binary `language === 'en'` / `isEn ? ... : ...` checks, causing new international languages to fall back to Vietnamese or having `resolveSyncedUrlForLanguage` / `handlePopState` strip `/zh/`, `/lo/`, `/th/`, `/ru/` prefixes back to `/`.
2. **Lean Budget Constraint (`Lean Guard <= 650 KB/chunk`) & Zero External Font CSP:**
   - Statically importing 4 additional `5,276`-key dictionaries (`zh.json`, `lo.json`, `th.json`, `ru.json`) into the initial bundle would bloat `index-*.js` past the `650 KB` cap. Only `vi.json` remains static (`0ms` for `/`), while all 5 non-default locales (`en, zh, lo, th, ru`) split into independent lazy-loaded chunks alongside native system font stacks (Noto/PingFang/Microsoft YaHei/Leelawadee/Saysettha) without Google Fonts to comply with `public/_headers` & `html_security_headers.ts` CSP.

---

## 2. Modified & Added Files (`27` Code Files + `1` Ratchet Baseline)

### A. Multilingual Core, URL Routing & Cloudflare Edge SSR (`10` files)
- [`src/i18n/config.ts`](../src/i18n/config.ts): Enabled 6 languages `vi`, `en`, `zh` (`中文`, 🇨🇳), `lo` (`ລາວ`, 🇱🇦), `th` (`ไทย`, 🇹🇭), `ru` (`Русский`, 🇷🇺); kept `ja, ko, id, ms, ph, fr` as `coming_soon`; exported `NON_DEFAULT_ACTIVE_CODES` & `LANG_PREFIX_REGEX`.
- [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx): Kept `vi.json` static, moved `en, zh, lo, th, ru` to `import.meta.glob('../locales/*.json')` (with synchronous `process.getBuiltinModule('node:fs')` loading in Node `tsx` for 100% compatibility with existing unit tests, URL-driven auto-loading on browser boot, and `preloadLocale(code)` export), and updated `resolveSyncedUrlForLanguage`, `safeClearStaleEnglishStorage`, and `applyDocumentLocaleGuard` (`nextLang !== 'vi'`).
- [`src/utils/formatUtils.ts`](../src/utils/formatUtils.ts): Standardized BCP-47 locales (`vi-VN`, `en-US`, `zh-CN`, `lo-LA`, `th-TH`, `ru-RU`), formatted `VND` for international locales, and anchored timestamps to `Asia/Ho_Chi_Minh (GMT+7)`.
- [`src/App.tsx`](../src/App.tsx): Extended `stripLangPrefix`, `withLangPrefix`, `getPathForMallSubView` (`/quang-cao` for `vi` vs `/{lang}/ads` for the 5 international locales; preserved `/seller` & `/en/seller` for Seller Center), and `handlePopState` preserving 100% of `/{zh,lo,th,ru}/*` prefixes on `F5` / Back / Forward.
- [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx): Isolated `variant="admin"` to `['vi', 'en']` only; Storefront displays all 6 languages with `preloadLocale` on hover/focus.
- [`src/components/seo/LanguageSeoHead.tsx`](../src/components/seo/LanguageSeoHead.tsx), [`index.html`](../index.html), [`src/index.css`](../src/index.css): Anti-FOUC boot script for `en|zh|lo|th|ru`, canonical tag + `7` `hreflang` links (`vi, en, zh, lo, th, ru, x-default`), and system font stacks for Thai/Lao/Chinese/Cyrillic scripts.
- [`functions/_worker.ts`](../functions/_worker.ts): Extended `isDynamicShellPath` & `renderSeoHtml` for `/zh/*`, `/lo/*`, `/th/*`, `/ru/*` (excluding `/{lang}/admin*`, `/{lang}/seller*`, `/{lang}/ban-hang*`, `/{lang}/seller-center*`, `/api/*`, static assets), returning accurate `Content-Language`, `<html lang="...">`, `translate="no"`, `og:locale`, and all `7/7` `hreflang` tags.
- [`scripts/check-locale-parity.mjs`](../scripts/check-locale-parity.mjs) *(new)*: Automated checker enforcing UTF-8 without BOM, `100%` leaf-key symmetry, zero empty values, and `100%` `{placeholder}` parity against `vi.json`.

### B. 6-Language Dictionaries (`5,276/5,276` Keys), Storefront UI & Tests (`17` files)
- [`src/locales/zh.json`](../src/locales/zh.json) *(new)*, [`src/locales/lo.json`](../src/locales/lo.json) *(new)*, [`src/locales/ru.json`](../src/locales/ru.json) *(new)*, [`src/locales/th.json`](../src/locales/th.json): Achieved `5,276/5,276` symmetric leaf keys matching `vi.json` & `en.json` (`0` missing/extra/empty keys, `0` `{placeholder}` mismatches).
- [`src/i18n/storefrontMultilangText.ts`](../src/i18n/storefrontMultilangText.ts) *(new)* & `10` Storefront components ([`UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`StoreView.tsx`](../src/components/StoreView.tsx), [`PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx), [`ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`MallFooter.tsx`](../src/components/mall/MallFooter.tsx), [`AuthModal.tsx`](../src/components/AuthModal.tsx), [`UserWalletModal.tsx`](../src/components/UserWalletModal.tsx), [`CyberLoader.tsx`](../src/components/CyberLoader.tsx), [`PickBundleModal.tsx`](../src/components/digital/PickBundleModal.tsx), [`MarketingNotificationToast.tsx`](../src/components/MarketingNotificationToast.tsx)): Eliminated binary `isEn` traps, prevented horizontal overflow on Cyrillic/Thai/Lao text (`min-w-0`, `truncate`), and preserved 100% backward compatibility with regression tests.
- [`scripts/tests/test_storefront_6_languages.ts`](../scripts/tests/test_storefront_6_languages.ts) *(new — Suite `#61`)*, [`package.json`](../package.json), [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json): Registered `check:locale-parity` & `test:6lang` in `npm test` (`61` suites) and ratcheted TypeScript ceiling `1,568 → 1,566`.

---

## 3. Tests Executed & Observed Results (Auto-Extracted From `docs/release_metrics_55979bb.json`)

### A. 8-Gate `Clean-Worktree` Verification ([`docs/release_verification_summary.json`](release_verification_summary.json) — `8/8 PASS`, `dirtyFiles = 0`, `0 skipped`)
1. **Gate 1 — `tscPass1` (`tsconfig.homepage.json`):** `exitCode = 0` ([`docs/tsc_check_success.log`](tsc_check_success.log)).
2. **Gate 2 — `tscPass2` (`tsconfig.json` + Per-File Diff-Zero):** `totalErrors = 1,566 <= 1,601` (`delta = -35` vs `1,601` ceiling, `effectiveMaxTotal = 1,568`, `checkedChangedTsFiles = 30`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`, ratcheted `scripts/tsc-baseline.json` down to **`1,566`** — [`docs/tsc_full_check.log`](tsc_full_check.log)).
3. **Gate 3 — `check:rule10` (Secret Scan):** `exitCode = 0`, `TOTAL_VIOLATIONS = 0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log)).
4. **Gate 4 — `check:i18n` & `check:locale-parity`:** `exitCode = 0` (`77/77` UI files with `0` hardcoded Vietnamese strings; `6/6` languages `vi, en, zh, lo, th, ru` at `5,276/5,276` leaf keys, `0` `{placeholder}` mismatches — [`docs/i18n_check.log`](i18n_check.log)).
5. **Gate 5 — `check:lean` (Lean Budgets & Build-Once Parity):** `exitCode = 0`, **`leanMatchesDeployExact = true`** ([`docs/lean_check.log`](lean_check.log)):
   - Entry `index-CvRgLMVl.js`: **`158.22 KiB`** (`162,019 B < 650 KiB`).
   - Admin `AdminApp-C3_tf64u.js`: **`246.91 KiB`** (`252,840 B < 600 KiB`, headroom **`353.09 KiB` / `361,560 B`**, SHA-256 `99e69d43b4ea897d...`).
   - 6 split locale chunks (`100% <= 650 KB`): `zh-B25V3LXU.js` (`243.61 KiB` / `249,461 B`), `locale-en-B1CDkmW9.js` (`246.86 KiB` / `252,785 B`), `locale-vi-5Jaf-5Jf.js` (`295.31 KiB` / `302,398 B`), `ru-DIMRKfGN.js` (`434.83 KiB` / `445,263 B`), `lo-DPr1mqeX.js` (`497.49 KiB` / `509,429 B`), `th-0R66MyNN.js` (`522.11 KiB` / `534,638 B`).
   - Edge Worker `dist/_worker.js`: **`7.5 MiB`** (`7,859,730 B <= 10 MiB`, SHA-256 `ff6f057fa19eb75e...`).
   - Total `dist/` bundle: **`2,587` files / `73.49 MiB`** (`77,059,915 B <= 85 MiB`), manifest digest `f85d566c03cf94275eb455a00e7839a710a6cbb2270b23bdb9fd4a56f737a3f5`.
6. **Gate 6 — `npm test` (All 61 Regression Test Suites):** **`61/61` suites PASS** (`296` `✅` + `22` `✓` = **`318` pass markers**, `0` failed, including **Suite `#61`** `test_storefront_6_languages.ts` `7/7 PASS` — [`docs/test_suite_full.log`](test_suite_full.log)).
7. **Gate 7 — `test:cart-risk-browser` (Real Chromium):** `exitCode = 0` ([`docs/cart_risk_browser.log`](cart_risk_browser.log)).
8. **Gate 8 — `utf8LogGuard`:** `exitCode = 0` (`9/9` scratch logs & `116/116` deploy logs UTF-8 without BOM — [`docs/utf8_log_guard.log`](utf8_log_guard.log)).

### B. Dual-Pages Deploy & Live 6-Language Verification (SSR + Policy + Chrome CDP WebP)
- **Verified Dist Deployment ([`docs/deploy_all_55979bb.log`](deploy_all_55979bb.log)):** `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,587/2,587`), `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), `DEPLOY_SHOP_UPLOADED=116` (`https://c0c1a92b.universal-mall-shop.pages.dev`), `DEPLOY_ADMIN_UPLOADED=116` (`https://5fa7bf36.admin-universal-mall.pages.dev`), `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Production Domain & Policy Verification ([`docs/verify_pages_release_55979bb.log`](verify_pages_release_55979bb.log), [`docs/verify_policy_links_55979bb.log`](verify_policy_links_55979bb.log)):** `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=55979bb` on both domains, `shop_d1_ms: 10–16 ms [12,11,12,10,16]`, `admin_d1_ms: 14–22 ms [21,22,20,15,14]`, Queue Worker `/health` `200 OK`); `36/36` policy & footer routes returned `HTTP 200 OK` (`X-Build-Id=55979bb`), `/sitemap.xml` includes all `14/14` policy URLs.
- **Live 6-Language Edge SSR Verification ([`docs/live_6lang_ssr_verify_55979bb.log`](live_6lang_ssr_verify_55979bb.log)):** **`12/12 PASS`** (`LIVE_6LANG_SSR_VERIFY_EXIT=0`) across `/`, `/en/`, `/zh/`, `/lo/`, `/th/`, `/ru/`, `/zh/store`, `/lo/store`, `/th/store`, `/ru/store`, `/ru/dieu-khoan`, `/th/ads` — all returned `HTTP 200`, `X-Build-Id=55979bb`, accurate `Content-Language`, `<html lang="...">`, `translate="no"` on the 5 non-`vi` locales, accurate `og:locale`, and all `7/7` `hreflang` tags (`vi, en, zh, lo, th, ru, x-default`).
- **Live Headless Chrome CDP Visual QA ([`docs/visual_cdp_6lang_live_55979bb.log`](visual_cdp_6lang_live_55979bb.log)):** **`15/15 PASS`** (`VISUAL_CDP_6LANG_LIVE_EXIT=0`) across both Desktop `1366×768` and Mobile `390×844` on `/`, `/en/`, `/zh/`, `/lo/`, `/th/`, `/ru/`, `/ru/store` plus `F5` reload test on `/ru/store`: **`overflowPx = 0`** on every screen, **`0` broken images**, **`0` console/CSP errors**, archiving `9` compressed WebP screenshots (`14.46–69.29 KiB <= 350 KB`) in [`docs/visual_evidence/goi1_6lang_08_12/`](visual_evidence/goi1_6lang_08_12/).

---

## 4. Safe Rollback Command

```bash
git revert --no-edit 55979bb 052ea69
node scripts/run-release-verification.mjs --clean-worktree --out-dir=scratch/verify_rb --export-dist=dist --manifest-out=.verified-dist-manifest.json
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json"
```
