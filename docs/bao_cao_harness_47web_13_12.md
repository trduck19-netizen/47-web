# Báo Cáo Đánh Giá Hệ Thống Harness & Chốt Chặn Chất Lượng (`47-web` / Universal Mall)

> **Ngày lập báo cáo:** `13/12/2026`  
> **Phạm vi khảo sát:** Toàn bộ hạ tầng kiểm thử, giả lập runtime, cổng phát hành và cơ chế kiểm soát AI Agent trong `47 web da nganh` (không sửa mã nguồn ứng dụng).

---

## 1. Tổng Quan Điều Hành

Dự án **`47-web` (Universal Mall)** đang sở hữu một **hệ thống Harness kỹ thuật (Engineering & Test Harness) nhiều lớp rất chặt chẽ**, được thiết kế theo mô hình phòng thủ nhiều tầng (*Swiss-Cheese Engineering Guardrails*):

- **Điểm rất mạnh:** Tầng kiểm thử D1 SQLite theo schema sản xuất thật (`SSOT`), tầng kiểm tra AST/TypeScript/ngân sách kích thước/bảo mật trước khi build, và hệ thống chạy kiểm chứng phát hành trong `git worktree` sạch gắn SHA-256 manifest.
- **Điểm còn mỏng:** Tầng **Browser UI E2E tự động** cho toàn bộ Web Khách & Cổng Quản Trị vẫn còn ít bài test (mới có `1` bài kiểm tra fixture Chromium cho giỏ hàng rủi ro), hiện chủ yếu được bù đắp bằng quy chuẩn kiểm chứng trực quan **Chrome DevTools MCP** trong `GEMINI.md`.

### Bức tranh số liệu đo trực tiếp từ kho mã nguồn
| Chỉ số đo được | Giá trị thực tế | Nguồn đối chiếu |
| :--- | :--- | :--- |
| Chuỗi kiểm thử trong `npm test` | **`83` lệnh tuần tự** | `package.json` (`scripts.test`) |
| Tổng số script `test:*` | **`86` script** | `package.json` |
| Số tệp kiểm thử trong `scripts/tests/` | **`88` tệp** (`.ts`, `.mjs`, `.js`) | `scripts/tests/` |
| Số bài test dùng D1 Schema Harness | **`34` tệp** | `scripts/lib/d1-schema-test-helper.mjs` |
| Số bài test Wrangler / Live E2E | **`5` tệp** (`4` Wrangler local + `1` live bot) | `scripts/tests/e2e_*.mjs` |
| Số bài test Browser Chromium tự động | **`1` tệp** (kèm `2` TSX fixtures) | `scripts/tests/test_cart_risk_browser.mjs` |
| Trần nợ TypeScript toàn repo (Ratchet) | **`1.453` lỗi** trên **`162` tệp** (mốc `49b93fde`) | `scripts/tsc-baseline.json` |
| Cổng kiểm tra tĩnh (`check:*`, `verify:*`, `tsc:*`, `schema:*`) | **`14` lệnh** | `package.json` |

---

## 2. Phân Tích Chi Tiết 5 Tầng Harness Hiện Có

