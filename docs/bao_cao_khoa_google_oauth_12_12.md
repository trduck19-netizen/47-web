# Bao Cao Khoa An Toan Cong Google OAuth (`Fail-Closed 503`) & Tu An Nut Tren `AuthModal` (12/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon:** `34d0b7c` (`88aef64` → `34d0b7c`)  
> **Mien live da trien khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`a23ad54e`, `X-Build-Id: 34d0b7c`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`73c43a7d`, `X-Build-Id: 34d0b7c`)  
> **Pham vi du lieu & cau hinh:** `0` migration D1 moi (`schema_migrations = 87/87`), `0` chinh sua `apps/scamer/**`, giu nguyen `Pine Game Store` (`ACTIVE`) va tep `GEMINI.md` dang cho rieng ngoai commit.

---

## 1. Nguyen Nhan Goc Re Da Khac Phuc

1. **Lo hong `Fail-Open` doi chieu `aud` trong `functions/services/google_auth_service.ts`:**
   - Khi bien moi truong `GOOGLE_CLIENT_ID` chua cau hinh (rong tren Cloudflare Pages `universal-mall-shop`), nhanh `if (expectedClientId && expectedClientId.length >= 10)` bi bo qua, khien `verifyGoogleCredential()` bo kiem tra truong `aud` va cho phep dung Google ID Token tu ung dung ben thu ba khop email de dang nhap vao bat ky tai khoan `members` nao, ke ca tai khoan `ADMIN` / `SUPER_ADMIN`.
   - Khi tao moi tai khoan Google, `Math.random().toString(36)` duoc dung de sinh `userId`/`username`, cau `INSERT INTO members` bo trong hai cot `NOT NULL` theo `schema/d1_prod_schema.sql` (`full_name`, `password_hash`), va luong dang nhap khong ghi `session_token` / `last_login` nen khong dong bo co che thu hoi phien tai `GET /api/auth/me`.
2. **Thieu chot `503` pre-DB, con goi `ensureSchemaUpgrades` & thieu Rate Limit tren `POST /api/auth/oauth/google`:**
   - Endpoint goi `await ensureSchemaUpgrades(env.DB)` tren moi request, thieu `consumeD1RateBucket` lan chinh sach `edge_rate_limit_service.ts`, va anh xa moi loi ve HTTP `401`.
3. **Hien thi nut Google chet tren `src/components/AuthModal.tsx` khi chua nap `VITE_GOOGLE_CLIENT_ID`:**
   - Ca 2 tab **Dang nhap** va **Dang ky** luon ve nut Google va nap `<script src="https://accounts.google.com/gsi/client">` du `VITE_GOOGLE_CLIENT_ID` rong, khien nguoi dung bam vao chi thay toast bao chua cau hinh.

---

## 2. Danh Sach Tep Da Thay Doi (`34d0b7c`)

