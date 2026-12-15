# Đánh Giá Kế Hoạch Vá Lỗ Hổng Tồn Kho & Trailing Flush (Pha 1 — Chịu Tải Cao)

> **Ngày đánh giá:** 15/12/2026  
> **Đối tượng đánh giá:** Kế hoạch 3 mục (*Mở rộng `forceImmediate / X-Stock-Depleted: 1` cho Platform Wallet OFF*, *Trailing Flush + Lazy Flush trong `cache_service.ts`*, *Nghiệm thu Suite `#83`*) so với mã nguồn thực tế trên `HEAD` (`universal-mall-shop` / `47-web`).  
> **Phạm vi:** Chỉ rà soát thiết kế & đối chiếu mã nguồn (chưa chỉnh sửa code sản xuất hay deploy).

---

## 1. Kết luận tổng quan

* **2 vấn đề gốc kế hoạch chỉ ra là ĐÚNG và CÓ THẬT trong mã nguồn:**
  1. `POST /api/seller-orders/multi` (`functions/api/seller-orders/multi.ts`) nằm trong `isOrderCheckoutPath` (`functions/services/cache_service.ts:173-183`), nên bị chặn trong cửa sổ gộp `15_000ms` ở `functions/_worker.ts:3197`. Khi tạo đơn Reserve-First (`multi.ts:1694-1741` — trừ `seller_products.stock_quantity` cho `physical` / `MANUAL_SERVICE` hoặc đánh dấu `seller_codes.status = 'RESERVED'` cho `AUTO_VAULT`), endpoint trả về HTTP `200` mà **chưa gắn header `X-Stock-Depleted`** (khác với `functions/api/seller-orders/index.ts:1052-1065`).
  2. `orderEpochCoalesceByDb` (`functions/services/cache_service.ts:21`) hiện chỉ lưu `{ lastBumpAt, lastEpoch }`. Nếu lượt bump ở đầu cửa sổ 15s vừa xảy ra và các đơn tiếp theo đều bị gộp (`coalesced === true`), khi lưu lượng dừng hẳn trước khi hết 15s sẽ không có thao tác xả chốt sổ (`Trailing Flush` / `Lazy Flush`), làm cache `/api/sync-lite` hoặc `/api/products` giữ trạng thái cũ cho tới khi có biến động catalog tiếp theo.
* **Khuyến nghị trước khi code:** **KHÔNG NÊN TRIỂN KHAI NGUYÊN VĂN** kế hoạch hiện tại vì đối chiếu mã nguồn thật cho thấy **7 lỗi kỹ thuật / điểm hở** (trong đó có điểm gây lỗi runtime trực tiếp, báo hết hàng giả trên sản phẩm `MANUAL_SERVICE`, ghi nhầm vào phiên Read Replica, đua timer ở `bumpCatalogEpoch()`, và vẫn bỏ sót đường webhook/giao mã bù).

---

## 2. Điểm hợp lý nên giữ nguyên

1. **Giữ đúng triết lý `$0` / Zero New Infrastructure:** Tận dụng lại `WeakMap` + `ctx.waitUntil` + Lazy Flush + header `X-Stock-Depleted` thay vì dựng Durable Objects hay Cron phức tạp.
2. **Nhận diện đúng luồng Reserve-First vs Settlement:**
   * Với sản phẩm shop tự bán (`multi.ts`), tồn kho giảm ngay ở bước `POST /api/seller-orders/multi` (Reserve-First).
   * Với đơn Affiliate trực tiếp không reserve trước (`seller_gateway_shared.ts:503-513`, `seller_sepay_service.ts:902-912`), mã chỉ chuyển `IN_STOCK -> SOLD` ở bước tiền về (`verify-sepay` / webhook), nên kiểm tra cạn kho ở **cả bước tạo đơn `multi` lẫn bước settle** là hoàn toàn chính xác.
