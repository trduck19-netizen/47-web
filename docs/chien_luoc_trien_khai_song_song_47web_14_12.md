# Chiến Lược Triển Khai Các Kế Hoạch Đã Lưu (`47-web`) — 1 Đợt vs 3 Đoạn Chat Song Song

- **Ngày tổng hợp:** `14/12/2026` | **HEAD hiện tại:** `313312db` | **Migration gần nhất:** `functions/migrations/0092_intershop_affiliate_direct_settlement_v1.sql`
- **Tài liệu nguồn đối chiếu:**
  - [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md) *(đang sửa dở trong working tree)*
  - [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) *(Chặng `0 → 5`, v4.3 Gold Master)*
  - [`docs/PLAN_CH6_EXTERNAL_LINKS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_CH6_EXTERNAL_LINKS.md) *(Chặng `6`: `EXTERNAL_LINK`, v1.2 Final)*
  - [`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md) *(Chặng `7`: Pha A + Pha B, v1.3 Final)*

---

## 1. Tại Sao KHÔNG Làm Cả Toàn Bộ Trong 1 Đợt & Cấm Chạy 3 Chat Chung 1 Thư Mục

1. **Working tree hiện chưa sạch (`git status --short`):** Đang có thay đổi chưa commit của luồng **Chịu tải cao Pha 1** (`functions/_worker.ts`, `functions/api/sync-lite.ts`, `functions/services/cache_service.ts`, `functions/services/d1_read_replica_service.ts`, `scripts/tests/test_high_traffic_resilience.ts`, `package.json`, `GEMINI.md` và các tệp kế hoạch mới trong `docs/`). Cả 3 kế hoạch lớn đều yêu cầu `DIRTY_FILES=0` trước khi khởi chạy.
2. **Đụng chung các "điểm nghẽn cổ chai" nếu chạy cùng 1 thư mục:**
   - `functions/_worker.ts`, `schema/d1_prod_schema.sql`, `functions/migrations/0093_*.sql`
   - `functions/services/seller_gateway_shared.ts`, `functions/services/user_ai_api_service.ts`, `functions/services/store_api_service.ts`, `functions/api/seller/products/*`
   - `src/components/mall/UniversalMallView.tsx`, `src/components/seller/SellerProductEditorModal.tsx`, `src/locales/*.json` (`6` ngôn ngữ)
   - Nếu mở 3 chat trỏ chung `c:\4 Antigravity all\47 web da nganh`, chúng sẽ ghi đè code của nhau, trùng số migration `0093_*`, sai lệch `scripts/tsc-baseline.json` và trộn code chưa xong lên bản deploy.
