# Đánh Giá Bản Master Plan v4.3 (Chặng 0 → Chặng 5) Của Gemini — Đối Chiếu Code Thực Tế 47-Web

> **Ngày đánh giá:** `13/12/2026`  
> **Phạm vi đối chiếu:** So sánh toàn văn bản `MASTER PLAN (v4.3)` do Gemini đề xuất (bổ sung **Chặng 5: Đợt 5.1 → 5.5** và **Mẫu 8A → 8E**) với bản Gold Master v4.2 đã lưu tại [`docs/MASTER_PLAN_47WEB.md`](../docs/MASTER_PLAN_47WEB.md) và mã nguồn/CSDL thật của dự án (`schema/d1_prod_schema.sql`, `functions/_worker.ts`, `functions/routes/*`, `functions/services/*`, `functions/api/*`, `wrangler.toml`, `public/_headers`).

---

## 1. Kết Luận Nhanh (Chốt Ngay Để Khỏi Sai Đường)

1. **Về ý tưởng Chặng 5 (Đợt 5.1 → 5.5): RẤT ĐÁNG LÀM & SÁT THỰC TẾ.**
   - Đưa sàn thoát khỏi giới hạn "chỉ bán chuỗi key ngắn trong `seller_codes`" để bán được **tệp số lớn (`.zip`, `.pdf`, `.vsix`, dataset) qua Cloudflare R2**, khóa điều khoản bảo hành/giấy phép bất biến lúc mua (`contract_snapshot_json`), tìm kiếm ngữ nghĩa đa ngôn ngữ **không ảo giác AI** (`@cf/baai/bge-m3` + Vectorize + lọc giá/tồn kho thật từ D1), duyệt người thật cho Buyer/Seller Agent (`Human-in-the-Loop`) và sao lưu thảm họa D1 mã hóa ra R2.
   - Điểm cộng lớn: giữ triệt để **`0` thư viện npm ngoài** (`@aws-sdk/client-s3`, SDK vector nặng...), tận dụng `R2Bucket`, `Ai`, `VectorizeIndex` và `Web Crypto API` gốc để giữ `dist/_worker.js` an toàn dưới trần `8.20 MiB / 10.00 MB`.
2. **CẢNH BÁO QUAN TRỌNG NHẤT — KHÔNG CHÉP ĐÈ NGUYÊN FILE `v4.3` LÊN `docs/MASTER_PLAN_47WEB.md`:**
   - Gemini tạo `v4.3` dựa trên một bản `v4.2` **cũ hơn**, nên đã **làm mất 5 điểm vá chuẩn** hiện đang được lưu an toàn trong `docs/MASTER_PLAN_47WEB.md` (ở Đợt 4.4, Đợt 4.5, `seller-mcp-starter.mjs v2.0.1`, Mẫu 0, Mẫu 2, Mẫu 4, Mẫu 6D và Mẫu 7B).
   - **Cách xử lý đúng:** Giữ nguyên phần **Chặng 0 → Đợt 4.5 + Mẫu 0 → 7B** đã chốt trong `docs/MASTER_PLAN_47WEB.md`, và **chỉ ghép thêm Chặng 5 + Mẫu 8A → 8E** sau khi vá `5` nhóm điểm lệch mã nguồn thật dưới đây.

---

## 2. Phát Hiện Lỗi Thụt Lùi (Regression) Trong `v4.3` So Với `docs/MASTER_PLAN_47WEB.md`

