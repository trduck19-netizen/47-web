# 47-web | Bản sửa vòng 2 cho hệ thống cảnh báo rủi ro

## Thay đổi

| Mục | Cách sửa |
| --- | --- |
| Đặt lại mật khẩu | Endpoint nhắm theo ID thành viên và chỉ xác nhận khi D1 ghi được. Đồng bộ hồ sơ giữ nguyên hash, salt và phiên đã có. Module Cảnh báo lừa đảo hiển thị mã đối chiếu của hostname hiện tại qua API quản trị có xác thực và không lưu cache. |
| Duyệt nội dung sản phẩm | Tách đúng định danh tài khoản và điện thoại theo ngữ cảnh, không nối chữ số qua dòng. Báo cáo trùng đang hiệu lực đưa sản phẩm vào REJECTED; nếu bước rà soát không khả dụng thì yêu cầu thử lại thay vì coi nội dung là sạch. |
| Giỏ hàng và mua ngay | Tra shop theo catalog khi mở lại giỏ, tải lại sau khi lấy focus hoặc khi máy chủ từ chối. Món BLOCKED bị loại khỏi tổng và đơn, phần hợp lệ vẫn có thể thanh toán. Ẩn phần chọn thanh toán trong Buy Now khi BLOCKED. |
| CAUTION/HIGH và alias | Cập nhật nội dung cảnh báo VI/EN theo yêu cầu; thêm alias MB chính xác, không dùng so khớp mơ hồ. |
| Mở khóa gian hàng | Ghi trạng thái ACTIVE/TRIAL khi tạm khóa và khôi phục đúng khi mở. Với bản ghi cũ không có dữ liệu trạng thái gốc, yêu cầu admin chọn trạng thái đã xác minh. Không đổi chính sách HARD_BLOCK. |

Mã thay đổi tập trung ở các endpoint admin members/sellers/scam-risk, seller products, marketplace shop-risk, các service tương ứng, giao diện giỏ/mua ngay/quản trị, và migration `0072_seller_suspension_prior_status`.

## Bằng chứng

- [Kiểm thử reset → login trên SQLite](test_admin_reset_password.log) và [trình duyệt VI/EN](test_cart_risk_round2_browser.log) và [log toàn bộ bộ test](test_scam_risk_round2_full.log).
- [Ảnh Chromium trên dữ liệu tổng hợp](visual_evidence/scam_risk_round2_04_12_fixture/), không phải ảnh live.
- [Đối chiếu TypeScript](tsc_full_check.log) và [xác minh migration cục bộ](d1_migration_round2_local.log). 0072 là migration bổ sung, phải được xác minh trước khi deploy hai dự án Pages.
- Hai ảnh lịch sử `06_admin_kpi_breakdown.webp` và `08_admin_config_formula_20_40_20.webp` giống nhau từng byte theo SHA-256. Không dùng một ảnh tổng hợp để thay thế ảnh production lịch sử.

## Phần cần xác minh trên môi trường production

Chưa dùng dữ liệu live để đặt lại mật khẩu, đăng sản phẩm hoặc tạo đơn. Hai dự án cùng trỏ một D1 không chứng minh các bản đang chạy dùng cùng pepper. Cần đọc mã đối chiếu trên từng hostname trong phiên admin, sau đó xác minh reset → login đúng một lần bằng tài khoản thử được chỉ định. Không xóa tương thích legacy khi vẫn còn người dùng phụ thuộc. Không hứa dữ liệu thử đã được dọn và không thực thi lệnh DELETE.

Sau deploy, chạy `node scripts/verify-pages-release.mjs <git-commit>` để kiểm `X-Build-Id` trên web khách VI/EN và web quản trị. Không coi preview hay build cục bộ là deploy production. Khi cần quay lại, khôi phục hai bản Pages production trước đó và tạo commit revert thay vì ghi đè lịch sử; migration 0072 mang tính bổ sung.
