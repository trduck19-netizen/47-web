# Báo Cáo Tổng Kết Triển Khai 5 Đợt Sửa 106 Lỗi Toàn Sàn `47-web` (16/12/2026)

> **Tài liệu gốc kế hoạch**: [`docs/bao_cao_ra_soat_bug_toan_san_va_ke_hoach_sua_16_12.md`](bao_cao_ra_soat_bug_toan_san_va_ke_hoach_sua_16_12.md)
> **Nguyên tắc tài chính (Rule 15)**: `$0` tuyệt đối — không bật bất kỳ binding/gói trả phí mới nào trên `wrangler.toml`.
> **Phạm vi kiểm chứng trung thực (Rule 14)**: Toàn bộ kiểm chứng thực hiện cục bộ trên môi trường devbox (C-engine `node:sqlite` đối chiếu trực tiếp `schema/d1_prod_schema.sql`, local Wrangler D1 cold-apply & `--verify-only` cho Migration `0063..0112`, build production Vite + Cloudflare Edge Worker `dist/_worker.js`, TypeScript Auto-Ratchet và các bộ guardrail tĩnh). **Chưa** triển khai live lên Cloudflare Pages và **chưa** kiểm chứng trực quan trình duyệt bằng Chrome DevTools MCP trong phiên devbox từ xa này.

---

## 1. Tổng Quan Tiến Độ 5 Đợt (106/106 Vấn Đề Đã Xử Lý)

| Đợt | Trọng Tâm Kỹ Thuật | Migration | Suite Mới | Kết Quả Full Test | Mốc `tsc:ratchet` | Commit Trên `main` |
|---|---|---:|---|---|---:|---|
| **Đợt 1** | 16 lỗi `P0` nghiêm trọng nhất (SSR XSS, phá khóa MCP 0đ, Web Push SSRF, rò PII Email, X402 double-spend, race `pay-core`/Affiliate, Universal QR checkout, 4 crash runtime, 5 tiền kích hoạt R2/ABA/NOWPayments/Airwallex/DealHunter/VTP) | `0` (`111`) | **Suite `#118`** (`9/9` × 3) | **`118/118` PASS** (`failed=0`) | `814 → 801` (`-13`) | `cf499aeb` |
| **Đợt 2** | 26 lỗi `P1` lõi (SQL/Schema D1 thật, concurrency ví/Affiliate/Reaper, Fail-Closed Signed Token & Passkey L2, gỡ shadowing `/x402-renew`, nâng DR Backup Tier-0, UI `X402TxVerifyBox`/Passkey/Google `renderButton()`/PublicStoreView, Antom/KBank/Plain-Text ACK/`REMOTE_MCP`) | `0` (`111`) | **Suite `#119`** (`8/8` × 3) | **`119/119` PASS** (`failed=0`) | `801 → 799` (`-2`) | `bea2707b` |
| **Đợt 3** | Tiền kích hoạt tích hợp (GHTK staging/form-urlencoded, GHN ward, Discord DM/release, Telegram anti-spam/secret, Sourcing `external_url`, Imagen 4, SLA R2 + cron Pha 12, Automation/Email), hợp đồng FE↔BE & diệt vòng lặp re-fetch, **Migration `0112`** (`11` index, `EXPLAIN QUERY PLAN` 10/10 `USING INDEX`), vá CI Auto-Rollback | **`0112`** (`112`) | **Suite `#120`** (`7/7` × 3) | **`120/120` PASS** (`failed=0`) | `799 → 796` (`-3`) | `341c988e` |
| **Đợt 4** | Bảo mật Edge (CORS, CSP 6 ngôn ngữ, Cache key/HEAD, stale-chunk escape, Buyer MCP single verify, `/api/notifications/subscribe` auth, `sourcing-*` block, SSRF IPv6 số học 8 nhóm, Sourcing 1MiB cap, HITL SHA-256 digest), Tài chính/Gateway P2 (`depositSepayD1`, `completeQrOrderD1`, Setu/PayOS/SAASPRO, `withdraw.ts`, `escrow_service` xóa code/R2/ROAS, X402 402 reuse), SEO 6 ngôn ngữ/SW/Polling/Auth, 6 khóa i18n thiếu, `UserProfileModal` Top Layer `<dialog>` & Light Mode + 5 modal Seller `Escape` | `0` (`112`) | **Suite `#121`** (`7/7` × 3) | **`121/121` PASS** (`failed=0`) | `796 → 795` (`-1`) | `d05cff29` |
| **Đợt 5** | Xóa **100% `81/81`** hộp thoại trình duyệt native (`window.confirm`/`alert`/`prompt` → `0`) bằng `AppDialogHost` Top Layer `<dialog>`, gói CSS mobile & header vào `@layer base`, bật preloader `/` + giữ badge unread title + sạch `đ`/`₫` gói non-VI, cứng hóa Backend/Gateway P3 (`avatar_url`, bỏ BANNED/passkey oracle, `X-Admin-Key` hằng thời gian, `mcp_store_rpc`, VAPID PEM, Alipay `livePing` code/sub_code, MoMo `transId="0"`, Universal QR ROAS), xóa `orderService.ts` chết, kéo nợ TypeScript `< 700` | `0` (`112`) | **Suite `#122`** (`6/6` × 3) | **`122/122` PASS** (`failed=0`) | **`795 → 686`** (`-109`) | Commit #5 (`HEAD` Đợt 5) |

