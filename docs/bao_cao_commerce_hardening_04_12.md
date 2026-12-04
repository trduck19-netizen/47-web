# Kiểm chứng thương mại — 04/12/2026

Nhánh làm việc là codex/commerce-hardening. Mốc đối chiếu là 50b898305d209a7b8459bc209dfbac3a72b2bd0e.

## Nguyên nhân và thay đổi

- Hoàn tiền quản trị từng cập nhật dữ liệu trình duyệt. Luồng mới gọi API, đối chiếu giao dịch trừ ví gốc và ghi hoàn tiền Core cùng cập nhật số dư trong giao dịch D1. Hoàn qua đối tác đang có trạng thái chờ đối soát.
- Rút tiền, từ chối và xác nhận trả tiền từng có khoảng trống giữa đọc trạng thái và cập nhật số dư. Bản sửa kiểm tra trạng thái ngay trong lệnh ghi và thực hiện các thay đổi liên quan trong cùng batch.
- Vận đơn từng có dữ liệu và mã giả ở trình duyệt. Tra cứu mới dùng API có giới hạn quyền và hỗ trợ hai cấu trúc bảng đã tồn tại. Thanh toán vật lý ở luồng sản phẩm đang được chặn khi thiếu báo phí xác nhận.
- Cấu hình Vite từng cho phép nhúng pepper vào trình duyệt. Đã bỏ cấu hình và hàm băm phía trình duyệt không có nơi sử dụng. Đăng nhập hiện dùng API phía máy chủ.
- Giao mã trực tiếp kiểm tra trạng thái đặt giữ của mã và kết quả cập nhật đơn. Đơn đã nhận tiền nhưng thiếu mã chuyển sang đã trả tiền, chờ cấp mã.
- Tin mẫu chuyển sang tải khi cần. Hộp tra cứu vận đơn dùng từ điển VI/EN.

## Kiểm chứng

Output gốc tại docs/commerce_transactions.log, docs/commerce_regression.log, docs/commerce_browser.log, docs/commerce_security.log, docs/build_success.log và docs/tsc_full_check.log.

Đối chiếu TypeScript dùng bản main sạch, cùng phiên bản compiler và dependencies. Output tại docs/tsc_main_baseline.log. Script scripts/check-types-regression.mjs kiểm tra diagnostic theo file, mã lỗi và thông báo so với baseline. Lỗi cũ vẫn cần xử lý riêng.

## Công việc còn lại

- Cổng thẻ VNPAY, MoMo và SePay theo shop, gồm callback, đối soát và hoàn tiền từ đối tác.
- Báo phí có chữ ký, địa chỉ theo mã hãng, đặt và hủy vận đơn GHTK/GHN/Viettel Post, cùng xử lý timeout chưa rõ kết quả.
- Kiểm chứng đầy đủ các đường thanh toán vật lý qua giỏ hàng đa shop.
- Phục hồi giao dịch MoMo dở dang khi đã ghi PROCESSING rồi tiến trình bị ngắt.
- Giải ngân escrow còn các nhánh ghi nhiều bước cần chuyển sang cập nhật nguyên tử.
- Kiểm chứng sandbox đối tác khi có tài khoản thử phù hợp và kiểm chứng sau triển khai.

Bản này chưa đủ điều kiện xác nhận toàn bộ kế hoạch hoàn tất hoặc đưa giao dịch thật vào sử dụng.

## Phát hành và khôi phục

Chưa triển khai đợt này. Trước phát hành cần đối chiếu diff, kiểm thử đầy đủ các phần còn lại và gắn báo cáo với commit phát hành. Sau phát hành, khôi phục bằng git revert đúng commit sửa lỗi rồi kiểm thử và triển khai lại.
