# REVIEW OF GEMINI `MASTER PLAN` V2 FINAL DRAFT FOR `47-web`

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Score:** `~90%` (resolved all V1 blockers: real `7.97 MiB` `dist/_worker.js` baseline / `8.20 MiB` warning / `10.00 MB` hard cap, kept `docs/live_*.log` tracked per `AGENTS.md §14.3` & `RC-4`, added `Template 0` clean-tree gate, required full `83`-suite `--quiet` runs + Chrome DevTools MCP, locked `410 Gone` mode for Game/Giftcode, added async `202 CONFIRMING_ONCHAIN` for `X402_DIRECT`, and caught `SecurityLogsModule.tsx#L26-34` reading RAM mocks instead of D1).

## 4 Precision Adjustments Before Execution

| # | Plan Item | Real Codebase Finding | Adjustment |
| :--- | :--- | :--- | :--- |
| **1** | **Batch 1.3 (`SecurityLogsModule.tsx`)** | `functions/api/admin/security-logs/index.ts#L119-130` (`SECURITY_LOGS_FULL`) returns **`snake_case`**, while `SecurityLogsModule.tsx#L58-162` read **`camelCase`**. | Map `snake_case -> camelCase` and forward `severity`/`page`/`limit` query params. |
| **2** | **Batch 2.2 (`resolveUserAiEndpointPolicy` & `ALL_API_SCOPES`)** | `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L160-254`) governs `wcg_ai_usr_*` (defaulting to `PUBLIC` at `L253`); `/api/mcp/seller` uses `wcg_sk_*` (`store_api_service.ts`); `ALL_API_SCOPES` (`ApiKeysModule.tsx#L283`) governs Admin keys only. | Assign `'shopping'` to `/api/mcp/buyer`, mark `/api/mcp/seller` `FORBIDDEN` for `wcg_ai_usr_*`, enforce Seller scopes in `store_api_service.ts`. |
| **3** | **Batch 1.1 (`410 Gone` & Direct Handler Imports)** | Legacy tests (`test_admin_and_user_api_rbac.ts#L64,L83`, `test_business_logic_wave3_gateways_ops.ts#L51`) directly import handlers (`games/upload-icon.ts`, `games/[slug]/comments/[id].ts`, `admin/free-codes/index.ts`). | Guard handlers directly alongside `_worker.ts` and clarify `/api/admin/free-codes` handling across all 4 tests. |
| **4** | **Batches 2.3 & 3.1 (`reputation_score` & `ALLOWED_CRYPTO_HOSTS`)** | Official Store creation (`d1_service.ts#L2374`, `escrow_service.ts#L84`) omitted `reputation_score`; `seller_crypto_service.ts#L24-31` lacked `'X402_DIRECT'` and HTTPS RPC allowlist. | Pass `reputation_score` in Official Store initializers; extend `CryptoGatewayProvider` with `'X402_DIRECT'` (no mandatory `ipn_secret_encrypted`/`api_key_encrypted`) + `ssrf_service.ts` RPC allowlist. |

- **Working Tree Note (`13/12/2026`):** Commit/clean uncommitted High-Traffic Phase 1 changes (`_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `test_high_traffic_resilience.ts`, `package.json`, `GEMINI.md`) via `Template 0` before starting `docs/MASTER_PLAN_47WEB.md`.
