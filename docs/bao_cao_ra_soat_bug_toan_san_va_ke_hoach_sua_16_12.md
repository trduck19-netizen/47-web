# Bao Cao Ra Soat Toan Dien Loi & Van De Toan San `47-web` + Ke Hoach Sua Chi Tiet 5 Dot (16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi ra soat**: Toan bo kho ma nguon `trduck19-netizen/47-web` tai commit `52c7487c` (6 truc chuyen sau: Tai chinh/Thanh toan, Bao mat/Auth/Edge/MCP, Tich hop tien kich hoat Bot/Van chuyen/Email/Push/AI/R2, CSDL D1/Migration/Indexes/CI, Storefront/UX/SEO/6 ngon ngu, va Seller/Admin Portal + Hop dong API FE↔BE + phan loai `814` loi TypeScript + khao sat chi doc live `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev` & GitHub Actions).
>
> **Tieu chuan kiem chung**: 100% van de trong bao cao deu da duoc doi chieu truc tiep tai dung tep, so dong, ten ham va chay kiem tra tinh / bien dich `node:sqlite` / `EXPLAIN QUERY PLAN` (loai bo hoan toan duong tinh gia va gop trung giua cac truc). Khong bao gom cac bien bi mat/token ma ban se tu dien sau — nhung **da kiem tra sau toan bo ma nguon tieu thu cac token/key do de dam bao chi can ban dien khoa that la chay tron tru 100% ngay lap tuc**.
>
> **Tuan thu Rule 15 (`$0` tuyet doi)**: Toan bo ke hoach sua 5 Dot giu chi phi van hanh **`$0`** tren Cloudflare Free Tier (rieng cac loi tien kich hoat R2 chi sua ma nguon san sang chuan `workerd`, khong tu bat binding tra phi trong `wrangler.toml`).

---

## Tong Quan Phan Loai Loi Da Xac Minh (106 Van De Sau Gop Trung)

| Muc do | So luong | Nhom tac dong chinh | Dot xu ly de xuat |
| :--- | :---: | :--- | :--- |
| **P0 — Nghiem trong nhat (Critical)** | **16** | XSS luu tru SSR/JSON-LD, pha khoa API doi thu 0d qua Buyer MCP, double-spend X402, race hoan trung/double-charge Core & Affiliate, crash runtime that (`ReferenceError` Giveaway/Admin), ro ri PII 50 email `To:`, Universal QR Checkout ket vinh vien, va 6 loi tien kich hoat no 100% ngay khi dien key that (ABA PayWay, NOWPayments, Airwallex, R2 Workers stream, Deal Hunter, Viettel Post) | **Dot 1** |
| **P1 — Cao (High)** | **34** | 4 endpoint SQL sai cot that & 3 cau SQL nhay kep `DQS=0` loi 500 tren D1 live, bypass TTL/xoay `JWT_SECRET`, khong thu hoi key/passkey khi doi pass/ban, bypass Kill-Switch/Rate-Limit D1, `X-Seller-Id` & `MARKETING→OWNER` RBAC, route `x402-renew` bi nuot 404, thieu form `tx_hash` X402, roi `?gateway_return=`, `/gian-hang/:slug` thieu 3 cong thanh toan, `ShopeeCouponModal` sai `.tier`, Discord DM `flags: 64`, GHN/GHTK/Antom/KBank Slip OCR/Telegram spam group/Sourcing Bot/SLA dead code, hong tao/xoa API key & crawl 401 trong Admin, bo loc giao dich xoa nhap form | **Dot 2 & Dot 3** |
| **P2 — Trung binh (Medium)** | **36** | Thieu 8 chi muc nong gay Full Table Scan D1 (`seller_codes(order_id)`, `orders/status`, `ip_rate_limits`, cron 15 phut), CI Auto-Rollback chon nham ban loi, `verify-and-apply-d1-migrations.mjs` ghi lap & chen `mbbanktest`, CORS/CSP thieu header & directive Google/YouTube/Telegram 4 ngon ngu, Edge cache poisoning `HEAD`/query, `onShowToast` sai chu ky o 9 module Admin, `sessionStorage`/`X-Admin-Key` thieu o 7 module Admin, loi vong lap re-fetch, `UserProfileModal` tuong phan Light Mode & thieu Top Layer, `public/sw.js` bo qua `targetUrl` & loi offline, 6 khoa i18n bi thieu | **Dot 3 & Dot 4** |
| **P3 — Thap / Tinh chinh (Low)** | **20** | 36+ loi goi `window.confirm`/`alert`/`prompt` bi chan trong WebView/rule noi bo, unlayered CSS `src/index.css` de Tailwind mobile, preloader EN chop trang, mat khau `.trim()` khong dong nhat giua 5 endpoint auth, `X-Device-Id` HTML email, PEM VAPID, `MoMo transId="0"`, `Alipay CN` ping false-positive, xoa ma chet & ha no TS `< 700` | **Dot 5** |

### Khao sat hien trang Live & CI (16/12/2026)
- **Live Storefront & Admin (`X-Build-Id: 2b967c6c`)**: `GET /` HTTP `200`, `GET /api/health` HTTP `200` (`d1_ok: true`, `kv_ok: true`, `kill_switch_active: false`), `GET /api/auth/turnstile-config?scope=admin` HTTP `200`, `GET /robots.txt` & `GET /.well-known/ucp` HTTP `200`.
- **GitHub Actions CI**: Run `49893552809` tren commit Wave 3 (`52c7487c`) co job `Test & Clean Build` **PASS 100%** tren Linux (`117/117` bo test + toan bo guardrails + clean build); chi dung o buoc ap Migration D1 do ban chua nap Secret `CLOUDFLARE_D1_API_TOKEN` (va `Daily Billing Sweep Cron` dung do chua nap Secret `CRON_SECRET`) — day thuoc nhom token ban se dien sau nen duoc tach khoi danh sach loi ma nguon.

---

## PHAN A — DANH MUC DAY DU 106 VAN DE DA XAC MINH

### I. NHOM P0 — NGHIEM TRONG NHAT (16 LOI)

#### A.1. Bao mat & Ro ri du lieu nghiem trong (4 loi)
1. **[P0-01] Stored XSS tren the SSR Meta/OG & pha khoi `<script type="application/ld+json">` (Storefront)**
   - **Vi tri**: `functions/_worker.ts:2939-3014` (`replaceTitleAndMeta`), `functions/routes/seo_entity_resolvers.ts:355-378,422-444`, `functions/api/seller/index.ts:33-49,377-383,1175`, `functions/services/html_security_headers.ts:18,29`.
   - **Nguyen nhan**: Mo ta/ten/URL anh gian hang luu tho vao D1 va ghep truc tiep khong escape vao `<title>`, `<meta content="...">`, con JSON-LD dung `JSON.stringify(s)` khong thay `<` bang `\u003c`. Do CSP Storefront dang cho phep `script-src 'self' 'unsafe-inline'`, ke tan cong mo shop co the chen `</script><script>...` danh cap `pine_auth_token` cua moi khach/admin ghe `/gian-hang/:slug` va bi Edge cache 5 phut.
   - **Cach sua**: Escape HTML attribute (`& < > " '`) cho toan bo bien chen trong `replaceTitleAndMeta()`, thay `<` thanh `\u003c` trong JSON-LD, va dung `new URL()` chan dau nhay/ngoac nhon trong `sanitizeMediaUrl()`.

2. **[P0-02] Pha hoai gian hang doi thu & xoa sach Store API Keys voi chi phi 0d qua Buyer MCP `report_order`**
   - **Vi tri**: `functions/routes/mcp_buyer_routes.ts:1106-1153` (`report_order`), `functions/services/mcp_rpc_service.ts:203-283` (`evaluateAndSyncSellerMcpTrust`), `schema/d1_prod_schema.sql:671`.
   - **Nguyen nhan**: Tool `report_order` khong kiem tra trang thai don (cho phep bao loi ca don `PENDING_PAYMENT` chua tra 1 dong nao), sau do goi ngay `evaluateAndSyncSellerMcpTrust()`. Do tai khoan moi mac dinh co `trust_score = 70`, chi can 2 tai khoan rac tao don chua thanh toan roi bao loi la doi thu lap tuc bi cach ly MCP 24h va **vo hieu hoa toan bo `seller_api_keys` (`is_active = 0`)**.
   - **Cach sua**: Chan `report_order` chi cho don `PAID | PROCESSING | SHIPPING | DELIVERED` chua `released_at`, va loc `AND so.paid_at IS NOT NULL` trong `evaluateAndSyncSellerMcpTrust()`.

