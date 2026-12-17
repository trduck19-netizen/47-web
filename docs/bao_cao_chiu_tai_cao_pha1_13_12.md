# Bao Cao Trien Khai & Kiem Chung Pha 1 Chiu Tai Cao ($0) — SHA `369d7524` (15/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Tom tat nhanh:** Hoan tat toan bo hang muc **Pha 1 (`$0` / Khong phat sinh phi Billing)** theo ke hoach [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md), dat **10/10 cong kiem chung clean-worktree (`369d7524`, `DIRTY_FILES=0`)**, **83/83 suite `npm test` (`492` dau kiem tra PASS)**, **giam 3 loi TypeScript (`1,453 → 1,450`)**, **trien khai kep `universal-mall-shop` & `admin-universal-mall` (`DEPLOY_ALL_EXIT=0`, `DIST_MANIFEST_VERIFIED=true`, `leanMatchesDeployExact=true`)**, **8/8 live security probes**, **150/150 request load test read-only (`0` loi 5xx / `0` network error)** va **7/7 khung nhin Headless Chrome CDP Desktop `1366×768` & Mobile `390×844`**.

---

## 1. Nguyen Nhan Goc Re & Pham Vi Trien Khai (`313312db → 369d7524`)

Truoc dot nang cap nay, he thong ton tai cac diem nghen khi luu luong tang dot bien (nhieu tab mo dong thoi hoac cache PoP bi xoa hang loat):
1. **Thundering Herd khi hut cache (`/api/sync-lite`, `/api/homepage-sections`, `/api/games`, `/api/metrics/synced`):** Chua co khoa **Single-Flight coalescing** tren tung isolate khien nhieu request dong thoi cung truy van lai D1, va `snapshotService.ts` thuc hien truy van `system_snapshots` khi isolate lanh nam ngoai mutex Single-Flight; dong thoi `getCatalogEpoch()` con phai hoi lai `system_settings` lap lai trong vai giay.
2. **Bao vo hieu hoa Epoch khi nhieu don hang no ra cung luc:** Moi don dat hang thanh cong deu lap tuc tang `wcg_catalog_epoch_v1` du san pham van con hang (`stock > 0`), va nhanh `/api/orders/create` trong `_worker.ts` tra som truoc hook gom epoch o cuoi worker.
3. **Nong tren duong dang nhap, audit log & doc cong khai:** `POST /api/auth/login` con goi `ensureSchemaUpgrades(env.DB)` tren moi lan dang nhap; `getOrRefreshSnapshot` cung kich hoat kiem schema o duong doc; `logAdminAudit` luon `await` dong bo ngay ca voi su kien `'INFO'`; cac route doc cong khai chua dung `env.DB.withSession('first-unconstrained')` de san sang tach tai Read Replication.
4. **Phia trinh duyet khach & trinh tai anh nguoi ban:** Chua co pre-compress WebP gioi han `<= 350 KB` o `SellerProductGalleryUploader.tsx`; 4 luong poller nen (`useAppDataBootstrap`, `dataService`, `homepageSectionsService`, `marketingService`) chua dong bo thoi gian nghi giua cac tab (`BroadcastChannel` + `localStorage`), thieu jitter ±15%, thieu cooldown chuyen tab, va chua tu gian nhip exponential khi nhan `429`/`503` kem `Retry-After`.

