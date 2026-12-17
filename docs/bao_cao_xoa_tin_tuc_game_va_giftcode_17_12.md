# Báo Cáo Xóa Triệt Để 4 Đợt Tin Tức Game & Mã Giftcode Game Tồn Đọng — Lựa Chọn A (`17/12/2026`)

> **Trạng thái phát hành:** Đã kiểm chứng **10/10 cổng Clean-Worktree** (`123/123` bộ test PASS), triển khai đồng bộ lên cả **`universal-mall-shop.pages.dev`** và **`admin-universal-mall.pages.dev`** tại SHA **`4a5faa09`**, dọn sạch D1 `47webdanganh` theo **Lựa Chọn A** (`0 DROP TABLE`, `0` migration mới [`112/112`], `0` binding trả phí Rule 15 [`$0`]), và đạt **100% PASS** trên toàn bộ kiểm thử live + kiểm thử trực quan Headless Chrome CDP.

---

## 1. Nguyên Nhân Gốc Rễ (`Root Cause`) & Quyết Định Sản Phẩm Đã Chốt
1. **Tồn dư mã nguồn, tài nguyên tĩnh và dữ liệu D1 từ dự án tin tức/code game cũ**:
   - Trước đợt dọn dẹp, kho mã và gói build `dist/` vẫn còn chứa **`2,404` tệp tĩnh chết** (`public/data/`, `public/news_covers/`, `2,382` icon game chết tại `public/game_icons/` = `51.77 MB`), **`36` tệp giao diện & dữ liệu tĩnh `src/`** (`14.6 MB`, gồm `NewsView`, `GameEventsList`, `TodayCodesView`, `AdminView`, `NewsModule`, `GamesModule`, `FreeCodesModule`, `GiftcodesModerationModule`, `CrawlerModule`, `seedNews.ts`, `games188.json`, `crawled_codes_188.json`...), **`24` tệp backend/crawler/fallback `functions/`** + kỹ năng `.agents/skills/game-code-crawler-sync/` (`2.73 MB`), cùng **`7` dòng `games`**, **`8` khóa rác `system_settings` (`~873 KB`)** và **`32` chiến dịch phát code game cũ** trên D1 `47webdanganh`.
   - Những thành phần cũ này đẩy gói build `dist/` lên **`78.10 MB` (`2,656` tệp)**, `_worker.js` lên **`7.37 MiB`**, gây dư thừa URL trong `sitemap.xml` và làm phình dữ liệu `/api/sync-lite`.
2. **Quyết định Lựa Chọn A (người dùng đã xác nhận)**:
   - Làm rỗng `src/data/giveaways.json` thành `[]`, chuyển `32` chiến dịch code game cũ trong bảng D1 `giveaways` sang `is_active = 0, status = 'ENDED'`, và chốt `wcg_admin_giveaways_v4 = '[]'` / `pine_admin_giveaways_v4 = '[]'`.
   - **Bảo toàn nguyên vẹn** bộ khung **Vòng Quay May Mắn** (`LuckyWheelSection`, `LuckyWheelAdminManager`, `wcg_growth_config_v1` `3,400 B`), khung **Giveaway thương mại** (`GiveawaysView.tsx`, `PrivateCodesModule.tsx`), **Kho mã số thương mại** (`CodeInventoryModule.tsx`), **Lịch giao diện lễ hội** (`EventSchedulerModule.tsx` + `/api/events/schedule`), **`7` tệp biểu tượng thương mại/miễn trừ** (`physical-default.webp`, `hiep-khach-hanh*.webp`, `shadow-fight-4-arena-vtc-game*.webp`), và gian hàng thật **`Pine Game Store`** (`ACTIVE`).
3. **Phát hiện & xử lý chốt biên khi nghiệm thu live (`ISSUE-452`)**:
   - Lượt probe live đầu tiên phát hiện `/api/sync-lite` vẫn trả `giveaways=32` (`41.73 KiB`) vì bản Worker cũ chạy ở mốc `06:10:52Z` (trước lúc `4a5faa09` lên live `06:14:51Z`) đã ghi hồi lại `wcg_admin_giveaways_v4` từ `fallbackGiveawaysData` cũ. Sau khi `4a5faa09` (có `giveaways.json = []`) hoạt động ổn định, thực hiện chốt niêm phong D1 (`wcg_admin_giveaways_v4 = '[]'`, `pine_admin_giveaways_v4 = '[]'`) và tăng `wcg_catalog_epoch_v1 = '1797488552743'` giúp `/api/sync-lite` giảm ngay xuống **`19.37 KiB`** với **`giveaways=0`** vĩnh viễn.

---