3. **[P0-03] Authenticated SSRF tren Web Push VAPID (Tien kich hoat & Live)**
   - **Vi tri**: `functions/services/web_push_vapid_service.ts:264-272, 371-399` (`handleUserPushSubscriptionsRoute`, `sendWebPushToMember`).
   - **Nguyen nhan**: Chi kiem `endpoint.startsWith('https://')`, khong qua `validateOutboundHttpsUrlWithDns()` va khong dat `redirect: 'manual'`. Khi bat khoa VAPID, moi thanh vien co the dang ky toi 20 URL noi bo/tuy y va ep Edge Worker ban POST kem redirect toi dich bat ky.
   - **Cach sua**: Gioi han allowlist ten mien dich vu Web Push chuan (`fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`) + `validateOutboundHttpsUrlWithDns()` ca luc luu lan luc gui + `redirect: 'manual'`.

4. **[P0-04] Lo toi da 50 dia chi email khach hang trong header `To:` khi gui Email Broadcast (Vi pham PII)**
   - **Vi tri**: `functions/api/admin/notifications/broadcast.ts:175-186`, `functions/services/email_service.ts:464-559` (`dispatchSingleProvider`).
   - **Nguyen nhan**: Truyen ca mang `to: batch` (50 email) vao 1 lan goi Resend/Brevo/SendGrid, khien moi nguoi nhan deu thay ro dia chi email rieng tu cua 49 nguoi con lai.
   - **Cach sua**: Dung `personalizations` tach tung nguoi tren SendGrid, `/emails/batch` (hoac gui le/`bcc`) tren Resend, va `messageVersions` (hoac gui le/`bcc`) tren Brevo.

#### A.2. Loi Tai chinh & Race Condition Nghiem trong (3 loi)
5. **[P0-05] Double-Spend `tx_hash` X402 cheo giua Gia han thue bao va Don hang san + thieu `UNIQUE` tren `seller_billing_cycles.matched_sepay_tx_id`**
   - **Vi tri**: `functions/services/billing_service.ts:970-1050`, `functions/services/seller_crypto_service.ts:2146-2259`, `schema/d1_prod_schema.sql:1399-1417, 3041, 3245, 3313`.
   - **Nguyen nhan**: Gia han thue bao chi ghi `seller_billing_cycles.matched_sepay_tx_id` ma khong ghi `seller_crypto_transactions`; nguoc lai `x402-verify` chi kiem `seller_crypto_transactions`. Cung 1 giao dich USDC on-chain co the dung de tra 1 chu ky thue bao roi tai su dung tra tiep 1 don hang san mien phi; ngoai ra 2 request gia han dong thoi cung dua qua duoc `SELECT` vi thieu unique index.
   - **Cach sua**: Them partial unique index `uq_sbc_matched_tx` tren `seller_billing_cycles(matched_sepay_tx_id)` (Migration `0112`), dong bo ghi/kiem tra cheo nguyen tu `(network, LOWER(tx_hash))` trong cung `db.batch()` o ca 2 luong.

6. **[P0-06] `pay-core.ts` tru tien kep da gian hang & hoan trung coc von si Affiliate khi co webhook chay song song**
   - **Vi tri**: `functions/api/seller-orders/multi/[id]/pay-core.ts:837-1074, 1383-1391, 1606-1628, 1795-1857`.
   - **Nguyen nhan**: Pha 1 khoa `seller_parent_orders` ngay ca khi trang thai da chuyen `PARTIALLY_PAID` ma khong kiem tra lai moi don con trong `totalToPay` van dang `PENDING_PAYMENT`; Pha 3 khong kiem `changes() = 1` cho don `physical`/`R2_FILE`/`MANUAL_SERVICE` va hoan `affiliate_wholesale_reserved_core` theo snapshot cu du webhook cong truc tiep vua tieu thu khoan coc do tra cho NCC (tao Core ao).
   - **Cach sua**: Them rao kiem so don con dang `PENDING_PAYMENT` dung bang danh sach tinh tien trong Pha 1; o Pha 3 xac nhan tung don con chuyen trang thai `payment_channel = 'CORE'` va chi hoan coc von si khi `WHERE status = 'PENDING_PAYMENT' AND affiliate_wholesale_reserved_core = ?`.

7. **[P0-07] Race hoan trung von si Affiliate (tao Core mien phi) & mat von si vinh vien giua `gateway-init.ts` va `checkAndExpireSellerOrdersD1`**
   - **Vi tri**: `functions/api/seller-orders/multi/[id]/gateway-init.ts:478-560, 910-992`, `functions/services/d1_core_commerce_service.ts:1837, 1994-2037`.
   - **Nguyen nhan**: Trong luc cho API cong ngoai phan hoi, cron het han hoan coc von si ve `members.balance` va dat `affiliate_wholesale_reserved_core = 0`; sau do neu API cong loi, `rollbackAffiliateReserve` lai cong tien lan 2 khong kiem trang thai don. Nguoc lai, trong `checkAndExpireSellerOrdersD1`, buoc hoan von si chay o batch rieng *sau* khi don da `EXPIRED` (neu batch 2 loi hoac co reserve xen giua luc doc, von si cua dai ly mat vinh vien).
   - **Cach sua**: Gop hoan kho + hoan von si + `wallet_transactions` vao **cung 1 `db.batch()` nguyen tu** voi lenh `UPDATE seller_orders SET status = 'EXPIRED'`, doc gia tri cot truc tiep trong SQL; o `gateway-init.ts` boc rollback trong `db.batch()` co rao `status = 'PENDING_PAYMENT' AND affiliate_wholesale_reserved_core >= ?`.

#### A.3. Crash Runtime & Gay Luong Mua Cot Loi (4 loi)
8. **[P0-08] Thanh toan Universal QR tren `ProductCheckoutModal` khong bao gio polling, khong giao ma va bao loi 400 voi hang vat ly**
   - **Vi tri**: `src/components/ProductCheckoutModal.tsx:1198-1205, 1308-1386, 4000-4010`, `src/components/checkout/UniversalQrPaymentBox.tsx`.
   - **Nguyen nhan**: `handleCreateUniversalQrOrder` dat `setQrStatus('waiting')` nhung **quen goi `startQrPolling(...)`**; callback `onPaid` cua `UniversalQrPaymentBox` chi hien toast ma khong tai don/mo man hinh `completedOrder` giao ma; dong thoi bo sot hoan toan kiem tra & gui `shipping_*` cho san pham vat ly.
   - **Cach sua**: Bo sung validation/truong `shipping_*`, goi `startQrPolling(orderData.parent_order.id, expiresAtMs, true)` ngay sau `gateway-init`, va tai day du don vao `setCompletedOrder(...)` trong `onPaid`.

9. **[P0-09] Crash `ReferenceError: clm is not defined` trong `loadAllGiveawaysD1()`**
   - **Vi tri**: `functions/services/d1_service.ts:6205-6235`.
   - **Nguyen nhan**: 8 bien `clm`, `tot`, `coverUrl`, `iconUrl`, `desc`, `rew`, `startTime`, `endTime` duoc tra ve trong object `.map()` nhung **chua tung duoc khai bao** trong ham — bat ky chien dich nao ton tai trong bang `giveaways` deu lam `loadAllGiveawaysD1()` nem `ReferenceError` va tra ve rong.
   - **Cach sua**: Khai bao tinh toan day du 8 bien tu `meta`/`gw`/`fallback` truoc cau `return` tai dong 6222.

