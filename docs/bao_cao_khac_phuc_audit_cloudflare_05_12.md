# Bao Cao Khac Phuc 3 Nhom Uu Tien P0/P1/P2 Sau Kiem Tra Cloudflare Chi Doc (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay phat hanh**: `2026-12-05`
- **Commit code chinh**: `2981b5b` (`main`) — `29 files changed, 1249 insertions(+), 265 deletions(-)`
- **Moi truong da trien khai & xac minh live**:
  - **Web Khach (`universal-mall-shop`)**: `https://universal-mall-shop.pages.dev` (deployment `https://1988fb0a.universal-mall-shop.pages.dev`, `X-Build-Id: 2981b5b`)
  - **Web Quan tri (`admin-universal-mall`)**: `https://admin-universal-mall.pages.dev` (deployment `https://604ed198.admin-universal-mall.pages.dev`, `X-Build-Id: 2981b5b`)
  - **Queue Worker (`scam-risk-queue-consumer`)**: `https://scam-risk-queue-consumer.synqpe.workers.dev` (`Current Version ID: 7f9fca1e-24f8-41c6-9169-15f6d943c0a8`, `worker_revision: "2026-12-05-resume-recompute"`, `supports_resume_expire_recompute: true`)
- **Nguyen tac bao toan tuan thu**:
  - `apps/scamer/**`: `0` chinh sua.
  - `key_system_master`: khong cham / khong xoay / khong thu hoi.
  - Co thi diem Mua ban truc tiep 0 ₫ (`wcg_peer_market_config_v1`): giu nguyen **TAT** (`enabled: false`, `allow_create: false`).
  - Rule 10 bao mat: `0` chuoi bi mat trong ma nguon, log, tai lieu hoac lich su Git.

---

## 1. Tom Tat Nguyen Nhan Goc Re & Giai Phap Theo 3 Nhom Uu Tien

### Uu Tien 1 (P0 Tai Chinh, Ma Hoa & Phan Quyen)
1. **Loi nguyen tu & double-spend tren `POST /api/seller-orders/multi/:id/pay-core`** (`functions/api/seller-orders/multi/[id]/pay-core.ts`):
   - *Nguyen nhan goc re*: Phien ban cu dat cau `UPDATE members SET balance = balance - ? WHERE id = ? AND balance >= ?` chung batch voi `UPDATE seller_parent_orders SET status = 'PAID'` va giao ma sau khi kiem tra so du khong khoa, tao rui ro race-condition 2 yeu cau dong thoi hoac lech trang thai khi buoc giao ma/ghi so that bai.
   - *Giai phap*: Tai cau truc thanh giao dich **3 pha**:
     - **Pha 1 (Lock)**: Chuyen co dieu kien `seller_parent_orders` tu `PENDING_PAYMENT` → `PAYING_CORE` (`WHERE id = ? AND buyer_id = ? AND status = 'PENDING_PAYMENT'`), kiem tra `changes === 1` (`409` neu xung dot).
     - **Pha 2 (Atomic Debit)**: Chay cau `UPDATE members SET balance = balance - ? WHERE id = ? AND balance >= ?` doc lap, kiem tra bat buoc `changes === 1` **truoc** moi thao tac giai ma ma so hoac danh dau `PAID`/`SOLD`. Neu `changes === 0` thi hoan tac khoa ve `PENDING_PAYMENT` va tra `409`.
     - **Pha 3 (Fulfill & Finalize + Rollback)**: Giai ma ma so / cap nhat don con / ghi so cai va chot `PAID`; neu bat ky buoc nao nem loi thi thuc thi rollback day du (hoan tien Core vao `members`, nha ma ve `IN_STOCK`, dua don cha ve `PENDING_PAYMENT`) roi tra `500`.
