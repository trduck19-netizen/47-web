# Bao Cao Danh Gia He Thong Harness & Chot Chan Chat Luong (`47-web` / Universal Mall)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Ngay lap bao cao:** `13/12/2026`  
> **Pham vi khao sat:** Toan bo ha tang kiem thu, gia lap runtime, cong phat hanh va co che kiem soat AI Agent trong `47 web da nganh` (khong sua ma nguon ung dung).

---

## 1. Tong Quan Dieu Hanh

Du an **`47-web` (Universal Mall)** dang so huu mot **he thong Harness ky thuat (Engineering & Test Harness) nhieu lop rat chat che**, duoc thiet ke theo mo hinh phong thu nhieu tang (*Swiss-Cheese Engineering Guardrails*):

- **Diem rat manh:** Tang kiem thu D1 SQLite theo schema san xuat that (`SSOT`), tang kiem tra AST/TypeScript/ngan sach kich thuoc/bao mat truoc khi build, va he thong chay kiem chung phat hanh trong `git worktree` sach gan SHA-256 manifest.
- **Diem con mong:** Tang **Browser UI E2E tu dong** cho toan bo Web Khach & Cong Quan Tri van con it bai test (moi co `1` bai kiem tra fixture Chromium cho gio hang rui ro), hien chu yeu duoc bu dap bang quy chuan kiem chung truc quan **Chrome DevTools MCP** trong `GEMINI.md`.

### Buc tranh so lieu do truc tiep tu kho ma nguon
| Chi so do duoc | Gia tri thuc te | Nguon doi chieu |
| :--- | :--- | :--- |
| Chuoi kiem thu trong `npm test` | **`83` lenh tuan tu** | `package.json` (`scripts.test`) |
| Tong so script `test:*` | **`86` script** | `package.json` |
| So tep kiem thu trong `scripts/tests/` | **`88` tep** (`.ts`, `.mjs`, `.js`) | `scripts/tests/` |
| So bai test dung D1 Schema Harness | **`34` tep** | `scripts/lib/d1-schema-test-helper.mjs` |
| So bai test Wrangler / Live E2E | **`5` tep** (`4` Wrangler local + `1` live bot) | `scripts/tests/e2e_*.mjs` |
| So bai test Browser Chromium tu dong | **`1` tep** (kem `2` TSX fixtures) | `scripts/tests/test_cart_risk_browser.mjs` |
| Tran no TypeScript toan repo (Ratchet) | **`1.453` loi** tren **`162` tep** (moc `49b93fde`) | `scripts/tsc-baseline.json` |
| Cong kiem tra tinh (`check:*`, `verify:*`, `tsc:*`, `schema:*`) | **`14` lenh** | `package.json` |

---

## 2. Phan Tich Chi Tiet 5 Tang Harness Hien Co

