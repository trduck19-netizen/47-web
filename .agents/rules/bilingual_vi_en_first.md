# MANDATORY COMPREHENSIVE VI/EN BILINGUAL RULE
# (100% BILINGUAL VI/EN FIRST PRINCIPLE)

Mandatory technical standard for all Agents, Subagents, and Developers when building any feature in the Universal Mall Multi-Category Marketplace project:

---

### 1. Mandatory Bilingual Coverage for 100% of New Features (Zero Monolingual Feature)
- **Every new UI element:** Whether on the Storefront (`universal-mall-shop.pages.dev`) or Admin Portal (`admin-universal-mall.pages.dev`), including:
  - Pages / Views, Sections, Category Grids.
  - Modals, Drawers, Popups, Toast Notifications, Alerts, Banners.
  - Input forms, Labels, Placeholders, Helper Text.
  - Data tables (Table headers & cells), Action Buttons, Status Badges, Tooltips.
  - Network error messages, Success messages, Empty States.
- **ZERO HARDCODED TEXT:** Never hardcode user-facing Vietnamese or English strings directly inside JSX/TSX files.

---

### 2. Centralized Locale Dictionary Standard (`vi.json` & `en.json`)
- All display strings must be declared symmetrically across both locale dictionaries:
  - `src/locales/vi.json` (Vietnamese dictionary)
  - `src/locales/en.json` (English dictionary)
- **Clear module-scoped key hierarchy:** Name keys by module context (e.g., `checkout.addressTitle`, `voucher.maxDiscountBadge`, `marketing.justNow`).
- **React Component usage:**
  ```tsx
  import { useLanguage } from '../context/LanguageContext';

  const MyComponent = () => {
    const { t, language } = useLanguage();

    return (
      <div>
        <h3>{t('moduleName.title')}</h3>
        <p>{t('moduleName.description', { count: totalItems })}</p>
      </div>
    );
  };
  ```
- **Dynamic Interpolation:** Strings with counts, usernames, or timestamps must use `{param}` templates in JSON (e.g., `"pageInfo": "Page {page} / {totalPages}"`) and pass `{ page, totalPages }` to `t()`.

---

### 3. Preserved Tokens / Exceptions (Do Not Translate)
Only the following items may remain unchanged across both languages:
- User display names / masked emails (`a***@gmail.com`).
- Game titles, brand names, physical product model names.
- Giftcode strings, voucher codes (`FREESHIP30K`, `MALL50K`, `UNIVERSAL10`).
- URLs, social links, hashes, UUIDs, system IDs.
- Currency display units formatted according to locale standards (`VND`).

---

### 4. URL & State Synchronization
- Default marketplace language is **Vietnamese (`vi`)** (or configured locale prefix).
- Normalized URL prefixes:
  - English mode: URL normalized to `/en/` (e.g., `universal-mall-shop.pages.dev/en/`).
  - Vietnamese mode: URL normalized to `/` or `/vi/`.
- When a user switches language via the toggle button or URL navigation:
  - All UI copy and dynamic feature data must update immediately to the selected language.
  - Do not perform a full-page reload that drops state, and never let the URL drift out of sync with the displayed language.

---

### 5. Mandatory Pre-Deploy Bilingual Verification
- Upon finishing any feature:
  1. Open the page in Vietnamese mode (`/`): verify grammatically accurate Vietnamese copy with no typos and no leftover untranslated English strings.
  2. Open the page in English mode (`/en/`): verify 100% natural English copy, relative timestamps like `Just now` / `1m ago`, and action buttons like `Close`, `Save`, `Confirm`.
  3. Confirm **0% hardcoded Vietnamese strings** remain in English mode.