2. **Co che ma hoa/giai ma kho ma AES-GCM fail-closed** (`functions/services/marketplace_service.ts`):
   - *Nguyen nhan goc re*: `encryptCode`/`decryptCode` tung roi ve chuoi bi mat tinh `'wcg_marketplace_code_aes_key_default_32'` va dong 178 goi `secretKeyStr.padEnd(...)` thay vi `effectiveKey.padEnd(...)` (vi pham Rule 10.2).
   - *Giai phap*: Xoa hoan toan fallback tinh, buoc kiem tra do dai khoa `effectiveKey.length >= 16` va nem loi cau hinh may chu (`500`) ngay neu thieu hoac ngan hon 16 ky tu; sua `secretKeyStr.padEnd` → `effectiveKey.padEnd`.
3. **Khoa xac thuc `/api/admin/vouchers` & gioi han public `/api/vouchers`** (`functions/api/vouchers/index.ts`, `functions/api/vouchers/[id].ts`, `src/services/voucherService.ts`, `functions/_worker.ts`):
   - *Nguyen nhan goc re*: Route `/api/admin/vouchers` va `/api/admin/vouchers/:id` dung chung handler cong khai thieu xac thuc Admin/AI key; dong thoi caller khong dang nhap co the gui `active_only=false` hoac `include_archived=true` de doc voucher an/nhap.
   - *Giai phap*: Yeu cau `verifyAdminAuth` hoac `verifyAiKeyAuth` (scope `VOUCHERS_MANAGE`) tren toan bo route `/api/admin/vouchers*` (tra `401`/`403`); khoa nhanh cong khai `GET /api/vouchers` chi tra voucher dang hoat dong va an voucher inactive tren `GET /api/vouchers/:id`; gan `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=120`; cap nhat `src/services/voucherService.ts` goi `/api/admin/vouchers` kem header xac thuc khi `activeOnly === false`.
4. **Loai bo so khop dinh danh cung Rule 10.3** (`functions/services/auth_service.ts`, `functions/api/giveaways/claim.ts`):
   - *Nguyen nhan goc re*: Con nhanh kiem tra `username === 'admin'` (`auth_service.ts:534`) va danh sach dinh danh cung `'admin'`, `'admin290200'`, `'usr_admin'` (`giveaways/claim.ts:212–214`).
   - *Giai phap*: Go bo hoan toan kiem tra dinh danh cung, chi xet vai tro `role === 'admin' || role === 'SUPER_ADMIN'` tu phien/JWT hop le.

### Uu Tien 2 (P1 Troi Ban Trien Khai Worker, Webhook & Cron)
5. **Dong bo trien khai Queue Worker `scam-risk-queue-consumer` & bat Traces** (`wrangler.queue.toml`, `workers/scam-sync-worker.ts`, `package.json`, `.github/workflows/ci-deploy-pages.yml`):
   - *Nguyen nhan goc re*: Ban Queue Worker dang chay tren Cloudflare truoc dot nay cu hon nhanh `main` (chua co handler `RESUME_EXPIRE_RECOMPUTE`), thieu `[observability.traces]` va chua co lenh/buoc deploy tu dong.
   - *Giai phap*: Bat `[observability.traces]` (`enabled = true`, `head_sampling_rate = 0.2`), xuat `worker_revision: "2026-12-05-resume-recompute"` va `supports_resume_expire_recompute: true` tai `/health`, bo sung script `"deploy:queue"` trong `package.json`, chen buoc deploy Queue Worker vao `.github/workflows/ci-deploy-pages.yml` (sau buoc verify Pages de giu nguyen thu tu cong D1 trong `test_pr2_d1_ci_gate.ts`), va trien khai truc tiep len production (`Current Version ID: 7f9fca1e-24f8-41c6-9169-15f6d943c0a8`).
6. **Cung hoa Webhook Van chuyen** (`functions/api/webhooks/shipping/[carrier].ts`):
   - *Giai phap*: Gioi han payload `64 KB` qua `readJsonBodyWithLimit` (`413`), bo sung chong trung lap su kien theo `event_key` (tra `idempotent: true`), va dong bo trang thai sang ca bang `seller_orders` ben canh `orders`.