10. **[P0-10] Crash trang man hinh `ReferenceError: PowerOff is not defined` tren `GiveawaysView.tsx`**
    - **Vi tri**: `src/components/GiveawaysView.tsx:886, 2105`.
    - **Nguyen nhan**: Render `<PowerOff />` khi su kien Giveaway dang tam dong/tam dung nhung chua import `PowerOff` tu `lucide-react`.
    - **Cach sua**: Import `PowerOff` tu `lucide-react` o dau `GiveawaysView.tsx`.

11. **[P0-11] 3 loi `ReferenceError`/`TypeError` khi thao tac trong Admin (`NewsModule`, `CrawlerModule`, `adminDataService`)**
    - **Vi tri**: `src/admin/modules/NewsModule.tsx:4333` (`handleDelete` chua dinh nghia trong modal xoa tin spam), `src/admin/modules/CrawlerModule.tsx:160` (`fetchD1Data` chua dinh nghia khi khoi phuc ban ghi xoa mem), `src/admin/services/adminDataService.ts:6731` (`this.saveGame` khong ton tai — dung la `saveGames` — khi chuyen Game sap ra mat sang Game hoat dong, kem fallback `/game_icons/${ug.slug}.webp` o dong 6720).
    - **Cach sua**: Dau noi dung `handleDeleteArticle(article.id)` o `NewsModule`, goi ham refresh that cua `CrawlerModule`, sua `this.saveGames(...)` (bo URL fallback tu ghep `/game_icons/${slug}.webp`) trong `adminDataService.ts`.

#### A.4. Loi Tien Kich Hoat Chac Chan Hong 100% Khi Dien Key/Binding That (5 loi)
12. **[P0-12] `R2Bucket.put()` truyen stream khong xac dinh do dai (`TransformStream`/`tee()`) → Crash 100% tren Cloudflare Workers that (`workerd`)**
    - **Vi tri**: `functions/services/r2_digital_delivery_service.ts:171-207, 560-571`, `functions/services/product_trial_service.ts:244-251`.
    - **Nguyen nhan**: `workerd` bat buoc `ReadableStream` truyen vao `bucket.put()` phai co do dai co dinh (`FixedLengthStream`) hoac upload dang multipart; `capped.tee()` nem ngay `TypeError: Provided ReadableStream must have a known length` (test Node khong bat duoc do mock tu viet).
    - **Cach sua**: Dung `FixedLengthStream(contentLength)` khi co `Content-Length` hop le, va dung `createMultipartUpload()`/`uploadPart()`/`complete()` (hoac `Uint8Array` cho file preview `<= 15 MiB`) khi chunked.

13. **[P0-13] ABA PayWay Dynamic QR sai chuoi ky HMAC-SHA512 & crash HTTP 502 tren `data:image/png` / `abamobilebank://`**
    - **Vi tri**: `functions/services/seller_universal_qr_service.ts:1152-1204, 1277-1293, 1377-1380`.
    - **Nguyen nhan**: Preimage HMAC-SHA512 thieu `callback_url`, `lifetime`, `qr_image_template` (chac chan bi ABA tra `Wrong Hash`), va `sanitizeUniversalQrExternalUrl()` chi cho `http:`/`https:` nen nem 502 khi ABA tra `qrImage` dang `data:image/png;base64,...` va `abapay_deeplink` dang `abamobilebank://...`.
    - **Cach sua**: Bo sung dung thu tu truong vao preimage HMAC-SHA512 theo chuan ABA PayWay v1; cho phep anh `data:image/(png|jpeg|webp);base64,...` co gioi han dung luong cho `qrImageUrl` va tach truong deeplink rieng.

14. **[P0-14] NOWPayments IPN khoa vinh vien don da thanh toan 100% vao trang thai `UNDERPAID` ($0.00)**
    - **Vi tri**: `functions/services/seller_crypto_service.ts:1077-1106, 1298-1343, 1582-1602`.
    - **Nguyen nhan**: `Number(null) === 0` lam `actually_paid_at_fiat: null` o IPN `confirmed` bi tinh la `0`, con `outcome_amount` (da tru phi 0.5–1%) bi kiem truoc ty le `actually_paid / pay_amount`. Khi IPN `finished` toi sau, dong 1306 khong cho nang cap tu `UNDERPAID` nen don ket vinh vien.
    - **Cach sua**: Uu tien ty le `actually_paid / pay_amount * price_amount`, yeu cau `val != null && Number(val) > 0` cho cac truong fiat, va cho phep IPN `finished` co `paidUsdCents` du nang cap khoi `UNDERPAID`.

15. **[P0-15] Airwallex Dynamic QR `/confirm` thieu doi tuong phuong thuc `[pmType]: { flow: 'qrcode' }` va tra `null` QR**
    - **Vi tri**: `functions/services/seller_universal_qr_service.ts:1089-1150`.
    - **Nguyen nhan**: `payment_method_type` khong duoc bat buoc khi luu cau hinh, `/confirm` gui thieu `[pmType]: { flow: 'qrcode' }` bi Airwallex tra 400, va code bo qua `!confirmRes.ok` tra intent rong khong co QR lan link.
    - **Cach sua**: Bat buoc/suy luan `payment_method_type`, truyen dung `{ payment_method: { type: pmType, [pmType]: { flow: 'qrcode' } } }` va fail-closed khi `/confirm` loi hoac thieu `qrcode`/`url`.

16. **[P0-16] Deal Hunter (`SHOPEE_OPENAPI`/`ACCESSTRADE`/`TIKTOK_PARTNER`) & Van chuyen Viettel Post chac chan loi khi bat khoa that**
    - **Vi tri**: `functions/services/deal_hunter_service.ts:218-225, 1254-1263, 1376-1486, 1937-1952`; `functions/services/shipping_carrier_service.ts:723-735, 1154-1177`.
    - **Nguyen nhan**:
      - Deal Hunter: `SHOPEE_OPENAPI`/`ACCESSTRADE` tra shortlink (`s.shopee.vn`/`shope.ee`/`go.isclix.com`) bi `buildOutboundAffiliateLink` nem HTTP 400 `SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL` lam sap `/api/deal-hunter/resolve` (kem `discount: 0` bi tinh gia = `0`); `TIKTOK_PARTNER` thieu bat buoc `timestamp` + chu ky HMAC-SHA256 `sign` va gui nham `api_secret` vao `x-tts-access-token`.
      - Viettel Post: `getPrice` thieu `PRODUCT_TYPE: 'HH'`, `NATIONAL_TYPE: 1`, `SENDER_DISTRICT`, `RECEIVER_DISTRICT`; `createOrderNlp` thieu `PRODUCT_TYPE: 'HH'` va `ORDER_SERVICE_ADD: ''`.
    - **Cach sua**: Them `shope.ee`, yeu cau `productLink` / xu ly pre-wrapped link an toan cho `PLATFORM_POOL`, fix `discount > 0`, trien khai ky HMAC-SHA256 v2 cho TikTok Shop; bo sung du truong bat buoc & tra cuu ma quan/huyen VTP v2.

---

### II. NHOM P1 — LOI MUC CAO (34 LOI)

#### B.1. CSDL D1 Live 500, Nhay Kep `DQS=0` & Ghi Tai Chinh Khong Nguyen Tu (10 loi)
- **[P1-01]** `functions/api/admin/store/products/[id]/codes.ts:49,196,238,346`: Truy van `price` & `base_stock` khong ton tai tren `store_products` (dung la `current_price`, `stock_quantity`) → HTTP 500 moi lan GET, ton kho khong cap nhat khi POST/DELETE, va `IN (...)` vuot tran 100 tham so D1 neu nhap >99 ma.
- **[P1-02]** `functions/api/admin/homepage-sections/upload-image.ts:255-266`: `INSERT INTO system_settings (..., description, ...)` sai cot (khong co `description`) lam vo gioi han quota TinyPNG 20/ngay & 500/thang; `security_logs` thieu `id`.
- **[P1-03]** `functions/api/admin/marketing/trigger.ts:64-78`: `INSERT INTO wcg_virtual_events (..., event_data, ...)` sai cot (khong co `event_data`), tra HTTP 201 gia nhung ghi 0 dong.
- **[P1-04]** `functions/services/d1_settings_and_sync_service.ts:1756-1765`: `purgeOrphanedInventoryCodesD1` chon cot `sku` khong ton tai tren `store_products`/`utilities`, im lang bo qua don ma rac.
- **[P1-05]** Loi nhay kep `SQLITE_DQS=0` vo 500 tren Cloudflare D1 live + loi cu phap:
  - `functions/api/seller/affiliate/catalog.ts:85`: `status = "ACTIVE"` → `'ACTIVE'`.
  - `functions/api/admin/seller-ratings/[id]/moderate.ts:67`: `datetime("now")` → `datetime('now')`.
  - `functions/api/sync.ts:2263` (`global_cooldown_seconds: 2700` loi dau `:`) & `L2995-2997` (`"ENDED"` + xoa cha `giveaways` truoc con `giveaway_codes`).
