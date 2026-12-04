# Báo Cáo Thiết Lập GitHub Actions CI/CD Triển Khai Cloudflare Pages (`04/12/2026`)

## 1. Tệp Workflow Đã Thêm
- [`.github/workflows/ci-deploy-pages.yml`](../.github/workflows/ci-deploy-pages.yml) (`CI Test & Deploy Cloudflare Pages`)

## 2. Kiến Trúc & Chốt Chặn An Toàn CI/CD
1. **Job `test-and-build`** (chạy trên `pull_request` vào `main`, `push` vào `main`, và `workflow_dispatch` — **không dùng secrets**):
   - Chạy trên `ubuntu-latest`, Node.js `24` (`npm ci --no-fund --no-audit`).
   - Chạy `npm run check:rule10` (quét rò rỉ secret).
   - Xác định `EXPECTED_BUILD_ID` (`git rev-parse --short HEAD`) và chạy `npm run build -- --require-clean` (gồm `check:i18n`, `tsc -p tsconfig.homepage.json --noEmit`, Lean Guard pre/post, Vite frontend và `esbuild` `dist/_worker.js` nhúng đúng `COMMIT_HASH`).
   - Chạy trọn bộ `npm test` (20 suite gồm cả `test:e2e-wrangler-messages` và `test:e2e-wrangler-trust` chạy trên `dist/_worker.js` vừa build).
   - Chỉ upload artifact `dist/` (`pages-dist-<short_sha>`, giữ 1 ngày) khi chạy trên nhánh `main` (`push` hoặc `workflow_dispatch`).
2. **Job `deploy-pages`** (chỉ chạy khi `needs: test-and-build` PASS **và** nhánh là `refs/heads/main`):
   - Kiểm tra fail-closed sự tồn tại của 2 GitHub Repository Secrets: `CLOUDFLARE_API_TOKEN` và `CLOUDFLARE_ACCOUNT_ID`.
   - Tải đúng artifact `dist/` đã qua kiểm thử từ `test-and-build` và deploy bằng `npx wrangler pages deploy` (đọc đúng quyền tối thiểu `Account → Cloudflare Pages → Edit`) lên cả hai dự án:
     - `universal-mall-shop` (`--branch=main`)
     - `admin-universal-mall` (`--branch=main`)
   - Tự động đối soát live `X-Build-Id` (tối đa 6 lần, mỗi lần cách nhau 5 giây) tại `GET /api/brand` (`CDN-Cache-Control: no-store`) trên cả:
     - `https://universal-mall-shop.pages.dev`
     - `https://admin-universal-mall.pages.dev`

## 3. Bằng Chứng Kiểm Chứng Cục Bộ
- `npm run check:rule10`: `TOTAL_VIOLATIONS=0` (`RULE10_DONE`)
- `npm run check:i18n`: `50/50` files PASS (`0` chuỗi cứng)
- `npm run build`: `exit 0` ([`docs/build_ci_workflow_04_12.log`](build_ci_workflow_04_12.log) — `AdminApp 571.41 KB`, `dist/_worker.js 7.89 MB`, `dist/ 70.72 MB`, Lean Guard `PASS`)
- `npm test`: `exit 0` ([`docs/test_ci_workflow_04_12.log`](test_ci_workflow_04_12.log) — 20/20 suite PASS)
- Live `GET /api/brand` trước khi bật CI deploy: cả 2 domain trả `HTTP/1.1 200 OK` kèm `X-Build-Id: 0b8b512`.

## 4. Phần Cấp Quyền Cần Chủ Tài Khoản Thực Hiện Một Lần (Bảo Mật — Không Qua Chat)
1. Mở Cloudflare Dashboard → **My Profile → API Tokens → Create Token → Create Custom Token**:
   - **Permissions**: `Account` → `Cloudflare Pages` → `Edit`
   - **Account Resources**: `Include` → chọn đúng tài khoản chứa 2 dự án (`Account ID: 9e6387498b4b3426ea4bd7656ff5142d`)
   - Bấm **Continue to summary → Create Token** và sao chép token.
2. Mở [GitHub → Settings → Secrets and variables → Actions](https://github.com/trduck19-netizen/47-web/settings/secrets/actions) → **New repository secret**, tạo 2 secret:
   - `CLOUDFLARE_API_TOKEN` = *(dán trực tiếp token vừa tạo)*
   - `CLOUDFLARE_ACCOUNT_ID` = `9e6387498b4b3426ea4bd7656ff5142d`
3. Sau khi lưu 2 secret, mở tab **Actions → CI Test & Deploy Cloudflare Pages** bấm **Re-run failed jobs** (hoặc **Run workflow** trên nhánh `main`) để xác nhận lần deploy tự động đầu tiên.
