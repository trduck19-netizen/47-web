# Bao Cao Trien Khai: De Trang Chinh Sach Gian Hang Chua Cai Dat (`0110`), Mobile `My Store`, O Hero Sao Chep Nhanh Huong Dan AI & Trang Tinh Nang Toan San (`16/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Pham vi thuc hien:** 4 hang muc theo ke hoach da duyet (`plan_store_policies_mystore_ai_guide_16_12.md`):
  1. De trang hoan toan 3 muc chinh sach gian hang (`Cam Ket Bao Hanh`, `Chinh Sach Hoan Tien`, `Bao Chung Thanh Toan San`) khi chu shop chua cai dat + bo sung cot tuy chon `sellers.payment_guarantee_policy` (**Migration D1 `0110`**).
  2. Doi vi tri nut `Gio hang` tren thanh dieu huong day Mobile (`< 640px`) thanh **`My Store`** (tieng Anh) / **`Shop cua toi`** (tieng Viet) va doi xung du 6 ngon ngu, mo thang Kenh Nguoi Ban.
  3. Thay o xanh `KHO MA SO 0S / Giao Ma 0s & Bao Hanh` bang o gioi thieu gon + duong dan `/llms.txt` + nut sao chep nhanh 1 cham cau lenh/duong dan cho AI (giu nguyen khung kich thuoc cu tren Desktop & Mobile).
  4. Trien khai trang **Gioi Thieu Toan Bo Tinh Nang San & Huong Dan Ket Noi AI** (`/features`, `/vi/tinh-nang-san`, `/ai-guide`) du 6 ngon ngu + nang cap `GET /llms.txt` & `/sitemap.xml`.
- **Commit phat hanh:** **`d3cacf96`** (`1` migration D1 moi `0110` → **`110/110`**, `0` thu vien `npm` moi, `0` binding Cloudflare tra phi theo Rule 15 [`$0`], giu nguyen `ALL_SELLER_TABS.length === 17`, `src/App.tsx = 1,495 <= 1,500` dong, `functions/_worker.ts <= 3,600` dong, `+0 B` tren `src/locales/*.json`, va `Pine Game Store` nguyen ven `ACTIVE`).
- **So lieu chuan hoa:** [`docs/release_metrics_d3cacf96.json`](release_metrics_d3cacf96.json) · [`docs/release_verification_summary.json`](release_verification_summary.json).

---

## 1. Nguyen Nhan Goc Re (Root Cause)

1. **Tu dien van ban mac dinh cho 3 chinh sach gian hang (`PublicStoreView.tsx`, `SellerStorefrontStudio.tsx`, `SellerCenterView.tsx`)**:
   - Khi chu gian hang chua thiet lap chinh sach (`warranty_policy = ""`, `refund_policy = ""`), giao dien tu chen noi dung mac dinh (`Bao hanh 24H 1 doi 1...`, `Hoan 100% Core...`, `Giao ma tu dong 0 giay va giu tien bao ve...`), va bang `sellers` chua co cot `payment_guarantee_policy` de chu shop tu cau hinh hoac bo trong muc thu 3.
2. **Trung nut Gio hang tren Mobile & o Hero phu chua phuc vu ket noi AI (`UniversalMallView.tsx`)**:
   - Thanh dieu huong day Mobile lap lai nut Gio hang von da co tren thanh dau trang thay vi mo truc tiep Kenh Nguoi Ban (`My Store`); con o xanh canh banner chinh chi lap thong diep loi tat ben duoi thay vi cho khach chep nhanh lien ket/cau lenh `/llms.txt` de AI ca nhan hieu toan bo san va huong dan ket noi MCP.
3. **Thieu trang tong hop tinh nang san danh cho ca nguoi dung & tro ly AI (`PlatformFeaturesView.tsx`, `agent_protocol_routes.ts`)**:
   - San chua co trang tong quan chuyen biet gom du 15 nhom tinh nang (Nguoi mua, Nguoi ban, AI & MCP, Thanh toan & Bao mat) cung huong dan 3 buoc gan AI quan ly tai khoan va ban `/llms.txt` huong dan truc tiep cho AI.

---

## 2. Danh Sach Tep Da Sua / Tao Moi (`26` tep trong commit `d3cacf96`)