- **[P1-06]** Goi sai chu ky ham & file import hong:
  - `functions/api/admin/homepage-sections.ts:121-130` & `functions/api/homepage-sections.ts:216-225`: goi `logAdminAudit` voi 8 doi so roi (chu ky that chi nhan 2 doi so `(db, entry)`), mat hoan toan log kiem toan.
  - `functions/api/store/manage.ts:834`: goi `recordSoftDelete(env.DB, 'store_product', productId)` 3 doi so (chu ky that 2 doi so), lam hong tombstone chong hoi sinh.
  - `functions/api/admin/store/first-purchase/[id].ts:1` & `functions/api/admin/utilities/first-purchase/[id].ts:1`: import sai `./first-purchase` (phai la `../first-purchase`).
- **[P1-07]** `functions/services/sponsored_slots_service.ts:2969-2996`: Batch gia han tu dong thieu `AND status IN ('ACTIVE','PAUSED_OOS')` va thieu rao `changes() = 1` → co the hoi sinh chien dich da huy hoac tru tien ma khong gia han.
- **[P1-08]** `functions/api/seller-orders/index.ts:741-1069`: Mua don le bang Core tach 4 lan ghi D1 roi rac khong co lease reaper, **khong ghi `wallet_transactions`**, va hoan voucher nguoc thu tu thay vi dung `releasePlatformVoucherAtomic()`.
- **[P1-09]** `functions/api/seller-orders/multi.ts:1960-2089`: Tru von si Affiliate cua dai ly (`UPDATE members SET balance = balance - ?`) chay **ben ngoai** `db.batch()` tao don → crash giua chung lam mat Core khong co log/reaper.
- **[P1-10]** `functions/services/pay_core_reaper_service.ts:206-207, 545-556`: So sanh chuoi `sc.updated_at < cutoffIso` (dau cach `' '` < `'T'`) khien moi ban ghi `datetime('now')` trong ngay deu thoa man ngay lap tuc, vo hieu hoa hoan toan cua so an han 10 phut.

#### B.2. Bao mat Auth, Phien, RBAC & Dinh tuyen (9 loi)
- **[P1-11]** `functions/services/auth_service.ts:480-513` & `functions/api/auth/verify-email.ts:115-128`: Khi `verifyToken()` bao token het han >30 ngay hoac sai chu ky sau khi xoay `JWT_SECRET`, code van roi xuong nhanh `WHERE session_token = ?` va chap nhan token cu vinh vien.
- **[P1-12]** Thu hoi chung thuc khong day du: `admin/members/[id]/reset-password.ts` khong thu hoi `user_ai_api_keys` & `member_passkeys`; `auth/reset-password.ts` & `auth/me.ts` khong xoa `member_passkeys`; `admin/members/[id]/ban.ts` giu nguyen ca hai.
- **[P1-13]** Bypass Cau dao D1 Kill-Switch & Edge Rate Limit (`functions/_worker.ts:693-745,780`, `user_ai_api_service.ts:345-363,669-696`, `passkey_routes.ts:57-106`): `verifyUserAiApiAccess` chay truoc `enforceEdgeRateLimit` va ghi D1 `user_ai_api_call_logs` cho khoa gia tren route mien Kill-Switch nhu `/api/health`; `POST /api/auth/passkey/login/options` khong co rate-limit va luon `INSERT` vao `webauthn_challenges` khong gioi han.
- **[P1-14]** `functions/services/store_api_service.ts:786-840, 887-961`: Nhanh fast-path `env.DB.batch` doc shop so huu (gom ca shop `DORMANT` tu cap) *truoc* `X-Seller-Id` va boc nhanh chuyen shop/tai khoan phu trong `if (!seller)` → chuyen shop da gian hang bi bo qua va nhan vien co shop `DORMANT` bi khoa khoi shop cua chu.
- **[P1-15]** `functions/services/messaging_service.ts:232-237` + `SellerPortalApp.tsx:145`: `normalizeSellerChatSubRole` mac dinh moi vai tro khac `MANAGE_STOCK`/`VIEW_ORDERS` (gom ca `MARKETING`) thanh `'OWNER'` → nhan vien `MARKETING` leo thang doc/tra loi kenh mat `SELLER_ADMIN`.
- **[P1-16]** `src/admin/AdminApp.tsx:196-203`: `clearAdminFlags()` khong xoa `pine_admin_sync_key` (va cac khoa legacy) khoi `localStorage`/`sessionStorage` khi dang xuat hoac gap 401/403.
- **[P1-17]** Route chet bi che khuat + IDOR chu ky: `functions/_worker.ts:2246,2254` gan `handleSellerGatewaysRoutes` (`/api/billing/*` tra 404) *truoc* `handleCh5Ch7Routes`, khien `POST /api/billing/subscriptions/:id/x402-renew` luon 404; ngoai ra `ch5_ch7_routes.ts:189-202` bo qua kiem `subscription_id` khi truyen ca `cycle_id` va `amount_vnd > 0`, con `billing_service.ts:1031-1086` giu nguyen `period_end` qua khu khi gia han X402 qua han.
- **[P1-18]** `functions/services/d1_backup_service.ts:339-358`: `POST /api/admin/dr-backup` (xuat toan bo 17 bang loi gom `members`, `seller_codes`, `user_ai_api_keys`) chi yeu cau quyen khong phai Tier-0 (`MARKETPLACE_MANAGE`) thay vi `ADMIN_FULL`/`SYSTEM_MAINTENANCE_MANAGE`.
- **[P1-19]** `functions/routes/passkey_routes.ts:155-162,220,276-344` & `webauthn_service.ts:205,250-277`: Dang ky Passkey khong trich xuat/doi chieu `attestedCredentialData` trong `authenticatorData` & bo `signCount`; dang nhap khong truyen `memberId` khi tieu thu challenge, bo sot dieu kien clone `previousSignCount > 0 && newSignCount === 0`, va kiem nham `auth.authType === 'USER_AI_KEY'` (dung la `auth.authSource === 'USER_API_KEY'`).

