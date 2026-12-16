# KẾ HOẠCH TỔNG THỂ VÁ BẢO MẬT TOÀN SÀN (16 CỤM PHẦN I) & CHUẨN HÓA TIỀN KÍCH HOẠT (18 HẠNG MỤC PHẦN II) — UNIVERSAL MALL (`47-web`)

- **Ngày lập kế hoạch:** `16/12/2026`
- **Nguồn đối chiếu bắt buộc:** [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md), [`PROJECT_MEMORY.md`](../PROJECT_MEMORY.md), [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md), [`CHANGELOG.md`](../CHANGELOG.md), `.agents/rules/*.md` và [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql).
- **Mốc nền hiện tại đã kiểm chứng (Read-Only):** `HEAD 39891b5f` (code live `X-Build-Id: 7ee4fc42`), D1 `47webdanganh` **`110/110`** migrations, **`111/111`** test suites, `tscPass2 = 1,222 <= 1,224`, `dist/_worker.js = 7.20 MiB <= 8.20 MiB`, `AdminApp = 237.05 KiB < 600 KiB`, `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `src/App.tsx = 1,495 <= 1,500` dòng, `functions/_worker.ts = 3,550 <= 3,600` dòng, `ALL_SELLER_TABS.length === 17`.
- **Số Migration D1 mới dự kiến cho CẢ 3 Đợt:** **`0` Migration** *(100% bảng/cột cần thiết đã có sẵn trong `schema/d1_prod_schema.sql`!)*.

---

## KHUNG ƯỚC LƯỢNG THỜI GIAN & GỢI Ý TỐI ƯU (RULE 7)

| Hạng mục | Ước lượng thời gian | Gợi ý Model & Lệnh tối ưu |
| :--- | :--- | :--- |
| **Đợt P0 (Khẩn cấp — Phiên, Tiền tệ/Escrow/Affiliate/VietQR, RBAC & MCP)** | **45 – 75 phút** *(gồm 10-gate Clean-Worktree, deploy live & visual QA)* | **Khuyến nghị `High` / `Pro`** + chạy với **`/goal`** (đụng lõi tài chính `db.batch()`, Escrow, Affiliate, RBAC & cập nhật 7 fixture test cũ). |
| **Đợt P1 (Sẵn sàng nhập khóa thật — 15/18 cổng Phần II)** | **50 – 80 phút** *(gồm 6 gói locale `packs/`, 10-gate, deploy live & visual QA)* | **Khuyến nghị `High` / `Pro`** + chạy với **`/goal`** (nên chạy `/compact` giữa Đợt P0 và Đợt P1 để giữ ngữ cảnh gọn). |
| **Đợt P2 (Vận chuyển GHN/VTP, SSRF, Web Push VAPID, PA1/X402 kỳ 2+ & `MEDIUM`)** | **35 – 55 phút** *(gồm 10-gate, deploy live & visual QA)* | **Khuyến nghị `Medium` / `High`** + chạy với **`/goal`**. |
| **Tổng lộ trình trọn bộ (3 đợt tuần tự có chốt deploy từng đợt)** | **~2,2 – 3,5 giờ** | Triển khai tuần tự từng Đợt nguyên tử (`P0 → P1 → P2`), mỗi Đợt đều qua 10-gate & deploy live độc lập để giảm rủi ro hồi quy. |

---

## BẢNG QUYẾT ĐỊNH KỸ THUẬT ĐÃ TỰ CHỐT (`AUTO-GRILL` — RULE 8)

> Toàn bộ quyết định kỹ thuật/kiến trúc/UI đã được tự chốt theo **Phương án Đề cử (Recommended)** tối ưu nhất bên dưới. **Chỉ có 1 điểm duy nhất liên quan tới Billing Cloudflare (Rule 15)** và **1 điểm chính sách chi tiêu mặc định AI** cần bạn xác nhận trước khi chạy Đợt P1/P0 (đánh dấu 🔴).

| # | Hạng mục quyết định | Phương án Đề cử đã tự chốt (Recommended) | Lý do kỹ thuật (1 dòng) |
| :--- | :--- | :--- | :--- |
| **D1** | `/sync-bridge.html` & `html_security_headers.ts` (`CRITICAL-01`) | Xóa hẳn `WCG_CROSS_SYNC_GET`; chỉ cho `WCG_CROSS_SYNC_SET` với allowlist khóa UI (`pine_admin_*`, `pine_deleted_*`, `pine_crawler_*`) + chặn `/token\|auth\|session\|secret\|key/i`; yêu cầu `window.parent !== window && event.source === window.parent`; bỏ `.includes('localhost')` & bỏ `localhost` khỏi CSP production; giữ `COOP: same-origin`. | `src/` hiện có `0` nơi gọi `WCG_CROSS_SYNC_GET`, chỉ có `crossOriginSync.ts:67` gọi `SET` cho khóa cấu hình admin không nhạy cảm. |
| **D2** | `/api/notifications/unsubscribe` (`CRITICAL-02`) | Escape HTML `targetEmail` & `brandName`, bắt buộc `unsubscribe_token` trên cả `GET` & `POST`, **và** thêm nhánh đặc biệt trong `applyHtmlSecurityHeaders` (`html_security_headers.ts`) giữ nguyên `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`. | Bẫy ẩn phát hiện khi soi code: `_worker.ts:431` gọi `applyHtmlSecurityHeaders` ghi đè CSP thành `'unsafe-inline'` trên mọi `text/html` nếu không ngoại lệ hóa route này. |
| **D3** | Google OAuth Pre-ATO (`HIGH-01`) & đặt mật khẩu lần đầu (Phần II `#6`) | Khi `matchedByEmail && Number(member.email_verified) !== 1`: vô hiệu hóa `password_hash` (`oauth_google_disabled_<hex>`), đặt `salt = NULL`, `session_revoked_at = Date.now()`, thu hồi `user_ai_api_keys` & xóa `member_passkeys`; đồng thời sửa `auth/me.ts:486` dùng `hasLocalPassword(member.password_hash)` và trả `googleClientId` runtime từ `turnstile-config.ts`. | Đóng 100% Pre-ATO mà không đụng người dùng đã xác thực email (`email_verified = 1`), và cho phép user Google đặt mật khẩu lần đầu. |
| **D4** | Chuẩn hóa kênh `DIRECT_UNIVERSAL_QR` (`CRITICAL-03`) | Tạo helper SSOT `isDirectSellerPaymentChannel(ch)` & `DIRECT_SELLER_PAYMENT_CHANNELS_SQL` tại `seller_gateway_shared.ts` (đủ 5 kênh: `DIRECT_SEPAY`, `DIRECT_MOMO`, `DIRECT_CRYPTO`, `DIRECT_ALIPAY`, `DIRECT_UNIVERSAL_QR`), vá đồng bộ đủ **8 tệp** (7 tệp báo cáo + tệp bổ sung `functions/api/admin/orders/index.ts:396-407`). | Loại bỏ tận gốc việc quên thêm kênh mới; bổ sung cả `'universal_qr_direct'` & `'direct_universal_qr'` trong `order_status_service.ts`. |
| **D5** | Giỏ hỗn hợp & Voucher Sàn (`CRITICAL-04`) | `finalizeHoldAndSettle` chỉ ghi `HOLD` cho đơn con `payment_channel === 'CORE'`; chặn cổng trực tiếp (`x402-verify`, `verify-sepay`, `settleDirectSepayTransfer`, `settleDirectGatewayOrders`) khi đơn cha có `platform_voucher_code` / `platform_discount_core > 0`; giới hạn `effectivePlatDiscount` theo tổng `co.platform_discount_core` của riêng đơn con đang trả (chỉ fallback `parentPlatDiscount` khi mọi đơn con đều là CORE chưa trả và `childSum === 0`). | Khóa tuyệt đối ghi khống `HOLD` và hoàn tiền âm, đồng thời không làm gãy các fixture test cũ chỉ điền `parent.platform_discount_core`. |
| **D6** | Khóa rút kho Affiliate (`CRITICAL-05`) | Cấm `is_affiliate = 1` / `origin_product_id IS NOT NULL` ở `digital_bundle_service.ts` & `multi.ts`; đưa `reserveBatch` chạy **trước** `UNIVERSAL_QR` trong `gateway-init.ts`; khóa **fail-closed** tại `settleDirectGatewayOrders`, `settleDirectSepayTransfer` & `DELIVER_ORDER` ngoại lệ chỉ khi `isAff && !affDirect.isDirectAffiliate && reservedWholesale <= 0`. | Bảo vệ 100% kho mã Shop Gốc khi Ví Sàn BẬT lẫn trong Combo, đồng thời giữ nguyên 100% chế độ Affiliate trực tiếp `0092` khi Ví Sàn TẮT. |
| **D7** | Bảng BIN VietQR SSOT (`CRITICAL-06`) | Hợp nhất `BANK_BIN_MAP` (đủ 45+ ngân hàng NAPAS VN) tại `marketplace_service.ts`, nhận trực tiếp BIN `^9704\d{2}$`, khớp chính xác trước rồi mới khớp chuỗi con theo thứ tự khóa **dài → ngắn**, trả lỗi `INVALID_VIETQR_BANK` (bỏ mặc định TPBank), và xóa bản sao trùng tại `functions/api/orders/create-qr.ts:67-96`. | Dứt điểm lỗi `SACOMBANK`/`EXIMBANK` → `MBBank` và loại bỏ luôn bản sao trùng tìm thấy ở `orders/create-qr.ts`. |
| **D8** | OpenPix, `UNDERPAID`, `LATE_PAID_REVIEW` & Retry (`CRITICAL-07`, `HIGH-04`) | `OPENPIX` chỉ nhận `COMPLETED` (`OPENPIX:CHARGE_COMPLETED` / `OPENPIX:TRANSACTION_RECEIVED`); CAS `settleUniversalQrIntentAtomic` chấp nhận `status IN ('PENDING','UNDERPAID','MANUAL_REVIEW')`; kẹp `intent.expires_at <= min(child.expires_at)`; chỉ đánh `PAID` khi `settledCount > 0` (hoặc cấp lại mã mới an toàn khi chủ shop chủ động duyệt `LATE_PAID_REVIEW`); webhook retry cho phép chạy lại `settle` nếu `process_result = 'PENDING_SETTLE'`. | Không đổi `CHECK` D1 (`0` migration), giữ nguyên ưu tiên `CURRENCY_MISMATCH`/`GATEWAY_MISMATCH` của Suite `#108`. |
| **D9** | `X402_DIRECT` Replay & Gia hạn theo giờ (`HIGH-02`, Phần II `#17`) | Thêm `eth_getBlockByNumber(receipt.blockNumber, false)` kiểm `blockTimestamp >= orderCreatedSec - 30` (bảo toàn `eth_chainId` + payee); bổ sung hậu tố vi lượng duy nhất theo phiên trong `seller_crypto_payment_sessions` để chống front-run; nối `verifyX402DirectSettlement` vào `settleSubscriptionCycleFromX402Direct` + mở route gia hạn kỳ 2+ (`POST /api/billing/subscriptions/:id/x402-renew`). | Chặn 100% trò dán lại `tx_hash` cũ từ Explorer mà không cần migration D1; cập nhật đồng bộ mock RPC ở Suites `#92` & `#93`. |
| **D10** | SePay Ví Sàn (`HIGH-03`) | Xóa hẳn nhánh quét toàn bảng `members` không tiền tố (`L980-1057`); kiểm khớp `payload.accountNumber` khi `wcg_admin_sepay_v4.accountNumber` đã cấu hình (không làm gãy fixture `A1.5` chưa điền `accountNumber`); đóng nhánh cũ `4c` (chuyển sang `MANUAL_REVIEW` thay vì tự gạch `seller_orders`). | Triệt tiêu cộng nhầm tiền vào tài khoản `username` trùng từ khóa ngân hàng và tránh lệch sổ cái. |
| **D11** | Phân quyền Tài khoản phụ & `VIEW_ORDERS` (`CRITICAL-08`, Phần II `#2`) | Map `VIEW_ORDERS → READ_ONLY` + kiểm `status !== 'SUSPENDED' && !fraud_banned` trên Seller MCP; đặt `requiredRole: 'OWNER'` cho `mcp-endpoint`, bank/wallet (`canViewWallet`), `GET /api/seller/{sepay,momo,crypto,alipay}` + `/transactions`, `seller_saas_service`; `requiredRole: 'MANAGE_STOCK'` cho R2/Trial/Dispute; ẩn `delivered_code` khi thiếu quyền `CODES`/`MANAGE_STOCK` hoặc khi `REFUNDED` + thu hồi `digital_file_grants = 'REVOKED'` khi hoàn tiền; hỗ trợ header `X-Seller-Id` + ưu tiên `seller_subaccounts` khi shop riêng là `is_auto_provisioned = 1 AND status = 'DORMANT'` kèm bộ chọn shop trên `SellerPortalTopbar`. | Vừa đóng 100% lỗ hổng leo thang đặc quyền `VIEW_ORDERS`, vừa giúp nhân viên mới mời đăng nhập vào đúng shop chủ ngay lập tức (giữ `ALL_SELLER_TABS.length === 17`). |
| **D12** | Buyer MCP `create_bundle_direct_order` & HITL (`CRITICAL-09`) — **🔴 Xác nhận chính sách nhỏ** | Áp đủ `scopedSeller`, `min_seller_trust_score`, `evaluateAndSyncSellerMcpTrust`, `evaluateBuyerOrderHitlGate`, hạn mức ngày & giữ mã kho `seller_codes` nguyên tử cho `create_bundle_direct_order`; chuyển `agent_action_approvals.status = 'EXECUTED'` ngay trong `db.batch()` tạo đơn (`0` migration); **coi `daily_spend_limit <= 0` là "bắt buộc duyệt HITL mọi đơn trực tiếp"** (thay vì "không giới hạn"). | Khớp nguyên tắc fail-closed `user_ai_api_service.ts:549`. *(Nếu bạn muốn giữ `0` = không giới hạn, chỉ cần báo lại 1 dòng trước khi chạy Đợt P0.)* |
| **D13** | Device Limit nguyên tử (`0107`), `dev_` collision, `wcg_app_tok_*`, Telegram Admin & Tier-0 (`HIGH-05`) | Chuyển đăng ký thiết bị sang `INSERT ... SELECT ... WHERE (SELECT COUNT(*) ... WHERE is_blocked = 0) < ?` nguyên tử (`0` migration); lưu `X-Device-Id` nội bộ có tiền tố `hdr:` và gỡ `hdr:` khi hiển thị API `/devices` (tương thích 100% khóa cũ & Suite `#107`); áp `isSensitiveSellerPath` đầy đủ (thêm `telegram-bot\|discord-bot\|qr-gateways\|mcp-endpoint\|finance\|apps\|subaccounts`) cho cả `wcg_sk_*`, `wcg_app_tok_*`, `wcg_ai_usr_*`; kiểm `members.status !== 'BANNED'` trên `wcg_sk_*`/`wcg_app_tok_*`; thu hồi `user_ai_api_keys` khi đổi mật khẩu ở `functions/api/auth/me.ts`; che `webhook_secret`/`notify_key` + khóa domain `set_webhook` ở `telegram/admin.ts`; thêm `SELLER_DISCORD_BOT_MANAGE` & `BUNDLE_FULL_OPERATIONS` vào `TIER0_RESTRICTED_SCOPE_LIST` (`26 → 28`). | Đóng đồng bộ cả race condition, giả mạo fallback `dev_<16hex>`, lộ khóa Telegram Admin và quyền Tier-0. |
| **D14** | R2 Digital Delivery (`DIGITAL_ASSETS_BUCKET`, Phần II `#3`) — **🔴 Xác nhận Billing Rule 15** | **Đợt P1:** Sửa 100% code bán file số R2 (`multi.ts`, `stores/[slug]/products.ts`, `pay-core.ts` gọi `prepareIssueDigitalFileGrantStatement`, kiểm quota R2 **trước** `bucket.put`), giữ binding `DIGITAL_ASSETS_BUCKET` tùy chọn (`503` nếu chưa gắn). **KHÔNG tự thêm `[[r2_buckets]]` vào `wrangler.toml`** cho tới khi bạn xác nhận đã bật R2 & tạo bucket trên Cloudflare Dashboard. | Cloudflare R2 dù có 10 GB miễn phí vẫn yêu cầu bật R2 Billing trên Dashboard; thêm `[[r2_buckets]]` vào `wrangler.toml` khi chưa có bucket sẽ làm gãy `wrangler pages deploy` và vi phạm Rule 15. |
| **D15** | Universal QR 8 chuẩn EMVCo, EasySlip/SlipOK & 10 Presets (Phần II `#11–#13`) | Thêm `allowed_currencies` theo từng preset (`LOCAL_KHQR: ['KHR','USD']`, `LOCAL_SWISSQR: ['CHF','EUR']`, giữ `CASSO: ['VND']` bảo toàn Suite `#108`); sửa Pix `01=11`, KHQR Tag `99`, SGQR UEN, UPI `@`, SwissQR QR-IBAN; tách ô Proxy vs Bank Account + bảng mã ngân hàng Thái (`004↔KBANK`, `014↔SCB`...) cho EasySlip/SlipOK; hiển thị số TK/ngân hàng/chủ TK trong `UniversalQrPaymentBox.tsx` cho 10 `CUSTOM_WEBHOOK`; hỗ trợ đủ chữ ký thật (OpenPix RSA/auth, HitPay V2 `id`, Casso V2 `t=,v1=`, CekMutasi `HEADER_TOKEN` + credit, Moota credit, VMQ GET/form, ECPay CheckMacValue, Tpay RS256 JWS, Tochka RS256 JWT) **có giữ nhánh tương thích ngược cho mock Suite `#108`** và cập nhật đồng bộ `d1_billing_guard_service.ts:974-1004`. | Đạt 100% sẵn sàng điền khóa thật ở mọi quốc gia mà vẫn giữ xanh 100% Suite `#108`. |
| **D16** | AI Fallback Model, MCP CORS/202 & đường dẫn `/api/mcp/stores/{slug}` (Phần II `#15`) | Cảnh báo nếu nhập nhầm khóa OpenAI `sk-...` trong Admin AI; nâng `DEFAULT_FALLBACK_GEMINI_MODEL` lên `gemini-3.1-flash-lite` (đồng bộ `AiTraceLogsModal.tsx:195` & test AI Wave 2); MCP trả `202` rỗng cho `notifications/initialized`, thêm `MCP-Protocol-Version` vào CORS, giữ nguyên `R2_FILE`/`REMOTE_MCP` trong `update_product`; sửa `/api/mcp/shop/{slug}` → `/api/mcp/stores/{slug}` đồng bộ trên `agent_protocol_routes.ts` và cả 6 gói `src/locales/packs/storefront-*.json`. | Sửa triệt để đường dẫn MCP riêng từng shop đang trả `404` và tương thích trọn vẹn Claude Desktop / Antigravity / Cursor. |
| **D17** | SSRF, OCR Cap, Shipping GHN/VTP, Web Push VAPID & `MEDIUM` (`HIGH-06`, `#16`, Phần II `#7, #16, #17`) | Thay toàn bộ fetch crawler/icon bằng `ssrf_service.ts` (`isSafeExternalUrl` + `resolveAndValidateHostDns` + `redirect: 'manual'`); khóa OCR tối đa `5` lần/đơn qua `ip_rate_limits` + `validateImageMagicBytes` + `enforceUserApiPaymentGuard`; sửa GHN tra quận/phường động + VTP `/v2/order/createOrderNlp` + đọc header `Token` tại webhook & `d1_billing_guard_service.ts:1007` + hiện `?secret=` trên Admin UI; nối `sendWebPushToMember()` vào chốt đơn & tin nhắn; gắn auth header cho Test PA1 (`admin/suppliers/[id].ts:358`); vá trọn bộ cụm `MEDIUM` (URL protocol guard, resize `480\|800\|1200` + `nosniff`, `pending_manual_code=0`, withdraw split `IN ('PENDING','APPROVED')`, Passkey `authenticatorData`, auth `GET /api/notifications/subscribe`, ẩn `ai_prompt_guidelines`, rate limit AI CSKH). | Đóng kín 100% bề mặt tấn công còn lại và hoàn thiện toàn bộ 18 hạng mục Phần II mà không phát sinh gói npm hay migration D1 mới. |

