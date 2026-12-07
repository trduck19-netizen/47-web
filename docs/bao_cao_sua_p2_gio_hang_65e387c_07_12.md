# Báo Cáo Sửa Lỗi P2 Giỏ Hàng Đa Tab (`v81` Cũ Đè `v82` Mới) — SHA `65e387c` (07/12/2026)

> **Phạm vi**: Chỉ thuộc **Universal Mall** (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, D1 `47webdanganh`).
> **Ranh giới an toàn giữ nguyên 100%**: `0` migration D1 mới (`schema_migrations = 79/79`), `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer, KHÔNG chạy `K2 --apply`, giữ nguyên `key_system_master`, giữ nguyên TẮT `7/7` cờ tính năng hàng số & `3` công tắc P2P Pilot (`24h`), không đụng nhóm §6 chờ chủ sở hữu, và `0` lệnh xóa hàng loạt biên lai `wcg_cart_*`.

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

- **Triệu chứng tái hiện (trên Chromium dữ liệu thử)**: Tab B đã thêm món mới vào giỏ và đạt phiên bản máy chủ `v82`. Khi Tab A nhận phản hồi `DELETE /api/cart` đến trễ mang `cart_version = 81` và danh sách rỗng `items = []`, cả Tab A lẫn Tab B đều bị ghi đè hiển thị giỏ trống, trong khi máy chủ D1 vẫn giữ nguyên món ở `v82` (bấm làm mới trang thì món xuất hiện lại). *(Đính chính `§3` ngày `07/12/2026`: bỏ số đếm `2/2` không trích xuất từ log máy.)*
- **Nguyên nhân sâu trong mã nguồn (`src/services/cartService.ts`)**:
  - Trước `acbfa07`, trong 10 vị trí ghi `serverConfirmedItems` & `serverVersion` vào IndexedDB (`universal_mall_cart_v2`) khi nhận phản hồi HTTP từ máy chủ, **chỉ duy nhất `refreshFromServer()`** có điều kiện chặn `freshVersion < next.serverVersion`.
  - **9 vị trí còn lại** — gồm `clearCartVerified()` (khi `DELETE /api/cart` trả `2xx` rỗng), `reconcilePendingClear()`, nhánh `DELETE 409`/idempotent replay, `POST/PUT/DELETE /api/cart/items`, `POST /api/cart/sync`, và nhánh đối soát `check_item_op_id` — đều ghi đè trực tiếp `next.serverVersion = result.cartVersion` và `next.serverConfirmedItems = sanitized` mà **không so sánh phiên bản đơn điệu**.
  - Kết quả là phản hồi `DELETE v81 []` đến trễ ghi lùi `82 → 81` và xóa `serverConfirmedItems` thành `[]` ngay trong IndexedDB dùng chung, rồi phát `BroadcastChannel` (`CART_UPDATED`) kéo cả Tab B tụt về giỏ trống.
  - Ngoài ra, `applyCommittedRecord()` chưa có rào `revisionSeq < this.lastAppliedRevisionSeq` khi các promise ghi đồng thời hoàn tất ngược thứ tự, và `scripts/tests/test_sponsored_slots_and_auctions.ts:346` ghi cứng ngày `'2026-12-06'` nên tự chuyển thành ngày quá khứ khi bước sang `00:00` ngày `07/12/2026` (UTC+7).

---

## 2. File Đã Sửa

1. [`src/services/cartService.ts`](../src/services/cartService.ts):
   - Tập trung toàn bộ **10/10** vị trí cập nhật snapshot máy chủ qua **1 hàm chuẩn duy nhất** `applyAuthoritativeServerSnapshotIfNewer(next, { ownerId, items, version, versionFloor, capabilities })` (`git grep -n "serverVersion ="` chỉ còn duy nhất 1 phép gán số trong toàn tệp): mọi phản hồi mang `version < next.serverVersion` của cùng `ownerId` đều bị bỏ qua hoàn toàn (không hạ phiên bản, không ghi đè `serverConfirmedItems`, giữ nguyên trạng thái `v82` đã xác nhận).
   - Bổ sung rào `record.revisionSeq < this.lastAppliedRevisionSeq` trong `applyCommittedRecord()` chống ghi lùi trong cùng tab.
   - Trong `clearCartVerified()` (nhánh `DELETE 2xx` trả rỗng) và `reconcilePendingClear()`: khi phản hồi `v81 []` bị từ chối vì kho IndexedDB đã ở `v82 [item]`, xóa sạch `pendingClearOpsByOwner[liveOwner]` (không còn treo banner lỗi), **không gọi `abortActiveSync()`**, **không phát `CART_UPDATED` rỗng sang Tab B**, giữ nguyên `v82 [item]` trên cả hai tab, và trả về `{ ok: false, outcome: 'conflict', cartChangedSinceClear: true, items: committedItems, cartVersion: committedVersion, errorCode: 'CART_CHANGED_SINCE_CLEAR' }`.
   - Thêm trường `cartChangedSinceClear?: boolean` vào `ClearCartResult`.
2. [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx):
   - Mở rộng điều kiện nhận diện sang `Boolean(result.idempotentReplay || result.cartChangedSinceClear)` để Tab A hiển thị ngay banner trung thực `data-reconcile-status="cleared_then_changed"` (`t('cart.clearRecheckClearedThenChanged')`) kèm món mới ở `v82` đang giữ nguyên trên cả hai tab.
3. [`scripts/tests/test_post_075637c_cart_fixes.ts`](../scripts/tests/test_post_075637c_cart_fixes.ts):
   - Bổ sung kịch bản **`C50.5`** chạy trên **handler thật + SQLite nạp từ [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)** gồm 4 phần: (1) tái hiện đúng mốc `v80 → DELETE v81 (giữ trễ)` vs `Tab B thêm ITEM_B → v82` → nhả `v81` (cả hai tab giữ nguyên `v82 [ITEM_B]`, Tab A trả `conflict` + `cartChangedSinceClear: true`, `pendingClearOp === null`); (2) `reconcilePendingClear` nhận `GET v81 []` trễ so với `v82`; (3) `POST /api/cart/items` trả `v83` trễ so với `v84`; (4) `DELETE 409` trả `v83` trễ so với `v84`.
4. [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs):
   - Thêm `cartDeleteResponseHoldGate` trên máy chủ giả fixture, gọi `Page.bringToFront` trước `Page.captureScreenshot` cho kịch bản 2 tab headless, và bổ sung kịch bản **`3K-p2-stale-delete-v81-vs-v82`** chạy trực tiếp trên **2 tab Chromium thật** (`Tab A` & `Tab B`) theo đúng chuỗi `v80 → DELETE v81 (giữ)` / `Tab B → v82 [SF4]` → nhả `v81`, xác minh cả hai tab giữ huy hiệu `'1'`, `serverVersion === 82`, món `SF4` còn nguyên và Tab A hiện banner `cleared_then_changed`.
5. [`scripts/tests/test_sponsored_slots_and_auctions.ts`](../scripts/tests/test_sponsored_slots_and_auctions.ts):
   - Thay chuỗi ngày cứng `'2026-12-06'` ở dòng 346 bằng ngày mai động theo UTC+7 để bộ kiểm thử đấu giá không bị lỗi qua mốc nửa đêm.

---

## 3. Kiểm Thử Đã Chạy (Phân Biệt Rõ Phạm Vi)

1. **Kiểm thử trên handler thật + SQLite nạp [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)**:
   - Suite #50 (`npm run test:post-075637c-cart`): **`5/5 PASS`** (gồm `C50.5` đủ 4 nhánh out-of-order `DELETE v81 vs v82`, `reconcilePendingClear`, `POST /items v83 vs v84`, `DELETE 409 v83 vs v84`).
   - Suite #49 (`npm run test:post-5b082f0-handoff`): **`5/5 PASS`**.
   - Suite đấu giá tài trợ (`npm run test:sponsored-slots`): **`10/10 PASS`**.
2. **Kiểm thử 2-tab Chromium CDP thật trên máy chủ giả fixture (`mockContractEnvironment: "vite_fixture_mock_server_not_sqlite_d1_batch"`)**:
   - [`docs/visual_cdp_fixture_65e387c.log`](visual_cdp_fixture_65e387c.log): **`VISUAL_CDP_VERIFY_EXIT=0`**, `consoleErrors: []`, `staleDeleteV81DidNotOverwriteV82BothTabs: true`, toàn bộ kiểm tra P1/P2/giỏ hàng/P2P/i18n đều `pass: true`.
   - Ảnh chứng minh WebP (`31,932 B / 31.2 KiB`): [`docs/visual_evidence/sua_gio_hang_65e387c_07_12/fixture_after_p2_stale_delete_v81_vs_v82_vi_1366x768.webp`](visual_evidence/sua_gio_hang_65e387c_07_12/fixture_after_p2_stale_delete_v81_vs_v82_vi_1366x768.webp).
3. **8 Cổng Kiểm Chứng Phát Hành Trên Worktree Sạch (`--clean-worktree`, `DIRTY_FILES = 0`)**:
   - Chạy trên đúng SHA **`65e387c`** — tổng hợp tại [`docs/release_verification_summary.json`](release_verification_summary.json) và trích xuất tự động tại [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json).
4. **1 Đường Phát Hành Duy Nhất & Hậu Kiểm Live Read-Only**:
   - Kiểm tra GitHub Actions run **`#47677642350`** (`65e387c`): Job 1 (`Test & Clean Build`, `146171033032`) = **`completed / success`** (`50/50` suites PASS trên CI); Job 2 (`146171943910`) dừng tại Bước 6 D1 CI (`code: 7403`, Bước 11 & 12 upload Pages = `skipped`).
   - Triển khai đúng gói `dist/` đã xác minh SHA-256 qua `scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json` ([`docs/deploy_all_65e387c.log`](deploy_all_65e387c.log)).
   - Hậu kiểm live read-only trên cả 2 miền: [`docs/verify_pages_release_65e387c.log`](verify_pages_release_65e387c.log), [`docs/verify_policy_links_65e387c.log`](verify_policy_links_65e387c.log), [`docs/public_test_artifacts_audit_65e387c.log`](public_test_artifacts_audit_65e387c.log), [`docs/live_readonly_flags_65e387c.log`](live_readonly_flags_65e387c.log), [`docs/visual_cdp_live_65e387c.log`](visual_cdp_live_65e387c.log).

