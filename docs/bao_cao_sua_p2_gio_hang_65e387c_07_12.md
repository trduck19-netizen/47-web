# Bao Cao Sua Loi P2 Gio Hang Da Tab (`v81` Cu De `v82` Moi) — SHA `65e387c` (07/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi**: Chi thuoc **Universal Mall** (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, D1 `47webdanganh`).
> **Ranh gioi an toan giu nguyen 100%**: `0` migration D1 moi (`schema_migrations = 79/79`), `0` chinh sua/truy van `apps/scamer/**` hay bang Scamer, KHONG chay `K2 --apply`, giu nguyen `key_system_master`, giu nguyen TAT `7/7` co tinh nang hang so & `3` cong tac P2P Pilot (`24h`), khong dung nhom §6 cho chu so huu, va `0` lenh xoa hang loat bien lai `wcg_cart_*`.

---

## 1. Nguyen Nhan Goc Re (Root Cause)

- **Trieu chung tai hien (tren Chromium du lieu thu)**: Tab B da them mon moi vao gio va dat phien ban may chu `v82`. Khi Tab A nhan phan hoi `DELETE /api/cart` den tre mang `cart_version = 81` va danh sach rong `items = []`, ca Tab A lan Tab B deu bi ghi de hien thi gio trong, trong khi may chu D1 van giu nguyen mon o `v82` (bam lam moi trang thi mon xuat hien lai). *(Dinh chinh `§3` ngay `07/12/2026`: bo so dem `2/2` khong trich xuat tu log may.)*
- **Nguyen nhan sau trong ma nguon (`src/services/cartService.ts`)**:
  - Truoc `acbfa07`, trong 10 vi tri ghi `serverConfirmedItems` & `serverVersion` vao IndexedDB (`universal_mall_cart_v2`) khi nhan phan hoi HTTP tu may chu, **chi duy nhat `refreshFromServer()`** co dieu kien chan `freshVersion < next.serverVersion`.
  - **9 vi tri con lai** — gom `clearCartVerified()` (khi `DELETE /api/cart` tra `2xx` rong), `reconcilePendingClear()`, nhanh `DELETE 409`/idempotent replay, `POST/PUT/DELETE /api/cart/items`, `POST /api/cart/sync`, va nhanh doi soat `check_item_op_id` — deu ghi de truc tiep `next.serverVersion = result.cartVersion` va `next.serverConfirmedItems = sanitized` ma **khong so sanh phien ban don dieu**.
  - Ket qua la phan hoi `DELETE v81 []` den tre ghi lui `82 → 81` va xoa `serverConfirmedItems` thanh `[]` ngay trong IndexedDB dung chung, roi phat `BroadcastChannel` (`CART_UPDATED`) keo ca Tab B tut ve gio trong.
  - Ngoai ra, `applyCommittedRecord()` chua co rao `revisionSeq < this.lastAppliedRevisionSeq` khi cac promise ghi dong thoi hoan tat nguoc thu tu, va `scripts/tests/test_sponsored_slots_and_auctions.ts:346` ghi cung ngay `'2026-12-06'` nen tu chuyen thanh ngay qua khu khi buoc sang `00:00` ngay `07/12/2026` (UTC+7).

---

## 2. File Da Sua

1. [`src/services/cartService.ts`](../src/services/cartService.ts):
   - Tap trung toan bo **10/10** vi tri cap nhat snapshot may chu qua **1 ham chuan duy nhat** `applyAuthoritativeServerSnapshotIfNewer(next, { ownerId, items, version, versionFloor, capabilities })` (`git grep -n "serverVersion ="` chi con duy nhat 1 phep gan so trong toan tep): moi phan hoi mang `version < next.serverVersion` cua cung `ownerId` deu bi bo qua hoan toan (khong ha phien ban, khong ghi de `serverConfirmedItems`, giu nguyen trang thai `v82` da xac nhan).
   - Bo sung rao `record.revisionSeq < this.lastAppliedRevisionSeq` trong `applyCommittedRecord()` chong ghi lui trong cung tab.
   - Trong `clearCartVerified()` (nhanh `DELETE 2xx` tra rong) va `reconcilePendingClear()`: khi phan hoi `v81 []` bi tu choi vi kho IndexedDB da o `v82 [item]`, xoa sach `pendingClearOpsByOwner[liveOwner]` (khong con treo banner loi), **khong goi `abortActiveSync()`**, **khong phat `CART_UPDATED` rong sang Tab B**, giu nguyen `v82 [item]` tren ca hai tab, va tra ve `{ ok: false, outcome: 'conflict', cartChangedSinceClear: true, items: committedItems, cartVersion: committedVersion, errorCode: 'CART_CHANGED_SINCE_CLEAR' }`.
   - Them truong `cartChangedSinceClear?: boolean` vao `ClearCartResult`.
