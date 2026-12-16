# Đánh Giá Kế Hoạch Vá Bảo Mật Universal QR (`v1.1 Final` + Phụ Lục 3 Lỗi UI Nhỏ)

- **Ngày đối chiếu:** `16/12/2026`
- **Nền mã nguồn kiểm chứng:** `HEAD e755c972` (`X-Build-Id: 26c2faa4`, `110/110` test suites PASS)
- **Điểm đánh giá bản `v1.1 Final`:** **`95/100` (Rất chắc, đi đúng trọng tâm, sẵn sàng triển khai)** — cả 3 chốt biên **B1–B3** và cả **3 lỗi UI nhỏ ở Lựa chọn 2** đều **ĐÚNG 100%** trên mã nguồn thật. Bổ sung thêm **5 chốt biên tinh tế** bên dưới (soi trực tiếp từ code `e755c972`) để khóa kín hoàn toàn `100/100` trước khi chạy.

---

## 1. Xác Minh 3 Chốt B1–B3 & Phụ Lục Lựa Chọn 2 Trên Mã Nguồn Thật

| Hạng mục trong kế hoạch `v1.1 Final` | Đối chiếu mã nguồn thật (`e755c972`) | Kết luận |
| :--- | :--- | :--- |
| **Chốt B1** (Kiểm `THB` + cửa sổ `-120s..+300s` **trước** `recordUniversalQrEventAtomic`) | `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts:L201` hiện claim `UNIQUE('THAI_SLIP_OCR', transRef)` trước cả kiểm tra số tiền (`L242`). Đẩy kiểm tra tiền tệ + thời gian lên trước `L201` tránh làm "cháy" biên lai thật khi khách nộp nhầm tab đơn. | **ĐÚNG 100%** |
| **Chốt B2** (`parseThaiSlipTimestampMs` chấp nhận `YYYYMMDD`/`YYYY-MM-DD` & `HH:mm:ss`/`HH:mm`/`HHmmss` `+07:00`) | Khớp biến thể thực tế giữa SlipOK/EasySlip của SCB/KPlus. | **ĐÚNG 100%** |
| **Chốt B3** (`Content-Length` + `request.arrayBuffer()` + `rawBytes.byteLength` + `TextDecoder`) | `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts:L76-79` hiện đo `rawBody.length` UTF-16. Dùng `Uint8Array(await request.arrayBuffer())` tiết kiệm RAM gấp đôi và đo đúng UTF-8 byte thật. | **ĐÚNG 100%** |
| **Lựa chọn 2 — CTA hết hàng `ProductDetailModal`** | `src/components/ProductDetailModal.tsx:L2109` (Desktop) & `L2720` (Mobile): nhánh `!currentUser` chỉ đặt `disabled={isRiskChecking \|\| isRiskBlocked}`, bỏ sót `isOutOfStock`. | **ĐÚNG 100%** |
| **Lựa chọn 2 — Nhãn thông số VI (`Thương hiệu`, `Kết nối / Chuẩn cắm`, `Bảo hành`, `Xuất xứ`)** | Sinh từ `src/config/sellerIndustries.ts:L202-299` và `src/data/universalProducts.ts`. | **ĐÚNG 100%** |
| **Lựa chọn 2 — Đường Bezier võng dưới trục `0%`** | `src/admin/components/MultiLineAnalyticsChart.tsx:L118-124`: `cp1y`/`cp2y` không kẹp trong `[paddingTop, paddingTop + chartHeight]`. | **ĐÚNG 100%** |

---

## 2. Năm Chốt Biên Nhỏ Cần Bổ Sung Để Đạt `100/100` Trước Khi Code

1. **Thứ tự ưu tiên & CẤM ghi `paid_minor_amount` ngoại tệ vào `seller_qr_payment_intents` (`[sellerId].ts:L145-194`):**
   - Bắt buộc kiểm theo thứ tự: `ALREADY_PAID` (`intent.status === 'PAID'` hoặc `'CANCELLED'` — không ghi đè intent đã đóng) $\rightarrow$ **`CURRENCY_MISMATCH`** (`ev.currency !== intent.settlement_currency.toUpperCase()`) $\rightarrow$ `isLate` (`LATE_PAID_REVIEW`) $\rightarrow$ `UNDERPAID` $\rightarrow$ `SETTLED`.
   - Nếu để `isLate` chạy trước `CURRENCY_MISMATCH`, giao dịch `10.000 VND` bắn vào đơn `$100 USD` đã `EXPIRED` sẽ bị ghi `LATE_PAID_REVIEW` kèm `paid_minor_amount = 10000` (UI hiển thị nhầm như `$100.00 USD` trả trễ).
   - Khi `CURRENCY_MISMATCH`, **KHÔNG cập nhật `paid_minor_amount`** trên `seller_qr_payment_intents` (chỉ đổi `status = 'MANUAL_REVIEW'` với `WHERE id = ? AND status IN ('PENDING', 'EXPIRED')`), còn số tiền ngoại tệ thực nhận đã lưu rõ trong `seller_qr_webhook_events`.
   - Với ca cùng tiền tệ nhưng khác cổng (`intent.gateway_id !== gateway.id`): khuyến nghị chuyển `'MANUAL_REVIEW'` (ghi `process_result = 'GATEWAY_MISMATCH'`) thay vì tự động gạch nợ chéo 2 cổng khác tài khoản.

