# MASTER COORDINATION MAP & IMPLEMENTATION ROADMAP `47-web` (14/12/2026)

> *Historical coordination index translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> Unified index of all approved plans in `trduck19-netizen/47-web` as of `14/12/2026` (`HEAD 313312db`, latest migration `0092_intershop_affiliate_direct_settlement_v1.sql`).

---

## 1. Source Plan Registry in `docs/`

| Role | Repository File | Scope & Status at Snapshot |
| :--- | :--- | :--- |
| **High-Traffic Prerequisite** | [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](ke_hoach_chiu_tai_cao_47web_13_12.md) | **Phase 1 (`$0`) in progress** (`_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `package.json`, `test_high_traffic_resilience.ts`). Phases 2-3 await Billing approval. |
| **Master Plan Stages `0 -> 6`** | [`docs/MASTER_PLAN_47WEB.md`](MASTER_PLAN_47WEB.md) | **`v4.4.2 Final` Gold Master** (Stages `0 -> 5`, `seller-mcp-starter.mjs v2.0.1`, Stage `6` `EXTERNAL_LINK`, Templates `0 -> 9B`, locked 3-Way D1 Sync & `be0cda2b`/`313312db` coordinates). |
| **Stage 6 Reference** | [`docs/PLAN_CH6_EXTERNAL_LINKS.md`](PLAN_CH6_EXTERNAL_LINKS.md) | `v1.2 Final` (`EXTERNAL_LINK`, Batches `6.1-6.2`, Templates `9A-9B`), merged into `MASTER_PLAN_47WEB.md`. |
| **Stage 7 Advanced Expansion** | [`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md) | `v1.3 Final` (**Phase A:** independent Batches `7.2`, `7.3`; **Phase B:** Batches `7.1`, `7.4`, `7.5` after Stages `0 -> 5`; Templates `10A -> 10E`). |
| **3-Lane Parallel Strategy** | [`docs/chien_luoc_trien_khai_song_song_47web_14_12.md`](chien_luoc_trien_khai_song_song_47web_14_12.md) | Safe `git worktree` / `/teamwork` guide for 3 parallel tracks. |
| **CI/CD & Rollback Review** | [`docs/danh_gia_quy_trinh_ci_cd_14_12.md`](danh_gia_quy_trinh_ci_cd_14_12.md) | Comparison of `ci-deploy-pages.yml` vs `deploy-all.mjs` + 5 prerequisites before switching deploy flow. |

---

## 2. Dependency-Ordered Execution Graph

```mermaid
flowchart TB
    S0["STEP 0 (Mandatory First): Template 0 (High-Traffic Phase 1 + clean .zip -> DIRTY_FILES=0) -> Template 1 (Stage 0: --quiet Harness)"]
    S0 --> L1["Lane 1: Templates 2 -> 3 -> 4 -> 5 -> 6A..6D -> 7A..7B (Stages 0.5 -> 4.5)"]
    S0 --> L2["Lane 2 (Independent): Templates 9A -> 9B (Stage 6: EXTERNAL_LINK)"]
    S0 --> L3["Lane 3 (Independent): Templates 10A -> 10B (Stage 7 Phase A: Batches 7.2 + 7.3)"]
    L1 --> M["Sequential merge to main (number migrations 0093+) & Deploy"]
    L2 --> M
    L3 --> M
    M --> R15["Confirm Rule 15 (Billing for R2 / Vectorize / Workers AI / Workers Paid)"]
    R15 --> CH5["Stage 5: Templates 8A -> 8B -> 8C -> 8D -> 8E (5.1 -> 5.5)"]
    CH5 --> P7B["Stage 7 Phase B: Template 10C (7.1) -> Template 10D (7.4) -> Template 10E (7.5)"]
```

---

## 3. Quick Batch Lookup (`Template 0 -> Template 10E`)

