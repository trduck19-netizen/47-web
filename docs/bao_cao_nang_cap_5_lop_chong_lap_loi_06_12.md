# Bao Cao Nang Cap He Thong 5 Lop Chong Lap Lai Loi (`Swiss-Cheese Engineering Guardrails`) — 06/12/2026

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## 1. Pham Vi & Nguyen Tac An Toan
- **Pham vi tac dong**: Chi nang cap kien truc ghi nho, ban chup DDL kiem thu, hooks chan som va cong kiem tra tu dong (`0` chinh sua ma nguon runtime `src/` hoac `functions/`, giu nguyen ban live `387393f` tren `universal-mall-shop` & `admin-universal-mall`).
- **Ap dung 2 tang**: Vua khoa truc tiep trong kho luu tru du an `47 web da nganh`, vua kich hoat o cau hinh toan cuc `C:\Users\farm2\.gemini\config\` kem skill khoi tao 1 lenh `project-guardrails` cho moi du an khac tren may.

## 2. Ket Qua Do Luong Truoc & Sau Nang Cap

| Hang muc | Truoc nang cap | Sau nang cap | Trang thai |
| :--- | :--- | :--- | :--- |
| **`AGENTS.md` + `GEMINI.md` (Workspace)** | `55.059 B` (`GEMINI.md` bi cat cut `3.308 B`, `AGENTS.md` bi loai khoi nap tu dong, link cu `13 web code game`) | **`10.741 B`** (`8.718 B` + `2.023 B`, giam **`80,5%`**, `0` link cu) + 3 rule chuyen de `.agents/rules/*.md` | **PASS** |
| **Rule toan cuc `~/.gemini/config/`** | Nap lap 2 lan (`GEMINI.md` + `AGENTS.md`) | Cat ban sao lap vao `archive_duplicates/AGENTS.md.bak` (`1` ban duy nhat) | **PASS** |
| **`KNOWN_ISSUES.md`** | `988` dong (vuot tran `800` dong cua `read_file`), xep phang theo ngay | **`196` dong** tai moc `ae9f75f` (Bang Quy Chuan 4 Mang A–D o dau + `19` ISSUE; luu tru `ISSUE-375..300` tai `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`). Nguong hien hanh dong bo giua `AGENTS.md` va `scripts/pre-commit-guard.mjs`: **`<= 20` ISSUE hoat dong & `<= 350` dong** | **PASS** |
| **Ban chup Schema D1 that** | Chua co (unit test tu viet `CREATE TABLE` gia dinh) | [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (**`142` bang, `243` index**, `0` dong du lieu) + [`d1-schema-test-helper.mjs`](../scripts/lib/d1-schema-test-helper.mjs) | **PASS** |
| **Chot chan som `PreToolUse` & `pre-commit`** | Chi kiem o cuoi quy trinh pre-deploy | Chan tuc thi `< 25ms` PowerShell `> *.log` UTF-16LE, `curl` tran, `Invoke-WebRequest` thieu `-UseBasicParsing` + Git hook `.githooks/pre-commit` (tai moc `ae9f75f`: `check:utf8-logs` kiem `65` log phat hanh giam sat, `pre-commit-guard` kiem `173` tep cap 1 `docs/*.log`; tai kiem doc lap 4 pham vi tai [`utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log)) | **PASS** |
| **Cong TypeScript `tscPass2`** | Tran tong co dinh `<= 1601` | Giu `<= 1601` + **`Per-File Diff-Zero`** doi chieu tu `baselineSha` (`b8f7b2d`, fail-closed tren shallow clone, CI `fetch-depth: 0`) + **`npm run tsc:ratchet`** ha tran mot chieu (`scripts/tsc-baseline.json`) | **PASS** |

## 3. Bang Chung Kiem Chung Thuc Te & Ghi Chu Minh Bach (Hau Kiem Koda §2, §4, §5a)
- Nhat ky kiem chung UTF-8 tai moc `ae9f75f`: [`docs/guardrails_upgrade_verify_06_12.log`](guardrails_upgrade_verify_06_12.log) (`ALL_GATES_EXIT=0`, ghi phan `check:utf8-logs` gom `65` tep log phat hanh giam sat).
- Nhat ky kiem toan UTF-8 tai lap doc lap 4 pham vi (`scratch/gate_logs_075637c = 10`, `check:utf8-logs = 75`, `pre-commit-guard` `docs/*.log = 186`, de quy `docs/**/*.log = 201`, tat ca `0` loi): [`docs/utf8_docs_full_audit_06_12.log`](utf8_docs_full_audit_06_12.log) (`UTF8_DOCS_FULL_AUDIT_EXIT=0`).
- **Ghi chu minh bach ve commit `ae9f75f`**: Khi chuyen ma 8 tep `.log` UTF-16LE cu trong `docs/` sang UTF-8+LF, commit `ae9f75f` co chuyen ma [`docs/scamer_live_verify.log`](scamer_live_verify.log) (nhat ky tu dot 04/12 build `b1618d1`: `1.378 B` UTF-16LE CRLF → `658 B` UTF-8 LF) — chi chuyen bang ma/ky tu xuong dong, **0** thay doi noi dung hay ma nguon `apps/scamer/**`.
- Bo kiem thu [`scripts/tests/test_engineering_guardrails_v1.ts`](../scripts/tests/test_engineering_guardrails_v1.ts) (`npm run test:guardrails`): **`7/7 PASS`** (bo sung ca #7 kiem `baselineSha` bat commit giua + fail-closed shallow clone + chan `KNOWN_ISSUES.md` 351 dong).
- Hoi quy tuong thich cong phat hanh [`scripts/tests/test_post_4b4e86c_handoff_fixes.ts`](../scripts/tests/test_post_4b4e86c_handoff_fixes.ts): **`8/8 PASS`**.
