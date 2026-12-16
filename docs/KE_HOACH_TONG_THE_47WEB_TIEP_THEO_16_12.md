# KẾ HOẠCH TỔNG THỂ HOÀN CHỈNH `47-WEB` — GIAI ĐOẠN TIẾP THEO (16/12/2026)

> **Dự án:** `trduck19-netizen/47-web` (*Pine Universal Mall* — `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin`)  
> **Mốc nền thực tế (`HEAD 4051bb87`):** Đã hoàn tất 100% Chịu tải cao Pha 1 (`$0`), Master Plan Chặng `0 → 6`, Chặng `7` Pha A & Pha B, 6 ngôn ngữ toàn diện (`i18n-baseline = 0`), và Discord Sales Bot Dual-Mode (`Migration 0106`, `Suite #106`).  
> **Phạm vi hợp nhất của bản kế hoạch này:** Gom toàn bộ các hạng mục còn tồn đọng và yêu cầu mới nhất thành **1 lộ trình duy nhất, chạy nối tiếp từ mốc `HEAD 4051bb87`**:
> - **Đợt P0 (Khẩn cấp — `Migration 0107` & `Suite #107`):** Vá lỗi copy khóa API Gian hàng (`raw_key` Tạo & Xoay khóa) + thêm khung Copy Cấu Hình MCP 1 chạm (`/api/mcp/seller`) + **Giới hạn thiết bị truy cập mặc định = `1` (linh hoạt điều chỉnh `1..50`)** cho toàn bộ kết nối MCP & API (cả `user_ai_api_keys` lẫn `seller_api_keys`).
> - **Chặng 8 (`Migration 0108` & `Suite #108`):** Hệ thống Cổng Thanh Toán QR Đa Quốc Gia (`4-Engine Universal A2A QR Core` — trọn bộ bản chốt `v1.2 Final Gold Master`, 5 nhịp).
> - **Chặng 9 (`CI/CD & Auto-Rollback`):** Vá 5 bẫy CI, bỏ deploy trùng 2 lần, bổ sung kiểm thử `401` & tự lùi Pages khi hậu kiểm lỗi.
> - **Chặng 10 (`Mở rộng & Tối ưu dài hạn`):** Tách file lớn & giảm nợ TypeScript (`10A`), Hệ thống Auto-Shop + Bot Telegram săn nguồn hàng API (`10B`), và Nâng cấp hạ tầng Cloudflare trả phí theo Rule 15 (`10C`).

---

## Khung Ước Lượng Thời Gian & Gợi Ý Tối Ưu (Rule 7)

| Giai đoạn | Thời gian dự kiến | Gợi ý Model & Lệnh bổ trợ |
| :--- | :---: | :--- |
| **Đợt P0** (Vá `raw_key` + Copy MCP + Giới hạn `1` thiết bị linh hoạt + `0107` + CDP) | `30–45 phút` | `High / Pro` (chạm D1 `0107` + `store_api_service.ts` + `user_ai_api_service.ts` + UI 6 ngôn ngữ) |
| **Chặng 8 — Universal QR Core (`5` nhịp: `8.1 → 8.5`)** | `20–35 phút / nhịp` *(tổng `1.5–2.5 giờ`)* | `High / Pro` cho Nhịp `8.1–8.3` (SQL, BigInt FX, `settleDirectGatewayOrders`, bảo mật Webhook); dùng `/compact` giữa Nhịp `8.3` và `8.4`, hoặc `/goal` cho từng nhịp |
| **Chặng 9 — Cứng hóa CI/CD & Auto-Rollback (`2` nhịp)** | `30–45 phút` | `High / Pro` (chỉ chạy sau khi bạn xác nhận trạng thái Secrets trên tab GitHub Actions) |
| **Chặng 10A/10B** (Tách file lớn / Auto-Shop Bot) | `45–90 phút / đợt` | Tách từng đợt nhỏ riêng, luôn giữ `DIRTY_FILES=0` trước khi mở đợt mới |
| **Chặng 10C** (Billing Pha 2–3: Workers Paid, R2, AI, Vectorize) | `20–40 phút` | **Dừng hỏi xác nhận Billing (Rule 15)** trước khi bật bất kỳ binding trả phí nào |

---

## 0. Bảng Quyết Định Đã Tự Chốt (`Auto-Grill` — Rule 8)

| Quyết định | Phương án Đề cử đã tự chốt | Lý do (1 dòng) |
| :--- | :--- | :--- |
| **Thứ tự ưu tiên chạy** | **P0 (Vá API Key + Copy MCP) → Chặng 8 (Universal QR `5` nhịp) → Chặng 9 (CI/CD) → Chặng 10** | P0 đang là lỗi live nhìn thấy ngay trên UI Seller và chặn việc lấy `wcg_sk_*` gắn MCP; sửa xong trong 20 phút rồi làm Chặng 8 sạch sẽ. |
| **Chống xung đột nhánh & số thứ tự** | Khóa cứng **`Migration 0107`** & **`Suite #107`** cho Đợt P0 (Device Limit); **`Migration 0108`** & **`Suite #108`** cho Chặng 8 (Universal QR) | `Migration 0106` & `Suite #106` (Discord Bot) đã lên `main` ở `7ac4206b`; đánh số tuần tự tuyệt đối không va chạm. |
| **Giới hạn thiết bị MCP / API** | Mặc định ban đầu **`max_devices = 1`** cho mọi khóa mới (cả Buyer `user_ai_api_keys` & Seller `seller_api_keys`), cho phép người dùng linh hoạt chỉnh `1..50` + quản lý/gỡ thiết bị | Khóa chống chia sẻ lậu ngay từ lúc tạo; giữ nguyên số `max_devices` các khóa cũ đã tồn tại trong D1 để không làm gãy người dùng cũ; chặn khóa `wcg_sk_*` tự nâng hạn mức (`403 INTERACTIVE_SESSION_REQUIRED`). |
| **Động cơ thanh toán QR quốc tế** | Chốt **4 Engine (`LOCAL_EMVCO`, `API_DYNAMIC_QR`, `BALANCE_WEBHOOK`, `SLIP_OCR`)** ở Pha 1; tách OAuth2/RSA (`AIRWALLEX`, `ABA_PAYWAY`, `SETU_UPI`) sang Chặng 10A | `0` package `npm` mới, giữ tăng trưởng `dist/_worker.js <= 45 KB` (hiện `6.99 MiB`, trần cảnh báo `8.20 MiB`), không tạo adapter nửa vời chưa test sandbox. |
| **Sổ cái & Quyết toán Chặng 8** | Bảo toàn 100% 4 bảng cổng cũ + sổ cái `INTEGER CORE (1:1 VND)`; chốt đơn bắt buộc qua `settleDirectGatewayOrders(..., 'DIRECT_UNIVERSAL_QR')` | Giữ nguyên giao mã 0s, Liveness ECDSA, R2 File Grant, Remote MCP 2 pha, Affiliate 3 bên, hàng vật lý 168h, ROAS & Bounty. |
| **Phân vùng Anti-Replay & Webhook** | URL đơn trị `/api/webhooks/qr/:slug/seller/:sellerId`; namespace `'THAI_SLIP_OCR'` (toàn sàn), `'PAYOS'|...` (toàn sàn), `'CUSTOM:<gateway_id>'` (theo cổng) | 1 shop bật cả `MOOTA` + `VMQ` không nhập nhằng URL; 2 shop tự host `VMQ` không đụng ID `1, 2, 3`; biên lai Thái không nộp chéo được giữa EasySlip ↔ SlipOK. |
| **Kiểm soát Chi phí Cloudflare** | Toàn bộ **P0 + Chặng 8 + Chặng 9 + Chặng 10A/10B** chạy ở mức **`$0`**; mọi mục trả phí gom riêng vào **Chặng 10C** | Tuân thủ tuyệt đối **Rule 15** — không bao giờ tự ý bật Billing/binding trả phí. |

