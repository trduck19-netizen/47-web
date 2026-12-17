# Bao Cao Kiem Tra Truc Quan, Ra Soat 3 Vong Phan Bien & Va 11 Loi Hau Nhip 3 (`43a58c65` — 16/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuan bao cao 6 muc (`AGENTS.md §2`)** · **So lieu trich xuat tu dong (`Rule 14.2`)**: [`docs/release_metrics_43a58c65.json`](release_metrics_43a58c65.json) · **Ban live dong bo**: `X-Build-Id = 43a58c65` (`universal-mall-shop` & `admin-universal-mall`, D1 `105/105`, `$0` chi phi Cloudflare theo Rule 15).

---

## 1. Nguyen Nhan Goc Re (11 Loi Xac Thuc Tim Thay Qua Khao Sat Live & 3 Vong Phan Bien)

Khao sat chi doc ban live tien nhiem (`02d9c7c2`) tren 19 goc nhin trinh duyet, 21 endpoint API Edge va doi chieu toan dien ma nguon phat hien **11 loi that (`3 P0`, `4 P1`, `4 P2`)**:

| Ma | Muc | Nguyen nhan goc re |
| :--- | :---: | :--- |
| **P0-1** | P0 | `WebPushToggleCard.tsx` va `DashboardModule.tsx` doc khoa `localStorage.getItem('wcg_session_token')` khong ton tai (khoa that toan he thong la `'pine_auth_token'`), khien nut Web Push im lang va 2 the Admin `AiMarketplaceKpiCard` + `ZeroResultDemandCard` dinh `401`. |
| **P0-2** | P0 | `GET /api/my-seller-orders` chua tra metadata tu `digital_file_grants`, va `MyReceivedCodesModal.tsx` thieu nut goi `POST /api/downloads/:grantId/sign` cho khach mua hang `R2_FILE`. |
| **P0-3** | P0 | `SellerProductEditorModal.tsx` ep `trial_mode: fulfillmentMode === 'R2_FILE' ? trialMode : 'NONE'` va chi hien khung cau hinh Trial khi `fulfillmentMode === 'R2_FILE'`, chan hoan toan `REMOTE_MCP_TRIAL` tren san pham `WEBHOOK`/`MANUAL_SERVICE` va thieu nut upload tep xem truoc `<= 15 MB`. |
| **P1-1** | P1 | `KILL_SWITCH_EXEMPT_WEBHOOK_POST_ROUTES` trong `d1_billing_guard_service.ts` thieu `POST /api/webhooks/sepay/platform-saas`, co nguy co tra `503` cho webhook nap Seller Pro SaaS khi Cau Dao D1 kich hoat. |
| **P1-2** | P1 | `agent_hitl_service.ts` phat link duyet `/account/ai-approvals/:id` va `/seller#/approvals/:id` nhung phia frontend `src/` chua co giao dien doc `GET /api/user/ai-approvals` va phe duyet/tu choi `POST`. |
| **P1-3** | P1 | `UniversalMallView.tsx` hien thi `DEFAULT_NEWS_ARTICLES` (`seedNews.ts`, chi co tieng Viet) tren ca 5 ngon ngu quoc te `/en/`, `/zh/`, `/th/`, `/lo/`, `/ru/`, lam ro 52–55 tu tin game tieng Viet tren trang chu quoc te. |
| **P1-4** | P1 | `GET /api/products/:id` thieu thong tin `trial_mode`/`preview_file_name`, va `ProductDetailModal.tsx` dung som khi co cache `sync-lite` (khong hop nhat `fetchedDetail`), thieu dai Contract/License/KYC va nut Dung thu 1 cham (`POST /api/trials/products/:id`). |
| **P2-1** | P2 | `CORE_DR_BACKUP_TABLES` trong `d1_backup_service.ts` (15 bang) chua dua `seller_saas_invoices` va `product_trial_grants` vao sao luu ma hoa DR. |
| **P2-2** | P2 | `/.well-known/ucp` thieu handler `x402_direct` va truong `per_shop_mcp_template`; `/llms.txt` thieu muc Per-Shop MCP, Bounty Board, One-Tap Trial & Digital Bundles. |
| **P2-3** | P2 | Trang chu tren ca 6 ngon ngu khong co the `<h1>` (`main_hero_banner` dang dung `<h2>`). |
| **P2-4** | P2 | Khoa `searchDemand.modeLexical` tren ca 6 tep `src/locales/*.json` bi rong dau ngoac `()` (thieu `$0`). |

---

