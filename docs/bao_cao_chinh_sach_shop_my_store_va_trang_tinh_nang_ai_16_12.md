# Báo Cáo Triển Khai: Để Trắng Chính Sách Gian Hàng Chưa Cài Đặt (`0110`), Mobile `My Store`, Ô Hero Sao Chép Nhanh Hướng Dẫn AI & Trang Tính Năng Toàn Sàn (`16/12/2026`)

- **Phạm vi thực hiện:** 4 hạng mục theo kế hoạch đã duyệt (`plan_store_policies_mystore_ai_guide_16_12.md`):
  1. Để trắng hoàn toàn 3 mục chính sách gian hàng (`Cam Kết Bảo Hành`, `Chính Sách Hoàn Tiền`, `Bảo Chứng Thanh Toán Sàn`) khi chủ shop chưa cài đặt + bổ sung cột tùy chọn `sellers.payment_guarantee_policy` (**Migration D1 `0110`**).
  2. Đổi vị trí nút `Giỏ hàng` trên thanh điều hướng đáy Mobile (`< 640px`) thành **`My Store`** (tiếng Anh) / **`Shop của tôi`** (tiếng Việt) và đối xứng đủ 6 ngôn ngữ, mở thẳng Kênh Người Bán.
  3. Thay ô xanh `KHO MÃ SỐ 0S / Giao Mã 0s & Bảo Hành` bằng ô giới thiệu gọn + đường dẫn `/llms.txt` + nút sao chép nhanh 1 chạm câu lệnh/đường dẫn cho AI (giữ nguyên khung kích thước cũ trên Desktop & Mobile).
  4. Triển khai trang **Giới Thiệu Toàn Bộ Tính Năng Sàn & Hướng Dẫn Kết Nối AI** (`/features`, `/vi/tinh-nang-san`, `/ai-guide`) đủ 6 ngôn ngữ + nâng cấp `GET /llms.txt` & `/sitemap.xml`.
- **Commit phát hành:** **`d3cacf96`** (`1` migration D1 mới `0110` → **`110/110`**, `0` thư viện `npm` mới, `0` binding Cloudflare trả phí theo Rule 15 [`$0`], giữ nguyên `ALL_SELLER_TABS.length === 17`, `src/App.tsx = 1,495 <= 1,500` dòng, `functions/_worker.ts <= 3,600` dòng, `+0 B` trên `src/locales/*.json`, và `Pine Game Store` nguyên vẹn `ACTIVE`).
- **Số liệu chuẩn hóa:** [`docs/release_metrics_d3cacf96.json`](release_metrics_d3cacf96.json) · [`docs/release_verification_summary.json`](release_verification_summary.json).

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **Tự điền văn bản mặc định cho 3 chính sách gian hàng (`PublicStoreView.tsx`, `SellerStorefrontStudio.tsx`, `SellerCenterView.tsx`)**:
   - Khi chủ gian hàng chưa thiết lập chính sách (`warranty_policy = ""`, `refund_policy = ""`), giao diện tự chèn nội dung mặc định (`Bảo hành 24H 1 đổi 1...`, `Hoàn 100% Core...`, `Giao mã tự động 0 giây và giữ tiền bảo vệ...`), và bảng `sellers` chưa có cột `payment_guarantee_policy` để chủ shop tự cấu hình hoặc bỏ trống mục thứ 3.
2. **Trùng nút Giỏ hàng trên Mobile & ô Hero phụ chưa phục vụ kết nối AI (`UniversalMallView.tsx`)**:
   - Thanh điều hướng đáy Mobile lặp lại nút Giỏ hàng vốn đã có trên thanh đầu trang thay vì mở trực tiếp Kênh Người Bán (`My Store`); còn ô xanh cạnh banner chính chỉ lặp thông điệp lối tắt bên dưới thay vì cho khách chép nhanh liên kết/câu lệnh `/llms.txt` để AI cá nhân hiểu toàn bộ sàn và hướng dẫn kết nối MCP.
3. **Thiếu trang tổng hợp tính năng sàn dành cho cả người dùng & trợ lý AI (`PlatformFeaturesView.tsx`, `agent_protocol_routes.ts`)**:
   - Sàn chưa có trang tổng quan chuyên biệt gom đủ 15 nhóm tính năng (Người mua, Người bán, AI & MCP, Thanh toán & Bảo mật) cùng hướng dẫn 3 bước gắn AI quản lý tài khoản và bản `/llms.txt` hướng dẫn trực tiếp cho AI.

---

## 2. Danh Sách Tệp Đã Sửa / Tạo Mới (`26` tệp trong commit `d3cacf96`)

