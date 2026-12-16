# Đánh Giá Bảo Mật Thực Tế: Người Dùng Ấn F12 (DevTools) Thấy Được Gì Trên Universal Mall (`47-web`)?

- **Ngày kiểm tra:** `16/12/2026`
- **Nền mã nguồn đối chiếu:** `HEAD e755c972` (`X-Build-Id: 26c2faa4`)
- **Kết luận nhanh:** **AN TOÀN trước khách truy cập / đối thủ bấm F12 dò web.** Không lộ mã nguồn Backend Cloudflare Workers, không lộ CSDL D1, không lộ khóa bí mật hệ thống/API Key thanh toán của Shop, không lộ kho mã thẻ/sản phẩm số chưa mua. Tuy nhiên có **1 thói quen bảo mật rất quan trọng cho Chủ Sàn & Chủ Shop** (về `localStorage` & Extension trình duyệt) cần nắm rõ.

---

## 1. Giải Mã 2 Chi Tiết "Nhìn Hơi Lạ" Ngay Trong Ảnh Chụp F12 Của Bạn

1. **Chuỗi mã hóa dài `bis_register="W3sibWFzdGVyIjp0cnVl..."` trên thẻ `<body>`:**
   - **Không phải code hay dữ liệu rò rỉ của web `47-web`.**
   - Giải mã Base64 chuỗi này ra là: `[{"master":true,"extensionId":"eppiocemhmnlbhjplcgkofciiegomcon","adblockerStatus":{...}}]`.
   - Đây là thuộc tính do **Extension VPN / Chặn quảng cáo cài trên trình duyệt Cốc Cốc của riêng máy bạn** tự chèn vào trang web khi hiển thị. Khách khác mở web sẽ không có dòng này.
2. **Báo hiệu `❌ 51` ở góc phải trên cùng của khung F12:**
   - Trên trình duyệt Chromium sạch (đợt kiểm tra trực quan toàn sàn `16/12`), web đạt **`0` lỗi Console & `0` lỗi API 5xx**.
   - Các dòng đỏ trên Cốc Cốc chủ yếu là `ERR_BLOCKED_BY_CLIENT` do trình chặn quảng cáo tích hợp của Cốc Cốc chặn script thống kê/quảng cáo hoặc ngắt kết nối nền khi mở tab lâu, không ảnh hưởng tới hoạt động mua bán của web.

---

## 2. Người Bất Kỳ Ấn `F12` Xem Được Những Gì? (100% Đúng Thiết Kế Web Công Khai)

