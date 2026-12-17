# Bao Cao Trien Khai & Kiem Chung: Module Hoa `functions/_worker.ts`, `src/App.tsx`, Bo Sung `README.md` & Siet TSC Ratchet (`1,543 → 1,453`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien (UTC+7)**: `13/12/2026`
- **Commit code da xac minh & trien khai**: `3f8133c0` (`3f8133c0287b49fe600af3e1bbbee3811ad63cb5`, gom `be0cda2b` tren nen `3a206b65` + va hau kiem `3f8133c0`)
- **D1 Database**: `47webdanganh` (`92/92` migrations — khong thay doi DDL, giu nguyen `92/92`)
- **Mien trien khai truc tiep**:
  - Storefront (`universal-mall-shop`): `https://universal-mall-shop.pages.dev` (Deployment moi: `https://ae4b4760.universal-mall-shop.pages.dev`)
  - Admin Console (`admin-universal-mall`): `https://admin-universal-mall.pages.dev` (Deployment moi: `https://044069d4.admin-universal-mall.pages.dev`)

---

## 1. Bang Doi Chieu Truoc / Sau & Thay Doi Kien Truc

| Hang muc | Truoc (`49b93fde`) | Sau (`3f8133c0`) | Ghi chu ky thuat |
|---|---:|---:|---|
| `functions/_worker.ts` (dong `wc -l` / `split`) | `6,837` / `6,838` | **`3,567`** / `3,568` | Giam `-3,270` dong (`-47.8%`), `<= 3,600` dong |
| `functions/_worker.ts` (loi TypeScript) | `128` | **`61`** | Giam `-67` loi TS; `0` loi TS tren ca 7 tep `functions/routes/*.ts` |
| `src/App.tsx` (dong `wc -l` / `split`) | `2,560` / `2,561` | **`1,490`** / `1,491` | Giam `-1,070` dong (`-41.8%`), `<= 1,500` dong |
| `src/App.tsx` (loi TypeScript) | `23` | **`0`** | Giam sach ve `0` loi TS; `0` loi TS tren ca 4 module `src/` moi |
| Tong loi TypeScript toan repo (`tsc --noEmit`) | `1,543` (`163` tep) | **`1,453`** (`162` tep) | Siet mot chieu `-90` loi (`scripts/tsc-baseline.json`) |
| `README.md` tai goc repository | Chua co | **`103`** dong (`104` `split`) | UTF-8 khong BOM, `0` secret, `0` ID tai nguyen Cloudflare |
| Bo test tu dong (`npm test`) | `81` suites | **`82`** suites | Sua idempotency Suite `#81` (`92/92`), them Suite `#82`, va Suite `#62` |

### Chi tiet cac module tach moi (`0` loi TS tren 100% tep tao moi)
1. **7 Route/SEO modules Edge Worker (`functions/routes/*.ts`)**:
   - `route_types.ts` (`77`), `sitemap_routes.ts` (`578`), `game_icon_routes.ts` (`161`), `seller_portal_routes.ts` (`462`), `seller_gateways_routes.ts` (`594`), `customer_experience_routes.ts` (`423`), `seo_entity_resolvers.ts` (`1,358`).
   - Giu nguyen tuyet doi thu tu middleware (`Dotfile → D1_GUARD_KV → /manifest.json → /robots.txt → Edge Rate Limit → /api/health → /api/sync* → /api/auth/* → specific-before-wildcard`), moi sub-router tra `Promise<Response | null>` (`null` khi khong khop), bao toan `216/216` hop dong 405 & `63/63` nhanh SEO.
2. **4 Frontend modules (`src/`) & i18n guard**:
   - `src/utils/appRoutingHelpers.ts` (`658`, giu `export type { SharePayload }` tai `src/App.tsx`), `src/hooks/useAppDataBootstrap.ts` (`399`), `src/hooks/useAppShareAndBookmarks.ts` (`117`), `src/components/app/AppSecondaryModals.tsx` (`544`, giu 17/17 `lazyWithRetry`, dang ky vao `IN_SCOPE_UI_FILES` `96/96` cua `scripts/check-hardcoded-i18n.cjs`).
   - Bao toan 100% React Hooks phia tren early-return (`check:hooks` `HOOK_AFTER_RETURN_COUNT=0`), 3 loi goi `useModalEscape`, va thu tu `<ProductDetailModal>` truoc `<SimilarProductsModal>`.
