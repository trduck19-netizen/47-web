# Bao Cao Dot Hau Kiem Bao Mat, Don Legacy Admin, 7 Loi UI Nho & Mo Khoa CI Linux (16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat:** 16/12/2026
- **Commit ma nguon da kiem chung & trien khai:** `8d4a77be` (`8d4a77be6e2d02e2943b3ef9e21d745456750c9d`, `45` tep thay doi, `+1,240 / -279` dong)
- **Pham vi tuan thu bat bien:**
  - `DIRTY_FILES = 0` tren Clean-Worktree Verify (`10/10` cong PASS) va Deploy (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`).
  - **Rule 15 (`$0`):** `0` binding tra phi bat cung trong `wrangler.toml`, `0` migration D1 moi (`105/105`), `0` goi npm moi.
  - **Bat bien kien truc:** `ALL_SELLER_TABS.length === 17`, `src/App.tsx <= 1,500` dong, `functions/_worker.ts <= 3,600` dong, `Pine Game Store` (`sel_1796908804351_w5l85`) giu nguyen `ACTIVE`, `dist/_worker.js = 6.99 MiB <= 8.20 MiB`.

---

## 1. Nguyen Nhan Goc Re & Thay Doi Thuc Thi (10/10 Hang Muc)

### Phan A — Khoa Bao Mat Hau Sprint, Toi Uu Worker & Don Khoi Legacy Admin
1. **[P1/P2] Siet mien tru Cau Dao D1 cho SePay Platform SaaS** (`functions/services/d1_billing_guard_service.ts`, `functions/_worker.ts`):
   - *Nguyen nhan*: Mien tru cu cho `POST /api/webhooks/sepay/platform-saas` chi kiem tra header xac thuc khac rong, nen ke tan cong gui `Authorization: Apikey fake` van vuot qua Kill Switch va kich hoat truy van D1.
   - *Giai phap*: Bo sung `extractPlatformSaasWebhookSecret()`, `evaluatePlatformSaasWebhookEdgeAuth()` (so khop hang thoi gian `timingSafeEqualStr` voi `env.SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET` dai `>= 16` ky tu) va `buildPlatformSaasEdgeAuthErrorResponse()` ngay tai tang Edge RAM truoc khi cham D1/KV. Thieu secret tren env tra **`503 SAAS_WEBHOOK_NOT_CONFIGURED`**, sai/thieu header tra **`401 INVALID_SAAS_WEBHOOK_SECRET`**, deu gan `X-Edge-Auth-Rejected: 1` voi **`0` D1 read/write & `0` KV read**.
2. **[P2] Hau kiem chong replay & doi chieu dich nhan `X402_DIRECT` + `wrangler.toml` Rule 15** (`functions/api/seller-orders/multi/[id]/x402-verify.ts`, `functions/services/seller_crypto_service.ts`, `wrangler.toml`):
   - *Giai phap*: Doi chieu bat buoc `network`/`chain_id` client gui len khop chuan mang cua tien te (`400 X402_CHAIN_MISMATCH`), goi song song JSON-RPC `eth_chainId` xac nhan mang RPC that trung `spec.chainId`, kiem tra `receipt.transactionHash === txHash`, doi chieu `gateway_payee_seller_id` thuoc dung Seller so huu don (`403 X402_SELLER_PAYEE_MISMATCH`), xac nhan vi dich + so tien thuc nhan `>= requiredMinorUnits`, khoa chong replay nguyen tu qua `UNIQUE (pay_currency, tx_hash)` + `db.batch()` CAS. Xac nhan `wrangler.toml` co `0` binding tra phi bat cung (`$0`).
3. **[P2] Don cac khoi Legacy Game / Free Giftcode tren Admin Dashboard** (`src/admin/modules/DashboardModule.tsx`, `src/locales/packs/admin-core-{en,vi,zh,th,lo,ru}.json`):
   - *Giai phap*: Dan lai hang KPI dau thanh `4` the thuong mai that can xung (`Order Revenue`, `Completed Orders`, `Total Members`, `Member Wallet Balance`), mo bieu do `MultiLineAnalyticsChart` full-width, noi lien `Marketplace & AI Ecosystem KPIs` (`AiMarketplaceKpiCard`), hang 2 cot `Top Unmet Search Demand` (`ZeroResultDemandCard`) + `Recent Balance Changes` (`RecentBalanceChangesWidget`), va gom toan bo 4 khoi legacy (`MANAGED GAMES`, `FREE GIFTCODES`, `Pending Giftcode Submissions`, `Managed Games Overview`) vao ngan keo `<details data-testid="dashboard-legacy-archive-drawer">` dong mac dinh o cuoi trang.
4. **[Toi uu ngan sach `_worker.js <= 8.20 MiB`]** (`scripts/build.cjs`):
   - *Giai phap*: Chuyen lenh `esbuild` bien dich `dist/_worker.js` tu `--minify-whitespace --minify-syntax` sang `--minify --keep-names`, giam kich thuoc bundle tu **`8.41 MiB → 6.99 MiB`** (`7,329,697 B`, du `1.21 MiB` so voi nguong canh bao `8.20 MiB`).

### Phan B — Xu Ly Tron Goi 7 Loi Giao Dien Nho & Nang Cong CDP Glyph
5. **[UI-1] Menu chon ngon ngu du Thai & Lao tren moi he dieu hanh** (`src/index.css`, `tailwind.config.js`, `src/components/LanguageSelector.tsx`):
   - Bo sung chuoi fallback `'Noto Sans Thai', 'Leelawadee UI', 'Tahoma', 'Noto Sans Lao', 'Lao UI', 'Phetsarath OT'` trong ca CSS & Tailwind, cung helper `formatLanguageDisplayLabel()` hien thi kem ten Latin phu tro (`ไทย · Thai`, `ລາວ · Lao`, `中文 · Chinese`, `Tieng Viet · Vietnamese`, `Русский · Russian`) ma van giu nguyen `nativeName` trong `src/i18n/config.ts`.
6. **[UI-2] Dong bo tuc thi `0ms` nhan ngon ngu tren Header khi chuyen sang `/vi/`** (`src/context/LanguageContext.tsx`, `src/components/LanguageSelector.tsx`):
   - Phai sinh nhan ngon ngu hieu luc tuc thi qua `pendingLanguage` va `detectExplicitLanguageFromUrl()` cho du 6 tien to `/vi|/en|/zh|/th|/lo|/ru`, loai bo hoan toan do tre 1 nhip o `EN` khi dieu huong sang `/vi/`.
7. **[UI-3] Khoang dem an toan giua Toast/Popup goc duoi phai va nut noi Chat Nhanh** (`src/components/FloatingAnnouncement.tsx`, `src/components/MarketingNotificationToast.tsx`, `src/components/Toast.tsx`):
   - Nang khoang dem tach bach o ca Desktop (`18px` doc) va Mobile (`30px` ngang, `intersects: false`), dong thoi bao toan tuyet doi hop dong chuoi `left-2.5 right-16 max-w-[292px]` va `bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px]` cua Suite `#56`, va bo sung `role="region" aria-label` cho `ToastContainer` (`popover="manual"`).
