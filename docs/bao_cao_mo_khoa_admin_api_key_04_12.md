# Bao Cao Trien Khai — Mo Khoa Tam Thoi Khoi Tao & Xoay Khoa `ADMIN_API_KEY` (Toan Quyen Quan Tri Toi Cao) Trong Trang Quan Tri (04/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Nguyen Nhan Goc Re (Root Cause)
1. **Giao dien Quan tri bi khoa cung (`src/admin/modules/ApiKeysModule.tsx`)**:
   - The Spotlight **`ADMIN_API_KEY (Toan Quyen Quan Tri Toi Cao)`** truoc day chi hien thi trang thai khoa tinh (`Cloudflare Pages Secret`) va chan thao tac tao moi/doi khoa tren giao dien quan tri (`if (keyItem.is_master) return`).
   - Dong thoi danh muc checkbox da nang (`MULTI` & `Set Quyen`) an lua chon `ADMIN_FULL` va dung `window.confirm` (de bi trinh duyet tu dong hoac trinh chan popup huy).
2. **Backend chan chinh sua `key_system_master` & thieu dong bo `authenticateAdmin()`**:
   - `functions/api/api-keys/[id].ts` chan cung `HTTP 400` khi `keyId === 'key_system_master'`, va co mot loi tiem an `SET raw_key = ?` khi xoay khoa thong thuong (trai voi Rule 10.1 yeu cau `raw_key = ''` trong D1).
   - `functions/services/auth_service.ts` (`authenticateAdmin()`) truoc do chi so khop `env.ADMIN_API_KEY` va phien `members`, chua doi chieu ma bam SHA-256 trong bang `mission_ai_api_keys` (khien khoa tao tu Web Admin khong dung duoc tren mot so endpoint nhu `/api/db-status`, `/api/admin/temporary-token`, `/api/admin/audit-counters`).

---

## 2. Danh Sach File Da Sua & Tao Moi
- **Backend API & Xac thuc**:
  - [`functions/api/api-keys/index.ts`](../functions/api/api-keys/index.ts): Bo sung doc trang thai `key_system_master` tu D1 trong `GET /api/api-keys` (chi tra `key_prefix`, khong lo `raw_key`) va ho tro khoi tao moi `is_master: true` trong `POST /api/api-keys` bang WebCrypto CSPRNG (`24` bytes / `48` hex chars), luu bam SHA-256 (`raw_key = ''`), ghi `security_logs` va rao quyen `SUPER_ADMIN` / `OWNER_MASTER` (chan `403` voi `ADMIN` thuong — Rule 10.3).
  - [`functions/api/api-keys/[id].ts`](../functions/api/api-keys/[id].ts): Mo khoa `PATCH /api/api-keys/key_system_master` (tao lai/xoay khoa, bat/tat) va `DELETE /api/api-keys/key_system_master` (thu hoi sach khoi D1 khi sau nay chuyen sang Cloudflare Pages Secret); va `SET raw_key = ''` cho thao tac xoay khoa thuong.
  - [`functions/api/api-keys/set-permissions.ts`](../functions/api/api-keys/set-permissions.ts): Bo sung import `computeSha256` va rao quyen `SUPER_ADMIN` khi gan `ADMIN_FULL`.
  - [`functions/services/mission_service.ts`](../functions/services/mission_service.ts): Cap vai tro `OWNER_MASTER` / `isSuperAdminOwner: true` / `scope: 'FULL'` cho ban ghi `key_system_master`.
  - [`functions/services/auth_service.ts`](../functions/services/auth_service.ts): Bo sung kiem tra ma bam SHA-256 tren `mission_ai_api_keys` trong `authenticateAdmin()`.
  - [`functions/api/sync.ts`](../functions/api/sync.ts), [`functions/api/admin/temporary-token.ts`](../functions/api/admin/temporary-token.ts), [`functions/api/admin/audit-counters.ts`](../functions/api/admin/audit-counters.ts), [`functions/api/notifications/logs.ts`](../functions/api/notifications/logs.ts), [`functions/api/notifications/subscribers.ts`](../functions/api/notifications/subscribers.ts), [`functions/api/giveaways/simulate.ts`](../functions/api/giveaways/simulate.ts): Dong bo nhan dien header `X-Admin-Key` / `X-Api-Key` / `Authorization: Bearer` / `X-Sync-Key` qua `authenticateAdmin()`.
- **Frontend Quan tri & Tu dien Song ngu (Rule 9 & Rule 12)**:
  - [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx): Mo khoa the Spotlight **`ADMIN_API_KEY (Toan Quyen Quan Tri Toi Cao)`** voi nut **`+ Tao Moi ADMIN_API_KEY`**, **`Tao Lai Khoa Moi`**, cong tac **Bat/Tat**, nut **Thu Hoi**, nut tao nhanh 1-click o thanh Presets, mo khoa `ADMIN_FULL` trong Modal Tao/Set Quyen, hop thoai xac nhan noi bo (thay `window.confirm`) va hop thoai hien thi ma day du 1 lan duy nhat.
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json): Khai bao song song day du khoa dich VI/EN duoi `apiKeys.*`.
- **Kiem thu & Tai lieu**:
  - [`scripts/tests/test_master_admin_api_key_unlock.ts`](../scripts/tests/test_master_admin_api_key_unlock.ts), [`package.json`](../package.json), [`CHANGELOG.md`](../CHANGELOG.md), [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md), [`docs/archive/CHANGELOG_ARCHIVE_2026.md`](archive/CHANGELOG_ARCHIVE_2026.md).

