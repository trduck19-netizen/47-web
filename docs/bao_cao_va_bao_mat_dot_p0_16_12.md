# Báo Cáo Triển Khai Đợt P0 — Vá Khẩn Cấp Bảo Mật Phiên, Tiền Tệ/Escrow/Affiliate/VietQR, Universal QR, X402, SePay, RBAC & MCP (16/12/2026)

- **Commit mã nguồn đã triển khai:** `b14c209f` (`b14c209f1be0f6ab4241a130888d3877e8bf8f4f`)
- **Phạm vi:** 100% Nhóm A, B, C trong Phần I của [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md) (`CRITICAL-01..09`, `HIGH-01..05`) theo [`docs/KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md`](KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md)
- **Migration D1 mới:** `0` (giữ nguyên `110/110` trên [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)) · **Gói npm mới:** `0` · **Rule 15 (`$0`):** `wrangler.toml` nguyên vẹn (`0` binding trả phí mới) · **`ALL_SELLER_TABS.length === 17`** · **Không chạm `Pine Game Store` / `minhgu-a33adb`**

---

## 1. Nguyên Nhân Gốc Rễ & Các Điểm Đã Vá Triệt Để

1. **Nhóm A — Bảo mật Phiên, XSS & Chống Chiếm Tài Khoản (`CRITICAL-01`, `CRITICAL-02`, `HIGH-01`):**
   - [`public/sync-bridge.html`](../public/sync-bridge.html), [`public/_headers`](../public/_headers), [`functions/services/html_security_headers.ts`](../functions/services/html_security_headers.ts): Xóa bỏ hoàn toàn `WCG_CROSS_SYNC_GET`, thu hẹp `WCG_CROSS_SYNC_SET` chỉ cho phép `event.source === window.parent` và các tiền tố dữ liệu không chứa token xác thực, gỡ toàn bộ `localhost` khỏi `_headers` & `SYNC_BRIDGE_HTML_CSP`, bổ sung `Cross-Origin-Opener-Policy: same-origin` và `UNSUBSCRIBE_HTML_CSP` (`default-src 'none'`).
   - [`functions/api/notifications/unsubscribe.ts`](../functions/api/notifications/unsubscribe.ts) & [`src/services/notificationService.ts`](../src/services/notificationService.ts): Escape HTML cho `brandName`/`email`, áp CSP `default-src 'none'`, bắt buộc `unsubscribe_token` trên cả `GET` & `POST` (hoặc phiên đăng nhập khớp chính chủ trên `POST`).
   - [`functions/services/google_auth_service.ts`](../functions/services/google_auth_service.ts): Khi liên kết email chưa xác minh (`email_verified = 0`), vô hiệu hóa ngay `password_hash`, xóa `salt`, đặt `session_revoked_at`, thu hồi `user_ai_api_keys` và xóa `member_passkeys` cũ (chặn Pre-ATO).

