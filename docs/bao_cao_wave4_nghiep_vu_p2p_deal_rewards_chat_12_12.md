# Báo Cáo Đợt 4 (`Wave 4`): Cứng Hóa Nghiệp Vụ P2P, Săn Deal, Quà Tặng, Nhiệm Vụ, Đánh Giá, Nhắn Tin, Đối Soát, Combo/Watch & Telegram `BL-28` → `BL-36` (12/12/2026)

> **Commit mã nguồn & Kiểm thử Wave 4:** `8205ca1` (`fix(business-logic): Wave 4 P1/P2 P2P, Deal Hunter, rewards, reviews, chat, recon & Telegram (BL-28..BL-36, Suite #75)`) + `2b1d126` (`test(e2e): align wrangler trust block flow with BL-33 cold-room skip`)  
> **Thay đổi Schema D1:** `0` migration D1 mới (giữ nguyên `schema_migrations = 88/88` đã đồng bộ từ Wave 1 `8277ded`)  
> **Miền live đã triển khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`4e7d0f6f`, `X-Build-Id: 2b1d126`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`bb24f81a`, `X-Build-Id: 2b1d126`)  
> **Phạm vi dữ liệu & vùng cấm:** `0` chỉnh sửa `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giữ nguyên `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giữ nguyên `GEMINI.md` unstaged ngoài commit.

---

## 1. Nguyên Nhân Gốc Rễ & Nhóm Lỗi Đã Xử Lý (`BL-28` → `BL-36`)

1. **`BL-28` (Chợ P2P `peer_trade_service.ts` — Quét Hết Hạn Theo `trade_code`, Khóa Sửa Tin & Khiếu Nại `SOLD`/`DISPUTED`):**
   - `expireStalePeerState` trước đây thiếu đối chiếu theo `trade_code`; `actOnPeerTrade` chưa giải `preTrade.id` trước và chưa chặn giữ chỗ quá hạn `hold_expires_at` ở `update_meeting` / `confirm_delivery` / `confirm_receipt`. Đã chuẩn hóa điều kiện `(id = ? OR trade_code = ?)` và khóa `hold_expires_at > ?`.
   - `updatePeerListing` khi sửa thông tin trọng yếu hoặc ẩn tin có thể để sót `PENDING` offers cũ, nên đã hủy nguyên tử thành `'EXPIRED'` kèm ghi `'OFFERS_INVALIDATED_BY_LISTING_EDIT'`; `resolveAdminPeerReport` khóa xử lý trùng báo cáo đã đóng (`409`), cấm `RESOLVED_REOPEN_LISTING` lật tin `SOLD`/`COMPLETED` (`409`), giới hạn `RESOLVED_MARK_COMPLETED` cho `RESERVED` + `DISPUTED/RESERVED`, và khôi phục `DISPUTED` → `RESERVED` (gia hạn `hold_expires_at +24h` nếu đã quá hạn) khi `RESOLVED_CLOSED` không còn báo cáo mở.
2. **`BL-29` (Săn Deal Shopee/TikTok `deal_hunter_service.ts` & `seller/deal-hunter/offers.ts` — Allowlist Host, Tự Mua & Tịch Thu Sau Ban):**
   - Trong chế độ `PLATFORM_POOL`, link rút gọn hoặc link trỏ sang domain affiliate trung gian không nằm trong `ALLOWED_PLATFORM_POOL_PRODUCT_HOSTS` (`shopee.vn`, `www.shopee.vn`, `tiktok.com`, `www.tiktok.com`, `shop.tiktok.com`) có nguy cơ cướp hoa hồng Pool sàn; đã cưỡng chế chuẩn hóa URL sản phẩm ở cả `buildOutboundAffiliateLink()` lẫn API `offers.ts` (giữ `sv.shopee.vn` cho deal video/live và giữ fallback an toàn khi timeout).
   - Chặn tự mua (`owner_member_id === buyerMemberId`) hoặc shop mất trạng thái `ACTIVE`/`admin_locked`/`fraud_banned` nhận `seller_commission_core` (gán về `0` và dồn phần còn lại đúng luật); tôn trọng `clickRow.credential_mode` + cashback snapshot; đặc biệt tại `settleDealHunterConversionAtomic()`, Suite `#75` (`T2`) phát hiện binding câu guard hậu kiểm còn dùng biến `sellerCommissionCore` cũ thay vì `effectiveSellerCommissionCore` sau tịch thu — đã sửa đồng nhất để chuyển phần hoa hồng bị tịch thu vào `platform_share_core` mà vẫn trả cashback hợp lệ cho người mua.
