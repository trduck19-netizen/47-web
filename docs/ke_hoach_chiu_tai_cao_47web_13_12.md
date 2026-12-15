# Kế Hoạch Nâng Cấp Khả Năng Chịu Tải Cao & Chống Sập Cho `47-web` (Universal Mall)

> **Ngày lập kế hoạch:** `13/12/2026` | **Mốc live khảo sát:** `build_id = 3f8133c0` (`https://universal-mall-shop.pages.dev`)  
> **Quy chuẩn tuân thủ:** `AGENTS.md` (Rules 1–19), `GEMINI.md` (Chrome DevTools MCP `1366×768` & `390×844`, VI & EN), `KNOWN_ISSUES.md` (Mục 1 A–D), `.agents/rules/*.md`.

---

## Prompt Dán Nhanh Sang Đoạn Chat Mới

> Bạn đọc kỹ file `docs/ke_hoach_chiu_tai_cao_47web_13_12.md` cùng `AGENTS.md`, `PROJECT_MEMORY.md`, `KNOWN_ISSUES.md` và `GEMINI.md`, rồi triển khai **Pha 1 (`$0`)** theo đúng thứ tự: làm **Vertical Slice** trước để test, sau đó hoàn thiện toàn bộ Pha 1, kiểm chứng đầy đủ bộ test + `check:guardrails` + `check:rule10` + `tsc:ratchet` + **Chrome DevTools MCP** (Desktop `1366×768` & Mobile `390×844`, cả `/` và `/en/`), rồi build/deploy và chạy load test read-only.  
> *(Gói Cloudflare hiện tại của tôi là: `[Workers Free / Workers Paid $5]` — sửa chữ trong ngoặc theo thực tế tài khoản trước khi gửi.)*

---

> **Khung Ước Lượng & Tối Ưu (Rule 7):**
> - **Thời gian dự kiến Pha 1 (`\$0` — Code tối ưu + Bật D1 Read Replication + Load Test + 8-Gate Deploy + Chrome DevTools):** `35–55 phút`.
> - **Gợi ý tốc độ & độ chính xác:** Dùng model **High/Pro** khi can thiệp `cache_service.ts` / `sync-lite.ts` / `d1_service.ts` để bảo toàn hợp đồng của 82 bộ test hiện có; dùng **`/goal`** nếu muốn chạy xuyên suốt từ code → test → deploy → load test trong một lượt.

---

## 0. Bảng Quyết Định Đã Tự Chốt (`Auto-Grill` — Rule 8)

| Hạng mục | Phương án Đề cử đã tự chốt | Lý do (1 dòng) |
| :--- | :--- | :--- |
| **Phân tách lộ trình chi phí** | **Pha 1** (`\$0`, làm ngay), **Pha 2** (xác nhận Billing `\$5`/tháng), **Pha 3** (R2 + Queue khi mở rộng) | Tuân thủ Rule 15: cắt 70–90% tải thừa ngay lập tức mà không phát sinh phí ngoài ý muốn. |
| **Chống Cache Stampede** | **Single-Flight Coalescing** + **Micro-TTL Epoch (`3s`)** + **Order-Epoch Debounce (`15s` khi còn hàng; immediate khi `stock === 0` hoặc Admin/Seller sửa)** | Triệt bão query D1 nhưng vẫn giữ 100% *Strict Real Inventory* và không phá `test_catalog_epoch_sync.ts`. |
| **D1 Read Replication** | Bật `read_replication = auto` + chỉ dùng `withSession('first-unconstrained')` cho **route đọc công khai thuần** | Giữ nhất quán mạnh (`first-primary`) cho 100% đơn hàng, ví, kho `AUTO_VAULT`, auth, chat, admin. |
| **Giảm tải Polling Frontend** | Giữ nguyên tốc độ **QR thanh toán (`3.5s`)** & **Chat đang mở**; chỉ siết **4 poller nhàn rỗi** + **cooldown `focus`/`visibilitychange`** + **chia sẻ đa tab `BroadcastChannel`** + **backoff `429`/`503`** | Cắt 70–85% request nền từ các tab mở nhàn rỗi mà không làm chậm nhận mã khi khách vừa chuyển khoản. |
| **Tối ưu CPU & Ghi D1** | Giữ nguyên **PBKDF2 100.000 vòng**; gỡ `ensureSchemaUpgrades` khỏi hot-path `login.ts`; đẩy `logAdminAudit` mức `INFO` sang `ctx.waitUntil()` (giữ đồng bộ `CRITICAL`/tài chính) | Bảo toàn tuyệt đối Nguyên tắc 3 bảo mật (`PROJECT_MEMORY.md`) và không bao giờ mất log tài chính. |
| **Media Seller (`seller_media_assets`)** | **Pha 1:** Nén WebP (`<= 350 KB`) phía trình duyệt trước khi upload để giảm RAM Worker. **Pha 3:** Chuyển lưu trữ sang **R2 Dual-Read** (đọc R2 → fallback D1 cho ảnh cũ) | Giảm nghẽn RAM `imagescript` ngay ở Pha 1, và không bao giờ làm vỡ ảnh shop cũ khi chuyển sang R2. |

