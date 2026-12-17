# Bao Cao Trien Khai Dot P0 — Va Khan Cap Bao Mat Phien, Tien Te/Escrow/Affiliate/VietQR, Universal QR, X402, SePay, RBAC & MCP (16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Commit ma nguon da trien khai:** `b14c209f` (`b14c209f1be0f6ab4241a130888d3877e8bf8f4f`)
- **Pham vi:** 100% Nhom A, B, C trong Phan I cua [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md) (`CRITICAL-01..09`, `HIGH-01..05`) theo [`docs/KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md`](KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md)
- **Migration D1 moi:** `0` (giu nguyen `110/110` tren [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)) · **Goi npm moi:** `0` · **Rule 15 (`$0`):** `wrangler.toml` nguyen ven (`0` binding tra phi moi) · **`ALL_SELLER_TABS.length === 17`** · **Khong cham `Pine Game Store` / `minhgu-a33adb`**

---

## 1. Nguyen Nhan Goc Re & Cac Diem Da Va Triet De

1. **Nhom A — Bao mat Phien, XSS & Chong Chiem Tai Khoan (`CRITICAL-01`, `CRITICAL-02`, `HIGH-01`):**
   - [`public/sync-bridge.html`](../public/sync-bridge.html), [`public/_headers`](../public/_headers), [`functions/services/html_security_headers.ts`](../functions/services/html_security_headers.ts): Xoa bo hoan toan `WCG_CROSS_SYNC_GET`, thu hep `WCG_CROSS_SYNC_SET` chi cho phep `event.source === window.parent` va cac tien to du lieu khong chua token xac thuc, go toan bo `localhost` khoi `_headers` & `SYNC_BRIDGE_HTML_CSP`, bo sung `Cross-Origin-Opener-Policy: same-origin` va `UNSUBSCRIBE_HTML_CSP` (`default-src 'none'`).
   - [`functions/api/notifications/unsubscribe.ts`](../functions/api/notifications/unsubscribe.ts) & [`src/services/notificationService.ts`](../src/services/notificationService.ts): Escape HTML cho `brandName`/`email`, ap CSP `default-src 'none'`, bat buoc `unsubscribe_token` tren ca `GET` & `POST` (hoac phien dang nhap khop chinh chu tren `POST`).
   - [`functions/services/google_auth_service.ts`](../functions/services/google_auth_service.ts): Khi lien ket email chua xac minh (`email_verified = 0`), vo hieu hoa ngay `password_hash`, xoa `salt`, dat `session_revoked_at`, thu hoi `user_ai_api_keys` va xoa `member_passkeys` cu (chan Pre-ATO).

2. **Nhom B — Tien Te, Escrow, Voucher San, Affiliate, VietQR NAPAS, Universal QR, X402 & SePay (`CRITICAL-03..07`, `HIGH-02..04`):**
   - Dong bo `'DIRECT_UNIVERSAL_QR'` vao SSOT `DIRECT_SELLER_PAYMENT_CHANNELS` (`seller_gateway_shared.ts`) va ca 8 phan he (`escrow_service.ts`, `order_refund_service.ts`, `resolve-report.ts`, `order_status_service.ts`, `pay_core_reaper_service.ts`, `admin/orders/index.ts`, `marketplace_service.ts`, `pay-core.ts`); trong `pay-core.ts` bo qua don con Direct khi ghi `HOLD` va chong tru trung Voucher San tren gio hon hop.
   - Chan cung Voucher San tren cong thanh toan truc tiep (`400 PLATFORM_VOUCHER_CORE_ONLY` tai `seller_gateway_shared.ts`, `x402-verify.ts`, `verify-sepay.ts`, `seller_sepay_service.ts`).
   - Cam dua san pham Affiliate vao Combo `pick_bundle` (`digital_bundle_service.ts`, `multi.ts`); chay `reserveBatch` nguyen tu truoc `createOrReuseUniversalQrIntent` trong `gateway-init.ts` (kem rollback khi loi & kep `orderExpiresAtIso`); fail-closed von si Affiliate tren `seller_gateway_shared.ts`/`seller_sepay_service.ts` va bo sung `buildDirectAffiliateHoldStmts` vao nhanh duyet ngoai le `DELIVER_ORDER` (`seller/sepay/transactions.ts`).
   - Thay bang `BANK_BIN_MAP` & `getBankBin` bang du 45+ ma BIN NAPAS chuan (`marketplace_service.ts`), uu tien BIN 6 so `^9704\d{2}$` → khop chinh xac → tach token tu → chuoi con `>= 4` ky tu dai den ngan → nem `INVALID_VIETQR_BANK` (chan tuyet doi loi `SACOMBANK`/`EXIMBANK → 970422 MB`), xoa ban trung o `orders/create-qr.ts`.
   - Cung hoa Universal QR (`seller_universal_qr_service.ts`, `webhooks/qr/[slug]/seller/[sellerId].ts`, `seller/qr-gateways/[id].ts`): chi ghi nhan su kien OpenPix da thanh toan (`OPENPIX:CHARGE_COMPLETED` / `TRANSACTION_RECEIVED` / `COMPLETED`); cho phep `UNDERPAID → PAID` khi nhan du tien sau do; ghi nhan `PENDING_SETTLE` cho phep retry sau loi mang tam thoi; kiem tra con don con truoc khi CAS `PAID` va ho tro `allowExpiredRecovery` an toan cho `LATE_PAID_REVIEW`.
   - Cung hoa X402 (`seller_crypto_service.ts`, `billing_service.ts`): kiem tra `eth_getBlockByNumber` chan tx co `blockTimestamp < minOrderCreatedSec - 30` (`400 X402_TX_TOO_OLD`) sau buoc doi chieu vi/token/so tien, va buoc `settleSubscriptionCycleFromX402Direct` goi `verifyX402OnChainPaymentRpc` + kiem tra trung `tx_hash` cheo bang.
   - Cung hoa SePay Vi San (`functions/api/webhooks/sepay.ts`): doi chieu bat buoc `accountNumber` khi cau hinh `wcg_admin_sepay_v4.accountNumber`, dong nhanh legacy `4c` (`LEGACY_SELLER_ORDER_CLOSED`), va xoa bo hoan toan Fallback 2 quet toan bang `members` theo chuoi khong tien to.