3. **Tách riêng 3 kịch bản test trong Suite `#83`** (`forceImmediate` vét mã cuối, `trailing/lazy flush` không kẹt epoch cũ, và `forceImmediate` nổ giữa kỳ không gây D1 double-write) là đúng trọng tâm.

---

## 3. Phân tích 7 lỗi kỹ thuật & điểm hở khi đối chiếu mã nguồn

### Lỗi 1 (Runtime Crash — Mục 1b): Gọi sai chữ ký `invalidateCatalogEdgeCache(...)`
* **Kế hoạch viết:** Gọi trực tiếp `invalidateCatalogEdgeCache(db, 'stock_depleted_settlement', { forceImmediate: true })`.
* **Thực tế trong `functions/services/cache_service.ts:408-414`:**
  ```ts
  export async function invalidateCatalogEdgeCache(
    ctx: ExecutionContext,
    request: Request,
    env: any,
    extraUrls: string[] = [],
    options?: { coalesceCooldownMs?: number; forceImmediate?: boolean }
  ): Promise<string>
  ```
* **Hệ quả:** Truyền `(db, string, options)` sẽ làm `new URL(request.url)` hoặc `ctx.waitUntil` lỗi runtime ngay khi chốt đơn.
* **Cách sửa chuẩn:**
  * Trong các service chỉ có `db` (`seller_gateway_shared.ts`, `seller_sepay_service.ts`), gọi `bumpCatalogEpochCoalesced(db, 'stock_depleted_settlement', { forceImmediate: true, ctx })` (hoặc `bumpCatalogEpoch(db, 'stock_depleted_settlement')`).
  * Nếu muốn xóa luôn local PoP edge cache (`/api/metrics/synced`, `/api/realtime-events`) ở các route có HTTP `context`, truyền tùy chọn `edgeContext?: { ctx: ExecutionContext; request: Request; env: any }` để chỉ gọi `invalidateCatalogEdgeCache(ctx, request, env, [], { forceImmediate: true })` khi đủ 3 tham số hợp lệ.

### Lỗi 2 (Báo hết hàng giả & kẹt logic — Mục 1): Bỏ sót `MANUAL_SERVICE` và `origin_product_id` Affiliate
* **Kế hoạch viết:** `physical` kiểm tra `stock_quantity <= 0`, còn sản phẩm số `AUTO_VAULT` (mà thực chất nhánh else dễ bị viết thành mọi `product_type !== 'physical'`) kiểm tra `seller_codes` `status = 'IN_STOCK' AND deleted_at IS NULL`.
* **Thực tế trong `functions/api/products/[id].ts:79-84` & `functions/api/seller-orders/multi.ts:854-899`:**
  * Sản phẩm số có `fulfillment_mode = 'MANUAL_SERVICE'` **dùng `seller_products.stock_quantity`**, KHÔNG chứa mã trong `seller_codes`. Nếu hàm kiểm tra không đối chiếu cả `COALESCE(sp_orig.fulfillment_mode, sp.fulfillment_mode) === 'MANUAL_SERVICE'`, **100% đơn `MANUAL_SERVICE` dù còn tồn kho lớn vẫn bị đánh dấu `X-Stock-Depleted: 1`**, vô hiệu hóa hoàn toàn cơ chế gộp 15s!
  * Sản phẩm Affiliate (`is_affiliate = 1`, `origin_product_id IS NOT NULL`) kiểm tra kho trên **sản phẩm gốc `COALESCE(sp.origin_product_id, sp.id)`**.
* **Cảnh báo thêm từ code cũ (`functions/api/seller-orders/multi/[id]/pay-core.ts:710-723`):** Hiện `pay-core.ts` đang chỉ kiểm tra `sp.product_type === 'physical'` vs `seller_codes` (thiếu `MANUAL_SERVICE`) và chạy truy vấn trong vòng `for` (N+1). Khi tạo `checkAnyProductStockDepleted(db, productIds)` dùng **1 truy vấn batch duy nhất** (`LEFT JOIN seller_products sp_orig ON sp_orig.id = sp.origin_product_id`), nên gom `pay-core.ts` dùng chung quy chuẩn này luôn.

