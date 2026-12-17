# Bao Cao Chang 0.5 (`Mau 2`) — Don Sach No TypeScript Core/Routes/Seller/Disputes & Va CRLF Clean-Worktree (`7358045f` → `a4dc3225` → `f0a35fa7`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat:** `15/12/2026` (`UTC: 2026-12-15T18:00:43Z`)
- **Commit muc tieu / Live `X-Build-Id`:** `f0a35fa7` (`f0a35fa74058ce17d30303221d101a63f2ccd68d`)
- **Commit sua TS & Ratchet baseline:** `a4dc3225` (`26` tep `+93 / -133` dong)
- **Commit va CRLF `check:i18n` clean-worktree:** `f0a35fa7` (`2` tep `+29 / -2` dong)
- **Migration D1 moi:** `0` (`schema_migrations=92`, giu nguyen `100%`) | **Goi npm moi:** `0`

---

## 1. Nguyen nhan goc re & Hien trang truoc khi sua

1. **Khao sat no TypeScript thuc te (`scripts/tsc-baseline.json` truoc Chang 0.5: `1,450` loi / `162` tep):**
   - Kiem tra truc tiep tren cau hinh `tsconfig.json` cho thay toan bo `7` tep trong `functions/routes/*` va `9` tep trong `functions/services/seller_*` da o muc **`0` loi TS**.
   - No TS trong cum muc tieu thuc chat tap trung o `25` tep thuoc `functions/**` voi **`138` loi TS**:
     - `functions/_worker.ts`: `61` loi goi `*.onRequestOptions()` khong truyen `context` (`TS2554`), trong khi `3` handler `gameIconApi`, `uploadIconApi`, `ingestUpcomingGamesApi` khai bao `0` tham so.
     - `3` service loi (`marketplace_service.ts`, `store_api_service.ts`, `giveaway_simulation_service.ts`): thieu 2 cot co that tren bang `sellers` cua `schema/d1_prod_schema.sql` (`available_balance_core`, `withdrawn_balance_core`), bien destructured/tham so du thua (`allowReadOnly`, `actor`), va import `@cloudflare/workers-types` khong can thiet.
     - `12` endpoint Seller/Orders: bien khong dung va **1 loi runtime that** tai `functions/api/seller/codes/[id]/reveal.ts:70` truy cap `storeAuth.seller.member_id` (truong dung theo `StoreAuth` / `SellerRecord` la `storeAuth.seller.owner_member_id`).
     - `9` endpoint Disputes/Ratings: import `PagesFunction` tu `@cloudflare/workers-types` che mat global `functions/env.d.ts`, thieu `PublicSellerRatingRow` tai `stores/[slug]/ratings.ts`, va **4 loi goi sai chu ky `logAdminAudit`** tai `admin/seller-disputes/[id]/resolve.ts` (`3` diem) + `admin/seller-ratings/[id]/moderate.ts` (`1` diem) truyen `adminEmail` thay cho `actorEmail` va truyen `target_type` ngoai schema tuy chon `details`.
2. **Su co clean-worktree tren Windows phat hien trong luot kiem `task-2372`:**
   - Git tren Windows checkout worktree tach nhanh o dinh dang `CRLF`, trong khi `scripts/check-hardcoded-i18n.cjs` chi tach dong theo `\n` dan den `.replace(/\/\/.*$/, '')` cho ra so ket qua khac tren cac dong chua URL `https://` (`3,293` tren CRLF so voi `3,282` tren LF).

---

## 2. Cac tep & Hang muc da sua

