# PLAN-04: Storefront Deduplication & "Order History" Redesign (6 Languages)

> **Status:** `[ ] READY_TO_RUN`
> **Estimated Duration:** `25-40 minutes` (3 incremental waves + full regression gates & live browser verification)
> **Recommended Model / Workflow:** Medium / High model in a single clean session (optional `/goal` for uninterrupted end-to-end execution through deployment & browser QA)
> **Language Guardrail (Rule 12):** All source code, comments, tests, and docs outside the 7 allowlisted Vietnamese locale files (`src/locales/vi.json`, `src/locales/packs/*-vi.json`) MUST remain `100%` English (`npm run check:no-vietnamese` = `0`). Write natural accented Vietnamese strictly inside those allowlisted VI locale files.

---

## 1. Pre-Locked Auto-Grill Decisions Table (Recommended)

| Decision Area | Locked Choice (`Recommended`) | Rationale |
| :--- | :--- | :--- |
| **Visual Theme & Layout** | **Preserve 100%** of current Storefront colors, Header, Hero 3-column grid, 10 Digital Categories, and Footer style | User explicitly requested preserving the current visual look and focusing strictly on deduplication + Order History redesign. |
| **Brand Logo + "Mall Home" / "Back to Mall"** | **KEEP BOTH** routing to `subView = 'home'` | Standard e-commerce navigation convention; users expect clicking either the brand header or the home/back button to return home. |
| **Footer Standard Navigation Links** | **KEEP** Seller Portal, Telegram, Download APK, Language Selector, Warranty/Escrow, and all 6 MOIT policy links (`/ho-tro-truc-tuyen`) | Prevents scroll-back friction at page bottom and preserves `scripts/tests/test_moit_compliance_and_policies.ts` (`6/6` required policy links). Refine Column 4 label to `"Help Center & FAQ"` across all 6 locales to distinguish cleanly from `"Online Support"`. |
| **Quick Shortcut Strip Under Hero (`categories_grid`)** | **Deduplicate from 8 -> 4 default enabled shortcuts** (`grid-cols-2 sm:grid-cols-4`), setting the 4 exact Header/Hero duplicates to `defaultEnabled: false` (still toggleable in Admin CMS) | Removes 4 redundant buttons (`shortcut_instant_delivery`, `shortcut_telegram_bot`, `shortcut_open_shop`, `shortcut_support_247`) and fixes duplicate lightning icon (`⚡` -> `✨`) on `shortcut_digital_deals`. |
| **Search Bar Hot-Link (`All (N packs)`)** | **REMOVE** the trailing `allProductsCount` button under the search input (`UniversalMallView.tsx:4072-4076`) while keeping real product keyword suggestions | Duplicates `"All Digital Products"` immediately below and avoids exposing small catalog counts during launch. |
| **Desktop Topbar `Messages` vs Floating `Quick Chat`** | **KEEP Floating `Quick Chat`** (`QuickChatWidget`) & **hide Desktop Topbar `Messages` button** (`UniversalMallView.tsx:3575-3591`), while preserving `/messages` links inside Notifications Popover, per-order `"Chat with Shop"`, and Mobile Bottom Nav tab 4 | Cleans Topbar from 7 -> 6 controls without losing unread badge visibility or full-page `/messages` access; preserves `test_wave1_storefront_admin_fixes.ts` and `test_messaging_platform.ts`. |
| **Mid-Page `vouchers_section` Banner** | Set `defaultEnabled: false` when no custom admin image banner is configured (Admin can re-enable anytime) | Eliminates a second button opening the exact same `ShopeeCouponModal` already prominent in the 4-shortcut strip. |
| **Rename "My Code Vault" -> "Order History"** | Update across **all 6 languages** (`vi, en, zh, th, lo, ru`) in Topbar, Modal, Account view, Support Center, MallSupportModal, and Cart Drawer | Aligns terminology with a modern multi-industry digital & physical marketplace instead of legacy game giftcode framing. |
| **Redesign `MyReceivedCodesModal.tsx`** | Keep existing file path/export (`MyReceivedCodesModal`) & prop (`onOpenReceivedCodes`) for 100% compatibility; upgrade UI to native `<AccessibleModalShell>`, **3 marketplace tabs**, 4-card KPI strip, instant search + 5 status filters, 3-tier e-commerce order cards, masked/revealable key box, R2 download, physical shipment tracking, and real pagination | Uses all fields already returned by `GET /api/my-seller-orders` (`cover_url`, `product_type`, `shipping_carrier`, `tracking_code`, `selected_variant_json`, `pagination`) and fixes empty code boxes on physical/refunded orders. |

