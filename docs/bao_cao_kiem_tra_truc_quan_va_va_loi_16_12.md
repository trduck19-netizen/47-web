# Báo Cáo Kiểm Tra Trực Quan, Rà Soát 3 Vòng Phản Biện & Vá 11 Lỗi Hậu Nhịp 3 (`43a58c65` — 16/12/2026)

> **Chuẩn báo cáo 6 mục (`AGENTS.md §2`)** · **Số liệu trích xuất tự động (`Rule 14.2`)**: [`docs/release_metrics_43a58c65.json`](release_metrics_43a58c65.json) · **Bản live đồng bộ**: `X-Build-Id = 43a58c65` (`universal-mall-shop` & `admin-universal-mall`, D1 `105/105`, `$0` chi phí Cloudflare theo Rule 15).

---

## 1. Nguyên Nhân Gốc Rễ (11 Lỗi Xác Thực Tìm Thấy Qua Khảo Sát Live & 3 Vòng Phản Biện)

Khảo sát chỉ đọc bản live tiền nhiệm (`02d9c7c2`) trên 19 góc nhìn trình duyệt, 21 endpoint API Edge và đối chiếu toàn diện mã nguồn phát hiện **11 lỗi thật (`3 P0`, `4 P1`, `4 P2`)**:

| Mã | Mức | Nguyên nhân gốc rễ |
| :--- | :---: | :--- |
| **P0-1** | P0 | `WebPushToggleCard.tsx` và `DashboardModule.tsx` đọc khóa `localStorage.getItem('wcg_session_token')` không tồn tại (khóa thật toàn hệ thống là `'pine_auth_token'`), khiến nút Web Push im lặng và 2 thẻ Admin `AiMarketplaceKpiCard` + `ZeroResultDemandCard` dính `401`. |
| **P0-2** | P0 | `GET /api/my-seller-orders` chưa trả metadata từ `digital_file_grants`, và `MyReceivedCodesModal.tsx` thiếu nút gọi `POST /api/downloads/:grantId/sign` cho khách mua hàng `R2_FILE`. |
| **P0-3** | P0 | `SellerProductEditorModal.tsx` ép `trial_mode: fulfillmentMode === 'R2_FILE' ? trialMode : 'NONE'` và chỉ hiện khung cấu hình Trial khi `fulfillmentMode === 'R2_FILE'`, chặn hoàn toàn `REMOTE_MCP_TRIAL` trên sản phẩm `WEBHOOK`/`MANUAL_SERVICE` và thiếu nút upload tệp xem trước `<= 15 MB`. |
| **P1-1** | P1 | `KILL_SWITCH_EXEMPT_WEBHOOK_POST_ROUTES` trong `d1_billing_guard_service.ts` thiếu `POST /api/webhooks/sepay/platform-saas`, có nguy cơ trả `503` cho webhook nạp Seller Pro SaaS khi Cầu Dao D1 kích hoạt. |
| **P1-2** | P1 | `agent_hitl_service.ts` phát link duyệt `/account/ai-approvals/:id` và `/seller#/approvals/:id` nhưng phía frontend `src/` chưa có giao diện đọc `GET /api/user/ai-approvals` và phê duyệt/từ chối `POST`. |
| **P1-3** | P1 | `UniversalMallView.tsx` hiển thị `DEFAULT_NEWS_ARTICLES` (`seedNews.ts`, chỉ có tiếng Việt) trên cả 5 ngôn ngữ quốc tế `/en/`, `/zh/`, `/th/`, `/lo/`, `/ru/`, làm rò 52–55 từ tin game tiếng Việt trên trang chủ quốc tế. |
| **P1-4** | P1 | `GET /api/products/:id` thiếu thông tin `trial_mode`/`preview_file_name`, và `ProductDetailModal.tsx` dừng sớm khi có cache `sync-lite` (không hợp nhất `fetchedDetail`), thiếu dải Contract/License/KYC và nút Dùng thử 1 chạm (`POST /api/trials/products/:id`). |
| **P2-1** | P2 | `CORE_DR_BACKUP_TABLES` trong `d1_backup_service.ts` (15 bảng) chưa đưa `seller_saas_invoices` và `product_trial_grants` vào sao lưu mã hóa DR. |
| **P2-2** | P2 | `/.well-known/ucp` thiếu handler `x402_direct` và trường `per_shop_mcp_template`; `/llms.txt` thiếu mục Per-Shop MCP, Bounty Board, One-Tap Trial & Digital Bundles. |
| **P2-3** | P2 | Trang chủ trên cả 6 ngôn ngữ không có thẻ `<h1>` (`main_hero_banner` đang dùng `<h2>`). |
| **P2-4** | P2 | Khóa `searchDemand.modeLexical` trên cả 6 tệp `src/locales/*.json` bị rỗng dấu ngoặc `()` (thiếu `$0`). |

