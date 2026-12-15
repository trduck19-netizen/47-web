# Báo Cáo Triển Khai Nhịp 2 (`Chặng 3` → `Đợt 4.5`) — Pine Universal Mall (`70d6200e`)

- **Ngày thực hiện:** `16/12/2026`
- **Code SHA đã xác minh & triển khai Production:** `70d6200e` (`70d6200e091deedea061763f4120ed1036bddd29`, chuỗi commit `33bd486a → da0bc9d0 → 35001611 → 6340f3ff → e002c51f → f40447fb → aa660923 → 8eb64fe9 → 70d6200e`)
- **D1 Production (`47webdanganh`):** `schema_migrations = 98` (đã áp và hậu kiểm sạch `0096`, `0097`, `0098`)
- **Cloudflare Pages Production:**
  - Storefront: `https://universal-mall-shop.pages.dev` (deployment `https://657d99e2.universal-mall-shop.pages.dev`, `X-Build-Id=70d6200e`)
  - Admin Console: `https://admin-universal-mall.pages.dev/admin` (deployment `https://f47c3529.admin-universal-mall.pages.dev`, `X-Build-Id=70d6200e`)
- **Tuân thủ Rule 15 & Bất biến hệ thống:** `$0` chi phí mới (`0` gói npm ngoài, `0` binding Cloudflare trả phí mới), **dừng sạch trước Chặng 5 và Chặng 7 Pha B**, bảo toàn `ALL_SELLER_TABS.length === 17`, `Platform Wallet OFF`, và giữ nguyên gian hàng thật `Pine Game Store` (`ACTIVE`).

---

## 1. Nguyên Nhân Gốc Rễ & Mục Tiêu Triển Khai

Theo lộ trình `docs/MASTER_PLAN_47WEB.md` (bản `v4.4.2 Final Gold Master`), sau khi hoàn tất Nhịp 1 (`39406cd5`), hệ thống cần hoàn thiện trọn vẹn **Nhịp 2 (`Chặng 3` → `Đợt 4.5`)** gồm 6 chặng con:
1. **Chặng 3 (`Mẫu 5`):** Thanh toán P2P Non-Custodial `X402_DIRECT`, WebMCP trên Storefront, Passkeys WebAuthn cho Khách/Seller, `min_seller_trust_score` trên `user_ai_api_keys`, và ngành hàng thứ 12 `agent_consumables`.
2. **Đợt 4.1 (`Mẫu 6A`):** Cổng MCP riêng cho từng gian hàng (`POST /api/mcp/stores/:slug`) cô lập dữ liệu chéo shop ở tầng SQL và quảng bá qua `/stores/:slug/llms.txt` / `/gian-hang/:slug/llms.txt` kèm negative-cache `404` 60s.
3. **Đợt 4.2 (`Mẫu 6B`):** Pre-Delivery Liveness Hook (khóa CAS nguyên tử trước khi gọi mạng, không lộ mã thô, Soft-Quarantine sau 3 mã hỏng) và biên lai giao hàng ký số **ECDSA P-256 (SHA-256)** công khai JWK tại `GET /.well-known/mall-receipt-pubkey.json`.
4. **Đợt 4.3 (`Mẫu 6C`):** Đấu thầu ngược tức thì dưới `50ms` không cần polling (`Standing Sealed-Floor Auto-RFQ`), định giá Vickrey ẩn giá sàn, khử trùng `source_inventory_key` và không khóa kho trước khi tạo đơn thật.
5. **Đợt 4.4 (`Mẫu 6D`):** Thuê tài nguyên số theo giờ (`PREPAID_HOURLY_AGENT`, `< 24h`) với `grace_minutes = 0` (sửa triệt để bẫy `0 || 60` tại 4 vị trí trong `billing_service.ts`), nới cổng chấp nhận Direct SePay hoặc `X402_DIRECT`, nối cầu gia hạn kỳ `#2+` và sự kiện HMAC `agent.provision` / `agent.revoke`.
6. **Đợt 4.5 (`Mẫu 7A` + `Mẫu 7B`):** Cầu nối bảo mật Seller Remote MCP (cổng `443` duy nhất, chặn miền sàn, `redirect: 'manual'`, timeout `4500ms`, trần stream `64 KB`, HMAC 4 thành phần, Circuit Breaker 5 lỗi/5 phút, giao dịch 2 pha CAS D1 trước gọi mạng sau), xuất tệp mẫu `v2.0.1` phục vụ tĩnh CDN (`/templates/seller-mcp-starter.mjs`, `0` Worker invocation) và nhúng thẻ UI vào tab `api_keys` (giữ `17` tab, đủ `6` ngôn ngữ).