| Hang muc / Commit | Pham vi tep da sua | Thay doi cot loi (tuyet doi khong dung `@ts-ignore` / `any`) |
| :--- | :--- | :--- |
| **`a4dc3225`** (`_worker.ts`) | `functions/_worker.ts` | Bo sung `(context)` cho dung `61` loi goi `*.onRequestOptions(context)`; giu nguyen `3` handler `0` tham so (`gameIconApi`, `uploadIconApi`, `ingestUpcomingGamesApi`). |
| **`a4dc3225`** (Services loi) | `functions/services/marketplace_service.ts`, `store_api_service.ts`, `giveaway_simulation_service.ts` | Them `available_balance_core?: number; withdrawn_balance_core?: number;` vao `SellerRecord` (khop `schema/d1_prod_schema.sql:1967`); chuan hoa `_actor = 'system'`; don `allowReadOnly` thua; thay `.catch((e: unknown) => ...)` chuan `Error`. |
| **`a4dc3225`** (12 API Seller/Orders) | `seller/codes/[id]/reveal.ts`, `seller/codes/[id].ts`, `seller/finance/{index,withdraw,withdrawals}.ts`, `seller/orders/{index,[id]/resolve-report}.ts`, `seller/products/[id]/codes.ts`, `seller/subaccounts/{index,[id]}.ts`, `my-seller-orders.ts`, `orders/create.ts` | Sua loi that `storeAuth.seller.member_id` → `storeAuth.seller.owner_member_id` tai `reveal.ts:70`; go import/bien khong su dung (`verifyMemberAuth`, `SellerRecord`, `logAdminAudit`, `isProductExcludedFromFirstPurchase`, `memberEmail`). |
| **`a4dc3225`** (9 API Disputes/Ratings) | `seller-orders/[id]/{dispute,rate}.ts`, `seller/disputes/{index,[id]/respond}.ts`, `admin/seller-disputes/{index,[id]/resolve}.ts`, `admin/seller-ratings/{index,[id]/moderate}.ts`, `stores/[slug]/ratings.ts` | Go import `@cloudflare/workers-types` (`PagesFunction`) che `functions/env.d.ts`; khai bao `PublicSellerRatingRow`; sua `4` loi goi `logAdminAudit` dung dung `actorEmail` va dua `target_type` vao `details`. |
| **`a4dc3225`** (TSC Ratchet) | `scripts/tsc-baseline.json` | Keo tran no TS toan repo xuong mot chieu **`1,450 → 1,312` (`-138` loi TS)**, so tep con no **`162 → 137`**; giu nguyen `TSC_PASS2_BASELINE_CURRENT = 1601` trong `scripts/run-release-verification.mjs`. |
| **`f0a35fa7`** (CRLF Clean-Worktree) | `scripts/check-hardcoded-i18n.cjs`, `scripts/tests/test_ch0_harness_upgrades.ts` | Chuan hoa `.replace(/\r\n?/g, '\n')` trong `scanUiFile` & `scanStrictNoTernary`; them test hoi quy `LF === CRLF` trong Suite `#84`. |

---

## 3. Kiem thu da chay (`f0a35fa7`)

1. **Kiem tra TS Ratchet (`cmd /c node scripts/update-tsc-baseline.mjs --verify-only --write-log` — [`docs/tsc_ratchet_f0a35fa7.log`](docs/tsc_ratchet_f0a35fa7.log)):**
   - `PREV_MAX_TOTAL=1312`, `CURRENT_TOTAL=1312`, `DELTA_VS_PREV=0`, `CHECKED_CHANGED_TS_FILES=26`, `PER_FILE_DIFF_ZERO_PASSED=true`, `RATCHET_GATE_PASSED=true`, `TSC_RATCHET_EXIT=0`.
   - `0` loi TS tai `functions/routes/*`, `functions/services/seller_*`, va toan bo `26` tep TS trong dai `7358045f..f0a35fa7`.
2. **Bo kiem thu muc tieu & Toan san:**
   - Truoc commit CRLF, `6` bo kiem thu muc tieu (`test:seller-portal` `48/48`, `test:modularization-readme` `4/4`, `test:admin-user-api-rbac` `18/18`, `test:trust` `65/65`, `test:wave1-business-logic` `13/13`, `test:wave3-business-logic` `7/7`) deu dat `6/6 PASS`, va `npm run test:quiet` dat `84/84` bo (`0` that bai).
   - Luu y su co Windows cuc bo o luot clean-worktree `task-2418`: tien trinh `workerd` trong `e2e_wrangler_messages.mjs` thoat voi ma native `3221226505` (`0xC0000409`); chay lai truc tiep `npm run test:e2e-wrangler-messages` dat `14/14 PASS`, va chay lai toan bo clean-worktree o `task-2505` dat **`10/10` cong PASS**.