### Lỗi 3 (Vi phạm Read Replica & Stampede — Mục 2c): Lazy Flush chạy trên `readDb` trong `getCatalogEpoch`
* **Thực tế trong `functions/services/cache_service.ts:60-64` & `functions/services/d1_read_replica_service.ts:32-44`:**
  * `functions/api/sync-lite.ts` và `functions/api/homepage-sections.ts` gọi `getCatalogEpoch(readDb)` với `readDb = getPublicReadDb(env)` (`env.DB.withSession('first-unconstrained')`).
  * Nếu Lazy Flush đặt trong `getCatalogEpoch(db)` rồi gọi thẳng `bumpCatalogEpoch(db, ...)` bằng biến `db` đầu vào, thao tác ghi `system_settings` sẽ bắn lên **phiên Read Replica** thay vì Primary `env.DB`.
  * Ngoài ra, nếu `50–100` request `GET /api/sync-lite` tới cùng lúc đúng khoảnh khắc vừa qua mốc `cooldownMs`, kiểm tra `pendingDirty === true` thông thường sẽ gây bão ghi D1 trùng lặp (`100` lệnh `INSERT/UPDATE`).
* **Cách sửa chuẩn:**
  * Xuất thêm hàm lấy DB gốc từ `sessionToParentDb` trong `d1_read_replica_service.ts` (vốn đã ánh xạ `session -> baseDb` để phục vụ `resolveCanonicalDbKey`) nhằm đảm bảo Lazy Flush luôn ghi xuống **Primary DB** (hoặc chỉ chạy Lazy Flush khi có primary DB / `resolvePrimaryDb(db)`).
  * Áp dụng **khóa single-flight theo `dbKey`** và **đặt `pendingDirty = false`, cập nhật `lastBumpAt = now` TRƯỚC khi `await`** (khôi phục `pendingDirty = true` ở nhánh `catch` nếu ghi D1 lỗi).

### Lỗi 4 (Timer Race Condition, mất `waitUntil` giữa Isolate & treo Node Test — Mục 2a/2b): `bumpCatalogEpoch()` ghi đè thẳng `WeakMap`
* **Thực tế trong `functions/services/cache_service.ts:157-161`:**
  ```ts
  if (dbKey) {
    const now = Date.now();
    epochMicroCacheByDb.set(dbKey, { epoch: newEpoch, cachedAt: now });
    orderEpochCoalesceByDb.set(dbKey, { lastBumpAt: now, lastEpoch: newEpoch });
  }
  ```
* **Rủi ro 1 — Đua trạng thái timer:** Nếu `bumpCatalogEpoch()` tạo object mới bằng `.set(...)` mà không giữ lại `trailingTimerActive` (hoặc không có `timerGen` / `timerId`), khi có 1 lệnh `forceImmediate: true` hoặc thao tác Admin chen ngang vào giữa cửa sổ 15s: `trailingTimerActive` bị reset về `false` dù `setTimeout` cũ vẫn đang chạy ngầm. Nếu ngay sau đó lại phát sinh 1 đơn bị gộp mới, hệ thống sẽ tạo thêm timer thứ 2 chạy chồng chéo.
* **Rủi ro 2 — Treo tiến trình Node trong Unit Test:** Timer chờ tới `15s` đăng ký vào `ctx.waitUntil(...)` phải gọi `.unref?.()` và lưu `timerHandle` vào trạng thái để hàm `resetOrderEpochCoalesceStateForTests(db)` gọi `clearTimeout` tức thì — tránh test treo hoặc kéo dài thời gian chạy.
* **Rủi ro 3 — Giới hạn vật lý ở mức `$0` trên Edge đa Isolate:** `orderEpochCoalesceByDb` nằm trong RAM từng isolate. Nếu Cloudflare tái chế isolate rảnh giữa 15s hoặc traffic chia sang isolate khác, isolate mới sẽ chưa thấy `pendingDirty` từ isolate cũ (khi đó Lazy Flush trên cùng isolate hoặc Edge Cache TTL ngắn vẫn đóng vai trò lớp dự phòng cuối). Cần ghi nhận rõ đặc điểm kiến trúc này, không kỳ vọng đồng bộ RAM xuyên isolate khi chưa bật tầng `$5+`.