---

## 1. Mục Tiêu & Tiêu Chí Xong Đo Được (`Definition of Done` — Pha 1)

### Mục tiêu (`Goal Description`)
Xử lý triệt để 6 nguyên nhân gây chậm, lỗi `503`/`1102` hoặc sập hệ thống của `47-web` khi đông người dùng đồng thời (Flash Sale, chạy quảng cáo, hàng nghìn tab mở song song), dựa trên hiện trạng đo thực tế từ hạ tầng Cloudflare live và mã nguồn hiện tại.

### Tiêu chí nghiệm thu đo được (Pha 1)
1. **Chống Cache Stampede (`/api/sync-lite` & `cache_service.ts`):**
   - Test mô phỏng `100` request đồng thời vào 1 isolate ngay lúc cache-miss chỉ sinh **đúng `1` đợt truy vấn D1** (Single-Flight coalescing).
   - Đơn mua còn tồn kho (`stock_after > 0`) không bump `wcg_catalog_epoch_v1` quá 1 lần mỗi `15s`; đơn làm tồn kho chạm `0` hoặc thao tác Admin/Seller sửa giá/sản phẩm vẫn bump ngay tức thì (`0ms`).
2. **Giảm tải Polling nhàn rỗi trên Web Khách:**
   - Khi mở 1 tab khách nhàn rỗi trong `120s`, số request nền giảm còn `<= 3` lần; khi `platform_wallet_enabled = false`, **0** lượt polling `/api/auth/me` mỗi `30s` cho số dư ví.
   - Chuyển tab (`focus` + `visibilitychange` bắn cùng lúc) chỉ phát sinh tối đa **1** request trong cửa sổ cooldown (`15s–30s`); khi gặp `429`/`503` từ Edge, poller tự lùi exponential backoff theo `Retry-After`.
3. **Tối ưu Hot Path Auth & Audit D1:**
   - `POST /api/auth/login` không còn gọi `ensureSchemaUpgrades(env.DB)` trên hot-path; `enforceEdgeRateLimit` chạy trước D1 & PBKDF2.
   - `logAdminAudit` mức `INFO` hỗ trợ chạy qua `ctx.waitUntil()` không chặn response HTTP; mọi sự kiện `WARN` / `CRITICAL` / tài chính giữ `await` đồng bộ 100%.
4. **D1 Read Replication (`47webdanganh`):**
   - `wrangler d1 info 47webdanganh` xác nhận `read_replication.mode` đã chuyển từ `disabled` sang `auto`; các endpoint đọc công khai sử dụng helper `getPublicReadDb(env)` có fallback sạch về `env.DB` trên `node:sqlite`.
5. **Không hồi quy & Đạt đủ chốt chặn chất lượng:**
   - Các lệnh kiểm tra: `test:high-traffic-resilience`, `test:sync-epoch`, `test:sync-ratelimit-health`, `test:d1-billing-kill-switch`, `test:modularization-readme`, `check:hooks`, `check:i18n`, `check:locale-parity`, `check:lean`, `check:rule10`, `tsc:ratchet:log` (`0` lỗi TS mới), `check:guardrails`, `npm run build -- --require-clean` đều **PASS 100%**.
   - Kiểm chứng **Chrome DevTools MCP** trên Desktop `1366×768` & Mobile `390×844` (cả `/` và `/en/`): `0` console error / `pageerror`, `0` request `4xx`/`5xx`, `0` ảnh vỡ (`naturalWidth === 0`), `overflowPx <= 0`, F5 giữ nguyên trạng thái.

