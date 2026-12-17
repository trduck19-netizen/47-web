# Bao Cao Dot Phat Hanh #550 — Hau Kiem Hop Nhat `3aa639a` (Koda `§1–§5` + Anti `P0/P1/P2`) (05/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay phat hanh**: `05/12/2026`
- **Chuoi commit ma nguon da trien khai live**: `d2a027b` (trien khai Migration `0078` + `95` tep frontend) → **`fb59add`** (dong nhat 3 tang SSOT `/api/stats` ↔ `/api/admin/dashboard/stats`)
- **Moi truong live da xac minh (`X-Build-Id: fb59add`)**:
  - **Web Khach (Storefront + Cong Doi Tac Ngoai + Cong Nguoi Ban)**: https://universal-mall-shop.pages.dev (frontend `95` tep o `https://146b7c8d.universal-mall-shop.pages.dev` → Worker `fb59add` tai `https://fe2eb545.universal-mall-shop.pages.dev`)
  - **Web Quan Tri (Admin Console)**: https://admin-universal-mall.pages.dev (frontend `95` tep o `https://670237a1.admin-universal-mall.pages.dev` → Worker `fb59add` tai `https://58c76742.admin-universal-mall.pages.dev`)
- **Ranh gioi an toan bao toan 100%**:
  - `0` thay doi trong `apps/scamer/**`.
  - Co Peer Market Pilot giu nguyen **TAT** (`enabled: false, allow_create: false`).
  - **KHONG** xoay, thu hoi hay sua khoa D1 `key_system_master`.
  - **KHONG** tu thay doi cac hang muc thuoc quyet dinh chu so huu (Wilson §6 / Group B: `GEMINI_API_KEY`, `CRON_SECRET` trong GitHub Secrets, quyen token D1 `7403`, phap nhan MOIT `moitStatus="NONE"`).

---

## 1. Bang Doi Chieu Toan Bo Hang Muc Da Xu Ly (`Koda §1–§5` + `Anti P0/P1/P2`)