### Tầng 1 — D1 SQLite Schema Test Harness (`SSOT` theo CSDL thật)
- **Thành phần cốt lõi:** [`scripts/lib/d1-schema-test-helper.mjs`](../scripts/lib/d1-schema-test-helper.mjs) (`createProdSchemaD1Harness`, `loadProdSchemaSql`) và bản chụp DDL thuần [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (trích xuất từ D1 `47webdanganh` qua `npm run schema:export-d1`).
- **Cơ chế hoạt động:**
  - Nạp toàn bộ `CREATE TABLE`, index, trigger thật của D1 production vào `DatabaseSync(':memory:')` của `node:sqlite`.
  - Giả lập chính xác API D1 của Cloudflare Workers: `.prepare(sql).bind(...).first()`, `.all()`, `.run()`, `.exec()` và `.batch()` bọc giao dịch SQL `BEGIN` / `COMMIT` / `ROLLBACK`.
- **Giá trị mang lại:**
  - Chặn đứng lỗi sai tên bảng/cột (như nhầm `admin_audit_logs` thay vì `security_logs`, hoặc `sellers.member_id` thay vì `owner_member_id`).
  - Xác thực được các rào bất biến nguyên tử `SELECT CASE WHEN (...) THEN 1 ELSE json('{"bad_invariant') END` bên trong `db.batch()` ở tốc độ mili-giây (`34` bộ test đang sử dụng trực tiếp).

### Tầng 2 — Local Edge Runtime & Disposable Browser Harness
- **Local Wrangler E2E (`4` script):**
  - `e2e_wrangler_10_images.mjs`, `e2e_wrangler_messages.mjs`, `e2e_wrangler_sepay_429.mjs`, `e2e_wrangler_trust_visual.mjs`: dựng môi trường Cloudflare Pages/Functions cục bộ qua Wrangler + SQLite local để kiểm thử HTTP thật, rate-limit `429`, upload ảnh, chat và hiển thị huy hiệu tin cậy.
  - Ngoài ra có `e2e_live_seller_telegram_bot.mjs` kiểm thử tích hợp bot Telegram người bán.
- **Browser Fixture Harness (`1` script):**
  - [`scripts/tests/test_cart_risk_browser.mjs`](../scripts/tests/test_cart_risk_browser.mjs) dựng Vite server tạm kết hợp mock `/api/marketplace/shop-risk` và khởi chạy trình duyệt Chromium cô lập để kiểm tra tương tác giao diện cảnh báo rủi ro giỏ hàng (`scripts/tests/fixtures/cart-risk-browser.tsx`).

### Tầng 3 — Build Pipeline & Release Verification Harness (Clean-Worktree + Build-Once)
1. **Quy trình Build có chốt chặn ([`scripts/build.cjs`](../scripts/build.cjs)):**
   - **Bước 0:** `check-hardcoded-i18n.cjs` (chặn chuỗi tiếng Việt ghi cứng trong UI).
   - **Bước 0.5:** `tsc -p tsconfig.homepage.json --noEmit` (bắt buộc `0` lỗi).
   - **Bước 0.55:** [`check-react-hooks-order.mjs`](../scripts/check-react-hooks-order.mjs) (quét AST bằng TypeScript compiler API, cấm gọi React Hook sau `return` sớm để chống lỗi React `#310`).
   - **Bước 0.6:** `check-lean-budgets.cjs --stage=pre` (kiểm soát dung lượng ảnh và dữ liệu tĩnh).
   - **Bước 1–3:** Dọn sạch `dist/`, build Vite, đóng gói Edge Worker `dist/_worker.js` bằng `esbuild` kèm tiêm `COMMIT_HASH` / `BUILD_TIME` (có chế độ `--require-clean` bắt buộc working tree sạch), sao chép `_routes.json` và xác nhận tồn tại chunk `AdminApp-*.js`.
   - **Bước 4:** `check-lean-budgets.cjs --stage=post` và xuất file manifest SHA-256 toàn bộ từng file trong `dist/` nằm **ngoài** `dist/` (`writeFullManifestOutsideDist`).
2. **Runner kiểm chứng phát hành ([`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs)):**
   - Tạo một **`git worktree` tách rời từ `HEAD` sạch (`DIRTY_FILES=0`)**, chỉ truyền biến môi trường frontend được allowlist (`VITE_TURNSTILE_SITE_KEY`), không bao giờ sao chép `.env*`.
   - Chạy lần lượt **10 bước kiểm chứng** và xuất log UTF-8 sạch vào `OUT_DOCS_DIR`:
     1. `tsc` Pass 1 (`tsconfig.homepage.json`)
     2. `tsc` Pass 2 (`tsconfig.json`) + cổng **Per-File Diff-Zero & Auto-Ratchet** ([`update-tsc-baseline.mjs`](../scripts/update-tsc-baseline.mjs) — file mới `0` lỗi, file sửa không tăng lỗi, tổng lỗi `<= 1.453`)
     3. `check:rule10` ([`check-rule10-secrets.cjs`](../scripts/check-rule10-secrets.cjs) — quét lộ khóa `wcg_*`, token Telegram, Private Key)
     4. `check:i18n`
     5. `check:locale-parity` (đối xứng 6 ngôn ngữ `vi`, `en`, `th`, `lo`, `ru`, `zh`)
     6. `check:lean`
     7. `npm test` (`83` chuỗi test)
     8. `test:cart-risk-browser` (Chromium E2E trên fixture giỏ hàng)
     9. `check:report-integrity` ([`check-release-report-integrity.mjs`](../scripts/check-release-report-integrity.mjs) — đối soát máy tổng số phát hiện trong báo cáo và bằng chứng log)
     10. `utf8_log_guard` (`check-docs-logs-utf8.mjs --check-hygiene` — chặn BOM UTF-16LE, byte NUL, mã ANSI và đường dẫn lộ tên user máy)
   - Có khả năng xuất bản dựng đã kiểm định (`--export-dist` + `--manifest-out`) để `scripts/deploy-all.mjs` đẩy lên Cloudflare Pages mà **không build lại**.

### Tầng 4 — Agent Safety, Git Hook & CI/CD Feedback Harness
- **Chốt chặn lệnh AI Agent (`PreToolUse`):** [`.agents/hooks.json`](../.agents/hooks.json) → [`.agents/scripts/pre-tool-guard.cjs`](../.agents/scripts/pre-tool-guard.cjs) chặn các lệnh dễ gây treo/hỏng file trên Windows (`curl` trần, `Invoke-WebRequest` thiếu `-UseBasicParsing`, PowerShell `>` vào `.log`, `winget`/`msiexec`, lệnh Git phá hủy lịch sử).
- **Chốt chặn trước commit:** [`.githooks/pre-commit`](../.githooks/pre-commit) → [`scripts/pre-commit-guard.mjs`](../scripts/pre-commit-guard.mjs) giữ `CHANGELOG.md <= 20` mục, `KNOWN_ISSUES.md <= 20` mục (`<= 350` dòng), `AGENTS.md + GEMINI.md <= 22.000 B`, sạch UTF-8 log, DDL sạch không `INSERT INTO`, đạt Rule 10 và `check-release-report-integrity`.
- **GitHub Actions CI/CD & Phản hồi khép kín:**
  - `.github/workflows/ci-deploy-pages.yml`: tự kiểm tra + build + áp migration D1 + deploy Cloudflare Pages khi đẩy lên `main`.
  - `.github/workflows/billing-sweep-cron.yml`: chạy cron quét đối soát thanh toán.
  - `.github/workflows/gemini-release-notify.yml` & `.github/workflows/gemini-audit-sync.yml` + skill `.agents/skills/gemini-audit-fix/SKILL.md`: khép kín vòng phát hành tag `v*` (`npm run release`) → gửi thông báo Issue #2 → đồng bộ phản hồi `[GEMINI_AUDIT_REPORT]` (chỉ nhận `OWNER` `trduck19-netizen`) vào `docs/GEMINI_AUDIT.md`.
- **Bộ nhớ 3 tầng chống trôi ngữ cảnh:** `AGENTS.md` + `GEMINI.md` (Tầng 1) → `.agents/rules/*.md` (Tầng 2) → `docs/archive/` & `KNOWN_ISSUES.md` (Tầng 3).

### Tầng 5 — Harness Kiểm Chứng Trực Quan Trình Duyệt (Agent-Driven)
- Được quy định bắt buộc tại [`GEMINI.md`](../GEMINI.md) Mục 1 và skill `universal-mall-bug-review`: ưu tiên **Chrome DevTools MCP** kiểm tra trên Desktop `1366×768` & Mobile `390×844`, cả `/` (VI) và `/en/` (EN), thu thập bằng chứng `0` console error, `0` request `4xx`/`5xx`, `scrollWidth <= clientWidth`, `0` ảnh vỡ (`naturalWidth === 0`), thao tác thật + tải lại trang (F5), chống bỏ qua ngầm khi chưa kết nối MCP.

---

## 3. Đánh Giá Điểm Mạnh, Điểm Nghẽn & Khoảng Trống

### Điểm mạnh nổi bật
1. **Giả lập D1 trung thực tuyệt đối:** Test chạy nhanh trong bộ nhớ nhưng bắt được lỗi lệch schema thật nhờ `d1_prod_schema.sql` SSOT.
2. **Build-Once Integrity:** Đóng gói 1 lần và đối chiếu SHA-256 từng file trước khi deploy đồng thời 2 dự án Pages (`universal-mall-shop` & `admin-universal-mall`), loại trừ rủi ro deploy nhầm bản chưa test.
3. **Chống AI "tự khen" bằng kiểm tra cơ học:** Hầu hết quy chuẩn (i18n 6 ngôn ngữ, hook order, secret, kích thước bundle, báo cáo số liệu, UTF-8) đều đã chuyển thành script trả exit code cứng thay vì chỉ nhắc bằng văn xuôi.

### Khoảng trống & rủi ro cần lưu ý
1. **Thiếu bộ Playwright / UI Smoke Test tự động cho luồng Khách & Admin:** Mới có `1` bài kiểm tra trình duyệt cho fixture giỏ hàng rủi ro (`test_cart_risk_browser.mjs`). Các luồng quan trọng trên Web Khách (trang chủ, tìm kiếm, chi tiết sản phẩm, giỏ hàng → checkout QR, đổi 6 ngôn ngữ, đăng nhập) và Seller/Admin chưa được bọc bởi bộ E2E trình duyệt chạy tự động trong CI.
2. **Nợ kỹ thuật TypeScript còn `1.453` lỗi trên `162` tệp:** Cổng Ratchet đã ngăn không cho tăng thêm trên tệp mới/tệp sửa, nhưng nợ cũ vẫn lớn; mỗi lần tách module lớn vẫn dễ chạm hợp đồng static-grep của các bộ test cũ.
3. **Chưa có Harness Load-Test định kỳ:** Chưa có kịch bản đo tải đồng thời (Cache Stampede, `429`/`503` backoff, p95/p99 latency) trên Preview/Staging.
4. **Một số kiểm tra phụ thuộc môi trường ngoài:** Chạy `test_cart_risk_browser.mjs` cần có đường dẫn `CHROMIUM` trên máy; `gh` CLI trên máy cục bộ hiện chưa đăng nhập; một số thao tác Cloudflare R2/Queue cần token mở rộng scope ngoài OAuth mặc định.

---

## 4. Khuyến Nghị Nâng Cấp Ưu Tiên

1. **Ưu tiên 1 — Dựng bộ Playwright Smoke Test gọn (~6–8 luồng cốt lõi Web Khách + Seller/Admin):** Tự động chạy trong CI/local với assertion cứng cho `console.error = 0`, `4xx/5xx = 0`, `overflowPx <= 0`, `naturalWidth > 0`, đổi VI/EN và luồng đặt hàng mẫu, giảm phụ thuộc vào kiểm tra thủ công từng lượt.
2. **Ưu tiên 2 — Bổ sung Load-Test Harness nhẹ (`scripts/load-test-preview.mjs`):** Đo p50/p95/p99 và tỷ lệ `304`/cache-hit trước các đợt kéo traffic lớn (đã có trong kế hoạch chịu tải cao).
3. **Ưu tiên 3 — Chuyển dần test kiểm tra chuỗi nguồn (`fs.readFileSync` static-grep) sang test hành vi runtime:** Giúp giảm chi phí bảo trì mỗi khi tái cấu trúc tách file như `_worker.ts` hay `src/App.tsx`.
4. **Ưu tiên 4 — Hạ dần trần `tsc-baseline.json` theo từng cụm file lõi:** Ưu tiên đưa nhóm `functions/services/` và `src/hooks/` về `0` lỗi TypeScript toàn phần.
