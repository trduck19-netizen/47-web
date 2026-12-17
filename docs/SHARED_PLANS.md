# SHARED_PLANS.md — Sổ Kế Hoạch Dùng Chung Xuyên Nền Tảng (Cloud ↔ PC ↔ Mọi Thiết Bị)

> **Mục đích (SSOT):** Tệp duy nhất lưu toàn bộ các kế hoạch đang chờ triển khai / đang làm dở của dự án `47-web` trực tiếp trên Git (`main`), giúp bất kỳ phiên AI nào trên **Đám mây (Antigravity Cloud / GitHub)**, **PC**, hay **thiết bị khác** đều đọc được trọn vẹn bối cảnh, trạng thái tiến độ và triển khai nối tiếp ngay lập tức mà không phụ thuộc tệp nội bộ trên ổ đĩa cá nhân.

---

## 0. Quy Tắc Đọc, Thực Thi & Cập Nhật Kế Hoạch

1. **Đọc & Đồng bộ trước khi làm (Mọi nền tảng):**
   - Luôn chạy `git fetch origin --prune` và kéo bản mới nhất (`git pull --ff-only origin main`) trước khi đọc tệp này.
   - Đối chiếu cột **Trạng thái** và các ô `[ ]` / `[x]` bên dưới để biết chính xác kế hoạch nào sẵn sàng chạy (`READY_TO_RUN`), đang chờ bạn chốt quyết định (`WAITING_USER_CHOICE`), đang làm dở (`IN_PROGRESS`), hay tạm giữ chờ Billing (`ON_HOLD_BILLING`).
   - Khi người dùng yêu cầu triển khai 1 kế hoạch bất kỳ trên **Đám mây hoặc thiết bị bất kỳ**, AI tự đọc chi tiết mục tương ứng bên dưới, kiểm tra `Open Questions` (nếu còn `WAITING_USER_CHOICE` thì hỏi nhanh đúng các câu mở rồi chạy), thực thi đúng ràng buộc kỹ thuật và kiểm chứng đầy đủ trước khi đẩy lên `main`.
2. **Quy tắc cập nhật tệp này:**
   - **Trên máy cục bộ (PC):** **Chỉ cập nhật/chỉnh sửa `docs/SHARED_PLANS.md` và đẩy lên Git khi người dùng yêu cầu trực tiếp** (không tự ý ghi đè ngoài yêu cầu).
   - **Khi triển khai theo từng Đợt trên Đám mây (hoặc khi người dùng yêu cầu cập nhật tiến độ):** Đánh dấu `[x]` cho các Wave đã xong, điền `Commit SHA` thực tế và giữ nguyên các kế hoạch còn lại.

---

## 1. Bảng Tổng Hợp Các Kế Hoạch Hiện Hành

| Mã | Tên Kế Hoạch | Trạng Thái | Điều Kiện Trước Khi Chạy | Ước Lượng |
| :--- | :--- | :---: | :--- | :---: |
| **`PLAN-01`** | **Chuẩn Hóa Toàn Dự Án Sang `100%` Tiếng Anh (Dự Phòng Tiếng Việt Không Dấu Cho Mục Cố Định — `English-First Codebase Standardization v2`)** | `READY_TO_RUN` | Chờ phiên xóa legacy hiện tại commit xong rồi quét lại số dòng thật *(mặc định **Pa A**: giữ gói giao diện `/vi/` cho khách; chỉ bỏ `/vi/` nếu bạn chọn **Pa B**)* | `3–5 giờ` *(5 Waves, giảm 50% so với bản trộn 5 thứ tiếng)* |
| **`PLAN-02`** | **Cổng Đăng Nhập Điện Ảnh Toàn Màn Hình (`ECHOID Style`) Đồng Bộ Thương Hiệu Admin** | `READY_TO_RUN` | Đã chốt đủ phương án (`Storefront/Seller + Admin`, nền kính đen + điểm nhấn `themeAccent`, căn chính tâm Mobile) | `15–25 phút` |
| **`PLAN-03`** | **Chặng 10C Hạ Tầng Trả Phí Cloudflare (`Workers Paid`, `R2`, `Vectorize`, `AI`, `Queues`)** | `ON_HOLD_BILLING` | Chờ người dùng xác nhận chi phí Billing (**Rule 15**) | Theo từng hạng mục |