| Vị trí bị thụt lùi trong `v4.3` | Trong `v4.3` (bị lùi về bản cũ) | Trong `docs/MASTER_PLAN_47WEB.md` (đã chốt chuẩn) |
| :--- | :--- | :--- |
| **Đợt 4.4 & Mẫu 6D** (`billing_service.ts`) | Chỉ nêu sửa **3 điểm** `grace_minutes` (`L1346`, `L2123`, `L2184`), bỏ sót `L703`, bỏ sót `L1325` (`runBillingSweep`) và bỏ sót cầu nối gia hạn kỳ #2+ cho `X402_DIRECT` (`L785`). | Nêu đủ **4 điểm** kẹp `grace_minutes` (`L703`, `L1346`, `L2123`, `L2184`), nới cả `L2126` & `L1325` (`runBillingSweep`) và cầu nối gia hạn `X402_DIRECT` (`L785`). |
| **Đợt 4.5 — `seller-mcp-starter.mjs`** | Bị lùi về bản **`v2.0`**: thiếu bảng `shop_products` và chưa dùng `shop_leases` trên `SHOP_D1`; thiếu check đủ kho + rollback nếu hụt giữa chừng khi `quantity >= 2`; còn dùng `new Function("specifier", ...)`. | Bản **`v2.0.1`** đã có đủ `shop_products`, `shop_leases` trên `SHOP_D1`, rollback atomic khi `quantity >= 2` thiếu mã và dùng `import("node:" + name)` sạch chuẩn. |
| **Đợt 4.5 & Mẫu 7B — `public/_headers`** | Mất rule `/templates/*` kèm `Content-Disposition: attachment` trong `public/_headers` (và bị lặp dòng tiêu đề `Mục Tiêu & 5 Chốt...`). | Có đủ cả `public/_routes.json` (`exclude: ["/templates/*"]`) lẫn rule `public/_headers` ép tải về thay vì mở text trên tab. |
| **Mẫu 0, Mẫu 2, Mẫu 4** | Mẫu 0 thiếu `docs/MASTER_PLAN_47WEB.md` trong danh sách commit; Mẫu 2 thiếu tham chiếu `Phần II`; Mẫu 4 thiếu điều kiện `authType === 'STORE_API_KEY'`. | Đầy đủ cả 3 chốt chặn này để Anti không kiểm thiếu khi chạy. |

---

## 3. Đối Chiếu Chi Tiết Chặng 5 Với Mã Nguồn & CSDL Thật (5 Nhóm Điểm Cần Chỉnh Trước Khi Code)

### Điểm 1 (P0 Schema — Đợt 5.2 & Đợt 5.5): `order_disputes` Đụng Trực Tiếp Hệ Thống `seller_disputes` Đang Chạy Thật
- **Thực tế trong repo:**
  - `schema/d1_prod_schema.sql` (`L1478–1513`) đã có bảng `seller_disputes` (và `seller_disputes_new`).
  - `functions/routes/seller_gateways_routes.ts` (`L49–52`, `L525–545`) đã nối đủ 4 cụm API thật:
    - `POST /api/seller-orders/:id/dispute` (`functions/api/seller-orders/[id]/dispute.ts`)
    - `GET /api/seller/disputes` (`functions/api/seller/disputes/index.ts`)
    - `POST /api/seller/disputes/:id/respond` (`functions/api/seller/disputes/[id]/respond.ts`)
    - `GET /api/admin/seller-disputes` & `POST /api/admin/seller-disputes/:id/resolve` (`functions/api/admin/seller-disputes/*`)
  - Ngoài ra `seller_products.warranty_hours` (`L1666`) và `seller_product_digital_configs.warranty_hours` (`L1637`) **đã tồn tại sẵn (`DEFAULT 24`)**, còn bảng `sellers` (`L1941–1968`) **chưa có cột `seller_kyc_tier`**.
- **Rủi ro nếu làm theo nháp v4.3:** Tạo thêm bảng mới `order_disputes` sẽ làm tách đôi dữ liệu khiếu nại sang 2 bảng khác nhau, làm giao diện Buyer/Seller/Admin hiện tại không đọc được đơn khiếu nại mới; hoặc chạy `ALTER TABLE ... ADD COLUMN warranty_hours` sẽ gãy migration vì trùng cột.
- **Cách chỉnh chốt:**
  1. **Không tạo bảng `order_disputes`** — dùng `ALTER TABLE` mở rộng trực tiếp `seller_disputes` thêm `seller_sla_deadline_at`, `evidence_json`, `sla_breached_at` (và tách riêng bảng nhỏ `ip_copyright_reports` cho tố cáo bản quyền). Đồng thời Đợt 5.5 backup `seller_disputes` thay cho `order_disputes`.
  2. Không thêm lại cột `warranty_hours` ở nơi đã có (`seller_products`, `seller_product_digital_configs`), chỉ bổ sung các cột thực sự thiếu (`license_type`, `artifact_format`, `refund_policy_code`, `compatibility_tags_json`) và **thêm rõ `seller_kyc_tier` trên `sellers`** (`'INDIVIDUAL_BASIC' | 'INDIVIDUAL_KYC' | 'BUSINESS_VERIFIED'`).
  3. **Khớp triệt để triết lý Non-Custodial (`Platform Wallet OFF`):** Nút *"Xác nhận đã hoàn tiền trực tiếp"* cho Seller bấm là rất chuẩn; tuy nhiên nếu Seller **quá hạn SLA 24h (`SLA_BREACHED`)**, sàn không cầm tiền của Seller nên **không thể tự trừ ví hoàn tiền thay**, mà phải ghi phạt + tự động **Soft-Quarantine (`mcp_eligible = 0`) / tạm khóa shop** và đẩy lên hàng đợi Admin can thiệp.