---

## 2. Danh Sách Tệp Đã Sửa (`24` tệp code/locale/test, `0` migration mới, `0` sửa `functions/_worker.ts`)

- **Backend (5 tệp):**
  - `functions/services/d1_billing_guard_service.ts`: Miễn trừ có kiểm header SePay cho `POST /api/webhooks/sepay/platform-saas` (chặn flood chưa ký `503` với `0` D1 prepares).
  - `functions/api/my-seller-orders.ts`: Bổ sung truy vấn `digital_file_grants` + `seller_product_releases` lọc chặt `buyer_member_id` & `status='ACTIVE'` kèm `.catch()` tương thích fixture cũ.
  - `functions/api/products/[id].ts`: Truy vấn bổ sung an toàn `seller_product_digital_configs` trả `trial_mode`, `trial_max_calls`, `trial_duration_seconds`, `preview_file_name`, `trial_preview_ready`.
  - `functions/services/d1_backup_service.ts`: Bổ sung `seller_saas_invoices` & `product_trial_grants` vào `CORE_DR_BACKUP_TABLES` (`15 → 17` bảng).
  - `functions/routes/agent_protocol_routes.ts`: Mở rộng `/.well-known/ucp` (`x402_direct`, `per_shop_mcp_template`) và `/llms.txt`.
- **Frontend & 6 Ngôn Ngữ (18 tệp):**
  - `src/components/shared/WebPushToggleCard.tsx`, `src/admin/modules/DashboardModule.tsx`: Đọc chuẩn `pine_auth_token` (`localStorage || sessionStorage`) + `credentials: 'same-origin'`.
  - `src/components/MyReceivedCodesModal.tsx`: Nút tải tệp R2 (`data-testid="buyer-r2-download-btn"`) gọi `POST /api/downloads/:grantId/sign` kèm hiển thị lượt tải còn lại.
  - `src/components/seller/SellerProductEditorModal.tsx`: Mở khóa `trial_mode` cho `R2_FILE`/`WEBHOOK`/`MANUAL_SERVICE` và thêm khung upload tệp xem trước `<= 15 MB` (`PUT /api/seller/products/:id/trial-preview`).
  - `src/components/shared/UserAiApprovalsCard.tsx` *(mới, lazy-loaded)*, `src/components/UserProfileModal.tsx`, `src/App.tsx` (`1,495 <= 1,500` dòng), `src/components/app/AppSecondaryModals.tsx`, `src/components/seller/sellerPortalTheme.ts` (`approvals → api_keys`, giữ nguyên `ALL_SELLER_TABS.length === 17`), `src/components/seller/SellerCenterView.tsx`.
  - `src/components/mall/UniversalMallView.tsx`: Lọc `homeNewsArticles` chưa có bản dịch trên 5 ngôn ngữ ngoài `vi` (ẩn `news_section` khi `0` bài phù hợp) và nâng tiêu đề slide hero đang mở từ `<h2>` lên `<h1>`.
  - `src/components/ProductDetailModal.tsx`: Hợp nhất `{ ...fresh, ...fetchedDetail }`, hiển thị dải Contract/License/Refund/KYC/R2 Release (`data-testid="product-detail-contract-strip"`) và nút Dùng thử 1 chạm (`data-testid="product-detail-trial-btn"`).
  - `src/locales/{vi,en,zh,th,lo,ru}.json`: Sửa `searchDemand.modeLexical` (`($0)`) và bổ sung 10 khóa siêu ngắn đối xứng (`6,729 × 6` lá).
- **Kiểm thử (2 tệp):**
  - `scripts/tests/test_visual_audit_remediation_16_12.ts` *(mới — Suite `#103`)* và `package.json` (`test:visual-audit-16-12`).

---

## 3. Kiểm Thử Đã Chạy

1. **Suite hồi quy mới `#103`**: `node --import tsx scripts/tests/test_visual_audit_remediation_16_12.ts` (trên `createProdSchemaD1Harness()`, bao gồm kiểm IDOR, `REVOKED`, fallback xóa bảng `digital_file_grants`, Kill Switch ký/chưa ký, UCP/llms.txt, `17` bảng DR, `17` tab Seller, `0` `wcg_session_token`, 6 locale).
2. **10 cổng phát hành trên Clean Worktree (`43a58c65`)**: `node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`.
3. **Triển khai đồng bộ 2 Pages từ gói đã ký SHA-256**: `node scripts/deploy-all.mjs --use-verified-dist=dist --manifest=.verified-dist-manifest.json` (`DIRTY_PRE=0`, `DIRTY_POST=0`).
4. **Nghiệm thu Live**: `scripts/run-live-security-probes.mjs`, `scripts/verify-policy-links.mjs`, kiểm tra trực tiếp `/api/health`, `/.well-known/ucp`, `/llms.txt`, `/api/products/:id`, và kiểm chứng trình duyệt Headless Chromium CDP (`GEMINI.md §1` — do phiên hiện tại không có tool MCP `chrome-devtools` kết nối trực tiếp, sử dụng Headless Chrome CDP dự phòng minh bạch) trên 14 góc nhìn Desktop `1366×768` & Mobile `390×844` kèm tương tác mở `ProductDetailModal` + F5 reload + lưu 4 ảnh WebP.

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ Log UTF-8 Trong Repo)

