---
trigger: model_decision
description: Mandatory standard when running the 8-gate release verification (run-release-verification.mjs), TypeScript Auto-Ratchet gate, Cloudflare Pages & Workers builds/deployments, and report metric extraction.
---

# Domain Rule 3: 8 Release Verification Gates, Clean Worktree & Cloudflare Deploy

### 1. Build-Once Workflow & 8 Verification Gates (`scripts/run-release-verification.mjs`)
- Run verification inside a clean worktree (`--clean-worktree`), passing auxiliary log env vars (such as `TRUST_E2E_LOG_PATH`) into `OUT_DOCS_DIR` to maintain `DIRTY_FILES=0` across all 8 gates.
- When deploying to Cloudflare Pages via `scripts/deploy-all.mjs`: always deploy the verified bundle (`--use-verified-dist dist --manifest .verified-dist-manifest.json`, keeping the manifest outside `dist/`) and pass the relative, space-free `dist` path to `cmd.exe`.
- Every `.log` file in `docs/` must be UTF-8 without BOM (`npm run check:utf8-logs`). Inside Node functions using `try { return; } finally { ... }`, always assign `process.exitCode` before exiting.

### 2. One-Way TypeScript Ratchet Gate (`scripts/tsc-baseline.json`)
- **Pass 1**: `tsconfig.homepage.json` must have `0` errors (`exit 0`).
- **Pass 2 (`tsconfig.json`)**:
  1. Total repository errors must be `<= maxTotalErrors` in `scripts/tsc-baseline.json` (and `<= TSC_PASS2_BASELINE_CURRENT`).
  2. **Per-File Diff-Zero**: Newly created files must have `0` errors; every file in `git diff` must not exceed its baseline `byFile[file]` error count.
  3. Whenever total errors drop below baseline on the main branch, ratchet the ceiling downward (`--ratchet`).
  4. Type declarations for `.mjs` modules under `moduleResolution: "bundler"` must use the `.d.mts` extension.

### 3. Cloudflare Token Scope Separation & Windows Networking
- Locally: `CLOUDFLARE_API_TOKEN` in env is reserved for `wrangler deploy -c wrangler.queue.toml` / Queues; when running remote D1 commands or `deploy:all` for Pages, unset `CLOUDFLARE_API_TOKEN` in the child process so Wrangler uses its OAuth session (`d1:write` + `pages:write`).
- Every Node script calling `fetch` against Cloudflare Pages on Windows must call `dns.setDefaultResultOrder('ipv4first')` with `AbortSignal.timeout(...)` to prevent IPv6 connection hangs.
- Multi-statement SQL scripts run via Wrangler CLI must be written to a temporary file and executed with `wrangler d1 execute --file=...` (keep schema verification JSON reads in a separate command afterward).

### 4. New Version Release Process (`npm run release`)
- When the user asks to **cut a new release**, run `npm run release -- [patch|minor|major] "Release summary"` from `main` on a completely clean working tree.
- The script automatically bumps `version` in `package.json` & `package-lock.json`, creates commit `chore(release): 47-web vX.Y.Z` (**without** `[skip ci]`), creates annotated tag `vX.Y.Z`, and pushes `main` + tag to `origin` to trigger `.github/workflows/gemini-release-notify.yml`.
