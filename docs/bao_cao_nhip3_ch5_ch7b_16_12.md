# Báo Cáo Triển Khai & Nghiệm Thu Nhịp 3 — Chặng 5 (`Đợt 5.1 → 5.5`) & Chặng 7 Pha B (`Đợt 7.1`, `7.4`, `7.5`)

- **Ngày hoàn tất:** 16/12/2026 (UTC: `2026-12-15T22:38Z`)
- **Commit phát hành (Code SHA):** `02d9c7c2` (`02d9c7c21750d189704964373e275185f046352b`) — chuỗi 10 commit sạch từ `f70f94ae` → `02d9c7c2`
- **Tài liệu chuẩn gốc:** `docs/MASTER_PLAN_47WEB.md` (Chặng 5 `v4.4.2 Final`) & `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Chặng 7 Pha B `v1.3 Final`)
- **Chế độ tuân thủ Rule 15 (Billing / Binding):** `$0` Optional-Binding Mode — `0` chỉnh sửa `wrangler.toml`, `0` gói npm ngoài, `0` binding trả phí được tự ý bật; mọi binding tùy chọn (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `AI`, `PRODUCT_VECTOR_INDEX`, `VAPID_*`, `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET`, `SAAS_BILLING_ENABLED`) kiểm tra Fail-Closed sau Auth `401/403` (`ISSUE-424`) hoặc fallback `LEXICAL_ONLY`.
- **Bất biến bảo toàn:** `ALL_SELLER_TABS.length === 17`, `Platform Wallet OFF`, `0%` hoa hồng đơn hàng, giữ nguyên `Pine Game Store` ở trạng thái `ACTIVE`, không tạo tag `v*`.

---

## 1. Tổng Hợp 8 Đợt Tính Năng & Chuỗi Commit

| Đợt | Mẫu | Commit | Migration D1 | Bộ Test Mới | Trọng Tâm Kỹ Thuật |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **5.1** | `Mẫu 8A` | `a4e0c892` | `0099_ch5_1_r2_digital_delivery_v1.sql` | Suite `#95` (`4/4`) | Giao tệp R2 không dùng SDK AWS, stream `tee()` + `computeStreamSha256Hex`, chặn `.exe/.bat/.msi/.ps1`, link HMAC 15 phút, CAS `download_count < max_downloads`, `SellerR2ReleasesPanel.tsx` |
| **5.2** | `Mẫu 8B` | `cc15e572` | `0100_ch5_2_license_contract_sla_v1.sql` | Suite `#96` (`3/3`) | Metadata bản quyền/định dạng/hoàn tiền, khóa `contract_snapshot_json`, vá sạch bẫy `warranty_hours || 48`/`|| 24` giữ `0`, UCP `dispute_sla_hours: 24`, Non-Custodial `quick-resolve` + `ip-copyright-reports` + SLA 24h sweeper |
| **5.3** | `Mẫu 8C` | `7140d214` | `0101_ch5_3_hybrid_search_zero_results_v1.sql` | Suite `#97` (`3/3`) | Hybrid Search (`@cf/baai/bge-m3` + `PRODUCT_VECTOR_INDEX` `topK=24` + RRF `k=60`, fallback `LEXICAL_ONLY`), dọn vector `deleteByIds`, thống kê nhu cầu 0 kết quả ẩn PII & `ZeroResultDemandCard.tsx` |
| **5.4** | `Mẫu 8D` | `cd447581` | `0102_ch5_4_agent_hitl_approvals_v1.sql` | Suite `#98` (`4/4`) | Phê duyệt HITL 5 cấp (`agent_action_approvals`, `require_confirm_new_seller`), chặn `wcg_ai_usr_*` tự duyệt (`FORBIDDEN`), Buyer `AWAITING_HUMAN_APPROVAL` + `daily_spent_today` Non-Custodial, Seller MCP draft guards (>30% giảm giá / >20 sửa/phút) |
| **5.5** | `Mẫu 8E` | `877b4331` | *(0 migration)* | Suite `#99` (`3/3`) | DR Backup D1 → R2 `.ndjson.gz.enc` (`CompressionStream('gzip')` + `AES-256-GCM`, cursor 500 dòng / chunk 5,000 dòng), diễn tập `verify-dr-backup-restore.mjs`, KPI AI & Sàn (`Asia/Ho_Chi_Minh`) & `AiMarketplaceKpiCard.tsx` |
| **7.1** | `Mẫu 10C` | `232c06a3` | `0103_ch7_1_product_trials_v1.sql` | Suite `#100` (`3/3`) | Dùng thử 1 chạm: `R2_PREVIEW` (trần cứng 15 MB stream, HMAC 10 phút, CAS `trial_calls_used < trial_max_calls`) & `REMOTE_MCP_TRIAL` (`trust_score >= 60`, nâng `seller-mcp-starter.mjs` lên **`v2.0.2`**) |
| **7.4** | `Mẫu 10D` | `2ba343ed` | `0104_ch7_4_web_push_subscriptions_v1.sql` | Suite `#101` (`3/3`) | Nâng cấp `digital_bundle_service.ts` hỗ trợ `INVENTORY`/`R2_FILE`/`REMOTE_MCP` (`2..10` món cùng shop, chặn `EXTERNAL_LINK` & thuê `<24h`), Web Push PWA RFC 8291 (`aes128gcm` ECDH P-256 + VAPID `ES256`), `public/sw.js` & `WebPushToggleCard.tsx` |
| **7.5** | `Mẫu 10E` | `721e5d50` | `0105_ch7_5_seller_pro_saas_v1.sql` | Suite `#102` (`4/4`) | Seller Pro SaaS B2B tách khỏi `billing_service.ts`, khóa `target_seller_id` trong `previewAdVoucher` (`L1710`) + CAS (`L1988–1997`) với voucher `PRO` `discount_pct = 100` (`finalCore === 0` khi `Platform Wallet OFF`), CAS `r2_used_bytes` dùng chung cho 5.1 & 7.1, Webhook B2B SePay, hạ cấp sau ân hạn 72h giữ 100% quyền tải cũ & `SellerSaasProCard.tsx` |
| **Polish** | i18n + Mod | `a72fc672`, `02d9c7c2` | — | Toàn bộ `102/102` | Khôi phục chuỗi `$0`, giữ `th-CUTWgpgm.js = 647.99 KiB (< 650 KiB)`, tách `functions/routes/ch5_ch7_routes.ts` giữ `_worker.ts <= 3,600` dòng, fallback tương thích DB test cũ & idempotency `0105` |