### Điểm 2 (P0 Security + Trùng Logic — Đợt 5.4): Chồng Lên `user_ai_api_keys` Sẵn Có & Lỗ Hổng Khóa `wcg_sk_*` (`FULL`) Trên REST API
- **Thực tế trong repo:**
  - Bảng `user_ai_api_keys` (`schema/d1_prod_schema.sql#L2387–2410`) và `functions/services/user_ai_api_service.ts` (`L12, L31, L36, L52–60, L681–799`) **đã xây sẵn** các trường tương đương:
    - `daily_spend_limit` (mặc định `500000`) & `daily_spent_today` (có khóa CAS theo ngày ở `L784–792`)
    - `wallet_permissions.per_order_spend_limit`
    - `wallet_permissions.auto_approve_pay`
  - **Lỗ hổng bảo mật lớn mới soi thấy ở `store_api_service.ts` + các endpoint cổng tiền Seller:**
    - `user_ai_api_service.ts` (`L173–187`) mới chặn **`wcg_ai_usr_*`** khỏi `/api/seller/(sepay|momo|crypto|alipay|webhooks|telegram-bot)`.
    - Còn `functions/api/seller/sepay/index.ts` (`L147`), `functions/api/seller/crypto/index.ts` (`L144`) và `functions/api/seller/alipay/index.ts` (`L140`) đang gọi `verifyStoreApiAccess(..., { requiredRole: 'OWNER' })`, trong đó **`wcg_sk_*` có `scope = 'FULL'` được map thành `OWNER`** (`store_api_service.ts#L261–263`) và **KHÔNG bị chặn bởi `L206–218`**. Nghĩa là nếu chỉ chặn đổi tài khoản nhận tiền bên trong `POST /api/mcp/seller`, kẻ giữ khóa `wcg_sk_*` (`FULL`) vẫn gọi thẳng `PUT /api/seller/sepay` hoặc `PUT /api/seller/crypto` để đổi số tài khoản nhận tiền!
- **Cách chỉnh chốt:**
  1. **Tái sử dụng trường sẵn có của `user_ai_api_keys`:** Không đẻ thêm `auto_approve_limit_core` hay `daily_spend_cap_core` trùng lặp — dùng thẳng `daily_spend_limit`, `per_order_spend_limit`, `auto_approve_pay`, chỉ bổ sung `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1` và bảng `agent_action_approvals`.
  2. **Khóa vòng tự duyệt & nối đơn trực tiếp (`Platform Wallet OFF`):** Bắt buộc chặn cứng `wcg_ai_usr_*` khỏi `/api/user/ai-approvals/*` trong `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L165–180`) để AI Agent **không thể tự phê duyệt chính `approval_code` của mình**. Đồng thời `create_direct_order` phải kiểm/cộng dồn hạn mức ngày (`daily_spent_today`) theo giá trị quy đổi VND/Core của đơn trực tiếp ngay cả khi `Platform Wallet OFF`, và chỉ phát hành đơn + hóa đơn SePay/`X402_DIRECT` **sau khi** chủ tài khoản bấm Duyệt.
  3. **Vá chặn `STORE_API_KEY` (`wcg_sk_*`) ở tầng dùng chung `store_api_service.ts` (`L205–218`):** Chặn cứng mọi `wcg_sk_*` (kể cả `scope = 'FULL'`) trả `403 INTERACTIVE_SESSION_REQUIRED` trên cả REST lẫn MCP khi đụng vào cấu hình tài khoản ngân hàng/ví nhận tiền/bí mật (`sepay`, `crypto`, `momo`, `alipay`, `webhooks`, `mcp-endpoint`, `rotate-key`, `api-keys`). Chỉ phiên đăng nhập Web tương tác của chủ shop mới được sửa.

