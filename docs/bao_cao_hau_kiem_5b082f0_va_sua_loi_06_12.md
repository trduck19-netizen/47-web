# Báo Cáo Hậu Kiểm Đợt `5b082f0` / `abe8f43` & Sửa Lỗi Toàn Diện (`Muse #1–#3` + `Koda §1–§5b` + Bổ Sung `§1–§5`) — SHA `075637c` (06/12/2026)

> **Phạm vi & Ràng buộc an toàn Production (`100%` tuân thủ)**:
> - Chỉ tác động **Universal Mall** (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> - **`0` migration D1 mới** (`schema_migrations = 79/79` giữ nguyên toàn vẹn).
> - **`0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer**.
> - **KHÔNG chạy `K2 --apply`** (`K2` đã hoàn tất, giữ nguyên mô tả thật trên live).
> - Giữ nguyên khóa D1 `key_system_master`, giữ **TẮT** 7/7 cờ tính năng số (`/api/digital/features`) và 3 công tắc thí điểm P2P (`/api/peer-market/config`: `enabled: false, allow_create: false, default_hold_hours: 24, default_offer_ttl_hours: 24`).
> - Không đụng nhóm `§B` / `§6` chờ chủ sở hữu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, `tomar@synqp.com`, scam v1.4, mô tả EN `B13`); `C1–C10` để sang đợt riêng theo phê duyệt.

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **`Muse #1` & Bổ Sung `§1`–`§3` (Xóa Giỏ Hàng Mất Phản Hồi, Xung Đột Đa Tab, Lệch Đồng Hồ & Tách Đọc/Tỉa Mồ Côi)**:
   - `DELETE /api/cart` trước đây chưa gắn phiên bản máy chủ (`cart_version`) hay mã phiên thao tác (`clear_op_id`), nên: (a) người dùng bấm xác nhận ở Tab A trong lúc Tab B vừa thêm món mới vẫn có thể xóa luôn món mới của Tab B; (b) nếu `DELETE` đã commit trên D1 nhưng mất phản hồi ở ranh giới trình duyệt, bấm **Thử lại xóa** sẽ gửi `DELETE` mới xóa nhầm món vừa thêm; (c) khóa chống race cũ `wcg_cart_clear_guards_v1` dựa vào mốc thời gian đồng hồ máy khách (`client_started_at_ms`) và tự hết hạn TTL.
   - Đọc giỏ cũ thực hiện 2 truy vấn tách rời (`cart_items` và `system_settings`), có thể ghép lệch `items@N` với `version@N+1`; `GET /api/cart` còn âm thầm chạy `UPDATE cart_items` ghi đè `cover_url` và xóa mồ côi tách khỏi `cart_version`.
   - Phía client (`cartService.ts` + `CartDrawerModal.tsx`): thiếu định danh tài khoản ổn định `member:<id>` (để cô lập Đăng xuất A → Đăng nhập B nhưng vẫn giữ `pendingClearOp` khi xoay token của chính A), thiếu lưu bền `pendingClearOpsByOwner` qua lần đóng/mở ngăn giỏ khi `GET` lỗi, và giỏ localStorage cũ thiếu metadata (`legacy_unproven`) không được tự động trộn vào D1.
2. **`Muse #2` & Bổ Sung `§4` (P2P Admin Mất Phản Hồi, Timeout Vô Hạn, Race Nút Làm Mới & `config_version` Bắt Buộc)**:
   - `PeerMarketModule.tsx` trước đây phân loại lỗi mạng (`TypeError`) và HTTP `500` mơ hồ (thiếu mã lỗi `PEER_CONFIG_WRITE_FAILED` xác nhận chưa ghi) thành `write_failed` kèm nút **Thử lưu lại** — dễ tạo POST trùng khi ghi thực tế đã commit trước lúc đứt mạng.
   - Thiếu timeout hữu hạn (`AbortController`), chưa đóng băng `(submittedConfig, baseVersion)` khi đang lưu, nút **Làm mới** có thể ghi đè trạng thái `unverified` hoặc nhận phản hồi `GET` cũ đến trễ, và đường trình duyệt chưa bắt buộc có `config_version` hợp lệ.
3. **`Koda §5b` & Bổ Sung `§4` (`ProductDetailModal` Mất Trạng Thái Mở Rộng Mô Tả Khi Quay Lại Từ `AuthModal`)**:
   - `authReturnContext.ts` và `App.tsx` chỉ lưu `product`, `packageId`, `triggerSlot` mà chưa lưu `descExpanded`; đồng thời `ProductDetailModal.tsx` đặt cứng `setIsDescExpanded(false)` trong `useEffect([product?.id, initialPackageId])` và chưa đồng bộ reset ngay pha render khi đổi sang sản phẩm khác (gây nháy 1 frame trạng thái mở rộng cũ).
4. **`Koda §1`–`§5a` & Bổ Sung `§5` (Cổng TSC `Per-File Diff-Zero` Chỉ So `HEAD~1`, Lệch Trần `KNOWN_ISSUES` 260 vs 350 Dòng & Đối Soát Log UTF-8)**:
   - `collectChangedFilesForDiffGate` trước đây chạy `git diff --name-only HEAD~1..HEAD`, bỏ sót toàn bộ file `.ts`/`.tsx` sửa ở các commit giữa trong cùng một nhánh phát hành; CI `.github/workflows/ci-deploy-pages.yml` mặc định shallow clone (`fetch-depth: 1`) khiến không đọc được lịch sử từ `baselineSha`.
   - `scripts/pre-commit-guard.mjs` đặt trần `260` dòng cho `KNOWN_ISSUES.md` trong khi `AGENTS.md` quy định `<= 350` dòng (`<= 20` ISSUE).
   - Báo cáo đợt `5b082f0` và `ae9f75f` cần bổ sung đủ 8 tên kịch bản M5 nguyên văn, tách rõ 4 phạm vi đếm file `.log` UTF-8 trong log tái lập độc lập và ghi chú minh bạch việc commit `ae9f75f` chuyển mã `docs/scamer_live_verify.log`.

---

## 2. File Đã Sửa / Tạo Mới

- **Giỏ hàng máy chủ & API (`d68a254`)**:
  - [`functions/services/cart_service.ts`](../functions/services/cart_service.ts): Phiên bản giỏ nguyên tử `wcg_cart_state_v1:<userId>` (`0` migration mới, `0` TTL), biên lai bền vững `wcg_cart_clear_op_v1:<userId>:<clearOpId>` & `wcg_cart_merge_op_v1:<userId>:<mergeOpId>` (thuần `INSERT` trong `db.batch()`, chịu được `> 5` lượt thao tác khác), đọc snapshot nhất quán 1 câu CTE (`readCartSnapshotConsistent`), `GET` thuần đọc khi `0` mồ côi (hydrate `cover_url` chỉ ở lớp trình diễn), tỉa mồ côi nguyên tử CAS tăng `cart_version + 1`, tách rõ `outcome: 'rejected_before_write', rollback_confirmed: true` khỏi lỗi `500` mơ hồ, và `syncCartForUser` độc lập đồng hồ (không tự trộn payload không phiên bản cũ, gộp `guest_login` đúng 1 lần kể cả 2 tab đăng nhập song song).
  - [`functions/api/cart/index.ts`](../functions/api/cart/index.ts): `DELETE /api/cart` bắt buộc `expected_version` (chấp nhận `0` khi do máy chủ cấp) + `clear_op_id` xuyên suốt body/query/headers (`428 CART_CLEAR_PRECONDITION_REQUIRED` kèm `reload_required: true`, `400 CART_CLEAR_INVALID_REQUEST` khi sai định dạng hoặc lệch giữa các kênh, `409 CART_VERSION_CONFLICT` trả giỏ mới); `GET /api/cart?check_clear_op_id=...` trả `clear_op_status` (`applied` | `not_found`, *(đính chính ở đợt `48ccb55` — bản nháp cũ từng ghi nhầm `confirmed_cleared`)*).
  - [`functions/api/cart/sync.ts`](../functions/api/cart/sync.ts), [`functions/api/cart/items/index.ts`](../functions/api/cart/items/index.ts), [`functions/api/cart/items/[id].ts`](../functions/api/cart/items/%5Bid%5D.ts): Đồng nhất trả `cart_version` nguyên tử sau mọi thao tác giỏ.
- **Giỏ hàng trình duyệt & Song ngữ (`d68a254`)**:
  - [`src/services/cartService.ts`](../src/services/cartService.ts): Định danh ổn định `member:<id>` đọc từ định dạng token thật `pine_edge_tok_<userId>_...` (bền qua xoay token của A, cô lập tuyệt đối Đăng xuất A → Đăng nhập B), hủy/bỏ qua phản hồi mutation & sync đến trễ (`mutationEpoch` + `mutationRequestSeq`), lưu bền `pendingClearOpsByOwner` và `pendingGuestMerge.mergeOpId` trước lần gửi mạng đầu tiên, đối soát trung thực `reconcilePendingClear` phân biệt `confirmed_op_cleared` / `cart_currently_empty` / `cleared_then_changed` / `unchanged_at_base_version` (tái sử dụng đúng `clearOpId` & `baseVersion` khi thử lại), tách `legacy_unproven` sang `unmergedLocalItems`, gỡ bỏ `clearCart()` không điều kiện cho người dùng đã đăng nhập.
  - [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx): Gắn xác nhận xóa theo `(snapshotItems, snapshotVersion)` với nút `Hủy` autofocus an toàn; giữ nguyên banner `unverified` + nút **Kiểm tra lại giỏ hàng** qua mọi lần đóng/mở ngăn giỏ khi `GET` lỗi; hiển thị thông báo rõ cho `conflict`, `reload_required`, `unmergedLocalItems`.
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json): Khai báo đối xứng toàn bộ khóa `cart.*` và `peerMarket.admin.*` mới (`0` vi phạm `check:i18n`).
- **P2P Admin & `ProductDetailModal` (`2033b08`, `075637c`)**:
  - [`src/admin/utils/peerMarketAdminState.ts`](../src/admin/utils/peerMarketAdminState.ts), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx): Đóng băng `(submittedConfig, baseVersion)` khi lưu, khóa toàn bộ ô nhập khi `saving`/`unverified`/`rechecking`, timeout hữu hạn `12000 ms` (`AbortController`) cho POST/GET, chuyển nút **Làm mới** qua `handleRecheckConfigFromD1` khi có lưu chờ xác nhận và bỏ qua phản hồi `GET` cũ theo `configLoadSeqRef`, bắt buộc `config_version` trên đường trình duyệt (`requireVersion: true`), đưa mọi 2xx thiếu trường, lỗi mạng, timeout và `500` mơ hồ vào `unverified` (**Kiểm tra lại từ D1**, `0` POST thêm), hiển thị xem trước bản live D1 trong banner xung đột `409`.
  - [`src/utils/authReturnContext.ts`](../src/utils/authReturnContext.ts), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/App.tsx`](../src/App.tsx): Lưu và khôi phục `descExpanded` qua `X`, `Escape`, Đăng nhập thành công (cả trạng thái đang mở rộng lẫn đang thu gọn) và tự động đặt lại về thu gọn ngay trong pha render khi chuyển sang sản phẩm khác.
- **Cổng TSC `baselineSha`, CI Full History & Guardrails (`1907bc5`)**:
  - [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs): Xác minh `baselineSha` (`b8f7b2d`) tồn tại và là tổ tiên của `HEAD`, kiểm tra mã thoát mọi lệnh `git`, fail-closed trên shallow clone, xuất đầy đủ `diffBaseMode`, `diffBaseSha`, `scopeLimited`, `checkedChangedTsFiles`, `checkedChangedTsFileList`.
  - [`.github/workflows/ci-deploy-pages.yml`](../.github/workflows/ci-deploy-pages.yml): Đặt `fetch-depth: 0` tại bước checkout để cổng `baselineSha` có đủ lịch sử trên CI.
  - [`scripts/pre-commit-guard.mjs`](../scripts/pre-commit-guard.mjs), [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md), [`scripts/tests/test_engineering_guardrails_v1.ts`](../scripts/tests/test_engineering_guardrails_v1.ts): Đồng bộ trần `KNOWN_ISSUES.md <= 350` dòng (`<= 20` ISSUE) với `AGENTS.md`, bổ sung ca test #7 (`baselineSha` bắt commit giữa + fail-closed shallow clone + từ chối file 351 dòng).
- **Kiểm thử D1 thật & Chromium CDP (`d760a27`, `075637c`)**:
  - [`scripts/tests/test_post_5b082f0_handoff_fixes.ts`](../scripts/tests/test_post_5b082f0_handoff_fixes.ts) (Suite #49 mới, đăng ký trong [`package.json`](../package.json)), [`scripts/tests/test_post_387393f_handoff_fixes.ts`](../scripts/tests/test_post_387393f_handoff_fixes.ts), [`scripts/tests/test_post_2460494_sepay_cart.ts`](../scripts/tests/test_post_2460494_sepay_cart.ts), [`scripts/tests/fixtures/post-a199188-browser-fixture.tsx`](../scripts/tests/fixtures/post-a199188-browser-fixture.tsx), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs).

---

## 3. Kiểm Thử Đã Chạy

1. **Suite #49 trên `schema/d1_prod_schema.sql` thật** (`npm run test:post-5b082f0-handoff`): `5/5 PASS` (`S1.1`, `S2.1`, `S3.1`, `S4.1`, `S5.1`).
2. **Suite #48 (`test:post-387393f-handoff`)**: `7/7 PASS`; **Suite #47 (`test:guardrails`)**: `7/7 PASS`; **Suite #44 (`test:post-2460494-sepay-cart`)**: `27/27 PASS`.
3. **8 Cổng Phát Hành trên Clean Detached Worktree (`run-release-verification.mjs --clean-worktree` trên `075637c`, `DIRTY_FILES = 0`)**: toàn bộ `8/8` cổng PASS (`0` skipped), xuất gói `dist` + `.verified-dist-manifest.json`.
4. **GitHub Actions CI (`run #47655318030`) & Triển khai 1 đường duy nhất (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)**.
5. **Hậu kiểm Production Live chỉ đọc (`verify-pages-release`, `verify-policy-links`, `audit-public-test-artifacts`, cờ Digital/P2P, `DELETE /api/cart` unauth) & Chromium CDP (`--fixture` và `--live`)**.
6. **Kiểm toán UTF-8 tái lập độc lập 4 phạm vi** ([`docs/utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log)).

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ `docs/release_metrics_075637c.json` & Log Đã Commit)

### 4.1. Cổng 8-Gate Clean-Worktree & TSC `baselineSha` (`docs/release_metrics_075637c.json`)
- **SHA xác minh**: `075637c` (`075637ca2ab064f3858ab68b3ecd0c0bd97f3d7e`), `dirtyFiles = 0`, `cleanWorktree = true`, thời điểm `2026-12-06T13:25:16.896Z` → `2026-12-06T13:29:34.884Z`.
- **8/8 Cổng PASS (`0` failed, `0` skipped)**:
  - `tscPass1Exit = 0` ([`tsc_check_success.log`](tsc_check_success.log)).
  - `tscPass2Errors = 1601 <= baselineCurrent = 1601` (`deltaVsCurrentBaseline = 0`, `deltaVsA3f59aa = -11`, `tscFullExitCode = 2`, [`tsc_full_check.log`](tsc_full_check.log)).
  - **`perFileRatchet`**: `diffBaseMode = "baselineSha"`, `diffBaseSha = "b8f7b2d"`, `scopeLimited = false`, **`checkedChangedTsFiles = 26`**, **`perFileDiffZeroPassed = true`**, **`perFileRegressions = []`**, `ratchetGatePassed = true`.
  - **Danh sách đầy đủ `26` tệp `.ts`/`.tsx` đã kiểm trong `checkedChangedTsFileList` (`b8f7b2d..075637c`)**:
    `functions/api/admin/peer-market/[[path]].ts`, `functions/api/cart/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/items/index.ts`, `functions/api/cart/sync.ts`, `functions/services/cart_service.ts`, `functions/services/d1_service.ts`, `functions/services/peer_trade_service.ts`, `scripts/tests/fixtures/post-a199188-browser-fixture.tsx`, `scripts/tests/test_engineering_guardrails_v1.ts`, `scripts/tests/test_post_2460494_sepay_cart.ts`, `scripts/tests/test_post_387393f_handoff_fixes.ts`, `scripts/tests/test_post_5b082f0_handoff_fixes.ts`, `src/App.tsx`, `src/admin/modules/PeerMarketModule.tsx`, `src/admin/utils/peerMarketAdminState.ts`, `src/components/LanguageSelector.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/StoreView.tsx`, `src/components/cart/CartDrawerModal.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/ui/AccessibleModalShell.tsx`, `src/context/LanguageContext.tsx`, `src/services/cartService.ts`, `src/utils/authReturnContext.ts`, `src/utils/productPackageUtils.ts`.
  - `check:rule10 = 0` ([`rule10_secrets_check.log`](rule10_secrets_check.log)), `check:i18n = 0` (`73/73` file, [`i18n_check.log`](i18n_check.log)).
  - **`npm test`**: **`49/49` bộ PASS (`210` checkmarks passed, `0` failed)** ([`test_suite_full.log`](test_suite_full.log)); `cartRiskBrowser` PASS ([`cart_risk_browser.log`](cart_risk_browser.log)).
  - **Canonical Lean Metrics (`leanMatchesDeployExact = true`)**:
    - `AdminApp-DIKyTNjd.js`: **`608,743 B` (`594.48 KiB < 600 KiB`)**, sha256 `4703c8ae60ef104f...`
    - `_worker.js`: **`7,327,409 B` (`6.99 MiB`)**, sha256 `8c87613e7e25d92d...`
    - `dist/`: **`2,570` tệp (`74,385,470 B` / `70.94 MiB`)**, manifest digest `e71f63388a78bb1fb6b09371d0e7aa30e27edc90abda13603ac1bf6e036be541`.

### 4.2. Một Đường Phát Hành Duy Nhất Cho SHA `075637c`
1. **GitHub Actions CI run `#47655318030`** (`075637ca2ab064f3858ab68b3ecd0c0bd97f3d7e`):
   - Job `Test & Clean Build`: **`completed / success`** (100% các bước xanh trên Ubuntu Node 24, bao gồm checkout `fetch-depth: 0`, Rule 10, Clean Build, 49 bộ test).
   - Job `Deploy Cloudflare Pages & Verify X-Build-Id`: dừng trước bước upload Pages tại Bước 6 (cổng D1 CI `7403`, thuộc §6 chờ chủ sở hữu); cả Bước 11 (`universal-mall-shop`) và Bước 12 (`admin-universal-mall`) đều `skipped`.
   - Đối chiếu pre-deploy: cả 2 miền live trước khi upload vẫn phục vụ `X-Build-Id: 5b082f0`.
2. **Triển khai gói verified dist ([`deploy_all_075637c.log`](deploy_all_075637c.log))**:
   - `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,570/2,570` tệp), `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations = 79/79`), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0`.
   - `universal-mall-shop`: `https://6d5e00b5.universal-mall-shop.pages.dev` (`103` tệp upload).
   - `admin-universal-mall`: `https://3ebfa556.admin-universal-mall.pages.dev` (`103` tệp upload).

