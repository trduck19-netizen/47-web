---
name: universal-mall-management
description: Manage, extend, and operate the Universal Mall Multi-Category E-Commerce Marketplace (universal-mall-shop.pages.dev) and Admin Portal (admin-universal-mall.pages.dev). Covers 54 D1 tables in 47webdanganh, multi-tier Shopee-style Voucher stacking, GHTK/GHN/Viettel Post shipping APIs, 31 Admin modules following Rule 9 Single-Screen First, and automated Cloudflare Pages deployment workflows.
---

# Universal Mall Management Skill

Domain operations and engineering guide specialized for the Universal Mall Multi-Category E-Commerce Marketplace.

---

## 1. INFRASTRUCTURE & SYSTEM IDENTIFIERS
- **Workspace Directory**: `c:\4 Antigravity all\47 web da nganh`
- **Cloudflare Account ID**: `9e6387498b4b3426ea4bd7656ff5142d`
- **Live Storefront**: `https://universal-mall-shop.pages.dev/`
- **Live Admin Portal**: `https://admin-universal-mall.pages.dev/admin`
- **D1 Database**: `47webdanganh` (UUID: `f1c32d22-9ad3-41a7-93a4-e9025240c6b2`), binding name `DB`.
- **Total D1 Tables**: 54 tables (inspect live status via `GET /api/db-status`).

---

## 2. ROUTING ARCHITECTURE & DEFAULT VIEWS
1. **Homepage (`/`)**: Defaults to the Universal Mall Multi-Category Storefront (`ShopeeTestView`).
2. **Games & Giftcodes Vault**: Independently integrated via `/game` or `#catalog` (593 games, 14,739 codes).
3. **Admin Portal**: Automatically opens on `admin-universal-mall.pages.dev` or `/admin`, protected by Admin Console v4.0 Secure.

---

## 3. INVARIANT CORE RULES
1. **Rule 9 (Single-Screen First 100%)**:
   - 100% of Admin management tables (Orders, Code Vault, Members, Vouchers, Shipping, etc.) must fit completely within standard laptop viewports (`1366x768`, `1280x720`).
   - Strictly zero horizontal overflow (`0%`) that clips the Actions column on the right edge.
   - Always apply `table-fixed w-full` on `<table>` and assign explicit `%` column widths on `<th>`.
2. **Strict Real Inventory Rule**:
   - Real stock in vault = `0` -> Display stock = `0` (`"OUT OF STOCK"`). Never fabricate or add virtual stock.
3. **Shopee-Style Multi-Tier Voucher Stacking**:
   - Allow at most 1 Freeship Voucher + 1 Order Discount Voucher per order.
   - Independent safe calculation:
     - `finalShippingFee = Math.max(0, shippingFee - freeshipDiscount)`.
     - `finalProductTotal = Math.max(0, productTotal - productDiscount)`.
4. **Automated Shipping (GHTK / GHN / Viettel Post)**:
   - Physical orders automatically calculate shipping fees based on weight/destination address and generate carrier tracking codes.
5. **Auto-Register New API Scopes (Rule 8)**:
   - When adding a new endpoint, automatically register its scope in `ALL_API_SCOPES` inside `src/admin/modules/ApiKeysModule.tsx` and in `hasScope` inside `functions/services/mission_service.ts`.
6. **Zero Test Artifacts (Rule 7)**:
   - Automatically purge all test codes/products immediately after verification.

---

## 4. STANDARD BUILD & DEPLOY WORKFLOW
- **Build Command**:
  ```bash
  node scripts/build.cjs
  ```
  *(Compiles Vite Frontend + Builds Cloudflare Edge Worker `dist/_worker.js` + Copies `_routes.json`)*
- **Deploy Storefront**:
  ```bash
  npx wrangler pages deploy dist --project-name=universal-mall-shop --branch=main
  ```
- **Deploy Admin Portal**:
  ```bash
  npx wrangler pages deploy dist --project-name=admin-universal-mall --branch=main
  ```
- **Deploy Both**:
  ```bash
  npm run deploy:all
  ```