| Cổng / Hạng mục | Kết quả thực tế | Tệp bằng chứng trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean Worktree (`43a58c65`)** | **10/10 PASS** (`0` skipped, `DIRTY_FILES = 0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/release_metrics_43a58c65.json`](release_metrics_43a58c65.json) |
| **TypeScript Pass 1 & 2 (`Auto-Ratchet`)** | Pass 1: `exit 0` · Pass 2: **`1,311 <= 1,311`** (`checkedChangedTsFiles = 61`, `perFileDiffZeroPassed = true`, `0` regression) | [`docs/tsc_ratchet_43a58c65.log`](tsc_ratchet_43a58c65.log) |
| **Full Test Suite** | **`103/103` PASS** (`536 ✅ + 22 ✓ = 558` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **i18n, Parity & Rule 10** | `check:i18n = 0` (`IN_SCOPE 106/106`), `check:locale-parity = 0` (`6,729 × 6`), `check:rule10 = 0` | [`docs/i18n_check.log`](i18n_check.log) · [`docs/locale_parity_check.log`](locale_parity_check.log) · [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **Ngân sách Lean (`leanMatchesDeployExact=true`)** | `AdminApp-D2N1kXFw.js = 257.45 KiB` (dư `342.55 KiB`), `th-DULTDiyG.js = 648.50 KiB (< 650 KiB)`, `_worker.js = 8.40 MiB (8,806,763 B)`, `dist = 2,610 files (75.71 MiB)` | [`docs/lean_check.log`](lean_check.log) · [`docs/deploy_all_43a58c65.log`](deploy_all_43a58c65.log) |
| **Deploy 2 Cloudflare Pages & D1 Remote** | `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, D1 `105/105` PASS, Shop `https://5553d279.universal-mall-shop.pages.dev` (`141` uploaded), Admin `https://855054bb.admin-universal-mall.pages.dev` (`141` uploaded) | [`docs/deploy_all_43a58c65.log`](deploy_all_43a58c65.log) |
| **Live Security & Policy Probes (`X-Build-Id=43a58c65`)** | Security Probes **`8/8 PASS`**, Policy Links **`36/36 HTTP 200 OK`**, Sitemap `14/14`, Anti-Fake MOIT sạch, `/.well-known/ucp` (`x402_direct=true`, `per_shop_mcp_template` khớp), `/llms.txt` đủ 4 mục mới | [`docs/live_security_probes_43a58c65.log`](live_security_probes_43a58c65.log) · [`docs/live_policy_links_43a58c65.log`](live_policy_links_43a58c65.log) |
| **Live Visual Browser QA (Headless Chrome CDP)** | **`14/14` góc nhìn PASS** (`0` consoleErrors, `0` pageErrors, `0` netErrors, `0` brokenImgs, `maxOverflowPx = 0`, `all6HomesHaveH1 = true`, `nonViHomesWithSeedNewsLeak = []`, mở `ProductDetailModal` hiện `"Loại giấy phép: Cá nhân (Personal) / Đổi mới khi lỗi"`), `4` ảnh WebP (`35.80–69.88 KiB`) | [`docs/visual_evidence/audit_remediation_16_12/live_visual_recheck_43a58c65.json`](visual_evidence/audit_remediation_16_12/live_visual_recheck_43a58c65.json) |

---

## 5. Commit ID

- Code & Suite `#103`: `59071d57` → `7d603e20` → **`43a58c65`** *(bản phát hành live đã ký xác minh `X-Build-Id = 43a58c65`)*.
- Commit hồ sơ bằng chứng & báo cáo `[skip ci]`: ghi nhận ngay sau khi chạy xong 5 cổng hậu kiểm.

---

## 6. Lệnh Khôi Phục (`Rollback`)

Do đợt vá này không tạo migration D1 mới (`105/105` không đổi) và không đụng tới dữ liệu thật, hoàn tác sạch về bản `02d9c7c2` bằng chuỗi lệnh không phá hủy:

```powershell
git revert --no-edit 43a58c65 7d603e20 59071d57
git push origin main
Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue; Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue; node scripts/deploy-all.mjs
```
