# HIGH-TRAFFIC RESILIENCE & ANTI-OUTAGE UPGRADE PLAN FOR `47-web` (UNIVERSAL MALL)

> *Historical resilience plan translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Date:** `13/12/2026` | **Live Survey Baseline:** `build_id = 3f8133c0` (`https://universal-mall-shop.pages.dev`)  
> **Standards:** `AGENTS.md` (Rules 1-19), `GEMINI.md` (Chrome DevTools MCP `1366x768` & `390x844`, VI & EN), `KNOWN_ISSUES.md` (Section 1 A-D).  
> **Phase 1 Estimate (`$0`):** `35-55 min` (`High/Pro` + `/goal`).

---

## 0. Pre-Locked Decisions (`Auto-Grill`)

| Track | Locked Choice | Rationale |
| :--- | :--- | :--- |
| **Cost Phasing** | **Phase 1** (`$0`, immediate), **Phase 2** (`$5/mo` Billing confirmation), **Phase 3** (R2 + Queues at scale) | Rule 15 compliant: cuts 70-90% idle load immediately at `$0`. |
| **Anti-Cache Stampede** | **Single-Flight Coalescing** + **3s Micro-TTL Epoch** + **15s Order-Epoch Debounce** (immediate on `stock === 0` or Admin/Seller edit) | Prevents D1 thundering herds while preserving *Strict Real Inventory* and `test_catalog_epoch_sync.ts`. |
| **D1 Read Replication** | Enable `read_replication = auto` + restrict `withSession('first-unconstrained')` strictly to **pure public read routes** | Maintains `first-primary` strong consistency for all orders, wallets, `AUTO_VAULT`, auth, chat, and admin paths. |
| **Frontend Polling Cut** | Keep **QR payment (`3.5s`)** & active **Chat** untouched; throttle **4 idle pollers** + `focus`/`visibilitychange` cooldown + `BroadcastChannel` sharing + `429`/`503` backoff | Cuts 70-85% idle tab background traffic without slowing live checkout confirmation. |
| **CPU & D1 Write Hygiene** | Preserve **PBKDF2 100,000 iterations**; drop `ensureSchemaUpgrades` from `login.ts` hot path; push `INFO` `logAdminAudit` to `ctx.waitUntil()` (keep `WARN`/`CRITICAL` synchronous) | Preserves Security Principle 3 (`PROJECT_MEMORY.md`) and zero audit loss on financial events. |
| **Seller Media (`seller_media_assets`)** | **Phase 1:** Client-side WebP pre-compression (`<= 350 KB`) before upload. **Phase 3:** R2 Dual-Read (R2 -> D1 fallback) | Cuts Worker `imagescript` RAM spikes immediately without breaking existing shop media. |

---

## 1. Definition of Done (Phase 1 -- `$0`) & Non-Goals