#### B.3. Thanh toan truc tiep, Storefront Checkout & Doi tac Tien kich hoat (10 loi)
- **[P1-20]** `ProductCheckoutModal.tsx:4096-4208` & `CartDrawerModal.tsx:2555-2623`: `X402_DIRECT` hoan toan khong co o nhap `tx_hash` & nut goi `POST /api/seller-orders/multi/:id/x402-verify` (`0` loi goi trong `src/`), khach chuyen USDC on-chain xong bi ket cho vo han.
- **[P1-21]** `App.tsx:302-309` & `CartDrawerModal.tsx:626-645`: Sau khi khach thanh toan xong tren MoMo/Crypto/Alipay va duoc chuyen ve `/?gateway_return=...&order_id=...`, trang chu khong tu mo gio/man hinh nhan ma; va `CartDrawerModal` khong xoa query string sau khi doc.
- **[P1-22]** `src/components/seller/PublicStoreView.tsx:1015-1032, 3011-3081`: Gian hang cong khai `/gian-hang/:slug` bo sot hoan toan Universal QR, Crypto va Alipay (du API da tra du), bao sai "Shop chua cau hinh cong thanh toan" cho shop chi bat cac cong nay.
- **[P1-23]** `src/components/voucher/ShopeeCouponModal.tsx:89-127` (+ `SponsoredSlotCard.tsx`): Kiem tra `(found as any).tier === 'platform'` (thuoc tinh that la `found.voucherType`), cho phep ap tay ma San ngay ca khi Vi San TAT; dong thoi thieu kiem `sellerId`, `usedCount`, han dung, va hien thi dinh dang tien EN (`VND ...`) tren `/vi/`.
- **[P1-24]** `ProductCheckoutModal.tsx:642-651, 1739-1751, 1826-1854`: Tai dung `idempotencyKey` cu khi khach doi so luong/goi/voucher hoac bam "Tao ma QR moi" (tra ve QR so tien cu), va bi treo o trang thai `'creating'` neu kiem tra rui ro chan som.
- **[P1-25]** `AuthModal.tsx` & `UserProfileModal.tsx`: Chua co giao dien dang ky/quan ly/dang nhap Passkey du 6 endpoint backend da san sang; Google OAuth chi goi `google.accounts.id.prompt()` (tit ngoi tren Safari/Firefox/Incognito/sau 1 lan dong) & thieu `https://accounts.google.com` trong CSP `style-src` + lech giua `GOOGLE_CLIENT_ID` (`oauth/google.ts`) va `VITE_GOOGLE_CLIENT_ID` (`turnstile-config.ts`).
- **[P1-26]** Loi nghiep vu & doi tac thanh toan tren backend:
  - `LATE_PAID_REVIEW` (`seller_universal_qr_service.ts:2502-2541`, `qr-gateways/[id].ts:276-293`): mo lai don het han giao hang Affiliate voi 0d tra NCC / 0 no dai ly, ban lo `+1` kho vat ly, va pre-update `MANUAL_REVIEW` khong co guard CAS.
  - `resolveDirectGatewayExceptionTransaction` (`seller_gateway_shared.ts:1766-1960`): luon tra 409 khi duyet giao don `EXPIRED_PAYMENT` (thieu `'EXPIRED'` trong `WHERE`).
  - Thieu khoa `PAYING_CORE` tren `x402-verify.ts`, `verify-qr-slip.ts` & `settleUniversalQrIntentAtomic`; `verify-qr-slip.ts` thieu kiem `expires_at`/`platform_voucher_code` va tra 200 gia khi `settled=false` sau khi da dot `transRef`; `verifyAndSettleX402DirectPayment` ket `PROCESSING` khi loi D1 tam thoi & khong xu ly `settledCount === 0`.
  - `REMOTE_MCP` & `R2_FILE` hong tren `multi.ts`, `pay-core.ts` & `seller_sepay_service.ts`.
  - Antom (Alipay+) sai path sandbox (`/ams/sandbox/api/v1/payments/pay`), thieu `env.terminalType`, nhan nham moi webhook `resultStatus='S'` (gom ca Refund) la `PAID`, va phan hoi khong ky RSA2.
  - Thai Slip OCR (`seller_universal_qr_service.ts:900-916`) tu choi toan bo bien lai KBank that co so tai khoan che chu so cuoi (`xxx-x-x4829-x`); OxaPay/VMQ/ECPay/Tpay tra JSON thay vi plain-text ACK (`ok`/`success`/`1|OK`/`TRUE`).
  - `billing_service.ts:1806-1868`: cron sweep ghi de chu ky `PAID` thanh `OVERDUE` & ban nham `CUT_SERVICE`/`agent.revoke` khi thanh toan den trong luc dang cho API SePay; Direct SePay bo qua `is_enabled = 0` & `verify-sepay.ts:119` bao nham don `EXPIRED` la da thanh toan.

#### B.4. Tich hop Bot, Van chuyen, AI, SLA & Hop dong FE↔BE Seller/Admin (5 nhom lon — tuong ung 15 loi chi tiet, gop thanh 5 dau muc P1)
- **[P1-27] Van chuyen GHN & GHTK tien kich hoat**:
  - GHN (`shipping_carrier_service.ts:645-666, 1234-1238`): bao gia & ping thieu `to_ward_code` va gan cung quan `1485` (Ha Noi) cho 61 tinh thanh thay vi dung `resolveGhnDistrictAndWard`.
  - GHTK webhook (`webhooks/shipping/[carrier].ts:238-248`): chi parse JSON, tu choi HTTP 400 voi `application/x-www-form-urlencoded` thuc te cua GHTK; `admin/shipping/config.ts` thieu goi y `?secret=`.
- **[P1-28] Bot Discord, Bot Telegram Platform & Bot Sourcing 10B tien kich hoat**:
  - Discord (`seller_discord_bot_service.ts:1834-1988, 1421-1545`): DM fallback gui `flags: 64` (EPHEMERAL) len kenh DM thuong gay HTTP 400 `50035` 100%; loi tao phien MoMo/Alipay khong giai phong ma `seller_codes` dang `RESERVED`.
  - Telegram Platform (`api/telegram/webhook.ts:115-136, 388-403`): khong loc `chat.type === 'private'` nen spam menu tro giup vao moi tin nhan nhom/kenh/tin sua.
  - Sourcing Bot 10B (`seller_sourcing_bot_service.ts:495-573, 754-858`): `EXTERNAL_LINK` that bai 100% do khong luu/truyen `external_url`; loi `__mcpToolError` khi sync kho ma bi nuot lam danh dau dang thanh cong voi 0 ma.
- **[P1-29] AI Tao anh, Contract SLA & R2 Doi ma**:
  - `ai-generate-image.ts:212-216`: cung URL model da ngung ho tro `imagen-3.0-generate-002`, khong co `env.IMAGE_AI_MODEL` hay fallback `imagen-4.0-generate-001`.
  - `contract_sla_service.ts:502-593`: `sweepBreachedDisputeSlas()` la ma chet chua tung duoc goi trong `billing-sweep.ts`.
  - `contract_sla_service.ts:286-294`: cap lai quyen tai R2 dung `order_id` gia (`${orderId}_repl_${ts}`), khien khach khong thay trong Don hang cua toi va khong bi thu hoi khi hoan tien.
- **[P1-30] Hop dong FE↔BE bi gay trong Admin & Seller**:
  - `EventSchedulerModule.tsx:474-563` & `PrivateCodesModule.tsx:323-410`: Tao API Key doc sai `data.raw_key` (dung la `data.key.raw_key`) lam mat vinh vien khoa 1 lan; Bat/tat & Xoa gui `POST { action }` thay vi `PATCH`/`DELETE /api/api-keys/:id` nen luon loi 400.
  - `automation/status.ts` & `automation/test.ts`: doc nham `telegram_settings_v1` (khoa that `wcg_telegram_config_v1`) va chi doc `env.RESEND_API_KEY` (bo qua D1 `wcg_email_provider_config_v1` + ping `/api-keys` loi 401 voi Resend sending-only key).
  - `NewsModule.tsx:897, 1154, 1456`: 3 lenh `POST /api/crawl-article` thieu header xac thuc Admin → luon loi HTTP 401.
  - `SellerR2ReleasesPanel.tsx:88-90` & `SellerProductEditorModal.tsx:1192`: nhet thang ten file/changelog tieng Viet Unicode vao header HTTP → trinh duyet nem `TypeError: non ISO-8859-1 code point` truoc khi gui request.
- **[P1-31] Chuyen shop da gian hang (`X-Seller-Id`) & Bo loc giao dich xoa nhap form**:
  - `SellerMessagesTab.tsx`, `SellerPortalApp.tsx:141-149, 525-566`, `SellerCenterView.tsx:495-539`, `SellerSponsoredManager.tsx` + `sponsored/_router.ts`: thieu `X-Seller-Id`, nhan vien `MARKETING` khong dung duoc tab Quang cao, va 4 request gateway khong kiem `subRole === 'OWNER'` ban 8 loi 403 moi lan doi tab.
  - 5 panel thanh toan (`SellerSepayManager`, `SellerMomoPanel`, `SellerCryptoPanel`, `SellerAlipayPanel`, `SellerSepayGatewayModule`): dua `txFilter` vao deps `useCallback`/`useEffect` lam bam loc giao dich lap tuc reset ve `'all'` va goi lai `fetchConfig()` xoa trang form dang sua.

