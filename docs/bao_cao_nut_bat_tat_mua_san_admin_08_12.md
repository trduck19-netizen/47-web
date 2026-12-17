# Bao Cao Trien Khai Nut Bat/Tat Hien Thi Muc Thue / Mua San Trong Admin (`68e66dd` — 08/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Muc tieu & Nguyen nhan goc re
- Nguoi quan tri can nut bat/tat truc tiep ngay tai trang **`Khach Thue / Mua San (Leads)`** (`https://admin-universal-mall.pages.dev/admin#/platform-leads`) de an hoac hien cong khai muc **Thue / Mua San (`Giai phap mo san` — `/giai-phap-san` & `/en/giai-phap-san`)** tren Web Khach ma khong can sua ma hay deploy lai.
- Truoc dot nay, lien ket chan trang (`MallFooter.tsx`), trang gioi thieu (`UniversalMallView.tsx` → `PlatformSolutionsView`) va API dang ky cong khai `POST /api/platform-leads` / `/api/tenant-leads` luon mo co dinh.
- **Pham vi an toan**: `0` migration D1 moi (luu ben vung trong bang `system_settings` khoa `platform_solutions_public_enabled`, mac dinh `true` khi chua khoi tao, ghi nhat ky kiem toan `security_logs` trong cung 1 `db.batch()` nguyen tu); `0` chinh sua `apps/scamer/**`, giu nguyen `key_system_master`, du lieu demo live, `7/7` co Digital OFF & P2P Pilot OFF.

## 2. Tep da tao / sua (`58f9f2e` → `68e66dd`)
- **Backend & Edge Worker**:
  - `functions/api/platform-leads/visibility.ts` *(moi)*: `GET` cong khai (`Cache-Control: no-store`, `CDN-Cache-Control: no-store`, phan tach 3 trang thai `OK` / `500 CORRUPT_SETTING` / `503 READ_ERROR`), `PUT`/`PATCH` khoa quyen `verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL')`, ghi nguyen tu `db.batch()` (`system_settings` + `security_logs` ghi dung `actor_name` tu `key_name` + rao hau dieu kien `json('{"bad_invariant')`).
  - `functions/api/platform-leads/index.ts`: Khoa `GET` & nhanh bypass `POST` bang `PLATFORM_LEADS_FULL`; khi cong tac TAT, chan `POST` cong khai bang `403 PLATFORM_SOLUTIONS_DISABLED` (`503 VISIBILITY_UNAVAILABLE` khi loi doc D1) trong khi Admin van tao lead binh thuong; nhan du ten truong chuan va alias frontend (`plan_type`, `expected_domain`, `industry`).
  - `functions/services/mission_service.ts`: Bo sung `'PLATFORM_LEADS_FULL'` vao `ADMIN_DEFAULT_OPERATIONAL_SCOPES` de phien `ADMIN` JWT giu nguyen quyen trong khi chan khoa API chi co `MISSIONS_FULL`.
  - `functions/_worker.ts`: Dinh tuyen `/api/platform-leads/visibility` & `/api/platform-solutions/visibility` **truoc** wildcard `:id`, tra `405 METHOD_NOT_ALLOWED` (`Allow: GET, HEAD, PUT, PATCH, OPTIONS`) cho phuong thuc khong ho tro.
- **Giao dien Admin, Web Khach, Dich vu & Da ngon ngu**:
  - `src/admin/modules/PlatformLeadsModule.tsx` *(lazy-loaded trong `AdminApp.tsx`)*: Them the dieu khien sang/toi tuong minh (`bg-white dark:bg-slate-900`) ngay tren cung `#/platform-leads` voi cong tac `role="switch"` chuan Tailwind v3 (`h-6 w-11`, `translate-x-6` ↔ `translate-x-1`), trang thai `loading | ready | error` + nut Thu lai, moc cap nhat va nut Xem thu theo ngon ngu VI/EN.
  - `src/components/mall/MallFooter.tsx` & `src/components/mall/UniversalMallView.tsx`: Doc `/api/platform-leads/visibility` 3 trang thai `'loading' | 'on' | 'off'` (fail-closed `'off'` khi loi, khong nhay form khi dang an), an muc `"Giai phap mo san"` o chan trang va hien thi khung thong bao song ngu (`platform-solutions-hidden-notice`) khi truy cap truc tiep `/giai-phap-san` hoac `/en/giai-phap-san`.
  - `src/services/dataService.ts` & `src/admin/services/adminDataService.ts`: `submitTenantLead()` goi `/api/tenant-leads` truoc va fail-closed khi nhan `403`/`503` (khong ghi `localStorage` bao thanh cong gia); `adminDataService.createTenantLead()` truyen kem header xac thuc Admin (`Authorization`, `X-Admin-Key`).
  - `src/locales/vi.json`, `src/locales/en.json`: Them 19/19 khoa doi xung `platformSolutionsToggle.*` (`5,203/5,203`).
  - `scripts/tests/test_post_210a396_and_tg_wave2.ts`: Mo rong Buoc 11 kiem tra toan dien `no-store`, `401`, khoa `MISSIONS_FULL` (`403`) vs `PLATFORM_LEADS_FULL` (`200` + `security_logs.actor_name`), `403`/`503` fail-closed, `201` Admin alias, `500 CORRUPT_SETTING`, `503 READ_ERROR` va kiem tra tinh dinh tuyen/Tailwind v3/UI.