3. **Chay tron ven 10 Cong Clean-Worktree tren `f0a35fa7` (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`):**

| Cong / Hang muc | Ket qua do thuc te (`release_metrics_f0a35fa7.json`) | Tep bang chung |
| :--- | :--- | :--- |
| Clean Worktree & Gates | `DIRTY_FILES=0`, `cleanWorktree=true`, **`10/10` PASS (`0` skipped)** | [`docs/release_verification_summary.json`](docs/release_verification_summary.json) |
| TypeScript Pass 1 (`functions`) | Exit **`0`** | [`docs/tsc_check_success.log`](docs/tsc_check_success.log) |
| TypeScript Pass 2 + Ratchet | **`1,312 <= 1,601`** (delta `-289`), `checkedChangedTsFiles=26`, `perFileDiffZeroPassed=true` | [`docs/tsc_ratchet_f0a35fa7.log`](docs/tsc_ratchet_f0a35fa7.log) |
| Quet bi mat Rule 10 | `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0` | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log) |
| Da ngon ngu `check:i18n` | `IN_SCOPE 96/96` (`0` vi pham), ratchet `3,282/3,282` (`191` tep, `0` hoi quy) | [`docs/i18n_check.log`](docs/i18n_check.log) |
| Doi xung Tu dien `localeParity` | **`6,470` khoa × `6` ngon ngu (`vi/en/zh/lo/th/ru`)**, thieu `0` | [`docs/locale_parity_check.log`](docs/locale_parity_check.log) |
| Ngan sach Tinh gon (`Lean`) | `AdminApp-B7k7L19g.js=263,293 B (257.12 KiB)`, margin `342.88 KiB`, `_worker.js=8,381,406 B (7.99 MiB)`, `dist=2,601 files (75.08 MiB)` | [`docs/lean_check.log`](docs/lean_check.log) |
| Toan bo Test Suite | **`84/84` bo PASS (`479 ✅ + 22 ✓ = 501` pass markers, `0` that bai)** | [`docs/test_suite_full.log`](docs/test_suite_full.log) |
| Cong Visual Cart Risk / Integrity / UTF-8 | `cartRiskBrowser=PASS`, `reportIntegrity=PASS (92 reports, 29 probes, 15 reviews)`, `utf8LogGuard=PASS (279/279)` | [`docs/report_integrity_check.log`](docs/report_integrity_check.log) |
| Hygiene Log Phat Hanh | `checked=285, failed=0, hygieneChecked=19` | [`docs/log_hygiene_f0a35fa7.log`](docs/log_hygiene_f0a35fa7.log) |

---

## 4. Ket qua thuc te & Doi soat Live (`f0a35fa7`)

1. **Trien khai Cloudflare Pages qua OAuth worktree sach (`docs/deploy_all_f0a35fa7.log`):**
   - Lan chay dau gap loi `cf_codes=7403` tu bien moi truong `CLOUDFLARE_API_TOKEN` theo dung `KNOWN_ISSUES.md §D.3`; sau khi bo bien env cuc bo de dung Wrangler OAuth (`d1 write` + `pages write`), `deploy:all` hoan tat sach:
     - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,601/2,601` tep, digest `62e76428ef5ade43ff7c67b938b1c5d7b8e294d51757e5bd13618f57e3198c6e`), `leanMatchesDeployExact=true`.
     - `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=92`), `UTF8_LOG_GUARD_EXIT=0 (checked=281, failed=0)`.
     - **Shop:** `https://ce34f674.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED=0`).
     - **Admin:** `https://7749b21f.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED=0`).
     - `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
2. **Kiem chung Live Endpoints sau Deploy (`X-Build-Id: f0a35fa7`):**
   - **Probes Bao mat ([`docs/live_security_probes_f0a35fa7.log`](docs/live_security_probes_f0a35fa7.log)):** `SHOP_X_BUILD_ID=f0a35fa7`, `ADMIN_X_BUILD_ID=f0a35fa7`, **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`)**.
   - **Chinh sach & Sitemap & Brand SSOT ([`docs/verify_policy_links_f0a35fa7.log`](docs/verify_policy_links_f0a35fa7.log)):** **`36/36` route HTTP 200** voi `X-Build-Id=f0a35fa7`, `/sitemap.xml` HTTP 200 (`14/14` URL), `/api/brand` HTTP 200 (`moitStatus="NONE"`), Anti-Fake MOIT sach (`0` badge gia).
   - **API Truc tiep qua Node `fetch`:**
     - `GET /api/health` → `200`, `x-build-id: "f0a35fa7"`, `d1_ok: true` (`d1_ms: 22`), `kv_ok: true` (`kv_ms: 175`).
     - `GET /api/sync-lite` → `200` (`etag: W/"sync-lite-f0a35fa7-1797322241954_z4ov"`), gui lai voi `If-None-Match` → `304`, `x-build-id: "f0a35fa7"`.
     - `OPTIONS /api/homepage-sections` → `204`, `allow: "GET, POST, PUT, PATCH, DELETE, OPTIONS"`, `x-build-id: "f0a35fa7"`.

---

## 5. Ma Commit & Tep Bang Chung Trong Repo

- **Commit don no TS & Ratchet baseline:** `a4dc3225`
- **Commit va CRLF `check:i18n` & Deploy Live:** `f0a35fa7`
- **Cac tep bang chung trich xuat & log dinh kem:**
  - [`docs/release_metrics_f0a35fa7.json`](release_metrics_f0a35fa7.json)
  - [`docs/release_verification_summary.json`](release_verification_summary.json)
  - [`docs/tsc_ratchet_f0a35fa7.log`](tsc_ratchet_f0a35fa7.log)
  - [`docs/deploy_all_f0a35fa7.log`](deploy_all_f0a35fa7.log)
  - [`docs/live_security_probes_f0a35fa7.log`](live_security_probes_f0a35fa7.log)
  - [`docs/verify_policy_links_f0a35fa7.log`](verify_policy_links_f0a35fa7.log)
  - [`docs/log_hygiene_f0a35fa7.log`](log_hygiene_f0a35fa7.log)
  - [`docs/i18n_check.log`](i18n_check.log)
  - [`docs/rule10_secrets_check.log`](rule10_secrets_check.log)

---

## 6. Lenh Khoi phuc (`Rollback`)

- Hoan tac an toan ca 2 commit code/script bang Git (tao commit dao nguoc, khong xoa lich su):
  ```bash
  git revert f0a35fa7 a4dc3225
  ```
- Sau khi revert va xac minh clean worktree 10 cong, trien khai lai ca 2 du an Pages qua `node scripts/deploy-all.mjs` (dam bao go bien `CLOUDFLARE_API_TOKEN` khoi shell cuc bo tren Windows neu dung OAuth).
