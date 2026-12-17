# Bao Cao Dot Phat Hanh #547: Tai Cau Truc Chan Trang 4 Cot, Dai 3 Buoc An Toan & 4 Trang Chinh Sach / Ho Tro Song Ngu VI/EN

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay phat hanh:** 05/12/2026
- **Commit ma nguon trien khai:** `74df820` (`25 files changed`)
- **Moi truong Production da xac minh (`X-Build-Id: 74df820`):**
  - Web Khach: `https://universal-mall-shop.pages.dev/` (ban trien khai `https://b5f0ac27.universal-mall-shop.pages.dev`)
  - Web Quan tri: `https://admin-universal-mall.pages.dev/` (ban trien khai `https://e3b1ca19.admin-universal-mall.pages.dev`)
- **Pham vi bao toan:** `0` chinh sua `apps/scamer/**`, `0` migration D1 moi, giu nguyen khoa `key_system_master`, co Peer Market Pilot giu **TAT** (`enabled: false`, `allow_create: false`).

---

## 1. Tom Tat Trien Khai

1. **Dai "Mua sam an toan trong 3 buoc" (`src/components/mall/SafeShoppingStepsStrip.tsx`)**:
   - Hien thi tren Trang chu ngay phia tren chan trang, tuong thich giao dien Sang & Toi, noi dung chuan Universal Mall (Trust Score/Scam Risk → Vi Core 48h/168h & Direct SePay/MoMo/COD → Giao ma 0s / GHTK-GHN-Viettel Post & Khieu nai).
2. **Chan trang 2 tang chuan hoa (`src/components/mall/MallFooter.tsx`)**:
   - **Tang 1 (4 cot vai tro dung `<a href>` chuan SEO/SPA + `<nav aria-label>`)**: Thuong hieu `BrandContext` dong + `Mua sam` (`San pham`, `Nap vi Core`, `Nhiem vu & Qua tang`, `Tien ich & Ma giam gia`; chi hien `Mua ban truc tiep 0 ₫` khi Pilot bat) + `Nguoi ban` (`Mo gian hang`, `Quy dinh nguoi ban`, `San pham cam ban`, `Giai phap mo san`) + `Ho tro` (`Trung tam ho tro`, `Dieu khoan su dung`, `Chinh sach bao mat`, `Bao chung 48h/168h`, `Hotline`).
   - **Tang 2 (Dai gon ngang)**: Badge Thanh toan (`VietQR`, `SePay`, `MoMo`, `Vi Core`, `COD`), Van chuyen (`GHTK`, `GHN`, `Viettel Post`, `Giao ma 0s`) va Ket noi (`Telegram`, `Tai App APK`).
   - **Tang 3 (Day phap ly)**: Tuyen bo trach nhiem phap ly Nguoi ban & Nguoi mua song ngu VI/EN + Ban quyen + Nut Ve dau trang.
3. **4 Trang Dich Nap Luoi (Lazy-Loaded `lazyWithRetry`) & Loi `LegalDocumentShell.tsx`**:
   - **Quy Dinh Nguoi Ban** (`/quy-dinh-nguoi-ban`, `/rules`, `/en/quy-dinh-nguoi-ban`, `/en/rules`): 8 muc chuyen sau chuan Universal Mall + Muc luc Scrollspy + In/PDF + Tai HTML + Xac nhan ghi `SELLER_RULES_ACCEPTED` vao `security_logs`.
   - **San Pham Cam Ban** (`/dieu-khoan#san-pham-cam-ban` + alias `/san-pham-cam-ban`, `/prohibited-items`, `/en/...`): Nguon phap ly duy nhat (SSOT) tu dong bung & cuon toi Dieu 09.
   - **Chinh Sach Bao Mat** (`/bao-mat`, `/privacy`, `/en/bao-mat`, `/en/privacy`): Nang cap tu ban 3 doan cu len 9 muc chuan ND 13/2023/ND-CP & Luat BVDLCN 2025 + tieu chuan ma hoa Cloudflare Edge (Pepper may chu, AES-256-GCM, Scam Risk SHA-256+Pepper, Zero Raw API Key) + Xac nhan ghi `PRIVACY_POLICY_ACCEPTED`.
   - **Trung Tam Ho Tro** (`/ho-tro`, `/support`, `/trung-tam-ho-tro`, `/en/ho-tro`, `/en/support`): Hero 2 cot, tim kiem FAQ bo dau tuc thi (`aria-live="polite"`), video huong dan YouTube `youtube-nocookie.com` (CMS) hoac the quy trinh 3 buoc, 5 nhom / 18 `<details>` FAQ, 4 the lien ket phap ly va Chat CSKH truc tiep.