7. **Cung hoa Webhook SePay & MoMo cua Gian hang** (`functions/api/webhooks/sepay/seller/[sellerId].ts`, `functions/api/webhooks/momo/seller/[sellerId].ts`):
   - *Giai phap*: Chan truyen khoa qua query string (`?api_key=`/`?apiKey=`/`?key=`) tra `400 QUERY_KEY_FORBIDDEN` voi gian hang da cau hinh; ap dung gioi han body `64 KB` (`413`); ngung chen payload chua xac thuc vao `seller_sepay_transactions` (van giu bo dem `unauth_fail_count_1h` cho rate limit 429); bao toan `rawBodyText` cho `processMomoIpnWebhook`.
8. **Chong im lang bo qua loi khi thieu `CRON_SECRET`** (`.github/workflows/billing-sweep-cron.yml`):
   - *Giai phap*: Chuyen tu `exit 0` im lang sang `::error::` + `exit 1` de GitHub Actions bao loi ro rang khi thieu secret van hanh.

### Uu Tien 3 (P1/P2 Chi Phi Worker, Toc Do LCP, Quyen Rieng Tu & SEO Admin)
9. **Go `client_ip` khoi phan hoi cong khai co cache** (`functions/api/stats.ts`):
   - *Giai phap*: Loai truong `client_ip` khoi JSON tra ve cua `GET /api/stats` de tranh ro ri IP nguoi goi truoc qua Edge Cache.
10. **Edge Cache cho `/game_icons/*`, bo qua Worker cho `/logo.webp` & cache `/api/categories`** (`functions/_worker.ts`, `functions/game_icons/[file].ts`, `public/_routes.json`, `functions/api/categories/index.ts`):
    - *Giai phap*: Gan `cache.put()` (`Cache-Control: public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`) cho nhanh fallback static-asset tren ca `_worker.ts` va `game_icons/[file].ts`; them `/logo.webp` vao `exclude` cua `public/_routes.json` (0 Worker hit); dinh tuyen `/robots.txt` qua `_worker.ts`; ap dung selective SQL projection + `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600` cho `GET /api/categories`.
11. **Toi uu LCP & don anh thua/trung phan mo rong** (`index.html`, `src/components/CyberLoader.tsx`, `public/manifest.json`, `functions/services/brand_service.ts`, `public/_headers`, `scripts/check-lean-budgets.cjs`):
    - *Giai phap*: Xoa `public/brand_loader_logo.jpg` (`404.185 B`) va ban trung `public/logo.png` (`32.773 B`); chuyen toan bo tham chieu ve `/logo.webp` (`6.452 B`); go the preload anh thua va go do tre preloader `600 ms` trong `index.html`; bo sung `hreflang="en"`.
12. **Khoa SEO mien Admin & `hreflang` hai chieu cho Web Khach** (`functions/_worker.ts`):
    - *Giai phap*: Tra `User-agent: *\nDisallow: /` + `X-Robots-Tag: noindex, nofollow` tai `https://admin-universal-mall.pages.dev/robots.txt`; chen `X-Robots-Tag: noindex, nofollow` + `<meta name="robots" content="noindex, nofollow">` va go the `<link rel="canonical">` tro ve mien Shop tren HTML mien Admin; bo sung cap `hreflang="vi"`, `hreflang="en"` va `x-default` hai chieu trong `renderSeoHtml`.

---

## 2. Bang Chung Kiem Chung 7-Gate Tren Cay Sach (`SHA=2981b5b`)

Nguon trich xuat nguyen van: [`docs/release_verification_summary.json`](release_verification_summary.json) (`timestamp: 2026-12-05T05:38:59.399Z`, `sha: 2981b5b`, `dirtyFiles: 0`, `cleanWorktree: true`):