---

## MỤC 1 — TIÊU CHÍ XONG ĐO ĐƯỢC (`DEFINITION OF DONE`)

1. **Đóng 100% Phần I (`9 CRITICAL`, `6 HIGH`, `1 cụm MEDIUM` = `16/16` mục)** và **sẵn sàng nhập khóa thật 100% cho `18/18` hạng mục Phần II** *(riêng `[[r2_buckets]]` trong `wrangler.toml` chờ xác nhận Rule 15 của bạn)*.
2. **Mỗi Đợt (`P0`, `P1`, `P2`) hoàn tất độc lập đủ chuẩn phát hành:**
   - `node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json` đạt **`10/10 PASS`**, `0` skipped, `DIRTY_FILES = 0`.
   - Thêm 3 bộ kiểm thử hồi quy mới chạy trên **`createProdSchemaD1Harness()`** (khớp 100% `schema/d1_prod_schema.sql`): **Suite `#112`** (Đợt P0), **Suite `#113`** (Đợt P1), **Suite `#114`** (Đợt P2) → nâng tổng lên **`114/114` suites PASS**, `0` fail.
   - `tscPass1 = 0`, `tscPass2 <= 1,222` (`perFileDiffZeroPassed = true`, `0` lỗi TS mới trên mọi file tạo/sửa).
   - `check:rule10 = 0`, `check:i18n = 0/0`, `check:locale-parity = 0` (`6/6` ngôn ngữ), `check:hooks = 0`.
   - Ngân sách tinh gọn: `th-*.js = 648.49 KiB < 650 KiB` (`+0 B` trong `src/locales/*.json`), `AdminApp < 600 KiB`, `dist/_worker.js <= 8.20 MiB` (trần cứng `10.00 MiB`), `src/App.tsx <= 1,500` dòng, `functions/_worker.ts <= 3,600` dòng, `ALL_SELLER_TABS.length === 17`, `leanMatchesDeployExact = true`.
   - Deploy đồng bộ 2 miền (`universal-mall-shop` & `admin-universal-mall`), Live Security Probes **`8/8 PASS`**, Policy Links **`36/36 HTTP 200`**, kiểm chứng trực quan trình duyệt (Desktop `1366×768` & Mobile `390×844`, `/` VI & `/en/` EN, `0px` overflow, `0` lỗi console/mạng, `VISUAL_INSPECTION: PASS`), xoay vòng `CHANGELOG.md` (`<= 20` mục) & `KNOWN_ISSUES.md` (`<= 20` mục / `<= 350` dòng), xuất báo cáo UTF-8 và `git push origin main`.

