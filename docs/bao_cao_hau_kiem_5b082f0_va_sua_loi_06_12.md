# Bao Cao Hau Kiem Dot `5b082f0` / `abe8f43` & Sua Loi Toan Dien (`Muse #1–#3` + `Koda §1–§5b` + Bo Sung `§1–§5`) — SHA `075637c` (06/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi & Rang buoc an toan Production (`100%` tuan thu)**:
> - Chi tac dong **Universal Mall** (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`).
> - **`0` migration D1 moi** (`schema_migrations = 79/79` giu nguyen toan ven).
> - **`0` chinh sua/truy van `apps/scamer/**` hay bang Scamer**.
> - **KHONG chay `K2 --apply`** (`K2` da hoan tat, giu nguyen mo ta that tren live).
> - Giu nguyen khoa D1 `key_system_master`, giu **TAT** 7/7 co tinh nang so (`/api/digital/features`) va 3 cong tac thi diem P2P (`/api/peer-market/config`: `enabled: false, allow_create: false, default_hold_hours: 24, default_offer_ttl_hours: 24`).
> - Khong dung nhom `§B` / `§6` cho chu so huu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, `tomar@synqp.com`, scam v1.4, mo ta EN `B13`); `C1–C10` de sang dot rieng theo phe duyet.

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **`Muse #1` & Bo Sung `§1`–`§3` (Xoa Gio Hang Mat Phan Hoi, Xung Dot Da Tab, Lech Dong Ho & Tach Doc/Tia Mo Coi)**:
   - `DELETE /api/cart` truoc day chua gan phien ban may chu (`cart_version`) hay ma phien thao tac (`clear_op_id`), nen: (a) nguoi dung bam xac nhan o Tab A trong luc Tab B vua them mon moi van co the xoa luon mon moi cua Tab B; (b) neu `DELETE` da commit tren D1 nhung mat phan hoi o ranh gioi trinh duyet, bam **Thu lai xoa** se gui `DELETE` moi xoa nham mon vua them; (c) khoa chong race cu `wcg_cart_clear_guards_v1` dua vao moc thoi gian dong ho may khach (`client_started_at_ms`) va tu het han TTL.
   - Doc gio cu thuc hien 2 truy van tach roi (`cart_items` va `system_settings`), co the ghep lech `items@N` voi `version@N+1`; `GET /api/cart` con am tham chay `UPDATE cart_items` ghi de `cover_url` va xoa mo coi tach khoi `cart_version`.
   - Phia client (`cartService.ts` + `CartDrawerModal.tsx`): thieu dinh danh tai khoan on dinh `member:<id>` (de co lap Dang xuat A → Dang nhap B nhung van giu `pendingClearOp` khi xoay token cua chinh A), thieu luu ben `pendingClearOpsByOwner` qua lan dong/mo ngan gio khi `GET` loi, va gio localStorage cu thieu metadata (`legacy_unproven`) khong duoc tu dong tron vao D1.
2. **`Muse #2` & Bo Sung `§4` (P2P Admin Mat Phan Hoi, Timeout Vo Han, Race Nut Lam Moi & `config_version` Bat Buoc)**:
   - `PeerMarketModule.tsx` truoc day phan loai loi mang (`TypeError`) va HTTP `500` mo ho (thieu ma loi `PEER_CONFIG_WRITE_FAILED` xac nhan chua ghi) thanh `write_failed` kem nut **Thu luu lai** — de tao POST trung khi ghi thuc te da commit truoc luc dut mang.
   - Thieu timeout huu han (`AbortController`), chua dong bang `(submittedConfig, baseVersion)` khi dang luu, nut **Lam moi** co the ghi de trang thai `unverified` hoac nhan phan hoi `GET` cu den tre, va duong trinh duyet chua bat buoc co `config_version` hop le.
3. **`Koda §5b` & Bo Sung `§4` (`ProductDetailModal` Mat Trang Thai Mo Rong Mo Ta Khi Quay Lai Tu `AuthModal`)**:
   - `authReturnContext.ts` va `App.tsx` chi luu `product`, `packageId`, `triggerSlot` ma chua luu `descExpanded`; dong thoi `ProductDetailModal.tsx` dat cung `setIsDescExpanded(false)` trong `useEffect([product?.id, initialPackageId])` va chua dong bo reset ngay pha render khi doi sang san pham khac (gay nhay 1 frame trang thai mo rong cu).
4. **`Koda §1`–`§5a` & Bo Sung `§5` (Cong TSC `Per-File Diff-Zero` Chi So `HEAD~1`, Lech Tran `KNOWN_ISSUES` 260 vs 350 Dong & Doi Soat Log UTF-8)**:
   - `collectChangedFilesForDiffGate` truoc day chay `git diff --name-only HEAD~1..HEAD`, bo sot toan bo file `.ts`/`.tsx` sua o cac commit giua trong cung mot nhanh phat hanh; CI `.github/workflows/ci-deploy-pages.yml` mac dinh shallow clone (`fetch-depth: 1`) khien khong doc duoc lich su tu `baselineSha`.
   - `scripts/pre-commit-guard.mjs` dat tran `260` dong cho `KNOWN_ISSUES.md` trong khi `AGENTS.md` quy dinh `<= 350` dong (`<= 20` ISSUE).
   - Bao cao dot `5b082f0` va `ae9f75f` can bo sung du 8 ten kich ban M5 nguyen van, tach ro 4 pham vi dem file `.log` UTF-8 trong log tai lap doc lap va ghi chu minh bach viec commit `ae9f75f` chuyen ma `docs/scamer_live_verify.log`.

---

## 2. File Da Sua / Tao Moi

- **Gio hang may chu & API (`d68a254`)**:
  - [`functions/services/cart_service.ts`](../functions/services/cart_service.ts): Phien ban gio nguyen tu `wcg_cart_state_v1:<userId>` (`0` migration moi, `0` TTL), bien lai ben vung `wcg_cart_clear_op_v1:<userId>:<clearOpId>` & `wcg_cart_merge_op_v1:<userId>:<mergeOpId>` (thuan `INSERT` trong `db.batch()`, chiu duoc `> 5` luot thao tac khac), doc snapshot nhat quan 1 cau CTE (`readCartSnapshotConsistent`), `GET` thuan doc khi `0` mo coi (hydrate `cover_url` chi o lop trinh dien), tia mo coi nguyen tu CAS tang `cart_version + 1`, tach ro `outcome: 'rejected_before_write', rollback_confirmed: true` khoi loi `500` mo ho, va `syncCartForUser` doc lap dong ho (khong tu tron payload khong phien ban cu, gop `guest_login` dung 1 lan ke ca 2 tab dang nhap song song).
  - [`functions/api/cart/index.ts`](../functions/api/cart/index.ts): `DELETE /api/cart` bat buoc `expected_version` (chap nhan `0` khi do may chu cap) + `clear_op_id` xuyen suot body/query/headers (`428 CART_CLEAR_PRECONDITION_REQUIRED` kem `reload_required: true`, `400 CART_CLEAR_INVALID_REQUEST` khi sai dinh dang hoac lech giua cac kenh, `409 CART_VERSION_CONFLICT` tra gio moi); `GET /api/cart?check_clear_op_id=...` tra `clear_op_status` (`applied` | `not_found`, *(dinh chinh o dot `48ccb55` — ban nhap cu tung ghi nham `confirmed_cleared`)*).
  - [`functions/api/cart/sync.ts`](../functions/api/cart/sync.ts), [`functions/api/cart/items/index.ts`](../functions/api/cart/items/index.ts), [`functions/api/cart/items/[id].ts`](../functions/api/cart/items/%5Bid%5D.ts): Dong nhat tra `cart_version` nguyen tu sau moi thao tac gio.
- **Gio hang trinh duyet & Song ngu (`d68a254`)**:
  - [`src/services/cartService.ts`](../src/services/cartService.ts): Dinh danh on dinh `member:<id>` doc tu dinh dang token that `pine_edge_tok_<userId>_...` (ben qua xoay token cua A, co lap tuyet doi Dang xuat A → Dang nhap B), huy/bo qua phan hoi mutation & sync den tre (`mutationEpoch` + `mutationRequestSeq`), luu ben `pendingClearOpsByOwner` va `pendingGuestMerge.mergeOpId` truoc lan gui mang dau tien, doi soat trung thuc `reconcilePendingClear` phan biet `confirmed_op_cleared` / `cart_currently_empty` / `cleared_then_changed` / `unchanged_at_base_version` (tai su dung dung `clearOpId` & `baseVersion` khi thu lai), tach `legacy_unproven` sang `unmergedLocalItems`, go bo `clearCart()` khong dieu kien cho nguoi dung da dang nhap.
  - [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx): Gan xac nhan xoa theo `(snapshotItems, snapshotVersion)` voi nut `Huy` autofocus an toan; giu nguyen banner `unverified` + nut **Kiem tra lai gio hang** qua moi lan dong/mo ngan gio khi `GET` loi; hien thi thong bao ro cho `conflict`, `reload_required`, `unmergedLocalItems`.
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json): Khai bao doi xung toan bo khoa `cart.*` va `peerMarket.admin.*` moi (`0` vi pham `check:i18n`).
- **P2P Admin & `ProductDetailModal` (`2033b08`, `075637c`)**:
  - [`src/admin/utils/peerMarketAdminState.ts`](../src/admin/utils/peerMarketAdminState.ts), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx): Dong bang `(submittedConfig, baseVersion)` khi luu, khoa toan bo o nhap khi `saving`/`unverified`/`rechecking`, timeout huu han `12000 ms` (`AbortController`) cho POST/GET, chuyen nut **Lam moi** qua `handleRecheckConfigFromD1` khi co luu cho xac nhan va bo qua phan hoi `GET` cu theo `configLoadSeqRef`, bat buoc `config_version` tren duong trinh duyet (`requireVersion: true`), dua moi 2xx thieu truong, loi mang, timeout va `500` mo ho vao `unverified` (**Kiem tra lai tu D1**, `0` POST them), hien thi xem truoc ban live D1 trong banner xung dot `409`.
  - [`src/utils/authReturnContext.ts`](../src/utils/authReturnContext.ts), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/App.tsx`](../src/App.tsx): Luu va khoi phuc `descExpanded` qua `X`, `Escape`, Dang nhap thanh cong (ca trang thai dang mo rong lan dang thu gon) va tu dong dat lai ve thu gon ngay trong pha render khi chuyen sang san pham khac.
- **Cong TSC `baselineSha`, CI Full History & Guardrails (`1907bc5`)**:
  - [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs): Xac minh `baselineSha` (`b8f7b2d`) ton tai va la to tien cua `HEAD`, kiem tra ma thoat moi lenh `git`, fail-closed tren shallow clone, xuat day du `diffBaseMode`, `diffBaseSha`, `scopeLimited`, `checkedChangedTsFiles`, `checkedChangedTsFileList`.
  - [`.github/workflows/ci-deploy-pages.yml`](../.github/workflows/ci-deploy-pages.yml): Dat `fetch-depth: 0` tai buoc checkout de cong `baselineSha` co du lich su tren CI.
  - [`scripts/pre-commit-guard.mjs`](../scripts/pre-commit-guard.mjs), [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md), [`scripts/tests/test_engineering_guardrails_v1.ts`](../scripts/tests/test_engineering_guardrails_v1.ts): Dong bo tran `KNOWN_ISSUES.md <= 350` dong (`<= 20` ISSUE) voi `AGENTS.md`, bo sung ca test #7 (`baselineSha` bat commit giua + fail-closed shallow clone + tu choi file 351 dong).
- **Kiem thu D1 that & Chromium CDP (`d760a27`, `075637c`)**:
  - [`scripts/tests/test_post_5b082f0_handoff_fixes.ts`](../scripts/tests/test_post_5b082f0_handoff_fixes.ts) (Suite #49 moi, dang ky trong [`package.json`](../package.json)), [`scripts/tests/test_post_387393f_handoff_fixes.ts`](../scripts/tests/test_post_387393f_handoff_fixes.ts), [`scripts/tests/test_post_2460494_sepay_cart.ts`](../scripts/tests/test_post_2460494_sepay_cart.ts), [`scripts/tests/fixtures/post-a199188-browser-fixture.tsx`](../scripts/tests/fixtures/post-a199188-browser-fixture.tsx), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs).

---

## 3. Kiem Thu Da Chay

1. **Suite #49 tren `schema/d1_prod_schema.sql` that** (`npm run test:post-5b082f0-handoff`): `5/5 PASS` (`S1.1`, `S2.1`, `S3.1`, `S4.1`, `S5.1`).
2. **Suite #48 (`test:post-387393f-handoff`)**: `7/7 PASS`; **Suite #47 (`test:guardrails`)**: `7/7 PASS`; **Suite #44 (`test:post-2460494-sepay-cart`)**: `27/27 PASS`.
3. **8 Cong Phat Hanh tren Clean Detached Worktree (`run-release-verification.mjs --clean-worktree` tren `075637c`, `DIRTY_FILES = 0`)**: toan bo `8/8` cong PASS (`0` skipped), xuat goi `dist` + `.verified-dist-manifest.json`.
4. **GitHub Actions CI (`run #47655318030`) & Trien khai 1 duong duy nhat (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)**.
5. **Hau kiem Production Live chi doc (`verify-pages-release`, `verify-policy-links`, `audit-public-test-artifacts`, co Digital/P2P, `DELETE /api/cart` unauth) & Chromium CDP (`--fixture` va `--live`)**.
6. **Kiem toan UTF-8 tai lap doc lap 4 pham vi** ([`docs/utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log)).

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu `docs/release_metrics_075637c.json` & Log Da Commit)

### 4.1. Cong 8-Gate Clean-Worktree & TSC `baselineSha` (`docs/release_metrics_075637c.json`)
- **SHA xac minh**: `075637c` (`075637ca2ab064f3858ab68b3ecd0c0bd97f3d7e`), `dirtyFiles = 0`, `cleanWorktree = true`, thoi diem `2026-12-06T13:25:16.896Z` → `2026-12-06T13:29:34.884Z`.
- **8/8 Cong PASS (`0` failed, `0` skipped)**:
  - `tscPass1Exit = 0` ([`tsc_check_success.log`](tsc_check_success.log)).
  - `tscPass2Errors = 1601 <= baselineCurrent = 1601` (`deltaVsCurrentBaseline = 0`, `deltaVsA3f59aa = -11`, `tscFullExitCode = 2`, [`tsc_full_check.log`](tsc_full_check.log)).
  - **`perFileRatchet`**: `diffBaseMode = "baselineSha"`, `diffBaseSha = "b8f7b2d"`, `scopeLimited = false`, **`checkedChangedTsFiles = 26`**, **`perFileDiffZeroPassed = true`**, **`perFileRegressions = []`**, `ratchetGatePassed = true`.
  - **Danh sach day du `26` tep `.ts`/`.tsx` da kiem trong `checkedChangedTsFileList` (`b8f7b2d..075637c`)**:
    `functions/api/admin/peer-market/[[path]].ts`, `functions/api/cart/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/items/index.ts`, `functions/api/cart/sync.ts`, `functions/services/cart_service.ts`, `functions/services/d1_service.ts`, `functions/services/peer_trade_service.ts`, `scripts/tests/fixtures/post-a199188-browser-fixture.tsx`, `scripts/tests/test_engineering_guardrails_v1.ts`, `scripts/tests/test_post_2460494_sepay_cart.ts`, `scripts/tests/test_post_387393f_handoff_fixes.ts`, `scripts/tests/test_post_5b082f0_handoff_fixes.ts`, `src/App.tsx`, `src/admin/modules/PeerMarketModule.tsx`, `src/admin/utils/peerMarketAdminState.ts`, `src/components/LanguageSelector.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/StoreView.tsx`, `src/components/cart/CartDrawerModal.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/ui/AccessibleModalShell.tsx`, `src/context/LanguageContext.tsx`, `src/services/cartService.ts`, `src/utils/authReturnContext.ts`, `src/utils/productPackageUtils.ts`.
  - `check:rule10 = 0` ([`rule10_secrets_check.log`](rule10_secrets_check.log)), `check:i18n = 0` (`73/73` file, [`i18n_check.log`](i18n_check.log)).
  - **`npm test`**: **`49/49` bo PASS (`210` checkmarks passed, `0` failed)** ([`test_suite_full.log`](test_suite_full.log)); `cartRiskBrowser` PASS ([`cart_risk_browser.log`](cart_risk_browser.log)).
  - **Canonical Lean Metrics (`leanMatchesDeployExact = true`)**:
    - `AdminApp-DIKyTNjd.js`: **`608,743 B` (`594.48 KiB < 600 KiB`)**, sha256 `4703c8ae60ef104f...`
    - `_worker.js`: **`7,327,409 B` (`6.99 MiB`)**, sha256 `8c87613e7e25d92d...`
    - `dist/`: **`2,570` tep (`74,385,470 B` / `70.94 MiB`)**, manifest digest `e71f63388a78bb1fb6b09371d0e7aa30e27edc90abda13603ac1bf6e036be541`.

### 4.2. Mot Duong Phat Hanh Duy Nhat Cho SHA `075637c`
1. **GitHub Actions CI run `#47655318030`** (`075637ca2ab064f3858ab68b3ecd0c0bd97f3d7e`):
   - Job `Test & Clean Build`: **`completed / success`** (100% cac buoc xanh tren Ubuntu Node 24, bao gom checkout `fetch-depth: 0`, Rule 10, Clean Build, 49 bo test).
   - Job `Deploy Cloudflare Pages & Verify X-Build-Id`: dung truoc buoc upload Pages tai Buoc 6 (cong D1 CI `7403`, thuoc §6 cho chu so huu); ca Buoc 11 (`universal-mall-shop`) va Buoc 12 (`admin-universal-mall`) deu `skipped`.
   - Doi chieu pre-deploy: ca 2 mien live truoc khi upload van phuc vu `X-Build-Id: 5b082f0`.
2. **Trien khai goi verified dist ([`deploy_all_075637c.log`](deploy_all_075637c.log))**:
   - `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,570/2,570` tep), `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations = 79/79`), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0`.
   - `universal-mall-shop`: `https://6d5e00b5.universal-mall-shop.pages.dev` (`103` tep upload).
   - `admin-universal-mall`: `https://3ebfa556.admin-universal-mall.pages.dev` (`103` tep upload).

### 4.3. Hau Kiem Production Live (`075637c`) vs Fixture & Kiem Toan UTF-8 4 Pham Vi
- **Production Live chi doc (`2026-12-06T13:36:01Z–13:37:53Z`)**:
  - [`verify_pages_release_075637c.log`](verify_pages_release_075637c.log): `EXPECTED_BUILD_ID = 075637c`, `PRODUCTION_VERIFY_EXIT = 0`, `shop_d1_ms = 10–12 ms [10, 11, 11, 12, 10]`, `admin_d1_ms = 8–19 ms [10, 8, 10, 14, 19]`, Queue Worker `/health = 200`.
  - [`verify_policy_links_075637c.log`](verify_policy_links_075637c.log): `EXIT = 0`; [`audit_public_test_artifacts_075637c.log`](audit_public_test_artifacts_075637c.log): `EXIT = 0` (`0` san pham test cong khai).
  - Co live: `/api/digital/features` (`200`, `075637c`) xac nhan **7/7 co `false`**; `/api/peer-market/config` (`200`, `075637c`) xac nhan `enabled: false, allow_create: false, platform_fee_vnd: 0, default_hold_hours: 24, default_offer_ttl_hours: 24`; `DELETE /api/cart` chua dang nhap tra `401 CART_UNAUTHORIZED`.
  - **Live Chromium CDP ([`visual_cdp_verify_075637c.log`](visual_cdp_verify_075637c.log), `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`)**:
    - 4 URL EN (`/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`): `html.lang = "en"`, `hasGlobalTranslateNo = false`, `overflowPx = 0`, Back/Forward `popstateBackForwardSynced = true`.
    - Live EN `Shadow Fight 4 VIP` (`1366×768`): mo rong mo ta → bam `Sign In to Buy` → dong `AuthModal` bang chuot `X` va `Escape` deu giu **`enDesktop1366Sf4DescExpandedPreservedX = true`**, **`enDesktop1366Sf4DescExpandedPreservedEscape = true`**, va vien focus `solid 2px rgb(124, 58, 237)` khop `--color-primary` (`outlineMatchesPrimaryToken = true`).
    - Live VI `1366×768` (`reviews` `X`), Live EN Mobile `390×844` (`mobile-buy` `X`), A6 (`9/9` tab VI/EN, `1` `Digital Goods`), M6 (`Da xac minh` / `Verified`), gio khach `0` deu PASS.
- **Chromium CDP Fixture — Do So Lan Bam, HTTP Request & Thao Tac Mo Phong Tren May Chu Gia Fixture ([`visual_cdp_fixture_075637c.log`](visual_cdp_fixture_075637c.log), `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`)** *(Luu y dinh chinh o dot `48ccb55`: cac bo dem trong `verify-visual-cdp.mjs --fixture` do tren **may chu gia lap hop dong API cua fixture**, KHONG phai `db.batch()` cua SQLite; bang chung `db.batch()` that tren `schema/d1_prod_schema.sql` nam o Suite #49 [`test_post_5b082f0_handoff_fixes.ts`](../scripts/tests/test_post_5b082f0_handoff_fixes.ts) va Suite #50 [`test_post_075637c_cart_fixes.ts`](../scripts/tests/test_post_075637c_cart_fixes.ts))*:
  - **Gio hang (`Muse #1`, `#3`, `§1`–`§3`)**:
    - Ca mat phan hoi o ranh gioi client sau khi may chu gia fixture da ghi nhan: **`1` lan bam = `1` lenh `DELETE /api/cart` = `1` thao tac xoa mo phong tren may chu gia fixture** → vao `unverified` (hien nut **Kiem tra lai gio hang**, khong hien Retry) → `GET` loi + dong/mo lai ngan gio van giu nguyen banner `unverified` → Tab 2 them mon moi → bam Kiem tra lai `3` lan (`0` `DELETE` them, `0` thao tac xoa mo phong them) → cap nhat dung `1` mon moi cua Tab 2 va reload van con `1`!
    - Ca Tab A xac nhan tai `v7` trong khi Tab B them mon `v8`: `409 CART_VERSION_CONFLICT` (**`0` thao tac xoa mo phong**).
    - Ca `500` mo ho (chua xoa tren may chu gia) → vao `unverified` → Kiem tra lai thay giu nguyen `v8` → mo Thu lai tai su dung dung `clear_op_id` va `expected_version = 8`.
    - Ca replay tang van chuyen (gui lai `DELETE` trung `clear_op_id` sau khi Tab 2 them mon): `409 idempotent_replay: true` (**`0` thao tac xoa mo phong**).
    - Ca gop khach dang nhap that (`guest_login`): `cartSyncCalls = 1`; tong ca phien fixture `075637c`: `cartDeleteCalls = 7`, `cartDeleteBatchesExecuted` (thao tac xoa mo phong) `= 3`, `cartGetCalls = 7`, `cartSyncCalls = 1`.
  - **P2P Admin (`Muse #2`, `§4`) o `1280×720` VI & EN (`overflowPxVi1280 = 0`, `overflowPxReload1280 = 0`)**:
    - Ca mat phan hoi o ranh gioi client sau khi may chu da luu `48h`: **`1` lan bam = `1` `POST`** → vao `unverified`, khoa Save & o nhap → bam **Lam moi** luc `GET 500` van giu nguyen `unverified` → bam **Kiem tra lai tu D1** xac nhan `48h` voi **tong `POST` giu nguyen `1`** (`0` POST trung).
    - Ca `500` mo ho → vao `unverified` (khong mo Retry mu); ca `GET` thieu `config_version` → khoa Save (`0` POST); ca `409` hien thi xem truoc cau hinh live D1; tong phien `peerConfigPostCountTotal = 9`, `peerConfigGetCountTotal = 16`.
  - **M5 (`9/9` kich ban PASS)**: `reviews_x_close_vi_1366x768`, `desktop_buy_x_close_en_1366x768`, `desktop_buy_escape_en_1366x768`, `mobile_buy_x_close_en_390x844`, `fast_click_in_new_modal_honored_immediately`, `login_success_purchased_reviews_input`, `login_success_unpurchased_reviews_heading`, `reviews_500_retry_recovery`, `desc_expanded_preserved_across_auth_return`.
  - **A7 Synthetic Fixture Data (tach biet hoan toan khoi live)**: `fixtureGeneratedData = true` (`15.000` + `65.000` Core tong hop): `days7 = 0`, `days14 = 15.000`, `days30 = 80.000`, `cumulative = 80.000`.
- **Kiem Toan UTF-8 Doc Lap 4 Pham Vi ([`utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log), `UTF8_DOCS_FULL_AUDIT_EXIT = 0`)**:

| Pham vi kiem tra | Duong dan / Script | So tep kiem tra | So tep loi |
|---|---|---:|---:|
| Log sinh ra trong dot 8 cong clean-worktree | `scratch/gate_logs_075637c` (gate 8 kiem `9` tep sinh ra truoc tu ghi) | `10` (`utf8GateScratchCheckedFiles = 9`) | `0` |
| Log phat hanh giam sat | `scripts/check-docs-logs-utf8.mjs` (`check:utf8-logs`) | `75` (`70` luc pre-deploy) | `0` |
| Toan bo `docs/*.log` cap 1 | `scripts/pre-commit-guard.mjs` (`check:guardrails`) | `186` | `0` |
| Toan bo `docs/**/*.log` de quy | Quet doc lap de quy toan `docs/` | `201` | `0` |

### 4.4. Bang Chung Truc Quan WebP (`docs/visual_evidence/hau_kiem_075637c_06_12/`)

| Tep WebP | Dung luong | Khung nhin & Ngon ngu | Noi dung xac minh (Build `075637c`) |
|---|---:|---|---|
| [`live_075637c_focus_ring_sf4_x_en_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_focus_ring_sf4_x_en_1366x768.webp) | `59.2 KiB` | `1366×768` EN (Live) | Live SF4 VIP dong `AuthModal` bang chuot `X`: giu nguyen mo ta dang mo (`Collapse description ^`) + vien focus `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_075637c_focus_ring_sf4_x_en_390x844.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_focus_ring_sf4_x_en_390x844.webp) | `27.7 KiB` | `390×844` EN (Live) | Live Mobile SF4 VIP dong `X`: vien focus `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_075637c_m5_reviews_vi_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_m5_reviews_vi_1366x768.webp) | `54.8 KiB` | `1366×768` VI (Live) | Live Hiep Khach Hanh VIP dong `X`: vien focus `--color-primary` quanh nut `Dang nhap` khu danh gia |
| [`live_075637c_a6_store_en.webp`](visual_evidence/hau_kiem_075637c_06_12/live_075637c_a6_store_en.webp) | `67.1 KiB` | `1366×768` EN (Live) | Live `/en/store` khop `9/9` tab, duy nhat `1` `Digital Goods` (`aria-pressed="true"`) |
| [`fixture_cart_lost_response_recheck_vi_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_cart_lost_response_recheck_vi_1366x768.webp) | `33.2 KiB` | `1366×768` VI (Fixture) | Gio hang mat phan hoi sau commit (`1` bam, `1` DELETE, `1` batch): banner ho phach `Kiem tra lai gio hang`, khoa `Xoa tat ca`, khong co Retry mu |
| [`fixture_cart_clear_confirm_1366x768.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_cart_clear_confirm_1366x768.webp) | `32.2 KiB` | `1366×768` VI (Fixture) | Xac nhan xoa gio noi bo (`Huy` autofocus an toan), `0` `window.confirm` |
| [`fixture_p2p_lost_response_recheck_en_1280x720.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_p2p_lost_response_recheck_en_1280x720.webp) | `52.1 KiB` | `1280×720` EN (Fixture) | P2P mat phan hoi sau commit `48h` (`1` bam, `1` POST): khoa Save & o nhap, nut `Re-check from D1`, `0px` tran ngang |
| [`fixture_p2p_missing_version_vi_1280x720.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_p2p_missing_version_vi_1280x720.webp) | `54.4 KiB` | `1280×720` VI (Fixture) | P2P thieu `config_version`: banner canh bao VI, khoa Save (`0` POST), `0px` tran ngang |
| [`fixture_p1_conflict_vi_1280x720.webp`](visual_evidence/hau_kiem_075637c_06_12/fixture_p1_conflict_vi_1280x720.webp) | `61.7 KiB` | `1280×720` VI (Fixture) | P2P `409 conflict` VI kem xem truoc ban live D1 & nut `Tai ban hien hanh`, `0px` tran ngang |