---

## 2. Definition of Done (DoD) & Non-Goals

### Measurable DoD
1. **Above-the-Fold Deduplication (`1366x768` & `390x844`):**
   - Quick shortcut strip renders **4 non-duplicate items** by default (`shortcut_protection_168h`, `shortcut_digital_deals` with `✨`, `shortcut_vouchers`, `shortcut_deal_hunter`) in an evenly distributed `grid-cols-2 sm:grid-cols-4` row (`0` duplicate `⚡` icons).
   - Trailing `All (N packs)` button under search input is removed; Desktop Topbar removes redundant `Messages` text button while keeping `QuickChatWidget` floating pill and Notifications Popover / Mobile Bottom Nav access.
   - Reasonable UX links (Brand Logo + `Mall Home` + `Back to Mall`, and Footer links including all 6 MOIT policy links) remain intact.
   - Live D1 `system_settings (key='homepage_sections')` reconciles safely once on read if holding the untouched legacy 8-shortcut default footprint, and `ETag` version increments (`W/"sections-v2-${currentEpoch}"`) so production reflects the clean 4-shortcut strip immediately upon deploy without locking Admin CMS overrides.
2. **6-Language "Order History" Rename & Full Modal Redesign:**
   - Zero legacy `"Code Vault"` / `"T u M a"` user-facing labels remain across all 6 languages (`vi, en, zh, th, lo, ru`).
   - `MyReceivedCodesModal.tsx` uses `<AccessibleModalShell>` centered in the native `<dialog>` Top Layer (removes `sm:pt-[180px]` hack), passes WCAG AA contrast in both Light & Dark themes, defaults to Tab 1 (`My Orders`), renders Guest Card when logged out, KPI strip, search + 5 status filters, 3-tier order cards (product cover thumbnail, parsed variant label, semantic status badge, revealable/copyable code box shown ONLY when non-empty & not refunded, `buyer-r2-download-btn` preserved, physical carrier/tracking card opening `ShippingTrackingModal`, review/confirm-received/chat/dispute actions), and working `Load More` pagination.
3. **All Release & Quality Gates Pass:**
   - `npm run check:no-vietnamese` (`0`), `npm run check:i18n` (`0/0`), `npm run check:locale-parity` (`0`), `npm run check:rule10` (`0`), `npm run tsc:ratchet` (`perFileDiffZeroPassed=true`), `npm test` (`100%` PASS including new Suite `#126`), `npm run build` PASS.
   - Browser verification on Desktop `1366x768` & Mobile `390x844` across `/vi/` and `/en/` (Light & Dark): `0` console/page errors, `0` unexpected `4xx`/`5xx`, `overflowPx <= 0`, `0` broken images (`naturalWidth === 0`).

### Non-Goals (Strictly Out of Scope)
- Do **NOT** redesign Storefront color palette, Header height, Hero 3-column layout, 10 Digital Categories grid, or Footer visual architecture.
- Do **NOT** delete legacy locale keys (`mall.services.instantDelivery`, `mall.services.support247`, etc.) or remove `/ho-tro-truc-tuyen` from `MallFooter.tsx` / `_worker.ts` / `sitemap.xml` (required by existing regression tests & SEO/MOIT compliance).
- Do **NOT** rename D1 tables/columns or break `GET /api/my-seller-orders` response schema.
- Do **NOT** rename the `MyReceivedCodesModal` component/file or `onOpenReceivedCodes` prop signature.

