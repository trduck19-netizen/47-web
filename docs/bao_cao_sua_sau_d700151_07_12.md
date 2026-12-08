# Báo Cáo Triển Khai & Hậu Kiểm Khắc Phục Toàn Bộ Hạng Mục Mở Sau `d700151` (`§1`–`§8`) — SHA `361421e`

- **Ngày thực hiện**: `07/12/2026`
- **Release Code SHA**: [`361421e`](https://github.com/trduck19-netizen/47-web/commit/361421eb99d06b2b12786b970cad90897c904d1c) (từ mốc trước `ca7f9ce` / bản live `d700151`)
- **Miền triển khai**:
  - Storefront: `https://universal-mall-shop.pages.dev` (Deployment `c6c31beb`, `X-Build-Id=361421e`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Deployment `252d6296`, `X-Build-Id=361421e`)
- **Ranh giới an toàn đã tuân thủ 100%**:
  - `0` migration D1 mới (`schema_migrations total=79/79`, giữ nguyên `7/7` cờ tính năng hàng số TẮT).
  - `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer.
  - Không chạy `K2 --apply`, giữ nguyên `key_system_master`, giữ TẮT `3` công tắc P2P Pilot (`enabled: false, allow_create: false, default_hold_hours: 24`), `0` xóa biên lai `wcg_cart_*`, không đụng hạng mục chủ sở hữu (`GEMINI_API_KEY`, `CRON_SECRET`, token CI D1 `7403`).

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause & Bằng Chứng Trước Sửa)

Trước khi sửa bất kỳ tệp mã nào, kịch bản tái hiện chạy trực tiếp trên bản `d700151` (dùng `schema/d1_prod_schema.sql`) đã ghi bằng chứng UTF-8 tại [`docs/before_repro_d700151_open_items.log`](before_repro_d700151_open_items.log):

1. **`§7(a)` Khe fail-open hoàn tiền (`order_refund_service.ts`)**: Nhánh A (`orders`) nuốt lỗi đọc `inventory_codes` và `seller_ledger (HOLD)`; Nhánh B (`seller_orders`) nuốt lỗi đọc `seller_ledger (HOLD)` và `seller_code_views`. Tái hiện trước sửa: `REPRO_7A_FAIL_OPEN | httpStatus=200 sellerPendingAfter=100000 buyerBalAfter=110000` (cộng tiền buyer mà bỏ qua thu hồi seller).
2. **`§7(b)` Giải ngân cổng trực tiếp liên shop (`escrow_service.ts`, `marketplace_service.ts`)**: `confirmReceivedAndRelease()` chạy `UPDATE seller_orders SET status='COMPLETED'` trước rồi gọi `recordLedgerTransaction(...).catch(() => {})`; `releaseDueSellerOrders()` cũng nuốt lỗi ghi sổ cái. Tái hiện trước sửa: `REPRO_7B_SILENT_SWALLOW | confirmSuccess=true ord1Status=COMPLETED cronSuccessCount=1 cronErrors=0 ord2Status=COMPLETED supplierAvail=0`.
3. **`§8(f)` 3 điểm `.catch(() => {})` ở vận đơn (`order_shipping_service.ts`, `webhooks/shipping/[carrier].ts`, `shipping/[id].ts`)**: `PATCH /api/shipping/:id` cập nhật `shipping_orders` rời rạc rồi nuốt lỗi `UPDATE orders`/`seller_orders` (tái hiện `patchStatus=200 shipRow=DELIVERED sellerOrder=SHIPPING (split_brain=true)`); webhook nuốt lỗi `healStmts` trả `200 matched: false`; `order_shipping_service` nuốt lỗi lưu trạng thái thất bại của lease.
4. **`§1(a)` & `§1(b)` Tự nhảy `VI → EN` & độ phủ quét rò rỉ EN (`LanguageContext.tsx`, `verify-visual-cdp.mjs`)**: `detectInitialLanguage` & `syncLanguageFromUrl` ghi ngầm `pine_language='en'` khi mở `/en/admin`, `navigator.language = 'en-US'` tự đổi `/` sang `'en'`, và `handleStorage` ghi đè URL của các tab VI không tiền tố (`/`, `/quang-cao`); đồng thời CDP cũ chỉ kiểm tra heading `h1–h3` chứ chưa quét thân bài + trả lời FAQ `<details>`.
5. **`§5` `AdminApp` sát trần `600 KiB` (`598.97 KiB`)**: `src/admin/services/adminDataService.ts:31` import tĩnh `src/data/crawler_sources.json` (`434.3 KB`) chỉ dùng làm fallback khi `localStorage` trống, dù `CrawlerModule.tsx` đã tự nạp trong chunk lazy riêng.
6. **`§6(a)` Lag ~1s trên badge giỏ hàng (`UniversalMallView.tsx`, `useShopRiskCheck.ts`)**: `handleAddProductToCart` gọi trực tiếp `await fetch('/api/marketplace/shop-risk?seller_ids=...')` không qua cache mỗi lần bấm, và `useShopRiskCheck.ts` trước đây chỉ lưu cache theo khóa tổng `s:a,b|p:` mà không ghi khóa đơn `s:a|p:`.
7. **`§6(b)`, `§6(c)`, `§8(a)` & Đính chính tài liệu (`§2`, `§3`, `§4`, `§8(b–e)`)**:
   - `§6(b)`: Nhãn `"v1"` ở 7 tính năng hàng số xuất phát từ `DigitalFeaturesModule.tsx:431` hiển thị `item.version` (OCC) ngay cạnh tên tính năng (không nằm trong dữ liệu tên) → chốt **Phương án A** tách sang cột Cập nhật + Modal chi tiết dưới dạng `Rev {version}` kèm tooltip song ngữ.
   - `§6(c)`: Xác minh trực tiếp `GET /api/news?limit=5` trên live: `10/10` bài trong D1 là tiếng Việt gốc (`title_en = 0`), không phải lỗi lọc locale; đã ưu tiên `article.title_en` khi có dữ liệu EN trong tương lai.
   - `§8(a)`: `UniversalMallView.tsx:679` ghi cứng `useState<number>(277)` gây nháy `277` trước khi `/api/news?limit=1` trả `10`.
   - `§8(b)`: Xác minh `0` xuất hiện `"Túi Mã"` trong mã nguồn và live `GET /api/sync-lite` (`hasTuMa=true, hasTuiMa=false`).
   - `§2`, `§3`, `§4`, `§8(c)`, `§8(e)`: Đã gỡ số `138/138` (`CHANGELOG.md` `#559`) và `2/2` (`docs/bao_cao_sua_p2_gio_hang_65e387c_07_12.md`), chuẩn hóa bộ đếm `KNOWN_ISSUES.md`, lập bảng tách bạch phản biện `d700151`, và ghi nhận rõ delta số tệp `dist/`.

---

## 2. Danh Sách Tệp Đã Sửa

### Mã Nguồn & Kiểm Thử (Commit `361421e` — `23` tệp)
- **Backend RC-3 Fail-Closed & CAS (`6` tệp)**:
  - [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts)
  - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts)
  - [`functions/services/escrow_service.ts`](../functions/services/escrow_service.ts)
  - [`functions/services/order_shipping_service.ts`](../functions/services/order_shipping_service.ts)
  - [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/%5Bcarrier%5D.ts)
  - [`functions/api/shipping/[id].ts`](../functions/api/shipping/%5Bid%5D.ts)
