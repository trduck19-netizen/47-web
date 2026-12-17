# Bao Cao Sua Not Dot 5 Nhom — Vong 3 (29/11/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Chuoi commit tren nhanh `main`:** `0f83887` → **`d3c4eb2`** (ma nguon, E2E script, bao cao brand & tai lieu) → **`0b1dd88`** (`0b1dd88686bbab4a125c112c72a658256b5230bf`, `docs/build_success.log` sach `20.024` B)
- **Moi truong live dang chay (`X-Build-Id: 0b1dd88`, `X-Build-Time: 2026-11-28T17:58:49.414Z`):**
  - Web Khach: https://universal-mall-shop.pages.dev (preview https://c9c3c96d.universal-mall-shop.pages.dev)
  - Web Quan Tri: https://admin-universal-mall.pages.dev (preview https://50d72b31.admin-universal-mall.pages.dev)

---

## 1. Trang Thai Tung Nhom (DA XONG / CHUA XONG & Bang Chung)

### Nhom 1 — Chan Effect Bookmark Goi `/api/games` Tren `/seller` — **DA XONG**
- **Sua code (`src/App.tsx:974-988`, commit `d3c4eb2`):** Chon gan guard `isSellerPortalPathname(window.location.pathname.toLowerCase())` ngay dau `useEffect` `[bookmarks]` trong `src/App.tsx` de tren route `/seller` luon `setBookmarkedGamesList([])` va tra ve ngay, khong goi `dataService.getBookmarkedGames(bookmarks)`.
- **Ra soat toan bo `src/App.tsx` (1.729 dong) & `src/` *(suy ra tu ra soat ma nguon)*:**
  - `App.tsx:578-583` da thoat som truoc `getBookmarkedGames`, `getUpcomingGames`, `syncBrandingAndContentOnly`, `queryGames`.
  - `dataService.ts:506-509` chan `syncWithCloudflareKV()` tren route `/seller` khi `!forceFresh` (tat ca caller tu dong khong truyen `forceFresh=true`).
  - Cac caller con lai cua `/api/games` trong `src/`: `queryGames` (guarded o `App.tsx:578`), `getBookmarkedGames` (guarded o `App.tsx:975`), `getGameBySlug` (`dataService.ts:1946`) va `searchAllGamesAndCodesServer` (`dataService.ts:2138`) chi kich hoat boi UI storefront (khong render o `currentTab === 'seller'`). `App.tsx:380` & `1032` chi goi `refreshCurrentUserBalance()` (`/api/auth/me` cho session nguoi ban).
- **Khoa hoi quy (`scripts/tests/test_seller_portal_standalone.ts:416-423`, commit `d3c4eb2`):** Bo sung assertion `app_guards_bookmark_sync_effect_on_seller_pathname`, suite dat **`40/40 PASS`** (nang tong `npm test` len **`354/354 PASS`**).
- **Do live voi Game Bookmark that (`0b1dd88`, tai khoan `Shop Test Anti`, PoP `HKG`):**
  - *(Do duoc truc tiep)*: Them game **Avatar Land** (`avatar-land`) vao `pine_bookmarks` qua modal **Thong Bao** tren `/`, reload `/` xac nhan **`GET /api/games?slugs=avatar-land`** thuc su ban (`HTTP 200`, `X-Build-Id: 0b1dd88`).
  - *(Do duoc truc tiep)*: Mo tab moi truc tiep toi `https://universal-mall-shop.pages.dev/seller#/affiliate` khi `avatar-land` con trong `pine_bookmarks` → san sang sau **`1.060 ms`** (`cf-ray: a61b51dadbac5ea6-HKG`, `X-Build-Id: 0b1dd88`), tong `42` network request voi **`0` request `/api/games` (gom `0` `/api/games?slugs=...`)** va **`0` request `/api/sync-lite`**.
  - Da xoa sach **Avatar Land** khoi `pine_bookmarks` va xac nhan reload `/` con `0` request `?slugs=...`.

