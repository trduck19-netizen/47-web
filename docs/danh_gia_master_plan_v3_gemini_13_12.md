# REVIEW OF GEMINI `MASTER PLAN v3 (Gold Master)` FOR `47-web`

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Score:** `~97-98%` -- Ready to save as `docs/MASTER_PLAN_47WEB.md` with 2 minor execution notes.

## 1. Confirmed V3 Fixes (100% Aligned with Codebase)
- **Batch 1.1 Auth BEFORE `410` (`ISSUE-424`):** Matches `games/upload-icon.ts#L6-7`, `games/[slug]/comments/[id].ts#L33,L113`, and `admin/crawler/sources.ts` so `401/403` RBAC probes stay green.
- **Batch 1.3 `snake_case -> camelCase` in `SecurityLogsModule.tsx`:** Matches `functions/api/admin/security-logs/index.ts#L119-130` (`SECURITY_LOGS_FULL`) vs `SecurityLogsModule.tsx#L58-162`.
- **Batch 2.2 3-Way Auth Separation:** Explicitly guards `/api/mcp/buyer` (`shopping`) & forbids `/api/mcp/seller` in `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L160-254`, preventing `L253 PUBLIC` fallthrough); aligns `SellerApiKeyRecord` 5 scopes (`store_api_service.ts#L5-19`) separate from Admin `ALL_API_SCOPES` (`ApiKeysModule.tsx#L283`).
- **Batches 2.3 & 3.1:** Passes `reputation_score` in Official Store initializers (`d1_service.ts#L2374`, `escrow_service.ts#L84`) and extends `CryptoGatewayProvider` (`seller_crypto_service.ts#L24`) with `'X402_DIRECT'`.

## 2. 2 Execution Notes
1. **Preserve `IN_SCOPE_UI_FILES` Export in `scripts/check-hardcoded-i18n.cjs` (Stage 0):** 4 existing tests (`test_storefront_6_languages.ts#L863-876`, `test_deal_hunter_multi_platform.ts#L1562-1570`, `test_post_802e12b_audit_fixes.ts#L583-594`, `test_worker_app_modularization_and_readme.ts#L174-177`) assert `IN_SCOPE_UI_FILES` (`length >= 89`). Keep `IN_SCOPE_UI_FILES` & `module.exports` intact while adding the `src/**/*.tsx` ratchet scan (`scripts/i18n-baseline.json`).
2. **Stages 2 & 3 Helper Nuances:** Enforce `authType === 'STORE_API_KEY'` strictly in `/api/mcp/seller` (`verifyStoreApiAccess` accepts 4 token types at `store_api_service.ts#L102-132`); reuse `resolveAndValidateHostDns` (`ssrf_service.ts`) + `safeCryptoFetch` (`seller_crypto_service.ts#L458`); finish committing High-Traffic Phase 1 before running `Template 0`.