---

## MỤC 2 — VÙNG CẤM — KHÔNG LÀM (`NON-GOALS`)

- **TUYỆT ĐỐI KHÔNG** sửa mã nguồn sản xuất trong phiên lập kế hoạch này; **KHÔNG** xóa hoặc ghi đè [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md).
- **TUYỆT ĐỐI KHÔNG** đụng tới `13 web code game`, `3 Codegame store`, hoặc `apps/scamer/**`.
- **TUYỆT ĐỐI KHÔNG** tự bật dịch vụ tính phí Cloudflare / không tự thêm `[[r2_buckets]]` vào `wrangler.toml` khi chưa được bạn xác nhận kích hoạt R2 (Rule 15).
- **TUYỆT ĐỐI KHÔNG** cài thêm thư viện `npm` ngoài (`0` dependencies mới).
- **TUYỆT ĐỐI KHÔNG** sửa/xóa dữ liệu thật của gian hàng `Pine Game Store` (`ACTIVE`) hay `minhgu-a33adb` trên D1 live.
- **TUYỆT ĐỐI KHÔNG** thêm bất kỳ khóa mới nào vào tệp gốc `src/locales/{vi,en,zh,th,lo,ru}.json` (mọi khóa mới bắt buộc đặt vào `src/locales/packs/`).
- **TUYỆT ĐỐI KHÔNG** dùng Git phá hủy (`git reset --hard`, `git clean -fd`, `git push --force`), không tự cắt tag `v*` (`npm run release`) và không gắn `[skip ci]` trên commit đẩy cuối.

---

## MỤC 3 — ĐỐI CHIẾU HIỆN TRẠNG THẬT (MÃ NGUỒN, `schema/d1_prod_schema.sql` & LIVE RULE 19)