| Nhom | Hang Muc Hau Kiem | Giai Phap Ky Thuat Da Trien Khai | Bang Chung Kiem Chung |
| --- | --- | --- | --- |
| **Koda §1** | Phim `Escape` dong modal/dropdown Admin | Noi `useModalEscape` vao **100% (30/30)** tep `src/admin/**/*.tsx` co overlay `fixed inset-0` + 3 dropdown `AdminTopbar.tsx` (gom `"Tao Nhanh"`) + 5 modal `ApiKeysModule.tsx` (gom `"Cai Dat Phan Quyen Cho Khoa API"`). | `test:post-audit-3aa639a` (T1) + Chromium that tren `dist/` `fb59add` (`docs/admin_escape_browser_fb59add.log`, `ADMIN_ESCAPE_BROWSER_EXIT=0`). |
| **Koda §2 + Anti P1 #1** | Pay-Core Orphan `SOLD` Code & Stale Attempt Reaper | Tao `functions/services/pay_core_reaper_service.ts` (`reapOrphanPayCoreAndSoldCodes`) noi vao `POST /api/cron/billing-sweep`: thu hoi `SOLD → IN_STOCK` (`CANCELLED/EXPIRED/FAILED`), `SOLD → RESERVED` (`PENDING_PAYMENT`), khong cham don `PAID`, bu Core dung 1 lan idempotent (`idempotencyId`) cho attempt qua lease, ghi `admin_audit_logs` (`PAY_CORE_ORPHAN_REAPER`). | `test:post-audit-3aa639a` (T2) + `test:post-audit-2981b5b` (`16/16 PASS`). |
| **Anti P0 #1–#3 + Koda §5.4** | Tai chinh Tai tro nguyen tu + Chong Overbooking + Bid qua ngay | Migration `0078` (`sponsored_financial_ops`, `sponsored_auction_settlements`, `sponsored_order_attributions`, `needs_manual_forfeit`); gom tru/hoan tien + so cai + tao/doi trang thai vao **1 `db.batch()`** co rao `NOT NULL` (0 lech so du o ca `MEMBER_CORE` & `SELLER_REVENUE`, 0 `.catch(()=>{})` nuot loi so cai); hop nhat kiem tra suc chua slot Fixed + Auction + Admin Grant; them lease doc quyen + `PARTIAL_RETRY` + hoan tien truoc doi trang thai + quet hoan-chi-hoan (`REFUNDED_EXPIRED_UNSETTLED`) cho bid qua ngay. | `test:post-audit-3aa639a` (T6, T7) + `test:sponsored-slots` (`10/10 PASS`) + remote D1 `78/78` (`has_0078=true`). |
| **Koda §5.1, §5.2, §5.3, §5.5** | Rate Limit `429`, Scam-Shield Fail-Closed, Forfeit Retry, CORS chat | Them `checkSponsoredRateLimit` (`429 RATE_LIMITED` + `Retry-After`) tren `/purchase`, `/bids`, `/track`, `/vouchers/preview`, `/toggle-renew`, `/cancel`; Scam-Shield tra `PENDING_REVIEW` (`safetyScore=0`) + audit log khi thieu `PEPPER_SALT` hoac loi D1; `forfeitSellerSponsoredCampaigns` thu 2 lan + gan `needs_manual_forfeit=1` + `getActiveSponsoredSlots` loc song `shop_risk_assessments.risk_tier IN ('HIGH','BLOCKED')` & `needs_manual_forfeit=0` (an tuc thi `0s`); thu hep CORS chi mirror origin trong allowlist (+ `Vary: Origin`) tren moi route auth/ghi (giu `*` chi cho `GET /active` & `GET /zones`). | `test:post-audit-3aa639a` (T4, T5) + live audit `docs/live_api_audit_fb59add.log` (`Origin: https://evil.example` → `acao=null`). |
| **Anti P1 #2–#3** | Cron da pha tra `500` & Workflow kiem JSON | `functions/api/cron/billing-sweep.ts` theo doi 4 pha doc lap (`billing_sweep`, `pay_core_reaper`, `peer_market_sweep`, `sponsored_sweep`), tra **HTTP `500` + `success: false, failed_phases`** neu bat ky pha nao that bai; `.github/workflows/billing-sweep-cron.yml` parse JSON, che bi mat va fail job khi HTTP != `200` hoac `failed_phases` khong rong. | `test:post-audit-3aa639a` (T3) + live unauth check (`401`). |
| **Anti P2 #4 + EN URL** | ROAS 3 pha dau-cuoi & sua placeholder URL EN `/en/ads` | Luu click noi bo 24h (`sessionStorage`) → ghi `PENDING_PAYMENT` tai `multi.ts` → cong ROAS dung 1 lan idempotent khi `PAID` (`pay-core.ts`, `seller_sepay_service.ts`, `seller_momo_service.ts`, `seller-orders/index.ts`) → dao nguoc khi `REFUNDED` (`resolve-report.ts` nhanh `REFUND_CORE`, `admin/seller-disputes/[id]/resolve.ts`); tuyet doi khong tinh `EXTERNAL_PARTNER`; sua placeholder o nhap URL dich tai `/en/ads` thanh `"https://your-domain.com/deals"` (dinh chinh pham vi Koda §2: dot `d2a027b` sua cu the placeholder URL dich; cac placeholder con lai tren `/en/ads` da thuoc tu dien `en.json` va duoc xac nhan day du tren trinh duyet live tai dot `84465ed`). | `test:post-audit-3aa639a` (T8) + Chromium live `/en/ads` (`1280×720`, `0` loi, `0px` overflow). |
| **Koda §4** | Dong nhat `/api/stats` ↔ `/api/admin/dashboard/stats` | Xoa hoan toan hang so ghi cung `total_games: 469, total_codes: 6111` trong `functions/api/stats.ts`; hop nhat 3 tang SSOT D1 cho ca `/api/stats` lan `/api/admin/dashboard/stats`: (1) `wcg_admin_free_codes_v5` → (2) SQL `codes` → (3) tong hop truc tiep tu `wcg_admin_games_v5` (`593` game, `14.370` tong giftcode / `12.026` dang hoat dong). | `test:post-audit-3aa639a` (T9) + live `GET /api/stats` (`docs/live_api_audit_fb59add.log`: `total_games=593, total_codes=14370, active_free_codes=12026`). |
| **Koda §3 + §5.6** | Va `DIRTY_FILES=1` & Dinh chinh 5 muc bao cao + Giai thich 0-file upload | `e2e_wrangler_trust_visual.mjs` nhan `TRUST_E2E_LOG_PATH` do `run-release-verification.mjs` truyen ve `OUT_DOCS_DIR`, giu `DIRTY_FILES=0` ca **7/7 cong**; dinh chinh du 5 diem Koda §3 trong `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_slot_tai_tro_dau_gia_05_12.md`; luu bo sung `docs/deploy_all_aa249b4.log` (`109` tep tai len 8 phut truoc `3aa639a`). | `docs/release_verification_summary.json` (`dirtyFiles=0` o ca 7/7 cong) + `docs/deploy_all_aa249b4.log` + `docs/deploy_all_d2a027b.log`. |