**2 sự cố nền phát hiện & xử lý dứt điểm trong quá trình kiểm chứng:**
- Khi tổng suite trong `package.json` `scripts.test` đạt `94` (`93` toán tử `&&`), `cmd.exe` trên Windows tràn ngăn xếp đệ quy (`exitCode=3221226505` / `0xC0000409`) tại lệnh thứ 93 (`e2e-wrangler-messages`). Đã chuyển Gate 7 trong `scripts/run-release-verification.mjs` (`70d6200e`) sang gọi trực tiếp `node scripts/run-smart-tests.mjs --all` (chạy đủ `94/94` suite trực tiếp qua Node, giữ nguyên toàn bộ log chi tiết & pass markers).
- Cập nhật 2 assertion đếm ngành hàng cũ (`11 → 12`) trong `test_multi_industry_seller_10_images.ts` và `test_digital_subsections_en_default_geo_ip.ts` (`8eb64fe9`) tương ứng với việc thêm `agent_consumables`.

---

## 2. Danh Sách Tệp Đã Tạo / Sửa Theo Từng Chặng

| Chặng / Commit | Tệp chính | D1 Migration | Bộ test mới |
| :--- | :--- | :--- | :--- |
| **Chặng 3** (`33bd486a`) | `functions/services/seller_crypto_service.ts`, `functions/api/seller/crypto/{index,test-connection}.ts`, `functions/api/seller-orders/multi/[id]/{gateway-init,x402-verify}.ts`, `functions/routes/seller_gateways_routes.ts`, `functions/services/webauthn_service.ts`, `functions/routes/passkey_routes.ts`, `functions/services/user_ai_api_service.ts`, `functions/api/user/ai-keys/{index,[id]}.ts`, `functions/routes/mcp_buyer_routes.ts`, `functions/_worker.ts`, `src/utils/webMcpRegistration.ts`, `src/components/MarketingNotificationToast.tsx`, `src/App.tsx`, `src/config/sellerIndustries.ts`, `src/data/industryPresets.ts`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/SellerCryptoPanel.tsx`, `src/locales/{vi,en,zh,lo,th,ru}.json` | `0096_ch3_x402_direct_passkeys_trust_v1.sql` (+ `schema/d1_prod_schema.sql` & `verify-and-apply-d1-migrations.mjs`) | Suite `#89` (`scripts/tests/test_ch3_x402_webmcp_passkeys.ts`, `6/6`) |
| **Đợt 4.1** (`da0bc9d0`) | `functions/services/user_ai_api_service.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/routes/mcp_buyer_routes.ts`, `functions/_worker.ts` | — | Suite `#90` (`scripts/tests/test_ch4_1_per_shop_mcp.ts`, `4/4`) |
| **Đợt 4.2** (`35001611`) | `functions/services/receipt_signing_service.ts`, `functions/routes/route_types.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/services/seller_gateway_shared.ts` | — | Suite `#91` (`scripts/tests/test_ch4_2_liveness_and_receipt.ts`, `4/4`) |
| **Đợt 4.3** (`6340f3ff`) | `functions/services/auto_rfq_service.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/routes/mcp_buyer_routes.ts` | `0097_ch4_3_auto_rfq_v1.sql` (+ `schema/d1_prod_schema.sql` & `verify-and-apply-d1-migrations.mjs`) | Suite `#92` (`scripts/tests/test_ch4_3_auto_rfq.ts`, `3/3`) |
| **Đợt 4.4** (`e002c51f`) | `functions/services/supplier_connector_service.ts`, `functions/services/billing_service.ts`, `functions/api/seller/products/{index,[id]}.ts` | — | Suite `#93` (`scripts/tests/test_ch4_4_hourly_agent_billing.ts`, `3/3`) |
| **Đợt 4.5** (`f40447fb`) | `functions/services/seller_remote_mcp_service.ts`, `functions/api/seller/mcp-endpoint/index.ts`, `functions/routes/seller_portal_routes.ts`, `functions/api/seller/products/{index,[id]}.ts`, `functions/services/seller_gateway_shared.ts`, `public/templates/seller-mcp-starter.mjs`, `public/_routes.json`, `public/_headers`, `src/components/seller/SellerRemoteMcpCard.tsx`, `src/components/seller/SellerCenterView.tsx`, `scripts/check-hardcoded-i18n.cjs`, `src/locales/{vi,en,zh,lo,th,ru}.json` | `0098_ch4_5_seller_remote_mcp_v1.sql` (+ `schema/d1_prod_schema.sql` & `verify-and-apply-d1-migrations.mjs`) | Suite `#94` (`scripts/tests/test_ch4_5_seller_remote_mcp.ts`, `4/4`) |
| **Siết TSC & Harness** (`aa660923`, `8eb64fe9`, `70d6200e`) | `scripts/tsc-baseline.json`, `scripts/tests/test_multi_industry_seller_10_images.ts`, `scripts/tests/test_digital_subsections_en_default_geo_ip.ts`, `scripts/run-release-verification.mjs` | — | Toàn bộ `94/94` suites |

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trích Xuất Tự Động (`70d6200e`)

