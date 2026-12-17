# Bao Cao Trien Khai Dot 1 Chuan Hoa He Thong AI San Xuat (Buoc 2, 3, 7, 8) — 09/12/2026

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **SHA Ma Nguon Da Trien Khai:** `f8f9844` (`f8f9844de81bc5817a64fce207a2a8d3b48bc6ad`, chuoi 6 commit nguyen tu `4cd525a → f5dd2d7 → 23c1ac2 → 65b72ed → 2fa03c6 → f8f9844`)  
> **Mien San Xuat Live:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (`5994ac8f`, `123` files uploaded) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (`442707f1`, `123` files uploaded)  
> **Pham Vi Bao Toan:** Them 1 migration D1 khong pha vo `0082_ai_observability_and_guardrails_v1` (`schema_migrations = 82/82`, giu nguyen toan bo `7` ban ghi lich su tien-`0082` trong `ai_automation_logs`), `0` goi npm moi, `0` chinh sua `apps/scamer/**` hay bang Scamer, giu nguyen `key_system_master`, Cloudflare Secrets (`GEMINI_API_KEY`, `LANGFUSE_*` tuy chon), `7/7` co Digital OFF & P2P Pilot OFF. Ngoai pham vi Dot 1: RAG/Vectorize (Buoc 4), MCP/Function Calling (Buoc 5), Prompt Caching tuong minh `cachedContent` (Buoc 9), va dinh tuyen da model (Buoc 10).  
> **Phan Bien Doc Lap Ngu Canh Lanh:** 4 vong tai [`docs/cold_review_f8f9844.md`](cold_review_f8f9844.md) — dong sach toan bo 23 diem P0–P2 (`1 P0 / 13 P1 / 9 P2`) va 11 diem LOW (tong 34 diem) → **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 1. Nguyen Nhan Goc Re (`Root Cause`)

1. **Buoc 2 — Chi dan he thong chua tach roi & phan manh phien ban model:**
   - Cac diem goi Gemini (`gemini_ai_service.ts`, `ai-suggest.ts`, `ai-generate-image.ts`, `sponsored_slots_service.ts`) nhoi chung chi dan he thong voi du lieu nguoi dung trong 1 khoi van ban (de bi ghi de vai tro), thieu quy tac tu choi lich su `OUT_OF_SCOPE`, va 2 endpoint Homepage AI van giu cung model cu `gemini-1.5-flash`.
   - Khi kiem tra tren `schema/d1_prod_schema.sql` that cua D1 `47webdanganh`, phat hien loi live ton dong: `gemini_ai_service.ts` truy van `chat_messages WHERE is_hidden = 0` nhung cot `is_hidden` khong ton tai tren D1 live (tin da an luu `{"moderated":true}` trong `metadata_json`), khien `.catch(() => ({ results: [] }))` am tham tra `conversation_history: []` cho AI CSKH.
2. **Buoc 3 — Thieu quan sat token, dau vet (`trace_id`) & ban chup dau vao/dau ra:**
   - Bang `ai_automation_logs` chua luu `trace_id`, `prompt_tokens`, `output_tokens`, `cached_tokens`, `total_tokens`, `input_snapshot`, `output_snapshot`, `guardrail_flags`, `http_status`; Admin chua co giao dien xem token/trace chi tiet va chua co cau noi tuy chon sang Langfuse.
3. **Buoc 7 — Du lieu ben ngoai chua qua lop phong thu Prompt Injection:**
   - Noi dung khach hang/nguoi ban/nha quang cao (tin nhan, tieu de hoi thoai, ten shop, mo ta san pham, tin tai tro, prompt trang chu) di thang vao prompt LLM khong duoc chuan hoa NFKC/loc ky tu an, khong boc the `<untrusted_data>` co lap va khong co co che ngan mach hoac khoa cung `AUTO_APPROVE` khi phat hien tan cong tiem lenh.
4. **Buoc 8 — Thieu khuon JSON cung (`responseSchema`) & chot soat cau tra loi truoc khi toi tay khach:**
   - Phan hoi Gemini chi dua tren mo ta text tu do thay vi `generationConfig.responseSchema` + `thinkingConfig: { thinkingBudget: 0 }` + bo kiem dinh runtime; chua co lop hau kiem tat dinh chan ro bi mat/system prompt, link gia mao ngoai san, SDT/email/STK ngan hang/so the, loi hua hoan tien/ma giam gia trai phep va ma don ao (`ORD-`/`CGM-`/`UTL-`).

---

## 2. File Da Sua Doi & Tao Moi (`29` Tep Code/Test Trong `3292e2d..f8f9844` + Ban Chup Schema & Tai Lieu Phat Hanh)

