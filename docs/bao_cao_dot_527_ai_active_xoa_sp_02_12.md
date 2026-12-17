# Bao Cao Dot 527 — Va Kiem Duyet AI Tang 1 Cho Gian Hang `ACTIVE`, Hop Thoai Xoa San Pham, Bo Dem Admin & Minh Bach Cau Hinh Telegram

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan thanh**: `02/12/2026`
- **Cac commit da trien khai**: `a2b4d08` (sua toan bo logic backend/frontend) → `2acca54` (tang tuong phan nut do trong modal xac nhan xoa san pham)
- **Moi truong Production da xac nhan (`X-Build-Id: 2acca54`)**:
  - Web Khach hang & Seller Center: `https://universal-mall-shop.pages.dev`
  - Web Quan tri Admin: `https://admin-universal-mall.pages.dev`
- **Thu muc bang chung truc quan (`1366×768`)**: `docs/visual_evidence/dot_527_ai_active_xoa_sp_02_12/`

---

## 1. Giai Quyet Tung Hang Muc Tu Dot Kiem Chung Cua Koda

### 1.1. Kiem duyet AI Tang 1 tren luong tao & sua san pham cua shop `ACTIVE`
- **Nguyen nhan goc re cu**: `functions/api/seller/products/index.ts` chi kich hoat `evaluateSellerProductWithAi` khi `initialStatus === 'PENDING_REVIEW'`, nen san pham cua shop `ACTIVE` nhan thang `APPROVED` ma bo qua hoan toan Rule Engine lan bang `ai_automation_logs`; `PUT /api/seller/products/:id` cung chua chay Tang 1.
- **Cach hoat dong moi sau khi sua (`functions/api/seller/products/index.ts`, `functions/api/seller/products/[id].ts`, `functions/services/gemini_ai_service.ts`)**:
  - **Tang 1 — Deterministic Rule Engine (`runDeterministicProductRules`)**: Chay **dong bo tren MOI thao tac tao (`POST`) va sua (`PUT`) san pham cua CA shop `ACTIVE` lan `TRIAL`**, khong phu thuoc `GEMINI_API_KEY`.
    - Da bo sung day du tu khoa loi keo ngoai san vao `OFF_PLATFORM_LURE`: `telegram` (`t.me/`, `telegram.me`, `\btelegram\b`), `zalo` (`zalo.me`, `inbox zalo`, `\bzalo\b`), `facebook` / `fb` / `messenger` (`facebook.com/`, `fb.com/`, `m.me/`, `\bfacebook\b`, `\bmessenger\b`, `ib/inbox/lien he fb|tele|zalo`).
    - Neu vi pham Tang 1 (loi keo ngoai san, phishing/ma doc, quang cao lua dao, hoac gia ngoai bien): **ep `status = 'REJECTED'` ngay lap tuc** (tuyet doi khong duyet hay day len gian hang/Flash Sale), luu `reject_reason`, vo hieu hoa link ban cheo affiliate neu dang sua, va goi dong bo `recordDeterministicRejectIfNeeded()` de ghi vao bang `ai_automation_logs` (`model = 'rule_engine'`, `decision = 'REJECTED'`) + `admin_audit_logs`.
  - **Tang 2 — Gemini AI Risk Scoring (`evaluateSellerProductWithAi`)**:
    - **Voi shop `ACTIVE` tao hoac sua san pham sach** (vuot qua Tang 1): Tang 2 Gemini **KHONG chay** giu hang doi; trang thai ky vong cua san pham sach tren shop `ACTIVE` la **`APPROVED` ngay lap tuc** (fast-path). Rieng truong hop san pham truoc do dang bi `REJECTED` duoc sua lai sach se thi chuyen ve `PENDING_REVIEW` va chay Tang 2 Gemini qua `context.waitUntil`.
    - **Voi shop `TRIAL` tao san pham sach (hoac doi gia)**: vao `PENDING_REVIEW` va chay Tang 2 Gemini qua `context.waitUntil` (neu chua cau hinh `GEMINI_API_KEY` se an toan giu o `PENDING_REVIEW`).
