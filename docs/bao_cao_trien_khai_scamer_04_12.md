# Bao Cao Trien Khai He Thong Tong Hop & Tra Cuu Lua Dao **Scamer** (`04/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Tom Tat Nhiem Vu & Kien Truc Da Trien Khai

Trien khai moi hoan toan he thong doc lap **Scamer** dat trong [`apps/scamer/`](../apps/scamer/) (0 byte anh huong toi bundle va CSDL cua San `universal-mall-shop`), gom:

| Thanh Phan | Dia Chi Live / Dinh Danh | Trang Thai |
| :--- | :--- | :--- |
| **Trang Cong Khai (mau `checkscam.vn`)** | https://scamer.pages.dev/ (VI) & https://scamer.pages.dev/en/ (EN) | `200 OK` |
| **Cong Quan Tri Doc Lap (10 Module)** | https://admin-scamer.pages.dev/ | `200 OK` |
| **Cron Sync Worker (4 gio/lan)** | https://scamer-sync-worker.synqpe.workers.dev/health | `200 OK` |
| **CSDL Cloudflare D1 Doc Lap** | `scamer-db` (`2342ca5b-80ba-4135-aa8e-7381def909fa`, APAC, 18 bang, 329 alias NAPAS/VietQR) | `2/2` Migrations Verified |
| **Dong Bo `PEPPER_SALT` Fingerprint** | `e2558c30` (khop 100% tren ca `scamer`, `admin-scamer` va `scamer-sync-worker`) | Verified |

### Tinh Nang Cot Loi Da Hoan Thanh
- **Trang Cong Khai (`scamer.pages.dev`)**:
  - Tra cuu da dinh danh 10 loai: `BANK_ACCOUNT` (76 ngan hang/329 alias NAPAS VietQR, ho tro tra cuu khong can chon ngan hang qua `account_number_hash`), `PHONE`, `WEBSITE`, `FACEBOOK`, `ZALO`, `TELEGRAM`, `TIKTOK`, `CRYPTO`, `EMAIL`, `NAME_ALIAS`.
  - Quet / tai anh ma **VietQR** (`/tra-cuu/qr`): giai ma chuan EMVCo/NAPAS cuc bo ngay trong trinh duyet (`BarcodeDetector` + `jsqr` lazy-loaded), khong tai anh QR rieng tu len may chu.
  - Danh sach to cao tong hop da nguon (`admin.vn`, `adminvietnam.vn`, `checkscam.com.vn`, `checkscam.vn`, Cong dong, Chinh thuc), trang chi tiet kem Lightbox anh WebP & nut **Khieu nai / Yeu cau go bai** (SLA 3 ngay lam viec).
  - Bieu mau gui to cao 3 phan loai (`/gui-to-cao`) tu dong nen anh bang chung WebP `<= 350 KB` tai trinh duyet + ma theo doi tien do `RPT-XXXXXX` (`/theo-doi-don`).
  - Danh sach **Quy Bao Hiem / Giao Dich Vien Uy Tin — Admin CS** (`/quy-bao-hiem`, `/gdv/:slug`) ho tro doi chieu chong Fake Admin (Real vs Fake).
  - Ban tin canh bao thu doan moi (`/canh-bao`), huong dan **Bot Check Telegram** (`/bot-check`, lenh `/check`, `/gdv`) va Chinh sach / Mien tru trach nhiem (`/chinh-sach`).
  - Che do PII mac dinh `MASKED_LIST_EXACT_MATCH` (che mot phan ngoai danh sach, tra cuu khop chinh xac qua `id_hash`, `reporter_contact` luon bi mat tuyet doi) kem cong tac `FULL_PUBLIC` trong Admin.
  - Song ngu **100% Tieng Viet (`/`) va Tieng Anh (`/en/`)** (Rule 12).
- **Cong Quan Tri (`admin-scamer.pages.dev`)**:
  - Xac thuc may chu PBKDF2 100.000 vong + `PASSWORD_PEPPER` + JWT HMAC-SHA256 doi soat `session_version` trong D1 (tu thu hoi phien cu khi doi mat khau).
  - 10 module tai luoi (`React.lazy()`): Tong quan, Duyet to cao, Ho so to cao, Kho dinh danh hop nhat, Quy bao hiem GDV, Khieu nai & Go bai, Dong bo 4 nguon & Batch Import (CSV/JSON toi da 5.000 dong, co Dry Run), Ban tin CMS, Bot Telegram & Khoa API phan quyen Scope SHA-256 (Rule 8 & 10), va Cai dat he thong (Cong tac PII, Doi ten thuong hieu/thong bao ghim dong, Audit Logs).
  - 100% bang quan tri ap dung `table-fixed w-full` chuan Rule 9 (`0px` tran ngang tai `1366×768` voi sidebar mo rong).

---

## 2. Loi Phat Hien Trong Kiem Chung Live & Khac Phuc (Root Cause)
1. **Chuyen trang thai `PENDING -> APPROVED` bi giu `CLEARED`**: Khi cong dong gui don `PENDING` (`0` don duyet), `recomputeIdentifierMetrics` ban dau gan `risk_status = 'CLEARED'` va chan ghi de sau khi duyet. Da sua tach biet trang thai `PENDING` (`risk_score = 0`) khoi co giai oan thu cong `CLEARED` kem `cleared_note` (`apps/scamer/functions/services/report_service.ts`, `_worker.ts`), bo sung 2 ca test hoi quy (`Suite 2: 15/15 PASS`).
2. **Phan tich so tien viet tat tieng Viet & SDT che sao tren `admin.vn`**: Nang cap `parseVietnameseAmountVnd` (`"2,5 trieu" -> 2.500.000`, `"300k" -> 300.000`) va bo qua SDT che `*` (`090500****`) hoac truong `"Nguoi to cao"` trong `apps/scamer/functions/services/connectors/registry.ts`.
3. **Tinh chinh giao dien sau kiem chung anh chup**: Noi rong chon ngan hang tren Hero Search (`sm:w-52`) de khong xuong dong va dong bo nhan nguon qua `t('sources.<key>')` trong ca Public va Admin de 100% song ngu o che do EN.