### Nhom 2 — Dinh Chinh 4 Diem + Bang Chung E2E SePay `429` — **DA XONG**
- **Cach 1 (chung minh that tren repo — commit `d3c4eb2`):**
  - Dua script E2E Wrangler HTTP co lap vao `scripts/tests/e2e_wrangler_sepay_429.mjs` kem lenh `npm run test:e2e-wrangler-sepay` trong `package.json`.
  - Chay thuc te tren `dist/_worker.js` va luu log tho tai `docs/e2e_wrangler_sepay_429.log` (`1.366` B): **`22/22` assertion PASS** (`401 × 10` → lan `11` tra `HTTP 429` + `Retry-After: 3600` + `RATE_LIMITED` → `POST /api/seller/sepay/rotate-key` tra `200` → lan sai tiep ve `401` → dung khoa moi tra `200`).
- **4 dinh chinh da sua (`CHANGELOG.md` muc `#500` & `#501`, `bao_cao_sua_5_nhom_toan_dien_28_11.md`):**
  1. Kieu chinh xac `StoreAuthResult.member?: { id: string; username?: string; email?: string; role?: string; }` (`functions/services/store_api_service.ts:53-58` & `:547-552`), sua `member?: any`.
  2. Cong thuc chinh xac: `functions/api/brand.ts:34` dung ``W/"brand-${buildTag}-${epoch}"`` (khong dung `caches.default`, chi `ETag` + `CDN-Cache-Control: no-store`); `functions/api/sync-lite.ts:88-90` dung ``W/"sync-lite-${buildTag}-${currentEpoch}"`` kem khoa `caches.default` `?_epoch=<epoch>&_b=<buildTag>`.
  3. Pham vi don local URI: chi `3` tep nam trong repo (`CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`), `6` bao cao artifact nam ngoai repo Git (nay them bao cao brand vao `docs/` o Nhom 5).
  4. Dung luong `docs/tsc_full_check.log`: **`252.439` B** thuan LF trong ca workspace & Git `cat-file -s` (ban Windows CRLF truoc do la `254.426` B).

### Nhom 3 — Ghi Chu Gioi Han Thu Hoi JWT — **DA XONG (Docs-Only)**
- Bo sung dung 1 gach dau dong trong `CHANGELOG.md` (Muc `#500` duoi Nhom 5, commit `d3c4eb2`), `0` thay doi tep ma nguon:
  `Khong co endpoint logout phia server; sau khi dang xuat hoac doi mat khau, JWT da ky hop le van xac thuc duoc toi da 30 ngay (chi tai khoan BANNED moi bi chan ngay). Revoke that dua vao Backlog.`

### Nhom 4 — Song Ngu Hoa Nhan UI Trong `FloatingAnnouncement.tsx` — **DA XONG**
- **Ma nguon & Tu dien (commit `d3c4eb2`):**
  - Them `13` khoa doi xung nhom `floatingAnnouncement.*` vao `src/locales/vi.json` & `src/locales/en.json` (`closeTitle`, `featuredBadge`, `newNoticeBadge`, `exploreNow`, `laterBtn`, `dismissTodayLabel`, `dismissTodayCompact`, `viewNow`, `closeBtn`, `liveBadge`, `flashSaleBadge`, `eventCtaDefault`, `remainingSlots`).
  - Cap nhat du `13` vi tri nhan UI & fallback trong `src/components/FloatingAnnouncement.tsx` (`338, 339, 384, 424, 446, 470, 480, 498, 540, 550, 558, 583, 605, 630, 640, 655`), giu nguyen 100% noi dung quan tri doc tu D1 (`config.title`, `config.message`, `config.ctaText`, `config.secondaryButtonText`, `eventSpotlight`).
  - Dua `src/components/FloatingAnnouncement.tsx` vao `IN_SCOPE_UI_FILES` (`35 -> 36` tep) trong `scripts/check-hardcoded-i18n.cjs`.
