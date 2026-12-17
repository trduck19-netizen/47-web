# Bao Cao Phat Hanh Dot 1 — He Thong Canh Bao Lua Dao Khi Mua Hang (`03/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan thanh**: `03/12/2026`
- **Commit ma nguon da trien khai**: `b09f8de` (`X-Build-Id: b09f8de`)
- **Pham vi thuc hien**: **Dot 1 ONLY** — Nen tang CSDL D1 (`0069_scam_risk_v1`), Engine chuan hoa + bam `PEPPER_SALT` + cham diem rui ro, 6 API Admin + hooks dong bo thanh toan Seller, va Admin UI song ngu **Canh Bao Lua Dao**. *(Chua trien khai banner mua hang Dot 2–3 hay Cloudflare Queues/Cron tu dong.)*
- **Moi truong Production da xac minh**:
  - Web Khach hang & Seller Center: `https://universal-mall-shop.pages.dev` (Preview: `https://970b1d2f.universal-mall-shop.pages.dev`)
  - Web Quan tri Admin: `https://admin-universal-mall.pages.dev` (Preview: `https://152d7500.admin-universal-mall.pages.dev`)
- **Log trien khai & Migration**:
  - [`docs/deploy_all_scam_risk_dot1_03_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_scam_risk_dot1_03_12.log)
  - [`docs/d1_migration_verify.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/d1_migration_verify.log) (`69/69` migrations verified)

---

## 1. Hang Muc Da Trien Khai

### 1.1. Migration `0069_scam_risk_v1` & Danh Muc Ngan Hang NAPAS/VietQR Chinh Thuc
- **CSDL D1 (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`)**: Ap dung sach Migration `0069` (`schema_migrations = 69`), gom 8 bang chuyen biet (`scam_identifier_reports`, `shop_identifier_links`, `shop_risk_assessments`, `risk_admin_overrides`, `risk_decision_logs`, `risk_review_queue`, `scam_sync_state`, `bank_alias_map`) cung cot `sellers.fraud_banned INTEGER NOT NULL DEFAULT 0`.
- **Du lieu `bank_alias_map`**: Tai tu nguon VietQR official (`76` ngan hang NAPAS -> `329` alias chuan hoa trong [`functions/data/vietqr_banks_official.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/data/vietqr_banks_official.ts)), xac nhan live `bank_aliases_count = 329`.
- **Khong luu du lieu tho**: Tuyet doi khong luu STK/SDT tho hay `evidence_url` cong dong trong cac bang rui ro; chi luu ban che (`970422:••••0904`) va ma bam SHA-256.

### 1.2. Chuan Hoa, Bam `PEPPER_SALT` & Engine Cham Diem Rui Ro ([`functions/services/scam_risk_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts))
- **`PEPPER_SALT` Secret**: Da cai qua `wrangler pages secret put PEPPER_SALT` tren ca `universal-mall-shop` va `admin-universal-mall`; xac minh live `pepper_salt_configured: true`, Fail-Closed khi thieu hoac `< 16` ky tu, khong bao gio xuat ra API/logs.
- **Chuan hoa dinh danh**:
  - `BANK_ACCOUNT`: Ghep `BANK_BIN:ACCOUNT_NUMBER` (`970436:999000111`); tu dong bo qua ban ghi CSV thieu/sai ngan hang (`skipped_missing_bank`) ma khong sap tien trinh.
  - `PHONE`: Loai bo tien to `+84`/`84`/`0` ve chuoi so chuan.
  - `FACEBOOK` / `TIKTOK`: Boc ID so hoac handle va loai bo tracking query (`mibextid`, `fbclid`, `is_from_webapp`...).
  - `DOMAIN` / `EMAIL`: Lowercase chuan xac.