3. **`BL-30` (Quà Tặng `d1_service.ts` & `giveaways/claim.ts` — Cooldown Nguyên Tử Trong `db.batch()`):**
   - Kiểm tra `cooldownMinutes` theo người dùng và `globalCooldownSeconds` toàn chiến dịch trước `db.batch()` dễ bị vượt khi nhận request song song. Đã chuyển kiểm tra `julianday(?) - julianday(claimed_at)`, `last_global_claim_at` và cập nhật `last_global_claim_at` vào bên trong `claimGiveawayD1`'s `db.batch()`, tách rõ mã lỗi `COOLDOWN_ACTIVE` và `GLOBAL_COOLDOWN_ACTIVE` trong khối `catch` khớp `/malformed JSON/i`.
4. **`BL-31` (Nhiệm Vụ Thưởng `mission_service.ts` & `missions/submit.ts` — Quota Nguyên Tử, Clawback Tương Đối, Code `REVOKED` & `resubmission_count`):**
   - Refactored `executeApproveReward` (`CODE` & `WALLET_BALANCE`) sang 1 `db.batch()` duy nhất kèm rào `completed_count < quota AND status = 'PENDING'` và cộng số dư tương đối; `executeRejectSubmission` hoàn thu hồi tương đối `MAX(0, COALESCE(balance, 0) - ?)`, đưa mã kho thưởng đã lộ về `'REVOKED'` (cấm tái phát `'AVAILABLE'`), và gỡ tăng trùng `resubmission_count` ở bước từ chối để chỉ `submit.ts` (`WHERE id = ? AND status = 'REJECTED'`) tăng đúng 1 lần khi nộp lại.
5. **`BL-32` (Đánh Giá Sản Phẩm `review_service.ts` & `products/[id]/reviews/index.ts` — Rating `0`, Đơn Hoàn Tiền & Thống Kê SQL Thực):**
   - Gỡ ép kiểu `|| 5` ở API endpoint (dùng `Number(body?.rating)` + kiểm nguyên `1..5` trả `400 INVALID_RATING`); tách `hasVerifiedProductPurchase` loại bỏ đơn `REFUNDED`/`DISPUTED`; nâng thống kê `getProductReviews` lên truy vấn SQL `COUNT`/`AVG`/`SUM` trên toàn bộ đánh giá đã duyệt (không còn bị trần `LIMIT 100`), đồng thời gắn `buildSyncProductRatingStmt` vào `db.batch()` của `approveReview`, `rejectReview` và `deleteReview`.
6. **`BL-33` (Nhắn Tin `messaging_service.ts` — Cấm Tự Chat, Bỏ Phạt Cold Room & Mở Khóa Admin):**
   - Cấm chủ gian hàng tự mở phòng chat với chính `owner_member_id` (`400 SELF_CHAT_NOT_ALLOWED`); chỉ trừ `-3` `CHAT_BLOCKED_BY_SELLER` Trust Score khi phòng có ít nhất `1` tin nhắn `BUYER` không phải `SYSTEM` (`trust_penalty_skipped: true` với phòng lạnh 0 tin); đồng bộ kiểm tra kênh `BUYER_ADMIN`/`SELLER_ADMIN` trong `unblockConversation` để Admin thường mở khóa đối xứng với `blockConversation`. Đồng thời cập nhật `e2e_wrangler_trust_visual.mjs` (gồm kiểm chứng `cold_room_block_skips_penalty_70` trước khi buyer gửi tin nhắn thật để kích hoạt `-3` `70 → 67`).
7. **`BL-34` (Đối Soát Ngày & Giải Ngân Tranh Chấp `marketplace_service.ts` + `escrow_service.ts`):**
   - Loại `DIRECT_SEPAY`/`DIRECT_MOMO` khỏi báo động giả `noheld` trong `runDailyReconciliation()` và chỉnh công thức 3 sổ cái (`DEAL_HUNTER_COMMISSION`, hoàn tiền `REFUND` sau giải ngân trừ vào `calcAvailable`, bút toán affiliate `ledg_rel_res_`/`ledg_rel_sup_`/`ledg_fee_aff_`).
   - Bổ sung tùy chọn nội bộ `allowDisputedAdminOverride` cho `confirmReceivedAndRelease`, `releaseDirectGatewayOrderAtomic` và `releaseEscrowOrderAtomic` để `resolveAdminDispute('RELEASE')` giải ngân nguyên tử đơn `DISPUTED` và đóng `seller_disputes` → `'RESOLVED_SELLER_RELEASE'` trong 1 `db.batch()`, trong khi khách hàng vẫn bị chặn tự xác nhận đơn `DISPUTED`.