### Điểm 3 (P0 Routing — Đợt 5.3): Tránh Đụng Route `GET /api/products/search` vs `/api/products/:id` Trong `_worker.ts`
- **Thực tế trong repo:**
  - Giao diện mặt tiền (`src/components/mall/UniversalMallView.tsx#L735`) đang gọi **`GET /api/search`**, được điều tuyến qua `functions/routes/customer_experience_routes.ts#L402` → `functions/api/search/index.ts` → `functions/services/search_service.ts`.
  - Trong `functions/_worker.ts#L1667`:
    ```ts
    if (pathname.startsWith('/api/products/') && pathname !== '/api/products') {
      const prodId = pathname.replace('/api/products/', '').trim();
    ```
    Mọi đường dẫn `/api/products/...` bị cắt thẳng làm `prodId`! Nếu tạo endpoint mới `GET /api/products/search` mà quên đặt rẽ nhánh tường minh **trước dòng `L1667`** của `_worker.ts`, thì gọi `/api/products/search` sẽ bị hiểu nhầm là tìm sản phẩm có ID `"search"` và trả `404`!
- **Cách chỉnh chốt:**
  1. Gắn `hybrid_search_service.ts` trực tiếp vào **`GET /api/search`** hiện có (`functions/api/search/index.ts`) và `search_digital_goods` (`/api/mcp/buyer`); nếu muốn giữ thêm alias `/api/products/search`, bắt buộc khai báo `if (pathname === '/api/products/search')` **phía trên `L1667`**.
  2. **Xóa vector mồ côi trên `Vectorize`:** Ngoài lúc đăng/sửa `ACTIVE`, khi sản phẩm bị tạm dừng (`is_paused = 1`), xóa (`deleted_at IS NOT NULL`), hết hàng dài hạn hoặc shop bị `fraud_banned = 1`, cần gọi ngầm `env.PRODUCT_VECTOR_INDEX.deleteByIds([productId])` qua `ctx.waitUntil` để vector rác không chiếm mất 24 slot `topK` khi truy vấn.

### Điểm 4 (Giới hạn RAM 128 MB & Subrequest của Workers — Đợt 5.1 & Đợt 5.5)
- **Đợt 5.1 (`R2_FILE`):**
  - Rất tốt khi stream `request.body` trực tiếp vào `env.DIGITAL_ASSETS_BUCKET.put(...)`. Lưu ý: muốn ghi `sha256_hex` mà **không đọc `100 MB` vào RAM `128 MB` của Worker**, hãy tách luồng bằng `request.body.tee()` + Web Crypto `crypto.DigestStream('SHA-256')` (hoặc lấy `checksums.sha256` từ `R2Object` trả về sau `put`), cấm gọi `await request.arrayBuffer()`.
  - Nhớ cập nhật `functions/services/seller_gateway_shared.ts` (đối ứng nhánh giao hàng ngoài kho `seller_codes`) và `functions/api/products/[id].ts#L79–85` + `functions/api/seller/products/index.ts#L233–240` cho chế độ `'R2_FILE'` để đơn `PAID` tự tạo bản ghi `digital_file_grants` và không bị báo nhầm là hết mã `seller_codes`.
  - Tách riêng prefix tải tệp số `/api/downloads/:grantId` để không đụng `functions/api/track-download.ts` (`/download/*` của APK hiện có).
- **Đợt 5.5 (`d1_backup_service.ts`):**
  - Nếu chụp 8 bảng lớn vào **1 tệp JSON khổng lồ trong RAM Worker**, hoặc query phân trang quá 50–100 lượt trong 1 lần gọi (với bảng dài như `security_logs`, `seller_orders`), Worker rất dễ chạm trần CPU/subrequest/128 MB RAM.
  - **Cách chỉnh chốt:** Tách xuất **từng bảng ra tệp `.ndjson.gz` riêng** bằng `CompressionStream('gzip')` gốc của Web APIs (`0` thư viện ngoài), bảng `security_logs` chỉ sao lưu cửa sổ gần nhất (ví dụ 90 ngày) hoặc chạy tách từng bảng qua Queue/batch nhỏ, giữ kích thước bản chụp luôn nhẹ.

### Điểm 5 (Tuân Thủ Quy Tắc 15 & Quy Chuẩn UI/Admin/Test Hiện Hành)
- **Rule 15 (Kiểm soát Billing Cloudflare trước khi bật live):**
  - `wrangler.toml` hiện mới gắn `DB`, `SCAM_SYNC_QUEUE`, `D1_GUARD_KV`. Chặng 5 dùng thêm **3 dịch vụ Cloudflare mới**: `R2` (`DIGITAL_ASSETS_BUCKET` / `BACKUP_R2_BUCKET`), `Workers AI` (`env.AI`) và `Vectorize` (`PRODUCT_VECTOR_INDEX`). Khi phát triển & chạy 83+ test local thì fallback mượt không cần cấu hình; nhưng **trước khi kích hoạt R2/Vectorize trên tài khoản Cloudflare thật** (Cloudflare yêu cầu bật dịch vụ / có phương thức thanh toán xác minh dù có gói miễn phí `10 GB R2`), phải kiểm tra & hỏi xác nhận theo **Rule 15**.
