# Bao Cao Phat Hanh Dot 2–3 — Banner Canh Bao Rui Ro Mua Hang & Cloudflare Queues (`03/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Thong Tin Trien Khai
- **Commit code**: `b1fcd93` (`feat: implement buyer checkout scam-risk banners and Cloudflare Queues async sync`)
- **Cloudflare Queue**: `scam-risk-sync-queue` (Queue ID: `6d62ec06e05a409f9dd21562092dbb0d`)
- **Cloudflare Queue Consumer + Cron Worker**: `https://scam-risk-queue-consumer.synqpe.workers.dev` (Cron: `0 */6 * * *`, Version ID: `55f248e5-13c5-49ab-85c7-68ec157e6a59`, `/health` xac nhan `pepper_configured: true`, `queue_producer_bound: true`)
- **Web Khach**: `https://universal-mall-shop.pages.dev` (`X-Build-Id: b1fcd93`, `SCAM_SYNC_QUEUE -> scam-risk-sync-queue`)
- **Web Quan Tri**: `https://admin-universal-mall.pages.dev` (`X-Build-Id: b1fcd93`, `SCAM_SYNC_QUEUE -> scam-risk-sync-queue`)

## 2. Hang Muc Da Trien Khai
1. **Lam sach & Cung cap Du lieu Rui Ro Nguoi Mua (Zero PII)**:
   - API moi [`GET /api/marketplace/shop-risk`](functions/api/marketplace/shop-risk.ts) (`Cache-Control: no-store`) va truong `store.risk_summary` trong [`GET /api/stores/:slug`](functions/api/stores/[slug]/index.ts) dung chung helper `getPublicShopRiskSummaries()` ([`scam_risk_service.ts`](functions/services/scam_risk_service.ts)): chi tra `risk_tier`, `risk_score`, `hard_blocked`, `requires_acknowledgement`, `caution_advisory`, `signal_count`, `signal_types`, `has_official_flag`, `has_internal_ban_link`; tuyet doi khong tra STK/SDT tho, `masked_value`, `id_hash` hay `evidence_url`.
2. **Banner Mua Hang & Khoa Rui Ro Dot 2–3**:
   - Thanh phan dung chung song ngu [`ShopRiskBanner.tsx`](src/components/ShopRiskBanner.tsx) gan tren ca 3 diem cham mua hang: [`PublicStoreView.tsx`](src/components/seller/PublicStoreView.tsx) (header gian hang + modal chi tiet san pham), [`ProductCheckoutModal.tsx`](src/components/ProductCheckoutModal.tsx) (Vi Core / VietQR / MoMo Direct), va [`CartDrawerModal.tsx`](src/components/cart/CartDrawerModal.tsx) (theo tung the gian hang trong gio).
   - Chan backend dong bo tren ca [`POST /api/seller-orders/multi`](functions/api/seller-orders/multi.ts) lan [`POST /api/seller-orders`](functions/api/seller-orders/index.ts): `BLOCKED` tra `HTTP 403 SCAM_RISK_BLOCKED`, `HIGH` thieu xac nhan tra `HTTP 400 RISK_ACKNOWLEDGEMENT_REQUIRED`, `HIGH`/`CAUTION` hop le chen nguyen tu ban ghi `order_risk_acknowledgements` (kem `ip_hash` SHA-256).
3. **Cloudflare Queues Producer, Consumer & Cron**:
   - Pages Producer binding [`wrangler.toml`](wrangler.toml) (`SCAM_SYNC_QUEUE`), Worker Consumer + Cron [`wrangler.queue.toml`](wrangler.queue.toml) + [`workers/scam-sync-worker.ts`](workers/scam-sync-worker.ts).
   - Day Queue bat dong bo tu `import-csv.ts`, `sync-queue.ts`, `seller/index.ts`, `seller/sepay/index.ts`, `suspend.ts`, `unsuspend.ts`, va hien thi trang thai Queue/Cron kem nut **Day Queue Cham Lai Toan San** trong [`ScamRiskModule.tsx`](src/admin/modules/ScamRiskModule.tsx).

## 3. Ket Qua Kiem Thu & Kiem Chung Thuc Te
- **Kiem thu tu dong**:
  - `npm run test:scam-risk`: **7/7 PASS**
  - `npm run test:scam-risk-queues`: **PASS** (`PublicShopRiskSummary` zero PII, Checkout gate 403/400/200, `order_risk_acknowledgements` + IP SHA-256, Queue consumer + Cron `IDLE` guard, VI/EN symmetry)
  - `npm run check:i18n`: **PASS** (`50/50` files UI cot loi, 0 chuoi tieng Viet ghi cung)
  - `npm run check:rule10`: **PASS** (`TOTAL_VIOLATIONS=0`)
  - Typecheck cac file them/sua: `Modified-file TS errors: 0`
  - `npm run build -- --require-clean`: **PASS** (`dist/_worker.js` `7.84 MB`, Lean Guard Pre 5/5 & Post 4/4 PASS)
  - Giai doan kiem thu truoc khi commit (da chay tren cung ma code cuoi): `test:e2e-wrangler-messages` (**14/14 PASS**), cung 12 bo `test:icons`..`test:ai-dot2`; ghi nhan 2 loi co san tu truoc khi sua trong repo la `test:intershop` (#10 mock-SQL thieu cot `reject_reason` cua Dot 2 AI Mod) va `test:e2e-wrangler-trust` (`verify-and-apply-d1-migrations.mjs` tren DB local chua du bang).
- **Kiem chung Production Live & Rule 7**:
  - Live `POST /api/seller-orders/multi`: `BLOCKED` -> `403 SCAM_RISK_BLOCKED`, `HIGH` chua tick -> `400 RISK_ACKNOWLEDGEMENT_REQUIRED`, `HIGH` da tick -> `200 OK` va D1 `order_risk_acknowledgements` ghi `ora_1796305340696_8ihupy` (`risk_tier = 'HIGH'`, `risk_score = 80`, `ip_hash_len = 64`).
  - Live Cloudflare Queue: `POST /api/seller` day `REASSESS_SELLER` qua `SCAM_SYNC_QUEUE`, Worker `scam-risk-queue-consumer` nhan va xu ly thanh cong sau ~6 giay (`shop_risk_assessments.computed_by = 'CF_QUEUE_SELLER_REGISTER'`).
  - Chromium `1366x768`: Xac minh hien thi VI/EN tren `ProductCheckoutModal` (`/`, `/en/`) va `PublicStoreView` (`/gian-hang/<slug>`, `/en/gian-hang/<slug>`) cho `CAUTION` (`60/99`), `HIGH` (`80/99` + khoa/mo nut theo checkbox), `BLOCKED` (`99/99` + khoa ca Them Gio & Mua), `0px` tran ngang (`1356px <= 1366px`).
  - Rule 7 Cleanup: Da xoa 100% du lieu thu `test_verify_*` (`rem_members=0`, `rem_sellers=0`, `rem_prods=0`, `rem_orders=0`, `rem_parent_orders=0`, `rem_ora=0`, `rem_sra=0`, `rem_sil=0`, `rem_rdl=0`), bao toan nguyen ven 14 gian hang hien co.