---

## 1. Hiện Trạng Đã Xong & Mốc Nền Thực Tế (`HEAD 4051bb87` — Rule 19)

### Đã hoàn thành trên `main` (KHÔNG làm lại)
- **Chịu tải cao Pha 1 (`$0`):** Single-Flight `/api/sync-lite`, D1 Read Replica, giảm polling nhàn rỗi, debounce Order-Epoch.
- **Master Plan Chặng `0 → 6`:** Harness `--quiet`, đóng cổng Game/Code `410`, nối thật `SecurityLogsModule`, khóa `wcg_sk_*`, UCP/`llms.txt`/Buyer+Seller+Per-Shop MCP, `X402_DIRECT`, Liveness ECDSA, Auto-RFQ, Thuê giờ, Remote MCP + Starter, R2 File Delivery (`0099`), License/SLA `seller_disputes` (`0100`), Hybrid Search (`0101`), Agent HITL (`0102`), và `EXTERNAL_LINK` (`0094`).
- **Chặng 7 Pha A & Pha B:** Bounty Board (`0095`), Trials 15MB (`0103`), Multi-format Bundle + Web Push (`0104`), Seller Pro SaaS (`0105`).
- **6 ngôn ngữ toàn diện (Waves 1–4A):** `i18n-baseline = 0`, `6.944` khóa dịch x 6 ngôn ngữ (`vi, en, zh, th, lo, ru`).
- **Discord Sales Bot Dual-Mode:** `7ac4206b` / `4051bb87` (`Migration 0106`, `Suite #106`).

### Thông số hạ tầng hiện tại cần giữ vững
| Hạng mục | Số liệu thực tế tại `HEAD 4051bb87` | Ràng buộc bắt buộc |
| :--- | :--- | :--- |
| **`dist/_worker.js`** | `7.329.697 bytes` (`6.99 MiB` raw / `1.71 MiB` gzip) | Cảnh báo `8.20 MiB` raw (còn `1.21 MiB`), trần cứng `10.00 MiB` raw; Workers Free `3.00 MiB` gzip (còn `1.29 MiB`). |
| **Test / TS / i18n** | `106/106` suites PASS · `tsc-baseline = 1.224` · `i18n-baseline = 0` | Giữ `i18n-baseline = 0`, `tsc` không tăng (`<= 1.224`), `ALL_SELLER_TABS.length === 17`. |
| **Cổng thanh toán cũ** | `seller_sepay_configs`, `seller_momo_config`, `seller_crypto_config`, `seller_alipay_config` | Bảo toàn `100%`, không sửa/xóa bảng cũ; tái sử dụng `encryptGatewaySecret` (`MARKETPLACE_CODE_KEY`, `seller_gateway_shared.ts#L216-268`). |
| **SSOT EMVCo & QR** | `marketplace_service.ts#L2280-2376` (`crc16Ccitt`, `tlv`, `BANK_BIN_MAP`, `generateVietQrPayload`) & `ProductCheckoutModal.tsx#L43` (`import QRCode from 'qrcode'`) | Xuất `export` 3 hàm/map từ `marketplace_service.ts` làm SSOT; dùng `qrcode` sẵn có ở cả `ProductCheckoutModal.tsx` & `CartDrawerModal.tsx`. |

---

## 2. Tiêu Chí Nghiệm Thu (`Definition of Done`) & Vùng Cấm (`Non-Goals`)

### Tiêu chí xong đo được (`DoD`)
1. **Đợt P0 (`Migration 0107` & `Suite #107`):** Tạo khóa & Xoay khóa trên `/seller#/api-keys` hiển thị đầy đủ chuỗi `wcg_sk_...`, copy thành công (không copy `undefined`), có khung copy JSON cấu hình `/api/mcp/seller` (kèm gợi ý `X-Device-Id`); mọi khóa API/MCP tạo mới (cả Buyer `user_ai_api_keys` và Seller `seller_api_keys`) mặc định **`max_devices = 1`**, chặn HTTP `403 DEVICE_LIMIT_EXCEEDED` khi thiết bị thứ 2 kết nối vượt hạn mức, cho phép khách/chủ shop linh hoạt chỉnh `max_devices` (`1..50`) + xem/chặn/gỡ thiết bị qua phiên Web tương tác; đủ Bộ 3 Đồng Bộ D1 `0107`, `107/107` suites PASS, `check:i18n = 0`, `check:locale-parity = 0`, `check:rule10 = 0`, `tsc:ratchet <= 1.224` và Chrome DevTools MCP (`1366×768`, `390×844`, `/` & `/en/`) PASS.
2. **Chặng 8 (Universal QR `Migration 0108` & `Suite #108`):** Đủ Bộ 3 Đồng Bộ D1 (`0108_*.sql` + `d1_prod_schema.sql` + `verify-and-apply-d1-migrations.mjs`), đủ `108/108` test suites PASS, `check-lean-budgets.cjs` PASS (`dist/_worker.js` tăng `<= 45 KB` raw), `check:i18n = 0`, `check:locale-parity = 0`, `check:rule10 = 0`, `tsc:ratchet <= 1.224`, Chrome DevTools MCP PASS trên cả `ProductCheckoutModal` & `CartDrawerModal`.
3. **Chặng 9 (CI/CD):** CI build đủ biến `VITE_*`, `verify-pages-release.mjs` chạy xanh phép thử `401` (`auth_me_unauth`) không lệch 7/8 ký tự build ID, đủ cổng kiểm tra trên CI, có auto-rollback 2 site Pages khi hậu kiểm lỗi, và bỏ deploy trùng 2 lần.

### Vùng Cấm — KHÔNG LÀM (`Non-Goals`)
- **KHÔNG** cài thêm package `npm` cho Chặng 8 (không cài SDK ngân hàng, không cài thư viện QR mới).
- **KHÔNG** ghi số ngoại tệ vào `price_core` / `total_amount` / `price_paid` của 6 bảng đơn hàng/sản phẩm gốc.
- **KHÔNG** thay đổi số lượng tab cấp 1 của Seller Portal (`ALL_SELLER_TABS.length === 17`).
- **KHÔNG** tự ý bật gói Cloudflare tính phí (`Workers Paid`, `R2`, `Vectorize`, `Workers AI`, `Queues`) nếu chưa có xác nhận của chủ dự án (**Rule 15**).
- **KHÔNG** tự cắt tag `v*` hay chạy `npm run release` khi chưa có lệnh **"chốt bản mới"**; **KHÔNG** chạy lệnh Git phá hủy (`reset --hard`, `clean -fd`, `push --force`).

---

## 3. Kết Quả 3 Vòng Phản Biện Đa Góc Nhìn (Rule 8)

