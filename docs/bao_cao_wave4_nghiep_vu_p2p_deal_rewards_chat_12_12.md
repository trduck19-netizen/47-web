# Bao Cao Dot 4 (`Wave 4`): Cung Hoa Nghiep Vu P2P, San Deal, Qua Tang, Nhiem Vu, Danh Gia, Nhan Tin, Doi Soat, Combo/Watch & Telegram `BL-28` → `BL-36` (12/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma nguon & Kiem thu Wave 4:** `8205ca1` (`fix(business-logic): Wave 4 P1/P2 P2P, Deal Hunter, rewards, reviews, chat, recon & Telegram (BL-28..BL-36, Suite #75)`) + `2b1d126` (`test(e2e): align wrangler trust block flow with BL-33 cold-room skip`)  
> **Thay doi Schema D1:** `0` migration D1 moi (giu nguyen `schema_migrations = 88/88` da dong bo tu Wave 1 `8277ded`)  
> **Mien live da trien khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`4e7d0f6f`, `X-Build-Id: 2b1d126`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`bb24f81a`, `X-Build-Id: 2b1d126`)  
> **Pham vi du lieu & vung cam:** `0` chinh sua `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giu nguyen `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giu nguyen `GEMINI.md` unstaged ngoai commit.

---

## 1. Nguyen Nhan Goc Re & Nhom Loi Da Xu Ly (`BL-28` → `BL-36`)

1. **`BL-28` (Cho P2P `peer_trade_service.ts` — Quet Het Han Theo `trade_code`, Khoa Sua Tin & Khieu Nai `SOLD`/`DISPUTED`):**
   - `expireStalePeerState` truoc day thieu doi chieu theo `trade_code`; `actOnPeerTrade` chua giai `preTrade.id` truoc va chua chan giu cho qua han `hold_expires_at` o `update_meeting` / `confirm_delivery` / `confirm_receipt`. Da chuan hoa dieu kien `(id = ? OR trade_code = ?)` va khoa `hold_expires_at > ?`.
   - `updatePeerListing` khi sua thong tin trong yeu hoac an tin co the de sot `PENDING` offers cu, nen da huy nguyen tu thanh `'EXPIRED'` kem ghi `'OFFERS_INVALIDATED_BY_LISTING_EDIT'`; `resolveAdminPeerReport` khoa xu ly trung bao cao da dong (`409`), cam `RESOLVED_REOPEN_LISTING` lat tin `SOLD`/`COMPLETED` (`409`), gioi han `RESOLVED_MARK_COMPLETED` cho `RESERVED` + `DISPUTED/RESERVED`, va khoi phuc `DISPUTED` → `RESERVED` (gia han `hold_expires_at +24h` neu da qua han) khi `RESOLVED_CLOSED` khong con bao cao mo.
2. **`BL-29` (San Deal Shopee/TikTok `deal_hunter_service.ts` & `seller/deal-hunter/offers.ts` — Allowlist Host, Tu Mua & Tich Thu Sau Ban):**
   - Trong che do `PLATFORM_POOL`, link rut gon hoac link tro sang domain affiliate trung gian khong nam trong `ALLOWED_PLATFORM_POOL_PRODUCT_HOSTS` (`shopee.vn`, `www.shopee.vn`, `tiktok.com`, `www.tiktok.com`, `shop.tiktok.com`) co nguy co cuop hoa hong Pool san; da cuong che chuan hoa URL san pham o ca `buildOutboundAffiliateLink()` lan API `offers.ts` (giu `sv.shopee.vn` cho deal video/live va giu fallback an toan khi timeout).
   - Chan tu mua (`owner_member_id === buyerMemberId`) hoac shop mat trang thai `ACTIVE`/`admin_locked`/`fraud_banned` nhan `seller_commission_core` (gan ve `0` va don phan con lai dung luat); ton trong `clickRow.credential_mode` + cashback snapshot; dac biet tai `settleDealHunterConversionAtomic()`, Suite `#75` (`T2`) phat hien binding cau guard hau kiem con dung bien `sellerCommissionCore` cu thay vi `effectiveSellerCommissionCore` sau tich thu — da sua dong nhat de chuyen phan hoa hong bi tich thu vao `platform_share_core` ma van tra cashback hop le cho nguoi mua.