## 3. Kiem thu & Phan bien ngu canh lanh (Cold Review)
- **Cold-Context Adversarial Review ([`docs/cold_review_68e66dd.md`](cold_review_68e66dd.md))**: Vong 1 phat hien 3 P1 (`verifyAdminAuth` mac dinh `MISSIONS_FULL`, `submitTenantLead` nuot `403`/thieu header Admin, Tailwind v3 khong co `translate-x-4.5`), 2 P2 va 3 LOW → va tron ven o `68e66dd` → **Vong 2 Sign-Off: PASS (`0 P0, 0 P1, 0 P2`)**.
- **8-Gate Clean-Worktree Build-Once ([`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_68e66dd.json`](release_metrics_68e66dd.json))**:
  - `DIRTY_FILES=0`, `cleanWorktree=true`, **`8/8` cong PASS (`0` skipped)**:
    - `tscPass1=0`; **`tscPass2=1,580 <= 1,581`** (`delta=-21` vs `1,601`, `56` TS files checked, `perFileDiffZeroPassed=true`, `PlatformLeadsModule.tsx` `8 <= 9`).
    - `check:rule10=0`; `check:i18n=0` (`77/77`, `5,203/5,203` khoa VI/EN).
    - **`leanMatchesDeployExact=true`**: `AdminApp-CmEExGen.js = 251,888 B / 245.98 KiB` (du `354.02 KiB < 600 KiB`), `_worker.js = 7,776,485 B / 7.42 MiB`, `dist = 2,581 files / 75,170,056 B / 71.69 MiB` (`digest=b319b7000af31750...`).
    - **`npm test`: `59/59` bo PASS (`271` `✅` + `22` `✓` = `293` pass markers, `0` failed)**; `cartRiskBrowser` PASS; `utf8LogGuard` PASS (`9/9` scratch, `108/108` deploy).

## 4. Ket qua trien khai & Kiem chung Live thuc te
- **Dual-Pages Deploy ([`docs/deploy_all_68e66dd.log`](deploy_all_68e66dd.log))**: `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `56df44cf` (`116` files), Admin `b0dfb80b` (`116` files), `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Production Verify ([`docs/verify_pages_release_68e66dd.log`](verify_pages_release_68e66dd.log))**: `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=68e66dd` ca 2 mien, D1 `shop: 7–10 ms` / `admin: 7–10 ms`; live API `GET /api/platform-leads/visibility` & `/api/platform-solutions/visibility` tra `200` (`no-store`), `PUT` an danh `401`, `POST` `405` (`Allow: GET, HEAD, PUT, PATCH, OPTIONS`).
- **Live Browser QA `1366×768` ([`docs/browser_qa_68e66dd.log`](browser_qa_68e66dd.log), anh WebP `47.08 KiB` tai [`docs/visual_evidence/platform_solutions_toggle_08_12/live_68e66dd_admin_toggle.webp`](visual_evidence/platform_solutions_toggle_08_12/live_68e66dd_admin_toggle.webp))**:
  - Bat/tat 2 chieu thuc te tren `admin-universal-mall.pages.dev/admin#/platform-leads`: Tat OFF → chan trang Web Khach con `0` lien ket `/giai-phap-san`, mo truc tiep `/giai-phap-san` & `/en/giai-phap-san` hien thong bao tam an song ngu (`formCount=0`) → Bat lai ON → lien ket chan trang (`1`) va trang `/giai-phap-san` (`formCount=1`) khoi phuc tuc thi.
  - `overflowPx=0`, `0` anh vo, `0` loi console; trang thai cuoi tren live xac nhan **`enabled: true`** (giu nguyen hien thi mac dinh cho den khi ban tu gat TAT trong Admin).

## 5. Commit ID
- Trien khai ban dau: `58f9f2e`
- Hardening sau Cold Review (ban live hien tai): **`68e66dd`** (`68e66dd3678ad57c3ec798b9429704cb8a44b358`)

## 6. Lenh khoi phuc (`Rollback`)
```bash
git revert --no-commit 68e66dd 58f9f2e && git commit -m "revert(platform-leads): rollback visibility toggle" && npm run build && node scripts/deploy-all.mjs
```