- **Migration D1 `0110` & Backend (`7` tep):**
  - `functions/migrations/0110_seller_payment_guarantee_policy_v1.sql` *(moi)* — `ALTER TABLE sellers ADD COLUMN payment_guarantee_policy TEXT;`.
  - `schema/d1_prod_schema.sql` & `scripts/verify-and-apply-d1-migrations.mjs` — dong bo Bo 3 D1 (`110/110`, idempotent check `pgp_0110_col`).
  - `functions/api/seller/index.ts` & `functions/api/stores/[slug]/index.ts` — nhan/luu/tra `payment_guarantee_policy` (cho phep chuoi rong `""`, khong tu dien mac dinh, co fallback `SELECT` tuong thich fixture cu).
  - `functions/routes/agent_protocol_routes.ts` — nang cap `GET /llms.txt` voi muc `Instructions for AI Assistants`, danh sach tinh nang Nguoi mua/Nguoi ban, quy trinh ket noi MCP (`/api/mcp/buyer`, `/api/mcp/seller`), mau khoa an toan `wcg_ai_usr_CHANGE_ME`/`wcg_sk_CHANGE_ME` va lien ket `/en/features`, `/vi/tinh-nang-san`.
  - `functions/routes/sitemap_routes.ts` — bo sung `/features` va `/vi/tinh-nang-san` vao `/sitemap.xml`.
- **Storefront, Seller UI & Routing (`7` tep):**
  - `src/components/seller/PublicStoreView.tsx`, `SellerStorefrontStudio.tsx`, `SellerCenterView.tsx` — de trang tuyet doi 3 o chinh sach & tab `Ho So & Chinh Sach` khi chua cau hinh, bo sung o cau hinh muc thu 3 trong Seller Studio/Center.
  - `src/components/mall/UniversalMallView.tsx` — doi o #3 Mobile Bottom Nav sang `<a href={getSellerPortalHref(language)} data-testid="mobile-nav-my-store">` (`min-h-[48px]`, `leading-tight pb-0.5`), thay o xanh Hero trong dung khung kich thuoc cu thanh `hero-ai-connect-banner` kem nut sao chep 1 cham `hero-ai-copy-btn` (khong disable khi copied, doi icon `Copy → Check`, `<span role="status">` ben ngoai nut, `legacyCopy` fallback + `\u00A0` dedupe), gan nhanh lazy `platform-features` va breadcrumb.
  - `src/components/showcase/PlatformFeaturesView.tsx` *(moi, lazy-loaded)* — trang tinh nang toan san: hop Copy AI Prompt + `/llms.txt`, 15 the tinh nang loc 5 nhom vai tro (`Tat ca | Nguoi mua | Nguoi ban | AI & MCP | Bao mat`), cam nang 3 buoc ket noi Buyer/Seller MCP kem JSON mau, CTA mo gian hang/tai khoan.
  - `src/App.tsx` (`1,495 <= 1,500` dong) & `src/utils/appRoutingHelpers.ts` — dang ky tuyen `/features`, `/tinh-nang-san`, `/ai-guide` (du tien to 6 ngon ngu).
- **12 Goi Locale 6 Ngon Ngu (`+0 B` trong `src/locales/*.json`), i18n Guard & Test (`15` tep):**
  - `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` (+80 khoa doi xung) & `src/locales/packs/seller-{vi,en,zh,th,lo,ru}.json` (+4 khoa doi xung).
  - `scripts/check-hardcoded-i18n.cjs` — dang ky `PlatformFeaturesView.tsx` vao `IN_SCOPE_UI_FILES` & `STRICT_NO_TERNARY_FILES` (`188/188`).
  - `scripts/tests/test_store_policies_mystore_ai_guide.ts` *(moi — **Suite `#111`**, `7/7 PASS`)*, `scripts/tests/test_digital_subsections_en_default_geo_ip.ts` (`Suite #78`, `5/5 PASS`), `package.json`.

---

## 3. Kiem Thu Da Chay & Bang Chung Trong Repo (UTF-8)

