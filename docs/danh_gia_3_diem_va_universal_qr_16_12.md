# Đánh Giá Kỹ Thuật: 3 Điểm Bảo Mật Thanh Toán & Vệ Sinh Webhook Universal QR (Chặng 8)

- **Ngày đối chiếu:** `16/12/2026`
- **Nền mã nguồn kiểm tra:** `HEAD e755c972` (`X-Build-Id: 26c2faa4`, `110/110` test suites PASS)
- **Kết luận tổng quát:** **Cả 3/3 phát hiện của Gemini đều ĐÚNG 100%** khi đối chiếu trực tiếp từng dòng code hiện tại. Khi triển khai bản vá, cần lưu ý thêm **4 bẫy kỹ thuật thực tế** bên dưới để tránh nổ lỗi `CHECK constraint` của D1 và bịt kín hoàn toàn kẽ hở thanh toán chéo cổng.

---

## 1. Đối Chiếu Chi Tiết Từng Mục Trên Mã Nguồn Thật

### Mục 1 — `[P1 HIGH]` Khóa khớp đơn vị tiền tệ trên Webhook Universal QR: **ĐÚNG 100% (Rất nghiêm trọng)**
- **Bằng chứng trong code hiện tại:**
  - Tại [`functions/services/seller_universal_qr_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_universal_qr_service.ts#L1538-L1585): Hàm `findMatchingUniversalQrIntent` ở nhánh 1 (`external_intent_id`, `L1539–1551`) và nhánh 2 (`payment_memo_code` `P47[A-Z0-9]{8}`, `L1554–1567`) tìm `intent` của `sellerId` mà **không lọc `settlement_currency`** (chỉ nhánh 3 `EXACT_AMOUNT_ONLY` tại `L1574` mới có `AND settlement_currency = ?`).
  - Tại [`functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/qr/[slug]/seller/[sellerId].ts#L145-L205): Trước khi so sánh `ev.receivedMinorAmount < intent.payable_minor_amount` (`L149`, `L186`) và gọi `settleUniversalQrIntentAtomic` (`L196`), code **chưa hề kiểm tra `ev.currency === intent.settlement_currency.toUpperCase()`**.
- **Kịch bản khai thác thực tế:**
  1. **Cổng đa tiền tệ (`HITPAY`, `CUSTOM_WEBHOOK:CUSTOM`):** Đơn hàng `$100.00 USD` (`payable_minor_amount = 10000` cents), kẻ tấn công thanh toán `100.00 THB` (`10000` satang ≈ `$2.90`) kèm đúng mã `P47...` -> `10000 >= 10000` tự động gạch nợ đơn `$100`.
  2. **Thanh toán chéo 2 cổng của cùng 1 Seller:** Seller bật song song `HITPAY` (`USD`) và `CASSO` (`VND`). Khách tạo đơn `$100.00 USD` (`payable_minor_amount = 10000`, mã `P47ABCDEF12`) nhưng đem mã `P47ABCDEF12` chuyển khoản **`10.000 VND`** (`~$0.39`) vào tài khoản VietQR Casso của Seller -> Webhook Casso khớp `P47ABCDEF12` và thấy `10000 >= 10000` -> tự động hoàn tất đơn `$100`!

### Mục 2 — `[P1 HIGH]` Chặn nộp biên lai cũ trước thời điểm tạo đơn ở Thai Slip OCR: **ĐÚNG 100%**
- **Bằng chứng trong code hiện tại:**
  - Tại [`functions/services/seller_universal_qr_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_universal_qr_service.ts#L1395-L1482): `verifyThaiSlipViaOcrProvider` mới chỉ trích xuất `{ transRef, amountMinorThb, rawData }`, **chưa đọc thời gian giao dịch của biên lai** và **chưa kiểm tra mã tiền tệ biên lai (`THB` / `764`)**.
  - Tại [`functions/api/seller-orders/multi/[id]/verify-qr-slip.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/[id]/verify-qr-slip.ts#L173-L269): Chưa đối chiếu thời gian biên lai với `intent.created_at` và chưa khóa cứng `intent.settlement_currency === 'THB'`.
- **Hệ quả:** Dù `THAI_SLIP_OCR` đã chặn nộp lại biên lai từng gửi lên sàn, nếu người mua từng chuyển khoản `>= payable_minor_amount` THB cho tài khoản PromptPay của Seller ở một giao dịch ngoài sàn trước đó (chưa từng nộp lên sàn), họ có thể lấy ảnh biên lai cũ đó nộp cho đơn mới để được duyệt tự động.

### Mục 3 — `[P2 LOW]` Vệ sinh Webhook QR (`MAX_WEBHOOK_BYTES` UTF-8 & ẩn `err?.message` khi lỗi `500`): **ĐÚNG 100%**
- **Bằng chứng trong code hiện tại:**
  - Tại [`functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/qr/[slug]/seller/[sellerId].ts#L76-L80): `if (rawBody.length > MAX_WEBHOOK_BYTES)` đo số code-unit UTF-16 thay vì số byte UTF-8 thật (chuỗi 60.000 ký tự UTF-8 3-byte nặng `180 KB` nhưng `rawBody.length = 60000 < 65536`, lọt qua khi gửi `Transfer-Encoding: chunked` không có `Content-Length`).
  - Tại [`functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/qr/[slug]/seller/[sellerId].ts#L214-L219): Nhánh `catch` trả thẳng `err?.message` ra HTTP `500`, có thể làm lộ thông báo lỗi nội bộ D1/SQL.

---

## 2. Bốn Bẫy Kỹ Thuật Cần Kẹp Vào Khi Vá (Tránh Lỗi Phát Sinh)

1. **Bẫy 1 — `CHECK constraint` trên cột `seller_qr_payment_intents.status`:**
   - Trong [`functions/migrations/0108_universal_qr_payment_core_v1.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/migrations/0108_universal_qr_payment_core_v1.sql#L56), cột `status` có ràng buộc:
     `CHECK (status IN ('PENDING', 'PAID', 'UNDERPAID', 'EXPIRED', 'LATE_PAID_REVIEW', 'CANCELLED', 'MANUAL_REVIEW'))`.
   - Vì vậy khi phát hiện lệch tiền tệ:
     - Ghi `'CURRENCY_MISMATCH'` vào `seller_qr_webhook_events.process_result` (cột `TEXT` tự do).
     - Nhưng trên bảng `seller_qr_payment_intents`, **bắt buộc chuyển `status = 'MANUAL_REVIEW'`** (tuyệt đối không `UPDATE status = 'CURRENCY_MISMATCH'` vì SQLite/D1 sẽ văng lỗi `CHECK constraint failed`).

2. **Bẫy 2 — `CUSTOM_WEBHOOK` bỏ quên `currency_path`, `HITPAY` tính sai `exponent`, và `normalizeFxCurrency` văng `400`:**
   - Trong [`seller_universal_qr_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_universal_qr_service.ts#L1351-L1388), nhánh `CUSTOM_WEBHOOK` hiện chưa đọc `pubAcc.currency_path || preset.currency_path` mà gán cứng `gateway.settlement_currency` (`L1382`). Cần đọc trường tiền tệ từ payload; nếu là cổng đa tiền tệ (`HITPAY`, hoặc `CUSTOM_WEBHOOK` với preset `CUSTOM` / có cấu hình `currency_path`) thì **bắt buộc payload phải có `currency`**, còn 9 preset ngân hàng nội địa đơn tiền tệ cố định (`MOOTA`/`CEKMUTASI`=`IDR`, `PAYACTION`/`POPBILL`=`KRW`, `VOMSIS`=`TRY`, `VMQ`=`CNY`, `ECPAY_VA`=`TWD`, `TPAY`=`PLN`, `SBP_TOCHKA`=`RUB`) và các cổng cố định (`PAYOS`/`CASSO`=`VND`, `OPENPIX`=`BRL`) thì fallback về đúng đồng tiền bản địa cố định của preset/provider (`preset.default_currency` / `provider.default_currency` — đồng thời nên khóa `prepareSellerQrGatewayWrite` không cho lưu sai đồng tiền bản địa trên các cổng đơn tiền tệ cố định này).
   - Ở nhánh `HITPAY` (`L1249–1250`) và `CUSTOM_WEBHOOK`, phải tính `evExponent = isSupportedFxCurrency(evCurrency) ? getCurrencyExponent(evCurrency) : 2` từ **`evCurrency` thực nhận** trước khi gọi `parseAmountToMinor(...)`, thay vì dùng `exponent` của `gateway.settlement_currency`. Không gọi thẳng `normalizeFxCurrency(rawCurrency)` khi parse sự kiện vì mã tiền lạ ngoài 21 mã (như `AUD`, `AED`) sẽ văng `400` trước khi kịp ghi `CURRENCY_MISMATCH` + chuyển `intent` sang `MANUAL_REVIEW`.

3. **Bẫy 3 — Trường `[invalid URL]` bị che trong đề bài Mục 2 là `data.date` của EasySlip:**
   - Bộ lọc liên kết đã tự biến `data.date` (đuôi `.date` trùng TLD) thành `[invalid URL]`.
   - Cấu trúc trường thời gian chuẩn cần parse:
     - **EasySlip API v1:** `data.date` (ISO-8601 có offset, ví dụ `"2026-12-16T14:20:00+07:00"`), tiền tệ nếu có (`data.amount?.currency` hoặc mã ISO `THB` / `764`).
     - **SlipOK API:** `data.transTimestamp` (ISO UTC, ví dụ `"2026-12-16T07:20:00.000Z"`) hoặc ghép `data.transDate` (`YYYYMMDD`) + `data.transTime` (`HH:mm:ss`) chuẩn múi giờ `+07:00` (`${Y}-${M}-${D}T${time}+07:00`).
   - Nếu `intent.settlement_currency.toUpperCase() !== 'THB'` hoặc biên lai có trường currency khác `THB`/`764` -> từ chối ngay; nếu `slipTimestampMs < Date.parse(intent.created_at) - 120_000` -> trả `400 SLIP_TIMESTAMP_BEFORE_ORDER` (kiểm tra trước `settleUniversalQrIntentAtomic`); nếu không parse được timestamp hợp lệ -> từ chối an toàn / chuyển `MANUAL_REVIEW`, không tự động gạch nợ.

4. **Bẫy 4 — Ẩn `err?.message` ở cả 2 route QR khi trả `500`:**
   - Ngoài [`functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/qr/[slug]/seller/[sellerId].ts#L216), nên ẩn luôn `err?.message` ở khối `catch` `500` cuối file [`functions/api/seller-orders/multi/[id]/verify-qr-slip.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/[id]/verify-qr-slip.ts#L289) (khi `err` không phải `SellerGatewayConfigError`).

---

## 3. Bản Prompt Đã Tinh Chỉnh Sẵn Sàng Thực Thi 1 Lần Xuyên Suốt

```text
Hãy vá trọn gói 3 điểm bảo mật thanh toán & vệ sinh webhook cho Chặng 8 Universal QR (trên nền HEAD e755c972 / X-Build-Id 26c2faa4):

1. [P1 HIGH — Khóa khớp đơn vị tiền tệ trên Webhook Universal QR] Tại `functions/services/seller_universal_qr_service.ts` và `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`:
   - Chuẩn hóa `ev.currency` chữ hoa (`String(raw || '').trim().toUpperCase()`, không để `normalizeFxCurrency` văng sớm trước khi ghi log mismatch). Với cổng đa tiền tệ (`HITPAY`, `CUSTOM_WEBHOOK` preset `CUSTOM` hoặc có cấu hình `currency_path`), bắt buộc đọc `currency` từ payload (thiếu thì từ chối `MISSING_WEBHOOK_CURRENCY`) và tính `exponent` theo chính `ev.currency` trước khi gọi `parseAmountToMinor`. Với các provider/preset ngân hàng nội địa đơn tiền tệ cố định (`PAYOS`/`CASSO`=VND, `OPENPIX`=BRL, 9 preset quốc gia của `CUSTOM_WEBHOOK`), nếu payload không có `currency` thì fallback về đúng `default_currency` cố định của provider/preset (và khóa `prepareSellerQrGatewayWrite` không cho cấu hình lệch đồng tiền bản địa trên các cổng cố định này).
   - Trong `[sellerId].ts`, trước khi so sánh `ev.receivedMinorAmount` với `intent.payable_minor_amount` (kể cả khi khớp qua `API_ORDER_ID` hay `payment_memo_code` `P47...`), bắt buộc kiểm tra `ev.currency === intent.settlement_currency.toUpperCase()`. Nếu lệch tiền tệ -> ghi `seller_qr_webhook_events.process_result = 'CURRENCY_MISMATCH'` và chuyển `seller_qr_payment_intents.status = 'MANUAL_REVIEW'` (lưu ý giữ đúng CHECK constraint của bảng `seller_qr_payment_intents`), tuyệt đối không gọi `settleUniversalQrIntentAtomic`.

2. [P1 HIGH — Chặn nộp biên lai cũ trước thời điểm tạo đơn ở Thai Slip OCR] Tại `functions/services/seller_universal_qr_service.ts` (`verifyThaiSlipViaOcrProvider`) và `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts`:
   - Trích xuất `transTimestampMs` thực tế của biên lai từ EasySlip (`data.date` chuẩn ISO-8601) và SlipOK (`data.transTimestamp` hoặc ghép `data.transDate` YYYYMMDD + `data.transTime` HH:mm:ss theo UTC+7 `+07:00`), cùng mã tiền tệ biên lai (nếu có phải là `THB`/`764`, đồng thời khóa cứng `intent.settlement_currency.toUpperCase() === 'THB'`).
   - Trong `verify-qr-slip.ts`: trả `400 SLIP_TIMESTAMP_BEFORE_ORDER` nếu `transTimestampMs < Date.parse(intent.created_at) - 120_000` (dung sai tối đa 120 giây); nếu biên lai không parse được thời gian hợp lệ thì đưa về `MANUAL_REVIEW` / từ chối an toàn, tuyệt đối không auto-settle.

3. [P2 LOW — Vệ sinh Webhook & Slip Route] Tại `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts` (và khối catch 500 của `verify-qr-slip.ts`):
   - Kiểm tra `MAX_WEBHOOK_BYTES` bằng số byte UTF-8 thật (`new TextEncoder().encode(rawBody).byteLength > MAX_WEBHOOK_BYTES`).
   - Không trả trực tiếp `err?.message` thô trong JSON response `500` ở khối `catch` không xác định.

4. [Kiểm thử hồi quy & Deploy]:
   - Bổ sung vào `Suite #108` (`scripts/tests/test_universal_qr_payment_core_v1.ts`) tối thiểu 3 test case: (i) Webhook HitPay/Custom gửi đúng mã `P47...` và `receivedMinorAmount = 10000` nhưng `currency = 'THB'` cho intent `'USD'` -> bị chặn `process_result = 'CURRENCY_MISMATCH'`, intent chuyển `'MANUAL_REVIEW'`, không settle đơn; (ii) Webhook chéo cổng (`CASSO` VND gửi `10000` kèm `P47...` của intent `'USD'`) -> bị chặn `CURRENCY_MISMATCH`, không settle đơn; (iii) Nộp biên lai SlipOK/EasySlip hợp lệ có thời gian giao dịch trước `intent.created_at` 10 phút -> bị chặn `400 SLIP_TIMESTAMP_BEFORE_ORDER`.
   - Cập nhật `CHANGELOG.md` / `KNOWN_ISSUES.md` / báo cáo `docs/`, chạy `node scripts/run-release-verification.mjs --clean-worktree` (`110/110` suites PASS), deploy đồng bộ qua `node scripts/deploy-all.mjs` và push lên `main`.
```