---

## 2. Chi Tiết `PLAN-01`: Chuẩn Hóa Toàn Dự Án Sang `100%` Tiếng Anh (`English-First` + Tiếng Việt Không Dấu Cho Mục Cố Định — `v2`)

- **Trạng thái:** `READY_TO_RUN` *(đã cập nhật bản `v2` ngày `17/12/2026` sau phản biện đa góc nhìn — chờ phiên xóa legacy hiện tại commit xong để quét lại danh sách tệp thực tế trước khi chạy Wave 0)*
- **Chính sách ngôn ngữ đã chốt:**
  1. **`100%` Tiếng Anh chuẩn (`EN`)** cho toàn bộ mã nguồn, chú thích, JSDoc, console/worker log, mã lỗi & thông báo API, luật AI (`AGENTS.md`, `GEMINI.md`, `.agents/**`), `.github/**`, `scripts/`, `tests/` và tài liệu đang hoạt động trong `docs/` *(**KHÔNG** trộn ngẫu nhiên 5 ngôn ngữ `ZH/TH/LO/RU` vào mã nguồn để tránh phình `+85%` byte UTF-8, tránh vỡ trần `22 KB` luật AI, tránh phình `dist/_worker.js` và tránh đốt `2–3×` token AI)*.
  2. **Tiếng Việt không dấu (`ASCII`, `0` dấu tiếng Việt)** chỉ dùng ở các điểm cố định không thể đổi sang tiếng Anh mà không gãy hệ thống: tên CSDL D1 (`47webdanganh`), đường dẫn URL tương thích SEO (`/gian-hang/:slug`, `/dieu-khoan`, `/chinh-sach-bao-mat`, `/ban-hang`, `/dang-nhap`), tên tệp migration SQL đã áp D1 (`0001..0112`), và tên riêng ngân hàng Việt (`Ngan hang TMCP...` trong `0069_scam_risk_v1.sql`).
  3. **Giao diện người dùng trên web thật (`src/locales/`):**
     - **Mặc định Pa A (`Recommended`):** Giữ nguyên `src/locales/vi.json` & `src/locales/packs/*-vi.json` (`15.722` dòng) để khách vẫn có đủ 6 ngôn ngữ (`EN` mặc định + `ZH, TH, LO, RU, VI`) và giữ `verify-pages-release.mjs` (`/vi/`) xanh.
     - **Tùy chọn Pa B (chỉ chạy nếu người dùng yêu cầu rõ bỏ `/vi/` trên web thật):** Xóa `vi.json` + `*-vi.json` và sửa đồng thời `scripts/verify-pages-release.mjs` + `test_storefront_6_languages.ts` trong cùng commit để tránh CI Auto-Rollback.

### 2.1. Số Liệu Khảo Sát Trước Đợt Xóa Legacy (`b017085c` — Cần Quét Lại Ở Pre-Wave)
- **Phạm vi đo được tại `b017085c`:** `953` tệp / `68.705` dòng có dấu tiếng Việt, `202` tên tệp tiếng Việt không dấu, `56` tệp chứa URL slug tiếng Việt, **`14` tệp Frontend dùng `.includes("...tiếng Việt...")`**, **`100` tệp test trong `scripts/tests/`** chứa chuỗi tiếng Việt, và **`27.638` dòng** nằm trong 3 tệp archive lịch sử cũ (`CHANGELOG_ARCHIVE_2026.md`, `KNOWN_ISSUES_ARCHIVE_2026.md`, `check_hardcoded_i18n_all.txt`).

