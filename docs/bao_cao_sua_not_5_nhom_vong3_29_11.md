# Báo Cáo Sửa Nốt Đợt 5 Nhóm — Vòng 3 (29/11/2026)

- **Chuỗi commit trên nhánh `main`:** `0f83887` → **`d3c4eb2`** (mã nguồn, E2E script, báo cáo brand & tài liệu) → **`0b1dd88`** (`0b1dd88686bbab4a125c112c72a658256b5230bf`, `docs/build_success.log` sạch `20.024` B)
- **Môi trường live đang chạy (`X-Build-Id: 0b1dd88`, `X-Build-Time: 2026-11-28T17:58:49.414Z`):**
  - Web Khách: https://universal-mall-shop.pages.dev (preview https://c9c3c96d.universal-mall-shop.pages.dev)
  - Web Quản Trị: https://admin-universal-mall.pages.dev (preview https://50d72b31.admin-universal-mall.pages.dev)

---

## 1. Trạng Thái Từng Nhóm (ĐÃ XONG / CHƯA XONG & Bằng Chứng)

### Nhóm 1 — Chặn Effect Bookmark Gọi `/api/games` Trên `/seller` — **ĐÃ XONG**
- **Sửa code (`src/App.tsx:974-988`, commit `d3c4eb2`):** Chọn gắn guard `isSellerPortalPathname(window.location.pathname.toLowerCase())` ngay đầu `useEffect` `[bookmarks]` trong `src/App.tsx` để trên route `/seller` luôn `setBookmarkedGamesList([])` và trả về ngay, không gọi `dataService.getBookmarkedGames(bookmarks)`.
- **Rà soát toàn bộ `src/App.tsx` (1.729 dòng) & `src/` *(suy ra từ rà soát mã nguồn)*:**
  - `App.tsx:578-583` đã thoát sớm trước `getBookmarkedGames`, `getUpcomingGames`, `syncBrandingAndContentOnly`, `queryGames`.
  - `dataService.ts:506-509` chặn `syncWithCloudflareKV()` trên route `/seller` khi `!forceFresh` (tất cả caller tự động không truyền `forceFresh=true`).
  - Các caller còn lại của `/api/games` trong `src/`: `queryGames` (guarded ở `App.tsx:578`), `getBookmarkedGames` (guarded ở `App.tsx:975`), `getGameBySlug` (`dataService.ts:1946`) và `searchAllGamesAndCodesServer` (`dataService.ts:2138`) chỉ kích hoạt bởi UI storefront (không render ở `currentTab === 'seller'`). `App.tsx:380` & `1032` chỉ gọi `refreshCurrentUserBalance()` (`/api/auth/me` cho session người bán).
- **Khóa hồi quy (`scripts/tests/test_seller_portal_standalone.ts:416-423`, commit `d3c4eb2`):** Bổ sung assertion `app_guards_bookmark_sync_effect_on_seller_pathname`, suite đạt **`40/40 PASS`** (nâng tổng `npm test` lên **`354/354 PASS`**).
- **Đo live với Game Bookmark thật (`0b1dd88`, tài khoản `Shop Test Anti`, PoP `HKG`):**
  - *(Đo được trực tiếp)*: Thêm game **Avatar Land** (`avatar-land`) vào `pine_bookmarks` qua modal **Thông Báo** trên `/`, reload `/` xác nhận **`GET /api/games?slugs=avatar-land`** thực sự bắn (`HTTP 200`, `X-Build-Id: 0b1dd88`).
  - *(Đo được trực tiếp)*: Mở tab mới trực tiếp tới `https://universal-mall-shop.pages.dev/seller#/affiliate` khi `avatar-land` còn trong `pine_bookmarks` → sẵn sàng sau **`1.060 ms`** (`cf-ray: a61b51dadbac5ea6-HKG`, `X-Build-Id: 0b1dd88`), tổng `42` network request với **`0` request `/api/games` (gồm `0` `/api/games?slugs=...`)** và **`0` request `/api/sync-lite`**.
  - Đã xóa sạch **Avatar Land** khỏi `pine_bookmarks` và xác nhận reload `/` còn `0` request `?slugs=...`.

