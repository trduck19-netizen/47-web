# GEMINI.md — Antigravity-Specific Agent Addendum

> All 19 shared Core Rules are loaded directly from [`AGENTS.md`](AGENTS.md) (not duplicated here to preserve the `20,000`-token rules budget and avoid version drift). This file records only Antigravity-specific tooling and workflow constraints:

### 1. Visual Browser Verification & WebP Evidence Archive (Rules 16 & 17)
- For every new feature or UI/user-flow change, **ALWAYS** prioritize **Chrome DevTools MCP** (skill `chrome-devtools`) to verify both Desktop `1366x768` and Mobile `390x844` viewports on both `/` (or `/vi/`) and `/en/`:
  - `list_console_messages`: `0` console errors / `pageerror` exceptions.
  - `list_network_requests`: `0` unexpected `4xx`/`5xx` responses.
  - `evaluate_script`: `overflowPx <= 0` (`scrollWidth <= clientWidth`) and `0` broken images (`naturalWidth === 0`).
  - `take_snapshot` + real `click`/`fill` interactions for the modified feature/UI, followed by a **page reload (F5)** confirming state/data persistence.
- **No Silent Skips:** If the current session cannot connect to `chrome-devtools` MCP, explicitly report the reason to the user (never ignore or mark as passed); use the `browser` subagent or a Headless Chromium E2E script only as a transparently documented fallback.
- When saving browser verification screenshots for release reports: compress to **WebP (`<= 350 KB`/image)** and store alongside logs under `docs/visual_evidence/<slug_date>/` (never inside `public/` or `src/`, and ensure zero secrets per Rule 10).

### 2. Scoped Domain Rules (`.agents/rules/`)
When working in any of the domains below, actively read the corresponding scoped standard:
- **Cloudflare D1 Schema, `db.batch()` Atomicity, Real Column Names & Concurrency**: [`.agents/rules/d1-schema-and-concurrency.md`](.agents/rules/d1-schema-and-concurrency.md)
- **Top Layer `<dialog>`, Focus Restoration, Light/Dark Admin & i18n**: [`.agents/rules/ui-top-layer-and-i18n.md`](.agents/rules/ui-top-layer-and-i18n.md)
- **Release Verification Gates, Clean Worktree, Wrangler & Cloudflare Tokens**: [`.agents/rules/release-gates-and-cloudflare.md`](.agents/rules/release-gates-and-cloudflare.md)

### 3. Locked Roadmap & Post-Discussion Summary Convention
- **Completed Saved Plans (reference progress as needed):** Master Plan Phases `0 -> 8` (`Migration 0106..0110`), the **Consolidated 3-Wave `$0` Roadmap** (`Phases 9/10A/10B`, `Migration 0111`, `Suite #115-#117`), and the **5-Wave 106-Bug Sitewide Remediation Plan (`$0`)** (`Migration 0112`, `Suite #118-#122`, `0` native browser dialogs, `tsc:ratchet = 686 < 700`, report `docs/bao_cao_sua_106_loi_5_dot_16_12.md`) are 100% completed on `main`; **Phase 10C** (`Workers Paid`, `R2`, `Vectorize`, `AI`, `Queues`) remains paused pending explicit Billing approval (**Rule 15**).
- **Cross-Device Shared Plan Ledger (Cloud <-> PC):** All pending implementation plans (`PLAN-01` English-First Repository Cleanup, `PLAN-02` `ECHOID` Cinematic Auth Portal, `PLAN-03` Phase 10C) are tracked centrally in [`docs/SHARED_PLANS.md`](docs/SHARED_PLANS.md) so every environment can read and execute them on request; on PC, update this file only when explicitly instructed by the user.
- **Post-Discussion Documentation Convention:** After every technical review or architectural discussion on `47-web`, automatically export a concise `.md` summary into `docs/`.