---

### III. NHOM P2 — LOI MUC TRUNG BINH (36 LOI GOM THEO 8 NHOM)

1. **[P2-01] 8 diem nong Full Table Scan D1 (`rowsRead` tang vot) & loi toan tu `orders/status.ts`**:
   - Thieu index `seller_codes(order_id, status)` (quet toan bang tren 8 luong thanh toan/reaper); `orders/status.ts:36,49,68,75` chay `ensureSchemaUpgrades` + het han + full-scan *truoc* auth va loi ngoac `(id = ? OR parent_order_code = ?) COLLATE NOCASE` lam tra cuu chu thuong tra `NOT_FOUND`; `login.ts:142` `DELETE` quet toan bang `ip_rate_limits` moi lan dang nhap; cron 15 phut `escrow_service.ts`, `checkAndExpireOrdersD1`, `sponsored_slots_service.ts`, `seller_saas_service.ts`, `seller_discord_bot_service.ts` dung wrapper `UPPER()`/`datetime()` hoac thieu composite index; `seller_crypto_service.ts` khong lowercase `tx_hash` khi luu lam `LOWER(tx_hash)` pha index unique; `voucher_helper.ts:284,353` quet toan bang `voucher_redemptions`.
2. **[P2-02] CI/CD Auto-Rollback & Script Migration D1**:
   - `.github/workflows/ci-deploy-pages.yml:205-222,364`: lay `deployments[0]` thay vi `canonical_deployment.id` (nguy co rollback lan 2 quay lai dung ban loi truoc do) + `POST .../rollback` thieu `body: "{}"`.
   - `scripts/verify-and-apply-d1-migrations.mjs`: chay lap 249 cau (34 ghi) moi lan deploy, hoi sinh uu dai Deal Hunter da xoa, chen `'mbbanktest'`/`'nganhangquandoitest'` vao `bank_alias_map` production (chan tu seed 300+ alias that tren DB moi), `DROP TABLE risk_admin_overrides` mat du lieu cu, va chuoi `--command` dai 13.708 ky tu vuot tran 8.191 cua `cmd.exe` Windows.
   - `billing-sweep-cron.yml` thieu giam sat Phase 10 (`universal_qr_sweep`) & Phase 11 (`saas_pro_downgrade`); `d1-billing-guard-worker.ts:60` thieu `try/catch` quanh `evaluateAndApplyD1Guard`; `scam_risk_service.ts:3731` ghi cung `'QUEUE_RECOMPUTE'` lam ket trang thai `RUNNING` cua cron/CSV sync.
3. **[P2-03] Bao mat Edge, CORS, CSP, Cache & SSRF chieu sau**:
   - `_worker.ts:676` CORS preflight thieu `X-File-Name`, `X-Release-Version`, `X-Release-Changelog`, `X-PAYMENT`, `X-Payment-Protocol`, `PAYMENT-SIGNATURE`, `X-Mall-Mode`, `X-Lang`, `X-Member-Id`, `X-Member-Email`, `Mcp-Session-Id`, `X-SePay-Key`.
   - CSP thieu `https://www.youtube-nocookie.com` trong `frame-src` (chan video Support Center) & `isTelegramMiniAppStorePathname` thieu 4 tien to `/zh|th|lo|ru/gian-hang/`.
   - Edge cache poisoning: `agent_protocol_routes.ts` luu response `HEAD` 0-byte vao `caches.default` lam hong `GET /.well-known/ucp` & `/llms.txt` 5 phut; `_worker.ts:2481` bo query string tren `/{lang}/store?pkg=...` gay tron SEO/OG giua cac san pham.
   - `POST /api/notifications/subscribe` khong auth cho phep ghi de email nguoi khac & lo `user_id`; Buyer MCP goi `verifyUserAiApiAccess()` 2 lan giam mot nua han muc 600/phut; `user_ai_api_service.ts:189` & `store_api_service.ts:671,873` bo sot `sourcing-*` cho phep khoa ben thu 3 doc GET; `_worker.ts:2689` stale-chunk noi suy `pathname` trong nhay don; `isPrivateIpv6` thieu kiem IPv6 chua nen/NAT64 & Sourcing Bot `resp.json()` khong gioi han dung luong; HITL bundle chua khoa `payload_digest` cua danh sach `selections`.
4. **[P2-04] Tai chinh & Cong thanh toan muc trung binh**:
   - `depositSepayD1` (`d1_core_commerce_service.ts:870-906`) thieu rao kiem member ton tai trong batch; `completeQrOrderD1` dung `orderId` tho thay vi `order.id` & thieu tru `stock_quantity` nhanh fallback; `Setu UPI` gom chung `clientID` & `X-Setu-Product-Instance-ID`; `PayOS` webhook thieu kiem `code === '00'`; `SaaS Pro SePay` regex tham lam `/SAASPRO[A-Z0-9]{6,16}/` nuot ky tu ngan hang phia sau; `adminSetBillingSubscriptionStatus` thieu `billing_mode, current_period_end` trong `SELECT` tang 48h mien phi; `settleDirectGatewayOrders` khong retry khi trung ma `IN_STOCK`; `warranty_hours` khong ton tai tren `seller_orders` (bi ep cung 48h/24h); `escrow_service.ts` hoan tien tranh chap chua xoa `delivered_code`/thu hoi R2/dao ROAS; `X402_DIRECT` reuse mat HTTP 402 & header `X-Payment-*`; `seller_sepay_service.ts` cong no phi san cho don Affiliate 0%; `withdraw.ts` lot `NaN` gay 500 D1.
5. **[P2-05] Tich hop Telegram/Email/Shipping/MCP muc trung binh**:
   - `/api/notifications/settings` ghi de `sendgrid` thanh `resend`; Telegram Platform thieu `escapeHtml` tren canh bao, goi ham khong ton tai `setChatSlowModeDelay`, cho `set_webhook` khong secret (sau do tu 503), va `normalizeCodes` danh roi `expiry`; Admin supplier webhook test thieu `webhookId`; GHTK dung nham sandbox host cu `services.ghtklab.com` & lech ma `CARRIER_TIMEOUT` vs `TIMEOUT`; Seller MCP `create_product` ha cap `R2_FILE`/`REMOTE_MCP` thanh `AUTO_VAULT`.
6. **[P2-06] Storefront UX, SEO 6 ngon ngu, Service Worker & Polling**:
   - `LanguageSeoHead` khong cap nhat `canonical`/`hreflang` khi dieu huong SPA (thieu prop `path`), dua thu tu voi `syncDocumentTitleAndUrl`, va mau thuan `/en/*` giua sitemap voi `replaceState`.
   - SSR `seo_entity_resolvers.ts` thieu `/tin-tuc/:slug`, thieu chi tiet bai viet tren `/vi|en/news/:slug`, va trang con `/zh|th|lo|ru/*` roi ve metadata trang chu.
   - `public/sw.js` `notificationclick` khong goi `client.navigate(targetUrl)`, `push` bo qua `tag`, va tra `undefined`/`null` cho `respondWith()` khi mat mang.
   - Polling vo han tren `EXPIRED`/`CANCELLED`/`401`/`404` o `CartDrawerModal` & `PublicStoreView` (kem recreate interval moi giay); `ProductCheckoutModal` VietQR dung `totalPrice` thay `finalGrandTotal` & MoMo thieu validate ship; `AuthModal` kiem pass `< 6` lech backend `< 8`, chuoi loi tieng Viet cung trong `authService.ts`, va race luc tai `turnstile-config`; `dataService.ts` khong dong bo logout da tab tren 401/403; link chet `#/account` (`ProductDetailModal`), link cu `/game/:slug` (`UserProfileModal`), toast bi che tren Mobile/`<dialog>` (`PublicStoreView`); `PublicStoreView` tron lan `formatCurrency` & `formatCore`.