2. [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx):
   - Mo rong dieu kien nhan dien sang `Boolean(result.idempotentReplay || result.cartChangedSinceClear)` de Tab A hien thi ngay banner trung thuc `data-reconcile-status="cleared_then_changed"` (`t('cart.clearRecheckClearedThenChanged')`) kem mon moi o `v82` dang giu nguyen tren ca hai tab.
3. [`scripts/tests/test_post_075637c_cart_fixes.ts`](../scripts/tests/test_post_075637c_cart_fixes.ts):
   - Bo sung kich ban **`C50.5`** chay tren **handler that + SQLite nap tu [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)** gom 4 phan: (1) tai hien dung moc `v80 → DELETE v81 (giu tre)` vs `Tab B them ITEM_B → v82` → nha `v81` (ca hai tab giu nguyen `v82 [ITEM_B]`, Tab A tra `conflict` + `cartChangedSinceClear: true`, `pendingClearOp === null`); (2) `reconcilePendingClear` nhan `GET v81 []` tre so voi `v82`; (3) `POST /api/cart/items` tra `v83` tre so voi `v84`; (4) `DELETE 409` tra `v83` tre so voi `v84`.
4. [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs):
   - Them `cartDeleteResponseHoldGate` tren may chu gia fixture, goi `Page.bringToFront` truoc `Page.captureScreenshot` cho kich ban 2 tab headless, va bo sung kich ban **`3K-p2-stale-delete-v81-vs-v82`** chay truc tiep tren **2 tab Chromium that** (`Tab A` & `Tab B`) theo dung chuoi `v80 → DELETE v81 (giu)` / `Tab B → v82 [SF4]` → nha `v81`, xac minh ca hai tab giu huy hieu `'1'`, `serverVersion === 82`, mon `SF4` con nguyen va Tab A hien banner `cleared_then_changed`.
5. [`scripts/tests/test_sponsored_slots_and_auctions.ts`](../scripts/tests/test_sponsored_slots_and_auctions.ts):
   - Thay chuoi ngay cung `'2026-12-06'` o dong 346 bang ngay mai dong theo UTC+7 de bo kiem thu dau gia khong bi loi qua moc nua dem.

---

## 3. Kiem Thu Da Chay (Phan Biet Ro Pham Vi)

1. **Kiem thu tren handler that + SQLite nap [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)**:
   - Suite #50 (`npm run test:post-075637c-cart`): **`5/5 PASS`** (gom `C50.5` du 4 nhanh out-of-order `DELETE v81 vs v82`, `reconcilePendingClear`, `POST /items v83 vs v84`, `DELETE 409 v83 vs v84`).
   - Suite #49 (`npm run test:post-5b082f0-handoff`): **`5/5 PASS`**.
   - Suite dau gia tai tro (`npm run test:sponsored-slots`): **`10/10 PASS`**.
2. **Kiem thu 2-tab Chromium CDP that tren may chu gia fixture (`mockContractEnvironment: "vite_fixture_mock_server_not_sqlite_d1_batch"`)**:
   - [`docs/visual_cdp_fixture_65e387c.log`](visual_cdp_fixture_65e387c.log): **`VISUAL_CDP_VERIFY_EXIT=0`**, `consoleErrors: []`, `staleDeleteV81DidNotOverwriteV82BothTabs: true`, toan bo kiem tra P1/P2/gio hang/P2P/i18n deu `pass: true`.
   - Anh chung minh WebP (`31,932 B / 31.2 KiB`): [`docs/visual_evidence/sua_gio_hang_65e387c_07_12/fixture_after_p2_stale_delete_v81_vs_v82_vi_1366x768.webp`](visual_evidence/sua_gio_hang_65e387c_07_12/fixture_after_p2_stale_delete_v81_vs_v82_vi_1366x768.webp).
3. **8 Cong Kiem Chung Phat Hanh Tren Worktree Sach (`--clean-worktree`, `DIRTY_FILES = 0`)**:
   - Chay tren dung SHA **`65e387c`** — tong hop tai [`docs/release_verification_summary.json`](release_verification_summary.json) va trich xuat tu dong tai [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json).
4. **1 Duong Phat Hanh Duy Nhat & Hau Kiem Live Read-Only**:
   - Kiem tra GitHub Actions run **`#47677642350`** (`65e387c`): Job 1 (`Test & Clean Build`, `146171033032`) = **`completed / success`** (`50/50` suites PASS tren CI); Job 2 (`146171943910`) dung tai Buoc 6 D1 CI (`code: 7403`, Buoc 11 & 12 upload Pages = `skipped`).
   - Trien khai dung goi `dist/` da xac minh SHA-256 qua `scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json` ([`docs/deploy_all_65e387c.log`](deploy_all_65e387c.log)).
   - Hau kiem live read-only tren ca 2 mien: [`docs/verify_pages_release_65e387c.log`](verify_pages_release_65e387c.log), [`docs/verify_policy_links_65e387c.log`](verify_policy_links_65e387c.log), [`docs/public_test_artifacts_audit_65e387c.log`](public_test_artifacts_audit_65e387c.log), [`docs/live_readonly_flags_65e387c.log`](live_readonly_flags_65e387c.log), [`docs/visual_cdp_live_65e387c.log`](visual_cdp_live_65e387c.log).