---

## 3. Bang Chung Kiem Thu & Do Luong Thuc Te (Trich Truc Tiep Tu Log Trong Repo)

| Hang Muc Kiem Chung | Tep Bang Chung Trong Repo | Ket Qua Thuc Te |
| :--- | :--- | :--- |
| **D1 Migrations (`scamer-db`)** | [`docs/scamer_d1_migration_verify.log`](scamer_d1_migration_verify.log) | `migrations=2/2`, `tables=18`, `bank_aliases=329` |
| **Rule 10 Security Scan** | [`docs/scamer_check_rule10.log`](scamer_check_rule10.log) & [`docs/root_rule10_after_scamer.log`](root_rule10_after_scamer.log) | `TOTAL_VIOLATIONS=0` (`77` files Scamer + toan bo root repo `exit 0`) |
| **Rule 12 Bilingual i18n Guard** | [`docs/scamer_check_i18n.log`](scamer_check_i18n.log) | `PASSED (28/28 files clean, 0 hardcoded Vietnamese strings)` + doi xung 100% `vi.json`/`en.json` |
| **TypeScript Strict Check** | [`docs/scamer_tsc_check.log`](scamer_tsc_check.log) | `exit 0` (`0` loi tren toan bo `src/`, `functions/`, `workers/`) |
| **5 Test Suites SQLite That (`node:sqlite`)** | [`docs/scamer_tests.log`](scamer_tests.log) | **5/5 suite PASS — 72/72 kiem chung** (`17 + 15 + 21 + 11 + 8`) |
| **Build & Lean Guard (`apps/scamer`)** | [`docs/scamer_build.log`](scamer_build.log) | `ScamerAdminApp 14.96 kB`, `dist/_worker.js 0.17 MB (176.6 kb)`, `dist/ 0.71 MB` (`PASSED`) |
| **Hoi Quy Lean Guard San Chinh** | [`docs/root_lean_regression_after_scamer.log`](root_lean_regression_after_scamer.log) | `9/9 PASS`, `0` warnings, `0` bytes them vao `universal-mall-shop` |
| **Kiem Chung Truc Quan Trinh Duyet (`1366×768`)** | [`docs/visual_evidence/scamer_launch_04_12/visual_check_summary.log`](visual_evidence/scamer_launch_04_12/visual_check_summary.log) + 11 anh WebP (`28.73–46.37 KB`) | Public (7 tuyen VI/EN) & Admin (10/10 module sidebar mo rong VI + EN): `overflowPx=0`, `tableOverflowCount=0`, `brokenImages=0`, `consoleErrors=0` |
| **Doi Soat Live Production & Don Sach Rule 7** | [`docs/scamer_live_verify.log`](scamer_live_verify.log) | `scamer.pages.dev` & `admin-scamer.pages.dev` deu tra `HTTP 200`, `X-Build-Id: 887960e`, `pepper_fingerprint: e2558c30` (khop `scamer-sync-worker`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `has_test_verify_reports: false`, `has_test_verify_gdv: false`, `has_reporter_contact_leak: false` (`8` ho so that / `16` dinh danh sach tu `admin.vn`) |

### Pham Vi Chua Kiem Chung Moi Truong Ben Thu Ba (Minh Bach Theo Quy Tac)
- **Bot Telegram live & Turnstile live**: Da kiem chung toan bo logic Webhook secret, `/check`, `/gdv` qua unit test (`Suite 5: 8/8 PASS`) va cau truc Fail-Closed; chua ket noi token Bot Telegram that (`telegram_configured: false`) do chua co `TELEGRAM_BOT_TOKEN` va `TURNSTILE_SECRET_KEY` rieng cho `scamer` (chu so huu chi can gan secret qua Cloudflare Dashboard la hoat dong ngay).
- **`checkscam.vn` automated fetch**: Bi Cloudflare WAF `HTTP 403` tu phia nguon nen giu co dinh o che do `IMPORT_ONLY` (nap qua Admin CSV/JSON Import hoac API `/api/v1/ingest`), khong vuot chong bot.

---

## 4. Thong Tin Phat Hanh, Commit & Cach Khoi Phuc

- **Commit phat hanh ma nguon**: `887960e` (`887960ee261341300d2e378ad1c12fe9659eea1a`)
- **Live `X-Build-Id` doi soat**: `887960e` (`build_time: 2026-12-04T06:14:20.421Z`, khop 100% tren ca `scamer.pages.dev/api/health` va `admin-scamer.pages.dev/api/health`; ban deploy preview: `https://7206ca01.scamer.pages.dev`, `https://57388c94.admin-scamer.pages.dev`; `scamer-sync-worker` Version ID: `bbf6838e-79be-4e8e-8d6f-586eba70c826`)
- **Tep thong tin dang nhap quan tri cuc bo (gitignored)**: `.scamer_admin_credentials.secret` tren may chu phat trien (khong luu trong Git theo Rule 10).
- **Cach khoi phuc (Rollback)**:
  - Hoan tac ma nguon an toan: `git revert 887960e` va trien khai lai.
  - He thong `scamer` nam tach biet hoan toan trong `apps/scamer/` va D1 `scamer-db`, khong anh huong toi `universal-mall-shop` hay `47webdanganh`.
