# Lần triển khai Cloudflare Pages đầu tiên qua GitHub Actions

Ngày 04/12/2026. Commit triển khai `466affa2861bab14064aaf7531a3659d1d88d8a4`. [GitHub Actions](https://github.com/trduck19-netizen/47-web/actions/runs/47263676232/attempts/2)

## Nguyên nhân và thay đổi

- Lần chạy đầu đã build và kiểm thử thành công, rồi dừng ở bước xác minh vì thiếu secrets triển khai. Hai secrets kho lưu trữ đã được cấu hình và tên của chúng đã được xác nhận qua lần chạy lại. Workflow nằm tại `.github/workflows/ci-deploy-pages.yml`.
- GitHub Actions chạy lại bước triển khai và lấy bản build đã kiểm thử từ chính lần chạy đó. Cloudflare Pages cập nhật cả hai dự án.

## Kiểm thử và kết quả

- Build sạch, kiểm tra TypeScript trang chủ và bộ kiểm thử hồi quy đạt trong job `Test & Clean Build`. [Build](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/build_success.log) · [Kiểm thử](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/test_github_pages_466affa_04_12.log)
- Job triển khai và kiểm tra phiên bản thành công. Cả hai URL production trả HTTP 200 cho `/api/brand`, có dữ liệu thương hiệu và header `X-Build-Id: 466affa`. Phạm vi kiểm tra lần này là API và phiên bản triển khai. [Log triển khai](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/deploy_github_pages_466affa_04_12.log) · [Log production](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/verify_live_github_pages_466affa_04_12.log)
- Production gồm [web khách](https://universal-mall-shop.pages.dev/) và [web quản trị](https://admin-universal-mall.pages.dev/). Các commit chỉ chứa báo cáo và log dùng `[skip ci]` để tránh kích hoạt một bản triển khai khác trong đợt xác nhận `466affa`.

## Khôi phục

Nếu cần, vào Cloudflare Pages và khôi phục bản production trước `0b8b512` cho từng dự án. Có thể đảo riêng thay đổi thiết lập GitHub Actions bằng `git revert 466affa2861bab14064aaf7531a3659d1d88d8a4`. [Hướng dẫn Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