---

## 4. Ket Qua Thuc Te (Trich Xuat Nguyen Van Tu [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json))

| Hang muc | Gia tri thuc te da kiem chung | Bang chung |
| :--- | :--- | :--- |
| **SHA phat hanh live** | **`65e387c`** (`65e387c94879bc4644d5a111e0d1f70ae54de8a5`) | [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json) |
| **8-Gate Clean-Worktree** | **`8/8` PASS**, `0` skipped, `DIRTY_FILES = 0` | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 / Pass 2** | `tscPass1Exit = 0`; **`tscPass2Errors = 1600 <= 1601`** (`delta = -1`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Per-File TSC Ratchet** | `diffBaseMode = "baselineSha"`, `diffBaseSha = "b8f7b2d"`, `scopeLimited = false`, `checkedChangedTsFiles = 33`, `perFileDiffZeroPassed = true`, `perFileRegressions = []` | [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json) |
| **Bo kiem thu `npm test`** | **`50/50` suites PASS** (`checkmarksPassed = 215`, `checkmarksFailed = 0`) + `cartRiskBrowser` PASS | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **Rule 10 / i18n / UTF-8** | `check:rule10 = 0`; `check:i18n = 0` (`73/73`); `utf8GateScratchCheckedFiles = 9 (failed = 0)`; `utf8DeployDocsCheckedFiles = 78 (failed = 0)` | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Ngan sach Lean (`Verify == Deploy`)** | **`leanMatchesDeployExact = true`**: `AdminApp-OpNCm_ZX.js = 608,891 B (594.62 KiB < 600 KiB)`, `_worker.js = 7,348,247 B (7.01 MiB)`, `dist/ = 2,571` files (`74,471,659 B / 71.02 MiB`), manifest `9259d3392081ae7d...` | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_65e387c.log`](deploy_all_65e387c.log) |
| **Trien khai Pages & D1** | `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true`, `D1_MIGRATE_VERIFY_EXIT = 0 (79/79)`, Shop `https://4eb93eea.universal-mall-shop.pages.dev` (`104` uploaded), Admin `https://ba2d1e90.admin-universal-mall.pages.dev` (`104` uploaded), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0` | [`docs/deploy_all_65e387c.log`](deploy_all_65e387c.log) |
| **Hau kiem Live Production** | `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = 65e387c` ca 2 mien; `shop_d1_ms = 7–8 ms [8,7,8,8,8]`, `admin_d1_ms = 7–8 ms [7,8,8,7,7]`; `36/36` policy routes `200 OK`; `0` test artifacts (`syncLiteStoreProductsCount = 2`); 7/7 co Digital `false`, P2P `enabled=false, allow_create=false, 24h`, `/api/cart` unauth `401` | [`docs/verify_pages_release_65e387c.log`](verify_pages_release_65e387c.log), [`docs/verify_policy_links_65e387c.log`](verify_policy_links_65e387c.log), [`docs/public_test_artifacts_audit_65e387c.log`](public_test_artifacts_audit_65e387c.log), [`docs/live_readonly_flags_65e387c.log`](live_readonly_flags_65e387c.log) |
| **Live Browser CDP Read-Only** | `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`, `adminLoginCspPresent = true`, 4 route EN `html.lang = en` (`hasGlobalTranslateNo = false`, `overflowPx = 0`), `popstateBackForwardSynced = true`, focus ring SF4 `X` & `Escape` + `descExpanded` PASS, `guestCartItemCount = 0` | [`docs/visual_cdp_live_65e387c.log`](visual_cdp_live_65e387c.log) |

---

## 5. Commit IDs

- **`acbfa07`**: `fix(cart): enforce monotonic serverVersion across all server response commits to prevent stale DELETE v81 overwriting v82`
- **`65e387c`** *(SHA chay tren live production)*: `fix(test): use dynamic tomorrow UTC+7 auctionDate in sponsored slots auction settlement test`
- Commit tai lieu & bang chung di kem (`[skip ci]`): ghi truc tiep sau `65e387c` tren `origin/main` (chi cap nhat `docs/`, `CHANGELOG.md`, `KNOWN_ISSUES.md`).

---

## 6. Lenh Khoi Phuc An Toan (`Rollback`)

> **Khong co migration D1 moi (`schema_migrations = 79/79`) va tuyet doi KHONG chay lenh `DELETE` hang loat cac khoa bien lai `wcg_cart_*` tren `system_settings`.**

```powershell
# 1) Tao commit hoan tac khong pha huy 2 commit code/test cua dot nay (ve lai hanh vi 48ccb55):
git revert --no-commit 65e387c acbfa07
git commit -m "revert(cart): rollback monotonic serverVersion guard (acbfa07..65e387c)"
git push origin main

# 2) Xac minh sach va phat hanh lai dung 1 duong cho ban hoan tac:
node scripts/run-release-verification.mjs --clean-worktree
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
