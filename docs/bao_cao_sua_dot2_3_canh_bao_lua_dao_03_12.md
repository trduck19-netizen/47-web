# Bao Cao Trien Khai & Kiem Chung Sua Loi Dot 2–3 He Thong Canh Bao Lua Dao (`03/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Thong Tin Phat Hanh & Moi Truong Live
- **Web Khach hang**: https://universal-mall-shop.pages.dev (`X-Build-Id: fef4aaa`, `X-Build-Time: 2026-12-03T15:50:17.561Z`)
- **Web Quan tri**: https://admin-universal-mall.pages.dev (`X-Build-Id: fef4aaa`, `X-Build-Time: 2026-12-03T15:50:17.561Z`)
- **Cloudflare Queue Consumer & Cron Worker**: https://scam-risk-queue-consumer.synqpe.workers.dev/health (`Version ID: c8d3434c-0ed6-4b6a-a869-07bc90e2505c`)
- **Database D1**: `47webdanganh` (Migration moi nhat da ap dung: `0071_scam_risk_dot2_appeals_and_sync`, `shop_risk_appeals` + `shop_risk_assessments.last_seller_refresh_at`)
- **Dong bo Secret Fingerprints** (tuyet doi khong luu/in gia tri bi mat):
  - `PEPPER_SALT` (`pepper_fingerprint`): **`598598ed`** — Khop 100% giua `scam-risk-queue-consumer.synqpe.workers.dev/health`, `universal-mall-shop.pages.dev`, va `admin-universal-mall.pages.dev`.
  - `PASSWORD_PEPPER` (`auth_pepper_fingerprint`): **`2d1de0d4`** — Khop 100% giua `universal-mall-shop.pages.dev` va `admin-universal-mall.pages.dev`.

---

## 2. Chi Tiet Thay Doi Theo Tung Nhom (`§1–§8`)

1. **`§1` Chuan hoa giao dien & thong diep v1.4**:
   - Go bo hoan toan banner xanh va badge `SAFE 0/99` tren toan bo giao dien khach (`ShopRiskBanner.tsx`, `PublicStoreView.tsx`, `ProductCheckoutModal.tsx`, `ProductDetailModal.tsx`, `CartDrawerModal.tsx`), dong thoi xoa bo khoa `safeBannerDesc` va `tierSafeBadge` khoi `vi.json` / `en.json`.
   - Chuan hoa nhan checkbox `HIGH` sang dung mau `"Toi da hieu rui ro"` (VI) / `"I have read this HIGH risk warning and acknowledge the risk before proceeding"` (EN), bao toan day du quyen khieu nai va hoan tien cua nguoi mua.

2. **`§2` Cong Trang Chu, Tim Kiem, Yeu Thich & Mua Nhanh**:
   - `ProductDetailModal.tsx` tai `/api/marketplace/shop-risk` theo `seller_id`, khoa fail-safe trong luc `isRiskChecking`, hien thi `<ShopRiskBanner />` phia tren nut CTA, khoa Buy Now & Add-to-Cart khi `BLOCKED`, va khoa Buy Now khi `HIGH` chua tick checkbox.
   - `UniversalMallView.tsx` (`handleAddProductToCart`) truyen dung `seller_id` that (loai bo fallback cung `'admin_store'`); `functions/services/search_service.ts` tra day du `seller_id` cho ket qua `store_products`.

3. **`§3` Co Lap Gian Hang `BLOCKED` Trong Gio Hang Da Shop (`CartDrawerModal.tsx`)**:
   - Gian hang `BLOCKED` bi vo hieu hoa rieng tung the (hien thi banner do `"Da khoa — Khong thanh toan"`, huy hieu `BLOCKED · 100`, vo hieu hoa nut tang/giam so luong, nut `"Xoa mon shop bi khoa"`), va khong tinh vao `eligibleTotalCore` / `eligibleItemCount`.
   - Cac gian hang `SAFE`/`HIGH` khac trong cung gio hang van thanh toan binh thuong; checkbox xac nhan `HIGH` hien thi rieng cho dung cac shop `HIGH` du dieu kien.

