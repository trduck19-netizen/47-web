# Đánh Giá Quy Trình CI/CD & Đề Xuất Tối Ưu Deploy (`47-web`)

- **Ngày đối chiếu:** 14/12/2026
- **Phạm vi kiểm tra:** Đọc trực tiếp [`.github/workflows/ci-deploy-pages.yml`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.github/workflows/ci-deploy-pages.yml), [`scripts/deploy-all.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/deploy-all.mjs), [`scripts/verify-pages-release.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-pages-release.mjs), [`scripts/build.cjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/build.cjs), [`src/components/TurnstileWidget.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/TurnstileWidget.tsx), [`src/components/AuthModal.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/AuthModal.tsx), [`AGENTS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/AGENTS.md), [`.agents/rules/release-gates-and-cloudflare.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/release-gates-and-cloudflare.md) và [`CHANGELOG.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/CHANGELOG.md).
- **Giới hạn môi trường chưa kiểm chứng live:** `gh` CLI trên máy chưa đăng nhập (`gh run list` trả mã lỗi `1`, yêu cầu `gh auth login`), nên chưa kiểm tra được lịch sử chạy thật và tình trạng cấu hình GitHub Secrets của `ci-deploy-pages.yml` trên GitHub.

---

## 1. Thẩm Định Bảng So Sánh 5 Tiêu Chí

Khi đối chiếu trực tiếp giữa [`.github/workflows/ci-deploy-pages.yml`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.github/workflows/ci-deploy-pages.yml) và [`scripts/deploy-all.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/deploy-all.mjs), **cả 5/5 dòng trong bảng đánh giá đều chính xác**:

| Hạng mục | `Push lên main` (GitHub Actions) | `deploy:all` (chạy từ máy) | Bằng chứng trong mã nguồn |
| :--- | :--- | :--- | :--- |
| Chạy `npm test` | **Có** | **Không** | CI gọi `npm test` (`L66-67`); `deploy-all.mjs` không gọi `npm test`. |
| Quét lộ khóa (`check:rule10`) | **Có** | **Không** | CI gọi `npm run check:rule10` (`L51-52`); `deploy-all.mjs` chỉ gọi `check:log-hygiene` / `check:utf8-logs` (`L220+`). |
| Cập nhật D1 production | **Có** | **Có** | CI gọi `npm run d1:migrate-verify` (`L129`); `deploy-all.mjs` gọi `npm run d1:migrate-verify:deploy`. |
| Kiểm tra site sau deploy | **Có** | **Không** | CI kiểm tra `/health` queue worker (`L165`) và `verify_site` / `verify_html_headers` (`L208-265`); `deploy-all.mjs` không có bước hậu kiểm sau `wrangler pages deploy`. |
| Tự rollback khi lỗi | **Không** | **Không** | Cả hai luồng đều dừng mà không có bước tự lùi bản Pages khi hậu kiểm thất bại. |

> [!NOTE]
> **Bổ sung ngữ cảnh vận hành thực tế:** Theo [`AGENTS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/AGENTS.md) (§6) và [`.agents/rules/release-gates-and-cloudflare.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/release-gates-and-cloudflare.md), quy trình chuẩn khi AI deploy từ máy không chạy trần `npm run deploy:all` mà phải chạy [`scripts/run-release-verification.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/run-release-verification.mjs) (gồm `npm test`, `check:rule10`, `tsc:ratchet`, `check:locale-parity`, `check:i18n`, `check:lean`, `check:hooks`) rồi truyền cờ `--use-verified-dist` cho `deploy-all.mjs`, sau đó mới chạy [`scripts/verify-pages-release.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-pages-release.mjs). Dù vậy, nhận xét về bản thân lệnh `deploy:all` vẫn hoàn toàn đúng — và nếu ai chạy tắt `npm run deploy:all`, các chốt chặn test/Rule 10/hậu kiểm đều bị bỏ qua.

---

## 2. Thẩm Định Nhận Xét "Deploy 2 Lần"

**Nhận xét này hoàn toàn đúng:**
1. [`AGENTS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/AGENTS.md) (§6) yêu cầu AI tự chạy `scripts/deploy-all.mjs` đồng thời cho `universal-mall-shop` và `admin-universal-mall`, tạo báo cáo trong `docs/` rồi `git push origin main`.
2. Ngay khi `git push origin main` chạm các tệp ngoài `paths-ignore` (`apps/scamer/**`, `docs/**`, `*.md` tại `L10-16`), [`.github/workflows/ci-deploy-pages.yml`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.github/workflows/ci-deploy-pages.yml) lại tự chạy tiếp toàn bộ luồng `test-and-build` -> `d1:migrate-verify` -> deploy `wrangler.queue.toml` & `wrangler.d1-guard.toml` (`L154, L160`) -> deploy lại cả `universal-mall-shop` và `admin-universal-mall` (`L179-194`).
3. Hệ quả là mọi lần phát hành thay đổi code đều bị **deploy hai lần liên tiếp** (local trước, CI đè lại sau). Nếu local chạy vội không qua `run-release-verification.mjs`, bản lỗi có thể lên live trước khi CI kịp báo đỏ.