### Vòng 1 — Kiến trúc, CSDL D1 & Bảo mật
1. **Va chạm thứ tự P0 vs Chặng 8 vs Chặng 9:** Nếu chạy Chặng 9 (đổi quy trình deploy về CI) trước khi kiểm tra Secrets trên GitHub Actions có thể kẹt phát hành các bản vá P0 & Chặng 8 → **Chốt:** làm **P0 → Chặng 8** theo quy trình kiểm chứng 8 cổng ổn định hiện tại, sau đó mới chuyển sang **Chặng 9**.
2. **Toàn vẹn D1 & Chống lỗi SQLite:** Migration `0107` (P0 Device Limit) dùng `ALTER TABLE seller_api_keys ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 1` + tạo mới bảng `seller_api_key_devices` (tách riêng `CREATE INDEX` theo `ISSUE-410`); Migration `0108` (Chặng 8 Universal QR) đã chạy kiểm chứng trực tiếp trên `node:sqlite` (**`SQLITE_DDL_V1_2: PASS`**) với `preset_code TEXT NOT NULL DEFAULT ''`, ràng buộc `CHECK`, timestamps `TEXT` ISO-8601 UTC, và Partial Unique Index cho `EXACT_AMOUNT_ONLY`.
3. **Khóa bảo mật toàn tuyến:** P0 khóa nút Copy khi rỗng, khóa cứng `wcg_sk_*` không được tự gọi API nâng `max_devices` hoặc tự gỡ chặn thiết bị (`403 INTERACTIVE_SESSION_REQUIRED`), đồng thời tự động gợi ý `X-Device-Id` trong cấu hình MCP để không bị tính nhầm thành thiết bị mới khi đổi Wi-Fi/IP động; Chặng 8 chặn `wcg_sk_*` trên `qr-gateways` (`store_api_service.ts#L250, L628`), ép `ALLOWED_UNIVERSAL_QR_HOSTS` + `isSafeExternalUrl()` + `redirect: 'manual'` + `AbortSignal.timeout(10000)`, thêm `admin_locked` + `security_logs`, dùng pure-TS `md5Hex()` cho `VMQ`, và phòng tuyến RAM `60s` (`429`, `0` D1 read/write).

### Vòng 2 — Giao diện (`1366×768` & `390×844`), Song ngữ & Ca biên
1. **Lỗi UI thật đang diễn ra (P0):** `SellerCenterView.tsx#L1209` (`data.raw_key`) và `L1252` (`data.raw_key` + `data.key.name`) lệch với Backend `data.key.raw_key` và `data.new_key.raw_key` → gây ô rỗng & lỗi `TypeError` khi Xoay khóa. Vá ở cả Frontend lẫn bổ sung `raw_key` top-level tương thích ngược ở Backend giúp an toàn tuyệt đối kể cả khi trình duyệt còn cache bundle cũ.
2. **Ca biên thanh toán đa shop & Mobile:** Đồng bộ thanh toán QR trên cả `ProductCheckoutModal.tsx` lẫn `CartDrawerModal.tsx` (qua 1 component dùng chung `qrcode`), hỗ trợ nút Copy 1 chạm (STK/ID, số tiền chính xác, `payment_memo_code`), nổi bật phần đuôi lẻ khi `EXACT_AMOUNT_ONLY`, nhận `slip_payload` text (~150B) hoặc `multipart <= 1 MiB` cho Thái Lan, và giữ `i18n-baseline = 0` trên đủ 6 ngôn ngữ.

### Vòng 3 — Hậu vá, Lát cắt mẫu (`Vertical Slice`) & Hoàn tác (`Rollback`)
1. **Lát cắt mẫu sớm (`Vertical Slice`):**
   - **P0:** Sửa 3 file (`SellerCenterView.tsx`, `api-keys/index.ts`, `api-keys/[id].ts`) → test ngay bằng unit test + Chrome DevTools MCP tạo & xoay khóa thử trên dữ liệu `__TEST_VERIFY__` (xóa sạch trong `finally`).
   - **Chặng 8:** Chạy theo đúng 5 nhịp cắt lớp dọc: `8.1` (DDL `0107` + FX BigInt) → `8.2` (EMVCo SSOT + Core Service) → `8.3` (Routing + `settleDirectGatewayOrders` + Webhook `:slug`) → `8.4` (UI 17 tab + 2 Checkout Modal + Bot + 6 locales) → `8.5` (`Suite #107` + Full Gates).
2. **Chiến lược hoàn tác (`Rollback`):**
   - Mỗi đợt/nhịp commit nguyên tử trên `main` sạch (`DIRTY_FILES=0`) → hoàn tác sạch bằng `git revert <commit_sha>` + redeploy Pages qua `scripts/deploy-all.mjs` (hoặc CI).
   - Migration `0107` & `0108` đều chỉ **thêm cột có `DEFAULT` hoặc tạo bảng mới độc lập** (`CREATE TABLE IF NOT EXISTS ...`), không sửa/xóa cột cũ → nếu rollback code Pages, toàn bộ hệ thống cũ vẫn chạy nguyên vẹn `100%`.

---

## 4. Lộ Trình Thực Thi Tổng Thể

```mermaid
flowchart TB
    P0["ĐỢT P0 (Khẩn cấp — Migration 0107 / Suite #107): Vá raw_key + Copy MCP + Giới hạn 1 thiết bị (linh hoạt 1..50)"]
    P0 --> Q1["Chặng 8 — Nhịp 1/5: Migration 0108 (Bộ 3 D1) + fx_rate_service BigInt 60s + Admin FX"]
    Q1 --> Q2["Chặng 8 — Nhịp 2/5: Export SSOT EMVCo (8 chuẩn) + Universal QR Service (4 Engine)"]
    Q2 --> Q3["Chặng 8 — Nhịp 3/5: Routing _worker + settleDirectGatewayOrders + wcg_sk_* + Webhook :slug"]
    Q3 --> Q4["Chặng 8 — Nhịp 4/5: UI Seller (17 tabs) + Checkout & CartDrawer + Bot + 6 ngôn ngữ + CDP"]
    Q4 --> Q5["Chặng 8 — Nhịp 5/5: Test Suite #108 + Nghiệm thu Full Gold Master Gates"]
    Q5 --> C9["Chặng 9 (2 nhịp): Vá 5 bẫy CI/CD + Auto-Rollback Pages + Bỏ deploy 2 lần"]
    C9 --> C10A["Chặng 10A ($0): Tách file lớn, giảm nợ TS, Universal QR Pha 2 (Airwallex/ABA/Setu/Lào)"]
    C9 --> C10B["Chặng 10B ($0): Hệ thống Auto-Shop + Bot Telegram săn nguồn hàng API -> /api/mcp/seller"]
    C9 --> C10C["Chặng 10C (Rule 15 — Chờ xác nhận Billing): Workers Paid $5 + R2 + Vectorize + AI + Queues"]
```

---

## 5. Đặc Tả Kỹ Thuật Chi Tiết Các Phần Mới

### 5.1. Đợt P0 — Vá Lỗi Copy Khóa API (`raw_key`), Khung Copy MCP 1 Chạm & Giới Hạn Thiết Bị Mặc Định = `1` (`Migration 0107` / `Suite #107`)
- **Nguyên nhân gốc đã xác minh:**
  - `functions/api/seller/api-keys/index.ts` (`L149-157`) trả `{ success: true, key: { ..., raw_key } }`, còn `src/components/seller/SellerCenterView.tsx` (`L1209`) đọc `data.raw_key` → `undefined`.
  - `functions/api/seller/api-keys/[id].ts` (`L142-150`) trả `{ success: true, new_key: { ..., raw_key, name } }`, còn `SellerCenterView.tsx` (`L1252`) đọc `data.raw_key` và `data.key.name` → văng `TypeError`.
  - **Hiện trạng giới hạn thiết bị:**
    - Khóa AI cá nhân (`user_ai_api_keys` — dùng cho Buyer API, `/api/mcp/buyer`, `/api/mcp/stores/:slug`) **đã có sẵn** bảng `user_ai_api_devices` và cơ chế chặn tại `functions/services/user_ai_api_service.ts` (`L402-475`) + UI `src/components/UserAiKeysManager.tsx`, nhưng mặc định đang là **`3`** (`schema/d1_prod_schema.sql#L2667`, `user/ai-keys/index.ts#L234`, `[id].ts#L176`, `user_ai_api_service.ts#L455`, 6 file `src/locales/*.json#L1719`, `termsOfServiceData.ts#L482, L489`).
    - Khóa API Gian hàng (`seller_api_keys` — `wcg_sk_*` dùng cho Seller REST API & `/api/mcp/seller`) **chưa có cột `max_devices` và chưa có bảng `seller_api_key_devices`** (`store_api_service.ts` chưa kiểm tra thiết bị).