| Cong Kiem Chung | Tep Log Tho | Ket Qua Thuc Te |
|---|---|---|
| `tsc` Pass 1 (`tsconfig.homepage.json`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | `exitCode = 0` |
| `tsc` Pass 2 (toan repo `tsconfig.json`) | [`docs/tsc_full_check.log`](tsc_full_check.log) | `totalErrors = 1608` (so voi moc `a3f59aa = 1612`: `delta = -4`; `ts7016Migration0073 = 0`, `ts2339CodeInventory = 0`) |
| Rule 10 Secret & Security Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | `exitCode = 0` (`TOTAL_VIOLATIONS = 0`) |
| i18n Hardcoded String Guard | [`docs/i18n_check.log`](i18n_check.log) | `exitCode = 0` (`53/53` file giao dien cot loi PASS) |
| Lean Budget Guard (Pre + Post) | [`docs/lean_check.log`](lean_check.log) | `exitCode = 0` (`9/9 PASS`, `0` canh bao, `AdminApp = 587.96 KB`, `dist/_worker.js = 6.48 MB`, `dist/ = 69.73 MB`) |
| Full Automated Test Suite (`npm test`) | [`docs/test_suite_full.log`](test_suite_full.log) | `exitCode = 0` (**`35/35` suite PASS**, `checkmarksPassed = 99`, `checkmarksFailed = 0`), gom `test:cf-audit-p0-p1` **`9/9 PASS`** |
| Cart Risk Real Chromium Browser E2E | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | `exitCode = 0` |

---

## 3. Bang Chung Trien Khai & Kiem Chung Live Production (`2981b5b`)

- **Trien khai Pages (`docs/deploy_all_2981b5b.log`)**: `DIRTY_WARNINGS = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations total = 75`, `has_0075 = true`, `peer_market_tables = 6/6`, `peer_hold_idx = true`), `dist/_worker.js = 6.48 MB`, `dist/ = 69.51 MB`; cu the tung mien: `universal-mall-shop` (`1988fb0a`, dong 222) tai len `79` file moi (`2.471` file da co san, `3.33s`) va `admin-universal-mall` (`604ed198`, dong 237) tai len `79` file moi (`2.471` file da co san, `3.03s`).
- **Trien khai Queue Worker (`docs/deploy_queue_2981b5b.log`)**: `Total Upload: 239.09 KiB / gzip: 47.80 KiB`, `Current Version ID: 7f9fca1e-24f8-41c6-9169-15f6d943c0a8`, gan `env.DB (47webdanganh)`, `env.SCAM_SYNC_QUEUE`, `schedule: 0 */6 * * *`.
- **Xac minh Release 2 mien (`docs/verify_pages_release_2981b5b.log`)**: `PRODUCTION_VERIFY_EXIT = 0`, `EXPECTED_BUILD_ID = 2981b5b`; Shop D1 health `6–11 ms` (5 mau), Admin D1 health `7–10 ms` (5 mau).
- **Xac minh 12 hang muc Audit truc tiep tren live (`docs/live_verify_cf_audit_2981b5b.log`, `verifiedAtUtc: 2026-12-05T05:43:27.301Z`)**:
  1. `GET /api/admin/vouchers` (khong auth): `HTTP 401`, `X-Build-Id: 2981b5b`.
  2. `GET /api/vouchers?active_only=false`: `HTTP 200`, `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=120`.
  3. `GET /api/categories`: `HTTP 200`, `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600`.
  4. `GET https://scam-risk-queue-consumer.synqpe.workers.dev/health`: `HTTP 200`, `ok: true`, `worker_revision: "2026-12-05-resume-recompute"`, `supports_resume_expire_recompute: true`, `pepper_configured: true`, `pepper_fingerprint: "598598ed"`, `queue_producer_bound: true`.
  5. `GET /api/stats?nocache=1`: `HTTP 200`, `hasClientIp: false`.
  6. `GET https://admin-universal-mall.pages.dev/robots.txt`: `HTTP 200`, `X-Robots-Tag: noindex, nofollow`, noi dung chinh xac `User-agent: *\nDisallow: /`.
  7. `GET https://universal-mall-shop.pages.dev/robots.txt`: `HTTP 200`, `hasAllowAndSitemap: true`.
  8. `GET https://admin-universal-mall.pages.dev/admin`: `HTTP 200`, `X-Build-Id: 2981b5b`, `X-Robots-Tag: noindex, nofollow`, `hasMetaNoindex: true`, `hasShopCanonical: false`.
  9. `GET /` & `/en/`: `HTTP 200`, `X-Build-Id: 2981b5b`, `hasHreflangEn: true`, `hasBrandLoaderPreload: false`, `has600msPreloaderDelay: false`.
  10. `GET /logo.webp`: `HTTP 200`, `image/webp`, `workerBypassed: true` (`71 ms`, phuc vu thang tu Pages CDN).
  11. `GET /game_icons/lien-quan-mobile.webp`: `HTTP 200`, `X-Icon-Source: static-asset`, `Cache-Control: public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`, do tre giam `340 ms → 77 ms` o luot goi ke tiep.
  12. `GET /api/peer-market/config`: `HTTP 200`, `enabled: false`, `allow_create: false` (bao toan co pilot TAT).