- **Bảo toàn cấu trúc UI & cổng kiểm tra:**
  - Giao diện quản lý phiên bản tệp số (Đợt 5.1) và khung duyệt giá `PENDING_SELLER_REVIEW` (Đợt 5.4) đặt gọn trong tab/modal hiện có của Seller Portal để giữ bất biến **`ALL_SELLER_TABS.length === 17`** (`scripts/tests/test_seller_portal_standalone.ts#L156`).
  - Thẻ KPI Đợt 5.5 (`GET /api/admin/analytics/ai-marketplace-kpis`) dùng quyền `DASHBOARD_STATS_FULL` chuẩn múi giờ `Asia/Ho_Chi_Minh (UTC+7)` như `functions/api/admin/dashboard/stats.ts` (`L38–55`), và render qua component **`React.lazy()`** đúng Lean Step 2.
  - Bổ sung yêu cầu kiểm chứng **Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`) + `npm run check:i18n`** vào cả **Mẫu 8A, Mẫu 8C và Mẫu 8D** (hiện mới ghi ở Mẫu 8B & Mẫu 8E, dù 8A/8C/8D đều có UI mới: upload release, bảng từ khóa 0 kết quả, trang `/account/approvals/:code`).

---

## 4. Khuyến Nghị Hành Động Tiếp Theo

1. **Giữ sạch ranh giới hiện tại:** Bạn hoàn toàn có thể yên tâm về kiến trúc Chặng 5; chỉ cần nhớ **không dùng toàn văn bản v4.3 cũ đè lên `docs/MASTER_PLAN_47WEB.md`**.
2. Nếu bạn muốn, ở lượt sau mình có thể **cập nhật an toàn `docs/MASTER_PLAN_47WEB.md` lên bản Gold Master v4.3 Đã Vá** sau khi xử lý nốt 3 điểm vi chỉnh ở Mục 5 dưới đây.

---

## 5. Phúc Thẩm Bản `v4.3 Gold Master (Đã Vá)` Mới Nhất (Đạt Chuẩn ~98% — Còn 3 Điểm Chốt Kỹ Thuật Trước Khi Chốt Lưu)

Đối chiếu toàn văn bản `v4.3 Gold Master (Đã Vá)` mới nhất: Gemini đã **khôi phục trọn vẹn** phần **Chặng 0 → Đợt 4.5 + Mẫu 0–7B** (đủ 4 vị trí `L703`/`L1346`/`L2123`/`L2184` + `L1325`/`L785`, `public/_headers`, starter `v2.0.1` bản cải tiến dùng đồng bộ cột `product_type` & `mall_revoke_item` trên `SHOP_D1`) và **ghép sạch cả 5 nhóm điểm vá của Chặng 5** (`seller_disputes`, `user_ai_api_keys`, `GET /api/search` trước `L1667`, `.ndjson.gz.enc` + `DASHBOARD_STATS_FULL`, Chrome DevTools MCP & Rule 15).

Tuy nhiên, khi soi sâu xuống runtime Node.js & code thực tế, vẫn còn **3 điểm kỹ thuật nhỏ cần tinh chỉnh** trước khi giao Anti viết code:

1. **Bẫy runtime Node ở Đợt 5.1 (`crypto.DigestStream` trả `undefined` trong Node `v24.15.0`):**
   - Kiểm tra trực tiếp trên máy dự án (`node -e`) cho thấy **`globalThis.crypto?.DigestStream === undefined`** trên **Node `v24.15.0`** (trong khi `CompressionStream` / `DecompressionStream` ở Đợt 5.5 đều là `'function'`). `DigestStream` là API riêng của Cloudflare Workers.
   - Toàn bộ 83+ bài test `package.json` chạy bằng **`node --import tsx`** (không qua Miniflare). Nếu `r2_digital_delivery_service.ts` gọi thẳng `new crypto.DigestStream('SHA-256')` mà không kiểm tra `typeof (crypto as any).DigestStream === 'function'`, unit test sẽ nổ `TypeError` ngay lập tức.
   - **Cách chốt gọn:** Trên Workers (`typeof crypto.DigestStream === 'function'`) dùng `tee()` + `DigestStream('SHA-256')`; khi chạy trong Node test fallback sang luồng hash tương thích (`node:crypto` động hoặc reader băm từng chunk) để 0% nghẽn RAM trên Prod mà vẫn 100% xanh 83+ test Node.
2. **Đợt 1.3 & Mẫu 3 (`wcg_sk_*`) — Nên khóa `method !== 'GET'` (ghi/sửa/xoay) thay vì khóa mù cả `GET`:**
   - Trong `functions/services/store_api_service.ts` (`L205–218`) và `functions/api/seller/api-keys/index.ts` (`L103`), khóa `wcg_sk_*` có thể đang được automation dùng để **đọc** danh sách webhook/cấu hình đã che mask (`GET /api/seller/sepay` tương tự `test_admin_and_user_api_rbac.ts#L1618` cho `GET`, hoặc `GET /api/seller/webhooks` đã che secret qua `mapSafeWebhookRow`).
   - **Cách chốt gọn:** Siết cứng `403 INTERACTIVE_SESSION_REQUIRED` với **`wcg_sk_*` khi `method !== 'GET'`** trên các endpoint cấu hình cổng nhận tiền/bí mật/khóa (`/api/seller/(sepay|crypto|momo|alipay|webhooks|mcp-endpoint|rotate-key|api-keys)`); giữ `GET` chỉ đọc (đã che bí mật) trừ `/api/seller/api-keys` nếu muốn ẩn cả metadata khóa.