- **Tep tao moi (`4` tep loi):**
  - `functions/migrations/0082_ai_observability_and_guardrails_v1.sql` — 9 cot quan sat + chi muc `idx_ai_logs_trace_id` + ghi nhan `schema_migrations`.
  - `functions/services/ai_guardrails_service.ts` — Bo chuan hoa NFKC/zero-width/soft-hyphen/tag, phat hien Prompt Injection 5 nhom VI+EN, `wrapUntrustedData`, `SUPPORT_CSKH`/`PRODUCT_MOD`/`HOMEPAGE_SUGGEST`/`SPONSORED_AD` `responseSchema`, validator runtime, `inspectAndGuardSupportReply` (URL-truoc-PII, chong duong tinh gia tieng Viet), `inspectHomepageOutputText`, `redactSensitiveTraceText`, va cau noi Langfuse HTTPS/SSRF-safe `sendLangfuseTraceIfConfigured`.
  - `src/admin/components/AiTraceLogsModal.tsx` — Hop thoai Top Layer `<AccessibleModalShell>`, `table-fixed w-full` (`0px` tran ngang `1366×768`), lop sang/toi tuong minh, KPI theo module, `AbortController` + bo dem tuan tu chong race, va khung soi trace tien/hau `0082`.
  - `scripts/tests/test_ai_production_guardrails_wave1.ts` — **Suite `#63`** (`57/57` assertions tren `node:sqlite` + `schema/d1_prod_schema.sql` that).
- **Backend AI, D1 & Endpoints (`16` tep):**
  - `functions/services/gemini_ai_service.ts`, `functions/services/d1_service.ts`, `functions/services/sponsored_slots_service.ts`, `scripts/verify-and-apply-d1-migrations.mjs`.
  - `functions/api/admin/ai/{logs,config}.ts`, `functions/api/admin/messages/[id]/ai-draft.ts`, `functions/api/admin/seller-products/{[id]/ai-review,ai-scan-pending}.ts`, `functions/api/admin/homepage-sections/{ai-suggest,ai-generate-image}.ts`, `functions/api/messages/_router.ts`, `functions/api/seller/products/{index,[id]}.ts`.
- **Frontend Admin, 6 Ngon Ngu & Suite Hoi Quy (`9` tep):**
  - `src/admin/modules/{MessagesModule,SellerModerationModule}.tsx`, `src/locales/{vi,en,zh,lo,th,ru}.json` (`+27` khoa doi xung `aiAutomation.*`: `5,361 → 5,388`), `package.json`, `scripts/tests/{test_storefront_6_languages,test_post_55979bb_full_closure}.ts`.
- **Cap nhat sau trien khai D1 (`0` thay doi ma nguon runtime da deploy):**
  - `schema/d1_prod_schema.sql` (re-export tu live D1 `47webdanganh` hau `0082`: `150` bang, `253` chi muc), tuong thich hoa nang cap tien/hau `0082` trong `scripts/tests/test_ai_production_guardrails_wave1.ts` (`57/57 PASS`, `0` loi TS).

---

## 3. Kiem Thu Da Chay (`Tests Executed`)

1. **Phan bien doc lap ngu canh lanh (`4` vong):** `4cd525a` → `f5dd2d7` → `23c1ac2` → `65b72ed` (`SIGN_OFF: PASS`) tai [`docs/cold_review_f8f9844.md`](cold_review_f8f9844.md), dem tong bang may qua `node scripts/check-release-report-integrity.mjs --summary docs/cold_review_f8f9844.md`.
2. **10-Gate Clean-Worktree Verification tren `f8f9844` (`Build-Once`):**
   `node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch> --export-dist dist --manifest-out <scratch>/manifest_f8f9844.json` → [`docs/release_verification_summary.json`](release_verification_summary.json).
3. **Trien khai Dong Thoi 2 Trang Pages & Nang Cap D1 `0082`:**
   `cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest_f8f9844.json --log-file docs/deploy_all_f8f9844.log"` + `node scripts/extract-release-metrics.mjs f8f9844 --write --require-exact` → [`docs/deploy_all_f8f9844.log`](deploy_all_f8f9844.log), [`docs/release_metrics_f8f9844.json`](release_metrics_f8f9844.json).
