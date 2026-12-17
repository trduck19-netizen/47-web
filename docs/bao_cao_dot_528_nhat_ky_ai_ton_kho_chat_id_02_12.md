# Bao Cao Dot 528 — Khac Phuc `Nhat Ky AI (0)`, Ghi Du Layer 1 `APPROVED` + `REJECTED`, Dong Bo Ton Kho Seller–Admin (`Kho: 20`) & Tay Gia Tri Chat ID

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan thanh**: `02/12/2026`
- **Commit ma nguon da trien khai**: `3aa788a` (`X-Build-Id: 3aa788a`)
- **Moi truong Production da xac nhan**:
  - Web Khach hang & Seller Center: `https://universal-mall-shop.pages.dev`
  - Web Quan tri Admin: `https://admin-universal-mall.pages.dev`
- **Thu muc bang chung truc quan (`1366×768`)**: `docs/visual_evidence/dot_528_ai_logs_stock_parity_02_12/`

---

## 1. Nguyen Nhan Goc Re & Giai Phap Da Ap Dung

### 1.1. Sua loi `Nhat Ky AI` hien `(0)` & bo sung ghi log `APPROVED` cho Layer 1
- **Hai nguyen nhan phoi hop gay ra `Nhat Ky AI (0)` o ban `2acca54`**:
  1. `ADMIN_DEFAULT_OPERATIONAL_SCOPES` trong [`functions/services/mission_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/mission_service.ts#L310-L334) tung chua chua `'AI_AUTOMATION_MANAGE'`, khien tai khoan quan tri `role = 'ADMIN'` (khac `SUPER_ADMIN`) bi tra `HTTP 403` khi goi `/api/admin/ai/logs` — trong khi `SellerModerationModule.fetchAiModData()` bo qua im lang khi `!logsRes.ok`. Dong thoi nut **"Lam moi"** o `SellerModerationModule.tsx` truoc do chi goi `fetchProducts()`, khong goi lai `fetchAiModData()`.
  2. Luong Layer 1 cho shop `ACTIVE` truoc do chi goi `recordDeterministicRejectIfNeeded()` khi bi tu choi, chua ghi dong `APPROVED` cho san pham sach vuot Tang 1.
- **Giai phap da trien khai**:
  - Cap `'AI_AUTOMATION_MANAGE'` vao `ADMIN_DEFAULT_OPERATIONAL_SCOPES` trong `mission_service.ts`.
  - Cap nhat `fetchAiModData()` tai `src/admin/modules/SellerModerationModule.tsx` tai 50 ban ghi, lay tong `aiModLogsTotal`, bao toast loi ro rang neu HTTP khong `200`, va goi dong bo ca `fetchProducts()` + `fetchAiModData()` ngay khi bam **"Lam moi"**.
  - Bo sung `recordLayer1ProductPassForActiveShop()` trong [`functions/services/gemini_ai_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/gemini_ai_service.ts) goi dong bo trong `POST /api/seller/products` va `PUT /api/seller/products/:id` khi shop `ACTIVE` dat kiem duyet Tang 1 (`decision = 'APPROVED'`, `score = 100`).

### 1.2. Tay gia tri chat ID Telegram khoi file bao cao & ma nguon hien tai
- Da xoa gia tri so chat ID cu khoi:
  - [`docs/bao_cao_dot_527_ai_active_xoa_sp_02_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/bao_cao_dot_527_ai_active_xoa_sp_02_12.md) (thay bang `"chat ID ca nhan da go tai functions/services/telegram_service.ts:797"`)
  - [`src/admin/modules/TelegramModule.tsx:548`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/TelegramModule.tsx#L548) (placeholder mau doi thanh `"Vi du: 123456789"`)
  - [`scripts/tests/test_ai_dot2_automation.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_ai_dot2_automation.ts) (thay kiem tra chuoi cung bang regex kiem dinh cau truc)
- **Luu y ve lich su Git**: Lenh quet `git grep` tren toan bo ma nguon hien hanh (`functions/`, `src/`, `scripts/`, `CHANGELOG.md`, `KNOWN_ISSUES.md`, cac bao cao Dot 527/528) xac nhan **0 ket qua** (`CHAT_ID_SCRUBBED_CLEAN`). Tuy nhien, gia tri cu van ton tai trong lich su commit Git cac dot truoc (cung nhu tep luu tru cu `docs/archive/CHANGELOG_ARCHIVE_2026.md`) do giu nguyen lich su `origin/main` tranh lam dut tham chieu cac commit da phat hanh.

### 1.3. Dong bo hien thi so ton kho giua Admin va Seller Center (`Kho: 20`)
- **Nguyen nhan**: `SellerCenterView.tsx` doc `stock_quantity` cho `SHIPPING`/`MANUAL_SERVICE` va `in_stock_count` (`seller_codes`) cho `AUTO_VAULT`/`WEBHOOK`, con `SellerModerationModule.tsx` truoc do chi doc `in_stock_count` (`0`).
- **Giai phap**: Xuat ham dung chung `resolveSellerProductStockCount()` tai [`src/config/sellerIndustries.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/config/sellerIndustries.ts) va su dung dong nhat o ca `SellerCenterView.tsx` lan `SellerModerationModule.tsx`.

---

## 2. Ket Qua Kiem Chung Cuc Bo & Live Production (`3aa788a`)

| Hang muc kiem tra | Nguon log / Cong cu | Ket qua thuc te |
|---|---|---|
| Bo test AI Dot 2 + Va Dot 528 | `npm run test:ai-dot2` (`docs/test_ai_dot2_02_12.log`) | **`32/32 checks passed`** |
| Hoi quy MoMo Phase 1 | `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`) | **`55/55 checks passed`** |
| Quet chuoi cung VI/EN (48 file) | `npm run check:i18n` (`docs/check_i18n_02_12.log`) | **`48/48` file PASS (`0` chuoi cung)** |
| Quet bi mat Rule 10 | `npm run check:rule10` (`docs/check_rule10_02_12.log`) | **`TOTAL_VIOLATIONS=0`** |
| Quet chat ID tren code & bao cao | `git grep` tren `functions/ src/ scripts/` + bao cao 527/528 | **`0 matches`** (`CHAT_ID_SCRUBBED_CLEAN`) |
| Kiem tra TypeScript | `npx tsc --noEmit` (`docs/tsc_check_02_12.log`) | **`0` loi moi** tren toan bo file da sua |
| Clean Build + Lean Guard | `npm run build -- --require-clean` & `check:lean` (`docs/deploy_all_528_02_12.log`) | **`9/9 PASS`**, `_worker.js 7.68 MB`, `dist/ 70.43 MB` |
| X-Build-Id Live Edge | `curl.exe -sSI /api/sync-lite` ca 2 domain | **`X-Build-Id: 3aa788a`** |
| Live E2E `1366×768` (Shop `ACTIVE` + tai khoan `role='ADMIN'`) | `docs/visual_evidence/dot_528_ai_logs_stock_parity_02_12/antigravity_visual_check.log` | `sprod_1796228879397_a3f3e` (**`REJECTED · 0/100`**, `Kho: 20`) & `sprod_1796228905319_hh5w3` (**`APPROVED · 100/100`**, `Kho: 20`), Admin `GET /api/admin/ai/logs` `HTTP 200` (ke ca sau khi bam `Lam moi`), `0px` tran ngang (`1269.6px <= 1366px`) |
| Don sach D1 sau kiem (`Rule 7`) | Cloudflare MCP D1 + `GET /api/sync-lite?nocache=1` | `members=0`, `sellers=0`, `products=0`, `aiLogs=0`, `TEST_HITS=0` |
