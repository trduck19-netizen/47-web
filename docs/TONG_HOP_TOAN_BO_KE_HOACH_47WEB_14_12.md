# Bản Tổng Hợp Toàn Bộ Kế Hoạch & Lộ Trình Triển Khai `47-web` (14/12/2026)

> Tài liệu này là **bản đồ điều phối duy nhất** gom toàn bộ các kế hoạch đã kiểm duyệt và lưu trong repo `trduck19-netizen/47-web` tính đến ngày `14/12/2026` (`HEAD 313312db`, migration gần nhất `0092_intershop_affiliate_direct_settlement_v1.sql`).

---

## 1. Thư Viện Tài Liệu Kế Hoạch Gốc Đang Lưu Trong `docs/`

| Vai trò | Tệp trong repo | Phạm vi & trạng thái hiện tại |
| :--- | :--- | :--- |
| **Tiền đề chịu tải cao** | [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md) | **Pha 1 (`$0`) đang sửa dở trong working tree** (`_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `package.json`, `test_high_traffic_resilience.ts`). Pha 2–3 chờ xác nhận Billing. |
| **Kế hoạch tổng thể Chặng `0 → 6`** | [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) | **Bản `v4.4.2 Final` Gold Master** (hợp nhất Chặng `0 → 5`, mã mẫu `seller-mcp-starter.mjs v2.0.1`, Chặng `6` `EXTERNAL_LINK`, bộ lệnh **`Mẫu 0 → Mẫu 9B`**, đã khóa Bộ 3 Đồng Bộ D1 & tọa độ `be0cda2b`/`313312db`). Chưa triển khai. |
| **Chặng 6 (bản gốc tham chiếu)** | [`docs/PLAN_CH6_EXTERNAL_LINKS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_CH6_EXTERNAL_LINKS.md) | Bản `v1.2 Final` (`EXTERNAL_LINK`, `Đợt 6.1–6.2`, `Mẫu 9A–9B`), đã hợp nhất đồng bộ vào `MASTER_PLAN_47WEB.md`. |
| **Chặng 7 (mở rộng nâng cao)** | [`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md) | Bản `v1.3 Final` (**Pha A:** Đợt `7.2`, `7.3` độc lập; **Pha B:** Đợt `7.1`, `7.4`, `7.5` chạy sau Chặng `0 → 5`; bộ lệnh **`Mẫu 10A → 10E`**). Chưa triển khai. |
| **Chiến lược chạy 3 làn song song** | [`docs/chien_luoc_trien_khai_song_song_47web_14_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/chien_luoc_trien_khai_song_song_47web_14_12.md) | Hướng dẫn tách `git worktree` / `/teamwork` an toàn khi muốn mở 3 chat chạy song song. |
| **Đánh giá CI/CD & Rollback** | [`docs/danh_gia_quy_trinh_ci_cd_14_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/danh_gia_quy_trinh_ci_cd_14_12.md) | Đối chiếu `ci-deploy-pages.yml` vs `deploy-all.mjs` và 5 điều kiện cần vá trước khi đổi luồng CI. |

---

## 2. Lộ Trình Thực Thi Tổng Thể Theo Đúng Thứ Tự Phụ Thuộc

```mermaid
flowchart TB
    S0["BƯỚC 0 (Bắt buộc trước): Mẫu 0 (Chịu tải cao Pha 1 + dọn tệp .zip -> DIRTY_FILES=0) → Mẫu 1 (Chặng 0: Harness --quiet)"]
    S0 --> L1["Làn 1: Mẫu 2 → 3 → 4 → 5 → 6A..6D → 7A..7B (Chặng 0.5 → 4.5)"]
    S0 --> L2["Làn 2 (Độc lập): Mẫu 9A → 9B (Chặng 6: EXTERNAL_LINK)"]
    S0 --> L3["Làn 3 (Độc lập): Mẫu 10A → 10B (Chặng 7 Pha A: Đợt 7.2 + 7.3)"]
    L1 --> M["Gộp tuần tự vào main (đánh số migration 0093+) & Deploy"]
    L2 --> M
    L3 --> M
    M --> R15["Xác nhận Rule 15 (Billing R2 / Vectorize / Workers AI / Workers Paid)"]
    R15 --> CH5["Chặng 5: Mẫu 8A → 8B → 8C → 8D → 8E (5.1 → 5.5)"]
    CH5 --> P7B["Chặng 7 Pha B: Mẫu 10C (7.1) → Mẫu 10D (7.4) → Mẫu 10E (7.5)"]
```

---

## 3. Bảng Tra Nhanh Từng Đợt (`Mẫu 0 → Mẫu 10E`)

| Thứ tự | Chặng / Đợt | Mẫu Prompt | Tệp nguồn | Điều kiện & Cách chạy |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Dọn sạch + Chịu tải cao Pha 1** | `Mẫu 0` | `MASTER_PLAN_47WEB.md` + `ke_hoach_chiu_tai_cao_47web_13_12.md` | **Chạy đầu tiên** trên 1 chat để hoàn tất Pha 1, xóa `47web_context_for_gemini.zip`, đạt `DIRTY_FILES=0`. |
| **2** | **Chặng 0:** Tối ưu Harness `--quiet` | `Mẫu 1` | `MASTER_PLAN_47WEB.md` | **Chạy thứ 2** trên `main` sạch để giảm mạnh token đọc log 83+ test ở mọi đợt sau. |
| **3A** | **Chặng 0.5:** Hạ lỗi TS Routes & Gateways | `Mẫu 2` | `MASTER_PLAN_47WEB.md` | Có thể chạy tuần tự hoặc nằm đầu **Làn 1** (worktree riêng). |
| **4A** | **Chặng 1 (`1.1–1.3`):** Cắt Game `410`, `SecurityLogs`, khóa `wcg_sk_*` | `Mẫu 3` | `MASTER_PLAN_47WEB.md` | Chạy sau Chặng `0.5` (**Làn 1**). |
| **5A** | **Chặng 2 (`2.1–2.3`):** UCP, `/api/mcp/buyer`, `/api/mcp/seller`, `mcp_eligible` | `Mẫu 4` | `MASTER_PLAN_47WEB.md` | Chạy sau Chặng `1` (**Làn 1**). |
| **6A** | **Chặng 3 (`3.1–3.2`):** `X402_DIRECT` P2P, WebMCP, Passkeys | `Mẫu 5` | `MASTER_PLAN_47WEB.md` | Chạy sau Chặng `2` (**Làn 1**). |
| **7A** | **Chặng 4 (`4.1–4.4`):** Per-Shop MCP, Liveness ECDSA, Auto-RFQ, Thuê giờ | `Mẫu 6A → 6D` | `MASTER_PLAN_47WEB.md` | Chạy nối tiếp sau Chặng `3` (**Làn 1**). |
| **8A** | **Đợt 4.5:** Seller Remote MCP & Starter `v2.0.1` | `Mẫu 7A → 7B` | `MASTER_PLAN_47WEB.md` | Chạy sau Đợt `4.4` (**Làn 1**). |
| **3B** | **Chặng 6 (`6.1–6.2`):** Liên kết sàn ngoài `EXTERNAL_LINK` | `Mẫu 9A → 9B` | `MASTER_PLAN_47WEB.md` (hoặc `PLAN_CH6_EXTERNAL_LINKS.md`) | **Độc lập thứ tự** — chạy bất kỳ lúc nào sau Bước 0 hoặc làm **Làn 2** (`git worktree` riêng). |
| **3C** | **Chặng 7 Pha A (`7.2–7.3`):** Khóa `momo/crypto/alipay`, SVG Badge, Bảng Săn Hàng | `Mẫu 10A → 10B` | `PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` | **Độc lập thứ tự** — chạy bất kỳ lúc nào sau Bước 0 hoặc làm **Làn 3** (`git worktree` riêng). |
| **9** | **Chặng 5 (`5.1–5.5`):** R2 File, SLA `seller_disputes`, Hybrid Search, Agent HITL, DR Backup | `Mẫu 8A → 8E` | `MASTER_PLAN_47WEB.md` | Chạy sau Chặng `4.5` (hoặc sau khi merge Làn 1–3) và xác nhận **Rule 15** cho optional bindings. |
| **10** | **Chặng 7 Pha B (`7.1, 7.4, 7.5`):** Dùng thử `15 MB`, Bundle đa định dạng + Web Push, Seller Pro SaaS | `Mẫu 10C → 10E` | `PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` | **Bắt buộc chạy cuối cùng** sau khi Chặng `0 → 5` đã xong (`7.1 -> 7.4 -> 7.5`). |

---

## 4. 5 Nguyên Tắc Kiểm Soát Bắt Buộc Xuyên Suốt

1. **Mỗi lần 1 đợt (`DIRTY_FILES=0`):** Luôn làm từng đợt (hoặc tách tối đa 3 `git worktree` cho **Làn 1 / Làn 2 / Làn 3**); không trộn 15+ đợt vào 1 lượt chat đơn.
2. **Ngân sách `dist/_worker.js`:** Hiện `7.97 MiB`, cảnh báo `8.20 MiB`, trần cứng `10.00 MB` — ưu tiên `0` thư viện npm ngoài.
3. **Bất biến D1 & Security:** Luôn tách `CREATE INDEX` sau `ALTER TABLE` (`ISSUE-410`), Auth `401/403` trước feature gate (`ISSUE-424`), tái sử dụng cột sẵn có trên `user_ai_api_keys` và bảng `seller_disputes`.
4. **Rule 15 (Billing Cloudflare):** Chỉ kích hoạt gói trả phí hoặc binding Production (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `PRODUCT_VECTOR_INDEX`, `env.AI`, Workers Paid) khi có xác nhận của chủ dự án.
5. **Bộ cổng chất lượng trước mỗi commit:** `npm run test:quiet`, `npm run tsc:ratchet`, `npm run check:i18n`, `npm run check:locale-parity` (`6` locales), `npm run check:rule10`, giữ `ALL_SELLER_TABS.length === 17` và kiểm chứng Chrome DevTools MCP (`1366×768` & `390×844`, `/` & `/en/`). Chỉ cắt tag phát hành (`npm run release`) khi chủ dự án yêu cầu **"chốt bản mới"**.