8. **[UI-4 & UI-7] Xoa sach ky tu hop thieu glyph (`▯`, `✕`, `➔`) & nang cap `scripts/verify-visual-cdp.mjs`** (`FloatingAnnouncement.tsx`, `RecentBalanceChangesWidget.tsx`, `UniversalMallView.tsx`, `ShopeeCouponModal.tsx`, `GameEventsList.tsx`, `AdminSidebar.tsx`, `DataTable.tsx`, `FloatingNotificationModule.tsx`, `src/locales/*.json`, `admin-core-*.json`, `admin-growth-*.json`, `scripts/verify-visual-cdp.mjs`):
   - Thay toan bo Dingbat Unicode bang SVG Lucide (`<Square aria-hidden="true">`, `<X>`, `<ArrowRight>`); nang cap `garbledRe` trong `scripts/verify-visual-cdp.mjs` thanh `/[\uFFFD\u25AF\u2610\u2611\u2612\u2715\u2716\u2794\u279C-\u27BE]/g` de chan tu dong o vong CDP.
9. **[UI-5] Chong cat cut `"Sign In to B..."` o nut mua chinh trong `ProductDetailModal`** (`src/components/ProductDetailModal.tsx`):
   - Tinh chinh cum nut CTA Desktop dung `flex-1 sm:flex-[1.55] min-w-0 min-h-[46px] h-auto` + `whitespace-normal leading-tight text-center` (bao toan 3 nut `flex-1` cua Suite `#70`) va sua thanh CTA Mobile dung dung khoa `publicStore.loginToBuyBtn`/`publicStore.buyNowBtn` khong `truncate`.