4. **`§4` Dong Bo `PEPPER_SALT` & Queue Tu Tinh Diem Tat Dinh (`RECOMPUTE_AFTER_CSV`)**:
   - Da giai quyet triet de nguyen nhan goc re tut diem `80 -> 0 -> 80` (Worker tung giu `PEPPER_SALT` khac voi Pages va `RECOMPUTE_AFTER_CSV` goi lai `backfill`).
   - Worker & Pages cung chay `PEPPER_SALT` fingerprint `598598ed`; `importScamCsvBatch` gui `affectedHashes` vao Queue `RECOMPUTE_AFTER_CSV` de Consumer truy van truc tiep `shop_identifier_links` theo `id_hash IN (...)` va cham lai dung cac shop bi anh huong ma khong tai bam hay `unlink` link cu.
   - Ket qua do truc tiep tren production sau `import-csv` (`1,412 ms`): Queue tu tinh lai dong bo xong ca 3 shop (`HIGH 80`, `CAUTION 60`, `BLOCKED 100`) trong **`15,782 ms`** **khong can bam Backfill**, voi `12/12` `shop_identifier_links` giu nguyen `is_active = 1` va `unlinked_at = NULL` (`0` chap chon link).

5. **`§5` `HIGH`-Only `order_risk_acknowledgements`, Diem `BLOCKED = 100`, KPI & Lien Ket Email**:
   - `buildOrderRiskAckStatements` chi ghi `order_risk_acknowledgements` cho don thuoc shop `HIGH`; cac shop `CAUTION` ghi log `CAUTION_BANNER_SHOWN` vao `risk_decision_logs` (da xac minh live: don gop 3 shop `CAUTION + HIGH + SAFE` sinh dung 1 dong `order_risk_acknowledgements` cho `HIGH` va 1 log `CAUTION_BANNER_SHOWN` cho `CAUTION`).
   - `assessShopRisk`, `getPublicShopRiskSummaries`, `ShopRiskBanner.tsx`, va `ScamRiskModule.tsx` thong nhat diem `BLOCKED = 100` (`BLOCKED · 100`).
   - `config.ts` va `backfill` dung `INNER JOIN` cho `tier_breakdown` de tong `SAFE + CAUTION + HIGH + BLOCKED` bang dung `assessed_shops`, dong thoi tra `unassessed_shops` len Admin KPI.
   - Bo sung lien ket `EMAIL` chu gian hang vao `shop_identifier_links` ngay khi dang ky, lam moi, hoac backfill; hien thi hop giai thich cong thuc `20/40/+20` va pham vi loai dinh danh CSV tren `ScamRiskModule.tsx`.

6. **`§6` Bon Manh Dot 2 Con Thieu & Gioi Han Ngoai Pham Vi Theo Ke Hoach Da Duyet**:
   - **Da trien khai & kiem chung**:
     1. *AI Lop 1 quet SDT/STK van ban*: `extractPaymentIdentifiersFromText` + `checkProductTextAgainstScamReports` (`gemini_ai_service.ts`) gan vao `POST`/`PUT /api/seller/products`; kiem chung live tu choi san pham chua STK trung danh sach lua dao voi ly do `SCAM_IDENTIFIER_MATCH_BANK_ACCOUNT` (`status: REJECTED`).
     2. *Seller Self-Refresh (`1/24h` + `HTTP 429`)*: `POST /api/seller/scam-risk/refresh` tra `200 OK` lan dau va `429 SELLER_REFRESH_RATE_LIMITED` lan thu 2 trong 24 gio.
     3. *Luong Khieu nai `APPEALED` + SLA 3 ngay lam viec + Admin xu ly*: `POST /api/seller/scam-risk/appeal` (`201 Created`, tinh `sla_deadline_at` qua 3 ngay lam viec bo cuoi tuan), hien thi trong bo loc `APPEALED` o `ScamRiskModule.tsx`, ho tro `Approve Appeal` (`APPROVED_CLEARED`) va `Reject Appeal` (`REJECTED_UPHELD`).
     4. *Vong doi dong bo `EXPIRED`*: `full_snapshot_sync: true` tren `importScamCsvBatch` danh dau `'EXPIRED'` cac ban ghi vang mat theo tung `source` (kiem chung live `expired_count = 2`); `assessShopRisk` chi cham cac ban ghi `status != 'EXPIRED'`.
   - **Ngoai pham vi theo v1.4 gating (chua mo)**:
     - **OCR trich SDT/STK tu hinh anh san pham** (duoc loai tru co chu dich trong ke hoach da duyet).
     - **Ket noi feed chinh thuc tu dong NCSC / VNeID** (van cho xac thuc/cau hinh nguon doi tac; hien chi nhan qua Import CSV Admin allowlist `NCSC`/`VNEID`).

7. **`§7` Don Sach Du Lieu Thu Theo Rule 7**:
   - Da xoa sach toan bo du lieu thu tam `__TEST_VERIFY__` / `test_verify_*` cung toan bo `10` ban ghi `sir_*` TEST cu, gian hang thu `sel_1796307373554_hvhe9` (`dot2-test-9917`), va 3 tai khoan test `dot2check9917` (`usr_1796307345440_eb34`), `dot2buyer9917` (`usr_1796307571035_z0ku`), `dot1fix4240b` (`usr_1796291171548_0rn8`) ma **khong xoa `risk_decision_logs` theo `event_type`**.
   - Backfill lai 14 gian hang that (`processed: 14`): **`14/14 SAFE 0/99`**, `unassessed_shops = 0`, `open_queue_count = 0`, `reports_count = 0`, `appeals = 0`, `order_risk_acknowledgements = 0`, `orphan_sra = 0`, `orphan_sil = 0`, `test_keys = 0`.

