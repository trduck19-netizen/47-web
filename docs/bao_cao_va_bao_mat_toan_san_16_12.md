# Bao Cao Tong Hop 3 Dot Va Bao Mat & Tien Kich Hoat Toan San (`P0 → P1 → P2`, SHA `2b967c6c`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat**: 16/12/2026
- **Ke hoach trien khai**: [`docs/KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md`](KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md) (doi chieu 100% bao cao kiem toan goc [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md) — giu nguyen ven, khong xoa/sua)
- **Chuoi Commit Ma Nguon Da Trien Khai Live**:
  - **Dot P0** (Khan cap `CRITICAL-01..09` & `HIGH-01..05` + Suite `#112`): `b14c209f` (bang chung `fa905014`, bao cao rieng [`docs/bao_cao_va_bao_mat_dot_p0_16_12.md`](bao_cao_va_bao_mat_dot_p0_16_12.md))
  - **Dot P1** (Tien kich hoat `15/18` hang muc Phan II `#1–#6, #8–#15` + Suite `#113`): `ce55cfef` → `f5fd68f2` → `6d818d97` (bang chung `1a835dd1`, bao cao rieng [`docs/bao_cao_va_bao_mat_dot_p1_16_12.md`](bao_cao_va_bao_mat_dot_p1_16_12.md))
  - **Dot P2** (Cung hoa `HIGH-06`, `MEDIUM #16`, CORS global MCP, `#7` GHN/VTP, `#16` Web Push VAPID, `#17` PA1 & X402 renew + Suite `#114`): **`2b967c6c`**
- **Moi truong Production Dang Chay (`X-Build-Id=2b967c6c`)**:
  - **Storefront**: `https://universal-mall-shop.pages.dev` (`https://ca024856.universal-mall-shop.pages.dev`)
  - **Admin Console**: `https://admin-universal-mall.pages.dev` (`https://5f1aee09.admin-universal-mall.pages.dev`)
- **Rang buoc bat bien giu nguyen 100% qua ca 3 Dot**: `0` migration D1 moi (`110/110`), `0` goi `npm` moi, `0` dich vu/binding tra phi Rule 15 (`$0`, `wrangler.toml` giu nguyen ven, chua bat `[[r2_buckets]]`), `+0 B` tren `src/locales/*.json` (`th-CaTs5ft3.js = 648.49 KiB < 650 KiB`), `ALL_SELLER_TABS.length === 17`, `functions/_worker.ts <= 3,600` dong (`3,551`), `src/App.tsx <= 1,500` dong (`1,496`), `Pine Game Store` giu nguyen `ACTIVE`.

---

## 1. Nguyen Nhan Goc Re & Tong Ket Xu Ly 100% Phan I + 18/18 Hang Muc Phan II

### A. Dot P0 (`b14c209f` — 68 tep, Suite `#112` `9/9 PASS`)
- **Nhom A — Phien dang nhap & XSS (`CRITICAL-01`, `HIGH-01`, `HIGH-02`)**: Dong doc trom token `WCG_CROSS_SYNC_GET` + `localhost` trong `public/sync-bridge.html`, bo sung `Cross-Origin-Opener-Policy: same-origin`, chong XSS & khoa token/authed-POST cho `/api/notifications/unsubscribe` (`UNSUBSCRIBE_HTML_CSP`), va vo hieu hoa mat khau/key/passkey cu khi Google OAuth lien ket email chua xac minh.
- **Nhom B — Tai chinh, Escrow, Affiliate, VietQR, Universal QR & X402 (`CRITICAL-02..07`, `HIGH-03..04`)**: Bo sung `'DIRECT_UNIVERSAL_QR'` dong nhat tren 8 phan he giai ngan/hoan tien/reaper; chong tru trung Voucher San & chan Voucher San tren cong truc tiep; cam Affiliate vao Combo & fail-closed von si + `reserveBatch` truoc Universal QR; chuan hoa 45+ BIN NAPAS (`INVALID_VIETQR_BANK`); loc `OPENPIX:CHARGE_COMPLETED`, ho tro `UNDERPAID → PAID`, `PENDING_SETTLE` retry & `allowExpiredRecovery`; kiem tra `eth_getBlockByNumber` (`X402_TX_TOO_OLD`) & gan RPC cho X402 billing cycle; siet doi chieu `accountNumber` + dong nhanh `4c` & xoa Fallback 2 tren `webhooks/sepay.ts`.
- **Nhom C — RBAC Tai khoan phu, MCP/HITL, Gioi han Thiet bi `0107` & Telegram Admin (`CRITICAL-08..09`, `HIGH-05`)**: Khoa leo thang dac quyen `VIEW_ORDERS` tren MCP/cong/R2/code; thu hoi `digital_file_grants = 'REVOKED'` khi hoan tien; dong bo HITL & khoa ma nguyen tu cho `create_bundle_direct_order`; khoa nguyen tu `max_devices` + tien to `hdr:` + chan `INTERACTIVE_SESSION_REQUIRED`; thu hoi `wcg_ai_usr_*` khi doi mat khau; che bi mat & khoa domain Telegram Admin; mo rong Tier-0 len 28 quyen.