---

## 3. Đánh Giá 3 Cách Sửa Đề Xuất & 5 Điểm Phải Vá Trước Khi Áp Dụng

**Tổng kết:** Cả 3 đề xuất đều đúng hướng kỹ thuật, nhưng **không được bật ngay nếu chưa vá 5 lỗ hổng đang tồn tại trong mã nguồn**:

### Bẫy A (Nghiêm trọng): CI Build Đang Thiếu Biến Môi Trường Frontend (`VITE_*`)
- Trong `ci-deploy-pages.yml` (`L62-64`), bước `npm run build -- --require-clean` chỉ truyền biến `COMMIT_HASH`.
- Trong khi đó, code frontend đọc tĩnh lúc Vite build hai biến:
  - [`src/components/TurnstileWidget.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/TurnstileWidget.tsx#L23) (`L23`, `L70`): `const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';` — thiếu `siteKey` thì widget Turnstile bỏ qua không render (`if (serverEnabled !== true || !siteKey) return;`).
  - [`src/components/AuthModal.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/AuthModal.tsx#L22) (`L22`): `const GOOGLE_CLIENT_ID = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();`.
- **Rủi ro:** Nếu chuyển sang để CI deploy duy nhất mà không cấu hình `VITE_TURNSTILE_SITE_KEY` và `VITE_GOOGLE_CLIENT_ID` cho bước build trên GitHub Actions, bản production do CI dựng lên sẽ mất key Turnstile và Google OAuth phía client (ngay cả hiện tại, nếu CI chạy thành công và deploy đè bản local cũng gặp nguy cơ này).

### Bẫy B (Lỗi Chắc Chắn 100%): `verify-pages-release.mjs` Đang Lệch Độ Dài `X-Build-Id`
- Đúng như bản đánh giá nêu, [`scripts/verify-pages-release.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-pages-release.mjs#L158-L165) đã có sẵn kiểm tra `auth_me_unauth` (`GET /api/auth/me` kỳ vọng HTTP `401`) cùng kiểm tra sitemap, queue health và đo độ trễ D1.
- Tuy nhiên, dòng `L36` đang cắt cứng `const expectedHeader = expectedBuild.slice(0, 7);`, trong khi `ci-deploy-pages.yml` (`L57`) dùng `git rev-parse --short HEAD` hiện xuất **8 ký tự** (chính lỗi lệch `7` vs `8` ký tự này đã làm `verify-pages-release.mjs` dừng `EXIT=1` trên commit `3f8133c0` và `848ac330` được ghi trong [`CHANGELOG.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/CHANGELOG.md#L19-L30)).
- Ngoài ra `verify-pages-release.mjs` cần bổ sung vòng lặp retry ngắn cho propagation của Cloudflare CDN edge tương tự bước `verify_site` trong CI nếu không sẽ hay báo lỗi giả ngay sau khi deploy xong.

### Bẫy C: CI Đang Thiếu Nhiều Cổng Kiểm Tra So Với Bộ Cổng Cục Bộ
- `ci-deploy-pages.yml` mới chạy `check:rule10`, `build -- --require-clean` và `npm test`.
- Nếu bỏ hẳn bước chạy kiểm chứng cục bộ trước push mà không bổ sung các cổng như `tsc:ratchet` (TypeScript Auto-Ratchet), `check:locale-parity`, `check:guardrails` và `check:report-integrity` vào CI, chất lượng kiểm soát tự động sẽ bị thụt lùi so với quy trình hiện tại.

### Bẫy D: Chưa Kiểm Chứng Được Quyền Cloudflare Secrets Trên CI & Quy Trình Lưu Log `docs/`
- [`.agents/rules/release-gates-and-cloudflare.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.agents/rules/release-gates-and-cloudflare.md) ghi nhận deploy cục bộ dùng Wrangler OAuth do đặc thù phân quyền token (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`).
- Vì máy hiện chưa đăng nhập `gh` CLI, bạn cần kiểm tra trực tiếp tab Actions trên GitHub xem các lần chạy `ci-deploy-pages.yml` gần đây có đi qua trót lọt bước D1 + 2 Workers + 2 Pages hay đang lỗi/thiếu secret trước khi cắt bỏ deploy cục bộ.
- Đồng thời, lưu ý `paths-ignore` bỏ qua CI nếu commit chỉ đụng `docs/**` hoặc `*.md`, nên sau khi chuyển deploy về CI cần thống nhất cách thu bằng chứng hậu kiểm vào `docs/`.

### Bẫy E: Quy Tắc Thiết Kế Auto-Rollback Pages & Giới Hạn D1/Workers
- Nhận định *"Database D1 và hai Worker không tự quay lui theo"* là **hoàn toàn chính xác**, vì D1 migration (`L129`) và deploy `wrangler.queue.toml` / `wrangler.d1-guard.toml` (`L154`, `L160`) diễn ra trước khi deploy Pages. Các migration chỉ thêm bảng mới hoặc cột nullable thường vẫn tương thích ngược khi rollback Pages, nhưng migration sửa/xóa cột bắt buộc thì không thể lùi an toàn chỉ bằng rollback Pages.
- Khi thiết kế bước auto-rollback cho cả `universal-mall-shop` và `admin-universal-mall`, cần lưu ID deployment `production` **trước đợt deploy hiện tại** (lấy trước khi chạy `wrangler pages deploy` hoặc lọc theo commit trước đó), tránh rollback nhầm vào chính bản vừa hỏng hoặc rollback vô ích khi chỉ gặp timeout mạng nhất thời, và gửi cảnh báo rõ trạng thái *"Pages đã lùi, D1/Workers vẫn ở bản mới"*.

---

## 4. Thứ Tự Triển Khai An Toàn Đề Xuất

1. **Xác nhận trạng thái CI hiện tại trên GitHub Actions** (kiểm tra 3 secret Cloudflare và lịch sử chạy thật của `ci-deploy-pages.yml`).
2. **Bổ sung biến build frontend** (`VITE_TURNSTILE_SITE_KEY`, `VITE_GOOGLE_CLIENT_ID`) vào workflow build của CI.
3. **Vá lỗi `.slice(0, 7)` tại `scripts/verify-pages-release.mjs#L36`** (+ thêm retry cho propagation CDN edge), sau đó mới tích hợp vào `ci-deploy-pages.yml` để chạy phép thử `401` (`auth_me_unauth`) và các kiểm tra production.
4. **Đưa đủ các cổng kiểm chứng còn thiếu** (`tsc:ratchet`, `check:locale-parity`, v.v.) lên job `test-and-build` của CI.
5. **Thêm cơ chế lưu deployment ID trước đó & auto-rollback cho cả 2 site Pages** kèm cảnh báo rõ phạm vi D1/Workers; cuối cùng mới cập nhật [`AGENTS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/AGENTS.md) để AI chỉ `git push` (trừ trường hợp khẩn cấp dùng `deploy:all`).