3. **`BL-30` (Qua Tang `d1_service.ts` & `giveaways/claim.ts` — Cooldown Nguyen Tu Trong `db.batch()`):**
   - Kiem tra `cooldownMinutes` theo nguoi dung va `globalCooldownSeconds` toan chien dich truoc `db.batch()` de bi vuot khi nhan request song song. Da chuyen kiem tra `julianday(?) - julianday(claimed_at)`, `last_global_claim_at` va cap nhat `last_global_claim_at` vao ben trong `claimGiveawayD1`'s `db.batch()`, tach ro ma loi `COOLDOWN_ACTIVE` va `GLOBAL_COOLDOWN_ACTIVE` trong khoi `catch` khop `/malformed JSON/i`.
4. **`BL-31` (Nhiem Vu Thuong `mission_service.ts` & `missions/submit.ts` — Quota Nguyen Tu, Clawback Tuong Doi, Code `REVOKED` & `resubmission_count`):**
   - Refactored `executeApproveReward` (`CODE` & `WALLET_BALANCE`) sang 1 `db.batch()` duy nhat kem rao `completed_count < quota AND status = 'PENDING'` va cong so du tuong doi; `executeRejectSubmission` hoan thu hoi tuong doi `MAX(0, COALESCE(balance, 0) - ?)`, dua ma kho thuong da lo ve `'REVOKED'` (cam tai phat `'AVAILABLE'`), va go tang trung `resubmission_count` o buoc tu choi de chi `submit.ts` (`WHERE id = ? AND status = 'REJECTED'`) tang dung 1 lan khi nop lai.
5. **`BL-32` (Danh Gia San Pham `review_service.ts` & `products/[id]/reviews/index.ts` — Rating `0`, Don Hoan Tien & Thong Ke SQL Thuc):**
   - Go ep kieu `|| 5` o API endpoint (dung `Number(body?.rating)` + kiem nguyen `1..5` tra `400 INVALID_RATING`); tach `hasVerifiedProductPurchase` loai bo don `REFUNDED`/`DISPUTED`; nang thong ke `getProductReviews` len truy van SQL `COUNT`/`AVG`/`SUM` tren toan bo danh gia da duyet (khong con bi tran `LIMIT 100`), dong thoi gan `buildSyncProductRatingStmt` vao `db.batch()` cua `approveReview`, `rejectReview` va `deleteReview`.
6. **`BL-33` (Nhan Tin `messaging_service.ts` — Cam Tu Chat, Bo Phat Cold Room & Mo Khoa Admin):**
   - Cam chu gian hang tu mo phong chat voi chinh `owner_member_id` (`400 SELF_CHAT_NOT_ALLOWED`); chi tru `-3` `CHAT_BLOCKED_BY_SELLER` Trust Score khi phong co it nhat `1` tin nhan `BUYER` khong phai `SYSTEM` (`trust_penalty_skipped: true` voi phong lanh 0 tin); dong bo kiem tra kenh `BUYER_ADMIN`/`SELLER_ADMIN` trong `unblockConversation` de Admin thuong mo khoa doi xung voi `blockConversation`. Dong thoi cap nhat `e2e_wrangler_trust_visual.mjs` (gom kiem chung `cold_room_block_skips_penalty_70` truoc khi buyer gui tin nhan that de kich hoat `-3` `70 → 67`).
7. **`BL-34` (Doi Soat Ngay & Giai Ngan Tranh Chap `marketplace_service.ts` + `escrow_service.ts`):**
   - Loai `DIRECT_SEPAY`/`DIRECT_MOMO` khoi bao dong gia `noheld` trong `runDailyReconciliation()` va chinh cong thuc 3 so cai (`DEAL_HUNTER_COMMISSION`, hoan tien `REFUND` sau giai ngan tru vao `calcAvailable`, but toan affiliate `ledg_rel_res_`/`ledg_rel_sup_`/`ledg_fee_aff_`).
   - Bo sung tuy chon noi bo `allowDisputedAdminOverride` cho `confirmReceivedAndRelease`, `releaseDirectGatewayOrderAtomic` va `releaseEscrowOrderAtomic` de `resolveAdminDispute('RELEASE')` giai ngan nguyen tu don `DISPUTED` va dong `seller_disputes` → `'RESOLVED_SELLER_RELEASE'` trong 1 `db.batch()`, trong khi khach hang van bi chan tu xac nhan don `DISPUTED`.