### Tang 1 — D1 SQLite Schema Test Harness (`SSOT` theo CSDL that)
- **Thanh phan cot loi:** [`scripts/lib/d1-schema-test-helper.mjs`](../scripts/lib/d1-schema-test-helper.mjs) (`createProdSchemaD1Harness`, `loadProdSchemaSql`) va ban chup DDL thuan [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (trich xuat tu D1 `47webdanganh` qua `npm run schema:export-d1`).
- **Co che hoat dong:**
  - Nap toan bo `CREATE TABLE`, index, trigger that cua D1 production vao `DatabaseSync(':memory:')` cua `node:sqlite`.
  - Gia lap chinh xac API D1 cua Cloudflare Workers: `.prepare(sql).bind(...).first()`, `.all()`, `.run()`, `.exec()` va `.batch()` boc giao dich SQL `BEGIN` / `COMMIT` / `ROLLBACK`.
- **Gia tri mang lai:**
  - Chan dung loi sai ten bang/cot (nhu nham `admin_audit_logs` thay vi `security_logs`, hoac `sellers.member_id` thay vi `owner_member_id`).
  - Xac thuc duoc cac rao bat bien nguyen tu `SELECT CASE WHEN (...) THEN 1 ELSE json('{"bad_invariant') END` ben trong `db.batch()` o toc do mili-giay (`34` bo test dang su dung truc tiep).

### Tang 2 — Local Edge Runtime & Disposable Browser Harness
- **Local Wrangler E2E (`4` script):**
  - `e2e_wrangler_10_images.mjs`, `e2e_wrangler_messages.mjs`, `e2e_wrangler_sepay_429.mjs`, `e2e_wrangler_trust_visual.mjs`: dung moi truong Cloudflare Pages/Functions cuc bo qua Wrangler + SQLite local de kiem thu HTTP that, rate-limit `429`, upload anh, chat va hien thi huy hieu tin cay.
  - Ngoai ra co `e2e_live_seller_telegram_bot.mjs` kiem thu tich hop bot Telegram nguoi ban.
- **Browser Fixture Harness (`1` script):**
  - [`scripts/tests/test_cart_risk_browser.mjs`](../scripts/tests/test_cart_risk_browser.mjs) dung Vite server tam ket hop mock `/api/marketplace/shop-risk` va khoi chay trinh duyet Chromium co lap de kiem tra tuong tac giao dien canh bao rui ro gio hang (`scripts/tests/fixtures/cart-risk-browser.tsx`).

### Tang 3 — Build Pipeline & Release Verification Harness (Clean-Worktree + Build-Once)
1. **Quy trinh Build co chot chan ([`scripts/build.cjs`](../scripts/build.cjs)):**
   - **Buoc 0:** `check-hardcoded-i18n.cjs` (chan chuoi tieng Viet ghi cung trong UI).
   - **Buoc 0.5:** `tsc -p tsconfig.homepage.json --noEmit` (bat buoc `0` loi).
   - **Buoc 0.55:** [`check-react-hooks-order.mjs`](../scripts/check-react-hooks-order.mjs) (quet AST bang TypeScript compiler API, cam goi React Hook sau `return` som de chong loi React `#310`).
   - **Buoc 0.6:** `check-lean-budgets.cjs --stage=pre` (kiem soat dung luong anh va du lieu tinh).
   - **Buoc 1–3:** Don sach `dist/`, build Vite, dong goi Edge Worker `dist/_worker.js` bang `esbuild` kem tiem `COMMIT_HASH` / `BUILD_TIME` (co che do `--require-clean` bat buoc working tree sach), sao chep `_routes.json` va xac nhan ton tai chunk `AdminApp-*.js`.
   - **Buoc 4:** `check-lean-budgets.cjs --stage=post` va xuat file manifest SHA-256 toan bo tung file trong `dist/` nam **ngoai** `dist/` (`writeFullManifestOutsideDist`).
2. **Runner kiem chung phat hanh ([`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs)):**
   - Tao mot **`git worktree` tach roi tu `HEAD` sach (`DIRTY_FILES=0`)**, chi truyen bien moi truong frontend duoc allowlist (`VITE_TURNSTILE_SITE_KEY`), khong bao gio sao chep `.env*`.
   - Chay lan luot **10 buoc kiem chung** va xuat log UTF-8 sach vao `OUT_DOCS_DIR`:
     1. `tsc` Pass 1 (`tsconfig.homepage.json`)
     2. `tsc` Pass 2 (`tsconfig.json`) + cong **Per-File Diff-Zero & Auto-Ratchet** ([`update-tsc-baseline.mjs`](../scripts/update-tsc-baseline.mjs) — file moi `0` loi, file sua khong tang loi, tong loi `<= 1.453`)
     3. `check:rule10` ([`check-rule10-secrets.cjs`](../scripts/check-rule10-secrets.cjs) — quet lo khoa `wcg_*`, token Telegram, Private Key)
     4. `check:i18n`
     5. `check:locale-parity` (doi xung 6 ngon ngu `vi`, `en`, `th`, `lo`, `ru`, `zh`)
     6. `check:lean`
     7. `npm test` (`83` chuoi test)
     8. `test:cart-risk-browser` (Chromium E2E tren fixture gio hang)
     9. `check:report-integrity` ([`check-release-report-integrity.mjs`](../scripts/check-release-report-integrity.mjs) — doi soat may tong so phat hien trong bao cao va bang chung log)
     10. `utf8_log_guard` (`check-docs-logs-utf8.mjs --check-hygiene` — chan BOM UTF-16LE, byte NUL, ma ANSI va duong dan lo ten user may)
   - Co kha nang xuat ban dung da kiem dinh (`--export-dist` + `--manifest-out`) de `scripts/deploy-all.mjs` day len Cloudflare Pages ma **khong build lai**.

### Tang 4 — Agent Safety, Git Hook & CI/CD Feedback Harness
- **Chot chan lenh AI Agent (`PreToolUse`):** [`.agents/hooks.json`](../.agents/hooks.json) → [`.agents/scripts/pre-tool-guard.cjs`](../.agents/scripts/pre-tool-guard.cjs) chan cac lenh de gay treo/hong file tren Windows (`curl` tran, `Invoke-WebRequest` thieu `-UseBasicParsing`, PowerShell `>` vao `.log`, `winget`/`msiexec`, lenh Git pha huy lich su).
- **Chot chan truoc commit:** [`.githooks/pre-commit`](../.githooks/pre-commit) → [`scripts/pre-commit-guard.mjs`](../scripts/pre-commit-guard.mjs) giu `CHANGELOG.md <= 20` muc, `KNOWN_ISSUES.md <= 20` muc (`<= 350` dong), `AGENTS.md + GEMINI.md <= 22.000 B`, sach UTF-8 log, DDL sach khong `INSERT INTO`, dat Rule 10 va `check-release-report-integrity`.
- **GitHub Actions CI/CD & Phan hoi khep kin:**
  - `.github/workflows/ci-deploy-pages.yml`: tu kiem tra + build + ap migration D1 + deploy Cloudflare Pages khi day len `main`.
  - `.github/workflows/billing-sweep-cron.yml`: chay cron quet doi soat thanh toan.
  - `.github/workflows/gemini-release-notify.yml` & `.github/workflows/gemini-audit-sync.yml` + skill `.agents/skills/gemini-audit-fix/SKILL.md`: khep kin vong phat hanh tag `v*` (`npm run release`) → gui thong bao Issue #2 → dong bo phan hoi `[GEMINI_AUDIT_REPORT]` (chi nhan `OWNER` `trduck19-netizen`) vao `docs/GEMINI_AUDIT.md`.
- **Bo nho 3 tang chong troi ngu canh:** `AGENTS.md` + `GEMINI.md` (Tang 1) → `.agents/rules/*.md` (Tang 2) → `docs/archive/` & `KNOWN_ISSUES.md` (Tang 3).

### Tang 5 — Harness Kiem Chung Truc Quan Trinh Duyet (Agent-Driven)
- Duoc quy dinh bat buoc tai [`GEMINI.md`](../GEMINI.md) Muc 1 va skill `universal-mall-bug-review`: uu tien **Chrome DevTools MCP** kiem tra tren Desktop `1366×768` & Mobile `390×844`, ca `/` (VI) va `/en/` (EN), thu thap bang chung `0` console error, `0` request `4xx`/`5xx`, `scrollWidth <= clientWidth`, `0` anh vo (`naturalWidth === 0`), thao tac that + tai lai trang (F5), chong bo qua ngam khi chua ket noi MCP.

---

## 3. Danh Gia Diem Manh, Diem Nghen & Khoang Trong

### Diem manh noi bat
1. **Gia lap D1 trung thuc tuyet doi:** Test chay nhanh trong bo nho nhung bat duoc loi lech schema that nho `d1_prod_schema.sql` SSOT.
2. **Build-Once Integrity:** Dong goi 1 lan va doi chieu SHA-256 tung file truoc khi deploy dong thoi 2 du an Pages (`universal-mall-shop` & `admin-universal-mall`), loai tru rui ro deploy nham ban chua test.
3. **Chong AI "tu khen" bang kiem tra co hoc:** Hau het quy chuan (i18n 6 ngon ngu, hook order, secret, kich thuoc bundle, bao cao so lieu, UTF-8) deu da chuyen thanh script tra exit code cung thay vi chi nhac bang van xuoi.

### Khoang trong & rui ro can luu y
1. **Thieu bo Playwright / UI Smoke Test tu dong cho luong Khach & Admin:** Moi co `1` bai kiem tra trinh duyet cho fixture gio hang rui ro (`test_cart_risk_browser.mjs`). Cac luong quan trong tren Web Khach (trang chu, tim kiem, chi tiet san pham, gio hang → checkout QR, doi 6 ngon ngu, dang nhap) va Seller/Admin chua duoc boc boi bo E2E trinh duyet chay tu dong trong CI.
2. **No ky thuat TypeScript con `1.453` loi tren `162` tep:** Cong Ratchet da ngan khong cho tang them tren tep moi/tep sua, nhung no cu van lon; moi lan tach module lon van de cham hop dong static-grep cua cac bo test cu.
3. **Chua co Harness Load-Test dinh ky:** Chua co kich ban do tai dong thoi (Cache Stampede, `429`/`503` backoff, p95/p99 latency) tren Preview/Staging.
4. **Mot so kiem tra phu thuoc moi truong ngoai:** Chay `test_cart_risk_browser.mjs` can co duong dan `CHROMIUM` tren may; `gh` CLI tren may cuc bo hien chua dang nhap; mot so thao tac Cloudflare R2/Queue can token mo rong scope ngoai OAuth mac dinh.

---

## 4. Khuyen Nghi Nang Cap Uu Tien

1. **Uu tien 1 — Dung bo Playwright Smoke Test gon (~6–8 luong cot loi Web Khach + Seller/Admin):** Tu dong chay trong CI/local voi assertion cung cho `console.error = 0`, `4xx/5xx = 0`, `overflowPx <= 0`, `naturalWidth > 0`, doi VI/EN va luong dat hang mau, giam phu thuoc vao kiem tra thu cong tung luot.
2. **Uu tien 2 — Bo sung Load-Test Harness nhe (`scripts/load-test-preview.mjs`):** Do p50/p95/p99 va ty le `304`/cache-hit truoc cac dot keo traffic lon (da co trong ke hoach chiu tai cao).
3. **Uu tien 3 — Chuyen dan test kiem tra chuoi nguon (`fs.readFileSync` static-grep) sang test hanh vi runtime:** Giup giam chi phi bao tri moi khi tai cau truc tach file nhu `_worker.ts` hay `src/App.tsx`.
4. **Uu tien 4 — Ha dan tran `tsc-baseline.json` theo tung cum file loi:** Uu tien dua nhom `functions/services/` va `src/hooks/` ve `0` loi TypeScript toan phan.
