# Đánh Giá Kế Hoạch `MASTER PLAN` Của Gemini Cho `47-web` (Pine Universal Mall)

> **Ngày rà soát:** `13/12/2026`  
> **Đối tượng đánh giá:** Nội dung kế hoạch `MASTER PLAN: Tối Ưu Harness & Chuyển Hóa Agent-First Web` (Chặng 0 → Chặng 3; hiện chưa tồn tại file `docs/MASTER_PLAN_47WEB.md` trong repo).  
> **Phương pháp:** Đối chiếu tĩnh trực tiếp với mã nguồn thật, schema D1 (`schema/d1_prod_schema.sql`), `AGENTS.md`, `GEMINI.md`, `KNOWN_ISSUES.md` và các bộ cổng kiểm soát trong `scripts/` (không sửa code ứng dụng, chưa chạy test runtime cho kế hoạch).

---

## 1. Kết Luận Tổng Quan

- **Mức độ bám sát mã nguồn:** **Rất tốt.** Gemini đã đọc sâu đúng file và đúng các bẫy logic thật của `47-web`, không viết kế hoạch chung chung.
- **Khuyến nghị hành động:** **Chưa nên giao nguyên văn bản kế hoạch này cho Anti chạy ngay.** Cần chỉnh sửa **5 điểm lệch/mâu thuẫn kỹ thuật** bên dưới, chốt rõ **1 quyết định kinh doanh/SEO** ở Chặng 1.1 (đóng hay giữ mảng Game/Giftcode), và chờ hoàn tất luồng **chịu tải cao đang sửa dở** trong workspace rồi mới lưu thành `docs/MASTER_PLAN_47WEB.md`.

---

## 2. Những Điểm Gemini Làm Tốt (Nên Giữ Nguyên)