8. **`BL-35` (Voucher Slot Thap Nhat, Khoa `product_type`, Ton Kho Combo & Quy Tac Theo Doi):**
   - Quet lap `slot_no` nho nhat con trong (`1..perUserLimit`) trong `claimPlatformVoucherSlot` & `claimSellerVoucherSlot`; `orders/create.ts` khoa `isPhysicalOrder = product.product_type === 'physical'` theo du lieu may chu (phot lo `orderType` tu client); `createDigitalBundleQuote` gop tong so luong theo `product_id` giua cac bien the cung kho ma; `updateWatchRule` kiem gioi han `max_rules_per_user` khi kich hoat lai va tinh lai `last_condition_met`.
9. **`BL-36` (Telegram Bot Nen Tang `telegram/webhook.ts` & `telegram/user.ts` — Token Lien Ket Nguyen Tu & `unlink` An Toan):**
   - Xac nhan ma lien ket `telegram_link_tokens` bang `UPDATE ... SET used_at = ? WHERE token = ? AND used_at IS NULL AND expires_at >= ?` (`changes === 1`) kem `db.batch()` go `telegram_chat_id` cu truoc khi gan moi; o nhanh `unlink`, bo `OR chat_id = ?` khi `oldChatId` rong de khong xoa nham dang ky cua thanh vien khac.

---

## 2. Danh Sach Tep Da Thay Doi (`8205ca1` + `2b1d126`, `21` tep)