---

## 2. Kết Quả Kiểm Chứng 10 Cổng Sạch (`02d9c7c2`, `DIRTY_FILES=0`)

Toàn bộ số liệu bên dưới được trích xuất trực tiếp từ [`docs/release_metrics_02d9c7c2.json`](release_metrics_02d9c7c2.json) và [`docs/release_verification_summary.json`](release_verification_summary.json):

| Hạng Mục Kiểm Chứng | Kết Quả Thực Tế (`02d9c7c2`) | Bằng Chứng Trong Repo |
| :--- | :--- | :--- |
| **Tổng hợp 10 cổng (`--clean-worktree`)** | **`10/10` PASS** (`0` failed, `0` skipped, `dirtyFiles=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TSC Pass 1 (`tsconfig.homepage.json`)** | **`0` lỗi** (`exitCode=0`) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| **TSC Pass 2 (Auto-Ratchet toàn repo)** | **`1,311` lỗi** (`<= 1,311`, `delta=-290` vs `1,601`, `checkedChangedTsFiles=51`, `perFileDiffZeroPassed=true`, `0` hồi quy) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 Secrets Scanner** | **`0` lộ bí mật** (`exitCode=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **i18n Guard (`check:i18n`)** | **`IN_SCOPE 106/106` sạch `0` lỗi**, bánh cóc toàn sàn `3,277/3,277` (`0` hồi quy) | [`docs/i18n_check.log`](i18n_check.log) |
| **Locale Parity (`check:locale-parity`)** | **`6,719/6,719` khóa lá** khớp đối xứng đủ 6 ngôn ngữ (`vi, en, zh, lo, th, ru`) | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budgets (`leanMatchesDeployExact=true`)** | `AdminApp-D-vlEPSX.js` = **`257.45 KiB`** (`263,628 B`, dư `342.55 KiB` < `600 KiB`); `dist/_worker.js` = **`8.40 MiB`** (`8,803,163 B` <= `10.00 MB`); `th-CUTWgpgm.js` = **`647.99 KiB`** (`< 650 KiB`); `dist/` = **`75.69 MiB`** (`2,609` tệp) | [`docs/lean_check.log`](lean_check.log) |
| **Full Test Suite (`run-smart-tests --all`)** | **`102/102` bộ PASS** (`535` `✅` + `22` `✓` = `557` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & Report Integrity** | **PASS** (`exitCode=0`) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/report_integrity_check.log`](report_integrity_check.log) |
| **UTF-8 & Log Hygiene Guard** | **PASS** (`293/293` scratch, `298/298` monitored, `17` strict hygiene, `failed=0`) | [`docs/utf8_log_guard.log`](utf8_log_guard.log), [`docs/log_hygiene_02d9c7c2.log`](log_hygiene_02d9c7c2.log) |

---

## 3. Triển Khai Production (D1 `98 → 105` & Dual Cloudflare Pages) + Nghiệm Thu Live

- **D1 Production (`47webdanganh`) & Deploy đồng bộ (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `DEPLOY_ALL_EXIT=0`):**
  - Áp dụng & xác minh thành công 7 migration `0099` → `0105` (`schema_migrations=105/105`, `has_0099_state..has_0105_state=true`, `D1_MIGRATE_VERIFY_EXIT=0`).
  - **Client Storefront (`universal-mall-shop`):** `https://eeb61665.universal-mall-shop.pages.dev` (`147` files uploaded, `X-Build-Id=02d9c7c2`).
  - **Admin Console (`admin-universal-mall`):** `https://233c13ec.admin-universal-mall.pages.dev` (`147` files uploaded, `X-Build-Id=02d9c7c2`).
  - Bằng chứng: [`docs/deploy_all_02d9c7c2.log`](deploy_all_02d9c7c2.log), [`docs/d1_migration_verify.log`](d1_migration_verify.log).
- **Live Security Probes (`run-live-security-probes.mjs`):** **`8/8` PASS** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=02d9c7c2`, `ADMIN_X_BUILD_ID=02d9c7c2`) — [`docs/live_security_probes_02d9c7c2.log`](live_security_probes_02d9c7c2.log).
- **Live Policy Links & Anti-Fake MOIT (`verify-policy-links.mjs`):** **`36/36` HTTP 200 OK**, `/sitemap.xml` `14/14` URL, `0` dấu hiệu BCT giả — [`docs/live_policy_links_02d9c7c2.log`](live_policy_links_02d9c7c2.log).
- **Live Nhịp 3 Endpoint Probes:** **`24/24` PASS** (`NHIP3_LIVE_PROBES_EXIT=0`): `/api/health=200`, `/.well-known/ucp` chứa `"dispute_sla_hours":24`, `/templates/seller-mcp-starter.mjs` `200` chứa `verifyAndConsumeLeaseToken`, `/api/search` trả `LEXICAL_ONLY`, mọi route bảo vệ của Đợt `5.1–5.5` & `7.1/7.4/7.5` trả đúng `401`/`403`/`400`/`405`, và `POST /api/webhooks/sepay/platform-saas` Fail-Closed trả `503 SAAS_WEBHOOK_NOT_CONFIGURED` — [`docs/live_nhip3_endpoints_02d9c7c2.log`](live_nhip3_endpoints_02d9c7c2.log).

---

## 4. Kiểm Thử Trực Quan Trình Duyệt (Ghi Chú Minh Bạch Theo `GEMINI.md §1`)

> **Ghi chú minh bạch (`GEMINI.md §1`):** Phiên làm việc hiện tại chưa kết nối MCP server `chrome-devtools`, do đó đã sử dụng phương án dự phòng **Headless Chromium CDP (`chrome.exe`)** kiểm chứng trực tiếp trên môi trường production `02d9c7c2` và xuất ảnh WebP `<= 350 KB`.

- **Kết quả (`6/6` PASS, `VISUAL_QA_EXIT=0`, [`docs/visual_qa_nhip3_02d9c7c2.log`](visual_qa_nhip3_02d9c7c2.log)):**
  - `desktop_vi_1366x768`: `lang=vi`, `overflowPx=0`, `brokenImgs=0/9`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, ảnh `71.8 KB` ([`desktop_vi_1366x768.webp`](visual_evidence/nhip3_16_12/desktop_vi_1366x768.webp))
  - `desktop_en_1366x768`: `lang=en`, `overflowPx=0`, `brokenImgs=0/9`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, ảnh `69.5 KB` ([`desktop_en_1366x768.webp`](visual_evidence/nhip3_16_12/desktop_en_1366x768.webp))
  - `desktop_admin_1366x768`: `lang=en`, `overflowPx=0`, `brokenImgs=0/0`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, ảnh `16.0 KB` ([`desktop_admin_1366x768.webp`](visual_evidence/nhip3_16_12/desktop_admin_1366x768.webp))
  - `mobile_vi_390x844`: `lang=vi`, `overflowPx=0`, `brokenImgs=0/8`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, ảnh `81.7 KB` ([`mobile_vi_390x844.webp`](visual_evidence/nhip3_16_12/mobile_vi_390x844.webp))
  - `mobile_en_390x844`: `lang=en`, `overflowPx=0`, `brokenImgs=0/8`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`, ảnh `77.9 KB` ([`mobile_en_390x844.webp`](visual_evidence/nhip3_16_12/mobile_en_390x844.webp))
  - `interactive_f5_en_persistence`: bấm thật nút `[data-lang-option="en"]` → `beforeLang=en` → tải lại trang (F5) → giữ nguyên `afterLang=en`, `overflowPx=0`, `consoleErr=0`, `pageErr=0`, `net4xx5xx=0`.

---

## 5. Phạm Vi Kiểm Chứng Môi Trường Thực Tế & Lệnh Khôi Phục (`Rollback`)

- **Phạm vi đã kiểm chứng trực tiếp:** Toàn bộ logic nghiệp vụ, giao dịch D1 `db.batch()`, streaming R2/SHA-256, mã hóa AES-256-GCM/RFC 8291, ký HMAC/VAPID ES256, CAS race condition và hạ cấp 72h đã được kiểm chứng đầy đủ qua `102/102` test suites cục bộ trên schema thật `schema/d1_prod_schema.sql` cùng `24/24` live probes, `8/8` security probes, `36/36` policy links và `6/6` kiểm tra trình duyệt live.
- **Phần chưa thể test ghi live do chế độ `$0` Optional-Binding (Rule 15):** Ghi tệp thật lên Cloudflare R2 (`DIGITAL_ASSETS_BUCKET` / `BACKUP_R2_BUCKET`), nhúng vector live Workers AI (`AI` / `PRODUCT_VECTOR_INDEX`), gửi đẩy Push VAPID live (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`) và nhận webhook B2B SePay thật (`SAAS_BILLING_ENABLED=true` + `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET`) hiện đang tắt an toàn (Fail-Closed `503` sau Auth / fallback `LEXICAL_ONLY`) và sẵn sàng kích hoạt ngay khi chủ sàn cấu hình Secret/Binding trên Cloudflare Dashboard.
- **Lệnh khôi phục (`Rollback` không phá hủy):**
  ```powershell
  git revert --no-edit 02d9c7c2 a72fc672 721e5d50 2ba343ed 232c06a3 877b4331 cd447581 7140d214 cc15e572 a4e0c892
  ```
  *(Lưu ý: các migration D1 `0099`–`0105` chỉ là `ADD COLUMN` / `CREATE TABLE IF NOT EXISTS` bổ sung, hoàn toàn tương thích ngược nếu cần hoàn tác mã nguồn về `f70f94ae`.)*