4. **Kiem Chung Live HTTP, Bao Mat & Trinh Duyet Thuc (`1366×768`, chi doc):**
   - `node scripts/verify-pages-release.mjs f8f9844 --log-file docs/verify_pages_release_f8f9844.log` → [`docs/verify_pages_release_f8f9844.log`](verify_pages_release_f8f9844.log).
   - `node scripts/run-live-security-probes.mjs f8f9844` → [`docs/live_security_probes_f8f9844.log`](live_security_probes_f8f9844.log).
   - Kiem thu truc quan trinh duyet chi doc (doi chieu `BROWSER_HOST_FACTS`) tren `/`, `/en/`, `/admin#/dashboard` va `/admin#/marketplace` (`AiTraceLogsModal` + soi chi tiet ban ghi tien-`0082`) → [`docs/browser_qa_f8f9844.log`](browser_qa_f8f9844.log) & [`docs/visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp`](visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp).
   - Re-export `schema/d1_prod_schema.sql` (`npm run schema:export-d1`) va chay lai Suite `#63` (`57/57 PASS`, `0` loi TS) + `check:utf8-logs` + `check:report-integrity` + `check:guardrails` + `check:rule10`.

---

## 4. Ket Qua Thuc Te Do Duoc (`Verified Proof`)

> Moi so lieu duoi day duoc trich nguyen van tu [`docs/release_metrics_f8f9844.json`](release_metrics_f8f9844.json) va cac tep log UTF-8 da commit trong `docs/`.

