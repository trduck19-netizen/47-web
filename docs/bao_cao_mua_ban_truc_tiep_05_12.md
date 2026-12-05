# Báo Cáo Triển Khai Giai Đoạn 2 — Tính Năng Mua Bán Trực Tiếp 0 ₫ Phí Sàn (Pilot-Gated)

- **Ngày hoàn tất**: `2026-12-05`
- **Commit code đã triển khai lên Production**: `73afb96` (`feat(peer-market): add 0 VND direct peer-to-peer marketplace (pilot-gated, migration 0075, chat card, bilingual UI, T01-T12)`)
- **Trạng thái cờ thí điểm trên Production**: **TẮT mặc định (`enabled: false`, `allow_create: false`, `platform_fee_vnd: 0`)** — ẩn nút điều hướng công khai trên Web Khách cho tới khi chủ sở hữu bật trực tiếp trong Cổng Quản trị (`#peer-market`).
- **Môi trường Production đã xác minh**:
  - Web Khách: https://universal-mall-shop.pages.dev (`X-Build-Id: 73afb96`, deployment `https://9fde48f6.universal-mall-shop.pages.dev`)
  - Web Quản trị: https://admin-universal-mall.pages.dev (`X-Build-Id: 73afb96`, deployment `https://17f9cbf1.admin-universal-mall.pages.dev`)
  - D1 Database `47webdanganh`: `schema_migrations total = 75`, `has_0075 = true`, `peer_market_tables = 6/6`, `peer_hold_idx = true`.
- **Phạm vi bảo toàn**: `apps/scamer/**` = `0` chỉnh sửa; `key_system_master` (`wcg_adm_34b3••••••••••••••••••••e6eb`) = nguyên vẹn 100%; `0` ghi vào `orders`, `seller_orders`, `wallet_transactions`, `seller_ledger` hay số dư `members.balance`.

---

## 1. Kiến Trúc & Danh Mục Triển Khai (Đợt A → Đợt B → Đợt C)

### Đợt A — Cơ sở dữ liệu D1 (Migration `0075`), Dịch vụ Nghiệp vụ & API
1. **Migration `0075_peer_direct_market_v1.sql`** ([`functions/migrations/0075_peer_direct_market_v1.sql`](../functions/migrations/0075_peer_direct_market_v1.sql), nối vào `functions/services/d1_service.ts` và `scripts/verify-and-apply-d1-migrations.mjs`):
   - Tạo 6 bảng tách biệt hoàn toàn khỏi luồng shop/ví/kho mã: `peer_listings`, `peer_offers`, `peer_trades`, `peer_trade_events`, `peer_trade_reports`, `peer_media_assets`.
   - Ràng buộc cứng ở tầng SQL: `CHECK (platform_fee_vnd = 0)`, `CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000)`, `CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000))`, `UNIQUE(accepted_offer_id)` và **Partial Unique Index** `idx_peer_trades_single_active_hold ON peer_trades(listing_id) WHERE status IN ('RESERVED', 'DISPUTED')`.
2. **Dịch vụ nghiệp vụ `peer_trade_service.ts`** ([`functions/services/peer_trade_service.ts`](../functions/services/peer_trade_service.ts)):
   - Cờ thí điểm máy chủ `wcg_peer_market_config_v1` đọc trực tiếp từ D1 với `bypassCache = true` (dừng tạo mới tức thì trên toàn bộ Edge isolate khi Admin tắt `allow_create` hoặc `enabled`).
   - Giữ món nguyên tử 1-1 bằng `db.batch()` 4 câu lệnh (chống race khi 2 đề nghị được chấp nhận song song → 1 thắng `200 RESERVED`, 1 thua `409 LISTING_ALREADY_RESERVED`) và chấp nhận lặp idempotent (`200`, cùng `trade.id` & `trade_code`).
   - Tự động hết hạn lazy theo đồng hồ máy chủ cho đề nghị chờ (`EXPIRED`) và giao dịch giữ món chưa có xác nhận nào (`EXPIRED` → tự mở lại tin hoặc ẩn nếu `allow_reopen_after_release = 0`).
   - Xác nhận giao nhận độc lập 2 chiều (`confirm_delivery` + `confirm_receipt` → `COMPLETED` + tin `SOLD`), khóa hủy trực tiếp sau khi đã có 1 phía xác nhận (`409 CANCEL_BLOCKED_AFTER_CONFIRMATION`), báo sự cố chuyển `RESERVED → DISPUTED` mà vẫn giữ khóa `RESERVED` cho món đồ.
   - Bóc tách 3 dòng tiền chuẩn (`item_price_vnd`, `shipping_fee_vnd` hoặc chưa xác định + `shipping_payer`, `platform_fee_vnd: 0`), gắn rõ `payment_verified: false`, `payment_source: 'SELF_ARRANGED'`, `confirmation_source: 'PARTIES_SELF_REPORTED'`.
