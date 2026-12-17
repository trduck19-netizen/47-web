# Bao Cao Cung Hoa & Phat Hanh Hoan Chinh He Thong San Gia Da Tang Shopee & TikTok (`Deal Hunter` — Migration `0084`, SHA `726d6bc`, 11/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuoi commit phat hanh**: `07713b0` (44 tep kien truc nen tang `Deal Hunter` + Migration `0084_deal_hunter_multi_platform_v1`) → **`726d6bc`** (14 tep ban va cung hoa Vong 2 Cold Review + mo rong **Suite `#63`** len **`16/16 PASS`**, dang chay live dong thoi tren `https://universal-mall-shop.pages.dev` & `https://admin-universal-mall.pages.dev`).
> **Bang chung dem may & kiem chung UTF-8 trong repo**: [`docs/release_metrics_726d6bc.json`](release_metrics_726d6bc.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_726d6bc.md`](cold_review_726d6bc.md) · [`docs/tsc_ratchet_726d6bc.log`](tsc_ratchet_726d6bc.log) · [`docs/log_hygiene_726d6bc.log`](log_hygiene_726d6bc.log) · [`docs/deploy_all_726d6bc.log`](deploy_all_726d6bc.log) · [`docs/verify_pages_release_726d6bc.log`](verify_pages_release_726d6bc.log) · [`docs/verify_policy_links_726d6bc.log`](verify_policy_links_726d6bc.log) · [`docs/live_security_probes_726d6bc.log`](live_security_probes_726d6bc.log) · [`docs/browser_qa_726d6bc.log`](browser_qa_726d6bc.log).

---

## 1. Nguyen Nhan Goc Re & Pham Vi Nghiep Vu (`Root Cause & Scope`)

1. **Nhu cau nghiep vu & kien truc he thong San Gia Da Tang (`0084_deal_hunter_multi_platform_v1`, `07713b0`):**
   - Nguoi mua tren San Universal Mall va trong tung Gian hang con (`/gian-hang/:slug`) can cong cu dan lien ket hoac doan van ban chia se hon tap tu ung dung Shopee / TikTok Shop de tu dong mo rut gon chong SSRF, doi chieu gia thuc tra tren 1 man hinh duy nhat giua **Shopee ↔ TikTok Shop ↔ Hang noi san**, tu khop **Ma giam gia an** + **Uu dai Video/Live** va ghi nhan **Hoan tien Vi Core 2 buoc** (`PENDING → APPROVED → SETTLED`) ma **tuyet doi khong cham vao thanh tim kiem san pham chinh** tren `/` hay `/store`.
   - Chu gian hang (`#/deal-hunter` tren Seller Center) can quyen bat/tat 5 co che tiet kiem va chon giua kho lien ket chung cua San (`PLATFORM_POOL` chia se doanh thu) hoac khoa tiep thi rieng (`SELLER_CUSTOM` ma hoa `AES-256-GCM`), duoi su kiem soat phe duyet, khoa nong (`Hot-Lock`) va quyet toan Tier-0 (`DEAL_HUNTER_SETTLE`) cua Quan tri San (`#/deal-hunter` tren Admin Console).
2. **Nguyen nhan goc re cua 6 phat hien tu Phan bien Doc lap Ngu canh Lanh Vong 1 (`07713b0 → 726d6bc`):**
   - **`P0-1` (`functions/api/admin/deal-hunter/settings.ts`):** Bieu thuc `touchesPostbackSecret` kiem tra khoa `pu.credentials.postback_secret || pu.credentials.webhook_secret` *truoc* khi cat khoang trang/chuan hoa chu thuong, trong khi buoc luu goi `k.trim()`, tao ke ho cho khoa Tier-1 (`DEAL_HUNTER_MANAGE`) gui `" postback_secret "` hoac `WEBHOOK_SECRET`, truyen `auto_settle_postback: 1` dang so, bat lai provider dang co san `auto_settle_postback=1` hoac gui `clear_credentials: true` ma khong co quyen Tier-0 `DEAL_HUNTER_SETTLE`.
   - **`P1-1` (`functions/api/seller/deal-hunter/index.ts`, `offers.ts`):** Endpoint Seller chi tu choi `VIEW_ORDERS` (de lot `MANAGE_STOCK` trai voi cau hinh RBAC `OWNER`/`MARKETING`), chua chan `USER_API_KEY` (`wcg_ai_usr_*`) ghi cau hinh `SELLER_CUSTOM`/`custom_credentials`, va `GET /api/seller/deal-hunter` thieu `admin_override` + `custom_split_pct`.
   - **`P1-2` (`scripts/check-hardcoded-i18n.cjs`, `SellerDealHunterManager.tsx`, `AdminDealHunterModule.tsx`):** 4 tep giao dien Deal Hunter moi chua dua vao `IN_SCOPE_UI_FILES` (`80 → 84`); khi quet phat hien chuoi tieng Viet sot trong che do EN (`HH`, `San:`, `VND`, hau to `d`, placeholder tieng Viet) va `SellerDealHunterManager` doc `admin_locked_mechanisms` truoc `admin_override` gay ket nhan khoa `core_cashback` sau khi chuyen `SELLER_CUSTOM → PLATFORM_POOL`.
   - **`P2-1`, `P2-2`, `P2-3`:** Dau vao so hoc khong hop le sinh `NaN` de gay loi D1 `500`, `image_url` adapter ngoai can rao HTTPS fallback `'/package-placeholder.svg'`, link `/universal-link` can noi tiep toi da 3 hop, `PLATFORM_POOL` can gop khoa giua cac provider dang bat, deep-link san pham noi san can chuan hoa sang `?pkg=` + them `'/san-gia'` vao `CANONICAL_VI_ONLY_PATHS`, ghim so tien & nguoi nhan trong `settleDealHunterConversionAtomic` `db.batch()`, va bo sung `campaign_id`, cong tac Tier-0 `auto_settle_postback`, `shopee_affiliate_id`/`tiktok_affiliate_id` cung tuy chon voucher `platform: 'ALL'` tren giao dien Seller/Admin.

---

## 2. Danh Sach Tep Da Can Thiep & Chu Trinh Cold-Context Review (`Modified Files`)

Toan bo bien ban phan bien doc lap 2 vong boi `deal-reviewer` (`0` chinh sua ma nguon boi reviewer) duoc luu tai [`docs/cold_review_726d6bc.md`](cold_review_726d6bc.md) — Vong 1 ghi nhan toan bo **6 diem (1 P0 / 2 P1 / 3 P2)** va Vong 2 xac minh dong sach toan bo **6 diem (1 P0 / 2 P1 / 3 P2)**, chot **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**:

1. **Tang CSDL D1, Dich Vu Loi & API Edge (`functions/`):**
   - [`functions/migrations/0084_deal_hunter_multi_platform_v1.sql`](../functions/migrations/0084_deal_hunter_multi_platform_v1.sql), [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs), [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql): 6 bang (`deal_hunter_providers`, `seller_deal_hunter_configs`, `deal_hunter_curated_offers`, `deal_hunter_vouchers`, `deal_hunter_clicks`, `deal_hunter_conversions`), 9 chi muc `idx_dh_*`, 11 khoa `system_settings`, 4 adapter va du lieu mau doi xung Shopee ↔ TikTok.
   - [`functions/services/deal_hunter_service.ts`](../functions/services/deal_hunter_service.ts) *(cung hoa tai `726d6bc`)*: Chong SSRF 3 hop `redirect: 'manual'`, noi tiep `/universal-link`, loc HTTPS `sanitizeDealImageUrlOrFallback`, rao gia `45%–135%`, gop khoa `PLATFORM_POOL`, bat bien P0 `SELLER_CUSTOM` `buyer_cashback_core = 0`, `?pkg=` canonical, va `settleDealHunterConversionAtomic` `1 db.batch()` ghim cung `buyer_cashback_core`/`seller_commission_core`/`buyer_member_id`/`context_seller_id` kem cap rao `json('{"bad_invariant')`.
   - [`functions/api/admin/deal-hunter/settings.ts`](../functions/api/admin/deal-hunter/settings.ts), [`catalog.ts`](../functions/api/admin/deal-hunter/catalog.ts), [`conversions.ts`](../functions/api/admin/deal-hunter/conversions.ts), [`sellers.ts`](../functions/api/admin/deal-hunter/sellers.ts) *(cung hoa `P0-1` & `P2-1` tai `726d6bc`)*: Chuan hoa `k.trim().toLowerCase()` + whitelist `ALLOWED_PROVIDER_CREDENTIAL_FIELDS` truoc cong Tier-0 `DEAL_HUNTER_SETTLE` (`403 TIER0_SETTLE_REQUIRED`) va chan `NaN` bang `400`.
   - [`functions/api/seller/deal-hunter/index.ts`](../functions/api/seller/deal-hunter/index.ts), [`offers.ts`](../functions/api/seller/deal-hunter/offers.ts) *(cung hoa `P1-1` & `P2-1` tai `726d6bc`)*: Khoa trang vai tro `['OWNER', 'MARKETING']` (`403 INSUFFICIENT_SELLER_ROLE`), chan `USER_API_KEY` sua `SELLER_CUSTOM`/`custom_credentials` (`403 USER_API_KEY_CREDENTIAL_MUTATION_FORBIDDEN`), tra du `admin_override` & `custom_split_pct`.
   - [`functions/api/deal-hunter/config.ts`](../functions/api/deal-hunter/config.ts), [`resolve.ts`](../functions/api/deal-hunter/resolve.ts), [`my-cashback.ts`](../functions/api/deal-hunter/my-cashback.ts), [`functions/api/webhooks/deal-hunter/[provider].ts`](../functions/api/webhooks/deal-hunter/%5Bprovider%5D.ts), [`functions/_worker.ts`](../functions/_worker.ts).
2. **Tang Web Khach 6 Ngon Ngu, Seller Center & Admin Console (`src/`):**
   - [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/components/deal-hunter/DealHunterPageView.tsx`](../src/components/deal-hunter/DealHunterPageView.tsx), [`src/components/deal-hunter/DealHunterWorkspace.tsx`](../src/components/deal-hunter/DealHunterWorkspace.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/components/mall/MallFooter.tsx`](../src/components/mall/MallFooter.tsx), [`src/components/seller/PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx), [`src/locales/{vi,en,zh,lo,th,ru}.json`](../src/locales/vi.json) (`+99` khoa `dealHunter.*`, tong `5,551/5,551 × 6`, them `'/san-gia'` vao `CANONICAL_VI_ONLY_PATHS` va giu `?pkg=` khi chuyen SPA).
   - [`src/components/seller/SellerDealHunterManager.tsx`](../src/components/seller/SellerDealHunterManager.tsx), [`src/admin/modules/AdminDealHunterModule.tsx`](../src/admin/modules/AdminDealHunterModule.tsx), [`src/shared/tier0Scopes.ts`](../src/shared/tier0Scopes.ts), [`src/shared/apiScopeTiers.ts`](../src/shared/apiScopeTiers.ts), [`functions/services/mission_service.ts`](../functions/services/mission_service.ts), [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx) *(cung hoa `P1-2` & `P2-3` tai `726d6bc`)*.
3. **Cong Quet i18n, Cong TSC Ratchet & Kiem Thu Hoi Quy (`scripts/`):**
   - [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs): Mo rong `IN_SCOPE_UI_FILES` tu `80` len **`84` tep UI** (+ 2 tep storefront vao `STRICT_NO_TERNARY_FILES`).
   - [`scripts/tests/test_deal_hunter_multi_platform.ts`](../scripts/tests/test_deal_hunter_multi_platform.ts): Mo rong **Suite `#63`** tu `12/12` len **`16/16 PASS`** tren `createProdSchemaD1Harness()` khoa chat toan bo `P0-1`, `P1-1`, `P1-2`, `P2-1..3`.
   - [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) & [`scripts/tests/test_post_55979bb_full_closure.ts`](../scripts/tests/test_post_55979bb_full_closure.ts): Siet tran loi TypeScript mot chieu tu `1,564` xuong **`1,563`** (`baselineSha: "726d6bc"`).

---

## 3. Cac Lenh Kiem Thu & Trien Khai Da Thuc Thi (`Tests & Release Pipeline Executed`)

```bash
# 1. Cong bao mat Rule 10 & 10-Gate Clean-Worktree Build-Once tren SHA 726d6bc
npm run check:rule10
node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch>/logs --export-dist dist --manifest-out <scratch>/manifest.json

# 2. Xac minh Migration 0084 tren D1 47webdanganh & Deploy goi dist da kiem dinh len ca 2 mien Pages (Wrangler OAuth)
node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest.json --log-file docs/deploy_all_726d6bc.log

# 3. Hau kiem Live HTTP, Policy Routes, Security Probes, TSC Ratchet Log, Log Hygiene & 6-Locale Headless Chrome CDP
node scripts/verify-pages-release.mjs 726d6bc --log-file docs/verify_pages_release_726d6bc.log
node scripts/extract-release-metrics.mjs 726d6bc --write --require-exact
node scripts/verify-policy-links.mjs --expected-sha=726d6bc
node scripts/run-live-security-probes.mjs 726d6bc --log-file=docs/live_security_probes_726d6bc.log
node scripts/update-tsc-baseline.mjs --verify-only --write-log
node scripts/check-docs-logs-utf8.mjs --check-hygiene --sha 726d6bc --log-file docs/log_hygiene_726d6bc.log
```

---

## 4. Ket Qua Thuc Te Trich Xuat Tu Log (`Verified Results`)

Toan bo chi so duoi day duoc trich xuat tu dong tu [`docs/release_metrics_726d6bc.json`](release_metrics_726d6bc.json) va cac tep log UTF-8 da commit:

| Hang Muc Kiem Chung | Ket Qua Thuc Te (`726d6bc`) | Tep Bang Chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Auto-Ratchet** | `tscPass1=0`; **`tscPass2=1,563 <= 1,564`** (`delta=-38` vs `1,601`, `diffBaseSha="640b8a0"`, **`checkedChangedTsFiles=43`**, `perFileDiffZeroPassed=true`, `0` regressions, da siet `tsc-baseline.json` xuong **`1,563`**) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_726d6bc.log`](tsc_ratchet_726d6bc.log) |
| **Rule 10 / i18n (`84/84`) / 6-Lang / Hygiene** | `check:rule10=0` (`TOTAL_VIOLATIONS=0`); `check:i18n=0` (**`84/84` tep UI**, `0` vi pham); `check:locale-parity=0` (**`5,551/5,551 × 6`** `vi,en,zh,lo,th,ru`); `check:report-integrity=0`; log hygiene **`checked=164, failed=0`** (`HYGIENE_STRICT_CHECKED=21`, `sha=726d6bc`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`report_integrity_check.log`](report_integrity_check.log), [`log_hygiene_726d6bc.log`](log_hygiene_726d6bc.log) |
| **Lean Budgets & Exact Artifact Match** | **`leanMatchesDeployExact=true`**: `index-Bu5Fd6C5.js = 163,267 B (159.44 KiB < 650 KiB)`, **`AdminApp-CSsk3YDG.js = 260,113 B (254.02 KiB < 600 KiB`, du `345.98 KiB`)**, `locale-vi = 311.32 KiB`, `locale-en = 260.77 KiB`, `zh = 257.37 KiB`, `lo = 523.87 KiB`, `th = 548.65 KiB`, `ru = 456.11 KiB`, **`_worker.js = 8,259,523 B (7.88 MiB <= 10 MiB)`**, `dist = 2,593 files / 77,868,972 B (74.26 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_726d6bc.json`](release_metrics_726d6bc.json) |
| **Full Regression Suites (`66/66`)** | **`66/66` bo PASS** (**`335` `✅` + `22` `✓` = `357` pass markers**, `0` failed; gom **Suite `#63` Deal Hunter `16/16`**, **Suite `#60` RBAC `17/17`** [`24/24` Tier-0], **Suite `#61` 6-Lang `7/7`**, **Suite `#62` `10/10`**, **Suite `#65` `13/13`**, **Seller Portal `48/48`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **D1 `84/84` & Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=d77a55762cddb57e...`), `D1_MIGRATE_VERIFY_EXIT=0` (**`84/84`**, `has_0084=true`, `deal_hunter_tables=6/6`, `deal_hunter_settings=12/11`), Shop `ef103070.universal-mall-shop.pages.dev` (`97` uploaded), Admin `d68bee2a.admin-universal-mall.pages.dev` (`97` uploaded), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_726d6bc.log`](deploy_all_726d6bc.log) |
| **Live Pages, Policy & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=726d6bc` ca 2 mien, `shop_d1_ms: 16–23 ms [16,21,23,19,22]`, `admin_d1_ms: 12–21 ms [21,17,15,12,18]`); **`36/36`** policy routes `200 OK`; Live HTTP Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=726d6bc`, `ADMIN_X_BUILD_ID=726d6bc`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_726d6bc.log`](verify_pages_release_726d6bc.log), [`verify_policy_links_726d6bc.log`](verify_policy_links_726d6bc.log), [`live_security_probes_726d6bc.log`](live_security_probes_726d6bc.log) |
| **Live 6-Locale Deal Hunter HTTP + Chrome CDP (`1366×768` & `390×844`)** | **`28/28 PASS` (`BROWSER_QA_EXIT=0`, `CONSOLE_ERRORS=0`)**: Edge SSR `6/6` locale (`/san-gia`, `/{en,zh,lo,th,ru}/san-gia`) tra `200`, BCP-47 khop & `7/7` `hreflang`; Anti-SSRF live chan `http://127.0.0.1/admin` (`400 SSRF_NON_HTTPS_BLOCKED`) & `https://169.254.169.254/...` (`400 SSRF_IP_OR_HOST_BLOCKED`); dan link mau Shopee & TikTok tren ca 6 ngon ngu hien thi day du doi chieu cheo + `4` voucher + hoan tien `+87,600 Core` / `+56,700 Core` voi **`0` ro tieng Viet** tren `en/zh/lo/th/ru`, `overflowPx=0` ca `1366×768` & `390×844`, `0` anh vo; thanh tim kiem chinh `/` & `/store` nguyen ven `100%` | [`browser_qa_726d6bc.log`](browser_qa_726d6bc.log), [`visual_evidence/deal_hunter_11_12/`](visual_evidence/deal_hunter_11_12/) (`6` anh WebP `34.5–71.6 KB <= 350 KB`) |

### Bang Chung Truc Quan WebP Da Nen (`<= 350 KB`)
- [`live_726d6bc_sangia_vi_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_vi_1366x768.webp) (`68,536 B` — Giao dien `/san-gia` Tieng Viet `1366×768`)
- [`live_726d6bc_sangia_vi_results_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_vi_results_1366x768.webp) (`71,274 B` — Bang doi chieu gia Sony WH-CH720N + `+87.600 Core` + 4 Voucher tu khop)
- [`live_726d6bc_sangia_en_tiktok_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_en_tiktok_1366x768.webp) (`67,988 B` — Giao dien `/en/san-gia` Tieng Anh dan link TikTok Shop)
- [`live_726d6bc_sangia_en_results_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_en_results_1366x768.webp) (`71,648 B` — Bang doi chieu Anker MagGo Qi2 EN + `+56,700 Core` + `0` ro chu Viet)
- [`live_726d6bc_sangia_zh_1366x768.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_zh_1366x768.webp) (`67,962 B` — Bang doi chieu `/zh/san-gia` Tieng Trung `0` ro chu Viet)
- [`live_726d6bc_sangia_vi_mobile_390x844.webp`](visual_evidence/deal_hunter_11_12/live_726d6bc_sangia_vi_mobile_390x844.webp) (`34,540 B` — Khung nhin Mobile `390×844` `overflowPx=0`)

---

## 5. Commit ID & Thong Diep Luu Trang Thai On Dinh (`Commit Hash`)

- **Commit kien truc nen tang (`0084`)**: `07713b0` — `feat(deal-hunter): add multi-tier Shopee & TikTok Deal Hunter engine (Migration 0084, 6 tables, RBAC scopes, 6-lang /san-gia, Admin & Seller portals, Suite #63 12/12)`
- **Commit ban va cung hoa Vong 2 dang chay Live (`X-Build-Id`)**: **`726d6bc`** (`726d6bc1bf7a7ed457b037882e6635841c17d78e`) — `fix(deal-hunter): close all 6 Round 1 Cold Review findings (P0-1 Tier-0 postback_secret gate, P1-1 seller RBAC, P1-2 84-file i18n, P2-1..3 and Suite #63 16/16)`

---

## 6. Lenh Khoi Phuc An Toan (`Rollback Method`)

> Luu y: Migration `0084_deal_hunter_multi_platform_v1` chi bo sung bang/chi muc/khoa cai dat moi (`CREATE TABLE IF NOT EXISTS` / `INSERT OR IGNORE`), khong sua doi hay xoa bat ky cot/du lieu cu nao tren D1 `47webdanganh`. Co the tat nong ngay tuc thi qua cong tac `deal_hunter_master_enabled = 'false'` tren Admin `#/deal-hunter`, hoac hoan tac commit ma nguon khong pha huy lich su bang lenh:

```bash
# Chi hoan tac ban va Vong 2 (quay ve 07713b0):
git revert 726d6bc

# Hoac hoan tac toan bo tinh nang Deal Hunter (quay ve 4b6c075) roi chay lai deploy:all:
git revert --no-commit 726d6bc 07713b0
git commit -m "revert(deal-hunter): rollback multi-tier Deal Hunter 0084 commits 726d6bc and 07713b0"
npm run deploy:all
```
