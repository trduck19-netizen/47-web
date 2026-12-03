# Báo Cáo Phát Hành Đợt 1 — Hệ Thống Cảnh Báo Lừa Đảo Khi Mua Hàng (`03/12/2026`)

- **Ngày hoàn thành**: `03/12/2026`
- **Commit mã nguồn đã triển khai**: `b09f8de` (`X-Build-Id: b09f8de`)
- **Phạm vi thực hiện**: **Đợt 1 ONLY** — Nền tảng CSDL D1 (`0069_scam_risk_v1`), Engine chuẩn hóa + băm `PEPPER_SALT` + chấm điểm rủi ro, 6 API Admin + hooks đồng bộ thanh toán Seller, và Admin UI song ngữ **Cảnh Báo Lừa Đảo**. *(Chưa triển khai banner mua hàng Đợt 2–3 hay Cloudflare Queues/Cron tự động.)*
- **Môi trường Production đã xác minh**:
  - Web Khách hàng & Seller Center: `https://universal-mall-shop.pages.dev` (Preview: `https://970b1d2f.universal-mall-shop.pages.dev`)
  - Web Quản trị Admin: `https://admin-universal-mall.pages.dev` (Preview: `https://152d7500.admin-universal-mall.pages.dev`)
- **Log triển khai & Migration**:
  - [`docs/deploy_all_scam_risk_dot1_03_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_scam_risk_dot1_03_12.log)
  - [`docs/d1_migration_verify.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/d1_migration_verify.log) (`69/69` migrations verified)

---

## 1. Hạng Mục Đã Triển Khai

### 1.1. Migration `0069_scam_risk_v1` & Danh Mục Ngân Hàng NAPAS/VietQR Chính Thức
- **CSDL D1 (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`)**: Áp dụng sạch Migration `0069` (`schema_migrations = 69`), gồm 8 bảng chuyên biệt (`scam_identifier_reports`, `shop_identifier_links`, `shop_risk_assessments`, `risk_admin_overrides`, `risk_decision_logs`, `risk_review_queue`, `scam_sync_state`, `bank_alias_map`) cùng cột `sellers.fraud_banned INTEGER NOT NULL DEFAULT 0`.
- **Dữ liệu `bank_alias_map`**: Tải từ nguồn VietQR official (`76` ngân hàng NAPAS -> `329` alias chuẩn hóa trong [`functions/data/vietqr_banks_official.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/data/vietqr_banks_official.ts)), xác nhận live `bank_aliases_count = 329`.
- **Không lưu dữ liệu thô**: Tuyệt đối không lưu STK/SĐT thô hay `evidence_url` cộng đồng trong các bảng rủi ro; chỉ lưu bản che (`970422:••••0904`) và mã băm SHA-256.

### 1.2. Chuẩn Hóa, Băm `PEPPER_SALT` & Engine Chấm Điểm Rủi Ro ([`functions/services/scam_risk_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/scam_risk_service.ts))
- **`PEPPER_SALT` Secret**: Đã cài qua `wrangler pages secret put PEPPER_SALT` trên cả `universal-mall-shop` và `admin-universal-mall`; xác minh live `pepper_salt_configured: true`, Fail-Closed khi thiếu hoặc `< 16` ký tự, không bao giờ xuất ra API/logs.
- **Chuẩn hóa định danh**:
  - `BANK_ACCOUNT`: Ghép `BANK_BIN:ACCOUNT_NUMBER` (`970436:999000111`); tự động bỏ qua bản ghi CSV thiếu/sai ngân hàng (`skipped_missing_bank`) mà không sập tiến trình.
  - `PHONE`: Loại bỏ tiền tố `+84`/`84`/`0` về chuỗi số chuẩn.
  - `FACEBOOK` / `TIKTOK`: Bóc ID số hoặc handle và loại bỏ tracking query (`mibextid`, `fbclid`, `is_from_webapp`...).
  - `DOMAIN` / `EMAIL`: Lowercase chuẩn xác.