7. **[P2-07] Da ngon ngu & Thieu khoa i18n**:
   - `LanguageSelector.tsx:37,323,414,415` viet sai `t?.header?.language` (vi `t` la ham) nen hien chu `'Language'` tren ca 6 ngon ngu.
   - 6 khoa i18n bi thieu (hien thang ten khoa ra giao dien): `peerMarket.pageTitle`, `common.login`, `peerMarket.errorTitle`, `home.reviews`, `home.sold`, `home.flashSale`.
8. **[P2-08] Giao dien Admin/Seller (Auth, Toast, Vong lap, Light Mode, Rule 9 & A11y)**:
   - 7 module Admin thieu `sessionStorage` hoac `X-Admin-Key` (`AdminTrustDrawer`, `GiftcodesModerationModule`, `CodeInventoryModule`, `DashboardModule`, `D1BillingGuardCard`, `MembersModule`, `HomepageSectionsModule`).
   - 9 module Admin goi sai chu ky `onShowToast` khien moi thong bao loi hien thanh **toast xanh thanh cong** (`ApiKeysModule`, `AutomationCenterModule`, `D1BillingGuardCard`, `SupplierConnectorsModule`, `CrawlerModule`, `VouchersModule`, `PlatformLeadsModule`, `MessagesModule`, `TranslationsModule`).
   - `TelegramModule` bao thanh cong gia khi `webhook_result.ok === false`; `FirstPurchaseModule` gui Member ID vao truong `memberEmail` luon 404; `PlatformLeadsModule:610-612` doc nham `expectedDomain` (dung `expected_domain`); `HASH_TO_TAB` thieu `sourcing-bot` khien F5 vang ve Dashboard; 5 cho vong lap re-fetch xoa nhap form (`DashboardModule`, `SellerSepayGatewayModule`, `SellerSponsoredManager`, `SponsoredSlotsModule`, `SellerPromoExtensionPanel`); ro ri listener `storage` o `MembersModule:166`.
   - Tuong phan Light Mode kem/khong doc duoc chu & thieu Top Layer: `UserProfileModal` (`z-[68] < z-[70]` + chu pastel), `UserWalletModal`, `CrawlerModals`, `UpcomingGamesSection`, `TemporaryAuditTokenManager`, `VouchersModule`, `PlatformLeadsModule`, `TranslationsModule`; 5 modal/drawer Seller Portal thieu `useModalEscape`/`AccessibleModalShell`.

---

### IV. NHOM P3 — TINH CHINH, VE SINH MA & CUNG HOA (20 LOI)

1. **[P3-01]** 36+ loi goi hop thoai native `window.confirm` / `window.alert` / `window.prompt` tren Seller & Admin (vi pham `KNOWN_ISSUES §1.B.3`, ket trong Telegram WebView).
2. **[P3-02]** Quy tac CSS toan cuc khong nam trong `@layer` cua `src/index.css:503-523,756-798` (`header`, `table { min-width: 580px }`, `img.object-cover { height: 100% !important }`) de Tailwind tren Mobile.
3. **[P3-03]** `index.html:44` tat preloader qua som tren `/` (EN) truoc khi `storefront-en.json` tai xong gay chop man trang; `document.title` bi ghi de lam mat badge so tin nhan chua doc.
4. **[P3-04]** Ky tu `d` tieng Viet lot trong 3 khoa o goi `storefront-{zh,th,lo,ru}.json`.
5. **[P3-05]** `FirstPurchaseModule.tsx:131-133` fallback ve URL production cung khi loi o local/staging; `LuckyWheelAdminManager.tsx:294` bang dung `min-w-[750px]` thay vi `table-fixed w-full`; `TelegramModule` gui custom test message bi backend bo qua.
6. **[P3-06]** Bao mat & do tin cay P3 Backend: `X-Device-Id` chua escape HTML trong email canh bao; oracle do tai khoan/vai tro o `login.ts:345` & `passkey_routes.ts:63`; mat khau `.trim()` khong dong nhat giua 5 endpoint auth; `avatar_url` chua kiem tra scheme; `admin/history.ts` thieu `X-Admin-Key` & so sanh `===` khong hang thoi gian; `public/sw.js` can chan `//evil.com`; thieu chinh sach rate-limit cho `/api/mcp/stores/:slug`; crawler thieu `AbortSignal.timeout(8000)`; `web_push_vapid_service.ts` chua boc vo PEM cho `VAPID_PRIVATE_KEY`.
7. **[P3-07]** Chi tiet thanh toan & ve sinh ma chet: Universal QR thieu `creditOrderSponsoredAttribution` & goi trung Discord notify sai cau truc; `testAlipayConnection` bao xanh gia tren HTTP 200 loi API `40002`; MoMo `transId: "0"` gay dung khoa toan san tren giao dich that bai; `settleSubscriptionCycleFromSepay` thieu `s.product_id`; `d1_settings_and_sync_service.ts:537` `ALTER TABLE` default khong hang; `d1_service.ts:823` update cot `codes.game_name` khong ton tai; trung nhanh `get_d1_quota_status` trong `sync_repair_and_maintenance_service.ts`; xoa tep chet `functions/services/orderService.ts`; don loi TS `GrowthCenterModal`/`StorefrontView`/`snapshotService` & ha no TS `< 700`.

---

## PHAN B — KE HOACH TRIEN KHAI SUA TOAN BO CHI TIET (5 DOT NGUYEN TU, `$0` TUYET DOI)

Moi Dot ket thuc bang **1 bo kiem thu hoi quy moi (Suite `#118` → `#122`)**, kiem thu **3 vong doc lap** (3× suite moi + cac suite lien quan + `npm run test:quiet` toan san + `tsc:ratchet --verify-only` + du 7 cong guardrail + `npm run build -- --require-clean`), roi moi chot 1 commit nguyen tu tren `main`.

