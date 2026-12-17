---
trigger: model_decision
description: Mandatory standard when editing React/Tailwind UI (Storefront, Seller Portal, Admin Portal), native <dialog> Top Layer modals, focus restoration, and VI/EN internationalization (check:i18n).
---

# Domain Rule 2: Top Layer UI, Focus Restoration, Light/Dark Admin & i18n

### 1. Native `<dialog>` Top Layer, Popover & `Escape` Key
- Never apply bare `display: flex` directly to `<dialog>` (apply only on `[open]`); never lock scroll with `position: fixed` on `body` (use `overscroll-behavior: contain`).
- `ToastContainer` uses `popover="manual"` and re-invokes `showPopover()` whenever a Top Layer modal opens so toasts are never buried beneath the backdrop.
- Every `fixed inset-0` admin overlay and dropdown in `AdminTopbar` must bind `useModalEscape`.
- **Async Focus Restoration (`ProductDetailModal` / `ProductReviewsSection`)**: Place all React Hooks (`useEffect`, `useMemo`) above any early `return null` branch (preventing React Error #310). Defer focus restoration until the async region leaves `'loading'`, but cancel intervention immediately if the user has already pressed `Tab` or clicked the mouse.

### 2. Light/Dark Contrast in Admin & Chunk Budget (`AdminApp < 600 KB`)
- Base `--card` / `--background` CSS variables target the dark storefront theme; therefore every component under `src/admin/` **MUST** use explicit light/dark utility pairs: `bg-white dark:bg-slate-900`, `bg-slate-50 dark:bg-slate-950`, `border-slate-200 dark:border-slate-800`, `text-slate-900 dark:text-white`.
- Lazy-load 100% of Admin modules via `React.lazy()` and reuse existing Sidebar icons to keep `AdminApp.js < 600 KB`.
- On data tables: enforce `table-fixed w-full`, column widths summing to `100%`, and never use `window.confirm` / `window.prompt` (always use an in-app confirmation modal).

### 3. `check-hardcoded-i18n.cjs` Scanner Standard & Route Sync
- In files scanned by `scripts/check-hardcoded-i18n.cjs`, never write bare `isEn ? ... : ...` ternary expressions inside JSX/attributes (use `t('...')` or `pickLocaleText(en, vi)` / `language === 'en'`).
- When navigating via SPA in `App.tsx` to a link containing `#hash` (such as `/dieu-khoan#san-pham-cam-ban`), pass `{ hash }` and dispatch `HashChangeEvent`.
- When testing switching language from `/en/...` back to Vietnamese within the same browser session that persists `localStorage`, navigate explicitly to `/vi/...`.
