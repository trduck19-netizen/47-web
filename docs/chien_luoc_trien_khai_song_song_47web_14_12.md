# PARALLEL DEPLOYMENT STRATEGY FOR SAVED PLANS (`47-web`) -- 1-SHOT VS 3 ISOLATED LANES

> *Historical workflow strategy translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` | **HEAD:** `313312db` | **Latest Migration:** `functions/migrations/0092_intershop_affiliate_direct_settlement_v1.sql`
- **Referenced Plans:**
  - [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](ke_hoach_chiu_tai_cao_47web_13_12.md) *(High-Traffic Phase 1 in working tree)*
  - [`docs/MASTER_PLAN_47WEB.md`](MASTER_PLAN_47WEB.md) *(Stages `0 -> 5`, v4.3 Gold Master)*
  - [`docs/PLAN_CH6_EXTERNAL_LINKS.md`](PLAN_CH6_EXTERNAL_LINKS.md) *(Stage `6`: `EXTERNAL_LINK`, v1.2 Final)*
  - [`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md) *(Stage `7`: Phase A + Phase B, v1.3 Final)*

---

## 1. Why NOT Run Everything in 1 Session or Share 1 Directory Across 3 Chats

1. **Dirty working tree:** Uncommitted High-Traffic Phase 1 edits (`functions/_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `test_high_traffic_resilience.ts`, `package.json`, `GEMINI.md`); all 3 major plans require `DIRTY_FILES=0` first.
2. **Shared bottleneck files:** `functions/_worker.ts`, `schema/d1_prod_schema.sql`, `functions/migrations/0093_*.sql`, `seller_gateway_shared.ts`, `user_ai_api_service.ts`, `store_api_service.ts`, `UniversalMallView.tsx`, `SellerProductEditorModal.tsx`, and 6 locale files (`src/locales/*.json`) would overwrite each other and collide on migration numbering if edited in a shared folder.
3. **Context, bundle, & billing gates:** Exceeds single-session context limits; `dist/_worker.js` baseline is `7.97 MiB` (watch `8.20 MiB`, hard cap `10.00 MB`); **Rule 15** requires Billing approval before activating R2 (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`), Vectorize, Workers AI (`env.AI`), or Workers Paid.
4. **Hard Phase B dependency:** Stage 7 Phase B (`7.1, 7.4, 7.5`) requires Stages `0 -> 5` (`4.5, 5.1, 5.2, 5.4`) merged on `main`.

---

## 2. Optimal Architecture: Step 0 -> 3 Isolated `git worktree` Lanes -> Sequential Merge -> Phase B

### Step 0 (Single Session -- ~45-75 min, High/Pro + `/goal`)
1. Run **`Template 0`**: finish High-Traffic Phase 1 (`$0`), verify, deploy, commit (`DIRTY_FILES = 0`).
2. Run **`Template 1` (Stage 0)**: add `scripts/run-smart-tests.mjs` (`--quiet` for `83+` suites), update `check-lean-budgets.cjs` and `check-hardcoded-i18n.cjs`, commit to `main`.

### Phase 1 -- 3 Parallel Independent Lanes (1 Dedicated `git worktree` Each)

| Lane | Scope | Suggested Worktree / Branch | Prerequisites |
| :--- | :--- | :--- | :--- |
| **Chat 1 (Core)** | **Master Plan:** `Stage 0.5 -> 1 -> 2 -> 3 -> 4 (4.1-4.5)` | `../47web-wt-core` (`feat/master-ch05-ch4`) | Clean `main` after Stage 0 |
| **Chat 2 (External Links)** | **Stage 6:** Batches `6.1` + `6.2` (`EXTERNAL_LINK`) | `../47web-wt-ch6` (`feat/ch6-external-links`) | 100% order-independent |
| **Chat 3 (Stage 7 Phase A)** | **Stage 7 Phase A:** Batches `7.2` + `7.3` (Payout Risk, SVG Badge, Bounty Board) | `../47web-wt-ch7a` (`feat/ch7-pha-a`) | 100% order-independent |

> **3 Hard Rules for Parallel Lanes:**
> 1. Each lane runs in its own isolated `git worktree` directory (or via `/teamwork` isolated workers).
> 2. **No lane runs `deploy:all` or `d1:migrate-verify:deploy` to Production**; verify locally via `createProdSchemaD1Harness()`, `npm run test:quiet`, `check:i18n`, `check:locale-parity`, `tsc:ratchet`, and Chrome DevTools MCP.
> 3. Commit only to the lane branch; renumber migrations sequentially (`0093_*`, `0094_*`, `0095_*`...) during merge.

### Phase 2 -- Sequential Merge to `main` & Single Production Deploy (~30-50 min)
1. Merge **`Chat 1` -> `Chat 2` -> `Chat 3`** sequentially into `main`.
2. After each merge: assign sequential migration numbers, sync `schema/d1_prod_schema.sql`, resolve minor conflicts in `_worker.ts`, `user_ai_api_service.ts`, `SellerProductEditorModal.tsx`, `src/locales/*.json`, and verify `test:quiet`, `tsc:ratchet`, `check:i18n`, `check:locale-parity`, `check:lean`.
3. Run 1 unified full verification + Chrome DevTools MCP + Production deploy, then prune the 3 temporary worktrees.

### Phase 3 -- Post-Merge Continuation (`Stage 5 -> Stage 7 Phase B`)
1. Confirm **Rule 15 (Cloudflare Billing)** for R2, Vectorize, Workers AI, and Workers Paid.
2. Execute sequentially on clean `main`: **`Stage 5` (`5.1 -> 5.5`)** then **`Stage 7 Phase B` (`7.1 -> 7.4 -> 7.5`)**.

---

## 3. Quick Mode Comparison

| Mode | Speed | Merge Conflict Risk | Context & Error Control |
| :--- | :--- | :--- | :--- |
| **A. Everything in 1 chat** | Slow / stalls mid-way | None (high self-drift risk) | Very poor (`400k+` tokens), risks breaking Rule 15 & `_worker.js` budget |
| **B. 3 parallel `git worktree` lanes / `/teamwork`** | **Fastest** (`3` concurrent tracks) | Medium on `_worker.ts` & `0093+` migrations | Strong after Step 0 (`--quiet`) |
| **C. Rolling single track (1 fresh chat/batch)** | Sequential | **Near 0%** | **Safest & easiest rollback**, no `git worktree` overhead |
