# Full-Site Visual QA & UX Critique Report (`6bb1c1a4`, `2026-12-18`)

- **Date:** `2026-12-18`
- **Deployed Code Commit:** `6bb1c1a4` (`6bb1c1a4b6866ee188ad3fc93265ab8b4dd4322a`)
- **Cloudflare Infrastructure Cost:** `$0` (`0` new D1 migrations [`115/115`], `0` new npm packages, `0` paid Rule 15 bindings; Google OAuth kept OFF; `Pine Game Store` untouched `ACTIVE`)
- **Browser Audit Scope:** `122` Headless Chromium CDP views (`41` live Storefront/Guide/Admin Login + `81` fixture Seller/Admin checks) inspected by `3` independent read-only pixel-auditor subagents (`chrome-devtools` MCP server was not connected in this session; Headless Chromium CDP fallback transparently documented per `GEMINI.md §1`).

---

## 1. Track A — Verified UI Bugs Fixed & Deployed Live (`6bb1c1a4`)

1. **Legacy `"CODE GAME"` Mascot Emblem Replaced Sitewide (`CinematicAuthShell.tsx`, `GuidePortalApp.tsx`):** Mapped default `/logo.png` and `/logo.webp` to `/mall-logo.svg` across Storefront Login, Admin Login Gate, and the entire Guide Portal (preserving `/logo.webp` `onerror` fallback for Suite `#133`).
2. **All 6 Guide Locale Packs Synced to `44 / 22 / 22` MCP Tools (`src/locales/packs/guide-{en,vi,zh,th,lo,ru}.json`):** Fixed stale `34` tool count in `quickAiDesc` (6 languages), stale `16` Buyer MCP tool counts (`vi, zh, th, lo, ru`), and stale `18` Seller MCP tool counts (`vi, zh, th, lo, ru`).
3. **Mobile `390x844` Header Clipping & Touch UX Fixed Across All 3 Portals:**
   - **Seller Landing (`SellerOnboardingLanding.tsx`, `sellerPortalTheme.ts`):** Collapsed `"Back to Mall"` label on `<sm` so `"Pine Seller Center"` never clips to `"Pine Selle..."`; darkened orange hero gradient (`#c2410c -> #b45309`) for WCAG AA contrast; enforced `font-sans` on hero subtitle and raised dark-mode card copy to `dark:text-slate-300`.
   - **Admin Login Gate (`cinematicAuth.css`):** Tightened `<720px` wordmark `font-size: 11px; letter-spacing: 0.06em` so `"PINE UNIVERSAL MALL ADMIN"` no longer clips `"AD..."`; added `color-scheme: dark` removing the stark white Windows native scrollbar.
   - **Guide Portal (`GuidePortalApp.tsx`):** Adjusted mobile topbar spacing (`px-2.5`, `w-9 h-9` menu button, `max-w-[100px]` brand) eliminating right-edge clipping of the theme toggle button; hid desktop `Ctrl K` hint on touch viewports (`hidden sm:inline-flex`); switched canonical banner from `break-all` to `break-words`.
4. **Hero Contrast & Translucent Toast Fixes (`UtilitiesView.tsx`, `GiveawaysView.tsx`, `MarketingNotificationToast.tsx`, `AiQuickExecuteHub.tsx`, `PlatformFeaturesView.tsx`):**
   - Replaced muddy `from-card via-card-hover to-card` hero banners in `UtilitiesView` & `GiveawaysView` with explicit `bg-white dark:bg-slate-900` high-contrast surfaces.
   - Updated `MarketingNotificationToast` copy regex to localize `"just copied a code for ..."` across all 6 languages and swapped translucent `bg-card/95` to solid `bg-white/95 dark:bg-slate-900/95` so background category icons do not bleed through.
   - Added `colorScheme: 'dark'` on dark `<pre>` blocks in `/ai` and `/features` to remove bright white Windows scrollbars.

---

## 2. Track B — Remaining Technical Follow-Ups & UX/Aesthetic Critiques (Pending User Direction)

### Remaining Technical / i18n Debt Discovered During Audit (Dedicated Next Wave)
1. **Vietnamese Copy Overwritten With English Inside `.ts` Data Files (`supportCenterData.ts`, `storefrontMultilangText.ts`):** Because `check:no-vietnamese` forbids Vietnamese diacritics in `.ts` files, `PLAN-01` converted `vi:` strings inside `supportCenterData.ts` (Support quick steps + FAQ categories) and `storefrontMultilangText.ts` (Guest Account cards `accountMemberTitle`, `accountLoginRegisterBtn`, `accountTrackedGamesTitle`, `accountSecurity*`) to English. **Recommended fix:** Move these strings into the 6 lazy `src/locales/packs/storefront-*.json` packs (allowlisted for Vietnamese).
2. **Authenticated Seller (`17` tabs) & Admin (`38` modules) Live Pixel Audit:** In this session's local fixture harness, authenticated Seller & Admin shells fell back to their login/onboarding gates (`authService` session hydration requires full `/api/auth/me` + `pine_current_user` + `adminDataService` seed). Follow-up audit should hydrate full authenticated fixture state (or run against a test account) to visually inspect all `17` Seller tabs and `38` Admin tables at `1366x768` & `390x844`.
3. **Minor Storefront Routing & Copy Items:** `/vi/cua-hang` (`store`) currently renders the same Home hero with `Home` active tab; `PlatformSolutionsView` renders a nested header + duplicate language switcher inside the Storefront layout; `UtilitiesView` filter pills (`Premium Accounts`, `License Keys`, etc.) come from English seed category labels; trending search chips under the search bar show legacy game titles (`Shadow Fight 4`, `Hiep Khach Hanh`).