---

## 5. Ma Commit (Commit IDs)

- `d68a254` — Versioned server cart (`wcg_cart_state_v1:*`, op receipts, single-query CTE, atomic orphan pruning, `428`/`400`/`409`) & client lost-response reconciliation (`cartService.ts`, `CartDrawerModal.tsx`, `vi.json`, `en.json`)
- `2033b08` — P2P Admin lost-response reconciliation, required browser `config_version`, finite timeouts, Refresh guard & `ProductDetailModal` `isDescExpanded` preservation across `AuthModal` return
- `1907bc5` — TSC per-file diff gate from `baselineSha` (`b8f7b2d`), CI `fetch-depth: 0` & synchronized `KNOWN_ISSUES.md <= 350`-line guard
- `d760a27` — Suite #49 on real D1 schema & expanded Chromium CDP fixture/live verification
- `075637c` — **Production live SHA** (`PeerMarketModule.tsx` `TS2339` narrowing & `GET /api/cart` hook in Suite #44 `test_post_2460494_sepay_cart.ts`)

---

## 6. Lenh Khoi Phuc (Rollback Tuong Thich Trang Thai Gio Cu/Moi)

> **Luu y tuong thich du lieu khi rollback *(dinh chinh an toan o dot `48ccb55`)*:** Dot nay **khong chay migration D1 moi** (`schema_migrations = 79/79`). Cac khoa trang thai trong `system_settings` (`wcg_cart_state_v1:*`, `wcg_cart_clear_op_v1:*`, `wcg_cart_merge_op_v1:*`) va khoa trinh duyet hoan toan biet lap, khong pha cau truc `cart_items` hay `pine_marketplace_cart_v1` cua ban `5b082f0`. **TUYET DOI KHONG chay lenh `DELETE FROM system_settings WHERE key LIKE 'wcg_cart_%'`** (xoa hang loat bien lai idempotency se pha vo bang chung chong nhan doi/chong xoa lap cho cac request den tre). Neu buoc phai lui ve ban chua phien ban hoa `5b082f0` roi nang cap lai sau nay, giu nguyen 100% moi ban ghi bien lai trong `system_settings` va goi `raiseCartVersionFloor(db, { minStep: 1000, reason: 'rollback_reupgrade' })` khi nang lai (co che `EFFECTIVE_VERSION_SQL_EXPR` tu `48ccb55` bao dam moi `expected_version` cu truoc rollback deu bi chan `409`).

```bash
# Khoi phuc an toan bang git revert (khong dung git reset --hard)
git revert --no-commit 075637c d760a27 1907bc5 2033b08 d68a254
git commit -m "revert: rollback post-5b082f0 handoff fixes to abe8f43/5b082f0"
# Sau do chay lai 8-gate clean-worktree va deploy goi verified dist len ca 2 Pages
```
