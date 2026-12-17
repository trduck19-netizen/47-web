# LEAN ARCHITECTURE & OPERATIONS HANDBOOK

> **Universal Mall E-Commerce Platform**  
> **Version:** 1.0 (Issued after the 5-Step Lean Optimization Campaign -- November 2026)  
> **Applies to:** All developers, administrators, and AI agents (Antigravity / Gemini / Claude) operating the Universal Mall ecosystem.

---

## I. OVERVIEW & IMPACT OF THE LEAN ARCHITECTURE

Following the 5-Step Lean Optimization Campaign, Universal Mall achieved major architectural and performance improvements:
- **Media Assets (`public/game_icons/`):** Removed 801 duplicate files, reducing total size from **51.88 MB down to 28.42 MB (-45.23%)**.
- **Admin Portal (`dist/assets/AdminApp.js`):** Migrated 100% of admin modules to lazy loading (`React.lazy`), cutting the entry chunk from **3.32 MB down to 562 KB (-83.4%)**.
- **Storefront Assets (`dist/assets/`):** Eliminated 8.02 MB of raw fallback JSON, cutting total asset footprint by **50%**.
- **Network & API (`/api/sync-lite`):** Trimmed D1 SQL projections, shrinking JSON payload by **18.82%** and cutting TTFB from **1,914 ms down to 369 ms** (>5x faster).
- **Documentation & Memory:** Archived over 20,000 lines of historical logs, optimizing AI agent context capacity by 100%.
- **Automated Guardrails:** Deployed the **Lean Guard Scanner** (`scripts/check-lean-budgets.cjs`) enforcing 8 size budget checks on every build.

To preserve these gains and permanently prevent payload bloat regressions, all subsequent engineering iterations **MUST FOLLOW** the standards in this handbook.

---

## II. THE 5 GOLDEN LEAN PRINCIPLES

```mermaid
graph TD
    P1["1. WebP First<br/>(Optimized Media)"] --> GATE["LEAN GUARD GATE<br/>scripts/check-lean-budgets.cjs"]
    P2["2. React.lazy First<br/>(Admin Code Splitting)"] --> GATE
    P3["3. Selective D1 Projection<br/>(Lightweight APIs)"] --> GATE
    P4["4. One-Shot Automated Scripts<br/>(No Fragmented Micro-Batches)"] --> GATE
    P5["5. Active vs Archive Docs<br/>(Max 20 Recent Batches)"] --> GATE
    GATE --> DEPLOY["Cloudflare Pages Deployment"]
```

### 1. Principle 1: "WebP First for Media"
- Every new image added to the platform (icons, news covers, banners) **MUST** use `.webp` format.
- Never commit raw oversized `.png` or `.jpg` files (> 250 KB) into `public/`.
- Each catalog item stores a single canonical slug image: `item-slug.webp`. Never store duplicate `.png`, `.jpg`, and `.webp` variants side by side.

### 2. Principle 2: "Mandatory Code Splitting & Lazy Loading for Admin Modules"
- Any new Admin module under `src/admin/modules/` **MUST** be imported via `React.lazy()` and wrapped in `<AdminModuleSkeleton />`.
- Never use static `import ... from './modules/...'` statements inside `src/admin/AdminApp.tsx`.
- The built `AdminApp.js` chunk must remain **< 600 KB**.

### 3. Principle 3: "Selective D1 Projection for Backend & APIs"
- When writing SQL queries for public storefront endpoints (`sync`, `sync-lite`, `games`, `news`): **MUST `SELECT` only the columns required for UI rendering**.
- Strictly forbid `SELECT *` queries that leak dozens of internal backend configuration fields (`cooldown_hours`, `min_account_age_days`, `max_per_ip`, `use_template`, etc.) into client payloads.
- Configure `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600` to leverage Cloudflare Edge Caching.

### 4. Principle 4: "One-Shot Automated Scripts (No Fragmented Micro-Batches)"
- Do not open a separate engineering wave just to fix fewer than 5 isolated typos, copy tweaks, or single UI labels.
- When detecting a systemic issue (e.g., missing translations, number formatting mismatches, broken image fallbacks): **MUST write an automated exhaustive sweep script (Node.js/AST/Regex) to fix the entire codebase in one pass**, accompanied by a 0-error verification log.

### 5. Principle 5: "Active Docs vs Archive Docs"
- Keep `CHANGELOG.md` capped at the **20 most recent release batches** to preserve context efficiency for both humans and AI agents.
- Move older entries into `docs/archive/CHANGELOG_ARCHIVE_2026.md`.
- Never rewrite historical release records retroactively.

---

## III. STANDARD WORKFLOW FOR ADDING MEDIA & ASSETS