### 4.3. Hậu Kiểm Production Live (`075637c`) vs Fixture & Kiểm Toán UTF-8 4 Phạm Vi
- **Production Live chỉ đọc (`2026-12-06T13:36:01Z–13:37:53Z`)**:
  - [`verify_pages_release_075637c.log`](verify_pages_release_075637c.log): `EXPECTED_BUILD_ID = 075637c`, `PRODUCTION_VERIFY_EXIT = 0`, `shop_d1_ms = 10–12 ms [10, 11, 11, 12, 10]`, `admin_d1_ms = 8–19 ms [10, 8, 10, 14, 19]`, Queue Worker `/health = 200`.
  - [`verify_policy_links_075637c.log`](verify_policy_links_075637c.log): `EXIT = 0`; [`audit_public_test_artifacts_075637c.log`](audit_public_test_artifacts_075637c.log): `EXIT = 0` (`0` sản phẩm test công khai).
  - Cờ live: `/api/digital/features` (`200`, `075637c`) xác nhận **7/7 cờ `false`**; `/api/peer-market/config` (`200`, `075637c`) xác nhận `enabled: false, allow_create: false, platform_fee_vnd: 0, default_hold_hours: 24, default_offer_ttl_hours: 24`; `DELETE /api/cart` chưa đăng nhập trả `401 CART_UNAUTHORIZED`.
  - **Live Chromium CDP ([`visual_cdp_verify_075637c.log`](visual_cdp_verify_075637c.log), `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`)**:
    - 4 URL EN (`/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`): `html.lang = "en"`, `hasGlobalTranslateNo = false`, `overflowPx = 0`, Back/Forward `popstateBackForwardSynced = true`.
    - Live EN `Shadow Fight 4 VIP` (`1366×768`): mở rộng mô tả → bấm `Sign In to Buy` → đóng `AuthModal` bằng chuột `X` và `Escape` đều giữ **`enDesktop1366Sf4DescExpandedPreservedX = true`**, **`enDesktop1366Sf4DescExpandedPreservedEscape = true`**, và viền focus `solid 2px rgb(124, 58, 237)` khớp `--color-primary` (`outlineMatchesPrimaryToken = true`).
    - Live VI `1366×768` (`reviews` `X`), Live EN Mobile `390×844` (`mobile-buy` `X`), A6 (`9/9` tab VI/EN, `1` `Digital Goods`), M6 (`Đã xác minh` / `Verified`), giỏ khách `0` đều PASS.
