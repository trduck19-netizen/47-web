# REVIEW OF `MASTER PLAN v4.4 Final` DRAFT (`47-web`)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` | **Verdict:** Do NOT overwrite `v4.3 Gold Master` directly -- `v4.4` cleanly integrated Stage 6 (`EXTERNAL_LINK v1.2 Final`) and `SecurityLogsModule.tsx` `snake_case`/`camelCase` notes, but introduced **5 regressions** against `v4.3`:

1. **D1 Schema Regression in Batch 5.4 (`Template 8D`):** Re-proposed duplicate columns `auto_approve_limit_core` & `daily_spend_cap_core` on `user_ai_api_keys` (already present as `wallet_permissions` & `daily_spend_limit` in `schema/d1_prod_schema.sql#L2387-2410`), and dropped `resolveUserAiEndpointPolicy` (`L165-180`), Non-Custodial `daily_spent_today` accumulation, `> 20` bulk-edit threshold, and Chrome DevTools MCP.
2. **Dropped `public/templates/seller-mcp-starter.mjs` (`v2.0.1`) Source Code:** Removed embedded `v2.0.1` code block while `Template 7B` still referenced placing it into `public/templates/`.
3. **Dropped Rule 15 (Cloudflare Billing Guard):** Removed explicit Rule 15 notices from Mandatory Rules and Templates `8A`, `8C`, `8E`.
4. **Over-Truncated Stage 5 (`5.1-5.5`) & Verification Gates:** Lost `?? 24` fix at `seller_gateway_shared.ts#L606`, `evidence_json`/`sla_breached_at`, `topK: 24` + `fraud_banned` vector deletion, `500`-row cursor + `?table=` DR backup + 90-day `security_logs`, and `check:i18n` / `check:locale-parity` / Chrome DevTools MCP across Templates `3, 5, 8A-8E, 9B`.
5. **Generic `Template 0`:** Dropped explicit file references for the in-progress High-Traffic Phase 1 working tree (`ke_hoach_chiu_tai_cao_47web_13_12.md`).

- **Recommendation:** Merge Stage 6 (`v1.2 Final`) and the Batch 1.3 `SecurityLogsModule` detail directly onto the locked `v4.3 Gold Master` base to produce a lossless `v4.4.1 / v4.4.2 Gold Master`.
