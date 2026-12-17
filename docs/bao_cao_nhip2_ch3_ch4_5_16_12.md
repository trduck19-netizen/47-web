# Bao Cao Trien Khai Nhip 2 (`Chang 3` → `Dot 4.5`) — Pine Universal Mall (`70d6200e`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien:** `16/12/2026`
- **Code SHA da xac minh & trien khai Production:** `70d6200e` (`70d6200e091deedea061763f4120ed1036bddd29`, chuoi commit `33bd486a → da0bc9d0 → 35001611 → 6340f3ff → e002c51f → f40447fb → aa660923 → 8eb64fe9 → 70d6200e`)
- **D1 Production (`47webdanganh`):** `schema_migrations = 98` (da ap va hau kiem sach `0096`, `0097`, `0098`)
- **Cloudflare Pages Production:**
  - Storefront: `https://universal-mall-shop.pages.dev` (deployment `https://657d99e2.universal-mall-shop.pages.dev`, `X-Build-Id=70d6200e`)
  - Admin Console: `https://admin-universal-mall.pages.dev/admin` (deployment `https://f47c3529.admin-universal-mall.pages.dev`, `X-Build-Id=70d6200e`)
- **Tuan thu Rule 15 & Bat bien he thong:** `$0` chi phi moi (`0` goi npm ngoai, `0` binding Cloudflare tra phi moi), **dung sach truoc Chang 5 va Chang 7 Pha B**, bao toan `ALL_SELLER_TABS.length === 17`, `Platform Wallet OFF`, va giu nguyen gian hang that `Pine Game Store` (`ACTIVE`).

---

## 1. Nguyen Nhan Goc Re & Muc Tieu Trien Khai

Theo lo trinh `docs/MASTER_PLAN_47WEB.md` (ban `v4.4.2 Final Gold Master`), sau khi hoan tat Nhip 1 (`39406cd5`), he thong can hoan thien tron ven **Nhip 2 (`Chang 3` → `Dot 4.5`)** gom 6 chang con:
1. **Chang 3 (`Mau 5`):** Thanh toan P2P Non-Custodial `X402_DIRECT`, WebMCP tren Storefront, Passkeys WebAuthn cho Khach/Seller, `min_seller_trust_score` tren `user_ai_api_keys`, va nganh hang thu 12 `agent_consumables`.
2. **Dot 4.1 (`Mau 6A`):** Cong MCP rieng cho tung gian hang (`POST /api/mcp/stores/:slug`) co lap du lieu cheo shop o tang SQL va quang ba qua `/stores/:slug/llms.txt` / `/gian-hang/:slug/llms.txt` kem negative-cache `404` 60s.
3. **Dot 4.2 (`Mau 6B`):** Pre-Delivery Liveness Hook (khoa CAS nguyen tu truoc khi goi mang, khong lo ma tho, Soft-Quarantine sau 3 ma hong) va bien lai giao hang ky so **ECDSA P-256 (SHA-256)** cong khai JWK tai `GET /.well-known/mall-receipt-pubkey.json`.
4. **Dot 4.3 (`Mau 6C`):** Dau thau nguoc tuc thi duoi `50ms` khong can polling (`Standing Sealed-Floor Auto-RFQ`), dinh gia Vickrey an gia san, khu trung `source_inventory_key` va khong khoa kho truoc khi tao don that.
5. **Dot 4.4 (`Mau 6D`):** Thue tai nguyen so theo gio (`PREPAID_HOURLY_AGENT`, `< 24h`) voi `grace_minutes = 0` (sua triet de bay `0 || 60` tai 4 vi tri trong `billing_service.ts`), noi cong chap nhan Direct SePay hoac `X402_DIRECT`, noi cau gia han ky `#2+` va su kien HMAC `agent.provision` / `agent.revoke`.
6. **Dot 4.5 (`Mau 7A` + `Mau 7B`):** Cau noi bao mat Seller Remote MCP (cong `443` duy nhat, chan mien san, `redirect: 'manual'`, timeout `4500ms`, tran stream `64 KB`, HMAC 4 thanh phan, Circuit Breaker 5 loi/5 phut, giao dich 2 pha CAS D1 truoc goi mang sau), xuat tep mau `v2.0.1` phuc vu tinh CDN (`/templates/seller-mcp-starter.mjs`, `0` Worker invocation) va nhung the UI vao tab `api_keys` (giu `17` tab, du `6` ngon ngu).