### Nhóm 2 — Đính Chính 4 Điểm + Bằng Chứng E2E SePay `429` — **ĐÃ XONG**
- **Cách 1 (chứng minh thật trên repo — commit `d3c4eb2`):**
  - Đưa script E2E Wrangler HTTP cô lập vào `scripts/tests/e2e_wrangler_sepay_429.mjs` kèm lệnh `npm run test:e2e-wrangler-sepay` trong `package.json`.
  - Chạy thực tế trên `dist/_worker.js` và lưu log thô tại `docs/e2e_wrangler_sepay_429.log` (`1.366` B): **`22/22` assertion PASS** (`401 × 10` → lần `11` trả `HTTP 429` + `Retry-After: 3600` + `RATE_LIMITED` → `POST /api/seller/sepay/rotate-key` trả `200` → lần sai tiếp về `401` → đúng khóa mới trả `200`).
- **4 đính chính đã sửa (`CHANGELOG.md` mục `#500` & `#501`, `bao_cao_sua_5_nhom_toan_dien_28_11.md`):**
  1. Kiểu chính xác `StoreAuthResult.member?: { id: string; username?: string; email?: string; role?: string; }` (`functions/services/store_api_service.ts:53-58` & `:547-552`), sửa `member?: any`.
  2. Công thức chính xác: `functions/api/brand.ts:34` dùng ``W/"brand-${buildTag}-${epoch}"`` (không dùng `caches.default`, chỉ `ETag` + `CDN-Cache-Control: no-store`); `functions/api/sync-lite.ts:88-90` dùng ``W/"sync-lite-${buildTag}-${currentEpoch}"`` kèm khóa `caches.default` `?_epoch=<epoch>&_b=<buildTag>`.
  3. Phạm vi dọn local URI: chỉ `3` tệp nằm trong repo (`CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`), `6` báo cáo artifact nằm ngoài repo Git (nay thêm báo cáo brand vào `docs/` ở Nhóm 5).
  4. Dung lượng `docs/tsc_full_check.log`: **`252.439` B** thuần LF trong cả workspace & Git `cat-file -s` (bản Windows CRLF trước đó là `254.426` B).

### Nhóm 3 — Ghi Chú Giới Hạn Thu Hồi JWT — **ĐÃ XONG (Docs-Only)**
- Bổ sung đúng 1 gạch đầu dòng trong `CHANGELOG.md` (Mục `#500` dưới Nhóm 5, commit `d3c4eb2`), `0` thay đổi tệp mã nguồn:
  `Không có endpoint logout phía server; sau khi đăng xuất hoặc đổi mật khẩu, JWT đã ký hợp lệ vẫn xác thực được tối đa 30 ngày (chỉ tài khoản BANNED mới bị chặn ngay). Revoke thật đưa vào Backlog.`

### Nhóm 4 — Song Ngữ Hóa Nhãn UI Trong `FloatingAnnouncement.tsx` — **ĐÃ XONG**
- **Mã nguồn & Từ điển (commit `d3c4eb2`):**
  - Thêm `13` khóa đối xứng nhóm `floatingAnnouncement.*` vào `src/locales/vi.json` & `src/locales/en.json` (`closeTitle`, `featuredBadge`, `newNoticeBadge`, `exploreNow`, `laterBtn`, `dismissTodayLabel`, `dismissTodayCompact`, `viewNow`, `closeBtn`, `liveBadge`, `flashSaleBadge`, `eventCtaDefault`, `remainingSlots`).
  - Cập nhật đủ `13` vị trí nhãn UI & fallback trong `src/components/FloatingAnnouncement.tsx` (`338, 339, 384, 424, 446, 470, 480, 498, 540, 550, 558, 583, 605, 630, 640, 655`), giữ nguyên 100% nội dung quản trị đọc từ D1 (`config.title`, `config.message`, `config.ctaText`, `config.secondaryButtonText`, `eventSpotlight`).
  - Đưa `src/components/FloatingAnnouncement.tsx` vào `IN_SCOPE_UI_FILES` (`35 -> 36` tệp) trong `scripts/check-hardcoded-i18n.cjs`.