### Lỗi 5 (`verify-sepay.ts` đang ghi D1 thừa + bỏ sót `webhooks/sepay.ts` & `DELIVER_ORDER` — Mục 1b)
1. **`verify-sepay.ts` đang gây ghi D1 vô ích khi `matched: false`:**
   * `functions/services/cache_service.ts:315` liệt kê prefix `'/api/seller-orders'` trong `shouldBumpCatalogEpoch`, còn `isOrderCheckoutPath` (`173-183`) lại **chưa** có `verify-sepay`.
   * Vì vậy hiện tại mỗi lần khách/frontend bấm kiểm tra chuyển khoản (`POST /api/seller-orders/multi/:id/verify-sepay`) mà tiền chưa về (`matched: false`), `_worker.ts:3192` **vẫn gọi `bumpCatalogEpoch` thẳng xuống D1**.
   * Nếu giữ nguyên `verify-sepay` nằm ngoài `isOrderCheckoutPath` mà chỉ dựa vào `X-Stock-Depleted: 1`, `verify-sepay` sẽ vẫn bump ngay cả khi không match đơn nào! Cần phân tách rành mạch: `matched: false` (và không có đơn hết hạn được giải phóng) thì **không bump epoch**; chỉ bump (coalesced hoặc `forceImmediate` nếu cạn kho) khi thực sự chốt đơn (`settled === true`). *(Lưu ý `verify-sepay.ts` có gọi `checkAndExpireSellerOrdersD1`, mà `d1_service.ts:10402-10404` vốn đã tự bump `'expire_seller_orders'` khi thực sự có đơn hết hạn).*
2. **Bỏ sót `functions/api/webhooks/sepay.ts` (`POST /api/webhooks/sepay`):**
   * Kế hoạch chỉ nêu 4 cổng trực tiếp của shop (`SePay, Crypto, Alipay, MoMo`), chưa nhắc tới `webhooks/sepay.ts` (đơn QR sàn qua `completeQrOrderD1` & nhánh `seller_orders`). Route này cũng đang bị `p.startsWith('/api/webhooks/')` (`cache_service.ts:271`) chặn hoàn toàn ở `_worker.ts`.
3. **Bỏ sót nhánh giao mã bù `DELIVER_ORDER` trong quản lý ngoại lệ cổng trực tiếp:**
   * `POST /api/seller/sepay/transactions/:txId/resolve` (`functions/api/seller/sepay/transactions.ts:476-480`), `POST /api/seller/crypto/transactions/:txId/resolve` (`seller_crypto_service.ts`), và `POST /api/seller/alipay/transactions/:txId/resolve` (`seller_alipay_service.ts`) khi xử lý `action = 'DELIVER_ORDER'` có thể lấy mã `IN_STOCK` giao cho khách và hiện chưa hề nâng catalog epoch nếu mã đó làm cạn kho. *(Ghi chú: `functions/api/seller/momo/transactions.ts` chỉ có luồng hoàn tiền ngoại lệ, không có `DELIVER_ORDER`).*

