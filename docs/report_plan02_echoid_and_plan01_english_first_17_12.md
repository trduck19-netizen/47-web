# Completion Report: PLAN-02 (ECHOID Cinematic Auth) & PLAN-01 v2 (100% English-First Codebase Standardization)

- **Date:** 2026-12-17
- **Repository:** `trduck19-netizen/47-web` (Universal Mall)
- **Cost Constraint (Rule 15):** `$0` strict (`0` paid Cloudflare bindings added; `PLAN-03` remains paused)
- **D1 Migrations:** `112/112` unchanged (`0` new migrations, `0` DDL alterations)
- **New npm Dependencies:** `0`

---

## 1. Root Cause & Objectives
1. **`PLAN-02` (ECHOID Cinematic Fullscreen Login Synced with Admin Brand Identity):** Storefront (`AuthModal.tsx`) and Admin (`AdminLoginGuard.tsx`) used legacy rounded card modals without a direct `/login` / `/dang-nhap` fullscreen entry experience or shared cinematic brand showcase synced to Admin Brand Identity (`useBrand()`).
2. **`PLAN-01 v2` (Option Pa A — 100% English-First Codebase Standardization):** Prior to this campaign (`HEAD de267803`), `1,197` non-allowlisted files (`62,007` lines) contained Vietnamese diacritics across root docs, `.agents/`, `.github/`, `functions/`, `src/`, `scripts/`, `tests/`, `apps/scamer/`, and `docs/`, including `14` Frontend files comparing backend strings via `.includes(<vietnamese>)`. Option Pa A standardizes `100%` of the codebase and engineering documentation to English + ASCII normalization while preserving all `7` user-facing Vietnamese locale packs (`src/locales/vi.json` + `6` `src/locales/packs/*-vi.json`) for `/vi/` storefronts and portals.

---

## 2. Atomic Commit Chain
| Wave | Commit SHA | Scope |
|---|---|---|
| **PLAN-02** | `16f097cc` | Self-hosted Sora & JetBrains Mono `.woff2` fonts (`110.69 KiB <= 120 KB`), byte-exact CloudFront `media-src` CSP sync, `CinematicAuthShell.tsx` + `cinematicAuth.css`, `AuthModal.tsx`, `AdminLoginGuard.tsx`, direct `/login` & `/dang-nhap` routes, 12 lazy locale packs (`+0 B` on root JSON), Suite `#124` |
| **PLAN-01 Wave 0** | `e70b64d5` | Added `scripts/check-no-vietnamese.mjs` (`npm run check:no-vietnamese`), `src/utils/asciiNormalize.ts`, structured `MISSION_HAS_SUBMISSIONS` / `UNAUTHORIZED` checks, migrated all `14` Frontend `.includes(vi)` files to error codes & ASCII folding |
| **PLAN-01 Wave 1** | `3701ed36` | Translated all `31` root docs, `.agents/`, `.github/`, `public/`, `index.html`, `schema.sql`, `schema/d1_prod_schema.sql` (`AGENTS.md + GEMINI.md = 12,557 B <= 22,000 B`, `KNOWN_ISSUES.md = 145 <= 350` lines) |
| **PLAN-01 Wave 2** | `7c877299` | Translated all `450` files under `functions/` (services, routes, APIs, `_worker.ts`, migration comments/seed ASCII; `0` DDL edits; slimmed `dist/_worker.js` to `5.83 MiB`) |
| **PLAN-01 Wave 3** | `2ddf092a` | Translated all `142` non-VI files under `src/` (data, config, services, admin, components, utils, types, CSS, 12 non-VI locale leak fixes); preserved all `7` VI locale packs (`check:locale-parity` 100%) |
| **PLAN-01 Wave 4** | `f35b0a57` | Translated all `142` files across `scripts/`, `scripts/tests/`, `tests/`, and `apps/scamer/` (Unicode-escaped intentional VI runtime test inputs; `5/5` `apps/scamer` suites PASS) |
| **PLAN-01 Wave 5** | *(final wave commit on `main`)* | Standardized all `429` files in `docs/` (`docs/archive/` condensed citing `de267803`, `16/16` cold-review parity preserved, `258` `.log`/`.txt`/`.json` evidence files ASCII-folded UTF-8 without BOM), permanently wired `check:no-vietnamese` into `scripts/pre-commit-guard.mjs` (Gate #8) & `.github/workflows/ci-deploy-pages.yml`, updated `docs/SHARED_PLANS.md` & `CHANGELOG.md` (`20/20`), added Suite `#125` |

---

## 3. Verification Scope & Observed Results
- **Verification Scope:** Full local repository build, static guardrails, TypeScript ratchet, and automated unit/integration/local-Wrangler E2E test suites (`125/125`). Live Cloudflare Pages deployment is triggered automatically via `.github/workflows/ci-deploy-pages.yml` upon `git push origin main` (no direct Cloudflare deploy credentials exist inside this sandbox).
- **Observed Gate Results:**
  - `npm run check:no-vietnamese`: **PASS** (`0` violating files / `0` violating lines repo-wide, `7` allowlisted VI locale packs).
  - `3x npm run test:plan02-cinematic-auth` (Suite `#124`): **7/7 PASS x 3**.
  - `3x npm run test:plan01-english-first` (Suite `#125`): **6/6 PASS x 3**.
  - `npm run check:i18n`: **PASS** (`vi=5760 en=5760`, `IN_SCOPE 175/175`, `0/0` violations).
  - `npm run check:locale-parity`: **PASS** (`100%` across all 6 languages & 6 lazy packs).
  - `npm run check:hooks`: **PASS** (`0` hook-after-return violations).
  - `npm run check:rule10`: **PASS** (`TOTAL_VIOLATIONS=0`).
  - `npm run check:guardrails`: **PASS** (`CHANGELOG.md = 20/20`, `KNOWN_ISSUES.md = 145 <= 350` lines & `19/20` issues, `AGENTS.md + GEMINI.md = 12,557 B <= 22,000 B`, `coldReviewsChecked = 16`, `noVietnameseGuard = PASS`).
  - `npm run tsc:ratchet -- --verify-only`: **PASS** (`529 <= 529`, `perFileDiffZeroPassed = true`, `0` errors on all new TS files).
  - `npm run build -- --require-clean`: **PASS** (`AdminApp = 224.08 KiB < 600 KiB`, `th = 554.62 KiB < 650 KiB`, `dist/_worker.js = 5.83 MiB < 10.00 MiB`, `dist = 20.97 MiB <= 85.00 MiB`, Lean Guard `4/4` PASS).
  - `npm run test:quiet`: **PASS** (`125/125` suites PASS, `failed = 0`).

---

## 4. Rollback Command
To revert cleanly without destructive Git commands:
```bash
git revert --no-commit HEAD~7..HEAD && git commit -m "revert: rollback PLAN-02 and PLAN-01 v2 waves"
```