Toàn bộ số liệu dưới đây được trích xuất tự động từ [`docs/release_metrics_70d6200e.json`](release_metrics_70d6200e.json) và [`docs/release_verification_summary.json`](release_verification_summary.json):

| Cổng kiểm chứng | Kết quả thực tế | Tệp bằng chứng trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10` PASS (`0` skipped)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1** (`tsconfig.homepage.json`) | **PASS (`exitCode=0`)** | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **TypeScript Pass 2 & Auto-Ratchet** | **PASS (`1,311 <= 1,311`, giảm `-1` vs `1,312`, `delta=-290` vs `1,601`, `perFileDiffZeroPassed=true`)** | [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/tsc_ratchet_70d6200e.log`](tsc_ratchet_70d6200e.log) |
| **Rule 10 Secret Scanner** | **PASS (`0` leaked secrets)** | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **i18n Hardcode & 6-Locale Parity** | **PASS (`IN_SCOPE 101/101 = 0`, ratchet `3,277/3,277`, `6,625 × 6` ngôn ngữ `vi/en/zh/lo/th/ru`)** | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budgets (`leanMatchesDeployExact=true`)** | **PASS**: `AdminApp-tEFFXT59.js = 257.45 KiB` (dư `342.55 KiB`), `_worker.js = 8,667,513 B` (`8.27 MiB <= 10.00 MB`), `dist = 2,606 files` (`75.49 MiB`) | [`docs/lean_check.log`](lean_check.log) |
| **Full Regression Test Suite** | **`94/94` suites PASS (`512 ✅ + 22 ✓ = 534` pass markers, `0` failed; gồm `#89`–`#94` & 2 Wrangler E2E)** | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & Report Integrity & UTF-8 Log Guard** | **PASS (`cartRiskBrowser=0`, `reportIntegrity=0`, `utf8LogGuard=289/289`, `log_hygiene=294/294`, `hygieneStrict=18`, `failed=0`)** | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log), [`docs/log_hygiene_70d6200e.log`](log_hygiene_70d6200e.log) |

