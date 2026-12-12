# Báo Cáo Triển Khai & Kiểm Chứng: Module Hóa `functions/_worker.ts`, `src/App.tsx`, Bổ Sung `README.md` & Siết TSC Ratchet (`1,543 → 1,453`)

- **Ngày thực hiện (UTC+7)**: `13/12/2026`
- **Commit code đã xác minh & triển khai**: `3f8133c0` (`3f8133c0287b49fe600af3e1bbbee3811ad63cb5`, gồm `be0cda2b` trên nền `3a206b65` + vá hậu kiểm `3f8133c0`)
- **D1 Database**: `47webdanganh` (`92/92` migrations — không thay đổi DDL, giữ nguyên `92/92`)
- **Miền triển khai trực tiếp**:
  - Storefront (`universal-mall-shop`): `https://universal-mall-shop.pages.dev` (Deployment mới: `https://ae4b4760.universal-mall-shop.pages.dev`)
  - Admin Console (`admin-universal-mall`): `https://admin-universal-mall.pages.dev` (Deployment mới: `https://044069d4.admin-universal-mall.pages.dev`)

---

## 1. Bảng Đối Chiếu Trước / Sau & Thay Đổi Kiến Trúc

| Hạng mục | Trước (`49b93fde`) | Sau (`3f8133c0`) | Ghi chú kỹ thuật |
|---|---:|---:|---|
| `functions/_worker.ts` (dòng `wc -l` / `split`) | `6,837` / `6,838` | **`3,567`** / `3,568` | Giảm `-3,270` dòng (`-47.8%`), `<= 3,600` dòng |
| `functions/_worker.ts` (lỗi TypeScript) | `128` | **`61`** | Giảm `-67` lỗi TS; `0` lỗi TS trên cả 7 tệp `functions/routes/*.ts` |
| `src/App.tsx` (dòng `wc -l` / `split`) | `2,560` / `2,561` | **`1,490`** / `1,491` | Giảm `-1,070` dòng (`-41.8%`), `<= 1,500` dòng |
| `src/App.tsx` (lỗi TypeScript) | `23` | **`0`** | Giảm sạch về `0` lỗi TS; `0` lỗi TS trên cả 4 module `src/` mới |
| Tổng lỗi TypeScript toàn repo (`tsc --noEmit`) | `1,543` (`163` tệp) | **`1,453`** (`162` tệp) | Siết một chiều `-90` lỗi (`scripts/tsc-baseline.json`) |
| `README.md` tại gốc repository | Chưa có | **`103`** dòng (`104` `split`) | UTF-8 không BOM, `0` secret, `0` ID tài nguyên Cloudflare |
| Bộ test tự động (`npm test`) | `81` suites | **`82`** suites | Sửa idempotency Suite `#81` (`92/92`), thêm Suite `#82`, vá Suite `#62` |

### Chi tiết các module tách mới (`0` lỗi TS trên 100% tệp tạo mới)
1. **7 Route/SEO modules Edge Worker (`functions/routes/*.ts`)**:
   - `route_types.ts` (`77`), `sitemap_routes.ts` (`578`), `game_icon_routes.ts` (`161`), `seller_portal_routes.ts` (`462`), `seller_gateways_routes.ts` (`594`), `customer_experience_routes.ts` (`423`), `seo_entity_resolvers.ts` (`1,358`).
   - Giữ nguyên tuyệt đối thứ tự middleware (`Dotfile → D1_GUARD_KV → /manifest.json → /robots.txt → Edge Rate Limit → /api/health → /api/sync* → /api/auth/* → specific-before-wildcard`), mọi sub-router trả `Promise<Response | null>` (`null` khi không khớp), bảo toàn `216/216` hợp đồng 405 & `63/63` nhánh SEO.