- **Quy tac cham diem & Khop lich su (`§2.2` & `§5`)**:
  - Tong diem cong dong + noi bo luon bi **chan tran tai 99** (`Math.min(sum, 99)`).
  - Trang thai `BLOCKED` **chi** kich hoat boi 2 co cung doc lap (`OFFICIAL_SOURCE` hoac `INTERNAL_BAN_LINK`), luu ro ly do trong `hard_block_reason`.
  - Bao cao cong dong chi tinh tren lien ket dang hoat dong (`is_active = 1`), ton trong moc thoi gian phan ra (**12 thang giam 50%**, **24 thang ve 0%**) va ghi de `risk_admin_overrides` (`CLEARED` bo qua khi `report_count <= cleared_report_count`).
  - **Co `INTERNAL_BAN_LINK`**: Bat buoc quet **toan bo lich su lien ket (`is_active IN (0, 1)`)** cua moi gian hang `fraud_banned = 1` de chan doi tuong lua dao doi STK hong ne kiem tra khi mo shop moi.
- **Chuan bi Cron Dot 2**: Tich hop san helper `checkCronSyncEarlyExit`, `markCronSyncRunning`, `markCronSyncIdle` theo con tro `scam_sync_state` (`status = 'IDLE'`, `last_cursor = NULL`, thoat som neu da hoan thanh cung ngay UTC).