| Order | Stage / Batch | Template | Source Document | Prerequisites & Mode |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Cleanup + High-Traffic Phase 1** | `Template 0` | `MASTER_PLAN_47WEB.md` + `ke_hoach_chiu_tai_cao_47web_13_12.md` | **Run first** in single session; delete `47web_context_for_gemini.zip`, reach `DIRTY_FILES=0`. |
| **2** | **Stage 0:** `--quiet` Harness | `Template 1` | `MASTER_PLAN_47WEB.md` | **Run second** on clean `main` to cut 83+ test log context usage. |
| **3A** | **Stage 0.5:** Zero TS on Routes/Gateways | `Template 2` | `MASTER_PLAN_47WEB.md` | Start of **Lane 1** (dedicated worktree). |
| **4A** | **Stage 1 (`1.1-1.3`):** Game `410`, `SecurityLogs`, `wcg_sk_*` lock | `Template 3` | `MASTER_PLAN_47WEB.md` | After Stage `0.5` (**Lane 1**). |
| **5A** | **Stage 2 (`2.1-2.3`):** UCP, Buyer/Seller MCP, `mcp_eligible` | `Template 4` | `MASTER_PLAN_47WEB.md` | After Stage `1` (**Lane 1**). |
| **6A** | **Stage 3 (`3.1-3.2`):** `X402_DIRECT` P2P, WebMCP, Passkeys | `Template 5` | `MASTER_PLAN_47WEB.md` | After Stage `2` (**Lane 1**). |
| **7A** | **Stage 4 (`4.1-4.4`):** Per-Shop MCP, ECDSA Liveness, Auto-RFQ, Hourly Lease | `Templates 6A -> 6D` | `MASTER_PLAN_47WEB.md` | After Stage `3` (**Lane 1**). |
| **8A** | **Batch 4.5:** Seller Remote MCP & Starter `v2.0.1` | `Templates 7A -> 7B` | `MASTER_PLAN_47WEB.md` | After Batch `4.4` (**Lane 1**). |
| **3B** | **Stage 6 (`6.1-6.2`):** `EXTERNAL_LINK` | `Templates 9A -> 9B` | `MASTER_PLAN_47WEB.md` / `PLAN_CH6_EXTERNAL_LINKS.md` | **Order-independent** -- **Lane 2** (`git worktree`). |
| **3C** | **Stage 7 Phase A (`7.2-7.3`):** Payout Risk Lock, SVG Badge, Bounty Board | `Templates 10A -> 10B` | `PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` | **Order-independent** -- **Lane 3** (`git worktree`). |
| **9** | **Stage 5 (`5.1-5.5`):** R2, `seller_disputes` SLA, Hybrid Search, HITL, DR Backup | `Templates 8A -> 8E` | `MASTER_PLAN_47WEB.md` | After Batch `4.5` & Rule 15 check for optional bindings. |
| **10** | **Stage 7 Phase B (`7.1, 7.4, 7.5`):** Trials `15 MB`, Multi-Format Bundle + Push, Seller Pro SaaS | `Templates 10C -> 10E` | `PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` | **Final phase** after Stages `0 -> 5` (`7.1 -> 7.4 -> 7.5`). |

---

## 4. 5 Continuous Control Principles
1. **1 Batch per Turn (`DIRTY_FILES=0`):** Never mix 15+ batches into one session; use at most 3 `git worktree` lanes.
2. **`dist/_worker.js` Budget:** Baseline `7.97 MiB`, warning `8.20 MiB`, hard cap `10.00 MB`, `0` external npm SDKs.
3. **D1 & Security Invariants:** Separate `CREATE INDEX` after `ALTER TABLE` (`ISSUE-410`), Auth `401/403` before feature gate (`ISSUE-424`), reuse existing `user_ai_api_keys` columns and `seller_disputes`.
4. **Rule 15 (Cloudflare Billing):** Require explicit user approval before activating paid plans/bindings.
5. **Pre-Commit Gates:** `npm run test:quiet`, `npm run tsc:ratchet`, `npm run check:i18n`, `npm run check:locale-parity` (`6` locales), `npm run check:rule10`, `ALL_SELLER_TABS.length === 17`, Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`). Only run `npm run release` when explicitly requested.