### Measurable Acceptance Criteria
1. **Cache Stampede Guard (`/api/sync-lite` & `cache_service.ts`):** `100` concurrent cache-miss requests in 1 isolate trigger **exactly `1` D1 query batch**; in-stock purchases (`stock_after > 0`) coalesce `wcg_catalog_epoch_v1` bumps to <= 1 per `15s`, while `stock_after === 0` (`X-Stock-Depleted: 1`) or Admin/Seller edits bump immediately (`0ms`).
2. **Idle Frontend Polling Reduction:** Idle guest tab over `120s` fires `<= 3` background requests; when `platform_wallet_enabled = false`, **0** periodic `/api/auth/me` wallet polls; `focus` + `visibilitychange` burst coalesces to <= 1 call per `15s-30s` cooldown; `429`/`503` honors `Retry-After` with exponential backoff (`2x -> 4x -> max 10m`).
3. **Auth & Audit Hot Path:** `POST /api/auth/login` never runs `ensureSchemaUpgrades(env.DB)`; `enforceEdgeRateLimit` executes before D1 & PBKDF2; `INFO` `logAdminAudit` supports `ctx.waitUntil()`, while `WARN`/`CRITICAL` remain `await`ed.
4. **D1 Read Replication:** `wrangler d1 info 47webdanganh` confirms `read_replication.mode = auto`; public read endpoints use `getPublicReadDb(env)` with clean `env.DB` fallback on `node:sqlite`.
5. **Zero Regressions:** All targeted suites (`test:high-traffic-resilience`, `test:sync-epoch`, `test:sync-ratelimit-health`, `test:d1-billing-kill-switch`, `test:modularization-readme`), `check:hooks`, `check:i18n`, `check:locale-parity`, `check:lean`, `check:rule10`, `tsc:ratchet:log`, `check:guardrails`, `npm run build -- --require-clean`, and Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`) PASS 100%.

### Non-Goals
- Never weaken PBKDF2 (`100,000` iterations), Turnstile/JWT Fail-Closed checks, or `d1_ip_rate_limit.ts`.
- Never route transactional/auth/admin queries to Read Replicas (`first-unconstrained`).
- Never slow active QR checkout (`3.5s`) or open Chat polling.
- Never activate paid Cloudflare plans/R2/Queues without Rule 15 Billing approval.

---

## 2. Live Reconnaissance Ground Truth (`13/12/2026`, `build_id = 3f8133c0`, Rule 19)

| Source | Measured State | High-Traffic Impact |
| :--- | :--- | :--- |
| **D1 `47webdanganh`** | `6.93 MB`, `166` tables, `APAC`, `24,248` reads/24h (`961,730` rows_read), `567` writes/24h, **`read_replication.mode = disabled`** | All global reads hit single APAC primary, contending with order writes. |
| **Live `GET /api/sync-lite`** | `HTTP 200`, `252,260 B` (~252 KB), `CDN-Cache-Control: no-store`, `Server-Timing: epoch=18ms, tombstones=54ms, settings=51ms, products=51ms, d1_total=72ms, total=95ms` | Every request hits Worker + 18ms D1 epoch read; each epoch bump triggers 4 D1 queries across all isolates. |
| **Live `GET /api/games?limit=5`** | `HTTP 200`, `9.9 KB`, `s-maxage=120, stale-while-revalidate=600` | Well cached at HTTP layer; benefits from Read Replica + Single-Flight on miss. |
| **Live `GET /api/health`** | `HTTP 200`, `d1_ms: 7`, `kv_ms: 2`, `kill_switch_active: false` (`D1_GUARD_KV` healthy) | D1 Billing Guard ready (`warn = 5B`, `trip = 20B` rows_read). |
| **`cache_service.ts` + `_worker.ts`** | `shouldBumpCatalogEpoch()` returned `true` on every `POST /api/orders/create` & `/api/seller-orders`; `getCatalogEpoch()` lacked isolate micro-TTL | Every Flash Sale checkout wiped catalog caches globally -> continuous stampede. |
| **Frontend Pollers (`src/`)** | `useAppDataBootstrap.ts` fired mount + `+2s` + `30s` + unthrottled `focus`/`visibilitychange`; `dataService.ts` & `marketingService.ts` lacked tab sharing/cooldown | 3 idle tabs emitted `12-20 req/min` per user. |
| **Auth & Media (`functions/`)** | `login.ts:95` called `ensureSchemaUpgrades(env.DB)` on hot path; `seller/media/upload.ts:23-24` decoded `5 MB` images via `imagescript` in Worker RAM | High risk of Workers `1102` CPU/RAM exhaustion under bursts. |
| **Local Wrangler OAuth** | Has `d1:write`, `pages:write`, `account:read`, `user:read`; lacks `r2`, `queues:write`, `workers_kv:write` | Phase 1 executes 100% today; Phase 3 waits for R2/token provisioning. |

---

## 3. Target Architecture & 3-Phase Implementation

```mermaid
flowchart TD
    U["Users (Storefront / Seller / Admin)"] --> P["Browser Pollers + BroadcastChannel Leader + 429/503 Backoff"]
    P --> E["Cloudflare Edge Worker (_worker.ts)"]
    E --> G1["1. D1_GUARD_KV Kill-Switch (Isolate Cache)"]
    G1 --> G2["2. Edge Sliding-Window Rate Limiter (0 D1)"]
    G2 --> R1{"Request Type?"}
    R1 -->|"Public Reads (/api/sync-lite, /api/games, /api/homepage-sections)"| C["Isolate Micro-TTL Epoch (3s) + Single-Flight + caches.default"]
    C -->|"Cache HIT / 304"| U
    C -->|"Cache MISS (1 query/isolate)"| D1R["D1 Read Replica (first-unconstrained)"]
    R1 -->|"Transactions / Auth / AUTO_VAULT / Admin"| D1W["D1 Primary APAC (first-primary + db.batch Invariant)"]
    D1W -->|"stock > 0: Debounce 15s / stock == 0: Immediate"| EP["Catalog Epoch Update"]
    D1W -->|"INFO Audit: ctx.waitUntil() / CRITICAL: Sync"| LOG["security_logs (Phase 3: Queue Batch)"]
