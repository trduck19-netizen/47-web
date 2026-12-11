# Báo Cáo Nhóm 1 — Chế Độ Tự Động Duyệt Gian Hàng Mới (`Auto-Approve Sellers`)

- **Ngày thực hiện:** `11/12/2026`
- **Commit code & kiểm thử:** [`b1d9bc1`](https://github.com/synqpe-jpg/web-code-game/commit/b1d9bc18d9652592362e181f21fe7df7d9904c8d) (`b1d9bc1`)
- **Gian hàng thật giữ nguyên tuyệt đối:** `Pine Game Store` (`id=sel_1796908804351_w5l85`, `slug=pine-game-store`, `status=ACTIVE`, `approval_mode=null`)

---

## 1. Nguyên Nhân Gốc Rễ & Kiến Trúc Đã Triển Khai

1. **Hiện trạng trước bản vá:** Mọi yêu cầu mở gian hàng mới tại `POST /api/seller` đều ghi cứng `status = 'PENDING'` không có công tắc tự duyệt; quản trị viên phải duyệt tay từng gian hàng sang `TRIAL` hoặc `ACTIVE`. Cơ chế chấm điểm rủi ro gian hàng (`evaluateShopRisk` / `shop_risk_assessments`) đã tồn tại nhưng chưa nối sang luồng tự duyệt đăng ký lần đầu.
2. **Thiết kế Nhóm 1 (Fail-Closed & Chỉ `SUPER_ADMIN`):**
   - Bổ sung 2 trường cấu hình trên `MARKETPLACE_CONFIG` (`functions/services/marketplace_service.ts`): `auto_approve_seller_enabled` (mặc định `false` — TẮT) và `auto_approve_seller_target_status` (`'TRIAL' | 'ACTIVE'`, mặc định `'TRIAL'`).
   - API `GET/PUT /api/admin/seller-config` khóa chặt quyền xem/sửa công tắc tự duyệt cho `SUPER_ADMIN` hoặc `OWNER_MASTER` (quản trị viên thường nhận phản hồi ẩn trường ở `GET` và `403 SUPER_ADMIN_REQUIRED` nếu gửi trường tự duyệt ở `PUT`), kèm nhật ký `ADMIN_UPDATE_SELLER_AUTO_APPROVE_CONFIG`.
   - Tại `POST /api/seller`: chỉ áp dụng tự duyệt cho **gian hàng đăng ký mới lần đầu (`!existingOwnShop`)** khi công tắc BẬT **và** đánh giá rủi ro đồng bộ trả về `riskSync?.ok === true && assessment.risk_tier === 'SAFE' && Number(assessment.risk_score) === 0 && !assessment.hard_block_reason && !assessment.held_pending`. Mọi ngoại lệ hoặc thiếu điều kiện an toàn đều **fail-closed** giữ nguyên `PENDING` để duyệt tay.
   - Bổ sung UPDATE có điều kiện `WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL`, ghi nhận `approval_mode = 'AUTO'`, `auto_approved_at`, `auto_approved_risk_score` trên bảng `sellers` (Migration `0085`) và ghi 1 bản ghi `SELLER_AUTO_APPROVED` vào `security_logs` (trạng thái đích, điểm rủi ro, thời gian). Các gian hàng đã `PENDING` từ trước **không bị tự duyệt ngược** khi bật công tắc; các gian hàng duyệt tay qua `POST /api/admin/sellers/:id/approve` giữ/gán `approval_mode = 'MANUAL'`.

---

## 2. Danh Sách Tệp Đã Tạo / Sửa (`b1d9bc1` + Bằng Chứng)

- **CSDL D1 & Schema:**
  - `functions/migrations/0085_seller_auto_approve_metadata.sql` (cột `approval_mode`, `auto_approved_at`, `auto_approved_risk_score` trên `sellers` + bản ghi `schema_migrations` `0085`)
  - `scripts/verify-and-apply-d1-migrations.mjs` (đăng ký & kiểm chứng idempotent `0085`)
  - `schema/d1_prod_schema.sql` (`157` bảng, `264` index sau tái xuất từ D1 thật `47webdanganh`)
- **Backend API & Services:**
  - `functions/services/d1_service.ts`, `functions/services/marketplace_service.ts`
  - `functions/api/admin/seller-config.ts`
  - `functions/api/seller/index.ts`
  - `functions/api/admin/sellers/[id]/approve.ts`, `functions/api/admin/sellers/index.ts`
- **Giao Diện Quản Trị & Đa Ngôn Ngữ 6 Tiếng (`vi`, `en`, `zh`, `lo`, `th`, `ru`):**
  - `src/admin/modules/SellerMarketplaceConfigPanel.tsx` (công tắc tự duyệt & chọn trạng thái đích `TRIAL`/`ACTIVE`, ẩn với non-`SUPER_ADMIN`)
  - `src/admin/modules/SellerModerationModule.tsx` (huy hiệu phân biệt `Tự duyệt` / `Auto-approved` vs `Duyệt tay` / `Manual` tại `data-testid="seller-approval-badge-${s.id}"`)
  - `src/locales/vi.json`, `src/locales/en.json`, `src/locales/zh.json`, `src/locales/lo.json`, `src/locales/th.json`, `src/locales/ru.json` (`5,564` leaf keys đối xứng 6/6 ngôn ngữ)
- **Kiểm Thử Tự Động & Bằng Chứng UTF-8 Trong Repo:**
  - `scripts/tests/test_seller_auto_approve.ts` (Suite `#67`) & `package.json`
  - [`docs/d1_migration_verify_nhom1.log`](docs/d1_migration_verify_nhom1.log)
  - [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_b1d9bc1.json`](docs/release_metrics_b1d9bc1.json)
  - [`docs/tsc_ratchet_b1d9bc1.log`](docs/tsc_ratchet_b1d9bc1.log)
  - [`docs/deploy_all_b1d9bc1.log`](docs/deploy_all_b1d9bc1.log)
  - [`docs/verify_pages_release_b1d9bc1.log`](docs/verify_pages_release_b1d9bc1.log)
  - [`docs/live_security_probes_b1d9bc1.log`](docs/live_security_probes_b1d9bc1.log)
  - [`docs/nhom1_live_verify_11_12.log`](docs/nhom1_live_verify_11_12.log)
  - [`docs/log_hygiene_b1d9bc1.log`](docs/log_hygiene_b1d9bc1.log)

---

## 3. Kiểm Thử Đã Chạy

1. **Migration D1 Từ Xa (`47webdanganh`):** `node scripts/verify-and-apply-d1-migrations.mjs --remote` + tái xuất `schema/d1_prod_schema.sql`.
2. **Unit & Integration Test Suite `#67` (`node:sqlite` + schema D1 thật):** `npm run test:seller-auto-approve` (`7/7` trường hợp kiểm quyền `SUPER_ADMIN`, công tắc TẮT/BẬT, đích `TRIAL`/`ACTIVE`, fail-closed khi `risk_score > 0`, giữ nguyên `PENDING` cũ, `SELLER_AUTO_APPROVED` audit log).
3. **10 Cổng Xác Minh Clean-Worktree (`b1d9bc1`):** `tscPass1`, `tscPass2` Per-File Ratchet, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, toàn bộ `67` bộ kiểm thử (`npm test`), `cartRiskBrowser`, `check:report-integrity`, `check:utf8-logs`.
4. **Triển Khai Sản Xuất & Kiểm Thử Live:**
   - Triển khai đồng thời `universal-mall-shop` & `admin-universal-mall` qua `scripts/deploy-all.mjs`.
   - Kiểm tra phát hành & bảo mật `verify-pages-release.mjs b1d9bc1` + `run-live-security-probes.mjs b1d9bc1` (`8/8`).
   - Nghiệm thu live 5 kịch bản đầy đủ + Chrome CDP song ngữ `VI` & `EN` ở `1366×768` + kiểm tra dọn sạch dữ liệu thử (`docs/nhom1_live_verify_11_12.log`).

---

## 4. Kết Quả Thực Tế Đã Kiểm Chứng

- **Migration & Schema D1 (`docs/d1_migration_verify_nhom1.log`):** `schema_migrations total=85 has_0085=true`, `D1_MIGRATE_VERIFY_EXIT=0`; `schema/d1_prod_schema.sql` xuất thành công `157` bảng, `264` index.
- **10 Cổng Clean-Worktree & TSC Bánh Cóc (`docs/release_verification_summary.json`, `docs/release_metrics_b1d9bc1.json`, `docs/tsc_ratchet_b1d9bc1.log`):**
  - `DIRTY_FILES=0`, `10/10` cổng `PASS` (`0` skipped).
  - `tscPass1=0`, `tscPass2=1,563 <= 1,563` (`checkedChangedTsFiles=10`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`).
  - `check:rule10=0`, `check:i18n=0`, `localeParity: 5,564/5,564` trên đủ `6` ngôn ngữ (`vi, en, zh, lo, th, ru`).
  - `AdminApp-CXRtS3k5.js = 260,113 B (254.02 KiB < 600 KiB)`, `_worker.js = 8,268,184 B (7.89 MiB)`, `dist/ = 2,593 files (77,889,789 B / 74.28 MiB)`, `leanMatchesDeployExact=true`.
  - Toàn bộ `npm test`: **`67/67` bộ PASS (`342` checkmarks + `22` sub-checkmarks = `364` pass markers, `0` failed)**.
- **Triển Khai & Hậu Kiểm Live (`docs/deploy_all_b1d9bc1.log`, `docs/verify_pages_release_b1d9bc1.log`, `docs/live_security_probes_b1d9bc1.log`):**
  - `universal-mall-shop` (`c152acd6.universal-mall-shop.pages.dev`, `128` uploaded) & `admin-universal-mall` (`6bb9a415.admin-universal-mall.pages.dev`, `128` uploaded), `DEPLOY_ALL_EXIT=0`, `X-Build-Id=b1d9bc1` cả 2 miền (`shop_d1_ms: 7–17 ms`, `admin_d1_ms: 10–27 ms`, `PRODUCTION_VERIFY_EXIT=0`).
  - Live HTTP Security Probes: **`PROBES_PASSED=8/8, PROBES_FAILED=0, LIVE_SECURITY_PROBES_EXIT=0`**.
- **Nghiệm Thu Live Đủ 5 Kịch Bản & CDP Song Ngữ (`docs/nhom1_live_verify_11_12.log`):**
  - `SCENARIO_1_OFF_PENDING=PASS` (công tắc TẮT -> `PENDING`)
  - `SCENARIO_2A_PRIOR_PENDING_UNCHANGED=PASS` (bật công tắc không duyệt ngược shop `PENDING` cũ)
  - `SCENARIO_2B_AUTO_TRIAL=PASS` (`risk_score=0` -> tự vào `TRIAL`, `approval_mode=AUTO`)
  - `UI_CDP_VI=PASS` (`overflowPx=0`, `autoBadge="Tự duyệt"`, `pineBadge="Duyệt tay"`, `toggleAriaChecked=true`, `consoleErrors=0`)
  - `UI_CDP_EN=PASS` (`overflowPx=0`, `autoBadge="Auto-approved"`, `pineBadge="Manual"`, `toggleAriaChecked=true`, `consoleErrors=0`)
  - `SCENARIO_3_AUTO_ACTIVE=PASS` (chọn đích `ACTIVE` -> tự vào `ACTIVE`, `approval_mode=AUTO`)
  - `SCENARIO_4_RISKY_PENDING=PASS` (`risk_score=40` -> fail-closed giữ `PENDING`)
  - `SCENARIO_5_AUDIT_LOGS=PASS` (`count=2` bản ghi `SELLER_AUTO_APPROVED` đầy đủ trạng thái & điểm rủi ro)
  - `CLEANUP_VERIFY test_sellers=0 test_members=0 test_scam=0 pine_status=ACTIVE`, `NHOM1_LIVE_VERIFY_EXIT=0`
- **Vệ Sinh Log UTF-8 (`docs/log_hygiene_b1d9bc1.log`):** `UTF8_LOG_GUARD_EXIT=0 (checked=168, failed=0)`.

---

## 5. Commit ID

- Commit triển khai & kiểm chứng mã nguồn + migration `0085`: **`b1d9bc1`** (`feat(sellers): add SUPER_ADMIN auto-approve mode with risk=0 guard, audit log and UI badges (Migration 0085, Suite #67)`).
- Commit hồ sơ nghiệm thu live & báo cáo Nhóm 1: tạo ngay sau bước hoàn tất `docs/bao_cao_nhom1_tu_duyet_gian_hang_11_12.md` & `CHANGELOG.md` `#580`.

---

## 6. Lệnh Khôi Phục (`Rollback`)

1. Tắt nhanh không cần deploy lại: vào trang Quản trị (`SUPER_ADMIN`) -> Cài đặt sàn -> **Tắt** công tắc `Tự động duyệt gian hàng mới`.
2. Hoàn tác mã nguồn về trước Nhóm 1 (nếu cần):
   ```powershell
   git revert b1d9bc1
   ```
   *(Các cột bổ sung ở migration `0085` chỉ thêm siêu dữ liệu nullable/chỉ đọc trên `sellers`, an toàn tuyệt đối và không cần xóa cột khi revert.)*
