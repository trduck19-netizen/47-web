# Bao Cao Dong Bo Git Cloud (`35c28bcf`) & Va Loi Cong Deploy D1 Remote (`17/12/2026`)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Nguyen Nhan Goc Re (`Root Cause`)
1. **Lech nhip giua GitHub Cloud, May ca nhan va Cloudflare Production**:
   - Phien lam viec tren dam may da day `9` commit moi (`95e7fe9c` → `35c28bcf`, gom Chang 9, Chang 10A/10B, Migrations `0111` & `0112`, va 5 dot va loi `Suite #115` → `Suite #122`) len `origin/main`, trong khi may cuc bo con o `67825610` va 2 trang Cloudflare Pages dang chay `X-Build-Id: 2b967c6c`.
2. **Loi chan cong D1 Remote tren ca GitHub Actions CI (Step 6) va Local Deploy (`ISSUE-451`)**:
   - Trong commit `341c988e`, ham `executeD1Batch({ sql, filePath })` tai `scripts/verify-and-apply-d1-migrations.mjs` tu chuyen moi cau `sql > 3500` ky tu sang `--file=<temp>/batch.sql`.
   - Khi chay `--local`, Wrangler SQLite tra day du mang `results` cho tung cau `SELECT`/`PRAGMA`. Tuy nhien khi chay `--remote`, `wrangler d1 execute --remote --file=... --json` su dung D1 SQL Import API (`/import`) khong tra dong ket qua `SELECT`/`PRAGMA` theo tung cau lenh, lam `inspectRes[1]` rong va bao loi gia `Core table members does not exist yet in target D1.`.

## 2. Tep Da Cap Nhat (`Modified Files`)
- `scripts/verify-and-apply-d1-migrations.mjs`: Chi spill `--file=` cho `filePath` ghi DDL/DML hoac che do `--local`; o che do `--remote`, tach cau lenh an toan theo dau `;` (`splitSqlStatementsPreservingOrder`) va dong goi thanh cac lo `--command=` `<= 6000` ky tu (`packSqlStatementChunks`), noi ket qua JSON bao toan 100% thu tu vi tri.
- `KNOWN_ISSUES.md`: Ghi nhan `ISSUE-451` (`19/20` muc hoat dong).
- `CHANGELOG.md`: Ghi nhan Muc `625` (`19/20` muc gan nhat).

## 3. Kiem Thu & Trien Khai Da Chay (`Tests & Deployment`)
- Keo Fast-Forward `9` commit tu `origin/main` ve may (`67825610..35c28bcf`, `0` xung dot).
- Kiem thu cuc bo:
  - `npm run check:rule10`, `npm run check:guardrails`, `npm run check:report-integrity`, `npm run check:log-hygiene`
  - `npm run test:pr2-d1-ci` (`23/23` PASS)
  - `npm run test:ch9-cicd-hardening` (`Suite #115` PASS), `npm run test:ch10a-refactor-qr-p2` (`Suite #116` PASS), `npm run test:ch10b-autoshop-sourcing` (`Suite #117` PASS)
  - `npm run test:audit-wave1-p0` (`Suite #118` PASS), `npm run test:audit-wave2-p1` (`Suite #119` PASS), `npm run test:audit-wave3` (`Suite #120` PASS), `npm run test:audit-wave4` (`Suite #121` PASS), `npm run test:audit-wave5` (`Suite #122` PASS)
- Ap dung & xac minh D1 Production (`47webdanganh`):
  - `node scripts/verify-and-apply-d1-migrations.mjs --remote` → `schema_migrations total=112`, `has_0111=true (3/3 tables, 5/5 idx)`, `has_0112=true (11/11 idx)`, `D1_MIGRATE_VERIFY_EXIT=0`.
- Trien khai dong bo:
  - `node scripts/deploy-all.mjs` (`universal-mall-shop` + `admin-universal-mall`)
  - `npx wrangler deploy --config wrangler.d1-guard.toml` (`d1-billing-guard-worker`)
  - `node scripts/verify-pages-release.mjs` xac minh `X-Build-Id` thuc te tren ca 2 trang Pages.

## 4. Lenh Khoi Phuc (`Rollback`)
- Hoan tac ban va script neu can: `git revert HEAD`