**2 su co nen phat hien & xu ly dut diem trong qua trinh kiem chung:**
- Khi tong suite trong `package.json` `scripts.test` dat `94` (`93` toan tu `&&`), `cmd.exe` tren Windows tran ngan xep de quy (`exitCode=3221226505` / `0xC0000409`) tai lenh thu 93 (`e2e-wrangler-messages`). Da chuyen Gate 7 trong `scripts/run-release-verification.mjs` (`70d6200e`) sang goi truc tiep `node scripts/run-smart-tests.mjs --all` (chay du `94/94` suite truc tiep qua Node, giu nguyen toan bo log chi tiet & pass markers).
- Cap nhat 2 assertion dem nganh hang cu (`11 → 12`) trong `test_multi_industry_seller_10_images.ts` va `test_digital_subsections_en_default_geo_ip.ts` (`8eb64fe9`) tuong ung voi viec them `agent_consumables`.

---

## 2. Danh Sach Tep Da Tao / Sua Theo Tung Chang

| Chang / Commit | Tep chinh | D1 Migration | Bo test moi |
| :--- | :--- | :--- | :--- |
| **Chang 3** (`33bd486a`) | `functions/services/seller_crypto_service.ts`, `functions/api/seller/crypto/{index,test-connection}.ts`, `functions/api/seller-orders/multi/[id]/{gateway-init,x402-verify}.ts`, `functions/routes/seller_gateways_routes.ts`, `functions/services/webauthn_service.ts`, `functions/routes/passkey_routes.ts`, `functions/services/user_ai_api_service.ts`, `functions/api/user/ai-keys/{index,[id]}.ts`, `functions/routes/mcp_buyer_routes.ts`, `functions/_worker.ts`, `src/utils/webMcpRegistration.ts`, `src/components/MarketingNotificationToast.tsx`, `src/App.tsx`, `src/config/sellerIndustries.ts`, `src/data/industryPresets.ts`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/SellerCryptoPanel.tsx`, `src/locales/{vi,en,zh,lo,th,ru}.json` | `0096_ch3_x402_direct_passkeys_trust_v1.sql` (+ `schema/d1_prod_schema.sql` & `verify-and-apply-d1-migrations.mjs`) | Suite `#89` (`scripts/tests/test_ch3_x402_webmcp_passkeys.ts`, `6/6`) |
| **Dot 4.1** (`da0bc9d0`) | `functions/services/user_ai_api_service.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/routes/mcp_buyer_routes.ts`, `functions/_worker.ts` | — | Suite `#90` (`scripts/tests/test_ch4_1_per_shop_mcp.ts`, `4/4`) |
| **Dot 4.2** (`35001611`) | `functions/services/receipt_signing_service.ts`, `functions/routes/route_types.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/services/seller_gateway_shared.ts` | — | Suite `#91` (`scripts/tests/test_ch4_2_liveness_and_receipt.ts`, `4/4`) |
| **Dot 4.3** (`6340f3ff`) | `functions/services/auto_rfq_service.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/routes/mcp_buyer_routes.ts` | `0097_ch4_3_auto_rfq_v1.sql` (+ `schema/d1_prod_schema.sql` & `verify-and-apply-d1-migrations.mjs`) | Suite `#92` (`scripts/tests/test_ch4_3_auto_rfq.ts`, `3/3`) |
| **Dot 4.4** (`e002c51f`) | `functions/services/supplier_connector_service.ts`, `functions/services/billing_service.ts`, `functions/api/seller/products/{index,[id]}.ts` | — | Suite `#93` (`scripts/tests/test_ch4_4_hourly_agent_billing.ts`, `3/3`) |
| **Dot 4.5** (`f40447fb`) | `functions/services/seller_remote_mcp_service.ts`, `functions/api/seller/mcp-endpoint/index.ts`, `functions/routes/seller_portal_routes.ts`, `functions/api/seller/products/{index,[id]}.ts`, `functions/services/seller_gateway_shared.ts`, `public/templates/seller-mcp-starter.mjs`, `public/_routes.json`, `public/_headers`, `src/components/seller/SellerRemoteMcpCard.tsx`, `src/components/seller/SellerCenterView.tsx`, `scripts/check-hardcoded-i18n.cjs`, `src/locales/{vi,en,zh,lo,th,ru}.json` | `0098_ch4_5_seller_remote_mcp_v1.sql` (+ `schema/d1_prod_schema.sql` & `verify-and-apply-d1-migrations.mjs`) | Suite `#94` (`scripts/tests/test_ch4_5_seller_remote_mcp.ts`, `4/4`) |
| **Siet TSC & Harness** (`aa660923`, `8eb64fe9`, `70d6200e`) | `scripts/tsc-baseline.json`, `scripts/tests/test_multi_industry_seller_10_images.ts`, `scripts/tests/test_digital_subsections_en_default_geo_ip.ts`, `scripts/run-release-verification.mjs` | — | Toan bo `94/94` suites |