---

## 4. Kết Quả Triển Khai Live & Kiểm Chứng Trực Quan

1. **D1 Remote Migrations (`47webdanganh`) & Dual Cloudflare Pages Deploy ([`docs/deploy_all_70d6200e.log`](deploy_all_70d6200e.log)):**
   - `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,606/2,606 files`, SHA-256 `9565f7e93abd8b5b530781aabad1499f50f6bc116174d9702d5e519a1a6859c3`).
   - `D1_MIGRATE_VERIFY_EXIT=0`: `schema_migrations total=98`, `has_0096=true` (`ch3_0096_tbl=2/2`, `ch3_0096_idx=5/5`), `has_0097=true`, `has_0098=true` (`mcp_0098_tbl=2/2`, `mcp_0098_idx=3/3`).
   - Shop deployed: `https://657d99e2.universal-mall-shop.pages.dev` (`0` new files uploaded, Worker + `_headers` + `_routes.json` updated).
   - Admin deployed: `https://f47c3529.admin-universal-mall.pages.dev` (`139` files uploaded, Worker + `_headers` + `_routes.json` updated). `DEPLOY_ALL_EXIT=0`.
2. **Live Security Probes (`8/8 PASS` — [`docs/live_security_probes_70d6200e.log`](live_security_probes_70d6200e.log)):**
   - `SHOP_X_BUILD_ID=70d6200e`, `ADMIN_X_BUILD_ID=70d6200e`, `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
3. **Live Policy Links, Sitemap & Anti-Fake MOIT Guard (`36/36 HTTP 200` — [`docs/live_policy_links_70d6200e.log`](live_policy_links_70d6200e.log)):**
   - `36/36` routes HTTP `200 OK` (`X-Build-Id=70d6200e`), `/sitemap.xml` đủ `14/14` URL chính sách, `moitStatus="NONE"` sạch `0` logo giả.
4. **Live Nhịp 2 Endpoint Probes (`10/10 PASS` — [`docs/live_nhip2_endpoints_70d6200e.log`](live_nhip2_endpoints_70d6200e.log)):**
   - `/api/health`: `HTTP 200` (`X-Build-Id=70d6200e`)
   - `/api/sync-lite`: `HTTP 200`, `48,839 B` (`47.7 KiB`, `71ms`)
   - `/.well-known/ucp`: `HTTP 200` (`1,715 B`)
   - `/.well-known/mall-receipt-pubkey.json`: `HTTP 200`, `algorithm=ES256`, `0` lộ khóa riêng `d`
   - `/templates/seller-mcp-starter.mjs`: `HTTP 200`, `24,782 B`, `Content-Disposition: attachment`, `x-build-id=none` (phục vụ thẳng từ Cloudflare CDN, `0` Worker invocation)
   - `POST /api/mcp/stores/pine-game-store` (chưa đăng nhập): `HTTP 401` (`ISSUE-424`, không chạm dữ liệu `Pine Game Store`)
   - `GET /stores/nonexistent-nhip2-probe-404/llms.txt`: `HTTP 404` kèm `Cache-Control: public, max-age=60, s-maxage=60`
   - `POST /api/auth/passkey/login/options`: `HTTP 200` trả `options.challenge` & `options.rpId="universal-mall-shop.pages.dev"`
   - `GET /api/seller/mcp-endpoint` (chưa đăng nhập): `HTTP 401` (`ISSUE-424`)
   - `GET https://admin-universal-mall.pages.dev/admin`: `HTTP 200` (`X-Build-Id=70d6200e`)
