# Bao Cao Trien Khai Nhom 3 — Giam Tai `/api/sync`, Rate Limit Tai Edge & Nang Cap `/api/health` + Canh Bao (11/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit phat hanh:** `3497934` (`c55d49b` → `3497934`)  
> **Mien live da trien khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`04dc1dbb`, `X-Build-Id: 3497934`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`24f78a3c`, `X-Build-Id: 3497934`), Cron Worker `d1-billing-guard-worker.synqpe.workers.dev` (Version `56b5b398-9a1b-4c52-909b-ba213a29a6bf`).  
> **Cam ket toan ven du lieu:** Khong dung `Pine Game Store` (`sel_1796908804351_w5l85`, giu nguyen `ACTIVE`), khong ro ri khoa/secret, `0` migration D1 moi (`85/85`), `0` D1 query phat sinh tu bo chan Edge Rate Limit.

---

## 1. Nguyen Nhan Goc Re & Kien Truc Ap Dung

1. **`/api/sync` nang `~1,08 MiB` va mat cache tai CDN Edge:**
   - Do thuc te truoc sua tren production (`universal-mall-shop.pages.dev/api/sync`): tong kich thuoc `1,105,417 B` (`1,079.51 KiB`), cold `1,334 ms`, tra kem `CDN-Cache-Control: no-store`. Trong do ~`912,866 B` (~`82.6%`) den tu mang `games` (`593` game lay tu KV/D1), khien moi request sync khong xac thuc deu keo gan `1,1 MB` qua Worker va khong duoc cache bien voi SWR.
   - Client storefront (`src/services/dataService.ts:725`) da co dieu kien `if (json.games.length > 0)` nen viec tach `games` khoi payload cong khai mac dinh (`games: []`, `games_omitted: true`, `games_endpoint: '/api/games'`) van an toan tuyet doi va giu nguyen du lieu game tren client qua `/api/games` & `compact_games_fallback`. Dong thoi ho tro `?include_games=1` va phien Admin de giu tuong thich nguoc 100%.
   - Bo sung tach key Edge cache theo `epoch` va co `g=0|1` tren ca `__wcg_public_sync_cache` (`sync.ts`) va `caches.default` (`_worker.ts`), gan `Cache-Control: public, max-age=60, stale-while-revalidate=300` & `CDN-Cache-Control: public, max-age=60, stale-while-revalidate=300`.
2. **Thieu Rate Limit tai cong Edge (`_worker.ts`):**
   - Truoc Nhom 3, cong chung chua co bo dem sliding-window theo IP / API key nen crawler hoac burst request danh thang vao cac endpoint nang (`/api/sync`, `/api/sync-lite`, `/api/games`, `/api/search`, `/api/products`, `/api/stores/*`, `/api/auth/login`).
   - Xay dung `edge_rate_limit_service.ts` dung bo dem sliding-window 2 cua so trong bo nho isolate (`<= 5.000` bucket, `0` D1 row read & `0` KV write):
     - `GET /api/sync` (cong khai): `30 req/phut` theo IP (`60 req/phut` neu co bearer/API key).
     - `GET /api/sync-lite`, `/api/games`, `/api/search`, `/api/marketplace/search*`, `/api/products*`, `/api/stores/*`: `60 req/phut` theo IP, `120 req/phut` theo API key SHA-256 prefix.
     - `POST /api/auth/login`: `15 req/phut` theo IP, `30 req/phut` theo API key.
     - Tra `429` JSON song ngu (`EDGE_RATE_LIMIT_EXCEEDED`), header `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining: 0`, `X-RateLimit-Reset`, `X-RateLimit-Scope` (`ip` | `api_key`). Tuyet doi **mien tru** `/api/health`, `/api/admin/*`, `/api/webhooks/*`, `OPTIONS`, va tai nguyen tinh.
     - *Luu y thuc te Cloudflare PoP:* Do bo nho nam theo tung isolate (Zero-D1/KV), trong moi truong thuc te khi mot PoP (vi du `HKG`) dieu phoi qua hon 1 isolate, moi isolate giu tran rieng (`30 req/phut`), nen probe tuan tu thuc te cham `429` o lan thu `44`–`66` ma khong ton bat ky luot doc D1/KV nao.
3. **Nang cap `/api/health` & Canh bao su co lien tuc (`d1_billing_guard_service.ts` + `d1-billing-guard-worker.ts`):**
   - `/api/health` kiem song song D1 (`SELECT 1`) va `D1_GUARD_KV` (`timeout 2.000 ms`), tra `200 healthy` hoac `503 degraded` kem `checks.d1`, `checks.kv_guard` (khong lo `databaseId` hay `accountId`).
   - Cron Worker `*/15 * * * *` goi `evaluateHealthMonitorTick`: chi ban canh bao Telegram & ghi audit `HEALTH_CHECK_DEGRADED` khi loi lien tuc `>= 2` chu ky (chong nhieu), va gui thong bao `HEALTH_CHECK_RECOVERED` khi hoi phuc.