- **Migration D1 `0110` & Backend (`7` tệp):**
  - `functions/migrations/0110_seller_payment_guarantee_policy_v1.sql` *(mới)* — `ALTER TABLE sellers ADD COLUMN payment_guarantee_policy TEXT;`.
  - `schema/d1_prod_schema.sql` & `scripts/verify-and-apply-d1-migrations.mjs` — đồng bộ Bộ 3 D1 (`110/110`, idempotent check `pgp_0110_col`).
  - `functions/api/seller/index.ts` & `functions/api/stores/[slug]/index.ts` — nhận/lưu/trả `payment_guarantee_policy` (cho phép chuỗi rỗng `""`, không tự điền mặc định, có fallback `SELECT` tương thích fixture cũ).
  - `functions/routes/agent_protocol_routes.ts` — nâng cấp `GET /llms.txt` với mục `Instructions for AI Assistants`, danh sách tính năng Người mua/Người bán, quy trình kết nối MCP (`/api/mcp/buyer`, `/api/mcp/seller`), mẫu khóa an toàn `wcg_ai_usr_CHANGE_ME`/`wcg_sk_CHANGE_ME` và liên kết `/en/features`, `/vi/tinh-nang-san`.
  - `functions/routes/sitemap_routes.ts` — bổ sung `/features` và `/vi/tinh-nang-san` vào `/sitemap.xml`.
- **Storefront, Seller UI & Routing (`7` tệp):**
  - `src/components/seller/PublicStoreView.tsx`, `SellerStorefrontStudio.tsx`, `SellerCenterView.tsx` — để trắng tuyệt đối 3 ô chính sách & tab `Hồ Sơ & Chính Sách` khi chưa cấu hình, bổ sung ô cấu hình mục thứ 3 trong Seller Studio/Center.
  - `src/components/mall/UniversalMallView.tsx` — đổi ô #3 Mobile Bottom Nav sang `<a href={getSellerPortalHref(language)} data-testid="mobile-nav-my-store">` (`min-h-[48px]`, `leading-tight pb-0.5`), thay ô xanh Hero trong đúng khung kích thước cũ thành `hero-ai-connect-banner` kèm nút sao chép 1 chạm `hero-ai-copy-btn` (không disable khi copied, đổi icon `Copy → Check`, `<span role="status">` bên ngoài nút, `legacyCopy` fallback + `\u00A0` dedupe), gắn nhánh lazy `platform-features` và breadcrumb.
  - `src/components/showcase/PlatformFeaturesView.tsx` *(mới, lazy-loaded)* — trang tính năng toàn sàn: hộp Copy AI Prompt + `/llms.txt`, 15 thẻ tính năng lọc 5 nhóm vai trò (`Tất cả | Người mua | Người bán | AI & MCP | Bảo mật`), cẩm nang 3 bước kết nối Buyer/Seller MCP kèm JSON mẫu, CTA mở gian hàng/tài khoản.
  - `src/App.tsx` (`1,495 <= 1,500` dòng) & `src/utils/appRoutingHelpers.ts` — đăng ký tuyến `/features`, `/tinh-nang-san`, `/ai-guide` (đủ tiền tố 6 ngôn ngữ).
- **12 Gói Locale 6 Ngôn Ngữ (`+0 B` trong `src/locales/*.json`), i18n Guard & Test (`15` tệp):**
  - `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` (+80 khóa đối xứng) & `src/locales/packs/seller-{vi,en,zh,th,lo,ru}.json` (+4 khóa đối xứng).
  - `scripts/check-hardcoded-i18n.cjs` — đăng ký `PlatformFeaturesView.tsx` vào `IN_SCOPE_UI_FILES` & `STRICT_NO_TERNARY_FILES` (`188/188`).
  - `scripts/tests/test_store_policies_mystore_ai_guide.ts` *(mới — **Suite `#111`**, `7/7 PASS`)*, `scripts/tests/test_digital_subsections_en_default_geo_ip.ts` (`Suite #78`, `5/5 PASS`), `package.json`.

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Trong Repo (UTF-8)