### UX / Aesthetic Critique Matrix (Scores `1-5/5`)
| Surface | Score | Key Unpolished / Illogical UX Findings & Proposals |
| :--- | :---: | :--- |
| **Login / Auth Portal (`ECHOID`)** | **4.2/5** | Strongest visual design; recommend shortening Admin top-right CTA (`RETURN TO CLIENT STORE (...)` -> `BACK TO STORE`), styling the security notice distinctly from text inputs, and centering the mobile 3D orb behind the card. |
| **Guide Portal & `/ai` Hub** | **4.0/5** | Clean 3-column docs architecture; recommend adding a true Light-Mode variant for the `/ai` hero card (currently dark indigo inside light canvas) and allowing 2-line sidebar titles instead of aggressive truncation. |
| **Storefront Home (Light)** | **3.5/5** | Clean hierarchy, but mixes 5 competing brand colors (emerald header, orange logo, purple hero, royal-blue AI card, teal shop card) with an empty right half on the hero banner; recommend unifying to 1 primary + 1 accent color and moving developer `llms.txt` below consumer categories. |
| **Product Detail Page** | **3.0/5** | On Desktop `1366x768`, `Buy Now` / `Add to Cart` are pushed below the fold by tall vertical spacing; on Mobile `390x844`, the sticky purchase bar stacks atop the 5-tab bottom nav leaving tight content height. Recommend tightening desktop vertical rhythm and hiding global bottom nav when sticky purchase bar is active. |
| **Seller Portal Landing** | **3.0/5** | 3 benefit cards have uneven heading wrap (1 line vs 2 lines) and mixed digital/physical/WebP-jargon copy; bottom 25% of `1366x768` is blank. Recommend equalizing card copy length and adding a compact 3-step merchant onboarding strip. |
| **Sub-Apps (`Deal Hunter`, `Peer Market`, `Giveaways`, `Utilities`, `Shop`, `Solutions`, `Support`, `Account`)** | **2.0–2.5/5** | Visual inconsistency across sub-apps (different hero colors, empty bottom voids when 0 records exist, nested navbar on `/solutions`, game-specific `Tracked Games` card shown to multi-industry guests on `/account`). Recommend adopting one unified page hero template and balanced 2/3-column card grids. |

---

## 3. Verification Proof (`6bb1c1a4`)

- **10-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json)):** **14/14 PASS** (`134/134` suites, `674` pass markers, `0` failed, `tscPass1 = 0`, `tscPass2 = 338 <= 338`, `perFileDiffZeroPassed = true`, `AdminApp-DGqCxvEM.js = 224.02 KiB`, `dist/_worker.js = 6.36 MiB`, `th-B_42pyCp.js = 553.07 KiB`, **`leanMatchesDeployExact = true`**).
- **Build-Once 3-Origin Deploy & Live Parity ([`docs/deploy_all_6bb1c1a4.log`](deploy_all_6bb1c1a4.log), [`docs/verify_pages_release_6bb1c1a4.log`](verify_pages_release_6bb1c1a4.log), [`docs/release_metrics_6bb1c1a4.json`](release_metrics_6bb1c1a4.json)):** `DEPLOY_ALL_EXIT = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`), Shop `8d9470f3`, Admin `0052fc4c`, Guide `7893d7ce`; `PRODUCTION_VERIFY_EXIT = 0` (`X-Build-Id = 6bb1c1a4`, `shop_d1_ms = [11,0,0,0,0]`, `admin_d1_ms = [7,0,0,0,0]`, `guide_verified = true`).
- **Live Post-Fix CDP Verification ([`docs/visual_evidence/full_visual_ux_audit_18_12/cdp_postfix_6bb1c1a4.log`](visual_evidence/full_visual_ux_audit_18_12/cdp_postfix_6bb1c1a4.log)):** **`7/7 PASS`** (`0` console/page errors, `0px` overflow, `0` broken images, `mallSvg = true`, `stale34 = false`, `stale16 = false`, `themeClip = false`, WebP `19.0–66.8 KB <= 350 KB`).

## 4. Rollback Command

```bash
git revert 6bb1c1a4 && git push origin main
```