3. **API Routes & Phân quyền Rule 8**:
   - Client APIs: [`functions/api/peer-market/_router.ts`](../functions/api/peer-market/_router.ts) & [`functions/api/peer-market/[[path]].ts`](../functions/api/peer-market/[[path]].ts) (`GET /config`, `POST /media/upload`, `GET /media/:id`, `GET/POST /listings`, `GET/PATCH /listings/:id`, `POST /listings/:id/offers`, `GET /offers/:id`, `POST /offers/:id/:action`, `GET /trades`, `GET /trades/:id`, `POST /trades/:id/:action`).
   - Admin APIs: [`functions/api/admin/peer-market/[[path]].ts`](../functions/api/admin/peer-market/[[path]].ts) (`GET/POST /config`, `GET /overview`, `GET /reports`, `POST /reports/:id/resolve`) phân biệt rõ `401 ADMIN_UNAUTHORIZED` (chưa đăng nhập/sai token), `403 FORBIDDEN_ADMIN_ROLE` (thành viên thường) và `403 FORBIDDEN_ADMIN_SCOPE` (khóa API thiếu quyền).
   - Đăng ký quyền Rule 8 (`PEER_MARKET_MANAGE`, `PEER_MARKET_DISPUTES_MANAGE`) trong `functions/services/mission_service.ts` và `src/admin/modules/ApiKeysModule.tsx` (kèm tài liệu cURL Mẫu 14b).
   - Nối route API & dynamic HTML shell (`/peer-market`, `/en/peer-market`) trong `functions/_worker.ts`.

### Đợt B — Tích hợp Thẻ Đề Nghị Trong Chat (`PEER_OFFER_CARD`) & Giao diện Song Ngữ VI/EN
1. **Chat Integration**:
   - Bổ sung `PEER_OFFER_CARD` vào `functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`, `src/hooks/useAdaptiveMessaging.ts`, `src/components/chat/ChatThreadPane.tsx`, và component [`src/components/peer-market/PeerOfferChatCard.tsx`](../src/components/peer-market/PeerOfferChatCard.tsx).
   - Khi tải danh sách tin nhắn (`listConversationMessages`), máy chủ luôn hydrate trực tiếp trạng thái mới nhất từ D1 (`status`, `trade_id`, `trade_code`, `trade_status`) đảm bảo đúng trên nhiều thiết bị và sau reload.
2. **Giao diện Web Khách & Cổng Quản Trị (100% Song ngữ VI/EN + Rule 9 + Lazy Load)**:
   - Từ điển đối xứng 100% `peerMarket.*` trong `src/locales/vi.json` & `src/locales/en.json` (`119` khóa top-level / `192` khóa lá flatten mỗi ngôn ngữ; số `210` ở bản ghi nháp trước là tổng số dòng diff của tệp JSON).
   - Web Khách: [`src/components/peer-market/PeerMarketView.tsx`](../src/components/peer-market/PeerMarketView.tsx) lazy-load qua `UniversalMallView.tsx` (`54.12 kB` / gzip `9.90 kB`), nối đường dẫn `/peer-market` & `/en/peer-market` trong `App.tsx`, ẩn nút điều hướng khi cờ pilot TẮT (trừ tài khoản đã có tin/giao dịch), sử dụng native `<dialog>` (`showModal()`) kèm `:user-invalid` sau tương tác (`src/index.css`).
   - Cổng Quản trị: [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx) lazy-load qua `AdminApp.tsx`, `AdminSidebar.tsx`, `AdminTopbar.tsx`, bảng sự cố áp dụng Rule 9 `table-fixed w-full` (`26%/26%/18%/14%/16% = 100%`), modal xử lý dùng native `<dialog>`.
   - Đưa cả 3 file giao diện mới vào danh mục quét bắt buộc của `scripts/check-hardcoded-i18n.cjs` (`53` file cốt lõi).

---

## 2. Kết Quả Kiểm Chứng Tự Động & Hồi Quy Trên Clean Worktree (`73afb96`)

Trích xuất trực tiếp từ [`docs/release_verification_summary.json`](release_verification_summary.json) (chạy trên detached git worktree sạch của `73afb96`, `dirtyFiles = 0`):

