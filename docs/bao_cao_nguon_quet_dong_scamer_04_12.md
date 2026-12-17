# Bao Cao Phat Hanh: Dong Co Quet Da Nguon Thuc Te & He Thong Tao Nguon Quet Dong Cho **Scamer** (`04/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tom Tat Nhiem Vu & Ket Qua Thuc Te Tren Production

Trien khai hoan chinh ban nang cap **Scamer Crawler v2** ([`apps/scamer/`](../apps/scamer/)) theo dung 6 quyet dinh thiet ke da chot:

| Nguon / Tinh Nang | Co Che Thuc Thi | Ket Qua Dong Bo Live Thuc Te (`scamer-db`) |
| :--- | :--- | :--- |
| **`admin.vn` (`BUILTIN_ADMIN_VN`)** | Dual-Track HTML Crawler (quet Trang 1 + lui dan 97 trang lich su qua `last_cursor`, kem nut `Lo cu` Backfill, doc `.button-copy[data-value]`) | **`20` ho so cong khai da duyet** (`28` luot nap luy ke), con tro dang o **`Trang 4/97`** |
| **`adminvietnam.vn` (`BUILTIN_ADMINVIETNAM`)** | JSON API `/api/content.php?action=bootstrap` + dong bo GDV `/api/gdv.php?action=list` gan `origin_type = 'EXTERNAL_SOURCE'` | Ket noi `OK` (`0` don to cao tren nguon goc), dong bo **`1` GDV nguon ngoai (`AVN-1000` — To La Panda)** tach tab rieng tren `/quy-bao-hiem` |
| **`checkscam.com.vn` (`BUILTIN_CHECKSCAM_COM_VN`)** | Quet `/canh-bao` & `/ho-so/SC-*`, phan tach rach roi **`SOURCE_VERIFIED` (`Da kiem duyet`)** voi **`SOURCE_UNVERIFIED` (`Cho duyet`)**, luu so che sao vao `scamer_masked_hints` + dong bo `/cam-nang/*` sang `DRAFT` | **`6` ho so `Da kiem duyet`** len cong khai + goi y trung dau–cuoi (`VPBank 901*****868`, `MSB 800*****255`...), **`1` ho so `Cho duyet` (`SC-2026-000058`)** nam rieng o Hang doi duyet Admin, **`6` bai cam nang `DRAFT`** trong CMS |
| **`checkscam.vn` (`IMPORT_ONLY`)** | Khong vuot Cloudflare WAF `HTTP 403`; bo sung **O Dan Nhanh Thong Minh (`Smart Paste`)** + CSV/TSV Excel/JSON + nut **`Do mo` (`Probe`)** | Nut `Do mo` ghi nhan ro `WAF_BLOCKED (HTTP 403)`; `Smart Paste` boc tach xem truoc chinh xac da bai phot |
| **Tao Nguon Quet Moi Dong (`+ Tao nguon quet moi`)** | Modal `<dialog>` 2 tang (Co ban + Nang cao), 6 adapter (`WP_REST_API`, `RSS_ATOM`, `SITEMAP_HTML`, `HTML_LIST_DETAIL`, `JSON_API`, `IMPORT_ONLY`), **Tu nhan dien cau truc**, **Quet thu 3 bai (0 ghi DB)** va **Xoa 2 che do** | Da kiem chung truc tiep tao + tu nhan dien + xoa nguon thu nghiem tren trinh duyet live |

---

## 2. Loi Phat Hien Qua Kiem Thu & Cach Khac Phuc
1. **Bien tu Unicode `\b` trong `parseVietnameseAmountVnd`**: Ky tu `y` (`1,5 ty`) va `d` (`11.161.000d`) khong thuoc tap ASCII `\w` cua JS Regex khien `\b` cuoi chuoi khong khop → thay bang `(?![a-zA-ZA-y0-9])`.
2. **Tach STK 10 so dau `09` khoi SDT trong `Smart Paste`**: Phat hien truc tiep khi kiem tra trinh duyet (`STK MBBank: 0999888777` di cung `SDT: 0900111222`) → bo sung `capturedBankNumbers` khong cho nhanh SDT tu do bat trung STK da nhan dien, kem ca test hoi quy trong Suite 4 (`25/25 PASS`).

---

## 3. Bang Chung Kiem Thu & Do Luong Thuc Te

| Hang Muc Kiem Chung | Tep Log / Bang Chung Trong Repo | Ket Qua Thuc Te |
| :--- | :--- | :--- |
| **Migration `0003` (`scamer-db`)** | [`docs/scamer_d1_migration_0003_verify.log`](scamer_d1_migration_0003_verify.log) | `migrations=3/3`, `tables=19`, `bank_aliases=329` |
| **Rule 10 Security Scan** | [`docs/scamer_check_rule10.log`](scamer_check_rule10.log) | `TOTAL_VIOLATIONS=0` (`80` files Scamer + toan bo root repo) |
| **Rule 12 Song Ngu VI/EN** | [`docs/scamer_check_i18n.log`](scamer_check_i18n.log) | `PASSED (28/28 files clean, 0 hardcoded Vietnamese strings)` + doi xung `vi.json`/`en.json` |
| **TypeScript Strict (`tsc --noEmit`)** | [`docs/scamer_tsc_check.log`](scamer_tsc_check.log) | `exit 0` (`0` loi) |
| **5 Bo Kiem Thu SQLite (`node:sqlite`)** | [`docs/scamer_tests.log`](scamer_tests.log) | **5/5 suite PASS — 86/86 kiem chung** (`17 + 15 + 21 + 25 + 8`) |
| **Build & Lean Guard (`apps/scamer`)** | [`docs/scamer_build.log`](scamer_build.log) | `ScamerAdminApp 14.96 kB`, `SourceSyncImportModule 32.85 kB`, `dist/_worker.js 0.25 MB`, `dist/ 0.83 MB` (`PASSED`) |
| **Kiem Chung Trinh Duyet (`1366×768` VI & EN)** | [`docs/visual_evidence/scamer_crawler_v2_04_12/visual_check_summary.log`](visual_evidence/scamer_crawler_v2_04_12/visual_check_summary.log) + 11 anh WebP (`15.76–50.03 KB`) | Public (4 muc VI/EN) & Admin (6 muc tuong tac VI/EN): `overflowPx=0`, `tableOverflowCount=0`, `brokenImages=0`, `consoleErrors=0` |
| **Doi Soat Live & Don Sach Rule 7** | [`docs/scamer_live_verify.log`](scamer_live_verify.log) | `test_admins=0`, `test_sources=0`, `test_reports=0`; giu nguyen `26` ho so that da duyet, `1` don nguon ngoai cho xac minh, `1` GDV nguon ngoai, `6` bai nhap CMS |

---

## 4. Commit Phat Hanh & Khoi Phuc
- **Commit phat hanh ma nguon**: `b1618d1`
- **Live `X-Build-Id` doi soat**: `b1618d1` (khop 100% tren ca `scamer.pages.dev/api/health` va `admin-scamer.pages.dev/api/health`, `pepper_fingerprint: e2558c30` khop `scamer-sync-worker`)
- **Cach khoi phuc (Rollback)**: `git revert b1618d1` va chay lai deploy cho `apps/scamer/`.
