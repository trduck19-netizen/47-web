# Bao Cao Thiet Lap GitHub Actions CI/CD Trien Khai Cloudflare Pages (`04/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tep Workflow Da Them
- [`.github/workflows/ci-deploy-pages.yml`](../.github/workflows/ci-deploy-pages.yml) (`CI Test & Deploy Cloudflare Pages`)

## 2. Kien Truc & Chot Chan An Toan CI/CD
1. **Job `test-and-build`** (chay tren `pull_request` vao `main`, `push` vao `main`, va `workflow_dispatch` — **khong dung secrets**):
   - Chay tren `ubuntu-latest`, Node.js `24` (`npm ci --no-fund --no-audit`).
   - Chay `npm run check:rule10` (quet ro ri secret).
   - Xac dinh `EXPECTED_BUILD_ID` (`git rev-parse --short HEAD`) va chay `npm run build -- --require-clean` (gom `check:i18n`, `tsc -p tsconfig.homepage.json --noEmit`, Lean Guard pre/post, Vite frontend va `esbuild` `dist/_worker.js` nhung dung `COMMIT_HASH`).
   - Chay tron bo `npm test` (20 suite gom ca `test:e2e-wrangler-messages` va `test:e2e-wrangler-trust` chay tren `dist/_worker.js` vua build).
   - Chi upload artifact `dist/` (`pages-dist-<short_sha>`, giu 1 ngay) khi chay tren nhanh `main` (`push` hoac `workflow_dispatch`).
2. **Job `deploy-pages`** (chi chay khi `needs: test-and-build` PASS **va** nhanh la `refs/heads/main`):
   - Kiem tra fail-closed su ton tai cua 2 GitHub Repository Secrets: `CLOUDFLARE_API_TOKEN` va `CLOUDFLARE_ACCOUNT_ID`.
   - Tai dung artifact `dist/` da qua kiem thu tu `test-and-build` va deploy bang `npx wrangler pages deploy` (doc dung quyen toi thieu `Account → Cloudflare Pages → Edit`) len ca hai du an:
     - `universal-mall-shop` (`--branch=main`)
     - `admin-universal-mall` (`--branch=main`)
   - Tu dong doi soat live `X-Build-Id` (toi da 6 lan, moi lan cach nhau 5 giay) tai `GET /api/brand` (`CDN-Cache-Control: no-store`) tren ca:
     - `https://universal-mall-shop.pages.dev`
     - `https://admin-universal-mall.pages.dev`

## 3. Bang Chung Kiem Chung Cuc Bo
- `npm run check:rule10`: `TOTAL_VIOLATIONS=0` (`RULE10_DONE`)
- `npm run check:i18n`: `50/50` files PASS (`0` chuoi cung)
- `npm run build`: `exit 0` ([`docs/build_ci_workflow_04_12.log`](build_ci_workflow_04_12.log) — `AdminApp 571.41 KB`, `dist/_worker.js 7.89 MB`, `dist/ 70.72 MB`, Lean Guard `PASS`)
- `npm test`: `exit 0` ([`docs/test_ci_workflow_04_12.log`](test_ci_workflow_04_12.log) — 20/20 suite PASS)
- Live `GET /api/brand` truoc khi bat CI deploy: ca 2 domain tra `HTTP/1.1 200 OK` kem `X-Build-Id: 0b8b512`.

## 4. Phan Cap Quyen Can Chu Tai Khoan Thuc Hien Mot Lan (Bao Mat — Khong Qua Chat)
1. Mo Cloudflare Dashboard → **My Profile → API Tokens → Create Token → Create Custom Token**:
   - **Permissions**: `Account` → `Cloudflare Pages` → `Edit`
   - **Account Resources**: `Include` → chon dung tai khoan chua 2 du an (`Account ID: 9e6387498b4b3426ea4bd7656ff5142d`)
   - Bam **Continue to summary → Create Token** va sao chep token.
2. Mo [GitHub → Settings → Secrets and variables → Actions](https://github.com/trduck19-netizen/47-web/settings/secrets/actions) → **New repository secret**, tao 2 secret:
   - `CLOUDFLARE_API_TOKEN` = *(dan truc tiep token vua tao)*
   - `CLOUDFLARE_ACCOUNT_ID` = `9e6387498b4b3426ea4bd7656ff5142d`
3. Sau khi luu 2 secret, mo tab **Actions → CI Test & Deploy Cloudflare Pages** bam **Re-run failed jobs** (hoac **Run workflow** tren nhanh `main`) de xac nhan lan deploy tu dong dau tien.