- **Quy tắc chấm điểm & Khớp lịch sử (`§2.2` & `§5`)**:
  - Tổng điểm cộng đồng + nội bộ luôn bị **chặn trần tại 99** (`Math.min(sum, 99)`).
  - Trạng thái `BLOCKED` **chỉ** kích hoạt bởi 2 cờ cứng độc lập (`OFFICIAL_SOURCE` hoặc `INTERNAL_BAN_LINK`), lưu rõ lý do trong `hard_block_reason`.
  - Báo cáo cộng đồng chỉ tính trên liên kết đang hoạt động (`is_active = 1`), tôn trọng mốc thời gian phân rã (**12 tháng giảm 50%**, **24 tháng về 0%**) và ghi đè `risk_admin_overrides` (`CLEARED` bỏ qua khi `report_count <= cleared_report_count`).
  - **Cờ `INTERNAL_BAN_LINK`**: Bắt buộc quét **toàn bộ lịch sử liên kết (`is_active IN (0, 1)`)** của mọi gian hàng `fraud_banned = 1` để chặn đối tượng lừa đảo đổi STK hòng né kiểm tra khi mở shop mới.
- **Chuẩn bị Cron Đợt 2**: Tích hợp sẵn helper `checkCronSyncEarlyExit`, `markCronSyncRunning`, `markCronSyncIdle` theo con trỏ `scam_sync_state` (`status = 'IDLE'`, `last_cursor = NULL`, thoát sớm nếu đã hoàn thành cùng ngày UTC).

