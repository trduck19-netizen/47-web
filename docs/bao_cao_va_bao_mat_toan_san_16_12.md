# Báo Cáo Tổng Hợp 3 Đợt Vá Bảo Mật & Tiền Kích Hoạt Toàn Sàn (`P0 → P1 → P2`, SHA `2b967c6c`)

- **Ngày hoàn tất**: 16/12/2026
- **Kế hoạch triển khai**: [`docs/KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md`](KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md) (đối chiếu 100% báo cáo kiểm toán gốc [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md) — giữ nguyên vẹn, không xóa/sửa)
- **Chuỗi Commit Mã Nguồn Đã Triển Khai Live**:
  - **Đợt P0** (Khẩn cấp `CRITICAL-01..09` & `HIGH-01..05` + Suite `#112`): `b14c209f` (bằng chứng `fa905014`, báo cáo riêng [`docs/bao_cao_va_bao_mat_dot_p0_16_12.md`](bao_cao_va_bao_mat_dot_p0_16_12.md))
  - **Đợt P1** (Tiền kích hoạt `15/18` hạng mục Phần II `#1–#6, #8–#15` + Suite `#113`): `ce55cfef` → `f5fd68f2` → `6d818d97` (bằng chứng `1a835dd1`, báo cáo riêng [`docs/bao_cao_va_bao_mat_dot_p1_16_12.md`](bao_cao_va_bao_mat_dot_p1_16_12.md))
  - **Đợt P2** (Cứng hóa `HIGH-06`, `MEDIUM #16`, CORS global MCP, `#7` GHN/VTP, `#16` Web Push VAPID, `#17` PA1 & X402 renew + Suite `#114`): **`2b967c6c`**
- **Môi trường Production Đang Chạy (`X-Build-Id=2b967c6c`)**:
  - **Storefront**: `https://universal-mall-shop.pages.dev` (`https://ca024856.universal-mall-shop.pages.dev`)
  - **Admin Console**: `https://admin-universal-mall.pages.dev` (`https://5f1aee09.admin-universal-mall.pages.dev`)
- **Ràng buộc bất biến giữ nguyên 100% qua cả 3 Đợt**: `0` migration D1 mới (`110/110`), `0` gói `npm` mới, `0` dịch vụ/binding trả phí Rule 15 (`$0`, `wrangler.toml` giữ nguyên vẹn, chưa bật `[[r2_buckets]]`), `+0 B` trên `src/locales/*.json` (`th-CaTs5ft3.js = 648.49 KiB < 650 KiB`), `ALL_SELLER_TABS.length === 17`, `functions/_worker.ts <= 3,600` dòng (`3,551`), `src/App.tsx <= 1,500` dòng (`1,496`), `Pine Game Store` giữ nguyên `ACTIVE`.

---

## 1. Nguyên Nhân Gốc Rễ & Tổng Kết Xử Lý 100% Phần I + 18/18 Hạng Mục Phần II

### A. Đợt P0 (`b14c209f` — 68 tệp, Suite `#112` `9/9 PASS`)
- **Nhóm A — Phiên đăng nhập & XSS (`CRITICAL-01`, `HIGH-01`, `HIGH-02`)**: Đóng đọc trộm token `WCG_CROSS_SYNC_GET` + `localhost` trong `public/sync-bridge.html`, bổ sung `Cross-Origin-Opener-Policy: same-origin`, chống XSS & khóa token/authed-POST cho `/api/notifications/unsubscribe` (`UNSUBSCRIBE_HTML_CSP`), và vô hiệu hóa mật khẩu/key/passkey cũ khi Google OAuth liên kết email chưa xác minh.
- **Nhóm B — Tài chính, Escrow, Affiliate, VietQR, Universal QR & X402 (`CRITICAL-02..07`, `HIGH-03..04`)**: Bổ sung `'DIRECT_UNIVERSAL_QR'` đồng nhất trên 8 phân hệ giải ngân/hoàn tiền/reaper; chống trừ trùng Voucher Sàn & chặn Voucher Sàn trên cổng trực tiếp; cấm Affiliate vào Combo & fail-closed vốn sỉ + `reserveBatch` trước Universal QR; chuẩn hóa 45+ BIN NAPAS (`INVALID_VIETQR_BANK`); lọc `OPENPIX:CHARGE_COMPLETED`, hỗ trợ `UNDERPAID → PAID`, `PENDING_SETTLE` retry & `allowExpiredRecovery`; kiểm tra `eth_getBlockByNumber` (`X402_TX_TOO_OLD`) & gắn RPC cho X402 billing cycle; siết đối chiếu `accountNumber` + đóng nhánh `4c` & xóa Fallback 2 trên `webhooks/sepay.ts`.
- **Nhóm C — RBAC Tài khoản phụ, MCP/HITL, Giới hạn Thiết bị `0107` & Telegram Admin (`CRITICAL-08..09`, `HIGH-05`)**: Khóa leo thang đặc quyền `VIEW_ORDERS` trên MCP/cổng/R2/code; thu hồi `digital_file_grants = 'REVOKED'` khi hoàn tiền; đồng bộ HITL & khóa mã nguyên tử cho `create_bundle_direct_order`; khóa nguyên tử `max_devices` + tiền tố `hdr:` + chặn `INTERACTIVE_SESSION_REQUIRED`; thu hồi `wcg_ai_usr_*` khi đổi mật khẩu; che bí mật & khóa domain Telegram Admin; mở rộng Tier-0 lên 28 quyền.