- **Frontend Anti-Jump, Lean `AdminApp`, Cart Badge, `newsCount`, `Rev` Badge & i18n (`8` tệp)**:
  - [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx)
  - [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts)
  - [`src/admin/modules/GamesModule.tsx`](../src/admin/modules/GamesModule.tsx)
  - [`src/hooks/useShopRiskCheck.ts`](../src/hooks/useShopRiskCheck.ts)
  - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx)
  - [`src/admin/modules/DigitalFeaturesModule.tsx`](../src/admin/modules/DigitalFeaturesModule.tsx)
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json)
- **Kiểm Thử, CDP, Lean Guard & Guardrails (`9` tệp)**:
  - Tạo mới **Suite #54**: [`scripts/tests/test_post_d700151_open_items_fixes.ts`](../scripts/tests/test_post_d700151_open_items_fixes.ts) (`6/6` nhóm kiểm thử trên `schema/d1_prod_schema.sql`)
  - Tạo mới log before-repro: [`docs/before_repro_d700151_open_items.log`](before_repro_d700151_open_items.log)
  - Cập nhật: [`package.json`](../package.json), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs), [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`scripts/pre-commit-guard.mjs`](../scripts/pre-commit-guard.mjs), [`scripts/tests/test_seller_direct_sepay.ts`](../scripts/tests/test_seller_direct_sepay.ts), [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts).

