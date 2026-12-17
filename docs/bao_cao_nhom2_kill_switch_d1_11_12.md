# Bao Cao Nhom 2 — Kill Switch Chong Hoa Don D1 (`D1 Billing Guard Worker & KV Edge Gate`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien:** `11/12/2026`
- **Commit code & kiem thu:** [`46e370a`](https://github.com/synqpe-jpg/web-code-game/commit/46e370abd7380e5bbb1af3424cc05e29041430d0) (`46e370a`)
- **Cron Worker Cloudflare:** `d1-billing-guard-worker` (`https://d1-billing-guard-worker.synqpe.workers.dev`, lich `*/15 * * * *`)
- **KV Namespace chuyen dung:** `d1-billing-guard-kv` (`id=1c5de505482449d7b0ce2097d9e8028c`, binding `D1_GUARD_KV`)
- **Gian hang that giu nguyen tuyet doi:** `Pine Game Store` (`id=sel_1796908804351_w5l85`, `status=ACTIVE`)

---

## 1. Nguyen Nhan Goc Re & Kien Truc Da Trien Khai

1. **Rui ro truoc ban va:** Tai khoan Cloudflare dang dung goi Workers Paid voi han muc chung `25 ty` rows read/thang (khong co tran tu ngat tu Cloudflare). Toan tai khoan da phat sinh `238.835.187` rows read tu dau ky `2026-12-01` (do truc tiep tu GraphQL Analytics luc kiem live). Can mot van ngat tu dong tai Edge truoc khi cham D1.
2. **Thiet ke Nhom 2 (Zero-D1-Read tai Edge & Khong tu khoa Admin):**
   - **KV chuyen dung (`D1_GUARD_KV`):** Gan dong thoi vao Worker Cron (`wrangler.d1-guard.toml`) va 2 Pages project (`universal-mall-shop`, `admin-universal-mall`) qua Cloudflare Pages API ma khong lam roi `DB` hay `SCAM_SYNC_QUEUE`. Luu co ngat `d1_kill_switch_v1`, cau hinh `d1_guard_config_v1`, va trang thai chong lap canh bao `d1_guard_alert_state_v1`.
   - **Worker Cron 15 phut (`workers/d1-billing-guard-worker.ts`):** Truy van `d1AnalyticsAdaptiveGroups` qua Cloudflare GraphQL API bang Secret `CF_ANALYTICS_API_TOKEN` (tu `billing_cycle_day` 1–28, mac dinh ngay `1`), so voi `warn_rows_read` (`5.000.000.000`) va `trip_rows_read` (`20.000.000.000`). Vuot nguong ngat → bat `active=true`; usage tut duoi nguong → tu tat `active=false`; loi GraphQL nhat thoi trong che do `AUTO` giu nguyen trang thai truoc do (fail-safe).
   - **Cong chan truoc D1 tai `functions/_worker.ts`:** Kiem tra `readCachedKillSwitchState(env.D1_GUARD_KV)` truoc `/manifest.json` va moi route D1. Khi `active=true`, tra ngay **HTTP `503`** kem `Retry-After: 900`, `X-D1-Kill-Switch: active` va thong bao bao tri song ngu Viet/Anh (`JSON` cho `/api/*`, `HTML` cho trang web) voi **`0` truy van D1**.
   - **Danh sach mien tru bat bien (`isKillSwitchExemptRequest`):** Tuyet doi khong chan `/api/health`, `/admin*`, `/vi/admin*`, `/en/admin*`, ten mien `admin-universal-mall.pages.dev`, `/api/admin/*`, `/api/auth/*`, `OPTIONS`, va tai nguyen tinh (`/assets/*`, JS/CSS/anh/font).
   - **Quan tri, RBAC Tier-0, Audit & Canh bao Telegram:** Mo rong danh sach Tier-0 SSOT voi quyen `D1_GUARD_MANAGE` (`25/25` scope khop backend & UI), API `GET/PUT/POST /api/admin/d1-guard`, the dieu khien `D1BillingGuardCard` tren `AutomationCenterModule` (che do `AUTO`/`FORCE_ON`/`FORCE_OFF`, nguong canh bao/ngat, nut `Kiem tra ngay`, bang nhat ky `table-fixed w-full` song ngu `6` ngon ngu). Moi lan bat/tat/canh bao deu ghi `security_logs` va goi `sendD1GuardTelegramAlert`.

---

## 2. Danh Sach Tep Da Tao / Sua (`46e370a` + Bang Chung)

- **Worker & Cau Hinh Ha Tang:**
  - `wrangler.toml`, `wrangler.d1-guard.toml`, `workers/d1-billing-guard-worker.ts`
- **Backend Edge Gate, Service & Admin API:**
  - `functions/services/d1_billing_guard_service.ts`
  - `functions/api/admin/d1-guard.ts`
  - `functions/_worker.ts`
- **RBAC Tier-0 (`D1_GUARD_MANAGE`, Rule 8):**
  - `src/shared/tier0Scopes.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`, `scripts/tests/test_admin_and_user_api_rbac.ts`
- **Giao Dien Quan Tri & Da Ngon Ngu (`6` ngon ngu):**
  - `src/admin/modules/D1BillingGuardCard.tsx`, `src/admin/modules/AutomationCenterModule.tsx`, `scripts/check-hardcoded-i18n.cjs`
  - `src/locales/vi.json`, `src/locales/en.json`, `src/locales/zh.json`, `src/locales/lo.json`, `src/locales/th.json`, `src/locales/ru.json` (`5,607` leaf keys doi xung 6/6)
- **Kiem Thu & Bang Chung UTF-8 Trong Repo:**
  - `scripts/tests/test_d1_billing_kill_switch.ts` (Suite `#68`) & `package.json`
  - [`docs/release_verification_summary.json`](docs/release_verification_summary.json) & [`docs/release_metrics_46e370a.json`](docs/release_metrics_46e370a.json)
  - [`docs/tsc_ratchet_46e370a.log`](docs/tsc_ratchet_46e370a.log)
  - [`docs/deploy_all_46e370a.log`](docs/deploy_all_46e370a.log)
  - [`docs/verify_pages_release_46e370a.log`](docs/verify_pages_release_46e370a.log)
  - [`docs/live_security_probes_46e370a.log`](docs/live_security_probes_46e370a.log)
  - [`docs/nhom2_live_verify_11_12.log`](docs/nhom2_live_verify_11_12.log)
  - [`docs/log_hygiene_46e370a.log`](docs/log_hygiene_46e370a.log)

---

## 3. Kiem Thu Da Chay

1. **Unit & Integration Test Suite `#68` (`test_d1_billing_kill_switch.ts`):** `5/5` kiem tra tinh chu ky billing, warn/trip/preserve-on-error/auto-recover qua mock GraphQL & mock Telegram, chan `503` voi `0` lan `DB.prepare`, mien tru `/api/health`/`/admin*`/Auth, RBAC Tier-0 `D1_GUARD_MANAGE`, va xac thuc `CRON_SECRET` tren Worker.
2. **Kiem tra RBAC Tier-0 & Parity:** `test_admin_and_user_api_rbac.ts` (`17/17`), `test_post_55979bb_full_closure.ts` (`10/10`), `check:i18n` (`85/85` file UI), `check:locale-parity` (`5,607` khoa × `6` ngon ngu).
3. **10 Cong Clean-Worktree (`46e370a`):** Chay du 10 cong (`0` skipped), gom ca toan bo `68` bo test (`npm test`).
4. **Trien Khai & Nghiem Thu Live:**
   - Trien khai `d1-billing-guard-worker` (`cron: */15 * * * *`, `GET /health` `200 OK`) va 2 Pages project (`universal-mall-shop` & `admin-universal-mall`).
   - Chay `verify-pages-release.mjs 46e370a`, `run-live-security-probes.mjs 46e370a`, va kich ban live `scratch/verify_nhom2_live.mjs` (ha nguong `1,000` -> `/run-now` -> `503` -> nang lai `5B/20B` -> `/run-now` -> `200` -> kiem `security_logs` + Chrome CDP `1366×768` `VI/EN`).

---

## 4. Ket Qua Thuc Te Da Kiem Chung

- **10 Cong Clean-Worktree & TSC Banh Coc (`docs/release_verification_summary.json`, `docs/release_metrics_46e370a.json`, `docs/tsc_ratchet_46e370a.log`):**
  - `DIRTY_FILES=0`, `10/10` cong `PASS`.
  - `tscPass1=0`, `tscPass2=1,563 <= 1,563` (`checkedChangedTsFiles=21`, `perFileDiffZeroPassed=true`, `0` loi tren toan bo tep moi).
  - `check:rule10=0`, `check:i18n=0` (`85/85`), `localeParity=5,607/5,607` (`6` ngon ngu).
  - `AdminApp-Dh65sO7W.js = 260,113 B (254.02 KiB < 600 KiB)`, `_worker.js = 8,300,876 B (7.92 MiB)`, `dist/ = 2,593 files (77,949,814 B / 74.34 MiB)`, `leanMatchesDeployExact=true`.
  - `npm test`: **`68/68` bo PASS (`347 + 22 = 369` pass markers, `0` failed)**.
- **Trien Khai & Hau Kiem Phat Hanh (`docs/deploy_all_46e370a.log`, `docs/verify_pages_release_46e370a.log`, `docs/live_security_probes_46e370a.log`):**
  - `universal-mall-shop` (`e23a7bbc.universal-mall-shop.pages.dev`, `128` uploaded) & `admin-universal-mall` (`c685457e.admin-universal-mall.pages.dev`, `128` uploaded), `DEPLOY_ALL_EXIT=0`.
  - `X-Build-Id=46e370a` ca 2 mien (`shop_d1_ms: 10–19 ms`, `admin_d1_ms: 6–7 ms`, `PRODUCTION_VERIFY_EXIT=0`).
  - Live HTTP Security Probes: **`PROBES_PASSED=8/8, PROBES_FAILED=0, LIVE_SECURITY_PROBES_EXIT=0`**.
- **Nghiem Thu Live Du Kich Ban & CDP Song Ngu (`docs/nhom2_live_verify_11_12.log`):**
  - Doc usage that tu Cloudflare GraphQL Analytics: `rows_read=238,835,187` (chu ky tu `2026-12-01`).
  - Ha nguong xuong `1,000` + kich hoat Worker: `TRIP_TEST=PASS transitioned=TRIPPED`.
  - Khi co BAT: `GET /api/sync -> HTTP 503` (`D1_BILLING_KILL_SWITCH_ACTIVE`, `Retry-After: 900`), `GET / -> HTTP 503` HTML song ngu (`X-D1-Kill-Switch: active`); trong luc do `GET /api/health -> 200`, `GET admin-universal-mall.pages.dev/admin -> 200`, `GET /api/admin/d1-guard -> 200`.
  - Khoi phuc nguong `5.000.000.000 / 20.000.000.000` + kich hoat Worker: `RECOVERY_TEST=PASS transitioned=RECOVERED`, `GET /api/sync -> 200`, `GET / -> 200`.
  - Audit `security_logs`: du 2 chieu `D1_KILL_SWITCH_TRIPPED` & `D1_KILL_SWITCH_RECOVERED` (ghi nhan trung thuc ket qua Telegram live tra `sent=false` do `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` chua nap secret len Worker; luong gui Telegram that da kiem qua mock o Suite `#68`).
  - Chrome CDP `1366×768`: `UI_CDP_VI=PASS (overflowPx=0, badge="AN TOAN", rows=8, consoleErrors=0)` & `UI_CDP_EN=PASS (overflowPx=0, badge="STANDBY OK", rows=8, consoleErrors=0)`.
  - `Pine Game Store` giu nguyen `ACTIVE`, he thong khoi phuc an toan o nguong mac dinh `5 ty / 20 ty` (`NHOM2_LIVE_VERIFY_EXIT=0`).
- **Ve Sinh Log UTF-8 (`docs/log_hygiene_46e370a.log`):** `UTF8_LOG_GUARD_EXIT=0`.

---

## 5. Commit ID

- Commit ma nguon, Worker, KV/UI/i18n & Suite `#68`: **`46e370a`** (`feat(guard): add D1 billing kill switch cron worker, KV 503 gate, Tier-0 scope and Admin controls (Suite #68)`).
- Commit ho so nghiem thu live & bao cao Nhom 2: tao sau buoc hoan tat `docs/bao_cao_nhom2_kill_switch_d1_11_12.md` & `CHANGELOG.md` `#581`.

---

## 6. Lenh Khoi Phuc (`Rollback`) & Ban Giao Secret

1. **Tat khan cap khong can deploy:** Vao Admin → *Trung tam tu dong hoa* → the *Bao ve han muc D1* → chon `FORCE_OFF` hoac tat cong tac `Bao ve tu dong` → Luu.
2. **Hoan tac ma nguon:**
   ```powershell
   git revert 46e370a
   ```
3. **Ban giao Secret cho chu so huu (tuy chon):**
   - Nap `TELEGRAM_BOT_TOKEN` va `TELEGRAM_ADMIN_CHAT_ID` vao Worker `d1-billing-guard-worker` qua `wrangler secret put ... --config wrangler.d1-guard.toml` de nhan tin Telegram live ngay khi vuot nguong.
   - Doi `CF_ANALYTICS_API_TOKEN` sang token co quyen toi thieu `Account Analytics: Read`.