---

## 3. Kiem Thu Da Chay & Bang Chung Trich Xuat Tu Dong (`70d6200e`)

Toan bo so lieu duoi day duoc trich xuat tu dong tu [`docs/release_metrics_70d6200e.json`](release_metrics_70d6200e.json) va [`docs/release_verification_summary.json`](release_verification_summary.json):

| Cong kiem chung | Ket qua thuc te | Tep bang chung trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10` PASS (`0` skipped)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1** (`tsconfig.homepage.json`) | **PASS (`exitCode=0`)** | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **TypeScript Pass 2 & Auto-Ratchet** | **PASS (`1,311 <= 1,311`, giam `-1` vs `1,312`, `delta=-290` vs `1,601`, `perFileDiffZeroPassed=true`)** | [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/tsc_ratchet_70d6200e.log`](tsc_ratchet_70d6200e.log) |
| **Rule 10 Secret Scanner** | **PASS (`0` leaked secrets)** | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **i18n Hardcode & 6-Locale Parity** | **PASS (`IN_SCOPE 101/101 = 0`, ratchet `3,277/3,277`, `6,625 × 6` ngon ngu `vi/en/zh/lo/th/ru`)** | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budgets (`leanMatchesDeployExact=true`)** | **PASS**: `AdminApp-tEFFXT59.js = 257.45 KiB` (du `342.55 KiB`), `_worker.js = 8,667,513 B` (`8.27 MiB <= 10.00 MB`), `dist = 2,606 files` (`75.49 MiB`) | [`docs/lean_check.log`](lean_check.log) |
| **Full Regression Test Suite** | **`94/94` suites PASS (`512 ✅ + 22 ✓ = 534` pass markers, `0` failed; gom `#89`–`#94` & 2 Wrangler E2E)** | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & Report Integrity & UTF-8 Log Guard** | **PASS (`cartRiskBrowser=0`, `reportIntegrity=0`, `utf8LogGuard=289/289`, `log_hygiene=294/294`, `hygieneStrict=18`, `failed=0`)** | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log), [`docs/log_hygiene_70d6200e.log`](log_hygiene_70d6200e.log) |

---

## 4. Ket Qua Trien Khai Live & Kiem Chung Truc Quan

1. **D1 Remote Migrations (`47webdanganh`) & Dual Cloudflare Pages Deploy ([`docs/deploy_all_70d6200e.log`](deploy_all_70d6200e.log)):**
   - `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,606/2,606 files`, SHA-256 `9565f7e93abd8b5b530781aabad1499f50f6bc116174d9702d5e519a1a6859c3`).
   - `D1_MIGRATE_VERIFY_EXIT=0`: `schema_migrations total=98`, `has_0096=true` (`ch3_0096_tbl=2/2`, `ch3_0096_idx=5/5`), `has_0097=true`, `has_0098=true` (`mcp_0098_tbl=2/2`, `mcp_0098_idx=3/3`).
   - Shop deployed: `https://657d99e2.universal-mall-shop.pages.dev` (`0` new files uploaded, Worker + `_headers` + `_routes.json` updated).
   - Admin deployed: `https://f47c3529.admin-universal-mall.pages.dev` (`139` files uploaded, Worker + `_headers` + `_routes.json` updated). `DEPLOY_ALL_EXIT=0`.