### Tài Liệu, Đính Chính & Bằng Chứng (Commit `[skip ci]`)
- [`CHANGELOG.md`](../CHANGELOG.md) (mục `#564`, đính chính `§2` ở `#559`, lưu trữ `#544` → [`docs/archive/CHANGELOG_ARCHIVE_2026.md`](archive/CHANGELOG_ARCHIVE_2026.md))
- [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) (`ISSUE-402`, lưu trữ `ISSUE-382` → [`docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`](archive/KNOWN_ISSUES_ARCHIVE_2026.md))
- [`docs/bao_cao_sua_p2_gio_hang_65e387c_07_12.md`](bao_cao_sua_p2_gio_hang_65e387c_07_12.md) (đính chính `§3`)
- [`docs/bao_cao_sua_hau_kiem_3b6b28c_07_12.md`](bao_cao_sua_hau_kiem_3b6b28c_07_12.md) (đính chính `§8(c)` & `§8(e)`)
- [`docs/bao_cao_sua_sau_d700151_07_12.md`](bao_cao_sua_sau_d700151_07_12.md) (báo cáo này) + [`docs/release_metrics_361421e.json`](release_metrics_361421e.json) + logs UTF-8 + `4` ảnh WebP tại [`docs/visual_evidence/sua_sau_d700151_361421e_07_12/`](visual_evidence/sua_sau_d700151_361421e_07_12/).

---

## 3. Kiểm Thử & 2 Vòng Phản Biện Ngữ Cảnh Lạnh Đã Chạy

1. **Phản biện độc lập trước phát hành (2 vòng ngữ cảnh lạnh)**:
   - **Vòng 1**: Phát hiện **`0 P0 / 3 P1 / 3 P2 / 3 P3`**:
     - `P1-1`: `adminDataService.syncGameCrawlerSources` & `deleteGameCrawlerSources` thiếu tự hydrate `loadDefaultCrawlerSourcesAsync()` trên trình duyệt sạch (nguy cơ ghi đè rỗng `localStorage`/KV).
     - `P1-2`: `GamesModule.tsx` thiếu khóa tuần tự chống race khi đổi Game A → Game B trước khi lazy import xong.
     - `P1-3`: `verify-visual-cdp.mjs` chưa quét nội dung trả lời FAQ `<details> > :not(summary)` và `[data-terms-panel]`.
     - `P2-1` (`marketplace_service.ts` phân loại `alreadySettledOrIneligible` cho `DISPUTED`/`REPORTED`/`pending_manual_code=1`), `P2-2` (`useShopRiskCheck.ts` `invalidateShopRiskCache` xóa cả khóa tổng lẫn khóa đơn khi `retry`/lỗi), `P2-3` (`verify-visual-cdp.mjs` dùng lookaround Unicode thay `\b` cho `Đà Nẵng`/`Đồng`/`VNĐ`), `P3-1` (thêm 4 đường dẫn slug VI `/tai-khoan`, `/muc-luc-a-z`, `/sap-ra-mat`, `/trung-tam-ho-tro`), `P3-2` (`seller_code_views` kiểm đủ `allCodeIdsToRecall`), `P3-3` (khôi phục `order.status`/`escrow_status` gốc ở nhánh `orders`).
     - → Đã vá 100% cả 9/9 điểm và khóa hồi quy vào `Suite #54`.
   - **Vòng 2**: Xác nhận **`SIGN-OFF PASS (0 P0 / 0 P1 / 0 P2)`**, khớp 100% SQL placeholders/binds vs `schema/d1_prod_schema.sql`.