- **Kiểm tra tự động & Live (`0b1dd88`):**
  - `npm run check:i18n`: **`36/36 PASSED`** (`docs/i18n_full_check.log`, `2.136` B); `--all` (`docs/check_hardcoded_i18n_all.log`, `488.899` B): **`0` lỗi trong `FloatingAnnouncement.tsx`**.
  - Trình duyệt live `/en/` (`X-Build-Id: 0b1dd88`, `1366×768`): close `title="Close announcement"`, badge `"Featured Notice"`, checkbox `"Don't show again today"`, giữ nguyên nội dung D1 (`"🎁 Chào Mừng Đến Với Pine Universal Mall"`, CTA `"Khám Phá Cửa Hàng"`).
  - Trình duyệt live `/`: close `title="Đóng thông báo"`, badge `"Thông Báo Nổi Bật"`, checkbox `"Không hiển thị lại trong ngày hôm nay"`.

### Nhóm 5 — Ảnh §3.4 & Lưu Báo Cáo Brand Sạch Trong Repo — **ĐÃ XONG**
- Lưu ảnh `docs/browser_evidence/bf678b3-admin-brand-identity-1366x768.png` (`237.908` B, commit `d3c4eb2`).
- Lưu báo cáo brand đã thay ảnh §3.4 sang đường dẫn tương đối (`browser_evidence/bf678b3-admin-brand-identity-1366x768.png`) vào repo tại **`docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`** (`18.846` B, commit `d3c4eb2`, giữ nguyên số liệu & câu Nhóm 3b, `0` đường dẫn tuyệt đối Windows và `0` local URI).

---

## 2. Nhật Ký Bằng Chứng Đã Commit Trên Git (`0b1dd88`)

| Lệnh kiểm chứng | Tệp log trong repo | Kết quả | Disk = Git `cat-file -s` (Bytes) |
|---|---|---|---|
| `npm test` | `docs/test_full_check.log` | **`354/354 PASS`** (9 suites) | `9.343` |
| `npm run check:i18n` | `docs/i18n_full_check.log` | **`36/36 PASSED`** (`0` vi phạm) | `2.136` |
| `tsc` (`homepage` + full) | `docs/tsc_full_check.log` | `hp=0`, `full=2` (`1.652` lỗi, `TS6133=455`) | `252.439` |
| `npm run build` | `docs/build_success.log` | **`exit=0`** (`Injected: d3c4eb2`, `0` warning) | `20.024` |
| `npm run check:lean` | `docs/lean_guard_check_success.log` | **Pre `5/5` + Post `4/4 PASS`** | `2.059` |
| `npm run test:e2e-wrangler` | `docs/e2e_wrangler_10_images.log` | **`26/26 PASS`** | `1.451` |
| `npm run test:e2e-wrangler-sepay` | `docs/e2e_wrangler_sepay_429.log` | **`22/22 PASS`** (`429` + `Retry-After` + `rotate-key`) | `1.366` |
| Quét Rule 10 | `docs/rule10_scan.log` | **`TOTAL_VIOLATIONS=0`** | `130` |

---

## 3. Backlog & Blocked (Tách Riêng)

- **Backlog (không làm trong vòng này theo phạm vi):**
  1. *Đo đa vùng ngoài PoP `HKG`*: Máy chủ kiểm thử chỉ ra qua `HKG` (`a61b51dadbac5ea6-HKG`); tốc độ ngoài `HKG` được suy luận kiến trúc từ việc bỏ ~10 D1 RTT tuần tự + bỏ `260 KB` `/api/sync-lite` & `/api/games` trên `/seller`.
  2. *Token revocation*: Cơ chế thu hồi JWT stateless tức thì khi đổi mật khẩu / đăng xuất (hiện đã ghi rõ giới hạn 30 ngày trong `CHANGELOG.md` `#500`).
  3. *Logo PINE & `test:seller-sepay` unit branch `rotate-key -> 200`*: Thuộc đợt logo riêng hoặc unit mở rộng sau (luồng thật `rotate-key` đã chứng minh ở E2E `docs/e2e_wrangler_sepay_429.log`).
  4. *`ensureMarketplaceSchema` trong `GET /api/seller`*: Vẫn chạy trước cặp song song (ấm isolate đã có cờ `_marketplaceSchemaEnsured` ~0 RTT).
  5. *Cloudflare Turnstile*: Tiếp tục tạm tắt theo yêu cầu chủ sở hữu cho tới khi có lệnh bật lại.
- **Blocked:** Không còn điểm bị chặn trong phạm vi Vòng 3 (tài khoản test thừa `test-5g-mx0n9gx6` từ vòng 2 đã được xác nhận xóa sạch trước khi bắt đầu Vòng 3).