### 1.3. API Quản Trị, Hooks Người Bán & Phân Quyền `SCAM_RISK_MANAGE`
- **6 API Admin** (đăng ký trong [`functions/_worker.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts), yêu cầu `verifyAdminAuth(..., 'SCAM_RISK_MANAGE')`):
  - `GET`/`PUT /api/admin/scam-risk/config` ([`config.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/config.ts))
  - `POST /api/admin/scam-risk/import-csv` ([`import-csv.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/import-csv.ts) — tối đa 5.000 dòng, batch 500 `db.batch`)
  - `POST /api/admin/scam-risk/lookup` ([`lookup.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/lookup.ts))
  - `GET`/`POST /api/admin/scam-risk/queue` ([`queue.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/queue.ts))
  - `POST /api/admin/scam-risk/backfill` ([`backfill.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/backfill.ts) — con trỏ lô 50–100 shop)
  - `GET /api/admin/scam-risk/logs` ([`logs.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/scam-risk/logs.ts))
- **Hooks Người Bán & Khóa Gian Lận**: Gắn vào `POST`/`PUT` [`functions/api/seller/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/index.ts), `PUT` [`functions/api/seller/sepay/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/sepay/index.ts), và [`functions/api/admin/sellers/[id]/suspend.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/sellers/[id]/suspend.ts) (`fraud_ban: true`). Khi `BLOCKED`, tự động giữ shop tại `PENDING` và đưa vào `risk_review_queue`.
- **Phân quyền & UI Admin (Rule 8, 9, 12)**: Bổ sung `SCAM_RISK_MANAGE` vào [`mission_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/mission_service.ts) và [`ApiKeysModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/ApiKeysModule.tsx); dựng [`ScamRiskModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/ScamRiskModule.tsx) (Lazy Load, `table-fixed w-full`, 100% song ngữ VI/EN tại `vi.json` & `en.json`), tích hợp vào [`AdminSidebar.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/components/AdminSidebar.tsx), [`AdminTopbar.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/components/AdminTopbar.tsx), [`AdminApp.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/AdminApp.tsx).

---

## 2. Kết Quả Kiểm Chứng Tự Động & Production (`b09f8de`)

| Hạng mục kiểm tra | Nguồn log / Lệnh | Kết quả thực tế |
|---|---|---|
| Bộ test Đợt 1 (`node:sqlite` + SQL 0069 thật) | `npm run test:scam-risk` ([`docs/test_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_scam_risk_dot1.log)) | **`11/11 PASS`** (fail-closed `PEPPER_SALT`, BIN, FB/phone/CSV, trần 99, 2 cờ cứng, `INTERNAL_BAN_LINK` quét `is_active IN (0,1)`, `CLEARED` snapshot, decay 12m/24m, backfill cursor, `IDLE` guard) |
| Bộ test hồi quy đơn vị | `test:trust`, `test:vouchers-p1`, `test:vouchers-p2`, `test:momo-p1`, `test:ai-dot2` | **Tất cả exited 0** (`docs/test_*.log`) |
| Kiểm tra đa ngôn ngữ cứng (i18n Guard) | `npm run check:i18n` ([`docs/check_i18n.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_i18n.log)) | **`49/49` file PASS (`0` chuỗi cứng)** |
| Kiểm tra bí mật Rule 10 | `npm run check:rule10` ([`docs/check_rule10.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_rule10.log)) | **`TOTAL_VIOLATIONS=0`** |
| TypeScript (`npx tsc --noEmit`) | [`docs/tsc_scam_risk_dot1.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_scam_risk_dot1.log) | **`0` lỗi mới** trên toàn bộ các file Scam Risk Đợt 1 (`ProductCheckoutModal.tsx` còn 2 dòng `vietqr` có sẵn từ trước) |
| Clean Build & Lean Guard | `npm run build -- --require-clean` & `check:lean` ([`docs/check_lean.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/check_lean.log)) | **`9/9 PASS`**, `AdminApp 571.41 KB`, `_worker.js 7.80 MB`, `dist/ 70.59 MB` |
| `X-Build-Id` Live Edge | `HEAD /api/sync-lite` cả 2 domain | **`X-Build-Id: b09f8de`** trên cả `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev` |
| Backfill Production Toàn Sàn | `POST /api/admin/scam-risk/backfill` (`run_all: true`) | **`14/14` shop thật được chấm điểm (`SAFE: 14`, `0` shop thật bị thay đổi)** |
| Live Browser E2E (`1366×768`) + Lookup API | [`antigravity_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/antigravity_visual_check.log) | Đủ 4 tầng (`SAFE`, `CAUTION 37`, `HIGH 73`, `BLOCKED` qua `INTERNAL_BAN_LINK`), nút `Gỡ Cảnh Báo`, CSV import (`4` dòng: `3` mới / `1` thiếu bank), Lookup API `970422:••••0904` trả đủ link `is_active=1` (`TEST-Shop-Blocked`) + `is_active=0` (`TEST-Shop-BanSrc`), `0` HTTP 500, `0px` tràn ngang (`1269.6px <= 1366px`, bảng `930.4px <= 932px`) ở cả VI và EN |
| Dọn sạch dữ liệu thử (`Rule 7`) | Cloudflare MCP D1 + `/api/sync-lite?nocache=1` | **`test_sellers=0`, `test_members=0`, `test_links=0`, `test_assessments=0`, `test_queue=0`, `reports_remaining=0`, `active_real_sellers=14`, `real_assessments=14`, `bank_aliases=329`** *(3 slug `test-shop-20261201-01/01/02` trong `sync-lite` là dữ liệu cũ có sẵn trước 03/12)* |

---

## 3. Bằng Chứng Trực Quan (`docs/visual_evidence/scam_warning_dot1_03_12/`)
- [`01_scam_risk_overview_vi_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/01_scam_risk_overview_vi_1366x768.webp) — Giao diện Tổng quan & Hàng chờ `risk_review_queue` tiếng Việt (`19/19`, đủ 4 tầng rủi ro)
- [`02_scam_risk_cleared_override_vi_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/02_scam_risk_cleared_override_vi_1366x768.webp) — Sau khi Admin bấm `Gỡ Cảnh Báo (CLEARED)` cho `TEST-Shop-High`
- [`03_scam_risk_lookup_internal_ban_link_vi_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/03_scam_risk_lookup_internal_ban_link_vi_1366x768.webp) — Màn hình Tra cứu định danh băm
- [`03b_scam_risk_lookup_results_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/03b_scam_risk_lookup_results_1366x768.webp) — Toast kết quả Import CSV (`+3 mới, 0 cập nhật, 1 bỏ qua thiếu bank`) & tab Cấu hình Ngưỡng & Trọng Số (`1366×768`)
- [`04_scam_risk_overview_en_1366x768.webp`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/scam_warning_dot1_03_12/04_scam_risk_overview_en_1366x768.webp) — Giao diện tiếng Anh `/en/admin#/scam-risk` (`0px` tràn ngang)

---

## 4. Hướng Dẫn Khôi Phục An Toàn (Rollback)
- Khôi phục mã nguồn an toàn (không dùng `git reset --hard`):
  ```bash
  git revert b09f8de
  npm run build -- --require-clean
  npx wrangler pages deploy dist --project-name=universal-mall-shop --branch=main
  npx wrangler pages deploy dist --project-name=admin-universal-mall --branch=main
  ```
- Tắt nhanh chấm điểm realtime nếu cần: Vào Admin -> **Cảnh Báo Lừa Đảo** -> **Ngưỡng & Trọng Số** -> bỏ chọn *"Kích hoạt chấm điểm rủi ro lừa đảo"* và lưu (`enabled = false`).