3. **Suite `#81`, Suite `#82`, Suite `#62` & `README.md`**:
   - Suite `#81` (`scripts/tests/test_intershop_affiliate_direct_settlement.ts`): kiem tra `PRAGMA table_info` truoc khi ap `0092`, bo qua `ALTER TABLE` da ton tai trong `schema/d1_prod_schema.sql` (`92/92`) nhung van chay seed `wcg_marketplace_config_v1` va kiem marker DDL/index (`8/8 PASS`).
   - Suite `#82` (`scripts/tests/test_worker_app_modularization_and_readme.ts`, `421` dong, `4/4 PASS`): kiem tra nguong dong, wiring 7+4 module, `SharePayload`, `check-hardcoded-i18n.cjs`, runtime `worker.fetch` tren `node:sqlite` + `d1_prod_schema.sql`, va `README.md`.
   - Suite `#62` (`scripts/tests/test_post_55979bb_full_closure.ts`): gop `CHANGELOG.md` + `docs/archive/CHANGELOG_ARCHIVE_2026.md` khi kiem nhan `"guardrails"` cua `#576`.

---

## 2. Ket Qua Cong Phat Hanh 10 Buoc (Clean-Worktree `3f8133c0`)

Trich xuat co hoc tu [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_3f8133c0.json`](docs/release_metrics_3f8133c0.json):

| Hang muc kiem chung | Ket qua thuc te tren `3f8133c0` | Nguon chung thuc |
|---|---|---|
| Clean Worktree & 10-Gate | **`10/10` PASS** (`dirtyFiles=0`, `0` skipped) | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 & Pass 2 (Ratchet) | `tscPass1=0`; `tscPass2=1,453 <= 1,453` (`baselineCurrent=1,601`, `diffBaseSha="49b93fde"`, `checkedChangedTsFiles=16`, `perFileDiffZeroPassed=true`) | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) · [`docs/tsc_full_check.log`](docs/tsc_full_check.log) |
| Hooks, Rule 10, i18n & Locale Parity | `check:hooks=0`; `check:rule10=0`; `check:i18n=0` (`96/96` file); `check:locale-parity=0` (`6,470` la × `6` ngon ngu) | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) · [`docs/i18n_check.log`](docs/i18n_check.log) · [`docs/locale_parity_check.log`](docs/locale_parity_check.log) |
| Bo Test Tu Dong (`npm test`) | **`82/82` bo PASS** (`460` `✅` + `22` `✓` = **`482` pass markers**, **`0` fail**) | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Cart Risk Browser & Report Integrity | `cartRiskBrowser=PASS`; `check:report-integrity=0` | [`docs/cart_risk_browser.log`](docs/cart_risk_browser.log) · [`docs/report_integrity_check.log`](docs/report_integrity_check.log) |
| Lean Budget & Build Parity (`leanMatchesDeployExact`) | **`leanMatchesDeployExact=true`**: `index-Cw0P4H4O.js` = `182,465 B` (`178.19 KiB`); `AdminApp-DUZyIdZ7.js` = **`263,293 B` (`257.12 KiB`)** [du `342.88 KiB` < `600 KiB`]; `_worker.js` = `8,358,258 B` (`7.97 MiB`); `dist` = `2,601` files / `78,693,084 B` (`75.05 MiB`), digest `2eadf062...` | [`docs/lean_check.log`](docs/lean_check.log) · [`docs/release_metrics_3f8133c0.json`](docs/release_metrics_3f8133c0.json) |
| UTF-8 & Log Hygiene Guard | **`UTF8_LOG_GUARD_EXIT=0`**: `262` gate, `264` deploy, **`269` hau kiem (`20` strict hygiene, `0` failed)** | [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) · [`docs/log_hygiene_3f8133c0.log`](docs/log_hygiene_3f8133c0.log) |

---

## 3. Trien Khai Cloudflare Pages & Kiem Thu Live (`3f8133c0`)

1. **Dual-Pages Deploy (`build-once` tu clean sibling worktree `3f8133c0`)**:
   - [`docs/deploy_all_3f8133c0.log`](docs/deploy_all_3f8133c0.log): `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=92`), `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_SHOP_UPLOADED=132`, `DEPLOY_ADMIN_UPLOADED=132`, `DEPLOY_ALL_EXIT=0`; sibling worktree da duoc go sach sau trien khai.
2. **Live HTTP Security Probes (`8/8 PASS`), Policy Links (`36/36`) & Live API `curl.exe` (`5/5`)**:
   - **Live HTTP Security Probes `8/8 PASS`**: [`docs/live_security_probes_3f8133c0.log`](docs/live_security_probes_3f8133c0.log) (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=3f8133c0`, `ADMIN_X_BUILD_ID=3f8133c0`, `LIVE_SECURITY_PROBES_EXIT=0`).
   - **Policy Links & `/api/brand`**: [`docs/verify_policy_links_3f8133c0.log`](docs/verify_policy_links_3f8133c0.log) (`36/36` routes HTTP `200 OK`, `14/14` policy URLs trong `/sitemap.xml`, `Pine Universal Mall`, Anti-Fake MOIT `0` unofficial tokens, `Failures: 0`).
   - **Live API `curl.exe` Probes (`5/5 PASS`)**: [`docs/live_api_audit_modularize_3f8133c0.log`](docs/live_api_audit_modularize_3f8133c0.log) (`LIVE_API_AUDIT_EXIT=0`):
     - `GET /api/health` → **`HTTP 200`** (`ok=true`, `d1_ok=true`, `build_id="3f8133c0"`)
     - `GET /sitemap.xml` → **`HTTP 200`** (`application/xml; charset=utf-8`, `<urlset`)
     - `GET /api/seller/portal-config` → **`HTTP 200`** (`success=true`)
     - `GET /api/seller/affiliate/settlements` → **`HTTP 401`**
     - `GET /api/cart` → **`HTTP 401`**

