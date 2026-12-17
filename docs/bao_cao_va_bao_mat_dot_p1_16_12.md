# Bao Cao Trien Khai Dot P1 — San Sang Nhap Khoa That 15/18 Hang Muc Tien Kich Hoat (`6d818d97`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien**: 16/12/2026
- **Commit ma nguon**: `ce55cfef` → `f5fd68f2` → `6d818d97` (`DIRTY_FILES=0`, `0` migration D1 moi [`110/110`], `0` goi npm moi, `0` binding tra phi Rule 15 [`$0`, `wrangler.toml` nguyen ven])
- **Moi truong trien khai**:
  - Storefront: `https://universal-mall-shop.pages.dev` (`https://931e7f87.universal-mall-shop.pages.dev`, `X-Build-Id=6d818d97`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (`https://fde7716b.admin-universal-mall.pages.dev`, `X-Build-Id=6d818d97`)
- **Tham chieu ke hoach**: [`docs/KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md`](KE_HOACH_VA_BAO_MAT_TOAN_SAN_16_12.md) (Dot P1, Hang muc Phan II `#1–#6`, `#8–#15`)

---

## 1. Nguyen Nhan Goc Re & Pham Vi Dot P1

15/18 hang muc Phan II trong bao cao kiem toan tien kich hoat ([`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md)) can duoc hoan thien dong bo o tang dich vu, webhook va giao dien truoc khi quan tri vien va chu gian hang dien API Key/Secret that:
- Turnstile Admin thieu `scope="admin"` + `siteKey`/`googleClientId` runtime; tai khoan Google OAuth khong dat duoc mat khau lan dau; nhan vien co shop `DORMANT` cap san khong tu vao duoc shop `ACTIVE` cua chu;
- San pham `R2_FILE` bao het hang neu khong co `seller_codes` va chua cap `digital_file_grants` khi thanh toan Vi Core (`pay-core`);
- Seller Pro SaaS 199k thieu thong tin chuyen khoan/VietQR ngan hang va chua noi cron `downgradeExpiredProSellers`;
- Luong Broadcast/Send email chua doc thong nhat tu `resolveEmailProviderConfig` + thieu SendGrid;
- Cac cong Stripe Alipay, OxaPay, NOWPayments, Binance Pay v3, MoMo refund, 8 chuan EMVCo (Pix, KHQR, SGQR, UPI, SwissQR), Thai Slip OCR (`004↔KBANK`, `014↔SCB`), Universal QR webhooks (OpenPix, HitPay V2, Casso V2, CekMutasi, Moota, ECPay, Tpay, Tochka, VMQ GET), Telegram/Discord Admin, Gemini 3.1 + chong khoa `sk-`, va MCP `202` + `R2_FILE` + `/api/mcp/stores/{slug}` con ton dong lech dinh dang hoac diem chan khi nhap khoa that.

---

## 2. Danh Sach Tep Da Sua (`55` tep)

- **Auth, Turnstile, Subaccounts, R2, SaaS & Email (`19` tep)**:
  `functions/api/auth/turnstile-config.ts`, `src/components/TurnstileWidget.tsx`, `src/admin/components/AdminLoginGuard.tsx`, `src/components/AuthModal.tsx`, `functions/api/auth/me.ts`, `functions/services/store_api_service.ts`, `functions/api/seller/index.ts`, `src/components/seller/SellerPortalApp.tsx`, `src/components/seller/SellerPortalTopbar.tsx`, `src/components/seller/SellerCenterView.tsx`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts`, `functions/services/seller_saas_service.ts`, `src/components/seller/SellerSaasProCard.tsx`, `functions/api/cron/billing-sweep.ts`, `functions/api/notifications/_emailHelper.ts`, `functions/api/admin/notifications/broadcast.ts`, `functions/api/notifications/send.ts`.
- **Cong Thanh Toan, EMVCo & Universal QR (`11` tep)**:
  `functions/services/seller_alipay_service.ts`, `functions/services/seller_crypto_service.ts`, `functions/api/webhooks/crypto/seller/[sellerId].ts`, `functions/api/seller/momo/transactions.ts`, `functions/api/admin/seller-momo/index.ts`, `functions/services/emvco_qr_builder.ts`, `functions/services/seller_universal_qr_service.ts`, `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`, `functions/services/d1_billing_guard_service.ts`, `src/components/seller/SellerUniversalQrPanel.tsx`, `src/components/checkout/UniversalQrPaymentBox.tsx`.
- **Telegram, Discord, Gemini, MCP, Locales & Kiem Thu (`25` tep)**:
  `functions/services/telegram_service.ts`, `functions/api/telegram/manage.ts`, `functions/api/admin/seller-discord-bots/index.ts`, `functions/services/ai_router_service.ts`, `src/admin/components/AiTraceLogsModal.tsx`, `functions/services/gemini_ai_service.ts`, `functions/services/mcp_rpc_service.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/routes/agent_protocol_routes.ts`, `src/locales/packs/{seller,storefront}-{vi,en,zh,th,lo,ru}.json` (12 goi, `+0 B` tren `src/locales/*.json`), `package.json`, `scripts/tests/test_ai_production_wave2_rag_tools_routing.ts`, `scripts/tests/test_visual_audit_remediation_16_12.ts`, **`scripts/tests/test_pre_activation_p1_gateways_and_config.ts` (Suite `#113`)**.

---

## 3. Kiem Thu Da Chay & Bang Chung Trich Xuat Tu Dong (`6d818d97`)

| Hang muc kiem chung | Ket qua thuc te | Tep bang chung UTF-8 trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Release Metrics JSON** | `leanMatchesDeployExact = true` | [`docs/release_metrics_6d818d97.json`](release_metrics_6d818d97.json) |
| **TypeScript Pass 1 & 2 (Auto-Ratchet)** | Pass 1 = `0`; Pass 2 = **`1,222 <= 1,222`** (`perFileDiffZeroPassed = true`, `94` tep TS doi) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Full Regression Suite** | **`113/113` bo PASS** (`580 ✅ + 22 ✓ = 602`, `0` fail; Suite `#113` `10/10`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Lean Budgets & Chunks** | `_worker.js = 7.23 MiB <= 8.20 MiB`, `AdminApp-CXMOSp9w.js = 237.25 KiB`, `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `dist = 2,653 files (78.45 MiB)` | [`docs/lean_check.log`](lean_check.log) |
| **i18n / Parity / Rule 10 / UTF-8** | `check:i18n = 0/0`, `locale-parity = 6,729 × 6`, `rule10 = 0`, `utf8 = 341/341` | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Dual-Pages Deploy & D1** | `DEPLOY_ALL_EXIT=0`, `D1_MIGRATE_VERIFY_EXIT=0` (`110/110`), digest `17c48573ae7b7cf1` | [`docs/deploy_all_6d818d97.log`](deploy_all_6d818d97.log) |
| **Live Security & Policy Probes** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, P1 Edge Probes **`9/9 true`** (`X-Build-Id=6d818d97`) | [`docs/live_security_probes_6d818d97.log`](live_security_probes_6d818d97.log), [`docs/live_policy_links_6d818d97.log`](live_policy_links_6d818d97.log), [`docs/live_wave_p1_probes_6d818d97.log`](live_wave_p1_probes_6d818d97.log) |
| **Visual QA Truc Quan (CDP Du Phong)** | **`5/5 PASS`** (`1366×768` & `390×844` `/vi/`, `/en/` + F5 + `/admin`) + **`VISUAL_INSPECTION: PASS`** (`5/5` WebP `18.1–65.6 KiB`) | [`docs/visual_qa_6d818d97.log`](visual_qa_6d818d97.log), [`docs/visual_evidence/wave_p1_16_12/`](visual_evidence/wave_p1_16_12/) |

> **Ghi chu minh bach (`GEMINI.md §1`)**: Phien hien tai khong gan ket noi MCP `chrome-devtools`, da su dung Headless Chrome CDP du phong ket hop tham dinh doc lap 5 anh WebP. Ghi nhan them tu live probe: `OPTIONS /api/mcp/buyer` dang do global CORS cua `functions/_worker.ts` tra `204` nen can bo sung `MCP-Protocol-Version` va `X-Seller-Id` vao `Access-Control-Allow-Headers` toan cuc ngay trong Dot P2 ke tiep.

---

## 4. Commit & Lenh Khoi Phuc (`Rollback`)

- **Commit ma nguon Dot P1**: `ce55cfef`, `f5fd68f2`, `6d818d97`
- **Hoan tac an toan (Zero Destructive Git)**:
  ```bash
  git revert --no-commit 6d818d97 f5fd68f2 ce55cfef
  git commit -m "revert: rollback Wave P1 pre-activation changes"
  ```
