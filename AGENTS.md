# AGENTS.md — Mandatory Core Rules for All Agents (SSOT)

> **3-Tier Memory Architecture**: This file is **Tier 1 (Always-Loaded Core Rules, `< 12 KB`)** shared across all AI agents (Antigravity, Koda, Codex). When working deeply on Cloudflare D1 schemas, UI/i18n, or Cloudflare releases, also read the scoped standards in **Tier 2 (`.agents/rules/*.md`)**.

### 1. Read the Memory System Before Editing Code
Before modifying any file in the `47-web` (`Universal Mall`) workspace, you **MUST** read:
1. [`PROJECT_MEMORY.md`](PROJECT_MEMORY.md): Universal Mall multi-industry platform architecture (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`), D1 database `47webdanganh`, and restricted legacy project directories (`13 web code game`, `3 Codegame store`).
2. [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md): Topic-structured Invariant Taxonomy (top of file) + the 20 most recent active `ISSUE-*` entries.
3. [`CHANGELOG.md`](CHANGELOG.md): Up to 20 most recent release entries (older history archived under `docs/archive/`).
4. [`GIT_WORKFLOW.md`](GIT_WORKFLOW.md): 6-step safe Git workflow.

### 2. Git Management, Newer-Wins Auto-Sync & 6-Item Report Standard
- **Session-Start Newer-Wins Auto-Sync**: At the start of every session (before surveying or editing code), run `git fetch origin --prune` and compare `HEAD` against `origin/main`:
  - If `origin/main` is newer (`behind > 0, ahead == 0`) and the working tree is clean: fast-forward pull immediately (`git pull --ff-only origin main`); if the live site `X-Build-Id` is older than the pulled commit, sync-deploy as well.
  - If local has unpushed newer commits (`ahead > 0, behind == 0`): push to `origin/main` (`git push origin main`).
  - If both sides have diverged with new commits: reconcile safely (`git pull --rebase origin main` or `git stash` -> `pull` -> reapply), preserving the newer changes without losing work.
- **Before / During Edits**: Run `git status` and `git log -n 5 --oneline`; keep edits atomic within a narrow scope; never rewrite unrelated modules unprompted.
- **Zero Destructive Git**: Prefer controlled `git revert` or `git restore <file>`; **STRICTLY FORBIDDEN** to run `git reset --hard`, `git clean -fd`, or `git push --force` without explicit user approval.
- **Standard 6-Item Report**: (1) Root Cause, (2) Modified Files, (3) Tests Executed, (4) Observed Results, (5) Commit ID, (6) Rollback Command.

### 3–5. Root Cause Analysis, Zero Repeat Failures & Regression Testing
- Never repeat a failed approach already documented in `KNOWN_ISSUES.md`. Always establish exact **Root Cause** and **Impact Scope** before editing (no guesswork).
- Every unit/integration test using `node:sqlite` **MUST** load or verify against the real production DDL in [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql) (extracted from `sqlite_master` on D1 `47webdanganh`) — never invent assumed SQLite column names.
- After completing changes: run regression tests and update `CHANGELOG.md` (`<= 20` active entries) + `KNOWN_ISSUES.md` (`<= 350` lines, `<= 20` active issues).

### 6 & 18. Auto-Deploy & Push Reports When Verification Passes
- Once tests and production builds pass all gates: automatically deploy both `universal-mall-shop` and `admin-universal-mall` from the verified artifact bundle (`scripts/deploy-all.mjs`), create/update the report at `docs/bao_cao_<slug>_<dd_mm>.md`, and run `git push origin main` without pausing to ask.
- **Release Versioning**: Whenever the user asks to cut a new release, run `npm run release -- [patch|minor|major] "Release summary"` on a clean working tree to bump `version`, create commit `chore(release): 47-web vX.Y.Z`, attach annotated tag `vX.Y.Z`, and push to GitHub.

### 7. Temporary Test Data & Immediate `finally` Cleanup
- Creating temporary verification records prefixed with `__TEST_VERIFY__` or `test_verify_` is allowed, but you **MUST** delete all of them inside a `finally` block (whether tests PASS or FAIL) and confirm **0 remaining test artifacts** before reporting.

### 8. Auto-Register New API Scopes
- Whenever adding a new admin API endpoint or permission scope: automatically register it in `ALL_API_SCOPES` (`src/admin/modules/ApiKeysModule.tsx`), `hasScope()` (`functions/services/mission_service.ts`), the Create/Edit Scope modal, and sample docs.

### 9. Single-Screen First Admin UI (`1366x768` Zero Horizontal Overflow)
- All admin tables must use `table-fixed w-full` with `<th>` column percentages summing to `100%`, consolidate secondary columns cleanly, use `truncate` + `title`, and keep the Actions column fully visible at `1366x768` / `1280x720` even with the sidebar expanded (`overflowPx <= 0`).
- New admin components must use explicit Light/Dark Tailwind classes (`bg-white dark:bg-slate-900`, `text-slate-900 dark:text-white`), never bare `bg-card` which defaults to storefront dark styling.

### 10. Strict Security for Cloudflare Edge & Public Repository
1. **Zero Hardcoded Secrets**: Store secrets only in Cloudflare Secrets or D1 `mission_ai_api_keys` (as SHA-256 `api_key_hash`, `raw_key = ''`). UI and logs may display only masked `key_prefix`; sample keys must use `CHANGE_ME` or `wcg_sample_00000000000000000000000000000000`.
2. **Fail-Closed Crypto**: Never fall back to static default keys; missing or weak (`< 16` chars) `JWT_SECRET` / `MARKETPLACE_CODE_KEY` / `PEPPER_SALT` must immediately return a server misconfiguration error.
3. **Role-Based Auth**: Authorize strictly via verified session/JWT signatures and D1 roles (`ADMIN` / `SUPER_ADMIN`); never match hardcoded identity strings.
4. **`.gitignore` & Zero Client Pepper**: Block `.env*`, `.dev.vars*`, `*.sqlite*`, `*.db`; never expose `PASSWORD_PEPPER` in any `VITE_*` variable.
5. **Scoped Fail-Closed Turnstile**: When `TURNSTILE_SECRET_KEY` is configured, validate real tokens via `siteverify` (no `'cf_turnstile_verified'` bypass), gated by `ADMIN_TURNSTILE_ENABLED` / `GUEST_TURNSTILE_ENABLED` / registration scope.
6. **Pre-Push Secret Scan (`npm run check:rule10`)**: Ensure `0` secret matches across the entire repository.

### 11. Anti-Hang, Network Timeouts & Loop Breaker
- Always use `curl.exe --max-time 10 --connect-timeout 5` on Windows (never bare `curl` or PowerShell `Invoke-WebRequest` without `-UseBasicParsing`); never use PowerShell `>` redirection to write `.log` files in UTF-16LE (always write UTF-8 via Node `fs` or `cmd /c`).
- Monitor background jobs with a watchdog `<= 60s` (`<= 15s` for fast checks; never end a turn waiting passively).
- **Loop Breaker**: At most 2 attempts for the same failing action (attempt 2 must change method; if still failing, stop and report the root cause).

### 12. Full Bilingual/Multilingual UI & English-First Codebase (`check:i18n` & `check:no-vietnamese`)
- Every new UI feature across both Storefront (`/`, `/en/`, `/vi/`, ...) and Admin Portal must declare symmetric keys in `src/locales/vi.json` & `src/locales/en.json` (and relevant lazy locale packs under `src/locales/packs/`) via `useLanguage()`, achieving `0` violations on `npm run check:i18n` (avoid bare `isEn ?` ternaries in scanned files).
- **English-First Codebase Standard (`npm run check:no-vietnamese`)**: All code, comments, tests, scripts, workflows, and engineering documentation must be written in clear English with **zero Vietnamese diacritics** outside the 9 allowlisted user-facing Vietnamese locale pack files (`src/locales/vi.json`, `src/locales/packs/*-vi.json` including `src/locales/packs/guide-vi.json`, and `functions/locales/telegram-bot-vi.json`).

### 13. Stay Focused on Current Request & Prevent Context Drift
- Focus 100% on the current `<USER_REQUEST>`; ignore stale attachments carried over after context compaction if unrelated to the active request.

### 14. 5-Gate Engineering Controls & TypeScript Auto-Ratchet
1. **Exhaustive Pre/Post Grep**: Run full `git grep -nE` before and after renaming any UI label.
2. **Zero-Manual-Copy Numbers**: Extract all release report metrics automatically from current-run logs/JSON (`scripts/extract-release-metrics.mjs`).
3. **In-Repo UTF-8 Evidence**: Every evidence log (`docs/*.log`, `docs/release_verification_summary.json`) must be UTF-8 without BOM and committed to Git (never cite files in `scratch/` or `/tmp`).
4. **Per-File TSC Diff-Zero & Auto-Ratchet**: New TS files must have `0` TS errors; modified files must not exceed their baseline error count in `scripts/tsc-baseline.json` (`errorsAfter <= baselineByFile`); repo-wide error count ratchets strictly downward (`<= TSC_PASS2_BASELINE_CURRENT`).
5. **Scoped Precision & Live Ground Truth**: State exact verification scope (never extrapolate a subset check into a universal claim) and measure live HTTP/JSON ground truth.

### 15 & 19. Pre-Plan Reconnaissance & Cloudflare Automation
- **Rule 15**: Automatically execute non-billable Cloudflare configuration tasks; the **sole exception** is paid plans/billable services (Billing), which always require explicit user confirmation first.
- **Rule 19**: Before writing a detailed implementation plan for a new Mall feature, perform read-only reconnaissance of current Cloudflare configuration and live endpoints (never reading or writing secret values) to cross-check against the codebase.