2. **Nhóm B — Tiền Tệ, Escrow, Voucher Sàn, Affiliate, VietQR NAPAS, Universal QR, X402 & SePay (`CRITICAL-03..07`, `HIGH-02..04`):**
   - Đồng bộ `'DIRECT_UNIVERSAL_QR'` vào SSOT `DIRECT_SELLER_PAYMENT_CHANNELS` (`seller_gateway_shared.ts`) và cả 8 phân hệ (`escrow_service.ts`, `order_refund_service.ts`, `resolve-report.ts`, `order_status_service.ts`, `pay_core_reaper_service.ts`, `admin/orders/index.ts`, `marketplace_service.ts`, `pay-core.ts`); trong `pay-core.ts` bỏ qua đơn con Direct khi ghi `HOLD` và chống trừ trùng Voucher Sàn trên giỏ hỗn hợp.
   - Chặn cứng Voucher Sàn trên cổng thanh toán trực tiếp (`400 PLATFORM_VOUCHER_CORE_ONLY` tại `seller_gateway_shared.ts`, `x402-verify.ts`, `verify-sepay.ts`, `seller_sepay_service.ts`).
   - Cấm đưa sản phẩm Affiliate vào Combo `pick_bundle` (`digital_bundle_service.ts`, `multi.ts`); chạy `reserveBatch` nguyên tử trước `createOrReuseUniversalQrIntent` trong `gateway-init.ts` (kèm rollback khi lỗi & kẹp `orderExpiresAtIso`); fail-closed vốn sỉ Affiliate trên `seller_gateway_shared.ts`/`seller_sepay_service.ts` và bổ sung `buildDirectAffiliateHoldStmts` vào nhánh duyệt ngoại lệ `DELIVER_ORDER` (`seller/sepay/transactions.ts`).
   - Thay bảng `BANK_BIN_MAP` & `getBankBin` bằng đủ 45+ mã BIN NAPAS chuẩn (`marketplace_service.ts`), ưu tiên BIN 6 số `^9704\d{2}$` → khớp chính xác → tách token từ → chuỗi con `>= 4` ký tự dài đến ngắn → ném `INVALID_VIETQR_BANK` (chặn tuyệt đối lỗi `SACOMBANK`/`EXIMBANK → 970422 MB`), xóa bản trùng ở `orders/create-qr.ts`.
   - Cứng hóa Universal QR (`seller_universal_qr_service.ts`, `webhooks/qr/[slug]/seller/[sellerId].ts`, `seller/qr-gateways/[id].ts`): chỉ ghi nhận sự kiện OpenPix đã thanh toán (`OPENPIX:CHARGE_COMPLETED` / `TRANSACTION_RECEIVED` / `COMPLETED`); cho phép `UNDERPAID → PAID` khi nhận đủ tiền sau đó; ghi nhận `PENDING_SETTLE` cho phép retry sau lỗi mạng tạm thời; kiểm tra còn đơn con trước khi CAS `PAID` và hỗ trợ `allowExpiredRecovery` an toàn cho `LATE_PAID_REVIEW`.
   - Cứng hóa X402 (`seller_crypto_service.ts`, `billing_service.ts`): kiểm tra `eth_getBlockByNumber` chặn tx có `blockTimestamp < minOrderCreatedSec - 30` (`400 X402_TX_TOO_OLD`) sau bước đối chiếu ví/token/số tiền, và buộc `settleSubscriptionCycleFromX402Direct` gọi `verifyX402OnChainPaymentRpc` + kiểm tra trùng `tx_hash` chéo bảng.
   - Cứng hóa SePay Ví Sàn (`functions/api/webhooks/sepay.ts`): đối chiếu bắt buộc `accountNumber` khi cấu hình `wcg_admin_sepay_v4.accountNumber`, đóng nhánh legacy `4c` (`LEGACY_SELLER_ORDER_CLOSED`), và xóa bỏ hoàn toàn Fallback 2 quét toàn bảng `members` theo chuỗi không tiền tố.

3. **Nhóm C — RBAC Tài Khoản Phụ, Buyer/Seller MCP, HITL, Giới Hạn Thiết Bị `0107`, Telegram & Tier-0 (`CRITICAL-08`, `CRITICAL-09`, `HIGH-05`):**
   - Ánh xạ `VIEW_ORDERS → READ_ONLY` và chặn shop `SUSPENDED`/`BANNED`/`fraud_banned` trên `mcp_seller_routes.ts`; ép `OWNER` trên `mcp-endpoint`, thông tin ngân hàng/ví (`seller/index.ts`), cấu hình/lịch sử giao dịch các cổng (`sepay`, `momo`, `crypto`, `alipay`) và `seller_saas_service.ts`; ép `MANAGE_STOCK` trên `r2_digital_delivery_service.ts`, `product_trial_service.ts`, `contract_sla_service.ts`.
   - Ẩn `delivered_code`/`code_encrypted` với `VIEW_ORDERS`, `READ_ONLY`, Đại lý Affiliate và đơn `REFUNDED` (`seller/orders/[id].ts`, `seller/disputes/index.ts`, `my-seller-orders.ts`, `orders/status.ts`); hoàn tiền luôn xóa mã và thu hồi `digital_file_grants = 'REVOKED'` (`order_refund_service.ts`, `resolve-report.ts`).
   - Đồng bộ toàn bộ chốt bảo vệ (HITL, `scopedSeller`, `min_seller_trust_score`, `max_total_core`, `daily_spend_limit`, giữ mã `seller_codes` nguyên tử) cho `create_bundle_direct_order` (`mcp_buyer_routes.ts`), khóa dùng 1 lần `agent_action_approvals.status = 'EXECUTED'` trong `db.batch()`, và áp quy tắc `daily_spend_limit <= 0` bắt buộc HITL (`agent_hitl_service.ts`).
   - Khóa `INSERT ... SELECT ... WHERE COUNT(*) < max_devices` nguyên tử + tiền tố `hdr:` chống giả mạo `dev_<16hex>` (`store_api_service.ts`, `user_ai_api_service.ts`, `seller/api-keys/[id]/devices.ts`, `user/ai-keys/[id]/devices.ts`); mở rộng chặn đường dẫn nhạy cảm + kiểm tra chủ tài khoản `BANNED`/`SUSPENDED` cho `wcg_sk_*`/`wcg_app_tok_*`/`wcg_ai_usr_*`; thu hồi `user_ai_api_keys` khi đổi mật khẩu (`auth/me.ts`); che `webhook_secret`/`notify_key`, khóa domain HTTPS hợp lệ cho `set_webhook` và sửa literal nháy đơn SQLite trên `telegram/admin.ts` + bảo toàn secret masked trong `telegram_service.ts`; nâng `tier0Scopes.ts` & `apiScopeTiers.ts` lên `28` quyền Tier-0 (`SELLER_DISCORD_BOT_MANAGE`, `BUNDLE_FULL_OPERATIONS`).

