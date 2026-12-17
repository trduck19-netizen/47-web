# Universal Mall Platform (`universal-commerce-platform`)

Multi-industry e-commerce marketplace and digital utility platform built on **Cloudflare Edge** + **Capacitor Mobile** — unifying a 6-language Storefront, a dedicated Seller Portal (`/seller`), and an Admin Console (`/admin`) under a **Zero Platform Custody** operating model.

- **Storefront**: `https://universal-mall-shop.pages.dev/` (`/en/`, `/vi/`, `/zh/`, `/th/`, `/lo/`, `/ru/`)
- **Seller Portal**: `https://universal-mall-shop.pages.dev/seller` (`/en/seller`)
- **Admin Console**: `https://admin-universal-mall.pages.dev/admin`

---

## System Architecture (5 Tiers)

1. **Frontend (`src/`)**
   - Stack: **React `18.3`**, **TypeScript `5.6`**, **Vite `5`**, **Tailwind CSS `3`**.
   - Supports **6 languages** (`en`, `vi`, `zh`, `lo`, `th`, `ru`) with `en` as the global default, base locale dictionaries under `src/locales/*.json`, and **6 lazy-loaded domain packs** under `src/locales/packs/` (`storefront`, `seller`, `admin-core`, `admin-growth`, `admin-ops`, `admin-ops-b`).
   - Comprises the **Storefront** (`src/App.tsx`, `src/utils/appRoutingHelpers.ts`, `src/hooks/*`, `src/components/app/AppSecondaryModals.tsx`, `src/components/mall/*`), **Seller Portal** (`/seller`, `17` tabs, `src/components/seller/*`), and **Admin Console** (`/admin`, lazy-loaded under `src/admin/modules/`).

