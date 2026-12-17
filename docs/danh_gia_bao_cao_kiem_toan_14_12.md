# VALIDATION OF GITHUB AUDIT REPORT & `47-web` PLAN ALIGNMENT (14/12/2026)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Scope:** Line-by-line verification against `HEAD 313312db` + working tree (`schema/d1_prod_schema.sql`, `public/sw.js`, `public/_routes.json`, `functions/_worker.ts`, `functions/routes/*`).
- **Live Limitation:** Local `gh` CLI was unauthenticated, so GitHub Actions logs (`#49269911129` / `#49178465598`) were not directly inspected; all repo files were verified directly.

## 1. Overall Verdict: ~95% Accurate
All 6 coordinate refinements in Parts V/VI of the audit report were confirmed and incorporated into [`docs/MASTER_PLAN_47WEB.md`](MASTER_PLAN_47WEB.md):
- **`CRON_SECRET` (`Daily Billing Sweep Cron`):** `.github/workflows/billing-sweep-cron.yml#L15-L21` and `functions/api/cron/billing-sweep.ts#L42-L66` fail closed when `CRON_SECRET` (< 16 chars) is missing; fix requires matching secret config only (no code change).
- **Last 8 commits (`313312db -> de829ac1`):** 100% accurate.
- **D1 Migrations & Constraints:** Confirmed `functions/migrations/` up to `0092_intershop_affiliate_direct_settlement_v1.sql` (no root `migrations/`), and `0` enum `CHECK` constraints blocking new modes on `seller_products`, `seller_product_digital_configs`, `seller_disputes`, or `user_ai_api_keys` (`schema/d1_prod_schema.sql#L1478-L2410`).
- **Post-Split Coordinates (`be0cda2b`):** `GET /api/search` in `customer_experience_routes.ts#L402`; `/api/seller/products/:id/*` ahead of `:id` in `seller_portal_routes.ts#L110-L143`; storefront `/gian-hang/:slug` in `seo_entity_resolvers.ts`; `/game_icons/*` in `game_icon_routes.ts` & `public/sw.js#L72-L92`.

## 2. 1 Major Addition & 3 Precision Refinements
1. **Mandatory 3-Way D1 Registration (`scripts/verify-and-apply-d1-migrations.mjs#L142-L2537`):** Neither CI nor `deploy:all` auto-scans `functions/migrations/*.sql`; every new migration (`0093+_*.sql`) MUST be explicitly registered (apply SQL + post-check) in `scripts/verify-and-apply-d1-migrations.mjs` alongside `schema/d1_prod_schema.sql`.
2. **Function Split in `customer_experience_routes.ts`:** Game comments (`L295, L304`) & `/api/codes/today` (`L336`) reside in `handleCommunityAndEngagementRoutes` (`L61`, invoked at `_worker.ts#L2370`), while `/api/search` (`L402`) resides in `handleCustomerExperienceRoutes` (`L349`, invoked at `_worker.ts#L2674`).
3. **Anchor by Code Block Name in `_worker.ts`:** Reference `/api*` catch-all `404` (`L2677-2678`), `env.ASSETS.fetch` (`L3149`), and `/gian-hang/` SEO check (`L3460`, `resolveSeoEntityMetadata` `L3476`) by block name to survive line shifts.
4. **Dual `POST`/`PUT` `delivery_type` Sync & Scoped `/game_icons/` Removal:** Sync `delivery_type = 'EXTERNAL'` in `seller/products/index.ts#L433` & `[id].ts#L431` (restoring `'AUTO'`/`'MANUAL'` on revert); limit Batch 1.1 `/game_icons/` fallback cleanup to digital commerce cards (`universal-digital`) without touching `News` or out-of-scope legacy fixtures.
