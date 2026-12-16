# Báo Cáo Triển Khai Đợt P1 — Sẵn Sàng Nhập Khóa Thật 15/18 Hạng Mục Tiền Kích Hoạt (`6d818d97`)

- **Ngày thực hiện**: 16/12/2026
- **Commit mã nguồn**: `ce55cfef` → `f5fd68f2` → `6d818d97` (`DIRTY_FILES=0`, `0` migration D1 mới [`110/110`], `0` gói npm mới, `0` binding trả phí Rule 15 [`$0`, `wrangler.toml` nguyên vẹn])
- **Môi trường triển khai**:
  - Storefront: `https://universal-mall-shop.pages.dev` (`https://931e7f87.universal-mall-shop.pages.dev`, `X-Build-Id=6d818d97`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (`https://fde7716b.admin-universal-mall.pages.dev`, `X-Build-Id=6d818d97`)
- **Tham chiếu kế hoạch**: [`docs/KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md`](KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md) (Đợt P1, Hạng mục Phần II `#1–#6`, `#8–#15`)

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Đợt P1

15/18 hạng mục Phần II trong báo cáo kiểm toán tiền kích hoạt ([`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md)) cần được hoàn thiện đồng bộ ở tầng dịch vụ, webhook và giao diện trước khi quản trị viên và chủ gian hàng điền API Key/Secret thật:
- Turnstile Admin thiếu `scope="admin"` + `siteKey`/`googleClientId` runtime; tài khoản Google OAuth không đặt được mật khẩu lần đầu; nhân viên có shop `DORMANT` cấp sẵn không tự vào được shop `ACTIVE` của chủ;
- Sản phẩm `R2_FILE` báo hết hàng nếu không có `seller_codes` và chưa cấp `digital_file_grants` khi thanh toán Ví Core (`pay-core`);
- Seller Pro SaaS 199k thiếu thông tin chuyển khoản/VietQR ngân hàng và chưa nối cron `downgradeExpiredProSellers`;
- Luồng Broadcast/Send email chưa đọc thống nhất từ `resolveEmailProviderConfig` + thiếu SendGrid;
- Các cổng Stripe Alipay, OxaPay, NOWPayments, Binance Pay v3, MoMo refund, 8 chuẩn EMVCo (Pix, KHQR, SGQR, UPI, SwissQR), Thai Slip OCR (`004↔KBANK`, `014↔SCB`), Universal QR webhooks (OpenPix, HitPay V2, Casso V2, CekMutasi, Moota, ECPay, Tpay, Tochka, VMQ GET), Telegram/Discord Admin, Gemini 3.1 + chống khóa `sk-`, và MCP `202` + `R2_FILE` + `/api/mcp/stores/{slug}` còn tồn đọng lệch định dạng hoặc điểm chặn khi nhập khóa thật.

---

## 2. Danh Sách Tệp Đã Sửa (`55` tệp)

- **Auth, Turnstile, Subaccounts, R2, SaaS & Email (`19` tệp)**:
  `functions/api/auth/turnstile-config.ts`, `src/components/TurnstileWidget.tsx`, `src/admin/components/AdminLoginGuard.tsx`, `src/components/AuthModal.tsx`, `functions/api/auth/me.ts`, `functions/services/store_api_service.ts`, `functions/api/seller/index.ts`, `src/components/seller/SellerPortalApp.tsx`, `src/components/seller/SellerPortalTopbar.tsx`, `src/components/seller/SellerCenterView.tsx`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts`, `functions/services/seller_saas_service.ts`, `src/components/seller/SellerSaasProCard.tsx`, `functions/api/cron/billing-sweep.ts`, `functions/api/notifications/_emailHelper.ts`, `functions/api/admin/notifications/broadcast.ts`, `functions/api/notifications/send.ts`.
- **Cổng Thanh Toán, EMVCo & Universal QR (`11` tệp)**:
  `functions/services/seller_alipay_service.ts`, `functions/services/seller_crypto_service.ts`, `functions/api/webhooks/crypto/seller/[sellerId].ts`, `functions/api/seller/momo/transactions.ts`, `functions/api/admin/seller-momo/index.ts`, `functions/services/emvco_qr_builder.ts`, `functions/services/seller_universal_qr_service.ts`, `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`, `functions/services/d1_billing_guard_service.ts`, `src/components/seller/SellerUniversalQrPanel.tsx`, `src/components/checkout/UniversalQrPaymentBox.tsx`.
- **Telegram, Discord, Gemini, MCP, Locales & Kiểm Thử (`25` tệp)**:
  `functions/services/telegram_service.ts`, `functions/api/telegram/manage.ts`, `functions/api/admin/seller-discord-bots/index.ts`, `functions/services/ai_router_service.ts`, `src/admin/components/AiTraceLogsModal.tsx`, `functions/services/gemini_ai_service.ts`, `functions/services/mcp_rpc_service.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/routes/agent_protocol_routes.ts`, `src/locales/packs/{seller,storefront}-{vi,en,zh,th,lo,ru}.json` (12 gói, `+0 B` trên `src/locales/*.json`), `package.json`, `scripts/tests/test_ai_production_wave2_rag_tools_routing.ts`, `scripts/tests/test_visual_audit_remediation_16_12.ts`, **`scripts/tests/test_pre_activation_p1_gateways_and_config.ts` (Suite `#113`)**.

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trích Xuất Tự Động (`6d818d97`)

| Hạng mục kiểm chứng | Kết quả thực tế | Tệp bằng chứng UTF-8 trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Release Metrics JSON** | `leanMatchesDeployExact = true` | [`docs/release_metrics_6d818d97.json`](release_metrics_6d818d97.json) |
| **TypeScript Pass 1 & 2 (Auto-Ratchet)** | Pass 1 = `0`; Pass 2 = **`1,222 <= 1,222`** (`perFileDiffZeroPassed = true`, `94` tệp TS đổi) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Full Regression Suite** | **`113/113` bộ PASS** (`580 ✅ + 22 ✓ = 602`, `0` fail; Suite `#113` `10/10`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Lean Budgets & Chunks** | `_worker.js = 7.23 MiB <= 8.20 MiB`, `AdminApp-CXMOSp9w.js = 237.25 KiB`, `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `dist = 2,653 files (78.45 MiB)` | [`docs/lean_check.log`](lean_check.log) |
| **i18n / Parity / Rule 10 / UTF-8** | `check:i18n = 0/0`, `locale-parity = 6,729 × 6`, `rule10 = 0`, `utf8 = 341/341` | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Dual-Pages Deploy & D1** | `DEPLOY_ALL_EXIT=0`, `D1_MIGRATE_VERIFY_EXIT=0` (`110/110`), digest `17c48573ae7b7cf1` | [`docs/deploy_all_6d818d97.log`](deploy_all_6d818d97.log) |
| **Live Security & Policy Probes** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, P1 Edge Probes **`9/9 true`** (`X-Build-Id=6d818d97`) | [`docs/live_security_probes_6d818d97.log`](live_security_probes_6d818d97.log), [`docs/live_policy_links_6d818d97.log`](live_policy_links_6d818d97.log), [`docs/live_wave_p1_probes_6d818d97.log`](live_wave_p1_probes_6d818d97.log) |
| **Visual QA Trực Quan (CDP Dự Phòng)** | **`5/5 PASS`** (`1366×768` & `390×844` `/vi/`, `/en/` + F5 + `/admin`) + **`VISUAL_INSPECTION: PASS`** (`5/5` WebP `18.1–65.6 KiB`) | [`docs/visual_qa_6d818d97.log`](visual_qa_6d818d97.log), [`docs/visual_evidence/wave_p1_16_12/`](visual_evidence/wave_p1_16_12/) |

> **Ghi chú minh bạch (`GEMINI.md §1`)**: Phiên hiện tại không gắn kết nối MCP `chrome-devtools`, đã sử dụng Headless Chrome CDP dự phòng kết hợp thẩm định độc lập 5 ảnh WebP. Ghi nhận thêm từ live probe: `OPTIONS /api/mcp/buyer` đang do global CORS của `functions/_worker.ts` trả `204` nên cần bổ sung `MCP-Protocol-Version` và `X-Seller-Id` vào `Access-Control-Allow-Headers` toàn cục ngay trong Đợt P2 kế tiếp.

---

## 4. Commit & Lệnh Khôi Phục (`Rollback`)

- **Commit mã nguồn Đợt P1**: `ce55cfef`, `f5fd68f2`, `6d818d97`
- **Hoàn tác an toàn (Zero Destructive Git)**:
  ```bash
  git revert --no-commit 6d818d97 f5fd68f2 ce55cfef
  git commit -m "revert: rollback Wave P1 pre-activation changes"
  ```