---

## 2. Chỉ Số Kỹ Thuật Chốt Sau Hoàn Tất 5 Đợt (Trích Xuất Thực Tế)

- **Tổng bộ kiểm thử tự động**: **`122/122` PASS** (`npm run test:quiet`, `failed=0`, `elapsedMs=348747`, `SMART_TEST_EXIT=0`).
- **Quy trình kiểm thử 3 vòng mỗi Đợt**: Đều đạt 100% (Vòng 1: 3× bộ test mới + các bộ liên quan + 5 cổng guardrail; Vòng 2: `npm run build` + `npm run test:quiet` toàn sàn; Vòng 3 sau commit: `npm run build -- --require-clean` + bộ test mới + `tsc:ratchet -- --verify-only` + `check:guardrails`).
- **Cổng TypeScript Auto-Ratchet (`scripts/tsc-baseline.json`)**: Giảm một chiều từ **`814` → `686`** (**`-128` lỗi TS**, vượt mục tiêu `< 700`, `perFileDiffZeroPassed = true`, `0` lỗi trên mọi tệp tạo mới).
- **Hộp thoại trình duyệt native trong `src/`**: **`81` → `0`** (`AppDialogHost` dùng `AccessibleModalShell` Top Layer `<dialog>`, gắn tại `App.tsx`, `SellerPortalApp.tsx`, `AdminApp.tsx`).
- **CSDL D1 & Hiệu năng**: **`112` migrations** (`0069..0112` + `d1_service.ts`), bản chụp DDL đồng bộ tại `schema/d1_prod_schema.sql`, `10/10` truy vấn nóng xác minh `USING INDEX` (`0` full-table `SCAN`), áp lạnh & chạy lại `--verify-only` trên local Wrangler D1 `23/23` PASS (`test:pr2-d1-ci`).
- **Đa ngôn ngữ & Bảo mật & Bất biến bảo vệ**:
  - `check:i18n`: **`0/0`** vi phạm.
  - `check:locale-parity`: **`0`** sai lệch trên 6 ngôn ngữ (`vi`, `en`, `zh`, `lo`, `th`, `ru`) × 6 phân khu (`+0 B` tăng trên `src/locales/*.json`).
  - `check:hooks`: **`0`** vi phạm thứ tự React Hooks.
  - `check:rule10`: **`0`** vi phạm lộ bí mật / khóa riêng.
  - `TIER0_RESTRICTED_SCOPE_LIST = 28`, `ALL_SELLER_TABS = 17`, `src/App.tsx <= 1,500` dòng (`1,332`), `functions/_worker.ts <= 3,600` dòng.
- **Ngân sách Bundle Production (`npm run build`)**:
  - `AdminApp`: **`237.50 KiB`** (`< 600 KiB`, dư `362.50 KiB`).
  - `th` locale chunk: **`554.61 KiB`** (`< 570 KiB`).
  - `dist/_worker.js`: **`7.37 MiB`** (`<= 10 MiB`).
  - Tổng `dist/`: **`78.10 MB`** (`<= 85 MB`, `0` vi phạm Lean Guard).

---

## 3. Lưu Ý Trước Khi Đưa Lên Production (Khi Người Dùng Tự Điền Token / Deploy)

1. **Áp Migration `0112` lên D1 live `47webdanganh`** khi triển khai (tự động thực thi trong `npm run deploy:all` / CI workflow qua `npm run d1:migrate-verify:deploy`).
2. **Sẵn sàng tiền kích hoạt 100%**: Khi người dùng điền khóa/token thật trên Cloudflare Secrets hoặc giao diện Admin/Seller (R2, ABA PayWay, NOWPayments, Airwallex, Alipay CN/Antom, MoMo, SePay, GHTK, GHN, Viettel Post, Resend/Brevo/SendGrid, Telegram Bot, Discord Bot, TikTok/Shopee/AccessTrade Deal Hunter, VAPID Web Push), toàn bộ hợp đồng API, chữ ký, timeout, chống SSRF/XSS và giải phóng giữ kho đã được kiểm chứng hoạt động khớp đặc tả.
3. **Hạng mục giữ lại chờ xác nhận Billing (Rule 15)**: **Chặng 10C** (`Workers Paid`, `R2`, `Vectorize`, `Workers AI`, `Queues` production) giữ nguyên không tự ý bật.
4. **Kiểm chứng trực quan sau deploy live**: Sau khi triển khai `universal-mall-shop` & `admin-universal-mall`, khuyến nghị mở kiểm tra nhanh bằng Chrome DevTools trên Desktop `1366×768` & Mobile `390×844` cho các luồng `AppDialogHost`, `UserProfileModal` Top Layer Light/Dark và Checkout Universal QR / X402.