---

## 3. Ground-Truth Codebase & Test Contract Audit (Verified at `8dc0a116`)

1. **Live Production `/api/homepage-sections`:** Currently returns all 8 shortcuts enabled (`shortcut_instant_delivery`, `shortcut_protection_168h`, `shortcut_digital_deals`, `shortcut_vouchers`, `shortcut_deal_hunter`, `shortcut_telegram_bot`, `shortcut_open_shop`, `shortcut_support_247`) loaded from `system_settings (key='homepage_sections')` merged via `mergeHomepageSectionsConfig()` (`src/config/homepageSections.ts:1119`) and cached with `ETag: W/"sections-${currentEpoch}"` (`functions/api/homepage-sections.ts:56`).
2. **Rich Unused Fields in `GET /api/my-seller-orders` (`functions/api/my-seller-orders.ts:44-137`):**
   - Already returns `sp.cover_url`, `sp.warranty_type`, `so.product_type`, `so.shipping_address`, `so.shipping_carrier`, `so.tracking_code`, `so.fulfillment_note`, `so.selected_variant_json`, `digital_file_grant`, `rating_*`, `dispute_*`, and `pagination: { page, limit, total, totalPages }`.
   - Current `MyReceivedCodesModal.tsx` ignores thumbnails, variants, shipping carrier/tracking, pagination, search, status filters, pushes the modal down `sm:pt-[180px]`, defaults to legacy `giveaways` tab, and renders an empty `delivered_code` span + copy button even when `delivered_code` is `null` (physical or `REFUNDED` orders).
3. **Existing Test Contracts to Respect or Update Atomically:**
   - `scripts/tests/test_digital_subsections_en_default_geo_ip.ts:477-498`: Hard-asserts 8 default enabled shortcuts -> **Update Block 4** to assert the new 4 default enabled shortcuts (`shortcut_protection_168h`, `shortcut_digital_deals`, `shortcut_vouchers`, `shortcut_deal_hunter`) and 8 disabled shortcuts.
   - `scripts/tests/test_moit_compliance_and_policies.ts:335-401`: Asserts all 6 policy links including `/ho-tro-truc-tuyen` in `MallFooter.tsx`, `App.tsx`, and `functions/_worker.ts` -> **Preserve intact**.
   - `scripts/tests/test_post_802e12b_audit_fixes.ts:116-124`: Asserts `zh.mall.services.instantDelivery === '极速0秒'` and `th.mall.services.support247 === 'ช่วยเหลือ 24/7'` -> **Preserve keys**.
   - `scripts/tests/test_visual_audit_remediation_16_12.ts:338-340`: Asserts `MyReceivedCodesModal.tsx` contains `/api/downloads/${encodeURIComponent(grantId)}/sign` and `buyer-r2-download-btn` -> **Preserve intact**.
   - `scripts/tests/test_post_2460494_ui_polish.ts:217-244`: Asserts `MyReceivedCodesModal.tsx` uses `AccessibleModalShell` or `useModalEscape` placed above early `return null` -> **Upgrade to `<AccessibleModalShell>` with 0 hooks after `return null`**.
   - `scripts/tests/test_wave1_storefront_admin_fixes.ts:276-277`: Asserts `QuickChatWidget.tsx` keeps `bottom-[76px] sm:bottom-4` -> **Preserve intact**.

---

## 4. Detailed Implementation Specification

### Wave 1 — Storefront Deduplication & D1 Homepage Sections Reconciliation

