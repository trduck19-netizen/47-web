# Bao Cao Nhom 1 — Che Do Tu Dong Duyet Gian Hang Moi (`Auto-Approve Sellers`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien:** `11/12/2026`
- **Commit code & kiem thu:** [`b1d9bc1`](https://github.com/synqpe-jpg/web-code-game/commit/b1d9bc18d9652592362e181f21fe7df7d9904c8d) (`b1d9bc1`)
- **Gian hang that giu nguyen tuyet doi:** `Pine Game Store` (`id=sel_1796908804351_w5l85`, `slug=pine-game-store`, `status=ACTIVE`, `approval_mode=null`)

---

## 1. Nguyen Nhan Goc Re & Kien Truc Da Trien Khai

1. **Hien trang truoc ban va:** Moi yeu cau mo gian hang moi tai `POST /api/seller` deu ghi cung `status = 'PENDING'` khong co cong tac tu duyet; quan tri vien phai duyet tay tung gian hang sang `TRIAL` hoac `ACTIVE`. Co che cham diem rui ro gian hang (`evaluateShopRisk` / `shop_risk_assessments`) da ton tai nhung chua noi sang luong tu duyet dang ky lan dau.
2. **Thiet ke Nhom 1 (Fail-Closed & Chi `SUPER_ADMIN`):**
   - Bo sung 2 truong cau hinh tren `MARKETPLACE_CONFIG` (`functions/services/marketplace_service.ts`): `auto_approve_seller_enabled` (mac dinh `false` — TAT) va `auto_approve_seller_target_status` (`'TRIAL' | 'ACTIVE'`, mac dinh `'TRIAL'`).
   - API `GET/PUT /api/admin/seller-config` khoa chat quyen xem/sua cong tac tu duyet cho `SUPER_ADMIN` hoac `OWNER_MASTER` (quan tri vien thuong nhan phan hoi an truong o `GET` va `403 SUPER_ADMIN_REQUIRED` neu gui truong tu duyet o `PUT`), kem nhat ky `ADMIN_UPDATE_SELLER_AUTO_APPROVE_CONFIG`.
   - Tai `POST /api/seller`: chi ap dung tu duyet cho **gian hang dang ky moi lan dau (`!existingOwnShop`)** khi cong tac BAT **va** danh gia rui ro dong bo tra ve `riskSync?.ok === true && assessment.risk_tier === 'SAFE' && Number(assessment.risk_score) === 0 && !assessment.hard_block_reason && !assessment.held_pending`. Moi ngoai le hoac thieu dieu kien an toan deu **fail-closed** giu nguyen `PENDING` de duyet tay.
   - Bo sung UPDATE co dieu kien `WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL`, ghi nhan `approval_mode = 'AUTO'`, `auto_approved_at`, `auto_approved_risk_score` tren bang `sellers` (Migration `0085`) va ghi 1 ban ghi `SELLER_AUTO_APPROVED` vao `security_logs` (trang thai dich, diem rui ro, thoi gian). Cac gian hang da `PENDING` tu truoc **khong bi tu duyet nguoc** khi bat cong tac; cac gian hang duyet tay qua `POST /api/admin/sellers/:id/approve` giu/gan `approval_mode = 'MANUAL'`.

---

## 2. Danh Sach Tep Da Tao / Sua (`b1d9bc1` + Bang Chung)

- **CSDL D1 & Schema:**
  - `functions/migrations/0085_seller_auto_approve_metadata.sql` (cot `approval_mode`, `auto_approved_at`, `auto_approved_risk_score` tren `sellers` + ban ghi `schema_migrations` `0085`)
  - `scripts/verify-and-apply-d1-migrations.mjs` (dang ky & kiem chung idempotent `0085`)
  - `schema/d1_prod_schema.sql` (`157` bang, `264` index sau tai xuat tu D1 that `47webdanganh`)
- **Backend API & Services:**
  - `functions/services/d1_service.ts`, `functions/services/marketplace_service.ts`
  - `functions/api/admin/seller-config.ts`
  - `functions/api/seller/index.ts`
  - `functions/api/admin/sellers/[id]/approve.ts`, `functions/api/admin/sellers/index.ts`
- **Giao Dien Quan Tri & Da Ngon Ngu 6 Tieng (`vi`, `en`, `zh`, `lo`, `th`, `ru`):**
  - `src/admin/modules/SellerMarketplaceConfigPanel.tsx` (cong tac tu duyet & chon trang thai dich `TRIAL`/`ACTIVE`, an voi non-`SUPER_ADMIN`)
  - `src/admin/modules/SellerModerationModule.tsx` (huy hieu phan biet `Tu duyet` / `Auto-approved` vs `Duyet tay` / `Manual` tai `data-testid="seller-approval-badge-${s.id}"`)
  - `src/locales/vi.json`, `src/locales/en.json`, `src/locales/zh.json`, `src/locales/lo.json`, `src/locales/th.json`, `src/locales/ru.json` (`5,564` leaf keys doi xung 6/6 ngon ngu)
- **Kiem Thu Tu Dong & Bang Chung UTF-8 Trong Repo:**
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

## 3. Kiem Thu Da Chay

1. **Migration D1 Tu Xa (`47webdanganh`):** `node scripts/verify-and-apply-d1-migrations.mjs --remote` + tai xuat `schema/d1_prod_schema.sql`.
2. **Unit & Integration Test Suite `#67` (`node:sqlite` + schema D1 that):** `npm run test:seller-auto-approve` (`7/7` truong hop kiem quyen `SUPER_ADMIN`, cong tac TAT/BAT, dich `TRIAL`/`ACTIVE`, fail-closed khi `risk_score > 0`, giu nguyen `PENDING` cu, `SELLER_AUTO_APPROVED` audit log).
3. **10 Cong Xac Minh Clean-Worktree (`b1d9bc1`):** `tscPass1`, `tscPass2` Per-File Ratchet, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, toan bo `67` bo kiem thu (`npm test`), `cartRiskBrowser`, `check:report-integrity`, `check:utf8-logs`.
4. **Trien Khai San Xuat & Kiem Thu Live:**
   - Trien khai dong thoi `universal-mall-shop` & `admin-universal-mall` qua `scripts/deploy-all.mjs`.
   - Kiem tra phat hanh & bao mat `verify-pages-release.mjs b1d9bc1` + `run-live-security-probes.mjs b1d9bc1` (`8/8`).
   - Nghiem thu live 5 kich ban day du + Chrome CDP song ngu `VI` & `EN` o `1366×768` + kiem tra don sach du lieu thu (`docs/nhom1_live_verify_11_12.log`).

---

## 4. Ket Qua Thuc Te Da Kiem Chung

- **Migration & Schema D1 (`docs/d1_migration_verify_nhom1.log`):** `schema_migrations total=85 has_0085=true`, `D1_MIGRATE_VERIFY_EXIT=0`; `schema/d1_prod_schema.sql` xuat thanh cong `157` bang, `264` index.
- **10 Cong Clean-Worktree & TSC Banh Coc (`docs/release_verification_summary.json`, `docs/release_metrics_b1d9bc1.json`, `docs/tsc_ratchet_b1d9bc1.log`):**
  - `DIRTY_FILES=0`, `10/10` cong `PASS` (`0` skipped).
  - `tscPass1=0`, `tscPass2=1,563 <= 1,563` (`checkedChangedTsFiles=10`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`).
  - `check:rule10=0`, `check:i18n=0`, `localeParity: 5,564/5,564` tren du `6` ngon ngu (`vi, en, zh, lo, th, ru`).
  - `AdminApp-CXRtS3k5.js = 260,113 B (254.02 KiB < 600 KiB)`, `_worker.js = 8,268,184 B (7.89 MiB)`, `dist/ = 2,593 files (77,889,789 B / 74.28 MiB)`, `leanMatchesDeployExact=true`.
  - Toan bo `npm test`: **`67/67` bo PASS (`342` checkmarks + `22` sub-checkmarks = `364` pass markers, `0` failed)**.
- **Trien Khai & Hau Kiem Live (`docs/deploy_all_b1d9bc1.log`, `docs/verify_pages_release_b1d9bc1.log`, `docs/live_security_probes_b1d9bc1.log`):**
  - `universal-mall-shop` (`c152acd6.universal-mall-shop.pages.dev`, `128` uploaded) & `admin-universal-mall` (`6bb9a415.admin-universal-mall.pages.dev`, `128` uploaded), `DEPLOY_ALL_EXIT=0`, `X-Build-Id=b1d9bc1` ca 2 mien (`shop_d1_ms: 7–17 ms`, `admin_d1_ms: 10–27 ms`, `PRODUCTION_VERIFY_EXIT=0`).
  - Live HTTP Security Probes: **`PROBES_PASSED=8/8, PROBES_FAILED=0, LIVE_SECURITY_PROBES_EXIT=0`**.
- **Nghiem Thu Live Du 5 Kich Ban & CDP Song Ngu (`docs/nhom1_live_verify_11_12.log`):**
  - `SCENARIO_1_OFF_PENDING=PASS` (cong tac TAT -> `PENDING`)
  - `SCENARIO_2A_PRIOR_PENDING_UNCHANGED=PASS` (bat cong tac khong duyet nguoc shop `PENDING` cu)
  - `SCENARIO_2B_AUTO_TRIAL=PASS` (`risk_score=0` -> tu vao `TRIAL`, `approval_mode=AUTO`)
  - `UI_CDP_VI=PASS` (`overflowPx=0`, `autoBadge="Tu duyet"`, `pineBadge="Duyet tay"`, `toggleAriaChecked=true`, `consoleErrors=0`)
  - `UI_CDP_EN=PASS` (`overflowPx=0`, `autoBadge="Auto-approved"`, `pineBadge="Manual"`, `toggleAriaChecked=true`, `consoleErrors=0`)
  - `SCENARIO_3_AUTO_ACTIVE=PASS` (chon dich `ACTIVE` -> tu vao `ACTIVE`, `approval_mode=AUTO`)
  - `SCENARIO_4_RISKY_PENDING=PASS` (`risk_score=40` -> fail-closed giu `PENDING`)
  - `SCENARIO_5_AUDIT_LOGS=PASS` (`count=2` ban ghi `SELLER_AUTO_APPROVED` day du trang thai & diem rui ro)
  - `CLEANUP_VERIFY test_sellers=0 test_members=0 test_scam=0 pine_status=ACTIVE`, `NHOM1_LIVE_VERIFY_EXIT=0`
- **Ve Sinh Log UTF-8 (`docs/log_hygiene_b1d9bc1.log`):** `UTF8_LOG_GUARD_EXIT=0 (checked=168, failed=0)`.

---

## 5. Commit ID

- Commit trien khai & kiem chung ma nguon + migration `0085`: **`b1d9bc1`** (`feat(sellers): add SUPER_ADMIN auto-approve mode with risk=0 guard, audit log and UI badges (Migration 0085, Suite #67)`).
- Commit ho so nghiem thu live & bao cao Nhom 1: tao ngay sau buoc hoan tat `docs/bao_cao_nhom1_tu_duyet_gian_hang_11_12.md` & `CHANGELOG.md` `#580`.

---

## 6. Lenh Khoi Phuc (`Rollback`)

1. Tat nhanh khong can deploy lai: vao trang Quan tri (`SUPER_ADMIN`) -> Cai dat san -> **Tat** cong tac `Tu dong duyet gian hang moi`.
2. Hoan tac ma nguon ve truoc Nhom 1 (neu can):
   ```powershell
   git revert b1d9bc1
   ```
   *(Cac cot bo sung o migration `0085` chi them sieu du lieu nullable/chi doc tren `sellers`, an toan tuyet doi va khong can xoa cot khi revert.)*
