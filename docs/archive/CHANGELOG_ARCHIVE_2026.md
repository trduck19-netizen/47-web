# CHANGELOG ARCHIVE 2026 — Condensed English Milestone Index (Releases #1 – #611)

> **Historical Full Log Reference (PLAN-01 v2 English-First Standardization):**
> The complete original Vietnamese release log (673 archived release entries across 49 release dates from initial launch through `2026-12-16`, Releases `#1` – `#607`, 17,423 lines) is preserved losslessly in Git history at commit `de267803`.
> To inspect the verbatim historical Vietnamese archive at any time, run:
> ```bash
> git show de267803:docs/archive/CHANGELOG_ARCHIVE_2026.md
> ```
> Active recent releases (`<= 20` entries per `AGENTS.md` & `pre-commit-guard.mjs`) are maintained in [`CHANGELOG.md`](../../CHANGELOG.md).

---

## 2026 Release Milestone Index

| Era / Release Range | Period | Key Platform Milestones |
| :--- | :---: | :--- |
| **Releases `#1` – `#200`** | Early 2026 | Initial storefront launch on Cloudflare Pages + D1 (`47webdanganh`), member accounts, order checkout, voucher engine, and Admin Portal foundation. |
| **Releases `#201` – `#400`** | Mid 2026 | Multi-industry marketplace transition (`Universal Mall`), Seller Portal (`17` tabs), multi-image product support (up to 10 images), Seller direct payment gateways (Bank Transfer, SePay), and storefront performance/SEO hardening. |
| **Releases `#401` – `#520`** | Oct – Nov 2026 | Real-time Buyer/Seller/Admin messaging platform, trust & reputation scoring, SePay automated daily billing sweeps, two-tier Platform & Shop voucher ledger (`Migration 0065`), and initial MoMo Business Direct gateway (`Migration 0066`). |
| **Releases `#521` – `#575`** | Dec 1 – Dec 8, 2026 | Scam-risk scoring & queues, plug-and-play shipping carriers (GHTK, GHN, Viettel Post), MOIT compliance & legal policy pages, sponsored slots & auctions, Seller Telegram bot, 5-layer Swiss-Cheese engineering guardrails (`pre-commit-guard.mjs`, `pre-tool-guard.cjs`, `schema/d1_prod_schema.sql`, RC-4 release report integrity gate, TypeScript Auto-Ratchet), and 3-tier Admin & User Personal API RBAC (`Suite #60`). |
| **Releases `#576` – `#595`** | Dec 8 – Dec 13, 2026 | Storefront 6-language launch (`vi, en, zh, th, lo, ru`), AI Production Guardrails Waves 1 & 2 (RAG knowledge base `Migration 0082`/`0083`, function-calling tools, multi-model routing), Multi-Tier Shopee/TikTok Deal Hunter (`Migration 0084`), D1 Billing Kill Switch (`Migration 0085`), Shopee-standard storefront UI facelift (`00a5647`), 34-item adversarial audit remediation (`a62c624`), Google OAuth fail-closed hardening, Business Logic Hardening Waves 1–4 (`Migrations 0087`–`0088`), 5-state Seller lifecycle & dynamic quotas (`Migration 0089`), Platform Wallet fail-closed kill switch (`Migration 0090`), direct Crypto & Alipay gateways (`Migration 0091`), and inter-shop affiliate direct settlement (`Migration 0092`). |
| **Releases `#596` – `#601`** | Dec 13 – Dec 15, 2026 | Modularization of `functions/_worker.ts` and `src/App.tsx`, high-traffic Edge cache & epoch sync resilience, and Phase 0.5 TypeScript debt reduction (`1,450 -> 1,312` errors across core routes/services/disputes, `f0a35fa7`). |
| **Release `#602` (`39406cd5`)** | Dec 16, 2026 | Master Plan Wave 1 (`Phases 1, 2, 6, 7A`, `Migrations 0093`–`0095`, `88/88` suites): legacy game/giftcode portal `410 Gone`, D1 Security Logs, UCP / `llms.txt` / Buyer & Seller MCP + Trust Gate, External Link products (`/api/out/:productId`), SVG Trust Badges, and Buyer Bounty Board. |
| **Release `#603` (`70d6200e`)** | Dec 16, 2026 | Master Plan Wave 2 (`Phase 3 -> 4.5`, `Migrations 0096`–`0098`, `94/94` suites): P2P `X402_DIRECT` crypto payments, WebMCP & Passkeys WebAuthn, Per-Shop MCP Server, Pre-Delivery Liveness Hook CAS + ECDSA P-256 receipts, Auto-RFQ `<50ms`, hourly agent billing (`PREPAID_HOURLY_AGENT`), and Seller Remote MCP bridge + starter template `v2.0.1`. |
| **Release `#604` (`02d9c7c2`)** | Dec 16, 2026 | Master Plan Wave 3 (`Phase 5.1–5.5` & `Phase 7B`, `Migrations 0099`–`0105`, `102/102` suites): signed 15-minute R2 digital delivery, license/contract SLA 24h, Hybrid Search & zero-result demand tracking, 5-tier Agent HITL approvals, AES-256-GCM encrypted D1 DR backup, 1-click product trials, multi-format bundles + RFC 8291 Web Push, and Seller Pro SaaS B2B (`$0` optional-binding mode). |
| **Release `#605` (`43a58c65`)** | Dec 16, 2026 | Deep visual & functional audit remediation (11 verified fixes: unified `pine_auth_token`, buyer R2 download button, `REMOTE_MCP_TRIAL` + 15 MB preview uploads, SePay `platform-saas` Kill Switch exemption, HITL approval UI, 6-language home `<h1>`, `103/103` suites). |
| **Release `#606` (`3aff5cee`)** | Dec 16, 2026 | Full-site 6-language translation (`en, zh, th, vi, lo, ru`) via 6 lazy-loaded domain locale packs (`+8,630` keys x 6 = `51,780` translations keeping `th-*.js < 650 KiB`), 6-language Edge SSR/503/429/Seller/Admin unlock, `i18n-baseline` ratcheted `3,277 -> 0` (`201/201` UI files clean), TSC ratcheted `1,311 -> 1,224`, `104/104` suites. |
| **Release `#607` (`8d4a77be`)** | Dec 16, 2026 | Post-audit security & UI hardening: constant-time Edge RAM secret verification for SePay Platform SaaS webhook, `X402_DIRECT` `eth_chainId` / seller payee / replay lock, Admin Dashboard legacy archive drawer, 7 UI/glyph fixes, `dist/_worker.js` minified `8.41 -> 6.99 MiB`, `105/105` suites, and GitHub Actions Linux CI unlock. |
| **Release `#608` (`7ac4206b`)** | Dec 16, 2026 | Serverless `$0` Dual-Mode Discord Sales Bot (`PLATFORM_SHARED` + `/link-shop` & `BYO_BOT` native Web Crypto `Ed25519`), Migration D1 `0106` (`106/106`), 24h SLA in-Discord warranty, Tier-0 scope `SELLER_DISCORD_BOT_MANAGE`, 6-language lazy packs, `106/106` suites (`docs/bao_cao_bot_ban_hang_discord_2_che_do_16_12.md`). |
| **Release `#609` (`a384d728`)** | Dec 16, 2026 | Wave P0 (`0107`, Suite `#107`: Create/Rotate `raw_key` Copy, 1-Tap MCP Copy & default `1`-device cap `1..50`) + Phase 8 Universal QR Payment Core `v1.2 Final` (`0108`, Suite `#108`: 8 native `0-npm` QR standards, 4 engines, 21-currency `BigInt` FX, global `THAI_SLIP_OCR` anti-replay, Q2 Kill Switch & Universal-QR-Only Checkout/Topbar, `108/108` suites, `docs/bao_cao_p0_device_limit_va_ch8_universal_qr_16_12.md`). |
| **Release `#610` (`31c5faf0`)** | Dec 16, 2026 | 10 SSOT Digital Categories (`5x2`), `CountryFlagSvg.tsx` (`22` countries + `EU` + `GLOBAL`), `CF-IPCountry` `$0` geo soft-boost (`?__geo=` sharding on both SSR `cfCache` blocks, `0` `/api/sync-lite` geo leaks), anti-spoofing `MANUAL` flag lock (`0109`, `109/109`), `payeeSellerId` sync, `18` lazy locale packs, Suite `#109` (`109/109` PASS, `docs/bao_cao_danh_muc_so_va_quoc_gia_thanh_toan_16_12.md`). |
| **Release `#611` (`26c2faa4`)** | Dec 16, 2026 | Discord Bot `P0-HOTFIX` (`8c2b88de`: paid-only decryption, 2-step hold release preserving DM fallback, `boundSellerId` & `admin_locked`), `P0.5` parity (`4e299771`), full `13 P1 + 6 P2` sitewide UI fixes (`z-[68]` profile modal, Light Mode contrast, mobile Admin topbar & 24 locale packs), Suite `#110` (`110/110` PASS, `docs/bao_cao_va_toan_bo_loi_16_12.md`). |

---

## Key Guardrails & Verification Anchors
- **Engineering Guardrails (`guardrails` `8/8` PASS)**: Enforced via `scripts/pre-commit-guard.mjs`, `scripts/check-release-report-integrity.mjs`, `scripts/update-tsc-baseline.mjs`, and `scripts/tests/test_engineering_guardrails_v1.ts`.
- **RC-4 Report Integrity**: All cold-review machine sums and committed live probe logs under `docs/` are verified automatically on every release gate run.
- **Full Historical Retrieval**: Use `git show de267803:docs/archive/CHANGELOG_ARCHIVE_2026.md` for full per-release diffs, SHA metrics, and audit trail details prior to Release `#608`.