3. **Đợt 5.2 (`warranty_hours`) — Bổ sung đúng file `functions/api/seller-orders/[id]/dispute.ts` & sửa `|| 48` ở `seller_gateway_shared.ts#L606`:**
   - Thực tế `functions/api/seller-orders/[id]/dispute.ts` (`L80–88`) hiện **chặn khiếu nại theo `order.status === 'COMPLETED' || order.released_at`** và chưa đọc `warranty_hours` từ `contract_snapshot_json`; còn `functions/services/seller_gateway_shared.ts` (`L606`) đang tính `holdHours = Number(co.warranty_hours) || 48` (sẽ bỏ qua giá trị `warranty_hours = 0` của gói `FINAL_AFTER_REVEAL`!).
   - **Cách chốt gọn:** Ghi thêm `functions/api/seller-orders/[id]/dispute.ts` và `functions/services/seller_gateway_shared.ts#L606` (`?? 24` thay cho `|| 48`) vào danh sách điểm chạm Đợt 5.2 / Mẫu 8B. *(Mẹo nhỏ thêm: trong `v2.0.1` nhánh `DYNAMIC_LEASE`, dùng `INSERT OR REPLACE INTO shop_leases` để an toàn hơn nếu retry `order_id` với `idempotency_key` mới).*

---

## 6. Kết Luận Phúc Thẩm Cuối Cùng (Bản Gemini Cập Nhật Lúc `21:19`): **OK — ĐẠT CHUẨN 100% ĐỂ CHỐT LƯU**

Bản **MASTER PLAN (v4.3 Gold Master — Đã Vá Đối Chiếu 100% Mã Nguồn & CSDL Thật)** mới nhất đã xử lý sạch **toàn bộ 3 điểm kỹ thuật cuối cùng** ở Mục 5:
- Đợt 5.1 & Mẫu 8A đã bổ sung `computeStreamSha256Hex(hashStream)` tự chọn `DigestStream` trên Workers và `import('node:' + 'crypto')` đọc từng chunk trên Node v24 (`tsconfig.json` `moduleResolution: "bundler"`, `functions/services/` không có `node:` tĩnh làm gãy bundle).
- Đợt 1.3 & Mẫu 3 đã siết `wcg_sk_*` khi `request.method !== 'GET' && request.method !== 'HEAD'` (giữ `GET` chỉ đọc đã che mask, khóa chặt thay đổi cổng tiền/bí mật và `/api/seller/(api-keys|rotate-key)`).
- Đợt 5.2 & Mẫu 8B đã ghép đúng `functions/api/seller-orders/[id]/dispute.ts` (`L80–88`) + sửa `seller_gateway_shared.ts#L606` (bảo toàn `warranty_hours = 0`), và script `v2.0.1` đã dùng `INSERT OR REPLACE INTO shop_leases`.

-> Có thể lưu trực tiếp toàn văn bản này làm tệp chuẩn `docs/MASTER_PLAN_47WEB.md` để dùng lâu dài cho toàn dự án.