### B. Đợt P1 (`ce55cfef → f5fd68f2 → 6d818d97` — 55 tệp, Suite `#113` `10/10 PASS`)
- Hoàn thiện **15/18** hạng mục Phần II (`#1–#6, #8–#15`): Turnstile Admin `scope="admin"` + `siteKey`/`googleClientId` động & `AuthModal` (giữ `IS_GOOGLE_OAUTH_ENABLED`); `hasLocalPassword()` cho phép tài khoản Google đặt mật khẩu lần đầu; nhân viên có shop `DORMANT` cấp sẵn tự vào shop `ACTIVE` của chủ + chuyển shop qua `X-Seller-Id`; sản phẩm `R2_FILE` tính `has_stock` từ `seller_product_releases` & cấp `digital_file_grants` nguyên tử trên `pay-core`; Seller Pro SaaS 199k trả hướng dẫn chuyển khoản/VietQR + nối Phase 11 `downgradeExpiredProSellers` vào `billing-sweep.ts`; hợp nhất cấu hình Email (Resend/Brevo/SendGrid); sửa trọn bộ Stripe Alipay, OxaPay, NOWPayments, Binance Pay v3, MoMo refund, 8 chuẩn EMVCo (Pix, KHQR, SGQR, UPI, SwissQR), Thai Slip OCR (`004↔KBANK`, `014↔SCB`), Universal QR webhooks (gồm VMQ `GET` có chữ ký trong Cầu Dao D1), Telegram/Discord Admin, Gemini 3.1 + chặn khóa `sk-`, và MCP `202` + `R2_FILE` + `/api/mcp/stores/{slug}`.

### C. Đợt P2 (`2b967c6c` — 43 tệp, Suite `#114` `9/9 PASS`)
- **`HIGH-06` SSRF 2 lớp & Chống lạm dụng OCR Slip**: Thêm `safeFetchExternalBytes` (DNS 2 lớp + `redirect: 'manual'` + trần dung lượng) vào `ssrf_service.ts` và áp cho `crawl-article.ts`, `crawler/ingest-upcoming-games.ts`, `games/upload-icon.ts`; bảo vệ `verify-qr-slip.ts` bằng `enforceUserApiPaymentGuard`, kiểm tra magic bytes ảnh (`400 INVALID_SLIP_IMAGE_MAGIC`) và giới hạn 5 lần/intent (`429 SLIP_OCR_ATTEMPT_LIMIT`).
- **CORS Toàn Cục Cho MCP (`functions/_worker.ts:678`, `+0` dòng)**: Bổ sung `MCP-Protocol-Version, mcp-protocol-version, X-Seller-Id, x-seller-id` vào `Access-Control-Allow-Headers` ở nhánh `OPTIONS` toàn cục.
- **Phần II `#7` Vận Chuyển GHN / VTP / GHTK**: Tra cứu động Quận/Phường từ GHN Master Data (`resolveGhnDistrictAndWard` + hub dự phòng khớp địa bàn, xóa mã cứng `'20308'`/`1485`) và chuyển tạo đơn VTP sang `/v2/order/createOrderNlp` (`shipping_carrier_service.ts`); chấp nhận header `Token` của VTP tại webhook vận chuyển & Cầu Dao D1; bổ sung gợi ý `?secret=` cho webhook trên `OrdersModule.tsx` & 6 gói `admin-core-*.json`.
- **Phần II `#16–#17` Web Push VAPID, PA1 Supplier & X402 Gia Hạn Theo Giờ**: Thêm `sendWebPushToMember` (RFC 8291 + VAPID + tự dọn subscription `404`/`410`) gắn non-blocking vào chốt đơn trực tiếp (`seller_gateway_shared.ts`), thanh toán Ví Core (`pay-core.ts`) và tin nhắn mới (`messages/_router.ts`); xuất `buildSupplierAuthHeaders` & nạp giải mã `encrypted_api_key` riêng trong `POST /api/admin/suppliers/:id/test`; mở `POST /api/billing/subscriptions/:id/x402-renew` gọi `settleSubscriptionCycleFromX402Direct` với xác thực RPC thật.
- **Cứng Hóa `MEDIUM #16`**: Tạo `src/utils/safeUrl.ts` (`sanitizeSafeNavUrl`) áp cho `UniversalMallView.tsx`, `FloatingAnnouncement.tsx`, `NewsDetailModal.tsx` + `sanitizeUniversalQrExternalUrl` trên `seller_universal_qr_service.ts`; khóa bậc resize `{480, 800, 1200}` + `X-Content-Type-Options: nosniff` cho `homepage-images`/`product-media`; hạ `pending_manual_code = 0` khi `DELIVER_MANUAL`; siết rút tiền `status IN ('PENDING','APPROVED')`; xác thực `authenticatorData` (RP ID hash + `UP` + `AT`) ở đăng ký WebAuthn Passkey; yêu cầu đăng nhập & khóa tự phạm vi ở `GET /api/notifications/subscribe`; lược bỏ `ai_prompt_guidelines` khỏi `/api/missions*` không phải Admin; giới hạn tốc độ AI CSKH theo tài khoản; và kiểm tra hạn mức R2 trước `bucket.put()`.