- **Chromium CDP Fixture — Đo Số Lần Bấm, HTTP Request & Thao Tác Mô Phỏng Trên Máy Chủ Giả Fixture ([`visual_cdp_fixture_075637c.log`](visual_cdp_fixture_075637c.log), `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`)** *(Lưu ý đính chính ở đợt `48ccb55`: các bộ đếm trong `verify-visual-cdp.mjs --fixture` đo trên **máy chủ giả lập hợp đồng API của fixture**, KHÔNG phải `db.batch()` của SQLite; bằng chứng `db.batch()` thật trên `schema/d1_prod_schema.sql` nằm ở Suite #49 [`test_post_5b082f0_handoff_fixes.ts`](../scripts/tests/test_post_5b082f0_handoff_fixes.ts) và Suite #50 [`test_post_075637c_cart_fixes.ts`](../scripts/tests/test_post_075637c_cart_fixes.ts))*:
  - **Giỏ hàng (`Muse #1`, `#3`, `§1`–`§3`)**:
    - Ca mất phản hồi ở ranh giới client sau khi máy chủ giả fixture đã ghi nhận: **`1` lần bấm = `1` lệnh `DELETE /api/cart` = `1` thao tác xóa mô phỏng trên máy chủ giả fixture** → vào `unverified` (hiện nút **Kiểm tra lại giỏ hàng**, không hiện Retry) → `GET` lỗi + đóng/mở lại ngăn giỏ vẫn giữ nguyên banner `unverified` → Tab 2 thêm món mới → bấm Kiểm tra lại `3` lần (`0` `DELETE` thêm, `0` thao tác xóa mô phỏng thêm) → cập nhật đúng `1` món mới của Tab 2 và reload vẫn còn `1`!
    - Ca Tab A xác nhận tại `v7` trong khi Tab B thêm món `v8`: `409 CART_VERSION_CONFLICT` (**`0` thao tác xóa mô phỏng**).
    - Ca `500` mơ hồ (chưa xóa trên máy chủ giả) → vào `unverified` → Kiểm tra lại thấy giữ nguyên `v8` → mở Thử lại tái sử dụng đúng `clear_op_id` và `expected_version = 8`.
    - Ca replay tầng vận chuyển (gửi lại `DELETE` trùng `clear_op_id` sau khi Tab 2 thêm món): `409 idempotent_replay: true` (**`0` thao tác xóa mô phỏng**).
    - Ca gộp khách đăng nhập thật (`guest_login`): `cartSyncCalls = 1`; tổng cả phiên fixture `075637c`: `cartDeleteCalls = 7`, `cartDeleteBatchesExecuted` (thao tác xóa mô phỏng) `= 3`, `cartGetCalls = 7`, `cartSyncCalls = 1`.
  - **P2P Admin (`Muse #2`, `§4`) ở `1280×720` VI & EN (`overflowPxVi1280 = 0`, `overflowPxReload1280 = 0`)**:
    - Ca mất phản hồi ở ranh giới client sau khi máy chủ đã lưu `48h`: **`1` lần bấm = `1` `POST`** → vào `unverified`, khóa Save & ô nhập → bấm **Làm mới** lúc `GET 500` vẫn giữ nguyên `unverified` → bấm **Kiểm tra lại từ D1** xác nhận `48h` với **tổng `POST` giữ nguyên `1`** (`0` POST trùng).
    - Ca `500` mơ hồ → vào `unverified` (không mở Retry mù); ca `GET` thiếu `config_version` → khóa Save (`0` POST); ca `409` hiển thị xem trước cấu hình live D1; tổng phiên `peerConfigPostCountTotal = 9`, `peerConfigGetCountTotal = 16`.
  - **M5 (`9/9` kịch bản PASS)**: `reviews_x_close_vi_1366x768`, `desktop_buy_x_close_en_1366x768`, `desktop_buy_escape_en_1366x768`, `mobile_buy_x_close_en_390x844`, `fast_click_in_new_modal_honored_immediately`, `login_success_purchased_reviews_input`, `login_success_unpurchased_reviews_heading`, `reviews_500_retry_recovery`, `desc_expanded_preserved_across_auth_return`.
  - **A7 Synthetic Fixture Data (tách biệt hoàn toàn khỏi live)**: `fixtureGeneratedData = true` (`15.000` + `65.000` Core tổng hợp): `days7 = 0`, `days14 = 15.000`, `days30 = 80.000`, `cumulative = 80.000`.
- **Kiểm Toán UTF-8 Độc Lập 4 Phạm Vi ([`utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log), `UTF8_DOCS_FULL_AUDIT_EXIT = 0`)**:

| Phạm vi kiểm tra | Đường dẫn / Script | Số tệp kiểm tra | Số tệp lỗi |
|---|---|---:|---:|
| Log sinh ra trong đợt 8 cổng clean-worktree | `scratch/gate_logs_075637c` (gate 8 kiểm `9` tệp sinh ra trước tự ghi) | `10` (`utf8GateScratchCheckedFiles = 9`) | `0` |
| Log phát hành giám sát | `scripts/check-docs-logs-utf8.mjs` (`check:utf8-logs`) | `75` (`70` lúc pre-deploy) | `0` |
| Toàn bộ `docs/*.log` cấp 1 | `scripts/pre-commit-guard.mjs` (`check:guardrails`) | `186` | `0` |
| Toàn bộ `docs/**/*.log` đệ quy | Quét độc lập đệ quy toàn `docs/` | `201` | `0` |

### 4.4. Bằng Chứng Trực Quan WebP (`docs/visual_evidence/hau_kiem_075637c_06_12/`)

| Tệp WebP | Dung lượng | Khung nhìn & Ngôn ngữ | Nội dung xác minh (Build `075637c`) |
|---|---:|---|---|
| [`live_075637c_focus_ring_sf4_x_en_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_focus_ring_sf4_x_en_1366x768.webp) | `59.2 KiB` | `1366×768` EN (Live) | Live SF4 VIP đóng `AuthModal` bằng chuột `X`: giữ nguyên mô tả đang mở (`Collapse description ^`) + viền focus `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_075637c_focus_ring_sf4_x_en_390x844.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_focus_ring_sf4_x_en_390x844.webp) | `27.7 KiB` | `390×844` EN (Live) | Live Mobile SF4 VIP đóng `X`: viền focus `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_075637c_m5_reviews_vi_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_m5_reviews_vi_1366x768.webp) | `54.8 KiB` | `1366×768` VI (Live) | Live Hiệp Khách Hành VIP đóng `X`: viền focus `--color-primary` quanh nút `Đăng nhập` khu đánh giá |
| [`live_075637c_a6_store_en.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_a6_store_en.webp) | `67.1 KiB` | `1366×768` EN (Live) | Live `/en/store` khớp `9/9` tab, duy nhất `1` `Digital Goods` (`aria-pressed="true"`) |
| [`fixture_cart_lost_response_recheck_vi_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_cart_lost_response_recheck_vi_1366x768.webp) | `33.2 KiB` | `1366×768` VI (Fixture) | Giỏ hàng mất phản hồi sau commit (`1` bấm, `1` DELETE, `1` batch): banner hổ phách `Kiểm tra lại giỏ hàng`, khóa `Xóa tất cả`, không có Retry mù |
| [`fixture_cart_clear_confirm_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_cart_clear_confirm_1366x768.webp) | `32.2 KiB` | `1366×768` VI (Fixture) | Xác nhận xóa giỏ nội bộ (`Hủy` autofocus an toàn), `0` `window.confirm` |
| [`fixture_p2p_lost_response_recheck_en_1280x720.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_p2p_lost_response_recheck_en_1280x720.webp) | `52.1 KiB` | `1280×720` EN (Fixture) | P2P mất phản hồi sau commit `48h` (`1` bấm, `1` POST): khóa Save & ô nhập, nút `Re-check from D1`, `0px` tràn ngang |
| [`fixture_p2p_missing_version_vi_1280x720.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_p2p_missing_version_vi_1280x720.webp) | `54.4 KiB` | `1280×720` VI (Fixture) | P2P thiếu `config_version`: banner cảnh báo VI, khóa Save (`0` POST), `0px` tràn ngang |
| [`fixture_p1_conflict_vi_1280x720.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_p1_conflict_vi_1280x720.webp) | `61.7 KiB` | `1280×720` VI (Fixture) | P2P `409 conflict` VI kèm xem trước bản live D1 & nút `Tải bản hiện hành`, `0px` tràn ngang |

---

## 5. Mã Commit (Commit IDs)

- `d68a254` — Versioned server cart (`wcg_cart_state_v1:*`, op receipts, single-query CTE, atomic orphan pruning, `428`/`400`/`409`) & client lost-response reconciliation (`cartService.ts`, `CartDrawerModal.tsx`, `vi.json`, `en.json`)
- `2033b08` — P2P Admin lost-response reconciliation, required browser `config_version`, finite timeouts, Refresh guard & `ProductDetailModal` `isDescExpanded` preservation across `AuthModal` return
- `1907bc5` — TSC per-file diff gate from `baselineSha` (`b8f7b2d`), CI `fetch-depth: 0` & synchronized `KNOWN_ISSUES.md <= 350`-line guard
- `d760a27` — Suite #49 on real D1 schema & expanded Chromium CDP fixture/live verification
- `075637c` — **Production live SHA** (`PeerMarketModule.tsx` `TS2339` narrowing & `GET /api/cart` hook in Suite #44 `test_post_2460494_sepay_cart.ts`)

---

## 6. Lệnh Khôi Phục (Rollback Tương Thích Trạng Thái Giỏ Cũ/Mới)

> **Lưu ý tương thích dữ liệu khi rollback *(đính chính an toàn ở đợt `48ccb55`)*:** Đợt này **không chạy migration D1 mới** (`schema_migrations = 79/79`). Các khóa trạng thái trong `system_settings` (`wcg_cart_state_v1:*`, `wcg_cart_clear_op_v1:*`, `wcg_cart_merge_op_v1:*`) và khóa trình duyệt hoàn toàn biệt lập, không phá cấu trúc `cart_items` hay `pine_marketplace_cart_v1` của bản `5b082f0`. **TUYỆT ĐỐI KHÔNG chạy lệnh `DELETE FROM system_settings WHERE key LIKE 'wcg_cart_%'`** (xóa hàng loạt biên lai idempotency sẽ phá vỡ bằng chứng chống nhân đôi/chống xóa lặp cho các request đến trễ). Nếu buộc phải lùi về bản chưa phiên bản hóa `5b082f0` rồi nâng cấp lại sau này, giữ nguyên 100% mọi bản ghi biên lai trong `system_settings` và gọi `raiseCartVersionFloor(db, { minStep: 1000, reason: 'rollback_reupgrade' })` khi nâng lại (cơ chế `EFFECTIVE_VERSION_SQL_EXPR` từ `48ccb55` bảo đảm mọi `expected_version` cũ trước rollback đều bị chặn `409`).

```bash
# Khôi phục an toàn bằng git revert (không dùng git reset --hard)
git revert --no-commit 075637c d760a27 1907bc5 2033b08 d68a254
git commit -m "revert: rollback post-5b082f0 handoff fixes to abe8f43/5b082f0"
# Sau đó chạy lại 8-gate clean-worktree và deploy gói verified dist lên cả 2 Pages
```
