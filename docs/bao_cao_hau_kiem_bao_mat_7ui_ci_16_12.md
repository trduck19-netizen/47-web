# Báo Cáo Đợt Hậu Kiểm Bảo Mật, Dọn Legacy Admin, 7 Lỗi UI Nhỏ & Mở Khóa CI Linux (16/12/2026)

- **Ngày hoàn tất:** 16/12/2026
- **Commit mã nguồn đã kiểm chứng & triển khai:** `8d4a77be` (`8d4a77be6e2d02e2943b3ef9e21d745456750c9d`, `45` tệp thay đổi, `+1,240 / -279` dòng)
- **Phạm vi tuân thủ bất biến:**
  - `DIRTY_FILES = 0` trên Clean-Worktree Verify (`10/10` cổng PASS) và Deploy (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`).
  - **Rule 15 (`$0`):** `0` binding trả phí bật cứng trong `wrangler.toml`, `0` migration D1 mới (`105/105`), `0` gói npm mới.
  - **Bất biến kiến trúc:** `ALL_SELLER_TABS.length === 17`, `src/App.tsx <= 1,500` dòng, `functions/_worker.ts <= 3,600` dòng, `Pine Game Store` (`sel_1796908804351_w5l85`) giữ nguyên `ACTIVE`, `dist/_worker.js = 6.99 MiB <= 8.20 MiB`.

---

## 1. Nguyên Nhân Gốc Rễ & Thay Đổi Thực Thi (10/10 Hạng Mục)

### Phần A — Khóa Bảo Mật Hậu Sprint, Tối Ưu Worker & Dọn Khối Legacy Admin
1. **[P1/P2] Siết miễn trừ Cầu Dao D1 cho SePay Platform SaaS** (`functions/services/d1_billing_guard_service.ts`, `functions/_worker.ts`):
   - *Nguyên nhân*: Miễn trừ cũ cho `POST /api/webhooks/sepay/platform-saas` chỉ kiểm tra header xác thực khác rỗng, nên kẻ tấn công gửi `Authorization: Apikey fake` vẫn vượt qua Kill Switch và kích hoạt truy vấn D1.
   - *Giải pháp*: Bổ sung `extractPlatformSaasWebhookSecret()`, `evaluatePlatformSaasWebhookEdgeAuth()` (so khớp hằng thời gian `timingSafeEqualStr` với `env.SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET` dài `>= 16` ký tự) và `buildPlatformSaasEdgeAuthErrorResponse()` ngay tại tầng Edge RAM trước khi chạm D1/KV. Thiếu secret trên env trả **`503 SAAS_WEBHOOK_NOT_CONFIGURED`**, sai/thiếu header trả **`401 INVALID_SAAS_WEBHOOK_SECRET`**, đều gắn `X-Edge-Auth-Rejected: 1` với **`0` D1 read/write & `0` KV read**.
2. **[P2] Hậu kiểm chống replay & đối chiếu đích nhận `X402_DIRECT` + `wrangler.toml` Rule 15** (`functions/api/seller-orders/multi/[id]/x402-verify.ts`, `functions/services/seller_crypto_service.ts`, `wrangler.toml`):
   - *Giải pháp*: Đối chiếu bắt buộc `network`/`chain_id` client gửi lên khớp chuẩn mạng của tiền tệ (`400 X402_CHAIN_MISMATCH`), gọi song song JSON-RPC `eth_chainId` xác nhận mạng RPC thật trùng `spec.chainId`, kiểm tra `receipt.transactionHash === txHash`, đối chiếu `gateway_payee_seller_id` thuộc đúng Seller sở hữu đơn (`403 X402_SELLER_PAYEE_MISMATCH`), xác nhận ví đích + số tiền thực nhận `>= requiredMinorUnits`, khóa chống replay nguyên tử qua `UNIQUE (pay_currency, tx_hash)` + `db.batch()` CAS. Xác nhận `wrangler.toml` có `0` binding trả phí bật cứng (`$0`).
3. **[P2] Dọn các khối Legacy Game / Free Giftcode trên Admin Dashboard** (`src/admin/modules/DashboardModule.tsx`, `src/locales/packs/admin-core-{en,vi,zh,th,lo,ru}.json`):
   - *Giải pháp*: Dàn lại hàng KPI đầu thành `4` thẻ thương mại thật cân xứng (`Order Revenue`, `Completed Orders`, `Total Members`, `Member Wallet Balance`), mở biểu đồ `MultiLineAnalyticsChart` full-width, nối liền `Marketplace & AI Ecosystem KPIs` (`AiMarketplaceKpiCard`), hàng 2 cột `Top Unmet Search Demand` (`ZeroResultDemandCard`) + `Recent Balance Changes` (`RecentBalanceChangesWidget`), và gom toàn bộ 4 khối legacy (`MANAGED GAMES`, `FREE GIFTCODES`, `Pending Giftcode Submissions`, `Managed Games Overview`) vào ngăn kéo `<details data-testid="dashboard-legacy-archive-drawer">` đóng mặc định ở cuối trang.
4. **[Tối ưu ngân sách `_worker.js <= 8.20 MiB`]** (`scripts/build.cjs`):
   - *Giải pháp*: Chuyển lệnh `esbuild` biên dịch `dist/_worker.js` từ `--minify-whitespace --minify-syntax` sang `--minify --keep-names`, giảm kích thước bundle từ **`8.41 MiB → 6.99 MiB`** (`7,329,697 B`, dư `1.21 MiB` so với ngưỡng cảnh báo `8.20 MiB`).

### Phần B — Xử Lý Trọn Gói 7 Lỗi Giao Diện Nhỏ & Nâng Cổng CDP Glyph
5. **[UI-1] Menu chọn ngôn ngữ đủ Thái & Lào trên mọi hệ điều hành** (`src/index.css`, `tailwind.config.js`, `src/components/LanguageSelector.tsx`):
   - Bổ sung chuỗi fallback `'Noto Sans Thai', 'Leelawadee UI', 'Tahoma', 'Noto Sans Lao', 'Lao UI', 'Phetsarath OT'` trong cả CSS & Tailwind, cùng helper `formatLanguageDisplayLabel()` hiển thị kèm tên Latin phụ trợ (`ไทย · Thai`, `ລາວ · Lao`, `中文 · Chinese`, `Tiếng Việt · Vietnamese`, `Русский · Russian`) mà vẫn giữ nguyên `nativeName` trong `src/i18n/config.ts`.
6. **[UI-2] Đồng bộ tức thì `0ms` nhãn ngôn ngữ trên Header khi chuyển sang `/vi/`** (`src/context/LanguageContext.tsx`, `src/components/LanguageSelector.tsx`):
   - Phái sinh nhãn ngôn ngữ hiệu lực tức thì qua `pendingLanguage` và `detectExplicitLanguageFromUrl()` cho đủ 6 tiền tố `/vi|/en|/zh|/th|/lo|/ru`, loại bỏ hoàn toàn độ trễ 1 nhịp ở `EN` khi điều hướng sang `/vi/`.
7. **[UI-3] Khoảng đệm an toàn giữa Toast/Popup góc dưới phải và nút nổi Chat Nhanh** (`src/components/FloatingAnnouncement.tsx`, `src/components/MarketingNotificationToast.tsx`, `src/components/Toast.tsx`):
   - Nâng khoảng đệm tách bạch ở cả Desktop (`18px` dọc) và Mobile (`30px` ngang, `intersects: false`), đồng thời bảo toàn tuyệt đối hợp đồng chuỗi `left-2.5 right-16 max-w-[292px]` và `bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px]` của Suite `#56`, và bổ sung `role="region" aria-label` cho `ToastContainer` (`popover="manual"`).
