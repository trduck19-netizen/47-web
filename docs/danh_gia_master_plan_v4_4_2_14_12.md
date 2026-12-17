# SIGN-OFF: `MASTER PLAN v4.4.2 Final` (`47-web` -- STAGES `0 -> 6`)

> *Historical sign-off translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` | **Baseline:** `HEAD 313312db` + working tree | **Status:** **100% GOLD MASTER** -- zero remaining regressions, coordinate drift, or missing deployment hooks.

## Verified Locks in `v4.4.2 Final`
1. **3-Way D1 Sync (`scripts/verify-and-apply-d1-migrations.mjs`):** Locked across Rule #3, Batches `2.3, 3.1, 3.2, 4.3, 4.5, 5.1-5.4, 6.3`, and `Templates 4, 5, 6C, 7A, 8A-8D, 9A` (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + apply/post-check registration).
2. **Post-Split Coordinates (`be0cda2b`):** Anchored `/api*` catch-all `404` (`Endpoint not found`, around `_worker.ts#L2677-2678`) and `env.ASSETS.fetch` (`L3148-3149`); `/api/seller/products/:id/releases*` ahead of `:id` in `seller_portal_routes.ts#L110-143`; separated `handleCommunityAndEngagementRoutes` (`L61`: comments `L295, 304`, `/api/codes/today` `L336`) and `handleCustomerExperienceRoutes` (`L349`: `GET /api/search` `L402`) in `customer_experience_routes.ts`; covered `game_icon_routes.ts`, `seo_entity_resolvers.ts`, `/api/game-icon` (`_worker.ts#L2335`), and `public/sw.js#L72-92`.
3. **Storefront Aliases & SW Bypass (Stages 2 & 4):** Parallel `/stores/:slug/llms.txt` & `/gian-hang/:slug/llms.txt` (+ `Accept: text/markdown` on `/gian-hang/*`) and `/.well-known/` + `*/llms.txt` bypass in `public/sw.js#L51-59`.
4. **Bidirectional `seller_products.delivery_type` Sync (Stage 6):** Sync `fulfillment_mode = 'EXTERNAL_LINK'`, `delivery_type = 'EXTERNAL'` (`seller/products/index.ts#L433`, `[id].ts#L431`), and `delivery_mode = 'EXTERNAL_LINK'` (`[id].ts#L478`), restoring `'AUTO'`/`'MANUAL'` on revert.
5. **Cron & `v4.4.1` Carry-Over:** Added `CRON_SECRET` (`>= 16` chars) sync reminder for `.github/workflows/billing-sweep-cron.yml` in Batches `4.4` & `5.2`; preserved Starter Kit `v2.0.1`, Rule 15 Optional Bindings, Batch `5.4`, and `Template 0` `.zip` cleanup. Stored single deduplicated copy at [`docs/MASTER_PLAN_47WEB.md`](MASTER_PLAN_47WEB.md).