1. **`src/config/homepageSections.ts`:**
   - Set `defaultEnabled: false` for:
     - `shortcut_instant_delivery`
     - `shortcut_telegram_bot`
     - `shortcut_open_shop`
     - `shortcut_support_247`
     - `vouchers_section`
   - Keep `defaultEnabled: true` for the 4 non-duplicate shortcuts (ordered `1..4`):
     - `shortcut_protection_168h`
     - `shortcut_digital_deals`
     - `shortcut_vouchers`
     - `shortcut_deal_hunter`
   - In `mergeSubsectionsConfig` (following the existing `migrating` pattern around `L1079-1095`): detect if a persisted `shortcuts` array matches the **untouched legacy 8-shortcut default footprint** (all 4 duplicate IDs `enabled: true` AND none of those 4 carries custom admin `link_url` / `title_vi` / `title_en` AND the section has no `dedup_v1_preserved` marker). When matched, reconcile those 4 to `enabled: false`. When Admin saves via `validateHomepageSectionsPayload` / `PUT /api/admin/homepage-sections`, preserve explicit Admin choices so re-enabling any shortcut later always sticks.
2. **`functions/api/homepage-sections.ts`:**
   - Bump ETag prefix from `W/"sections-${currentEpoch}"` to `W/"sections-v2-${currentEpoch}"` (and cache key query param `?_v=2&_epoch=...`) so Edge Cache & clients immediately serve the deduplicated layout after deployment.
3. **`src/components/mall/UniversalMallView.tsx`:**
   - **Adaptive Shortcut Grid (`L2249`):** Replace fixed `grid-cols-4 md:grid-cols-8` with:
     - `activeShortcuts.length <= 4 ? 'grid-cols-2 sm:grid-cols-4' : activeShortcuts.length <= 6 ? 'grid-cols-3 md:grid-cols-6' : 'grid-cols-4 md:grid-cols-8'`.
   - **Fix Duplicate Icon (`L1542`):** Change `shortcut_digital_deals` icon from `'⚡'` to `'✨'` (matching `icon: 'Sparkles'` in `homepageSections.ts:501`).
   - **Remove Trailing `All (N packs)` Search Hot-Link (`L4072-4076`):** Delete the redundant trailing button under the search box while keeping real dynamic product suggestion chips.
   - **Hide Redundant Desktop Topbar `Messages` Button (`L3575-3591`):** Remove duplicate Desktop Topbar `Messages` button (users have the floating `QuickChatWidget` pill with unread count + expand-to-`/messages`, Notifications Popover `"Open Messages"`, per-order `"Chat with Shop"`, and Mobile Bottom Nav tab 4).
   - **Topbar Order History Trigger (`L3546-3556`):** Swap icon from `<Package>` to `<ClipboardList>` (imported from `lucide-react`) and keep `onOpenReceivedCodes('marketplace')`.
   - **Account Subview Card (`L4581-4606`):** Replace legacy `"Code Vault & Orders"` / `"Event Codes"` buttons (`st(language, 'accountVaultOrdersTitle')` etc.) with localized `"Order History"` (`t('mall.topNav.myVault')`), opening `marketplace` (My Orders) and `missions` (Mission Rewards).
4. **`scripts/tests/test_digital_subsections_en_default_geo_ip.ts`:**
   - Update Block 4 assertion (`L478-498`) to expect the 4 enabled shortcuts and 8 disabled shortcuts.

### Wave 2 — 6-Language "Order History" Localization & Full `MyReceivedCodesModal.tsx` Redesign

