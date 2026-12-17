# Bao Cao Tong Ket Khac Phuc Toan Dien 5 Nhom (28/11/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Chuoi commit da day `origin/main`:** `0fe1469` → `a55bffe` (`a55bffe8af7415f77807ee294993e82eeb6a6829`) → `f2a1236` (`f2a12361d8b620d3070e059bb71c55ab4984aeaa`) → `c647866` (`c647866cb040b6e8d9053fc3a002e95edfbab8fc`) → **`0f83887`** (`0f838876452f07e7fd685e4a9c6894a4e21914df`)
- **Moi truong live dang chay (`X-Build-Id: 0f83887`, `X-Build-Time: 2026-11-28T16:46:43.342Z`):**
  - Web Khach: `https://universal-mall-shop.pages.dev` (preview `https://0dcd19a0.universal-mall-shop.pages.dev`)
  - Web Quan Tri: `https://admin-universal-mall.pages.dev` (preview `https://3fd6f574.admin-universal-mall.pages.dev`)
- **Pham vi tuan thu:** Khong sua 8 tep logo/favicon tinh, khong sua `functions/api/seller/webhooks/*`, khong can thiep 48 hang muc bao mat khac hoac nhom loi nho da hoan, giu nguyen Turnstile tam tat theo yeu cau chu so huu (`055cc0a`), giu nguyen `anhlinh` (`2` san pham that), `muse-e2e-gan-b5yuod`, va bo test 10 anh + `SHOP30K` tren `shop-test-m4-wl`.

---

## 1. Ket Qua Chi Tiet Theo Tung Nhom

### Nhom 1 — Dinh Chinh Tai Lieu, Bang Chung Anh Chup & Tra Loi Cau Hoi Mo
- **`CHANGELOG.md` `#499` & `#491` + `PROJECT_MEMORY.md:23`:** Dinh chinh `27/27` → **`26/26 PASS`** (dem dong `^PASS |` trong `docs/e2e_wrangler_10_images.log`), SHA day du `0fe1469301e465521847475d438e77c8e7e6f147`, `Injected Build ID: 055cc0a` cho ban dung log tai `0fe1469`; xoay vong `#480` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` de giu dung `20` muc hien hanh (`#481–#500`). Dinh chinh `69` → **`91` bang D1 tai `8130471`**, hien tai live D1 `47webdanganh` co **`94` bang tinh ca `sqlite_sequence` (`93` bang thuc bo `sqlite_%`)** va `58` migration da chay (`0057`, `0058`).
- **Luu anh chup vao repo:** Sao chep anh sidebar Admin thu gon `1366×768` vao `docs/browser_evidence/0fe1469-admin-sidebar-1366x768.png` (`165.920` bytes).
- **Option B cho bao cao `9837e04` (`docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`):** Chinh `§1.3` (`2 COMPLETED + 1 PAID + 2 REFUNDED`, tham chieu dong `L50-57`/`L59-65`) va `§5.3` (`L416` dung `'Khong the ket noi den may chu.'`).
- **Don lien ket cuc bo (local URI):** Chi `3` tep nam trong kho luu tru Git (`CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`) da duoc quet va don sach (`0` hit trong repo); `6` bao cao artifact (`walkthrough.md`, `bao_cao_sua_sau_kiem_chung_d68c338_28_11.md`, `bao_cao_cong_sepay_rieng_gian_hang_28_11.md`, `bao_cao_tach_cong_quan_tri_gian_hang_seller_portal_28_11.md`, `bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`, `bao_cao_sua_not_pa1_7fff52c_26_11.md`) nam ngoai repo Git (rieng bao cao brand nay da duoc dua ban sach duong dan tuong doi vao `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` o Vong 3).
- **Tra loi cau hoi mo (vi sao deploy moi khong dinh cache du `CatalogEpoch` chua bump khi deploy):**
  - `functions/api/brand.ts:34` gan `ETag` dang ``W/"brand-${buildTag}-${epoch}"`` (**khong dung Cloudflare Edge Cache API `caches.default`**, chi dung `ETag`, `Cache-Control: public, max-age=0, must-revalidate` va `CDN-Cache-Control: no-store`).
  - `functions/api/sync-lite.ts:88-90` gan `ETag` dang ``W/"sync-lite-${buildTag}-${currentEpoch}"`` kem khoa Edge Cache (`caches.default`) la `?_epoch=<epoch>&_b=<buildTag>`.
  - Vi vay moi ban build/deploy moi tu dong doi `ETag` (va doi khoa `caches.default` tren `/api/sync-lite`), nen `304 Not Modified` chi khop khi trung dong thoi ca `epoch` lan `buildId`; `wcg_catalog_epoch_v1` tren D1 phu trach vo hieu hoa cache tuc thi khi Admin/Seller ghi du lieu runtime ma khong can deploy lai.