### B. Dot P1 (`ce55cfef → f5fd68f2 → 6d818d97` — 55 tep, Suite `#113` `10/10 PASS`)
- Hoan thien **15/18** hang muc Phan II (`#1–#6, #8–#15`): Turnstile Admin `scope="admin"` + `siteKey`/`googleClientId` dong & `AuthModal` (giu `IS_GOOGLE_OAUTH_ENABLED`); `hasLocalPassword()` cho phep tai khoan Google dat mat khau lan dau; nhan vien co shop `DORMANT` cap san tu vao shop `ACTIVE` cua chu + chuyen shop qua `X-Seller-Id`; san pham `R2_FILE` tinh `has_stock` tu `seller_product_releases` & cap `digital_file_grants` nguyen tu tren `pay-core`; Seller Pro SaaS 199k tra huong dan chuyen khoan/VietQR + noi Phase 11 `downgradeExpiredProSellers` vao `billing-sweep.ts`; hop nhat cau hinh Email (Resend/Brevo/SendGrid); sua tron bo Stripe Alipay, OxaPay, NOWPayments, Binance Pay v3, MoMo refund, 8 chuan EMVCo (Pix, KHQR, SGQR, UPI, SwissQR), Thai Slip OCR (`004↔KBANK`, `014↔SCB`), Universal QR webhooks (gom VMQ `GET` co chu ky trong Cau Dao D1), Telegram/Discord Admin, Gemini 3.1 + chan khoa `sk-`, va MCP `202` + `R2_FILE` + `/api/mcp/stores/{slug}`.

### C. Dot P2 (`2b967c6c` — 43 tep, Suite `#114` `9/9 PASS`)
- **`HIGH-06` SSRF 2 lop & Chong lam dung OCR Slip**: Them `safeFetchExternalBytes` (DNS 2 lop + `redirect: 'manual'` + tran dung luong) vao `ssrf_service.ts` va ap cho `crawl-article.ts`, `crawler/ingest-upcoming-games.ts`, `games/upload-icon.ts`; bao ve `verify-qr-slip.ts` bang `enforceUserApiPaymentGuard`, kiem tra magic bytes anh (`400 INVALID_SLIP_IMAGE_MAGIC`) va gioi han 5 lan/intent (`429 SLIP_OCR_ATTEMPT_LIMIT`).
- **CORS Toan Cuc Cho MCP (`functions/_worker.ts:678`, `+0` dong)**: Bo sung `MCP-Protocol-Version, mcp-protocol-version, X-Seller-Id, x-seller-id` vao `Access-Control-Allow-Headers` o nhanh `OPTIONS` toan cuc.
- **Phan II `#7` Van Chuyen GHN / VTP / GHTK**: Tra cuu dong Quan/Phuong tu GHN Master Data (`resolveGhnDistrictAndWard` + hub du phong khop dia ban, xoa ma cung `'20308'`/`1485`) va chuyen tao don VTP sang `/v2/order/createOrderNlp` (`shipping_carrier_service.ts`); chap nhan header `Token` cua VTP tai webhook van chuyen & Cau Dao D1; bo sung goi y `?secret=` cho webhook tren `OrdersModule.tsx` & 6 goi `admin-core-*.json`.
- **Phan II `#16–#17` Web Push VAPID, PA1 Supplier & X402 Gia Han Theo Gio**: Them `sendWebPushToMember` (RFC 8291 + VAPID + tu don subscription `404`/`410`) gan non-blocking vao chot don truc tiep (`seller_gateway_shared.ts`), thanh toan Vi Core (`pay-core.ts`) va tin nhan moi (`messages/_router.ts`); xuat `buildSupplierAuthHeaders` & nap giai ma `encrypted_api_key` rieng trong `POST /api/admin/suppliers/:id/test`; mo `POST /api/billing/subscriptions/:id/x402-renew` goi `settleSubscriptionCycleFromX402Direct` voi xac thuc RPC that.
- **Cung Hoa `MEDIUM #16`**: Tao `src/utils/safeUrl.ts` (`sanitizeSafeNavUrl`) ap cho `UniversalMallView.tsx`, `FloatingAnnouncement.tsx`, `NewsDetailModal.tsx` + `sanitizeUniversalQrExternalUrl` tren `seller_universal_qr_service.ts`; khoa bac resize `{480, 800, 1200}` + `X-Content-Type-Options: nosniff` cho `homepage-images`/`product-media`; ha `pending_manual_code = 0` khi `DELIVER_MANUAL`; siet rut tien `status IN ('PENDING','APPROVED')`; xac thuc `authenticatorData` (RP ID hash + `UP` + `AT`) o dang ky WebAuthn Passkey; yeu cau dang nhap & khoa tu pham vi o `GET /api/notifications/subscribe`; luoc bo `ai_prompt_guidelines` khoi `/api/missions*` khong phai Admin; gioi han toc do AI CSKH theo tai khoan; va kiem tra han muc R2 truoc `bucket.put()`.