### 3.1. Kết quả khảo sát chỉ đọc trên Production Live (`Rule 19`, `0` secret đọc ra)
- `GET /api/health` trên cả `universal-mall-shop.pages.dev` (`d1_ms=19`, `kv_ms=6`) và `admin-universal-mall.pages.dev` (`d1_ms=7`, `kv_ms=3`): `200 OK`, `build_id: "7ee4fc42"`.
- `GET /sync-bridge.html`: `200 OK`, xác nhận thiếu header `Cross-Origin-Opener-Policy` (`null`) và `Content-Security-Policy` đang cho phép `http://localhost:* http://127.0.0.1:*` trên production.
- `GET /api/auth/turnstile-config` & `?scope=admin`: trả `{"success":true,"enabled":false,"registerEnabled":false,"adminEnabled":false,"guestLoginEnabled":false}` — **không trả `siteKey` runtime**.
- `wrangler.toml` (`16` dòng): chỉ bind `DB` (`47webdanganh`), `SCAM_SYNC_QUEUE`, `D1_GUARD_KV`; chưa có `[[r2_buckets]]`.

### 3.2. Kết quả đối chiếu 100% mã nguồn hiện tại & các điểm phát hiện bổ sung
- **Phần I (16/16 cụm đã xác minh trực tiếp trên code):** `13` cụm **`CONFIRMED` 100%**, `3` cụm **`PARTIAL`** (do một phần đã được vá sẵn trước đó: `reset-password.ts:511-516` đã thu hồi `user_ai_api_keys`, `wcg_ai_usr_*` đã kiểm `MEMBER_BANNED`, `product-media/[file].ts:123` đã có `nosniff`, `games/upload-icon.ts` đã có `ALLOWED_STORE_HOSTS` nhưng vẫn thiếu `redirect: 'manual'` + `ssrf_service.ts`).
- **6 điểm bổ sung tìm thêm nhờ rà soát trực tiếp (báo cáo cũ chưa liệt kê hết):**
  1. `CRITICAL-02`: Route thật gắn ở `functions/routes/customer_experience_routes.ts:77-81` (không phải `_worker.ts:1915`), và `_worker.ts:431` gọi `applyHtmlSecurityHeaders` ghi đè CSP mọi phản hồi `text/html` → bắt buộc sửa cả `html_security_headers.ts`.
  2. `CRITICAL-03`: Thêm `2` vị trí trong `marketplace_service.ts` (`L1732`, `L1746`) và tệp thứ 8 `functions/api/admin/orders/index.ts:396-407`.
  3. `CRITICAL-06`: Phát hiện bản sao trùng y hệt hàm `getBankBin` bị lỗi `SACOMBANK`/`EXIMBANK` tại `functions/api/orders/create-qr.ts:67-96`.
  4. `CRITICAL-08`: Thêm `functions/api/seller/sepay/transactions.ts:30` cũng đang dùng `requiredRole: 'ANY'` (phải siết thành `'OWNER'`).
  5. `HIGH-05`: Không có tệp `auth/change-password.ts` — luồng đổi mật khẩu nằm ở `functions/api/auth/me.ts:466-618` (nơi cần bổ sung thu hồi `user_ai_api_keys`).
  6. Phần II `#7, #10, #13, #15`: `d1_billing_guard_service.ts:974-1013` cũng phải bổ sung header chữ ký mới (VTP `Token`, OpenPix/Casso/CekMutasi/Tpay/Tochka); `admin/seller-momo/index.ts:358` cũng mắc lỗi truyền `order_id` gốc khi hoàn tiền MoMo; và `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` cần sửa `/api/mcp/shop/{slug}` → `/api/mcp/stores/{slug}` cùng lúc với `agent_protocol_routes.ts`.

---

## MỤC 4 — 3 VÒNG PHẢN BIỆN BẮT BUỘC ĐA GÓC NHÌN (RULE 8)

### Vòng 1 — Kiến Trúc, CSDL D1 `db.batch()`, Phân Quyền & Chống Gãy `111` Bộ Test Hiện Có
1. **Rào vào/ra nguyên tử `db.batch()` (`d1-schema-and-concurrency.md`):**
   - Trong `CRITICAL-09` (chuyển `agent_action_approvals.status = 'EXECUTED'` ngay trong `db.batch()` tạo đơn), phải kẹp rào `SELECT CASE WHEN EXISTS (SELECT 1 FROM agent_action_approvals WHERE id = ? AND status = 'APPROVED' AND expires_at > ?) THEN 1 ELSE json('{"bad_invariant') END` ở đầu batch và bắt regex `|malformed JSON` trong `catch` (`ISSUE-419`), đảm bảo hai yêu cầu gửi song song cùng 1 `approval_id` chỉ có đúng 1 đơn được tạo.
   - Trong `HIGH-05` (giới hạn thiết bị nguyên tử `0107` cho `seller_api_key_devices` & `user_ai_api_devices`), dùng `INSERT INTO ... SELECT ... WHERE (SELECT COUNT(*) FROM ... WHERE key_id = ? AND is_blocked = 0) < ?` và kiểm `res.meta?.changes > 0` ngay sau lệnh thay vì `SELECT` rồi mới `INSERT` (chặn 100% TOCTOU race condition và không đếm oan thiết bị đã bị khóa `is_blocked = 1`).
   - Trong `CRITICAL-05` (Affiliate fail-closed), điều kiện chặn PHẢI viết đúng `isAff && !affDirect.isDirectAffiliate && reservedWholesale <= 0` — tuyệt đối không chặn nhánh `affDirect.isDirectAffiliate === true` (`SUPPLIER_DIRECT` / `RESELLER_DIRECT` khi Ví Sàn TẮT, vốn đã được khóa bởi Suite `#81`).
2. **10 bộ test hiện có CHẮC CHẮN chịu tác động (đã định vị chính xác từng dòng để xử lý chủ động):**
   - `test_post_2460494_auth_csp.ts:628-684` & `test_pr1_security_hardening.ts:584-599`: giữ đúng 1 khối `/sync-bridge*` trong `public/_headers`, `0` inline `<style>` trong `sync-bridge.html`, giữ `https://admin-universal-mall.pages.dev` trong `frame-ancestors`.
   - `test_ch3_x402_webmcp_passkeys.ts:186-274, 355-360`: bổ sung nhánh `eth_getBlockByNumber` (trả `{ timestamp }`) vào `mockRpcConfirming`/`mockRpcFinal` (Đợt P0) và bổ sung `authenticatorData` hợp lệ vào test #5 Passkey (Đợt P2).
   - `test_ch4_4_hourly_agent_billing.ts:166-203`: mở rộng `mockFetch` phục vụ JSON-RPC (`eth_chainId`, `eth_getTransactionReceipt`, `eth_blockNumber`, `eth_getBlockByNumber`) khi nối RPC vào `settleSubscriptionCycleFromX402Direct` (Đợt P0).
   - `test_business_logic_wave1_p0.ts:739-818` (`BL-08`): cập nhật kỳ vọng từ gạch đơn `seller_orders` qua nhánh cũ `4c` sang từ chối/chuyển `MANUAL_REVIEW` (Đợt P0).
   - `test_pr1_security_hardening.ts:377, 455, 469` (`A1.5`/`A1.5b`): chỉ từ chối sai `accountNumber` khi `wcg_admin_sepay_v4.accountNumber` thực sự đã được cấu hình khác rỗng (hoặc cập nhật fixture bổ sung `accountNumber`).
   - `test_admin_and_user_api_rbac.ts:2064-2065`: nâng hằng số kiểm đếm `TIER0_RESTRICTED_SCOPE_LIST.length` từ `26 → 28` khi đưa `SELLER_DISCORD_BOT_MANAGE` & `BUNDLE_FULL_OPERATIONS` vào Tier-0 (Đợt P0).
   - `test_p0_api_key_device_limit_and_mcp.ts:252`: lưu nội bộ `hdr:<id>` trong DB nhưng strip `hdr:` trên JSON trả về của `GET /api/seller/api-keys/:id/devices` và `/api/user/ai-keys/:id/devices` → vừa chặn tuyệt đối giả mạo `dev_<16hex>` vừa giữ xanh 100% assertion `d.device_id === 'windows-desktop-2'`.
   - `test_ch2_mcp_ucp_trust_gate.ts:134-145,283-305` & `test_ch4_3_auto_rfq.ts:103-104,186-195`: cập nhật fixture `daily_spend_limit: 0` → `500000` cho test tự tạo đơn, đồng thời thêm test riêng khẳng định `daily_spend_limit = 0` kích hoạt HITL (Đợt P0).
   - `test_universal_qr_payment_core_v1.ts` (Suite `#108`): giữ khóa `CASSO: ['VND']` nguyên vẹn ở `L809-819` nhờ thiết kế `allowed_currencies` theo từng preset; giữ nhánh tương thích cho mock `MOOTA` (chỉ chặn `DB`/`DEBIT` tường minh), `VMQ` (nhận cả POST JSON lẫn GET query/form), `CASSO` (nhận cả `secure-token` lẫn V2 `t=,v1=`), `HITPAY` (`fields.payment_id || fields.id`) (Đợt P1).
   - `test_ai_production_wave2_rag_tools_routing.ts:865,1027`: cập nhật đồng bộ `gemini-3.1-flash-lite` cùng `AiTraceLogsModal.tsx:195` (Đợt P1).