### 2.2. Ràng Buộc Bất Biến & 3 Vòng Phản Biện (Đã Khóa Đủ 5 Rủi Ro)
- **Vùng cấm (`Non-Goals`):** Không đổi tên bảng/cột D1, không đổi enum trạng thái DB (`PAID`, `PENDING_PAYMENT`...), không đổi API/JSON keys, không đổi tiền tố bảo mật (`wcg_`, `pine_auth_token`), không chạm dự án cũ ngoài repo.
- **Vòng 1 (Hợp đồng FE↔BE & `122` Bộ Test):** Bắt buộc refactor **`14` tệp `src/` `.includes(vi)`** sang kiểm tra `errorCode` chuẩn (`UPPER_SNAKE_CASE`) ở **Wave 0** trước khi đổi thông báo lỗi Backend; mọi Wave sửa code PHẢI sửa kèm test tương ứng ngay trong cùng Wave để `npm test` xanh `100%` ở từng commit; chỉ đổi comment `-- ...` / bỏ dấu nhãn hiển thị trong `functions/migrations/*.sql` (giữ nguyên DDL đã áp D1).
- **Vòng 2 (Ngân sách Byte, Worker & i18n):** Chuyển sang Tiếng Anh chuẩn giúp giảm `35–50%` byte cho `AGENTS.md`/`GEMINI.md` và giữ nhẹ `dist/_worker.js`; mọi tệp ghi UTF-8 không BOM (`check:utf8-logs` PASS), giữ `check:i18n = 0/0` & `check:locale-parity = 0`.
- **Vòng 3 (Chống lãng phí Token, Lịch sử Git & Hoàn tác):** **Không dịch `27.638` dòng archive lịch sử cũ** — chuyển lưu ngoài Git hoặc thay bằng tóm tắt ngắn tiếng Anh gọn nhẹ (cập nhật ~5 test đọc `bao_cao_*.md`); mỗi Wave 1 commit xanh để `git revert <sha>` dễ dàng; lưu ý lịch sử `661` commit cũ trên GitHub Public chỉ sạch hoàn toàn khi chuyển sang **Private** (kèm tối ưu `billing-sweep-cron.yml`) hoặc xuất repo mới từ bản sạch cuối cùng.

### 2.3. Checklist Tiến Độ Thực Thi `PLAN-01 v2`
- [ ] **Pre-Wave:** Kéo bản mới nhất sau khi đợt xóa legacy (`game/news/giftcode`) commit xong, chạy lại bộ quét để chốt danh sách tệp thực tế cần chuyển đổi.
- [ ] **Wave 0 (`Vertical Slice` + Refactor `14` FE `.includes(vi)`):** Tạo `scripts/check-no-vietnamese.mjs` (hỗ trợ `--scope=...` + khóa `0` dấu tiếng Việt), chuyển `14` tệp `src/` sang so khớp `errorCode` (`ProductCheckoutModal`, `UniversalMallView`, `dataService`, `adminDataService`, `MissionsModule`, `MarketingNotificationToast`...), chạy lát cắt mẫu 5 tệp → `build` & `test` PASS.
- [ ] **Wave 1 (Root, Rules, Skills, Workflows & Guardrails):** Chuyển `AGENTS.md`, `GEMINI.md`, `PROJECT_MEMORY.md`, `KNOWN_ISSUES.md`, `CHANGELOG.md`, `README.md`, `GIT_WORKFLOW.md`, `.agents/**`, `.github/**`, `public/**`, `index.html` sang `100%` Tiếng Anh chuẩn (không dấu cho định danh cố định) + cập nhật đồng bộ `pre-commit-guard.mjs`, `check-release-report-integrity.mjs` và test guardrails ngay trong cùng commit.
- [ ] **Wave 2 (Backend `functions/`, `schema/` & Test Backend Liên Quan):** Chuyển chú thích, log, thông báo lỗi, mẫu Bot Telegram/Discord sang Tiếng Anh (không dấu ASCII cho tên riêng ngân hàng Việt / comment SQL cố định) + cập nhật assertion test Backend cùng Wave → `npm test` PASS `100%`.
- [ ] **Wave 3 (Frontend `src/` ngoài `locales/` & Test UI Liên Quan):** Chuyển toàn bộ chú thích, fallback UI, dữ liệu mẫu (`commercePoliciesData.ts`, `marketingService.ts`, `adminDataService.ts`...) sang Tiếng Anh / không dấu cho tên địa danh/ngân hàng Việt + cập nhật test UI cùng Wave (`check:i18n=0/0`, `tsc:ratchet` `perFileDiffZeroPassed=true`).
- [ ] **Wave 4 (`scripts/` & `apps/scamer/`):** Chuyển thông báo CLI, chú thích và dữ liệu test/seed trong `scripts/` và `apps/scamer/` sang Tiếng Anh / không dấu (giữ `vi.json` nếu dùng Pa A).
- [ ] **Wave 5 (Dọn `docs/`, Đổi Tên Tệp & Khóa Cổng `check-no-vietnamese.mjs`):** Rút gọn/lưu ngoài Git phần archive tiếng Việt cũ (`27.638` dòng), chuẩn hóa tài liệu hoạt động sang Tiếng Anh (hoặc không dấu), gắn `scripts/check-no-vietnamese.mjs` vào `pre-commit-guard.mjs` + CI, chạy đủ `npm test` + `npm run build -- --require-clean` + xác minh live.

