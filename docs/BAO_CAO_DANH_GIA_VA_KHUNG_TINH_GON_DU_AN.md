# PROJECT SCALE ASSESSMENT & LEAN ARCHITECTURE FRAMEWORK REPORT
## (Project: Universal Mall Multi-Industry E-Commerce Platform)

> *Historical architecture snapshot translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** 24/11/2026
- **System:** Universal Mall (`universal-mall-shop.pages.dev` / `admin-universal-mall.pages.dev`)
- **Stack:** Cloudflare Pages (Vite React) + Cloudflare Functions (`_worker.js`) + Cloudflare D1 (54 tables)
- **Purpose:** Objectively evaluate bundle/asset bloat, identify root causes and low-value churn, and establish the **Lean Framework** for all subsequent iterations.

---

## 1. EXECUTIVE SUMMARY & CODE HEALTH SCORECARD

- **Core Architecture:** Highly efficient, near-\$0 Serverless Edge stack scaling globally via Cloudflare Pages and D1 SQLite.
- **Primary Bloat Drivers:** Over 10 MB of static crawler JSON bundled into client JS, 51 MB of raw images committed into `public/`, a ~15,000-line `CHANGELOG.md`, and 20 fragmented micro-patch batches.

| Dimension | Score | Measured State | Technical Assessment |
| :--- | :---: | :--- | :--- |
| **Serverless Edge Architecture** | **9.5 / 10** | Cloudflare Pages + Functions + D1 | Excellent, minimal infrastructure cost. |
| **Bilingual System (i18n)** | **9.0 / 10** | Centralized `vi.json` / `en.json` | Standardized, clean of hardcoded strings. |
| **Security & Guardrails (Rules)** | **9.0 / 10** | 0 leaked secrets, anti-hang, auto-deploy | Tight operational control. |
| **Client Bundle Size** | **2.5 / 10** | `dist` 112 MB, 8 MB JS fallback chunk | Red alert (Bloated). |
| **Code Splitting** | **3.0 / 10** | Monolithic 3.5 MB `AdminApp.js` | Under-optimized entry chunk. |
| **Media Asset Management** | **3.0 / 10** | 3,232 static images (51.8 MB) in `dist/` | Asset bloat in Git/build output. |
| **Iteration Process** | **4.0 / 10** | 20 micro-batches for single copy tweaks | High review/tooling overhead. |

---

## 2. GROUND TRUTH METRICS (Commit `f9b8f27`)

### 2.1. `dist/` Size Breakdown (Total: 112.12 MB)

```
dist/
├── game_icons/          51.88 MB  (3,232 PNG/JPG icon files)
├── data/                22.64 MB  (Static JSON backups)
├── _worker.js           19.20 MB  (Compiled Cloudflare Functions backend)
├── assets/              15.32 MB  (Vite JS & CSS bundles)
│   ├── crawled-codes-offline-fallback-*.js  8.02 MB  <-- CRITICAL (Client JS bloat)
│   ├── AdminApp-*.js                       3.54 MB  <-- CRITICAL (Admin Monolith)
│   ├── seed-news-fallback-*.js             1.06 MB
│   ├── games-catalog-fallback-*.js         0.87 MB
│   ├── index-*.js                          0.39 MB  (Main Storefront bundle)
│   └── index-*.css                         0.26 MB
└── brand assets & misc   3.08 MB
```

### 2.2. Codebase & Docs Footprint

| Component | Files | Lines | Disk Size (MB) | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **`src/` (Frontend React)** | 203 | **511,298** | 20.31 MB | Includes massive static JSON imports |
| **`functions/` (Edge Backend)** | 220 | **91,578** | 4.28 MB | `d1_service.ts` alone > 7,000 lines |
| **`public/` (Static Assets)** | 3,232 | **900,055** | 77.59 MB | Legacy game icon archive |
| **`CHANGELOG.md`** | 1 | **14,778** | 0.98 MB | 446 accumulated release batches |
| **`KNOWN_ISSUES.md`** | 1 | **6,040** | 0.38 MB | Historical resolved issues accumulated |

### 2.3. Top 5 Largest Files in `src/`
1. `src/data/crawled_codes_188.json`: **10,170 KB** (~10.1 MB)
2. `src/data/seedNews.ts`: **1,104 KB** (~1.1 MB)
3. `src/data/games188.json`: **1,005 KB** (~1.0 MB)
4. `src/data/canonical_backup_state.json`: **1,004 KB** (~1.0 MB)
5. `src/data/crawler_sources.json`: **434 KB** (~0.4 MB)

---

## 3. ROOT CAUSE ANALYSIS: 5 BLOAT & CHURN POINTS

