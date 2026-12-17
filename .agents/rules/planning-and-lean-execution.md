---
trigger: always_on
---

# Planning (`/plan`), Lean Architecture & Status-Closing Standard (Cloud <-> PC Sync)

> This standard synchronizes all local desktop workflow habits into the Cloud Agent environment (`GitHub` / `Antigravity Cloud`):

### 1. Time Estimate & Optimization Suggestions Before Each Work Batch
- Before executing any multi-step batch or `/plan`, always include a short summary box with:
  1. **Estimated duration** (e.g., `3–8 minutes`, `10–20 minutes`, `25–45 minutes`) based on actual scope (code, tests, build/deploy, browser verification).
  2. **Optimization tips (if helpful):** Recommended model tier and supporting slash commands (`/grill-me`, `/goal`, `/teamwork`, `/compact`).

### 2. Anti-Drift `/plan` Standard (`Auto-Grill` + 3 Multi-Perspective Critique Rounds)
- **Self-Lock Recommended Option (`Auto-Grill`):** Pre-select the optimal recommended option and present it in a **Pre-Locked Decisions Table** at the top of the plan — do not pause for trivial questions *(only ask the user when touching Billing/paid costs, deleting real production data, or sensitive business policies)*.
- **6 Required Closed-Loop Sections:** (1) Measurable `Definition of Done`, (2) `Non-Goals`, (3) Ground-truth audit against real state (code/DB schema/live), (4) **3 Mandatory Critique Rounds** (Round 1: Architecture, DB & Security; Round 2: Users, `1366×768` & Mobile UI, Edge Cases; Round 3: Post-fix guardrails & `Rollback`), (5) Early runnable `Vertical Slice`, (6) Time estimate + `Rollback`.

### 3. 6-Step Lean Architecture (`6-Step Lean Architecture`)
1. Keep `CHANGELOG.md <= 20` recent entries (archive older ones to `docs/archive/`).
2. Lazy-load 100% of Admin modules (`React.lazy()` + skeleton).
3. WebP First (`icon <= 150 KB`, regular images `<= 350 KB`), no duplicate assets under different extensions.
4. Selective SQL Projection (`SELECT` only required columns, enable Edge `Cache-Control`).
5. Automated budget checks (`check-lean-budgets.cjs` pre/post-build).
6. Never embed heavy static JSON/data (`> 300 KB`) inside `_worker.js`.

### 4. Mandatory Closing Status Line
- End every task execution response with exactly one closing status line:
  - `Status: COMPLETED`
  - `Status: INCOMPLETE — Waiting for your response (<reason>)`
  - `Status: INCOMPLETE — Blocked/Error (<reason>)`

### 5. Shared Cross-Platform Plan Ledger on Git (`docs/SHARED_PLANS.md`)
- All pending cross-platform plans (Cloud, PC, other devices) are stored centrally in [`docs/SHARED_PLANS.md`](../../docs/SHARED_PLANS.md).
- Whenever the user asks about an existing plan, requests continuation, or asks to execute a plan on **any platform/device**: always sync `git pull --ff-only origin main`, read `docs/SHARED_PLANS.md` to capture `[ ]`/`[x]` status and constraints, then execute along the locked roadmap.
- **PC-only rule:** On a personal desktop (PC), only edit and push `docs/SHARED_PLANS.md` when explicitly requested by the user.