---

## 3. Chi Tiết `PLAN-02`: Cổng Đăng Nhập Điện Ảnh Toàn Màn Hình (`ECHOID Style`) Đồng Bộ Thương Hiệu Admin

- **Trạng thái:** `READY_TO_RUN` *(đã được người dùng xác nhận phạm vi & thẩm mỹ ngày `16/12/2026`)*
- **Mục tiêu:** Áp dụng thiết kế đăng nhập điện ảnh toàn màn hình `100vh`/`100svh` (`ECHOID` style — nền đen `#000`, video CloudFront full-bleed, hình học sắc cạnh `border-radius: 0`, font `Sora` + `JetBrains Mono`) cho **CẢ HAI**:
  1. **Storefront & Seller Login/Register/Forgot-OTP (`src/components/AuthModal.tsx`)** + mở trực tiếp theo URL `/login`, `/dang-nhap`, `/en/login` trong `src/App.tsx`.
  2. **Admin Portal Login (`src/admin/components/AdminLoginGuard.tsx`)** trên `admin-universal-mall.pages.dev`.
  Đảm bảo **100% đồng bộ tự động** khi Admin đổi tên thương hiệu, slogan, logo hoặc màu nhấn (`BrandIdentityModule` / `useBrand()`).

### 3.1. Thông Số Kỹ Thuật & Tài Nguyên Cố Định (Bắt Buộc Giữ Nguyên)
- **Media URLs (giữ nguyên từng ký tự):**
  - Video MP4: `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_133255_956f653f-5d80-4b06-abd5-0f46c98b60fa.mp4` (`autoPlay muted loop playsInline preload="auto"`, `position: absolute; inset: 0; z-index: -1; width/height: 100%; object-fit: cover; object-position: center`).
  - Poster PNG: `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_132328_5f9029c8-218f-4489-82b6-29ff2849920e.png` (hiển thị tĩnh thay video khi `prefers-reduced-motion: reduce`, ép mọi animation/transition về `0.01ms`).
- **Font chữ `Sora` (`200/300/400`) & `JetBrains Mono` (`300/400/500`) — CẤM Google Fonts CDN:**
  - **TUYỆT ĐỐI KHÔNG** nhúng `fonts.googleapis.com` hay `fonts.gstatic.com` vào `index.html` hoặc CSP (sẽ làm gãy `scripts/tests/test_post_55979bb_full_closure.ts:467` và `CSP font-src 'self' data:;`).
  - Tự đóng gói (self-host) `.woff2` subset `latin + vietnamese` (`<= 120 KB` tổng) trong `public/fonts/` kèm `@font-face` (`font-display: swap`).