3. **Nhom C — RBAC Tai Khoan Phu, Buyer/Seller MCP, HITL, Gioi Han Thiet Bi `0107`, Telegram & Tier-0 (`CRITICAL-08`, `CRITICAL-09`, `HIGH-05`):**
   - Anh xa `VIEW_ORDERS → READ_ONLY` va chan shop `SUSPENDED`/`BANNED`/`fraud_banned` tren `mcp_seller_routes.ts`; ep `OWNER` tren `mcp-endpoint`, thong tin ngan hang/vi (`seller/index.ts`), cau hinh/lich su giao dich cac cong (`sepay`, `momo`, `crypto`, `alipay`) va `seller_saas_service.ts`; ep `MANAGE_STOCK` tren `r2_digital_delivery_service.ts`, `product_trial_service.ts`, `contract_sla_service.ts`.
   - An `delivered_code`/`code_encrypted` voi `VIEW_ORDERS`, `READ_ONLY`, Dai ly Affiliate va don `REFUNDED` (`seller/orders/[id].ts`, `seller/disputes/index.ts`, `my-seller-orders.ts`, `orders/status.ts`); hoan tien luon xoa ma va thu hoi `digital_file_grants = 'REVOKED'` (`order_refund_service.ts`, `resolve-report.ts`).
   - Dong bo toan bo chot bao ve (HITL, `scopedSeller`, `min_seller_trust_score`, `max_total_core`, `daily_spend_limit`, giu ma `seller_codes` nguyen tu) cho `create_bundle_direct_order` (`mcp_buyer_routes.ts`), khoa dung 1 lan `agent_action_approvals.status = 'EXECUTED'` trong `db.batch()`, va ap quy tac `daily_spend_limit <= 0` bat buoc HITL (`agent_hitl_service.ts`).
   - Khoa `INSERT ... SELECT ... WHERE COUNT(*) < max_devices` nguyen tu + tien to `hdr:` chong gia mao `dev_<16hex>` (`store_api_service.ts`, `user_ai_api_service.ts`, `seller/api-keys/[id]/devices.ts`, `user/ai-keys/[id]/devices.ts`); mo rong chan duong dan nhay cam + kiem tra chu tai khoan `BANNED`/`SUSPENDED` cho `wcg_sk_*`/`wcg_app_tok_*`/`wcg_ai_usr_*`; thu hoi `user_ai_api_keys` khi doi mat khau (`auth/me.ts`); che `webhook_secret`/`notify_key`, khoa domain HTTPS hop le cho `set_webhook` va sua literal nhay don SQLite tren `telegram/admin.ts` + bao toan secret masked trong `telegram_service.ts`; nang `tier0Scopes.ts` & `apiScopeTiers.ts` len `28` quyen Tier-0 (`SELLER_DISCORD_BOT_MANAGE`, `BUNDLE_FULL_OPERATIONS`).