- **Bang chung kiem live tren production (`a2b4d08`, Shop `ACTIVE` `sel_1796225503863_sh5km`)**:
  - Tao **`__TEST_VERIFY__ AI Mod Telegram 527`** (`sprod_1796225713880_gix2n`, mo ta `"Lien he Telegram @test123 de mua"`): `POST /api/seller/products` → **HTTP `201`**, `status: "REJECTED"`, `ai_rule_flags: ["OFF_PLATFORM_LURE"]`, hien thi badge **`Tu Choi`** + ly do tai bang Seller Center va ghi dong `rule_engine | REJECTED · 0/100` trong **Nhat Ky AI**.
  - Tao **`__TEST_VERIFY__ AI Mod Clean 527`** (`sprod_1796225754232_fcy44`, mo ta `"Giftcode so hop le giao tu dong qua san"`): `POST /api/seller/products` → **HTTP `201`**, `status: "APPROVED"`, badge **`Da Duyet`** ngay.
  - Sua **`sprod_1796225754232_fcy44`** thanh `"Nhan Messenger fb.com/testshop de mua"`: `PUT /api/seller/products/sprod_1796225754232_fcy44` → **HTTP `200`**, `status: "REJECTED"`, `ai_rule_flags: ["OFF_PLATFORM_LURE"]`, bang lat ngay sang **`Tu Choi`** va ghi dong `rule_engine | REJECTED · 0/100` thu 2 trong **Nhat Ky AI**.

### 1.2. Sua nut "Xoa" san pham trong Seller Center & Xoa 2 san pham test ton du tren Shop 02
- **Nguyen nhan loi**: `handleDeleteProduct` trong `src/components/seller/SellerCenterView.tsx` goi `window.confirm(...)` — trinh duyet/Playwright tu dong huy hop thoai native (`false`), lam bam nut **Xoa** khong co phan hoi nao.
- **Giai phap**: Thay `window.confirm` bang hop thoai xac nhan trong ung dung (`pendingDeleteProduct`, song ngu VI/EN trong `vi.json`/`en.json`), sau do sua do tuong phan nut xac nhan sang `bg-rose-600 hover:bg-rose-700 text-white` o commit `2acca54`. Bo sung hien thi `reject_reason` ngay duoi badge `Tu Choi` trong bang san pham Seller & Admin.
- **Kiem chung live (`2acca54`)**: Tao `__TEST_VERIFY__ Modal Contrast` (`sprod_1796226232052_up101`), bam **Xoa** → mo modal `"Xac nhan xoa san pham"` voi nut do **`Xoa san pham`** ro net → bam xac nhan → `DELETE /api/seller/products/sprod_1796226232052_up101` tra **HTTP `200`** (`"Da xoa san pham thanh cong."`) va san pham bien mat khoi danh sach. (Truoc do tren `a2b4d08` cung da bam xoa thanh cong qua modal ca `sprod_1796225713880_gix2n` va `sprod_1796225754232_fcy44`).
- **Xu ly 2 san pham test ton du cua Koda tren Shop 02 (`sel_1796196164598_l0rd5`)**: Da xoa mem (`deleted_at IS NOT NULL`, `is_paused = 1`) ca **`Test AI Mod Telegram`** (`sprod_1796221736735_e5zj6`) va **`Test AI Mod Clean 526`** (`sprod_1796221917652_4jhtt`) kem bump `catalog_epoch`, xac nhan `/api/sync-lite?nocache=1` khong con hien thi ngoai trang chu/Flash Sale.

### 1.3. Hai hang muc phu kem theo
1. **Xoa/thu hoi tin nhan CSKH (`buyer02` — `ORD-QR-S-231504-IUT`)**:
   - **Theo thiet ke bao toan bang chung doi soat**: Tai khoan Khach mua (`BUYER`) va Gian hang (`SELLER`) khong co chuc nang xoa hoac thu hoi tin nhan da gui (`src/components/chat/ChatThreadPane.tsx:896-925` chi hien thi nut **"Chep noi dung"**), nham tranh mot ben xoa dau vet khieu nai. Phia **Admin** (`viewerRole === 'ADMIN'`) co nut an tin nhan vi pham (`<EyeOff />` goi `moderateHide`, vua nang hien thi len `opacity-50 group-hover:opacity-100`) khi Quan tri toi cao bat che do giam sat va cap quyen `canModerateHide`.
2. **Tab "San Pham" trong Admin `SellerModerationModule` tung luon hien `(0)`**:
   - **Nguyen nhan**: `src/admin/modules/SellerModerationModule.tsx:89` tung dat mac dinh `productStatusFilter = 'PENDING_REVIEW'`, khien API chi tai hang cho duyet (`0` dong) trong khi `<option value="">` lai render `Tat ca (${products.length})` thanh **`Tat ca (0)`**.
   - **Giai phap**: Cap nhat `GET /api/admin/seller-products` tra kem `counts` (`total`, `pending_review`, `approved`, `rejected`) va sap xep `PENDING_REVIEW` → `REJECTED` → `APPROVED`; doi mac dinh `productStatusFilter = ''` (**Tat ca**). Kiem live xac nhan vua mo tab da hien thi **`San Pham (13)`** va 4 tuy chon bo loc dung so that: **`Tat ca (13)`**, **`Cho Duyet (0)`**, **`Da Duyet (13)`**, **`Bi Tu Choi (0)`**.