| Tab trong F12 | Thứ họ nhìn thấy | Đánh giá an toàn |
| :--- | :--- | :--- |
| **Elements / Sources** | HTML/CSS giao diện, ảnh `.webp`, từ điển 6 ngôn ngữ, và các file JS giao diện đã nén/rút gọn tên biến (`sourcemap: false` trong [`vite.config.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/vite.config.ts#L26), `0` file `.map` trong `dist/`). | **An toàn** — không xem được code TypeScript gốc. |
| **Biến `VITE_*` trong JS** | Chỉ có 3 giá trị công khai bắt buộc cho trình duyệt: `VITE_TURNSTILE_SITE_KEY` (mã công khai widget chống bot), `VITE_GOOGLE_CLIENT_ID` (mã nút Google Login), `VITE_SITE_URL` ([`AuthModal.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/AuthModal.tsx#L22-L71)). | **An toàn** — `0` khóa bí mật (`SECRET` / `PEPPER`). |
| **Network (API)** | Dữ liệu gian hàng/sản phẩm công khai, thông tin số tài khoản/QR công khai khi thanh toán đơn, và **dữ liệu của chính tài khoản họ đang đăng nhập**. | **An toàn** — mọi API của người khác hoặc của Admin đều chặn bởi chữ ký JWT & phân quyền Role trên D1. |
| **Application (Storage)** | Cài đặt giao diện (`pine_theme`), giỏ hàng tạm và token phiên đăng nhập **của chính họ** (`pine_auth_token`). | **Bình thường với người ngoài**, nhưng xem lưu ý mục 4 bên dưới cho máy Admin/Seller. |

*(Lưu ý nhỏ: Vì web khách và web admin dùng chung gói build `dist/`, nếu ai mò kỹ tên file JS sẽ thấy tên giao diện `AdminApp-*.js`, nhưng đó chỉ là khung giao diện trống — không có token `ADMIN`/`SUPER_ADMIN` ký bởi `JWT_SECRET` trên server thì mọi API quản trị đều trả `401/403`, không lấy được bất kỳ dữ liệu nào).*

---

## 3. Những Thứ TUYỆT ĐỐI KHÔNG THỂ Xem Được Dù Có Mở F12

1. **Toàn bộ code xử lý Backend & Thanh toán** ([`functions/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts)) và **55+ bảng CSDL Cloudflare D1** (`47webdanganh`) — nằm hoàn toàn trên máy chủ Cloudflare Edge.
2. **Toàn bộ khóa bí mật máy chủ:** `JWT_SECRET`, `MARKETPLACE_CODE_KEY` (khóa chủ AES-256-GCM), `PASSWORD_PEPPER`, `TURNSTILE_SECRET_KEY`.
3. **API Key / Webhook Secret của các Chủ Shop** (SePay, PayOS, HitPay, EasySlip, SlipOK, Discord/Telegram Bot) & **MCP/AI API Key** — đã mã hóa AES-256-GCM hoặc băm một chiều SHA-256 trong D1; API trả về trình duyệt chỉ hiện `key_prefix` che dấu (`****`).
4. **Kho mã thẻ / Giftcode / File sản phẩm số trên R2 khi chưa trả tiền** — chỉ giải mã và cấp link tải sau khi server xác thực đơn đã `PAID`.
5. **Mật khẩu và thông tin riêng tư của thành viên khác** — mật khẩu băm `PBKDF2 + Pepper` không bao giờ trả về trong JSON API ([`login.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/auth/login.ts#L531-L552)).

---

## 4. Ba Điểm Thực Tế Cần Lưu Ý & Hướng Củng Cố Thêm

1. **Quan trọng nhất — Không dán code lạ vào F12 Console & Không cài Extension lạ trên trình duyệt đăng nhập Admin/Shop:**
   - Hiện tại token đăng nhập (`pine_auth_token`, `pine_admin_sync_key`) đang lưu ở `localStorage` ([`authService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/authService.ts#L39), [`AdminApp.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/AdminApp.tsx#L64-L65)).
   - Khách ngoài bấm F12 trên máy họ thì không sao cả. Nhưng trên **chính máy của bạn (Admin/Chủ Shop)**, bất kỳ Extension trình duyệt nào có quyền đọc mọi trang web (như một số VPN/Adblock miễn phí không rõ nguồn gốc) hoặc đoạn mã lạ mà kẻ lừa đảo dụ dán vào tab Console F12 đều có thể đọc `localStorage` để lấy token phiên đăng nhập.
   - **Khuyến nghị thực hành ngay:** Tạo riêng **1 Profile trình duyệt sạch (0 Extension ngoài)** chuyên dùng để đăng nhập `admin-universal-mall.pages.dev` và quản trị Shop.
   - **Hướng nâng cấp kỹ thuật về sau (Chặng Bảo mật Phiên):** Chuyển `pine_auth_token` sang **`HttpOnly; Secure; SameSite=Lax` Cookie** để JavaScript trong F12 không thể chạm tới token.
2. **Không đăng nhập tài khoản Admin/Seller trên máy tính công cộng ( hoặc luôn Đăng xuất / dùng Ẩn danh):**
   - Bộ nhớ `localStorage` lưu cache hồ sơ cơ bản của tài khoản vừa đăng nhập trên trình duyệt đó ([`authService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/authService.ts#L48-L76)); nếu để nguyên máy không đăng xuất cho người khác ngồi vào bấm F12 -> `Application -> Local Storage`, họ sẽ thấy phiên và thông tin tài khoản của bạn.
3. **Che thông báo `err.message` thô khi lỗi `500`:**
   - Một vài API (như [`login.ts#L568`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/auth/login.ts#L568) hoặc nhánh webhook QR vừa nêu ở mục trước) khi gặp lỗi hệ thống `500` vẫn trả chuỗi `error: String(err)`. Không lộ khóa bí mật nhưng có thể lộ tên bảng nội bộ trên tab Network khi lỗi — có thể gom dọn sang thông báo lỗi tĩnh chung.

---

## 5. Có Thể Khóa Cứng Nút `F12` Để Không Cho Xem Bất Cứ Thông Tin Nào Không?

### 5.1. Sự thật kỹ thuật: **KHÔNG THỂ khóa 100% ở phía trình duyệt**
Bất kỳ website nào (kể cả Shopee, Amazon, Binance hay Vietcombank) muốn hiển thị sản phẩm lên màn hình thì máy chủ **bắt buộc phải gửi dữ liệu hiển thị (HTML, CSS, ảnh, JS giao diện, giá bán)** về máy người xem.

Các đoạn script *"chặn phím F12 / chặn chuột phải / treo `debugger;`"* chia sẻ trên mạng **chỉ chặn được người dùng bình thường bấm nhầm**, còn với người cố tình dò xét thì **vô tác dụng 100%** vì họ vượt qua trong 2 giây bằng 4 cách mà website không có quyền chặn:
1. Mở sẵn khung DevTools từ Menu trình duyệt (`⋮ -> Công cụ cho nhà phát triển`) ở tab trống **trước khi** truy cập vào web.
2. Gõ `view-source:https://universal-mall-shop.pages.dev` trực tiếp trên thanh địa chỉ hoặc tắt JavaScript.
3. Bấm nút `Deactivate breakpoints` trong DevTools để vô hiệu hóa mọi bẫy `debugger;`.
4. Dùng công cụ ngoài trình duyệt (`curl`, Postman, Python) gọi thẳng URL mà không cần mở trình duyệt.

### 5.2. Tác hại lớn nếu cố cài script "Khóa F12 / Chặn chuột phải" lên sàn thương mại điện tử
- **Nhận nhầm làm đơ màn hình khách đang thanh toán:** Các script phát hiện mở F12 dựa trên độ lệch kích thước cửa sổ (`outerWidth - innerWidth`) thường xuyên **nhận nhầm** thanh bên của Cốc Cốc/Edge, chế độ chia đôi màn hình iPad/điện thoại hoặc bàn phím ảo là "đang mở F12" -> tự xóa trắng trang ngay lúc khách đang quét mã QR chuyển khoản.
- **Khách không copy được mã thanh toán / mã đơn:** Chặn chuột phải hoặc chặn chọn chữ làm khách khó copy mã nội dung chuyển khoản `P47...` hoặc mã vận đơn.
- **Phá hỏng kiểm thử tự động & SEO:** Chặn luôn công cụ đo tốc độ Lighthouse và quy trình kiểm tra tự động Chrome DevTools của chính hệ thống.

### 5.3. Giải pháp ĐÚNG CHUẨN (Cách Facebook, Shopee & Ngân hàng làm để "Mở F12 thoải mái vẫn 0 lộ thông tin nhạy cảm")
Nguyên tắc cốt lõi: **Thứ gì không muốn người dùng thấy thì tuyệt đối không gửi từ Server xuống Trình duyệt.** Nếu muốn siết chặt hơn nữa trên nền hiện tại của `47-web`, nên áp dụng **4 giải pháp thực chất** sau thay vì khóa phím F12:

1. **In cảnh báo đỏ chống lừa đảo `Self-XSS` ngay trong tab Console của F12 (giống Facebook / Shopee / Discord):**
   - Khi ai đó mở F12 -> Console, tự động in dòng cảnh báo lớn màu đỏ: *"DỪNG LẠI! Đây là tính năng dành cho nhà phát triển. Nếu ai đó bảo bạn dán mã vào đây để nhận quà hay mở khóa tính năng, đó là hành vi LỪA ĐẢO chiếm quyền tài khoản!"* -> Bảo vệ Chủ Shop & Khách hàng cực hiệu quả mà không gây lỗi trang.
2. **Tách riêng bản build Web Khách và Web Admin:**
   - Khi build gói cho `universal-mall-shop.pages.dev`, loại bỏ hoàn toàn chunk `AdminApp-*.js` để khách mở F12 trên sàn mua sắm không thấy bất kỳ tên menu hay nhãn giao diện quản trị nào (chỉ gói deploy lên `admin-universal-mall.pages.dev` mới chứa chunk Admin).
3. **Chuyển Token phiên đăng nhập (`pine_auth_token`) sang `HttpOnly; Secure; SameSite=Lax` Cookie:**
   - Trình duyệt tự đính kèm ngầm khi gọi API, còn mở F12 gõ lệnh JavaScript hay dùng Extension đọc `localStorage` sẽ thấy **trống rỗng**.
4. **Chỉ trả tối thiểu trường hiển thị (`Selective D1 Projection`) & ẩn hoàn toàn `err.message` nội bộ khi lỗi `500`:**
   - Tab Network trong F12 lúc đó chỉ còn đúng tên sản phẩm, ảnh, giá bán — đúng 100% những gì đằng nào mắt khách hàng cũng đang nhìn thấy trên màn hình web.
