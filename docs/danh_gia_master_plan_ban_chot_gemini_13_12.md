# Đánh Giá Bản Chốt `MASTER PLAN` V2 Của Gemini Cho `47-web`

> **Ngày đánh giá:** `13/12/2026`  
> **Đối tượng rà soát:** Bản `MASTER PLAN (Bản Chốt Chính Thức): Tối Ưu Harness & Chuyển Hóa Agent-First Web Cho 47-Web` (đã hiệu chỉnh sau lần phản biện thứ nhất).  
> **Phương pháp:** Đối chiếu tĩnh trực tiếp trên mã nguồn thật, `schema/d1_prod_schema.sql`, `AGENTS.md`, `GEMINI.md`, `KNOWN_ISSUES.md` và trạng thái `git status` hiện tại (không sửa code ứng dụng).

---

## 1. Kết Luận Tổng Quan: Đạt ~90% — Đã Khắc Phục Sạch Các Lỗi Lớn Của Bản V1

Bản chốt mới này **chất lượng cao và đã sửa triệt để toàn bộ các va chạm lớn** từng chỉ ra ở vòng 1:
- Cập nhật chuẩn xác ngưỡng `dist/_worker.js` thực tế (**`7.97 MiB`** ở mốc `3f8133c0`, cảnh báo `8.20 MiB`, trần cứng `10.00 MB` theo [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs)).
- Bỏ đề xuất đưa `docs/live_*.log` vào `.gitignore` -> bảo toàn trọn vẹn [`AGENTS.md`](../AGENTS.md) §14.3 và cổng [`scripts/check-release-report-integrity.mjs`](../scripts/check-release-report-integrity.mjs) (`RC-4`).
- Bổ sung **Mẫu 0 / Bước 0** chờ khóa sạch luồng *Chịu tải cao* (`ISSUE-414`), quy định chạy đủ `83` suite `--quiet` trước khi commit hoặc khi chạm `functions/services/` lõi, và bắt buộc **Chrome DevTools MCP** (`1366×768` & `390×844`, `/` và `/en/`) theo [`GEMINI.md`](../GEMINI.md) Mục 1 cho các Đợt chạm UI.
- Chốt rõ **Chế độ A — Cắt triệt để `410 Gone`** cho mảng Game/Giftcode kèm danh sách các bộ test cần đồng bộ.
- Mở rộng hợp lý Đợt 3.1 (`X402_DIRECT`): giới hạn mạng xác nhận nhanh (`BASE_USDC`, `ARB_USDC`, `BSC_USDT`) và xử lý bất đồng bộ `202 CONFIRMING_ONCHAIN` kèm `Retry-After: 3` thay vì mặc định nhả mã `< 2s`.
- **Phát hiện mới cực chuẩn ở Đợt 1.3:** Xác nhận thực tế trong mã nguồn đúng là [`functions/api/auth/login.ts#L521`](../functions/api/auth/login.ts#L521) có ghi vào bảng `security_logs` D1 và [`functions/_worker.ts#L2233`](../functions/_worker.ts#L2233) có nối `/api/admin/security-logs`, nhưng [`src/admin/modules/SecurityLogsModule.tsx#L26-L34`](../src/admin/modules/SecurityLogsModule.tsx#L26-L34) vẫn đang gọi đồng bộ `adminDataService.getSecurityLogs(filterObj)` trong RAM và ghi cứng nhãn tiếng Việt ở dòng 59–130.

---

## 2. 4 Điểm Kỹ Thuật Tinh Vi Cần Chỉnh Nhẹ Trước Khi Chạy

Nếu vá thêm 4 chi tiết khớp mã nguồn dưới đây, bản kế hoạch này có thể đưa vào thi công an toàn 100%:

| # | Mục trong Plan | Thực tế đã đối chiếu trong mã nguồn | Cách chỉnh gọn vào Bản Chốt |
| :--- | :--- | :--- | :--- |
| **1** | **Đợt 1.3 (`SecurityLogsModule.tsx`)** | API [`functions/api/admin/security-logs/index.ts#L119-L130`](../functions/api/admin/security-logs/index.ts#L119-L130) trả JSON dạng **`snake_case`** (`actor_name`, `actor_email`, `target_id`, `ip_address`, `created_at`) và đòi quyền `SECURITY_LOGS_FULL` (`L38`); còn [`SecurityLogsModule.tsx#L58-L162`](../src/admin/modules/SecurityLogsModule.tsx#L58-L162) đang đọc **`camelCase`** (`createdAt`, `actorName`, `actorEmail`, `targetId`, `ipAddress`). | Ghi chú rõ khi nối `GET /api/admin/security-logs`: phải **map `snake_case → camelCase`** (hoặc sửa cột UI đọc khớp API) và đẩy lọc `severity` / phân trang `page`/`limit` qua query API, nếu không mọi cột bảng sẽ bị trống. |
| **2** | **Đợt 2.2 / Mẫu 4 (`resolveUserAiEndpointPolicy` & `ALL_API_SCOPES`)** | [`resolveUserAiEndpointPolicy`](../functions/services/user_ai_api_service.ts#L160-L254) chỉ áp dụng cho khóa cá nhân **`wcg_ai_usr_*`** (nhánh fallback cuối ở dòng 253 trả `{ kind: 'PUBLIC' }`!). Còn `POST /api/mcp/seller` dùng **`wcg_sk_*`** ([`store_api_service.ts`](../functions/services/store_api_service.ts)), và [`ALL_API_SCOPES`](../src/admin/modules/ApiKeysModule.tsx#L283) là danh sách quyền cho **Admin** (`mission_ai_api_keys` — Rule 8), không quản lý `wcg_ai_usr_*` hay `wcg_sk_*`. | Sửa Mẫu 4 rõ ràng:<br>- Trong `resolveUserAiEndpointPolicy`: gán scope cụ thể cho `/api/mcp/buyer` (không để rơi xuống `PUBLIC` dòng 253) và **chặn cứng `FORBIDDEN`** đối với `/api/mcp/seller` (chống `wcg_ai_usr_*` đi nhầm vào endpoint seller).<br>- Tách quyền Seller (`wcg_sk_*`) ở `store_api_service.ts`; chỉ thêm vào `ALL_API_SCOPES` nếu có mở endpoint `/api/admin/mcp/*`. |
| **3** | **Đợt 1.1 (Cắt Game `410 Gone` & `direct handler import` trong test)** | Nhiều bài test cũ như [`test_admin_and_user_api_rbac.ts#L64,L83`](../scripts/tests/test_admin_and_user_api_rbac.ts#L64) và [`test_business_logic_wave3_gateways_ops.ts#L51`](../scripts/tests/test_business_logic_wave3_gateways_ops.ts#L51) đang **`import` trực tiếp handler** `functions/api/games/upload-icon.ts`, `games/[slug]/comments/[id].ts`, `admin/free-codes/index.ts` chứ không đi qua `functions/_worker.ts`. | Chốt rõ: helper kiểm tra `ENABLE_LEGACY_GAME_PORTAL` ngoài việc chặn sớm ở `_worker.ts` có đặt thêm ở handler không, và làm rõ luôn **khu vực `/api/admin/free-codes` + tab Admin FreeCodes** giữ chế độ chỉ đọc/lịch sử hay trả `410` cùng lúc để tránh sửa thiếu lúc cập nhật 4 bộ test. |
| **4** | **Đợt 2.3 & Đợt 3.1 (`reputation_score` + `ALLOWED_CRYPTO_HOSTS`)** | - Tạo shop thông thường ([`seller/index.ts#L554`](../functions/api/seller/index.ts#L554), [`seller_lifecycle_service.ts#L381`](../functions/services/seller_lifecycle_service.ts#L381)) đã truyền sẵn `SELLER_INITIAL_REPUTATION` (`75`), chỉ có 2 chỗ tạo Official Mall Store ([`d1_service.ts#L2374`](../functions/services/d1_service.ts#L2374), [`escrow_service.ts#L84`](../functions/services/escrow_service.ts#L84)) chưa truyền.<br>- [`seller_crypto_service.ts#L24-L31`](../functions/services/seller_crypto_service.ts#L24-L31) đang khóa `CryptoGatewayProvider = 'NOWPAYMENTS' | 'OXAPAY' | 'BINANCE_PAY'` và `ALLOWED_CRYPTO_HOSTS` chỉ gồm 4 host của 3 hãng này. | Ghi rõ ở Đợt 3.1: phải mở rộng kiểu `CryptoGatewayProvider` thêm `'X402_DIRECT'`, bỏ yêu cầu `ipn_secret_encrypted`/`api_key_encrypted` bắt buộc cho provider này, và thêm allowlist host RPC HTTPS chính thức qua [`ssrf_service.ts`](../functions/services/ssrf_service.ts) (`redirect: 'manual'`). |

---

## 3. Lưu Ý Về Hiện Trạng Working Tree (Mẫu 0)

Kiểm tra `git status --short` tại thời điểm `13/12/2026` ghi nhận đang có các tệp chưa commit:
- Luồng chịu tải cao: `functions/_worker.ts`, `functions/api/sync-lite.ts`, `functions/services/cache_service.ts`, `package.json`, `functions/services/d1_read_replica_service.ts`, `scripts/tests/test_high_traffic_resilience.ts`.
- Tài liệu & quy tắc đã cập nhật trong phiên: `GEMINI.md`, `docs/bao_cao_harness_47web_13_12.md`, `docs/ke_hoach_chiu_tai_cao_47web_13_12.md`, `docs/danh_gia_master_plan_gemini_13_12.md`.

**Khuyến nghị:** Sau khi chốt xong luồng chịu tải cao và working tree sạch, chỉ cần cập nhật 4 điểm nhỏ ở Mục 2 vào rồi lưu làm `docs/MASTER_PLAN_47WEB.md` để chạy tuần tự từng Đợt.
