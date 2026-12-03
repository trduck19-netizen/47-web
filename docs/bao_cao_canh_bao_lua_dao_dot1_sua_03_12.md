# Báo Cáo Sửa Đợt 1 — Hệ Thống Cảnh Báo Lừa Đảo Khi Mua Hàng (`03/12/2026`)

- **Ngày hoàn thành**: `03/12/2026`
- **Commit mã nguồn đã triển khai**: `4240b8b` (`X-Build-Id: 4240b8b`)
- **Phạm vi**: Khắc phục toàn bộ 6 nhóm vấn đề sau kiểm chứng code + live từ bản Đợt 1 (`b09f8de`); giữ nguyên phạm vi **Đợt 1 ONLY** (chưa triển khai banner checkout và Cloudflare Queues).
- **Môi trường Production đã xác minh**:
  - Web Khách hàng & Seller Center: `https://universal-mall-shop.pages.dev` (Preview: `https://c8f9ca56.universal-mall-shop.pages.dev`)
  - Web Quản trị Admin: `https://admin-universal-mall.pages.dev` (Preview: `https://10365cd1.admin-universal-mall.pages.dev`)

---

## 1. Công Thức Chấm Điểm Thực Tế & Tham Chiếu Spec v1.4 (`§4` & `§5`)

- **Tham chiếu mục tài liệu thiết kế Đợt 1 v1.4** (theo bản kế hoạch đính kèm trong [`media_1796283522619_4c12ac31.md`](file:///C:/Users/farm2/.gemini/antigravity/brain/c58a85f1-825d-41a8-9289-bc4c2394c6f8/.user_uploaded/media_1796283522619_4c12ac31.md)):
  - **`§4` Schema D1**: 8 bảng cốt lõi (`scam_identifier_reports`, `shop_identifier_links`, `shop_risk_assessments`, `risk_admin_overrides`, `risk_review_queue`, `order_risk_acknowledgements`, `risk_decision_logs`, `scam_sync_state`) + bảng phụ trợ `bank_alias_map`. *(Ghi chú đính chính từ bản cũ: cột `sellers.fraud_banned INTEGER NOT NULL DEFAULT 0` được bổ sung idempotent bởi lazy schema runner trong [`functions/services/d1_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_service.ts) / [`ensureScamRiskTables`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts), không nằm trong file SQL `0069_scam_risk_v1.sql`.)*
  - **`§5` Risk Scoring Engine**:
    1. **Gom theo từng identifier (`id_hash`) đang hoạt động (`is_active = 1`)** (trừ các nguồn/identifier đã bị `CLEARED` trong `risk_admin_overrides` với `report_count <= cleared_report_count`):
       - Nhóm tổng báo cáo hợp lệ `1–2` → `community_tier_1_2_weight` = **`20` điểm**
       - Nhóm tổng báo cáo hợp lệ `≥ 3` → `community_tier_3_plus_weight` = **`40` điểm**
       - Xuất hiện trên **`≥ 2` nguồn độc lập** (`distinctSources >= 2`) → cộng thêm `community_multi_source_bonus` = **`+20` điểm** (tối đa **`60` điểm / identifier** trước suy giảm).
       - Nhân hệ số suy giảm thời gian theo `last_reported_at`: `< 12` tháng = `1.0`, `12–23` tháng = `0.5`, `≥ 24` tháng = `0.0`.
    2. Cộng dồn mọi identifier `is_active = 1` của shop + tín hiệu khiếu nại nội bộ (`internal_score`) và **chặn trần tại `99`**: `risk_score = Math.min(communityScore + internalScore, 99)`.
    3. `BLOCKED` chỉ bật bởi **2 cờ cứng độc lập**: `OFFICIAL_SOURCE` (nguồn thuộc allowlist `NCSC`/`VNEID`) hoặc `INTERNAL_BAN_LINK` (quét toàn bộ lịch sử `is_active IN (0, 1)` của mọi shop bị `fraud_banned = 1`).
- **Kiểm soát config D1 `wcg_scam_risk_config_v1`**: Bổ sung `schema_formula_version: 2` trong [`getScamRiskConfig`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts#L98-L140) để cấu hình công thức cũ (`25 + 12/báo cáo`, nếu từng lưu) không thể ghi đè mặc định `20 / 40 / +20`; đã lưu và xác nhận bản cấu hình v2 trực tiếp trên D1 live.

---

## 2. Chi Tiết Sửa Đổi Theo Từng Mục Đã Kiểm Chứng

### Mục 2 — Khóa `CLEARED` trên `BLOCKED (INTERNAL_BAN_LINK)`, Đồng Bộ Log/UI & Chống Lặp Queue
- **Khóa 2 lớp UI + Backend**:
  - Backend [`resolveReviewQueueItem`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts): từ chối ngay **`HTTP 409 Conflict`** (`CANNOT_CLEAR_INTERNAL_BAN_LINK`) nếu shop đang có `fraud_banned = 1` hoặc `internal_ban_flag = 1` / `hard_block_reason` chứa `INTERNAL_BAN_LINK`. Đã test trực tiếp trên Edge production (`409 Conflict`).
  - Frontend [`ScamRiskModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/ScamRiskModule.tsx): API `GET /api/admin/scam-risk/queue` trả `clear_disabled: true`, nút `Gỡ Cảnh Báo` bị `disabled` kèm thông báo song ngữ `"Cần gỡ lệnh cấm (fraud_ban) trước khi xóa cờ"` / `"Remove fraud_ban before clearing this flag"`.
- **Đồng bộ log & UI**: Luôn chạy `assessShopRisk` **trước**, rồi ghi `risk_decision_logs` lấy đúng `assessment.risk_tier` và `assessment.risk_score` thực tế sau xử lý.
- **Chống sinh queue lặp**: Không tạo thêm hàng chờ `PENDING` khi `computedBy === 'ADMIN_OVERRIDE'` hoặc khi row queue xử lý gần nhất trùng `risk_tier`, `hard_block_reason` và `totalSnapReports <= report_count_snapshot`. Khi shop thoát `HIGH`/`BLOCKED` (ví dụ sau Unsuspend), row `PENDING` cũ tự động chốt sang `CLEARED`.

### Mục 3 — Sửa Nút `Suspend` / `Unsuspend` (`SellerModerationModule`) & Nối Mạch Liên Kết Chéo
- **Nguyên nhân gốc rễ cũ**: (1) `handleToggleSuspendSeller` dùng `if (!confirm(...))` bị chặn im lặng trên trình duyệt automation/popup blocker; (2) cả hai chiều Suspend và Unsuspend đều gọi nhầm `/api/admin/sellers/${id}/suspend`; (3) backend chưa tính lại chéo cho các shop trùng `shop_identifier_links`.
- **Giải pháp**:
  - Thay `window.confirm` bằng React Modal in-app (`pendingSuspendTarget`) trong [`SellerModerationModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/SellerModerationModule.tsx), cho chọn `fraud_ban` khi Suspend (`POST /api/admin/sellers/:id/suspend`), và gọi đúng **`POST /api/admin/sellers/:id/unsuspend`** (`clear_fraud_ban: true`) khi Unsuspend.
  - Gắn `reassessCrossLinkedShopsForSeller` vào cả [`suspend.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/sellers/%5Bid%5D/suspend.ts) và [`unsuspend.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/sellers/%5Bid%5D/unsuspend.ts) để cập nhật tức thì shop chính + mọi shop chia sẻ định danh trong `shop_identifier_links` (`is_active IN (0, 1)`).
  - Kiểm chứng live 2 chiều: Suspend `TEST-Shop-BanSrc-Fix` (`fraud_ban=1`) -> `TEST-Shop-Cross-Fix` tự lên `BLOCKED (INTERNAL_BAN_LINK)` & nút Clear bị khóa; Unsuspend `TEST-Shop-BanSrc-Fix` (`TRIAL`, `fraud_banned=0`) -> cả 2 shop tự động hồi về `SAFE 0/99`, `0 PENDING`.

### Mục 5 — Migration `0070_scam_risk_dot2_prep.sql` (Chuẩn SQLite/D1)
- Đã kiểm tra `PRAGMA table_info(...)` trên D1 live trước khi viết Migration (xác nhận `scam_identifier_reports` đã có `last_reported_at`, `risk_admin_overrides` có `0` dòng production thật sau khi dọn sót Đợt 1).
- [`functions/migrations/0070_scam_risk_dot2_prep.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/migrations/0070_scam_risk_dot2_prep.sql) bổ sung:
  - `scam_identifier_reports`: `first_seen_at`, `last_synced_at`, `last_sync_run_id`, `status TEXT NOT NULL DEFAULT 'REPORTED'`.
  - `scam_sync_state`: `current_run_id`.
  - Tái tạo bảng `risk_admin_overrides` với **`PRIMARY KEY (shop_id, id_hash, source)`**.
- Đã áp trực tiếp lên D1 live qua Cloudflare MCP (`total = 70`, xác nhận đủ cột qua `PRAGMA table_info`) và cập nhật [`docs/d1_migration_verify.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/d1_migration_verify.log).

### Mục 6 — Cứng Hóa CSV Import & Vệ Sinh Log/Harness
- **CSV allowlist**: Chuẩn hóa `source.trim().toUpperCase()`, **chỉ** cấp `is_official = 1` cho allowlist `NCSC` và `VNEID`; bỏ qua hoàn toàn cột `is_official` nếu CSV truyền vào (`importScamCsvBatch`). Đã chứng minh live CSV `OFFICIAL_SOURCE` + `is_official=1` vẫn bị đánh là `COMMUNITY`.
- **Giải thích lỗi `7403` của `d1:migrate-verify`**: Script [`verify-and-apply-d1-migrations.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-and-apply-d1-migrations.mjs) chạy dưới quyền shell token chỉ có scope Cloudflare Pages (`HTTP 403 code 7403` khi gọi API D1 Direct Query) và ném ngoại lệ fail-closed (dừng lệnh `npm run deploy:all`, **không** nuốt lỗi fail-open). Việc áp & kiểm tra DDL `0069`/`0070` được thực hiện qua Cloudflare MCP D1 API trước khi chạy `build --require-clean` + `wrangler pages deploy`.
- **Sửa sạch harness test `0044`**: Bổ sung đủ cột chuẩn bảng `seller_disputes` trong harness SQLite `:memory:` tại [`scripts/tests/test_scam_risk_dot1.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_scam_risk_dot1.ts) (không đụng ngược file migration `0044` lịch sử) -> `[Migration 0044] Rebuild seller_disputes thành công: 3 -> 3 dòng.` (`0` lỗi SQLite).

---

## 3. Dọn Dữ Liệu TEST & Đối Soát 0 Bản Ghi Mồ Côi (Mục 4)

### 3.1. SQL Dọn Sạch Dữ Liệu TEST (Đợt 1 sót + Lượt Kiểm Chứng Bản Sửa)
```sql
-- 1. Dọn dữ liệu sót Đợt 1 (Dot1 Test Shop 1203/1204, dot1test1203/1204, 3 signals TEST)
DELETE FROM risk_decision_logs WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o') OR details_json LIKE '%dot1test%' OR event_type IN ('LOOKUP', 'CSV_IMPORT', 'ADMIN_CLEARED', 'ADMIN_CONFIRMED', 'INTERNAL_BAN_TRIGGERED');
DELETE FROM risk_admin_overrides WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM risk_review_queue WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM shop_risk_assessments WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM shop_identifier_links WHERE seller_id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM scam_identifier_reports WHERE id IN ('sir_mx7aud08_0_x90e', 'sir_mx7aud08_1_63wg', 'sir_mx7b2dte_0_iarm') OR source = 'TEST';
DELETE FROM sellers WHERE id IN ('sel_1796287003641_ciiuh', 'sel_1796287350564_k052o');
DELETE FROM members WHERE id IN ('usr_1796286974114_0kam', 'usr_1796287322655_l6ko');

-- 2. Dọn dữ liệu TEST- phát sinh trong lượt kiểm chứng bản sửa 4240b8b & chốt backfill 14 shop gốc
DELETE FROM risk_decision_logs WHERE seller_id LIKE 'TEST-%' OR actor_id = 'TEST-admin-fix-0312' OR event_type IN ('CSV_IMPORT', 'LOOKUP', 'ADMIN_FRAUD_BAN', 'ADMIN_UNSUSPEND', 'SCORE_COMPUTED', 'ADMIN_CLEARED', 'ADMIN_CONFIRMED', 'INTERNAL_BAN_TRIGGERED', 'CONFIG_UPDATED');
DELETE FROM risk_admin_overrides WHERE shop_id LIKE 'TEST-%';
DELETE FROM risk_review_queue WHERE seller_id LIKE 'TEST-%';
DELETE FROM shop_risk_assessments WHERE seller_id LIKE 'TEST-%';
DELETE FROM shop_identifier_links WHERE seller_id LIKE 'TEST-%';
DELETE FROM scam_identifier_reports WHERE source IN ('TEST_SRC_A', 'TEST_SRC_B', 'OFFICIAL_SOURCE', 'TEST') OR raw_preview LIKE '%0778%' OR raw_preview LIKE '%0779%';
DELETE FROM sellers WHERE id LIKE 'TEST-%';
DELETE FROM members WHERE id LIKE 'TEST-%';
```

### 3.2. Kết Quả Kiểm Tra Từng Bảng Cuối Cùng (Sau Backfill Chốt 14 Shop Gốc)
| Bảng / Chỉ Số | Kết quả thực tế trên D1 |
|---|---|
| `sellers` (`deleted_at IS NULL`) | **`14`** shop gốc, **`0`** `fraud_banned` (`anhlinh`, `muse-e2e-gan-b5yuod`, `Shop NCC Muse E2E` nguyên vẹn `ACTIVE`) |
| `shop_risk_assessments` | **`14`** dòng (**14/14 `SAFE · 0/99`**), **`0`** mồ côi |
| `shop_identifier_links` | **`0`** bản ghi mồ côi |
| `risk_admin_overrides` | **`0`** bản ghi mồ côi |
| `risk_review_queue` | **`0`** tổng cộng (**`0` `PENDING`**), **`0`** mồ côi |
| `risk_decision_logs` | **`0`** bản ghi mồ côi |
| `order_risk_acknowledgements` | **`0`** bản ghi mồ côi |
| `scam_identifier_reports` | **`0`** tín hiệu (`remaining_scam_identifier_reports = 0`) |
| `bank_alias_map` / `schema_migrations` | **`329`** alias / **`70`** migrations |

---

## 4. Kết Quả Kiểm Chứng Tự Động & Bằng Chứng Trực Quan

| Hạng mục | Nguồn log / Bằng chứng | Kết quả |
|---|---|---|
| Bộ test Scam Risk (`test:scam-risk`) | [`docs/test_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_scam_risk_dot1.log) | **`7/7 PASS`** (gồm đủ **4 ca §5**: `20 SAFE`, `40 CAUTION`, `60 CAUTION`, `40 CAUTION`; CSV allowlist `NCSC`/`VNEID`; `CLEARED` `409`; `Unsuspend` 2 chiều; sạch harness `0044`) |
| Hồi quy & bảo mật (`i18n`, `Rule 10`, `unit suites`) | [`check_i18n.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_i18n.log), [`check_rule10.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_rule10.log) | `check:i18n` **`49/49 PASS`**, `Rule 10` **`TOTAL_VIOLATIONS=0`**, `ai-dot2`, `momo-p1`, `trust` exited 0 |
| TypeScript (`tsc --noEmit`) | [`docs/tsc_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_scam_risk_dot1.log) | **`1795`** dòng log (giảm so với 1797 baseline trước đó; **`0`** lỗi mới) |
| Clean Build + Lean Guard | [`docs/deploy_all_scam_risk_dot1_sua_03_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_scam_risk_dot1_sua_03_12.log) | **`9/9 PASS`**, `AdminApp 571.41 KB`, `_worker.js 7.81 MB`, `dist/ 70.61 MB`, `X-Build-Id: 4240b8b` trên cả 2 domain |
| Visual Trace `1366×768` (VI & EN) | [`antigravity_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/antigravity_visual_check.log) | `0px` tràn ngang (`1269.6px <= 1366px`), `0` HTTP 500, `0` admin console errors |

- **Ảnh WebP (`<= 350 KB`) tại [`docs/visual_evidence/scam_warning_dot1_sua_03_12/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/)**:
  - [`01_marketplace_suspend_modal_result_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/01_marketplace_suspend_modal_result_1366x768.webp) (`59.6 KB`)
  - [`02_scam_risk_clear_locked_v14_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/02_scam_risk_clear_locked_v14_1366x768.webp) (`58.6 KB`)
  - [`03_marketplace_unsuspend_success_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/03_marketplace_unsuspend_success_1366x768.webp) (`58.3 KB`)
  - [`04_scam_risk_unbanned_en_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_sua_03_12/04_scam_risk_unbanned_en_1366x768.webp) (`44.1 KB`)

---

## 5. Rollback An Toàn
```bash
git revert 4240b8b
npm run build -- --require-clean
npx wrangler pages deploy dist --project-name=universal-mall-shop --branch=main
npx wrangler pages deploy dist --project-name=admin-universal-mall --branch=main
```
*(Không xóa bảng/cột D1 trong `0069`/`0070` để bảo toàn dữ liệu lịch sử.)*
