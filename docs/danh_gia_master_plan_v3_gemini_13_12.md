# Đánh Giá Bản `MASTER PLAN v3 (Gold Master)` Của Gemini Cho `47-web`

> **Ngày đánh giá:** `13/12/2026`  
> **Đối tượng rà soát:** Bản `MASTER PLAN (v3 — Gold Master 100% Khớp Mã Nguồn)` (Chặng 0 → Chặng 3).  
> **Kết luận ngắn:** **Đạt ~97–98% — ĐỦ CHUẨN ĐỂ LƯU THÀNH `docs/MASTER_PLAN_47WEB.md` VÀ TRIỂN KHAI.** Toàn bộ 4 lỗi lệch kỹ thuật ở V2 đã được vá chuẩn xác 100% khớp mã nguồn thật; chỉ còn **2 lưu ý phòng hờ nhỏ** khi bắt tay vào Chặng 0 & Đợt 2.2/3.1.

---

## 1. Xác Nhận Các Điểm V3 Đã Vá Chuẩn Xác 100% Theo Mã Nguồn

| Hạng mục V3 đã cập nhật | Bằng chứng đối chiếu trực tiếp trong repo |
| :--- | :--- |
| **Auth BEFORE `410` ở Đợt 1.1 (`ISSUE-424`)** | [`functions/api/games/upload-icon.ts#L6-L7`](../functions/api/games/upload-icon.ts#L6-L7) (`authenticateAdmin`/`hasScope`), [`functions/api/games/[slug]/comments/[id].ts#L33,L113`](../functions/api/games/[slug]/comments/[id].ts#L33) (`verifyMemberAuth`), [`functions/api/admin/crawler/*`](../functions/api/admin/crawler/sources.ts) (`verifyAdminAuth`) đều kiểm Auth/RBAC riêng. Việc đặt Auth/RBAC trước khi trả `410` bảo toàn được probe `401/403` cho các bài test cũ. |
| **Map `snake_case → camelCase` ở `SecurityLogsModule.tsx`** | [`functions/api/admin/security-logs/index.ts#L119-L130`](../functions/api/admin/security-logs/index.ts#L119-L130) trả `snake_case` (`actor_name`, `actor_email`, `target_id`, `ip_address`, `created_at`) và đòi `SECURITY_LOGS_FULL`, trong khi [`src/admin/modules/SecurityLogsModule.tsx#L58-L162`](../src/admin/modules/SecurityLogsModule.tsx#L58-L162) đọc `camelCase` (`createdAt`, `actorName`...). V3 đã bắt đúng 100%. |
| **Phân tách 3 hệ quyền ở Đợt 2.2** | - [`resolveUserAiEndpointPolicy`](../functions/services/user_ai_api_service.ts#L160-L254) thực sự fallback về `{ kind: 'PUBLIC' }` ở dòng `253` — việc gán tường minh `/api/mcp/buyer` -> `'shopping'` và đưa `/api/mcp/seller` vào `forbidden` là cực kỳ chuẩn xác.<br>- [`SellerApiKeyRecord`](../functions/services/store_api_service.ts#L5-L19) thực sự dùng đúng 5 scope `'FULL' | 'READ_ONLY' | 'PRODUCTS' | 'ORDERS' | 'CODES'`.<br>- Phân biệt rạch ròi với [`ALL_API_SCOPES`](../src/admin/modules/ApiKeysModule.tsx#L283) của Admin. |
| **Khởi tạo Shop & Mở rộng `X402_DIRECT`** | Khớp đúng 2 chỗ Official Store còn thiếu `reputation_score` ([`d1_service.ts#L2374`](../functions/services/d1_service.ts#L2374), [`escrow_service.ts#L84`](../functions/services/escrow_service.ts#L84)) và đúng kiến trúc `CryptoGatewayProvider` ([`seller_crypto_service.ts#L24`](../functions/services/seller_crypto_service.ts#L24)). |

---

## 2. 2 Lưu Ý Phòng Hờ Nhỏ Khi Thi Công (Không Cần Sửa Lại Plan Lớn, Chỉ Cần Chú Ý Lúc Chạy)

1. **Ràng buộc ngược của 4 bài test với `IN_SCOPE_UI_FILES` khi làm Chặng 0 (`check-hardcoded-i18n.cjs`):**
   - Các tệp [`test_storefront_6_languages.ts#L863-L876`](../scripts/tests/test_storefront_6_languages.ts#L863-L876), [`test_deal_hunter_multi_platform.ts#L1562-L1570`](../scripts/tests/test_deal_hunter_multi_platform.ts#L1562-L1570), [`test_post_802e12b_audit_fixes.ts#L583-L594`](../scripts/tests/test_post_802e12b_audit_fixes.ts#L583-L594) và [`test_worker_app_modularization_and_readme.ts#L174-L177`](../scripts/tests/test_worker_app_modularization_and_readme.ts#L174-L177) đang **import hoặc quét chuỗi trực tiếp mảng `IN_SCOPE_UI_FILES`** (và kiểm tra `length >= 89`) trong [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs).
   - **Cách làm đúng ở Chặng 0:** **Giữ nguyên mảng `IN_SCOPE_UI_FILES` & `module.exports`** cho lớp kiểm tra nghiêm ngặt `0` chuỗi cứng hiện có, và **thêm lớp quét thứ 2** qua `src/**/*.tsx` dùng `scripts/i18n-baseline.json` cho phần còn lại — tuyệt đối không xóa `IN_SCOPE_UI_FILES`.
2. **2 chi tiết nhỏ ở Chặng 2 & Chặng 3 (`authType` & hàm SSRF):**
   - Trong [`verifyStoreApiAccess`](../functions/services/store_api_service.ts#L102-L132) cho `POST /api/mcp/seller`: hàm này hỗ trợ nhiều loại token (`STORE_API_KEY`, `THIRD_PARTY_TOKEN`, `MEMBER_SESSION`, `USER_API_KEY`), nên ở handler `/api/mcp/seller` nhớ kiểm tra chặt `authType === 'STORE_API_KEY'` (chỉ nhận `wcg_sk_*`).
   - Trong [`functions/services/ssrf_service.ts`](../functions/services/ssrf_service.ts): các hàm export là `isSafeExternalUrl` và `resolveAndValidateHostDns` (còn `validateOutboundHttpsUrlWithDns` nằm ở [`supplier_connector_service.ts#L283`](../functions/services/supplier_connector_service.ts#L283), và [`seller_crypto_service.ts#L458`](../functions/services/seller_crypto_service.ts#L458) đã có sẵn `safeCryptoFetch` dùng `redirect: 'manual'`). Tái dùng trực tiếp `resolveAndValidateHostDns` + `safeCryptoFetch` sẽ gọn nhất.
   - Ở **Mẫu 0**: chỉ chạy khi phiên làm việc đang sửa mảng *Chịu tải cao* (`d1_read_replica_service.ts`, `sync-lite.ts`, ...) đã hoàn thành xong hết, tránh commit dở dang giữa chừng.

---

## 3. Khuyến Nghị Bước Tiếp Theo

- Bạn có thể lưu nguyên bản **V3 (Gold Master)** này thành `docs/MASTER_PLAN_47WEB.md` (hoặc bảo mình lưu kèm bổ sung chú thích giữ `IN_SCOPE_UI_FILES` ở Chặng 0).
- Sau đó giữ nguyên thứ tự: **Xong Mẫu 0 (sạch working tree từ luồng Chịu tải cao) → Chặng 0 → Chặng 0.5 → Chặng 1 → Chặng 2 → Chặng 3**.