---

## 2. Vùng Cấm — KHÔNG LÀM (`Non-Goals`)

- **KHÔNG** hạ thuật toán mật khẩu dưới **PBKDF2 100.000 vòng** hay nới lỏng Fail-Closed của Turnstile / JWT / `d1_ip_rate_limit.ts`.
- **KHÔNG** dùng Read Replica (`first-unconstrained`) cho bất kỳ đường đọc/ghi giao dịch nào (đơn hàng, giỏ hàng, ví, kho `AUTO_VAULT`, webhook thanh toán SePay/MoMo/Crypto/Alipay, auth, chat, seller/admin).
- **KHÔNG** làm chậm polling khi khách đang mở modal **chờ thanh toán QR** (`3.5s` ở `CartDrawerModal.tsx` / `ProductCheckoutModal.tsx`) hoặc đang mở trực tiếp khung **Chat**.
- **KHÔNG** tự ý nâng cấp gói tính phí (`Workers Paid \$5/tháng`) hay tạo bucket R2 / Queue trả phí mới khi chưa có xác nhận Billing từ người dùng (**Rule 15**).
- **KHÔNG** đụng vào các dự án khác (`53 game`, `13 web code game`, `3 Codegame store`, `apps/scamer/`), không tự cắt tag `v*` hay tự chạy `npm run release`.

---

## 3. Đối Chiếu Hiện Trạng Thật (Khảo Sát Chỉ Đọc — Rule 19)

| Nguồn khảo sát | Hiện trạng đo thực tế (`13/12/2026`, build `3f8133c0`) | Tác động khi đông người dùng |
| :--- | :--- | :--- |
| **Cloudflare D1 (`47webdanganh`)** | `database_size = 6.93 MB`, `num_tables = 166`, `region = APAC`, `read_queries_24h = 24.248`, `rows_read_24h = 961.730`, `write_queries_24h = 567`, **`read_replication.mode = disabled`** | 100% tải đọc & ghi dồn vào 1 Primary APAC; khách khu vực xa chịu latency cao và cạnh tranh I/O với ghi đơn hàng. |
| **Live `GET /api/sync-lite`** | `HTTP 200`, **`Content-Length: 252.260 B` (~252 KB)**, `CDN-Cache-Control: no-store`, `X-Cache-Status: DYNAMIC`, `Server-Timing: epoch=18ms, tombstones=54ms, settings=51ms, products=51ms, d1_total=72ms, total=95ms` | Mỗi request đều hit Worker + 1 query D1 đọc epoch (`18ms`); mỗi lần epoch đổi gây 4 query D1 + 252 KB JSON đồng loạt trên mọi isolate. |
| **Live `GET /api/games?limit=5`** | `HTTP 200`, `9.9 KB`, `Cache-Control: public, max-age=60, s-maxage=120, stale-while-revalidate=600` | Đã tối ưu tốt tầng HTTP Cache; chỉ cần kết hợp Read Replica & Single-Flight lúc cache-miss. |
| **Live `GET /api/health`** | `HTTP 200`, `d1_ms: 7`, `kv_ms: 2`, `kill_switch_active: false` (`D1_GUARD_KV` hoạt động ổn định) | Cầu dao D1 đã sẵn sàng (`warn = 5 tỷ`, `trip = 20 tỷ` rows_read trong `d1_billing_guard_service.ts`). |
| **`cache_service.ts` + `_worker.ts`** | `shouldBumpCatalogEpoch()` trả `true` cho mọi `POST /api/orders/create` & `/api/seller-orders` (`cache_service.ts` dòng 182–183); `getCatalogEpoch()` chưa có micro-TTL isolate | Lúc Flash Sale mỗi đơn hàng xóa sạch cache catalog toàn sàn → Cache Stampede liên tục. |
| **Frontend Polling (`src/`)** | `useAppDataBootstrap.ts` (dòng 348–352) gọi `syncUser` lúc mount + `2s` sau + mỗi `30s` + `focus` + `visibilitychange` (không throttle); `dataService.ts` (dòng 305–316) & `marketingService.ts` (dòng 689–713) thiếu cooldown `visibilitychange` và chưa chia sẻ đa tab | Mỗi user mở 3 tab nhàn rỗi sinh `12–20 req/phút` thừa; hàng nghìn user mở tab đốt quota Worker & D1 cực nhanh. |
| **Auth & Media (`functions/`)** | `login.ts` (dòng 95) gọi `ensureSchemaUpgrades(env.DB)` trên hot path; `functions/api/seller/media/upload.ts` (dòng 23–24) giải mã ảnh tới `5 MB` bằng `imagescript` trong Worker RAM rồi lưu vào D1 | Tốn CPU/RAM Worker dễ chạm lỗi `1102` khi nhiều seller upload hoặc nhiều lượt đăng nhập đồng thời. |
| **Quyền Wrangler OAuth cục bộ** | OAuth hiện có `d1:write`, `pages:write`, `account:read`, `user:read`; **chưa có** scope `r2`, `queues:write`, `workers_kv:write` (`code 10000`) | Pha 1 chạy được 100% ngay bằng quyền hiện tại; Pha 3 (R2 + Queue) cần bật R2 trên Dashboard / cấp `CLOUDFLARE_API_TOKEN` phù hợp. |