2. **4 Frontend modules (`src/`) & i18n guard**:
   - `src/utils/appRoutingHelpers.ts` (`658`, giữ `export type { SharePayload }` tại `src/App.tsx`), `src/hooks/useAppDataBootstrap.ts` (`399`), `src/hooks/useAppShareAndBookmarks.ts` (`117`), `src/components/app/AppSecondaryModals.tsx` (`544`, giữ 17/17 `lazyWithRetry`, đăng ký vào `IN_SCOPE_UI_FILES` `96/96` của `scripts/check-hardcoded-i18n.cjs`).
   - Bảo toàn 100% React Hooks phía trên early-return (`check:hooks` `HOOK_AFTER_RETURN_COUNT=0`), 3 lời gọi `useModalEscape`, và thứ tự `<ProductDetailModal>` trước `<SimilarProductsModal>`.
3. **Suite `#81`, Suite `#82`, Suite `#62` & `README.md`**:
   - Suite `#81` (`scripts/tests/test_intershop_affiliate_direct_settlement.ts`): kiểm tra `PRAGMA table_info` trước khi áp `0092`, bỏ qua `ALTER TABLE` đã tồn tại trong `schema/d1_prod_schema.sql` (`92/92`) nhưng vẫn chạy seed `wcg_marketplace_config_v1` và kiểm marker DDL/index (`8/8 PASS`).
   - Suite `#82` (`scripts/tests/test_worker_app_modularization_and_readme.ts`, `421` dòng, `4/4 PASS`): kiểm tra ngưỡng dòng, wiring 7+4 module, `SharePayload`, `check-hardcoded-i18n.cjs`, runtime `worker.fetch` trên `node:sqlite` + `d1_prod_schema.sql`, và `README.md`.
   - Suite `#62` (`scripts/tests/test_post_55979bb_full_closure.ts`): gộp `CHANGELOG.md` + `docs/archive/CHANGELOG_ARCHIVE_2026.md` khi kiểm nhãn `"guardrails"` của `#576`.

---

## 2. Kết Quả Cổng Phát Hành 10 Bước (Clean-Worktree `3f8133c0`)