When adding new catalog entries or updating artwork:

### 1. Normalize images before saving:
- **Format:** WebP (lossy quality 80-85%).
- **Dimensions & Size Budgets:**
  * Standard icon: `128x128` px or `256x256` px (recommended: 10 KB - 30 KB, max 150 KB).
  * News / event cover: `800x450` px (max 150 KB).
  * Large event banner: Max 250 KB.
- **Filename:** Lowercase ASCII slug joined with hyphens (e.g., `lien-quan-mobile.webp`).

### 2. Conflict & budget scan:
After saving assets under `public/game_icons/`, immediately run:
```bash
npm run check:lean
```
If Lean Guard Scanner reports an error (e.g., duplicate extensions or exceeding the 200 KB file budget), optimize the asset before committing.

---

## IV. STANDARD WORKFLOW FOR NEW ADMIN MODULES

All future Admin modules must follow this pattern:

### 1. Declare lazy import in `src/admin/AdminApp.tsx`:
```tsx
// DO NOT DO THIS: import NewFeatureModule from './modules/NewFeatureModule';
// REQUIRED:
const NewFeatureModule = React.lazy(() => import('./modules/NewFeatureModule'));
```

### 2. Route and wrap with Skeleton:
```tsx
case 'new_feature':
  return (
    <Suspense fallback={<AdminModuleSkeleton title="new_feature" />}>
      <NewFeatureModule />
    </Suspense>
  );
```

### 3. Enforce Rule 9 (Single-Screen First):
- Data tables must declare `table-fixed w-full` with explicit `<th>` column percentage widths summing to exactly 100%.
- Truncate long strings using `truncate title="..."`.
- Ensure 100% of data columns and action buttons fit within a standard laptop viewport (1366x768) with **Zero Horizontal Overflow**.

---

## V. STANDARD WORKFLOW FOR NEW API ENDPOINTS

### 1. D1 Query Standard:
```typescript
// DO NOT DO THIS:
const games = await env.DB.prepare('SELECT * FROM games').all();

// REQUIRED (Select only fields needed by the UI):
const games = await env.DB.prepare(`
  SELECT slug, name, category, icon_url, rating, total_votes, updated_at
  FROM games 
  WHERE status = 'active'
`).all();
```

### 2. Edge Caching & Invalidation:
- For infrequently changing catalog data: set appropriate `Cache-Control` headers.
- Whenever Admin creates/updates/deletes catalog data: invoke `invalidateCatalogEdgeCache()` to purge Edge cache immediately.

---

## VI. 6-GATE PRE-FLIGHT CHECKLIST (BEFORE COMMIT & DEPLOY)

Before running `git commit` or deploying to production, verify all 6 gates:

```markdown
- [ ] 1. Ran `npm run check:i18n` with 0 hardcoded UI string violations? (Rule 12)
- [ ] 2. Ran `npm run check:lean` with 100% PASS across all size budgets?
- [ ] 3. Ran `npx tsc -p tsconfig.homepage.json --noEmit` with 0 type errors?
- [ ] 4. Ran `npm run build` successfully producing `dist/_worker.js`?
- [ ] 5. Verified 0 secrets/API keys in source code and Git history? (Rule 10)
- [ ] 6. Ran regression verification confirming 100% functionality across both VI/EN locales?
```

---

## VII. TROUBLESHOOTING BLOAT REGRESSIONS

### 1. `npm run check:lean` fails: `public/game_icons exceeds allowed budget (32.00 MB)`
- **Cause:** Bulk unoptimized images or oversized media files were copied into the folder.
- **Remediation:**
  1. Run a size audit script to find the largest files: `node scratch/check_image_sizes.js`.
  2. Recompress images using Sharp/WebP.
  3. Remove orphaned image files no longer referenced by the database.

### 2. `npm run check:lean` fails: `AdminApp chunk exceeds allowed budget (600 KB)`
- **Cause:** A new module was statically imported directly into `src/admin/AdminApp.tsx` instead of using `React.lazy()`.
- **Remediation:** Open `AdminApp.tsx`, locate static `import ... from './modules/...'` statements, and convert them to `React.lazy()`.

### 3. `npm run check:lean` fails: `Duplicate image extensions detected`
- **Cause:** An item has both `.webp` and `.jpg`/`.png` files present simultaneously.
- **Remediation:** Delete the legacy `.jpg`/`.png` file and retain only the `.webp` asset.

---

> **Closing Note:**
> Lean Architecture is not a one-time cleanup task; it is a continuous engineering discipline. Strictly following this handbook keeps Universal Mall fast, resilient, and sustainable as a multi-industry e-commerce platform.
