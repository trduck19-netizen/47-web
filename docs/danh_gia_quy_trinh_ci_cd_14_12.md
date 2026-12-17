# CI/CD WORKFLOW AUDIT & DEPLOY OPTIMIZATION REVIEW (`47-web`)

> *Historical operational review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` | **Audited Files:** `.github/workflows/ci-deploy-pages.yml`, `scripts/deploy-all.mjs`, `scripts/verify-pages-release.mjs`, `scripts/build.cjs`, `src/components/TurnstileWidget.tsx`, `src/components/AuthModal.tsx`, `AGENTS.md`, `.agents/rules/release-gates-and-cloudflare.md`, `CHANGELOG.md`.
- **Limitation:** Local `gh` CLI was unauthenticated, so live GitHub Actions run history and GitHub Secrets configuration required manual verification in GitHub UI.

---

## 1. 5-Criteria Comparison (`GitHub Actions` vs Standalone `deploy:all`)

| Check | `Push to main` (CI) | Raw `deploy:all` (Local) | Source Evidence |
| :--- | :--- | :--- | :--- |
| Runs `npm test` | **Yes** | **No** | CI `L66-67`; `deploy-all.mjs` relies on caller running `run-release-verification.mjs` first |
| Secret scan (`check:rule10`) | **Yes** | **No** | CI `L51-52`; `deploy-all.mjs` runs `check:log-hygiene` / `check:utf8-logs` (`L220+`) |
| Production D1 migrations | **Yes** | **Yes** | CI `d1:migrate-verify` (`L129`); local `d1:migrate-verify:deploy` |
| Post-deploy live probes | **Yes** | **No** | CI `/health` (`L165`) & `verify_site`/`verify_html_headers` (`L208-265`); local uses separate `verify-pages-release.mjs` |
| Auto-rollback on failure | **No** | **No** | Both stop without reverting Cloudflare Pages deployments |

- **Confirmed Double-Deploy Issue:** `AGENTS.md §6` ran local `deploy-all.mjs` and then `git push origin main`, immediately re-triggering `.github/workflows/ci-deploy-pages.yml` (except under `paths-ignore` `L10-16`), deploying Workers (`wrangler.queue.toml`, `wrangler.d1-guard.toml`) and both Pages sites twice per release.

---

## 2. 5 Prerequisites Required Before Switching to CI-Only Deploy

1. **Trap A (Critical -- Missing `VITE_*` Build Vars in CI):** `ci-deploy-pages.yml#L62-64` passed only `COMMIT_HASH` to `npm run build -- --require-clean`, omitting `VITE_TURNSTILE_SITE_KEY` (`TurnstileWidget.tsx#L23, L70`) and `VITE_GOOGLE_CLIENT_ID` (`AuthModal.tsx#L22`).
2. **Trap B (Deterministic Failure -- `X-Build-Id` 7 vs 8 Char Mismatch):** `scripts/verify-pages-release.mjs#L36` sliced `.slice(0, 7)` while `ci-deploy-pages.yml#L57` (`git rev-parse --short HEAD`) emitted 8 chars (causing `EXIT=1` on `3f8133c0` & `848ac330` in `CHANGELOG.md#L19-30`); also add CDN propagation retries before asserting `auth_me_unauth` (`401`, `L158-165`).
3. **Trap C (Missing Quality Gates in CI):** Add `tsc:ratchet`, `check:i18n`, `check:locale-parity`, `check:guardrails`, and `check:report-integrity` to CI `test-and-build`.
4. **Trap D (Verify GitHub Secrets & `docs/` Evidence):** Confirm `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_API_TOKEN`, and `CLOUDFLARE_ACCOUNT_ID` succeed end-to-end in GitHub Actions before retiring local deploys.
5. **Trap E (Pages Auto-Rollback & D1/Workers Scope):** Capture each site's `previous_deployment_id` BEFORE deploying `universal-mall-shop` and `admin-universal-mall`; on post-deploy failure, roll back both Pages sites and emit an explicit warning (*"Pages rolled back; D1/Workers remain on new version"*).

---

## 3. Recommended Rollout Sequence
1. Verify Cloudflare secrets & live CI history in GitHub Actions.
2. Pass `VITE_TURNSTILE_SITE_KEY` and `VITE_GOOGLE_CLIENT_ID` into CI Vite build.
3. Fix `.slice(0, 7)` + CDN retries in `scripts/verify-pages-release.mjs` and wire it into CI (`401 auth_me_unauth`).
4. Add missing local quality gates to CI `test-and-build`.
5. Implement dual-site Pages auto-rollback, then update `AGENTS.md §6` to make CI the single deploy path (retaining `deploy:all` for emergencies).
