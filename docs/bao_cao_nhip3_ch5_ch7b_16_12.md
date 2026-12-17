# Bao Cao Trien Khai & Nghiem Thu Nhip 3 — Chang 5 (`Dot 5.1 → 5.5`) & Chang 7 Pha B (`Dot 7.1`, `7.4`, `7.5`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat:** 16/12/2026 (UTC: `2026-12-15T22:38Z`)
- **Commit phat hanh (Code SHA):** `02d9c7c2` (`02d9c7c21750d189704964373e275185f046352b`) — chuoi 10 commit sach tu `f70f94ae` → `02d9c7c2`
- **Tai lieu chuan goc:** `docs/MASTER_PLAN_47WEB.md` (Chang 5 `v4.4.2 Final`) & `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Chang 7 Pha B `v1.3 Final`)
- **Che do tuan thu Rule 15 (Billing / Binding):** `$0` Optional-Binding Mode — `0` chinh sua `wrangler.toml`, `0` goi npm ngoai, `0` binding tra phi duoc tu y bat; moi binding tuy chon (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `AI`, `PRODUCT_VECTOR_INDEX`, `VAPID_*`, `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET`, `SAAS_BILLING_ENABLED`) kiem tra Fail-Closed sau Auth `401/403` (`ISSUE-424`) hoac fallback `LEXICAL_ONLY`.
- **Bat bien bao toan:** `ALL_SELLER_TABS.length === 17`, `Platform Wallet OFF`, `0%` hoa hong don hang, giu nguyen `Pine Game Store` o trang thai `ACTIVE`, khong tao tag `v*`.

---

## 1. Tong Hop 8 Dot Tinh Nang & Chuoi Commit

| Dot | Mau | Commit | Migration D1 | Bo Test Moi | Trong Tam Ky Thuat |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **5.1** | `Mau 8A` | `a4e0c892` | `0099_ch5_1_r2_digital_delivery_v1.sql` | Suite `#95` (`4/4`) | Giao tep R2 khong dung SDK AWS, stream `tee()` + `computeStreamSha256Hex`, chan `.exe/.bat/.msi/.ps1`, link HMAC 15 phut, CAS `download_count < max_downloads`, `SellerR2ReleasesPanel.tsx` |
| **5.2** | `Mau 8B` | `cc15e572` | `0100_ch5_2_license_contract_sla_v1.sql` | Suite `#96` (`3/3`) | Metadata ban quyen/dinh dang/hoan tien, khoa `contract_snapshot_json`, va sach bay `warranty_hours || 48`/`|| 24` giu `0`, UCP `dispute_sla_hours: 24`, Non-Custodial `quick-resolve` + `ip-copyright-reports` + SLA 24h sweeper |
| **5.3** | `Mau 8C` | `7140d214` | `0101_ch5_3_hybrid_search_zero_results_v1.sql` | Suite `#97` (`3/3`) | Hybrid Search (`@cf/baai/bge-m3` + `PRODUCT_VECTOR_INDEX` `topK=24` + RRF `k=60`, fallback `LEXICAL_ONLY`), don vector `deleteByIds`, thong ke nhu cau 0 ket qua an PII & `ZeroResultDemandCard.tsx` |
| **5.4** | `Mau 8D` | `cd447581` | `0102_ch5_4_agent_hitl_approvals_v1.sql` | Suite `#98` (`4/4`) | Phe duyet HITL 5 cap (`agent_action_approvals`, `require_confirm_new_seller`), chan `wcg_ai_usr_*` tu duyet (`FORBIDDEN`), Buyer `AWAITING_HUMAN_APPROVAL` + `daily_spent_today` Non-Custodial, Seller MCP draft guards (>30% giam gia / >20 sua/phut) |
| **5.5** | `Mau 8E` | `877b4331` | *(0 migration)* | Suite `#99` (`3/3`) | DR Backup D1 → R2 `.ndjson.gz.enc` (`CompressionStream('gzip')` + `AES-256-GCM`, cursor 500 dong / chunk 5,000 dong), dien tap `verify-dr-backup-restore.mjs`, KPI AI & San (`Asia/Ho_Chi_Minh`) & `AiMarketplaceKpiCard.tsx` |
| **7.1** | `Mau 10C` | `232c06a3` | `0103_ch7_1_product_trials_v1.sql` | Suite `#100` (`3/3`) | Dung thu 1 cham: `R2_PREVIEW` (tran cung 15 MB stream, HMAC 10 phut, CAS `trial_calls_used < trial_max_calls`) & `REMOTE_MCP_TRIAL` (`trust_score >= 60`, nang `seller-mcp-starter.mjs` len **`v2.0.2`**) |
| **7.4** | `Mau 10D` | `2ba343ed` | `0104_ch7_4_web_push_subscriptions_v1.sql` | Suite `#101` (`3/3`) | Nang cap `digital_bundle_service.ts` ho tro `INVENTORY`/`R2_FILE`/`REMOTE_MCP` (`2..10` mon cung shop, chan `EXTERNAL_LINK` & thue `<24h`), Web Push PWA RFC 8291 (`aes128gcm` ECDH P-256 + VAPID `ES256`), `public/sw.js` & `WebPushToggleCard.tsx` |
| **7.5** | `Mau 10E` | `721e5d50` | `0105_ch7_5_seller_pro_saas_v1.sql` | Suite `#102` (`4/4`) | Seller Pro SaaS B2B tach khoi `billing_service.ts`, khoa `target_seller_id` trong `previewAdVoucher` (`L1710`) + CAS (`L1988–1997`) voi voucher `PRO` `discount_pct = 100` (`finalCore === 0` khi `Platform Wallet OFF`), CAS `r2_used_bytes` dung chung cho 5.1 & 7.1, Webhook B2B SePay, ha cap sau an han 72h giu 100% quyen tai cu & `SellerSaasProCard.tsx` |
| **Polish** | i18n + Mod | `a72fc672`, `02d9c7c2` | — | Toan bo `102/102` | Khoi phuc chuoi `$0`, giu `th-CUTWgpgm.js = 647.99 KiB (< 650 KiB)`, tach `functions/routes/ch5_ch7_routes.ts` giu `_worker.ts <= 3,600` dong, fallback tuong thich DB test cu & idempotency `0105` |

