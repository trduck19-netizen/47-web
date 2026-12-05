# Báo Cáo Đợt Phát Hành #547: Tái Cấu Trúc Chân Trang 4 Cột, Dải 3 Bước An Toàn & 4 Trang Chính Sách / Hỗ Trợ Song Ngữ VI/EN

- **Ngày phát hành:** 05/12/2026
- **Commit mã nguồn triển khai:** `74df820` (`25 files changed`)
- **Môi trường Production đã xác minh (`X-Build-Id: 74df820`):**
  - Web Khách: `https://universal-mall-shop.pages.dev/` (bản triển khai `https://b5f0ac27.universal-mall-shop.pages.dev`)
  - Web Quản trị: `https://admin-universal-mall.pages.dev/` (bản triển khai `https://e3b1ca19.admin-universal-mall.pages.dev`)
- **Phạm vi bảo toàn:** `0` chỉnh sửa `apps/scamer/**`, `0` migration D1 mới, giữ nguyên khóa `key_system_master`, cờ Peer Market Pilot giữ **TẮT** (`enabled: false`, `allow_create: false`).

---

## 1. Tóm Tắt Triển Khai

1. **Dải "Mua sắm an toàn trong 3 bước" (`src/components/mall/SafeShoppingStepsStrip.tsx`)**:
   - Hiển thị trên Trang chủ ngay phía trên chân trang, tương thích giao diện Sáng & Tối, nội dung chuẩn Universal Mall (Trust Score/Scam Risk → Ví Core 48h/168h & Direct SePay/MoMo/COD → Giao mã 0s / GHTK-GHN-Viettel Post & Khiếu nại).
2. **Chân trang 2 tầng chuẩn hóa (`src/components/mall/MallFooter.tsx`)**:
   - **Tầng 1 (4 cột vai trò dùng `<a href>` chuẩn SEO/SPA + `<nav aria-label>`)**: Thương hiệu `BrandContext` động + `Mua sắm` (`Sản phẩm`, `Nạp ví Core`, `Nhiệm vụ & Quà tặng`, `Tiện ích & Mã giảm giá`; chỉ hiện `Mua bán trực tiếp 0 ₫` khi Pilot bật) + `Người bán` (`Mở gian hàng`, `Quy định người bán`, `Sản phẩm cấm bán`, `Giải pháp mở sàn`) + `Hỗ trợ` (`Trung tâm hỗ trợ`, `Điều khoản sử dụng`, `Chính sách bảo mật`, `Bảo chứng 48h/168h`, `Hotline`).
   - **Tầng 2 (Dải gọn ngang)**: Badge Thanh toán (`VietQR`, `SePay`, `MoMo`, `Ví Core`, `COD`), Vận chuyển (`GHTK`, `GHN`, `Viettel Post`, `Giao mã 0s`) và Kết nối (`Telegram`, `Tải App APK`).
   - **Tầng 3 (Đáy pháp lý)**: Tuyên bố trách nhiệm pháp lý Người bán & Người mua song ngữ VI/EN + Bản quyền + Nút Về đầu trang.
3. **4 Trang Đích Nạp Lười (Lazy-Loaded `lazyWithRetry`) & Lõi `LegalDocumentShell.tsx`**:
   - **Quy Định Người Bán** (`/quy-dinh-nguoi-ban`, `/rules`, `/en/quy-dinh-nguoi-ban`, `/en/rules`): 8 mục chuyên sâu chuẩn Universal Mall + Mục lục Scrollspy + In/PDF + Tải HTML + Xác nhận ghi `SELLER_RULES_ACCEPTED` vào `security_logs`.
   - **Sản Phẩm Cấm Bán** (`/dieu-khoan#san-pham-cam-ban` + alias `/san-pham-cam-ban`, `/prohibited-items`, `/en/...`): Nguồn pháp lý duy nhất (SSOT) tự động bung & cuộn tới Điều 09.
   - **Chính Sách Bảo Mật** (`/bao-mat`, `/privacy`, `/en/bao-mat`, `/en/privacy`): Nâng cấp từ bản 3 đoạn cũ lên 9 mục chuẩn NĐ 13/2023/NĐ-CP & Luật BVDLCN 2025 + tiêu chuẩn mã hóa Cloudflare Edge (Pepper máy chủ, AES-256-GCM, Scam Risk SHA-256+Pepper, Zero Raw API Key) + Xác nhận ghi `PRIVACY_POLICY_ACCEPTED`.
   - **Trung Tâm Hỗ Trợ** (`/ho-tro`, `/support`, `/trung-tam-ho-tro`, `/en/ho-tro`, `/en/support`): Hero 2 cột, tìm kiếm FAQ bỏ dấu tức thì (`aria-live="polite"`), video hướng dẫn YouTube `youtube-nocookie.com` (CMS) hoặc thẻ quy trình 3 bước, 5 nhóm / 18 `<details>` FAQ, 4 thẻ liên kết pháp lý và Chat CSKH trực tiếp.