---

## 4. Kết Quả 3 Vòng Phản Biện Đa Góc Nhìn (Rule 8)

### Vòng 1 — Kiến trúc, CSDL D1 & Bảo mật
1. **Rủi ro Stale Read khi bật D1 Read Replication:** Nếu đọc toàn bộ hệ thống từ Replica, khách vừa đặt đơn/nạp tiền/đăng nhập rồi F5 có thể đọc dữ liệu chưa kịp nhân bản → bán âm kho `AUTO_VAULT` hoặc F5 mất đơn.
   - *Bản vá:* Chỉ dùng `env.DB.withSession('first-unconstrained')` qua helper `getPublicReadDb(env)` cho **đúng các API đọc công khai thuần** (`/api/sync-lite`, `/api/games`, `/api/homepage-sections`, `/api/metrics/synced`). Toàn bộ auth, checkout, kho mã, webhook, chat, seller, admin giữ nguyên `env.DB` (Primary).
2. **Rủi ro lệch *Strict Real Inventory* khi debounce `bumpCatalogEpoch`:** Nếu trì hoãn bump lúc bán món cuối (`1 → 0`), trang chủ vẫn hiện còn hàng.
   - *Bản vá:* Gộp debounce `15s` **chỉ khi `stock_after > 0`**; nếu `stock_after === 0` (`X-Stock-Depleted: 1`) hoặc Admin/Seller sửa giá/ẩn hiện → **bump ngay tức thì**. Bọc thêm **Single-Flight Promise** trong `sync-lite.ts` để `100` request cache-miss chỉ đánh D1 **1 lần**.
3. **Rủi ro mất log `CRITICAL` & suy yếu mật khẩu:** Không bao giờ hạ `PBKDF2 100.000` và không async hóa log tài chính/tranh chấp.
   - *Bản vá:* Giữ 100% PBKDF2 + `enforceEdgeRateLimit` chạy trước D1; gỡ `ensureSchemaUpgrades` khỏi `login.ts`; chỉ đẩy `logAdminAudit` mức `INFO` sang `ctx.waitUntil()`, giữ `await` đồng bộ cho mọi `WARN`/`CRITICAL`.
4. **Rủi ro gãy 82 bộ test hiện có (`ISSUE-429`, `ISSUE-425`):** Không đổi thứ tự Geo-IP trước `cfCache.match`, giữ nguyên `CDN-Cache-Control: no-store` trên response `/api/sync-lite`, và giữ nguyên hành vi immediate của hàm `bumpCatalogEpoch()` khi test gọi trực tiếp (chỉ coalesce tại đường tự động trong `_worker.ts`).

### Vòng 2 — Người dùng, Giao diện (`1366×768` & `390×844`) & Ca biên
1. **Rủi ro chậm xác nhận QR thanh toán / Chat:** Siết nhầm `CartDrawerModal.tsx` (`3.5s`) hay khung Chat đang mở sẽ làm hỏng trải nghiệm mua hàng.
   - *Bản vá:* Giữ nguyên 100% luồng QR & Chat đang mở; chỉ siết **4 poller nhàn rỗi** (`useAppDataBootstrap`, `dataService`, `homepageSectionsService`, `marketingService`) bằng cooldown `focus`/`visibilitychange`, jitter ±15%, chia sẻ snapshot đa tab qua `BroadcastChannel`, và tắt poll số dư nền khi `platform_wallet_enabled = false`.