---

## 4. Pham Vi Da Kiem Chung vs Hang Muc Ngoai Pham Vi Ma Nguon (Rule 14 Chot Chan 4)

- **Da kiem chung thuc te tren live production**: 12/12 dau muc trong `docs/live_verify_cf_audit_2981b5b.log` va `docs/verify_pages_release_2981b5b.log` (rieng probe `POST /api/webhooks/sepay/seller/<id-gia>?api_key=...` tra `HTTP 404` fail-closed khong ghi D1 do ID gia khong ton tai; luong `400 QUERY_KEY_FORBIDDEN`, `413` va khong ghi bang giao dich khi sai khoa tren gian hang co cau hinh duoc xac minh qua `test_cloudflare_audit_p0_p1.ts` `P2.2` va `test:seller-sepay`).
- **Da kiem chung cuc bo qua in-memory SQLite / mock Workers runtime**: race-condition song song 2 don tren `pay-core.ts` (`[200, 409]`, `balance = 20`, `0` ma ro ri), fail-closed `encryptCode`/`decryptCode`, webhook shipping/SePay/MoMo (`test_cloudflare_audit_p0_p1.ts` `9/9 PASS` + `35/35` suite).
- **Chua the kiem chung live do thuoc cau hinh/moi truong ngoai ma nguon**:
  1. `SEPAY_WEBHOOK_SECRET` (webhook nap san) va `CLOUDFLARE_D1_API_TOKEN` tren GitHub Actions CI (Chu so huu da xac nhan **de sau** o dot `05/12`).
  2. Tai that da nguoi dung (concurrency load test) va sandbox carrier that (GHTK/GHN/Viettel Post) tren moi truong staging rieng.
  3. Tep `public/logo.jpg` (`404 KB`) van dang duoc giu theo danh sach ngoai le trong `scripts/check-lean-budgets.cjs` de tranh pha lien ket cu ngoai web; `public/brand_loader_logo.jpg` va `public/logo.png` da duoc xoa sach.

---

## 5. Cach Khoi Phuc An Toan Neu Can

- **Khoi phuc ma nguon (khong pha lich su)**: `git revert 2981b5b` roi chay `npm run deploy:all`.
- **Khoi phuc Queue Worker ve phien ban truoc**: `npx wrangler rollback --config wrangler.queue.toml`.
- **Luu y du lieu**: Dot `2981b5b` **khong** them migration SQL moi (`schema_migrations` giu nguyen `75`), nen co the revert ma nguon sach 100% ma khong anh huong luoc do D1.
