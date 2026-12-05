# Báo Cáo Đợt Phát Hành #550 — Hậu Kiểm Hợp Nhất `3aa639a` (Koda `§1–§5` + Anti `P0/P1/P2`) (05/12/2026)

- **Ngày phát hành**: `05/12/2026`
- **Chuỗi commit mã nguồn đã triển khai live**: `d2a027b` (triển khai Migration `0078` + `95` tệp frontend) → **`fb59add`** (đồng nhất 3 tầng SSOT `/api/stats` ↔ `/api/admin/dashboard/stats`)
- **Môi trường live đã xác minh (`X-Build-Id: fb59add`)**:
  - **Web Khách (Storefront + Cổng Đối Tác Ngoài + Cổng Người Bán)**: https://universal-mall-shop.pages.dev (frontend `95` tệp ở `https://146b7c8d.universal-mall-shop.pages.dev` → Worker `fb59add` tại `https://fe2eb545.universal-mall-shop.pages.dev`)
  - **Web Quản Trị (Admin Console)**: https://admin-universal-mall.pages.dev (frontend `95` tệp ở `https://670237a1.admin-universal-mall.pages.dev` → Worker `fb59add` tại `https://58c76742.admin-universal-mall.pages.dev`)
- **Ranh giới an toàn bảo toàn 100%**:
  - `0` thay đổi trong `apps/scamer/**`.
  - Cờ Peer Market Pilot giữ nguyên **TẮT** (`enabled: false, allow_create: false`).
  - **KHÔNG** xoay, thu hồi hay sửa khóa D1 `key_system_master`.
  - **KHÔNG** tự thay đổi các hạng mục thuộc quyết định chủ sở hữu (Wilson §6 / Group B: `GEMINI_API_KEY`, `CRON_SECRET` trong GitHub Secrets, quyền token D1 `7403`, pháp nhân MOIT `moitStatus="NONE"`).

---

## 1. Bảng Đối Chiếu Toàn Bộ Hạng Mục Đã Xử Lý (`Koda §1–§5` + `Anti P0/P1/P2`)