---

## 2. Danh Sach Tep Da Thay Doi (`3497934`)

| Thanh phan | Duong dan | Vai tro |
|---|---|---|
| Bo gioi han Edge Rate Limit | [`functions/services/edge_rate_limit_service.ts`](functions/services/edge_rate_limit_service.ts) | Sliding-window `0` D1 read theo IP & SHA-256 API key, tra `429` + `Retry-After`, mien tru Admin/Health/Webhooks |
| Nen `/api/sync` & SWR Cache | [`functions/api/sync.ts`](functions/api/sync.ts) | Tach mang `games` khoi public default (`?include_games=1` giu full), cache key `epoch:g=0\|1`, `max-age=60, stale-while-revalidate=300` |
| Cong Edge `/api/health` & Rate Limit | [`functions/_worker.ts`](functions/_worker.ts) | Gan `enforceEdgeRateLimit`, nang cap `/api/health` do D1 + `D1_GUARD_KV`, tach cache key `_g=0\|1` tren `caches.default` |
| Giam sat Health lien tuc | [`functions/services/d1_billing_guard_service.ts`](functions/services/d1_billing_guard_service.ts) | Bo sung `evaluateHealthMonitorTick` dem loi lien tiep `>= 2` va ghi `HEALTH_CHECK_DEGRADED` / `RECOVERED` |
| Cron Worker 15 phut | [`workers/d1-billing-guard-worker.ts`](workers/d1-billing-guard-worker.ts) | Tich hop theo doi `/api/health` cua `universal-mall-shop` & `admin-universal-mall` vao chu ky cron `*/15 * * * *` |
| Unit Test Suite `#69` | [`scripts/tests/test_sync_ratelimit_health.ts`](scripts/tests/test_sync_ratelimit_health.ts) | Kiem 4 kich ban cot loi: giam tai sync + `include_games=1`, Edge 429 IP/API key + mien tru, `/api/health` D1+KV, alert loi `>= 2` ky |
| Bao cao & Bang chung | [`docs/`](docs/nhom3_live_verify_11_12.log) | Luu log UTF-8 khong BOM cua 10-gate, deploy, verify, security probes, `tsc:ratchet`, log hygiene & nghiem thu live |

---

## 3. Kiem Thu & Cong Chat Luong Da Chay

1. **10-Gate Clean-Worktree tren `3497934` ([`docs/release_verification_summary.json`](docs/release_verification_summary.json), `DIRTY_FILES=0`, `10/10` PASS):**
   - `npm test`: **`69/69` bo test PASS** (`351` checkmarks passed, `22` subCheckmarksPassed, `373` totalPassMarkers, `0` failed), gom Suite `#69` (`test_sync_ratelimit_health.ts`, `4/4 PASS`).
   - TypeScript Auto-Ratchet ([`docs/tsc_ratchet_3497934.log`](docs/tsc_ratchet_3497934.log)): `tscPass1=0`, `tscPass2=1,563 <= 1,563`, `checkedChangedTsFiles=24`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`.
   - `localeParity`: **`5,607/5,607` khoa khop** tren 6 ngon ngu (`vi`, `en`, `zh`, `lo`, `th`, `ru`).
   - Ngan sach Lean ([`docs/lean_check.log`](docs/lean_check.log), [`docs/release_metrics_3497934.json`](docs/release_metrics_3497934.json)): `AdminApp-Dh65sO7W.js = 260,113 B (254.02 KiB)`, margin `345.98 KiB`; `_worker.js = 8,307,864 B (7.92 MiB)`; `dist/ = 2,593 files (77,956,802 B / 74.35 MiB)`; `leanMatchesDeployExact=true`.
   - Bao mat & Nhat ky: `check:rule10=0`, [`docs/utf8_log_guard.log`](docs/utf8_log_guard.log) `failed=0`, [`docs/log_hygiene_3497934.log`](docs/log_hygiene_3497934.log) (`179` tep giam sat / `19` tep hygiene SHA `3497934`, `failed=0`).
2. **Trien khai & Hau kiem HTTP ([`docs/deploy_all_3497934.log`](docs/deploy_all_3497934.log), [`docs/verify_pages_release_3497934.log`](docs/verify_pages_release_3497934.log), [`docs/live_security_probes_3497934.log`](docs/live_security_probes_3497934.log)):**
   - `DEPLOY_ALL_EXIT=0` (`universal-mall-shop` `04dc1dbb`, `admin-universal-mall` `24f78a3c`, D1 `85/85`).
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=3497934` tren ca 2 mien (`shop_d1_ms: 5–8 ms`, `admin_d1_ms: 10–17 ms`).
   - `PROBES_PASSED=8/8` (`LIVE_SECURITY_PROBES_EXIT=0`).

