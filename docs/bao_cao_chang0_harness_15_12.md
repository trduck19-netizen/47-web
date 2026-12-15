# Báo Cáo Triển Khai Chặng 0 (`Mẫu 1`): Nâng Cấp Harness Tiết Kiệm Token & Chốt Chặn Chất Lượng (15/12/2026)

> **Phạm vi & Nguyên tắc an toàn:** Triển khai thuần phần **Harness kiểm tra & tự động hóa** theo [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) (`Phần II — Chặng 0` & `Mẫu 1`). **Không sửa logic nghiệp vụ (`src/**`, `functions/**`, `public/**`, `migrations/**`), không tạo migration D1 mới (`92/92`), không deploy Cloudflare Pages, không chạy load-test vào Preview/Prod D1.**

---

## 1. Hạng Mục Đã Hoàn Thành (`7` Tệp)

| Thành phần | Tệp thực thi | Nâng cấp chính |
| :--- | :--- | :--- |
| **Smart & Quiet Test Runner** | [`scripts/run-smart-tests.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/run-smart-tests.mjs), [`package.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/package.json) | Đọc nguồn duy nhất `package.json` `scripts.test` (`84` script: `82` unit + `2` Wrangler E2E); hỗ trợ `--all`, `--changed`, `--quiet` (chỉ in **1 dòng tổng** `SMART_TEST_SUMMARY ... SMART_TEST_EXIT=0` khi PASS, bung stdout/stderr của suite lỗi khi FAIL), `--dry-run`, `--no-fail-fast`; tự leo thang `--all` khi đụng `CORE_ESCALATION_PATTERNS` (`functions/services/`, `functions/_worker.ts`, `schema/`, `package.json`, `tsconfig*.json`, harness lõi) hoặc file code chưa ánh xạ; cấp `TRUST_E2E_LOG_PATH` tạm trong `os.tmpdir()` (dọn sạch ở `finally`) để không làm bẩn [`docs/trust_visual_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/trust_visual_check.log). Bổ sung script `test:quiet`, `test:smart` và `test:ch0-harness`. |
| **Lean Guard `_worker.js`** | [`scripts/check-lean-budgets.cjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/check-lean-budgets.cjs) | Giữ nguyên trần cứng `10.00 MB` (`WORKER_HARD_LIMIT_MB = 10.0`), nâng ngưỡng cảnh báo theo dõi lên `8.20 MiB` (`WORKER_WARN_MIB = 8.20`) phù hợp bundle thực tế `7.99 MiB`, bổ sung cảnh báo tăng đột biến `> +35.00 KB` (`WORKER_JUMP_WARN_BYTES = 35 * 1024`) đối chiếu với [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json) qua `evaluateWorkerBundleBudget()`. Bảo toàn `CANONICAL_LEAN_METRICS`. |
| **Full-Repo i18n Ratchet** | [`scripts/check-hardcoded-i18n.cjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/check-hardcoded-i18n.cjs), [`scripts/i18n-baseline.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/i18n-baseline.json) | Bảo toàn mảng & `module.exports` `IN_SCOPE_UI_FILES` (`96/96` tệp giữ `0` vi phạm) cùng `STRICT_NO_TERNARY_FILES` (`13` tệp); mở rộng quét **100% `src/**/*.{tsx,jsx}`** (`191` tệp) theo bánh cóc 1 chiều `scripts/i18n-baseline.json` (key chuẩn POSIX `/`, trần `0` cho mọi tệp tạo mới, khóa chặt `62` tệp còn nợ ở `<= 3,282` vi phạm); hỗ trợ `--init-baseline`, `--update-baseline`, `--strict-all`. |
| **CDP Font Glyph & Duplicate SVG** | [`scripts/verify-visual-cdp.mjs`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/verify-visual-cdp.mjs) | Bọc `isMainModule` cho phép import test; thêm & export `AUDIT_GARBLED_GLYPHS_AND_DUP_SVG_EXPR` và `auditPageGlyphsAndDuplicateSvgs(cdp)` phát hiện ký tự lỗi font (`\uFFFD`, `▯` `\u25AF`, `☒` `\u2612`) trong text hiển thị và phát hiện 2 `<svg>` có cùng chữ ký hình học nằm liền kề trong cùng `button` / `[role="button"]` (miễn trừ cụm `>= 3` sao `lucide-star`); tích hợp vào `scrollAndAuditEnHome` (`runLiveSuite`) và chế độ `--audit-html=`. |
| **Bộ Kiểm Thử Tự Động Mới** | [`scripts/tests/test_ch0_harness_upgrades.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_ch0_harness_upgrades.ts) | **Suite `#84` (`5/5 PASS`)**: kiểm chứng parser + escalation + `--dry-run` của `run-smart-tests.mjs`, các ngưỡng `check-lean-budgets.cjs`, các ca `evaluateRepoI18nRatchet` + chuẩn hóa key baseline, và chạy trực tiếp trên **Headless Chrome CDP thật** đối chiếu trang sạch (gồm cụm 5 sao `lucide-star` + text ẩn) với trang lỗi (`\uFFFD`, `▯`, `☒` + 2 `<svg>` trùng liền kề). |

---

## 2. Kết Quả Kiểm Chứng Thực Tế (`40431933 → Chặng 0`)

| Lệnh / Cổng | Kết quả đo thực tế | Ghi chú phạm vi |
| :--- | :--- | :--- |
| **`npm run test:ch0-harness`** | **PASS (`5/5 checks`)**, `exit=0` | Có chạy thật Headless Chrome CDP (`data:text/html` cô lập) + dọn trình duyệt sạch ở `finally`. |
| **`npm run check:i18n`** | **PASS**, `exit=0` | `vi=6470 en=6470 matched=6470/6470`; `IN_SCOPE 96/96 (vi phạm=0)`; toàn sàn `191` tệp / `62` tệp nợ / `3,282/3,282` vi phạm / `0` hồi quy. |
| **`npm run test:6lang`** | **PASS (`8/8 checks`)**, `exit=0` | Xác nhận bảo toàn tương thích `IN_SCOPE_UI_FILES`. |
| **`npm run build`** | **PASS**, `exit=0` | `2496` modules; `HOOK_AFTER_RETURN_COUNT=0`; `Pre-build 5/5 PASS (0 warn)`; `Post-build 4/4 PASS (0 warn)`; `AdminApp-B7k7L19g.js = 263,293 B / 257.12 KiB (margin=342.88 KiB)`; `dist/_worker.js = 8,380,914 B / 7.99 MiB (delta=-0.05 KB)`; `dist = 74.43 MB`. |
| **`npm run test:quiet`** | **PASS (`84/84`)**, `exit=0` | `SMART_TEST_SUMMARY mode=all suites=84/84 totalPlan=84 failed=0 elapsedMs=454188 SMART_TEST_EXIT=0`; kiểm tra `git status --short` xác nhận `docs/trust_visual_check.log` không bị ghi đè. |
| **`node scripts/run-smart-tests.mjs --changed --dry-run`** | **PASS**, `exit=0` | Khi `package.json` thay đổi, tự leo thang `mode="escalated"`, `escalatedToAll=true`, `selectedCount=84`. |
| **`node scripts/update-tsc-baseline.mjs --verify-only`** | **PASS (`ok=true`)**, `exit=0` | `prevBaselineSha="313312db"`, `headSha="40431933"`, `maxTotalErrors=1450`, `currentTotalErrors=1450`, `checkedChangedTsFiles=34`, `perFileDiffZeroPassed=true` (`0` lỗi TS mới trên `test_ch0_harness_upgrades.ts`). |
| **5 Cổng Bảo Mật & Vệ Sinh Tài Liệu** | **5/5 PASS**, `exit=0` | `check:guardrails`, `check:report-integrity`, `check:utf8-logs`, `check:log-hygiene`, `check:rule10` đều đạt (`TOTAL_VIOLATIONS=0`, `UTF8_LOG_GUARD_EXIT=0`). |

---

## 3. Lệnh Khôi Phục (`Rollback`)

- Hoàn tác an toàn toàn bộ Chặng 0: `git revert <ch0_commit_sha>` (`0` thay đổi D1, `0` tác động live Cloudflare Pages).