## 2. Danh Sach Tep Da Sua (`24` tep code/locale/test, `0` migration moi, `0` sua `functions/_worker.ts`)

- **Backend (5 tep):**
  - `functions/services/d1_billing_guard_service.ts`: Mien tru co kiem header SePay cho `POST /api/webhooks/sepay/platform-saas` (chan flood chua ky `503` voi `0` D1 prepares).
  - `functions/api/my-seller-orders.ts`: Bo sung truy van `digital_file_grants` + `seller_product_releases` loc chat `buyer_member_id` & `status='ACTIVE'` kem `.catch()` tuong thich fixture cu.
  - `functions/api/products/[id].ts`: Truy van bo sung an toan `seller_product_digital_configs` tra `trial_mode`, `trial_max_calls`, `trial_duration_seconds`, `preview_file_name`, `trial_preview_ready`.
  - `functions/services/d1_backup_service.ts`: Bo sung `seller_saas_invoices` & `product_trial_grants` vao `CORE_DR_BACKUP_TABLES` (`15 → 17` bang).
  - `functions/routes/agent_protocol_routes.ts`: Mo rong `/.well-known/ucp` (`x402_direct`, `per_shop_mcp_template`) va `/llms.txt`.
- **Frontend & 6 Ngon Ngu (18 tep):**
  - `src/components/shared/WebPushToggleCard.tsx`, `src/admin/modules/DashboardModule.tsx`: Doc chuan `pine_auth_token` (`localStorage || sessionStorage`) + `credentials: 'same-origin'`.
  - `src/components/MyReceivedCodesModal.tsx`: Nut tai tep R2 (`data-testid="buyer-r2-download-btn"`) goi `POST /api/downloads/:grantId/sign` kem hien thi luot tai con lai.
  - `src/components/seller/SellerProductEditorModal.tsx`: Mo khoa `trial_mode` cho `R2_FILE`/`WEBHOOK`/`MANUAL_SERVICE` va them khung upload tep xem truoc `<= 15 MB` (`PUT /api/seller/products/:id/trial-preview`).
  - `src/components/shared/UserAiApprovalsCard.tsx` *(moi, lazy-loaded)*, `src/components/UserProfileModal.tsx`, `src/App.tsx` (`1,495 <= 1,500` dong), `src/components/app/AppSecondaryModals.tsx`, `src/components/seller/sellerPortalTheme.ts` (`approvals → api_keys`, giu nguyen `ALL_SELLER_TABS.length === 17`), `src/components/seller/SellerCenterView.tsx`.
  - `src/components/mall/UniversalMallView.tsx`: Loc `homeNewsArticles` chua co ban dich tren 5 ngon ngu ngoai `vi` (an `news_section` khi `0` bai phu hop) va nang tieu de slide hero dang mo tu `<h2>` len `<h1>`.
  - `src/components/ProductDetailModal.tsx`: Hop nhat `{ ...fresh, ...fetchedDetail }`, hien thi dai Contract/License/Refund/KYC/R2 Release (`data-testid="product-detail-contract-strip"`) va nut Dung thu 1 cham (`data-testid="product-detail-trial-btn"`).
  - `src/locales/{vi,en,zh,th,lo,ru}.json`: Sua `searchDemand.modeLexical` (`($0)`) va bo sung 10 khoa sieu ngan doi xung (`6,729 × 6` la).
- **Kiem thu (2 tep):**
  - `scripts/tests/test_visual_audit_remediation_16_12.ts` *(moi — Suite `#103`)* va `package.json` (`test:visual-audit-16-12`).

---

## 3. Kiem Thu Da Chay

1. **Suite hoi quy moi `#103`**: `node --import tsx scripts/tests/test_visual_audit_remediation_16_12.ts` (tren `createProdSchemaD1Harness()`, bao gom kiem IDOR, `REVOKED`, fallback xoa bang `digital_file_grants`, Kill Switch ky/chua ky, UCP/llms.txt, `17` bang DR, `17` tab Seller, `0` `wcg_session_token`, 6 locale).
2. **10 cong phat hanh tren Clean Worktree (`43a58c65`)**: `node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`.
3. **Trien khai dong bo 2 Pages tu goi da ky SHA-256**: `node scripts/deploy-all.mjs --use-verified-dist=dist --manifest=.verified-dist-manifest.json` (`DIRTY_PRE=0`, `DIRTY_POST=0`).
4. **Nghiem thu Live**: `scripts/run-live-security-probes.mjs`, `scripts/verify-policy-links.mjs`, kiem tra truc tiep `/api/health`, `/.well-known/ucp`, `/llms.txt`, `/api/products/:id`, va kiem chung trinh duyet Headless Chromium CDP (`GEMINI.md §1` — do phien hien tai khong co tool MCP `chrome-devtools` ket noi truc tiep, su dung Headless Chrome CDP du phong minh bach) tren 14 goc nhin Desktop `1366×768` & Mobile `390×844` kem tuong tac mo `ProductDetailModal` + F5 reload + luu 4 anh WebP.