3. **Không thể làm 1 lèo từ đầu đến cuối trong 1 phiên chat vì:**
   - Khối lượng vượt quá trần ngữ cảnh hiệu quả của 1 phiên (rất dễ tràn token/quên ràng buộc ở đoạn sau).
   - `dist/_worker.js` hiện đạt `7.97 MiB` (ngưỡng theo dõi `8.20 MiB`, trần cứng `10.00 MB`) — cần kiểm ngân sách sau từng cụm đợt.
   - **Rule 15 (Billing Cloudflare)** bắt buộc dừng xác nhận chủ dự án trước khi bật binding R2 (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`), Vectorize, Workers AI (`env.AI`) hoặc nâng gói Workers Paid.
4. **Phụ thuộc cứng ở Pha B Chặng 7:** Đợt `7.1`, `7.4`, `7.5` bắt buộc phải chạy **sau** khi `Chặng 0 → Chặng 5` (cụ thể các Đợt `4.5`, `5.1`, `5.2`, `5.4`) đã xong và gộp vào `main`.

---

## 2. Phương Án Kiến Trúc Tối Ưu: Tiền Đề Bắt Buộc → 3 Làn Song Song Cách Ly (`git worktree`) → Pha Sau Nối Tiếp

### Bước 0 (Làm trước trên `1` chat duy nhất — khoảng `45–75 phút`, khuyến nghị dùng `/goal` + model High/Pro)
1. Chạy **`Mẫu 0`** (`docs/MASTER_PLAN_47WEB.md`): hoàn tất nốt luồng **Chịu tải cao Pha 1 (`$0`)** đang sửa dở, chạy đủ kiểm chứng + deploy + commit để về `DIRTY_FILES = 0`.
2. Chạy luôn **`Mẫu 1` (Chặng `0`)**: tạo `scripts/run-smart-tests.mjs` (`--quiet` cho `83+` test), cập nhật `check-lean-budgets.cjs` và `check-hardcoded-i18n.cjs` rồi commit lên `main`. *(Làm xong bước này sẽ cắt mạnh lượng token đọc log cho cả 3 chat phía sau.)*

### Giai Đoạn 1 — Chạy Song Song ĐÚNG 3 Nhánh Độc Lập (Mỗi Chat 1 Thư Mục `git worktree` Riêng)

Sau khi `main` sạch (`DIRTY_FILES = 0`) sau Bước 0, chia thành **3 luồng hoàn toàn không phụ thuộc lẫn nhau**:

| Chat / Làn | Phạm vi triển khai | Thư mục / Nhánh đề xuất | Điều kiện tiên quyết |
| :--- | :--- | :--- | :--- |
| **Chat 1 (Xương sống)** | **Master Plan:** `Chặng 0.5 → Chặng 1 → Chặng 2 → Chặng 3 → Chặng 4 (4.1–4.5)` | `..\47web-wt-core` (`feat/master-ch05-ch4`) | Sạch `main` sau `Chặng 0` *(nên tách thành 2 lượt chat con `0.5→2` và `3→4` nếu sợ dài context)* |
| **Chat 2 (Sàn ngoài)** | **Chặng 6:** Đợt `6.1` + Đợt `6.2` (`EXTERNAL_LINK`) trong `PLAN_CH6_EXTERNAL_LINKS.md` | `..\47web-wt-ch6` (`feat/ch6-external-links`) | Độc lập `100%` thứ tự *(lúc gộp sau Chat 1 chỉ bổ sung chặn `EXTERNAL_LINK` ở `create_direct_order` & `rfq_enabled`)* |
| **Chat 3 (Chặng 7 Pha A)** | **Chặng 7 Pha A:** Đợt `7.2` (Khóa `wcg_sk_*` `momo/crypto/alipay` + SVG Badge) + Đợt `7.3` (Bảng Săn Hàng `/api/bounties/*`) | `..\47web-wt-ch7a` (`feat/ch7-pha-a`) | Độc lập `100%` trên `HEAD` *(không đụng `deal-hunter/offers.ts`)* |

> **3 Luật Sống Còn Khi Chạy 3 Chat Song Song:**
> 1. **Mỗi chat chạy trong thư mục `worktree` riêng**, tuyệt đối không mở chung thư mục gốc.
> 2. **Cấm cả 3 chat tự chạy `deploy:all` hoặc `d1:migrate-verify:deploy` lên Cloudflare Production!** Mỗi nhánh chỉ kiểm thử trên `createProdSchemaD1Harness()` + `npm run test:quiet` + `npm run check:i18n` + `npm run check:locale-parity` + `npm run tsc:ratchet` + Dev local + Chrome DevTools MCP.
> 3. **Dán lệnh mở rộng cho mỗi chat:** Nhắc rõ *"Chỉ làm việc và commit trong thư mục worktree này, KHÔNG push thẳng lên `main`, KHÔNG chạy `deploy:all` hay migrate D1 production; giữ các migration mới ở nhánh này để bước merge đánh số nối tiếp."*

*(Hoặc bạn có thể dùng lệnh `/teamwork` trên nhánh sạch sau `Chặng 0` để điều phối viên Antigravity tự tạo worker chạy trên `branch`/`share` workspace tách biệt và tự lo phần gộp nhánh.)*

### Giai Đoạn 2 — Gộp Tuần Tự Vào `main` & Deploy `1` Lần Duy Nhất (`30–50 phút`)
1. Merge tuần tự **`Chat 1` → `Chat 2` → `Chat 3`** vào `main`.
2. Sau mỗi nhánh merge:
   - Đánh lại số migration D1 nối tiếp không trùng (`0093_*`, `0094_*`, `0095_*`...) và cập nhật đồng bộ `schema/d1_prod_schema.sql`.
   - Giải quyết xung đột nhẹ tại `functions/_worker.ts`, `user_ai_api_service.ts`, `SellerProductEditorModal.tsx`, `src/locales/*.json` (và nối chặn `EXTERNAL_LINK` với `create_direct_order` / `rfq_enabled` / `buyer_bounty_service.ts` nếu cả `Chat 2` & `Chat 3` cùng đã vào).
   - Chạy `npm run test:quiet`, `npm run tsc:ratchet`, `npm run check:i18n`, `npm run check:locale-parity`, `npm run check:lean` (`dist/_worker.js`).
3. Chỉ **1 lần duy nhất** sau khi đủ 3 làn gộp xanh trên `main`: chạy kiểm tra toàn diện + Chrome DevTools MCP + deploy Production.
4. Dọn sạch 3 `git worktree` tạm.

### Giai Đoạn 3 — Pha Nối Tiếp Sau Khi Merge (`Chặng 5 → Chặng 7 Pha B`)
1. Xác nhận **Rule 15 (Billing Cloudflare)** cho R2 (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`), Vectorize, Workers AI (`env.AI`) và gói Workers Paid nếu cần.
2. Chạy tuần tự trên `main` sạch theo đúng thứ tự phụ thuộc:
   - **`Chặng 5` (`5.1 → 5.2 → 5.3 → 5.4 → 5.5`)** trong [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md)
   - **`Chặng 7 Pha B` (`Đợt 7.1 → Đợt 7.4 → Đợt 7.5`)** trong [`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md)

---

## 3. So Sánh Nhanh Để Chọn Theo Thói Quen Làm Việc

| Cách triển khai | Tốc độ hoàn thành | Rủi ro xung đột (`merge`) | Tiêu thụ token & kiểm soát lỗi |
| :--- | :--- | :--- | :--- |
| **A. Gom tất cả 1 đợt trong 1 chat** | Chậm / dễ kẹt giữa đường | Không có (nhưng code tự đè/tràn context) | Rất cao (context phình `400k+`), dễ hỏng chốt Rule 15 & `_worker.js` |
| **B. 3 chat song song (`git worktree`) / `/teamwork`** | **Nhanh nhất** (`3` luồng chạy đồng thời) | Trung bình ở bước gộp `_worker.ts` & migration `0093+` | Tốt nếu hoàn tất Bước 0 (`Chặng 0 --quiet`) trước |
| **C. Cuốn chiếu 1 luồng: mỗi Chặng/Đợt mở 1 chat mới sạch** | Tuần tự (~vài phiên) | **Gần như 0% xung đột** | **Ổn định & an toàn nhất**, dễ `rollback` từng đợt, không cần hiểu `git worktree` |