1. **6-Language Translation Mapping (`vi, en, zh, th, lo, ru`):**
   - `vi` (`src/locales/vi.json` & `src/locales/packs/storefront-vi.json` — write full proper Vietnamese diacritics ONLY in these allowlisted files):
     - Primary label: `"Lich Su Don Hang"` *(with full Vietnamese diacritics)*
     - Subtitle: Track orders, license keys, digital downloads, shipping & warranty *(natural Vietnamese)*
     - Footer Column 4 `supportCenterLink`: `"Help Center & FAQ"` *(natural Vietnamese)* to distinguish from `"Online Support"` in the policy strip.
   - `en`: `"Order History"` / `"Track orders, license keys, digital downloads, shipping & warranty"`
   - `zh`: `"订单记录"` / `"查看订单状态、数字卡密、文件下载、物流与售后保障"`
   - `th`: `"ประวัติคำสั่งซื้อ"` / `"ติดตามคำสั่งซื้อ โค้ดดิจิทัล ไฟล์ดาวน์โหลด การจัดส่ง และการรับประกัน"`
   - `lo`: `"ປະຫວັດຄຳສັ່ງຊື້"` / `"ຕິດຕາມຄຳສັ່ງຊື້ ລະຫັດດິຈິຕອນ ໄຟລ໌ດາວໂຫຼດ ການຂົນສົ່ງ ແລະ ການຮັບປະກັນ"`
   - `ru`: `"История заказов"` / `"Отслеживайте заказы, ключи, цифровые файлы, доставку и гарантию"`
   - Update every user-facing `"Code Vault"` reference across:
     - `src/locales/{vi,en,zh,th,lo,ru}.json`: `mall.topNav.myVault`, `mall.guide.openMyVault`, `mall.safeSteps.step3Desc`, `mall.guarantee.benefit1Desc`, `mall.guarantee.benefit2Desc`, `mall.support.faq1Desc`, `mall.support.openVaultBtn`, `mall.support.faq2Desc`, `mall.footer.supportCenterLink`, `supportCenter.searchPlaceholder`, `supportCenter.openVaultBtn`, `cart.openVaultBtn`, `receivedCodesOrders.*`.
     - `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json`: `sfViewsExt.vault_*` + new structured keys (`orderHistory_*` for KPI labels, status pills, search placeholder, reveal/hide key, tracking button, guest card, empty CTA, load more). Remove legacy `"game"` wording from dispute/error placeholders.
     - `src/i18n/storefrontMultilangText.ts`: Update `toastOpenVaultOrders`, `accountVaultOrdersTitle`, `accountVaultOrdersDesc`, `accountMallOrdersBtn`, `accountEventCodesBtn` (keeping English/ASCII for `vi` fallback or migrating callers to `t(...)` so `check:no-vietnamese = 0`).