### Vòng 2 — Trải Nghiệm Thực Tế Khi Chủ Sàn / Chủ Shop Bắt Đầu Điền API Key & Secret Thật (18 Hạng Mục, `1366×768` & `390×844`, 6 Ngôn Ngữ)
1. **Không bao giờ bị "tự khóa cửa" hay "điền khóa mà im lặng":**
   - **Turnstile Admin (`#1`):** `AdminLoginGuard` truyền `<TurnstileWidget scope="admin" />`; `turnstile-config.ts` trả thêm `siteKey` runtime từ `env.TURNSTILE_SITE_KEY || env.VITE_TURNSTILE_SITE_KEY` → chỉ cần bật `ADMIN_TURNSTILE_ENABLED=true` trên Cloudflare là widget hiện ngay, không cần rebuild lại frontend.
   - **Tài khoản phụ (`#2`):** Nhân viên được mời vào shop chủ sẽ tự động mở đúng shop chủ (thay vì kẹt mãi ở shop `DORMANT` trống của chính họ) và thấy bộ chuyển shop gọn trên `SellerPortalTopbar` (không tràn ngang `1366×768` & `390×844`, không tăng số tab Seller `=== 17`).
   - **Seller Pro SaaS 199k (`#4`):** Modal nâng cấp hiển thị đủ Tên ngân hàng, Số tài khoản, Chủ tài khoản, Nội dung `SAASPRO...`, nút Copy 1 chạm và mã VietQR quét thẳng từ app ngân hàng; cron `billing-sweep.ts` tự hạ cấp đúng hạn khi hết kỳ.
   - **Email Broadcast (`#5`) & Google OAuth (`#6`):** Cấu hình `RESEND_API_KEY` / `BREVO` / `SENDGRID` trên Cloudflare Secrets chạy đồng nhất cho cả OTP lẫn Admin Broadcast; người dùng đăng nhập Google thấy nút đặt mật khẩu lần đầu hoạt động ngay mà không bị đòi mật khẩu cũ.
   - **Cổng thanh toán thực tế (`#8–#13`):** Điền khóa Stripe Alipay, Binance Pay v3, OxaPay, NOWPayments (`USDTBEP20 → usdtbsc`), MoMo Refund (`MMRF-...`), EasySlip/SlipOK (2 ô tách biệt Proxy PromptPay & Số TK ngân hàng + ánh xạ `004↔KBANK`...) và 10 `CUSTOM_WEBHOOK` (hộp thanh toán hiển thị rõ số tài khoản + ngân hàng + chủ tài khoản kèm nút Copy trên cả Desktop & Mobile) sẽ nhận tiền và khớp đơn tự động ngay giao dịch đầu tiên.
   - **Bot Telegram/Discord (`#14`), AI/MCP (`#15`), Vận chuyển (`#7`), Web Push (`#16`), PA1/X402 (`#17`):** URL webhook Discord trên Admin hiển thị đúng miền `universal-mall-shop.pages.dev`; Admin Telegram nhận JWT Admin và tự sinh `webhook_secret` nếu bỏ trống; Admin AI báo rõ nếu dán nhầm khóa `sk-...` của OpenAI; GHN không còn lỗi `400` ở 62/63 tỉnh và VTP không còn `401` webhook; Web Push gửi thông báo thật khi có đơn/tin nhắn mới.
2. **An toàn ca biên giao diện (Desktop `1366×768`, Mobile `390×844`, Light/Dark, 6 ngôn ngữ):**
   - Toàn bộ nhãn UI mới (chuyển shop nhân viên, QR/STK Seller Pro SaaS, 2 ô EasySlip/SlipOK, hộp thông tin chuyển khoản 10 `CUSTOM_WEBHOOK`, cảnh báo khóa `sk-...`, gợi ý `?secret=` Admin Shipping) đặt **100% trong `src/locales/packs/{storefront,seller,admin-core,admin-ops}-{vi,en,zh,th,lo,ru}.json`** (đủ 6 ngôn ngữ, đạt `check:i18n = 0/0` & `check:locale-parity = 0`).
   - Mọi thành phần Admin mới dùng cặp lớp sáng/tối tường minh `bg-white dark:bg-slate-900`, `text-slate-900 dark:text-white` (Rule 9).

### Vòng 3 — Chốt Chặn Hậu Vá, Ngân Sách Bundle, Auto-Ratchet & Khả Năng Khôi Phục
1. **Kiểm tra mâu thuẫn chéo giữa Vòng 1 & Vòng 2:**
   - *Mâu thuẫn 1 (Universal QR `d1_billing_guard_service.ts`):* Khi mở thêm định dạng chữ ký cho OpenPix/Casso V2/CekMutasi/ECPay/Tpay/Tochka/VMQ (Đợt P1) và Viettel Post `Token` (Đợt P2), nếu quên cập nhật danh sách header miễn trừ Cầu Dao D1 ở `d1_billing_guard_service.ts:974-1013` thì webhook thật sẽ bị chặn `503` khi Cầu Dao bật → đã gắn bắt buộc cập nhật đồng bộ `d1_billing_guard_service.ts` ngay trong cùng Đợt!
   - *Mâu thuẫn 2 (Phản hồi `R2_FILE` trên `pay-core.ts` & `CRITICAL-08` hoàn tiền):* Đợt P0 thu hồi `digital_file_grants = 'REVOKED'` khi hoàn tiền và Đợt P1 bổ sung cấp `digital_file_grants` trong `pay-core.ts` → cả 2 đều dùng bảng thật `digital_file_grants` (`0099`), không mâu thuẫn và không cần migration.
   - *Mâu thuẫn 3 (Tăng kích thước `dist/_worker.js`):* Hiện tại `_worker.js = 7.20 MiB` (dư `1.00 MiB` so với mức cảnh báo `8.20 MiB` và `2.80 MiB` so với trần cứng `10.00 MiB`). Dự kiến 3 Đợt chỉ cộng thêm tổng cộng **`~35–60 KiB`** (tái dùng `ssrf_service.ts`, `email_service.ts`, `seller_gateway_shared.ts`, không thêm thư viện ngoài) → sau cả 3 Đợt `_worker.js` vẫn ở mức **`~7.25 MiB << 8.20 MiB`**.
   - *Mâu thuẫn 4 (`src/App.tsx <= 1,500`, `functions/_worker.ts <= 3,600`, `th-*.js < 650 KiB`):* Cả 3 Đợt hầu như không thêm dòng vào `src/App.tsx` (`+0` dòng) và giữ `functions/_worker.ts` `<= 3,570` dòng (route gia hạn X402 kỳ 2+ gắn trong `functions/routes/ch5_ch7_routes.ts` hoặc `seller_gateways_routes.ts`); `+0 B` vào `src/locales/*.json` giữ `th-CaTs5ft3.js = 648.49 KiB`.
2. **Cổng TypeScript Auto-Ratchet:** Mọi tệp tạo mới đạt `0` lỗi TS, mọi tệp sửa đổi giữ `errorsAfter <= baselineByFile`, tổng lỗi `<= 1,222` (tiến tới hạ trần nếu giảm thêm).

---

## MỤC 5 — LỘ TRÌNH THỰC THI 3 ĐỢT NGUYÊN TỬ (KÈM LÁT CẮT MẪU, TỆP SỬA & TEST `node:sqlite`)

### ĐỢT P0 — KHẨN CẤP BẢO MẬT (PHIÊN ĐĂNG NHẬP, TIỀN TỆ/ESCROW/AFFILIATE/VIETQR, RBAC & MCP)
- **Thời gian ước lượng:** `45 – 75 phút` · **Migration D1:** `0`
- **Lát cắt mẫu kiểm thử sớm (`Vertical Slice P0-VS`):**
  - Thực hiện trước cụm khóa Phiên (`sync-bridge.html` + `html_security_headers.ts` + `_headers` + `notifications/unsubscribe.ts`) và helper SSOT `isDirectSellerPaymentChannel` (`seller_gateway_shared.ts`), chạy ngay `test_post_2460494_auth_csp.ts`, `test_pr1_security_hardening.ts` và bài test mở đầu của **Suite `#112`** để xác nhận CSP/COOP & helper kênh thanh toán xanh trước khi triển khai trọn Đợt P0.