---

## 2. Danh Sach Tep Da Sua Trong Dot P2 (`43` tep, `+1,862 / -110`)

- **SSRF, OCR Slip, Global CORS & Shipping (`9` tep)**: `functions/services/ssrf_service.ts`, `functions/api/crawl-article.ts`, `functions/api/crawler/ingest-upcoming-games.ts`, `functions/api/games/upload-icon.ts`, `functions/api/seller-orders/multi/[id]/verify-qr-slip.ts`, `functions/_worker.ts`, `functions/services/shipping_carrier_service.ts`, `functions/api/webhooks/shipping/[carrier].ts`, `functions/services/d1_billing_guard_service.ts`.
- **Web Push, PA1 Supplier, X402 Renew & `MEDIUM #16` Backend (`19` tep)**: `functions/services/web_push_vapid_service.ts`, `functions/services/seller_gateway_shared.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts`, `functions/api/messages/_router.ts`, `functions/services/supplier_connector_service.ts`, `functions/api/admin/suppliers/[id].ts`, `functions/routes/ch5_ch7_routes.ts`, `functions/services/seller_universal_qr_service.ts`, `functions/api/homepage-images/[file].ts`, `functions/api/product-media/[file].ts`, `functions/api/seller/orders/[id].ts`, `functions/api/seller/finance/withdraw.ts`, `functions/services/webauthn_service.ts`, `functions/routes/passkey_routes.ts`, `functions/api/notifications/subscribe.ts`, `functions/api/missions/index.ts`, `functions/api/missions/[id].ts`, `functions/services/gemini_ai_service.ts`, `functions/services/r2_digital_delivery_service.ts`, `functions/services/product_trial_service.ts`.
- **Frontend, 6 Goi Locale & Kiem Thu (`14` tep)**: `src/utils/safeUrl.ts`, `src/components/mall/UniversalMallView.tsx`, `src/components/FloatingAnnouncement.tsx`, `src/components/NewsDetailModal.tsx`, `src/admin/modules/OrdersModule.tsx`, `src/locales/packs/admin-core-{vi,en,zh,th,lo,ru}.json` (`+0 B` trong `src/locales/*.json`), `package.json`, `scripts/tests/test_ch3_x402_webmcp_passkeys.ts`, **`scripts/tests/test_security_p2_ssrf_shipping_push_x402.ts` (Suite `#114`)**.

---

## 3. Bang Chung Kiem Chung Tu Dong Tren Ban Phat Hanh Cuoi (`2b967c6c`)