2. **Ca biên `429` / `503` (chống bão retry từ trình duyệt):** Khi Edge bật `503` bảo trì hoặc `429`, poller cũ vẫn gọi lặp đều đặn.
   - *Bản vá:* Thêm `src/utils/pollerBackoff.ts` đọc `Retry-After` và tự lùi exponential backoff `2x → 4x → max 10 phút` trên `429`/`503`.
3. **Ca biên nén ảnh WebP phía client & đa ngôn ngữ (6 locales):** Nếu trình duyệt cũ không hỗ trợ `canvas.toBlob('image/webp')` → fallback gửi file gốc cho server xử lý; tuyệt đối không tạo chuỗi hardcoded tiếng Việt ngoài 6 file `src/locales/*.json` (giữ `check:i18n` = 0 lỗi).

### Vòng 3 — Chốt chặn Hậu vá, Mâu thuẫn chéo & `Rollback`
1. **Hóa giải mâu thuẫn Micro-TTL `3s` với nút bấm Admin:** `bumpCatalogEpoch()` xóa ngay micro-cache của isolate hiện tại, các PoP khác hội tụ tối đa `3s` — đổi lấy giảm `>95%` truy vấn D1 đọc epoch lúc cao điểm.
2. **Hóa giải lệch quyền Cloudflare:** Tách cứng **Pha 1 (`\$0`, chạy ngay bằng `d1:write` + `pages:write`)**, **Pha 2 (xác nhận Billing)**, và **Pha 3 (R2 + Queue sau khi bật R2 / cấp token)**.
3. **Rollback 1 bước (`0` migration phá vỡ):** Pha 1 không đổi schema D1 → hoàn tác code bằng `git revert <sha>` + `npm run deploy:all`; tắt D1 Read Replication về `disabled` bằng 1 lệnh Wrangler mà không mất dữ liệu.

---

## 5. Kiến Trúc Đích Sau Nâng Cấp

```mermaid
flowchart TD
    U["Người dùng (Web Khách / Seller / Admin)"] --> P["Browser Pollers + BroadcastChannel Leader + 429/503 Backoff"]
    P --> E["Cloudflare Edge Worker (_worker.ts)"]
    E --> G1["1. D1_GUARD_KV Kill-Switch (Isolate Cache)"]
    G1 --> G2["2. Edge Sliding-Window Rate Limiter (0 D1)"]
    G2 --> R1{"Loại Request?"}
    R1 -->|"Đọc công khai (/api/sync-lite, /api/games, /api/homepage-sections)"| C["Isolate Micro-TTL Epoch (3s) + Single-Flight + caches.default"]
    C -->|"Cache HIT / 304"| U
    C -->|"Cache MISS (1 query/isolate)"| D1R["D1 Read Replica (first-unconstrained)"]
    R1 -->|"Giao dịch / Auth / Kho AUTO_VAULT / Admin"| D1W["D1 Primary APAC (first-primary + db.batch Invariant)"]
    D1W -->|"stock > 0: Debounce 15s / stock == 0: Immediate"| EP["Catalog Epoch Update"]
    D1W -->|"INFO Audit: ctx.waitUntil() / CRITICAL: Sync"| LOG["security_logs (Pha 3: Queue Batch)"]
```

---

## 6. Lát Cắt Mẫu (`Vertical Slice`) & Chi Tiết Thay Đổi Theo Pha

> **Vertical Slice kiểm thử sớm (chạy trước khi nhân loạt sang toàn bộ Pha 1):**  
> Triển khai trước đúng `functions/services/cache_service.ts` + `functions/api/sync-lite.ts` (Micro-TTL Epoch `3s` + Single-Flight Coalescing + Coalesced Order-Epoch `15s`) cùng unit test mới `scripts/tests/test_high_traffic_resilience.ts` xác nhận `100` request đồng thời chỉ phát sinh `1` đợt query D1 và `npm run test:sync-epoch` + `npm run test:sync-ratelimit-health` PASS trước khi sửa tiếp Frontend pollers & Auth hot-path.

