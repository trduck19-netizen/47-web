# Summary Report: 5-Wave Sitewide Remediation of 106 Issues in `47-web` (16/12/2026)

> **Source Plan Document**: [`docs/bao_cao_ra_soat_bug_toan_san_va_ke_hoach_sua_16_12.md`](bao_cao_ra_soat_bug_toan_san_va_ke_hoach_sua_16_12.md)
> **Financial Policy (Rule 15)**: Strict `$0` — no new paid Cloudflare bindings or plans enabled in `wrangler.toml`.
> **Honest Verification Scope (Rule 14)**: All verification was executed locally in the devbox environment (C-engine `node:sqlite` validated directly against `schema/d1_prod_schema.sql`, local Wrangler D1 cold-apply & `--verify-only` for Migrations `0063..0112`, production Vite + Cloudflare Edge Worker `dist/_worker.js` build, TypeScript Auto-Ratchet, and static guardrail gates). Live Cloudflare Pages deployment and visual browser verification via Chrome DevTools MCP were **not** executed in this remote devbox session.

---

## 1. 5-Wave Execution Summary (106/106 Issues Resolved)

| Wave | Technical Focus | Migration | New Suite | Full Test Result | `tsc:ratchet` Milestone | Commit on `main` |
|---|---|---:|---|---|---:|---|
| **Wave 1** | 16 most critical `P0` issues (SSR XSS, 0-VND MCP bypass, Web Push SSRF, Email PII leak, X402 double-spend, `pay-core`/Affiliate races, Universal QR checkout, 4 runtime crashes, 5 pre-activation fixes for R2/ABA/NOWPayments/Airwallex/DealHunter/VTP) | `0` (`111`) | **Suite `#118`** (`9/9` × 3) | **`118/118` PASS** (`failed=0`) | `814 → 801` (`-13`) | `cf499aeb` |
| **Wave 2** | 26 core `P1` issues (real D1 SQL/Schema parity, wallet/Affiliate/Reaper concurrency, Fail-Closed Signed Token & Passkey L2, remove `/x402-renew` shadowing, Tier-0 DR Backup hardening, `X402TxVerifyBox`/Passkey/Google `renderButton()`/PublicStoreView UI, Antom/KBank/Plain-Text ACK/`REMOTE_MCP`) | `0` (`111`) | **Suite `#119`** (`8/8` × 3) | **`119/119` PASS** (`failed=0`) | `801 → 799` (`-2`) | `bea2707b` |
| **Wave 3** | Integration pre-activation (GHTK staging/form-urlencoded, GHN ward, Discord DM/release, Telegram anti-spam/secret, Sourcing `external_url`, Imagen 4, R2 SLA + Phase 12 cron, Automation/Email), FE↔BE contracts & eliminating re-fetch loops, **Migration `0112`** (`11` indexes, `EXPLAIN QUERY PLAN` 10/10 `USING INDEX`), CI Auto-Rollback fix | **`0112`** (`112`) | **Suite `#120`** (`7/7` × 3) | **`120/120` PASS** (`failed=0`) | `799 → 796` (`-3`) | `341c988e` |
| **Wave 4** | Edge Security (CORS, 6-language CSP, Cache key/HEAD, stale-chunk escape, Buyer MCP single verify, `/api/notifications/subscribe` auth, `sourcing-*` block, arithmetic 8-group IPv6 SSRF, Sourcing 1MiB cap, HITL SHA-256 digest), P2 Finance/Gateways (`depositSepayD1`, `completeQrOrderD1`, Setu/PayOS/SAASPRO, `withdraw.ts`, `escrow_service` code/R2/ROAS cleanup, X402 402 reuse), 6-language SEO/SW/Polling/Auth, 6 missing i18n keys, `UserProfileModal` Top Layer `<dialog>` & Light Mode + 5 Seller modals `Escape` handling | `0` (`112`) | **Suite `#121`** (`7/7` × 3) | **`121/121` PASS** (`failed=0`) | `796 → 795` (`-1`) | `d05cff29` |
| **Wave 5** | Removed **100% `81/81`** native browser dialogs (`window.confirm`/`alert`/`prompt` → `0`) via `AppDialogHost` Top Layer `<dialog>`, wrapped mobile & header CSS in `@layer base`, enabled `/` preloader + preserved unread title badge + cleaned VND currency symbols in non-VI packs, P3 Backend/Gateway hardening (`avatar_url`, removed BANNED/passkey oracles, constant-time `X-Admin-Key`, `mcp_store_rpc`, VAPID PEM, Alipay `livePing` code/sub_code, MoMo `transId="0"`, Universal QR ROAS), deleted dead `orderService.ts`, drove TypeScript debt `< 700` | `0` (`112`) | **Suite `#122`** (`6/6` × 3) | **`122/122` PASS** (`failed=0`) | **`795 → 686`** (`-109`) | Commit #5 (Wave 5 `HEAD`) |