## 2. Các Tệp Đã Sửa / Xóa Theo 4 Đợt Nguyên Tử (`Changed & Removed Files`)
- **Đợt 1 — Ngưng tuyến UI/API cũ, chuẩn hóa Sitemap/SEO & xóa `51.77 MB` tài nguyên tĩnh (`585b91fc`, `2,412` tệp, `+104 / -667,973` dòng)**:
  - Chuyển sang trả `410 Gone` kèm `X-Robots-Tag: noindex, nofollow` cho `/news*`, `/tin-tuc*`, `/events*`, `/su-kien*`, `/upcoming*` (cùng bản đa ngôn ngữ `/{vi,en,zh,th,lo,ru}/*`) và `/api/news*`, `/api/events*` (trừ `/api/events/schedule`).
  - Viết lại `functions/routes/sitemap_routes.ts` và `functions/services/seo_entity_resolvers.ts` thuần thương mại (`0` đường dẫn game/tin tức).
  - Xóa `public/data/`, `public/news_covers/` và `2,382` icon game chết trong `public/game_icons/` (giữ đúng `7` tệp thương mại/miễn trừ = `86.4 KB`).
- **Đợt 2 — Xóa `36` tệp giao diện/dịch vụ/JSON cũ (`14.6 MB`) & làm rỗng `giveaways.json` (`b3b5557a`, `51` tệp, `+42 / -385,127` dòng)**:
  - Xóa toàn bộ view/module/service/seed game & tin tức cũ (`NewsView`, `NewsDetailModal`, `GameEventsList`, `TodayCodesView`, `AllUpcomingGamesModal`, `CodePlaygroundModal`, `GameDownloadSection`, `AdminView`, `NewsModule`, `GamesModule`, `FreeCodesModule`, `GiftcodesModerationModule`, `CrawlerModule` + `crawler/*`, `AdminGameEventsSubModule`, `UpcomingGamesSection`, `seedNews.ts`, `games188.json`, `crawled_codes_188.json`...).
  - Làm rỗng `src/data/giveaways.json` thành `[]`; gỡ liên kết menu và trả `null` cho `news_section` tại `UniversalMallView.tsx`, `App.tsx`, `AppSecondaryModals.tsx`, `AdminApp.tsx`, `AdminSidebar.tsx`, `AdminTopbar.tsx`, `AdminLayout.tsx`, `DashboardModule.tsx`, `ApiKeysModule.tsx`, `adminDataService.ts`, `dataService.ts`, `homepageSections.ts`, `scripts/check-hardcoded-i18n.cjs`.
- **Đợt 3 — Xóa `24` tệp backend/fallback (`2.73 MB`), siết Lean/TSC Ratchet & thêm Suite `#123` (`28803310`, `68` tệp, `+986 / -29,342` dòng)**:
  - Xóa `functions/api/news/*`, `functions/api/events/{index,[id]}.ts`, `functions/api/games*`, `functions/api/game-icon.ts`, `functions/api/codes/today.ts`, `functions/api/code-reports.ts`, `functions/api/crawl-article.ts`, `functions/api/crawler/*`, `news_validation_service.ts`, `news_visibility_service.ts`, `sync_crawler_actions_service.ts`, `icon_verifier_service.ts`, `compact_games_fallback.json`, `compact_fallback_codes.json`, `compact_seed_news.ts`, `canonical_backup_state.json` và `.agents/skills/game-code-crawler-sync/`.
  - Thu gọn `functions/data/compact_canonical_state.json` từ `122 KB` → `12.4 KB`; cập nhật `functions/_worker.ts`, `functions/services/legacy_gate_service.ts` (Auth-First `401 → 410`, thêm `hiep-khach-hanh` & `shadow-fight-4-arena-vtc-game` vào `EXEMPT_COMMERCIAL_ICON_SLUGS`, chặn `/sap-ra-mat`, `/a-z`, `/muc-luc-a-z`), `functions/api/sync-lite.ts`, `functions/api/sync.ts`, `vite.config.ts`.
  - Siết trần `scripts/check-lean-budgets.cjs` (`public/game_icons` từ `32 MB` → `1.00 MB`), siết một chiều `scripts/tsc-baseline.json` (`686 → 529` lỗi TS), thêm **Suite `#123`** (`scripts/tests/test_legacy_game_news_giftcode_removal.ts`) và cập nhật đồng bộ `24` bộ test hồi quy.