---

## 4. Kiem Chung Trinh Duyet & Cac Diem Cong Khai Minh Bach (Rule 14.5 & Rule 17)

1. **Sai lech do dai SHA 7 vs 8 ky tu trong `scripts/verify-pages-release.mjs`**:
   - [`docs/verify_pages_release_3f8133c0.log`](docs/verify_pages_release_3f8133c0.log) ket thuc voi `PRODUCTION_VERIFY_EXIT=1` **chi vi dong 36 cua `scripts/verify-pages-release.mjs` cat cung `expectedBuild.slice(0, 7)` (`3f8133c`)** trong khi `X-Build-Id` thuc te tu server la **8 ky tu (`3f8133c0`)**. Toan bo kiem tra thanh phan deu dat: `/` (`200`, `en`), `/vi/` (`200`, `vi`), `/en/` (`200`, `en`), Admin `/` (`302`), `/api/health` 5 mau × 2 mien (`200`, `d1_ok=true`, Shop `0–6 ms` `[6,0,0,0,0]`, Admin `0–6 ms` `[6,0,0,0,0]`), `/sitemap.xml` (`200`), `/api/seller/media/upload` (`405`), `/api/auth/me` (`401`), Queue Worker (`200`).
2. **Visual QA (Headless Chrome CDP du phong theo `GEMINI.md §1`) & Kiem toan Pixel (`10/10` `.webp`)**:
   - Do phien worker khong gan MCP `chrome-devtools`, kiem chung truc quan thuc hien qua Headless Chrome CDP + kiem toan pixel doc lap tren **10 anh `.webp`** (`17,818 B` – `84,216 B`, tat ca `<= 350 KiB`, `q=82`) tai [`docs/visual_evidence/modularize_worker_app_13_12/`](docs/visual_evidence/modularize_worker_app_13_12/) va [`docs/visual_evidence/modularize_worker_app_13_12/visual_qa_3f8133c0.log`](docs/visual_evidence/modularize_worker_app_13_12/visual_qa_3f8133c0.log):
     - `10/10` luot quet (`1366×768` & `390×844` tren `/`, `/vi/`, `/en/`, `/seller`, `https://admin-universal-mall.pages.dev/`): `overflowPx=0`, `brokenImgs=0`, `consoleErr=0`, `runtimeExc=0`, `net4xx5xx=0`, `STRAY_QA_CHROME=0`, `0` loi crash/`ErrorBoundary`, `0` ket lazy chunk, **`0` hoi quy so voi `848ac330`**.
     - **Ghi nhan hien trang & pham vi gioi han**:
       - Route `/` tu chuyen Geo-IP Viet Nam sang `/vi/` (`lang=vi`) theo thiet ke; `/en/` chuan hoa ve `/` (`lang=en`).
       - Tren Mobile `390×844`, nut Chat noi goc duoi phai co san tu truoc cham nhe mep dai `"Xem Tat Ca >"` / `"See All >"` va mot so tieu de the ngan co dau `...` (hien trang tien-ton tai tu `848ac330`).
       - Anh `/seller` va `admin-universal-mall.pages.dev` la man hinh cong dang nhap chua xac thuc; luong dang nhap/nghiep vu da duoc phu boi **82/82** automated suites.