### Nhom 2 — Rate Limit `429` + `Retry-After` Cho Webhook SePay Gian Hang (Option A)
- **Thay doi ma nguon:** `functions/services/d1_service.ts` (Migration `0057_seller_sepay_webhook_window_v1` them cot `unauth_fail_window_started_at TEXT`), `functions/services/seller_sepay_service.ts` (`SEPAY_WEBHOOK_FAIL_LIMIT_1H = 10`, `SEPAY_WEBHOOK_FAIL_WINDOW_MS = 3600000`, `evaluateSepayWebhookRateLimit`), `functions/api/webhooks/sepay/seller/[sellerId].ts` (tra `HTTP 429` + header `Retry-After` khi vuot nguong `10` lan sai auth trong `3.600s`; tu reset ve `0` khi het cua so hoac xac thuc hop le), `functions/api/seller/sepay/rotate-key.ts` (reset `unauth_fail_window_started_at = NULL`).
- **Kiem chung:**
  - Live D1 xac nhan migration `0057_seller_sepay_webhook_window_v1` da chay luc `2026-11-28 16:11:46 UTC`, `hasSepayWindowCol: true`.
  - Unit test `test:seller-sepay`: **`30/30 PASS`** (nang tu `28`).
  - E2E HTTP tren `dist/_worker.js` qua Wrangler co lap (`scripts/tests/e2e_wrangler_sepay_429.mjs`, log commit tai `docs/e2e_wrangler_sepay_429.log` — `1.366` B): 10 lan sai auth lien tiep tra `[401×10]`, lan thu 11 tra **`429`** kem `Retry-After: 3600` (`RATE_LIMITED`), sau `POST /api/seller/sepay/rotate-key` (`200`) reset sach cua so (sai tra `401`, dung tra `200`).

### Nhom 3 — Don Chuoi Ke Thua `wcg_admin_content_v4`, Va 3 Loi `tsc` & Khoi Phuc Tom Tat `docs/tsc_full_check.log`
- **Migration `0058_clean_legacy_content_and_auth_indexes_v1` (`2026-11-28 16:11:47 UTC` tren live D1):**
  - Chuan hoa `wcg_admin_content_v4` (`announcement_banner`, `floating_notification` theo Option 3a-A, `footer_support.content`) tu `CodeGame.Shop` / `Web Code Game` sang `Pine Universal Mall`, dong thoi bao toan nguyen ven `t.me/webcodegame_vn` va `hotro@webcodegame.vn`.
  - Tao index `idx_members_session_token` tren bang `members` (da xac nhan trong `sqlite_master`).
  - Kiem chung live `/api/sync-lite` (`260.196` B) & `/api/sync` (`1.116.347` B): **`0` `CodeGame.Shop`, `0` `"Web Code Game"`, `0` `/logo.png`** (chi con 2 chuoi handle ho tro duoc giu nguyen). Trinh duyet live `/` (VI) hien thi `"Thong Bao Noi Bat"` → `"🎁 Chao Mung Den Voi Pine Universal Mall"`, footer `© 2026 Pine Universal Mall`, `0` loi console, `0` overflow ngang.