Trích xuất cơ học từ [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_3f8133c0.json`](docs/release_metrics_3f8133c0.json):

| Hạng mục kiểm chứng | Kết quả thực tế trên `3f8133c0` | Nguồn chứng thực |
|---|---|---|
| Clean Worktree & 10-Gate | **`10/10` PASS** (`dirtyFiles=0`, `0` skipped) | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 & Pass 2 (Ratchet) | `tscPass1=0`; `tscPass2=1,453 <= 1,453` (`baselineCurrent=1,601`, `diffBaseSha="49b93fde"`, `checkedChangedTsFiles=16`, `perFileDiffZeroPassed=true`) | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) · [`docs/tsc_full_check.log`](docs/tsc_full_check.log) |
| Hooks, Rule 10, i18n & Locale Parity | `check:hooks=0`; `check:rule10=0`; `check:i18n=0` (`96/96` file); `check:locale-parity=0` (`6,470` lá × `6` ngôn ngữ) | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) · [`docs/i18n_check.log`](docs/i18n_check.log) · [`docs/locale_parity_check.log`](docs/locale_parity_check.log) |
| Bộ Test Tự Động (`npm test`) | **`82/82` bộ PASS** (`460` `✅` + `22` `✓` = **`482` pass markers**, **`0` fail**) | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Cart Risk Browser & Report Integrity | `cartRiskBrowser=PASS`; `check:report-integrity=0` | [`docs/cart_risk_browser.log`](docs/cart_risk_browser.log) · [`docs/report_integrity_check.log`](docs/report_integrity_check.log) |
| Lean Budget & Build Parity (`leanMatchesDeployExact`) | **`leanMatchesDeployExact=true`**: `index-Cw0P4H4O.js` = `182,465 B` (`178.19 KiB`); `AdminApp-DUZyIdZ7.js` = **`263,293 B` (`257.12 KiB`)** [dư `342.88 KiB` < `600 KiB`]; `_worker.js` = `8,358,258 B` (`7.97 MiB`); `dist` = `2,601` files / `78,693,084 B` (`75.05 MiB`), digest `2eadf062...` | [`docs/lean_check.log`](docs/lean_check.log) · [`docs/release_metrics_3f8133c0.json`](docs/release_metrics_3f8133c0.json) |
| UTF-8 & Log Hygiene Guard | **`UTF8_LOG_GUARD_EXIT=0`**: `262` gate, `264` deploy, **`269` hậu kiểm (`20` strict hygiene, `0` failed)** | [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) · [`docs/log_hygiene_3f8133c0.log`](docs/log_hygiene_3f8133c0.log) |

---

## 3. Triển Khai Cloudflare Pages & Kiểm Thử Live (`3f8133c0`)

1. **Dual-Pages Deploy (`build-once` từ clean sibling worktree `3f8133c0`)**:
   - [`docs/deploy_all_3f8133c0.log`](docs/deploy_all_3f8133c0.log): `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=92`), `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_SHOP_UPLOADED=132`, `DEPLOY_ADMIN_UPLOADED=132`, `DEPLOY_ALL_EXIT=0`; sibling worktree đã được gỡ sạch sau triển khai.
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

## 4. Kiểm Chứng Trình Duyệt & Các Điểm Công Khai Minh Bạch (Rule 14.5 & Rule 17)

1. **Sai lệch độ dài SHA 7 vs 8 ký tự trong `scripts/verify-pages-release.mjs`**:
   - [`docs/verify_pages_release_3f8133c0.log`](docs/verify_pages_release_3f8133c0.log) kết thúc với `PRODUCTION_VERIFY_EXIT=1` **chỉ vì dòng 36 của `scripts/verify-pages-release.mjs` cắt cứng `expectedBuild.slice(0, 7)` (`3f8133c`)** trong khi `X-Build-Id` thực tế từ server là **8 ký tự (`3f8133c0`)**. Toàn bộ kiểm tra thành phần đều đạt: `/` (`200`, `en`), `/vi/` (`200`, `vi`), `/en/` (`200`, `en`), Admin `/` (`302`), `/api/health` 5 mẫu × 2 miền (`200`, `d1_ok=true`, Shop `0–6 ms` `[6,0,0,0,0]`, Admin `0–6 ms` `[6,0,0,0,0]`), `/sitemap.xml` (`200`), `/api/seller/media/upload` (`405`), `/api/auth/me` (`401`), Queue Worker (`200`).
2. **Visual QA (Headless Chrome CDP dự phòng theo `GEMINI.md §1`) & Kiểm toán Pixel (`10/10` `.webp`)**:
   - Do phiên worker không gắn MCP `chrome-devtools`, kiểm chứng trực quan thực hiện qua Headless Chrome CDP + kiểm toán pixel độc lập trên **10 ảnh `.webp`** (`17,818 B` – `84,216 B`, tất cả `<= 350 KiB`, `q=82`) tại [`docs/visual_evidence/modularize_worker_app_13_12/`](docs/visual_evidence/modularize_worker_app_13_12/) và [`docs/visual_evidence/modularize_worker_app_13_12/visual_qa_3f8133c0.log`](docs/visual_evidence/modularize_worker_app_13_12/visual_qa_3f8133c0.log):
     - `10/10` lượt quét (`1366×768` & `390×844` trên `/`, `/vi/`, `/en/`, `/seller`, `https://admin-universal-mall.pages.dev/`): `overflowPx=0`, `brokenImgs=0`, `consoleErr=0`, `runtimeExc=0`, `net4xx5xx=0`, `STRAY_QA_CHROME=0`, `0` lỗi crash/`ErrorBoundary`, `0` kẹt lazy chunk, **`0` hồi quy so với `848ac330`**.
     - **Ghi nhận hiện trạng & phạm vi giới hạn**:
       - Route `/` tự chuyển Geo-IP Việt Nam sang `/vi/` (`lang=vi`) theo thiết kế; `/en/` chuẩn hóa về `/` (`lang=en`).
       - Trên Mobile `390×844`, nút Chat nổi góc dưới phải có sẵn từ trước chạm nhẹ mép dải `"Xem Tất Cả >"` / `"See All >"` và một số tiêu đề thẻ ngắn có dấu `...` (hiện trạng tiền-tồn tại từ `848ac330`).
       - Ảnh `/seller` và `admin-universal-mall.pages.dev` là màn hình cổng đăng nhập chưa xác thực; luồng đăng nhập/nghiệp vụ đã được phủ bởi **82/82** automated suites.