| Thanh phan | Tep | Thay doi chinh |
|---|---|---|
| Dich vu xac thuc Google | [`functions/services/google_auth_service.ts`](functions/services/google_auth_service.ts) | Xuat `isValidGoogleClientId` (hau to `.apps.googleusercontent.com` + prefix `>= 4` ky tu, khong khoang trang) & `isElevatedAdminRole`; bat buoc `aud` trong `verifyGoogleCredential` (`0` fetch khi thieu `GOOGLE_CLIENT_ID`); chan `ADMIN` / `SUPER_ADMIN` / `OWNER_MASTER` (`403 GOOGLE_ADMIN_LOGIN_FORBIDDEN`) **truoc** khi lien ket `google_id`; chan `BANNED`/`SUSPENDED`/`DISABLED` (`403`); dung Web Crypto (`crypto.randomUUID`/`crypto.getRandomValues`, `0` `Math.random()`); ghi du `full_name`, `password_hash` sentinel `oauth_google_disabled_*`, `email_verified = 1`, `session_token` & `last_login`; xoa import thua `getSigningSecret` & ep kieu `res.json()` dua loi TS file tu `1 → 0`. |
| API Google OAuth | [`functions/api/auth/oauth/google.ts`](functions/api/auth/oauth/google.ts) | Chan **`503 GOOGLE_OAUTH_NOT_CONFIGURED`** ngay dau handler (`0` D1 prepares) neu thieu/sai `GOOGLE_CLIENT_ID`; go `ensureSchemaUpgrades(env.DB)`; bo sung `consumeD1RateBucket(..., 'GOOGLE_OAUTH', 15, 60)`; gan `Cache-Control: no-store, no-cache, must-revalidate, private` va anh xa dung ma `200`/`400`/`401`/`403`/`429`/`503`. |
| Edge Rate Limiter | [`functions/services/edge_rate_limit_service.ts`](functions/services/edge_rate_limit_service.ts) | Bo sung `POST /api/auth/oauth/google` vao kho rieng `store: 'auth'` (`ipLimit: 15`, `apiKeyLimit: 30` / phut). |
| Modal Dang nhap / Dang ky | [`src/components/AuthModal.tsx`](src/components/AuthModal.tsx) | Tu an duong ke ngan cach `"Hoac"` va nut Google o ca 2 tab + chan chen `<script src="https://accounts.google.com/gsi/client">` khi `!IS_GOOGLE_OAUTH_ENABLED` (`VITE_GOOGLE_CLIENT_ID` chua cau hinh hop le). Khi nap du `VITE_GOOGLE_CLIENT_ID` va rebuild, UI tu bat lai khong can sua code. |
| Bo test hoi quy `#71` | [`scripts/tests/test_google_oauth_fail_closed.ts`](scripts/tests/test_google_oauth_fail_closed.ts), [`package.json`](package.json) | Kiem chung tren `schema/d1_prod_schema.sql` (`node:sqlite`): `503` voi `0` D1 prepares, `verifyGoogleCredential` fail-closed (`0` fetch), chan `ADMIN`/`SUPER_ADMIN`/`BANNED` khong ghi de `google_id`, tao thanh vien moi dat `NOT NULL` + qua `GET /api/auth/me` + thu hoi `session_token = NULL` (`401`), Edge + D1 rate limit `429`, va guard tinh `Math.random`/`ensureSchemaUpgrades`/`AuthModal`. |

---

## 3. Kiem Chung Truoc Phat Hanh (10-Gate Clean-Worktree `34d0b7c`)

Nguon trich xuat tu dong: [`docs/release_metrics_34d0b7c.json`](docs/release_metrics_34d0b7c.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cong Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_34d0b7c.log`](docs/tsc_ratchet_34d0b7c.log)): `1,557` loi (`<= 1,558` tran truoc do, `checkedChangedTsFiles = 46` tu `00a5647`, `perFileDiffZeroPassed = true`, `0` hoi quy tung file, **siet tran xuong `1,557`** trong [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json)).
  - `npm test`: **`71/71` bo test PASS** (`391` `✅` + `22` `✓` = `413` pass markers, `0` failed), gom Suite `#71` (`test_google_oauth_fail_closed.ts`, `6/6` buoc PASS).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tep UI), `check:locale-parity = 0` (`5,900/5,900` khoa doi xung tren `vi, en, zh, lo, th, ru`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Dvkx8DCh.js = 163,913 B (160.07 KiB)`, `AdminApp-DFF1tK6y.js = 261,303 B (255.18 KiB < 600 KiB, du 344.82 KiB)`, `_worker.js = 8,375,766 B (7.99 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,164,648 B / 74.54 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`11/11` scratch, `197/197` luc deploy, va [`docs/log_hygiene_34d0b7c.log`](docs/log_hygiene_34d0b7c.log) ghi nhan `202` tep giam sat / `20` tep kiem hygiene SHA `34d0b7c`, `failed = 0`).

---

## 4. Trien Khai & Hau Kiem Live Tren `34d0b7c`

1. **Deploy Build-Once trong Worktree Sach ([`docs/deploy_all_34d0b7c.log`](docs/deploy_all_34d0b7c.log)):**
   - Do tep `GEMINI.md` duoc giu unstaged rieng o worktree chinh, qua trinh trien khai chay `deploy-all.mjs --use-verified-dist dist` ben trong detached worktree tam cua `34d0b7c` (`DIRTY_PRE = 0`, `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true`, `2,595/2,595` tep khop digest `777b4f857db0ff52...`, D1 `87/87` PASS).
   - `universal-mall-shop`: ban `a23ad54e` (`97` uploaded); `admin-universal-mall`: ban `73c43a7d` (`97` uploaded); `DEPLOY_ALL_EXIT = 0`.
2. **Kiem chung Live HTTP & Security Probes ([`docs/verify_pages_release_34d0b7c.log`](docs/verify_pages_release_34d0b7c.log), [`docs/verify_policy_links_34d0b7c.log`](docs/verify_policy_links_34d0b7c.log), [`docs/live_security_probes_34d0b7c.log`](docs/live_security_probes_34d0b7c.log), [`docs/live_google_oauth_verify_34d0b7c.log`](docs/live_google_oauth_verify_34d0b7c.log)):**
   - `PRODUCTION_VERIFY_EXIT = 0`: `X-Build-Id = 34d0b7c` tren ca 2 mien (`shop_d1_ms: 0–7 ms`, `admin_d1_ms: 0–7 ms`).
   - `verify:policy-links`: `36/36` tuyen HTTP `200 OK`, `0` loi.
   - `run-live-security-probes.mjs 34d0b7c`: **`PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`)**.
   - **Live `POST /api/auth/oauth/google` (`3/3` PASS):**
     - `POST https://universal-mall-shop.pages.dev/api/auth/oauth/google` voi `{}` → **`503`**, `code = "GOOGLE_OAUTH_NOT_CONFIGURED"`, `Cache-Control: no-store, no-cache, must-revalidate, private`, `X-Build-Id = 34d0b7c`.
     - `POST https://universal-mall-shop.pages.dev/api/auth/oauth/google` voi `{"credential":"synthetic.invalid.google.id.token"}` → **`503`**, `code = "GOOGLE_OAUTH_NOT_CONFIGURED"`, `X-Build-Id = 34d0b7c`.
     - `POST https://admin-universal-mall.pages.dev/api/auth/oauth/google` voi `{}` → **`503`**, `code = "GOOGLE_OAUTH_NOT_CONFIGURED"`, `X-Build-Id = 34d0b7c`.