| Hạng mục | Chi tiết chính xác đã đối chiếu trong mã nguồn |
| :--- | :--- |
| **Bẫy guard `wcg_ai_usr_*`** | [`functions/_worker.ts#L700`](../functions/_worker.ts#L700) chỉ áp guard `wcg_ai_usr_*` khi `pathname.startsWith('/api') && method !== 'OPTIONS'`. Đặt `/api/mcp/buyer` và `/api/mcp/seller` trong `/api` tránh được lỗ hổng đi vòng guard. |
| **Bẫy Geo-IP `302`** | [`functions/_worker.ts#L2716`](../functions/_worker.ts#L2716) gọi `resolveEdgeGeoLanguageRedirect(request, url)`; việc miễn trừ `/.well-known/ucp`, `/llms.txt` và header `Accept: text/markdown` là bắt buộc để AI Agent không bị `302` lạc hướng. |
| **Độ lệch Schema D1 thật** | - [`schema/d1_prod_schema.sql#L1962`](../schema/d1_prod_schema.sql#L1962) đặt `sellers.reputation_score INTEGER NOT NULL DEFAULT 100`, mâu thuẫn với `SELLER_INITIAL_REPUTATION = 75` ở [`functions/services/trust_service.ts#L7`](../functions/services/trust_service.ts#L7) (dễ làm shop mới vượt sẵn ngưỡng `>= 85`).<br>- [`schema/d1_prod_schema.sql#L1657`](../schema/d1_prod_schema.sql#L1657) để `seller_products.game_slug TEXT NOT NULL`.<br>- [`schema/d1_prod_schema.sql#L1456`](../schema/d1_prod_schema.sql#L1456) trên `seller_crypto_transactions` mới chỉ có `UNIQUE(provider, gateway_trans_id)`, chưa có unique index `(pay_currency, tx_hash)` chống replay. |
| **Lỗi vận hành thực tế** | - Checkbox `aiCskhEnabled` tại [`src/admin/modules/MessagesModule.tsx#L561-L567`](../src/admin/modules/MessagesModule.tsx#L561-L567) hiện mới chỉ `disabled={savingAiConfig}`, chưa khóa khi `!geminiConfigured`.<br>- [`functions/api/admin/automation/status.ts#L319-L330`](../functions/api/admin/automation/status.ts#L319-L330) tính `overallStatus: activeCount >= 4 ? 'healthy' : 'degraded'` trên 6 kênh, khiến chế độ Non-Custodial / tắt kênh sàn bị hiển thị `'degraded'`.<br>- Bảo toàn bất biến `BLOCKED_GOOGLE_ROLES` (`ADMIN`, `SUPER_ADMIN`, `OWNER_MASTER`) ở [`functions/services/google_auth_service.ts#L31`](../functions/services/google_auth_service.ts#L31). |
| **Kỷ luật Lean & Tiết kiệm Token** | Chủ trương **0 SDK nặng** (không cài `@modelcontextprotocol/sdk` vào Worker hay Playwright nặng), tận dụng sẵn `caches.default` + `edge_rate_limit_service.ts` (`0` D1 read, không thêm KV mới), cấm load-test vào Preview/Prod D1, chia `1 Đợt / lượt`, và nâng cấp Chặng 0 (`--quiet`, mở rộng `check-hardcoded-i18n.cjs` theo ratchet, check lỗi ký tự `\uFFFD`/`▯`/`☒` trong `verify-visual-cdp.mjs`). |

---

## 3. Các Điểm Lệch Số Liệu, Mâu Thuẫn & Rủi Ro Cần Sửa Trước Khi Chạy

### 3.1. Lệch ngưỡng dung lượng `dist/_worker.js` (`7.66 / 7.80 MiB` vs thực tế `7.97 MiB`)
- **Trong kế hoạch Gemini:** Lấy mốc `7.66 MiB` và đặt luật cứng `dist/_worker.js <= 7.80 MiB` (kèm cảnh báo sớm ở `7.70 MiB` trong Chặng 0).
- **Thực tế đo được trong repo:**
  - Con số `7.66 MiB` (`8,034,417 B`) là từ bản dựng cũ `76b0e21` ghi trong [`docs/bao_cao_go_live_va_cong_tac_vi_san_12_12.md#L20`](../docs/bao_cao_go_live_va_cong_tac_vi_san_12_12.md#L20).
  - Tại bản dựng mới hơn (`3f8133c0`) ghi trong [`docs/release_verification_summary.json#L26-L28`](../docs/release_verification_summary.json#L26-L28), `dist/_worker.js` thực tế đã là **`7.97 MiB` (`8,358,258` byte)**.
  - Cổng thật [`scripts/check-lean-budgets.cjs#L322-L326`](../scripts/check-lean-budgets.cjs#L322-L326) đang cảnh báo ở **`> 8.0 MB`** và đánh FAIL ở **`> 10.0 MB`**.
- **Hệ quả:** Nếu giữ trần `<= 7.80 MiB` ngay từ Chặng 0 thì vừa sửa code là đụng trần ngay, trừ khi đóng/gỡ mảng Game trước hoặc sửa ngưỡng trong plan cho đúng thực tế (ví dụ: cảnh báo sớm ở `8.20 MiB`, trần cứng `10.00 MB`).

### 3.2. Đề xuất đưa `.log` vào `.gitignore` đụng trực tiếp `AGENTS.md` và làm FAIL CI
- **Trong kế hoạch Gemini (Chặng 0):** Đề xuất chỉ giữ `release_verification_summary.json` trong Git và đưa `.log` probe thô vào `.gitignore`.
- **Thực tế trong repo:**
  - [`AGENTS.md#L57`](../AGENTS.md#L57) (Rule 14.3) bắt buộc mọi `docs/*.log` bằng chứng phải được commit vào Git.
  - [`scripts/check-release-report-integrity.mjs#L303-L315`](../scripts/check-release-report-integrity.mjs#L303-L315) báo lỗi `[RC-4 Missing Live Probe Log]` nếu báo cáo phát hành nhắc tới live security probe mà không trích dẫn tệp `docs/live_*.log` đang tồn tại trong repo.
- **Cách xử lý:** Hoặc bỏ yêu cầu đưa `.log` vào `.gitignore` (chỉ dọn log lịch sử cũ sang `docs/archive/`), hoặc nếu muốn đổi cơ chế thì phải sửa đồng thời `AGENTS.md` và `scripts/check-release-report-integrity.mjs`.

### 3.3. Một số hạng mục Đợt 1.3 đã có sẵn một phần & Mẫu prompt thiếu Chrome DevTools MCP
- **`autoComplete` đăng nhập chính đã có sẵn:** [`src/components/AuthModal.tsx#L610-L644`](../src/components/AuthModal.tsx#L610-L644) và [`src/admin/components/AdminLoginGuard.tsx#L247-L269`](../src/admin/components/AdminLoginGuard.tsx#L247-L269) đã có sẵn `autoComplete="username"` / `"current-password"`. Chỉ các ô `type="password"` phụ trong [`MembersModule.tsx`](../src/admin/modules/MembersModule.tsx), [`OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx), [`SupplierConnectorsModule.tsx`](../src/admin/modules/SupplierConnectorsModule.tsx) là chưa gắn đồng bộ — cần viết đúng phạm vi rà soát cho Đợt 1.3.
- **`security_logs` đã có sẵn ở nhiều nơi:** Bảng `security_logs` đang được ghi ở nhiều API Admin (`audit-log.ts`, `deal-hunter/*`, `first-purchase.ts`, `adjust-balance.ts`, ...), nên Đợt 1.3 là **"rà soát & bổ sung các điểm còn thiếu"** (đăng nhập, đổi cổng Seller, giao mã `AUTO_VAULT`, hạ Trust Score) chứ không phải dựng mới từ số 0.
- **Thiếu quy chuẩn Chrome DevTools MCP:** 5 prompt giao việc ở Phần IV chỉ yêu cầu `npm run test:quiet` và `tsc:ratchet`, bỏ sót bước kiểm chứng trực quan **Chrome DevTools MCP** (Desktop `1366×768` & Mobile `390×844`, cả `/` và `/en/`) bắt buộc trong [`GEMINI.md`](../GEMINI.md) Mục 1 khi sửa giao diện (Đợt 1.1, 1.3, 3.2).

### 3.4. Rủi ro kinh doanh / SEO & gãy test cũ ở Chặng 1.1 (Đóng toàn bộ Game/Giftcode)
- **Quyết định kinh doanh chưa chốt:** Đợt 1.1 mặc định tắt `ENABLE_LEGACY_GAME_PORTAL = false`, trả `410 Gone` cho `/api/games*`, `/api/codes*`, `/api/code-reports*`, `/api/crawler/ingest-*`, `/game-icon*` và loại URL game khỏi [`functions/routes/sitemap_routes.ts`](../functions/routes/sitemap_routes.ts). Nếu mảng 593 game & 14.370+ giftcode vẫn đang mang traffic SEO làm phễu khách (hiện repo vẫn có skill [`game-code-crawler-sync`](../.agents/skills/game-code-crawler-sync/SKILL.md)), việc trả `410 Gone` đồng loạt sẽ làm tụt mạnh index tìm kiếm.
- **Tác động tới bộ test hiện tại:** Quét trực tiếp cho thấy ít nhất 4 bộ test trong `scripts/tests/` ([`test_admin_and_user_api_rbac.ts`](../scripts/tests/test_admin_and_user_api_rbac.ts), [`test_business_logic_wave3_gateways_ops.ts`](../scripts/tests/test_business_logic_wave3_gateways_ops.ts), [`test_catalog_epoch_sync.ts`](../scripts/tests/test_catalog_epoch_sync.ts), [`test_sync_ratelimit_health.ts`](../scripts/tests/test_sync_ratelimit_health.ts)) cùng [`scripts/audit-hot-query-plans.mjs`](../scripts/audit-hot-query-plans.mjs) đang tham chiếu `/api/games`, `/api/codes` hoặc `/api/crawler`. Tắt cờ mặc định sẽ làm gãy `npm test` nếu không cập nhật test hoặc cho test chạy kèm cờ tương ứng.
- **Điểm chạm frontend:** [`src/hooks/useAppDataBootstrap.ts`](../src/hooks/useAppDataBootstrap.ts) gọi đồng bộ dữ liệu thông qua `dataService`, nên cần rà cả `dataService` khi ngắt luồng game/code.

### 3.5. Mảnh ghép còn thiếu (Chịu tải cao) & Rủi ro kỹ thuật ở Chặng 0, Chặng 3
- **Thiếu mảng chịu tải nền (`ke_hoach_chiu_tai_cao`):** Kế hoạch của Gemini chỉ mới gắn cache/rate-limit cho các endpoint AI mới, chưa nối với các bài toán chống sập khi đông người thật đã khảo sát trong [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](../docs/ke_hoach_chiu_tai_cao_47web_13_12.md) (D1 Read Replication, Single-Flight `/api/sync-lite`, giảm poller nhàn rỗi ở trình duyệt khách, debounce `Order-Epoch`). Mở thêm lưu lượng AI Agent khi chưa vá chịu tải nền sẽ làm tăng áp lực vào D1/Worker.
- **Rủi ro `--changed` trong `run-smart-tests.mjs`:** Nếu chỉ lọc test dựa theo tên file thay đổi trong `git diff`, việc sửa các dịch vụ lõi (`d1_service.ts`, `seller_gateway_shared.ts`) có thể bỏ sót các bài test phụ thuộc gián tiếp. Cần quy ước: `--changed` chỉ dùng để kiểm nhanh **giữa đợt**, còn **trước khi chốt/commit hoặc khi chạm `functions/services/` lõi** bắt buộc chạy đầy đủ `npm test --quiet`.
- **Độ trễ RPC ở Chặng 3 (`X402_DIRECT` `< 2 giây`):** Xác minh `tx_hash` trực tiếp qua fetch RPC công khai từ Cloudflare Worker dễ gặp nghẽn hoặc giới hạn tốc độ nếu dùng chain xác nhận chậm. Đợt 3.1 cần chốt rõ **chỉ hỗ trợ chain xác nhận nhanh**, kèm cơ chế timeout ngắn + trạng thái chờ xác nhận on-chain nếu RPC phản hồi chậm.
- **Xung đột song song trong working tree hiện tại:** Hiện thư mục làm việc đang có thay đổi chưa commit của luồng chịu tải (`functions/_worker.ts`, `functions/api/sync-lite.ts`, `functions/services/cache_service.ts`, `functions/services/d1_read_replica_service.ts`, `package.json`, `scripts/tests/test_high_traffic_resilience.ts`). **Tuyệt đối chưa chạy** bất kỳ Mẫu prompt nào cho tới khi luồng này hoàn tất và commit sạch (tránh va chạm theo `ISSUE-414` trong [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md)).

---

## 4. Checklist Chỉnh Sửa & Thứ Tự Thực Thi Đề Xuất

### Việc cần chốt trước khi tạo `docs/MASTER_PLAN_47WEB.md`
- [ ] **Chốt ngưỡng `_worker.js`:** Cập nhật hiện trạng **`7.97 MiB`**, đặt ngưỡng cảnh báo hợp lý (ví dụ `8.20 MiB`) và giữ trần cứng `10.00 MB` theo `check-lean-budgets.cjs` (hoặc thực hiện tách/tinh gọn `_worker.js` trước).
- [ ] **Chốt quy ước `.log`:** Bỏ đề xuất đưa `live_*.log` vào `.gitignore` (hoặc đồng ý sửa kèm `AGENTS.md` §14.3 và `check-release-report-integrity.mjs`).
- [ ] **Chốt hướng xử lý 593 Game & Giftcode (Đợt 1.1):** Chọn 1 trong 2 phương án:
  - *Phương án A (theo Gemini):* Tắt hẳn (`410 Gone`), bỏ khỏi sitemap, chuyển `100%` sang hàng số; cập nhật lại 4 bộ test liên quan.
  - *Phương án B (giữ phễu SEO):* Chỉ ẩn khỏi thanh điều hướng/mặt tiền chính của Mall và tắt Crawler, vẫn giữ URL `/api/games` / `/sitemap` đọc nhẹ qua cache để không mất traffic SEO cũ.
- [ ] **Chốt bổ sung prompt:** Thêm bắt buộc **Chrome DevTools MCP (`GEMINI.md` Mục 1)** vào các Mẫu chạm UI, và yêu cầu chạy trọn `npm test --quiet` trước khi chốt mỗi Chặng.

### Thứ tự triển khai hợp lý nhất
1. **Hoàn tất & commit luồng chịu tải cao** đang thực hiện trong working tree (`ke_hoach_chiu_tai_cao_47web_13_12.md`).
2. **Chặng 0 (đã sửa ngưỡng & log):** Làm `run-smart-tests.mjs --quiet`, mở rộng `check-hardcoded-i18n.cjs` ratchet, bổ sung check font/SVG lặp vào `verify-visual-cdp.mjs`.
3. **Hạ nợ TS cụm Route & Thanh toán** (Mẫu 2) để dọn đường an toàn cho thanh toán.
4. **Chặng 1 → Chặng 2 → Chặng 3** theo đúng từng Đợt nhỏ, có kiểm chứng đầy đủ trước khi cắt bản phát hành mới (`npm run release`).