2. **Full Redesign of `src/components/MyReceivedCodesModal.tsx`:**
   - **Shell:** Migrate from raw `createPortal` + `sm:pt-[180px]` to `<AccessibleModalShell isOpen={isOpen} onClose={onClose} labelledBy="order-history-modal-title" containerClassName="items-end sm:items-center justify-center p-0 sm:p-4" panelClassName="w-full max-w-4xl max-h-[92dvh] sm:max-h-[88vh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">`.
   - **Hook Order Invariant:** Place ALL React hooks (`useState`, `useMemo`, `useEffect`, `useCallback`) strictly above `if (!isOpen) return null` (zero React Error `#310`).
   - **Tab Consolidation (`6 -> 3` Primary Marketplace Tabs, default `initialTab = 'marketplace'`):**
     - Map legacy caller tabs gracefully: `'orders'` maps to `'marketplace'` (with legacy local `displayOrdersList` folded into a collapsible bottom section ONLY if `displayOrdersList.length > 0`), `'giveaways'` / `'privates'` map to `'missions'` (with legacy event/VIP codes shown in a collapsible archive accordion ONLY if present, plus a subtle email-lookup disclosure trigger).
     - **Tab 1: `My Orders` (`marketplace`)**
     - **Tab 2: `Recurring Plans` (`billing`)**
     - **Tab 3: `Mission Rewards & Perks` (`missions`)**
   - **Guest State (Unauthenticated):** When `!currentUser` on Tab 1/2/3, render a clean centered card explaining Order History benefits + primary `"Sign In / Register"` CTA (`onOpenAuth`).
   - **Tab 1 — Marketplace Order History Workspace:**
     - **4-Tile Compact KPI Strip (`grid-cols-2 sm:grid-cols-4`):** Total Orders, Active / In Escrow, Completed, Disputed / Refunded.
     - **Sticky Search & 5 Status Filter Pills:**
       - Instant client-side search input filtering `order_code`, `product_name`, `seller_name`.
       - 5 status filter pills (`ALL`, `PENDING_PAYMENT`, `IN_PROGRESS` = `PAID|DELIVERED|SHIPPING`, `COMPLETED`, `ISSUES` = `DISPUTED|REPORTED|REFUNDED|CANCELLED`).
     - **3-Tier E-Commerce Order Card (Explicit Light/Dark Tailwind Pairs):**
       - **Header:** Store badge (`<Store>` + `seller_name`), fulfillment badge (`Digital` vs `Physical`), copyable `order_code` (`font-mono`), relative/full timestamp, and semantic colored Status Pill.
       - **Body:**
         - `56x56` (`sm:64x64`) product thumbnail from `mOrder.cover_url` (`applyImageFallback` / `<Package>` fallback), `product_name`, safely parsed `selected_variant_json` chips (`safeParseVariantLabel`), `warranty_type` badge, and price formatted via `platformWalletEnabled ? formatCore(...) : formatCurrency(...)`.
         - **Smart Delivery Block (conditional — ZERO empty boxes!):**
           - *Digital Key / License (`mOrder.delivered_code && mOrder.status !== 'REFUNDED'`):* Dedicated container with **Show/Hide mask toggle (`Eye`/`EyeOff`)** + 1-click Copy button + `break-all` wrapping, plus optional `fulfillment_note` activation instructions and separate green `replacement_code` banner if replaced.
           - *R2 Digital File (`mOrder.digital_file_grant?.id`):* File name, version tag, remaining downloads counter, and **`data-testid="buyer-r2-download-btn"`** calling `POST /api/downloads/${encodeURIComponent(grantId)}/sign`.
           - *Physical Shipment (`mOrder.product_type === 'physical' || mOrder.tracking_code || mOrder.shipping_carrier`):* Carrier badge, copyable tracking code, delivery address summary, and `"Track Shipment"` button launching `<ShippingTrackingModal>` (lazy-loaded with `orderId` & `trackingCode`).
           - *Dispute / Refund / Rating Displays:* Preserve full dispute timeline (`DISPUTED` + seller response + dispute ID), refund note (`REFUNDED`), and submitted star rating moderation badge.
       - **Footer Actions Row:** Right-aligned clean action hierarchy: Primary (`Confirm Received` or `Rate Shop`), Secondary (`Chat with Shop`, `Dispute` during protection window without existing `dispute_id`).
     - **Real Pagination:** Track `page` & `totalPages` from `GET /api/my-seller-orders?page=...&limit=20` and render a `"Load More Orders"` button appending deduplicated rows by `id`.
   - **Sub-Modals (Report / Rate / Dispute):** Update styling to explicit Light/Dark contrast (`bg-white dark:bg-slate-900`), preserve `useModalEscape`, and keep in-flight `disabled` guards against double submits.

### Wave 3 — Regression Suite `#126`, Browser Verification & Release

1. **New Regression Suite `#126` (`scripts/tests/test_plan04_storefront_dedup_order_history.ts`):**
   - Assert `homepageSections.ts` defaults enable exactly the 4 non-duplicate shortcuts and disable the 4 duplicate shortcuts + `vouchers_section`.
   - Assert `mergeHomepageSectionsConfig` automatically reconciles untouched legacy 8-shortcut D1 JSON to 4 enabled shortcuts while preserving explicit admin customizations (`link_url` / `title_vi` / saved flag).
   - Assert `UniversalMallView.tsx` uses `'✨'` for `shortcut_digital_deals`, removes trailing `allProductsCount`, uses adaptive shortcut grid classes, and uses `<ClipboardList>` for Order History.
   - Assert `MyReceivedCodesModal.tsx` uses `<AccessibleModalShell>`, removes `sm:pt-[180px]`, defaults to `'marketplace'`, preserves `buyer-r2-download-btn` & `/api/downloads/${encodeURIComponent(grantId)}/sign`, conditionally guards `delivered_code` against null/`REFUNDED`, wires `ShippingTrackingModal`, and exposes search + status filters + pagination.
   - Assert all 6 locales (`vi, en, zh, th, lo, ru`) have updated `"Order History"` labels with zero stale `"Code Vault"` strings in primary nav/modal titles and zero locale parity drift.
   - Register Suite `#126` in `scripts/run-all-tests.mjs` (or test runner index).