5. **Kiểm chứng trực quan trình duyệt (`5/5 PASS` — [`docs/visual_qa_nhip2_70d6200e.log`](visual_qa_nhip2_70d6200e.log)):**
   - **Ghi chú minh bạch (`GEMINI.md §1`):** Phiên hiện tại chưa gắn MCP `chrome-devtools`; đã chạy phương án dự phòng Headless Chromium CDP trực tiếp trên Production `70d6200e` với đầy đủ Desktop `1366×768` & Mobile `390×844` trên `/vi/`, `/en/`, `/` và `/admin`:
     - `overflowPx=0`, `brokenImgs=0/9` (`0/0` Admin), `garbled=0`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, `window.__PINE_WEBMCP__` đã đăng ký `4` tools, và `F5` reload bảo toàn trạng thái/ngôn ngữ (`pine_lang_pref`).
   - Ảnh WebP (`<= 350 KB`/ảnh) lưu tại [`docs/visual_evidence/nhip2_16_12/`](visual_evidence/nhip2_16_12/): `shop_vi_desktop_1366x768.webp` (`79.7 KB`), `shop_en_desktop_1366x768.webp` (`78.0 KB`), `shop_root_mobile_390x844.webp` (`39.7 KB`), `shop_en_mobile_390x844.webp` (`40.2 KB`), `admin_desktop_1366x768.webp` (`18.1 KB`).

---

## 5. Commit IDs & Chuỗi Phát Hành

- `33bd486a`: `feat(ch3): add X402_DIRECT P2P, WebMCP, WebAuthn Passkeys, min_seller_trust_score & agent_consumables (0096)`
- `da0bc9d0`: `feat(ch4.1): add Per-Shop MCP Server (/api/mcp/stores/:slug), SQL isolation & 60s 404 negative-cache`
- `35001611`: `feat(ch4.2): add Pre-Delivery Liveness Hook CAS lock, Soft-Quarantine & ECDSA P-256 signed receipts`
- `6340f3ff`: `feat(ch4.3): add Standing Sealed-Floor Auto-RFQ (<50ms, Vickrey, source dedup) & D1 migration 0097`
- `e002c51f`: `feat(ch4.4): add PREPAID_HOURLY_AGENT (<24h, grace=0, X402_DIRECT renewal & agent.provision/revoke)`
- `f40447fb`: `feat(ch4.5): add Seller Remote MCP Bridge, Starter v2.0.1, 2-phase settlement, UI card & D1 migration 0098`
- `aa660923`: `chore(tsc): ratchet scripts/tsc-baseline.json down from 1312 to 1311`
- `8eb64fe9`: `test(ch3): update 2 legacy industry count assertions from 11 to 12 for agent_consumables`
- `70d6200e`: `fix(ci): invoke run-smart-tests.mjs --all in Gate 7 to avoid Windows cmd.exe 93-chain && stack overflow (0xC0000409)` *(SHA live Production)*

---

## 6. Lệnh Khôi Phục (`Rollback`) & Lưu Ý Chặng 5 (Rule 15)

- **Hoàn tác mã nguồn an toàn (Zero Destructive Git):**
  ```bash
  git revert --no-edit 31ca15a3..70d6200e
  node scripts/deploy-all.mjs
  ```
  *(Các migration `0096`–`0098` đều chỉ bổ sung cột/bảng mới an toàn tương thích ngược, không xóa dữ liệu hay phá vỡ schema cũ.)*
- **Điểm dừng Rule 15 (Chặng 5 & Chặng 7 Pha B):** Nhịp 2 đã hoàn tất toàn bộ phần `$0`. Để tiếp tục **Chặng 5** (`R2` `DIGITAL_ASSETS_BUCKET` / `BACKUP_R2_BUCKET`, `Vectorize` `PRODUCT_VECTOR_INDEX`, Workers `AI`) và **Chặng 7 Pha B** (`7.1`, `7.4`, `7.5`), cần bạn xác nhận rõ phạm vi bật (hoặc chạy ở chế độ optional binding / graceful fallback `$0`).