---

## 4. Ket Qua Thuc Te (Trich Xuat Tu Dong Tu Log UTF-8 Trong Repo)

| Cong / Hang muc | Ket qua thuc te | Tep bang chung trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean Worktree (`43a58c65`)** | **10/10 PASS** (`0` skipped, `DIRTY_FILES = 0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/release_metrics_43a58c65.json`](release_metrics_43a58c65.json) |
| **TypeScript Pass 1 & 2 (`Auto-Ratchet`)** | Pass 1: `exit 0` · Pass 2: **`1,311 <= 1,311`** (`checkedChangedTsFiles = 61`, `perFileDiffZeroPassed = true`, `0` regression) | [`docs/tsc_ratchet_43a58c65.log`](tsc_ratchet_43a58c65.log) |
| **Full Test Suite** | **`103/103` PASS** (`536 ✅ + 22 ✓ = 558` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **i18n, Parity & Rule 10** | `check:i18n = 0` (`IN_SCOPE 106/106`), `check:locale-parity = 0` (`6,729 × 6`), `check:rule10 = 0` | [`docs/i18n_check.log`](i18n_check.log) · [`docs/locale_parity_check.log`](locale_parity_check.log) · [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **Ngan sach Lean (`leanMatchesDeployExact=true`)** | `AdminApp-D2N1kXFw.js = 257.45 KiB` (du `342.55 KiB`), `th-DULTDiyG.js = 648.50 KiB (< 650 KiB)`, `_worker.js = 8.40 MiB (8,806,763 B)`, `dist = 2,610 files (75.71 MiB)` | [`docs/lean_check.log`](lean_check.log) · [`docs/deploy_all_43a58c65.log`](deploy_all_43a58c65.log) |
| **Deploy 2 Cloudflare Pages & D1 Remote** | `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, D1 `105/105` PASS, Shop `https://5553d279.universal-mall-shop.pages.dev` (`141` uploaded), Admin `https://855054bb.admin-universal-mall.pages.dev` (`141` uploaded) | [`docs/deploy_all_43a58c65.log`](deploy_all_43a58c65.log) |
| **Live Security & Policy Probes (`X-Build-Id=43a58c65`)** | Security Probes **`8/8 PASS`**, Policy Links **`36/36 HTTP 200 OK`**, Sitemap `14/14`, Anti-Fake MOIT sach, `/.well-known/ucp` (`x402_direct=true`, `per_shop_mcp_template` khop), `/llms.txt` du 4 muc moi | [`docs/live_security_probes_43a58c65.log`](live_security_probes_43a58c65.log) · [`docs/live_policy_links_43a58c65.log`](live_policy_links_43a58c65.log) |
| **Live Visual Browser QA (Headless Chrome CDP)** | **`14/14` goc nhin PASS** (`0` consoleErrors, `0` pageErrors, `0` netErrors, `0` brokenImgs, `maxOverflowPx = 0`, `all6HomesHaveH1 = true`, `nonViHomesWithSeedNewsLeak = []`, mo `ProductDetailModal` hien `"Loai giay phep: Ca nhan (Personal) / Doi moi khi loi"`), `4` anh WebP (`35.80–69.88 KiB`) | [`docs/visual_evidence/audit_remediation_16_12/live_visual_recheck_43a58c65.json`](visual_evidence/audit_remediation_16_12/live_visual_recheck_43a58c65.json) |

---

## 5. Commit ID

- Code & Suite `#103`: `59071d57` → `7d603e20` → **`43a58c65`** *(ban phat hanh live da ky xac minh `X-Build-Id = 43a58c65`)*.
- Commit ho so bang chung & bao cao `[skip ci]`: ghi nhan ngay sau khi chay xong 5 cong hau kiem.

---

## 6. Lenh Khoi Phuc (`Rollback`)

Do dot va nay khong tao migration D1 moi (`105/105` khong doi) va khong dung toi du lieu that, hoan tac sach ve ban `02d9c7c2` bang chuoi lenh khong pha huy:

```powershell
git revert --no-edit 43a58c65 7d603e20 59071d57
git push origin main
Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue; Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue; node scripts/deploy-all.mjs
```