10. **[UI-6] Tach khoang cach chu va icon con mat o chu giai `"Completed Orders"`** (`src/admin/components/MultiLineAnalyticsChart.tsx`):
    - Mo rong khoi bieu do full-width, chuyen luoi chu giai sang `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5` voi `flex-1 min-w-0 pr-1` (go `truncate`), do thuc te khoang ho `eyeGapPx = 97px`.

---

## 2. Ket Qua Kiem Chung Tu Dong (Trich Xuat Tu [`docs/release_metrics_8d4a77be.json`](release_metrics_8d4a77be.json))

| Cong kiem chung | Ket qua | So lieu do thuc te | Tep bang chung (UTF-8 trong repo) |
|---|---|---|---|
| **Clean-Worktree Release Verification** | **10/10 PASS** (`0` skipped, `DIRTY_FILES=0`) | `sha=8d4a77be`, `startedAt=2026-12-16T04:18:41.184Z` → `04:23:44.305Z` | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Auto-Ratchet** | **PASS** | `tscPass1=0`, `tscPass2=1,224 <= 1,224` (`deltaVsCurrentBaseline=-377`), `checkedChangedTsFiles=99`, `perFileDiffZeroPassed=true` | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_ratchet_8d4a77be.log`](tsc_ratchet_8d4a77be.log) |
| **Rule 10 Secrets Scan** | **PASS** | `0` bi mat ro ri | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **i18n Hardcoded & Locale Parity (6 ngon ngu)** | **PASS** | `IN_SCOPE 178/178 = 0`, toan san `201/201 = 0/0`, `6,729 × 6` goc + `6` goi phan khu × `6` | [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budget Scanner** | **PASS (`0` warnings)** | `AdminApp-DkCRsvrn.js = 236.26 KiB` (du `363.74 KiB`), `th-DCZmrbbW.js = 648.49 KiB`, `dist/_worker.js = 7,329,697 B (6.99 MiB)`, `dist = 2,646 files` (`77.69 MiB` verify / `77.05 MiB` deploy; `8/8` chunk JS SHA-256 & `workerBytes` trung khop 100%, `leanMatchesDeployExact=false` do `deploy-all.mjs` build lai `BUILD_TIME`) | [`docs/lean_check.log`](lean_check.log), [`docs/deploy_all_8d4a77be.log`](deploy_all_8d4a77be.log) |
| **Full Automated Test Suites (`--all`)** | **105/105 PASS** | `541 ✅ + 22 ✓ = 563` pass markers, `0` failed (gom **Suite `#105`** moi `scripts/tests/test_post_audit_security_7ui_ci_16_12.ts`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cart Risk Browser & Trust Visual E2E** | **PASS** | Exit `0` | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/trust_visual_check.log`](trust_visual_check.log) |
| **Report Integrity & UTF-8 Log Hygiene** | **PASS** | Verify `305/305`, Deploy `307/307`, Post-hygiene **`310/310`** (`18` strict, `failed=0`) | [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/log_hygiene_8d4a77be.log`](log_hygiene_8d4a77be.log) |

---

## 3. Trien Khai Live & Nghiem Thu Truc Quan (Cloudflare Pages + Headless Chrome CDP)

1. **Trien khai dong bo 2 du an Cloudflare Pages ([`docs/deploy_all_8d4a77be.log`](deploy_all_8d4a77be.log))**:
   - `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=105/105`).
   - **Storefront**: `https://bdba7576.universal-mall-shop.pages.dev` → `https://universal-mall-shop.pages.dev` (`160` files uploaded, `X-Build-Id: 8d4a77be`).
   - **Admin Console**: `https://ca91bb2a.admin-universal-mall.pages.dev` → `https://admin-universal-mall.pages.dev` (`160` files uploaded, `X-Build-Id: 8d4a77be`).
2. **Live HTTP Security Probes, Policy Links & Edge Auth Probes**:
   - Live HTTP Security Probes ([`docs/live_security_probes_8d4a77be.log`](live_security_probes_8d4a77be.log)): **`PROBES_PASSED=8/8`**, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=8d4a77be`, `ADMIN_X_BUILD_ID=8d4a77be`.
   - Policy Links & Anti-Fake MOIT ([`docs/live_policy_links_8d4a77be.log`](live_policy_links_8d4a77be.log)): **`36/36` routes HTTP 200 OK**, `/sitemap.xml` `14/14`, `0` loi MOIT.
   - Live Health & SePay Platform SaaS Edge Auth ([`docs/live_post_audit_probes_8d4a77be.log`](live_post_audit_probes_8d4a77be.log)): `GET /api/health` tra `HTTP 200 OK` (`build_id=8d4a77be`, `d1_ok=true 11ms`, `kv_ok=true 4ms`); ca request spoof header (`Authorization: Apikey spoofed_probe_header_0000`) lan request thieu header gui toi `POST /api/webhooks/sepay/platform-saas` deu bi chan ngay tai Edge tra **`HTTP 503`** + **`X-Edge-Auth-Rejected: 1`** + `SAAS_WEBHOOK_NOT_CONFIGURED`.
3. **Kiem chung truc quan trinh duyet (`GEMINI.md §1` — Minh bach phuong an du phong)**:
   - *Ghi chu minh bach*: Phien hien tai chua gan may chu MCP `chrome-devtools` nen da dung **Headless Chrome CDP** truc tiep kem `scripts/verify-visual-cdp.mjs` (da nang cap bo quet glyph) va doi chieu tung anh chup WebP qua tac nhan kiem dinh truc quan doc lap.
   - *Ket qua do & chup WebP tai [`docs/visual_evidence/security_7ui_16_12/`](visual_evidence/security_7ui_16_12/) (`10` anh WebP `30.8–72.2 KB <= 350 KB` + `2` tep JSON [`cdp_visual_qa_8d4a77be.json`](visual_evidence/security_7ui_16_12/cdp_visual_qa_8d4a77be.json) & [`cdp_live_qa_8d4a77be.json`](visual_evidence/security_7ui_16_12/cdp_live_qa_8d4a77be.json))*:
     - **UI-1**: Menu ngon ngu hien thi sac net `ไทย · Thai`, `ລາວ · Lao`, `中文 · Chinese`, `Tieng Viet · Vietnamese`, `Русский · Russian` (`0` dong trong).
     - **UI-2**: Dieu huong `/vi/` va tai lai trang (`F5`) tren live `/vi/store` giu tuc thi `VI` (`activeLang="vi"`, `htmlLang="vi"`).
     - **UI-3**: Khoang ho giua `FloatingAnnouncement` va `QuickChatWidget` dat **`18px` doc** (Desktop `1366×768`) va **`30px` ngang** (Mobile `390×844`, `intersects: false`).
     - **UI-4 & UI-7**: Nut `Don't show again today` hien o vuong SVG sac net; khoi `Recent Balance Changes` & lien ket `"View all 24 balance changes in Ledger"` hien mui ten SVG sac net (`garbledGlyphCount = 0`).
     - **UI-5**: Kiem live `ProductDetailModal` tren ca `EN` (`Sign In to Buy (VND 9)` Desktop & `Sign In to Buy` Mobile), `VI` (`Dang Nhap De Mua (9d)`) va `RU` (`Войдите, чтобы купить (VND 9)`) — **`0` cat `"..."`, `spanOverflowX = 0`, `overflowPx = 0`**.
     - **UI-6 & Item 3**: The chu giai `"Completed Orders"` tach roi icon mat (`eyeGapPx = 97px`, `0` de chu); `4` the KPI thuong mai can xung; khoi legacy nam gon trong `<details>` dong mac dinh o cuoi trang; `0` anh vo (`brokenImgs = 0`), `0` loi console.

---

## 4. Commit IDs & Lenh Khoi Phuc (`Rollback`)

- **Code Commit:** `8d4a77be` (`fix(security,ui): harden SePay SaaS Edge auth & X402_DIRECT, clean Admin legacy blocks, fix 7 UI issues, minify worker <= 8.20 MiB (Suite #105)`)
- **Docs/Audit Commit (HEAD mo khoa GitHub Actions Linux CI — khong dat `[skip ci]`):** gan lien sau `8d4a77be` trong cung luot `git push origin main` de kich hoat `.github/workflows/ci-deploy-pages.yml` tren Ubuntu Linux.
- **Lenh khoi phuc an toan (Zero Destructive Git):**
  ```bash
  git revert --no-commit <DOCS_COMMIT_SHA> 8d4a77be
  git commit -m "revert: rollback post-audit security & 7 UI fixes (8d4a77be)"
  node scripts/deploy-all.mjs
  ```