- **Danh sách tệp sửa chính (`~28` tệp):**
  1. *Nhóm A — Phiên & Xác thực (`CRITICAL-01`, `CRITICAL-02`, `HIGH-01`):*
     - `public/sync-bridge.html`, `public/_headers`, `functions/services/html_security_headers.ts`
     - `functions/api/notifications/unsubscribe.ts`
     - `functions/services/google_auth_service.ts`
  2. *Nhóm B — Tiền tệ, Escrow, Affiliate, VietQR, Universal QR & X402 (`CRITICAL-03..07`, `HIGH-02..04`):*
     - `functions/services/seller_gateway_shared.ts`, `escrow_service.ts`, `marketplace_service.ts`, `order_refund_service.ts`, `pay_core_reaper_service.ts`, `order_status_service.ts`, `functions/api/seller/orders/[id]/resolve-report.ts`, `functions/api/admin/orders/index.ts`
     - `functions/api/seller-orders/multi/[id]/pay-core.ts`, `multi.ts`, `gateway-init.ts`, `x402-verify.ts`, `verify-sepay.ts`
     - `functions/services/digital_bundle_service.ts`, `seller_sepay_service.ts`, `functions/api/seller/sepay/transactions.ts`
     - `functions/api/orders/create-qr.ts` (xóa bản sao `getBankBin`, nhập từ `marketplace_service.ts`)
     - `functions/services/seller_universal_qr_service.ts`, `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`, `functions/api/seller/qr-gateways/[id].ts`
     - `functions/services/seller_crypto_service.ts` (`eth_getBlockByNumber`), `functions/services/billing_service.ts` (`settleSubscriptionCycleFromX402Direct`)
     - `functions/api/webhooks/sepay.ts`
  3. *Nhóm C — RBAC Tài khoản phụ, MCP HITL & Device Limit (`CRITICAL-08`, `CRITICAL-09`, `HIGH-05`):*
     - `functions/routes/mcp_seller_routes.ts`, `functions/api/seller/mcp-endpoint/index.ts`, `functions/api/seller/index.ts`, `functions/api/seller/{momo,crypto,alipay}/{index,transactions}.ts`, `functions/api/seller/orders/[id].ts`, `functions/api/seller/disputes/index.ts`, `functions/api/my-seller-orders.ts`, `functions/api/orders/status.ts`
     - `functions/services/r2_digital_delivery_service.ts`, `product_trial_service.ts`, `contract_sla_service.ts`, `seller_saas_service.ts`
     - `functions/routes/mcp_buyer_routes.ts`, `functions/services/agent_hitl_service.ts`
     - `functions/services/store_api_service.ts`, `user_ai_api_service.ts`, `functions/api/auth/me.ts`, `functions/api/telegram/admin.ts`, `src/shared/tier0Scopes.ts`, `src/shared/apiScopeTiers.ts`
- **Kiểm thử hồi quy mới trên `node:sqlite` (`createProdSchemaD1Harness()`):**
  - Tạo **Suite `#112`** (`scripts/tests/test_security_audit_p0_hardening.ts`, đăng ký `test:security-audit-p0` trong `package.json`), gồm **`10` kịch bản khép kín**:
    1. `/sync-bridge.html` từ chối `evil-localhost.com`, không có `WCG_CROSS_SYNC_GET`, chặn ghi khóa `token`/`auth`/`key`, giữ `COOP: same-origin` & CSP sạch `localhost`.
    2. `/api/notifications/unsubscribe` escape `<script>` trong `email`, giữ header `CSP: default-src 'none'` sau `applyHtmlSecurityHeaders`, và chặn hủy khi thiếu `unsubscribe_token`.
    3. Google OAuth liên kết email `email_verified = 0` vô hiệu hóa `password_hash`, `salt`, `session_revoked_at`, `user_ai_api_keys` & `member_passkeys` cũ.
    4. Đơn `DIRECT_UNIVERSAL_QR` hoàn tất (`COMPLETED`), hoàn tiền & đối soát chuẩn trên cả 8 tệp; không ghi khống `HOLD` trên giỏ hỗn hợp và không trừ trùng Voucher Sàn.
    5. Chặn sản phẩm Affiliate trong `pick_bundle`; chạy `reserveBatch` trước `UNIVERSAL_QR`; fail-closed khi `reservedWholesale === 0` (Ví BẬT) nhưng vẫn chạy chuẩn Affiliate trực tiếp (Ví TẮT).
    6. `getBankBin`: `SACOMBANK === '970403'`, `EXIMBANK === '970431'`, `MB === '970422'`, BIN 6 số hợp lệ giữ nguyên, tên ngân hàng lạ ném `INVALID_VIETQR_BANK`.
    7. `OPENPIX:CHARGE_CREATED` bị bỏ qua (`0đ`); `UNDERPAID` rồi thanh toán đủ → chuyển `PAID` giao mã; `LATE_PAID_REVIEW` chỉ `PAID` khi giao được hàng; retry sau lỗi tạm thời thành công.
    8. `X402_DIRECT` chặn giao dịch có `block.timestamp < order.created_at - 30` và `settleSubscriptionCycleFromX402Direct` từ chối `tx_hash` giả chưa xác nhận trên RPC; `webhooks/sepay.ts` bỏ qua mô tả chứa `username` không tiền tố và chặn lệch `accountNumber`.
    9. `VIEW_ORDERS` chỉ có quyền `READ_ONLY` trên Seller MCP, bị chặn `403` trên `mcp-endpoint`, cổng thanh toán, sao kê, R2/Trial/SaaS, không thấy `bank_account`/`delivered_code`; hoàn tiền thu hồi `digital_file_grants = 'REVOKED'`.
    10. `create_bundle_direct_order` kiểm đủ HITL/trust/spend/giữ chỗ `seller_codes`; `approval_id` chỉ dùng 1 lần (`EXECUTED`); đua `Promise.all` đăng ký thiết bị vượt `max_devices` bị chặn cứng nguyên tử; `X-Device-Id: dev_<16hex>` không trùng fallback; `wcg_app_tok_*` chặn path nhạy cảm & `MEMBER_BANNED`; đổi mật khẩu `/api/auth/me` thu hồi `wcg_ai_usr_*`; Telegram Admin ẩn `webhook_secret`/`notify_key` & khóa domain `set_webhook`; Tier-0 đủ `28` quyền.
  - Cập nhật đồng bộ `7` bộ test cũ chịu tác động trực tiếp (`test_ch3_x402_webmcp_passkeys.ts`, `test_ch4_4_hourly_agent_billing.ts`, `test_business_logic_wave1_p0.ts`, `test_admin_and_user_api_rbac.ts`, `test_ch2_mcp_ucp_trust_gate.ts`, `test_ch4_3_auto_rfq.ts`, `test_pr1_security_hardening.ts`).
- **Chốt Đợt P0:** Chạy 10-gate Clean-Worktree (`112/112` suites) → Deploy đồng bộ 2 miền → Live probes + Visual QA → Cập nhật `CHANGELOG.md`/`KNOWN_ISSUES.md` + báo cáo Đợt P0 → `git push origin main`.

---

### ĐỢT P1 — SẴN SÀNG NHẬP KHÓA THẬT CHO CÁC CỔNG THANH TOÁN, BOT, EMAIL, R2 & TURNSTILE (15/18 HẠNG MỤC PHẦN II)
- **Thời gian ước lượng:** `50 – 80 phút` · **Migration D1:** `0`
- **Lát cắt mẫu kiểm thử sớm (`Vertical Slice P1-VS`):**
  - Thực hiện trước cụm Turnstile Admin (`#1`) + Subaccount ưu tiên qua shop `DORMANT` (`#2`) + sửa 8 chuẩn EMVCo (`#11`), chạy ngay unit test của 3 mảng này trước khi mở rộng sang cụm cổng thanh toán quốc tế & Bot/AI/MCP.