### Lỗi 6 (Nguy cơ Double-Bump trong `_worker.ts:3182-3199`)
* Ở `functions/_worker.ts:3188`, tầng ngoài kiểm tra `!wasEpochBumpedForRequest(request)` trước khi gọi `invalidateCatalogEdgeCache`.
* Nếu bất kỳ route nào khớp `shouldBumpCatalogEpoch` (`multi.ts`, `pay-core.ts`, `verify-sepay.ts`, hoặc `DELIVER_ORDER` dưới `/api/seller`) tự gọi `bumpCatalogEpochCoalesced` bên trong handler mà **không** đánh dấu request đã xử lý (qua `markEpochBumpedForRequest` / header), `_worker.ts` ở tầng ngoài sẽ **gọi tiếp một lượt nữa**.
* **Nguyên tắc chống trùng sạch nhất:**
  * Route đi qua `_worker.ts` & khớp `shouldBumpCatalogEpoch`: handler **chỉ** gắn header `X-Stock-Depleted: 1 | 0` (và `X-Epoch-Skip: 1` cho trường hợp `verify-sepay` không có thay đổi đơn hàng), nhường `_worker.ts:3192` chạy `invalidateCatalogEdgeCache` đúng **1 lần**.
  * Route bị `shouldBumpCatalogEpoch` loại trừ (`p.startsWith('/api/webhooks/')` gồm `webhooks/sepay/seller/[sellerId].ts`, `momo/seller/[sellerId].ts`, `crypto/seller/[sellerId].ts`, `alipay/seller/[sellerId].ts` và `webhooks/sepay.ts`) hoặc luồng nền không gắn header: service chốt đơn trực tiếp gọi `bumpCatalogEpochCoalesced(db, reason, { forceImmediate: depleted, coalesceCooldownMs: 15_000, ctx })` (truyền thêm `edgeContext` nếu cần purge local PoP `/api/metrics/synced`). Riêng webhook Alipay `ALIPAY_CN` trả chuỗi `'success'`/`'failure'` giữ nguyên body text.

### Lỗi 7 (Độ chính xác phạm vi Suite kiểm thử — Mục 3)
* Trong `package.json:107`, lệnh `npm test` hiện chuỗi hóa **83 unit suites** + **2 Wrangler E2E scripts** (`test:e2e-wrangler-messages`, `test:e2e-wrangler-trust`) = **85 scripts** (và `test_high_traffic_resilience.ts` hiện có 10 checks). Khi nghiệm thu báo cáo nên tách rõ `83 unit suites + 2 Wrangler E2E` (hoặc tổng `85/85 scripts`) để khớp Rule 14 (*Scoped Precision*).

---

## 4. Kế hoạch hiệu đính đề xuất (Bản v2 sẵn sàng triển khai)

Nếu bạn đồng ý triển khai theo bản đã vá sạch cả 7 điểm trên, thứ tự thực hiện an toàn nhất như sau:

1. **Bước 1 — Chuẩn hóa `cache_service.ts` & `d1_read_replica_service.ts`:**
   * Thêm `resolvePrimaryDb(db)` trong `d1_read_replica_service.ts` (dựa trên `sessionToParentDb`) để Lazy Flush luôn ghi xuống Primary `env.DB`.
   * Mở rộng `orderEpochCoalesceByDb` trong `cache_service.ts` gồm: `lastBumpAt`, `lastEpoch`, `pendingDirty`, `trailingTimerActive`, `timerGeneration`, `activeTimerHandle`, `inflightFlushPromise`.
   * Sửa `bumpCatalogEpoch()` bảo toàn thông tin timer & `clearTimeout` cũ khi ép ghi tức thì (đặt `pendingDirty = false`, tăng `timerGeneration` để timer cũ nếu lỡ thức dậy sẽ tự thoát không ghi thừa).
   * Bổ sung Trailing Flush (`ctx?.waitUntil`, dùng `.unref?.()` + tracking handle trong `resetOrderEpochCoalesceStateForTests`) VÀ Lazy Flush single-flight trên Primary DB bên trong `getCatalogEpoch` & `bumpCatalogEpochCoalesced` (reset `pendingDirty = false` trước `await`, hoàn lại khi lỗi).
   * Truyền `ctx` từ `invalidateCatalogEdgeCache(ctx, request, env, ...)` sang `bumpCatalogEpochCoalesced`.