| Nhóm | Hạng Mục Hậu Kiểm | Giải Pháp Kỹ Thuật Đã Triển Khai | Bằng Chứng Kiểm Chứng |
| --- | --- | --- | --- |
| **Koda §1** | Phím `Escape` đóng modal/dropdown Admin | Nối `useModalEscape` vào **100% (30/30)** tệp `src/admin/**/*.tsx` có overlay `fixed inset-0` + 3 dropdown `AdminTopbar.tsx` (gồm `"Tạo Nhanh"`) + 5 modal `ApiKeysModule.tsx` (gồm `"Cài Đặt Phân Quyền Cho Khóa API"`). | `test:post-audit-3aa639a` (T1) + Chromium thật trên `dist/` `fb59add` (`docs/admin_escape_browser_fb59add.log`, `ADMIN_ESCAPE_BROWSER_EXIT=0`). |
| **Koda §2 + Anti P1 #1** | Pay-Core Orphan `SOLD` Code & Stale Attempt Reaper | Tạo `functions/services/pay_core_reaper_service.ts` (`reapOrphanPayCoreAndSoldCodes`) nối vào `POST /api/cron/billing-sweep`: thu hồi `SOLD → IN_STOCK` (`CANCELLED/EXPIRED/FAILED`), `SOLD → RESERVED` (`PENDING_PAYMENT`), không chạm đơn `PAID`, bù Core đúng 1 lần idempotent (`idempotencyId`) cho attempt quá lease, ghi `admin_audit_logs` (`PAY_CORE_ORPHAN_REAPER`). | `test:post-audit-3aa639a` (T2) + `test:post-audit-2981b5b` (`16/16 PASS`). |
| **Anti P0 #1–#3 + Koda §5.4** | Tài chính Tài trợ nguyên tử + Chống Overbooking + Bid quá ngày | Migration `0078` (`sponsored_financial_ops`, `sponsored_auction_settlements`, `sponsored_order_attributions`, `needs_manual_forfeit`); gom trừ/hoàn tiền + sổ cái + tạo/đổi trạng thái vào **1 `db.batch()`** có rào `NOT NULL` (0 lệch số dư ở cả `MEMBER_CORE` & `SELLER_REVENUE`, 0 `.catch(()=>{})` nuốt lỗi sổ cái); hợp nhất kiểm tra sức chứa slot Fixed + Auction + Admin Grant; thêm lease độc quyền + `PARTIAL_RETRY` + hoàn tiền trước đổi trạng thái + quét hoàn-chỉ-hoàn (`REFUNDED_EXPIRED_UNSETTLED`) cho bid quá ngày. | `test:post-audit-3aa639a` (T6, T7) + `test:sponsored-slots` (`10/10 PASS`) + remote D1 `78/78` (`has_0078=true`). |
| **Koda §5.1, §5.2, §5.3, §5.5** | Rate Limit `429`, Scam-Shield Fail-Closed, Forfeit Retry, CORS chặt | Thêm `checkSponsoredRateLimit` (`429 RATE_LIMITED` + `Retry-After`) trên `/purchase`, `/bids`, `/track`, `/vouchers/preview`, `/toggle-renew`, `/cancel`; Scam-Shield trả `PENDING_REVIEW` (`safetyScore=0`) + audit log khi thiếu `PEPPER_SALT` hoặc lỗi D1; `forfeitSellerSponsoredCampaigns` thử 2 lần + gắn `needs_manual_forfeit=1` + `getActiveSponsoredSlots` lọc sống `shop_risk_assessments.risk_tier IN ('HIGH','BLOCKED')` & `needs_manual_forfeit=0` (ẩn tức thì `0s`); thu hẹp CORS chỉ mirror origin trong allowlist (+ `Vary: Origin`) trên mọi route auth/ghi (giữ `*` chỉ cho `GET /active` & `GET /zones`). | `test:post-audit-3aa639a` (T4, T5) + live audit `docs/live_api_audit_fb59add.log` (`Origin: https://evil.example` → `acao=null`). |
| **Anti P1 #2–#3** | Cron đa pha trả `500` & Workflow kiểm JSON | `functions/api/cron/billing-sweep.ts` theo dõi 4 pha độc lập (`billing_sweep`, `pay_core_reaper`, `peer_market_sweep`, `sponsored_sweep`), trả **HTTP `500` + `success: false, failed_phases`** nếu bất kỳ pha nào thất bại; `.github/workflows/billing-sweep-cron.yml` parse JSON, che bí mật và fail job khi HTTP != `200` hoặc `failed_phases` không rỗng. | `test:post-audit-3aa639a` (T3) + live unauth check (`401`). |
| **Anti P2 #4 + EN URL** | ROAS 3 pha đầu-cuối & sửa placeholder URL EN `/en/ads` | Lưu click nội bộ 24h (`sessionStorage`) → ghi `PENDING_PAYMENT` tại `multi.ts` → cộng ROAS đúng 1 lần idempotent khi `PAID` (`pay-core.ts`, `seller_sepay_service.ts`, `seller_momo_service.ts`, `seller-orders/index.ts`) → đảo ngược khi `REFUNDED` (`resolve-report.ts` nhánh `REFUND_CORE`, `admin/seller-disputes/[id]/resolve.ts`); tuyệt đối không tính `EXTERNAL_PARTNER`; sửa placeholder ô nhập URL đích tại `/en/ads` thành `"https://your-domain.com/deals"` (đính chính phạm vi Koda §2: đợt `d2a027b` sửa cụ thể placeholder URL đích; các placeholder còn lại trên `/en/ads` đã thuộc từ điển `en.json` và được xác nhận đầy đủ trên trình duyệt live tại đợt `84465ed`). | `test:post-audit-3aa639a` (T8) + Chromium live `/en/ads` (`1280×720`, `0` lỗi, `0px` overflow). |
| **Koda §4** | Đồng nhất `/api/stats` ↔ `/api/admin/dashboard/stats` | Xóa hoàn toàn hằng số ghi cứng `total_games: 469, total_codes: 6111` trong `functions/api/stats.ts`; hợp nhất 3 tầng SSOT D1 cho cả `/api/stats` lẫn `/api/admin/dashboard/stats`: (1) `wcg_admin_free_codes_v5` → (2) SQL `codes` → (3) tổng hợp trực tiếp từ `wcg_admin_games_v5` (`593` game, `14.370` tổng giftcode / `12.026` đang hoạt động). | `test:post-audit-3aa639a` (T9) + live `GET /api/stats` (`docs/live_api_audit_fb59add.log`: `total_games=593, total_codes=14370, active_free_codes=12026`). |
| **Koda §3 + §5.6** | Vá `DIRTY_FILES=1` & Đính chính 5 mục báo cáo + Giải thích 0-file upload | `e2e_wrangler_trust_visual.mjs` nhận `TRUST_E2E_LOG_PATH` do `run-release-verification.mjs` truyền về `OUT_DOCS_DIR`, giữ `DIRTY_FILES=0` cả **7/7 cổng**; đính chính đủ 5 điểm Koda §3 trong `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_slot_tai_tro_dau_gia_05_12.md`; lưu bổ sung `docs/deploy_all_aa249b4.log` (`109` tệp tải lên 8 phút trước `3aa639a`). | `docs/release_verification_summary.json` (`dirtyFiles=0` ở cả 7/7 cổng) + `docs/deploy_all_aa249b4.log` + `docs/deploy_all_d2a027b.log`. |