| Cổng kiểm chứng | Kết quả thực tế (`d3cacf96`) | Tệp bằng chứng trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10 PASS`**, `0` skipped | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | Pass 1: `0`; Pass 2: **`1,222 <= 1,224`** (`perFileDiffZeroPassed=true`, `210` files) | [`docs/tsc_ratchet_d3cacf96.log`](tsc_ratchet_d3cacf96.log) |
| **Toàn bộ bộ kiểm thử tự động** | **`111/111` suites PASS** (`561 ✅ + 22 ✓ = 583` markers, `0` fail; Suite `#111` `7/7`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Rule 10 Secrets / i18n / Parity / Hooks** | `rule10=0`, `i18n=0/0` (`188/188`, `210/210`), `parity=0` (`6,729 × 6` + `6 × 6` packs), `hooks=0` | [`docs/i18n_check.log`](i18n_check.log) · [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **Lean Budget & Exact Artifact Match** | `index=185.61 KiB`, `AdminApp=237.05 KiB`, `th-CaTs5ft3.js=648.49 KiB (< 650)`, `_worker.js=7.20 MiB (<= 8.20)`, **`leanMatchesDeployExact=true`** | [`docs/release_metrics_d3cacf96.json`](release_metrics_d3cacf96.json) |
| **D1 `0110` Remote & Dual Cloudflare Pages Deploy** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE/POST=0`, **`D1 110/110`** (`has_0110=true`, `pgp_0110_col=true`), Shop `13c39f51` (`159`), Admin `1720c3e9` (`159`) | [`docs/deploy_all_d3cacf96.log`](deploy_all_d3cacf96.log) |
| **Live Security, Policy & Feature Probes (`X-Build-Id=d3cacf96`)** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, `/api/health` `200`, `minhgu-a33adb` `3/3` chính sách `""`, `/llms.txt` `200` (`7,188 B`), `/sitemap.xml` có `/features` & `/vi/tinh-nang-san`, `Pine Game Store` **`ACTIVE`** | [`docs/live_security_probes_d3cacf96.log`](live_security_probes_d3cacf96.log) · [`docs/live_policy_links_d3cacf96.log`](live_policy_links_d3cacf96.log) |
| **Live Visual QA (Headless Chrome CDP fallback `GEMINI.md §1`)** | **`7/7 PASS`** (Desktop `1366×768` & Mobile `390×844` trên `/vi/gian-hang/minhgu-a33adb`, `/`, `/en/`, `/vi/tinh-nang-san`, `/en/features`: `0` console/net/overflow/brokenImg/glyph, `copyCheck=true`, `cards=15`, F5 giữ trạng thái) + **`VISUAL_INSPECTION: PASS`** (`7/7` WebP `53.8–99.5 KiB <= 350 KB`) | [`docs/visual_qa_d3cacf96.log`](visual_qa_d3cacf96.log) · [`docs/visual_evidence/policies_mystore_ai_guide_16_12/`](visual_evidence/policies_mystore_ai_guide_16_12/) |

> **Ghi chú minh bạch (`GEMINI.md §1`):** Phiên hiện tại chưa kết nối trực tiếp MCP `chrome-devtools`, nên kiểm thử trực quan trình duyệt đã sử dụng **Headless Chrome CDP** trực tiếp trên bản live `d3cacf96` (Desktop `1366×768` & Mobile `390×844`, VI & EN, bấm chuột thật lên nút Copy & tải lại `F5`) kết hợp thẩm định pixel độc lập bởi subagent `research` trên toàn bộ `7/7` ảnh WebP (`VISUAL_INSPECTION: PASS`). Ghi nhận thêm 1 điểm đánh bóng nhỏ không chặn phát hành: trên Mobile `/en/features`, khung câu lệnh monospace đang dùng `break-all` nên ngắt giữa từ tiếng Anh ngắn (`break-words` sẽ gọn mắt hơn ở đợt tinh chỉnh sau).

---

## 4. Kết Quả Thực Tế Trên Production

- **Client Storefront:** `https://universal-mall-shop.pages.dev` (deployment `https://13c39f51.universal-mall-shop.pages.dev`, `X-Build-Id: d3cacf96`, `/api/health` `200 OK`).
- **Admin Console:** `https://admin-universal-mall.pages.dev` (deployment `https://1720c3e9.admin-universal-mall.pages.dev`, `X-Build-Id: d3cacf96`, `/api/health` `200 OK`).
- **Kiểm chứng thực tế từng hạng mục live:**
  1. `GET /api/stores/minhgu-a33adb` trả `warranty_policy: ""`, `refund_policy: ""`, `payment_guarantee_policy: ""`; mở `/vi/gian-hang/minhgu-a33adb` (`1366×768`) và chuyển sang tab `Hồ Sơ & Chính Sách` xác nhận cả 3 ô chính sách để trắng hoàn toàn, không tự điền nội dung mẫu.
  2. Trên Mobile `390×844`: ô #3 thanh đáy hiển thị **`Shop của tôi`** (`href="/vi/seller"`, `48px` touch target) trên `/` và **`My Store`** (`href="/seller"`) trên `/en/`, icon Giỏ hàng vẫn giữ nguyên ở thanh trên.
  3. Trên cả Desktop (`368×125 | 368×125`) và Mobile (`185×100 | 185×100`), ô xanh AI Quick-Connect nằm gọn khít khung ô cũ ngang hàng `MỞ SHOP 0Đ`, bấm nút sao chép đổi icon `Check` mượt (`disabled=false`) mà không điều hướng nhầm.
  4. Mở `/vi/tinh-nang-san` và `/en/features` hiển thị đầy đủ 15 thẻ tính năng, 5 tab lọc vai trò, hộp sao chép câu lệnh AI, hướng dẫn 3 bước Buyer/Seller MCP, `GET /llms.txt` (`200 OK`, `7,188 B`) & `/sitemap.xml` cập nhật đầy đủ, `Pine Game Store` nguyên vẹn `ACTIVE`.