8. **`BL-35` (Voucher Slot Thấp Nhất, Khóa `product_type`, Tồn Kho Combo & Quy Tắc Theo Dõi):**
   - Quét lấp `slot_no` nhỏ nhất còn trống (`1..perUserLimit`) trong `claimPlatformVoucherSlot` & `claimSellerVoucherSlot`; `orders/create.ts` khóa `isPhysicalOrder = product.product_type === 'physical'` theo dữ liệu máy chủ (phớt lờ `orderType` từ client); `createDigitalBundleQuote` gộp tổng số lượng theo `product_id` giữa các biến thể cùng kho mã; `updateWatchRule` kiểm giới hạn `max_rules_per_user` khi kích hoạt lại và tính lại `last_condition_met`.
9. **`BL-36` (Telegram Bot Nền Tảng `telegram/webhook.ts` & `telegram/user.ts` — Token Liên Kết Nguyên Tử & `unlink` An Toàn):**
   - Xác nhận mã liên kết `telegram_link_tokens` bằng `UPDATE ... SET used_at = ? WHERE token = ? AND used_at IS NULL AND expires_at >= ?` (`changes === 1`) kèm `db.batch()` gỡ `telegram_chat_id` cũ trước khi gắn mới; ở nhánh `unlink`, bỏ `OR chat_id = ?` khi `oldChatId` rỗng để không xóa nhầm đăng ký của thành viên khác.

---

## 2. Danh Sách Tệp Đã Thay Đổi (`8205ca1` + `2b1d126`, `21` tệp)