- **Thiết kế sửa trọn gói:**
  1. **Migration `0107` (`functions/migrations/0107_api_key_device_limit_v1.sql` — đủ Bộ 3 Đồng Bộ D1):**
     ```sql
     ALTER TABLE seller_api_keys ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 1;
     CREATE TABLE IF NOT EXISTS seller_api_key_devices (
       id TEXT PRIMARY KEY,
       key_id TEXT NOT NULL,
       seller_id TEXT NOT NULL,
       ip_address TEXT NOT NULL,
       device_id TEXT NOT NULL DEFAULT '',
       first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
       last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
       is_blocked INTEGER NOT NULL DEFAULT 0
     );
     CREATE INDEX IF NOT EXISTS idx_sak_dev_key ON seller_api_key_devices(key_id);
     CREATE INDEX IF NOT EXISTS idx_sak_dev_key_ip_dev ON seller_api_key_devices(key_id, ip_address, device_id);
     ```
  2. **Chuẩn hóa mặc định `max_devices = 1` (linh hoạt chỉnh `1..50`) cho Khóa AI Cá Nhân (`user_ai_api_keys`):**
     - Đổi mặc định tạo mới & fallback từ `3 → 1` tại `functions/api/user/ai-keys/index.ts#L234` (kẹp `1..50`), `functions/api/user/ai-keys/[id].ts#L176` (kẹp `1..50`), `functions/services/user_ai_api_service.ts#L455`, `src/components/UserAiKeysManager.tsx` (`formMaxDevices = 1`, `L289`, `L1485`), 6 file `src/locales/*.json#L1719` và `src/data/termsOfServiceData.ts#L482, L489`. Giữ nguyên `max_devices` của các khóa cũ đã lưu trong D1.
  3. **Áp dụng giới hạn thiết bị `max_devices` (`default = 1`, chỉnh linh hoạt `1..50`) cho Khóa Gian Hàng (`seller_api_keys` & `/api/mcp/seller`):**
     - Trong `verifyStoreApiAccess()` (`functions/services/store_api_service.ts#L174-215`): đọc `X-Device-Id` (ưu tiên; fallback `dev_${sha256(ua).slice(0,16)}`) + `clientIp`, đối chiếu `seller_api_key_devices` (tương tự `user_ai_api_service.ts#L402-475`: nếu trùng `device_id` hoặc `ip_address` thì cập nhật `last_seen_at`, nếu bị `is_blocked = 1` trả `403 DEVICE_BLOCKED`, nếu thiết bị mới vượt `max_devices` thì trả `403 DEVICE_LIMIT_EXCEEDED` + ghi `security_logs`).
     - Tại `functions/api/seller/api-keys/index.ts` (Create: nhận `max_devices`, mặc định `1`, kẹp `1..50`, trả kèm `connected_devices: 0`, `max_devices`, và bổ sung `raw_key` top-level) & `[id].ts` (Rotate: kế thừa `oldKey.max_devices || 1`, trả thêm `raw_key` top-level; thêm `PATCH /api/seller/api-keys/:id` để chủ shop chỉnh `max_devices` `1..50`).
     - Thêm endpoint quản lý thiết bị `GET/PUT/DELETE /api/seller/api-keys/:id/devices` (xem danh sách thiết bị đang gắn, chặn/bỏ chặn, gỡ slot thiết bị để đổi máy; đăng ký tường minh trước catch-all `/api*` 404 và khóa cứng `wcg_sk_*` trả `403 INTERACTIVE_SESSION_REQUIRED`).
  4. **Frontend (`src/components/seller/SellerCenterView.tsx` — giữ cứng `ALL_SELLER_TABS.length === 17`):**
     - Sửa `handleCreateApiKey` (`L1209`) đọc `data?.key?.raw_key || data?.raw_key`, sửa `handleRotateApiKey` (`L1252`) đọc `data?.new_key?.raw_key || data?.key?.raw_key || data?.raw_key` + `data?.new_key?.name || data?.key?.name || keyName`. Khóa nút Copy khi rỗng, dùng `await navigator.clipboard.writeText(...)` có fallback chỉ bật `setCopiedKey(true)` khi thành công.
     - Thêm ô chọn **`max_devices` (mặc định `1`, cho phép chỉnh `1..50`)** trong modal Tạo khóa + nút chỉnh nhanh `max_devices` & modal xem/gỡ thiết bị (`connected_devices / max_devices`) trên bảng danh sách khóa.
     - Nhúng khung **"Kết nối MCP cho Antigravity / Gemini CLI (`/api/mcp/seller`)"** ngay trong tab `Khóa API Gian Hàng` (kèm sẵn header `"X-Device-Id": "my-device-1"` trong JSON mẫu để không bị nhảy slot khi đổi IP Wi-Fi/4G, và nút Copy JSON MCP kèm khóa vừa tạo ngay trong modal Create/Rotate). Khai báo đủ 6 ngôn ngữ `src/locales/*.json`.

### 5.2. Chặng 8 — Đặc Tả SQL Chuẩn `functions/migrations/0108_universal_qr_payment_core_v1.sql` (`SQLITE_DDL: PASS`)