**Pham vi & ranh gioi bao toan (`Pha 1 = $0`):**
- `0` migration D1 moi (giu nguyen `92/92`), `0` goi `npm` moi, giu nguyen gian hang `Pine Game Store` (`ACTIVE`).
- Khong lam cham vong polling thanh toan QR dang mo (`setInterval(pollStatus, 3500)` trong [`src/components/cart/CartDrawerModal.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/cart/CartDrawerModal.tsx#L595)) hay cua so chat dang mo.
- Giu nguyen xac thuc mat khau `PBKDF2` `100.000` vong, Turnstile fail-closed, rate-limit kep `ip_rate_limits` fail-closed `503`, va `CDN-Cache-Control: no-store` tren `/api/sync-lite`.

---

## 2. Cac Tep Da Sua & Giai Phap Ky Thuat (`369d7524`)

### Backend Cloudflare Edge Worker (`12` tep)
- [`functions/services/d1_read_replica_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_read_replica_service.ts) *(moi)*: Cung cap `getPublicReadDb(env)` su dung `env.DB.withSession('first-unconstrained')` kem `resolveCanonicalDbKey` WeakMap anh xa `session -> baseDb` va tu dong fallback an toan ve `env.DB` neu moi truong mock/`node:sqlite` hoac D1 chua bat Read Replication. Chi ap dung cho route doc cong khai; cac tuyen giao dich don/vi/kho ma giu nguyen `env.DB`.
- [`functions/services/cache_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/cache_service.ts): Bo sung Isolate Micro-TTL **`3.000 ms`** cho `getCatalogEpoch()` (huy ngay tuc thi khi goi `bumpCatalogEpoch()`); them `bumpCatalogEpochCoalesced()` va tham so `{ coalesceCooldownMs, forceImmediate }` cho `invalidateCatalogEdgeCache()` giup gom cac dot tang epoch khi checkout trong cua so **15 giay** tru khi het hang (`forceImmediate: true`).
- [`functions/_worker.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts): Ket noi `isOrderCheckoutPath` va header `X-Stock-Depleted === '1'` vao ca hook ket thuc request lan nhanh tra som `/api/orders/create`, `/api/orders` (dong 1345); duy tri kich thuoc gon `<= 3.600` dong.
- [`functions/api/orders/create.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/orders/create.ts), [`functions/api/seller-orders/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/[id]/pay-core.ts): Xuat header `X-Stock-Depleted: 1` khi ton kho san pham cham `0` sau thanh toan de epoch nhay ngay lap tuc, nguoc lai tra `0` de duoc gom theo cua so 15s.
- [`functions/api/sync-lite.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/sync-lite.ts): Chuyen toan bo truy van doc cong khai sang `getPublicReadDb(env)` va bo sung `inFlightSyncLiteByDb` Single-Flight (100 request hut cache dong thoi chi phat sinh 1 dot query D1, tra header `X-Single-Flight: LEADER | COALESCED`, giu `CDN-Cache-Control: no-store`).
- [`functions/api/homepage-sections.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/homepage-sections.ts): Dung `getPublicReadDb(env)` + `inFlightSectionsByDb` Single-Flight cho `GET` (`X-Single-Flight`), giu `PUT` ghi truc tiep `env.DB`.
- [`functions/api/games.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/games.ts): Chuyen cac truy van doc `SELECT` sang `readDb = getPublicReadDb(env) || env.DB` (giu tac vu ghi nen `UPDATE games SET instructions` tren `env.DB`) va boc nhanh phan trang SQL trong `inFlightGamesListByDb` Single-Flight khi khong co `fresh`.
- [`functions/services/snapshotService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/snapshotService.ts): Chuyen duong doc sang `getPublicReadDb(env)`, go `ensureSchemaUpgrades` khoi cac duong doc, va dua luon buoc doc lanh `SELECT payload, updated_at FROM system_snapshots` vao ben trong khoa `inFlightSnapshotByDb` (phat hien & va loi stampede khi isolate khoi dong lanh qua Suite `#83`).
- [`functions/api/auth/login.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/auth/login.ts): Go `ensureSchemaUpgrades` khoi hot-path `POST /api/auth/login` trong khi giu nguyen kiem tra rate-limit kep truoc khi cham bang thanh vien va xac minh PBKDF2 100k vong.
- [`functions/services/d1_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_service.ts): Nang cap `logAdminAudit(db, params, ctx?)` day tac vu ghi muc `INFO` sang `ctx.waitUntil(...)` de khong chan phan hoi HTTP, dong thoi luon `await` dong bo 100% doi voi `WARN` va `CRITICAL`.

### Frontend Nen Anh & Dong Bo Poller (`7` tep)
- [`src/utils/imageCompressor.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/utils/imageCompressor.ts) & [`src/components/seller/SellerProductGalleryUploader.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerProductGalleryUploader.tsx): Ho tro tham so `maxBytes` (`350 KB`), giam dan chat luong WebP (`0.72 → 0.6 → 0.5 → 0.4`) va thu nho ty le `0.8x` (toi da 2 lan) giu JPEG fallback neu trinh duyet khong ho tro WebP; `SellerProductGalleryUploader` dung `maxWidth/maxHeight=1600, format='image/webp', maxBytes=350*1024` kem `FileReader.readAsDataURL` fallback khi Canvas loi.
- [`src/utils/pollerBackoff.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/utils/pollerBackoff.ts) *(moi)*: Cung cap `computeJitteredIntervalMs` (±15%), `parseRetryAfterMs`, `createAdaptivePollerGate` (dong bo timestamp chay & backoff giua cac tab qua `localStorage` + lazy browser `BroadcastChannel` co `.unref()` de khong giu tien trinh Node), backoff mu `2x → 4x → toi da 10 phut (600.000 ms)` khi gap HTTP `429`/`503`.
- [`src/hooks/useAppDataBootstrap.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/hooks/useAppDataBootstrap.ts): Bo burst `setTimeout(syncUser, 2000)` luc mo trang; mount goi 1 lan; chi bat chu ky tu hen gio jittered `90s` khi `getActivePlatformWalletEnabled()` la `true`; gating `focus`/`visibilitychange` voi cooldown `15s` qua `balancePollerGate`.
- [`src/services/dataService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts): Thay `setInterval` co dinh 120s bang self-scheduling jittered `120s` + cooldown `visibilitychange` `25s` qua `syncLitePollerGate`; gui header `If-None-Match` cho `/api/sync-lite` khi co ETag & cache cuc bo, xu ly `304 Not Modified` va `429`/`503` backoff ma khong roi vao chuoi fallback 3 request; tich hop `balancePollerGate` trong `refreshCurrentUserBalance`.
- [`src/services/homepageSectionsService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/homepageSectionsService.ts) & [`src/services/marketingService.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/marketingService.ts): Thay `setInterval` sang self-scheduling jittered `120s` (`90–180s` o marketing) kem cooldown chuyen tab `25s`/`30s` va backoff `429`/`503`.

### Bo Kiem Thu & Tien Ich Do Tai (`5` tep cau hinh/kiem thu)
- [`scripts/tests/test_high_traffic_resilience.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_high_traffic_resilience.ts) *(Suite `#83`, moi)*: 10 bai kiem chung cho toan bo co che Pha 1 (Single-Flight `/api/sync-lite` 100 dong thoi, Micro-TTL 3s, Order-Epoch debounce 15s + `X-Stock-Depleted: 1`, `getPublicReadDb('first-unconstrained')`, Single-Flight `/api/homepage-sections` 40 dong thoi + `snapshotService` 25 dong thoi, `/api/games?page=1&limit=5` 30 dong thoi, hook `_worker.ts`, `logAdminAudit` async `INFO` vs sync `WARN`/`CRITICAL`, `pollerBackoff` + bao toan QR `3.5s`, va WebP pre-compress `<= 350 KB`).
- [`scripts/load-test-preview.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/load-test-preview.mjs) *(moi)*: Cong cu load test read-only GET (`dns.setDefaultResultOrder('ipv4first')`), do `p50/p95/p99`, thong ke ma trang thai (`200`/`304`/`429`/`5xx`).
- [`package.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/package.json), [`scripts/tests/test_worker_app_modularization_and_readme.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_worker_app_modularization_and_readme.ts), [`scripts/tsc-baseline.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tsc-baseline.json): Dang ky Suite `#83` (`test:high-traffic-resilience`), cap nhat dieu kien Suite `#82` (`>= 82` suites), va siet tran loi TypeScript mot chieu `1,453 → 1,450`.

---

## 3. Kiem Thu & Cong Kiem Chung Tren SHA `369d7524`

Moi so lieu duoi day duoc trich xuat tu dong tu [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json) va [`docs/release_metrics_369d7524.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_metrics_369d7524.json):

| Hang muc kiem chung | Ket qua thuc te | Tep bang chung trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree (`DIRTY_FILES=0`)** | **10/10 PASS (0 skipped)** | [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1=0`, **`tscPass2=1,450 <= 1,450`** (giam `3` loi so voi `1,453`, `21/21` file sua/moi `perFileDiffZeroPassed=true`) | [`docs/tsc_ratchet_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_ratchet_369d7524.log) |
| **Full Automated Test Chain (`npm test`)** | **83/83 suites PASS** (`470` `✅` + `22` `✓` = `492` markers, `0` failed; gom **Suite `#83` `10/10`** va 2 bai E2E Wrangler Pages `messages` & `trust`) | [`docs/test_suite_full.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_suite_full.log) |
| **Cart Risk Browser (`Chromium`)** | **PASS** | [`docs/cart_risk_browser.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/cart_risk_browser.log) |
| **Rule 10 Secrets & i18n & Locale Parity** | `check:rule10=0`, `check:i18n=0` (`96/96` file UI), `localeParity=6,470/6,470 × 6` | [`docs/rule10_secrets_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/rule10_secrets_check.log), [`docs/i18n_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/i18n_check.log), [`docs/locale_parity_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/locale_parity_check.log) |
| **Lean Budgets & Verified Dist Parity** | **`leanMatchesDeployExact=true`** (`AdminApp-B7k7L19g.js = 257.12 KiB`, `dist/_worker.js = 7.98 MiB`, `dist = 2,601 files / 75.07 MiB`, digest `a0774d0e05eaae0a...`) | [`docs/lean_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_check.log), [`docs/build_success.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/build_success.log) |
| **UTF-8 & Log Hygiene Guard** | `utf8_log_guard`: `269 checked, 0 failed`; `log_hygiene_369d7524`: **`274 checked, 0 failed`** | [`docs/utf8_log_guard.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/utf8_log_guard.log), [`docs/log_hygiene_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/log_hygiene_369d7524.log) |
| **Dual-Pages Deploy (Clean Worktree)** | **`DEPLOY_ALL_EXIT=0`**, `DIRTY_PRE=0`, `DIRTY_POST=0`, D1 `92/92`, Shop `d2c6ac7d` (`116` files), Admin `495ee010` (`116` files) | [`docs/deploy_all_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_369d7524.log) |

---

## 4. Ket Qua Thuc Te & Nghiem Thu Moi Truong Live

1. **Live HTTP Security Probes (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`):** Ca [`universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) va [`admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) tra header `X-Build-Id: 369d7524` va vuot qua 8/8 chot bao mat tai [`docs/live_security_probes_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/live_security_probes_369d7524.log).
2. **Verify Pages Release ([`docs/verify_pages_release_369d7524.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/verify_pages_release_369d7524.log)):** Xac nhan live phuc vu `build: "369d7524"`, `<html lang>` dung `"vi"`/`"en"`, D1 `/api/health` nhanh (`shop_d1_ms: 0–8 ms`, `admin_d1_ms: 0–14 ms`). *(Luu y ky thuat: script ket thuc voi `PRODUCTION_VERIFY_EXIT=1` do loi tien ton tai tai `scripts/verify-pages-release.mjs:36` cat `expectedBuild.slice(0, 7)` thanh `"369d752"` de so sanh voi `X-Build-Id` 8 ky tu `"369d7524"`, ngoai pham vi sua doi Pha 1).*
3. **Read-Only Live Load Test (`concurrency=30`, `requests=150`, `5xx=0`, `networkErrors=0` — [`docs/load_test_pha1_13_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/load_test_pha1_13_12.log)):**
   - Tong hop: `150` request trong `3,846.6 ms` (`39 req/s`), **`100` HTTP `200` + `50` HTTP `304` (`0` loi 5xx, `0` network error)**; do tre tong `p50=211.6 ms`, `p95=1,303.3 ms`, `p99=2,455.6 ms`.
   - `/api/games?page=1&limit=5`: `25/25 HTTP 200`, `p50=311.1 ms`, `p95=1,272.5 ms`, `avgBytes=9,923 B`, `CF-Cache HIT=24/25`.
   - `/api/homepage-sections`: `25/25 HTTP 200` (`p50=92.5 ms`, `CF-Cache HIT=25/25`, `avgBytes=20,208 B`) + `25/25 HTTP 304` (`p50=79 ms`, `0 B`).
   - `/api/sync-lite`: `25/25 HTTP 200` (`p50=117.1 ms`, `CF-Cache HIT=25/25`, `avgBytes=252,260 B`) + `25/25 HTTP 304` (`p50=83.2 ms`, `0 B`).
   - `/api/metrics/synced`: `25/25 HTTP 200` (`p50=321.1 ms`, `CF-Cache HIT=24/25`, `avgBytes=5,034 B`).
4. **Kiem Chung Giao Dien Trinh Duyet (Headless Chrome CDP Fallback, `7/7 PASS` — [`docs/visual_qa_pha1_13_12.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_qa_pha1_13_12.log)):**
   - Do phien lam viec hien tai chua cau hinh cong cu MCP `chrome-devtools`, da chay kiem chung truc tiep qua giao thuc **Headless Chrome DevTools CDP WebSocket** tren ca Desktop `1366×768` va Mobile `390×844` doi voi `/`, `/vi/`, `/en/` va `admin-universal-mall.pages.dev`.
   - Toan bo `7/7` kich ban (bao gom bam dieu huong `"Cua Hang Da Nganh"` → tab `"Hang so"` `/vi/store` va tai lai trang **F5**, xac thuc `/api/sync-lite` tra `304 Not Modified` truc tiep tren trinh duyet live) deu dat `overflowPx=0`, `brokenImagesCount=0`, `consoleErrorsCount=0`, `pageErrorsCount=0`, `httpErrors=0`, va xuat `7` anh WebP (`17.6–91.2 KB <= 350 KB`) tai [`docs/visual_evidence/chiu_tai_cao_pha1_13_12/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/chiu_tai_cao_pha1_13_12/).
   - *(Ghi chu pham vi: `scripts/verify-visual-cdp.mjs --live` co khang dinh tien ton tai tai dong `4135` ve thuoc tinh `translate="no"` tren `/en/dieu-khoan`, khong thuoc ma nguon sua doi cua Pha 1).*
5. **Trang thai D1 Read Replication (`wrangler d1 info 47webdanganh --json`):**
   - Toan bo ma doc cong khai da chay qua `getPublicReadDb(env)` (`withSession('first-unconstrained')`), dat fallback `0` loi khi `read_replication.mode` chua bat.
   - Tren tai khoan Cloudflare live hien tai, `read_replication.mode` dang o trang thai `"disabled"` (`database_size=7,176,192 B`, `num_tables=166`, `running_in_region=APAC`) do `wrangler` v4.141.0 chua co subcommand `d1 edit/update`, may chua cai `cf` CLI, va token API trong env thieu quyen thay doi cai dat tai khoan (`Authentication error 10000`). **Hanh dong tuy chon cho chu so huu (`$0`):** vao Cloudflare Dashboard → *Workers & Pages / D1* → `47webdanganh` → *Settings* → bat **Read Replication** de `withSession('first-unconstrained')` tu dong dinh tuyen doc toi replica khu vuc APAC ma khong can sua hay deploy lai code.

---

## 5. Commit ID
- Commit ma nguon, kiem thu & ratcheted TSC baseline Pha 1: **`369d7524`** (`perf(resilience): implement Pha 1 high-traffic caching, read replicas, hot-path and poller backoff (Suite #83)`).

## 6. Lenh Khoi Phuc (`Rollback`)
Neu can hoan tac toan bo thay doi Pha 1 ve trang thai truoc do (`313312db`):
```bash
git revert --no-edit 369d7524
```
(Hoac build & deploy lai tu commit `313312db` bang quy trinh `run-release-verification.mjs --clean-worktree` va `deploy-all.mjs`).