---

## 2. Bang Chung Kiem Chung Tu Dong (Trich Truc Tiep Tu Log Tho Tren Clean Worktree `fb59add`)

| Cong Kiem Chung | Ket Qua Thuc Te | `DIRTY_FILES` | Tep Log Tho Trong Repo |
| --- | --- | --- | --- |
| Clean Worktree & Summary | `sha=fb59add`, `cleanWorktree=true` | **`0`** | `docs/release_verification_summary.json` |
| TypeScript Pass 1 (`tsconfig.homepage.json`) | `PASS1_EXIT=0` (`0` loi) | **`0`** | `docs/tsc_check_success.log` |
| TypeScript Pass 2 (`tsconfig.json`) | `1,610` loi vs moc `1,612` (`delta=-2`, `0` loi moi o moi tep da sua/tao) | **`0`** | `docs/tsc_full_check.log` |
| Rule 10 Security Scan | `RULE10_EXIT=0`, `TOTAL_VIOLATIONS=0` | **`0`** | `docs/rule10_secrets_check.log` |
| i18n Hardcoded Guard (`check:i18n`) | `I18N_EXIT=0`, **`68/68` tep PASS** (`0` chuoi cung) | **`0`** | `docs/i18n_check.log` |
| Lean Architecture Guard (`check:lean`) | `LEAN_EXIT=0`, **`9/9 PASS`**, `0` canh bao (`AdminApp 589.11 KB < 600 KB`, `dist/_worker.js 6.77 MB <= 10 MB`, `dist/ 70.49 MB <= 85 MB`) | **`0`** | `docs/lean_check.log` |
| Full Regression Suite (`npm test`) | `FULL_SUITE_EXIT=0`, **`41/41` suite PASS (`155` checkmarks passed, `0` failed)** | **`0`** | `docs/test_suite_full.log` |
| Cart Risk Browser Smoke | `CART_BROWSER_EXIT=0` | **`0`** | `docs/cart_risk_browser.log` |

---

## 3. Bang Chung Trien Khai Live, Doi Soat API & Trinh Duyet Thuc

1. **Trien khai Cloudflare D1 `78/78` & Pages (`docs/deploy_all_d2a027b.log` + `docs/deploy_all_fb59add.log`)**:
   - **Migration D1 `0078`**: `schema_migrations total=78`, `has_0078=true`, `sponsored_hardening_tables=3/3`, `sp_forfeit_col=true`, `D1_MIGRATE_VERIFY_EXIT=0`.
   - **Dot `d2a027b`** (toan bo thay doi UI Admin Escape + ROAS + `/en/ads` + backend): tai len **`DEPLOY_SHOP_UPLOADED=95` / `DEPLOY_ADMIN_UPLOADED=95`** (`146b7c8d` / `670237a1`), `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
   - **Dot `fb59add`** (chi sua 2 tep backend Worker `stats.ts` + `admin/dashboard/stats.ts` & 1 tep test): tai len `0` tep tinh moi (2561 tep tinh da khop `d2a027b` 9 phut truoc) va bien dich/trien khai `_worker.js` moi (`fe2eb545` / `58c76742`, `X-Build-Id=fb59add`, `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`).
2. **Suc khoe Production & 36 Lien Ket Chinh Sach (`docs/prod_verify_fb59add.log`, `docs/policy_links_verify_fb59add.log`)**:
   - `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=fb59add` ca 2 mien, D1 Shop `6–9 ms`, D1 Admin `8–10 ms`, Queue Worker `/health` `200`).
   - `36/36` duong dan chinh sach HTTP `200 OK`, `/sitemap.xml` du `14/14` URL, `/api/brand` giu nguyen `moitStatus="NONE"`, `0` huy hieu BCT gia.
3. **Doi Soat Ground Truth API Live (`docs/live_api_audit_fb59add.log`)**:
   - `GET /api/stats`: `200 OK`, `X-Build-Id=fb59add`, `total_games=593`, `active_games=593`, `total_codes=14370`, `active_free_codes=12026`, `catalog_games_source="system_settings.wcg_admin_games_v5"`, `catalog_codes_source="system_settings.wcg_admin_games_v5.aggregated_counts"`, `has_client_ip=false`.
   - `GET /api/sponsored/my` & `GET /api/admin/sponsored/overview` voi `Origin: https://evil.example`: `401`, `Access-Control-Allow-Origin: null`, `Vary: Origin`.
   - `GET /api/sponsored/my` voi `Origin: https://universal-mall-shop.pages.dev`: `Access-Control-Allow-Origin: https://universal-mall-shop.pages.dev`, `Vary: Origin`.
   - `GET /api/sponsored/active`: `200`, `enabled=true`, `counts={flash:0,cat:0,strip:0}` (`0` du lieu thu ton du).
   - `GET /api/peer-market/config`: `enabled=false, allow_create=false` (Pilot giu nguyen TAT).
   - `POST /api/cron/billing-sweep` khong kem khoa: `401`.
