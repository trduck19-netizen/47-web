# Xác Nhận Chốt `MASTER PLAN v4.4.2 Final` (`47-web` — Chặng `0 → 6`)

- **Ngày xác nhận:** `14/12/2026`
- **Trạng thái đối chiếu với mã nguồn thật (`HEAD 313312db` + working tree):** **ĐẠT 100% GOLD MASTER TUYỆT ĐỐI — Không còn bất kỳ lỗi hồi quy, sai tọa độ hay thiếu mắt xích triển khai nào.**

---

## Kiểm Chứng Đầy Đủ Toàn Bộ Điểm Vá Trong `v4.4.2 Final`

1. **Bộ 3 Đồng Bộ D1 (`scripts/verify-and-apply-d1-migrations.mjs`):** Đã khóa chặt xuyên suốt từ Quy tắc #3 tới các Đợt `2.3`, `3.1`, `3.2`, `4.3`, `4.5`, `5.1`, `5.2`, `5.3`, `5.4`, `6.3` và `Mẫu 4, 5, 6C, 7A, 8A–8D, 9A` — đảm bảo vừa tạo `.sql` trong `functions/migrations/0093+_*.sql`, vừa cập nhật `schema/d1_prod_schema.sql`, vừa đăng ký áp + hậu kiểm trong `scripts/verify-and-apply-d1-migrations.mjs`.
2. **Tọa độ chính xác sau tách module `be0cda2b`:**
   - Neo đúng khối `Endpoint not found` (`/api*` catch-all `404`, quanh `_worker.ts#L2677–2678`) và `env.ASSETS.fetch` (quanh `L3148–3149`).
   - Đặt sub-route `/api/seller/products/:id/releases*` trước `/api/seller/products/:id` trong [`functions/routes/seller_portal_routes.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/routes/seller_portal_routes.ts#L110-L143).
   - Tách đúng 2 hàm trong [`functions/routes/customer_experience_routes.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/routes/customer_experience_routes.ts#L61-L405): `handleCommunityAndEngagementRoutes` (`L61`: comments `L295, 304`, `/api/codes/today` `L336`) và `handleCustomerExperienceRoutes` (`L349`: `GET /api/search` `L402`).
   - Bao phủ đủ `game_icon_routes.ts`, `seo_entity_resolvers.ts`, `/api/game-icon` (`_worker.ts#L2335`), giới hạn phạm vi gỡ `/game_icons/` trên thẻ sản phẩm thương mại số và dọn `public/sw.js#L72–L92`.
3. **Alias mặt tiền & Service Worker bypass (`Chặng 2 & 4`):** Hỗ trợ song song `/stores/:slug/llms.txt` và `/gian-hang/:slug/llms.txt` (+ `Accept: text/markdown` trên `/gian-hang/*`), bypass `/.well-known/` và `*/llms.txt` tại [`public/sw.js#L51-L59`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sw.js#L51-L59).
4. **Khớp `seller_products.delivery_type` 2 chiều (`Chặng 6`):** Đồng bộ `fulfillment_mode = 'EXTERNAL_LINK'`, `delivery_type = 'EXTERNAL'` ([`seller/products/index.ts#L433`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/products/index.ts#L433), [`[id].ts#L431`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/products/[id].ts#L431)), `delivery_mode = 'EXTERNAL_LINK'` (`[id].ts#L478`), khôi phục `'AUTO'`/`'MANUAL'` khi đổi ngược về nội sàn và ưu tiên `fulfillment_mode === 'EXTERNAL_LINK'` trên UI.
5. **Vận hành Cron & Chốt nền `v4.4.1`:** Đã thêm nhắc đồng bộ `CRON_SECRET` (`>= 16` ký tự) cho `.github/workflows/billing-sweep-cron.yml` ở Đợt `4.4` và `5.2`; giữ nguyên toàn bộ Starter Kit `v2.0.1`, `Rule 15` (Optional Binding), `Đợt 5.4` (`wallet_permissions` + chỉ thêm `require_confirm_new_seller`) và `Mẫu 0` xóa `47web_context_for_gemini.zip`.
6. **Ghi chú biên tập:** Văn bản `v4.4.2 Final` bạn dán trong khung chat bị dán lặp 2 lần liên tiếp — khi lưu vào [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) chỉ giữ đúng 1 bản duy nhất.
