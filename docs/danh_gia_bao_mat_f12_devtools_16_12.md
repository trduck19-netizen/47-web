# PRACTICAL SECURITY ASSESSMENT: WHAT USERS SEE IN BROWSER DEVTOOLS (F12) ON UNIVERSAL MALL (`47-web`)

> *Historical security Q&A translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `16/12/2026` | **Baseline:** `HEAD e755c972` (`X-Build-Id: 26c2faa4`)
- **Summary Verdict:** **SAFE against visitors or competitors inspecting F12 DevTools.** No backend Cloudflare Workers code, D1 database, server secrets, shop gateway keys, or unpaid digital inventory is exposed. Operators should still follow browser profile hygiene for `localStorage` sessions.

---

## 1. Explaining Two Artifacts Seen in the Local F12 Screenshot
1. **Long attribute `bis_register="W3sibWFzdGVyIjp0cnVl..."` on `<body>`:** Not emitted by `47-web`. Decoding Base64 reveals `[{"master":true,"extensionId":"eppiocemhmnlbhjplcgkofciiegomcon","adblockerStatus":{...}}]` -- injected locally by a third-party VPN/adblock browser extension.
2. **Red `51` badge in DevTools:** Clean Chromium QA (`16/12`) confirmed `0` Console errors and `0` API `5xx` responses; the local browser's built-in adblocker caused `ERR_BLOCKED_BY_CLIENT` logs.

## 2. Publicly Visible Assets in F12 (100% Expected by Web Design)

| DevTools Tab | Visible Content | Security Assessment |
| :--- | :--- | :--- |
| **Elements / Sources** | HTML/CSS, `.webp` images, 6-language UI dictionaries, minified JS (`sourcemap: false` in `vite.config.ts#L26`, `0` `.map` files in `dist/`). | **Safe** -- original TypeScript source is never shipped. |
| **`VITE_*` Constants** | Only 3 public browser keys: `VITE_TURNSTILE_SITE_KEY`, `VITE_GOOGLE_CLIENT_ID`, `VITE_SITE_URL` (`AuthModal.tsx#L22-L71`). | **Safe** -- `0` secrets or peppers. |
| **Network** | Public catalog/shop data, public QR/account payment details for active checkout, and the user's own authenticated data. | **Safe** -- cross-user and Admin APIs enforce server-verified JWT + D1 RBAC. |
| **Application (Storage)** | Theme (`pine_theme`), local cart state, and the user's own session token (`pine_auth_token`). | **Normal for guests**; see hygiene note below for Admin/Seller devices. |

*(Note: Because Storefront and Admin share `dist/`, `AdminApp-*.js` appears as an empty UI shell; without a server-signed `ADMIN`/`SUPER_ADMIN` JWT, every Admin API returns `401/403`.)*

## 3. Strictly Server-Side Assets Never Visible in F12
1. Full Backend & Payment logic (`functions/_worker.ts`) and 55+ Cloudflare D1 tables (`47webdanganh`).
2. Server secrets: `JWT_SECRET`, `MARKETPLACE_CODE_KEY` (AES-256-GCM master key), `PASSWORD_PEPPER`, `TURNSTILE_SECRET_KEY`.
3. Seller API Keys / Webhook Secrets (SePay, PayOS, HitPay, EasySlip, SlipOK, Discord/Telegram Bots) & MCP/AI keys -- encrypted via AES-256-GCM or SHA-256 hashed; UI receives masked `key_prefix` only.
4. Unpaid digital codes, giftcards, and R2 product files -- decrypted/signed strictly after server-side `PAID` settlement.
5. Other members' passwords (`PBKDF2 + Pepper`) and private PII (`login.ts#L531-L552`).

## 4. Operational Hygiene & Recommended Hardening (Why "Disable F12" Is Harmful)
- **Why blocking F12 / right-click fails & hurts commerce:** Browsers must receive display HTML/CSS/JS; anti-F12 scripts are bypassed in 2 seconds (`view-source:`, pre-opened DevTools, `Deactivate breakpoints`, `curl`), break checkout on split-screen/mobile keyboards via false `outerWidth - innerWidth` triggers, block buyers from copying `P47...` payment memos, and break Lighthouse/automated QA.
- **4 Industry-Standard Hardening Steps:**
  1. Print a bold red **Self-XSS warning** in DevTools Console (like Facebook/Discord/Shopee) warning admins/sellers never to paste untrusted snippets.
  2. Use a dedicated **0-extension browser profile** for Admin/Seller logins (and never stay signed in on shared computers).
  3. Migrate `pine_auth_token` from `localStorage` (`authService.ts#L39`) to **`HttpOnly; Secure; SameSite=Lax` Cookies**, and optionally split Admin chunks out of the Storefront build.
  4. Maintain Selective D1 Projection and replace raw `500` `err.message` strings (`login.ts#L568`, QR webhooks) with generic error messages.