---

## 3. Kiem Thu Da Chay & Bang Chung Trong Repo
- **Kiem thu chuyen biet `ADMIN_API_KEY`** (`npm run test:master-api-key`): **`8/8 PASS`** tren `node:sqlite` (khoi tao `201`, luu `raw_key = ''`, rao `403` chong leo thang dac quyen cua `ADMIN` thuong, xac thuc `OWNER_MASTER` tren toan bo dich vu, xoay khoa vo hieu khoa cu tuc thi, bat/tat va thu hoi sach khoi D1).
- **Toan bo 25 suite hoi quy** ([`docs/test_suite_full.log`](test_suite_full.log)): **`exit 0` — 25/25 suite PASS** (bao gom `test:e2e-wrangler-messages` `14/14 PASS` va `test:e2e-wrangler-trust` `PASS`).
- **Kiem tra bao mat Rule 10** ([`docs/rule10_scan.log`](rule10_scan.log)): **`TOTAL_VIOLATIONS=0`** (`0` khoa lo tren ca 3 bieu thuc quet).
- **Kiem tra da ngon ngu Rule 12** (`npm run check:i18n`): **`50/50` file giao dien cot loi PASS** (`0` chuoi tieng Viet ghi cung).
- **Kiem tra kieu TypeScript** ([`docs/tsc_full_check.log`](tsc_full_check.log)): `tsconfig.homepage.json` `exit=0`; `tsconfig.json` giam tu `1.636` xuong **`1.619`** loi baseline toan repo, **`0` loi TypeScript** tai toan bo cac file chinh sua trong dot nay.
- **Build & Lean Guard** ([`docs/build_success.log`](build_success.log), [`docs/deploy_all.log`](deploy_all.log)): **`exit 0`**, `Injected Build ID: 6864afe`, Lean Guard Pre `5/5 PASS` & Post `4/4 PASS` (`AdminApp 572.18 KB` < `600 KB`, `ApiKeysModule 153.27 kB`, `dist/_worker.js 7.95 MB` <= `10 MB`, `dist/ 70.81 MB` <= `85 MB`).
- **Kiem chung Live Production & Don Sach Rule 7** ([`docs/verify_pages_release.log`](verify_pages_release.log), [`docs/live_master_api_key_verify.log`](live_master_api_key_verify.log)):
  - `verify-pages-release.mjs 6864afe`: **`5/5 PASS`** (`PRODUCTION_VERIFY_EXIT=0`, khop `X-Build-Id: 6864afe` tren ca `universal-mall-shop.pages.dev` va `admin-universal-mall.pages.dev`).
  - Vong doi live E2E tren D1 `47webdanganh`: `GET /api/api-keys` (`200`), `GET /api/db-status` (`200`, `118` bang), `GET /api/admin/temporary-token` (`200`), `GET /api/admin/audit-counters` (`200`), `GET /api/admin/settings` (`200`), `PATCH /api/api-keys/key_system_master` xoay khoa (`200`, khoa cu lap tuc bi tu choi `403`, khoa moi `200`, `d1_raw_key_length = 0`), `DELETE /api/api-keys/key_system_master` (`200`).
  - Doi soat don sach Rule 7 (`finally`): `residual_test_keys = 0`, `total_non_empty_raw_keys_in_d1 = 0`.

---

## 4. Commit ID & URL Moi Truong Live
- **Commit code & trien khai (`X-Build-Id`)**: `6864afe` — `feat(admin-api-keys): temporarily unlock ADMIN_API_KEY creation and rotation in Admin Portal`
- **Web Quan Tri Live**: https://admin-universal-mall.pages.dev/admin (Muc **Quan Ly Khoa API & Phan Quyen**)
- **Web Khach Live**: https://universal-mall-shop.pages.dev/

---

## 5. Huong Dan Su Dung & Chuyen Sang Cloudflare Sau Nay
1. **Tao moi ngay tren Trang Quan Tri**:
   - Dang nhap tai khoan Chu San (`SUPER_ADMIN`) tai `https://admin-universal-mall.pages.dev/admin` -> mo muc **Quan Ly Khoa API & Phan Quyen**.
   - Tai the dau tien **`ADMIN_API_KEY (Toan Quyen Quan Tri Toi Cao)`**, bam nut **`+ Tao Moi ADMIN_API_KEY`** (hoac **`Tao Lai Khoa Moi`** neu muon cap lai ma khac) va sao chep ma day du hien thi 1 lan trong hop thoai.
2. **Khi chuyen sang van hanh chinh thuc tren Cloudflare sau nay**:
   - Dat bien bi mat `ADMIN_API_KEY` trong **Cloudflare Pages -> Settings -> Environment Variables (Secret)** cho `universal-mall-shop` va `admin-universal-mall`.
   - Quay lai the **`ADMIN_API_KEY (Toan Quyen Quan Tri Toi Cao)`** tren Web Quan Tri va bam nut thung rac (**Thu hoi khoa tam tren Web Admin**) de xoa ban bam tam thoi khoi D1 ma khong can sua code.

---

## 6. Cach Khoi Phuc (Rollback)
```bash
git revert 6864afe
npm run deploy:all
git push origin main
```
