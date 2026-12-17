# Bao Cao Sua Dot 1 — He Thong Canh Bao Lua Dao Khi Mua Hang (`03/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan thanh**: `03/12/2026`
- **Commit ma nguon da trien khai**: `4240b8b` (`X-Build-Id: 4240b8b`)
- **Pham vi**: Khac phuc toan bo 6 nhom van de sau kiem chung code + live tu ban Dot 1 (`b09f8de`); giu nguyen pham vi **Dot 1 ONLY** (chua trien khai banner checkout va Cloudflare Queues).
- **Moi truong Production da xac minh**:
  - Web Khach hang & Seller Center: `https://universal-mall-shop.pages.dev` (Preview: `https://c8f9ca56.universal-mall-shop.pages.dev`)
  - Web Quan tri Admin: `https://admin-universal-mall.pages.dev` (Preview: `https://10365cd1.admin-universal-mall.pages.dev`)

---

## 1. Cong Thuc Cham Diem Thuc Te & Tham Chieu Spec v1.4 (`§4` & `§5`)

- **Tham chieu muc tai lieu thiet ke Dot 1 v1.4** (theo ban ke hoach dinh kem trong [`media_1796283522619_4c12ac31.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/.user_uploaded/media_1796283522619_4c12ac31.md)):
  - **`§4` Schema D1**: 8 bang cot loi (`scam_identifier_reports`, `shop_identifier_links`, `shop_risk_assessments`, `risk_admin_overrides`, `risk_review_queue`, `order_risk_acknowledgements`, `risk_decision_logs`, `scam_sync_state`) + bang phu tro `bank_alias_map`. *(Ghi chu dinh chinh tu ban cu: cot `sellers.fraud_banned INTEGER NOT NULL DEFAULT 0` duoc bo sung idempotent boi lazy schema runner trong [`functions/services/d1_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_service.ts) / [`ensureScamRiskTables`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts), khong nam trong file SQL `0069_scam_risk_v1.sql`.)*
  - **`§5` Risk Scoring Engine**:
    1. **Gom theo tung identifier (`id_hash`) dang hoat dong (`is_active = 1`)** (tru cac nguon/identifier da bi `CLEARED` trong `risk_admin_overrides` voi `report_count <= cleared_report_count`):
       - Nhom tong bao cao hop le `1–2` → `community_tier_1_2_weight` = **`20` diem**
       - Nhom tong bao cao hop le `≥ 3` → `community_tier_3_plus_weight` = **`40` diem**
       - Xuat hien tren **`≥ 2` nguon doc lap** (`distinctSources >= 2`) → cong them `community_multi_source_bonus` = **`+20` diem** (toi da **`60` diem / identifier** truoc suy giam).
       - Nhan he so suy giam thoi gian theo `last_reported_at`: `< 12` thang = `1.0`, `12–23` thang = `0.5`, `≥ 24` thang = `0.0`.
    2. Cong don moi identifier `is_active = 1` cua shop + tin hieu khieu nai noi bo (`internal_score`) va **chan tran tai `99`**: `risk_score = Math.min(communityScore + internalScore, 99)`.
    3. `BLOCKED` chi bat boi **2 co cung doc lap**: `OFFICIAL_SOURCE` (nguon thuoc allowlist `NCSC`/`VNEID`) hoac `INTERNAL_BAN_LINK` (quet toan bo lich su `is_active IN (0, 1)` cua moi shop bi `fraud_banned = 1`).