---

## 4. Kết Quả Thực Tế (Trích Xuất Nguyên Văn Từ [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json))

| Hạng mục | Giá trị thực tế đã kiểm chứng | Bằng chứng |
| :--- | :--- | :--- |
| **SHA phát hành live** | **`65e387c`** (`65e387c94879bc4644d5a111e0d1f70ae54de8a5`) | [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json) |
| **8-Gate Clean-Worktree** | **`8/8` PASS**, `0` skipped, `DIRTY_FILES = 0` | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 / Pass 2** | `tscPass1Exit = 0`; **`tscPass2Errors = 1600 <= 1601`** (`delta = -1`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Per-File TSC Ratchet** | `diffBaseMode = "baselineSha"`, `diffBaseSha = "b8f7b2d"`, `scopeLimited = false`, `checkedChangedTsFiles = 33`, `perFileDiffZeroPassed = true`, `perFileRegressions = []` | [`docs/release_metrics_65e387c.json`](release_metrics_65e387c.json) |
| **Bộ kiểm thử `npm test`** | **`50/50` suites PASS** (`checkmarksPassed = 215`, `checkmarksFailed = 0`) + `cartRiskBrowser` PASS | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **Rule 10 / i18n / UTF-8** | `check:rule10 = 0`; `check:i18n = 0` (`73/73`); `utf8GateScratchCheckedFiles = 9 (failed = 0)`; `utf8DeployDocsCheckedFiles = 78 (failed = 0)` | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Ngân sách Lean (`Verify == Deploy`)** | **`leanMatchesDeployExact = true`**: `AdminApp-OpNCm_ZX.js = 608,891 B (594.62 KiB < 600 KiB)`, `_worker.js = 7,348,247 B (7.01 MiB)`, `dist/ = 2,571` files (`74,471,659 B / 71.02 MiB`), manifest `9259d3392081ae7d...` | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_65e387c.log`](deploy_all_65e387c.log) |
| **Triển khai Pages & D1** | `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true`, `D1_MIGRATE_VERIFY_EXIT = 0 (79/79)`, Shop `https://4eb93eea.universal-mall-shop.pages.dev` (`104` uploaded), Admin `https://ba2d1e90.admin-universal-mall.pages.dev` (`104` uploaded), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0` | [`docs/deploy_all_65e387c.log`](deploy_all_65e387c.log) |
| **Hậu kiểm Live Production** | `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = 65e387c` cả 2 miền; `shop_d1_ms = 7–8 ms [8,7,8,8,8]`, `admin_d1_ms = 7–8 ms [7,8,8,7,7]`; `36/36` policy routes `200 OK`; `0` test artifacts (`syncLiteStoreProductsCount = 2`); 7/7 cờ Digital `false`, P2P `enabled=false, allow_create=false, 24h`, `/api/cart` unauth `401` | [`docs/verify_pages_release_65e387c.log`](verify_pages_release_65e387c.log), [`docs/verify_policy_links_65e387c.log`](verify_policy_links_65e387c.log), [`docs/public_test_artifacts_audit_65e387c.log`](public_test_artifacts_audit_65e387c.log), [`docs/live_readonly_flags_65e387c.log`](live_readonly_flags_65e387c.log) |
| **Live Browser CDP Read-Only** | `VISUAL_CDP_VERIFY_EXIT = 0`, `consoleErrors = []`, `adminLoginCspPresent = true`, 4 route EN `html.lang = en` (`hasGlobalTranslateNo = false`, `overflowPx = 0`), `popstateBackForwardSynced = true`, focus ring SF4 `X` & `Escape` + `descExpanded` PASS, `guestCartItemCount = 0` | [`docs/visual_cdp_live_65e387c.log`](visual_cdp_live_65e387c.log) |

---

## 5. Commit IDs

- **`acbfa07`**: `fix(cart): enforce monotonic serverVersion across all server response commits to prevent stale DELETE v81 overwriting v82`
- **`65e387c`** *(SHA chạy trên live production)*: `fix(test): use dynamic tomorrow UTC+7 auctionDate in sponsored slots auction settlement test`
- Commit tài liệu & bằng chứng đi kèm (`[skip ci]`): ghi trực tiếp sau `65e387c` trên `origin/main` (chỉ cập nhật `docs/`, `CHANGELOG.md`, `KNOWN_ISSUES.md`).

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback`)

> **Không có migration D1 mới (`schema_migrations = 79/79`) và tuyệt đối KHÔNG chạy lệnh `DELETE` hàng loạt các khóa biên lai `wcg_cart_*` trên `system_settings`.**

```powershell
# 1) Tạo commit hoàn tác không phá hủy 2 commit code/test của đợt này (về lại hành vi 48ccb55):
git revert --no-commit 65e387c acbfa07
git commit -m "revert(cart): rollback monotonic serverVersion guard (acbfa07..65e387c)"
git push origin main

# 2) Xác minh sạch và phát hành lại đúng 1 đường cho bản hoàn tác:
node scripts/run-release-verification.mjs --clean-worktree
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
