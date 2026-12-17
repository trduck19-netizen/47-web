# Bao Cao Trien Khai Dot 2 Chuan Hoa He Thong AI San Xuat (Cac Buoc 4, 5, 9, 10) — Universal Mall (`802e12b`, 09/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Chuoi commit code/test/schema**: `7ce6e39` → `b0ffc18` → `d955d09` → `e9d1e0e` → **`802e12b`** (`HEAD` phat hanh da trien khai live tren ca `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`, hoan thien **10/10 tieu chi AI Production** tren Universal Mall).
> **Bang chung dem may & kiem chung**: [`docs/release_metrics_802e12b.json`](release_metrics_802e12b.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_802e12b.md`](cold_review_802e12b.md) · [`docs/deploy_all_802e12b.log`](deploy_all_802e12b.log) · [`docs/ai_kb_sync_802e12b.log`](ai_kb_sync_802e12b.log) · [`docs/verify_pages_release_802e12b.log`](verify_pages_release_802e12b.log) · [`docs/live_security_probes_802e12b.log`](live_security_probes_802e12b.log) · [`docs/ai_knowledge_live_probe_802e12b.log`](ai_knowledge_live_probe_802e12b.log) · [`docs/browser_qa_802e12b.log`](browser_qa_802e12b.log).

---

## 1. Muc Tieu, Nguyen Nhan Goc Re & Pham Vi Khong Cham (Non-Goals)

Sau Dot 1 (`f8f9844`, hoan thien Buoc 2, 3, 7, 8 — dat 6/10 tieu chi), he thong AI Universal Mall con 4 khoang trong cuoi de hoan thien **10/10 tieu chi AI Production**:
1. **Buoc 4 — RAG Kho Chinh Sach & FAQ (D1 `ai_knowledge_chunks`)**: AI CSKH truoc do chi co vai dong quy tac cung trong system prompt, chua tra cuu duoc 97 muc chinh sach/dieu khoan/FAQ chinh thuc kem duong dan trich dan chinh xac, dong thoi khong duoc phep import truc tiep tep du lieu phap ly nang vao `_worker.js` (tranh vi pham Lean Step 6).
2. **Buoc 5 & Buoc 6 — Function Calling Co Kiem Quyen (Zero IDOR)**: AI CSKH chi doc 5 don gan nhat tinh, khong the tra don cu hon, khong kiem tra duoc ton kho `AUTO_VAULT` thuc te, khong xem lich su Vi Core / cong no gian hang, va chua co cong cu tao phieu chuyen Admin tham dinh thu cong (human-in-the-loop).
3. **Buoc 9 — Context Caching (Tiet Kiem Token & An Toan Billing)**: Can toi uu tien to tinh bat bien cho **Implicit Caching mien phi (`$0`)** bat mac dinh, dong thoi bo sung cong tac **Explicit `cachedContents` tat mac dinh (`explicit_context_cache_enabled = false`)** de tranh phat sinh phi luu tru Paid Tier ngoai y muon.
4. **Buoc 10 — Dinh Tuyen Da Model Theo Do Kho & Nang Cap Gemini 3.x**: Model `gemini-2.5-flash` da chinh thuc ngung ho tro (01/12/2026); can nang cap len 2 tang **`gemini-3.5-flash-lite`** (`LITE`, `thinkingLevel: minimal/low`, bo `temperature`) + **`gemini-3.6-flash`** (`STRONG`, `thinkingLevel: low/medium`, nang cap tu dong 1 lan `LITE → STRONG` khi do tin cay thap) + **`gemini-2.5-flash-lite`** (`FALLBACK`).

**Pham vi giu nguyen tuyet doi (Non-Goals)**:
- `0` cong cu AI ghi du lieu tai chinh (khong tu hoan tien, khong cong/tru vi, khong mo khoa shop).
- `0` goi npm ben thu ba moi, `0` bang ao FTS5 lam phinh `schema/d1_prod_schema.sql`, `0` chinh sua `apps/scamer/**`.
- Giu nguyen `explicit_context_cache_enabled: false` (TAT mac dinh), giu nguyen `key_system_master`, Cloudflare Secrets, `7/7` co Digital OFF, P2P Pilot OFF va toan bo ban ghi lich su tien-`0082`/`0083` trong `ai_automation_logs`.

---

## 2. Chi Tiet Thay Doi Da Trien Khai

### 2.1. Migration D1 `0083` & Ban Chup Schema SSOT (`151` bang)
- [`functions/migrations/0083_ai_rag_tools_cache_routing_v2.sql`](../functions/migrations/0083_ai_rag_tools_cache_routing_v2.sql), [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs):
  - Tao bang thuong `ai_knowledge_chunks` (`17` cot) + chi muc `idx_ai_kb_active_doc`.
  - Bo sung 4 cot quan sat cho `ai_automation_logs` (`routing_tier`, `tools_used`, `rag_sources`, `cache_mode`) + chi muc `idx_ai_logs_routing_tier` (khoi tao strictly sau `ALTER TABLE`), ghi ban ghi `0083_ai_rag_tools_cache_routing_v2` vao `schema_migrations(id)` (`83/83`).
  - Xuat lai [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) tu live D1 `47webdanganh`: `151` bang, `255` chi muc (`117,132` bytes).

### 2.2. Buoc 4 — RAG D1, Dong Bo Ngoai Tuyen `97` Doan & Endpoint `/api/admin/ai/knowledge`
- [`functions/services/ai_knowledge_service.ts`](../functions/services/ai_knowledge_service.ts): Chuan hoa tieng Viet (`NFKD`, `d → d`), dong nghia song ngu VI/EN, cham diem lai BM25 + `titleTokenSet` doi xung (`allowSubstring` chi cho tu `>= 4` ky tu), cache theo isolate vo hieu hoa qua `wcg_ai_kb_epoch_v1`, bo du phong gon `< 6 KB`, phong thu dau doc KB (quet ca 6 truong gom `section_code`/`keywords_ascii`, chan moi muc `injCheck.detected`), khoa duong dan noi bo tuong doi (`/chinh-sach-...`) va tach quyen so huu `is_custom` (`POST` `409` neu trung, `PUT` `404` neu thieu va giu nguyen `is_custom`).
- [`functions/api/admin/ai/knowledge.ts`](../functions/api/admin/ai/knowledge.ts) & [`functions/_worker.ts`](../functions/_worker.ts): Mo tuyen `/api/admin/ai/knowledge` (`OPTIONS/GET/POST/PUT/DELETE`, bao ve boi `AI_AUTOMATION_MANAGE`) ho tro `?test_query=` xem truoc truy xuat RAG truc tiep.
- [`scripts/sync-ai-knowledge-to-d1.mjs`](../scripts/sync-ai-knowledge-to-d1.mjs): Trich xuat ngoai tuyen `97` doan chinh sach & FAQ song ngu tu 5 tep nguon `src/data/*` (giu `0` import tinh trong `_worker.js`), chuan hoa chuoi tranh duong tinh gia Step 8 (`0/97` canh bao PII/Secret), chia batch 25 dong (`5` batch, `300,302` bytes) va bao toan ban chinh sua Admin (`WHERE is_custom = 0 AND updated_by = 'sync-script'`).

### 2.3. Buoc 5 & 6 — 5 Cong Cu Function Calling Kiem Quyen May Chu
- [`functions/services/ai_tools_service.ts`](../functions/services/ai_tools_service.ts): Khai bao & thuc thi 5 cong cu bi khoa danh tinh tu `AiToolExecutionContext` (khong bao gio nhan `member_id`/`seller_id` tu LLM):
  1. `lookup_my_order` (ho tro ca `seller_orders` & `orders`, doc `delivered_codes NOT IN ('', '[]')`, tra `shipping_orders` theo ca `id` & `order_code`, che tuyet doi `delivered_code`/`replacement_code`/SDT/dia chi, loc injection tren ten san pham/ma van don/hang van chuyen, chong IDOR tra dong nhat `{ found: false }`).
  2. `check_product_availability` (dem that `seller_codes` `IN_STOCK` cho `AUTO_VAULT`, loc `s.deleted_at IS NULL AND COALESCE(s.fraud_banned, 0) = 0`, chan wildcard tran `"%%%"`, loc injection).
  3. `lookup_my_wallet_transactions` (loai `DUPLICATE_GHOST` cho `BUYER_ADMIN`, tra tom tat so du & cong no SePay/MoMo cho `SELLER_ADMIN`).
  4. `search_platform_policies` (goi RAG D1 tra nguon trich dan chinh thuc).
  5. `create_admin_escalation_request` (chi tao phieu cho duyet `PENDING_ADMIN_REVIEW` vao `security_logs` co khu trung 10 phut, ep `forceEscalate = true`, bao loi that neu D1 ghi that bai, va bi khoa hoan toan o che do Admin Copilot Draft `allowEscalationTicketTool: false` kem kiem duyet `declaredToolNames` phia may chu).

### 2.4. Buoc 9 & Buoc 10 — Context Caching 2 Che Do, Multi-Model Router & Giao Dien 3 Tab
- [`functions/services/ai_cache_service.ts`](../functions/services/ai_cache_service.ts): Che do A Implicit Prefix Caching (`$0`, luon bat), Che do B Explicit `cachedContents` (tat mac dinh, cong toi thieu `4,096` token tren Gemini 3.x / `2,048` tren 2.5, tu phuc hoi khi `404/400` het han, negative backoff 10 phut chong lap 400).
- [`functions/services/ai_router_service.ts`](../functions/services/ai_router_service.ts) & [`functions/services/gemini_ai_service.ts`](../functions/services/gemini_ai_service.ts): Dinh tuyen `LITE` (`gemini-3.5-flash-lite`) vs `STRONG` (`gemini-3.6-flash`) vs `FALLBACK` (`gemini-2.5-flash-lite`), bo qua pin `gemini-2.5-flash` cu, chuan tham so Gemini 3.x (`thinkingLevel`, bo `temperature`, kep `minimal → low` cho `3.8/4.x`), bao toan nguyen ven `thoughtSignature` & can bang 1:1 `functionCall`/`functionResponse`, nang cap tu dong 1 lan `LITE → STRONG` bao toan `executedToolTranscript` (bo qua khi `toolForceEscalate` hoac `blockReason`), va mo rong dong bo [`sponsored_slots_service.ts`](../functions/services/sponsored_slots_service.ts), [`ai/config.ts`](../functions/api/admin/ai/config.ts), [`ai-draft.ts`](../functions/api/admin/messages/[id]/ai-draft.ts), [`ai-suggest.ts`](../functions/api/admin/homepage-sections/ai-suggest.ts), [`ai-generate-image.ts`](../functions/api/admin/homepage-sections/ai-generate-image.ts).
- [`src/admin/components/AiTraceLogsModal.tsx`](../src/admin/components/AiTraceLogsModal.tsx), [`src/locales/{vi,en,zh,lo,th,ru}.json`](../src/locales/vi.json) & [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs): Nang cap hop thoai 3 tab (`Nhat ky Trace & Token`, `Kho Tri Thuc RAG` kem tim kiem/thu RAG/Them/Sua/Bat lai/Xoa co xac nhan noi tuyen, `Dinh Tuyen & Cache` hien thi cong khai `$0` & `$1.00 / 1M token / gio`), 5 the KPI, `table-fixed w-full`, Light/Dark tuong minh, reset du 5 co loading khi chuyen tab/dong modal, dong bo `5,434/5,434` khoa tren ca 6 ngon ngu va dua vao chot chan i18n (`78/78` file).
- [`scripts/tests/test_ai_production_wave2_rag_tools_routing.ts`](../scripts/tests/test_ai_production_wave2_rag_tools_routing.ts) (**Suite `#64`**, `62/62 PASS`) & [`scripts/tests/test_ai_production_guardrails_wave1.ts`](../scripts/tests/test_ai_production_guardrails_wave1.ts) (**Suite `#63`**, `57/57 PASS`).

---

## 3. Ra Soat Doi Khang Cold-Context (5 Vong → `SIGN_OFF: PASS`)

Toan bo lich su kiem toan ngu canh lanh duoc luu tai [`docs/cold_review_802e12b.md`](cold_review_802e12b.md):
- **Tong phat hien qua 3 vong `FAIL` (`R1 → R3`, dem may)**: **18 diem P0–P2 (`0 P0 / 8 P1 / 10 P2`) + 9 diem LOW = 27 tong** — **27/27 da va sach** qua cac commit `b0ffc18`, `d955d09`, `e9d1e0e`.
- **Vong 4 (`e9d1e0e`) & Vong 5 (`802e12b`)**: Dat **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** (dong not 2 gop y assertion test Vong 4 tai `802e12b`, giu 1 gop y mo ta test khong chan `LOW-R5-1`).

---

## 4. Ket Qua Kiem Chung 10 Cong Clean-Worktree, Trien Khai & Hau Kiem Live (`802e12b`)

So lieu trich xuat nguyen van tu [`docs/release_metrics_802e12b.json`](release_metrics_802e12b.json) va cac tep log UTF-8 da commit:

| Hang Muc | Ket Qua Thuc Te (`802e12b`) | Tep Bang Chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1=0`; **`tscPass2=1,564 <= 1,565`** (`delta=-37` vs `1,601`, `diffBaseSha="80969b7"`, `27` file TS thay doi, `perFileDiffZeroPassed=true`, `0` regressions) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 Secrets / i18n / 6-Lang** | `check:rule10=0`; `check:i18n=0` (`78/78` file UI); `check:locale-parity=0` (`5,434/5,434 × 6`: `vi, en, zh, lo, th, ru`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log) |
| **Lean Budgets & Exact Match** | **`leanMatchesDeployExact=true`**: `index-C-JPaV_R.js = 162,039 B (158.24 KiB)`, **`AdminApp-DhmC2uyP.js = 257,250 B (251.22 KiB < 600 KiB`, du `348.78 KiB`)**, **`_worker.js = 8,049,256 B (7.68 MiB <= 10 MiB)`**, `dist = 2,588 files / 77,377,015 B (73.79 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_802e12b.json`](release_metrics_802e12b.json) |
| **Full Regression Suites** | **`64/64` bo PASS** (`306` `✅` + `22` `✓` = `328` pass markers, `0` failed; gom **Suite `#64` `62/62 PASS`** & **Suite `#63` `57/57 PASS`**) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **D1 `0083` + Dual Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (**`83/83`**, `has_0083=true`, `ai_kb_tbl=true`, `ai_kb_idx=true`, `ai_0083_cols=true`, `ai_routing_idx=true`), Shop `9d8a76ec`, Admin `03c861a7`, `DEPLOY_ALL_EXIT=0` | [`deploy_all_802e12b.log`](deploy_all_802e12b.log) |
| **Dong Bo 97 Doan RAG Live** | `totalChunks=97`, `batches=5`, `sqlBytes=300302`, `num_tables=151`, **`AI_KB_SYNC_EXIT=0`** | [`ai_kb_sync_802e12b.log`](ai_kb_sync_802e12b.log) |
| **Live Pages & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=802e12b`, `shop_d1_ms: 8–17 ms`, `admin_d1_ms: 8–24 ms`); Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`); `/api/admin/ai/knowledge` unauth tra **`HTTP 401`** tren ca 2 mien | [`verify_pages_release_802e12b.log`](verify_pages_release_802e12b.log), [`live_security_probes_802e12b.log`](live_security_probes_802e12b.log), [`ai_knowledge_live_probe_802e12b.log`](ai_knowledge_live_probe_802e12b.log) |
| **Browser QA (`1366×768`)** | **`BROWSER_QA_EXIT=0`**: `/` (`vi`), `/en/` (`en`), `/admin#/messages` mo `<AiTraceLogsModal>` — Tab 1 (`5` KPI, `table-fixed`), Tab 2 (`GET /api/admin/ai/knowledge` **`200 OK`**, **`97/97 dang bat`**, `?test_query=48h` tra `4` ket qua, top score `15.85` kem URL trich dan chinh thuc), Tab 3 (`GET /api/admin/ai/config` **`200 OK`**, `explicit_context_cache_enabled=false`, hien thi nguyen ven `$0`/`$1.00`), `overflowPx=0`, `0` anh vo, `0` loi console | [`browser_qa_802e12b.log`](browser_qa_802e12b.log), [`admin_ai_rag_tab2_802e12b_1366x768.webp`](visual_evidence/ai_dot2_09_12/admin_ai_rag_tab2_802e12b_1366x768.webp), [`admin_ai_config_tab3_1366x768.webp`](visual_evidence/ai_dot2_09_12/admin_ai_config_tab3_1366x768.webp) |

---

## 5. Lenh Khoi Phuc An Toan (`Rollback`)

- **Tat nhanh runtime (0s, khong can redeploy)**: Mo Admin → `<AiTraceLogsModal>` → Tab **Dinh Tuyen & Cache**, tat tung cong tac `rag_enabled`, `tool_calling_enabled`, `smart_routing_enabled` (rieng `explicit_context_cache_enabled` da TAT mac dinh).
- **Hoan tac ma nguon an toan (Zero Destructive Git)**:
  ```bash
  git revert --no-commit 802e12b e9d1e0e d955d09 b0ffc18 7ce6e39
  git commit -m "revert(ai): rollback Wave 2 AI Production (Steps 4,5,9,10) to Wave 1 f8f9844"
  ```
  *(Migration `0083` chi mang tinh bo sung additive — hoan toan tuong thich nguoc voi ma Dot 1 `f8f9844`, khong can `DROP TABLE`.)*