4. **Kiem Chung Trinh Duyet Chromium Thuc (`docs/admin_escape_browser_fb59add.log`)**:
   - **Live Storefront & `/en/ads` (`universal-mall-shop.pages.dev`)**: `/` (`1366×768`) & `/en/ads` (`1280×720`) deu `200 OK`, `0px` tran ngang, `0` loi console/page; o nhap URL tren `/en/ads` hien thi dung placeholder tieng Anh `"https://your-domain.com/deals"`; `admin-universal-mall.pages.dev` (`1366×768`) `200 OK`, `0px` tran ngang, `0` loi console (tra cong dang nhap bao mat `ADMIN_LOGIN_REQUIRED=true`, khong thu mat khau hay dung khoa `key_system_master`).
   - **Xac minh phim `Escape` tren ban `dist/` da bien dich cua `fb59add` bang Chrome CDP thuc (`1366×768`)**:
     - Bam `"Tao Nhanh"` (`AdminTopbar`) → menu mo → bam `Escape` (`keyCode=27`) → **dong sach**.
     - Bam `"Set Quyen Cho Khoa Nay"` (`ApiKeysModule`) → modal `"Cai Dat Phan Quyen Cho Khoa API"` mo → bam `Escape` → **dong sach**.
     - Bam `"Tao Khoa API Da Nang"` (`ApiKeysModule`) → modal mo → bam `Escape` → **dong sach**.
     - `/admin#/sponsored-slots`: tran ngang `0px`, `0` uncaught page errors (`ADMIN_ESCAPE_BROWSER_EXIT=0`).

---

## 4. Hang Muc Cho Quyet Dinh Cau Hinh Cua Chu So Huu (Minh Bach Theo §6)

- **`GEMINI_API_KEY` tren 2 Cloudflare Pages project (`universal-mall-shop`, `admin-universal-mall`)**: Hien chua cau hinh (`GET /api/admin/sponsored/overview` tra `gemini_configured: false`). Cac lop kiem duyet xac dinh (Allowlist/Blocklist ten mien + Rule Engine + Scam-Shield Fail-Closed) hoat dong day du; chu so huu quyet dinh gan `GEMINI_API_KEY` hay chuyen che do duyet mac dinh sang `MANUAL_ONLY`.
- **`CRON_SECRET` trong GitHub Repository Secrets**: Workflow `.github/workflows/billing-sweep-cron.yml` da san sang kiem tra JSON & fail ro rang; chu so huu cau hinh khop voi bien `CRON_SECRET` cua Cloudflare Pages khi muon kich hoat lich quet tu dong tren GitHub Actions.

---

## 5. Quy Trinh Khoi Phuc An Toan (Rollback Khong Pha Huy Lich Su)

```bash
git revert fb59add d2a027b --no-edit
npm run deploy:all
```
(Migration `0078` hoan toan additive — them 3 bang moi va 1 cot `needs_manual_forfeit INTEGER NOT NULL DEFAULT 0` — nen rollback ma nguon hoan toan tuong thich nguoc voi D1 `78/78`.)
