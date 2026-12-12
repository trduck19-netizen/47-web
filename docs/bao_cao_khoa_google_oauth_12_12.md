# Báo Cáo Khóa An Toàn Cổng Google OAuth (`Fail-Closed 503`) & Tự Ẩn Nút Trên `AuthModal` (12/12/2026)

> **Commit mã nguồn:** `34d0b7c` (`88aef64` → `34d0b7c`)  
> **Miền live đã triển khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`a23ad54e`, `X-Build-Id: 34d0b7c`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`73c43a7d`, `X-Build-Id: 34d0b7c`)  
> **Phạm vi dữ liệu & cấu hình:** `0` migration D1 mới (`schema_migrations = 87/87`), `0` chỉnh sửa `apps/scamer/**`, giữ nguyên `Pine Game Store` (`ACTIVE`) và tệp `GEMINI.md` đang chờ riêng ngoài commit.

---

## 1. Nguyên Nhân Gốc Rễ Đã Khắc Phục

1. **Lỗ hổng `Fail-Open` đối chiếu `aud` trong `functions/services/google_auth_service.ts`:**
   - Khi biến môi trường `GOOGLE_CLIENT_ID` chưa cấu hình (rỗng trên Cloudflare Pages `universal-mall-shop`), nhánh `if (expectedClientId && expectedClientId.length >= 10)` bị bỏ qua, khiến `verifyGoogleCredential()` bỏ kiểm tra trường `aud` và cho phép dùng Google ID Token từ ứng dụng bên thứ ba khớp email để đăng nhập vào bất kỳ tài khoản `members` nào, kể cả tài khoản `ADMIN` / `SUPER_ADMIN`.
   - Khi tạo mới tài khoản Google, `Math.random().toString(36)` được dùng để sinh `userId`/`username`, câu `INSERT INTO members` bỏ trống hai cột `NOT NULL` theo `schema/d1_prod_schema.sql` (`full_name`, `password_hash`), và luồng đăng nhập không ghi `session_token` / `last_login` nên không đồng bộ cơ chế thu hồi phiên tại `GET /api/auth/me`.
2. **Thiếu chốt `503` pre-DB, còn gọi `ensureSchemaUpgrades` & thiếu Rate Limit trên `POST /api/auth/oauth/google`:**
   - Endpoint gọi `await ensureSchemaUpgrades(env.DB)` trên mọi request, thiếu `consumeD1RateBucket` lẫn chính sách `edge_rate_limit_service.ts`, và ánh xạ mọi lỗi về HTTP `401`.
3. **Hiển thị nút Google chết trên `src/components/AuthModal.tsx` khi chưa nạp `VITE_GOOGLE_CLIENT_ID`:**
   - Cả 2 tab **Đăng nhập** và **Đăng ký** luôn vẽ nút Google và nạp `<script src="https://accounts.google.com/gsi/client">` dù `VITE_GOOGLE_CLIENT_ID` rỗng, khiến người dùng bấm vào chỉ thấy toast báo chưa cấu hình.

---

## 2. Danh Sách Tệp Đã Thay Đổi (`34d0b7c`)

