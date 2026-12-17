# Báo Cáo Đồng Bộ Git Cloud (`35c28bcf`) & Vá Lỗi Cổng Deploy D1 Remote (`17/12/2026`)

## 1. Nguyên Nhân Gốc Rễ (`Root Cause`)
1. **Lệch nhịp giữa GitHub Cloud, Máy cá nhân và Cloudflare Production**:
   - Phiên làm việc trên đám mây đã đẩy `9` commit mới (`95e7fe9c` → `35c28bcf`, gồm Chặng 9, Chặng 10A/10B, Migrations `0111` & `0112`, và 5 đợt vá lỗi `Suite #115` → `Suite #122`) lên `origin/main`, trong khi máy cục bộ còn ở `67825610` và 2 trang Cloudflare Pages đang chạy `X-Build-Id: 2b967c6c`.
2. **Lỗi chặn cổng D1 Remote trên cả GitHub Actions CI (Step 6) và Local Deploy (`ISSUE-451`)**:
   - Trong commit `341c988e`, hàm `executeD1Batch({ sql, filePath })` tại `scripts/verify-and-apply-d1-migrations.mjs` tự chuyển mọi câu `sql > 3500` ký tự sang `--file=<temp>/batch.sql`.
   - Khi chạy `--local`, Wrangler SQLite trả đầy đủ mảng `results` cho từng câu `SELECT`/`PRAGMA`. Tuy nhiên khi chạy `--remote`, `wrangler d1 execute --remote --file=... --json` sử dụng D1 SQL Import API (`/import`) không trả dòng kết quả `SELECT`/`PRAGMA` theo từng câu lệnh, làm `inspectRes[1]` rỗng và báo lỗi giả `Core table members does not exist yet in target D1.`.

## 2. Tệp Đã Cập Nhật (`Modified Files`)
- `scripts/verify-and-apply-d1-migrations.mjs`: Chỉ spill `--file=` cho `filePath` ghi DDL/DML hoặc chế độ `--local`; ở chế độ `--remote`, tách câu lệnh an toàn theo dấu `;` (`splitSqlStatementsPreservingOrder`) và đóng gói thành các lô `--command=` `<= 6000` ký tự (`packSqlStatementChunks`), nối kết quả JSON bảo toàn 100% thứ tự vị trí.
- `KNOWN_ISSUES.md`: Ghi nhận `ISSUE-451` (`19/20` mục hoạt động).
- `CHANGELOG.md`: Ghi nhận Mục `625` (`19/20` mục gần nhất).

## 3. Kiểm Thử & Triển Khai Đã Chạy (`Tests & Deployment`)
- Kéo Fast-Forward `9` commit từ `origin/main` về máy (`67825610..35c28bcf`, `0` xung đột).
- Kiểm thử cục bộ:
  - `npm run check:rule10`, `npm run check:guardrails`, `npm run check:report-integrity`, `npm run check:log-hygiene`
  - `npm run test:pr2-d1-ci` (`23/23` PASS)
  - `npm run test:ch9-cicd-hardening` (`Suite #115` PASS), `npm run test:ch10a-refactor-qr-p2` (`Suite #116` PASS), `npm run test:ch10b-autoshop-sourcing` (`Suite #117` PASS)
  - `npm run test:audit-wave1-p0` (`Suite #118` PASS), `npm run test:audit-wave2-p1` (`Suite #119` PASS), `npm run test:audit-wave3` (`Suite #120` PASS), `npm run test:audit-wave4` (`Suite #121` PASS), `npm run test:audit-wave5` (`Suite #122` PASS)
- Áp dụng & xác minh D1 Production (`47webdanganh`):
  - `node scripts/verify-and-apply-d1-migrations.mjs --remote` → `schema_migrations total=112`, `has_0111=true (3/3 tables, 5/5 idx)`, `has_0112=true (11/11 idx)`, `D1_MIGRATE_VERIFY_EXIT=0`.
- Triển khai đồng bộ:
  - `node scripts/deploy-all.mjs` (`universal-mall-shop` + `admin-universal-mall`)
  - `npx wrangler deploy --config wrangler.d1-guard.toml` (`d1-billing-guard-worker`)
  - `node scripts/verify-pages-release.mjs` xác minh `X-Build-Id` thực tế trên cả 2 trang Pages.

## 4. Lệnh Khôi Phục (`Rollback`)
- Hoàn tác bản vá script nếu cần: `git revert HEAD`