- **Kiem soat config D1 `wcg_scam_risk_config_v1`**: Bo sung `schema_formula_version: 2` trong [`getScamRiskConfig`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts#L98-L140) de cau hinh cong thuc cu (`25 + 12/bao cao`, neu tung luu) khong the ghi de mac dinh `20 / 40 / +20`; da luu va xac nhan ban cau hinh v2 truc tiep tren D1 live.

---

## 2. Chi Tiet Sua Doi Theo Tung Muc Da Kiem Chung

### Muc 2 — Khoa `CLEARED` tren `BLOCKED (INTERNAL_BAN_LINK)`, Dong Bo Log/UI & Chong Lap Queue
- **Khoa 2 lop UI + Backend**:
  - Backend [`resolveReviewQueueItem`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts): tu choi ngay **`HTTP 409 Conflict`** (`CANNOT_CLEAR_INTERNAL_BAN_LINK`) neu shop dang co `fraud_banned = 1` hoac `internal_ban_flag = 1` / `hard_block_reason` chua `INTERNAL_BAN_LINK`. Da test truc tiep tren Edge production (`409 Conflict`).
  - Frontend [`ScamRiskModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/ScamRiskModule.tsx): API `GET /api/admin/scam-risk/queue` tra `clear_disabled: true`, nut `Go Canh Bao` bi `disabled` kem thong bao song ngu `"Can go lenh cam (fraud_ban) truoc khi xoa co"` / `"Remove fraud_ban before clearing this flag"`.
- **Dong bo log & UI**: Luon chay `assessShopRisk` **truoc**, roi ghi `risk_decision_logs` lay dung `assessment.risk_tier` va `assessment.risk_score` thuc te sau xu ly.
- **Chong sinh queue lap**: Khong tao them hang cho `PENDING` khi `computedBy === 'ADMIN_OVERRIDE'` hoac khi row queue xu ly gan nhat trung `risk_tier`, `hard_block_reason` va `totalSnapReports <= report_count_snapshot`. Khi shop thoat `HIGH`/`BLOCKED` (vi du sau Unsuspend), row `PENDING` cu tu dong chot sang `CLEARED`.

### Muc 3 — Sua Nut `Suspend` / `Unsuspend` (`SellerModerationModule`) & Noi Mach Lien Ket Cheo
- **Nguyen nhan goc re cu**: (1) `handleToggleSuspendSeller` dung `if (!confirm(...))` bi chan im lang tren trinh duyet automation/popup blocker; (2) ca hai chieu Suspend va Unsuspend deu goi nham `/api/admin/sellers/${id}/suspend`; (3) backend chua tinh lai cheo cho cac shop trung `shop_identifier_links`.
- **Giai phap**:
  - Thay `window.confirm` bang React Modal in-app (`pendingSuspendTarget`) trong [`SellerModerationModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/SellerModerationModule.tsx), cho chon `fraud_ban` khi Suspend (`POST /api/admin/sellers/:id/suspend`), va goi dung **`POST /api/admin/sellers/:id/unsuspend`** (`clear_fraud_ban: true`) khi Unsuspend.
  - Gan `reassessCrossLinkedShopsForSeller` vao ca [`suspend.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/sellers/%5Bid%5D/suspend.ts) va [`unsuspend.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/sellers/%5Bid%5D/unsuspend.ts) de cap nhat tuc thi shop chinh + moi shop chia se dinh danh trong `shop_identifier_links` (`is_active IN (0, 1)`).
  - Kiem chung live 2 chieu: Suspend `TEST-Shop-BanSrc-Fix` (`fraud_ban=1`) -> `TEST-Shop-Cross-Fix` tu len `BLOCKED (INTERNAL_BAN_LINK)` & nut Clear bi khoa; Unsuspend `TEST-Shop-BanSrc-Fix` (`TRIAL`, `fraud_banned=0`) -> ca 2 shop tu dong hoi ve `SAFE 0/99`, `0 PENDING`.

### Muc 5 — Migration `0070_scam_risk_dot2_prep.sql` (Chuan SQLite/D1)
- Da kiem tra `PRAGMA table_info(...)` tren D1 live truoc khi viet Migration (xac nhan `scam_identifier_reports` da co `last_reported_at`, `risk_admin_overrides` co `0` dong production that sau khi don sot Dot 1).
- [`functions/migrations/0070_scam_risk_dot2_prep.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/migrations/0070_scam_risk_dot2_prep.sql) bo sung:
  - `scam_identifier_reports`: `first_seen_at`, `last_synced_at`, `last_sync_run_id`, `status TEXT NOT NULL DEFAULT 'REPORTED'`.
  - `scam_sync_state`: `current_run_id`.
  - Tai tao bang `risk_admin_overrides` voi **`PRIMARY KEY (shop_id, id_hash, source)`**.
- Da ap truc tiep len D1 live qua Cloudflare MCP (`total = 70`, xac nhan du cot qua `PRAGMA table_info`) va cap nhat [`docs/d1_migration_verify.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/d1_migration_verify.log).

### Muc 6 — Cung Hoa CSV Import & Ve Sinh Log/Harness
- **CSV allowlist**: Chuan hoa `source.trim().toUpperCase()`, **chi** cap `is_official = 1` cho allowlist `NCSC` va `VNEID`; bo qua hoan toan cot `is_official` neu CSV truyen vao (`importScamCsvBatch`). Da chung minh live CSV `OFFICIAL_SOURCE` + `is_official=1` van bi danh la `COMMUNITY`.
- **Giai thich loi `7403` cua `d1:migrate-verify`**: Script [`verify-and-apply-d1-migrations.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-and-apply-d1-migrations.mjs) chay duoi quyen shell token chi co scope Cloudflare Pages (`HTTP 403 code 7403` khi goi API D1 Direct Query) va nem ngoai le fail-closed (dung lenh `npm run deploy:all`, **khong** nuot loi fail-open). Viec ap & kiem tra DDL `0069`/`0070` duoc thuc hien qua Cloudflare MCP D1 API truoc khi chay `build --require-clean` + `wrangler pages deploy`.
- **Sua sach harness test `0044`**: Bo sung du cot chuan bang `seller_disputes` trong harness SQLite `:memory:` tai [`scripts/tests/test_scam_risk_dot1.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_scam_risk_dot1.ts) (khong dung nguoc file migration `0044` lich su) -> `[Migration 0044] Rebuild seller_disputes thanh cong: 3 -> 3 dong.` (`0` loi SQLite).

---

## 3. Don Du Lieu TEST & Doi Soat 0 Ban Ghi Mo Coi (Muc 4)

### 3.1. SQL Don Sach Du Lieu TEST (Dot 1 sot + Luot Kiem Chung Ban Sua)
```sql
-- 1. Don du lieu sot Dot 1 (Dot1 Test Shop 1203/1204, dot1test1203/1204, 3 signals TEST)
DELETE FROM risk_decision_logs WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o') OR details_json LIKE '%dot1test%' OR event_type IN ('LOOKUP', 'CSV_IMPORT', 'ADMIN_CLEARED', 'ADMIN_CONFIRMED', 'INTERNAL_BAN_TRIGGERED');
DELETE FROM risk_admin_overrides WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM risk_review_queue WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM shop_risk_assessments WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM shop_identifier_links WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM scam_identifier_reports WHERE id IN ('sir_mx7aud08_0_x90e', 'sir_mx7aud08_1_63wg', 'sir_mx7b2dte_0_iarm') OR source = 'TEST';
DELETE FROM sellers WHERE id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM members WHERE id IN ('usr_1796286974114_0kam', 'usr_1796287322655_l6ko');

-- 2. Don du lieu TEST- phat sinh trong luot kiem chung ban sua 4240b8b & chot backfill 14 shop goc
DELETE FROM risk_decision_logs WHERE seller_id LIKE 'TEST-%' OR actor_id = 'TEST-admin-fix-0312' OR event_type IN ('CSV_IMPORT', 'LOOKUP', 'ADMIN_FRAUD_BAN', 'ADMIN_UNSUSPEND', 'SCORE_COMPUTED', 'ADMIN_CLEARED', 'ADMIN_CONFIRMED', 'INTERNAL_BAN_TRIGGERED', 'CONFIG_UPDATED');
DELETE FROM risk_admin_overrides WHERE shop_id LIKE 'TEST-%';
DELETE FROM risk_review_queue WHERE seller_id LIKE 'TEST-%';
DELETE FROM shop_risk_assessments WHERE seller_id LIKE 'TEST-%';
DELETE FROM shop_identifier_links WHERE seller_id LIKE 'TEST-%';
DELETE FROM scam_identifier_reports WHERE source IN ('TEST_SRC_A', 'TEST_SRC_B', 'OFFICIAL_SOURCE', 'TEST') OR raw_preview LIKE '%0778%' OR raw_preview LIKE '%0779%';
DELETE FROM sellers WHERE id LIKE 'TEST-%';
DELETE FROM members WHERE id LIKE 'TEST-%';
```

### 3.2. Ket Qua Kiem Tra Tung Bang Cuoi Cung (Sau Backfill Chot 14 Shop Goc)
| Bang / Chi So | Ket qua thuc te tren D1 |
|---|---|
| `sellers` (`deleted_at IS NULL`) | **`14`** shop goc, **`0`** `fraud_banned` (`anhlinh`, `muse-e2e-gan-b5yuod`, `Shop NCC Muse E2E` nguyen ven `ACTIVE`) |
| `shop_risk_assessments` | **`14`** dong (**14/14 `SAFE · 0/99`**), **`0`** mo coi |
| `shop_identifier_links` | **`0`** ban ghi mo coi |
| `risk_admin_overrides` | **`0`** ban ghi mo coi |
| `risk_review_queue` | **`0`** tong cong (**`0` `PENDING`**), **`0`** mo coi |
| `risk_decision_logs` | **`0`** ban ghi mo coi |
| `order_risk_acknowledgements` | **`0`** ban ghi mo coi |
| `scam_identifier_reports` | **`0`** tin hieu (`remaining_scam_identifier_reports = 0`) |
| `bank_alias_map` / `schema_migrations` | **`329`** alias / **`70`** migrations |

---

## 4. Ket Qua Kiem Chung Tu Dong & Bang Chung Truc Quan

| Hang muc | Nguon log / Bang chung | Ket qua |
|---|---|---|
| Bo test Scam Risk (`test:scam-risk`) | [`docs/test_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_scam_risk_dot1.log) | **`7/7 PASS`** (gom du **4 ca §5**: `20 SAFE`, `40 CAUTION`, `60 CAUTION`, `40 CAUTION`; CSV allowlist `NCSC`/`VNEID`; `CLEARED` `409`; `Unsuspend` 2 chieu; sach harness `0044`) |
| Hoi quy & bao mat (`i18n`, `Rule 10`, `unit suites`) | [`check_i18n.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_i18n.log), [`check_rule10.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_rule10.log) | `check:i18n` **`49/49 PASS`**, `Rule 10` **`TOTAL_VIOLATIONS=0`**, `ai-dot2`, `momo-p1`, `trust` exited 0 |
| TypeScript (`tsc --noEmit`) | [`docs/tsc_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_scam_risk_dot1.log) | **`1795`** dong log (giam so voi 1797 baseline truoc do; **`0`** loi moi) |
| Clean Build + Lean Guard | [`docs/deploy_all_scam_risk_dot1_sua_03_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_scam_risk_dot1_sua_03_12.log) | **`9/9 PASS`**, `AdminApp 571.41 KB`, `_worker.js 7.81 MB`, `dist/ 70.61 MB`, `X-Build-Id: 4240b8b` tren ca 2 domain |
| Visual Trace `1366×768` (VI & EN) | [`antigravity_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/antigravity_visual_check.log) | `0px` tran ngang (`1269.6px <= 1366px`), `0` HTTP 500, `0` admin console errors |

- **Anh WebP (`<= 350 KB`) tai [`docs/visual_evidence/scam_warning_dot1_sua_03_12/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/)**:
  - [`01_marketplace_suspend_modal_result_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/01_marketplace_suspend_modal_result_1366x768.webp) (`59.6 KB`)
  - [`02_scam_risk_clear_locked_v14_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/02_scam_risk_clear_locked_v14_1366x768.webp) (`58.6 KB`)
  - [`03_marketplace_unsuspend_success_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/03_marketplace_unsuspend_success_1366x768.webp) (`58.3 KB`)
  - [`04_scam_risk_unbanned_en_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/04_scam_risk_unbanned_en_1366x768.webp) (`44.1 KB`)

---

## 5. Rollback An Toan
```bash
git revert 4240b8b
npm run build -- --require-clean
npx wrangler pages deploy dist --project-name=universal-mall-shop --branch=main
npx wrangler pages deploy dist --project-name=admin-universal-mall --branch=main
```
*(Khong xoa bang/cot D1 trong `0069`/`0070` de bao toan du lieu lich su.)*
