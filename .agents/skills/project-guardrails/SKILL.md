---
name: project-guardrails
description: Initialize, audit, or upgrade the 5-Layer Anti-Regression System (Swiss-Cheese Engineering Guardrails) for any new or existing project — (1) 3-tier AGENTS.md/GEMINI.md memory avoiding token overflow, (2) topic-grouped KNOWN_ISSUES.md with automatic archiving <= 20 entries, (3) real database schema snapshot (D1/SQLite SSOT) for unit tests, (4) early PreToolUse guard + Git pre-commit hook (blocking UTF-16LE .log files, bare curl, secret leaks), and (5) one-way TypeScript Ratchet gate (Per-File Diff-Zero + Auto-Ratchet). Trigger when the user wants to apply the anti-regression guardrails suite to a new project.
---

# Project Guardrails Starter Kit (5-Layer Swiss-Cheese Defense)

This global skill rapidly replicates the **5-Layer Anti-Regression Architecture** into any local project with a single non-destructive initialization command.

## Globally Active Protection Layers (Enabled by Default Across All Local Projects)

Even before running the starter script on a new repository, every local session automatically benefits from:
1. **Deduplicated global rules**: `C:\Users\farm2\.gemini\config\GEMINI.md` (loaded once without duplicating `AGENTS.md`).
2. **Global `PreToolUse` guard**: `C:\Users\farm2\.gemini\config\hooks.json` + `C:\Users\farm2\.gemini\config\pre_tool_guard.cjs` proactively blocks dangerous commands before execution:
   - Using PowerShell `>` / `>>` / `Out-File` without `-Encoding utf8` to write `.log` files (prevents UTF-16LE BOM corruption).
   - Running bare `curl` or `Invoke-WebRequest` without `-UseBasicParsing` (prevents background hangs).
   - Running interactive UAC installers (`winget install`, `msiexec`).
   - Destructive Git history commands (`git reset --hard`, `git clean -fd`, `git push --force`) — requires explicit user confirmation.

---

## How to Bootstrap the 5 Defense Layers in a New Project (1 Command)

Run the bundled initialization script from the root directory of the target project:

```powershell
node "C:/Users/farm2/.gemini/config/skills/project-guardrails/scripts/init-guardrails.mjs" --target="."
```

If the project uses **Cloudflare D1**, pass the database name to scaffold the live schema exporter (`schema/d1_prod_schema.sql`) and `node:sqlite` unit test loader:

```powershell
node "C:/Users/farm2/.gemini/config/skills/project-guardrails/scripts/init-guardrails.mjs" --target="." --d1="<d1_database_name>"
```

### What the Script Creates (Safe Mode — Does Not Overwrite Existing Files Unless `--force` Is Passed):
1. **`AGENTS.md` + `GEMINI.md` + `.agents/rules/`**: Lean 3-tier memory scaffold (`< 12 KB` combined, never truncated at Antigravity's `24 KB` ceiling).
2. **`KNOWN_ISSUES.md` + `CHANGELOG.md` + `docs/archive/`**: Separates the **Topic-Grouped Invariant Rules Table (A–D)** at the top from a rolling list of at most `20` recent incidents.
3. **`.githooks/pre-commit` + `scripts/pre-commit-guard.mjs`**: Automatically sets `git config core.hooksPath .githooks` to enforce the 20-entry limit, UTF-8 log encoding, and secret-leak scanning before every `git commit`.
4. **`scripts/update-tsc-baseline.mjs`** *(when `tsconfig.json` exists)*: One-way TypeScript Ratchet gate (`scripts/tsc-baseline.json`) — strictly blocks introducing new TS errors in modified or newly created files.
5. **`scripts/export-d1-schema.mjs` + `scripts/lib/d1-schema-test-helper.mjs`** *(when `--d1` is passed)*: Exports real DDL from D1's `sqlite_master` into `schema/d1_prod_schema.sql` so unit tests catch column-name mismatches immediately.