- **Backend Services & Edge APIs (`18` tệp trên `8205ca1`):**
  - [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`functions/services/deal_hunter_service.ts`](functions/services/deal_hunter_service.ts), [`functions/services/digital_bundle_service.ts`](functions/services/digital_bundle_service.ts), [`functions/services/digital_watch_service.ts`](functions/services/digital_watch_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/messaging_service.ts`](functions/services/messaging_service.ts), [`functions/services/mission_service.ts`](functions/services/mission_service.ts), [`functions/services/peer_trade_service.ts`](functions/services/peer_trade_service.ts), [`functions/services/review_service.ts`](functions/services/review_service.ts), [`functions/services/voucher_helper.ts`](functions/services/voucher_helper.ts)
  - [`functions/api/giveaways/claim.ts`](functions/api/giveaways/claim.ts), [`functions/api/missions/submit.ts`](functions/api/missions/submit.ts), [`functions/api/orders/create.ts`](functions/api/orders/create.ts), [`functions/api/products/[id]/reviews/index.ts`](functions/api/products/[id]/reviews/index.ts), [`functions/api/seller/deal-hunter/offers.ts`](functions/api/seller/deal-hunter/offers.ts), [`functions/api/telegram/user.ts`](functions/api/telegram/user.ts), [`functions/api/telegram/webhook.ts`](functions/api/telegram/webhook.ts)
- **Kiểm Thử & Cấu Hình (`3` tệp trên `8205ca1` + `2b1d126`):**
  - [`package.json`](package.json) (đăng ký `test:wave4-business-logic` vào chuỗi `test`)
  - [`scripts/tests/test_business_logic_wave4_modules.ts`](scripts/tests/test_business_logic_wave4_modules.ts) (**Suite `#75`**, `9/9` checks PASS trên `schema/d1_prod_schema.sql` + Migration `0088`, sử dụng `serializeBatchDb` cho các ca `Promise.all` trên `node:sqlite`)
  - [`scripts/tests/e2e_wrangler_trust_visual.mjs`](scripts/tests/e2e_wrangler_trust_visual.mjs) (`2b1d126` — bổ sung kiểm tra `cold_room_block_skips_penalty_70` và `buyer_sends_message_before_block` đồng bộ với `BL-33`)

---

## 3. Kiểm Chứng Trước Phát Hành (`10-Gate Clean-Worktree` Trên `2b1d126`)

Nguồn trích xuất tự động: [`docs/release_metrics_2b1d126.json`](docs/release_metrics_2b1d126.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cổng Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_2b1d126.log`](docs/tsc_ratchet_2b1d126.log)): **`1,551`** lỗi (`<= 1,551` trần hiện hành, `delta = -50` vs `1,601`, `diffBaseSha = "b4b1a49"`, `checkedChangedTsFiles = 50`, `perFileDiffZeroPassed = true`, `0` hồi quy từng file, `canRatchetDown = false`).
  - `npm test`: **`75/75` bộ test PASS** (`412` `✅` + `22` `✓` = `434` pass markers, `0` failed), gồm **Suite `#75`** (`9/9` checks PASS cho `BL-28`..`BL-36`) và `test:e2e-wrangler-trust` (`SUMMARY: ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tệp), `check:locale-parity = 0` (`5,900` khóa lá trên `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Bbh2J1To.js = 163,913 B (160.07 KiB)`, `AdminApp-DJC8dxwu.js = 263,309 B (257.14 KiB < 600 KiB, dư 351,091 B / 342.86 KiB)`, `_worker.js = 8,560,307 B (8.16 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,352,327 B / 74.72 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=11, failed=0` ở cổng sạch worktree, `checked=224, failed=0` lúc deploy, và [`docs/log_hygiene_2b1d126.log`](docs/log_hygiene_2b1d126.log) ghi nhận `checked=230, failed=0`, `hygieneChecked=21`).

---

## 4. Kết Quả Triển Khai, Probes Live & Kiểm Tra Trình Duyệt (`2b1d126`)

1. **Deploy Build-Once Clean Worktree ([`docs/deploy_all_2b1d126.log`](docs/deploy_all_2b1d126.log)):**
   - Vì `GEMINI.md` giữ unstaged riêng ở worktree chính, quá trình triển khai chạy `deploy-all.mjs --use-verified-dist dist` trong detached clean worktree của `2b1d126` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595`, `digest=95c10d55722c0ce54cdbf80f21e536f011ec00cea18833bf66c7f19927336d83`, `D1_MIGRATE_VERIFY_EXIT=0` với `88/88` migration, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `4e7d0f6f` (`0` file tĩnh tải thêm, cập nhật Worker), Admin `bb24f81a` (`0` file tĩnh tải thêm, cập nhật Worker), `DEPLOY_ALL_EXIT=0`.
2. **Hậu kiểm Live HTTP, Bảo mật & D1 Remote ([`docs/verify_pages_release_2b1d126.log`](docs/verify_pages_release_2b1d126.log), [`docs/verify_policy_links_2b1d126.log`](docs/verify_policy_links_2b1d126.log), [`docs/live_security_probes_2b1d126.log`](docs/live_security_probes_2b1d126.log), [`docs/wave4_live_probes_2b1d126.log`](docs/wave4_live_probes_2b1d126.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=2b1d126` cả 2 miền (`shop_d1_ms: 0–9 ms [9,0,0,0,0]`, `admin_d1_ms: 0–11 ms [11,0,0,0,0]`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs 2b1d126`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 4 live probes & D1 check (`WAVE4_LIVE_PROBES_EXIT=0`): `GET /api/health` Shop & Admin = `200`, `GET /api/deal-hunter/config` = `200`, `GET /api/products/probe/reviews` = `200`, `POST /api/giveaways/claim` (unauth với `campaignId: "probe_unauth"`) = `401`, `POST /api/missions/submit` (unauth) = `401`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`.
3. **Kiểm chứng Trình Duyệt Live (phương án dự phòng Headless Chrome CDP theo `GEMINI.md` Mục 1, [`docs/browser_qa_wave4_2b1d126.log`](docs/browser_qa_wave4_2b1d126.log)):**
   - *Ghi chú công cụ:* Phiên hiện tại chưa kết nối MCP server `chrome-devtools` nên sử dụng Headless Chrome CDP (`chrome.exe`) trên `https://universal-mall-shop.pages.dev/` và `/en/` ở Desktop `1366×768` (+ tải lại `F5`) & Mobile `390×844`: `4/4 PASS` (`WAVE4_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `textLen=3695..4086`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code & Suite `#75` Wave 4:** `8205ca1` (`fix(business-logic): Wave 4 P1/P2 P2P, Deal Hunter, rewards, reviews, chat, recon & Telegram (BL-28..BL-36, Suite #75)`)
- **Commit đồng bộ E2E `BL-33`:** `2b1d126` (`test(e2e): align wrangler trust block flow with BL-33 cold-room skip`)

---

## 6. Lệnh Khôi Phục (`Rollback`)

```powershell
# Lưu ý: Wave 4 không thêm migration D1 mới (88/88 giữ nguyên). Hoàn tác cả 2 commit Wave 4 bằng:
git revert 2b1d126 8205ca1
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