8. **`§8` Kiem Tra Dong Bo `PASSWORD_PEPPER` & Dang Nhap `buyer02`**:
   - Xac nhan ca `universal-mall-shop.pages.dev` va `admin-universal-mall.pages.dev` dung chung `auth_pepper_fingerprint: 2d1de0d4`.
   - Da reset mat khau `usr_1796196809255_qoh2` (`buyer02` / `momo-test-1202-b02`) 1 lan qua `POST /api/admin/members/usr_1796196809255_qoh2/reset-password` (`200 OK`, `auth_pepper_fingerprint: "2d1de0d4"`), sau do kiem chung `POST /api/auth/login` thanh cong `200 OK` cho ca `momo-test-1202-b02` lan `momo-test-20261202-buyer02@example.com` (khong ghi mat khau vao tai lieu/git).

---

## 3. Bang Chung Log & Anh Chup Thuc Te (`1366x768`)

| Hang muc kiem chung | Ket qua thuc te | Tep bang chung |
|---|---|---|
| Full Regression Test (`npm test`) | **Exit 0 — 20/20 suites PASS** | [`docs/test_all_scam_risk_fixes_03_12.log`](docs/test_all_scam_risk_fixes_03_12.log) |
| Scam Risk Dot 1 (`test:scam-risk`) | **Exit 0 — 7/7 checks PASS** | [`docs/test_scam_risk_dot1_fixes.log`](docs/test_scam_risk_dot1_fixes.log) |
| Scam Risk Dot 2–3 & Queues | **Exit 0 — PASS** | [`docs/test_scam_risk_dot2_3_fixes.log`](docs/test_scam_risk_dot2_3_fixes.log) |
| i18n Hardcode Guard (`npm run check:i18n`) | **Exit 0 — 50/50 files PASS (0 vi pham)** | [`docs/check_i18n_fixes.log`](docs/check_i18n_fixes.log) |
| Rule 10 Secrets Scan (`npm run check:rule10`) | **Exit 0 — `TOTAL_VIOLATIONS=0`** | [`docs/check_rule10_fixes.log`](docs/check_rule10_fixes.log) |
| Lean Budget Guard (`npm run check:lean`) | **Exit 0 — 9/9 PASS (`0` canh bao)** | [`docs/check_lean_fixes.log`](docs/check_lean_fixes.log) |
| Homepage TypeScript (`tsc -p tsconfig.homepage.json`) | **Exit 0 (`0` loi)** | [`docs/tsc_homepage_fixes.log`](docs/tsc_homepage_fixes.log) |
| Full TypeScript Scan (`tsc --noEmit`) | **0 loi** trong cac file scam-risk moi/sua (`findstr` = 0 hit) | [`docs/tsc_check_fixes.log`](docs/tsc_check_fixes.log) |
| Clean Build (`--require-clean`) | **Exit 0** (`AdminApp 571.41 KB`, `_worker.js 7.88 MB`) | [`docs/build_scam_risk_fixes_03_12.log`](docs/build_scam_risk_fixes_03_12.log) |
| Deploy Worker + Pages | **Exit 0** (`scam-risk-queue-consumer` + 2 Pages) | [`docs/deploy_all_scam_risk_fixes_03_12.log`](docs/deploy_all_scam_risk_fixes_03_12.log) |
| Visual Check Log (`1366x768`, 8 WebP) | **5/5 UI checks PASS (`27.14–53.69 KB`/anh)** | [`docs/antigravity_visual_check.log`](docs/antigravity_visual_check.log) |

**Thu muc anh bang chung Rule 17 (`.webp <= 350 KB`)**:
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/01_safe_product_modal_zero_banner.webp` (`27.14 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/02_high_product_modal_warning.webp` (`30.48 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/03_cart_drawer_blocked_plus_safe.webp` (`45.49 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/04_seller_center_refresh_appeal_sla.webp` (`41.78 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/05_admin_queue_appealed_sla_actions.webp` (`48.47 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/06_admin_kpi_breakdown.webp` (`49.68 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/07_admin_assessments_blocked_100.webp` (`53.69 KB`)
- `docs/visual_evidence/scam_risk_dot2_3_fixes_03_12/08_admin_config_formula_20_40_20.webp` (`49.68 KB`)