### PHA 1 — Tối ưu Chịu Tải Cao Không Phát Sinh Chi Phí (`\$0`)

#### A. Tầng Edge Cache, Chống Cache Stampede & D1 Read Replica
- `[NEW]` `functions/services/d1_read_replica_service.ts`:
  - Helper `getPublicReadDb(env)` dùng `env.DB.withSession('first-unconstrained')` nếu D1 runtime hỗ trợ (tự fallback về `env.DB` trên `node:sqlite` unit test).
- `[MODIFY]` `functions/services/cache_service.ts`:
  - Thêm Isolate Micro-TTL Cache (`3_000ms`) trong `getCatalogEpoch(db, { bypassMicroCache })` + hàm reset phục vụ test (`bumpCatalogEpoch()` xóa ngay micro-cache).
  - Thêm `isOrderCheckoutPath(pathname, method)` và `bumpCatalogEpochCoalesced(db, reason, { cooldownMs = 15_000, forceImmediate = false })`: đơn còn hàng gộp `15s`, hết hàng (`X-Stock-Depleted: 1`) hoặc Admin/Seller sửa thì bump ngay tức thì.
- `[MODIFY]` `functions/_worker.ts`:
  - Tại hậu xử lý `shouldBumpCatalogEpoch(pathname, method)` (quanh dòng `3178–3186`), gọi chế độ coalesce `15s` cho đơn checkout còn hàng, giữ immediate cho quản trị / hết sạch hàng.
- `[MODIFY]` `functions/api/sync-lite.ts`:
  - Thêm Single-Flight Coalescing (`inFlightSyncLiteByKey`) để `N` request ùa vào lúc cache-miss cùng đợi 1 đợt D1 query duy nhất (dọn trong `finally`).
  - Dùng `getPublicReadDb(env)` cho các truy vấn đọc công khai; giữ nguyên `ETag`, `304`, `seller_status`, `seller_verified`, `is_official`.
- `[MODIFY]` `functions/api/games.ts`, `functions/api/homepage-sections.ts`, `functions/api/metrics/synced.ts`:
  - Đọc qua `getPublicReadDb(env)` và áp dụng Single-Flight ở nhánh cache-miss.

#### B. Tầng Hot-Path Auth, Audit & Client Media Pre-Compress
- `[MODIFY]` `functions/api/auth/login.ts`:
  - Gỡ `await ensureSchemaUpgrades(env.DB)` khỏi hot-path đăng nhập (dòng `95`); đảm bảo `enforceEdgeRateLimit` chạy trước D1 & `PBKDF2 100.000`.
- `[MODIFY]` `functions/services/d1_service.ts`:
  - Bổ sung tham số tùy chọn `ctx?: ExecutionContext` cho `logAdminAudit(db, params, ctx?)`: khi `severity === 'INFO'` và có `ctx.waitUntil`, chạy nền không chặn response HTTP; giữ `await` đồng bộ cho `WARN`/`CRITICAL`.
- `[MODIFY]` `src/components/seller/SellerProductGalleryUploader.tsx`:
  - Nén ảnh sang WebP (`<= 350 KB`, tối đa `1600px`) trên trình duyệt khi file `> 350 KB` (fallback file gốc nếu trình duyệt không hỗ trợ `image/webp` canvas) để tránh dồn `5 MB` vào RAM `imagescript` của Worker.

#### C. Tầng Frontend Polling & Backoff
- `[NEW]` `src/utils/pollerBackoff.ts`:
  - Quản lý **jitter ±15%**, **cooldown gộp `focus` + `visibilitychange`**, **exponential backoff theo `Retry-After` trên `429`/`503`**, và **đồng bộ mốc thời gian đa tab** qua `localStorage`/`BroadcastChannel`.
- `[MODIFY]` `src/hooks/useAppDataBootstrap.ts`:
  - Bỏ `setTimeout(syncUser, 2000)` trùng lặp ngay sau mount.
  - Tăng chu kỳ idle từ `30s → 90s` + jitter; tắt chu kỳ poll số dư định kỳ khi `platform_wallet_enabled = false`; gắn cooldown `15s` cho `focus` + `visibilitychange`.
- `[MODIFY]` `src/services/dataService.ts`, `src/services/homepageSectionsService.ts`, `src/services/marketingService.ts`:
  - Gắn `pollerBackoff`: cooldown `20s–30s` cho `visibilitychange`/`focus`, nâng `marketingService` từ `60s → 120s` + jitter, tự backoff khi gặp `429`/`503`.