---

## 2. Bằng Chứng Kiểm Chứng Tự Động (Trích Trực Tiếp Từ Log Thô Trên Clean Worktree `fb59add`)

| Cổng Kiểm Chứng | Kết Quả Thực Tế | `DIRTY_FILES` | Tệp Log Thô Trong Repo |
| --- | --- | --- | --- |
| Clean Worktree & Summary | `sha=fb59add`, `cleanWorktree=true` | **`0`** | `docs/release_verification_summary.json` |
| TypeScript Pass 1 (`tsconfig.homepage.json`) | `PASS1_EXIT=0` (`0` lỗi) | **`0`** | `docs/tsc_check_success.log` |
| TypeScript Pass 2 (`tsconfig.json`) | `1,610` lỗi vs mốc `1,612` (`delta=-2`, `0` lỗi mới ở mọi tệp đã sửa/tạo) | **`0`** | `docs/tsc_full_check.log` |
| Rule 10 Security Scan | `RULE10_EXIT=0`, `TOTAL_VIOLATIONS=0` | **`0`** | `docs/rule10_secrets_check.log` |
| i18n Hardcoded Guard (`check:i18n`) | `I18N_EXIT=0`, **`68/68` tệp PASS** (`0` chuỗi cứng) | **`0`** | `docs/i18n_check.log` |
| Lean Architecture Guard (`check:lean`) | `LEAN_EXIT=0`, **`9/9 PASS`**, `0` cảnh báo (`AdminApp 589.11 KB < 600 KB`, `dist/_worker.js 6.77 MB <= 10 MB`, `dist/ 70.49 MB <= 85 MB`) | **`0`** | `docs/lean_check.log` |
| Full Regression Suite (`npm test`) | `FULL_SUITE_EXIT=0`, **`41/41` suite PASS (`155` checkmarks passed, `0` failed)** | **`0`** | `docs/test_suite_full.log` |
| Cart Risk Browser Smoke | `CART_BROWSER_EXIT=0` | **`0`** | `docs/cart_risk_browser.log` |

---

## 3. Bằng Chứng Triển Khai Live, Đối Soát API & Trình Duyệt Thực

1. **Triển khai Cloudflare D1 `78/78` & Pages (`docs/deploy_all_d2a027b.log` + `docs/deploy_all_fb59add.log`)**:
   - **Migration D1 `0078`**: `schema_migrations total=78`, `has_0078=true`, `sponsored_hardening_tables=3/3`, `sp_forfeit_col=true`, `D1_MIGRATE_VERIFY_EXIT=0`.
   - **Đợt `d2a027b`** (toàn bộ thay đổi UI Admin Escape + ROAS + `/en/ads` + backend): tải lên **`DEPLOY_SHOP_UPLOADED=95` / `DEPLOY_ADMIN_UPLOADED=95`** (`146b7c8d` / `670237a1`), `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
   - **Đợt `fb59add`** (chỉ sửa 2 tệp backend Worker `stats.ts` + `admin/dashboard/stats.ts` & 1 tệp test): tải lên `0` tệp tĩnh mới (2561 tệp tĩnh đã khớp `d2a027b` 9 phút trước) và biên dịch/triển khai `_worker.js` mới (`fe2eb545` / `58c76742`, `X-Build-Id=fb59add`, `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`).
2. **Sức khỏe Production & 36 Liên Kết Chính Sách (`docs/prod_verify_fb59add.log`, `docs/policy_links_verify_fb59add.log`)**:
   - `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=fb59add` cả 2 miền, D1 Shop `6–9 ms`, D1 Admin `8–10 ms`, Queue Worker `/health` `200`).
   - `36/36` đường dẫn chính sách HTTP `200 OK`, `/sitemap.xml` đủ `14/14` URL, `/api/brand` giữ nguyên `moitStatus="NONE"`, `0` huy hiệu BCT giả.
3. **Đối Soát Ground Truth API Live (`docs/live_api_audit_fb59add.log`)**:
   - `GET /api/stats`: `200 OK`, `X-Build-Id=fb59add`, `total_games=593`, `active_games=593`, `total_codes=14370`, `active_free_codes=12026`, `catalog_games_source="system_settings.wcg_admin_games_v5"`, `catalog_codes_source="system_settings.wcg_admin_games_v5.aggregated_counts"`, `has_client_ip=false`.
   - `GET /api/sponsored/my` & `GET /api/admin/sponsored/overview` với `Origin: https://evil.example`: `401`, `Access-Control-Allow-Origin: null`, `Vary: Origin`.
   - `GET /api/sponsored/my` với `Origin: https://universal-mall-shop.pages.dev`: `Access-Control-Allow-Origin: https://universal-mall-shop.pages.dev`, `Vary: Origin`.
   - `GET /api/sponsored/active`: `200`, `enabled=true`, `counts={flash:0,cat:0,strip:0}` (`0` dữ liệu thử tồn dư).
   - `GET /api/peer-market/config`: `enabled=false, allow_create=false` (Pilot giữ nguyên TẮT).
   - `POST /api/cron/billing-sweep` không kèm khóa: `401`.
