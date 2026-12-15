# Thẩm Định Báo Cáo Kiểm Toán Kho GitHub & Đối Chiếu Kế Hoạch `47-web` (14/12/2026)

- **Phạm vi đối chiếu:** So khớp từng mục của báo cáo người dùng gửi với mã nguồn thực tế trong repo (`HEAD 313312db` + working tree hiện tại).
- **Giới hạn chưa kiểm chứng live:** `gh` CLI trên máy chưa đăng nhập nên chưa xem trực tiếp log Run `#49269911129` / `#49178465598` trên GitHub Actions và nội dung hộp thư Gmail; toàn bộ phần mã nguồn, cấu hình workflow, `schema/d1_prod_schema.sql`, `sw.js`, `_routes.json`, `_worker.ts` và `functions/routes/*` đều đã kiểm tra trực tiếp.

---

## 1. Kết Luận Tổng Quan: Báo Cáo Rất Chuẩn Xác (`~95%`)

Phần lớn chẩn đoán và **cả 6 điểm tinh chỉnh tọa độ trong Phần V/VI của báo cáo đều đúng và rất đáng đưa vào [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md)** trước khi bắt đầu triển khai:
- **Đúng 100% về lỗi `CRON_SECRET` (`Daily Billing Sweep Cron`):** [`.github/workflows/billing-sweep-cron.yml`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.github/workflows/billing-sweep-cron.yml#L15-L21) và [`functions/api/cron/billing-sweep.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/cron/billing-sweep.ts#L42-L66) đều khóa Fail-Closed khi thiếu `CRON_SECRET` (`>= 16` ký tự), chỉ cần thêm secret khớp giữa Cloudflare Pages và GitHub Actions Secrets, không cần sửa code.
- **Đúng 100% lịch sử `8` commit gần nhất** (`313312db` → `de829ac1`).
- **Đúng 100% cấu trúc `functions/migrations/`** (tới `0092_intershop_affiliate_direct_settlement_v1.sql`, không có `migrations/` ở gốc repo) và xác nhận **0 ràng buộc `CHECK (...)`** khóa cứng enum trên cả 4 bảng `seller_products`, `seller_product_digital_configs`, `seller_disputes`, `user_ai_api_keys` trong [`schema/d1_prod_schema.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/schema/d1_prod_schema.sql#L1478-L2410).
- **Đúng 100% tọa độ hậu tách module (`be0cda2b`):** `GET /api/search` nằm ở [`functions/routes/customer_experience_routes.ts#L402`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/routes/customer_experience_routes.ts#L402); các route `/api/seller/products/:id/*` phải đứng trước `/api/seller/products/:id` ([`functions/routes/seller_portal_routes.ts#L110-L143`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/routes/seller_portal_routes.ts#L110-L143)); mặt tiền dùng `/gian-hang/:slug` (`seo_entity_resolvers.ts`); icon game dùng `/api/game-icon` + `/game_icons/*` (`game_icon_routes.ts` & [`public/sw.js#L72-L92`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sw.js#L72-L92)).

---

## 2. 1 Điểm Sót Lớn & 3 Tinh Chỉnh Nhỏ Cần Bổ Sung Khi Cập Nhật Plan

### Bổ sung quan trọng nhất (Báo cáo chưa nêu rõ tên script): Phải đăng ký migration vào `scripts/verify-and-apply-d1-migrations.mjs`
- Kiểm tra [`scripts/verify-and-apply-d1-migrations.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-and-apply-d1-migrations.mjs#L142-L2537): trên repo `47-web`, cả CI lẫn `deploy:all` **không** tự quét mọi `.sql` trong `functions/migrations/` bằng `wrangler d1 migrations apply`, mà thực thi và hậu kiểm tường minh từng bản (hiện đã ghi tới `0092_intershop_affiliate_direct_settlement_v1`) bên trong **`scripts/verify-and-apply-d1-migrations.mjs`**.
- **Hệ quả:** Mọi Đợt tạo migration mới (`0093+_*.sql`) bắt buộc phải **đăng ký cả SQL áp + kiểm tra hậu kiểm vào `scripts/verify-and-apply-d1-migrations.mjs`** (song song với tạo tệp `.sql` trong `functions/migrations/` và cập nhật `schema/d1_prod_schema.sql`), nếu không D1 Production `47webdanganh` sẽ không tự có bảng/cột mới khi deploy!

### 3 tinh chỉnh nhỏ về số dòng & phạm vi
1. **Phân tách đúng 2 hàm trong `customer_experience_routes.ts`:** Các route bình luận game (`L295`, `L304`) và `/api/codes/today` (`L336`) nằm trong hàm `handleCommunityAndEngagementRoutes` (`L61`, được `_worker.ts` gọi ở `L2370`), còn `/api/search` (`L402`) nằm trong `handleCustomerExperienceRoutes` (`L349`, gọi ở `_worker.ts#L2674`).
2. **Đánh dấu neo tên đoạn thay vì chỉ dựa 1 số dòng cứng trên `_worker.ts`:** Do nhánh working tree hiện tại (Pha 1 Chịu tải cao) đã chèn dòng ở đầu `_worker.ts`, fallback `404` cho `/api*` hiện nằm ở `L2678` (comment ở `L2677`), `env.ASSETS.fetch` ở `L3149`, và kiểm tra `/gian-hang/` ở `L3460` (`resolveSeoEntityMetadata` ở `L3476`). Khi cập nhật `MASTER_PLAN_47WEB.md`, nên ghi kèm tên khối neo để không bị lệch `1–2` dòng sau khi merge Pha 1.
3. **Khớp `seller_products.delivery_type` ở cả `POST` lẫn `PUT` (`Chặng 6`) & giới hạn phạm vi gỡ `/game_icons/` (`Đợt 1.1`):**
   - Trong [`functions/api/seller/products/index.ts#L433`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/products/index.ts#L433) và [`functions/api/seller/products/[id].ts#L431`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/products/[id].ts#L431): khi lưu `EXTERNAL_LINK`, gán `delivery_type = 'EXTERNAL'`; và **khi Seller đổi ngược về mode nội sàn thì đặt lại `'AUTO'` / `'MANUAL'`**, tránh lưu tồn dư `'EXTERNAL'`.
   - Ở Đợt 1.1, chỉ cần gỡ fallback `/game_icons/` khỏi thẻ sản phẩm thương mại số (`universal-digital`) và đường dẫn công khai bị cắt, tránh sửa lan sang dữ liệu bài viết `News` hay module test legacy ngoài phạm vi.