### 1.3. API Quan Tri, Hooks Nguoi Ban & Phan Quyen `SCAM_RISK_MANAGE`
- **6 API Admin** (dang ky trong [`functions/_worker.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts), yeu cau `verifyAdminAuth(..., 'SCAM_RISK_MANAGE')`):
  - `GET`/`PUT /api/admin/scam-risk/config` ([`config.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/config.ts))
  - `POST /api/admin/scam-risk/import-csv` ([`import-csv.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/import-csv.ts) — toi da 5.000 dong, batch 500 `db.batch`)
  - `POST /api/admin/scam-risk/lookup` ([`lookup.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/lookup.ts))
  - `GET`/`POST /api/admin/scam-risk/queue` ([`queue.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/queue.ts))
  - `POST /api/admin/scam-risk/backfill` ([`backfill.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/backfill.ts) — con tro lo 50–100 shop)
  - `GET /api/admin/scam-risk/logs` ([`logs.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/logs.ts))
- **Hooks Nguoi Ban & Khoa Gian Lan**: Gan vao `POST`/`PUT` [`functions/api/seller/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/index.ts), `PUT` [`functions/api/seller/sepay/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/sepay/index.ts), va [`functions/api/admin/sellers/[id]/suspend.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/sellers/[id]/suspend.ts) (`fraud_ban: true`). Khi `BLOCKED`, tu dong giu shop tai `PENDING` va dua vao `risk_review_queue`.
- **Phan quyen & UI Admin (Rule 8, 9, 12)**: Bo sung `SCAM_RISK_MANAGE` vao [`mission_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/mission_service.ts) va [`ApiKeysModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/ApiKeysModule.tsx); dung [`ScamRiskModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/ScamRiskModule.tsx) (Lazy Load, `table-fixed w-full`, 100% song ngu VI/EN tai `vi.json` & `en.json`), tich hop vao [`AdminSidebar.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/components/AdminSidebar.tsx), [`AdminTopbar.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/components/AdminTopbar.tsx), [`AdminApp.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/AdminApp.tsx).

---

## 2. Ket Qua Kiem Chung Tu Dong & Production (`b09f8de`)

| Hang muc kiem tra | Nguon log / Lenh | Ket qua thuc te |
|---|---|---|
| Bo test Dot 1 (`node:sqlite` + SQL 0069 that) | `npm run test:scam-risk` ([`docs/test_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_scam_risk_dot1.log)) | **`11/11 PASS`** (fail-closed `PEPPER_SALT`, BIN, FB/phone/CSV, tran 99, 2 co cung, `INTERNAL_BAN_LINK` quet `is_active IN (0,1)`, `CLEARED` snapshot, decay 12m/24m, backfill cursor, `IDLE` guard) |
| Bo test hoi quy don vi | `test:trust`, `test:vouchers-p1`, `test:vouchers-p2`, `test:momo-p1`, `test:ai-dot2` | **Tat ca exited 0** (`docs/test_*.log`) |
| Kiem tra da ngon ngu cung (i18n Guard) | `npm run check:i18n` ([`docs/check_i18n.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_i18n.log)) | **`49/49` file PASS (`0` chuoi cung)** |
| Kiem tra bi mat Rule 10 | `npm run check:rule10` ([`docs/check_rule10.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_rule10.log)) | **`TOTAL_VIOLATIONS=0`** |
| TypeScript (`npx tsc --noEmit`) | [`docs/tsc_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_scam_risk_dot1.log) | **`0` loi moi** tren toan bo cac file Scam Risk Dot 1 (`ProductCheckoutModal.tsx` con 2 dong `vietqr` co san tu truoc) |
| Clean Build & Lean Guard | `npm run build -- --require-clean` & `check:lean` ([`docs/check_lean.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_lean.log)) | **`9/9 PASS`**, `AdminApp 571.41 KB`, `_worker.js 7.80 MB`, `dist/ 70.59 MB` |
| `X-Build-Id` Live Edge | `HEAD /api/sync-lite` ca 2 domain | **`X-Build-Id: b09f8de`** tren ca `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev` |
| Backfill Production Toan San | `POST /api/admin/scam-risk/backfill` (`run_all: true`) | **`14/14` shop that duoc cham diem (`SAFE: 14`, `0` shop that bi thay doi)** |
| Live Browser E2E (`1366×768`) + Lookup API | [`antigravity_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/antigravity_visual_check.log) | Du 4 tang (`SAFE`, `CAUTION 37`, `HIGH 73`, `BLOCKED` qua `INTERNAL_BAN_LINK`), nut `Go Canh Bao`, CSV import (`4` dong: `3` moi / `1` thieu bank), Lookup API `970422:••••0904` tra du link `is_active=1` (`TEST-Shop-Blocked`) + `is_active=0` (`TEST-Shop-BanSrc`), `0` HTTP 500, `0px` tran ngang (`1269.6px <= 1366px`, bang `930.4px <= 932px`) o ca VI va EN |
| Don sach du lieu thu (`Rule 7`) | Cloudflare MCP D1 + `/api/sync-lite?nocache=1` | **`test_sellers=0`, `test_members=0`, `test_links=0`, `test_assessments=0`, `test_queue=0`, `reports_remaining=0`, `active_real_sellers=14`, `real_assessments=14`, `bank_aliases=329`** *(3 slug `test-shop-20261201-01/01/02` trong `sync-lite` la du lieu cu co san truoc 03/12)* |

---

## 3. Bang Chung Truc Quan (`docs/visual_evidence/scam_warning_dot1_03_12/`)
- [`01_scam_risk_overview_vi_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/01_scam_risk_overview_vi_1366x768.webp) — Giao dien Tong quan & Hang cho `risk_review_queue` tieng Viet (`19/19`, du 4 tang rui ro)
- [`02_scam_risk_cleared_override_vi_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/02_scam_risk_cleared_override_vi_1366x768.webp) — Sau khi Admin bam `Go Canh Bao (CLEARED)` cho `TEST-Shop-High`
- [`03_scam_risk_lookup_internal_ban_link_vi_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/03_scam_risk_lookup_internal_ban_link_vi_1366x768.webp) — Man hinh Tra cuu dinh danh bam
- [`03b_scam_risk_lookup_results_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/03b_scam_risk_lookup_results_1366x768.webp) — Toast ket qua Import CSV (`+3 moi, 0 cap nhat, 1 bo qua thieu bank`) & tab Cau hinh Nguong & Trong So (`1366×768`)
- [`04_scam_risk_overview_en_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/04_scam_risk_overview_en_1366x768.webp) — Giao dien tieng Anh `/en/admin#/scam-risk` (`0px` tran ngang)

---

## 4. Huong Dan Khoi Phuc An Toan (Rollback)
- Khoi phuc ma nguon an toan (khong dung `git reset --hard`):
  ```bash
  git revert b09f8de
  npm run build -- --require-clean
  npx wrangler pages deploy dist --project-name=universal-mall-shop --branch=main
  npx wrangler pages deploy dist --project-name=admin-universal-mall --branch=main
  ```
- Tat nhanh cham diem realtime neu can: Vao Admin -> **Canh Bao Lua Dao** -> **Nguong & Trong So** -> bo chon *"Kich hoat cham diem rui ro lua dao"* va luu (`enabled = false`).