2. **Full Gates & Browser QA:**
   - Run: `npm run check:no-vietnamese`, `npm run check:i18n`, `npm run check:locale-parity`, `npm run check:rule10`, `npm run tsc:ratchet`, `npm test`, `npm run build`.
   - Verify live/preview UI on **Desktop `1366x768`** and **Mobile `390x844`** in both **`/vi/` and `/en/`** (Light & Dark modes): `0` console errors, `0` unexpected `4xx/5xx`, `overflowPx <= 0`, `naturalWidth > 0`, real click/filter/reveal/Escape tests on Order History.
   - Deploy both `universal-mall-shop` & `admin-universal-mall` via `node scripts/deploy-all.mjs`, verify `X-Build-Id` + live `/api/homepage-sections`, update `CHANGELOG.md`, mark `PLAN-04` `[x] COMPLETED` in `docs/SHARED_PLANS.md`, export concise English report `docs/report_plan04_dedup_order_history_<dd_mm>.md`, and `git push origin main`.

---

## 5. Three Mandatory Critique Rounds (Pre-Locked Mitigations)

- **Round 1 (Architecture, D1 Config, Test Contracts & Security):**
  - Mitigated stale D1 `homepage_sections` cache on live production via one-time default-footprint reconciliation + `ETag` version bump (`sections-v2-`).
  - Preserved all 6 existing regression test contracts (`test_moit_compliance_and_policies`, `test_post_802e12b_audit_fixes`, `test_visual_audit_remediation_16_12`, `test_post_2460494_ui_polish`, `test_wave1_storefront_admin_fixes`, updated `test_digital_subsections_en_default_geo_ip`).
  - Enforced `check:no-vietnamese = 0` and gated `delivered_code` so `REFUNDED` or physical orders never render empty code containers.
- **Round 2 (UX, Desktop `1366x768` & Mobile `390x844`, Edge Cases):**
  - Replaced `md:grid-cols-8` with adaptive grid (`grid-cols-2 sm:grid-cols-4` for `<= 4` items) to prevent left-heavy empty whitespace.
  - Centered modal via `<AccessibleModalShell>` with explicit Light/Dark utility pairs (fixing `sm:pt-[180px]` & dark-only tokens).
  - Handled edge cases: unauthenticated Guest Card, broken `selected_variant_json` (`try/catch`), 64+ char keys (`break-all`), double-click locks (`signingGrantId` / `confirmingOrderId`), `platformWalletEnabled === false` currency display without `"Core"`.
- **Round 3 (Post-Fix Consistency, Vertical Slice & Rollback):**
  - Preserved `MyReceivedCodesModal` export & `onOpenReceivedCodes` prop so zero callers break; kept `/messages` reachable on Desktop via floating `QuickChatWidget` + Notifications Popover and on Mobile via Bottom Nav Tab 4.
  - Structured into 3 independently verifiable waves (`Wave 1 -> Wave 2 -> Wave 3`).
  - **Rollback:** Atomic `git revert <sha>` + push `main` (auto-redeployed by CI) or `node scripts/deploy-all.mjs`; individual shortcuts can also be toggled back on anytime via Admin Portal -> `HomepageSectionsModule` with zero code changes.