| Dot | Trong tam | Pham vi sua chinh | Migration / Suite | Tieu chi nghiem thu (Exit Criteria) |
| :--- | :--- | :--- | :--- | :--- |
| **Dot 1 (P0 Khan cap)** | Dong 100% 16 loi P0 (XSS, pha khoa MCP, SSRF Push, PII Email, Double-spend X402, Race `pay-core`/Affiliate, Universal QR checkout, 4 crash `ReferenceError`, 5 loi tien kich hoat no 100%) | `_worker.ts`, `seo_entity_resolvers.ts`, `seller/index.ts`, `mcp_buyer_routes.ts`, `mcp_rpc_service.ts`, `web_push_vapid_service.ts`, `broadcast.ts`, `email_service.ts`, `billing_service.ts`, `seller_crypto_service.ts`, `pay-core.ts`, `gateway-init.ts`, `d1_core_commerce_service.ts`, `ProductCheckoutModal.tsx`, `d1_service.ts`, `GiveawaysView.tsx`, `NewsModule.tsx`, `CrawlerModule.tsx`, `adminDataService.ts`, `r2_digital_delivery_service.ts`, `product_trial_service.ts`, `seller_universal_qr_service.ts`, `deal_hunter_service.ts`, `shipping_carrier_service.ts` | Khong migration (hoac gop index `uq_sbc_matched_tx` vao Dot 3) + **Suite `#118`** | 16/16 kich ban P0 co test tu dong chan tai dien; `118/118` PASS; `0` loi TS tep sua/moi; `check:rule10 = 0`; `build --require-clean` PASS |
| **Dot 2 (P1 Loi, SQL D1, Auth & Checkout)** | Va toan bo 4 loi cot SQL that, 3 loi `DQS=0`, 3 luong tai chinh non-atomic, 9 lo hong Auth/Session/RBAC/Routing (`x402-renew`, `X-Seller-Id`, `MARKETING→OWNER`, Passkey/JWT) va 7 loi thanh toan/Storefront (`X402_DIRECT` UI, `?gateway_return=`, `PublicStoreView`, `ShopeeCouponModal`, Antom, KBank OCR, plain-text ACK, `REMOTE_MCP`/`R2_FILE`) | `admin/store/products/[id]/codes.ts`, `upload-image.ts`, `marketing/trigger.ts`, `d1_settings_and_sync_service.ts`, `affiliate/catalog.ts`, `seller-ratings/moderate.ts`, `sync.ts`, `homepage-sections.ts`, `store/manage.ts`, `first-purchase/[id].ts`, `sponsored_slots_service.ts`, `seller-orders/index.ts`, `multi.ts`, `pay_core_reaper_service.ts`, `auth_service.ts`, `verify-email.ts`, `reset-password.ts`, `me.ts`, `ban.ts`, `store_api_service.ts`, `messaging_service.ts`, `AdminApp.tsx`, `seller_gateways_routes.ts`, `ch5_ch7_routes.ts`, `d1_backup_service.ts`, `passkey_routes.ts`, `webauthn_service.ts`, `ProductCheckoutModal.tsx`, `CartDrawerModal.tsx`, `PublicStoreView.tsx`, `ShopeeCouponModal.tsx`, `AuthModal.tsx`, `UserProfileModal.tsx`, `seller_alipay_service.ts`, `seller_gateway_shared.ts`, `seller_sepay_service.ts`, `verify-sepay.ts`, `verify-qr-slip.ts`, `x402-verify.ts` | **Suite `#119`** | Toan bo SQL doi chieu `schema/d1_prod_schema.sql` qua `node:sqlite`; `119/119` PASS; `0` regression Auth/Checkout/RBAC |
| **Dot 3 (P1/P2 Tich hop, Hop dong FE↔BE & Migration `0112` Indexes/CI)** | Hoan thien tien kich hoat GHN/GHTK/Discord/Telegram/Sourcing/AI/SLA/Automation Center, sua 100% hop dong FE↔BE Seller & Admin (`ApiKeys`, `crawl-article`, Unicode upload, `X-Seller-Id`, 5 bo loc giao dich, `getAdminAuthHeaders` 7 module, `onShowToast` 9 module, `FirstPurchase`, `PlatformLeads`, `sourcing-bot` hash, vong lap re-fetch), dong bo **Migration `0112`** (8 composite/partial indexes + `uq_sbc_matched_tx`) va sua CI Auto-Rollback + `verify-and-apply-d1-migrations.mjs` | `shipping_carrier_service.ts`, `webhooks/shipping/[carrier].ts`, `seller_discord_bot_service.ts`, `api/telegram/webhook.ts`, `seller_sourcing_bot_service.ts`, `ai-generate-image.ts`, `contract_sla_service.ts`, `billing-sweep.ts`, `automation/{status,test}.ts`, `notifications/settings.ts`, `mcp_seller_routes.ts`, `EventSchedulerModule.tsx`, `PrivateCodesModule.tsx`, `NewsModule.tsx`, `SellerR2ReleasesPanel.tsx`, `SellerProductEditorModal.tsx`, `SellerMessagesTab.tsx`, `SellerSponsoredManager.tsx`, `SellerPortalApp.tsx`, 5 payment panels, 7 admin auth files, 9 admin toast files, `0112_perf_indexes_and_x402_unique.sql`, `d1_prod_schema.sql`, `verify-and-apply-d1-migrations.mjs`, `ci-deploy-pages.yml`, `billing-sweep-cron.yml`, `d1-billing-guard-worker.ts`, `scam_risk_service.ts` | **Migration `0112`** (Bo 3 dong bo D1) + **Suite `#120`** | `EXPLAIN QUERY PLAN` xac nhan `SEARCH ... USING INDEX` tren toan bo 8 truy van nong; `verify-and-apply-d1-migrations.mjs` chay 0 ghi lap khi da ap du; `120/120` PASS |
| **Dot 4 (P2 Bao mat Edge, SEO 6 Ngon Ngu, SW, i18n & Light Mode)** | Va CORS `_worker.ts`, CSP Google/YouTube/Telegram 6 ngon ngu, `HEAD` & `/store?pkg=` Edge cache, `/api/notifications/subscribe`, Buyer MCP double-verify, `isPrivateIpv6` so hoc, HITL `payload_digest`, cac loi tai chinh P2 (`depositSepayD1`, `completeQrOrderD1`, `Setu`, `PayOS`, `SaaS Pro`, `escrow_service`, `withdraw.ts`, `warranty_hours`), `LanguageSeoHead` + SSR 6 ngon ngu, `public/sw.js`, dung polling vo han, sua `LanguageSelector` + 6 khoa i18n thieu, nang `UserProfileModal` len Top Layer & sua Light Mode + Escape o toan bo modal Seller/Admin | `_worker.ts`, `html_security_headers.ts`, `public/_headers`, `agent_protocol_routes.ts`, `seo_entity_resolvers.ts`, `notifications/subscribe.ts`, `ssrf_service.ts`, `agent_hitl_service.ts`, `escrow_service.ts`, `withdraw.ts`, `LanguageSeoHead.tsx`, `public/sw.js`, `CartDrawerModal.tsx`, `PublicStoreView.tsx`, `AuthModal.tsx`, `authService.ts`, `dataService.ts`, `ProductDetailModal.tsx`, `UserProfileModal.tsx`, `UserWalletModal.tsx`, `LanguageSelector.tsx`, 6 goi locale `packs/`, 8 tep Admin/Seller Light Mode & Modal Escape | **Suite `#121`** | `check:i18n = 0/0`, `check:locale-parity = 0`, `0` khoa i18n thieu tren toan `src/`, `th-*.js < 570 KiB`, `AdminApp < 600 KiB`, `121/121` PASS |
| **Dot 5 (P3 Polish, Loai bo Native Dialogs, CSS Hygiene & No TS `< 700`)** | Thay the 36+ `window.confirm`/`alert`/`prompt` bang `ConfirmModal`/`AccessibleModalShell`/`onShowToast`, boc `@layer` trong `src/index.css`, giu preloader EN, dong bo tien te `PublicStoreView`, sua 12 loi P3 backend (password `.trim()`, `avatar_url`, `admin/history.ts`, `/api/mcp/stores/` rate-limit, crawler timeout, PEM VAPID, MoMo `"0"`, Alipay CN ping, xoa `orderService.ts` & dead code), va siet `tsc-baseline.json` tu `814 → < 700` | 18 tep UI chua native dialogs, `src/index.css`, `index.html`, `storefront-{zh,th,lo,ru}.json`, `FirstPurchaseModule.tsx`, `LuckyWheelAdminManager.tsx`, `TelegramModule.tsx`, 5 tep auth, `admin/history.ts`, `edge_rate_limit_service.ts`, `sync_crawler_actions_service.ts`, `web_push_vapid_service.ts`, `seller_momo_service.ts`, `seller_alipay_service.ts`, `sync_repair_and_maintenance_service.ts`, xoa `orderService.ts`, `scripts/tsc-baseline.json` | **Suite `#122`** | `0` loi goi `window.confirm/alert/prompt` toan repo; `tsc-baseline < 700`; `122/122` PASS; `build --require-clean` PASS & `git push origin main` |

---

## Quyet Dinh Can Ban Xac Nhan Truoc Khi Toi Thuc Thi Sua Loi

1. **Pham vi thuc hien**: Ban muon toi trien khai **tron goi ca 5 Dot trong 1 lan** (moi Dot 1 commit nguyen tu + kiem thu 3 vong nhu lan truoc), hay chi chay truoc **Dot 1 + Dot 2 (P0 + P1 loi)**?
2. **Chinh sach URL tieng Anh (`/en/*` so voi `/` khong tien to)** o loi SEO `[P2-06]`: Ban uu tien **(a — Khuyen dung)** `301` `/en/* → /*` va chi liet ke URL goc khong tien to cho EN trong `sitemap.xml` (chuan 100% Google canonical & self-referencing hreflang), hay **(b)** giu nguyen `/en/*` doc lap voi `hreflang="en"` tro vao `/en/*` (bo doan `replaceState` cat `/en/` trong `LanguageContext.tsx`)?
3. **Nang cap `UserProfileModal` len Top Layer `<dialog>` (`AccessibleModalShell`)** o Dot 4: Xac nhan cho phep chuyen sang Top Layer (cham dut triet de viec header `z-[70]` de len modal va cat dinh, dong thoi sua Light Mode tuong phan cao) va cap nhat cac assertion cu neu co tren `z-[68]`?
