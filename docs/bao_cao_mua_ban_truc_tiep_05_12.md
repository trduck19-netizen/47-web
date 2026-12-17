# Bao Cao Trien Khai Giai Doan 2 — Tinh Nang Mua Ban Truc Tiep 0 ₫ Phi San (Pilot-Gated)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat**: `2026-12-05`
- **Commit code da trien khai len Production**: `73afb96` (`feat(peer-market): add 0 VND direct peer-to-peer marketplace (pilot-gated, migration 0075, chat card, bilingual UI, T01-T12)`)
- **Trang thai co thi diem tren Production**: **TAT mac dinh (`enabled: false`, `allow_create: false`, `platform_fee_vnd: 0`)** — an nut dieu huong cong khai tren Web Khach cho toi khi chu so huu bat truc tiep trong Cong Quan tri (`#peer-market`).
- **Moi truong Production da xac minh**:
  - Web Khach: https://universal-mall-shop.pages.dev (`X-Build-Id: 73afb96`, deployment `https://9fde48f6.universal-mall-shop.pages.dev`)
  - Web Quan tri: https://admin-universal-mall.pages.dev (`X-Build-Id: 73afb96`, deployment `https://17f9cbf1.admin-universal-mall.pages.dev`)
  - D1 Database `47webdanganh`: `schema_migrations total = 75`, `has_0075 = true`, `peer_market_tables = 6/6`, `peer_hold_idx = true`.
- **Pham vi bao toan**: `apps/scamer/**` = `0` chinh sua; `key_system_master` (`wcg_adm_34b3••••••••••••••••••••e6eb`) = nguyen ven 100%; `0` ghi vao `orders`, `seller_orders`, `wallet_transactions`, `seller_ledger` hay so du `members.balance`.

---

## 1. Kien Truc & Danh Muc Trien Khai (Dot A → Dot B → Dot C)

### Dot A — Co so du lieu D1 (Migration `0075`), Dich vu Nghiep vu & API
1. **Migration `0075_peer_direct_market_v1.sql`** ([`functions/migrations/0075_peer_direct_market_v1.sql`](../functions/migrations/0075_peer_direct_market_v1.sql), noi vao `functions/services/d1_service.ts` va `scripts/verify-and-apply-d1-migrations.mjs`):
   - Tao 6 bang tach biet hoan toan khoi luong shop/vi/kho ma: `peer_listings`, `peer_offers`, `peer_trades`, `peer_trade_events`, `peer_trade_reports`, `peer_media_assets`.
   - Rang buoc cung o tang SQL: `CHECK (platform_fee_vnd = 0)`, `CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000)`, `CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000))`, `UNIQUE(accepted_offer_id)` va **Partial Unique Index** `idx_peer_trades_single_active_hold ON peer_trades(listing_id) WHERE status IN ('RESERVED', 'DISPUTED')`.
2. **Dich vu nghiep vu `peer_trade_service.ts`** ([`functions/services/peer_trade_service.ts`](../functions/services/peer_trade_service.ts)):
   - Co thi diem may chu `wcg_peer_market_config_v1` doc truc tiep tu D1 voi `bypassCache = true` (dung tao moi tuc thi tren toan bo Edge isolate khi Admin tat `allow_create` hoac `enabled`).
   - Giu mon nguyen tu 1-1 bang `db.batch()` 4 cau lenh (chong race khi 2 de nghi duoc chap nhan song song → 1 thang `200 RESERVED`, 1 thua `409 LISTING_ALREADY_RESERVED`) va chap nhan lap idempotent (`200`, cung `trade.id` & `trade_code`).
   - Tu dong het han lazy theo dong ho may chu cho de nghi cho (`EXPIRED`) va giao dich giu mon chua co xac nhan nao (`EXPIRED` → tu mo lai tin hoac an neu `allow_reopen_after_release = 0`).
   - Xac nhan giao nhan doc lap 2 chieu (`confirm_delivery` + `confirm_receipt` → `COMPLETED` + tin `SOLD`), khoa huy truc tiep sau khi da co 1 phia xac nhan (`409 CANCEL_BLOCKED_AFTER_CONFIRMATION`), bao su co chuyen `RESERVED → DISPUTED` ma van giu khoa `RESERVED` cho mon do.
   - Boc tach 3 dong tien chuan (`item_price_vnd`, `shipping_fee_vnd` hoac chua xac dinh + `shipping_payer`, `platform_fee_vnd: 0`), gan ro `payment_verified: false`, `payment_source: 'SELF_ARRANGED'`, `confirmation_source: 'PARTIES_SELF_REPORTED'`.
