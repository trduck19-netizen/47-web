# Báo Cáo Cứng Hóa & Phát Hành Hoàn Chỉnh Hệ Thống Săn Giá Đa Tầng Shopee & TikTok (`Deal Hunter` — Migration `0084`, SHA `726d6bc`, 11/12/2026)

> **Chuỗi commit phát hành**: `07713b0` (44 tệp kiến trúc nền tảng `Deal Hunter` + Migration `0084_deal_hunter_multi_platform_v1`) → **`726d6bc`** (14 tệp bản vá cứng hóa Vòng 2 Cold Review + mở rộng **Suite `#63`** lên **`16/16 PASS`**, đang chạy live đồng thời trên `https://universal-mall-shop.pages.dev` & `https://admin-universal-mall.pages.dev`).
> **Bằng chứng đếm máy & kiểm chứng UTF-8 trong repo**: [`docs/release_metrics_726d6bc.json`](release_metrics_726d6bc.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_726d6bc.md`](cold_review_726d6bc.md) · [`docs/tsc_ratchet_726d6bc.log`](tsc_ratchet_726d6bc.log) · [`docs/log_hygiene_726d6bc.log`](log_hygiene_726d6bc.log) · [`docs/deploy_all_726d6bc.log`](deploy_all_726d6bc.log) · [`docs/verify_pages_release_726d6bc.log`](verify_pages_release_726d6bc.log) · [`docs/verify_policy_links_726d6bc.log`](verify_policy_links_726d6bc.log) · [`docs/live_security_probes_726d6bc.log`](live_security_probes_726d6bc.log) · [`docs/browser_qa_726d6bc.log`](browser_qa_726d6bc.log).

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Nghiệp Vụ (`Root Cause & Scope`)

1. **Nhu cầu nghiệp vụ & kiến trúc hệ thống Săn Giá Đa Tầng (`0084_deal_hunter_multi_platform_v1`, `07713b0`):**
   - Người mua trên Sàn Universal Mall và trong từng Gian hàng con (`/gian-hang/:slug`) cần công cụ dán liên kết hoặc đoạn văn bản chia sẻ hỗn tạp từ ứng dụng Shopee / TikTok Shop để tự động mở rút gọn chống SSRF, đối chiếu giá thực trả trên 1 màn hình duy nhất giữa **Shopee ↔ TikTok Shop ↔ Hàng nội sàn**, tự khớp **Mã giảm giá ẩn** + **Ưu đãi Video/Live** và ghi nhận **Hoàn tiền Ví Core 2 bước** (`PENDING → APPROVED → SETTLED`) mà **tuyệt đối không chạm vào thanh tìm kiếm sản phẩm chính** trên `/` hay `/store`.
   - Chủ gian hàng (`#/deal-hunter` trên Seller Center) cần quyền bật/tắt 5 cơ chế tiết kiệm và chọn giữa kho liên kết chung của Sàn (`PLATFORM_POOL` chia sẻ doanh thu) hoặc khóa tiếp thị riêng (`SELLER_CUSTOM` mã hóa `AES-256-GCM`), dưới sự kiểm soát phê duyệt, khóa nóng (`Hot-Lock`) và quyết toán Tier-0 (`DEAL_HUNTER_SETTLE`) của Quản trị Sàn (`#/deal-hunter` trên Admin Console).
2. **Nguyên nhân gốc rễ của 6 phát hiện từ Phản biện Độc lập Ngữ cảnh Lạnh Vòng 1 (`07713b0 → 726d6bc`):**
   - **`P0-1` (`functions/api/admin/deal-hunter/settings.ts`):** Biểu thức `touchesPostbackSecret` kiểm tra khóa `pu.credentials.postback_secret || pu.credentials.webhook_secret` *trước* khi cắt khoảng trắng/chuẩn hóa chữ thường, trong khi bước lưu gọi `k.trim()`, tạo kẽ hở cho khóa Tier-1 (`DEAL_HUNTER_MANAGE`) gửi `" postback_secret "` hoặc `WEBHOOK_SECRET`, truyền `auto_settle_postback: 1` dạng số, bật lại provider đang có sẵn `auto_settle_postback=1` hoặc gửi `clear_credentials: true` mà không có quyền Tier-0 `DEAL_HUNTER_SETTLE`.
   - **`P1-1` (`functions/api/seller/deal-hunter/index.ts`, `offers.ts`):** Endpoint Seller chỉ từ chối `VIEW_ORDERS` (để lọt `MANAGE_STOCK` trái với cấu hình RBAC `OWNER`/`MARKETING`), chưa chặn `USER_API_KEY` (`wcg_ai_usr_*`) ghi cấu hình `SELLER_CUSTOM`/`custom_credentials`, và `GET /api/seller/deal-hunter` thiếu `admin_override` + `custom_split_pct`.
   - **`P1-2` (`scripts/check-hardcoded-i18n.cjs`, `SellerDealHunterManager.tsx`, `AdminDealHunterModule.tsx`):** 4 tệp giao diện Deal Hunter mới chưa đưa vào `IN_SCOPE_UI_FILES` (`80 → 84`); khi quét phát hiện chuỗi tiếng Việt sót trong chế độ EN (`HH`, `Sàn:`, `VNĐ`, hậu tố `đ`, placeholder tiếng Việt) và `SellerDealHunterManager` đọc `admin_locked_mechanisms` trước `admin_override` gây kẹt nhãn khóa `core_cashback` sau khi chuyển `SELLER_CUSTOM → PLATFORM_POOL`.
   - **`P2-1`, `P2-2`, `P2-3`:** Đầu vào số học không hợp lệ sinh `NaN` dễ gây lỗi D1 `500`, `image_url` adapter ngoài cần rào HTTPS fallback `'/package-placeholder.svg'`, link `/universal-link` cần nối tiếp tối đa 3 hop, `PLATFORM_POOL` cần gộp khóa giữa các provider đang bật, deep-link sản phẩm nội sàn cần chuẩn hóa sang `?pkg=` + thêm `'/san-gia'` vào `CANONICAL_VI_ONLY_PATHS`, ghim số tiền & người nhận trong `settleDealHunterConversionAtomic` `db.batch()`, và bổ sung `campaign_id`, công tắc Tier-0 `auto_settle_postback`, `shopee_affiliate_id`/`tiktok_affiliate_id` cùng tùy chọn voucher `platform: 'ALL'` trên giao diện Seller/Admin.

---

## 2. Danh Sách Tệp Đã Can Thiệp & Chu Trình Cold-Context Review (`Modified Files`)

Toàn bộ biên bản phản biện độc lập 2 vòng bởi `deal-reviewer` (`0` chỉnh sửa mã nguồn bởi reviewer) được lưu tại [`docs/cold_review_726d6bc.md`](cold_review_726d6bc.md) — Vòng 1 ghi nhận toàn bộ **6 điểm (1 P0 / 2 P1 / 3 P2)** và Vòng 2 xác minh đóng sạch toàn bộ **6 điểm (1 P0 / 2 P1 / 3 P2)**, chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**:

1. **Tầng CSDL D1, Dịch Vụ Lõi & API Edge (`functions/`):**
   - [`functions/migrations/0084_deal_hunter_multi_platform_v1.sql`](../functions/migrations/0084_deal_hunter_multi_platform_v1.sql), [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs), [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql): 6 bảng (`deal_hunter_providers`, `seller_deal_hunter_configs`, `deal_hunter_curated_offers`, `deal_hunter_vouchers`, `deal_hunter_clicks`, `deal_hunter_conversions`), 9 chỉ mục `idx_dh_*`, 11 khóa `system_settings`, 4 adapter và dữ liệu mẫu đối xứng Shopee ↔ TikTok.
   - [`functions/services/deal_hunter_service.ts`](../functions/services/deal_hunter_service.ts) *(cứng hóa tại `726d6bc`)*: Chống SSRF 3 hop `redirect: 'manual'`, nối tiếp `/universal-link`, lọc HTTPS `sanitizeDealImageUrlOrFallback`, rào giá `45%–135%`, gộp khóa `PLATFORM_POOL`, bất biến P0 `SELLER_CUSTOM` `buyer_cashback_core = 0`, `?pkg=` canonical, và `settleDealHunterConversionAtomic` `1 db.batch()` ghim cứng `buyer_cashback_core`/`seller_commission_core`/`buyer_member_id`/`context_seller_id` kèm cặp rào `json('{"bad_invariant')`.
   - [`functions/api/admin/deal-hunter/settings.ts`](../functions/api/admin/deal-hunter/settings.ts), [`catalog.ts`](../functions/api/admin/deal-hunter/catalog.ts), [`conversions.ts`](../functions/api/admin/deal-hunter/conversions.ts), [`sellers.ts`](../functions/api/admin/deal-hunter/sellers.ts) *(cứng hóa `P0-1` & `P2-1` tại `726d6bc`)*: Chuẩn hóa `k.trim().toLowerCase()` + whitelist `ALLOWED_PROVIDER_CREDENTIAL_FIELDS` trước cổng Tier-0 `DEAL_HUNTER_SETTLE` (`403 TIER0_SETTLE_REQUIRED`) và chặn `NaN` bằng `400`.
   - [`functions/api/seller/deal-hunter/index.ts`](../functions/api/seller/deal-hunter/index.ts), [`offers.ts`](../functions/api/seller/deal-hunter/offers.ts) *(cứng hóa `P1-1` & `P2-1` tại `726d6bc`)*: Khóa trắng vai trò `['OWNER', 'MARKETING']` (`403 INSUFFICIENT_SELLER_ROLE`), chặn `USER_API_KEY` sửa `SELLER_CUSTOM`/`custom_credentials` (`403 USER_API_KEY_CREDENTIAL_MUTATION_FORBIDDEN`), trả đủ `admin_override` & `custom_split_pct`.
   - [`functions/api/deal-hunter/config.ts`](../functions/api/deal-hunter/config.ts), [`resolve.ts`](../functions/api/deal-hunter/resolve.ts), [`my-cashback.ts`](../functions/api/deal-hunter/my-cashback.ts), [`functions/api/webhooks/deal-hunter/[provider].ts`](../functions/api/webhooks/deal-hunter/%5Bprovider%5D.ts), [`functions/_worker.ts`](../functions/_worker.ts).
2. **Tầng Web Khách 6 Ngôn Ngữ, Seller Center & Admin Console (`src/`):**
   - [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/components/deal-hunter/DealHunterPageView.tsx`](../src/components/deal-hunter/DealHunterPageView.tsx), [`src/components/deal-hunter/DealHunterWorkspace.tsx`](../src/components/deal-hunter/DealHunterWorkspace.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/components/mall/MallFooter.tsx`](../src/components/mall/MallFooter.tsx), [`src/components/seller/PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx), [`src/locales/{vi,en,zh,lo,th,ru}.json`](../src/locales/vi.json) (`+99` khóa `dealHunter.*`, tổng `5,551/5,551 × 6`, thêm `'/san-gia'` vào `CANONICAL_VI_ONLY_PATHS` và giữ `?pkg=` khi chuyển SPA).
   - [`src/components/seller/SellerDealHunterManager.tsx`](../src/components/seller/SellerDealHunterManager.tsx), [`src/admin/modules/AdminDealHunterModule.tsx`](../src/admin/modules/AdminDealHunterModule.tsx), [`src/shared/tier0Scopes.ts`](../src/shared/tier0Scopes.ts), [`src/shared/apiScopeTiers.ts`](../src/shared/apiScopeTiers.ts), [`functions/services/mission_service.ts`](../functions/services/mission_service.ts), [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx) *(cứng hóa `P1-2` & `P2-3` tại `726d6bc`)*.
3. **Cổng Quét i18n, Cổng TSC Ratchet & Kiểm Thử Hồi Quy (`scripts/`):**
   - [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs): Mở rộng `IN_SCOPE_UI_FILES` từ `80` lên **`84` tệp UI** (+ 2 tệp storefront vào `STRICT_NO_TERNARY_FILES`).
   - [`scripts/tests/test_deal_hunter_multi_platform.ts`](../scripts/tests/test_deal_hunter_multi_platform.ts): Mở rộng **Suite `#63`** từ `12/12` lên **`16/16 PASS`** trên `createProdSchemaD1Harness()` khóa chặt toàn bộ `P0-1`, `P1-1`, `P1-2`, `P2-1..3`.
   - [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) & [`scripts/tests/test_post_55979bb_full_closure.ts`](../scripts/tests/test_post_55979bb_full_closure.ts): Siết trần lỗi TypeScript một chiều từ `1,564` xuống **`1,563`** (`baselineSha: "726d6bc"`).

---

## 3. Các Lệnh Kiểm Thử & Triển Khai Đã Thực Thi (`Tests & Release Pipeline Executed`)

```bash
# 1. Cổng bảo mật Rule 10 & 10-Gate Clean-Worktree Build-Once trên SHA 726d6bc
npm run check:rule10
node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch>/logs --export-dist dist --manifest-out <scratch>/manifest.json

# 2. Xác minh Migration 0084 trên D1 47webdanganh & Deploy gói dist đã kiểm định lên cả 2 miền Pages (Wrangler OAuth)
node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest.json --log-file docs/deploy_all_726d6bc.log

# 3. Hậu kiểm Live HTTP, Policy Routes, Security Probes, TSC Ratchet Log, Log Hygiene & 6-Locale Headless Chrome CDP
node scripts/verify-pages-release.mjs 726d6bc --log-file docs/verify_pages_release_726d6bc.log
node scripts/extract-release-metrics.mjs 726d6bc --write --require-exact
node scripts/verify-policy-links.mjs --expected-sha=726d6bc
node scripts/run-live-security-probes.mjs 726d6bc --log-file=docs/live_security_probes_726d6bc.log
node scripts/update-tsc-baseline.mjs --verify-only --write-log
node scripts/check-docs-logs-utf8.mjs --check-hygiene --sha 726d6bc --log-file docs/log_hygiene_726d6bc.log
```

---

## 4. Kết Quả Thực Tế Trích Xuất Từ Log (`Verified Results`)

Toàn bộ chỉ số dưới đây được trích xuất tự động từ [`docs/release_metrics_726d6bc.json`](release_metrics_726d6bc.json) và các tệp log UTF-8 đã commit:

| Hạng Mục Kiểm Chứng | Kết Quả Thực Tế (`726d6bc`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Auto-Ratchet** | `tscPass1=0`; **`tscPass2=1,563 <= 1,564`** (`delta=-38` vs `1,601`, `diffBaseSha="640b8a0"`, **`checkedChangedTsFiles=43`**, `perFileDiffZeroPassed=true`, `0` regressions, đã siết `tsc-baseline.json` xuống **`1,563`**) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_726d6bc.log`](tsc_ratchet_726d6bc.log) |
| **Rule 10 / i18n (`84/84`) / 6-Lang / Hygiene** | `check:rule10=0` (`TOTAL_VIOLATIONS=0`); `check:i18n=0` (**`84/84` tệp UI**, `0` vi phạm); `check:locale-parity=0` (**`5,551/5,551 × 6`** `vi,en,zh,lo,th,ru`); `check:report-integrity=0`; log hygiene **`checked=164, failed=0`** (`HYGIENE_STRICT_CHECKED=21`, `sha=726d6bc`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`report_integrity_check.log`](report_integrity_check.log), [`log_hygiene_726d6bc.log`](log_hygiene_726d6bc.log) |
| **Lean Budgets & Exact Artifact Match** | **`leanMatchesDeployExact=true`**: `index-Bu5Fd6C5.js = 163,267 B (159.44 KiB < 650 KiB)`, **`AdminApp-CSsk3YDG.js = 260,113 B (254.02 KiB < 600 KiB`, dư `345.98 KiB`)**, `locale-vi = 311.32 KiB`, `locale-en = 260.77 KiB`, `zh = 257.37 KiB`, `lo = 523.87 KiB`, `th = 548.65 KiB`, `ru = 456.11 KiB`, **`_worker.js = 8,259,523 B (7.88 MiB <= 10 MiB)`**, `dist = 2,593 files / 77,868,972 B (74.26 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_726d6bc.json`](release_metrics_726d6bc.json) |
| **Full Regression Suites (`66/66`)** | **`66/66` bộ PASS** (**`335` `✅` + `22` `✓` = `357` pass markers**, `0` failed; gồm **Suite `#63` Deal Hunter `16/16`**, **Suite `#60` RBAC `17/17`** [`24/24` Tier-0], **Suite `#61` 6-Lang `7/7`**, **Suite `#62` `10/10`**, **Suite `#65` `13/13`**, **Seller Portal `48/48`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **D1 `84/84` & Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=d77a55762cddb57e...`), `D1_MIGRATE_VERIFY_EXIT=0` (**`84/84`**, `has_0084=true`, `deal_hunter_tables=6/6`, `deal_hunter_settings=12/11`), Shop `ef103070.universal-mall-shop.pages.dev` (`97` uploaded), Admin `d68bee2a.admin-universal-mall.pages.dev` (`97` uploaded), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_726d6bc.log`](deploy_all_726d6bc.log) |
| **Live Pages, Policy & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=726d6bc` cả 2 miền, `shop_d1_ms: 16–23 ms [16,21,23,19,22]`, `admin_d1_ms: 12–21 ms [21,17,15,12,18]`); **`36/36`** policy routes `200 OK`; Live HTTP Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=726d6bc`, `ADMIN_X_BUILD_ID=726d6bc`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_726d6bc.log`](verify_pages_release_726d6bc.log), [`verify_policy_links_726d6bc.log`](verify_policy_links_726d6bc.log), [`live_security_probes_726d6bc.log`](live_security_probes_726d6bc.log) |
| **Live 6-Locale Deal Hunter HTTP + Chrome CDP (`1366×768` & `390×844`)** | **`28/28 PASS` (`BROWSER_QA_EXIT=0`, `CONSOLE_ERRORS=0`)**: Edge SSR `6/6` locale (`/san-gia`, `/{en,zh,lo,th,ru}/san-gia`) trả `200`, BCP-47 khớp & `7/7` `hreflang`; Anti-SSRF live chặn `http://127.0.0.1/admin` (`400 SSRF_NON_HTTPS_BLOCKED`) & `https://169.254.169.254/...` (`400 SSRF_IP_OR_HOST_BLOCKED`); dán link mẫu Shopee & TikTok trên cả 6 ngôn ngữ hiển thị đầy đủ đối chiếu chéo + `4` voucher + hoàn tiền `+87,600 Core` / `+56,700 Core` với **`0` rò tiếng Việt** trên `en/zh/lo/th/ru`, `overflowPx=0` cả `1366×768` & `390×844`, `0` ảnh vỡ; thanh tìm kiếm chính `/` & `/store` nguyên vẹn `100%` | [`browser_qa_726d6bc.log`](browser_qa_726d6bc.log), [`visual_evidence/deal_hunter_11_12/`](visual_evidence/deal_hunter_11_12/) (`6` ảnh WebP `34.5–71.6 KB <= 350 KB`) |

### Bằng Chứng Trực Quan WebP Đã Nén (`<= 350 KB`)
- [`live_726d6bc_sangia_vi_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_vi_1366x768.webp) (`68,536 B` — Giao diện `/san-gia` Tiếng Việt `1366×768`)
- [`live_726d6bc_sangia_vi_results_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_vi_results_1366x768.webp) (`71,274 B` — Bảng đối chiếu giá Sony WH-CH720N + `+87.600 Core` + 4 Voucher tự khớp)
- [`live_726d6bc_sangia_en_tiktok_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_en_tiktok_1366x768.webp) (`67,988 B` — Giao diện `/en/san-gia` Tiếng Anh dán link TikTok Shop)
- [`live_726d6bc_sangia_en_results_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_en_results_1366x768.webp) (`71,648 B` — Bảng đối chiếu Anker MagGo Qi2 EN + `+56,700 Core` + `0` rò chữ Việt)
- [`live_726d6bc_sangia_zh_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_zh_1366x768.webp) (`67,962 B` — Bảng đối chiếu `/zh/san-gia` Tiếng Trung `0` rò chữ Việt)
- [`live_726d6bc_sangia_vi_mobile_390x844.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_vi_mobile_390x844.webp) (`34,540 B` — Khung nhìn Mobile `390×844` `overflowPx=0`)

---

## 5. Commit ID & Thông Điệp Lưu Trạng Thái Ổn Định (`Commit Hash`)

- **Commit kiến trúc nền tảng (`0084`)**: `07713b0` — `feat(deal-hunter): add multi-tier Shopee & TikTok Deal Hunter engine (Migration 0084, 6 tables, RBAC scopes, 6-lang /san-gia, Admin & Seller portals, Suite #63 12/12)`
- **Commit bản vá cứng hóa Vòng 2 đang chạy Live (`X-Build-Id`)**: **`726d6bc`** (`726d6bc1bf7a7ed457b037882e6635841c17d78e`) — `fix(deal-hunter): close all 6 Round 1 Cold Review findings (P0-1 Tier-0 postback_secret gate, P1-1 seller RBAC, P1-2 84-file i18n, P2-1..3 and Suite #63 16/16)`

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback Method`)

> Lưu ý: Migration `0084_deal_hunter_multi_platform_v1` chỉ bổ sung bảng/chỉ mục/khóa cài đặt mới (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`), không sửa đổi hay xóa bất kỳ cột/dữ liệu cũ nào trên D1 `47webdanganh`. Có thể tắt nóng ngay tức thì qua công tắc `deal_hunter_master_enabled = 'false'` trên Admin `#/deal-hunter`, hoặc hoàn tác commit mã nguồn không phá hủy lịch sử bằng lệnh:

```bash
# Chỉ hoàn tác bản vá Vòng 2 (quay về 07713b0):
git revert 726d6bc

# Hoặc hoàn tác toàn bộ tính năng Deal Hunter (quay về 4b6c075) rồi chạy lại deploy:all:
git revert --no-commit 726d6bc 07713b0
git commit -m "revert(deal-hunter): rollback multi-tier Deal Hunter 0084 commits 726d6bc and 07713b0"
npm run deploy:all
```