---

## 2. Kiem Thu & Bang Chung Thuc Te (`b14c209f`)

- **So lieu tong hop may trich xuat:** [`docs/release_metrics_b14c209f.json`](release_metrics_b14c209f.json) & [`docs/release_verification_summary.json`](release_verification_summary.json)
- **Bo test hoi quy moi:** **Suite `#112`** ([`scripts/tests/test_security_audit_p0_hardening.ts`](../scripts/tests/test_security_audit_p0_hardening.ts), `test:security-audit-p0`) — **`9/9` kich ban PASS** tren `createProdSchemaD1Harness()`, cong cap nhat dong bo 8 bo test hien huu.
- **10-Gate Clean-Worktree (`DIRTY_FILES=0`, `10/10` PASS, `0` skipped):**
  - `tscPass1 = 0`, `tscPass2 = 1,222 <= 1,222` (siet giam `1,224 → 1,222`, `deltaVsCurrentBaseline = -379`, `checkedChangedTsFiles = 64`, `perFileDiffZeroPassed = true`)
  - `check:rule10 = 0`, `check:i18n = 0` (`IN_SCOPE 188/188`, toan san `210/210`), `check:locale-parity = 0` (`6,729 × 6`)
  - `AdminApp-_5Jq3T1D.js = 237.05 KiB` (margin `362.95 KiB`), `th-CaTs5ft3.js = 648.49 KiB (< 650 KiB)`, `_worker.js = 7,568,856 B (7.22 MiB <= 8.20 MiB)`, `dist = 2,653 files (78.42 MiB)`, **`leanMatchesDeployExact = true`**
  - `fullTestSuite`: **`112/112` suites PASS (`570 ✅ + 22 ✓ = 592` pass markers, `0` failed)**, `cartRiskBrowser = PASS`, `reportIntegrity = PASS`, `utf8LogGuard = PASS (339/339)`.
- **Deploy Build-Once & Kiem Chung Live ([`docs/deploy_all_b14c209f.log`](deploy_all_b14c209f.log), [`docs/live_security_probes_b14c209f.log`](live_security_probes_b14c209f.log), [`docs/live_policy_links_b14c209f.log`](live_policy_links_b14c209f.log), [`docs/live_wave_p0_probes_b14c209f.log`](live_wave_p0_probes_b14c209f.log)):**
  - `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,653/2,653`, digest `268ac702c60dec0d`), `D1_MIGRATE_VERIFY_EXIT=0` (`110/110`).
  - Shop: `https://b4e78462.universal-mall-shop.pages.dev` (`122` files uploaded, `X-Build-Id=b14c209f`).
  - Admin: `https://981879d8.admin-universal-mall.pages.dev` (`122` files uploaded, `X-Build-Id=b14c209f`).
  - `live_security_probes`: **`8/8 PASS` (`PROBES_FAILED=0`)**; `verify-policy-links`: **`36/36 HTTP 200 OK` (`Failures: 0`)**; live Edge probes Dot P0: **`8/8 true`** (`shopHealth200`, `adminHealth200`, `syncBridgeHasCoop`, `syncBridgeNoGet`, `syncBridgeNoLocalhost`, `unsubEscapedXss`, `unsubStrictCsp`, `unsubTokenlessPost400`).
- **Kiem Chung Truc Quan Trinh Duyet (Headless Chrome CDP fallback theo `GEMINI.md §1` do phien hien tai khong ket noi MCP `chrome-devtools`, [`docs/visual_qa_b14c209f.log`](visual_qa_b14c209f.log)):**
  - **`5/5 PASS`** (Desktop `1366×768` & Mobile `390×844` tren `/vi/` & `/en/` kem F5 reload giu nguyen ngon ngu, va Admin `1366×768`): `overflow=0px`, `brokenImgs=0`, `garbled=0`, `errs=0/0/0`.
  - Tham dinh doc lap tu subagent `research`: **`VISUAL_INSPECTION: PASS`** tren ca `5/5` anh WebP (`18.1–65.6 KiB <= 350 KiB`) tai [`docs/visual_evidence/wave_p0_16_12/`](visual_evidence/wave_p0_16_12/).

---

## 3. Lenh Khoi Phuc (`Rollback`)

```bash
git revert --no-commit b14c209f
```
