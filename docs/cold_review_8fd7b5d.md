# Cold-Context Adversarial Review Log — Release `9fe891b` (`ebfc818..9fe891b`)

- **Date**: `2026-12-08`
- **Target Release Chain**: `5514ea3` (Stream A `§1`–`§7`) → `6362e31` (Stream B Seller Telegram Bot Wave 2 + Migration `0081` + Suite `#59`) → `7cef911` (Round 1 Remediation) → `c1a6a8b` (Round 2 Remediation) → `9fe891b` (EN-Scoped `notranslate` preserving Suite `#48` `I1.1`)
- **Final Cold-Context Verdict**: **`PASS`** (`0` P0, `0` P1, `0` P2, `0` LOW remaining)
- **Independent Read-Only Reviewer Subagents**:
  - Round 1 (`ebfc818..6362e31`): `a67575d2-b29e-454d-abd4-1a4c44806cf2` → **`FAIL (fixes required)`** (caught 1 P0, 3 P1, 8 P2, 6 LOW)
  - Round 2 (`6362e31..7cef911`): `22632875-9e6a-4da1-a433-f7096647fdad` → **`FAIL`** (verified P0-1, P1-1..P1-3, 7/8 P2, 5/6 LOW closed; caught `NEW-P1-1`, `NEW-P2-1`, `LOW-4`, `NEW-LOW-1..3`)
  - Round 3 (`7cef911..c1a6a8b`): `22632875-9e6a-4da1-a433-f7096647fdad` → **`PASS`** (`ALL CLOSED`, `0` new findings)
  - Addendum (`c1a6a8b..9fe891b`): `22632875-9e6a-4da1-a433-f7096647fdad` → **`PASS`** (`0` new P0/P1/P2/LOW, Suite `#48` `7/7` + Suite `#59` `10/10`)

---

## Round 1 — Adversarial Audit of `ebfc818..6362e31`

**Verdict: `FAIL (fixes required)`** — Audited all 32 changed/added files against `schema/d1_prod_schema.sql`, runtime handlers, and read-only checks.

### P0 — Critical Security Findings
- **P0-1. Cross-Channel Core Wallet Hijack via Seller-Forged `#tgWebAppData` + 1-Tap `auto_link: true`** (`functions/api/telegram/miniapp-auth.ts:270-307`, `src/utils/telegramMiniApp.ts:17-24`, `src/components/seller/PublicStoreView.tsx:306-335,1223-1281`, `functions/services/seller_telegram_bot_service.ts:1095-1321`):
  - A malicious seller knows their own `bot_token`, could forge `#tgWebAppData=...` for an attacker `telegram_user_id`, and trick a logged-in buyer into clicking `[1-Tap Link Core Wallet]` (`auto_link: true`) to bind the victim's Core Wallet (`linked_member_id`) to the attacker's Telegram account.
  - **Resolution (`7cef911`)**: Removed `auto_link: true` mutation from `/api/telegram/miniapp-auth` (explicitly returns `403 DIRECT_AUTOLINK_DISABLED`); kept `miniapp-auth` strictly read-only seller-scoped buyer recognition (`tgma_v1.*`); routed banner CTA in `PublicStoreView.tsx` to buyer-initiated `POST /api/telegram/seller-link` (`https://t.me/<bot>?start=link_<token>`); added defense-in-depth owner `owner_notify_chat_id` Core Wallet spend block in `createTelegramBotDirectOrder`.

### P1 — High Severity Bugs
- **P1-1. Wave 2.3 Restock Watch Dead in Production (`status = 'ACTIVE'` vs Actual `'APPROVED'`)** (`functions/services/seller_telegram_bot_service.ts:2228`):
  - Production approved products use `status = 'APPROVED'`; querying `status = 'ACTIVE'` caused restock alerts to return `{ attempted: 0, notified: 0 }`.
  - **Resolution (`7cef911`)**: Updated query to `status IN ('APPROVED', 'ACTIVE') AND COALESCE(is_paused, 0) = 0 AND deleted_at IS NULL` and updated Suite `#59` fixtures to `'APPROVED'`.
- **P1-2. Wave 2.3 Order Issue Report Step 2 (`rpr:`) Bypasses Warranty Window Check** (`functions/services/seller_telegram_bot_service.ts:3651-3717`):
  - Step 2 `rpr:` did not join `seller_products` or re-check `warranty_hours`, allowing expired orders to be reported via old chat buttons; fallback was `48h` vs schema default `24h`.
  - **Resolution (`7cef911`)**: Joined `seller_products` in `rpr:`, unified warranty default to `24h`, and re-enforced exact warranty window before `db.batch`.
