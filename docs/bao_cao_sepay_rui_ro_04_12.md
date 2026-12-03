# Báo cáo sửa luồng SePay và kiểm tra rủi ro mua hàng

Ngày 04/12/2026. Commit mã nguồn `178253c84df6ca163eeeb39e1bbd2834cf982888`.

## Nguyên nhân và cách sửa

- Đơn SePay đã nhận đủ tiền có thể giữ trạng thái chờ thanh toán nếu chưa giải mã được mã giao hàng. Bản sửa ghi nhận đơn đã thanh toán, giữ mã bảo lưu và chặn hết hạn hoặc hoàn tất trước khi giao mã.
- Hai thông báo SePay đồng thời có thể cùng vượt qua bước kiểm tra giao dịch trùng. Bản sửa dùng một giao dịch D1 để ghi biên nhận, cập nhật đơn, kho và thống kê.
- Yêu cầu kiểm tra rủi ro thất bại có thể mở lại nút mua. Bản sửa khóa thao tác mua trong lúc chờ hoặc lỗi và hiển thị nút thử lại bằng Việt/Anh.

## Tệp chính

- Xử lý SePay, giao mã thủ công và đối soát: `functions/services/seller_sepay_service.ts`, `functions/api/seller/sepay/transactions.ts`, `functions/api/seller-orders/multi/[id]/verify-sepay.ts`.
- Bảo vệ đơn chờ giao: `functions/services/d1_service.ts`, `functions/services/escrow_service.ts`.
- Kiểm tra rủi ro: `functions/services/scam_risk_service.ts`, `src/hooks/useShopRiskCheck.ts`, ba màn hình mua hàng, `ShopRiskBanner.tsx` và hai từ điển.

## Kiểm thử và bằng chứng

- Kiểm thử tự động qua các khâu thanh toán, webhook đồng thời, chặn xác nhận trước khi giao, giỏ hàng, phân quyền rủi ro và song ngữ. Lần chạy tổng hợp dừng ở bài tích hợp do giới hạn quyền ghi thư mục Wrangler. Hai bài tích hợp chạy lại trên D1 cục bộ đều đạt. [Bộ kiểm thử tổng hợp](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/test_sepay_risk_04_12.log) · [Kiểm thử tích hợp chạy lại](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/test_sepay_e2e_04_12.log)
- Kiểm tra hồi quy liên shop, voucher, chuỗi giao diện và bí mật trong mã đã đạt. [Log hồi quy](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/test_sepay_regression_04_12.log)
- TypeScript trang chủ đạt. Kiểm tra toàn dự án trả mã 2, với số lỗi theo từng tệp khớp bản trước. [Log TypeScript](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/tsc_full_check.log) · [Bản đối chiếu](https://raw.githubusercontent.com/trduck19-netizen/47-web/8487e94ba85969f7f97090ab7e00ba4577222fe9/docs/tsc_check_fixes.log)
- Kiểm chứng giao diện giới hạn ở tự động hoá cục bộ. Ảnh trạng thái thử lại trên production và giao dịch SePay thật chưa có vì bản mới bị chặn trước khi triển khai.

## Blocked

- Build sạch của `178253c` thành công. Wrangler trên Node 24 dừng ở bước D1 với lỗi `UV_HANDLE_CLOSING`. Lần chạy lại bằng Node 22 nhận mã Cloudflare `7403` từ API D1. Cần xác thực Wrangler bằng thông tin có quyền truy cập đúng tài khoản Cloudflare và cơ sở dữ liệu D1 của dự án. [Log triển khai](https://raw.githubusercontent.com/trduck19-netizen/47-web/41fdae8ee72673e87cfec488697364e95b8a032b/docs/deploy_sepay_risk_04_12.log)
- Web khách ở Việt/Anh và web quản trị đều trả mã bản chạy `8487e94`. [Web khách](https://universal-mall-shop.pages.dev/) · [Web quản trị](https://admin-universal-mall.pages.dev/) · [Log kiểm tra bản đang chạy](https://raw.githubusercontent.com/trduck19-netizen/47-web/41fdae8ee72673e87cfec488697364e95b8a032b/docs/verify_live_sepay_04_12.log)

## Khôi phục

Đảo bản sửa trong Git bằng `git revert 178253c84df6ca163eeeb39e1bbd2834cf982888` nếu cần. Sau khi bản sửa được triển khai, sự cố nghiêm trọng có thể được xử lý bằng cách đưa từng dự án Pages về lần triển khai production `8487e94`. [Hướng dẫn khôi phục Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