```sql
-- Migration 0108: Universal 4-Engine Non-Custodial QR Payment Core (v1.2 Final)
-- Verified PASS on node:sqlite & Cloudflare D1 (ISSUE-410 compliant, ISO-8601 UTC TEXT timestamps)

CREATE TABLE IF NOT EXISTS seller_qr_gateways (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  shop_id TEXT,
  provider_code TEXT NOT NULL,
  preset_code TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL CHECK (engine_type IN ('LOCAL_EMVCO', 'API_DYNAMIC_QR', 'BALANCE_WEBHOOK', 'SLIP_OCR')),
  display_label TEXT NOT NULL,
  settlement_currency TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'MEMO_AND_AMOUNT' CHECK (match_mode IN ('MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY', 'API_ORDER_ID', 'SLIP_OCR_VERIFY', 'MANUAL_CONFIRM')),
  public_account_json TEXT NOT NULL DEFAULT '{}',
  credentials_encrypted TEXT,
  webhook_secret_hash TEXT,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
  admin_lock_reason TEXT,
  priority_order INTEGER NOT NULL DEFAULT 100,
  last_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((provider_code = 'CUSTOM_WEBHOOK' AND length(preset_code) > 0) OR (provider_code <> 'CUSTOM_WEBHOOK' AND preset_code = '')),
  UNIQUE(seller_id, provider_code, preset_code)
);

CREATE INDEX IF NOT EXISTS idx_seller_qr_gateways_active
  ON seller_qr_gateways(seller_id, is_enabled, admin_locked, priority_order);

CREATE TABLE IF NOT EXISTS seller_qr_payment_intents (
  id TEXT PRIMARY KEY,
  parent_order_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  order_ids_json TEXT NOT NULL,
  gateway_id TEXT NOT NULL,
  provider_code TEXT NOT NULL,
  preset_code TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL,
  match_mode TEXT NOT NULL,
  amount_core INTEGER NOT NULL CHECK (amount_core > 0),
  settlement_currency TEXT NOT NULL,
  currency_exponent INTEGER NOT NULL CHECK (currency_exponent IN (0, 2)),
  fx_vnd_per_unit_snapshot REAL NOT NULL CHECK (fx_vnd_per_unit_snapshot > 0),
  fx_spread_pct_snapshot REAL NOT NULL DEFAULT 0,
  base_minor_amount INTEGER NOT NULL CHECK (base_minor_amount > 0),
  unique_suffix_minor INTEGER NOT NULL DEFAULT 0 CHECK (unique_suffix_minor >= 0),
  payable_minor_amount INTEGER NOT NULL CHECK (payable_minor_amount > 0),
  paid_minor_amount INTEGER NOT NULL DEFAULT 0,
  payment_memo_code TEXT NOT NULL UNIQUE,
  external_intent_id TEXT,
  qr_payload TEXT,
  qr_image_url TEXT,
  checkout_url TEXT,
  buyer_proof_ref TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'UNDERPAID', 'EXPIRED', 'LATE_PAID_REVIEW', 'CANCELLED', 'MANUAL_REVIEW')),
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_qr_intents_parent_payee
  ON seller_qr_payment_intents(parent_order_id, seller_id, status);

CREATE INDEX IF NOT EXISTS idx_qr_intents_memo_lookup
  ON seller_qr_payment_intents(seller_id, payment_memo_code, status);

CREATE INDEX IF NOT EXISTS idx_qr_intents_external_id
  ON seller_qr_payment_intents(seller_id, provider_code, external_intent_id);

CREATE INDEX IF NOT EXISTS idx_qr_intents_expiry
  ON seller_qr_payment_intents(status, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_intents_pending_exact_amt
  ON seller_qr_payment_intents(seller_id, settlement_currency, payable_minor_amount)
  WHERE status = 'PENDING' AND match_mode = 'EXACT_AMOUNT_ONLY';

CREATE TABLE IF NOT EXISTS seller_qr_webhook_events (
  id TEXT PRIMARY KEY,
  provider_code TEXT NOT NULL, -- 'THAI_SLIP_OCR' (EasySlip & SlipOK), 'PAYOS'|'OPENPIX'|'HITPAY'|'CASSO', hoặc 'CUSTOM:<gateway_id>'
  external_tx_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  intent_id TEXT,
  received_minor_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  process_result TEXT NOT NULL,
  payload_digest_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(provider_code, external_tx_id)
);

CREATE INDEX IF NOT EXISTS idx_qr_webhook_events_seller
  ON seller_qr_webhook_events(seller_id, created_at);
```

### 5.3. Công Thức `BigInt` Quy Đổi `CORE → minor_units` & Allowlist Outbound (Chặng 8)
- **Số học `BigInt` (`fx_rate_service.ts`, RAM cache `60_000 ms`, xóa cache khi `saveFxRates()`):**
  - `numerator = BigInt(amountCore) * (10_000n + spreadBps) * expFactor * 1_000_000n`
  - `denominator = BigInt(Math.round(vndPerUnit * 1_000_000)) * 10_000n`
  - `minor = Number((numerator + denominator - 1n) / denominator)` (`expFactor = exponent === 2 ? 100n : 1n`).
  - 21 đồng tiền: `exponent = 0` (`VND, IDR, KRW, JPY, KHR`); `exponent = 2` (`USD, CNY, THB, BRL, SGD, MYR, PHP, TWD, HKD, EUR, GBP, CHF, PLN, TRY, INR, RUB`), kèm `FX_SANITY_BOUNDS` min/max.
- **`ALLOWED_UNIVERSAL_QR_HOSTS` (Pha 1, qua `isSafeExternalUrl()`, `redirect: 'manual'`, `AbortSignal.timeout(10000)`):**
  - `api-merchant.payos.vn`, `api.openpix.com.br`, `api.hit-pay.com` (+ `api.sandbox.hit-pay.com` khi `sandbox_mode = true`), `developer.easyslip.com`, `api.slipok.com`.
- **Phân vùng chống phát lại (`seller_qr_webhook_events.provider_code`):**
  1. `'THAI_SLIP_OCR'` chung cho `EASYSLIP` & `SLIPOK` (khóa toàn sàn).
  2. `'PAYOS' | 'OPENPIX' | 'HITPAY' | 'CASSO'` (khóa toàn sàn).
  3. `'CUSTOM:' + gateway.id` cho `CUSTOM_WEBHOOK` (chống đụng mã GD tự tăng `1, 2, 3` giữa 2 server `VMQ` tự host của 2 shop khác nhau).

### 5.4. Chặng 9 — 5 Điều Kiện Cứng Hóa CI/CD & Auto-Rollback Pages (từ `docs/danh_gia_quy_trinh_ci_cd_14_12.md`)
1. Xác nhận 3 secret Cloudflare (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) & lịch sử chạy `ci-deploy-pages.yml` trên GitHub Actions.
2. Truyền đủ `VITE_TURNSTILE_SITE_KEY` và `VITE_GOOGLE_CLIENT_ID` vào bước `npm run build -- --require-clean` trên `.github/workflows/ci-deploy-pages.yml`.
3. Vá `scripts/verify-pages-release.mjs` (`L36` bỏ cắt cứng `.slice(0, 7)` lệch `8` ký tự `git rev-parse --short HEAD`, bổ sung retry cho propagation CDN edge), rồi gọi chính thức trong CI để chạy phép thử `401` (`auth_me_unauth`).
4. Bổ sung các cổng còn thiếu (`tsc:ratchet`, `check:i18n`, `check:locale-parity`, `check:guardrails`, `check:report-integrity`) vào job `test-and-build` của CI.
5. Lưu `previous_deployment_id` của cả `universal-mall-shop` và `admin-universal-mall` trước khi deploy → nếu bước hậu kiểm thất bại thì tự động rollback cả 2 site Pages (kèm cảnh báo rõ *"Pages đã lùi, D1/Workers giữ bản mới"*), sau đó mới cập nhật `AGENTS.md` §6 để AI chỉ `git push` cho CI deploy (giữ `deploy:all` cho trường hợp khẩn cấp).

---

## 6. Bộ Mẫu Prompt Copy-Paste Giao Việc Cho Anti (Chạy Từng Đợt, `DIRTY_FILES=0`)

