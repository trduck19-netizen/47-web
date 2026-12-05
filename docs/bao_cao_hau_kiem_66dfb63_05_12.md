# Báo Cáo Phát Hành — Hậu Kiểm `66dfb63` (P1/P1/P2) & 9 Hạng Mục Kiểm Chứng Koda (`§1–§9`)

**Ngày phát hành:** `05/12/2026`  
**Bản build đang chạy live (2 miền):** `X-Build-Id: ef82583` (gồm 2 commit code/test `bf13762` → `ef82583` trên nền `5d32106`; giữ nguyên `0` chỉnh sửa tại `apps/scamer/**`)  
**Môi trường Live Production đã xác minh sau deploy:**
- Web Khách: https://universal-mall-shop.pages.dev/ (`X-Build-Id: ef82583`, deployment `f8322e71`)
- Web Quản trị: https://admin-universal-mall.pages.dev/admin (`X-Build-Id: ef82583`, deployment `8706ae9c`)
- D1 Production: `47webdanganh` (`schema_migrations total = 74`, `has_0073 = true`, `has_0074 = true`, `expire_recompute_jobs = true`)
- Bảo vệ khóa Production: `key_system_master` (`wcg_adm_34b3••••••••••••••••••••e6eb`) **100% nguyên vẹn, không xoay/không thu hồi**.

---

## 1. Tóm Tắt Nguyên Nhân Gốc Rễ & Thay Đổi Kỹ Thuật