2. **Mobile**
   - Mobile app packaging powered by **Capacitor `8`** (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`).

3. **Edge API & SSR (`functions/_worker.ts`, `functions/routes/*`, `functions/api/*`, `functions/services/*`)**
   - **Cloudflare Pages Functions** & **Edge Worker** bundled with `esbuild` into `dist/_worker.js`.
   - Handles SSR SEO (`hreflang`, JSON-LD, dynamic sitemaps), Geo-IP routing (`CF-IPCountry`), Dual-Axis Rate Limiting, PBKDF2/JWT/Passkeys authentication, AI Agent protocols (UCP, `/api/mcp/buyer`, `/api/mcp/seller`, `/api/mcp/stores/:slug`), and commerce API orchestration.

4. **Storage & Queues (`schema/`, `wrangler.toml`, `wrangler.queue.toml`, `wrangler.d1-guard.toml`)**
   - **Cloudflare D1 SQLite (`47webdanganh`)**: **`112` migrations** total (`functions/migrations/0069..0112` plus core schema upgrades in `d1_service.ts`) backed by the canonical DDL snapshot at `schema/d1_prod_schema.sql` (binding IDs are stored solely in `wrangler.toml`, never duplicated in Markdown docs).
   - **Cloudflare KV (`D1_GUARD_KV`)**: Edge D1 Billing Guard circuit breaker protecting quotas and absorbing floods at the edge.
   - **Cloudflare Queues (`scam-risk-sync-queue`)**: Asynchronous shop risk score synchronization via `workers/scam-sync-worker.ts` (with DLQ `scam-risk-sync-dlq`).

5. **Testing & Engineering Guardrails (`scripts/`)**
   - **`123+` automated test suites** (`node --import tsx`) running against real C-engine `node:sqlite` initialized from `schema/d1_prod_schema.sql`.
   - **10-Gate Clean-Worktree Release Verification** (`scripts/run-release-verification.mjs`) & CI/CD Auto-Rollback (`.github/workflows/ci-deploy-pages.yml`) integrating `check:i18n`, `check:no-vietnamese`, `check:hooks`, `check:locale-parity`, `check:lean`, `check:rule10`, `tsc:ratchet`, `check:log-hygiene`, `check:report-integrity`, and `check:guardrails`.

---

## Key Features

- **Direct Payments & Multi-Country Universal QR (Zero Platform Custody)**: Supports **VietQR SePay**, **MoMo**, **Crypto** (`NOWPayments` / `Binance Pay` / `OxaPay` / `X402_DIRECT`), **Alipay**, and the **Universal 4-Engine A2A QR Core** (`LOCAL_EMVCO`, `API_DYNAMIC_QR`, `BALANCE_WEBHOOK`, `SLIP_OCR`) with crisp SVG payment country flags and 10 SSOT digital product categories.
- **Cross-Shop Direct-Settlement Reselling (`SUPPLIER_DIRECT` / `RESELLER_DIRECT`)**: Resellers list supplier products without platform escrow custody; supports `gateway_payee_seller_id` direct routing, atomic wholesale credit limits, and two-way settlement reconciliation (`seller_affiliate_settlements`).
- **AI Agent Commerce & Multi-Platform Deal Discovery (MCP / UCP / Deal Hunter)**: Full MCP protocol support for Buyers, Sellers, and Per-Shop endpoints with default `1`-device limit (configurable `1..50`), Agent HITL approvals, Bounty Board, and anti-abuse Deal Hunter.
- **Per-Shop Telegram & Discord Sales Bots**: Shop-owned bot and webhook integrations for instant `AUTO_VAULT` fulfillment, HTTPS API inventory sourcing via `/api/mcp/seller` (`APPROVAL_REQUIRED` / `AUTO_PUBLISH` modes), order/stock alerts, and instant shop operations.
- **Edge Security & 6-Language Localization**: PBKDF2-SHA256 (`100,000` iterations + `PASSWORD_PEPPER`), AES-GCM (`MARKETPLACE_CODE_KEY`), fail-closed Cloudflare Turnstile, two-layer SSRF protection, and synchronized 6-language i18n.

---

## Setup & Development Commands

### Prerequisites & Environment Variables
- **Node.js `>= 20`** and **`npm`**.
- Copy [`.env.example`](.env.example) to `.dev.vars` (Wrangler/Functions) or `.env` (local Vite), then configure real secrets locally or in the Cloudflare Dashboard (**never commit** `.env*`, `.dev.vars*`, resource IDs, or real secrets to Git):

```ini
# .dev.vars (sample placeholders — NEVER put real secrets, API keys, or resource IDs in the repository)
JWT_SECRET=<YOUR_SECRET>
PASSWORD_PEPPER=<YOUR_SECRET>
ADMIN_API_KEY=<YOUR_SECRET>
MARKETPLACE_CODE_KEY=<YOUR_SECRET>
```

### Install, Develop, Test & Deploy

```bash
# 1. Install dependencies
npm install

# 2. Start Vite dev server (port 3000 with /api proxy)
npm run dev

# 3. Run all automated test suites
npm test

# 4. Production build (i18n + homepage tsc + check:hooks + lean pre/post + Vite + dist/_worker.js)
npm run build

# 5. Deploy both Storefront and Admin Console simultaneously from the verified dist bundle
npm run deploy:all
```

### Engineering Guardrails Commands

| Command | Verification Scope |
| :--- | :--- |
| `npm run check:i18n` | Detects hardcoded Vietnamese strings in UI source files (`src/`) |
| `npm run check:no-vietnamese` | Enforces English-first codebase outside the 7 allowlisted VI locale packs |
| `npm run check:hooks` | AST scan ensuring React Hooks are never called after early `return` statements |
| `npm run check:locale-parity` | Verifies 100% key and `{placeholder}` parity across all 6 `src/locales/*.json` files & packs |
| `npm run check:lean` | Enforces media, JS chunk (`AdminApp`), and `_worker.js` size budgets |
| `npm run check:rule10` | Scans the entire repository to ensure `0` leaked secrets, bot tokens, or private keys |
| `npm run tsc:ratchet` | One-way TypeScript error ratchet & Per-File Diff-Zero gate (`scripts/tsc-baseline.json`) |
| `npm run check:log-hygiene` | Validates `docs/*.log` files are clean UTF-8 without BOM, ANSI codes, or local paths |
| `npm run check:report-integrity` | Verifies release report totals, cold-review math, and committed live probe logs |
| `npm run check:guardrails` | Runs the full pre-commit engineering guardrail suite (`pre-commit-guard.mjs`) |

---

## Internal Documentation (SSOT)

All code contributions, testing, and releases must follow the canonical root documentation:

- [`AGENTS.md`](AGENTS.md) — Mandatory Core Rules for all AI agents and developers (Tier 1 SSOT).
- [`PROJECT_MEMORY.md`](PROJECT_MEMORY.md) — Universal Mall architecture, SSOT domains, D1 schema, and mandatory security principles.
- [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) — Topic-structured invariant taxonomy (Sections A–D) and the 20 most recent active issues.
- [`GIT_WORKFLOW.md`](GIT_WORKFLOW.md) — Safe 6-step Git workflow, commit conventions, and rollback instructions.
- [`CHANGELOG.md`](CHANGELOG.md) — 20 most recent release entries (older history archived under [`docs/archive/`](docs/archive/)).