- **Va TypeScript & log:** Bo sung `originalSizeFormatted`/`compressedSizeFormatted` vao `CompressionResult` (`src/utils/imageCompressor.ts`) xu ly dut `TS2339` o `ImageUploadInput.tsx:152`; them `member?: { id: string; username?: string; email?: string; role?: string; }` vao `StoreAuthResult` (`functions/services/store_api_service.ts:53-58` & `:547-552`) xu ly dut 3 loi `TS2551` o `functions/api/seller/subaccounts/index.ts:106,158,159`; khoi phuc block tom tat cuoi `docs/tsc_full_check.log` (`homepage_exit=0`, `HOMEPAGE_TSC_OK`, `full_tsc_exit=2`, `total_tsc_errors=1652`, `current_ts6133_count=455` — giam `11` loi so voi `1.663` o `0fe1469`).

### Nhom 4 — Bo Sung 5 Tuyen Ghi Vao `shouldBumpCatalogEpoch` (PA1)
- Bo sung vao `functions/services/cache_service.ts`: `POST /api/seller`, `POST /api/seller/orders/:id/resolve-report`, `POST /api/admin/orders/:id/refund`, `DELETE /api/seller/codes/:id`, `DELETE /api/seller/affiliate/partners/:id` (nang `test:sync-epoch` tu `85` len **`93/93 PASS`**).
- Xac nhan live tren `0f83887`: `POST /api/seller` day `X-Catalog-Epoch` cua `/api/sync-lite?nocache=1` tu `1795884140104_6esu` len `1795884501798_t3t4` trong `1,5s`.

### Nhom 5 — Toi Uu Tai Lanh `/seller#/affiliate` & Modal Xoa Webhook Song Ngu (0 Sua Doi `functions/api/seller/webhooks/*`)
- **Backend RTT:** `ensureMarketplaceSchema` single-flight + 1-RTT `db.batch` + tu danh dau da dam bao sau `ensureSchemaUpgrades`; `authenticateCaller` uu tien kiem tra chu ky HMAC-SHA256 trong RAM truoc khi fallback `session_token`; `verifyStoreApiAccess` gop 3 truy van (`members`, `sellers`, `seller_subaccounts`) vao 1 RTT `db.batch` (kem kiem tra `Array.isArray(memEntry?.results)` tuong thich D1 mock); `GET /api/seller` va `functions/api/seller/affiliate/requests.ts` chay `db.batch` / `Promise.all`.
- **Frontend & Prefetch:** `src/App.tsx` va `src/services/dataService.ts` (`syncWithCloudflareKV`) bo qua fetch nen `/api/sync-lite` (`260 KB`) va `queryGames` tren route `/seller` (khi `!forceFresh`); `SellerPortalApp.tsx` goi `prefetchSellerAffiliateData` song song voi `GET /api/seller` khi hash la `#/affiliate`.
- **Modal xoa webhook song ngu (`SellerAffiliateManager.tsx`, `vi.json`, `en.json`):** Thay `window.confirm` trong `handleDeleteWebhook` bang modal `<div role="dialog" aria-modal="true">` dung `sellerAffiliate.whDeleteModalTitle` (`"Xac Nhan Xoa Webhook"` / `"Confirm Delete Webhook"`), ho tro phim `Escape` va khoa nut khi dang xoa.
- **Do luong trinh duyet live (`0f83887`, shop `Shop Test Anti`, `1366×768`):**

| Kich ban do (`/seller#/affiliate` & `/seller`) | Ket qua thuc te | Cloudflare Ray PoP | Request `/api/sync-lite` & `/api/games` |
|---|---|---|---|
| **Tai `/seller` ban dau (fresh load)** | Hoan tat, `0` loi console | `HKG` | **`0` /api/sync-lite**, **`0` /api/games** |
| **Tai lanh `/seller#/affiliate` (`about:blank` -> hash)** | **`931 ms`** (cat tu `13–20s`) | `a61adefa6be75ea6-HKG` | **`0` /api/sync-lite**, **`0` /api/games** |
| **Tai lai am `/seller#/affiliate`** | **`720 ms`** | `a61adeffca775ea6-HKG` | **`0` /api/sync-lite**, **`0` /api/games** |
| **Xoa 3 webhook lien tiep qua modal (`[TEST-MODAL-1..3]`)** | **3/3 PASS** (`2` EN + `1` VI), `HTTP 200`, `0` `window.confirm` | `HKG` | Cuoi phien: **`0` webhook sot lai** |