| Thành phần | Tệp | Thay đổi chính |
|---|---|---|
| Dịch vụ xác thực Google | [`functions/services/google_auth_service.ts`](functions/services/google_auth_service.ts) | Xuất `isValidGoogleClientId` (hậu tố `.apps.googleusercontent.com` + prefix `>= 4` ký tự, không khoảng trắng) & `isElevatedAdminRole`; bắt buộc `aud` trong `verifyGoogleCredential` (`0` fetch khi thiếu `GOOGLE_CLIENT_ID`); chặn `ADMIN` / `SUPER_ADMIN` / `OWNER_MASTER` (`403 GOOGLE_ADMIN_LOGIN_FORBIDDEN`) **trước** khi liên kết `google_id`; chặn `BANNED`/`SUSPENDED`/`DISABLED` (`403`); dùng Web Crypto (`crypto.randomUUID`/`crypto.getRandomValues`, `0` `Math.random()`); ghi đủ `full_name`, `password_hash` sentinel `oauth_google_disabled_*`, `email_verified = 1`, `session_token` & `last_login`; xóa import thừa `getSigningSecret` & ép kiểu `res.json()` đưa lỗi TS file từ `1 → 0`. |
| API Google OAuth | [`functions/api/auth/oauth/google.ts`](functions/api/auth/oauth/google.ts) | Chặn **`503 GOOGLE_OAUTH_NOT_CONFIGURED`** ngay đầu handler (`0` D1 prepares) nếu thiếu/sai `GOOGLE_CLIENT_ID`; gỡ `ensureSchemaUpgrades(env.DB)`; bổ sung `consumeD1RateBucket(..., 'GOOGLE_OAUTH', 15, 60)`; gắn `Cache-Control: no-store, no-cache, must-revalidate, private` và ánh xạ đúng mã `200`/`400`/`401`/`403`/`429`/`503`. |
| Edge Rate Limiter | [`functions/services/edge_rate_limit_service.ts`](functions/services/edge_rate_limit_service.ts) | Bổ sung `POST /api/auth/oauth/google` vào kho riêng `store: 'auth'` (`ipLimit: 15`, `apiKeyLimit: 30` / phút). |
| Modal Đăng nhập / Đăng ký | [`src/components/AuthModal.tsx`](src/components/AuthModal.tsx) | Tự ẩn đường kẻ ngăn cách `"Hoặc"` và nút Google ở cả 2 tab + chặn chèn `<script src="https://accounts.google.com/gsi/client">` khi `!IS_GOOGLE_OAUTH_ENABLED` (`VITE_GOOGLE_CLIENT_ID` chưa cấu hình hợp lệ). Khi nạp đủ `VITE_GOOGLE_CLIENT_ID` và rebuild, UI tự bật lại không cần sửa code. |
| Bộ test hồi quy `#71` | [`scripts/tests/test_google_oauth_fail_closed.ts`](scripts/tests/test_google_oauth_fail_closed.ts), [`package.json`](package.json) | Kiểm chứng trên `schema/d1_prod_schema.sql` (`node:sqlite`): `503` với `0` D1 prepares, `verifyGoogleCredential` fail-closed (`0` fetch), chặn `ADMIN`/`SUPER_ADMIN`/`BANNED` không ghi đè `google_id`, tạo thành viên mới đạt `NOT NULL` + qua `GET /api/auth/me` + thu hồi `session_token = NULL` (`401`), Edge + D1 rate limit `429`, và guard tĩnh `Math.random`/`ensureSchemaUpgrades`/`AuthModal`. |

---

## 3. Kiểm Chứng Trước Phát Hành (10-Gate Clean-Worktree `34d0b7c`)