---

## 5. Commit ID & Khôi Phục (`Rollback`)

- **Code commits:**
  - `d3cacf96` (`d3cacf96112a2c36f62f3239a7c6237320ecd056`) — Để trắng 3 chính sách gian hàng (`0110`), Mobile `My Store`, ô Hero AI Copy & trang `/features` + `/llms.txt`.
  - `c5c655ed` — Nâng cấp mẫu câu sao chép thành **Self-Contained AI Playbook Prompt** đủ 6 ngôn ngữ (hoạt động 100% cả trên app AI không tự mở URL như Gemini Mobile) + mở tường minh 6 bot AI trong `public/robots.txt` + mở rộng Suite `#111` (`8/8 PASS`).
  - `7ee4fc42` (`7ee4fc428dc1a2f59fb5c703ba615852791e73ce`) — Cố định `wordBreak: 'normal', overflowWrap: 'anywhere'` trên `<pre>` của `PlatformFeaturesView.tsx` (hết ngắt giữa từ tiếng Anh/Việt trên Mobile `390×844` do `.font-mono { word-break: break-all }`).
- **Kiểm chứng bản nâng cấp cuối `7ee4fc42`:**
  - 10-Gate Clean-Worktree: **`10/10 PASS`** (`111/111` suites, `tscPass2=1,222 <= 1,224`, `th-CaTs5ft3.js=648.49 KiB`, `_worker.js=7.20 MiB`, **`leanMatchesDeployExact=true`** — [`docs/release_metrics_7ee4fc42.json`](release_metrics_7ee4fc42.json), [`docs/tsc_ratchet_7ee4fc42.log`](tsc_ratchet_7ee4fc42.log)).
  - Dual Pages Deploy & Live Probes: `DEPLOY_ALL_EXIT=0` (Shop `https://002519e9.universal-mall-shop.pages.dev`, Admin `https://da85a6b8.admin-universal-mall.pages.dev`, `X-Build-Id=7ee4fc42` — [`docs/deploy_all_7ee4fc42.log`](deploy_all_7ee4fc42.log)), Security **`8/8 PASS`** ([`docs/live_security_probes_7ee4fc42.log`](live_security_probes_7ee4fc42.log)), Policy **`36/36 HTTP 200`** ([`docs/live_policy_links_7ee4fc42.log`](live_policy_links_7ee4fc42.log)), `robots.txt` (`974 B`) mở tường minh `6` bot AI & `/llms.txt`.
  - Live Clipboard & Visual QA ([`docs/visual_qa_7ee4fc42.log`](visual_qa_7ee4fc42.log)): **`3/3 PASS`** (`mobile_home_vi_clipboard`: sao chép thực tế `2.544` ký tự đủ `BẢN TÓM TẮT CHÍNH THỨC`, `https://universal-mall-shop.pages.dev/api/mcp/buyer`, `/api/mcp/seller`, `X-Device-Id`, `0` placeholder sót; `features_desktop_vi_7ee4fc42.webp` `90.2 KiB` & `features_mobile_en_7ee4fc42.webp` `94.9 KiB`: `preH=224px`, `wordBreak=normal`, `overflowWrap=anywhere`, `0px` overflow) + **`VISUAL_INSPECTION: PASS`**.
- **Lệnh khôi phục an toàn (`Zero Destructive Git`):**
  ```bash
  git revert --no-commit 7ee4fc42 c5c655ed d3cacf96
  git commit -m "revert: rollback blank store policies, mobile My Store nav & Platform Features AI guide"
  # Cột sellers.payment_guarantee_policy (Migration 0110) mang tính cộng thêm an toàn, không cần xóa cột D1;
  # Deploy lại bằng gói sạch đã kiểm chứng hoặc Rollback deployment trên Cloudflare Pages về bản 6428232d.
  ```