---

## 2. Ket Qua Kiem Chung 10 Cong Sach (`02d9c7c2`, `DIRTY_FILES=0`)

Toan bo so lieu ben duoi duoc trich xuat truc tiep tu [`docs/release_metrics_02d9c7c2.json`](release_metrics_02d9c7c2.json) va [`docs/release_verification_summary.json`](release_verification_summary.json):

| Hang Muc Kiem Chung | Ket Qua Thuc Te (`02d9c7c2`) | Bang Chung Trong Repo |
| :--- | :--- | :--- |
| **Tong hop 10 cong (`--clean-worktree`)** | **`10/10` PASS** (`0` failed, `0` skipped, `dirtyFiles=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TSC Pass 1 (`tsconfig.homepage.json`)** | **`0` loi** (`exitCode=0`) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **TSC Pass 2 (Auto-Ratchet toan repo)** | **`1,311` loi** (`<= 1,311`, `delta=-290` vs `1,601`, `checkedChangedTsFiles=51`, `perFileDiffZeroPassed=true`, `0` hoi quy) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 Secrets Scanner** | **`0` lo bi mat** (`exitCode=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **i18n Guard (`check:i18n`)** | **`IN_SCOPE 106/106` sach `0` loi**, banh coc toan san `3,277/3,277` (`0` hoi quy) | [`docs/i18n_check.log`](i18n_check.log) |
| **Locale Parity (`check:locale-parity`)** | **`6,719/6,719` khoa la** khop doi xung du 6 ngon ngu (`vi, en, zh, lo, th, ru`) | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budgets (`leanMatchesDeployExact=true`)** | `AdminApp-D-vlEPSX.js` = **`257.45 KiB`** (`263,628 B`, du `342.55 KiB` < `600 KiB`); `dist/_worker.js` = **`8.40 MiB`** (`8,803,163 B` <= `10.00 MB`); `th-CUTWgpgm.js` = **`647.99 KiB`** (`< 650 KiB`); `dist/` = **`75.69 MiB`** (`2,609` tep) | [`docs/lean_check.log`](lean_check.log) |
| **Full Test Suite (`run-smart-tests --all`)** | **`102/102` bo PASS** (`535` `✅` + `22` `✓` = `557` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & Report Integrity** | **PASS** (`exitCode=0`) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/report_integrity_check.log`](report_integrity_check.log) |
| **UTF-8 & Log Hygiene Guard** | **PASS** (`293/293` scratch, `298/298` monitored, `17` strict hygiene, `failed=0`) | [`docs/utf8_log_guard.log`](utf8_log_guard.log), [`docs/log_hygiene_02d9c7c2.log`](log_hygiene_02d9c7c2.log) |

---

## 3. Trien Khai Production (D1 `98 → 105` & Dual Cloudflare Pages) + Nghiem Thu Live

- **D1 Production (`47webdanganh`) & Deploy dong bo (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_ALL_EXIT=0`):**
  - Ap dung & xac minh thanh cong 7 migration `0099` → `0105` (`schema_migrations=105/105`, `has_0099_state..has_0105_state=true`, `D1_MIGRATE_VERIFY_EXIT=0`).
  - **Client Storefront (`universal-mall-shop`):** `https://eeb61665.universal-mall-shop.pages.dev` (`147` files uploaded, `X-Build-Id=02d9c7c2`).
  - **Admin Console (`admin-universal-mall`):** `https://233c13ec.admin-universal-mall.pages.dev` (`147` files uploaded, `X-Build-Id=02d9c7c2`).
  - Bang chung: [`docs/deploy_all_02d9c7c2.log`](deploy_all_02d9c7c2.log), [`docs/d1_migration_verify.log`](d1_migration_verify.log).
- **Live Security Probes (`run-live-security-probes.mjs`):** **`8/8` PASS** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=02d9c7c2`, `ADMIN_X_BUILD_ID=02d9c7c2`) — [`docs/live_security_probes_02d9c7c2.log`](live_security_probes_02d9c7c2.log).
- **Live Policy Links & Anti-Fake MOIT (`verify-policy-links.mjs`):** **`36/36` HTTP 200 OK**, `/sitemap.xml` `14/14` URL, `0` dau hieu BCT gia — [`docs/live_policy_links_02d9c7c2.log`](live_policy_links_02d9c7c2.log).
- **Live Nhip 3 Endpoint Probes:** **`24/24` PASS** (`NHIP3_LIVE_PROBES_EXIT=0`): `/api/health=200`, `/.well-known/ucp` chua `"dispute_sla_hours":24`, `/templates/seller-mcp-starter.mjs` `200` chua `verifyAndConsumeLeaseToken`, `/api/search` tra `LEXICAL_ONLY`, moi route bao ve cua Dot `5.1–5.5` & `7.1/7.4/7.5` tra dung `401`/`403`/`400`/`405`, va `POST /api/webhooks/sepay/platform-saas` Fail-Closed tra `503 SAAS_WEBHOOK_NOT_CONFIGURED` — [`docs/live_nhip3_endpoints_02d9c7c2.log`](live_nhip3_endpoints_02d9c7c2.log).

---

## 4. Kiem Thu Truc Quan Trinh Duyet (Ghi Chu Minh Bach Theo `GEMINI.md §1`)

> **Ghi chu minh bach (`GEMINI.md §1`):** Phien lam viec hien tai chua ket noi MCP server `chrome-devtools`, do do da su dung phuong an du phong **Headless Chromium CDP (`chrome.exe`)** kiem chung truc tiep tren moi truong production `02d9c7c2` va xuat anh WebP `<= 350 KB`.

- **Ket qua (`6/6` PASS, `VISUAL_QA_EXIT=0`, [`docs/visual_qa_nhip3_02d9c7c2.log`](visual_qa_nhip3_02d9c7c2.log)):**
  - `desktop_vi_1366x768`: `lang=vi`, `overflowPx=0`, `brokenImgs=0/9`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, anh `71.8 KB` ([`desktop_vi_1366x768.webp`](visual_evidence/nhip3_16_12/desktop_vi_1366x768.webp))
  - `desktop_en_1366x768`: `lang=en`, `overflowPx=0`, `brokenImgs=0/9`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, anh `69.5 KB` ([`desktop_en_1366x768.webp`](visual_evidence/nhip3_16_12/desktop_en_1366x768.webp))
  - `desktop_admin_1366x768`: `lang=en`, `overflowPx=0`, `brokenImgs=0/0`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, anh `16.0 KB` ([`desktop_admin_1366x768.webp`](visual_evidence/nhip3_16_12/desktop_admin_1366x768.webp))
  - `mobile_vi_390x844`: `lang=vi`, `overflowPx=0`, `brokenImgs=0/8`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, anh `81.7 KB` ([`mobile_vi_390x844.webp`](visual_evidence/nhip3_16_12/mobile_vi_390x844.webp))
  - `mobile_en_390x844`: `lang=en`, `overflowPx=0`, `brokenImgs=0/8`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, anh `77.9 KB` ([`mobile_en_390x844.webp`](visual_evidence/nhip3_16_12/mobile_en_390x844.webp))
  - `interactive_f5_en_persistence`: bam that nut `[data-lang-option="en"]` → `beforeLang=en` → tai lai trang (F5) → giu nguyen `afterLang=en`, `overflowPx=0`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`.

---

## 5. Pham Vi Kiem Chung Moi Truong Thuc Te & Lenh Khoi Phuc (`Rollback`)

- **Pham vi da kiem chung truc tiep:** Toan bo logic nghiep vu, giao dich D1 `db.batch()`, streaming R2/SHA-256, ma hoa AES-256-GCM/RFC 8291, ky HMAC/VAPID ES256, CAS race condition va ha cap 72h da duoc kiem chung day du qua `102/102` test suites cuc bo tren schema that `schema/d1_prod_schema.sql` cung `24/24` live probes, `8/8` security probes, `36/36` policy links va `6/6` kiem tra trinh duyet live.
- **Phan chua the test ghi live do che do `$0` Optional-Binding (Rule 15):** Ghi tep that len Cloudflare R2 (`DIGITAL_ASSETS_BUCKET` / `BACKUP_R2_BUCKET`), nhung vector live Workers AI (`AI` / `PRODUCT_VECTOR_INDEX`), gui day Push VAPID live (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`) va nhan webhook B2B SePay that (`SAAS_BILLING_ENABLED=true` + `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET`) hien dang tat an toan (Fail-Closed `503` sau Auth / fallback `LEXICAL_ONLY`) va san sang kich hoat ngay khi chu san cau hinh Secret/Binding tren Cloudflare Dashboard.
- **Lenh khoi phuc (`Rollback` khong pha huy):**
  ```powershell
  git revert --no-edit 02d9c7c2 a72fc672 721e5d50 2ba343ed 232c06a3 877b4331 cd447581 7140d214 cc15e572 a4e0c892
  ```
  *(Luu y: cac migration D1 `0099`–`0105` chi la `ADD COLUMN` / `CREATE TABLE IF NOT EXISTS` bo sung, hoan toan tuong thich nguoc neu can hoan tac ma nguon ve `f70f94ae`.)*