3. **API Routes & Phan quyen Rule 8**:
   - Client APIs: [`functions/api/peer-market/_router.ts`](../functions/api/peer-market/_router.ts) & [`functions/api/peer-market/[[path]].ts`](../functions/api/peer-market/[[path]].ts) (`GET /config`, `POST /media/upload`, `GET /media/:id`, `GET/POST /listings`, `GET/PATCH /listings/:id`, `POST /listings/:id/offers`, `GET /offers/:id`, `POST /offers/:id/:action`, `GET /trades`, `GET /trades/:id`, `POST /trades/:id/:action`).
   - Admin APIs: [`functions/api/admin/peer-market/[[path]].ts`](../functions/api/admin/peer-market/[[path]].ts) (`GET/POST /config`, `GET /overview`, `GET /reports`, `POST /reports/:id/resolve`) phan biet ro `401 ADMIN_UNAUTHORIZED` (chua dang nhap/sai token), `403 FORBIDDEN_ADMIN_ROLE` (thanh vien thuong) va `403 FORBIDDEN_ADMIN_SCOPE` (khoa API thieu quyen).
   - Dang ky quyen Rule 8 (`PEER_MARKET_MANAGE`, `PEER_MARKET_DISPUTES_MANAGE`) trong `functions/services/mission_service.ts` va `src/admin/modules/ApiKeysModule.tsx` (kem tai lieu cURL Mau 14b).
   - Noi route API & dynamic HTML shell (`/peer-market`, `/en/peer-market`) trong `functions/_worker.ts`.

### Dot B — Tich hop The De Nghi Trong Chat (`PEER_OFFER_CARD`) & Giao dien Song Ngu VI/EN
1. **Chat Integration**:
   - Bo sung `PEER_OFFER_CARD` vao `functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`, `src/hooks/useAdaptiveMessaging.ts`, `src/components/chat/ChatThreadPane.tsx`, va component [`src/components/peer-market/PeerOfferChatCard.tsx`](../src/components/peer-market/PeerOfferChatCard.tsx).
   - Khi tai danh sach tin nhan (`listConversationMessages`), may chu luon hydrate truc tiep trang thai moi nhat tu D1 (`status`, `trade_id`, `trade_code`, `trade_status`) dam bao dung tren nhieu thiet bi va sau reload.
2. **Giao dien Web Khach & Cong Quan Tri (100% Song ngu VI/EN + Rule 9 + Lazy Load)**:
   - Tu dien doi xung 100% `peerMarket.*` trong `src/locales/vi.json` & `src/locales/en.json` (`119` khoa top-level / `192` khoa la flatten moi ngon ngu; so `210` o ban ghi nhap truoc la tong so dong diff cua tep JSON).
   - Web Khach: [`src/components/peer-market/PeerMarketView.tsx`](../src/components/peer-market/PeerMarketView.tsx) lazy-load qua `UniversalMallView.tsx` (`54.12 kB` / gzip `9.90 kB`), noi duong dan `/peer-market` & `/en/peer-market` trong `App.tsx`, an nut dieu huong khi co pilot TAT (tru tai khoan da co tin/giao dich), su dung native `<dialog>` (`showModal()`) kem `:user-invalid` sau tuong tac (`src/index.css`).
   - Cong Quan tri: [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx) lazy-load qua `AdminApp.tsx`, `AdminSidebar.tsx`, `AdminTopbar.tsx`, bang su co ap dung Rule 9 `table-fixed w-full` (`26%/26%/18%/14%/16% = 100%`), modal xu ly dung native `<dialog>`.
   - Dua ca 3 file giao dien moi vao danh muc quet bat buoc cua `scripts/check-hardcoded-i18n.cjs` (`53` file cot loi).

---

## 2. Ket Qua Kiem Chung Tu Dong & Hoi Quy Tren Clean Worktree (`73afb96`)

Trich xuat truc tiep tu [`docs/release_verification_summary.json`](release_verification_summary.json) (chay tren detached git worktree sach cua `73afb96`, `dirtyFiles = 0`):