2. **Không phạt nhầm `recordUniversalQrBadSig` (`429`) khi webhook hợp lệ chữ ký nhưng thiếu `currency` (`[sellerId].ts:L110-118`, `seller_universal_qr_service.ts:L1242-1255, L1370-1388`):**
   - Trong `[sellerId].ts:L110`, mọi trường hợp `verified.verified === false` đều bị đẩy vào `recordUniversalQrBadSig` (quá 8 lần sẽ khóa `429` 5 phút).
   - Do đó, khi chữ ký HMAC/Token **đã hợp lệ** nhưng sự kiện thanh toán thật (`!isTestPing`) trên `HITPAY` / `CUSTOM_WEBHOOK:CUSTOM` (hoặc có `currency_path`) bị thiếu `currency`, cần giữ `verified: true` và gắn cờ `missingCurrency: true` (hoặc `currency: ''`) để `[sellerId].ts` bỏ qua/trả `status: 'MISSING_WEBHOOK_CURRENCY'` (không phạt `bad-sig`, không chặn test ping hợp lệ vốn không mang `currency`).

3. **Chốt 1 hành vi duy nhất khi OCR không trả timestamp (`verify-qr-slip.ts`):**
   - Chọn **`400 SLIP_TIMESTAMP_MISSING`** kiểm tra **trước** `recordUniversalQrEventAtomic` (không làm cháy `transRef`, nhất quán với `400 SLIP_TIMESTAMP_BEFORE_ORDER` và `400 SLIP_TIMESTAMP_INVALID`).

4. **Cập nhật 2 mock cũ trong `Suite #108` (`scripts/tests/test_universal_qr_payment_core_v1.ts:L646-680`):**
   - `mockEasySlipFetch` (`L646`) và `mockSlipOkFetch` (`L673`) hiện không có `date`/`transTimestamp`. Cần bổ sung timestamp hiện hành cho 2 mock happy-path này để không gãy kiểm thử chống replay cross-shop `THSLIP_CROSS_SHOP_0001`.

5. **Ràng buộc an toàn khi gộp Lựa chọn 2 (3 lỗi UI nhỏ):**
   - `ProductDetailModal.tsx`: giữ nguyên `t('publicStore.loginToBuyBtn')` và `flex-1 sm:flex-[1.55]` (để xanh `Suite #70` và `Suite #105`); áp dụng `disabled={isOutOfStock || isRiskChecking || isRiskBlocked}` + nhãn `t('productDetailModal.outOfStock')` đồng bộ ở cả **Desktop (`L2105-2121`)** lẫn **Mobile (`L2716-2730`)**.
   - Nhãn thông số (`Thương hiệu`, `Kết nối / Chuẩn cắm`, `Bảo hành`, `Xuất xứ`, v.v.): đặt 100% khóa dịch vào **`src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json`** (đủ 6 ngôn ngữ, `0` byte thêm vào `src/locales/*.json` giữ `th-*.js = 648.49 KiB < 650 KiB`, `0` toán tử `isEn ?` giữ `check:i18n = 0/0`).
   - `MultiLineAnalyticsChart.tsx`: kẹp `cp1y`/`cp2y` trong `[paddingTop, paddingTop + chartHeight]` (không đụng `truncate` của `Suite #105`).

---

## 3. Khuyến Nghị Thực Thi
- **Khuyến nghị chọn:** **Lựa chọn 1 + gộp Lựa chọn 2** cùng **5 chốt biên bổ sung** ở trên trong 1 đợt nguyên tử duy nhất (vì phạm vi rất gọn: ~`6–8` tệp code/locale + `Suite #108`, `0` migration D1 mới).
- **Ước lượng thời gian:** **`12–20 phút`** (sửa code + cập nhật `Suite #108` + chạy `110/110` Clean-Worktree + deploy 2 miền + kiểm chứng live & trực quan).