### 1.1. P1 — Scam Risk `EXPIRE` Nguyên Tử + Audit Log Bắt Buộc + Recompute Tiếp Tục Được (Doc 1 P1 + Koda §2)
- **Nguyên nhân gốc rễ:** `expireScamIdentifierReport()` (`functions/services/scam_risk_service.ts`) trước đây chạy `UPDATE` không kiểm `meta.changes`, đọc `shop_identifier_links` với `.catch(() => ({ results: [] }))`, chạy vòng lặp `assessShopRisk` rồi mới gọi `recordRiskDecisionLog()` (hàm này nuốt lỗi ghi log). Nếu 2 request song song hoặc lỗi giữa chừng, trạng thái có thể đổi sang `EXPIRED` nhưng thiếu `IDENTIFIER_EXPIRED_MANUAL`, ghi trùng log, hoặc bỏ sót shop chưa tính lại điểm.
- **Giải pháp áp dụng:**
  - Tạo Migration **`0074_scam_risk_expire_recompute_jobs`** ([`functions/migrations/0074_scam_risk_expire_recompute_jobs.sql`](../functions/migrations/0074_scam_risk_expire_recompute_jobs.sql), nối đồng bộ vào [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/services/scam_risk_service.ts`](../functions/services/scam_risk_service.ts) và [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs)): thêm cột `expire_audit_id`, `expired_at`, `expired_by`, `expire_reason` trên `scam_identifier_reports` và bảng công việc bền vững `scam_expire_recompute_jobs`.
  - Thực thi `UPDATE` có điều kiện (`WHERE id = ? AND UPPER(COALESCE(status,'REPORTED')) != 'EXPIRED'`) + `INSERT INTO risk_decision_logs ... SELECT ... WHERE id = ? AND status = 'EXPIRED' AND expire_audit_id = ?` + `INSERT INTO scam_expire_recompute_jobs ... SELECT ... WHERE id = ? AND status = 'EXPIRED' AND expire_audit_id = ?` trong **1 `db.batch()` nguyên tử**. Request thua cạnh tranh có `changes = 0` trả `409 ALREADY_EXPIRED` với `0` log trùng; lỗi ghi audit tự rollback sạch `status = 'REPORTED'`.
  - Bỏ nuốt lỗi khi đọc `shop_identifier_links`; lưu trạng thái recompute bền vững (`PENDING | RUNNING | COMPLETED | PARTIAL_FAILED | FAILED`, bước `LINK_LOOKUP | REASSESS | DONE`, danh sách shop xong/chờ/lỗi); mở rộng `GET /api/admin/scam-risk/expire-identifier`, `POST` `action: 'resume_recompute'`, consumer `RESUME_EXPIRE_RECOMPUTE` trong `processScamRiskQueueBatch()`, route `GET` trong [`functions/_worker.ts`](../functions/_worker.ts) và banner/nút chạy lại trên [`src/admin/modules/ScamRiskModule.tsx`](../src/admin/modules/ScamRiskModule.tsx). Khi chạy lại, **chỉ tính lại các shop chưa hoàn tất** và **không bao giờ ghi trùng `IDENTIFIER_EXPIRED_MANUAL`**.

### 1.2. P1 — Chuẩn Hóa Trạng Thái Đơn Hàng & Bảo Toàn Hợp Đồng API Cũ (Doc 1 P1)
- **Nguyên nhân gốc rễ:** `normalizeSellerOrder()` trong `functions/api/admin/orders/index.ts` rơi nhánh cuối về `'COMPLETED'` (mất `DELIVERED`, biến `FAILED`/lạ thành `COMPLETED`, không xử lý đơn seller `PAID` chờ giao tay `pending_manual_code = 1`); đồng thời làm mất các trường công khai cũ (`paymentStatus`, `shippingStatus`, `shippingCarrier`, `totalAmount`, giá trị `paymentMethod` cụ thể) và gộp mọi bộ lọc `!= VIETQR` vào 1 nhánh.
- **Giải pháp áp dụng:**
  - Tạo module chuẩn hóa duy nhất [`functions/services/order_status_service.ts`](../functions/services/order_status_service.ts) dùng chung xuyên suốt [`functions/services/kpi_service.ts`](../functions/services/kpi_service.ts), [`functions/api/admin/dashboard/stats.ts`](../functions/api/admin/dashboard/stats.ts), [`functions/api/sync.ts`](../functions/api/sync.ts), [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts) và [`functions/api/admin/orders/[id].ts`](../functions/api/admin/orders/%5Bid%5D.ts).
  - Tách bạch `status`, `paymentStatus`, `shippingStatus`, `rawStatus`; bảo toàn `DELIVERED`; giữ riêng `FAILED`; mọi trạng thái lạ map về **`UNKNOWN`** (không bao giờ nâng thành `COMPLETED` hay cộng doanh thu KPI); đơn seller `PAID` có `pending_manual_code = 1` hoặc `fulfillment_mode = 'MANUAL'` chưa có mã map về **`PROCESSING`** (`paymentStatus = 'PAID'`, không cộng doanh thu hoàn tất).
  - Bảo toàn đầy đủ trường công khai cũ (`totalAmount`, `subtotalAmount`, `discountAmount`, `paymentStatus`, `shippingStatus`, `shippingCarrier`, `productType`, `paymentMethod` cụ thể như `momo_direct`, `qr_sepay`, `vietqr`, `core`, `wallet`), giữ lọc chính xác `?paymentMethod=<specific>` cho người gọi cũ và bổ sung `?paymentGroup=VIETQR|WALLET` tường minh cho UI.

### 1.3. P2 — Phân Trang Tại D1 SQL, Đồng Nhất Phạm Vi KPI & Chống Race Trên `OrdersModule.tsx` (Doc 1 P2 + Koda §8)
- **Nguyên nhân gốc rễ:** `GET /api/admin/orders` trước đây chạy `SELECT *` nạp toàn bộ bảng vào Worker rồi `.slice()`, `OrdersModule.tsx` tính KPI trên mảng trang hiện tại dù nhãn ghi tổng, và không hủy phản hồi cũ khi đổi bộ lọc/trang/chế độ nhanh.
- **Giải pháp áp dụng:**
  - Viết lại [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts) bằng D1 SQL CTE (`unified_orders` → `filtered_orders`): projection tối giản (loại bỏ `delivered_codes` khỏi danh sách, chỉ trả `hasDeliveredCodes`), dedup giữa `orders` và `seller_orders` ngay trong SQL (`NOT EXISTS`), sắp xếp xác định `ORDER BY REPLACE(created_at, ' ', 'T') DESC, id DESC`, tách riêng câu tổng hợp `COUNT/SUM` KPI (`summary.scope = 'ALL_MATCHING_FILTER'`) và câu cắt trang `LIMIT ? OFFSET ?` (Worker chỉ nhận tối đa `<= limit` dòng).
  - Nâng cấp [`functions/api/admin/orders/[id].ts`](../functions/api/admin/orders/%5Bid%5D.ts) hỗ trợ tải chi tiết & mã giao on-demand cho cả `orders` lẫn `seller_orders`.
  - Tạo [`src/admin/modules/ordersFetchGuard.ts`](../src/admin/modules/ordersFetchGuard.ts) (`OrdersRequestGuard` dùng `AbortController` + monotonic version + mode check) và gắn vào [`src/admin/modules/OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx) + [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts); KPI ở chế độ phân trang máy chủ đọc từ `serverSummary` (giữ nguyên khi đổi trang) kèm phụ đề phạm vi rõ ràng; bổ sung lọc/badge cho `DELIVERED`, `FAILED`, `UNKNOWN`, `Chờ giao tay`.

### 1.4. Đối Chiếu Đủ 9 Hạng Mục Koda (`§1–§9`)
| Mục | Quyết định & Hiện trạng đã triển khai trên `ef82583` |
| --- | --- |
| **§1(a)** Kho Code nhãn snapshot | Đã thêm nhãn **`Bản chụp (Snapshot · /api/sync)`** (VI) / **`Snapshot (/api/sync)`** (EN) ngay ở **trạng thái thường** tại [`src/admin/modules/CodeInventoryModule.tsx`](../src/admin/modules/CodeInventoryModule.tsx) (xác minh live qua ảnh VI/EN). |
| **§1(b)** Catalog `stats.ts` | **Quyết định giữ nguồn `system_settings`** (`wcg_admin_games_v5` chứa `593` game & `wcg_admin_free_codes_v5` chứa `3.150` mã miễn phí đang phục vụ storefront thật, trong khi bảng SQL `games` chỉ chứa `7` dòng crawler cũ); đã ghi rõ chú thích kiến trúc tại [`functions/api/admin/dashboard/stats.ts`](../functions/api/admin/dashboard/stats.ts). |
| **§1(c)** Nguồn tồn kho shop & `stock_quantity = 0` | Storefront đọc tồn kho khả dụng của sản phẩm gian hàng `AUTO_VAULT` từ bảng **`seller_codes`** (`status = 'IN_STOCK'`) qua cột tổng hợp **`in_stock_count`** (fallback `stock_quantity` chỉ cho hàng vật lý/giao tay). Cột thô `seller_products.stock_quantity = 0` trên gói `AUTO_VAULT` được **giữ nguyên có chủ ý** (đã bảo vệ bởi test `P2.1a`) vì nguồn sự thật tồn mã là `seller_codes`. |
| **§2** Kiểm live nút `EXPIRE` & test `403` | Đã bổ sung test tự động `HTTP 403` (`T5` trong [`test_hau_kiem_66dfb63.ts`](../scripts/tests/test_hau_kiem_66dfb63.ts)) **và** kiểm chứng bấm trực tiếp nút **`Đánh dấu hết hạn`** trên Admin live `ef82583` với tín hiệu Rule 7 `TEST_EXPIRE_LIVE_0512` (xem §2.3 & ảnh live). |
| **§3** `POST /api/sync` & sửa nhãn `ADMIN_FULL` | Đã bổ sung bước gọi thực tế `POST /api/sync` bằng khóa D1 `ADMIN_FULL` mới tạo (`HTTP 200`) và đổi nhãn `"key_system_master"` sai thành `"ADMIN_FULL"` trong [`scripts/tests/test_hau_kiem_a3f59aa.ts`](../scripts/tests/test_hau_kiem_a3f59aa.ts) (`P2.4`). |
| **§4** Gỡ `DELETE seller_product_media` + bằng chứng orphan | Đã gỡ nhánh `DELETE FROM seller_product_media` chết khỏi [`functions/migrations/migration_0073_spec.mjs`](../functions/migrations/migration_0073_spec.mjs) (giữ file `.sql` lịch sử đóng băng), cập nhật `test_pr2_d1_ci_gate.ts` & `test_post_2460494_sepay_cart.ts`, và commit log đọc trực tiếp D1 [`docs/d1_orphan_and_order_audit.log`](d1_orphan_and_order_audit.log) chứng minh **`seller_media_assets`: `total = 0`, `orphans = 0`**. |
| **§5** Bằng chứng D1 cho `8 đơn / 330₫` | Đã commit lệnh + raw JSON output từ bảng `security_logs` trên D1 `47webdanganh` tại [`docs/d1_orphan_and_order_audit.log`](d1_orphan_and_order_audit.log): toàn bộ đơn lịch sử đều là đơn kiểm thử E2E (3 đơn `ORDER_QR_CREATED` `[TEST] Sản phẩm thử nghiệm thanh toán SePay Universal Mall` ngày `2026-11-18`; 4 đơn `SELLER_ORDER_PURCHASE` `Muse E2E Test Pack` `110` Core ngày `2026-11-24`, gồm 1 đơn sáng `CGM-779120-C09` lúc `08:42:59` và 3 đơn chiều `CGM-003214-ACH` `13:30:03`, `CGM-229217-D4S` `14:23:49`, `CGM-373958-YFI` `14:26:14` sau sự kiện `RELEASE_HELD_ORDERS_MANUAL` `processed: 1` lúc `14:27:19` — lý giải `3 × 110 = 330` trong cửa sổ hiển thị trước khi dọn; 1 đơn `[TEST] Sua Not Manh1 Vat Ly` `10` Core ngày `2026-11-26`; các đơn parent E2E đến `2026-12-02`). **Đính chính trung thực (Koda §1.2):** log lệnh `DELETE` thô trực tiếp của Đợt 537 trước đây không được lưu trữ thành tệp riêng trong repo nên không thể khôi phục hồi tố; bằng chứng còn lưu tại D1 là nhật ký `security_logs` nêu trên cùng trạng thái hiện tại `orders = 0`, `seller_orders = 0`, `seller_parent_orders = 0` (`0` đơn khách thật bị ẩn). |
| **§6** Seed `0029` | **Quyết định giữ lại** khối seed `0029_seed_multi_industry_categories_v1` tại [`functions/services/d1_service.ts`](../functions/services/d1_service.ts#L2190-L2300) và bổ sung chú thích lý do rõ trong code: khối này đã sạch hoàn toàn `TPBank`/`10004681879`, chỉ seed `20` danh mục đa ngành chuẩn và cấu hình SePay rỗng `isConnected: false, paymentPrefix: 'UM'` kèm `ON CONFLICT DO NOTHING` + cổng `schema_migrations` phục vụ khởi tạo D1 sạch/local test. |
| **§7(a)-(d)** Kỷ luật báo cáo, log & ảnh live | (a) Tách `d1:migrate-verify:deploy` trong [`package.json`](../package.json) giúp **`deploy:all` chạy với `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`**; (b) Toàn bộ `8` ảnh WebP lần này được chụp **SAU khi deploy live `ef82583`** trên URL thật; (c) Sửa `meta.depositsSource` thành `'wallet_transactions(DEPOSIT+DEPOSIT_REVERSAL/COMPLETED)'` và đếm số suite tự động trong [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs) (`33` suite); (d) Xác nhận việc xoay vòng `CHANGELOG.md` ở vòng trước (giữ `<= 20` mục, lưu mục cũ vào `docs/archive/CHANGELOG_ARCHIVE_2026.md` theo Rule 6) là hoàn toàn có chủ ý. |
| **§8** Clean-worktree suite & giảm `dist/_worker.js` | Nâng cấp `run-release-verification.mjs` thêm cờ `--clean-worktree` (chạy trên detached `git worktree` sạch của `ef82583`). Thêm `--minify-whitespace --minify-syntax` vào [`scripts/build.cjs`](../scripts/build.cjs) đưa **`dist/_worker.js` từ `8.01 MB` xuống `6.35 MB` (`-1.66 MB`, `0` cảnh báo Lean Guard)**. |
| **§9** Đồng bộ Scope `ORDERS_FULL` | Bổ sung `'ORDERS_FULL'` vào `ADMIN_DEFAULT_OPERATIONAL_SCOPES` ([`functions/services/mission_service.ts`](../functions/services/mission_service.ts)), cập nhật mô tả & Mẫu 14 cURL hợp nhất và thêm bộ đếm **`60 scope`** + ô tìm kiếm tức thì trên tab **Scope Catalog & Permissions** của [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx). |

---

## 2. Kết Quả Kiểm Chứng Thực Tế (Trích Trực Tiếp Từ Log Thô Gắn SHA `ef82583`)

### 2.1. Cổng Xác Minh Clean-Worktree (`docs/release_verification_summary.json` — `VERIFIED_SHA=ef82583`)
| Cổng kiểm tra | Tệp log thô | Kết quả thực tế | `dirtyFiles` ghi nhận |
| --- | --- | --- | --- |
| Clean Build (`--require-clean`) | [`docs/build_success.log`](build_success.log) | **`BUILD_EXIT=0`** (`dist/_worker.js = 6.35 MB`) | `0` |
| `tsc` Pass 1 (`tsconfig.homepage.json`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | **`PASS1_EXIT=0`** | `0` |
| `tsc` Pass 2 (full repo `tsconfig.json`) | [`docs/tsc_full_check.log`](tsc_full_check.log) | `totalErrors = 1,609` (`-3` so với baseline `1,612`; **`ts7016Migration0073 = 0`**, **`ts2339CodeInventory = 0`**; `PASS2_EXIT=2` do lỗi legacy có sẵn) | `0` |
| Rule 10 Secrets Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | **`RULE10_EXIT=0`** (`TOTAL_VIOLATIONS=0`) | `0` |
| i18n Hardcoded Guard | [`docs/i18n_check.log`](i18n_check.log) | **`I18N_EXIT=0`** (`50/50` file sạch) | `0` |
| Lean Budget Guard | [`docs/lean_check.log`](lean_check.log) | **`LEAN_EXIT=0`** (`PASS: 9`, **`WARNINGS: 0`**, `FAILURES: 0`; `AdminApp 586.95 KB`, `dist/_worker.js 6.35 MB`, `dist/ 69.91 MB`) | `0` |
| Full Regression Suite (`npm test`) | [`docs/test_suite_full.log`](test_suite_full.log) | **`FULL_SUITE_EXIT=0`** — **33/33 suite PASS** (gồm `test:hau-kiem-66dfb63` `9/9`, `test:hau-kiem-a3f59aa` `16/16`, `test:pr2-d1-ci` `23/23`, `test:pr3-business-ui`, `test:momo-p1` `55/55`, `test:scam-risk` `8/8`, `test:scam-risk-queues`, Wrangler E2E Messages & Trust) | `1` *(lưu ý minh bạch: sau bước Wrangler E2E cục bộ trong worktree tạm có 1 file tạm sinh ra trong quá trình chạy; trước đó từ bước 1→5 là `0`)* |
| Real Chromium Cart Risk Browser | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | **`CART_BROWSER_EXIT=0`** (VI & EN PASS) | `1` *(cùng worktree tạm)* |

### 2.2. Triển Khai Sạch & Xác Minh 2 Miền Live (`ef82583`)
- **Deploy (`docs/deploy_all.log`):** `DEPLOY_ALL_EXIT=0`, **`DIRTY_PRE=0`**, **`DIRTY_POST=0`**, **`DIRTY_WARNINGS=0`** (0 cảnh báo dirty-tree từ Wrangler cho cả 2 project).
- **D1 Remote Migration (`docs/d1_migration_verify.log`):** `D1_MIGRATE_VERIFY_EXIT=0`, `schema_migrations total=74`, `has_0073=true`, `has_0074=true`, `expire_recompute_jobs=true`.
- **Live Release Verification (`docs/live_verify_ef82583.log`):** `LIVE_VERIFY_EXIT=0`, `PRODUCTION_VERIFY_EXIT=0` — cả `universal-mall-shop.pages.dev` (`/` `200 vi`, `/en/` `200 en`, `/api/health` D1 `7–16 ms`) và `admin-universal-mall.pages.dev` (`/` `302`, `/api/health` D1 `7–11 ms`) đều phục vụ **`X-Build-Id: ef82583`**; `scam-risk-queue-consumer.synqpe.workers.dev/health` `200 OK`.

### 2.3. Kiểm Chứng Live Nút `EXPIRE` & Ảnh Trực Quan Hậu Deploy (`docs/live_ui_expire_verification_ef82583.log`)
Thực thi trên Chrome headless thật trỏ trực tiếp vào **`https://admin-universal-mall.pages.dev/admin`** (`X-Build-Id: ef82583`) sau deploy bằng tài khoản tạm Rule 7 (`testverify0512`, tuyệt đối không chạm `key_system_master`):
- **Live API check:** `GET /api/admin/dashboard/stats` (`200`, `depositsSource = wallet_transactions(DEPOSIT+DEPOSIT_REVERSAL/COMPLETED)`), `GET /api/admin/orders?page=1&limit=25` (`200`, `engine = D1_SQL_CTE`, `summary.scope = ALL_MATCHING_FILTER`), `GET /api/admin/scam-risk/expire-identifier` (`200`).
- **Live UI `EXPIRE` Button Test (Koda §2):**
  1. Seed tín hiệu test `PHONE 0900051299` (`source = TEST_EXPIRE_LIVE_0512`, `id = sir_mx9wqjk5_0_64l7`, `REPORTED`) qua `POST /api/admin/scam-risk/import-csv` (dùng `PEPPER_SALT` thật) và liên kết gian hàng test `sel_test_expire_live_0512` ở `CAUTION (40)`.
  2. Bấm trực tiếp nút **`Đánh dấu hết hạn`** trên giao diện live → nhập lý do → xác nhận:
     - D1 xác nhận `report.status = EXPIRED`, `expire_audit_id = rlog_exp_mx9wqvnq_1wbqy95`, `active_reported_cnt = 0`.
     - `risk_decision_logs`: đúng **`1`** bản ghi `IDENTIFIER_EXPIRED_MANUAL`.
     - `scam_expire_recompute_jobs`: **`status = COMPLETED`**, `phase = DONE`, `completed = ["sel_test_expire_live_0512"]`.
     - `shop_risk_assessments`: `sel_test_expire_live_0512` chuyển từ `CAUTION (40)` → **`SAFE (0)`** (UI đếm `SAFE: 3, CAUTION: 0`).
  3. **Dọn sạch Rule 7 (`finally`):** Xóa toàn bộ bản ghi tạm qua các lệnh `DELETE` đơn lẻ → **`totalResiduals = 0`** trên toàn bộ 7 bảng (`test_members: 0, test_reports: 0, test_jobs: 0, test_rlogs: 0, test_links: 0, test_assess: 0, test_sellers: 0`) và **`key_system_master unchanged = true`**.
- **8 ảnh bằng chứng WebP hậu deploy (`docs/visual_evidence/hau_kiem_ef82583_05_12/` — tất cả `<= 81.8 KB`, `0px` tràn ngang):**
  - `code_inventory_live_vi_1280x720.webp` (`70.4 KB`, `0px`) & `code_inventory_live_en_1280x720.webp` (`70.5 KB`, `0px`)
  - `orders_live_server_vi_1280x720.webp` (`53.5 KB`, `0px`) & `orders_live_server_en_1280x720.webp` (`52.3 KB`, `0px`)
  - `apikeys_scope_catalog_orders_full_vi_1280x720.webp` (`69.3 KB`, `0px`)
  - `scam_risk_live_before_expire_vi_1366x768.webp` (`81.8 KB`, `0px`), `scam_risk_live_expire_modal_vi_1366x768.webp` (`50.8 KB`), `scam_risk_live_after_expire_vi_1366x768.webp` (`81.8 KB`, `0px`)

---

## 3. Phạm Vi Chưa Xác Minh & Trạng Thái CI
- **GitHub Actions `deploy-pages` bước cổng D1 (Deferred by Owner):** Khác với `npm run deploy:all` cục bộ (chạy bằng Wrangler OAuth và đã thành công `100%` với Migration `0074`), workflow CI tự động trên GitHub vẫn dừng ở bước D1 vì quyền token `code: 7403` đang được chủ sàn hoãn cấp. Chỉ chạy nghiệm thu CI đầy đủ sau khi chủ sàn mở lại quyền `Account → D1 → Edit` hoặc cấu hình `CLOUDFLARE_D1_API_TOKEN`.
- **Dữ liệu đơn hàng trên D1 Production:** Bảng `orders` và `seller_orders` trên live hiện đều có `0` bản ghi, nên các kịch bản phân trang `> 500` đơn/nguồn, timestamp trùng nhau, dedup, trạng thái `DELIVERED`/`FAILED`/`UNKNOWN`/`pending_manual_code`, và race condition phản hồi chậm được xác minh đầy đủ bằng fixture cô lập trong [`scripts/tests/test_hau_kiem_66dfb63.ts`](../scripts/tests/test_hau_kiem_66dfb63.ts) (`T6–T9`).

---

## 4. Cách Khôi Phục An Toàn (Zero Destructive Commands)
- Nếu cần hoàn tác mã nguồn ứng dụng mà vẫn bảo toàn dữ liệu D1 (Migration `0074` chỉ thêm cột/bảng mới, tương thích ngược hoàn toàn với bản cũ):
  ```bash
  git revert --no-commit ef82583 bf13762
  git commit -m "revert: rollback hau kiem 66dfb63 (bf13762..ef82583)"
  npm run deploy:all
  ```
- Không cần xóa bảng `scam_expire_recompute_jobs` hoặc các cột `0074` khi hoàn tác; dữ liệu kiểm toán và lịch sử `EXPIRED` vẫn giữ nguyên vẹn.