2. **Bước 2 — Viết 1 helper chuẩn `checkAnyProductStockDepleted(db, productIds)`:**
   * Đặt trong helper dùng chung (ví dụ `functions/services/cache_service.ts` hoặc `functions/services/seller_gateway_shared.ts`) dùng **1 truy vấn batch** cho danh sách `productIds` duy nhất:
     * Phân giải `effective_product_id = COALESCE(sp.origin_product_id, sp.id)` (hỗ trợ cả shop thường lẫn Affiliate).
     * Xác định chế độ `stock_quantity` khi `LOWER(COALESCE(sp_orig.product_type, sp.product_type)) = 'physical'` **HOẶC** `UPPER(COALESCE(sp_orig.fulfillment_mode, sp.fulfillment_mode)) = 'MANUAL_SERVICE'`.
     * Ngược lại (`AUTO_VAULT`), kiểm tra tồn tại bản ghi `seller_codes` với `product_id = effective_product_id AND status = 'IN_STOCK' AND deleted_at IS NULL`.
   * Áp dụng luôn cho `functions/api/seller-orders/multi/[id]/pay-core.ts:710-723` để vá lỗi bỏ sót `MANUAL_SERVICE` và khử N+1 query tại đó.

3. **Bước 3 — Tích hợp đủ 100% luồng Wallet OFF (không double-bump, không bump rỗng):**
   * `functions/api/seller-orders/multi.ts`: Gắn `X-Stock-Depleted: '1' | '0'` sau khi reserve thành công (nhờ `_worker.ts:3192` xử lý tập trung).
   * `functions/api/seller-orders/multi/[id]/verify-sepay.ts` & `functions/_worker.ts`: Khi `matched: false` (và không có đơn hết hạn), gắn `X-Epoch-Skip: '1'` (hoặc kiểm soát qua `isOrderCheckoutPath`) để **tuyệt đối không** ghi D1 bump epoch khi khách chưa chuyển tiền; khi settle thành công, gắn `X-Stock-Depleted: '1' | '0'` để `_worker.ts` xử lý coalesced hoặc `forceImmediate`.
   * `functions/services/seller_sepay_service.ts` (`settleDirectSepayTransfer`) & `functions/services/seller_gateway_shared.ts` (`settleDirectGatewayOrders` dùng chung cho MoMo / Crypto / Alipay): Khi gọi từ webhook (không đi qua hook `_worker.ts:3192`), kiểm tra `checkAnyProductStockDepleted` cho các sản phẩm vừa chốt (đặc biệt các đơn Affiliate claim từ `IN_STOCK` lúc settle) -> gọi `bumpCatalogEpochCoalesced(db, 'direct_gateway_settlement', { coalesceCooldownMs: 15_000, forceImmediate: depleted, ctx })`.
   * Mở rộng tương tự cho nhánh webhook sàn `functions/api/webhooks/sepay.ts` và các điểm `DELIVER_ORDER` (`seller/sepay/transactions.ts`, `seller_crypto_service.ts`, `seller_alipay_service.ts`) khi tiêu thụ mã `IN_STOCK`.

4. **Bước 4 — Bổ sung test Suite `#83` & Nghiệm thu đầy đủ:**
   * Bổ sung kiểm chứng 3 kịch bản vào `scripts/tests/test_high_traffic_resilience.ts` (thêm ca `Reserve-First` ở `multi.ts`, ca `Affiliate` claim lúc webhook, ca `MANUAL_SERVICE` còn kho **không** kích hoạt `forceImmediate`, ca `verify-sepay` `matched: false` **0** D1 write, ca Trailing Flush qua mock `ctx.waitUntil` + Lazy Flush trên Read Replica session fallback về Primary, và ca `forceImmediate` chen giữa cửa sổ).
   * Chạy đủ: `test:high-traffic-resilience`, toàn bộ `npm test`, `npm run check:rule10`, `npm run check:guardrails`, `npm run tsc:ratchet`, `npm run build -- --require-clean`, Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`), sau đó `npm run deploy:all` nếu tất cả đều XANH.