- **Backend Services & Edge APIs (`18` tep tren `8205ca1`):**
  - [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`functions/services/deal_hunter_service.ts`](functions/services/deal_hunter_service.ts), [`functions/services/digital_bundle_service.ts`](functions/services/digital_bundle_service.ts), [`functions/services/digital_watch_service.ts`](functions/services/digital_watch_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/messaging_service.ts`](functions/services/messaging_service.ts), [`functions/services/mission_service.ts`](functions/services/mission_service.ts), [`functions/services/peer_trade_service.ts`](functions/services/peer_trade_service.ts), [`functions/services/review_service.ts`](functions/services/review_service.ts), [`functions/services/voucher_helper.ts`](functions/services/voucher_helper.ts)
  - [`functions/api/giveaways/claim.ts`](functions/api/giveaways/claim.ts), [`functions/api/missions/submit.ts`](functions/api/missions/submit.ts), [`functions/api/orders/create.ts`](functions/api/orders/create.ts), [`functions/api/products/[id]/reviews/index.ts`](functions/api/products/[id]/reviews/index.ts), [`functions/api/seller/deal-hunter/offers.ts`](functions/api/seller/deal-hunter/offers.ts), [`functions/api/telegram/user.ts`](functions/api/telegram/user.ts), [`functions/api/telegram/webhook.ts`](functions/api/telegram/webhook.ts)
- **Kiem Thu & Cau Hinh (`3` tep tren `8205ca1` + `2b1d126`):**
  - [`package.json`](package.json) (dang ky `test:wave4-business-logic` vao chuoi `test`)
  - [`scripts/tests/test_business_logic_wave4_modules.ts`](scripts/tests/test_business_logic_wave4_modules.ts) (**Suite `#75`**, `9/9` checks PASS tren `schema/d1_prod_schema.sql` + Migration `0088`, su dung `serializeBatchDb` cho cac ca `Promise.all` tren `node:sqlite`)
  - [`scripts/tests/e2e_wrangler_trust_visual.mjs`](scripts/tests/e2e_wrangler_trust_visual.mjs) (`2b1d126` — bo sung kiem tra `cold_room_block_skips_penalty_70` va `buyer_sends_message_before_block` dong bo voi `BL-33`)

---

## 3. Kiem Chung Truoc Phat Hanh (`10-Gate Clean-Worktree` Tren `2b1d126`)

Nguon trich xuat tu dong: [`docs/release_metrics_2b1d126.json`](docs/release_metrics_2b1d126.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cong Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_2b1d126.log`](docs/tsc_ratchet_2b1d126.log)): **`1,551`** loi (`<= 1,551` tran hien hanh, `delta = -50` vs `1,601`, `diffBaseSha = "b4b1a49"`, `checkedChangedTsFiles = 50`, `perFileDiffZeroPassed = true`, `0` hoi quy tung file, `canRatchetDown = false`).
  - `npm test`: **`75/75` bo test PASS** (`412` `✅` + `22` `✓` = `434` pass markers, `0` failed), gom **Suite `#75`** (`9/9` checks PASS cho `BL-28`..`BL-36`) va `test:e2e-wrangler-trust` (`SUMMARY: ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tep), `check:locale-parity = 0` (`5,900` khoa la tren `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Bbh2J1To.js = 163,913 B (160.07 KiB)`, `AdminApp-DJC8dxwu.js = 263,309 B (257.14 KiB < 600 KiB, du 351,091 B / 342.86 KiB)`, `_worker.js = 8,560,307 B (8.16 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,352,327 B / 74.72 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=11, failed=0` o cong sach worktree, `checked=224, failed=0` luc deploy, va [`docs/log_hygiene_2b1d126.log`](docs/log_hygiene_2b1d126.log) ghi nhan `checked=230, failed=0`, `hygieneChecked=21`).

---

## 4. Ket Qua Trien Khai, Probes Live & Kiem Tra Trinh Duyet (`2b1d126`)

1. **Deploy Build-Once Clean Worktree ([`docs/deploy_all_2b1d126.log`](docs/deploy_all_2b1d126.log)):**
   - Vi `GEMINI.md` giu unstaged rieng o worktree chinh, qua trinh trien khai chay `deploy-all.mjs --use-verified-dist dist` trong detached clean worktree cua `2b1d126` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595`, `digest=95c10d55722c0ce54cdbf80f21e536f011ec00cea18833bf66c7f19927336d83`, `D1_MIGRATE_VERIFY_EXIT=0` voi `88/88` migration, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `4e7d0f6f` (`0` file tinh tai them, cap nhat Worker), Admin `bb24f81a` (`0` file tinh tai them, cap nhat Worker), `DEPLOY_ALL_EXIT=0`.
2. **Hau kiem Live HTTP, Bao mat & D1 Remote ([`docs/verify_pages_release_2b1d126.log`](docs/verify_pages_release_2b1d126.log), [`docs/verify_policy_links_2b1d126.log`](docs/verify_policy_links_2b1d126.log), [`docs/live_security_probes_2b1d126.log`](docs/live_security_probes_2b1d126.log), [`docs/wave4_live_probes_2b1d126.log`](docs/wave4_live_probes_2b1d126.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=2b1d126` ca 2 mien (`shop_d1_ms: 0–9 ms [9,0,0,0,0]`, `admin_d1_ms: 0–11 ms [11,0,0,0,0]`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs 2b1d126`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 4 live probes & D1 check (`WAVE4_LIVE_PROBES_EXIT=0`): `GET /api/health` Shop & Admin = `200`, `GET /api/deal-hunter/config` = `200`, `GET /api/products/probe/reviews` = `200`, `POST /api/giveaways/claim` (unauth voi `campaignId: "probe_unauth"`) = `401`, `POST /api/missions/submit` (unauth) = `401`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`.
3. **Kiem chung Trinh Duyet Live (phuong an du phong Headless Chrome CDP theo `GEMINI.md` Muc 1, [`docs/browser_qa_wave4_2b1d126.log`](docs/browser_qa_wave4_2b1d126.log)):**
   - *Ghi chu cong cu:* Phien hien tai chua ket noi MCP server `chrome-devtools` nen su dung Headless Chrome CDP (`chrome.exe`) tren `https://universal-mall-shop.pages.dev/` va `/en/` o Desktop `1366×768` (+ tai lai `F5`) & Mobile `390×844`: `4/4 PASS` (`WAVE4_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `textLen=3695..4086`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code & Suite `#75` Wave 4:** `8205ca1` (`fix(business-logic): Wave 4 P1/P2 P2P, Deal Hunter, rewards, reviews, chat, recon & Telegram (BL-28..BL-36, Suite #75)`)
- **Commit dong bo E2E `BL-33`:** `2b1d126` (`test(e2e): align wrangler trust block flow with BL-33 cold-room skip`)

---

## 6. Lenh Khoi Phuc (`Rollback`)

```powershell
# Luu y: Wave 4 khong them migration D1 moi (88/88 giu nguyen). Hoan tac ca 2 commit Wave 4 bang:
git revert 2b1d126 8205ca1
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