- **P1-3. Wave 2.2 `/stock` & `/stock_block` Allowed Importing Into `MANUAL` Digital Products & Wiped `stock_quantity`** (`functions/services/seller_telegram_bot_service.ts:2664-2666,2957-2960,3008-3024`):
  - **Resolution (`7cef911`)**: Enforced `product_type = 'digital' AND COALESCE(fulfillment_mode, 'AUTO_VAULT') = 'AUTO_VAULT' AND COALESCE(is_affiliate, 0) = 0` in picker, pre-check, and `db.batch` entry invariant.

### P2 — Medium Severity Bugs & Races
- **P2-1**: Stale `tgMiniAppSession` persisted across SPA store navigation (`PublicStoreView.tsx`) → **Closed in `7cef911`** (reset on `slug` change and top of effect).
- **P2-2**: Per-chat rate limit had callback outbound amplification + JS read-modify-write race (`seller_telegram_bot_service.ts:2384-2425`) → **Closed in `7cef911`** (atomic single-statement D1 `UPDATE ... RETURNING rate_window_count`; strictly 1 outbound alert at `nextCount === 21`).
- **P2-3**: `PublicStoreView` `<dialog>` close (`useEffect`) raced with `SimilarProductsModal` (`useLayoutEffect`) → **Closed in `7cef911`** (`useLayoutEffect` + synchronous `productDialogRef.current.close()` inside `closeProductModal()`).
- **P2-4**: `e2e_live_seller_telegram_bot.mjs:84-89` targeted non-existent Admin URL → **Closed in `7cef911`** (`POST /api/admin/seller-telegram-bots/:sellerId/approve`).
- **P2-5**: Global `_worker.ts` `OPTIONS /api/*` omitted `X-Telegram-Init-Data` / `X-Store-Key` → **Closed in `7cef911`**.
- **P2-6**: `popStateSeqRef` not invalidated on SPA nav/unmount (`src/App.tsx`) → **Closed in `7cef911` + `c1a6a8b`**.
- **P2-7**: Incomplete `/en/*` SSR coverage (`/en/admin`, `/en/*` shell, `og:locale`) → **Fixed in `7cef911` + refined in `c1a6a8b` + `9fe891b`**.
- **P2-8**: `test_owner_notify` rate limit lived in isolate-local `Map` (`actions.ts`) → **Closed in `7cef911`** (moved to durable D1 `security_logs` 10-minute window).

### LOW / INFO Findings
- **LOW-1**: Unconditionally clear `approved_by`/`approved_at`/`approval_note`/`webhook_synced_at` and `seller_telegram_owner_sessions` on token swap (`7cef911`) & on `DELETE` (`c1a6a8b`).
- **LOW-2**: Revert restock watcher to `'ACTIVE'` on non-400/403 transient Telegram send errors (`7cef911`).
- **LOW-3**: Reject duplicate `initData` keys (`401 DUPLICATE_PARAM`) and insert `'miniapp_only'` as `telegram_chat_id` on Mini App visits (`7cef911`).
- **LOW-4**: Align admin hostnames in `html_security_headers.ts` with `_worker.ts:510` (`c1a6a8b`).
- **LOW-5**: Add 3 Wave 2 indexes to `schema/d1_prod_schema.sql` (`7cef911`).
- **LOW-6**: Add EN `altText` to `<SafeNewsCover>` primary & fallback elements (`7cef911` + `c1a6a8b`).

---

## Round 2 — Adversarial Verification of `6362e31..7cef911`

**Verdict: `FAIL`** — Verified `P0-1`, `P1-1`..`P1-3`, `P2-1`..`P2-6`, `P2-8`, `LOW-1`..`LOW-3`, `LOW-5`, `LOW-6` **CLOSED**, and caught:
1. **`NEW-P1-1`**: `isDynamicShellPath` `/en/*` catch-all at `functions/_worker.ts:3770-3771` shadowed `/en/ban-hang*` & `/en/seller-center*` 301 redirects (causing `test_seller_portal_standalone.ts` to fail `45/47`).
2. **`NEW-P2-1`**: `/en/*` catch-all lacked static file extension exclusion (`!/\.[a-zA-Z0-9]+$/`) and exact `/en/admin` boundary.
3. **`LOW-4` (still open)**: `admin-codegame` typo missed `admin-code-game-shop` / `admin-test-code-game-shop`.
4. **`NEW-LOW-1..3`**: Remaining `popStateSeqRef` handlers in `src/App.tsx`, `seller_telegram_owner_sessions` cleanup in `onRequestDelete`, fallback `alt={resolvedAlt}` in `newsImageUtils.tsx`.