| Hạng mục kiểm chứng | Kết quả thực tế | Bằng chứng log gốc |
| --- | --- | --- |
| 1. `tsc` Pass 1 (`tsconfig.homepage.json`) | **PASS** (`exitCode = 0`) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| 2. `tsc` Pass 2 (toàn bộ `tsconfig.json`) | `totalErrors = 1609` vs baseline `1612` (**`delta = -3`**, `0` lỗi mới ở module Peer Market) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| 3. Bảo mật Rule 10 (`check:rule10`) | **PASS** (`exitCode = 0`, `TOTAL_VIOLATIONS = 0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| 4. Rào chắn song ngữ (`check:i18n`) | **PASS** (`exitCode = 0`, `53/53` file cốt lõi sạch `0` chuỗi cứng) | [`docs/i18n_check.log`](i18n_check.log) |
| 5. Ngân sách kích thước (`check:lean`) | **PASS** (`exitCode = 0`, `0` cảnh báo, `dist/_worker.js = 6.48 MB <= 10 MB`) | [`docs/lean_check.log`](lean_check.log) |
| 6. Toàn bộ bộ test hồi quy + `T01–T12` (`npm test`) | **PASS** (`exitCode = 0`, **`34/34` suite PASS**, gồm `test:peer-market` `12/12` + `test:pr2-d1-ci` `23/23` + `test:messaging` `21/21` + Wrangler E2E) | [`docs/test_suite_full.log`](test_suite_full.log) |
| 7. Kiểm thử trình duyệt Chromium (`test:cart-risk-browser`) | **PASS** (`exitCode = 0`) | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |

---

## 3. Kết Quả Triển Khai & Đối Soát Live Trên Production (`73afb96`)

Trích xuất trực tiếp từ [`docs/deploy_all_73afb96.log`](deploy_all_73afb96.log), [`docs/verify_pages_release_73afb96.log`](verify_pages_release_73afb96.log) và [`docs/live_peer_market_verify_73afb96.log`](live_peer_market_verify_73afb96.log):

- **Triển khai sạch (`npm run deploy:all`)**: `DIRTY_BEFORE_DEPLOY = 0`, `DIRTY_WARNINGS = 0`, `DEPLOY_ALL_EXIT = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`has_0075 = true`, `peer_market_tables = 6/6`, `peer_hold_idx = true`, `schema_migrations total = 75`).
- **Đối soát 2 miền (`verify:pages-release 73afb96`)**: `PRODUCTION_VERIFY_EXIT = 0`; cả `universal-mall-shop.pages.dev` (`d1_ms: 6–8 ms`) và `admin-universal-mall.pages.dev` (`d1_ms: 7–9 ms`) đều trả `X-Build-Id: 73afb96`, `lang="vi"` & `lang="en"` chuẩn, `queue_worker_health = 200`.
- **Xác nhận API & Cờ thí điểm TẮT trên Live**:
  - `GET /api/peer-market/config` → `HTTP 200`, `enabled: false`, `allow_create: false`, `platform_fee_vnd: 0`, `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`.
  - `GET /api/peer-market/listings` → `HTTP 200`, `count: 0`.
  - `POST /api/peer-market/listings` (chưa đăng nhập) → `HTTP 401`.
  - `GET /api/admin/peer-market/config` (chưa đăng nhập) → `HTTP 401`.
  - `GET /peer-market` (`lang="vi"`) & `/en/peer-market` (`lang="en"`) → `HTTP 200`, `X-Build-Id: 73afb96`.
- **Kiểm chứng trực quan Chromium Live (4 ảnh WebP, `0` lỗi console/page, `0px` tràn ngang)**:
  - [`peer_client_vi_1280x720.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_client_vi_1280x720.webp) (`60.7 KB`, `overflowPx = 0`, `lang = vi`, hiển thị trạng thái thí điểm đóng).
  - [`peer_client_en_1280x720.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_client_en_1280x720.webp) (`57.3 KB`, `overflowPx = 0`, `lang = en`, 0 chữ tiếng Việt sót).
  - [`peer_admin_vi_1366x768.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_admin_vi_1366x768.webp) (`72.7 KB`, sidebar mở rộng, `pageOverflowPx = 0`, `tableOverflowPx = 0`, `table-fixed w-full`, tất cả checkbox cờ thí điểm đang TẮT).
  - [`peer_admin_en_1280x720.webp`](visual_evidence/mua_ban_truc_tiep_73afb96_05_12/peer_admin_en_1280x720.webp) (`66.3 KB`, sidebar mở rộng, `pageOverflowPx = 0`, `tableOverflowPx = 0`).
- **Dọn sạch Rule 7 & Toàn vẹn `key_system_master`**:
  - Bản ghi admin tạm `__TEST_VERIFY__peer_admin_*` đã bị xóa sạch trong khối `finally` (`residualMembers = 0`, `residualPeerListings = 0`, `pilotStillOff = true`).
  - `key_system_master` (`wcg_adm_34b3••••••••••••••••••••e6eb`, `ADMIN_FULL`, `is_active = 1`): **`unchanged = true`**.

---

## 4. Hướng Dẫn Bật Thí Điểm & Khôi Phục An Toàn

- **Khi chủ sở hữu muốn mở thí điểm**:
  1. Vào Cổng Quản trị `https://admin-universal-mall.pages.dev/#/peer-market`.
  2. Chọn 1 hoặc nhiều gian hàng trong mục **Danh sách gian hàng thí điểm được phép đăng tin**.
  3. Bật `enabled` và `allow_create` rồi bấm **Lưu cấu hình thí điểm** (hiệu lực tức thì trên toàn bộ Edge worker nhờ `bypassCache = true`).
  4. Khi cần tạm dừng tạo mới mà vẫn cho phép hoàn tất các giao dịch đã mở: chỉ cần bỏ tích `allow_create` và lưu.
- **Lệnh khôi phục nhanh nếu cần (Zero Destructive Commands)**:
  - Tắt tức thì ở tầng vận hành: bỏ tích `enabled` + `allow_create` trong `#peer-market` (0 downtime, không ảnh hưởng dữ liệu).
  - Hoặc hoàn tác mã nguồn bằng Git: `git revert 73afb96 && npm run deploy:all`.