Nguồn trích xuất tự động: [`docs/release_metrics_34d0b7c.json`](docs/release_metrics_34d0b7c.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cổng Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_34d0b7c.log`](docs/tsc_ratchet_34d0b7c.log)): `1,557` lỗi (`<= 1,558` trần trước đó, `checkedChangedTsFiles = 46` từ `00a5647`, `perFileDiffZeroPassed = true`, `0` hồi quy từng file, **siết trần xuống `1,557`** trong [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json)).
  - `npm test`: **`71/71` bộ test PASS** (`391` `✅` + `22` `✓` = `413` pass markers, `0` failed), gồm Suite `#71` (`test_google_oauth_fail_closed.ts`, `6/6` bước PASS).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tệp UI), `check:locale-parity = 0` (`5,900/5,900` khóa đối xứng trên `vi, en, zh, lo, th, ru`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Dvkx8DCh.js = 163,913 B (160.07 KiB)`, `AdminApp-DFF1tK6y.js = 261,303 B (255.18 KiB < 600 KiB, dư 344.82 KiB)`, `_worker.js = 8,375,766 B (7.99 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,164,648 B / 74.54 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`11/11` scratch, `197/197` lúc deploy, và [`docs/log_hygiene_34d0b7c.log`](docs/log_hygiene_34d0b7c.log) ghi nhận `202` tệp giám sát / `20` tệp kiểm hygiene SHA `34d0b7c`, `failed = 0`).

---

## 4. Triển Khai & Hậu Kiểm Live Trên `34d0b7c`

1. **Deploy Build-Once trong Worktree Sạch ([`docs/deploy_all_34d0b7c.log`](docs/deploy_all_34d0b7c.log)):**
   - Do tệp `GEMINI.md` được giữ unstaged riêng ở worktree chính, quá trình triển khai chạy `deploy-all.mjs --use-verified-dist dist` bên trong detached worktree tạm của `34d0b7c` (`DIRTY_PRE = 0`, `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true`, `2,595/2,595` tệp khớp digest `777b4f857db0ff52...`, D1 `87/87` PASS).
   - `universal-mall-shop`: bản `a23ad54e` (`97` uploaded); `admin-universal-mall`: bản `73c43a7d` (`97` uploaded); `DEPLOY_ALL_EXIT = 0`.
2. **Kiểm chứng Live HTTP & Security Probes ([`docs/verify_pages_release_34d0b7c.log`](docs/verify_pages_release_34d0b7c.log), [`docs/verify_policy_links_34d0b7c.log`](docs/verify_policy_links_34d0b7c.log), [`docs/live_security_probes_34d0b7c.log`](docs/live_security_probes_34d0b7c.log), [`docs/live_google_oauth_verify_34d0b7c.log`](docs/live_google_oauth_verify_34d0b7c.log)):**
   - `PRODUCTION_VERIFY_EXIT = 0`: `X-Build-Id = 34d0b7c` trên cả 2 miền (`shop_d1_ms: 0–7 ms`, `admin_d1_ms: 0–7 ms`).
   - `verify:policy-links`: `36/36` tuyến HTTP `200 OK`, `0` lỗi.
   - `run-live-security-probes.mjs 34d0b7c`: **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`)**.
   - **Live `POST /api/auth/oauth/google` (`3/3` PASS):**
     - `POST https://universal-mall-shop.pages.dev/api/auth/oauth/google` với `{}` → **`503`**, `code = "GOOGLE_OAUTH_NOT_CONFIGURED"`, `Cache-Control: no-store, no-cache, must-revalidate, private`, `X-Build-Id = 34d0b7c`.
     - `POST https://universal-mall-shop.pages.dev/api/auth/oauth/google` với `{"credential":"synthetic.invalid.google.id.token"}` → **`503`**, `code = "GOOGLE_OAUTH_NOT_CONFIGURED"`, `X-Build-Id = 34d0b7c`.
     - `POST https://admin-universal-mall.pages.dev/api/auth/oauth/google` với `{}` → **`503`**, `code = "GOOGLE_OAUTH_NOT_CONFIGURED"`, `X-Build-Id = 34d0b7c`.
3. **Kiểm chứng Trình Duyệt Live (Lưu ý minh bạch theo `GEMINI.md` Mục 1):**
   - *Ghi chú công cụ:* Phiên thực thi hiện tại chưa kết nối MCP server `chrome-devtools` trong danh sách công cụ nên sử dụng phương án dự phòng **Headless Chrome CDP (`chrome.exe`)** để kiểm chứng đầy đủ luồng thật trên trình duyệt live.
   - Kết quả `4/4` tổ hợp (`/` & `/en/` × Desktop `1366×768` & Mobile `390×844`, thao tác mở `AuthModal`, kiểm tra Tab 1 Đăng nhập & chuyển Tab 2 Đăng ký, rồi tải lại `F5`):
     - `0` nút Google (`googleTextMatches = []`, `googleSvg = 0`), `0` thẻ `<script src*="accounts.google.com">`, `0` request mạng tới `accounts.google.com`.
     - `overflowPx = 0` (cả trước & sau `F5`), `0` ảnh vỡ, `0` lỗi console/`pageerror`, `0` request `>= 400`.
     - Bằng chứng WebP (`<= 350 KiB`): [`auth_modal_vi_pc_1366x768.webp`](docs/visual_evidence/khoa_google_oauth_12_12/auth_modal_vi_pc_1366x768.webp) (`19.07 KiB`) và [`auth_modal_en_mobile_390x844.webp`](docs/visual_evidence/khoa_google_oauth_12_12/auth_modal_en_mobile_390x844.webp) (`26.55 KiB`).

---

## 5. Cách Bật Lại Cổng Google Sau Này (Khi Có OAuth Client ID Thật)

1. Tạo OAuth Client ID (Web application) trên Google Cloud Console, khai báo Authorized JavaScript origins (`https://universal-mall-shop.pages.dev`).
2. Nạp đồng thời Secret/Env Cloudflare Pages (`GOOGLE_CLIENT_ID` ở máy chủ và `VITE_GOOGLE_CLIENT_ID` lúc build frontend).
3. Chạy build & deploy lại Pages: API `/api/auth/oauth/google` tự động mở xác minh `aud` nghiêm ngặt + rate limit 15/phút + khóa `ADMIN`/`SUPER_ADMIN`, còn nút Google trên `AuthModal` tự hiện lại ở cả 2 tab.

---

## 6. Commit & Lệnh Khôi Phục (Rollback)

- **Commit code & test:** `34d0b7c` (`fix(auth): enforce fail-closed Google OAuth 503, block admin OAuth, WebCrypto & auto-hide AuthModal buttons`)
- **Lệnh khôi phục (`Rollback`):**
  ```powershell
  git revert 34d0b7c
  cmd /c npm run build
  node scripts/deploy-all.mjs
  ```