1. **Offline Fallback Monolith:** Frontend statically imported `crawled_codes_188.json`, `seedNews.ts`, and `games188.json`, forcing browsers to download **8.02 MB JS** despite 54 live D1 tables serving paginated APIs (`/api/games?page=1&limit=20`).
2. **Monolithic 3.54 MB `AdminApp.js`:** All 31 Admin modules were statically imported in `AdminApp.tsx` instead of `React.lazy()` + `Suspense` (target 50-100 KB per on-demand chunk).
3. **51.88 MB Static Icons in Git & `dist/`:** 3,232 icon files slowed down Git operations and Pages deploys; media belongs on CDN/WebP storage.
4. **20-Batch Micro-Patching Loop:** Batches 18-20 fixed tiny isolated text/fallback items instead of running a single exhaustive AST/Regex automation sweep.
5. **Retrospective Documentation Churn:** Rewriting weeks-old `CHANGELOG.md` entries bloated context without improving user experience; changelogs must be append-only.

---

## 4. PRESERVED CORE STRENGTHS
1. **Serverless Edge Architecture (Cloudflare Pages + D1 SQLite):** Near-zero hosting cost, built-in DDoS protection, 300+ edge POPs.
2. **Centralized Bilingual Architecture (`vi.json` / `en.json`).**
3. **Engineering Guardrails (Rules 6, 10, 11, 14):** Automated verification/deploy, zero secrets, anti-hang timeouts, evidence-backed metrics.
4. **Rule 9 Single-Screen First Admin UI:** Zero horizontal overflow on 1366x768 laptop screens.

---

## 5. THE 5-PRINCIPLE LEAN FRAMEWORK

```mermaid
flowchart TD
    A["Principle 1: API First<br/>Zero Heavy Static Fallback"] --> E["LEAN PLATFORM<br/>HIGH SPEED & $0 INFRA"]
    B["Principle 2: Code-Splitting<br/>Lazy Load 100% Admin Modules"] --> E
    C["Principle 3: Externalize Media<br/>WebP / Object Storage CDN"] --> E
    D["Principle 4: One-Shot Automation<br/>Exhaustive Scripts, No Micro-Batches"] --> E
    F["Principle 5: Active vs Archive Docs<br/>Keep <= 20 Recent Batches in CHANGELOG"] --> E
```

1. **API First, Zero Heavy Static Fallback:** Ban importing static data files (`> 100 KB`) into frontend bundles; load dynamically from D1 APIs with clean empty/skeleton states.
2. **Route & Component Code-Splitting:** 100% of Admin modules use `React.lazy()` + `Suspense`, cutting `AdminApp.js` from **3.54 MB down to < 300 KB**.
3. **Externalize / Optimize Media:** Eliminate duplicate/bloated images; shrink `dist/` from 112 MB toward lean targets.
4. **One-Shot Automated Fixes:** Replace multi-batch manual micro-patches with exhaustive Node/AST/Regex scripts verified by 0-violation logs.
5. **Active vs Archive Docs:** Cap `CHANGELOG.md` at 20 recent batches; archive batches 1-420+ into `docs/archive/CHANGELOG_ARCHIVE_2026.md`.

---

## 6. 4-STEP LEAN OPTIMIZATION ROADMAP

| Step | Technical Task | Target Files | Expected Impact |
| :---: | :--- | :--- | :--- |
| **Step 1** | Remove static imports of `crawled_codes_188.json` & `seedNews.ts`; fetch from D1 API | `src/services/dataService.ts`, `src/data/` | Eliminate **8.02 MB** chunk; cut storefront bundle by **70%**. |
| **Step 2** | Apply `React.lazy()` + `Suspense` to all 31 Admin modules | `src/admin/AdminApp.tsx` | Cut `AdminApp.js` from **3.54 MB to < 300 KB**. |
| **Step 3** | Clean/optimize 3,232 files in `public/game_icons/` | `public/game_icons/`, build config | Cut `dist/` drastically; ~4x faster deploys. |
| **Step 4** | Archive `CHANGELOG.md` batches 1-425 & closed issues in `KNOWN_ISSUES.md` | `CHANGELOG.md`, `KNOWN_ISSUES.md` | Reduce docs footprint by 85% for faster AI/human context. |

---

## 7. PRE-FLIGHT GATE CHECKLIST
- [ ] 1. Zero new static JSON/data imports `> 100 KB` in frontend?
- [ ] 2. No micro-patching (< 5 isolated typos)? Use an exhaustive script if systemic.
- [ ] 3. Zero retroactive edits to historical `CHANGELOG.md` entries?
- [ ] 4. All new Admin modules code-split via `React.lazy()`?
- [ ] 5. 100% bilingual coverage in locale dictionaries (Rule 12)?
- [ ] 6. Zero secrets (Rule 10) and 100% green build (Rule 6)?