4. **Backend Edge, SSR SEO, Sitemap & Admin CMS Tab 7**:
   - Mở rộng `GET /api/legal/terms-config?doc=terms|privacy|seller_rules|support` (`Cache-Control: s-maxage=300`) và `POST /api/legal/terms-acceptance` (`doc_type`), `0` migration D1 mới.
   - Mở rộng `ContentCMSModule.tsx` Tab 7 (trong chunk lazy riêng, **`+0 KB` vào `AdminApp`**).
   - Bổ sung SSR `<title>`, `<meta description>`, `canonical`, `hreflang`, JSON-LD (`WebPage` + `BreadcrumbList` + `FAQPage`) và `sitemap.xml` trong `functions/_worker.ts`.

---

## 2. Bằng Chứng Kiểm Chứng Thực Tế (Trích Từ Log Thô)

| Cổng kiểm chứng | Bằng chứng tệp log | Kết quả đo thực tế |
| :--- | :--- | :--- |
| **Clean-Worktree 7-Gate** | `docs/release_verification_summary.json` | `sha=74df820`, `dirtyFiles=0`, `cleanWorktree=true`, `PASS1_EXIT=0`, `tscPass2=1607` (`delta=-5` vs `1612`), `RULE10_EXIT=0`, `I18N_EXIT=0` (`60/60`), `LEAN_EXIT=0`, `FULL_SUITE_EXIT=0` (**`38/38` suites**, `129/129` checkmarks), `CART_BROWSER_EXIT=0` |
| **Lean Budgets** | `docs/lean_check.log` | `AdminApp 589.05 KB` (`+0 KB`, `< 600 KB`), `TermsOfServiceView 75.68 KB`, `dist/_worker.js 6.57 MB` (`<= 10 MB`), `dist/ 69.86 MB` (`<= 85 MB`), `9/9 PASS`, `0` warnings |
| **Dual Cloudflare Deploy** | `docs/deploy_all_74df820.log` | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=102`, `DEPLOY_ADMIN_UPLOADED=102`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` |
| **Release Parity & D1 Health** | `docs/verify_pages_release_74df820.log` | `EXPECTED_BUILD_ID=74df820`, `PRODUCTION_VERIFY_EXIT=0`, Shop D1 `7–9 ms`, Admin D1 `8–10 ms`, Queue Worker `200 OK` |
| **Live SSR, Sitemap & Legal APIs** | `docs/live_verify_74df820.log` | `LIVE_CHECKS=21/21 ALL_PASSED=true` (14 route SSR VI/EN, `sitemap.xml`, 4 endpoint `terms-config?doc=...`, `terms-acceptance` unauth `401`, Peer Market Pilot `enabled=false, allow_create=false`) |
| **Real Browser VI (`1366×768`) & EN (`1280×720`)** | Trình duyệt thực trên `universal-mall-shop.pages.dev` | `0px` tràn ngang trên toàn bộ 5 trang, `0` lỗi console, `0` chuỗi tiếng Việt sót ở bản EN, `0` chuỗi `GC MMO`/`Ví GC`, `/quy-dinh-nguoi-ban` (`8` mục), `/dieu-khoan#san-pham-cam-ban` (tự bung Điều 09), `/ho-tro` (`5` nhóm / `18` FAQ, lọc `"SePay"` → `3/18` tự mở), `/bao-mat` (`9` mục) |

---

## 3. Khôi Phục An Toàn (Nếu Cần)

```bash
git revert 74df820
npm run deploy:all
```