---

## 2. Verified Technical Metrics After Completing All 5 Waves (Extracted Ground Truth)

- **Full Automated Test Suite**: **`122/122` PASS** (`npm run test:quiet`, `failed=0`, `elapsedMs=348747`, `SMART_TEST_EXIT=0`).
- **3-Round Verification Per Wave**: 100% passed across all waves (Round 1: 3× new test suite + related suites + 5 guardrail gates; Round 2: `npm run build` + full-repo `npm run test:quiet`; Round 3 post-commit: `npm run build -- --require-clean` + new suite + `tsc:ratchet -- --verify-only` + `check:guardrails`).
- **TypeScript Auto-Ratchet Gate (`scripts/tsc-baseline.json`)**: Monotonically reduced from **`814` → `686`** (**`-128` TS errors**, beating the `< 700` target, `perFileDiffZeroPassed = true`, `0` errors on every newly created file).
- **Native Browser Dialogs in `src/`**: **`81` → `0`** (`AppDialogHost` using `AccessibleModalShell` Top Layer `<dialog>`, mounted in `App.tsx`, `SellerPortalApp.tsx`, `AdminApp.tsx`).
- **D1 Database & Performance**: **`112` migrations** (`0069..0112` + `d1_service.ts`), DDL snapshot synchronized in `schema/d1_prod_schema.sql`, `10/10` hot queries verified `USING INDEX` (`0` full-table `SCAN`), cold-apply & `--verify-only` on local Wrangler D1 `23/23` PASS (`test:pr2-d1-ci`).
- **Multilingual, Security & Protective Invariants**:
  - `check:i18n`: **`0/0`** violations.
  - `check:locale-parity`: **`0`** discrepancies across 6 languages (`vi`, `en`, `zh`, `lo`, `th`, `ru`) × 6 locale packs (`+0 B` growth on `src/locales/*.json`).
  - `check:hooks`: **`0`** React Hooks ordering violations.
  - `check:rule10`: **`0`** secret/private-key leak violations.
  - `TIER0_RESTRICTED_SCOPE_LIST = 28`, `ALL_SELLER_TABS = 17`, `src/App.tsx <= 1,500` lines (`1,332`), `functions/_worker.ts <= 3,600` lines.
- **Production Bundle Budgets (`npm run build`)**:
  - `AdminApp`: **`237.50 KiB`** (`< 600 KiB`, headroom `362.50 KiB`).
  - `th` locale chunk: **`554.61 KiB`** (`< 570 KiB`).
  - `dist/_worker.js`: **`7.37 MiB`** (`<= 10 MiB`).
  - Total `dist/`: **`78.10 MB`** (`<= 85 MB`, `0` Lean Guard violations).

---

## 3. Pre-Production Checklist (When Deploying / Providing Real Tokens)

1. **Apply Migration `0112` to live D1 `47webdanganh`** on deploy (executed automatically in `npm run deploy:all` / CI workflow via `npm run d1:migrate-verify:deploy`).
2. **100% Pre-Activation Ready**: Once real credentials/tokens are configured via Cloudflare Secrets or the Admin/Seller UI (R2, ABA PayWay, NOWPayments, Airwallex, Alipay CN/Antom, MoMo, SePay, GHTK, GHN, Viettel Post, Resend/Brevo/SendGrid, Telegram Bot, Discord Bot, TikTok/Shopee/AccessTrade Deal Hunter, VAPID Web Push), all API contracts, signatures, timeouts, SSRF/XSS protections, and inventory lock releases have been verified against specification.
3. **Items Held Pending Billing Approval (Rule 15)**: **Phase 10C** (`Workers Paid`, `R2`, `Vectorize`, `Workers AI`, production `Queues`) remains disabled without auto-activation.
4. **Post-Deploy Live Visual Check**: After deploying `universal-mall-shop` & `admin-universal-mall`, run a quick Chrome DevTools check on Desktop `1366×768` & Mobile `390×844` covering `AppDialogHost`, `UserProfileModal` Top Layer Light/Dark mode, and Universal QR / X402 checkout flows.
