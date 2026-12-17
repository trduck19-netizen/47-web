# Lan trien khai Cloudflare Pages dau tien qua GitHub Actions

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

Ngay 04/12/2026. Commit trien khai `466affa2861bab14064aaf7531a3659d1d88d8a4`. [GitHub Actions](https://github.com/trduck19-netizen/47-web/actions/runs/47263676232/attempts/2)

## Nguyen nhan va thay doi

- Lan chay dau da build va kiem thu thanh cong, roi dung o buoc xac minh vi thieu secrets trien khai. Hai secrets kho luu tru da duoc cau hinh va ten cua chung da duoc xac nhan qua lan chay lai. Workflow nam tai `.github/workflows/ci-deploy-pages.yml`.
- GitHub Actions chay lai buoc trien khai va lay ban build da kiem thu tu chinh lan chay do. Cloudflare Pages cap nhat ca hai du an.

## Kiem thu va ket qua

- Build sach, kiem tra TypeScript trang chu va bo kiem thu hoi quy dat trong job `Test & Clean Build`. [Build](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/build_success.log) · [Kiem thu](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/test_github_pages_466affa_04_12.log)
- Job trien khai va kiem tra phien ban thanh cong. Ca hai URL production tra HTTP 200 cho `/api/brand`, co du lieu thuong hieu va header `X-Build-Id: 466affa`. Pham vi kiem tra lan nay la API va phien ban trien khai. [Log trien khai](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/deploy_github_pages_466affa_04_12.log) · [Log production](https://raw.githubusercontent.com/trduck19-netizen/47-web/178964140a9c3d9a9fed313f52894e9a22d592fd/docs/verify_live_github_pages_466affa_04_12.log)
- Production gom [web khach](https://universal-mall-shop.pages.dev/) va [web quan tri](https://admin-universal-mall.pages.dev/). Cac commit chi chua bao cao va log dung `[skip ci]` de tranh kich hoat mot ban trien khai khac trong dot xac nhan `466affa`.

## Khoi phuc

Neu can, vao Cloudflare Pages va khoi phuc ban production truoc `0b8b512` cho tung du an. Co the dao rieng thay doi thiet lap GitHub Actions bang `git revert 466affa2861bab14064aaf7531a3659d1d88d8a4`. [Huong dan Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