---

## 2. Danh Sách Tệp Đã Sửa Trong Đợt P2 (`43` tệp, `+1,862 / -110`)

- **SSRF, OCR Slip, Global CORS & Shipping (`9` tệp)**: `functions/services/ssrf_service.ts`, `functions/api/crawl-article.ts`, `functions/api/crawler/ingest-upcoming-games.ts`, `functions/api/games/upload-icon.ts`, `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts`, `functions/_worker.ts`, `functions/services/shipping_carrier_service.ts`, `functions/api/webhooks/shipping/[carrier].ts`, `functions/services/d1_billing_guard_service.ts`.
- **Web Push, PA1 Supplier, X402 Renew & `MEDIUM #16` Backend (`19` tệp)**: `functions/services/web_push_vapid_service.ts`, `functions/services/seller_gateway_shared.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts`, `functions/api/messages/_router.ts`, `functions/services/supplier_connector_service.ts`, `functions/api/admin/suppliers/[id].ts`, `functions/routes/ch5_ch7_routes.ts`, `functions/services/seller_universal_qr_service.ts`, `functions/api/homepage-images/[file].ts`, `functions/api/product-media/[file].ts`, `functions/api/seller/orders/[id].ts`, `functions/api/seller/finance/withdraw.ts`, `functions/services/webauthn_service.ts`, `functions/routes/passkey_routes.ts`, `functions/api/notifications/subscribe.ts`, `functions/api/missions/index.ts`, `functions/api/missions/[id].ts`, `functions/services/gemini_ai_service.ts`, `functions/services/r2_digital_delivery_service.ts`, `functions/services/product_trial_service.ts`.
- **Frontend, 6 Gói Locale & Kiểm Thử (`14` tệp)**: `src/utils/safeUrl.ts`, `src/components/mall/UniversalMallView.tsx`, `src/components/FloatingAnnouncement.tsx`, `src/components/NewsDetailModal.tsx`, `src/admin/modules/OrdersModule.tsx`, `src/locales/packs/admin-core-{vi,en,zh,th,lo,ru}.json` (`+0 B` trong `src/locales/*.json`), `package.json`, `scripts/tests/test_ch3_x402_webmcp_passkeys.ts`, **`scripts/tests/test_security_p2_ssrf_shipping_push_x402.ts` (Suite `#114`)**.

---

## 3. Bằng Chứng Kiểm Chứng Tự Động Trên Bản Phát Hành Cuối (`2b967c6c`)