### Mẫu P0 — Khẩn Cấp (`Migration 0107` / `Suite #107`): Vá Lỗi Copy Khóa API (`raw_key`), Copy MCP 1 Chạm & Giới Hạn Thiết Bị Mặc Định `1` (Linh Hoạt `1..50`)
```text
[ĐỢT P0 - VÁ COPY RAW_KEY, COPY MCP 1 CHẠM & GIỚI HẠN THIẾT BỊ MẶC ĐỊNH 1 (MIGRATION 0107, SUITE #107)]
Xác nhận `git status --short` sạch (`DIRTY_FILES=0`), đọc `docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md` (Mục 5.1) và triển khai:

1. Bộ 3 Đồng Bộ D1 cho Migration `0107`:
   - Tạo `functions/migrations/0107_api_key_device_limit_v1.sql`: `ALTER TABLE seller_api_keys ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 1;` + tạo bảng `seller_api_key_devices` (`id, key_id, seller_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked`) + tách riêng 2 `CREATE INDEX` theo `ISSUE-410`.
   - Cập nhật đồng bộ vào `schema/d1_prod_schema.sql` và đăng ký áp + hậu kiểm trong `scripts/verify-and-apply-d1-migrations.mjs`.

2. Khóa AI Cá Nhân (`user_ai_api_keys` — Buyer API & `/api/mcp/buyer` & `/api/mcp/stores/:slug`):
   - Đổi giá trị mặc định `max_devices` từ `3 -> 1` (vẫn cho phép khách chỉnh linh hoạt `1..50`, giữ nguyên khóa cũ đã tạo) tại: `functions/api/user/ai-keys/index.ts#L234`, `functions/api/user/ai-keys/[id].ts#L176`, `functions/services/user_ai_api_service.ts#L455`, `src/components/UserAiKeysManager.tsx` (`formMaxDevices`, `L289`, `L1485`), 6 file `src/locales/*.json#L1719` và `src/data/termsOfServiceData.ts#L482, L489`.

3. Khóa API Gian Hàng (`seller_api_keys` — `wcg_sk_*` & `/api/mcp/seller`):
   - Tại `functions/services/store_api_service.ts`: kiểm tra thiết bị (`X-Device-Id` ưu tiên, fallback `dev_<sha256(ua).slice(0,16)>` + `ip_address`) với `seller_api_key_devices`; trả `403 DEVICE_BLOCKED` nếu bị khóa hoặc `403 DEVICE_LIMIT_EXCEEDED` (+ ghi `security_logs`) khi vượt `max_devices` (mặc định `1`).
   - Tại `functions/api/seller/api-keys/index.ts` & `[id].ts`: nhận `max_devices` (`default = 1`, kẹp `1..50`), kế thừa `max_devices` khi Rotate, bổ sung `raw_key: rawKey` ở top-level JSON (giữ nguyên `key.raw_key` / `new_key.raw_key`), mở `PATCH /api/seller/api-keys/:id` (chỉnh `max_devices` `1..50`) và `GET/PUT/DELETE /api/seller/api-keys/:id/devices` (xem/chặn/gỡ thiết bị; đăng ký tường minh trước catch-all `/api*` 404 và chặn cứng `wcg_sk_*` trả `403 INTERACTIVE_SESSION_REQUIRED`).

4. Frontend (`src/components/seller/SellerCenterView.tsx` — BẮT BUỘC giữ `ALL_SELLER_TABS.length === 17`):
   - Sửa `handleCreateApiKey` (`L1209`) đọc `data?.key?.raw_key || data?.raw_key`, sửa `handleRotateApiKey` (`L1252`) đọc `data?.new_key?.raw_key || data?.key?.raw_key || data?.raw_key` + `data?.new_key?.name || data?.key?.name || keyName`; khóa nút Copy khi chuỗi rỗng.
   - Thêm ô chỉnh `max_devices` (mặc định `1`, linh hoạt `1..50`) khi Tạo khóa, nút sửa `max_devices` + modal xem/gỡ thiết bị kết nối (`connected_devices / max_devices`), và khung "Copy cấu hình MCP 1 chạm (`/api/mcp/seller`)" kèm gợi ý header `"X-Device-Id": "my-device-1"`.
   - Khai báo đủ khóa dịch mới trên cả 6 file `src/locales/{vi,en,zh,th,lo,ru}.json`.

5. Viết `Test Suite #107` (đăng ký vào `package.json` & runner) kiểm chứng Create/Rotate `raw_key`, mặc định `max_devices = 1` cho cả Buyer & Seller MCP/API, chặn thiết bị thứ 2 (`403 DEVICE_LIMIT_EXCEEDED`), nâng lên `2` thì thiết bị thứ 2 qua được, gỡ/chặn thiết bị và chặn `wcg_sk_*` tự chỉnh `max_devices`. Chạy `npm run test:quiet` (`107/107`), `npm run check:i18n`, `npm run check:locale-parity`, `npm run check:rule10`, `npm run tsc:ratchet`, kiểm chứng trực quan Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`), rồi triển khai và báo cáo 6 mục.
```

---