- **Kiem tra tu dong & Live (`0b1dd88`):**
  - `npm run check:i18n`: **`36/36 PASSED`** (`docs/i18n_full_check.log`, `2.136` B); `--all` (`docs/check_hardcoded_i18n_all.log`, `488.899` B): **`0` loi trong `FloatingAnnouncement.tsx`**.
  - Trinh duyet live `/en/` (`X-Build-Id: 0b1dd88`, `1366×768`): close `title="Close announcement"`, badge `"Featured Notice"`, checkbox `"Don't show again today"`, giu nguyen noi dung D1 (`"🎁 Chao Mung Den Voi Pine Universal Mall"`, CTA `"Kham Pha Cua Hang"`).
  - Trinh duyet live `/`: close `title="Dong thong bao"`, badge `"Thong Bao Noi Bat"`, checkbox `"Khong hien thi lai trong ngay hom nay"`.

### Nhom 5 — Anh §3.4 & Luu Bao Cao Brand Sach Trong Repo — **DA XONG**
- Luu anh `docs/browser_evidence/bf678b3-admin-brand-identity-1366x768.png` (`237.908` B, commit `d3c4eb2`).
- Luu bao cao brand da thay anh §3.4 sang duong dan tuong doi (`browser_evidence/bf678b3-admin-brand-identity-1366x768.png`) vao repo tai **`docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`** (`18.846` B, commit `d3c4eb2`, giu nguyen so lieu & cau Nhom 3b, `0` duong dan tuyet doi Windows va `0` local URI).

---

## 2. Nhat Ky Bang Chung Da Commit Tren Git (`0b1dd88`)

| Lenh kiem chung | Tep log trong repo | Ket qua | Disk = Git `cat-file -s` (Bytes) |
|---|---|---|---|
| `npm test` | `docs/test_full_check.log` | **`354/354 PASS`** (9 suites) | `9.343` |
| `npm run check:i18n` | `docs/i18n_full_check.log` | **`36/36 PASSED`** (`0` vi pham) | `2.136` |
| `tsc` (`homepage` + full) | `docs/tsc_full_check.log` | `hp=0`, `full=2` (`1.652` loi, `TS6133=455`) | `252.439` |
| `npm run build` | `docs/build_success.log` | **`exit=0`** (`Injected: d3c4eb2`, `0` warning) | `20.024` |
| `npm run check:lean` | `docs/lean_guard_check_success.log` | **Pre `5/5` + Post `4/4 PASS`** | `2.059` |
| `npm run test:e2e-wrangler` | `docs/e2e_wrangler_10_images.log` | **`26/26 PASS`** | `1.451` |
| `npm run test:e2e-wrangler-sepay` | `docs/e2e_wrangler_sepay_429.log` | **`22/22 PASS`** (`429` + `Retry-After` + `rotate-key`) | `1.366` |
| Quet Rule 10 | `docs/rule10_scan.log` | **`TOTAL_VIOLATIONS=0`** | `130` |

---

## 3. Backlog & Blocked (Tach Rieng)

- **Backlog (khong lam trong vong nay theo pham vi):**
  1. *Do da vung ngoai PoP `HKG`*: May chu kiem thu chi ra qua `HKG` (`a61b51dadbac5ea6-HKG`); toc do ngoai `HKG` duoc suy luan kien truc tu viec bo ~10 D1 RTT tuan tu + bo `260 KB` `/api/sync-lite` & `/api/games` tren `/seller`.
  2. *Token revocation*: Co che thu hoi JWT stateless tuc thi khi doi mat khau / dang xuat (hien da ghi ro gioi han 30 ngay trong `CHANGELOG.md` `#500`).
  3. *Logo PINE & `test:seller-sepay` unit branch `rotate-key -> 200`*: Thuoc dot logo rieng hoac unit mo rong sau (luong that `rotate-key` da chung minh o E2E `docs/e2e_wrangler_sepay_429.log`).
  4. *`ensureMarketplaceSchema` trong `GET /api/seller`*: Van chay truoc cap song song (am isolate da co co `_marketplaceSchemaEnsured` ~0 RTT).
  5. *Cloudflare Turnstile*: Tiep tuc tam tat theo yeu cau chu so huu cho toi khi co lenh bat lai.
- **Blocked:** Khong con diem bi chan trong pham vi Vong 3 (tai khoan test thua `test-5g-mx0n9gx6` tu vong 2 da duoc xac nhan xoa sach truoc khi bat dau Vong 3).