3. **Kiem chung Trinh Duyet Live (Luu y minh bach theo `GEMINI.md` Muc 1):**
   - *Ghi chu cong cu:* Phien thuc thi hien tai chua ket noi MCP server `chrome-devtools` trong danh sach cong cu nen su dung phuong an du phong **Headless Chrome CDP (`chrome.exe`)** de kiem chung day du luong that tren trinh duyet live.
   - Ket qua `4/4` to hop (`/` & `/en/` × Desktop `1366×768` & Mobile `390×844`, thao tac mo `AuthModal`, kiem tra Tab 1 Dang nhap & chuyen Tab 2 Dang ky, roi tai lai `F5`):
     - `0` nut Google (`googleTextMatches = []`, `googleSvg = 0`), `0` the `<script src*="accounts.google.com">`, `0` request mang toi `accounts.google.com`.
     - `overflowPx = 0` (ca truoc & sau `F5`), `0` anh vo, `0` loi console/`pageerror`, `0` request `>= 400`.
     - Bang chung WebP (`<= 350 KiB`): [`auth_modal_vi_pc_1366x768.webp`](docs/visual_evidence/khoa_google_oauth_12_12/auth_modal_vi_pc_1366x768.webp) (`19.07 KiB`) va [`auth_modal_en_mobile_390x844.webp`](docs/visual_evidence/khoa_google_oauth_12_12/auth_modal_en_mobile_390x844.webp) (`26.55 KiB`).

---

## 5. Cach Bat Lai Cong Google Sau Nay (Khi Co OAuth Client ID That)

1. Tao OAuth Client ID (Web application) tren Google Cloud Console, khai bao Authorized JavaScript origins (`https://universal-mall-shop.pages.dev`).
2. Nap dong thoi Secret/Env Cloudflare Pages (`GOOGLE_CLIENT_ID` o may chu va `VITE_GOOGLE_CLIENT_ID` luc build frontend).
3. Chay build & deploy lai Pages: API `/api/auth/oauth/google` tu dong mo xac minh `aud` nghiem ngat + rate limit 15/phut + khoa `ADMIN`/`SUPER_ADMIN`, con nut Google tren `AuthModal` tu hien lai o ca 2 tab.

---

## 6. Commit & Lenh Khoi Phuc (Rollback)

- **Commit code & test:** `34d0b7c` (`fix(auth): enforce fail-closed Google OAuth 503, block admin OAuth, WebCrypto & auto-hide AuthModal buttons`)
- **Lenh khoi phuc (`Rollback`):**
  ```powershell
  git revert 34d0b7c
  cmd /c npm run build
  node scripts/deploy-all.mjs
  ```