2. **8-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`)** trên SHA `361421e`.
3. **1 Đường Phát Hành Duy Nhất (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)** (`DIRTY_PRE=0`, `DIRTY_POST=0`, `D1_MIGRATE_VERIFY_EXIT=0`).
4. **Hậu kiểm Live đọc-chỉ + Chromium CDP (`--fixture --live --sha=361421e`) + Kiểm thử trình duyệt trực tiếp (`browser` subagent)** trên cả `universal-mall-shop.pages.dev` và `admin-universal-mall.pages.dev`.

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ [`docs/release_metrics_361421e.json`](release_metrics_361421e.json))

| Cổng / Hạng Mục Kiểm Chứng | Kết Quả Verbatim | Nguồn Bằng Chứng Trong Repo |
|---|---|---|
| **8-Gate Clean-Worktree (`361421e`)** | **`8/8 PASS` (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1Exit=0`; `tscPass2Errors=1585 <= 1585` (`delta=-16` vs `1601`, `checkedChangedTsFiles=40`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Bảo mật Rule 10 & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n=0` vi phạm trên `75/75` file (`4,930/4,930` khóa khớp VI/EN) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Ngân sách Tinh gọn (`§5` AdminApp)** | **`AdminApp-C2ZXGeDs.js = 246,418 B (240.64 KiB < 600 KiB)`** — **`adminAppMarginKiB = 359.36 KiB` (`367,982 B` dư địa, cắt `-358.33 KiB` từ `598.97 KiB`)**; `_worker.js = 7,536,628 B (7.19 MiB)`; `dist = 2,573 files (71.26 MiB)`; **`leanMatchesDeployExact=true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_361421e.json`](release_metrics_361421e.json) |
| **Toàn bộ Bộ Kiểm Thử (`54/54` Suites)** | **`54/54` suites PASS (`218` checkmarks passed, `0` failed)**, `cartRiskBrowser` PASS, `utf8GateScratchCheckedFiles=89 (failed=0)` | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **Single-Path Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=117428cdb7099b53...`), `D1_MIGRATE_VERIFY_EXIT=0 (79/79)`, Shop `c6c31beb` (`104` uploaded), Admin `252d6296` (`104` uploaded), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_361421e.log`](deploy_all_361421e.log) |
| **Live Health, Sitemap & Endpoint Smoke (`361421e`)** | `X-Build-Id=361421e` cả 2 miền (`/` VI `200`, `/en/` EN `200`, Admin `/` `302`); `shop_d1_ms: 6–8 ms`, `admin_d1_ms: 23–41 ms`; `shop_sitemap` & `admin_sitemap` (`noindex, nofollow`) `200`; `seller_media_upload_get` `405`; `/api/auth/me` unauth `401`; `queue_worker_health` `200` | [`docs/verify_pages_release_361421e.log`](verify_pages_release_361421e.log) |
| **Đính chính nguồn `§5` (Build Chunk & Bổ sung Probe Hậu Kiểm)** | Cỡ chunk build `AdminApp-C2ZXGeDs.js = 246,418 B` (manifest SHA-256 build trong deploy log — không nằm trong `verify_pages_release_361421e.log`). Các kiểm tra `sync-lite`/`news`/invariants vốn chưa ghi vào `verify_pages_release_361421e.log` đã được đo lại hậu kiểm (post-hoc trên build live `1a98cec`): `/api/sync-lite` (`200`, `250,666 B`, `"Tủ Mã"=true`, `"Túi Mã"=false`), `/api/news` (`200`, `news_total=10`, `title_en=0`), `digital_flags_off=7/7`, P2P `enabled=false, allow_create=false`, `/api/admin/orders` unauth `401` | [`docs/deploy_all_361421e.log`](deploy_all_361421e.log), [`docs/probe_live_361421e_citations_08_12.log`](probe_live_361421e_citations_08_12.log) |
| **Chromium CDP (`--fixture --live`)** | `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`: 4 tuyến `/en/*` live quét `379`/`150`/`62`/`18` nút thân bài + FAQ (`0` rò rỉ tiếng Việt, `0px` overflow), ngâm `66,407 ms` `/en/dieu-khoan` (`379` nút, `37` FAQ, `0` rò rỉ), chống nhảy VI→EN PASS cả fixture & live (`/` Escape & `/quang-cao` giữ `lang=vi`), fixture badge giỏ `150ms`/`93ms` (`0` HTTP thừa dưới trễ giả lập `450ms`) | [`docs/visual_cdp_361421e.log`](visual_cdp_361421e.log) |
| **Live Read-Only Browser QA (`1366×768`)** | Đạt cả `6/6` nhóm trên `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`: `/` & `/en/` hiện `(10 Bài viết)`/`(10 Articles)` (không có `277`); 2 gói VIP đều ghi `"Tủ Mã"` (`"Túi Mã": false`); `/quang-cao` giữ VI; `/en/dieu-khoan` (22 điều mở) & `/en/ho-tro` (FAQ #1 mở) sạch EN; Admin nạp `/assets/AdminApp-C2ZXGeDs.js`; `0` console error, `0` ảnh vỡ, `overflowPx <= 0` | `4` ảnh WebP (`28.7–70.1 KB`) tại [`docs/visual_evidence/sua_sau_d700151_361421e_07_12/`](visual_evidence/sua_sau_d700151_361421e_07_12/) |

### Đối Chiếu Chuẩn `KNOWN_ISSUES.md` (`§4`) & Chuỗi Delta `dist/` (`§8(e)`)
- **Dòng đếm chuẩn `KNOWN_ISSUES.md`** (xuất trực tiếp từ `npm run check:guardrails`):
  - `knownIssuesNewlinesWcL = 198` (`wc -l`), `knownIssuesSplitLines = 199` (`split(/\r?\n/).length`), `knownIssuesEntries = 20` (`ISSUE-402 → ISSUE-383`, đạt chuẩn `<= 20` mục và `<= 350` dòng theo `AGENTS.md`).
- **Chuỗi delta số tệp `dist/`**:
  - `46b68df`: `2,571` → `3b6b28c`: `2,573` (`+2` chunk `addressService-*.js` & `shippingService-*.js`) → `d700151`: `2,572` (`-1` Rollup gộp lại `shippingService-*.js`) → **`361421e`: `2,573`** (`+1` chunk lazy `crawler_sources-*.js` tách khỏi `AdminApp`).

### Hạng Mục Chờ Xác Nhận Thủ Công Từ Chủ Sở Hữu (Wilson)
- **`§1(c)`**: Kiểm tra 1 lần trên trình duyệt máy cá nhân của Wilson (cả state cũ và state đã xóa) trên 4 trang `/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads` để đóng hoàn toàn `§1`.
- **`§6(a)`**: Bấm thêm liên tiếp 2 sản phẩm vào giỏ trên máy cá nhân của Wilson để xác nhận thực cảm badge cập nhật `1 → 2` tức thì (CDP đã chứng minh `150ms`/`93ms` và `0` lượt gọi `/api/marketplace/shop-risk` thừa sau prefetch).

---

## 5. Commit ID

- **Release Code & Test Commit (đã đẩy `origin/main` và triển khai live)**:
  - **`361421e`** — `fix: close post-d700151 RC-3 fail-open, VI-to-EN jump, AdminApp 434KB lazy-load, cart badge cache, Suite 54`
- **Docs & Evidence Commit**: commit `[skip ci]` kế tiếp chứa báo cáo này, `docs/release_metrics_361421e.json`, các tệp đính chính (`§2`, `§3`, `§8(c)`, `§8(e)`), log UTF-8, `4` ảnh WebP, và luân chuyển `CHANGELOG.md` (`#564`) / `KNOWN_ISSUES.md` (`ISSUE-402`).

---

## 6. Lệnh Khôi Phục (`Rollback`)

> Không có migration D1 mới (`schema_migrations=79/79`), vì vậy hoàn tác 100% an toàn chỉ ở tầng mã nguồn & Cloudflare Pages deployment (không dùng `git reset --hard`):

```bash
git revert 361421e
git push origin main
# Triển khai lại bản đã xác minh trước đó (hoặc dùng Cloudflare Pages Rollback về dc2313ea / 6ca5d9a5)
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
```
