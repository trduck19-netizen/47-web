# Passkey WebAuthn Fix & High-Contrast Single-Viewport Auth/Register UX Report (2026-12-18)

## 1. Root Cause
1. **Discoverable Passkey Registration Mismatch & Raw Browser Errors**:
   - `POST /api/auth/passkey/login/options` intentionally returned `allowCredentials: []` (discoverable credential login for anti-enumeration), while `POST /api/auth/passkey/register/options` (`functions/routes/passkey_routes.ts`) and `src/utils/webauthnClient.ts` requested `residentKey: 'preferred'` without `requireResidentKey: true`, allowing authenticators to create non-discoverable keys that could not be found during login.
   - Unknown credentials during `POST /api/auth/passkey/login/verify` returned `401` instead of `404`, preventing progressive WebAuthn Signal API cleanup, and client exceptions (`NotAllowedError`, `AbortError`, `InvalidStateError`, `SecurityError`) surfaced raw English `DOMException` messages instead of actionable 6-language guidance.
2. **Low-Contrast Auth Panel & Register Submit Below the Fold**:
   - `.cinematic-auth-panel` rendered with a low-contrast flat black fill (`rgba(6, 6, 10, 0.56)`) and faint border (`rgba(255, 255, 255, 0.14)`), blending into the dark background video.
   - The Register tab stacked 6 vertical rows inside a tall header, pushing the Register submit CTA below the viewport fold at `1366x620` / `1366x768` desktop heights and creating a vertical scrollbar inside the form.

## 2. Modified Files
- `functions/routes/passkey_routes.ts`
- `src/utils/webauthnClient.ts`
- `src/components/auth/PasskeySecurityCard.tsx`
- `src/components/auth/CinematicAuthShell.tsx`
- `src/components/auth/cinematicAuth.css`
- `src/components/AuthModal.tsx`
- `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json`
- `scripts/tests/test_ch3_x402_webmcp_passkeys.ts`
- `scripts/tests/test_plan02_cinematic_auth_shell.ts`
- `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/archive/CHANGELOG_ARCHIVE_2026.md`, `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`
- `docs/visual_evidence/passkey_auth_ux_18_12/*.webp`

## 3. Verification & Automated Gates
- `npm run test:quiet`: **`133/133` suites PASS (`failed = 0`, `264s`)**, including updated Suite `#89` (`6/6 PASS`) and Suite `#124` (`7/7 PASS`).
- `npm run tsc:ratchet`: `502 <= 502` (`perFileDiffZeroPassed = true`).
- `npm run check:i18n`: `0` errors (`175/175` IN_SCOPE, `206` sitewide `0/0`).
- `npm run check:locale-parity`, `check:no-vietnamese`, `check:legal-neutrality`, `check:hooks`, `check:rule10`, `check:guardrails`, `check:utf8-logs`, `check:report-integrity`: ALL PASS.
- `npm run build` + `check:lean`: PASS (`AdminApp = 224.10 KiB < 600 KiB`, `dist/_worker.js = 6.19 MiB < 10 MiB`, `dist = 22.04 MiB`).
- Local Headless Chromium CDP visual verification (`1366x620`, `1366x768`, Mobile `390x844`):
  - Login tab (`1366x620`): `panelOverflowY = 0`, `docOverflowX = 0`, localized Vietnamese `NotAllowedError` banner visible in viewport (`role="alert"`).
  - Register tab (`1366x620` & `1366x768`): `panelOverflowY = 0`, `docOverflowX = 0`, `bothVisibleInSingleViewport = true` (`headingTop = 152`, `submitBottom = 536 <= 620`).
  - Mobile (`390x844`, `/en/login` Register): `docOverflowX = 0`, `panelOverflowY = 0`, `brokenImgs = 0`, `0` console/page errors.
  - WebP visual evidence (`<= 350 KB` each): `docs/visual_evidence/passkey_auth_ux_18_12/`.