### Mẫu 8.1 — Chặng 8 (Nhịp 1/5): Bộ 3 Đồng Bộ D1 (`Migration 0108`) + `fx_rate_service.ts` (`BigInt` & Cache `60s`)
```text
[CHẶNG 8 - NHỊP 1/5: MIGRATION 0108 (BỘ 3 ĐỒNG BỘ D1) & FX RATE BIGINT 60S]
Xác nhận `DIRTY_FILES=0`. Đọc `docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md` (Mục 5.2 & 5.3) và triển khai:

1. Thực hiện đầy đủ Bộ 3 Đồng Bộ D1 cho Migration `0108`:
   - Tạo `functions/migrations/0108_universal_qr_payment_core_v1.sql` đúng nguyên bản SQL trong Mục 5.2 (3 bảng `seller_qr_gateways`, `seller_qr_payment_intents`, `seller_qr_webhook_events`, `preset_code TEXT NOT NULL DEFAULT ''`, ràng buộc `CHECK`, `UNIQUE(seller_id, provider_code, preset_code)`, `admin_locked`, `TEXT` ISO-8601 UTC, Partial Unique Index `idx_qr_intents_pending_exact_amt`).
   - Cập nhật đồng bộ vào `schema/d1_prod_schema.sql`.
   - Đăng ký SQL áp migration `0108` và bước hậu kiểm bảng/cột vào `scripts/verify-and-apply-d1-migrations.mjs`.

2. Mở rộng `functions/services/fx_rate_service.ts` (giữ tương thích ngược 100% `vnd_per_usd`, `vnd_per_cny`, `fx_spread_pct` trên `system_settings` key `'wcg_fx_rates_v1'`):
   - Thêm RAM cache TTL `60_000 ms` cho `getFxRates()` và xóa cache ngay trong `saveFxRates()`.
   - Bổ sung 21 tiền tệ (`rates_vnd_per_unit`, `currency_exponent` 0 hoặc 2, `FX_SANITY_BOUNDS`) và `convertCoreToMinorUnits()` dùng 100% `BigInt` (`ceil`).
   - Tạo endpoint Admin `GET/PUT /api/admin/fx-rates` (Auth Admin đầu hàm theo `ISSUE-424` + ghi `security_logs`) và đăng ký route tường minh trong `functions/routes/*` / `functions/_worker.ts` trước catch-all `/api*` 404.

Kiểm chứng DDL `0108` trên `node:sqlite`, chạy `npm run tsc:ratchet`, `npm run test:quiet` và báo cáo gọn 6 mục.
```

---

### Mẫu 8.2 — Chặng 8 (Nhịp 2/5): Export SSOT EMVCo (8 Chuẩn) + Core Service 4 Động Cơ (`0` npm)
```text
[CHẶNG 8 - NHỊP 2/5: EXPORT SSOT EMVCO & UNIVERSAL QR SERVICE 4 ĐỘNG CƠ]
Xác nhận `DIRTY_FILES=0`. Tuyệt đối KHÔNG cài package npm mới, giữ tổng code mới <= 45 KB raw:

1. Tại `functions/services/marketplace_service.ts` (`L2280-L2376`), thêm `export` cho `crc16Ccitt`, `BANK_BIN_MAP`, `tlv` (tái sử dụng cùng `getBankBin`, `generateVietQrPayload`). Tạo `functions/services/emvco_qr_builder.ts` cài đủ 8 chuẩn:
   - `LOCAL_VIETQR` (ủy quyền `generateVietQrPayload`), `LOCAL_PROMPTPAY` (Tag 29 subtag 01/02/03, cấm `MEMO_AND_AMOUNT`), `LOCAL_SGQR` (PayNow SG), `LOCAL_KHQR` (Tag 29/30, `58=KH`, `53=116|840`), `LOCAL_PIX` (`br.gov.bcb.pix`, TxID <= 25 `A-Z0-9`), `LOCAL_UPI` (`upi://pay`), `LOCAL_SEPA` (12 dòng `EPC069-12`), `LOCAL_SWISSQR` (đúng 31 dòng cố định kết thúc `'EPD'`), và hàm sinh `payment_memo_code` (`P47` + 8 ký tự ngẫu nhiên `A-Z0-9`).

2. Tạo `functions/services/seller_universal_qr_service.ts`:
   - Tái sử dụng `encryptGatewaySecret` / `decryptGatewaySecret` (`MARKETPLACE_CODE_KEY`) từ `seller_gateway_shared.ts`.
   - Viết `md5Hex()` thuần TypeScript (~40 dòng RFC-1321, KHÔNG dùng `crypto.subtle.digest('MD5')`) cho `VMQ` + so sánh constant-time mọi chữ ký; bắt buộc secret `BALANCE_WEBHOOK` / `CUSTOM_WEBHOOK` >= 16 ký tự.
   - Khóa mọi outbound `fetch()` (`PAYOS`, `OPENPIX`, `HITPAY`, `EASYSLIP`, `SLIPOK`) qua `ALLOWED_UNIVERSAL_QR_HOSTS` + `isSafeExternalUrl()` (`ssrf_service.ts`) + `redirect: 'manual'` + `AbortSignal.timeout(10000)`.
   - Chuẩn hóa `event_namespace` khi ghi `seller_qr_webhook_events.provider_code`: `'THAI_SLIP_OCR'` (chung EasySlip & SlipOK), `'PAYOS'|'OPENPIX'|'HITPAY'|'CASSO'`, và `'CUSTOM:' + gateway.id` cho `CUSTOM_WEBHOOK`.
   - Cài cấp phát `unique_suffix_minor` (`EXACT_AMOUNT_ONLY`), 9 preset `CUSTOM_WEBHOOK_PRESETS` (`MOOTA`, `CEKMUTASI`, `PAYACTION`, `POPBILL`, `VOMSIS`, `VMQ`, `ECPAY_VA`, `TPAY`, `SBP_TOCHKA` + `'CUSTOM'`, chặn `__proto__`/`constructor`), và `verifyThaiSlipReceiver()` (hỗ trợ cả `proxy.account` lẫn `bank.account` bị che kèm `receiving_bank_code` + `>= 4` số cuối, fallback `'MANUAL_REVIEW'`).

Chạy `npm run tsc:ratchet`, `npm run test:quiet` và báo cáo gọn 6 mục.
```

---

### Mẫu 8.3 — Chặng 8 (Nhịp 3/5): Định Tuyến `_worker.ts`, `settleDirectGatewayOrders`, Chặn `wcg_sk_*` & Webhook `:slug`
```text
[CHẶNG 8 - NHỊP 3/5: EXPLICIT ROUTING, SETTLEMENT, STORE_API_KEY GUARD & WEBHOOK :SLUG]
Xác nhận `DIRTY_FILES=0`. Đọc `docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md` và triển khai:

1. Bảo mật & Quản trị Cổng (`ISSUE-424` — Auth 401/403 trước):
   - Bổ sung `qr-gateways` vào regex chặn `STORE_API_KEY` (`wcg_sk_*`) ở cả 2 vị trí `functions/services/store_api_service.ts` (`L250` & `L628` -> `403 INTERACTIVE_SESSION_REQUIRED`).
   - Tạo API Seller `/api/seller/qr-gateways` + `/api/seller/qr-gateways/:id` (CRUD, `test-preview`, duyệt/từ chối `MANUAL_REVIEW`, chặn khi `admin_locked = 1`, ghi `security_logs`) và API Admin `/api/admin/seller-qr-gateways` (khóa/mở `admin_locked` + xóa RAM cache seller ngay lập tức).

2. Quyết toán Nhóm Đơn Con & Hoàn Kho:
   - Mở rộng `functions/api/stores/[slug]/index.ts` và `functions/api/seller-orders/multi/[id]/gateway-init.ts`: gom nhóm `1..N` đơn con theo `parent_order_id + payeeSellerId = COALESCE(so.gateway_payee_seller_id, so.seller_id)`, tái sử dụng intent `PENDING` còn hạn hoặc tạo mới `seller_qr_payment_intents` với `order_ids_json` và `amount_core`.
   - Thêm `'DIRECT_UNIVERSAL_QR'` vào `settleDirectGatewayOrders()` (`seller_gateway_shared.ts`) và vào `directPendingSoExpr` của `checkAndExpireSellerOrdersD1()` (`functions/services/d1_service.ts#L10185`). Khi chốt `PAID`, bắt buộc gọi `settleDirectGatewayOrders()` và hủy ngay các intent `PENDING` phụ của cùng `(parent_order_id, seller_id)`.
   - Tạo `POST /api/seller-orders/multi/:id/verify-qr-slip` (`slip_payload` text ~150B hoặc `multipart/form-data <= 1 MiB` cho `SLIP_OCR`, và mã tham chiếu cho `MANUAL_CONFIRM`), và gắn dọn `seller_qr_payment_intents` hết hạn vào `functions/api/cron/billing-sweep.ts`.

3. Webhook Router Đơn Trị `:slug` & Đăng Ký Route Thủ Công:
   - Đăng ký tường minh tất cả route mới trong `functions/routes/seller_gateways_routes.ts` / `functions/_worker.ts` trước catch-all `/api*` 404.
   - Mở `GET/POST/OPTIONS /api/webhooks/qr/:slug/seller/:sellerId` (`:slug` = `provider_code` hoặc `preset_code` chữ thường cho `CUSTOM_WEBHOOK`): `GET/OPTIONS` trả `200 { ok: true, status: "ready" }` (`0` D1); `POST` có RAM bad-sig limiter (`> 8/60s -> 429` 5 phút, `0` D1) + RAM Auth Cache `60s` + Negative-Cache `60s`; chữ ký hợp lệ nhưng là ping test / không khớp intent trả `200 { ok: true, matched: false }`.

Chạy `npm run tsc:ratchet`, `npm run check:rule10`, `npm run test:quiet` và báo cáo gọn 6 mục.
```

---

### Mẫu 8.4 — Chặng 8 (Nhịp 4/5): UI Seller (`17` Tab), `ProductCheckoutModal` + `CartDrawerModal`, Bot & Kép 2 Cổng `i18n`
```text
[CHẶNG 8 - NHỊP 4/5: UI SELLER (17 TABS), CHECKOUT + CART DRAWER, BOT & KÉP I18N]
Xác nhận `DIRTY_FILES=0`:

1. Nhúng khu vực cấu hình "Cổng QR Quốc Tế & Ngân Hàng Bản Địa" vào BÊN TRONG tab Thanh toán hiện có của Seller Portal (BẮT BUỘC giữ `ALL_SELLER_TABS.length === 17` trong `test_seller_portal_standalone.ts`), kèm giao diện khóa/mở `admin_locked` ở Admin, hiển thị URL Webhook `/api/webhooks/qr/<slug>/seller/<sellerId>` copy 1 chạm và xem trước QR test.
2. Tạo sub-component thanh toán QR dùng chung `import QRCode from 'qrcode'` (sẵn có tại `ProductCheckoutModal.tsx#L43`) và nối đồng bộ vào CẢ `src/components/ProductCheckoutModal.tsx` LẪN `src/components/cart/CartDrawerModal.tsx` (định dạng đúng `settlement_currency` 0/2 số lẻ, nổi bật đuôi lẻ `EXACT_AMOUNT_ONLY`, đếm ngược 15 phút, 3 nút Copy 1 chạm, ô nộp biên lai/mã tham chiếu cho `SLIP_OCR` / `MANUAL_CONFIRM`). Đồng bộ phản hồi QR trong `seller_discord_bot_service.ts` & `seller_telegram_bot_service.ts`.
3. Khai báo đủ 100% khóa dịch mới trên cả 6 ngôn ngữ `src/locales/*.json`; chạy xanh CẢ `npm run check:i18n` (`i18n-baseline = 0`) VÀ `npm run check:locale-parity`, `npm run tsc:ratchet`, `npm run test:quiet`; kiểm chứng trực quan qua Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) rồi báo cáo 6 mục.
```

---

### Mẫu 8.5 — Chặng 8 (Nhịp 5/5): `Test Suite #108` & Nghiệm Thu Full Gold Master Gates
```text
[CHẶNG 8 - NHỊP 5/5: TEST SUITE #108 & FULL GOLD MASTER VERIFICATION]
Xác nhận `DIRTY_FILES=0`:

1. Tạo `Test Suite #108` (đăng ký vào `package.json` `scripts.test` và runner `run-smart-tests.mjs`) kiểm chứng đầy đủ trên `createProdSchemaD1Harness()`:
   - Migration `0108` + ràng buộc `CHECK` `preset_code` + Bộ 3 Đồng Bộ D1.
   - Vector chuẩn 8 định dạng QR (`LOCAL_VIETQR` SSOT, `LOCAL_PROMPTPAY`, `LOCAL_SGQR`, `LOCAL_KHQR`, `LOCAL_PIX`, `LOCAL_UPI`, `LOCAL_SEPA` 12 dòng, `LOCAL_SWISSQR` 31 dòng `'EPD'`).
   - `BigInt` `convertCoreToMinorUnits()` (`IDR=1.6`, `KRW=18.5`, `THB`, `BRL`), `FX_SANITY_BOUNDS`, RAM cache `60s`.
   - Gom nhóm `parent_order_id + payeeSellerId + order_ids_json`, quyết toán qua `settleDirectGatewayOrders('DIRECT_UNIVERSAL_QR')`, giữ `price_core`, miễn hủy `directPendingSoExpr`, hủy intent phụ khi `PAID`.
   - Định tuyến đồng thời `moota` + `vmq` trên cùng 1 `seller_id`; 2 shop tự host `VMQ` cùng gửi `tx_id = "1"` đều chốt đơn nhờ `'CUSTOM:<gateway_id>'`; 1 biên lai Thái `transRef` nộp chéo Shop A (`EASYSLIP`) ↔ Shop B (`SLIPOK`) bị chặn bởi `'THAI_SLIP_OCR'`.
   - `verifyThaiSlipReceiver()` (`xxx-x-xx482-9` + `receiving_bank_code`, fallback `'MANUAL_REVIEW'`), pure-TS `md5Hex()`, ping test Webhook trả `200 { ok: true, matched: false }`.
   - Chặn `wcg_sk_*` trên `qr-gateways` (`403`), chặn SSRF host lạ, chặn `admin_locked = 1`, RAM flood shield (`429`, `0` D1 write).

2. Chạy trọn bộ cổng nghiệm thu & báo cáo số liệu thật:
   - `108/108` test suites PASS (`npm run test:quiet`).
   - `node scripts/check-lean-budgets.cjs` (báo chính xác bytes raw & gzip của `dist/_worker.js` so với `7.329.697 bytes`).
   - `npm run check:i18n`, `npm run check:locale-parity`, `npm run check:rule10`, `npm run tsc:ratchet`.
   - Triển khai production và xuất báo cáo nghiệm thu + `git push origin main` (KHÔNG tự cắt tag `v*`).
```

---

### Mẫu 9 — Chặng 9: Cứng Hóa CI/CD, Chống Deploy 2 Lần & Auto-Rollback Pages
```text
[CHẶNG 9 - CỨNG HÓA CI/CD, BỎ DEPLOY 2 LẦN & AUTO-ROLLBACK PAGES]
Xác nhận `DIRTY_FILES=0` và đọc `docs/danh_gia_quy_trinh_ci_cd_14_12.md` + `docs/KE_HOACH_TONG_THE_47WEB_TIEP_THEO_16_12.md` (Mục 5.4):
1. Bổ sung `VITE_TURNSTILE_SITE_KEY` và `VITE_GOOGLE_CLIENT_ID` (từ GitHub Actions Variables/Secrets) vào bước Vite build trong `.github/workflows/ci-deploy-pages.yml`.
2. Vá `scripts/verify-pages-release.mjs` (`L36` bỏ cắt cứng `.slice(0, 7)` để khớp build ID `7-8` ký tự + retry propagation CDN edge), rồi tích hợp chạy chính thức phép thử `401` (`auth_me_unauth`) vào CI.
3. Đưa đủ các cổng `tsc:ratchet`, `check:i18n`, `check:locale-parity`, `check:guardrails`, `check:report-integrity` vào job `test-and-build` của CI.
4. Lưu deployment ID `production` trước khi deploy cho cả `universal-mall-shop` & `admin-universal-mall`; nếu bước hậu kiểm thất bại thì tự động rollback cả 2 site Pages (kèm cảnh báo rõ *"Pages đã lùi, D1/Workers giữ bản mới"*).
5. Sau khi xác nhận 1 lần chạy CI xanh thật trên GitHub Actions, cập nhật `AGENTS.md` §6 để AI chỉ `git push origin main` cho CI deploy (giữ `deploy:all` cho trường hợp khẩn cấp). Báo cáo chuẩn 6 mục.
```

---

### Mẫu 10 — Chặng 10 (Tùy chọn sau Chặng 8 & 9 — Chạy Từng Mục Riêng)
- **Chặng 10A (`$0` — Dọn nợ kỹ thuật & Universal QR Pha 2):** Tách module từ `d1_service.ts` / `sync.ts` / `CrawlerModule.tsx`, hạ tiếp `tsc-baseline`, rà soát `.catch(() => null)` trên luồng tài chính, thống nhất quy ước resource ID trong `README.md` vs `wrangler.toml`, và mở rộng `AIRWALLEX` / `ABA_PAYWAY` / `SETU_UPI` / cổng Lào khi có sandbox thật.
- **Chặng 10B (`$0` — Tự động tạo Shop & Bot Telegram săn nguồn hàng API):** Dựng luồng đăng ký gian hàng tự động có kiểm duyệt chống spam + Bot Telegram thu thập sản phẩm số từ API đối tác rồi đồng bộ qua `POST /api/mcp/seller` (`seller_upsert_product`, `seller_sync_vault_codes`).
- **Chặng 10C (`Rule 15` — CHỜ XÁC NHẬN BILLING):** Bật gói Workers Paid (`$5`/tháng) + kích hoạt binding R2 thật (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `seller_media_assets` Dual-Read) + `PRODUCT_VECTOR_INDEX` + `env.AI` + Cloudflare Queues (Pha 2–3 của `docs/ke_hoach_chiu_tai_cao_47web_13_12.md`).
