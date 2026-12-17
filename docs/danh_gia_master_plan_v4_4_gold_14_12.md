# REVIEW OF `MASTER PLAN v4.4 Gold Master` (`47-web`)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` | **Score:** **`99.5%`** -- All 5 regressions from the earlier `v4.4` draft were fixed (Rule 15 Optional Bindings, full Starter Kit `v2.0.1` with consistent `shop_products.mode`, full Stage 5 `5.1-5.5` technical locks, `SecurityLogsModule.tsx` `L53-170+` + 6-locale/CDP gates, Stage 6 `v1.2 Final`, and High-Traffic `Template 0`).

## 1 Final Micro-Adjustment (Batch `5.4` & `Template 8D`)
- `user_ai_api_service.ts#L31-60, L734, L752` already stores both `wallet_permissions.auto_approve_pay` and `wallet_permissions.per_order_spend_limit` inside `user_ai_api_keys.wallet_permissions`.
- Remove the duplicate `per_order_auto_approve_limit` column proposal and add **only `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1`** (reusing existing `wallet_permissions` + accumulating `daily_spent_today` on Non-Custodial orders).
- **Execution note for `Template 0`:** Delete/exclude temp archive `47web_context_for_gemini.zip` so it is never committed to Git.
