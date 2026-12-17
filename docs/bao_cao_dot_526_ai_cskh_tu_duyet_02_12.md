# Bao Cao Dot 526 — Trien Khai Dot 2: AI CSKH 24/7 (Kem Copilot & Telegram) & AI Tu Duyet San Pham 2 Tang (`GEMINI_API_KEY` + Rule Engine)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay thuc hien**: `02/12/2026`
- **Commit ma nguon da trien khai**: `83b7337` (noi tiep `3c715c6`)
- **Moi truong Production da xac nhan (`X-Build-Id: 83b7337`)**:
  - Web Khach hang: `https://universal-mall-shop.pages.dev`
  - Web Quan tri Admin: `https://admin-universal-mall.pages.dev`
- **Thu muc bang chung truc quan (`1366×768`)**: `docs/visual_evidence/dot_526_ai_cskh_product_mod_02_12/`

---

## 1. Tom Tat Nhung Gi Da Hoan Thanh

### A. Ha tang AI & CSDL (`Migration 0068_ai_automation_v1`)
- Bo sung Migration `0068_ai_automation_v1` (`functions/services/d1_service.ts` & `scripts/verify-and-apply-d1-migrations.mjs`) tao bang `ai_automation_logs` cung chi muc truy van nhanh, da ap va xac nhan truc tiep tren D1 `f1c32d22-9ad3-41a7-93a4-e9025240c6b2`.
- Xay dung dich vu loi `functions/services/gemini_ai_service.ts`:
  - Luu cau hinh runtime trong `system_settings` (`wcg_ai_automation_config_v1`).
  - Doc khoa bi mat `env.GEMINI_API_KEY || env.AI_API_KEY` tu Cloudflare Secrets (tuan thu `Rule 10`, khong hardcode khoa; hoat dong an toan o che do du phong khi chua cau hinh secret).
  - Goi Gemini `generateContent` (`GEMINI_MODEL` mac dinh `gemini-2.5-flash` -> fallback `gemini-2.0-flash`, `responseMimeType: 'application/json'`, timeout `10s`).
  - Khac phuc loi schema phat hien khi test live (`sellers.reputation_score` thay vi `s.trust_score` tren bang `sellers`).

### B. Module 1: AI CSKH 24/7 & Copilot Goi Y Admin
- **Backend (`functions/api/messages/_router.ts`, `functions/api/admin/messages/[id]/ai-draft.ts`, `functions/_worker.ts`)**:
  - Khi Khach mua hoac Gian hang mo hoi thoai ho tro Admin (`BUYER_ADMIN` / `SELLER_ADMIN`) hoac gui tin moi, he thong tu chay `handleSupportChatAi` qua `context.waitUntil` khong chan phan hoi HTTP.
  - Tu tra cuu du lieu D1 thuc te cua khach/gian hang (don gan day, so du, `reputation_score`/`trust_score`, cau hinh thanh toan).
  - Nhuong quyen (`SKIPPED`) neu nhan su Admin da phan hoi trong 10 phut gan nhat; tu dong tra loi (`[AI Tro Ly]`) va giam `admin_unread_count = 0` khi do tin cay `>= threshold` va khong chua y dinh khieu nai/hoan tien; tu dong chuyen human Admin va gui canh bao Telegram cho cac ca nhay cam hoac do tin cay thap.
- **Giao dien Admin (`src/admin/modules/MessagesModule.tsx`, `src/components/chat/ChatThreadPane.tsx`)**:
  - Bo sung thanh dieu khien AI CSKH 24/7 (trang thai `GEMINI_API_KEY`, cong tac tu tra loi, nguong do tin cay `75%`).
  - Bo sung nut **"AI Soan Tra Loi"** dang icon gon duoi `2xl` (`hidden 2xl:inline`, giu `title` + `aria-label`) de o nhap phan hoi luon thoang o do phan giai `1366×768`.

### C. Module 2: AI Tu Duyet San Pham Gian Hang 2 Tang
- **Tang 1 — Deterministic Rule Engine** (`runDeterministicProductRules` trong `gemini_ai_service.ts`):
  - Tu dong phat hien va tu choi ngay (`REJECTED`) cac san pham chua tu khoa loi keo giao dich ngoai san (Telegram/Zalo/FB), ma doc/hack/carding, quang cao lua dao, hoac gia ban ngoai gioi han hop le — **hoat dong doc lap 100% ke ca khi chua gan `GEMINI_API_KEY`**.
  - Kiem tra them dau hieu dang trung ten san pham trong cung gian hang (`DUPLICATE_LISTING_SAME_SHOP`).