- **Đợt 4 — Dọn D1 `47webdanganh` Live (Lựa Chọn A, `0 DROP TABLE`, sao lưu JSON `1,221,460 B` trước khi chạy)**:
  - `DELETE FROM games;` (`7` dòng đã xóa → `games_count = 0`).
  - `DELETE FROM system_settings WHERE key IN (...)` (`8` khóa legacy `~873 KB` đã xóa → `dead_keys_remaining = 0`).
  - `UPDATE giveaways SET is_active = 0, status = 'ENDED'` (`32` chiến dịch cũ → `giveaways_active = 0`, `giveaways_total = 32`).
  - `UPDATE system_settings SET value = '[]'` cho `wcg_admin_giveaways_v4` & `pine_admin_giveaways_v4` (chốt niêm phong sau khi bản mới lên live) + tăng `wcg_catalog_epoch_v1 = '1797488552743'`.
  - Dữ liệu thương mại giữ nguyên 100%: `store_products = 20`, `seller_products = 4`, `pine-game-store = ACTIVE`, `wcg_growth_config_v1 = 3,400 B`, `schema_migrations = 112`.
- **Tài liệu & Bằng chứng trong repo**:
  - `CHANGELOG.md` (Mục `626`, `19/20`), `KNOWN_ISSUES.md` (`ISSUE-452`, `19/20`), `docs/release_metrics_4a5faa09.json`, `docs/release_verification_summary.json`, `docs/deploy_all_4a5faa09.log`, `docs/verify_pages_release_4a5faa09.log`, `docs/live_security_probes_4a5faa09.log`, `docs/live_policy_links_4a5faa09.log`, `docs/live_cleanup_probes_4a5faa09.log`, `docs/visual_evidence/cleanup_game_news_17_12/` (`7` ảnh WebP + `cdp_visual_qa_17_12.log`).

---

## 3. Kiểm Thử Đã Chạy (`Tests & Verification Executed`)
1. **10-Gate Clean-Worktree Verification** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`, SHA `4a5faa09`, `DIRTY_FILES=0`):
   - `tsc Pass 1`, `tsc Pass 2 + Per-File Diff-Zero Auto-Ratchet`, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, `run-smart-tests.mjs --all` (`123` suites), `test:cart-risk-browser`, `check:report-integrity`, `check:utf8-logs`.
2. **Triển khai Build-Once Clean-Worktree** (`scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`):
   - Xác minh SHA-256 `237/237` tệp, xác minh D1 `--remote` (`112/112`), triển khai `universal-mall-shop` và `admin-universal-mall`.
3. **Kiểm chứng Production Live (Read-Only)**:
   - `scripts/verify-pages-release.mjs --expected-sha=4a5faa09`
   - `scripts/run-live-security-probes.mjs`
   - `scripts/verify-policy-links.mjs`
   - Bộ kiểm tra chuyên biệt 36 hạng mục (`docs/live_cleanup_probes_4a5faa09.log`): `410 Gone` API/UI/icon cũ, Auth-First `401` trên POST cũ, bảo toàn `/api/events/schedule` & 3 icon thương mại, `/sitemap.xml`, `/api/sync-lite`, `Pine Game Store` và `/giveaways`.
4. **Kiểm chứng Trực Quan Trình Duyệt (Headless Chrome CDP — Dự phòng minh bạch theo `GEMINI.md §1`)**:
   - *Ghi chú minh bạch (`GEMINI.md §1`)*: Phiên hiện tại không có máy chủ MCP `chrome-devtools` kết nối trực tiếp, nên đã chạy bộ kiểm chứng Headless Chrome DevTools Protocol (`cdp_visual_qa_17_12.log`) trên Desktop `1366×768` & Mobile `390×844` (`/vi/`, `/en/`, `/vi/giveaways`, `/vi/gian-hang/pine-game-store`, `/admin`, `/vi/store`, gồm bấm thật `LanguageSelector` + `F5` reload) và giao độc lập cho subagent `research` thẩm định pixel toàn bộ `7/7` ảnh WebP (`<= 350 KB`/ảnh).
5. **5 Cổng Hậu Kiểm Repo**: `check:guardrails`, `check:report-integrity`, `check:utf8-logs`, `check:log-hygiene`, `check:rule10`.

---

## 4. Kết Quả Thực Tế (Trích Xuất Trực Tiếp Từ Log & `docs/release_metrics_4a5faa09.json`)

| Chỉ số / Cổng kiểm chứng | Trước dọn (Đợt 5 / `624`) | Sau 4 đợt (`4a5faa09`) | Chênh lệch / Bằng chứng |
| :--- | :---: | :---: | :--- |
| **10-Gate Clean-Worktree** | 10/10 PASS | **10/10 PASS (`0` skipped)** | `DIRTY_FILES=0`, `docs/release_verification_summary.json` |
| **Bộ kiểm thử hồi quy (`suites`)** | `122/122` | **`123/123` (`647 ✅ + 22 ✓ = 669`, `0` lỗi)** | Thêm Suite `#123` (`test:legacy-game-cleanup`) |
| **Nợ TypeScript (`tscPass2Errors`)** | `686` | **`529` (`<= 1,601`)** | **`-157` lỗi** (`perFileDiffZeroPassed=true`, `59` tệp TS kiểm duyệt) |
| **Tổng kích thước gói `dist/`** | `78.10 MB` (`2,656` tệp) | **`21.18 MiB` (`22,208,667 B`, `237` tệp)** | **`-72.9%` dung lượng**, **`-91.1%` số tệp** |
| **Edge Worker (`dist/_worker.js`)** | `7.37 MiB` | **`6.10 MiB` (`6,395,031 B`)** | **`-1.27 MiB`** (`<= 8.20 MiB` cảnh báo / `10.00 MB` trần) |
| **Chunk `AdminApp`** | `237.50 KiB` | **`227.72 KiB` (`233,188 B`)** | `AdminApp-DgSre_fo.js`, dư **`372.28 KiB`** (`< 600 KiB`) |
| **Locale `th` / `lo` / Parity** | `554.61 / 533.01 KiB` | **`554.61 / 533.01 KiB` (`5,760 × 6`)** | `check:i18n=0`, `check:locale-parity=0`, `leanMatchesDeployExact=true` |
| **Deploy Dual-Pages (`deploy-all`)** | — | **`DEPLOY_ALL_EXIT=0` (`DIRTY_PRE=0`, `DIRTY_POST=0`)** | Shop `38ba766d` (`142` tệp), Admin `b1a93cc1` (`142` tệp), D1 `112/112` |
| **Verify Pages Release** | — | **`PRODUCTION_VERIFY_EXIT=0`** | `X-Build-Id=4a5faa09`, `shop_d1_ms=0..9`, `admin_d1_ms=0..28` |
| **Live Security & Policy Probes** | — | **`8/8 PASS` & `36/36 HTTP 200`** | `live_security_probes_4a5faa09.log`, `live_policy_links_4a5faa09.log` |
| **Live Cleanup Probes (`36` mục)** | — | **`36/36 PASS`** | `/api/sync-lite` chỉ **`19.37 KiB`** (`games=0, news=0, giveaways=0, storeProducts=3`), `/sitemap.xml` `77` URL thuần thương mại |
| **Headless Chrome CDP Visual QA** | — | **`18/18 PASS` + `VISUAL_INSPECTION: PASS`** | `7/7` WebP (`19.2–74.4 KB <= 350 KB`), `0px` overflow, `0` ảnh vỡ, `0` lỗi console/mạng, F5 giữ ngôn ngữ & tuyến |