| Cong kiem chung | Ket qua thuc te (`d3cacf96`) | Tep bang chung trong repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** (`DIRTY_FILES=0`) | **`10/10 PASS`**, `0` skipped | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | Pass 1: `0`; Pass 2: **`1,222 <= 1,224`** (`perFileDiffZeroPassed=true`, `210` files) | [`docs/tsc_ratchet_d3cacf96.log`](tsc_ratchet_d3cacf96.log) |
| **Toan bo bo kiem thu tu dong** | **`111/111` suites PASS** (`561 ✅ + 22 ✓ = 583` markers, `0` fail; Suite `#111` `7/7`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Rule 10 Secrets / i18n / Parity / Hooks** | `rule10=0`, `i18n=0/0` (`188/188`, `210/210`), `parity=0` (`6,729 × 6` + `6 × 6` packs), `hooks=0` | [`docs/i18n_check.log`](i18n_check.log) · [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| **Lean Budget & Exact Artifact Match** | `index=185.61 KiB`, `AdminApp=237.05 KiB`, `th-CaTs5ft3.js=648.49 KiB (< 650)`, `_worker.js=7.20 MiB (<= 8.20)`, **`leanMatchesDeployExact=true`** | [`docs/release_metrics_d3cacf96.json`](release_metrics_d3cacf96.json) |
| **D1 `0110` Remote & Dual Cloudflare Pages Deploy** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE/POST=0`, **`D1 110/110`** (`has_0110=true`, `pgp_0110_col=true`), Shop `13c39f51` (`159`), Admin `1720c3e9` (`159`) | [`docs/deploy_all_d3cacf96.log`](deploy_all_d3cacf96.log) |
| **Live Security, Policy & Feature Probes (`X-Build-Id=d3cacf96`)** | Security **`8/8 PASS`**, Policy **`36/36 HTTP 200`**, `/api/health` `200`, `minhgu-a33adb` `3/3` chinh sach `""`, `/llms.txt` `200` (`7,188 B`), `/sitemap.xml` co `/features` & `/vi/tinh-nang-san`, `Pine Game Store` **`ACTIVE`** | [`docs/live_security_probes_d3cacf96.log`](live_security_probes_d3cacf96.log) · [`docs/live_policy_links_d3cacf96.log`](live_policy_links_d3cacf96.log) |
| **Live Visual QA (Headless Chrome CDP fallback `GEMINI.md §1`)** | **`7/7 PASS`** (Desktop `1366×768` & Mobile `390×844` tren `/vi/gian-hang/minhgu-a33adb`, `/`, `/en/`, `/vi/tinh-nang-san`, `/en/features`: `0` console/net/overflow/brokenImg/glyph, `copyCheck=true`, `cards=15`, F5 giu trang thai) + **`VISUAL_INSPECTION: PASS`** (`7/7` WebP `53.8–99.5 KiB <= 350 KB`) | [`docs/visual_qa_d3cacf96.log`](visual_qa_d3cacf96.log) · [`docs/visual_evidence/policies_mystore_ai_guide_16_12/`](visual_evidence/policies_mystore_ai_guide_16_12/) |

> **Ghi chu minh bach (`GEMINI.md §1`):** Phien hien tai chua ket noi truc tiep MCP `chrome-devtools`, nen kiem thu truc quan trinh duyet da su dung **Headless Chrome CDP** truc tiep tren ban live `d3cacf96` (Desktop `1366×768` & Mobile `390×844`, VI & EN, bam chuot that len nut Copy & tai lai `F5`) ket hop tham dinh pixel doc lap boi subagent `research` tren toan bo `7/7` anh WebP (`VISUAL_INSPECTION: PASS`). Ghi nhan them 1 diem danh bong nho khong chan phat hanh: tren Mobile `/en/features`, khung cau lenh monospace dang dung `break-all` nen ngat giua tu tieng Anh ngan (`break-words` se gon mat hon o dot tinh chinh sau).

---

## 4. Ket Qua Thuc Te Tren Production

- **Client Storefront:** `https://universal-mall-shop.pages.dev` (deployment `https://13c39f51.universal-mall-shop.pages.dev`, `X-Build-Id: d3cacf96`, `/api/health` `200 OK`).
- **Admin Console:** `https://admin-universal-mall.pages.dev` (deployment `https://1720c3e9.admin-universal-mall.pages.dev`, `X-Build-Id: d3cacf96`, `/api/health` `200 OK`).
- **Kiem chung thuc te tung hang muc live:**
  1. `GET /api/stores/minhgu-a33adb` tra `warranty_policy: ""`, `refund_policy: ""`, `payment_guarantee_policy: ""`; mo `/vi/gian-hang/minhgu-a33adb` (`1366×768`) va chuyen sang tab `Ho So & Chinh Sach` xac nhan ca 3 o chinh sach de trang hoan toan, khong tu dien noi dung mau.
  2. Tren Mobile `390×844`: o #3 thanh day hien thi **`Shop cua toi`** (`href="/vi/seller"`, `48px` touch target) tren `/` va **`My Store`** (`href="/seller"`) tren `/en/`, icon Gio hang van giu nguyen o thanh tren.
  3. Tren ca Desktop (`368×125 | 368×125`) va Mobile (`185×100 | 185×100`), o xanh AI Quick-Connect nam gon khit khung o cu ngang hang `MO SHOP 0D`, bam nut sao chep doi icon `Check` muot (`disabled=false`) ma khong dieu huong nham.
  4. Mo `/vi/tinh-nang-san` va `/en/features` hien thi day du 15 the tinh nang, 5 tab loc vai tro, hop sao chep cau lenh AI, huong dan 3 buoc Buyer/Seller MCP, `GET /llms.txt` (`200 OK`, `7,188 B`) & `/sitemap.xml` cap nhat day du, `Pine Game Store` nguyen ven `ACTIVE`.

---

## 5. Commit ID & Khoi Phuc (`Rollback`)

- **Code commits:**
  - `d3cacf96` (`d3cacf96112a2c36f62f3239a7c6237320ecd056`) — De trang 3 chinh sach gian hang (`0110`), Mobile `My Store`, o Hero AI Copy & trang `/features` + `/llms.txt`.
  - `c5c655ed` — Nang cap mau cau sao chep thanh **Self-Contained AI Playbook Prompt** du 6 ngon ngu (hoat dong 100% ca tren app AI khong tu mo URL nhu Gemini Mobile) + mo tuong minh 6 bot AI trong `public/robots.txt` + mo rong Suite `#111` (`8/8 PASS`).
  - `7ee4fc42` (`7ee4fc428dc1a2f59fb5c703ba615852791e73ce`) — Co dinh `wordBreak: 'normal', overflowWrap: 'anywhere'` tren `<pre>` cua `PlatformFeaturesView.tsx` (het ngat giua tu tieng Anh/Viet tren Mobile `390×844` do `.font-mono { word-break: break-all }`).
- **Kiem chung ban nang cap cuoi `7ee4fc42`:**
  - 10-Gate Clean-Worktree: **`10/10 PASS`** (`111/111` suites, `tscPass2=1,222 <= 1,224`, `th-CaTs5ft3.js=648.49 KiB`, `_worker.js=7.20 MiB`, **`leanMatchesDeployExact=true`** — [`docs/release_metrics_7ee4fc42.json`](release_metrics_7ee4fc42.json), [`docs/tsc_ratchet_7ee4fc42.log`](tsc_ratchet_7ee4fc42.log)).
  - Dual Pages Deploy & Live Probes: `DEPLOY_ALL_EXIT=0` (Shop `https://002519e9.universal-mall-shop.pages.dev`, Admin `https://da85a6b8.admin-universal-mall.pages.dev`, `X-Build-Id=7ee4fc42` — [`docs/deploy_all_7ee4fc42.log`](deploy_all_7ee4fc42.log)), Security **`8/8 PASS`** ([`docs/live_security_probes_7ee4fc42.log`](live_security_probes_7ee4fc42.log)), Policy **`36/36 HTTP 200`** ([`docs/live_policy_links_7ee4fc42.log`](live_policy_links_7ee4fc42.log)), `robots.txt` (`974 B`) mo tuong minh `6` bot AI & `/llms.txt`.
  - Live Clipboard & Visual QA ([`docs/visual_qa_7ee4fc42.log`](visual_qa_7ee4fc42.log)): **`3/3 PASS`** (`mobile_home_vi_clipboard`: sao chep thuc te `2.544` ky tu du `BAN TOM TAT CHINH THUC`, `https://universal-mall-shop.pages.dev/api/mcp/buyer`, `/api/mcp/seller`, `X-Device-Id`, `0` placeholder sot; `features_desktop_vi_7ee4fc42.webp` `90.2 KiB` & `features_mobile_en_7ee4fc42.webp` `94.9 KiB`: `preH=224px`, `wordBreak=normal`, `overflowWrap=anywhere`, `0px` overflow) + **`VISUAL_INSPECTION: PASS`**.
- **Lenh khoi phuc an toan (`Zero Destructive Git`):**
  ```bash
  git revert --no-commit 7ee4fc42 c5c655ed d3cacf96
  git commit -m "revert: rollback blank store policies, mobile My Store nav & Platform Features AI guide"
  # Cot sellers.payment_guarantee_policy (Migration 0110) mang tinh cong them an toan, khong can xoa cot D1;
  # Deploy lai bang goi sach da kiem chung hoac Rollback deployment tren Cloudflare Pages ve ban 6428232d.
  ```
