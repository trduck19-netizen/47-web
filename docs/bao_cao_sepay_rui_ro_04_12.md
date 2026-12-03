# Báo cáo sửa luồng SePay và kiểm tra rủi ro mua hàng

Ngày 04/12/2026. Commit sửa SePay và rủi ro `178253c84df6ca163eeeb39e1bbd2834cf982888`. Bản chạy Pages `0b8b512b3863c2e8a2a6254c91bd0c4d11871b5a`.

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
- Kiểm thử bổ sung xác nhận Wrangler vẫn chặn mã thoát lỗi, xử lý được dòng tiến độ khi nhập tệp và yêu cầu JSON hợp lệ cho các truy vấn schema. [Kiểm tra đầu ra Wrangler](https://raw.githubusercontent.com/trduck19-netizen/47-web/0b8b512b3863c2e8a2a6254c91bd0c4d11871b5a/docs/test_d1_file_output_04_12.log) · [Tích hợp D1 cục bộ](https://raw.githubusercontent.com/trduck19-netizen/47-web/0b8b512b3863c2e8a2a6254c91bd0c4d11871b5a/docs/test_d1_deploy_gate_04_12.log)

## Triển khai production

- Lần đầu Wrangler bị từ chối quyền D1. Sau khi chủ tài khoản duyệt phiên đăng nhập Wrangler, D1 đọc được. Wrangler sau đó in dòng tiến độ trước JSON vào lần chạy tệp SQL, gây lỗi phân tích đầu ra. Sửa `scripts/verify-and-apply-d1-migrations.mjs` để dùng mã thoát cho lần chạy tệp, với truy vấn kiểm tra schema riêng vẫn yêu cầu JSON. [Log lần đầu](https://raw.githubusercontent.com/trduck19-netizen/47-web/41fdae8ee72673e87cfec488697364e95b8a032b/docs/deploy_sepay_risk_04_12.log)
- Build, đối chiếu phiên bản schema D1 và triển khai hai dự án Pages thành công. [Build](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/build_success.log) · [Kiểm tra D1](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/d1_migration_verify.log) · [Log triển khai](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/deploy_sepay_risk_live_04_12.log)
- Web khách ở `/` và `/en/`, cùng web quản trị đều trả `X-Build-Id: 0b8b512`. API công khai trả `HTTP 200` và đúng gian hàng được chọn từ dữ liệu thật. HTML ban đầu của `/en/` có `lang=vi`. Sau khi tải, trang tiếng Anh có `lang=en` và hiển thị các nhãn tiếng Anh đã đối chiếu. Phạm vi production là kiểm tra chỉ đọc, chưa chạy giao dịch SePay thật. [Web khách](https://universal-mall-shop.pages.dev/) · [Web quản trị](https://admin-universal-mall.pages.dev/) · [Log production](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/verify_live_sepay_release_04_12.log)

## Khôi phục

Đảo bản sửa trong Git bằng `git revert 178253c84df6ca163eeeb39e1bbd2834cf982888` nếu cần. Nếu cần khôi phục production, có thể xử lý bằng cách đưa từng dự án Pages về lần triển khai production `8487e94`. [Hướng dẫn khôi phục Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