- **Mở CSP cho Video CloudFront (Khớp 100% ở 2 tệp):**
  - Bổ sung `media-src 'self' https://d8j0ntlcm91z4.cloudfront.net;` vào `STANDARD_HTML_CSP` ở **CẢ HAI** tệp `functions/services/html_security_headers.ts` và `public/_headers` (giữ chuỗi khớp tuyệt đối để `test_pr1_security_hardening.ts` & `test_seller_telegram_bot.ts` PASS).

### 3.2. Bố Cục, Chuyển Động & Đồng Bộ Thương Hiệu (`useBrand()`)
- **Shell 3 hàng (`grid-template-rows: auto 1fr auto`, `100vh`/`100svh`, `min-height: 640px`, nén gọn ở `max-height: 640px`):**
  - **Scrim kép Desktop (`>= 721px`):** ngang `transparent 0% -> 45% -> rgba(0,0,0,0.45) 72% -> rgba(0,0,0,0.72) 100%` + dọc `rgba(0,0,0,0.55) 0% -> transparent 22% -> 78% -> rgba(0,0,0,0.65) 100%`. Mobile (`<= 720px`): dọc `rgba(0,0,0,0.6) 0% -> rgba(0,0,0,0.25) 30% -> rgba(0,0,0,0.75) 100%`.
  - **Navbar trên cùng:** Trái hiển thị `brand.logoUrl` (nếu có) + `brand.shortName || brand.brandName` (`Sora 200`, `letter-spacing: 0.16em`). Phải trên Desktop (`>= 901px`) gồm link thật của sàn (`JetBrains Mono 400`, uppercase), bộ chọn ngôn ngữ, nút CTA có viền `1px` và nút đóng `✕` (khi mở modal). Mobile (`<= 900px`) dùng Hamburger `44×44` (3 thanh `22×1px` biến hình chữ `X` `0.45s cubic-bezier(0.16, 1, 0.3, 1)`) mở menu fullscreen `clip-path: circle(3% at calc(100% - 42px) 42px)` → `circle(150% ...)` (`0.7s`, item trượt lên lệch `70ms`, `role="dialog"`, `aria-modal`, `Escape`/backdrop đóng + trả focus).
  - **Khung Form:** Desktop (`>= 721px`) căn phải `width: min(34vw, 620px); min-width: 380px` (`<= 1100px`: `min(70vw, 520px)`). **Mobile (`<= 720px`)** đặt trong khung kính đen mờ (`rgba(6,6,10,0.72)` + `backdrop-filter: blur(18px)`) **CĂN CHÍNH GIỮA TÂM MÀN HÌNH (`margin-block: auto`, lề ngang `20px`)** khắc phục lỗi tụt sát đáy trình duyệt di động.
  - **Đồng bộ `useBrand()` (`BrandContext.tsx` / `wcg_brand_identity_v1`):**
    - Storefront/Seller: `brand.shortName || brand.brandName` (H1 tự co cỡ chữ `clamp(36px,4.4vw,76px)` nếu `> 10` ký tự để `0px` tràn ngang) + `brand.taglineVi`/`brand.taglineEn`.
    - Admin: `brand.adminPortalName || brand.brandName` + chip `[ ADMIN SECURITY GATE ]`.
    - Điểm nhấn `--brand-accent` theo `brand.themeAccent` (`orange: #F97316`, `blue: #38BDF8`, `red: #F43F5E`, `green: #10B981`, `purple: #A855F7`) dùng tinh tế ở chip, gạch chân input khi focus, nút chính và `focus-visible`.
    - Ô input trong suốt chỉ có gạch chân `1px`, `border-radius: 0`, cỡ chữ `clamp(16px, 0.95vw, 18px)` (`>= 16px` chống iOS auto-zoom).
    - Footer pháp lý động: hiển thị `brand.brandName` + link thật `${langPrefix}/chinh-sach-bao-mat` & `${langPrefix}/dieu-khoan`.