- **Tang 2 — Gemini Risk Scoring & Quan tri Admin (`functions/api/seller/products/index.ts`, `[id].ts`, `functions/api/admin/seller-products/[id]/ai-review.ts`, `ai-scan-pending.ts`, `functions/api/admin/ai/config.ts`, `logs.ts`)**:
  - Tu danh gia khi san pham moi/sua chuyen vao `PENDING_REVIEW`; tu duyet `APPROVED` neu `safety_score >= autoApproveScore` va khong dinh co canh bao, hoac day ve duyet tay khi nam o vung xam / chua gan `GEMINI_API_KEY`.
  - Bo sung card dieu khien AI, nut **`AI Quet Hang Cho`**, nut **`AI Cham`** tung dong, va bang **`Nhat Ky Quyet Dinh AI`** chuan `Rule 9` (`table-fixed w-full`) vao `src/admin/modules/SellerModerationModule.tsx`.
  - Dang ky quyen API `AI_AUTOMATION_MANAGE` dong bo theo `Rule 8` vao `mission_service.ts` va `ApiKeysModule.tsx`.

---

## 2. Ket Qua Kiem Chung Cuc Bo & Live Production (`83b7337`)

| Hang muc kiem tra | Lenh / Cong cu / Tep Log | Ket qua thuc te |
|---|---|---|
| Unit & Mock AI Dot 2 | `npx tsx scripts/tests/test_ai_dot2_automation.ts` (`docs/test_ai_dot2_02_12.log`) | **`21/21 checks passed`** |
| Hoi quy MoMo Phase 1 | `npm run test:momo-p1` (`docs/test_momo_p1_02_12.log`) | **`55/55 checks passed`** |
| Khoa cung i18n (48 file UI) | `npm run check:i18n` (`docs/check_i18n_02_12.log`) | **`48/48` file PASS, `0` chuoi cung** |
| Quet bi mat Rule 10 | `npm run check:rule10` (`docs/check_rule10_02_12.log`) | **`TOTAL_VIOLATIONS=0`** |
| Kiem tra TypeScript | `npx tsc --noEmit` (`docs/tsc_check_02_12.log`) | **`0` loi moi** tren cac file da sua |
| Lean Guard Pre + Post Build | `npm run build -- --require-clean` (`docs/deploy_all_02_12.log`) | **Pre `5/5 PASS`, Post `4/4 PASS`**, `_worker.js 7.67 MB`, `dist/ 70.42 MB` |
| X-Build-Id Edge Live | `curl.exe -sSI https://universal-mall-shop.pages.dev/api/sync-lite` & `admin-universal-mall.pages.dev` | **`X-Build-Id: 83b7337`** khop ca 2 domain |
| Chrome `1366×768` Admin CSKH + Moderation (VI & EN) | Browser Subagent (`antigravity_visual_check.log`) | **`0px` tran ngang (`1269.6px <= 1366px`)**, **`47/47` API `/api/*` HTTP `200`**, Layer 1 reject `sprod_..._ltk3e`, Clean card hold `50/100` (`GEMINI_API_KEY` chua cau hinh), 0 loi JS Admin Portal |
| Don sach du lieu thu (`Rule 7`) | Cloudflare MCP D1 + `GET /api/sync-lite?nocache=1` | `members=0`, `sellers=0`, `seller_products=0`, `chat_conversations=0`, `chat_messages=0`, `ai_automation_logs=0`, `TEST_HITS=0` |

> **Luu y cau hinh van hanh (khi san sang bat AI Gemini that)**:
> Hien ca hai project Cloudflare Pages (`universal-mall-shop` va `admin-universal-mall`) chua cau hinh bien bi mat `GEMINI_API_KEY`. Tang Rule Engine chan lua dao/ngoai san va che do du phong an toan van chay binh thuong. Khi ban them `GEMINI_API_KEY` vao **Settings → Variables and Secrets** cua 2 project Pages tren Cloudflare Dashboard, badge se tu chuyen xanh sang che do cham diem & soan tra loi bang Gemini thuc te ma khong can sua code.