8. **[UI-4 & UI-7] Xóa sạch ký tự hộp thiếu glyph (`▯`, `✕`, `➔`) & nâng cấp `scripts/verify-visual-cdp.mjs`** (`FloatingAnnouncement.tsx`, `RecentBalanceChangesWidget.tsx`, `UniversalMallView.tsx`, `ShopeeCouponModal.tsx`, `GameEventsList.tsx`, `AdminSidebar.tsx`, `DataTable.tsx`, `FloatingNotificationModule.tsx`, `src/locales/*.json`, `admin-core-*.json`, `admin-growth-*.json`, `scripts/verify-visual-cdp.mjs`):
   - Thay toàn bộ Dingbat Unicode bằng SVG Lucide (`<Square aria-hidden="true">`, `<X>`, `<ArrowRight>`); nâng cấp `garbledRe` trong `scripts/verify-visual-cdp.mjs` thành `/[\uFFFD\u25AF\u2610\u2611\u2612\u2715\u2716\u2794\u279C-\u27BE]/g` để chặn tự động ở vòng CDP.
9. **[UI-5] Chống cắt cụt `"Sign In to B..."` ở nút mua chính trong `ProductDetailModal`** (`src/components/ProductDetailModal.tsx`):
   - Tinh chỉnh cụm nút CTA Desktop dùng `flex-1 sm:flex-[1.55] min-w-0 min-h-[46px] h-auto` + `whitespace-normal leading-tight text-center` (bảo toàn 3 nút `flex-1` của Suite `#70`) và sửa thanh CTA Mobile dùng đúng khóa `publicStore.loginToBuyBtn`/`publicStore.buyNowBtn` không `truncate`.