#### D. Hạ tầng D1 Read Replication & Kiểm Thử Tải
- Bật `read_replication.mode = auto` cho D1 `47webdanganh` qua Wrangler CLI (`d1:write` đã sẵn sàng) và kiểm tra lại bằng `wrangler d1 info 47webdanganh`.
- `[NEW]` `scripts/tests/test_high_traffic_resilience.ts`: Test Single-Flight (`100` concurrent calls → `1` D1 batch), Micro-TTL `3s`, Order-Epoch Coalescing (`15s` vs `X-Stock-Depleted: 1`), `getPublicReadDb` fallback, `pollerBackoff` `429`/`503`, `login.ts` không gọi `ensureSchemaUpgrades`, và `logAdminAudit` `CRITICAL` đồng bộ.
- `[NEW]` `scripts/load-test-preview.mjs`: Script đo tải read-only có kiểm soát (`dns.setDefaultResultOrder('ipv4first')`, `AbortSignal.timeout`) đo p50/p95/p99, tỷ lệ `304`/`200`/`429`/`503` và xuất log UTF-8 sạch.

---

### PHA 2 — Xác Nhận Gói Cloudflare Billing *(Cần bạn xác nhận — Rule 15)*
1. Kiểm tra tài khoản Cloudflare `Synqpe@gmail.com` (`9e6387498b4b3426ea4bd7656ff5142d`): nếu đang ở **Workers Free**, nâng cấp lên **Workers Paid (`\$5`/tháng)** để gỡ trần `100.000 req/ngày` và `10ms CPU/request`.
2. Rà lại ngưỡng `warn_rows_read` (`5 tỷ`) và `trip_rows_read` (`20 tỷ`) trong `D1 Billing Guard` theo mức ngân sách hàng tháng mong muốn.

---

### PHA 3 — Mở Rộng Dài Hạn Khi > 10.000 Khách/Ngày *(Đợt sau khi bật R2 / cấp token)*
1. **Cloudflare R2 Dual-Read cho Media Seller (`seller_media_assets`):** Bật R2 (`10 GB` đầu miễn phí, `\$0` egress), tạo bucket, thêm `[[r2_buckets]]` vào `wrangler.toml`, ghi ảnh mới vào R2 và đọc R2 → fallback D1 cho ảnh cũ.
2. **Cloudflare Queue Batch cho `security_logs` mức `INFO`:** Gom log theo lô `50` dòng qua Queue Consumer (cần token có `queues:write`).
3. **Durable Objects cho Realtime Chat & Trạng thái Đơn QR** khi số người online đồng thời vượt `2.000+` người.

---

## 7. Kế Hoạch Kiểm Chứng & Lệnh Hoàn Tác (`Verification & Rollback`)

### Kiểm thử tự động (Pha 1)
```powershell
npm run test:high-traffic-resilience
npm run test:sync-epoch
npm run test:sync-ratelimit-health
npm run test:d1-billing-kill-switch
npm run test:modularization-readme
npm run check:hooks
npm run check:i18n
npm run check:locale-parity
npm run check:lean
npm run check:rule10
npm run tsc:ratchet:log
npm run check:guardrails
npm run build -- --require-clean
```

### Kiểm thử tải & trình duyệt live sau deploy
1. Chạy `node scripts/load-test-preview.mjs --concurrency=30 --requests=150` trên bản live: `0` lỗi `500`/`503`/`1102`, tỷ lệ `304` khi có `If-None-Match` đạt chuẩn.
2. Chạy **Chrome DevTools MCP** kiểm chứng Desktop `1366×768` & Mobile `390×844` trên `/` (VI) và `/en/` (EN): `0` console error, `0` `4xx`/`5xx`, `0` ảnh vỡ, `overflowPx <= 0`, F5 giữ trạng thái.

### Lệnh hoàn tác (`Rollback`)
- Mã nguồn: `git revert <commit_sha>` và chạy lại `npm run deploy:all`.
- D1 Read Replication: tắt ngược `read_replication.mode` về `disabled` trên `47webdanganh` qua Wrangler CLI / Cloudflare Dashboard (không ảnh hưởng dữ liệu).