### 3.3. Hợp Đồng Test Hồi Quy Bắt Buộc Bảo Toàn
- **`AuthModal.tsx`:** Giữ `<AccessibleModalShell>` (`<dialog>` Top Layer) mở rộng full-viewport, `0` hook sau `return null` (`check:hooks=0`), giữ `id="auth-modal-title"`, `data-testid="auth-forgot-password-btn"`, link `/dieu-khoan`, Turnstile, tự ẩn Google OAuth khi `VITE_GOOGLE_CLIENT_ID` trống.
- **`AdminLoginGuard.tsx`:** Giữ nguyên `htmlFor="admin-login-identifier"` (`id="admin-login-identifier"`), `htmlFor="admin-login-password"` (`id="admin-login-password"`), `aria-pressed={showPassword}`, `touch-target-44` + `min-w-[40px] min-h-[40px]` trên nút ẩn/hiện mật khẩu, truyền `scope="admin"` cho Turnstile.
- **6 ngôn ngữ:** Mọi key mới đặt trong `src/locales/packs/` đủ 6 ngôn ngữ (`vi, en, zh, lo, th, ru`) giữ `th-*.js < 650 KiB`, `check:i18n=0/0`, `check:locale-parity=0`.

### 3.4. Checklist Tiến Độ Thực Thi `PLAN-02`
- [ ] Self-host `.woff2` `Sora` & `JetBrains Mono` trong `public/fonts/` + mở `media-src` ở cả `html_security_headers.ts` & `public/_headers`.
- [ ] Tạo `src/components/auth/cinematicAuth.css` & `src/components/auth/CinematicAuthShell.tsx`.
- [ ] Tích hợp vào `src/components/AuthModal.tsx`, `src/App.tsx` (`/login`, `/dang-nhap`, `/en/login`) & `src/admin/components/AdminLoginGuard.tsx` + thêm key 6 ngôn ngữ vào `src/locales/packs/`.
- [ ] Viết test hồi quy + kiểm tra trình duyệt `1366×768` & `390×844` (thử đổi tên/màu thương hiệu Admin xác nhận tự đổi tức thì) + chạy cổng phát hành & deploy lên `main` (hoặc đẩy lên `main` để GitHub Actions tự deploy).

---

## 4. Chi Tiết `PLAN-03`: Chặng 10C Hạ Tầng Trả Phí Cloudflare (`ON_HOLD_BILLING`)

- **Trạng thái:** `ON_HOLD_BILLING` *(tuân thủ **Rule 15** — chỉ triển khai khi chủ sở hữu xác nhận mở gói trả phí Cloudflare)*
- **Phạm vi dự kiến khi kích hoạt:** Nâng cấp `Workers Paid` (`$5/tháng`), gắn binding thực cho `R2` (lưu file sản phẩm số lớn), `Vectorize` + `Workers AI` (tìm kiếm ngữ nghĩa), và mở rộng `Queues`.

---

## 5. Các Lộ Trình Lớn Đã Hoàn Tất 100% (Tham Chiếu Nhanh)
- **Master Plan Chặng `0 → 8` (`Migration 0093..0110`)**: Đã hoàn tất & live.
- **Lộ trình 3 Wave `$0` (`Chặng 9`, `10A`, `10B`, `Migration 0111`, `Suite #115–#117`)**: Đã hoàn tất & live.
- **Kế hoạch Sửa 106 Lỗi Toàn Sàn 5 Đợt `$0` (`Migration 0112`, `Suite #118–#122`, TS `686 < 700`)**: Đã hoàn tất & live (`docs/bao_cao_sua_106_loi_5_dot_16_12.md`).
- **Tự Động Deploy Cloud → Cloudflare (`CI Test & Deploy Cloudflare Pages`)**: Đã hoạt động Xanh `100%` từ commit `42be63ea` (đồng bộ Skills & Rules tại `b017085c`).