### A. 10 Cong Kiem Chung Clean-Worktree (`DIRTY_FILES=0`, `10/10` PASS, `0` skipped)
- **Pass 1 (`tsc_check_success.log`):** `PASS1_EXIT=0` (`0` loi).
- **Pass 2 (`tsc_full_check.log`):** **`1,564`** loi (`<= 1,565`, `delta = -37` so voi moc cung `1,601`, `diffBaseSha = "80969b7"`, `checkedChangedTsFiles = 20`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`, `ai-generate-image.ts` giam `1 → 0`, `canRatchetDown = true`).
- **Rule 10 (`rule10_secrets_check.log`):** `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0`.
- **i18n (`i18n_check.log`):** `I18N_EXIT=0` (`77/77` tep, `5,388/5,388` khoa, `0` chuoi tieng Viet ghi cung).
- **Locale Parity (`locale_parity_check.log`):** `LOCALE_PARITY_EXIT=0` (`5,388/5,388` khoa la tren ca `6/6` ngon ngu `vi, en, zh, lo, th, ru`).
- **Lean Guard & Bang Byte 8 Chunk (`lean_check.log`, `leanMatchesDeployExact = true`):**

| Chunk | Ten Tep Da Build | Kich Thuoc (Bytes) | Kich Thuoc (KiB) | SHA-256 (16 ky tu dau) |
| :--- | :--- | ---: | ---: | :--- |
| `index` | `index-6jyRegTo.js` | `162,039` | `158.24` | `a7fd286575990352` |
| `AdminApp` | `AdminApp-DVuwvUBw.js` | `257,250` | `251.22` | `e2e9a4a72a421461` *(du `348.78 KiB` / `357,150 B` < 600 KiB)* |
| `locale-vi` | `locale-vi-52xQE0Ax.js` | `307,801` | `300.59` | `6dd6ff4a5d0f7102` |
| `locale-en` | `locale-en-CJxTchBO.js` | `257,417` | `251.38` | `1e96fab38dfc8a05` |
| `zh` | `zh-CNQGv-W_.js` | `254,145` | `248.19` | `07baafa8fe92294a` |
| `lo` | `lo-C6SI3mba.js` | `519,141` | `506.97` | `479825fefca7bd9a` |
| `th` | `th-CDv1Pmfg.js` | `543,968` | `531.22` | `a31b8727f3ec1e3f` |
| `ru` | `ru-DrDDNPYr.js` | `452,416` | `441.81` | `ccd0c2ba6eaed6f3` |
| `_worker.js` | `dist/_worker.js` | `7,950,409` | `7.58 MiB` | `903e8172ecb68c59` *(<= 10 MiB)* |
| `dist/` | `2,588` files | `77,231,216` | `73.65 MiB` | Manifest `91f134da08a87f68` *(<= 85 MiB)* |

- **Toan bo Bo Kiem Thu (`test_suite_full.log`):** **`63/63`** suites PASS (`306` `✅` + `22` `✓` = `328` pass markers, `0` failed; bo sung Suite `#63` dat `57/57` sau khi dong bo snapshot schema hau `0082`).
- **Cart Risk Browser (`cart_risk_browser.log`):** PASS.
- **Report Integrity (`report_integrity_check.log`):** PASS (`exitCode = 0`).
- **UTF-8 Log Guard (`utf8_log_guard.log`):** PASS (`11/11` scratch, `122/122` docs khi deploy).

### B. Trien Khai D1 `82/82`, Dual-Pages Live, Live Security Probes & Trinh Duyet Thuc
- **Deploy (`docs/deploy_all_f8f9844.log`):** `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,588/2,588` tep, `digest=91f134da08a87f68...`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=82`, `has_0082=true`, `ai_0082_cols=true`, `ai_trace_idx=true`), Shop `5994ac8f` (`123` files), Admin `442707f1` (`123` files), `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Health & Headers (`docs/verify_pages_release_f8f9844.log`):** `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=f8f9844` tren ca 2 mien, `shop_d1_ms: 7–11 ms` (`[9,8,8,7,11]`), `admin_d1_ms: 7–11 ms` (`[7,8,9,11,10]`), `/api/health` & Queue worker `200 OK`.
- **Live HTTP Security Probes (`docs/live_security_probes_f8f9844.log`):** live probes PASS `8/8` (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=f8f9844`, `ADMIN_X_BUILD_ID=f8f9844`, `LIVE_SECURITY_PROBES_EXIT=0`).
- **Trinh Duyet Thuc `1366×768` (`docs/browser_qa_f8f9844.log`, xac nhan qua `BROWSER_HOST_FACTS`):**
  - `/` (`200`, `lang="vi"`), `/en/` (`200`, `lang="en"`), `/admin#/dashboard` (`200`) deu dat `overflowPx <= 0`, `0` anh vo, `0` loi console.
  - `/admin#/marketplace` → Tab `"San Pham (2)"` → nut `"Soi Trace & Token"` mo `<AiTraceLogsModal>`: `GET /api/admin/ai/logs?module=PRODUCT_MOD&limit=50` tra `200 OK` (`6` ban ghi `PRODUCT_MOD` lich su tien-`0082`, KPI `6` luot goi / `0` token / `2 ms` / `0` chan); bam `"Soi"` tren `ailog_1796407918883_oaoab` goi `GET /api/admin/ai/logs?id=ailog_1796407918883_oaoab` tra `200 OK`, hien thi sach khong crash (`modal 1022.4px`, `table 973.6px` trong khung `1366px`, `0px` tran ngang, `0` anh vo, `0` loi console). Anh bang chung WebP (`45,178 B` / `44.12 KiB`): [`docs/visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp`](visual_evidence/ai_dot1_09_12/live_f8f9844_admin_ai_trace_modal_1366x768.webp).
- **Ghi chu gioi han moi truong live:** Luong goi that Gemini/Langfuse dau-cuoi phu thuoc bien bi mat Cloudflare (`GEMINI_API_KEY`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` — chua kich hoat tu dong do giu nguyen Cloudflare Secrets theo pham vi); toan bo contract REST Gemini (`system_instruction`, `responseSchema`, `thinkingBudget: 0`, `usageMetadata`), guardrails dau vao/dau ra va Langfuse REST bridge da duoc kiem chung day du bang mock HTTP & `node:sqlite` tren ban chup schema D1 that trong Suite `#63` (`57/57 PASS`).

---

## 5. Commit ID

- **Production Deployed SHA:** `f8f9844` (`f8f9844de81bc5817a64fce207a2a8d3b48bc6ad`)
  - `4cd525a` — `feat(ai): harden Gemini stack Wave 1 (Steps 2,3,7,8: system_instruction, D1/Langfuse trace, injection & output guardrails, 0082)`
  - `f5dd2d7` — `fix(ai): close all Round 1 audit findings (0082 index order, UI races, secret/URL/injection guardrails, Langfuse SSRF/drain, thinkingBudget, Suite #63)`
  - `23c1ac2` — `fix(ai): close all Round 2 audit findings (VI false-positive guardrails, URL-before-PII order, IPv6 SSRF, draft abort)`
  - `65b72ed` — `fix(ai): close Round 3 edge cases (capitalized promo code, non-ASCII VND boundary, HYBRID allowlist ad log)`
  - `2fa03c6` — `test(i18n): update Suite #61 6-locale parity floor to >= 5,388 leaf keys matching vi`
  - `f8f9844` — `test(release): align Suite #62 baselineSha check with ratcheted tsc-baseline.json`

---

## 6. Lenh Khoi Phuc (`Rollback`)

Migration `0082` chi bo sung `9` cot nullable/default va `1` chi muc doc nen tuong thich nguoc 100% voi ban truoc (`80969b7`) ma khong can ha schema D1:

```bash
git revert --no-commit 4cd525a..f8f9844
git commit -m "revert(ai): rollback Wave 1 AI guardrails & observability to 80969b7"
# Sau do build-once va trien khai lai 2 du an Cloudflare Pages qua scripts/deploy-all.mjs
```