---

## Round 3 — Final Sign-Off of `7cef911..c1a6a8b`

- **Audit Scope**: `git diff 7cef911..c1a6a8b` (`5` files, `+22 / -8` lines)
- **Verdict**: **`PASS`** (`0` P0, `0` P1, `0` P2, `0` LOW)

| Item ID | Exact Location (`file:line`) | Status | Verification Summary |
| :--- | :--- | :--- | :--- |
| **NEW-P1-1** (`P2-7`) | `functions/_worker.ts:3771-3778` | **CLOSED** | Excludes `/en/ban-hang*` and `/en/seller-center*` (case-insensitive) so 301 Seller Portal redirects at `functions/_worker.ts:3865-3888` run cleanly (`test_seller_portal_standalone.ts` passes `47/47`). |
| **NEW-P2-1** (`P2-7`) | `functions/_worker.ts:3771-3778` | **CLOSED** | Enforces exact `/en/admin` boundary and `!/\.[a-zA-Z0-9]+$/` exclusion so `/en/*.<ext>` asset requests never return `200 OK text/html`. |
| **LOW-4** | `functions/services/html_security_headers.ts:82-88` | **CLOSED** | 100% parity with `functions/_worker.ts:510` (`admin-universal-mall`, `admin-code-game-shop`, `admin-test-code-game-shop`, `admin.*`). |
| **NEW-LOW-1** (`P2-6`) | `src/App.tsx:1125,2020,2040` | **CLOSED** | `popStateSeqRef.current += 1` added to `handleFilterStoreByGame`, `onSelectNewsSlug`, and `onSelectProduct`. |
| **NEW-LOW-2** (`LOW-1`) | `functions/api/seller/telegram-bot/index.ts:609-612` | **CLOSED** | `onRequestDelete` atomically clears both `seller_telegram_bots` and `seller_telegram_owner_sessions` via `env.DB.batch([...])`. |
| **NEW-LOW-3** (`LOW-6`) | `src/utils/newsImageUtils.tsx:178,228,238` | **CLOSED** | Fallback `<img>` and placeholder text render `resolvedAlt`. |

---

## Final Addendum Sign-Off — Commit `9fe891b` (`git diff c1a6a8b..9fe891b`)

- **Verdict**: **`PASS`** (`0` P0, `0` P1, `0` P2, `0` LOW regressions)
- **Verified Changes (`5` files, `+43 / -30` lines)**:
  1. `index.html:2,41-46`: Removed global `translate="no"`, `notranslate` class, and `<meta name="google" content="notranslate" />` from static VI HTML; scoped `translate="no"` + `notranslate` strictly inside `if (isEnBoot)`.
  2. `functions/_worker.ts:4642-4649`: Scoped SSR injection of `<html translate="no">` and `<meta name="google" content="notranslate" />` strictly inside `if (isEnglishPath)`.
  3. `src/context/LanguageContext.tsx:309-328,363,369,395,415`: Added `applyDocumentLocaleGuard(nextLang)` — applies `translate="no"` + `notranslate` + `<meta name="google" content="notranslate" data-en-notranslate="1">` only when `nextLang === 'en'`, cleaning up on VI.
  4. `scripts/tests/cdp_verify_post_210a396.mjs:193-195` & `scripts/tests/test_post_210a396_and_tg_wave2.ts:187-195`: Aligned assertions with EN-scoped `notranslate` + Suite `#48` `I1.1`.
- **Independent Read-Only Verification Executed by Reviewer (`9fe891b`)**:
  - `node --import tsx scripts/tests/test_post_387393f_handoff_fixes.ts` (Suite `#48` / `I1.1`): **PASS (`7/7`, exit 0)**
  - `node --import tsx scripts/tests/test_post_210a396_and_tg_wave2.ts` (Suite `#59`): **PASS (`10/10`, exit 0)**
  - `node --import tsx scripts/tests/test_seller_portal_standalone.ts`: **PASS (`47/47`, exit 0)**
  - `node --import tsx scripts/tests/test_post_65e387c_refund_shipping_fixes.ts` (Suite `#51`): **PASS (`7/7`, exit 0)**
  - `node scripts/check-hardcoded-i18n.cjs`: **PASS (`77` UI files, `0` violations)**
  - `node scripts/check-rule10-secrets.cjs`: **PASS (`RULE10_DONE`)**

---

## Release Packaging Note (8fd7b5d)
- Commit 8fd7b5d (1 file, +1/-1 line in scripts/tests/test_post_210a396_and_tg_wave2.ts) normalized Windows CRLF in the test readRepo() helper with zero runtime code changes vs signed-off 9fe891b.