---

## 2. Nhat Ky Kiem Thu & Sai So Tep Log (So Khop Disk vs Git HEAD `0f83887`)

| Tep / Bo kiem thu | Ket qua | Dung luong Disk (Bytes) | Dung luong `git cat-file -s` (Bytes) | Ghi chu |
|---|---|---|---|---|
| `npm test` (`docs/test_full_check.log`) | **`353/353 PASS`** (9 suites) | `9.343` | `9.343` | `12+10+118+93+21+30+39+12+18` |
| `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`) | **`26/26 PASS`** | `1.451` | `1.451` | Wrangler local Worker + SQLite D1 |
| `npm run check:i18n` (`docs/i18n_full_check.log`) | **`35/35 PASSED`** | `2.095` | `2.095` | `0` chuoi tieng Viet ghi cung |
| `tsc` (`docs/tsc_full_check.log`) | `hp=0`, `full=2` (`1.652` loi) | `252.439` | `252.439` | Pure LF; ban CRLF tam truoc day dai `254.426` B (chenh `1.987` B ky tu `\r`); `TS6133=455` |
| `npm run build` (`docs/build_success.log`) | **`exit=0`** (`Injected: c647866`) | `19.983` | `19.983` | `0` canh bao uncommitted |
| `npm run check:lean` (`docs/lean_guard_check_success.log`) | **Pre `5/5` + Post `4/4 PASS`** | `2.059` | `2.059` | `AdminApp 569.88 KB`, `_worker.js 7.05 MB`, `dist/ 69.36 MB` |
| Rule 10 Scan (`docs/rule10_scan.log`) | **`TOTAL_VIOLATIONS=0`** | `130` | `130` | `0` secret ro ri |

---

## 3. Backlog & Gioi Han / Diem Bi Chan (Trung Thuc)

1. **Do da vung ngoai PoP `HKG`:** May chu kiem thu hien tai di ra mang qua mot nha cung cap dinh tuyen co dinh ve PoP Cloudflare `HKG`, do do chua the do truc tiep RTT trinh duyet tu khu vuc/PoP ngoai `HKG`. Hieu nang ngoai `HKG` duoc rut gon dua tren viec loai bo ~10 D1 RTT tuan tu o auth/schema/stats + bo tai `260 KB` `/api/sync-lite` & `/api/games` tren `/seller`.
2. **Dong test tam `test-5g-mx0n9gx6` (`usr_1795884501181_w3fl`, trang thai `PENDING`, `0` san pham):** Duoc tao qua `POST /api/auth/register` + `POST /api/seller` trong luc kiem chung live `X-Catalog-Epoch` bat sau `1,5s`. Den cuoi phien, plugin MCP Cloudflare chuyen sang trang thai cho dang nhap lai va `CLOUDFLARE_API_TOKEN` cuc bo khong co quyen xoa D1 (`code 10000`), nen dong `PENDING` nay chua duoc xoa cung khoi bang `sellers`/`members` (khong hien thi cong khai vi dang `PENDING` va `0` san pham). Co the xoa ngay sau khi ket noi lai tai khoan plugin Cloudflare.
3. **Do hoa anh tinh `/logo.webp`:** Giu nguyen theo rang buoc khong cham 8 tep logo/favicon tinh (chi toan bo chu hien thi trong UI/CMS/metadata da sach sang `Pine Universal Mall`).
4. **Hang muc giu nguyen o Backlog theo pham vi:** Token revocation (thu hoi JWT stateless tuc thi khi doi mat khau/dang xuat), danh sach cac loi nho da thong nhat hoan tu vong truoc, va giu Cloudflare Turnstile tam tat (`TURNSTILE_ENABLED` off) theo yeu cau chu so huu cho toi khi duoc yeu cau bat lai.