2. **Live Security Probes (`8/8 PASS` — [`docs/live_security_probes_70d6200e.log`](live_security_probes_70d6200e.log)):**
   - `SHOP_X_BUILD_ID=70d6200e`, `ADMIN_X_BUILD_ID=70d6200e`, `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
3. **Live Policy Links, Sitemap & Anti-Fake MOIT Guard (`36/36 HTTP 200` — [`docs/live_policy_links_70d6200e.log`](live_policy_links_70d6200e.log)):**
   - `36/36` routes HTTP `200 OK` (`X-Build-Id=70d6200e`), `/sitemap.xml` du `14/14` URL chinh sach, `moitStatus="NONE"` sach `0` logo gia.
4. **Live Nhip 2 Endpoint Probes (`10/10 PASS` — [`docs/live_nhip2_endpoints_70d6200e.log`](live_nhip2_endpoints_70d6200e.log)):**
   - `/api/health`: `HTTP 200` (`X-Build-Id=70d6200e`)
   - `/api/sync-lite`: `HTTP 200`, `48,839 B` (`47.7 KiB`, `71ms`)
   - `/.well-known/ucp`: `HTTP 200` (`1,715 B`)
   - `/.well-known/mall-receipt-pubkey.json`: `HTTP 200`, `algorithm=ES256`, `0` lo khoa rieng `d`
   - `/templates/seller-mcp-starter.mjs`: `HTTP 200`, `24,782 B`, `Content-Disposition: attachment`, `x-build-id=none` (phuc vu thang tu Cloudflare CDN, `0` Worker invocation)
   - `POST /api/mcp/stores/pine-game-store` (chua dang nhap): `HTTP 401` (`ISSUE-424`, khong cham du lieu `Pine Game Store`)
   - `GET /stores/nonexistent-nhip2-probe-404/llms.txt`: `HTTP 404` kem `Cache-Control: public, max-age=60, s-maxage=60`
   - `POST /api/auth/passkey/login/options`: `HTTP 200` tra `options.challenge` & `options.rpId="universal-mall-shop.pages.dev"`
   - `GET /api/seller/mcp-endpoint` (chua dang nhap): `HTTP 401` (`ISSUE-424`)
   - `GET https://admin-universal-mall.pages.dev/admin`: `HTTP 200` (`X-Build-Id=70d6200e`)
5. **Kiem chung truc quan trinh duyet (`5/5 PASS` — [`docs/visual_qa_nhip2_70d6200e.log`](visual_qa_nhip2_70d6200e.log)):**
   - **Ghi chu minh bach (`GEMINI.md §1`):** Phien hien tai chua gan MCP `chrome-devtools`; da chay phuong an du phong Headless Chromium CDP truc tiep tren Production `70d6200e` voi day du Desktop `1366×768` & Mobile `390×844` tren `/vi/`, `/en/`, `/` va `/admin`:
     - `overflowPx=0`, `brokenImgs=0/9` (`0/0` Admin), `garbled=0`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, `window.__PINE_WEBMCP__` da dang ky `4` tools, va `F5` reload bao toan trang thai/ngon ngu (`pine_lang_pref`).
   - Anh WebP (`<= 350 KB`/anh) luu tai [`docs/visual_evidence/nhip2_16_12/`](visual_evidence/nhip2_16_12/): `shop_vi_desktop_1366x768.webp` (`79.7 KB`), `shop_en_desktop_1366x768.webp` (`78.0 KB`), `shop_root_mobile_390x844.webp` (`39.7 KB`), `shop_en_mobile_390x844.webp` (`40.2 KB`), `admin_desktop_1366x768.webp` (`18.1 KB`).

---

## 5. Commit IDs & Chuoi Phat Hanh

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

## 6. Lenh Khoi Phuc (`Rollback`) & Luu Y Chang 5 (Rule 15)

- **Hoan tac ma nguon an toan (Zero Destructive Git):**
  ```bash
  git revert --no-edit 31ca15a3..70d6200e
  node scripts/deploy-all.mjs
  ```
  *(Cac migration `0096`–`0098` deu chi bo sung cot/bang moi an toan tuong thich nguoc, khong xoa du lieu hay pha vo schema cu.)*
- **Diem dung Rule 15 (Chang 5 & Chang 7 Pha B):** Nhip 2 da hoan tat toan bo phan `$0`. De tiep tuc **Chang 5** (`R2` `DIGITAL_ASSETS_BUCKET` / `BACKUP_R2_BUCKET`, `Vectorize` `PRODUCT_VECTOR_INDEX`, Workers `AI`) va **Chang 7 Pha B** (`7.1`, `7.4`, `7.5`), can ban xac nhan ro pham vi bat (hoac chay o che do optional binding / graceful fallback `$0`).