---

## 5. Commit IDs Đã Ghi Nhận Trên `main`
- **Đợt 1:** `585b91fc` — `feat(cleanup): wave 1 retire game news/events routes, clean sitemap/SEO, delete 51.77MB public assets`
- **Đợt 2:** `b3b5557a` — `feat(cleanup): wave 2 remove legacy game news/giftcode UI and 14.6MB src/data blobs`
- **Đợt 3:** `28803310` — `feat(cleanup): wave 3 remove legacy game backend, tighten lean/tsc ratchet (686->529) & add suite #123`
- **Bản triển khai live (đã xác minh SHA-256 237/237 tệp):** `4a5faa09` (kế thừa trọn vẹn Đợt 1–3 cùng cập nhật `docs/SHARED_PLANS.md`)
- **Commit tài liệu & bằng chứng kiểm chứng:** được ghi nhận ngay sau khi 5 cổng hậu kiểm đạt chuẩn và đẩy lên `origin/main` (không gắn `[skip ci]` để kích hoạt GitHub Actions CI Linux).

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback`)
1. **Hoàn tác mã nguồn (không phá hủy lịch sử Git)**:
   ```bash
   git revert --no-edit 28803310 b3b5557a 585b91fc
   npm run deploy:all
   ```
2. **Khôi phục tức thì trên Cloudflare Pages** (nếu cần lùi giao diện/Worker trước khi build lại):
   - Sử dụng tính năng Rollback Deployment trên Cloudflare Dashboard cho 2 dự án `universal-mall-shop` và `admin-universal-mall` về bản phát hành ngay trước `38ba766d` / `b1a93cc1`.
3. **Khôi phục dữ liệu D1 `47webdanganh`** (`0` bảng bị `DROP`):
   - Bật lại `32` chiến dịch cũ nếu muốn qua SQL: `UPDATE giveaways SET is_active = 1, status = 'ACTIVE' WHERE id IN (...);` hoặc nạp lại từ tệp sao lưu JSON `1,221,460 B` đã tạo trước Đợt 4 rồi tăng `wcg_catalog_epoch_v1`.