---

## 2. Kiểm Thử & Bằng Chứng Thực Tế (`b14c209f`)

- **Số liệu tổng hợp máy trích xuất:** [`docs/release_metrics_b14c209f.json`](release_metrics_b14c209f.json) & [`docs/release_verification_summary.json`](release_verification_summary.json)
- **Bộ test hồi quy mới:** **Suite `#112`** ([`scripts/tests/test_security_audit_p0_hardening.ts`](../scripts/tests/test_security_audit_p0_hardening.ts), `test:security-audit-p0`) — **`9/9` kịch bản PASS** trên `createProdSchemaD1Harness()`, cộng cập nhật đồng bộ 8 bộ test hiện hữu.
- **10-Gate Clean-Worktree (`DIRTY_FILES=0`, `10/10` PASS, `0` skipped):**
  - `tscPass1 = 0`, `tscPass2 = 1,222 <= 1,222` (siết giảm `1,224 → 1,222`, `deltaVsCurrentBaseline = -379`, `checkedChangedTsFiles = 64`, `perFileDiffZeroPassed = true`)
  - `check:rule10 = 0`, `check:i18n = 0` (`IN_SCOPE 188/188`, toàn sàn `210/210`), `check:locale-parity = 0` (`6,729 × 6`)
  - `AdminApp-_5Jq3T1D.js = 237.05 KiB` (margin `362.95 KiB`), `th-CaTs5ft3.js = 648.49 KiB (< 650 KiB)`, `_worker.js = 7,568,856 B (7.22 MiB <= 8.20 MiB)`, `dist = 2,653 files (78.42 MiB)`, **`leanMatchesDeployExact = true`**
  - `fullTestSuite`: **`112/112` suites PASS (`570 ✅ + 22 ✓ = 592` pass markers, `0` failed)**, `cartRiskBrowser = PASS`, `reportIntegrity = PASS`, `utf8LogGuard = PASS (339/339)`.
- **Deploy Build-Once & Kiểm Chứng Live ([`docs/deploy_all_b14c209f.log`](deploy_all_b14c209f.log), [`docs/live_security_probes_b14c209f.log`](live_security_probes_b14c209f.log), [`docs/live_policy_links_b14c209f.log`](live_policy_links_b14c209f.log), [`docs/live_wave_p0_probes_b14c209f.log`](live_wave_p0_probes_b14c209f.log)):**
  - `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,653/2,653`, digest `268ac702c60dec0d`), `D1_MIGRATE_VERIFY_EXIT=0` (`110/110`).
  - Shop: `https://b4e78462.universal-mall-shop.pages.dev` (`122` files uploaded, `X-Build-Id=b14c209f`).
  - Admin: `https://981879d8.admin-universal-mall.pages.dev` (`122` files uploaded, `X-Build-Id=b14c209f`).
  - `live_security_probes`: **`8/8 PASS` (`PROBES_FAILED=0`)**; `verify-policy-links`: **`36/36 HTTP 200 OK` (`Failures: 0`)**; live Edge probes Đợt P0: **`8/8 true`** (`shopHealth200`, `adminHealth200`, `syncBridgeHasCoop`, `syncBridgeNoGet`, `syncBridgeNoLocalhost`, `unsubEscapedXss`, `unsubStrictCsp`, `unsubTokenlessPost400`).
- **Kiểm Chứng Trực Quan Trình Duyệt (Headless Chrome CDP fallback theo `GEMINI.md §1` do phiên hiện tại không kết nối MCP `chrome-devtools`, [`docs/visual_qa_b14c209f.log`](visual_qa_b14c209f.log)):**
  - **`5/5 PASS`** (Desktop `1366×768` & Mobile `390×844` trên `/vi/` & `/en/` kèm F5 reload giữ nguyên ngôn ngữ, và Admin `1366×768`): `overflow=0px`, `brokenImgs=0`, `garbled=0`, `errs=0/0/0`.
  - Thẩm định độc lập từ subagent `research`: **`VISUAL_INSPECTION: PASS`** trên cả `5/5` ảnh WebP (`18.1–65.6 KiB <= 350 KiB`) tại [`docs/visual_evidence/wave_p0_16_12/`](visual_evidence/wave_p0_16_12/).

---

## 3. Lệnh Khôi Phục (`Rollback`)

```bash
git revert --no-commit b14c209f
```