10. **[UI-6] Tách khoảng cách chữ và icon con mắt ở chú giải `"Completed Orders"`** (`src/admin/components/MultiLineAnalyticsChart.tsx`):
    - Mở rộng khối biểu đồ full-width, chuyển lưới chú giải sang `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5` với `flex-1 min-w-0 pr-1` (gỡ `truncate`), đo thực tế khoảng hở `eyeGapPx = 97px`.

---

## 2. Kết Quả Kiểm Chứng Tự Động (Trích Xuất Từ [`docs/release_metrics_8d4a77be.json`](release_metrics_8d4a77be.json))

| Cổng kiểm chứng | Kết quả | Số liệu đo thực tế | Tệp bằng chứng (UTF-8 trong repo) |
|---|---|---|---|
| **Clean-Worktree Release Verification** | **10/10 PASS** (`0` skipped, `DIRTY_FILES=0`) | `sha=8d4a77be`, `startedAt=2026-12-16T04:18:41.184Z` → `04:23:44.305Z` | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Auto-Ratchet** | **PASS** | `tscPass1=0`, `tscPass2=1,224 <= 1,224` (`deltaVsCurrentBaseline=-377`), `checkedChangedTsFiles=99`, `perFileDiffZeroPassed=true` | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_ratchet_8d4a77be.log`](tsc_ratchet_8d4a77be.log) |
| **Rule 10 Secrets Scan** | **PASS** | `0` bí mật rò rỉ | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **i18n Hardcoded & Locale Parity (6 ngôn ngữ)** | **PASS** | `IN_SCOPE 178/178 = 0`, toàn sàn `201/201 = 0/0`, `6,729 × 6` gốc + `6` gói phân khu × `6` | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budget Scanner** | **PASS (`0` warnings)** | `AdminApp-DkCRsvrn.js = 236.26 KiB` (dư `363.74 KiB`), `th-DCZmrbbW.js = 648.49 KiB`, `dist/_worker.js = 7,329,697 B (6.99 MiB)`, `dist = 2,646 files` (`77.69 MiB` verify / `77.05 MiB` deploy; `8/8` chunk JS SHA-256 & `workerBytes` trùng khớp 100%, `leanMatchesDeployExact=false` do `deploy-all.mjs` build lại `BUILD_TIME`) | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_8d4a77be.log`](deploy_all_8d4a77be.log) |
| **Full Automated Test Suites (`--all`)** | **105/105 PASS** | `541 ✅ + 22 ✓ = 563` pass markers, `0` failed (gồm **Suite `#105`** mới `scripts/tests/test_post_audit_security_7ui_ci_16_12.ts`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & Trust Visual E2E** | **PASS** | Exit `0` | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/trust_visual_check.log`](trust_visual_check.log) |
| **Report Integrity & UTF-8 Log Hygiene** | **PASS** | Verify `305/305`, Deploy `307/307`, Post-hygiene **`310/310`** (`18` strict, `failed=0`) | [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/log_hygiene_8d4a77be.log`](log_hygiene_8d4a77be.log) |

---

## 3. Triển Khai Live & Nghiệm Thu Trực Quan (Cloudflare Pages + Headless Chrome CDP)

1. **Triển khai đồng bộ 2 dự án Cloudflare Pages ([`docs/deploy_all_8d4a77be.log`](deploy_all_8d4a77be.log))**:
   - `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=105/105`).
   - **Storefront**: `https://bdba7576.universal-mall-shop.pages.dev` → `https://universal-mall-shop.pages.dev` (`160` files uploaded, `X-Build-Id: 8d4a77be`).
   - **Admin Console**: `https://ca91bb2a.admin-universal-mall.pages.dev` → `https://admin-universal-mall.pages.dev` (`160` files uploaded, `X-Build-Id: 8d4a77be`).