4. **Backend Edge, SSR SEO, Sitemap & Admin CMS Tab 7**:
   - Mo rong `GET /api/legal/terms-config?doc=terms|privacy|seller_rules|support` (`Cache-Control: s-maxage=300`) va `POST /api/legal/terms-acceptance` (`doc_type`), `0` migration D1 moi.
   - Mo rong `ContentCMSModule.tsx` Tab 7 (trong chunk lazy rieng, **`+0 KB` vao `AdminApp`**).
   - Bo sung SSR `<title>`, `<meta description>`, `canonical`, `hreflang`, JSON-LD (`WebPage` + `BreadcrumbList` + `FAQPage`) va `sitemap.xml` trong `functions/_worker.ts`.

---

## 2. Bang Chung Kiem Chung Thuc Te (Trich Tu Log Tho)

| Cong kiem chung | Bang chung tep log | Ket qua do thuc te |
| :--- | :--- | :--- |
| **Clean-Worktree 7-Gate** | `docs/release_verification_summary.json` | `sha=74df820`, `dirtyFiles=0`, `cleanWorktree=true`, `PASS1_EXIT=0`, `tscPass2=1607` (`delta=-5` vs `1612`), `RULE10_EXIT=0`, `I18N_EXIT=0` (`60/60`), `LEAN_EXIT=0`, `FULL_SUITE_EXIT=0` (**`38/38` suites**, `129/129` checkmarks), `CART_BROWSER_EXIT=0` |
| **Lean Budgets** | `docs/lean_check.log` | `AdminApp 589.05 KB` (`+0 KB`, `< 600 KB`), `TermsOfServiceView 75.68 KB`, `dist/_worker.js 6.57 MB` (`<= 10 MB`), `dist/ 69.86 MB` (`<= 85 MB`), `9/9 PASS`, `0` warnings |
| **Dual Cloudflare Deploy** | `docs/deploy_all_74df820.log` | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DEPLOY_SHOP_UPLOADED=102`, `DEPLOY_ADMIN_UPLOADED=102`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0` |
| **Release Parity & D1 Health** | `docs/verify_pages_release_74df820.log` | `EXPECTED_BUILD_ID=74df820`, `PRODUCTION_VERIFY_EXIT=0`, Shop D1 `7–9 ms`, Admin D1 `8–10 ms`, Queue Worker `200 OK` |
| **Live SSR, Sitemap & Legal APIs** | `docs/live_verify_74df820.log` | `LIVE_CHECKS=21/21 ALL_PASSED=true` (14 route SSR VI/EN, `sitemap.xml`, 4 endpoint `terms-config?doc=...`, `terms-acceptance` unauth `401`, Peer Market Pilot `enabled=false, allow_create=false`) |
| **Real Browser VI (`1366×768`) & EN (`1280×720`)** | Trinh duyet thuc tren `universal-mall-shop.pages.dev` | `0px` tran ngang tren toan bo 5 trang, `0` loi console, `0` chuoi tieng Viet sot o ban EN, `0` chuoi `GC MMO`/`Vi GC`, `/quy-dinh-nguoi-ban` (`8` muc), `/dieu-khoan#san-pham-cam-ban` (tu bung Dieu 09), `/ho-tro` (`5` nhom / `18` FAQ, loc `"SePay"` → `3/18` tu mo), `/bao-mat` (`9` muc) |

---

## 3. Khoi Phuc An Toan (Neu Can)

```bash
git revert 74df820
npm run deploy:all
```