- **Danh sách tệp sửa chính (`~28` tệp + `18` gói locale `packs/`):**
  1. *Hạ tầng Đăng nhập, Subaccount, R2 Code, Seller Pro SaaS & Email (`#1–#6`):*
     - `src/components/TurnstileWidget.tsx`, `src/admin/components/AdminLoginGuard.tsx`, `src/components/AuthModal.tsx`, `functions/api/auth/turnstile-config.ts`, `functions/api/auth/me.ts` (`hasLocalPassword`)
     - `functions/services/store_api_service.ts` (`X-Seller-Id` + ưu tiên `seller_subaccounts` khi shop riêng `DORMANT`), `src/components/seller/SellerPortalApp.tsx`, `SellerPortalTopbar.tsx`
     - `functions/api/seller-orders/multi.ts`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts` (tồn kho `seller_product_releases` + cấp `digital_file_grants`; **giữ `wrangler.toml` nguyên vẹn theo Rule 15**)
     - `functions/services/seller_saas_service.ts`, `functions/api/cron/billing-sweep.ts` (`downgradeExpiredProSellers`), `src/components/seller/SellerSaasProCard.tsx`
     - `functions/api/admin/notifications/broadcast.ts`, `functions/api/notifications/send.ts` (`resolveEmailProviderConfig`)
  2. *Cổng Thanh Toán Quốc Tế & Universal QR (`#8–#13`):*
     - `functions/services/seller_alipay_service.ts` (`payment_intent_data[metadata][order_ref]` + `seller_id`)
     - `functions/services/seller_crypto_service.ts` (`BINANCE_PAY` `goodsDetails`, `OXAPAY` `api_key`, `NOWPAYMENTS` `USDTBEP20 → usdtbsc`), `functions/api/webhooks/crypto/seller/[sellerId].ts` (`returnCode: "SUCCESS", returnMessage: null`)
     - `functions/api/seller/momo/transactions.ts` & `functions/api/admin/seller-momo/index.ts` (mã `MMRF-...` duy nhất khi hoàn tiền)
     - `functions/services/emvco_qr_builder.ts` (Pix `01=11`, KHQR Tag `99`, SGQR UEN, UPI `@`, SwissQR QR-IBAN), `functions/services/seller_universal_qr_service.ts` (`allowed_currencies` cho KHQR USD / SwissQR EUR, bảng mã ngân hàng Thái `004↔KBANK`..., chữ ký OpenPix/HitPay V2/Casso V2/ECPay/Tpay/Tochka/CekMutasi/Moota/VMQ), `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts` (GET VMQ + form), `functions/services/d1_billing_guard_service.ts:974-1004`
     - `src/components/seller/SellerUniversalQrPanel.tsx` (tách Proxy vs Bank Account EasySlip/SlipOK + KHQR/SwissQR currency), `src/components/checkout/UniversalQrPaymentBox.tsx` (hiện thông tin STK/ngân hàng/chủ TK cho 10 `CUSTOM_WEBHOOK`)
  3. *Bot Telegram/Discord & AI/Remote MCP (`#14–#15`):*
     - `functions/services/telegram_service.ts` (`wcg_telegram_config_v1` & `TELEGRAM_ADMIN_CHAT_ID`, tự sinh `webhook_secret`), `functions/api/telegram/manage.ts` (`verifyAdminAuth`), `functions/api/admin/seller-discord-bots/index.ts` (domain chuẩn `https://universal-mall-shop.pages.dev`)
     - `functions/services/gemini_ai_service.ts`, `ai_router_service.ts` (`gemini-3.1-flash-lite` + cảnh báo khóa `sk-...`), `src/admin/components/AiTraceLogsModal.tsx:195`, `functions/services/mcp_rpc_service.ts` (`202` cho `notifications/initialized`, CORS `MCP-Protocol-Version`), `functions/routes/mcp_seller_routes.ts` (giữ `R2_FILE`/`REMOTE_MCP` khi `update_product`), `functions/routes/agent_protocol_routes.ts` (`/api/mcp/stores/{slug}`)
  4. *18 Gói Locale 6 Ngôn Ngữ (`+0 B` trong `src/locales/*.json`):*
     - `src/locales/packs/{storefront,seller,admin-ops}-{vi,en,zh,th,lo,ru}.json` (gồm cả sửa `/api/mcp/stores/{slug}` trong `aiGuideClipboardPrompt` ở 6 gói `storefront-*.json`).
- **Kiểm thử hồi quy mới trên `node:sqlite` (`createProdSchemaD1Harness()`):**
  - Tạo **Suite `#113`** (`scripts/tests/test_pre_activation_p1_gateways_and_config.ts`, đăng ký `test:pre-activation-p1` trong `package.json`), gồm **`10` kịch bản khép kín**:
    1. `GET /api/auth/turnstile-config?scope=admin` trả đúng `adminEnabled` + `siteKey` & `googleClientId` runtime; `TurnstileWidget` truyền `scope`.
    2. Nhân viên có shop `DORMANT` tự động vào shop chủ qua `seller_subaccounts` & chuyển shop bằng `X-Seller-Id`.
    3. Sản phẩm `R2_FILE` đọc tồn kho từ `seller_product_releases` (không báo `OUT_OF_STOCK`), cấp `digital_file_grants` cả trên `pay-core.ts` lẫn direct gateway.
    4. `POST /api/seller/saas/upgrade` trả đủ ngân hàng/STK/QR chủ sàn & `billing-sweep.ts` gọi `downgradeExpiredProSellers`.
    5. Email `broadcast.ts` & `send.ts` cùng đọc `resolveEmailProviderConfig(env.DB, env)` (hỗ trợ cả D1 `_v1` lẫn Secrets); Google OAuth user đặt mật khẩu lần đầu thành công trên `/api/auth/me`.
    6. Stripe Alipay tạo session có `payment_intent_data[metadata][order_ref]`; Binance Pay v3 có `goodsDetails` & webhook trả `returnCode: "SUCCESS"`; OxaPay xác thực HMAC bằng `api_key`; NOWPayments ánh xạ `USDTBEP20 → usdtbsc`; MoMo Refund sinh `MMRF-...` mới ở cả Seller & Admin.
    7. 8 chuẩn EMVCo chuẩn vector thật (VietQR, PromptPay, Pix `01=11`, KHQR Tag `99` + `USD`, SGQR UEN, UPI `@`, SEPA, SwissQR `EUR` + chặn QR-IBAN `NON`).
    8. EasySlip/SlipOK khớp chéo mã ngân hàng Thái (`"004" === "KBANK"`), không gộp nhầm số ĐT PromptPay vào số TK.
    9. 10 `CUSTOM_WEBHOOK` hiển thị thông tin ngân hàng trong `UniversalQrPaymentBox` + xác thực đúng chữ ký OpenPix/HitPay V2/Casso V2/CekMutasi/Moota/VMQ GET/ECPay/Tpay/Tochka & miễn trừ Cầu Dao D1 tương ứng.
    10. Telegram `getTelegramCredentials` đọc `wcg_telegram_config_v1` & `TELEGRAM_ADMIN_CHAT_ID`, tự sinh `webhook_secret`, `telegram/manage.ts` nhận Admin JWT; Admin Discord dùng domain `universal-mall-shop.pages.dev`; MCP trả `202` cho `notifications/initialized`, giữ `R2_FILE`/`REMOTE_MCP` ở `update_product`, `llms.txt` & `/.well-known/ucp` & 6 gói locale trỏ `/api/mcp/stores/{slug}`.
  - Cập nhật đồng bộ `test_ai_production_wave2_rag_tools_routing.ts:865,1027` (`gemini-3.1-flash-lite`) và bảo toàn 100% `Suite #108`.
- **Chốt Đợt P1:** Chạy 10-gate Clean-Worktree (`113/113` suites) → Deploy đồng bộ 2 miền → Live probes + Visual QA (`1366×768` & `390×844`, `/` VI & `/en/` EN) → Cập nhật tài liệu & `git push origin main`.

---

### ĐỢT P2 — VẬN CHUYỂN GHN/VTP, SSRF, WEB PUSH VAPID, PA1/X402 KỲ 2+ & SIẾT CHẶT MỨC `MEDIUM`
- **Thời gian ước lượng:** `35 – 55 phút` · **Migration D1:** `0`
- **Lát cắt mẫu kiểm thử sớm (`Vertical Slice P2-VS`):**
  - Thực hiện trước cụm SSRF (`crawl-article.ts`, `ingest-upcoming-games.ts`, `games/upload-icon.ts`) + `verify-qr-slip.ts` (OCR cap 5 lần + magic bytes + `enforceUserApiPaymentGuard`), chạy unit test ngay để xác nhận chống IPv6/decimal IP/redirect và chặn đốt quota OCR trước khi hoàn thiện phần còn lại của Đợt P2.