| Hang muc kiem chung | Ket qua thuc te | Bang chung log goc |
| --- | --- | --- |
| 1. `tsc` Pass 1 (`tsconfig.homepage.json`) | **PASS** (`exitCode = 0`) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| 2. `tsc` Pass 2 (toan bo `tsconfig.json`) | `totalErrors = 1609` vs baseline `1612` (**`delta = -3`**, `0` loi moi o module Peer Market) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| 3. Bao mat Rule 10 (`check:rule10`) | **PASS** (`exitCode = 0`, `TOTAL_VIOLATIONS = 0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| 4. Rao chan song ngu (`check:i18n`) | **PASS** (`exitCode = 0`, `53/53` file cot loi sach `0` chuoi cung) | [`docs/i18n_check.log`](i18n_check.log) |
| 5. Ngan sach kich thuoc (`check:lean`) | **PASS** (`exitCode = 0`, `0` canh bao, `dist/_worker.js = 6.48 MB <= 10 MB`) | [`docs/lean_check.log`](lean_check.log) |
| 6. Toan bo bo test hoi quy + `T01–T12` (`npm test`) | **PASS** (`exitCode = 0`, **`34/34` suite PASS**, gom `test:peer-market` `12/12` + `test:pr2-d1-ci` `23/23` + `test:messaging` `21/21` + Wrangler E2E) | [`docs/test_suite_full.log`](test_suite_full.log) |
| 7. Kiem thu trinh duyet Chromium (`test:cart-risk-browser`) | **PASS** (`exitCode = 0`) | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |

---

## 3. Ket Qua Trien Khai & Doi Soat Live Tren Production (`73afb96`)

Trich xuat truc tiep tu [`docs/deploy_all_73afb96.log`](deploy_all_73afb96.log), [`docs/verify_pages_release_73afb96.log`](verify_pages_release_73afb96.log) va [`docs/live_peer_market_verify_73afb96.log`](live_peer_market_verify_73afb96.log):

- **Trien khai sach (`npm run deploy:all`)**: `DIRTY_BEFORE_DEPLOY = 0`, `DIRTY_WARNINGS = 0`, `DEPLOY_ALL_EXIT = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`has_0075 = true`, `peer_market_tables = 6/6`, `peer_hold_idx = true`, `schema_migrations total = 75`).
- **Doi soat 2 mien (`verify:pages-release 73afb96`)**: `PRODUCTION_VERIFY_EXIT = 0`; ca `universal-mall-shop.pages.dev` (`d1_ms: 6–8 ms`) va `admin-universal-mall.pages.dev` (`d1_ms: 7–9 ms`) deu tra `X-Build-Id: 73afb96`, `lang="vi"` & `lang="en"` chuan, `queue_worker_health = 200`.
- **Xac nhan API & Co thi diem TAT tren Live**:
  - `GET /api/peer-market/config` → `HTTP 200`, `enabled: false`, `allow_create: false`, `platform_fee_vnd: 0`, `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`.
  - `GET /api/peer-market/listings` → `HTTP 200`, `count: 0`.
  - `POST /api/peer-market/listings` (chua dang nhap) → `HTTP 401`.
  - `GET /api/admin/peer-market/config` (chua dang nhap) → `HTTP 401`.
  - `GET /peer-market` (`lang="vi"`) & `/en/peer-market` (`lang="en"`) → `HTTP 200`, `X-Build-Id: 73afb96`.
- **Kiem chung truc quan Chromium Live (4 anh WebP, `0` loi console/page, `0px` tran ngang)**:
  - [`peer_client_vi_1280x720.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_client_vi_1280x720.webp) (`60.7 KB`, `overflowPx = 0`, `lang = vi`, hien thi trang thai thi diem dong).
  - [`peer_client_en_1280x720.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_client_en_1280x720.webp) (`57.3 KB`, `overflowPx = 0`, `lang = en`, 0 chu tieng Viet sot).
  - [`peer_admin_vi_1366x768.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_admin_vi_1366x768.webp) (`72.7 KB`, sidebar mo rong, `pageOverflowPx = 0`, `tableOverflowPx = 0`, `table-fixed w-full`, tat ca checkbox co thi diem dang TAT).
  - [`peer_admin_en_1280x720.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_admin_en_1280x720.webp) (`66.3 KB`, sidebar mo rong, `pageOverflowPx = 0`, `tableOverflowPx = 0`).
- **Don sach Rule 7 & Toan ven `key_system_master`**:
  - Ban ghi admin tam `__TEST_VERIFY__peer_admin_*` da bi xoa sach trong khoi `finally` (`residualMembers = 0`, `residualPeerListings = 0`, `pilotStillOff = true`).
  - `key_system_master` (`wcg_adm_34b3••••••••••••••••••••e6eb`, `ADMIN_FULL`, `is_active = 1`): **`unchanged = true`**.

---

## 4. Huong Dan Bat Thi Diem & Khoi Phuc An Toan

- **Khi chu so huu muon mo thi diem**:
  1. Vao Cong Quan tri `https://admin-universal-mall.pages.dev/#/peer-market`.
  2. Chon 1 hoac nhieu gian hang trong muc **Danh sach gian hang thi diem duoc phep dang tin**.
  3. Bat `enabled` va `allow_create` roi bam **Luu cau hinh thi diem** (hieu luc tuc thi tren toan bo Edge worker nho `bypassCache = true`).
  4. Khi can tam dung tao moi ma van cho phep hoan tat cac giao dich da mo: chi can bo tich `allow_create` va luu.
- **Lenh khoi phuc nhanh neu can (Zero Destructive Commands)**:
  - Tat tuc thi o tang van hanh: bo tich `enabled` + `allow_create` trong `#peer-market` (0 downtime, khong anh huong du lieu).
  - Hoac hoan tac ma nguon bang Git: `git revert 73afb96 && npm run deploy:all`.