| Hang muc kiem chung | Ket qua thuc te (trich tu dong) | Tep bang chung UTF-8 trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Release Metrics JSON** | **`leanMatchesDeployExact = true`** | [`docs/release_metrics_2b967c6c.json`](release_metrics_2b967c6c.json) |
| **TypeScript Pass 1 & 2 (Auto-Ratchet)** | Pass 1 = `0`; Pass 2 = **`1,222 <= 1,222`** (`perFileDiffZeroPassed = true`, `121` tep TS doi, giam `-2` so voi `1,224` truoc Dot P0) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Full Regression Suite** | **`114/114` bo PASS** (`589 ✅ + 22 ✓ = 611`, `0` fail; `#112` `9/9`, `#113` `10/10`, `#114` `9/9`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Lean Budgets & Chunks** | `_worker.js = 7.25 MiB (7,606,932 B) <= 8.20 MiB`, `AdminApp-DDNY-UfR.js = 237.28 KiB` (du `362.72 KiB`), `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `dist = 2,654 files (78.47 MiB)` | [`docs/lean_check.log`](lean_check.log) |
| **i18n / Parity / Rule 10 / UTF-8** | `check:i18n = 0/0` (`188/188` IN_SCOPE), `locale-parity = 6,729 × 6`, `rule10 = 0`, `utf8 = 343/343` (gate) & `345/345` (deploy) | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Dual-Pages Deploy & D1** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `D1_MIGRATE_VERIFY_EXIT=0` (`110/110`), `DIST_MANIFEST_VERIFIED=true` (`2,654/2,654`, digest `c1dfe9278c01b539`) | [`docs/deploy_all_2b967c6c.log`](deploy_all_2b967c6c.log) |
| **Live HTTP Security & Policy Probes** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, Sitemap **`14/14`**, Anti-Fake MOIT sach (`X-Build-Id=2b967c6c`) | [`docs/live_security_probes_2b967c6c.log`](live_security_probes_2b967c6c.log), [`docs/live_policy_links_2b967c6c.log`](live_policy_links_2b967c6c.log) |
| **Live Wave P2 Edge Probes** | **`10/10 true`** (`shopHealth200`, `adminHealth200`, `shopBuildId/adminBuildId=2b967c6c`, `corsHasMcpProtocol`, `corsHasXSellerId`, `subscribeGetUnauth401`, `missions200NoGuidelinesLeak`, `x402RenewUnauth401`, `pineStoreActive`) | [`docs/live_wave_p2_probes_2b967c6c.log`](live_wave_p2_probes_2b967c6c.log) |
| **Visual QA Truc Quan (CDP Du Phong)** | **`5/5 PASS`** (`1366×768` & `390×844` `/vi/`, `/en/` + F5 reload + `/admin`: `0px` overflow, `0` anh vo, `0` garbled, `0/0/0` loi) + tham dinh doc lap **`VISUAL_INSPECTION: PASS`** (`5/5` WebP `18.1–65.6 KiB`) | [`docs/visual_qa_2b967c6c.log`](visual_qa_2b967c6c.log), [`docs/visual_evidence/wave_p2_16_12/`](visual_evidence/wave_p2_16_12/) |

> **Ghi chu minh bach (`GEMINI.md §1`)**: Phien hien tai chua ket noi MCP `chrome-devtools`; kiem chung trinh duyet truc quan tren ca 3 Dot (`P0`, `P1`, `P2`) duoc thuc hien bang **Headless Chrome CDP du phong** ket hop kiem dinh hinh anh doc lap tren toan bo anh WebP luu trong repo (`wave_p0_16_12/`, `wave_p1_16_12/`, `wave_p2_16_12/`).

---

## 4. Trang Thai San Sang Nhap Cau Hinh That (`18/18` Hang Muc Phan II)

- **17/18 hang muc da san sang 100% de dien khoa that ngay tren giao dien Admin / Seller / Cloudflare Secrets**: Turnstile Admin & Guest, Google OAuth, Tai khoan phu gian hang (ke ca khi co shop `DORMANT` cap san), Seller Pro SaaS 199k + Cron ha cap, Email (Resend/Brevo/SendGrid), Van chuyen GHN/GHTK/VTP (`?secret=`), Stripe Alipay, Crypto (Binance Pay/OxaPay/NOWPayments/X402), MoMo, 8 chuan EMVCo + Thai Slip OCR + Universal QR Webhooks (ke ca VMQ `GET`), Telegram & Discord Bot, Gemini 3.1 AI & Remote MCP, Web Push VAPID, va PA1 External Supplier.
- **1/18 hang muc co phu thuoc Billing Cloudflare (`#4` R2 Bucket — Rule 15 `$0`)**: Toan bo logic ton kho `R2_FILE`, cap `digital_file_grants` nguyen tu tren `pay-core`, thu hoi `REVOKED` khi hoan tien va kiem tra han muc truoc `bucket.put()` da chay day du va kiem thu qua mock R2; rieng khai bao `[[r2_buckets]]` trong `wrangler.toml` duoc giu nguyen chua bat cung theo Rule 15 (`$0`) cho toi khi chu san kich hoat Cloudflare R2 tren tai khoan Cloudflare.

---

## 5. Khoi Phuc An Toan (`Zero Destructive Git Rollback`)

```bash
# Hoan tac rieng Dot P2 (2b967c6c):
git revert --no-commit 2b967c6c
git commit -m "revert: rollback Wave P2 security & pre-activation hardening"

# Hoac hoan tac ca 3 Dot P2 -> P1 -> P0:
git revert --no-commit 2b967c6c 6d818d97 f5fd68f2 ce55cfef b14c209f
git commit -m "revert: rollback 3-wave security audit & pre-activation hardening"
```