---

## 4. Ket Qua Do Thuc Te Truoc / Sau & Nghiem Thu Live

Nguon doi chieu nguyen van: [`docs/nhom3_live_verify_11_12.log`](docs/nhom3_live_verify_11_12.log) (`NHOM3_LIVE_VERIFY_EXIT=0`).

### 4.1. So Sanh Hieu Nang & Payload `/api/sync` (Live Production)

| Chi so do live (`universal-mall-shop.pages.dev/api/sync`) | Truoc Nhom 3 (Baseline) | Sau Nhom 3 (`3497934`) | Muc cai thien / Muc tieu |
|---|---:|---:|---|
| Kich thuoc payload mac dinh | `1,105,417 B` (`1,079.51 KiB`) | **`192,604 B` (`188.09 KiB`)** | **Giam 82.58%** (`< 300 KB` ✅) |
| So `games` trong payload mac dinh | `593` (`~912,866 B`) | `0` (`games_omitted: true`, `/api/games`) | Tach dung phan `games` ✅ |
| Tuong thich nguoc `?include_games=1` | `1,105,417 B` (`593` game) | `1,105,469 B` (`593` game) | Bao toan du cho Admin/API ✅ |
| Thoi gian goi lan dau (cold) | `1,334 ms` | `1,184 ms` | Nhanh hon `-150 ms` |
| Thoi gian goi lap lai (warm cache) | `149 ms` (chi khi khop ETag) | **`115 ms` (warm1) / `143 ms` (warm2)** | `< 1,000 ms` + `X-Sync-Cache: HIT` ✅ |
| Header Cache bien | `max-age=0`, `CDN-Cache-Control: no-store` | `public, max-age=60, stale-while-revalidate=300` | Bat Edge SWR `60s / 300s` ✅ |

### 4.2. Nghiem Thu `/api/health`, Rate Limit `429`, UI VI/EN & Du Lieu That

- **Health Check ca 2 mien & Worker:**
  - `GET https://universal-mall-shop.pages.dev/api/health` → **`200`** (`d1Ms=10`, `kvMs=7`, `build=3497934`).
  - `GET https://admin-universal-mall.pages.dev/api/health` → **`200`** (`d1Ms=10`, `kvMs=4`, `build=3497934`).
  - Cron Worker `/health` → **`200`**. Khong lo `databaseId` hay `accountId`.
- **Rate Limit `429` & Mien tru:**
  - Burst tuan tu vao `/api/sync?_rl_probe=...` → kich hoat **`429`** (`attempts=66`, `limit=30`, `scope=ip`, `Retry-After=8`, `code=EDGE_RATE_LIMIT_EXCEEDED`).
  - Ngay sau khi bi chan IP `429`, goi `GET /api/health` → van tra **`200`** (`HEALTH_EXEMPT_AFTER_BURST=PASS`).
  - *Canh bao suc khoe lien tuc (`>= 2` lan loi):* Da kiem chung logic trong Suite `#69` (`test_sync_ratelimit_health.ts`) va deploy tren `d1-billing-guard-worker`; viec gui tin Telegram live phu thuoc chu so huu dien `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` tren Cloudflare Worker (giong Nhom 2).
- **Trinh duyet Chrome CDP `1366×768` Song Ngu VI/EN:**
  - Storefront `/` (VI): `overflowPx=0`, `consoleErrors=0` (`STOREFRONT_CDP_VI=PASS`).
  - Storefront `/en/` (EN): `overflowPx=0`, `consoleErrors=0` (`STOREFRONT_CDP_EN=PASS`).
- **Gian hang that `Pine Game Store` (`sel_1796908804351_w5l85`):** Giu nguyen `ACTIVE`, khong bi chinh sua hoac thu nghiem.

---

## 5. Commit & Lenh Khoi Phuc (Rollback)

- **Commit code & verification:** `3497934` (`perf(edge): trim public /api/sync payload with SWR cache, add Zero-D1 Edge rate limiter, and upgrade /api/health (Suite #69)`)
- **Lenh hoan tac nhanh neu can:**
  ```powershell
  git revert 3497934
  cmd /c npm run build
  node scripts/deploy-all.mjs --use-verified-dist dist
  node node_modules/wrangler/bin/wrangler.js deploy --config wrangler.d1-guard.toml
  ```
