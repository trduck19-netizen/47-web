# GIT_WORKFLOW.md — Professional Git Version Control Workflow

Mandatory Git source-control workflow for the **Universal Mall (`47-web`)** project. Every developer and AI agent must follow each step strictly.

---

## 1. GIT SETUP & REPOSITORY PROTECTION
- **Repository**: Initialized with primary branch `main`, linked to remote `origin` (`https://github.com/trduck19-netizen/47-web.git`).
- **`.gitignore` Security**:
  - Never commit secret files: `.env`, `.env.*`, `.dev.vars*`, private keys `*.pem`, `*.key`, certificates, or API tokens.
  - Exclude dependencies (`node_modules/`), build outputs (`dist/`, `.wrangler/`), temporary files (`scratch/`, `*.tmp`, `*.bak`), and local SQLite files (`*.sqlite*`, `*.db`).
- **History Preservation**: Never erase or rewrite shared Git history (`no forced push`, `no rebase rewrite on shared branch`).

---

## 2. PRE-MODIFICATION RULES
1. **Inspect Repository State**:
   - Run `git status` to review modified and untracked files.
   - Run `git log -n 5 --oneline` to inspect recent commits.
   - Read [`PROJECT_MEMORY.md`](PROJECT_MEMORY.md), [`CHANGELOG.md`](CHANGELOG.md), and [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md).
2. **Identify Root Cause Before Editing**:
   - Begin editing only after understanding current system state and pinpointing the exact root cause.
   - When uncertain, add diagnostic logs or run a targeted verification script to gather evidence — never guess.
3. **Checkpoint Stable State**:
   - Before major refactors, commit the current clean, verified state as a checkpoint.
   - **Never commit broken or unverified code under a stable label.**

---

## 3. IN-FLIGHT MODIFICATION RULES
1. **Atomic Edits**:
   - Restrict changes strictly to the relevant components and functions.
   - Never rewrite unrelated modules without explicit scope.
2. **Continuous Verification**:
   - After each edit, run the production build (`npm run build`), TypeScript ratchet check (`npm run tsc:ratchet`), and relevant regression test suites.
3. **Handling Newly Introduced Errors**:
   - If a new error appears, stop immediately and analyze the cause.
   - Revert the faulty change when needed; **never stack unverified patches on top of broken code.**

---

## 4. POST-MODIFICATION, COMMIT & AUTO-DEPLOY RULES
1. **Commit Readiness Criteria**:
   - Commit only when all required verification gates pass (100% clean build, zero runtime errors, zero inventory/security/guardrail regressions).
2. **Conventional Commit Messages**:
   - Write clear, accurate commit subjects reflecting the exact scope of change.
   - Examples:
     - `fix: resolve video playback freeze`
     - `fix(orders): remove invalid sku column in D1 purchase transaction`
     - `feat(payments): add Universal QR multi-currency validation`
     - `docs: update project memory and changelog`
3. **Update Project Memory**:
   - Record changes in [`CHANGELOG.md`](CHANGELOG.md) (keeping `<= 20` active entries; archive older entries under `docs/archive/`).
   - Document any newly discovered traps or invariants in [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) (keeping `<= 20` active issues and `<= 350` lines).
   - Clearly distinguish Stable releases from Experimental work.
4. **Auto-Deploy & GitHub Sync When Verification Reaches 100% (Owner Mandate)**:
   - Once tests and production builds pass 100% and a clean commit is recorded:
     1. Run `npm run deploy:all` to publish simultaneously to Cloudflare Pages Storefront (`universal-mall-shop`) and Admin Console (`admin-universal-mall`) from the verified `dist/` bundle.
     2. Run `git push origin main` to synchronize commit history with GitHub.
     3. Report verified results and live environment URLs directly to the user without pausing for confirmation.

---

## 5. SAFE RECOVERY & ROLLBACK RULES
1. **Zero Destructive Commands**:
   - **NEVER** run `git reset --hard`, `git clean -fd`, or history-erasing commands without explicit user approval.
2. **Reverting Shared Commits**:
   - Prefer `git revert <commit-id>` to create a safe inverse commit that preserves full audit history.
3. **Restoring Uncommitted Working Tree Changes**:
   - Run `git diff <file>` to inspect exact changes first.
   - Restore only the targeted file or hunk via `git restore <file>` without discarding valid edits elsewhere.

---

## 6. POST-TASK REPORTING STANDARD (6 MANDATORY ITEMS)
After every task or fix, report all 6 items clearly:
1. **Root Cause**: Exact technical explanation of why the issue occurred.
2. **Modified Files**: List of changed files and affected code areas.
3. **Tests Executed**: Exact build, lint, guardrail, and test commands run.
4. **Observed Results**: Actual verified outcomes and machine-extracted metrics.
5. **Commit ID & Message**: Commit hash and Conventional Commit title.
6. **Rollback Method**: Exact command(s) to undo the change safely if needed.