```

- **Vertical Slice:** Implement `cache_service.ts` + `sync-lite.ts` (3s Micro-TTL + Single-Flight + 15s Order-Epoch Coalescing) + `scripts/tests/test_high_traffic_resilience.ts` first, confirming `100` concurrent misses produce `1` D1 batch before modifying frontend pollers and auth hot-path.
- **Phase 1 (`$0`):**
  - `[NEW]` `functions/services/d1_read_replica_service.ts` (`getPublicReadDb(env)`), `src/utils/pollerBackoff.ts`, `scripts/tests/test_high_traffic_resilience.ts`, `scripts/load-test-preview.mjs` (read-only p50/p95/p99 profiler).
  - `[MODIFY]` `functions/services/cache_service.ts`, `functions/_worker.ts`, `functions/api/sync-lite.ts`, `functions/api/games.ts`, `functions/api/homepage-sections.ts`, `functions/api/metrics/synced.ts`, `functions/api/auth/login.ts`, `functions/services/d1_service.ts` (`logAdminAudit` `ctx?.waitUntil`), `src/components/seller/SellerProductGalleryUploader.tsx` (client WebP `<= 350 KB` / `1600px`), `src/hooks/useAppDataBootstrap.ts` (`30s -> 90s` + jitter, skip wallet poll when wallet OFF), `src/services/dataService.ts`, `homepageSectionsService.ts`, `marketingService.ts` (`60s -> 120s`).
  - Enable `read_replication.mode = auto` on D1 `47webdanganh` via Wrangler CLI.
- **Phase 2 (Rule 15 Billing Confirmation):** Evaluate upgrading Cloudflare account `9e6387498b4b3426ea4bd7656ff5142d` to **Workers Paid (`$5/mo`)** (removing `100k req/day` and `10ms CPU/req` caps) and review D1 Billing Guard thresholds (`5B` warn / `20B` trip).
- **Phase 3 (>10,000 daily users, after R2/Token):** R2 Dual-Read for `seller_media_assets`, Cloudflare Queues batching for `INFO` `security_logs` (50 rows/batch), Durable Objects for Realtime Chat/QR status above `2,000+` concurrent users.

---

## 4. Verification & Rollback
- Run automated suites (`test:high-traffic-resilience`, `test:sync-epoch`, `test:sync-ratelimit-health`, `test:d1-billing-kill-switch`, `test:modularization-readme`, all quality/i18n/TS/lean checks), post-deploy read-only probe `node scripts/load-test-preview.mjs --concurrency=30 --requests=150`, and Chrome DevTools MCP (`1366x768` & `390x844`).
- **Rollback (`0` schema changes):** `git revert <commit_sha>` + `npm run deploy:all`, and optionally toggle `read_replication.mode` back to `disabled` without data loss.