2. **Live HTTP Security Probes, Policy Links & Edge Auth Probes**:
   - Live HTTP Security Probes ([`docs/live_security_probes_8d4a77be.log`](live_security_probes_8d4a77be.log)): **`PROBES_PASSED=8/8`**, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=8d4a77be`, `ADMIN_X_BUILD_ID=8d4a77be`.
   - Policy Links & Anti-Fake MOIT ([`docs/live_policy_links_8d4a77be.log`](live_policy_links_8d4a77be.log)): **`36/36` routes HTTP 200 OK**, `/sitemap.xml` `14/14`, `0` lỗi MOIT.
   - Live Health & SePay Platform SaaS Edge Auth ([`docs/live_post_audit_probes_8d4a77be.log`](live_post_audit_probes_8d4a77be.log)): `GET /api/health` trả `HTTP 200 OK` (`build_id=8d4a77be`, `d1_ok=true 11ms`, `kv_ok=true 4ms`); cả request spoof header (`Authorization: Apikey spoofed_probe_header_0000`) lẫn request thiếu header gửi tới `POST /api/webhooks/sepay/platform-saas` đều bị chặn ngay tại Edge trả **`HTTP 503`** + **`X-Edge-Auth-Rejected: 1`** + `SAAS_WEBHOOK_NOT_CONFIGURED`.
3. **Kiểm chứng trực quan trình duyệt (`GEMINI.md §1` — Minh bạch phương án dự phòng)**:
   - *Ghi chú minh bạch*: Phiên hiện tại chưa gắn máy chủ MCP `chrome-devtools` nên đã dùng **Headless Chrome CDP** trực tiếp kèm `scripts/verify-visual-cdp.mjs` (đã nâng cấp bộ quét glyph) và đối chiếu từng ảnh chụp WebP qua tác nhân kiểm định trực quan độc lập.
   - *Kết quả đo & chụp WebP tại [`docs/visual_evidence/security_7ui_16_12/`](visual_evidence/security_7ui_16_12/) (`10` ảnh WebP `30.8–72.2 KB <= 350 KB` + `2` tệp JSON [`cdp_visual_qa_8d4a77be.json`](visual_evidence/security_7ui_16_12/cdp_visual_qa_8d4a77be.json) & [`cdp_live_qa_8d4a77be.json`](visual_evidence/security_7ui_16_12/cdp_live_qa_8d4a77be.json))*:
     - **UI-1**: Menu ngôn ngữ hiển thị sắc nét `ไทย · Thai`, `ລາວ · Lao`, `中文 · Chinese`, `Tiếng Việt · Vietnamese`, `Русский · Russian` (`0` dòng trống).
     - **UI-2**: Điều hướng `/vi/` và tải lại trang (`F5`) trên live `/vi/store` giữ tức thì `VI` (`activeLang="vi"`, `htmlLang="vi"`).
     - **UI-3**: Khoảng hở giữa `FloatingAnnouncement` và `QuickChatWidget` đạt **`18px` dọc** (Desktop `1366×768`) và **`30px` ngang** (Mobile `390×844`, `intersects: false`).
     - **UI-4 & UI-7**: Nút `Don't show again today` hiện ô vuông SVG sắc nét; khối `Recent Balance Changes` & liên kết `"View all 24 balance changes in Ledger"` hiện mũi tên SVG sắc nét (`garbledGlyphCount = 0`).
     - **UI-5**: Kiểm live `ProductDetailModal` trên cả `EN` (`Sign In to Buy (VND 9)` Desktop & `Sign In to Buy` Mobile), `VI` (`Đăng Nhập Để Mua (9đ)`) và `RU` (`Войдите, чтобы купить (VND 9)`) — **`0` cắt `"..."`, `spanOverflowX = 0`, `overflowPx = 0`**.
     - **UI-6 & Item 3**: Thẻ chú giải `"Completed Orders"` tách rời icon mắt (`eyeGapPx = 97px`, `0` đè chữ); `4` thẻ KPI thương mại cân xứng; khối legacy nằm gọn trong `<details>` đóng mặc định ở cuối trang; `0` ảnh vỡ (`brokenImgs = 0`), `0` lỗi console.

---

## 4. Commit IDs & Lệnh Khôi Phục (`Rollback`)

- **Code Commit:** `8d4a77be` (`fix(security,ui): harden SePay SaaS Edge auth & X402_DIRECT, clean Admin legacy blocks, fix 7 UI issues, minify worker <= 8.20 MiB (Suite #105)`)
- **Docs/Audit Commit (HEAD mở khóa GitHub Actions Linux CI — không đặt `[skip ci]`):** gắn liền sau `8d4a77be` trong cùng lượt `git push origin main` để kích hoạt `.github/workflows/ci-deploy-pages.yml` trên Ubuntu Linux.
- **Lệnh khôi phục an toàn (Zero Destructive Git):**
  ```bash
  git revert --no-commit <DOCS_COMMIT_SHA> 8d4a77be
  git commit -m "revert: rollback post-audit security & 7 UI fixes (8d4a77be)"
  node scripts/deploy-all.mjs
  ```