- **Danh sách tệp sửa chính (`~22` tệp + `6` gói `admin-core-*.json` nếu thêm gợi ý `?secret=`):**
  1. *SSRF & Bảo vệ Quota OCR (`HIGH-06`):*
     - `functions/api/crawl-article.ts`, `functions/api/crawler/ingest-upcoming-games.ts`, `functions/api/games/upload-icon.ts` (dùng thống nhất `ssrf_service.ts` + `redirect: 'manual'` + giới hạn byte tải)
     - `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts` (cap `5` lần qua `ip_rate_limits` + `validateImageMagicBytes` + `enforceUserApiPaymentGuard`)
  2. *Vận Chuyển GHN / GHTK / Viettel Post (`Phần II #7`):*
     - `functions/services/shipping_carrier_service.ts` (tra Quận/Phường động cho GHN, dùng `/v2/order/createOrderNlp` cho VTP)
     - `functions/api/webhooks/shipping/[carrier].ts` & `functions/services/d1_billing_guard_service.ts:1005-1013` (đọc header `Token` cho VTP)
     - `src/admin/modules/OrdersModule.tsx` (hiển thị gợi ý gắn `?secret=` cho URL webhook GHN/GHTK)
  3. *Web Push VAPID & PA1 / X402 Kỳ 2+ (`Phần II #16, #17`):*
     - `functions/services/web_push_vapid_service.ts` (thêm `sendWebPushToMember` fail-soft, xóa subscription `404/410`), nối hook vào `seller_gateway_shared.ts`, `pay-core.ts`, `functions/api/messages/_router.ts` (chạy trong `waitUntil`, `0` block phản hồi chính)
     - `functions/api/admin/suppliers/[id].ts:358` (đính kèm header xác thực đã giải mã khi bấm Test PA1)
     - `functions/routes/ch5_ch7_routes.ts` (mở route gia hạn X402 kỳ 2+ `POST /api/billing/subscriptions/:id/x402-renew` gọi `settleSubscriptionCycleFromX402Direct` đã có kiểm RPC thật từ Đợt P0)
  4. *Cụm Siết Chặt Mức `MEDIUM` (`#16`):*
     - Lọc giao thức URL (`^https?://`, `^/[^/]`, `^#`): `src/components/mall/UniversalMallView.tsx:1534`, `src/components/FloatingAnnouncement.tsx:325`, `src/components/NewsDetailModal.tsx:1147`, `functions/services/seller_universal_qr_service.ts` (`checkout_url`/`qr_image_url`)
     - Cố định bậc resize `480 | 800 | 1200` + `X-Content-Type-Options: nosniff`: `functions/api/homepage-images/[file].ts`, `functions/api/product-media/[file].ts`
     - `functions/api/seller/orders/[id].ts` (`pending_manual_code = 0` khi `DELIVER_MANUAL`), `functions/api/seller/finance/withdraw.ts` (`status IN ('PENDING','APPROVED')`), `functions/routes/passkey_routes.ts` (xác thực `authenticatorData` + RP ID hash + UP/AT flags), `functions/api/notifications/subscribe.ts` (yêu cầu đăng nhập trên `GET`), `functions/api/missions/{index,[id]}.ts` (loại `ai_prompt_guidelines` khỏi phản hồi công khai), `functions/services/gemini_ai_service.ts` (rate limit AI CSKH mỗi tài khoản), `functions/services/r2_digital_delivery_service.ts` & `product_trial_service.ts` (kiểm quota R2 **trước** `bucket.put`).
- **Kiểm thử hồi quy mới trên `node:sqlite` (`createProdSchemaD1Harness()`):**
  - Tạo **Suite `#114`** (`scripts/tests/test_security_p2_ssrf_shipping_push_x402.ts`, đăng ký `test:security-p2-hardening` trong `package.json`), gồm **`9` kịch bản khép kín**:
    1. SSRF chặn `[::1]`, `fc00::1`, decimal IP `2130706433`, DNS nội bộ và `302` redirect sang `169.254.169.254` trên `crawl-article`, `ingest-upcoming-games`, `upload-icon`.
    2. `verify-qr-slip.ts` chặn tệp giả magic bytes, chặn `wcg_ai_usr_*` khi `payment_enabled = false`, và trả `429` từ lần thử OCR thứ 6/đơn.
    3. GHN tạo đơn ngoài TP.HCM/Hà Nội không dùng cứng `'20308'`/`1485`; VTP gọi `/v2/order/createOrderNlp` và webhook VTP xác thực qua header `Token` (kể cả khi Cầu Dao D1 đang bật).
    4. `sendWebPushToMember()` gửi payload mã hóa RFC 8291 và tự dọn subscription trả `410`; Test PA1 gửi đúng header auth đã giải mã; `POST /api/billing/subscriptions/:id/x402-renew` gia hạn kỳ 2+ có xác thực RPC thật.
    5. Frontend URL sanitizer chặn `javascript:alert(1)` và `//evil.com`; `seller_universal_qr_service` từ chối `javascript:` trong `checkout_url`/`qr_image_url`.
    6. `homepage-images` & `product-media` chỉ chấp nhận `w ∈ {480, 800, 1200}` và luôn có `X-Content-Type-Options: nosniff`.
    7. `DELIVER_MANUAL` hạ `pending_manual_code = 0`; rút tiền liên tiếp `<= 500 Core` bị chặn bởi `status IN ('PENDING','APPROVED')`.
    8. Passkey đăng ký từ chối thiếu/sai `authenticatorData`; `GET /api/notifications/subscribe` ẩn danh trả `401`; `GET /api/missions` không lộ `ai_prompt_guidelines`.
    9. AI CSKH giới hạn tần suất theo tài khoản; upload R2 vượt quota bị từ chối `413` **trước** khi gọi `bucket.put` (`0` lệnh ghi R2 thừa).
  - Cập nhật đồng bộ `test_ch3_x402_webmcp_passkeys.ts:355-360` (thêm `authenticatorData` mẫu hợp lệ) và xác nhận `test_shipping_carriers_plug_and_play.ts` xanh 100%.
- **Chốt Đợt P2:** Chạy 10-gate Clean-Worktree (`114/114` suites) → Deploy đồng bộ 2 miền → Live probes + Visual QA (`1366×768` & `390×844`, `/` VI & `/en/` EN) → Cập nhật tài liệu & `git push origin main`.

---

## MỤC 6 — PHƯƠNG ÁN HOÀN TÁC (`ROLLBACK`) AN TOÀN CHO TỪNG ĐỢT

Vì cả 3 Đợt đều **`0` Migration D1 phá hủy** (`schema/d1_prod_schema.sql` giữ nguyên `110/110`) và mỗi Đợt đóng gói thành commit sạch độc lập, việc khôi phục trong mọi tình huống chỉ cần 1 lệnh Git không phá hủy (`Zero Destructive Git`):

```bash
# Rollback riêng Đợt bất kỳ (ví dụ <sha_dot_p0>, <sha_dot_p1>, hoặc <sha_dot_p2>):
git revert --no-commit <sha_dot_can_hoan_tac>
git commit -m "revert: rollback security/pre-activation wave <P0|P1|P2>"
# Hoặc Rollback tức thì trong 10 giây về deployment ổn định trước đó (7ee4fc42) trên Cloudflare Pages Dashboard.
```

---

## CÁC ĐIỂM CẦN BẠN XÁC NHẬN TRƯỚC KHI BẮT ĐẦU (CHỈ 2 ĐIỂM NGẮN)

1. **R2 `DIGITAL_ASSETS_BUCKET` (Rule 15 — Billing):** Bạn xác nhận giữ phương án đề cử (Đợt P1 vá 100% code bán file số R2 nhưng **chưa** thêm `[[r2_buckets]]` vào `wrangler.toml` cho tới khi bạn chủ động bật R2 & tạo bucket trên Cloudflare Dashboard), hay bạn đã tạo sẵn bucket R2 rồi và muốn gắn luôn vào `wrangler.toml`?
2. **Thứ tự bắt đầu:** Bạn muốn bắt đầu triển khai **Đợt P0** ngay (khuyến nghị chạy gọn từng Đợt `P0` → báo cáo → `P1` → `P2`), và có đồng ý khóa `daily_spend_limit = 0` trên Khóa AI người mua thành **"bắt buộc duyệt tay HITL"** như Phương án Đề cử D12 không?