4. **Kiểm Chứng Trình Duyệt Chromium Thực (`docs/admin_escape_browser_fb59add.log`)**:
   - **Live Storefront & `/en/ads` (`universal-mall-shop.pages.dev`)**: `/` (`1366×768`) & `/en/ads` (`1280×720`) đều `200 OK`, `0px` tràn ngang, `0` lỗi console/page; ô nhập URL trên `/en/ads` hiển thị đúng placeholder tiếng Anh `"https://your-domain.com/deals"`; `admin-universal-mall.pages.dev` (`1366×768`) `200 OK`, `0px` tràn ngang, `0` lỗi console (trả cổng đăng nhập bảo mật `ADMIN_LOGIN_REQUIRED=true`, không thử mật khẩu hay đụng khóa `key_system_master`).
   - **Xác minh phím `Escape` trên bản `dist/` đã biên dịch của `fb59add` bằng Chrome CDP thực (`1366×768`)**:
     - Bấm `"Tạo Nhanh"` (`AdminTopbar`) → menu mở → bấm `Escape` (`keyCode=27`) → **đóng sạch**.
     - Bấm `"Set Quyền Cho Khóa Này"` (`ApiKeysModule`) → modal `"Cài Đặt Phân Quyền Cho Khóa API"` mở → bấm `Escape` → **đóng sạch**.
     - Bấm `"Tạo Khóa API Đa Năng"` (`ApiKeysModule`) → modal mở → bấm `Escape` → **đóng sạch**.
     - `/admin#/sponsored-slots`: tràn ngang `0px`, `0` uncaught page errors (`ADMIN_ESCAPE_BROWSER_EXIT=0`).

---

## 4. Hạng Mục Chờ Quyết Định Cấu Hình Của Chủ Sở Hữu (Minh Bạch Theo §6)

- **`GEMINI_API_KEY` trên 2 Cloudflare Pages project (`universal-mall-shop`, `admin-universal-mall`)**: Hiện chưa cấu hình (`GET /api/admin/sponsored/overview` trả `gemini_configured: false`). Các lớp kiểm duyệt xác định (Allowlist/Blocklist tên miền + Rule Engine + Scam-Shield Fail-Closed) hoạt động đầy đủ; chủ sở hữu quyết định gắn `GEMINI_API_KEY` hay chuyển chế độ duyệt mặc định sang `MANUAL_ONLY`.
- **`CRON_SECRET` trong GitHub Repository Secrets**: Workflow `.github/workflows/billing-sweep-cron.yml` đã sẵn sàng kiểm tra JSON & fail rõ ràng; chủ sở hữu cấu hình khớp với biến `CRON_SECRET` của Cloudflare Pages khi muốn kích hoạt lịch quét tự động trên GitHub Actions.

---

## 5. Quy Trình Khôi Phục An Toàn (Rollback Không Phá Hủy Lịch Sử)

```bash
git revert fb59add d2a027b --no-edit
npm run deploy:all
```
(Migration `0078` hoàn toàn additive — thêm 3 bảng mới và 1 cột `needs_manual_forfeit INTEGER NOT NULL DEFAULT 0` — nên rollback mã nguồn hoàn toàn tương thích ngược với D1 `78/78`.)