| Hạng mục kiểm chứng | Kết quả thực tế (trích tự động) | Tệp bằng chứng UTF-8 trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Release Metrics JSON** | **`leanMatchesDeployExact = true`** | [`docs/release_metrics_2b967c6c.json`](release_metrics_2b967c6c.json) |
| **TypeScript Pass 1 & 2 (Auto-Ratchet)** | Pass 1 = `0`; Pass 2 = **`1,222 <= 1,222`** (`perFileDiffZeroPassed = true`, `121` tệp TS đổi, giảm `-2` so với `1,224` trước Đợt P0) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Full Regression Suite** | **`114/114` bộ PASS** (`589 ✅ + 22 ✓ = 611`, `0` fail; `#112` `9/9`, `#113` `10/10`, `#114` `9/9`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Lean Budgets & Chunks** | `_worker.js = 7.25 MiB (7,606,932 B) <= 8.20 MiB`, `AdminApp-DDNY-UfR.js = 237.28 KiB` (dư `362.72 KiB`), `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `dist = 2,654 files (78.47 MiB)` | [`docs/lean_check.log`](lean_check.log) |
| **i18n / Parity / Rule 10 / UTF-8** | `check:i18n = 0/0` (`188/188` IN_SCOPE), `locale-parity = 6,729 × 6`, `rule10 = 0`, `utf8 = 343/343` (gate) & `345/345` (deploy) | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Dual-Pages Deploy & D1** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `D1_MIGRATE_VERIFY_EXIT=0` (`110/110`), `DIST_MANIFEST_VERIFIED=true` (`2,654/2,654`, digest `c1dfe9278c01b539`) | [`docs/deploy_all_2b967c6c.log`](deploy_all_2b967c6c.log) |
| **Live HTTP Security & Policy Probes** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, Sitemap **`14/14`**, Anti-Fake MOIT sạch (`X-Build-Id=2b967c6c`) | [`docs/live_security_probes_2b967c6c.log`](live_security_probes_2b967c6c.log), [`docs/live_policy_links_2b967c6c.log`](live_policy_links_2b967c6c.log) |
| **Live Wave P2 Edge Probes** | **`10/10 true`** (`shopHealth200`, `adminHealth200`, `shopBuildId/adminBuildId=2b967c6c`, `corsHasMcpProtocol`, `corsHasXSellerId`, `subscribeGetUnauth401`, `missions200NoGuidelinesLeak`, `x402RenewUnauth401`, `pineStoreActive`) | [`docs/live_wave_p2_probes_2b967c6c.log`](live_wave_p2_probes_2b967c6c.log) |
| **Visual QA Trực Quan (CDP Dự Phòng)** | **`5/5 PASS`** (`1366×768` & `390×844` `/vi/`, `/en/` + F5 reload + `/admin`: `0px` overflow, `0` ảnh vỡ, `0` garbled, `0/0/0` lỗi) + thẩm định độc lập **`VISUAL_INSPECTION: PASS`** (`5/5` WebP `18.1–65.6 KiB`) | [`docs/visual_qa_2b967c6c.log`](visual_qa_2b967c6c.log), [`docs/visual_evidence/wave_p2_16_12/`](visual_evidence/wave_p2_16_12/) |

> **Ghi chú minh bạch (`GEMINI.md §1`)**: Phiên hiện tại chưa kết nối MCP `chrome-devtools`; kiểm chứng trình duyệt trực quan trên cả 3 Đợt (`P0`, `P1`, `P2`) được thực hiện bằng **Headless Chrome CDP dự phòng** kết hợp kiểm định hình ảnh độc lập trên toàn bộ ảnh WebP lưu trong repo (`wave_p0_16_12/`, `wave_p1_16_12/`, `wave_p2_16_12/`).

---

## 4. Trạng Thái Sẵn Sàng Nhập Cấu Hình Thật (`18/18` Hạng Mục Phần II)

- **17/18 hạng mục đã sẵn sàng 100% để điền khóa thật ngay trên giao diện Admin / Seller / Cloudflare Secrets**: Turnstile Admin & Guest, Google OAuth, Tài khoản phụ gian hàng (kể cả khi có shop `DORMANT` cấp sẵn), Seller Pro SaaS 199k + Cron hạ cấp, Email (Resend/Brevo/SendGrid), Vận chuyển GHN/GHTK/VTP (`?secret=`), Stripe Alipay, Crypto (Binance Pay/OxaPay/NOWPayments/X402), MoMo, 8 chuẩn EMVCo + Thai Slip OCR + Universal QR Webhooks (kể cả VMQ `GET`), Telegram & Discord Bot, Gemini 3.1 AI & Remote MCP, Web Push VAPID, và PA1 External Supplier.
- **1/18 hạng mục có phụ thuộc Billing Cloudflare (`#4` R2 Bucket — Rule 15 `$0`)**: Toàn bộ logic tồn kho `R2_FILE`, cấp `digital_file_grants` nguyên tử trên `pay-core`, thu hồi `REVOKED` khi hoàn tiền và kiểm tra hạn mức trước `bucket.put()` đã chạy đầy đủ và kiểm thử qua mock R2; riêng khai báo `[[r2_buckets]]` trong `wrangler.toml` được giữ nguyên chưa bật cứng theo Rule 15 (`$0`) cho tới khi chủ sàn kích hoạt Cloudflare R2 trên tài khoản Cloudflare.

---

## 5. Khôi Phục An Toàn (`Zero Destructive Git Rollback`)

```bash
# Hoàn tác riêng Đợt P2 (2b967c6c):
git revert --no-commit 2b967c6c
git commit -m "revert: rollback Wave P2 security & pre-activation hardening"

# Hoặc hoàn tác cả 3 Đợt P2 -> P1 -> P0:
git revert --no-commit 2b967c6c 6d818d97 f5fd68f2 ce55cfef b14c209f
git commit -m "revert: rollback 3-wave security audit & pre-activation hardening"
```