### 1.4. Cac diem code & tai lieu dinh chinh
- **Go `DEFAULT_OWNER_CHAT_ID` hardcode (`functions/services/telegram_service.ts`)**: Da xoa hoan toan hang so `DEFAULT_OWNER_CHAT_ID` (chat ID ca nhan da go tai `functions/services/telegram_service.ts:797`), chi lay `chatId` tu `env.TELEGRAM_CHAT_ID` hoac cau hinh D1; bo sung `sendTelegramMessageDetailed()` de `handleSupportChatAi` ghi ro trang thai `[TG_SENT]` / `[TG_UNCONFIGURED (...)]` / `[TG_FAILED (...)]` vao log `CSKH` thay vi tra `false` am tham. **Luu y van hanh**: Canh bao leo thang CSKH qua Telegram chi gui di duoc sau khi Wilson cau hinh `TELEGRAM_BOT_TOKEN` & `TELEGRAM_CHAT_ID` (trong Cloudflare Secrets hoac muc Cai Dat Telegram). *(Ghi chu: gia tri cu da xoa khoi code va bao cao hien tai; lich su commit Git truoc do van luu tru ban cu theo chinh sach bao toan lich su Git.)*
- **Bang chung Migration `0068_ai_automation_v1` tren D1 production (`docs/d1_migration_verify.log`)**: Ly do lenh `wrangler d1 execute` trong `d1:migrate-verify` tra `code: 7403` la token `CLOUDFLARE_API_TOKEN` dang nap trong shell chi co quyen Pages deploy (khong co quyen D1 API). Da truy van xac nhan truc tiep tren D1 `47webdanganh` (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`) qua Cloudflare MCP API: **`SCHEMA_MIGRATIONS_COUNT=68`**, ban ghi `{"id":"0068_ai_automation_v1","executed_at":"2026-12-02 14:04:50"}`, bang `ai_automation_logs` co du **13 cot** va **3 chi muc**.
- **Dinh chinh vi tri nut `"AI Soan Tra Loi"`**: Nut duoc dinh nghia tai [`src/admin/modules/MessagesModule.tsx:807-821`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/MessagesModule.tsx#L807-L821) va truyen xuong qua prop `composerExtraActions` vao [`src/components/chat/ChatThreadPane.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ChatThreadPane.tsx).

---

## 2. Ket Qua Kiem Chung Tong Hop (`2acca54`)

| Hang muc kiem tra | Nguon log / Cong cu | Ket qua thuc te |
|---|---|---|
| Bo test AI Dot 2 + Va Dot 527 | `npm run test:ai-dot2` (`docs/test_ai_dot2_02_12.log`) | **`29/29 checks passed`** |
| Hoi quy MoMo Phase 1 | `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`) | **`55/55 checks passed`** |
| Quet chuoi cung VI/EN (48 file) | `npm run check:i18n` (`docs/check_i18n_02_12.log`) | **`48/48` file PASS (`0` chuoi cung)** |
| Quet bi mat Rule 10 | `npm run check:rule10` (`docs/check_rule10_02_12.log`) | **`TOTAL_VIOLATIONS=0`** |
| Kiem tra TypeScript | `npx tsc --noEmit` (`docs/tsc_check_02_12.log`) | **`0` loi moi** tren toan bo cac file da sua |
| Clean Build + Lean Guard | `npm run build -- --require-clean` & `check:lean` (`docs/deploy_all_527_02_12.log`) | **ALL `9/9 PASS`**, `_worker.js 7.68 MB`, `dist/ 70.43 MB` |
| Xac nhan D1 Migration `0068` | Cloudflare MCP D1 (`docs/d1_migration_verify.log`) | **`68/68` migrations**, `0068_ai_automation_v1` + 13 cot `ai_automation_logs` |
| X-Build-Id Live Edge | `curl.exe -sSI /api/sync-lite` ca 2 domain | **`X-Build-Id: 2acca54`** |
| Chrome E2E `1366×768` + WebP | `docs/visual_evidence/dot_527_ai_active_xoa_sp_02_12/antigravity_visual_check.log` | **`0px` tran ngang (`1269.6px <= 1366px`)**, ACTIVE Telegram/Facebook reject `REJECTED` + log `Nhat Ky AI (2)`, Delete Modal nut do sac net `HTTP 200`, Admin mac dinh `Tat ca (13)` |
| Don du lieu thu (`Rule 7`) | Cloudflare MCP D1 + `/api/sync-lite?nocache=1` | `members=0`, `sellers=0`, `activeTestProducts=0`, `ephemeralAiLogs=0`, `TEST_HITS=0` |
