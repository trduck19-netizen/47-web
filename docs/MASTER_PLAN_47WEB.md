# MASTER PLAN (v4.4.2 Final — Bản Chốt Tuyệt Đối 100% Gold Master Chặng 0 → Chặng 6): Tối Ưu Harness, Chuyển Hóa Agent-First Web & Liên Kết Sàn Ngoài Cho 47-Web

**Dự án:** `trduck19-netizen/47-web` (*Pine Universal Mall* — `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin`)
**Phiên bản tổng hợp:** `v4.4.2 Final` (Đạt **100% Gold Master** sau vòng kiểm toán Git `HEAD 313312db` & thẩm định trực tiếp mã nguồn ngày `14/12/2026`: kế thừa nguyên vẹn `v4.4.1 Final` + khóa cứng bộ 3 đồng bộ D1 qua `scripts/verify-and-apply-d1-migrations.mjs` + chuẩn hóa tọa độ 7 module `functions/routes/*`, `public/sw.js`, neo khối `functions/_worker.ts`, `delivery_type = 'EXTERNAL'` ở cả `POST`/`PUT` và đồng bộ `CRON_SECRET`)

## Quy Tắc Bắt Buộc Dành Cho Anti (AI Coding Agent)

1. **Chờ sạch Working Tree (`ISSUE-414`):** Trước khi chạy bất kỳ Đợt nào trong tài liệu này, **BẮT BUỘC hoàn tất và commit/dọn sạch working tree hiện tại** (luồng chịu tải cao theo `docs/ke_hoach_chiu_tai_cao_47web_13_12.md`: `_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `package.json`, `test_high_traffic_resilience.ts` cùng `GEMINI.md` và các tệp báo cáo khảo sát `docs/*_13_12.md`, `docs/*_14_12.md`; đồng thời **xóa bỏ/loại trừ tệp nén tạm `47web_context_for_gemini.zip`, tuyệt đối không commit tệp `.zip` tạm lên Git**) để đạt `DIRTY_FILES=0`.
2. **Chỉ chạy đúng 1 Đợt khi có lệnh rõ ràng** từ chủ dự án (ví dụ: *"Làm Chặng 0 trong `docs/MASTER_PLAN_47WEB.md`"* hoặc *"Làm Đợt 6.1 theo Mẫu 9A"*). Lưu ý: **Chặng 6 (`Mẫu 9A`, `Mẫu 9B`)** được thiết kế độc lập 100% thứ tự, có thể chạy ngay sau khi sạch working tree hoặc chạy nối tiếp sau Chặng 5 đều `0` lỗi biên dịch.
3. **Tuân thủ trọn vẹn `AGENTS.md`, `GEMINI.md`, Mục 1 `KNOWN_ISSUES.md` và `Rule 15`:**
   - **Rule 15 (Cloudflare Billing Guard — Cấm tự ý kích hoạt dịch vụ/binding trả phí):** Tuyệt đối **KHÔNG** tự ý bật Durable Objects, Queues trả phí, hoặc khai báo cứng các binding cần kích hoạt gói trả phí/thẻ thanh toán trên `wrangler.toml` / Production (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `PRODUCT_VECTOR_INDEX`, `AI`) khi chưa có xác nhận rõ ràng của chủ dự án. Mọi tính năng ở Chặng 5 dùng R2, Vectorize hoặc Workers AI bắt buộc viết theo cơ chế **Optional Binding / Graceful Fallback** (kiểm tra sự tồn tại của `env.<BINDING>` lúc runtime, tự fallback về `LEXICAL_ONLY` hoặc trả mã trạng thái chuẩn sau bước Auth mà không làm sập Worker hay 83+ bộ test local).
   - **Ngân sách `dist/_worker.js` & Lean Sync (`/api/sync-lite` ~`49 KB`):** Hiện trạng thực tế **7.97 MiB** (`3f8133c0` / `313312db`) — đặt cảnh báo theo dõi ở **8.20 MiB** (hoặc tăng quá `+35 KB`/đợt) và giữ trần cứng **10.00 MB** theo `scripts/check-lean-budgets.cjs` (`0` SDK npm nặng). Không nhúng URL dài hoặc trường thừa vào payload công khai `/api/sync-lite`.
   - **Quy chuẩn Bộ 3 Đồng Bộ D1 (`ISSUE-410` + `scripts/verify-and-apply-d1-migrations.mjs`) & `ISSUE-424`:**
     - Gốc repo **không có** `migrations/`; mọi Đợt có thay đổi schema D1 bắt buộc thực hiện đủ **Bộ 3 Đồng Bộ D1**: (1) tạo tệp `.sql` đánh số nối tiếp động tại **`functions/migrations/0093+_*.sql`** (tách riêng `CREATE INDEX` / `CREATE UNIQUE INDEX` sau `ALTER TABLE` theo `ISSUE-410`); (2) cập nhật đồng bộ **`schema/d1_prod_schema.sql`**; (3) **đăng ký tường minh cả SQL áp + bước kiểm tra hậu kiểm (post-check) vào `scripts/verify-and-apply-d1-migrations.mjs` (`L142–L2537`)** để CI và `deploy:all` áp thật lên D1 Production `47webdanganh`.
     - Trên toàn bộ route có phân quyền, luôn chạy kiểm tra Auth/RBAC (`401`/`403`) **TRƯỚC** mọi feature gate, kiểm tra binding `503` hoặc kiểm tra nghiệp vụ `409` (`ISSUE-424`).
   - **Quy chuẩn Neo Khối Định Tuyến Hậu Tách Module (`be0cda2b`):** Do `functions/_worker.ts` có thể xê dịch vài dòng khi hợp nhất nhánh Chịu tải cao, luôn neo theo **tên khối lệnh** kết hợp dòng tham chiếu: các endpoint `/api/*` mới đặt **trước khối chốt chặn catch-all `404` cho `/api*` (`Endpoint not found`, quanh `L2677–2678`)** hoặc đặt trong đúng module thuộc `functions/routes/*`; các sub-route `/api/seller/products/:id/*` đặt **trước nhánh `/api/seller/products/:id`** trong `functions/routes/seller_portal_routes.ts` (`L110–143`); các route giao thức phi-API (`/.well-known/*`, `*/llms.txt`) đặt trước `resolveEdgeGeoLanguageRedirect` và trước khối fallback `env.ASSETS.fetch(request)` (quanh `L3148–3149`).
   - **Quy chuẩn log & kiểm thử:** Giữ nguyên quy chuẩn commit `docs/*.log` UTF-8 đã qua `log-sanitizer.mjs` theo `AGENTS.md` §14.3 và `check-release-report-integrity.mjs` (`RC-4`) — **KHÔNG** đưa `docs/live_*.log` vào `.gitignore` (chỉ dọn log lịch sử cũ sang `docs/archive/`). Cấm tuyệt đối bắn load-test vào Preview/Prod D1.
   - **Bảo toàn 17 Tab Seller, 6 Ngôn ngữ & Kiểm chứng Chrome DevTools MCP:** Giữ nguyên `ALL_SELLER_TABS.length === 17` (`scripts/tests/test_seller_portal_standalone.ts`). Mọi Đợt chạm UI/locales bắt buộc khai báo đủ khóa cho cả **6 ngôn ngữ** (`vi, en, zh, th, lo, ru`), chạy xanh **`npm run check:i18n`** + **`npm run check:locale-parity`**, kiểm chứng trực quan bằng **Chrome DevTools MCP** ở cả Desktop `1366×768` & Mobile `390×844` trên `/` (VI) và `/en/` (EN) theo `GEMINI.md` Mục 1, và chạy đủ toàn bộ `83+` suite qua **`npm run test:quiet`** trước khi chốt/commit.

```mermaid
flowchart LR
    PPre["Bước 0: Chốt sạch luồng Chịu tải cao & dọn .zip tạm"] --> P0["Chặng 0: Tối ưu Harness (--quiet 83+ test, i18n ratchet, CDP font/SVG)"]
    P0 --> P05["Chặng 0.5: Hạ lỗi TS về 0 cho functions/routes & nhóm Gateway Services"]
    P05 --> P1["Chặng 1: Đóng sạch Game/Code (410), SecurityLogs UI & Khóa wcg_sk_* nhạy cảm"]
    P1 --> P2["Chặng 2: Mở cửa AI 2 chiều (/api/mcp/buyer, /api/mcp/seller, UCP, Sandbox)"]
    P2 --> P3["Chặng 3: Giao dịch tự trị P2P (X402_DIRECT Non-Custodial, WebMCP, Passkeys)"]
    P3 --> P4["Chặng 4: Đi tắt đón đầu (Per-Shop MCP, Liveness ECDSA, Auto-RFQ 50ms, Thuê giờ)"]
    P4 --> P45["Đợt 4.5: Cầu nối bảo mật Seller Remote MCP & Starter Kit v2.0.1"]
    P45 --> P5["Chặng 5: Kho tệp R2, SLA seller_disputes, Hybrid Search, Duyệt Agent & DR Backup"]
    P5 --> P6["Chặng 6 (Độc lập thứ tự): Liên kết sàn ngoài EXTERNAL_LINK & Cổng /api/out/:id"]
```

## Phần I. 5 Nguyên Tắc Kiến Trúc Bất Biến Đã Chốt

1. **Dual-Audience + Nền Chịu Tải Cao:** Kế thừa trực tiếp thành quả của luồng *Chịu tải cao* (D1 Read Replica, Single-Flight `/api/sync-lite`, giảm poller nhàn rỗi, debounce Order-Epoch); giữ giao diện mượt cho người mua thường ở mặt tiền và mở làn tốc độ cao cho AI Agent ở tầng Edge & API.
2. **Dual-Side Agentic (Buyer Agent + Seller Automation ngang hàng):** Xây song song cổng cho AI đi mua (`POST /api/mcp/buyer` dùng `wcg_ai_usr_*`) và cổng cho AI/hệ thống của Người bán tự đăng hàng, bơm kho `AUTO_VAULT`, gắn link sàn ngoài, điều chỉnh giá (`POST /api/mcp/seller` dùng `wcg_sk_*`).
3. **0% Fee & Non-Custodial (Miễn phí & Sàn không cầm tiền):** Chưa thu phí sàn; giữ `Platform Wallet OFF`, **không dùng và không để lộ tài khoản thanh toán của sàn**. Tiền đơn hàng nội sàn đi thẳng từ Người mua tới cổng nhận tiền của từng Người bán (`gateway_payee_seller_id`), còn sản phẩm `EXTERNAL_LINK` điều hướng thẳng khách sang sàn đích (Shopee, Amazon...), đi kèm **Agent Sandbox Mode** miễn phí.
4. **Cắt triệt để cổng Game & Giftcode miễn phí (`410 Gone`):** Đóng sạch UI, API công khai, payload `/api/sync*`, `dataService`, Sitemap lẫn Crawler; tuân thủ bất biến `ISSUE-424` (*Auth BEFORE Feature Gate* trên các route có phân quyền để không làm gãy probe RBAC `401/403`), dồn 100% nguồn lực cho sàn thương mại hàng số & liên kết đa sàn.
5. **Niềm tin 2 lớp & Chống spam 0-D1-Read:** Cổng `mcp_eligible` mặc định `0`, chỉ mở `mcp_eligible = 1` cho shop `status = 'ACTIVE'` đạt `reputation_score >= 85` + `>= 3` đơn thật (`PAID`/`COMPLETED`) từ `>= 3` khách độc lập; tự động **Soft-Quarantine** khi có `>= 2` báo lỗi độc lập/24h hoặc vi phạm SLA 24h. Chống spam bằng `caches.default` + `edge_rate_limit_service.ts` (`0` D1 read) + khóa API gắn tài khoản xác thực (**Google OAuth2 chỉ bật cho Khách/Seller, cấm tuyệt đối trên Admin Console**).

## Phần II. Chặng 0 & 0.5 — Tối Ưu Harness Tiết Kiệm Token & Dọn Đường TypeScript

| Hạng mục | Thực tế trong repo (đã đối chiếu vòng 2 cùng Anti) | Phương án nâng cấp chốt (100% khớp `AGENTS.md`) |
| :--- | :--- | :--- |
| **Runner 83+ bài test** | `npm test` nối tuần tự 83 lệnh, đổ toàn bộ log PASS làm tốn context token của Anti | Tạo `scripts/run-smart-tests.mjs`: `--quiet` chỉ in 1 dòng tổng khi PASS (FAIL mới in stacktrace). `--changed` chỉ dùng kiểm nhanh giữa lúc code; **trước khi commit hoặc khi chạm `functions/services/` lõi bắt buộc chạy đủ toàn bộ suite (`--all --quiet`)** |
| **Ngân sách `_worker.js`** | Thực tế đang ở **7.97 MiB**; `check-lean-budgets.cjs` cảnh báo trên 8.0 MB, FAIL trên 10.0 MB | Giữ trần cứng `10.00 MB`, đặt cảnh báo theo dõi ở `8.20 MiB` (hoặc khi 1 đợt tăng quá `+35 KB`), ưu tiên `0` SDK ngoài cho MCP / x402 / R2 / External Link |
| **Cổng `check:i18n` & CDP** | `check-hardcoded-i18n.cjs` mới quét `IN_SCOPE_UI_FILES`; `SecurityLogsModule` & nhiều trang Admin lọt tiếng Việt ở chế độ EN; lỗi `▯`/`☒` lọt lên live | Mở rộng `check-hardcoded-i18n.cjs` quét 100% `src/**/*.tsx` kèm bánh cóc `scripts/i18n-baseline.json` (giữ nguyên mảng + `module.exports` của `IN_SCOPE_UI_FILES` để 4 test cũ không gãy); thêm quét `\uFFFD`/`▯`/`☒` và 2 `<svg>` trùng nhau liền kề trong cùng nút vào `verify-visual-cdp.mjs` |
| **Bằng chứng `.log` & Load-Test** | `AGENTS.md` §14.3 và `check-release-report-integrity.mjs` (`RC-4`) bắt buộc có `docs/live_*.log` trong repo | **Giữ nguyên quy chuẩn commit `docs/*.log` đã qua `log-sanitizer.mjs`** (chỉ lưu trữ log cũ vào `docs/archive/`); cấm tuyệt đối bắn load-test vào Preview/Prod D1 (chỉ đo trên Local Wrangler) |
| **Chặng 0.5 — Hạ nợ TS lõi** | Còn 1.453 lỗi TS trên 162 tệp | Đưa lỗi TS về `0` riêng cho `functions/routes/*` và các `seller_*_service.ts` thanh toán/affiliate trước khi mở cổng MCP & x402 |

## Phần III. Chặng 1 → Chặng 6: Thiết Kế Kỹ Thuật Gold Master

### Chặng 1 — Cắt Triệt Để Game/Code (`410 Gone`), Nối Thật `SecurityLogsModule`, Khóa `wcg_sk_*` Nhạy Cảm & Vá Vận Hành

#### Đợt 1.1. Cắt triệt để mảng Game/Giftcode miễn phí (`410 Gone`) & Tắt Crawler
- **Điểm chạm đầy đủ (đã cập nhật theo cấu trúc tách module `be0cda2b`):** `functions/_worker.ts`, `functions/routes/game_icon_routes.ts` (`handleGameIconRequest` cho `/game_icons/*`), `functions/routes/customer_experience_routes.ts` (hàm `handleCommunityAndEngagementRoutes` `L61`, gọi từ `_worker.ts` quanh `L2370`: chứa `/api/games/:id/comments*` ở `L295, L304` và `/api/codes/today` ở `L336`), `functions/routes/seo_entity_resolvers.ts`, `functions/routes/sitemap_routes.ts`, các handler dưới `functions/api/games/**`, `functions/api/codes/**`, `functions/api/crawler/**`, `functions/api/sync.ts`, `functions/api/sync-lite.ts`, `public/sw.js` (`L72–L92`), `src/hooks/useAppDataBootstrap.ts`, `src/services/dataService*`, Sidebar Admin (`AdminApp`), 4 bộ test (`test_admin_and_user_api_rbac.ts`, `test_business_logic_wave3_gateways_ops.ts`, `test_catalog_epoch_sync.ts`, `test_sync_ratelimit_health.ts`) và `scripts/audit-hot-query-plans.mjs`.
- **Thiết kế chốt (Xử lý gọn cả direct handler import, `public/sw.js` & quy tắc `ISSUE-424`):**
  - Tạo helper dùng chung `isLegacyGamePortalEnabled(env)` (mặc định `false`, cho phép truyền `env.ENABLE_LEGACY_GAME_PORTAL = 'true'` trong unit test hợp đồng legacy khi cần).
  - **Cổng công khai (Public):** Chặn trả `410 Gone` ở `functions/_worker.ts` / các module `functions/routes/*` VÀ đặt guard `isLegacyGamePortalEnabled(env)` ở đầu các handler công khai (`/api/games`, `/api/codes/today` tại `customer_experience_routes.ts#L336`, `/api/code-reports`, `/api/game-icon` tại `_worker.ts#L2335`, `/game_icons/*` tại `game_icon_routes.ts`, UI `/games*`, `/free-codes*`, `/submit-code*` cùng nhánh SEO game trong `seo_entity_resolvers.ts`). **Lưu ý giới hạn phạm vi `/game_icons/`:** Trước khi trả `410` trên `/game_icons/*`, gỡ fallback `/game_icons/` riêng trên thẻ sản phẩm thương mại số (`universal-digital`) và dọn nhánh Cache-First `/game_icons/` trong `public/sw.js#L72–L92` (để `sw.js` không ném `Response.error()`), tránh sửa lan sang dữ liệu bài viết `News` hay module test legacy ngoài phạm vi.
  - **Cổng có phân quyền & Admin (`ISSUE-424` — Auth BEFORE Feature Gate):** Trên các handler có kiểm tra quyền như `functions/api/games/upload-icon.ts` (`_worker.ts#L2341`), `games/[slug]/comments/[id].ts` (`customer_experience_routes.ts#L295, L304`), `/api/admin/free-codes/*`, `/api/admin/crawler/*`, **luôn chạy bước kiểm tra Auth/RBAC (`401/403`) TRƯỚC**, chỉ khi đã xác thực hợp lệ mà `!isLegacyGamePortalEnabled(env)` mới trả `410 LEGACY_GAME_PORTAL_DISABLED`; ẩn 3 mục Game Directory, Free Codes, Crawler khỏi thanh điều hướng Admin UI.
  - Ngắt toàn bộ câu `SELECT` vào bảng `games`/`codes` trong `sync.ts`, `sync-lite.ts` và `dataService` (trả `games: []`, `codes: []`); loại sạch URL game khỏi `sitemap_routes.ts`; tắt hẳn cron Crawler; cập nhật đồng bộ 4 bộ test + `audit-hot-query-plans.mjs`; giữ bảng D1 ngủ đông và gán mặc định `game_slug = 'universal-digital'` cho sản phẩm số mới.

#### Đợt 1.2. AI Auto-Reply Guard, Google OAuth2 (Chỉ Khách/Seller) & Non-Custodial Status
- Tại `src/admin/modules/MessagesModule.tsx` (`L561–L567`): khóa `disabled={savingAiConfig || !geminiConfigured}` trên checkbox `aiCskhEnabled`.
- Khi cấu hình `GOOGLE_CLIENT_ID` + `VITE_GOOGLE_CLIENT_ID`: chỉ mở cho Khách & Seller trên `AuthModal.tsx`; bảo toàn tuyệt đối `BLOCKED_GOOGLE_ROLES` (`ADMIN`, `SUPER_ADMIN`, `OWNER_MASTER`) ở `google_auth_service.ts#L31`.
- Tại `functions/api/admin/automation/status.ts` (`L319–L330`): khi `Platform Wallet OFF` (chế độ Non-Custodial), không tính các kênh thanh toán ví sàn đang chủ động tắt vào mẫu số gây báo `'degraded'`, hiển thị rõ `DISABLED (Non-Custodial Direct Mode)`.

#### Đợt 1.3. Nối `SecurityLogsModule.tsx` vào D1 (`snake_case → camelCase`), Khóa `wcg_sk_*` Nhạy Cảm, `autoComplete` & Vá UI
- **Nối thật `SecurityLogsModule.tsx` khớp hợp đồng JSON của API:**
  - API `functions/api/admin/security-logs/index.ts` (`L38`, `L119–L130`) yêu cầu quyền `SECURITY_LOGS_FULL` và trả JSON dạng **snake_case** (`id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at`), trong khi `src/admin/modules/SecurityLogsModule.tsx` (`L58–L162`) đọc **camelCase** (`createdAt, actorName, actorEmail, targetId, ipAddress`).
  - Sửa `SecurityLogsModule.tsx` bỏ hàm đồng bộ trong RAM, gọi bất đồng bộ `GET /api/admin/security-logs` (truyền đủ `severity, search, page, limit`), **ánh xạ chuẩn `snake_case → camelCase`**, quốc tế hóa toàn bộ chuỗi tiếng Việt cứng trên **toàn tệp `SecurityLogsModule.tsx` (`L53–L170+`)** sang 6 locales, và bổ sung ghi `security_logs` ở các sự kiện đổi cổng thanh toán Seller, giao mã `AUTO_VAULT`, Soft-Quarantine.
- **Khóa bảo mật `STORE_API_KEY` (`wcg_sk_*`) tại `functions/services/store_api_service.ts#L205–218`:**
  - Chặn `wcg_sk_*` (`authType === 'STORE_API_KEY'`, kể cả khi `scope = 'FULL'`) trả `403 INTERACTIVE_SESSION_REQUIRED` khi `method !== 'GET' && method !== 'HEAD'` trên `/api/seller/(sepay|crypto|momo|alipay|webhooks|mcp-endpoint|rotate-key|api-keys)` (và chặn cả `GET` trên `api-keys|rotate-key` khớp `seller/api-keys/index.ts#L103`), đồng thời bảo toàn `GET` chỉ đọc đã che mask trên các route cấu hình cổng thanh toán để không làm gãy `test_admin_and_user_api_rbac.ts#L1618`.
- Rà soát gắn `autoComplete` cho các ô `type="password"` phụ trong `MembersModule.tsx`, `OrdersModule.tsx`, `SupplierConnectorsModule.tsx` và sửa lỗi ký tự `▯` / `☒`.

### Chặng 2 — Mở Cửa Hai Chiều Cho AI (UCP + Buyer MCP + Seller MCP + Trust Gate + Sandbox)

#### Đợt 2.1. Khám phá AI (`/.well-known/ucp`, `/llms.txt`, Markdown for Agents) & Chống Spam 0-D1-Read
- Tạo `functions/routes/agent_protocol_routes.ts` phục vụ `/.well-known/ucp`, `/llms.txt` (cùng `/stores/:slug/llms.txt` và alias mặt tiền `/gian-hang/:slug/llms.txt`) và `Accept: text/markdown` (hỗ trợ cả trên `/gian-hang/:slug` và `/:lang/gian-hang/:slug`), đăng ký trong `functions/_worker.ts` **trước** cả `resolveEdgeGeoLanguageRedirect` lẫn khối fallback tĩnh `env.ASSETS.fetch(request)` (quanh `L3148–3149`).
- Miễn trừ `/.well-known/*`, mọi đường dẫn kết thúc bằng `/llms.txt` và header `Accept: text/markdown` trong `resolveEdgeGeoLanguageRedirect` (`geo_language_service.ts`), đồng thời thêm bypass cho `/.well-known/` và `*/llms.txt` tại `public/sw.js` (`L51–L59`, cạnh `/api/`) để PWA Service Worker không bao giờ trả nhầm vỏ HTML `caches.match('/')`.
- Phục vụ qua `caches.default` gắn khóa `?epoch=${await getCatalogEpoch(env.DB)}` + ETag `304` và gắn bucket `agent_discovery` (`60 req/phút/IP`) trong `edge_rate_limit_service.ts`.

#### Đợt 2.2. Hai Endpoint Stateless MCP & Phân Tách Rạch Ròi 3 Hệ Quyền (`wcg_ai_usr_*` vs `wcg_sk_*` vs Admin)
- Tự viết bộ xử lý JSON-RPC 2.0 mỏng (`< 15 KB`, `0` thư viện ngoài, `0` lỗi TS), đăng ký tường minh `OPTIONS`/`POST` trong `functions/_worker.ts` **phía trước khối chốt chặn catch-all `404` `/api*` (`Endpoint not found`, quanh `L2677–2678`)**:
  - **`POST /api/mcp/buyer` (Khóa cá nhân `wcg_ai_usr_*` — `user_ai_api_service.ts`):**
    - Trong `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L160–L254`): bắt buộc khai báo tường minh `p.startsWith('/api/mcp/buyer')` trả `{ kind: 'SCOPED', scope: 'shopping' }` (tuyệt đối **không** để rơi xuống fallback cuối `L253` `{ kind: 'PUBLIC' }`), đồng thời thêm `/^\/api\/mcp\/seller(\/|$)/` vào danh sách **forbidden** (`{ kind: 'FORBIDDEN' }`).
    - Các tool: `search_digital_goods`, `get_product_details` (tồn kho từ `seller_codes WHERE status='IN_STOCK' AND deleted_at IS NULL`, hoặc trả rõ metadata `EXTERNAL_LINK` khi sản phẩm là liên kết sàn ngoài), `check_seller_trust`, `create_direct_order` (trỏ thẳng `gateway_payee_seller_id`, kiểm trần chi tiêu), `get_vault_item`.
  - **`POST /api/mcp/seller` (Khóa gian hàng `wcg_sk_*` — `store_api_service.ts`):**
    - Xác thực qua `store_api_service.ts`, kiểm tra đúng scope của `SellerApiKeyRecord` (`'FULL' | 'PRODUCTS' | 'CODES' | 'ORDERS' | 'READ_ONLY'`) cho từng tool và luôn ép lấy `seller_id` từ bản ghi khóa trong D1. *(Lưu ý: Không nhầm với `ALL_API_SCOPES` trong `ApiKeysModule.tsx` / `mission_service.ts` vốn dành riêng cho khóa Admin `mission_ai_api_keys`)*.
    - Các tool: `seller_upsert_product`, `seller_sync_vault_codes` (chống trùng `code_hash` + bump epoch), `seller_dynamic_pricing` (khóa chống bán lỗ), `seller_affiliate_auto_resell` (tái sử dụng nền tảng migration `0092_intershop_affiliate_direct_settlement_v1.sql` đã có sẵn).

#### Đợt 2.3. Cổng Niềm Tin Non-Custodial (`mcp_eligible`) & Agent Sandbox Mode
- Tạo shop thông thường (`seller/index.ts#L554`, `seller_lifecycle_service.ts#L381`) đã truyền sẵn `SELLER_INITIAL_REPUTATION` (`75`); bổ sung truyền tường minh `reputation_score` cho 2 chỗ khởi tạo Official Store (`d1_service.ts#L2374`, `escrow_service.ts#L84`), và thực hiện đủ **Bộ 3 Đồng Bộ D1** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) thêm cột `mcp_eligible INTEGER NOT NULL DEFAULT 0`, `mcp_quarantined_until TEXT` trên bảng `sellers`.
- Điều kiện bật `mcp_eligible = 1`: `sellers.status = 'ACTIVE' AND is_vacation = 0 AND deleted_at IS NULL AND reputation_score >= 85` VÀ `COUNT(DISTINCT buyer_member_id) >= 3` đơn `UPPER(status) IN ('PAID','COMPLETED') AND reported_at IS NULL`.
- **Soft-Quarantine:** Hạ `mcp_eligible = 0` + tạm khóa `seller_api_keys` + ghi `security_logs` khi có `>= 2` đơn bị `REPORTED` từ `>= 2` khách độc lập (`members.trust_score >= 70`) trong 24h hoặc bơm mã trùng/rỗng lặp lại.
- **Agent Sandbox (`X-Mall-Mode: sandbox`):** Dùng `mock_payment` và tiền tố cô lập `sbx_*`, không ghi vào `seller_orders`/`seller_codes`/`trust_score_logs` thật.

### Chặng 3 — Giao Dịch Tự Trị Máy-Tới-Máy (`X402_DIRECT` P2P, WebMCP & Passkeys)

#### Đợt 3.1. Thanh toán Non-Custodial `X402_DIRECT` trên `seller_crypto_service.ts`
- Mở rộng kiểu `CryptoGatewayProvider` tại `functions/services/seller_crypto_service.ts` (`L24`) thành `'NOWPAYMENTS' | 'OXAPAY' | 'BINANCE_PAY' | 'X402_DIRECT'`.
- Thực hiện đủ **Bộ 3 Đồng Bộ D1** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`): thêm cột `x402_wallet_address`, `x402_network` (`BASE_USDC | ARB_USDC | BSC_USDT`) vào `seller_crypto_config` (không bắt buộc `api_key_encrypted` / `ipn_secret_encrypted` cho `'X402_DIRECT'`, xóa sạch secret của provider cũ khi chuyển đổi theo `ISSUE-426`), và tạo unique index `(pay_currency, tx_hash) WHERE tx_hash IS NOT NULL` trên `seller_crypto_transactions` (tách riêng sau `ALTER TABLE` theo `ISSUE-410`).
- Khai báo danh sách allowlist RPC HTTPS chính thức riêng `ALLOWED_X402_RPC_HOSTS` (tách biệt với `ALLOWED_CRYPTO_HOSTS` ở `L26–L31`), kiểm qua `ssrf_service.ts` + `redirect: 'manual'` + timeout `4–6s`.
- Khi giao dịch finality và khớp `to_address == seller_wallet` + `amount >= expected_usd_cents` (theo trần FX Spread `ISSUE-426`), khóa unique `tx_hash` trong `db.batch()` có rào `json('{"bad_invariant')` + bắt `|malformed JSON` và gọi `settleDirectGatewayOrders` nhả mã nguyên tử; nếu chưa đủ confirm thì trả `202 CONFIRMING_ONCHAIN` kèm `Retry-After: 3`.

#### Đợt 3.2. Tối ưu Browser Agent (WebMCP), Passkeys & Ngành hàng `agent_consumables`
- Khai báo công cụ WebMCP trên Storefront, tự tắt popup chào mừng cho tác nhân tự động, bổ sung Passkeys (WebAuthn), thêm `min_seller_trust_score` vào *Personal Account API* (thực hiện đủ Bộ 3 Đồng Bộ D1 nếu mở cột mới), mở ngành hàng `industry_id = 'agent_consumables'`, và kiểm chứng trực quan toàn diện qua **Chrome DevTools MCP**.

### Chặng 4 — Tầm Nhìn Đi Tắt Đón Đầu (4 Mũi Nâng Cấp & Seller Remote MCP v2.0.1 Gold Master)

#### Đợt 4.1. Biến Mỗi Shop Thành 1 MCP Server Riêng (`POST /api/mcp/stores/:slug`, `/stores/:slug/llms.txt` & `/gian-hang/:slug/llms.txt`)
- **Điểm chạm thực tế:** `functions/api/stores/[slug]/index.ts` (`L49–L70`), `functions/routes/mcp_buyer_routes.ts` (đăng ký `POST /api/mcp/stores/:slug` trước khối catch-all `/api*` `404` quanh `_worker.ts#L2677–2678`), `functions/routes/agent_protocol_routes.ts` (hỗ trợ song song cả `/stores/:slug/llms.txt` và alias mặt tiền `/gian-hang/:slug/llms.txt` trước `env.ASSETS.fetch` quanh `_worker.ts#L3148–3149`, khớp cấu trúc SEO `/gian-hang/` ở `seo_entity_resolvers.ts`), `public/sw.js` (`L51–L59`), `functions/services/user_ai_api_service.ts` (`resolveUserAiEndpointPolicy` `L160–L254`), `functions/services/cache_service.ts`.
- **Phản biện 3 vòng & Giải pháp thông suốt:**
  1. *Vòng 1 — Lách cổng tín nhiệm sàn:* Khóa cứng chỉ mở endpoint khi `mcp_eligible = 1 AND status = 'ACTIVE' AND COALESCE(fraud_banned,0) = 0 AND is_vacation = 0` (khớp `stores/[slug]/index.ts#L82`, loại cả `TRIAL`/`DORMANT`/`EXPIRED`; ngược lại trả `403 SHOP_MCP_NOT_ELIGIBLE`).
  2. *Vòng 2 — Indirect Prompt Injection & Tráo `product_id` chéo shop:* Mọi tool trong `/api/mcp/stores/:slug` ép cứng `WHERE seller_id = scopedSeller.id` ở tầng SQL (bỏ qua mọi `seller_id` từ client) và lọc ký tự điều khiển/injection qua `cleanText` có giới hạn độ dài + bọc khung dữ liệu bất khả thực thi.
  3. *Vòng 3 — Quét D1 bằng `slug` rác & Rơi xuống `PUBLIC` `L253`:* Cache hồ sơ shop theo `(slug, catalogEpoch)` trên `caches.default` (kèm negative-cache `404` trong 60s cho slug không tồn tại = `0` đọc D1 khi bị quét) và gán tường minh `/api/mcp/stores/*` → `{ kind: 'SCOPED', scope: 'shopping' }` trong `resolveUserAiEndpointPolicy`.

#### Đợt 4.2. Kiểm Tra Mã Sống Trước Khi Giao & Biên Lai Ký Số (Zero-Dead-Code + Signed Receipt ECDSA P-256)
- **Điểm chạm thực tế:** `functions/services/seller_gateway_shared.ts` (`settleDirectGatewayOrders` `L481–L664`, đặc biệt nhánh affiliate `L508`), `functions/services/supplier_connector_service.ts` (HMAC + `ssrf_service.ts`), `schema/d1_prod_schema.sql`.
- **Phản biện 3 vòng & Giải pháp thông suốt:**
  1. *Vòng 1 — Tranh chấp mã song song khi gọi Hook & Báo `dead` giả:* Chốt trạng thái thu tiền trước và **khóa tạm mã bằng CAS nguyên tử (`status = 'RESERVED'` gắn `order_id`) TRƯỚC khi gọi Liveness Hook** (`MAX_LIVENESS_PROBES = 3`, timeout `1.500ms`/lượt). Chỉ khi Hook trả `{"alive": false}` có HMAC hợp lệ mới cập nhật `status = 'RECALLED', recalled_at = nowIso` và khóa CAS mã `'IN_STOCK'` kế tiếp; nếu timeout/lỗi `5xx` vẫn giao mã hiện tại kèm `UNVERIFIED_TIMEOUT`; nếu 3 mã liên tiếp hỏng làm rỗng kho sau thu tiền → bật Soft-Quarantine shop ngay.
  2. *Vòng 2 — Lộ mã thô qua mạng:* Chỉ gửi `{ product_id, code_id, code_hash, timestamp }` ký HMAC-SHA256 qua HTTPS (`ssrf_service.ts`, `redirect: 'manual'`), tuyệt đối không gửi mã giải mã thô.
  3. *Vòng 3 — Ổn định Web Crypto & Độc lập khóa ký:* Chốt duy nhất chuẩn **ECDSA P-256 (SHA-256)** bằng Web Crypto API, dùng khóa riêng `RECEIPT_SIGNING_PRIVATE_KEY` (kèm `kid`, tách biệt khỏi `JWT_SECRET`/`MARKETPLACE_CODE_KEY`) và mở public key tại `GET /.well-known/mall-receipt-pubkey.json` (đặt trước `env.ASSETS.fetch` và miễn trừ tại `public/sw.js#L51–L59`).

#### Đợt 4.3. Đấu Thầu Ngược Tức Thì Dưới 50ms Không Cần Polling ("Standing Sealed-Floor Auto-RFQ")
- **Điểm chạm thực tế:** `functions/services/digital_offer_service.ts` (`digital_catalog_items`, `digital_offer_links`, khử trùng `source_inventory_key` / `is_reseller_mirror`), `functions/api/realtime-events.ts`, `seller_products` (thực hiện đủ **Bộ 3 Đồng Bộ D1** thêm `rfq_floor_price_core`, `rfq_min_qty`, `rfq_enabled`).
- **Phản biện 3 vòng & Giải pháp thông suốt:**
  1. *Vòng 1 — Bão D1 & Phí Durable Objects (Rule 15):* Không mở phòng chờ 15s → dùng **Khung Giá Đấu Thầu Ngầm (`rfq_floor_price_core`, `rfq_min_qty`, `rfq_enabled`)** trên `seller_products`, khớp tức thì dưới `50ms` trong 1 HTTP request.
  2. *Vòng 2 — Dò đáy giá đối thủ & Spam khóa kho:* Khớp giá **Vickrey** không tiết lộ `rfq_floor_price_core` của các shop, trả `quote_token` ký HMAC sống 120s, chỉ khóa tồn kho khi Buyer AI tạo đơn thật cho **1 shop thắng thầu duy nhất**.
  3. *Vòng 3 — Đấu giá ảo Affiliate cùng nguồn kho:* Tái sử dụng `digital_catalog_items` + khử trùng `source_inventory_key` của `digital_offer_service.ts` (mỗi nguồn kho vật lý chỉ lấy 1 đại diện hợp lệ tốt nhất có `mcp_eligible = 1` và `IN_STOCK >= qty`).

#### Đợt 4.4. Cho AI Thuê Tài Nguyên Theo Giờ (`PREPAID_HOURLY_AGENT` Trên `billing_service.ts`)
- **Điểm chạm thực tế:** `functions/services/billing_service.ts` (`L703`, `L785`, `L1325`, `L1346`, `L2123`, `L2126`, `L2184`), `functions/api/seller/products/index.ts` (`L238`) & `[id].ts` (`L478`), `supplier_connector_service.ts`, `.github/workflows/billing-sweep-cron.yml` & `functions/api/cron/billing-sweep.ts` (`L42–L66`).
- **Phản biện 3 vòng & Giải pháp thông suốt:**
  1. *Vòng 1 — Bẫy `0 || 60` biến 0 phút thành 60 phút & Chặn shop `X402_DIRECT`:* Sửa đủ **4 vị trí kẹp `grace_minutes` (`L703, L1346, L2123, L2184`)** trong `billing_service.ts` sang toán tử `?? 60` và cho phép `graceMinutes = 0` khi `mode === 'PREPAID_CYCLE' && intervalHours < 24` (cấm tuyệt đối `POSTPAID_DAILY` cho gói dưới 24h); đồng thời nới cả **`L2126`** lẫn **`L1325` (`runBillingSweep`)** chấp nhận shop có **Direct SePay HOẶC `X402_DIRECT` đang hoạt động**, và nối cầu gia hạn kỳ `#2+` cho `X402_DIRECT` tại **`L785`**. *(Lưu ý vận hành: Đảm bảo biến `CRON_SECRET` dài tối thiểu 16 ký tự đã được khai báo khớp giữa Cloudflare Pages env và GitHub Actions Secrets để `billing-sweep-cron.yml` chạy xanh mỗi ngày)*.
  2. *Vòng 2 — Khớp enum `delivery_mode` & Tự cắt đúng giây:* Khi `billing_interval_hours < 24`, bắt buộc `delivery_mode` là `'WEBHOOK'` hoặc `'REMOTE_MCP'` (cấm kho mã tĩnh `'INVENTORY'`), định nghĩa 2 sự kiện HMAC chuẩn **`agent.provision`** (truyền cứng mốc Unix `expires_at` để server Seller tự thu hồi đúng giây thứ 0) và **`agent.revoke`** trên `supplier_connector_service.ts`.
  3. *Vòng 3 — Chống nghẽn giao dịch ngân hàng nhỏ lẻ:* Gia hạn lẻ từng giờ ưu tiên qua `X402_DIRECT`; nếu thanh toán qua SePay/MoMo/Alipay thì tự gộp số giờ tối thiểu để tổng đơn `>= 10.000 VND` (hoặc `min_order_usd`).

#### Đợt 4.5. Cầu Nối Bảo Mật Seller Remote MCP & Bộ Kit Mẫu Cho Chủ Shop Tự Host (v2.0.1 Gold Master)
- **Điểm chạm thực tế:** `functions/services/supplier_connector_service.ts` (`L120–L157` `encryptSupplierSecret`/`decryptSupplierSecret`, `L283` `validateOutboundHttpsUrlWithDns`, `L342` `signHmacPayload`), `functions/services/seller_gateway_shared.ts` (`settleDirectGatewayOrders`), `functions/services/billing_service.ts`, `functions/routes/seller_portal_routes.ts`, `functions/api/seller/products/index.ts` (`L238`) & `[id].ts` (`L478`), `public/_routes.json`, `public/_headers`, `scripts/verify-and-apply-d1-migrations.mjs`, `scripts/tests/test_seller_portal_standalone.ts` (`L156, L189`).
- **5 Chốt Kỹ Thuật v2.0.1 (`0` thư viện ngoài, giữ `dist/_worker.js` dưới `8.20 MiB`):**
  1. **Tái sử dụng lõi mật mã & chống SSRF sẵn có:** Dùng `encryptSupplierSecret` / `decryptSupplierSecret` (`env.MCP_CREDENTIAL_MASTER_KEY || env.MARKETPLACE_CODE_KEY`, 1 cột `secret_encrypted TEXT NOT NULL`, Fail-Closed khi khóa dưới 16 ký tự) và `validateOutboundHttpsUrlWithDns`; siết riêng cho Remote MCP khóa cứng duy nhất cổng **443** (chặn cả `8443`), chặn toàn bộ tên miền thuộc sàn (`*.pages.dev`, `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, `codegame.shop`) kèm `redirect: "manual"` từ chối mọi mã `3xx`.
  2. **Tách `delivery_mode = 'REMOTE_MCP'` & ràng buộc `sku` theo Shop:** Mở rộng `delivery_mode` trên `seller_product_digital_configs` thêm `'REMOTE_MCP'`. Khi chọn `'REMOTE_MCP'`, bắt buộc `seller_products.sku` không rỗng (`^[A-Za-z0-9._-]{1,64}$`) và duy nhất trong phạm vi cùng `seller_id` (`WHERE seller_id = ? AND sku = ? AND deleted_at IS NULL`).
  3. **Giao dịch 2 pha (CAS D1 trước, gọi mạng sau) trong `settleDirectGatewayOrders`:** Không đặt `fetch()` (`4.500ms`) trong `db.batch()`. Pha 1 khóa CAS đơn từ `'PENDING_PAYMENT'` sang `'PAID'` kèm `pending_manual_code = 1` trong D1 trước; Pha 2 mới gọi `mall_provision_item` với `X-Mall-Idempotency-Key = "${orderId}:${itemId}:provision"`. Nếu thành công thì mã hóa lưu mã/token giao hàng và hạ `pending_manual_code = 0`; nếu timeout/lỗi `5xx`/`CIRCUIT_OPEN` thì giữ nguyên đơn `PAID` (`pending_manual_code = 1`) để retry/giao bù an toàn.
  4. **Bảo toàn 17 tab Seller Portal & phục vụ tĩnh CDN `0` Worker invocation:** Nhúng khung cấu hình Remote MCP vào bên trong tab Tích hợp / Webhooks / API hiện có của Seller Portal (giữ nguyên `ALL_SELLER_TABS.length === 17`), thêm `"/templates/*"` vào `exclude` của `public/_routes.json` VÀ khai báo `Content-Disposition: attachment` cho `/templates/*` trong `public/_headers` để tệp `public/templates/seller-mcp-starter.mjs` tải thẳng từ Cloudflare CDN.
  5. **Chuỗi ký HMAC 4 thành phần & chống MCP Tool Poisoning:** Ký `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}` gửi qua `X-Mall-Signature: sha256=<hex>` (±300 giây). Chỉ gọi 5 tool định danh cố định, trần đọc stream phản hồi `64 KB`, kiểm tra schema số nguyên/chuỗi cứng (`stock` `0..100000`, ép `WHERE seller_id = currentSellerId`), không đưa dữ liệu thô từ shop vào prompt của LLM; tự mở `CIRCUIT_OPEN` 5 phút sau 5 lỗi liên tiếp và tự dọn `seller_mcp_call_logs` quá 30 ngày.

- **Hợp đồng 5 Tool Chuẩn JSON-RPC 2.0 (`POST /mcp`):**

| Tên Tool (`params.name`) | Thời điểm gọi | Tham số đầu vào (`params.arguments`) | Kết quả chuẩn (`result.structuredContent`) |
| :--- | :--- | :--- | :--- |
| `mall_verify_endpoint` | Chủ shop bấm *Xác minh & Kích hoạt* | `{ "challenge": "chuỗi_ngẫu_nhiên_16_đến_256_ký_tự" }` | `{ "ok": true, "challenge_echo": "<HMAC của sellerId.challenge>", "storage_mode": "D1" }` |
| `mall_pull_inventory` | Chu kỳ đồng bộ hoặc bấm *Đồng bộ kho ngay* | `{ "skus": ["sf4_vip", "ai_tool_1h"] }` | `{ "items": [{ "sku": "sf4_vip", "stock": 25, "updated_at": "..." }] }` |
| `mall_check_liveness` | Kiểm tra mã sống trước giao (Đợt 4.2, không gửi mã thô) | `{ "sku": "sf4_vip", "code_id": "c_12", "code_sha256": "..." }` | `{ "alive": true, "checked_at": "..." }` |
| `mall_provision_item` | Pha 2 sau khi đơn đã chốt `PAID` (`pending_manual_code = 1`) | `{ "order_id": "ORD-8892", "sku": "ai_tool_1h", "quantity": 2, "expires_at": 1797167400 }` | `{ "status": "PROVISIONED", "deliverables": [{ "unit_index": 0, "code_or_token": "...", "instructions": "...", "expires_at": 1797167400 }] }` |
| `mall_revoke_item` | Hết hạn thuê giờ (Đợt 4.4) hoặc hoàn tiền đơn thuê | `{ "order_id": "ORD-8892", "sku": "ai_tool_1h", "reason": "LEASE_EXPIRED" }` | `{ "status": "REVOKED", "revoked_count": 2, "revoked_at": "..." }` *(hoặc `"NOT_APPLICABLE"` cho mã tĩnh)* |

- **Thiết kế Migration D1 cho Đợt 4.5 (Thực hiện đủ Bộ 3 Đồng Bộ D1: `functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`, tách riêng `CREATE UNIQUE INDEX` theo `ISSUE-410`, không đặt `UNIQUE` trên `idempotency_key` của bảng log):**

```sql
CREATE TABLE IF NOT EXISTS seller_mcp_endpoints (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  secret_encrypted TEXT NOT NULL,
  enabled_capabilities TEXT NOT NULL DEFAULT '["INVENTORY","LIVENESS","PROVISION","REVOKE"]',
  status TEXT NOT NULL DEFAULT 'PENDING',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TEXT,
  last_verified_at TEXT,
  last_sync_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_mcp_endpoints_seller_unique
  ON seller_mcp_endpoints(seller_id);

CREATE TABLE IF NOT EXISTS seller_mcp_call_logs (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  order_id TEXT,
  http_status INTEGER,
  duration_ms INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  error_summary TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_created
  ON seller_mcp_call_logs(seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_idem
  ON seller_mcp_call_logs(seller_id, idempotency_key);
```

- **Mã nguồn chuẩn hoàn chỉnh `public/templates/seller-mcp-starter.mjs` (`v2.0.1` — Khóa Fail-Closed `SHOP_D1`, đồng nhất cột `mode` trên `shop_products` + lưu bền `shop_leases`, rollback nguyên tử khi `quantity >= 2`, và dùng `import("node:" + name)` tương thích sạch Workers & Node.js 18+/v24):**

```javascript
/**
 * PINE UNIVERSAL MALL — FILE MẪU REMOTE MCP SERVER CHO CHỦ SHOP (v2.0.1)
 * 0 thư viện ngoài — Chạy trên Cloudflare Workers (kèm D1 chống bán trùng) hoặc Node.js 18+/24+ (VPS).
 *
 * CÁCH A — DEPLOY LÊN CLOUDFLARE WORKERS (BỀN VỮNG VỚI D1 SQLITE MIỄN PHÍ):
 *   1. Tạo D1 database: `npx wrangler d1 create my-shop-mcp-db` và chạy SQL tạo 4 bảng:
 *      CREATE TABLE IF NOT EXISTS shop_products (sku TEXT PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'STATIC_CODES', max_concurrent_leases INTEGER NOT NULL DEFAULT 50, instructions TEXT);
 *      CREATE TABLE IF NOT EXISTS shop_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL, code TEXT NOT NULL, instructions TEXT, status TEXT NOT NULL DEFAULT 'IN_STOCK', order_id TEXT);
 *      CREATE TABLE IF NOT EXISTS shop_leases (lease_key TEXT PRIMARY KEY, order_id TEXT NOT NULL, sku TEXT NOT NULL, token TEXT NOT NULL, instructions TEXT, expires_at INTEGER);
 *      CREATE TABLE IF NOT EXISTS shop_idempotency (idem_key TEXT PRIMARY KEY, response_json TEXT NOT NULL, created_at INTEGER NOT NULL);
 *   2. Khai báo binding `SHOP_D1` trong `wrangler.toml`, đặt `MALL_SIGNING_SECRET` và `MALL_SELLER_ID`.
 *   3. Deploy: `npx wrangler deploy seller-mcp-starter.mjs`
 *
 * CÁCH B — CHẠY TRÊN VPS NODE.JS 18+/24+ (1 TIẾN TRÌNH, TỰ LƯU FILE TRẠNG THÁI RA ĐĨA):
 *   `MALL_SIGNING_SECRET="khoa_tu_kenh_nguoi_ban" MALL_SELLER_ID="seller_xxx" node seller-mcp-starter.mjs`
 */

const DEMO_INVENTORY = {
  sf4_vip: {
    type: "STATIC_CODES",
    instructions: "Nhập mã tại mục Sự Kiện -> Đổi Giftcode.",
    codes: ["SF4-VIP-2026-AAAA", "SF4-VIP-2026-BBBB", "SF4-VIP-2026-CCCC"],
  },
  ai_tool_1h: {
    type: "DYNAMIC_LEASE",
    maxConcurrentLeases: 50,
    activeLeases: new Map(),
    instructions: "Gắn token vào Header Authorization: Bearer <token> khi gọi API.",
  },
};

const DEMO_IDEMPOTENCY = new Map();
const MAX_CLOCK_SKEW_SECONDS = 300;
const textEncoder = new TextEncoder();

const MCP_TOOLS = [
  {
    name: "mall_verify_endpoint",
    description: "Xác minh chủ quyền kết nối Remote MCP giữa sàn và máy chủ của chủ shop.",
    inputSchema: {
      type: "object",
      properties: { challenge: { type: "string", minLength: 16, maxLength: 256 } },
      required: ["challenge"],
    },
  },
  {
    name: "mall_pull_inventory",
    description: "Đồng bộ số lượng tồn kho thực tế theo danh sách mã SKU của shop.",
    inputSchema: {
      type: "object",
      properties: { skus: { type: "array", items: { type: "string" } } },
    },
  },
  {
    name: "mall_check_liveness",
    description: "Kiểm tra mã hàng số còn hiệu lực trước khi giao mà không truyền mã thô qua mạng.",
    inputSchema: {
      type: "object",
      properties: {
        sku: { type: "string" },
        code_id: { type: "string" },
        code_sha256: { type: "string" },
      },
      required: ["sku", "code_sha256"],
    },
  },
  {
    name: "mall_provision_item",
    description: "Xuất mã hàng hoặc khởi tạo token thuê theo giờ ngay sau khi đơn đã thanh toán.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        sku: { type: "string" },
        quantity: { type: "integer", minimum: 1, maximum: 100 },
        expires_at: { type: "integer" },
      },
      required: ["order_id", "sku", "quantity"],
    },
  },
  {
    name: "mall_revoke_item",
    description: "Thu hồi quyền truy cập/token khi hết thời hạn thuê hoặc đơn hàng bị hoàn trả.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        sku: { type: "string" },
        reason: { type: "string" },
      },
      required: ["order_id", "sku"],
    },
  },
];

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(message));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualString(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isRunningOnNode() {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

function purgeExpiredDemoLeases(entry) {
  if (!entry || entry.type !== "DYNAMIC_LEASE") return;
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [k, lease] of entry.activeLeases.entries()) {
    if (lease.expires_at && lease.expires_at <= nowSec) entry.activeLeases.delete(k);
  }
}

function getDemoStockCount(entry) {
  if (!entry) return 0;
  if (entry.type === "STATIC_CODES") return entry.codes.length;
  if (entry.type === "DYNAMIC_LEASE") {
    purgeExpiredDemoLeases(entry);
    return Math.max(0, entry.maxConcurrentLeases - entry.activeLeases.size);
  }
  return 0;
}

function jsonRpcSuccess(id, payloadObj) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payloadObj) }],
        structuredContent: payloadObj,
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

function jsonRpcError(id, code, message, httpStatus = 400) {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }),
    { status: httpStatus, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

async function handleMcpRequest(request, env = {}, persistNodeState = null) {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json({
      ok: true,
      service: "pine-mall-seller-mcp",
      version: "2.0.1",
      storage: env.SHOP_D1 ? "D1" : isRunningOnNode() ? "NODE_FILE" : "IN_MEMORY_DEMO",
    });
  }
  if (request.method !== "POST") {
    return jsonRpcError(null, -32600, "Chỉ chấp nhận phương thức POST cho giao thức MCP.", 405);
  }

  const signingSecret = env.MALL_SIGNING_SECRET || "";
  if (!signingSecret || signingSecret.length < 16) {
    return jsonRpcError(null, -32000, "Chưa cấu hình MALL_SIGNING_SECRET (>= 16 ký tự).", 500);
  }

  const rawBody = await request.text();
  const timestampHeader = request.headers.get("X-Mall-Timestamp") || "";
  const sellerIdHeader = request.headers.get("X-Mall-Seller-Id") || "";
  const idempotencyKey = request.headers.get("X-Mall-Idempotency-Key") || "";
  const signatureHeader = request.headers.get("X-Mall-Signature") || "";

  if (!sellerIdHeader || !idempotencyKey) {
    return jsonRpcError(null, -32001, "Thiếu X-Mall-Seller-Id hoặc X-Mall-Idempotency-Key.", 401);
  }
  if (env.MALL_SELLER_ID && sellerIdHeader !== env.MALL_SELLER_ID) {
    return jsonRpcError(null, -32001, "X-Mall-Seller-Id không khớp cấu hình máy chủ shop.", 401);
  }

  const reqTimestamp = Number(timestampHeader);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(reqTimestamp) || Math.abs(nowSeconds - reqTimestamp) > MAX_CLOCK_SKEW_SECONDS) {
    return jsonRpcError(null, -32001, "X-Mall-Timestamp bị thiếu hoặc lệch quá ±300 giây.", 401);
  }

  const canonicalPayload = `${timestampHeader}.${sellerIdHeader}.${idempotencyKey}.${rawBody}`;
  const expectedSig = "sha256=" + (await hmacSha256Hex(signingSecret, canonicalPayload));
  if (!timingSafeEqualString(signatureHeader, expectedSig)) {
    return jsonRpcError(null, -32002, "Chữ ký X-Mall-Signature không hợp lệ.", 401);
  }

  if (env.SHOP_D1) {
    const existing = await env.SHOP_D1.prepare(
      "SELECT response_json FROM shop_idempotency WHERE idem_key = ? LIMIT 1"
    ).bind(idempotencyKey).first();
    if (existing?.response_json) {
      return new Response(existing.response_json, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "X-Idempotent-Replay": "true" },
      });
    }
  } else if (DEMO_IDEMPOTENCY.has(idempotencyKey)) {
    return new Response(DEMO_IDEMPOTENCY.get(idempotencyKey), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "X-Idempotent-Replay": "true" },
    });
  }

  let rpc;
  try {
    rpc = JSON.parse(rawBody);
  } catch {
    return jsonRpcError(null, -32700, "Body không phải JSON hợp lệ.", 400);
  }

  const { id, method, params } = rpc || {};

  if (method === "initialize") {
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "pine-mall-seller-mcp-starter", version: "2.0.1" },
      },
    });
  }
  if (method === "tools/list") {
    return Response.json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }
  if (method !== "tools/call") {
    return jsonRpcError(id, -32601, `Không hỗ trợ method: ${method}`, 404);
  }

  const toolName = params?.name;
  const args = params?.arguments || {};
  const hasPersistentStore = Boolean(env.SHOP_D1) || isRunningOnNode();
  const allowEphemeralDemo = String(env.ALLOW_IN_MEMORY_DEMO || "").toLowerCase() === "true";
  let responsePayload;

  if (toolName === "mall_verify_endpoint") {
    const challenge = typeof args.challenge === "string" ? args.challenge : "";
    if (challenge.length < 16 || challenge.length > 256) {
      return jsonRpcError(id, -32602, "Tham số challenge phải dài từ 16 đến 256 ký tự.", 400);
    }
    const challengeEcho = await hmacSha256Hex(signingSecret, `${sellerIdHeader}.${challenge}`);
    responsePayload = {
      ok: true,
      challenge_echo: challengeEcho,
      server_version: "2.0.1",
      storage_mode: env.SHOP_D1 ? "D1" : isRunningOnNode() ? "NODE_FILE" : "IN_MEMORY_DEMO",
    };
  } else if (toolName === "mall_pull_inventory") {
    const nowIso = new Date().toISOString();
    if (env.SHOP_D1) {
      const filterSet = Array.isArray(args.skus) && args.skus.length > 0 ? new Set(args.skus.map(String)) : null;
      const stockMap = new Map();
      const staticRows = await env.SHOP_D1.prepare(
        "SELECT sku, COUNT(*) AS stock FROM shop_codes WHERE status = 'IN_STOCK' GROUP BY sku"
      ).all();
      for (const r of staticRows.results || []) {
        stockMap.set(String(r.sku), Number(r.stock || 0));
      }
      try {
        await env.SHOP_D1.prepare(
          "DELETE FROM shop_leases WHERE expires_at IS NOT NULL AND expires_at <= ?"
        ).bind(nowSeconds).run();
        const prodRows = await env.SHOP_D1.prepare(
          "SELECT sku, mode, max_concurrent_leases FROM shop_products"
        ).all();
        for (const p of prodRows.results || []) {
          const pSku = String(p.sku);
          if (String(p.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
            const activeRow = await env.SHOP_D1.prepare(
              "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ?"
            ).bind(pSku).first();
            const maxCap = Math.max(0, Number(p.max_concurrent_leases ?? 50));
            stockMap.set(pSku, Math.max(0, maxCap - Number(activeRow?.cnt || 0)));
          } else if (!stockMap.has(pSku)) {
            stockMap.set(pSku, 0);
          }
        }
      } catch {}
      const items = Array.from(stockMap.entries())
        .filter(([sku]) => !filterSet || filterSet.has(sku))
        .map(([sku, stock]) => ({ sku, stock, updated_at: nowIso }));
      responsePayload = { items };
    } else {
      const filterSkus = Array.isArray(args.skus) && args.skus.length > 0 ? args.skus : Object.keys(DEMO_INVENTORY);
      const items = filterSkus
        .filter((sku) => Object.prototype.hasOwnProperty.call(DEMO_INVENTORY, sku))
        .map((sku) => ({ sku, stock: getDemoStockCount(DEMO_INVENTORY[sku]), updated_at: nowIso }));
      responsePayload = { items };
    }
  } else if (toolName === "mall_check_liveness") {
    const sku = String(args.sku || "");
    const targetHash = String(args.code_sha256 || "").toLowerCase();
    let alive = false;
    if (env.SHOP_D1) {
      const candidates = await env.SHOP_D1.prepare(
        "SELECT code FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK'"
      ).bind(sku).all();
      for (const row of candidates.results || []) {
        if ((await sha256Hex(String(row.code))) === targetHash) {
          alive = true;
          break;
        }
      }
      if (!alive) {
        try {
          const prod = await env.SHOP_D1.prepare(
            "SELECT mode, max_concurrent_leases FROM shop_products WHERE sku = ? LIMIT 1"
          ).bind(sku).first();
          if (String(prod?.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
            const activeRow = await env.SHOP_D1.prepare(
              "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ? AND (expires_at IS NULL OR expires_at > ?)"
            ).bind(sku, nowSeconds).first();
            alive = Number(activeRow?.cnt || 0) < Number(prod?.max_concurrent_leases ?? 50);
          }
        } catch {}
      }
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (entry?.type === "STATIC_CODES") {
        for (const plainCode of entry.codes) {
          if ((await sha256Hex(plainCode)) === targetHash) {
            alive = true;
            break;
          }
        }
      } else if (entry?.type === "DYNAMIC_LEASE") {
        alive = getDemoStockCount(entry) > 0;
      }
    }
    responsePayload = { alive, checked_at: new Date().toISOString() };
  } else if (toolName === "mall_provision_item") {
    if (!hasPersistentStore && !allowEphemeralDemo) {
      return jsonRpcError(
        id,
        -32010,
        "PERSISTENT_STORAGE_REQUIRED: Trên Cloudflare Workers bắt buộc gắn binding SHOP_D1 để chống bán trùng mã giữa các isolate (hoặc đặt ALLOW_IN_MEMORY_DEMO=true nếu chỉ test sandbox).",
        503
      );
    }
    const orderId = String(args.order_id || "");
    const sku = String(args.sku || "");
    const quantity = Math.max(1, Math.min(100, Math.floor(Number(args.quantity || 1))));
    const expiresAt = args.expires_at ? Number(args.expires_at) : null;

    if (env.SHOP_D1) {
      let prodMeta = null;
      try {
        prodMeta = await env.SHOP_D1.prepare(
          "SELECT mode, max_concurrent_leases, instructions FROM shop_products WHERE sku = ? LIMIT 1"
        ).bind(sku).first();
      } catch {}

      if (String(prodMeta?.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
        await env.SHOP_D1.prepare(
          "DELETE FROM shop_leases WHERE sku = ? AND expires_at IS NOT NULL AND expires_at <= ?"
        ).bind(sku, nowSeconds).run();
        const activeRow = await env.SHOP_D1.prepare(
          "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ?"
        ).bind(sku).first();
        const maxCap = Math.max(0, Number(prodMeta?.max_concurrent_leases ?? 50));
        const available = Math.max(0, maxCap - Number(activeRow?.cnt || 0));
        if (available < quantity) {
          return jsonRpcError(id, -32005, `SKU ${sku} không đủ hạn mức thuê đồng thời trên SHOP_D1.`, 409);
        }
        const deliverables = [];
        const leaseInstructions = String(prodMeta?.instructions || "");
        for (let i = 0; i < quantity; i++) {
          const randomBytes = crypto.getRandomValues(new Uint8Array(18));
          const leaseToken = "lease_" + Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
          const leaseKey = `${orderId}:${i}`;
          await env.SHOP_D1.prepare(
            "INSERT OR REPLACE INTO shop_leases (lease_key, order_id, sku, token, instructions, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
          ).bind(leaseKey, orderId, sku, leaseToken, leaseInstructions, expiresAt).run();
          deliverables.push({
            unit_index: i,
            code_or_token: leaseToken,
            instructions: leaseInstructions,
            expires_at: expiresAt,
          });
        }
        responsePayload = {
          status: "PROVISIONED",
          order_id: orderId,
          sku,
          deliverables,
          remaining_stock: Math.max(0, available - quantity),
        };
      } else {
        const deliverables = [];
        const claimedIds = [];
        for (let i = 0; i < quantity; i++) {
          const claimed = await env.SHOP_D1.prepare(
            "UPDATE shop_codes SET status = 'SOLD', order_id = ? WHERE id = (SELECT id FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK' ORDER BY id ASC LIMIT 1) RETURNING id, code, instructions"
          ).bind(orderId, sku).first();
          if (!claimed) {
            // Rollback nguyên tử toàn bộ các mã đã bốc dở khi quantity >= 2 mà kho hụt giữa chừng
            if (claimedIds.length > 0) {
              const placeholders = claimedIds.map(() => "?").join(",");
              await env.SHOP_D1.prepare(
                `UPDATE shop_codes SET status = 'IN_STOCK', order_id = NULL WHERE id IN (${placeholders}) AND order_id = ?`
              ).bind(...claimedIds, orderId).run();
            }
            return jsonRpcError(id, -32005, `SKU ${sku} không đủ tồn kho trên SHOP_D1.`, 409);
          }
          claimedIds.push(claimed.id);
          deliverables.push({
            unit_index: i,
            code_or_token: String(claimed.code),
            instructions: String(claimed.instructions || prodMeta?.instructions || ""),
            expires_at: expiresAt,
          });
        }
        const leftRow = await env.SHOP_D1.prepare(
          "SELECT COUNT(*) AS stock FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK'"
        ).bind(sku).first();
        responsePayload = {
          status: "PROVISIONED",
          order_id: orderId,
          sku,
          deliverables,
          remaining_stock: Number(leftRow?.stock || 0),
        };
      }
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (!entry) return jsonRpcError(id, -32004, `Không tìm thấy SKU: ${sku}`, 404);
      if (getDemoStockCount(entry) < quantity) {
        return jsonRpcError(id, -32005, `SKU ${sku} không đủ tồn kho (cần ${quantity}).`, 409);
      }
      const deliverables = [];
      if (entry.type === "STATIC_CODES") {
        for (let i = 0; i < quantity; i++) {
          const code = entry.codes.shift();
          deliverables.push({ unit_index: i, code_or_token: code, instructions: entry.instructions });
        }
      } else if (entry.type === "DYNAMIC_LEASE") {
        for (let i = 0; i < quantity; i++) {
          const randomBytes = crypto.getRandomValues(new Uint8Array(18));
          const leaseToken = "lease_" + Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
          entry.activeLeases.set(`${orderId}:${i}`, { order_id: orderId, token: leaseToken, expires_at: expiresAt });
          deliverables.push({ unit_index: i, code_or_token: leaseToken, instructions: entry.instructions, expires_at: expiresAt });
        }
      }
      responsePayload = {
        status: "PROVISIONED",
        order_id: orderId,
        sku,
        deliverables,
        remaining_stock: getDemoStockCount(entry),
      };
    }
  } else if (toolName === "mall_revoke_item") {
    const orderId = String(args.order_id || "");
    const sku = String(args.sku || "");
    if (env.SHOP_D1) {
      const del = await env.SHOP_D1.prepare("DELETE FROM shop_leases WHERE order_id = ? AND sku = ?").bind(orderId, sku).run();
      const revokedCount = Number(del?.meta?.changes || 0);
      responsePayload = {
        status: revokedCount > 0 ? "REVOKED" : "NOT_APPLICABLE",
        order_id: orderId,
        revoked_count: revokedCount,
        revoked_at: new Date().toISOString(),
      };
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (!entry) return jsonRpcError(id, -32004, `Không tìm thấy SKU: ${sku}`, 404);
      if (entry.type === "STATIC_CODES") {
        responsePayload = { status: "NOT_APPLICABLE", reason: "CANNOT_REVOKE_STATIC_CODE", order_id: orderId, revoked_count: 0 };
      } else {
        let revokedCount = 0;
        const prefix = `${orderId}:`;
        for (const k of Array.from(entry.activeLeases.keys())) {
          if (k === orderId || k.startsWith(prefix)) {
            entry.activeLeases.delete(k);
            revokedCount++;
          }
        }
        responsePayload = { status: "REVOKED", order_id: orderId, revoked_count: revokedCount, revoked_at: new Date().toISOString() };
      }
    }
  } else {
    return jsonRpcError(id, -32601, `Tool không tồn tại: ${toolName}`, 404);
  }

  const res = jsonRpcSuccess(id, responsePayload);
  const serialized = await res.clone().text();
  if (env.SHOP_D1) {
    await env.SHOP_D1.prepare(
      "INSERT OR IGNORE INTO shop_idempotency (idem_key, response_json, created_at) VALUES (?, ?, ?)"
    ).bind(idempotencyKey, serialized, nowSeconds).run();
  } else {
    if (DEMO_IDEMPOTENCY.size >= 2000) DEMO_IDEMPOTENCY.delete(DEMO_IDEMPOTENCY.keys().next().value);
    DEMO_IDEMPOTENCY.set(idempotencyKey, serialized);
    if (typeof persistNodeState === "function") await persistNodeState();
  }
  return res;
}

export default {
  async fetch(request, env) {
    return handleMcpRequest(request, env);
  },
};

if (isRunningOnNode()) {
  const loadNodeBuiltin = (name) => import("node:" + name);
  Promise.all([
    loadNodeBuiltin("url"),
    loadNodeBuiltin("http"),
    loadNodeBuiltin("fs/promises"),
  ]).then(async ([urlMod, http, fs]) => {
    if (!process.argv[1] || import.meta.url !== urlMod.pathToFileURL(process.argv[1]).href) return;
    const stateFile = process.env.SHOP_STATE_FILE || "./shop-mcp-state.json";
    try {
      const saved = JSON.parse(await fs.readFile(stateFile, "utf8"));
      for (const [sku, data] of Object.entries(saved.inventory || {})) {
        if (!DEMO_INVENTORY[sku]) continue;
        if (DEMO_INVENTORY[sku].type === "STATIC_CODES" && Array.isArray(data.codes)) DEMO_INVENTORY[sku].codes = data.codes;
        else if (DEMO_INVENTORY[sku].type === "DYNAMIC_LEASE" && Array.isArray(data.leases)) DEMO_INVENTORY[sku].activeLeases = new Map(data.leases);
      }
      for (const [k, v] of saved.idempotency || []) DEMO_IDEMPOTENCY.set(k, v);
    } catch {}

    const persistNodeState = async () => {
      const snapshot = {
        inventory: Object.fromEntries(
          Object.entries(DEMO_INVENTORY).map(([sku, item]) => [
            sku,
            item.type === "STATIC_CODES" ? { codes: item.codes } : { leases: Array.from(item.activeLeases.entries()) },
          ])
        ),
        idempotency: Array.from(DEMO_IDEMPOTENCY.entries()),
      };
      await fs.writeFile(stateFile, JSON.stringify(snapshot, null, 2), "utf8");
    };

    const port = Number(process.env.PORT || 8788);
    http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bodyBuf = Buffer.concat(chunks);
      const fullUrl = `http://${req.headers.host || "localhost"}` + (req.url || "/mcp");
      const webReq = new Request(fullUrl, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : bodyBuf,
      });
      const webRes = await handleMcpRequest(webReq, process.env, persistNodeState);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    }).listen(port, () => {
      console.log(`[Pine Mall Seller MCP v2.0.1] Node 18+/24+ đang chạy tại http://0.0.0.0:${port}/mcp (State: ${stateFile})`);
    });
  });
}
```

- **Thư viện GitHub tham khảo chuẩn cho kiến trúc 47-Web:**
  - Cloudflare Workers MCP chính chủ: [cloudflare/agents](https://github.com/cloudflare/agents) và [cloudflare/mcp-server-cloudflare](https://github.com/cloudflare/mcp-server-cloudflare)
  - Bảo mật OAuth 2.1 & AES-256-GCM trên Workers: [iceener/streamable-mcp-server-template](https://github.com/iceener/streamable-mcp-server-template) và [MCPJam/mcp-app-workers-template](https://github.com/MCPJam/mcp-app-workers-template)
  - WebMCP trên trình duyệt React 18: [WebMCP-org/examples](https://github.com/WebMCP-org/examples) và [weihao-m/getwebmcp](https://github.com/weihao-m/getwebmcp)
  - Agentic Commerce, x402 & Danh bạ API phụ trợ: [punkpeye/awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers), [modelcontextprotocol/servers](https://github.com/modelcontextprotocol/servers), [stripe/ai](https://github.com/stripe/ai) và [public-apis/public-apis](https://github.com/public-apis/public-apis)

### Chặng 5 — Hoàn Thiện Hạ Tầng Sàn Sản Phẩm Số Đa Định Dạng, Tìm Kiếm Ngữ Nghĩa & Quản Trị Rủi Ro Dài Hạn

Chặng 5 bổ sung trọn vẹn 5 mảnh ghép hệ sinh thái dài hạn với `0` thư viện npm ngoài (dùng thuần Cloudflare Bindings `R2Bucket`, `VectorizeIndex`, `Ai` ở chế độ **Optional Binding tuân thủ nghiêm ngặt Rule 15** và Web Crypto API để giữ `dist/_worker.js` dưới ngưỡng `8.20 MiB`, tự động fallback mượt khi chạy `83+` bộ unit test local).

#### Đợt 5.1. Kho Lưu Trữ & Phân Phối Tệp Sản Phẩm Số Qua Cloudflare R2 + Signed URL 15 Phút + Quản Lý Phiên Bản
- **Tuân thủ Rule 15, `ISSUE-424` & Thứ tự Route Hậu Tách Module:** Dùng trực tiếp optional binding `env.DIGITAL_ASSETS_BUCKET` (`R2Bucket`, `0` byte `@aws-sdk/client-s3`, **không** tự ý bật R2 trên `wrangler.toml` / Production khi chủ dự án chưa xác nhận Billing); trên mọi route upload/quản lý bản phát hành, luôn chạy kiểm tra Auth/RBAC (`401/403`) **TRƯỚC** khi kiểm tra `!env.DIGITAL_ASSETS_BUCKET` (`503 R2_BUCKET_NOT_CONFIGURED`). Đặt các sub-route `/api/seller/products/:id/releases*` **phía trước nhánh `/api/seller/products/:id`** trong `functions/routes/seller_portal_routes.ts` (`L110–L143`), và đặt `GET /api/downloads/:grantId` **phía trước khối catch-all `/api*` `404`** trong `functions/_worker.ts` (quanh `L2677–2678`).
- Thực hiện đủ **Bộ 3 Đồng Bộ D1** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) tạo bảng `seller_product_releases` và `digital_file_grants` (`ISSUE-410`); mở rộng `delivery_mode` thêm `'R2_FILE'` tại `functions/api/seller/products/index.ts#L233–240` và `functions/api/products/[id].ts#L79–85`, nối cấp phát vào `functions/services/seller_gateway_shared.ts`.
- Stream upload qua `request.body.tee()` + `computeStreamSha256Hex` chạy song song (`typeof crypto.DigestStream === 'function'` trên Cloudflare Workers, tự động fallback sang `import('node:' + 'crypto')` `createHash('sha256')` trên Node `v24` `tsx` test runner nơi `crypto.DigestStream === undefined`); lưu vào khóa cô lập `sellers/${sellerId}/products/${productId}/${version}/${safeFileName}` (chặn tệp thực thi trần `.exe, .bat, .cmd, .msi, .dll, .scr, .ps1, .vbs, .jar`), lưu `sha256_hex`, `file_size_bytes`, `version` (SemVer), `changelog` vào `seller_product_releases`.
- Khi đơn `R2_FILE` thanh toán `PAID`, cấp `digital_file_grants` (`max_downloads` mặc định `5`, `updates_policy: 'PINNED_VERSION' | 'LIFETIME_UPDATES'`); tải qua Signed URL ký HMAC-SHA256 hiệu lực 15 phút (`/api/downloads/:grantId`), kiểm tra CAS `download_count < max_downloads` và stream thẳng `r2Object.body` với `Cache-Control: private, no-store`. Nhúng khung quản lý bản phát hành tệp R2 vào trong form sản phẩm của Seller Portal (giữ nguyên `17` tab).

#### Đợt 5.2. Chuẩn Hóa Metadata Giấy Phép, Snapshot Hợp Đồng Đơn Hàng & Đồng Hồ SLA Trên `seller_disputes`
- **Metadata sản phẩm, Bộ 3 Đồng Bộ D1 & Bảo toàn `warranty_hours = 0`:** Thực hiện đủ **Bộ 3 Đồng Bộ D1** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) bổ sung `license_type` (`'PERSONAL' | 'COMMERCIAL' | 'TEAM' | 'EXTENDED_RESELL'`), `artifact_format`, `refund_policy_code` (`'REPLACE_ON_DEFECT' | 'PRO_RATA_LEASE' | 'FINAL_AFTER_REVEAL'`), `compatibility_tags_json` (**không** thêm trùng cột `warranty_hours` đã có sẵn, hỗ trợ dải `0..8760` giờ) và cột `sellers.seller_kyc_tier`. Sửa `functions/services/seller_gateway_shared.ts#L606` từ `|| 48` sang **`?? 24`** để bảo toàn đúng `warranty_hours = 0` (không bị biến ngược thành 48h!).
- **Đóng băng hợp đồng đơn hàng (`contract_snapshot_json`):** Ngay khi tạo đơn, đóng băng nguyên trạng điều khoản giấy phép, `warranty_hours`, `refund_policy_code`, `seller_kyc_tier` và xác nhận giao dịch trực tiếp Non-Custodial vào `contract_snapshot_json` trên `seller_orders`; cập nhật `functions/api/seller-orders/[id]/dispute.ts#L80–88` ưu tiên đọc `warranty_hours` từ `contract_snapshot_json` (fallback về cột cũ cho đơn lịch sử), xuất đồng bộ ra trang Checkout, `/.well-known/ucp` và `get_product_details` của Buyer MCP.
- **Mở rộng trực tiếp `seller_disputes` (KHÔNG tạo bảng trùng `order_disputes`) & Quy tắc Non-Custodial:**
  - Dùng `ALTER TABLE seller_disputes` bổ sung **`seller_sla_deadline_at` (`created_at + 24h`), `sla_breached_at`, `evidence_json`, `resolution_action`**, kèm bảng báo cáo bản quyền `ip_copyright_reports` (`IP_COPYRIGHT_REPORT`).
  - **Bất biến Non-Custodial không tự trừ ví sàn:** Sàn không cầm tiền đơn hàng nên tuyệt đối không tự trích ví sàn hoàn tiền; cung cấp **2 nút xử lý nhanh 1 chạm cho Seller**: *(1) Đổi mã / Cấp tệp mới ngay* và *(2) Xác nhận đã hoàn tiền trực tiếp cho khách (lưu mã giao dịch/bằng chứng vào `evidence_json`)*. Nếu quá hạn 24h chưa xử lý → tự đánh dấu `SLA_BREACHED`, ghi `sla_breached_at`, phạt điểm uy tín và nối vào `Soft-Quarantine` (kết hợp quét định kỳ qua cron khi đã đồng bộ `CRON_SECRET` trên GitHub Actions & Cloudflare Pages).

#### Đợt 5.3. Tìm Kiếm Ngữ Nghĩa Lai (Workers AI `@cf/baai/bge-m3` + Vectorize `topK: 24` + D1 RRF) & Nhật Ký Nhu Cầu 0 Kết Quả
- **Tuân thủ Rule 15 & Bộ 3 Đồng Bộ D1:** Cả `env.AI` và `env.PRODUCT_VECTOR_INDEX` đều là optional bindings (tự động fallback mượt về `LEXICAL_ONLY` khi chưa gắn binding); tạo bảng `zero_result_search_stats` qua đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`).
- Khi đăng/sửa sản phẩm `APPROVED`, chạy ngầm qua `ctx.waitUntil` nhúng văn bản sạch bằng `@cf/baai/bge-m3` (đa ngôn ngữ 1024 chiều) lên `env.PRODUCT_VECTOR_INDEX`. Khi sản phẩm bị xóa/tạm ẩn, **hoặc khi shop bị khóa `fraud_banned = 1` / `SUSPENDED` hoặc hết hàng dài hạn**, gọi `deleteByIds([productId])` để dọn vector cũ.
- Gắn trực tiếp vào **`GET /api/search` tại hàm `handleCustomerExperienceRoutes` (`functions/routes/customer_experience_routes.ts#L349, L402`, gọi từ `_worker.ts` quanh `L2673–2674`)** và MCP `search_digital_goods`: truy vấn Vectorize với **`topK: 24`**, kết hợp kết quả từ khóa D1 qua Reciprocal Rank Fusion (`k = 60`), sau đó luôn lọc cứng và lấy giá bán, tồn kho, trạng thái shop thật từ D1 Read Replica (`0` ảo giác AI).
- Ghi nhận các cụm tìm kiếm trả về `0` kết quả (đã lọc sạch PII: email, SĐT, STK, token) vào `zero_result_search_stats`, và mở khung UI **"Top nhu cầu khách tìm chưa có hàng"** trên cả **Seller Portal** (giữ nguyên 17 tab) lẫn **Admin Console**.

#### Đợt 5.4. Quản Trị Hành Động Agent 5 Cấp & Cổng Duyệt Con Người (Human-in-the-Loop — Khớp 100% `user_ai_api_service.ts`)
- **Tái sử dụng trọn vẹn các cột & khóa JSON sẵn có trên `user_ai_api_keys` (`schema/d1_prod_schema.sql#L2387–2410` & `functions/services/user_ai_api_service.ts#L31–60, L734, L752`):**
  - Bảng `user_ai_api_keys` **ĐÃ CÓ SẴN** các cột `wallet_permissions`, `daily_spend_limit`, `daily_spent_today`, `daily_spent_date` và bên trong JSON `wallet_permissions` **ĐÃ CÓ SẴN** cả **`wallet_permissions.auto_approve_pay`** (`L31, L55, L734`) lẫn **`wallet_permissions.per_order_spend_limit`** (`L36, L52, L60, L752`)!
  - **TUYỆT ĐỐI KHÔNG** tạo các cột trùng (`auto_approve_limit_core`, `daily_spend_cap_core`, `per_order_auto_approve_limit`); thực hiện đủ **Bộ 3 Đồng Bộ D1** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) **chỉ thêm duy nhất 1 cột mới `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1`** trên `user_ai_api_keys` cùng bảng `agent_action_approvals`, và dùng thẳng `wallet_permissions.auto_approve_pay` + `wallet_permissions.per_order_spend_limit` + `daily_spend_limit` sẵn có.
  - **Cộng dồn `daily_spent_today` (theo ngày `daily_spent_date`) ngay cả đối với đơn thanh toán trực tiếp Non-Custodial (`Platform Wallet OFF`)** để trần chi tiêu ngày `daily_spend_limit` thực sự khóa được AI mua vượt hạn mức.
  - Đơn vượt ngưỡng `wallet_permissions.per_order_spend_limit` (hoặc `!wallet_permissions.auto_approve_pay`) hoặc mua lần đầu ở shop mới khi `require_confirm_new_seller = 1` tạo bản ghi `agent_action_approvals` hạn 15 phút và trả `AWAITING_HUMAN_APPROVAL` kèm `approval_url` (các route `/api/user/ai-approvals/*` đặt trước khối catch-all `/api*` `404` quanh `_worker.ts#L2677–2678`).
  - Trong **`resolveUserAiEndpointPolicy` (`functions/services/user_ai_api_service.ts#L165–180`)**: thêm `/^\/api\/user\/ai-approvals(\/|$)/` vào danh sách **`FORBIDDEN`** (`{ kind: 'FORBIDDEN' }`) để chặn cứng chính khóa `wcg_ai_usr_*` tự gọi API bấm duyệt đơn của chính mình!
- **Trên `/api/mcp/seller` (`wcg_sk_*`):** Giữ khóa cứng `403 INTERACTIVE_SESSION_REQUIRED` với mọi thao tác đổi tài khoản ngân hàng/ví nhận tiền/bí mật Remote MCP; chuyển các lệnh giảm giá sâu **trên `30%`** hoặc **sửa hàng loạt trên `20` sản phẩm/phút** sang trạng thái nháp chờ chủ shop duyệt trên giao diện.

#### Đợt 5.5. Sao Lưu Thảm Họa D1 Mã Hóa Sang R2 (DR Drill) & Bảng Đo KPI Thực Chất Của Sàn / AI
- **Tuân thủ Rule 15 & Chống chạm trần Subrequest:** Dùng optional binding `env.BACKUP_R2_BUCKET` và khóa mã hóa **`env.BACKUP_ENCRYPTION_KEY || env.MARKETPLACE_CODE_KEY`**. Tạo `functions/services/d1_backup_service.ts` đọc phân trang theo con trỏ **`500` dòng/lượt truy vấn D1**, gom nén & mã hóa **`5.000` dòng/tệp `.ndjson.gz.enc`** (`CompressionStream('gzip')` + `AES-256-GCM`) ghi lên `dr-backups/YYYY-MM-DD/` kèm `manifest.json` (`sha256` + số dòng), hỗ trợ chạy tách từng bảng qua **`?table=<name>`** để tránh chạm trần subrequest/CPU của Workers.
- Danh sách bảng lõi sao lưu dùng đúng **`seller_disputes`** (**không** gọi bảng giả `order_disputes`) và giới hạn **cửa sổ `90` ngày gần nhất cho `security_logs`**; đi kèm script `scripts/verify-dr-backup-restore.mjs` diễn tập giải mã & khôi phục trên SQLite local.
- Mở `GET /api/admin/analytics/ai-marketplace-kpis` (đăng ký trước khối catch-all `/api*` `404` quanh `_worker.ts#L2677–2678`, yêu cầu quyền `DASHBOARD_STATS_FULL`, tính mốc ngày theo múi giờ `Asia/Ho_Chi_Minh`) và nạp thẻ KPI trên Admin Console qua `React.lazy()`.

### Chặng 6 — Sản Phẩm Gắn Liên Kết Sàn Ngoài & Tự Động Phân Loại Nguồn (`EXTERNAL_LINK` — v1.2 Final Gold Master, Độc Lập Thứ Tự)

Chặng 6 cho phép các gian hàng gắn link sản phẩm ngoài sàn (Shopee, Amazon, TikTok Shop, Lazada, Tiki, AliExpress, Steam, Gumroad...), hệ thống tự nhận diện sàn đích, gắn huy hiệu phân loại, mở bộ lọc theo từng sàn cho mọi khách truy cập công khai (không bắt đăng nhập) và điều hướng rời sàn an toàn qua `GET /api/out/:productId`. Chặng 6 **độc lập 100% thứ tự** (chạy trước hoặc sau Chặng 2–5 đều `0` lỗi compile).

#### 6.1. Bảng Quy Tắc Tự Động Nhận Diện Sàn & Đồng Bộ Ba Cột (`fulfillment_mode` + `delivery_type` + `delivery_mode`)

Hệ thống lưu đồng bộ **`seller_products.fulfillment_mode = 'EXTERNAL_LINK'`**, **`seller_products.delivery_type = 'EXTERNAL'`** (khớp cột `delivery_type TEXT NOT NULL DEFAULT 'AUTO'` tại `functions/api/seller/products/index.ts#L433` và `functions/api/seller/products/[id].ts#L431`) VÀ **`seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`** (khớp hợp đồng dữ liệu kép của `src/components/seller/SellerProductEditorModal.tsx#L300–332`). Khi Seller chỉnh sửa một sản phẩm cũ chuyển **từ `EXTERNAL_LINK` quay ngược về chế độ giao nội sàn** (`AUTO_VAULT`, `WEBHOOK`, `MANUAL_SERVICE`, `SHIPPING`...), Backend ở `[id].ts#L431` bắt buộc **xóa sạch `external_url = NULL, external_platform = NULL, external_domain = NULL` đồng thời đặt lại `delivery_type` chuẩn (`'AUTO'` hoặc `'MANUAL'`)** để không lưu tồn dư `'EXTERNAL'`.

Bộ nhận diện dùng chung hàm đối chiếu chính xác hậu tố tên miền (`host === domain || host.endsWith('.' + domain)`) ở cả Frontend (`0ms` preview) và Backend (nguồn sự thật duy nhất khi ghi D1):

| Mã sàn (`external_platform`) | Tên hiển thị | Tên miền gốc chấp nhận | Shortlink chính chủ (`OFFICIAL_MARKETPLACE_SHORTENERS`) | Chính sách duyệt & Hiển thị |
| :--- | :--- | :--- | :--- | :--- |
| `SHOPEE` | Shopee | `shopee.vn`, `shopee.sg`, `shopee.co.th`, `shopee.com.my`, `shopee.ph`, `shopee.tw`, `shopee.com.br`, `shopee.co.id` | `shp.ee`, `s.shopee.vn`, `vn.shp.ee` | Theo luồng chuẩn shop `ACTIVE` (shop `TRIAL` qua `PENDING_REVIEW`); mở tab mới giữ nguyên ref affiliate |
| `AMAZON` | Amazon | `amazon.com`, `amazon.co.jp`, `amazon.co.uk`, `amazon.de`, `amazon.sg`, `amazon.ca`, `amazon.com.au` | `amzn.to`, `a.co` | Theo luồng chuẩn; mở tab mới dẫn tới sản phẩm Amazon |
| `TIKTOK_SHOP` | TikTok Shop | `tiktok.com`, `shop.tiktok.com` | `vt.tiktok.com`, `vm.tiktok.com` | Theo luồng chuẩn; mở tab mới dẫn tới TikTok Shop |
| `LAZADA` | Lazada | `lazada.vn`, `lazada.sg`, `lazada.co.th`, `lazada.com.my`, `lazada.com.ph`, `lazada.co.id` | `s.lazada.vn`, `lzd.co` | Theo luồng chuẩn; mở tab mới dẫn tới Lazada |
| `TIKI` | Tiki | `tiki.vn` | `ti.ki` | Theo luồng chuẩn; mở tab mới dẫn tới Tiki |
| `ALIEXPRESS` | AliExpress | `aliexpress.com`, `vi.aliexpress.com` | `s.click.aliexpress.com`, `a.aliexpress.com` | Theo luồng chuẩn; mở tab mới dẫn tới AliExpress |
| `EBAY` | eBay | `ebay.com`, `ebay.co.uk`, `ebay.de`, `ebay.com.au` | `ebay.to` | Theo luồng chuẩn; mở tab mới dẫn tới eBay |
| `ETSY` | Etsy | `etsy.com` | `etsy.me` | Theo luồng chuẩn; mở tab mới dẫn tới Etsy |
| `GUMROAD` | Gumroad | `gumroad.com` (bao gồm `*.gumroad.com`) | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Gumroad |
| `LEMON_SQUEEZY` | Lemon Squeezy | `lemonsqueezy.com` (bao gồm `*.lemonsqueezy.com`) | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Lemon Squeezy |
| `STEAM` | Steam | `store.steampowered.com` | `s.team` | Theo luồng chuẩn; mở tab mới dẫn tới Steam |
| `GOOGLE_PLAY` | Google Play | `play.google.com` | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Google Play |
| `APP_STORE` | App Store | `apps.apple.com` | *(Không dùng)* | Theo luồng chuẩn; mở tab mới dẫn tới Apple App Store |
| `OTHER_EXTERNAL` | Web ngoài | Tên miền HTTPS cổng `443` ngoài danh sách đen & sạch trên `scam_risk_service.ts` | *(Cấm shortlink mù)* | **Bắt buộc `PENDING_REVIEW` (Admin duyệt tay)** kể cả shop `ACTIVE`; khách bấm hiện hộp nhắc tên miền 1 chạm |

**Danh sách chặn cứng dịch vụ rút gọn mù bên thứ 3 (`BLIND_SHORTENER_HOSTS`):**
`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl` → trả ngay `400 BLIND_SHORTENER_NOT_ALLOWED`.

#### 6.2. 5 Chốt Kỹ Thuật Khớp 100% Chữ Ký Hàm & Dòng Mã Nguồn Thật

1. **Trạng Thái `seller_products.status = 'APPROVED'` & Đủ 4 Route Admin Gọi `bumpCatalogEpoch`:**
   - Khớp `schema/d1_prod_schema.sql#L1669`: mọi truy vấn hiển thị công khai và cổng `GET`/`HEAD /api/out/:productId` kiểm tra **`UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL`** cùng **`UPPER(s.status) IN ('ACTIVE', 'TRIAL') AND COALESCE(s.fraud_banned, 0) = 0 AND COALESCE(s.is_vacation, 0) = 0 AND s.deleted_at IS NULL`**.
   - Bổ sung `await bumpCatalogEpoch(env.DB)` vào đủ **4 route Admin** (`functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts`) và khi tạo/sửa/pause/unpause/xóa mềm ở `functions/api/seller/products/index.ts` & `[id].ts`.
2. **SSRF Từ `ssrf_service.ts`, Chữ Ký 1-Object Của `lookupIdentifierRisk` Kèm Guard `PEPPER_SALT` & Fallback Shortlink `403`:**
   - Import trực tiếp **`isSafeExternalUrl`** (`L235`) và **`resolveAndValidateHostDns`** (`L279`) từ **`functions/services/ssrf_service.ts`**, khóa cứng `https:` và `port === '' || port === '443'`, cấm `username`/`password`, cấm IP trần/localhost, chặn domain sàn (`*.pages.dev`, `codegame.shop`).
   - Gọi đúng chữ ký 1-object của `functions/services/scam_risk_service.ts` (`L1963–1982`) có bọc `isPepperSaltConfigured(env)` để không văng `ScamRiskConfigError` khi unit test thiếu `PEPPER_SALT`:
     ```ts
     if (isPepperSaltConfigured(env)) {
       const risk = await lookupIdentifierRisk({
         db: env.DB,
         env,
         idType: 'DOMAIN',
         rawValue: candidateHost,
       });
       // Nếu dính domain scam xác nhận / rủi ro cao -> trả 400 SCAM_DOMAIN_BLOCKED + ghi security_logs
     }
     ```
   - Với `OFFICIAL_MARKETPLACE_SHORTENERS`: đọc tối đa `3` hop với `redirect: 'manual'`, `AbortSignal.timeout(2500)`, hủy `res.body?.cancel()`. Nếu `Location` trỏ lệch khỏi hệ sinh thái sàn ban đầu hoặc vi phạm SSRF/scam → chặn `400 SHORTLINK_DESTINATION_MISMATCH`; nếu CDN Shopee/TikTok/Amazon chặn IP Workers (`403`/`429`/`5xx`/timeout/challenge không có `Location` lạ) → fallback mềm giữ nguyên link chính chủ. Cho phép inject mock `fetchImpl`/`dnsResolver` trong test offline.
3. **Đủ Cả 2 Câu SQL Trong `d1_service.ts` (Giữ Lean ~`49 KB`), `snake_case` Trong `dataService.ts` & Prefill Form Edit:**
   - Tại `loadAllStoreProductsD1` (`functions/services/d1_service.ts`), bổ sung `sp.fulfillment_mode, sp.external_platform, sp.external_domain` ở **cả query chính (`L7955–8029`) LẪN query fallback thứ 2 (`L8147–8158`)**, tuyệt đối **không** xuất `external_url` thô ra `/api/sync-lite` (chỉ nhánh `GET` riêng của chủ shop tại `/api/seller/products*` và Admin mới trả `external_url` để prefill form sửa).
   - Tại `src/services/dataService.ts` (`L3150–3166`): vì `getStoreProducts()` trải phẳng `...p` giữ nguyên `snake_case` từ `/api/sync-lite`, trong `.sort()` (`L3157–3162`) kiểm tra an toàn `String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'` để luôn xếp sản phẩm `EXTERNAL_LINK` ngang nhóm còn hàng mà vẫn giữ `stock_quantity = 0` trung thực (không bịa `999` mã kho); trên thẻ UI luôn xét `fulfillment_mode === 'EXTERNAL_LINK'` ưu tiên cao nhất trước `delivery_type`.
   - Tại `src/components/seller/SellerProductEditorModal.tsx` (`L137–140`): khi mở form Sửa sản phẩm cũ có mode `'EXTERNAL_LINK'`, khôi phục đúng `'EXTERNAL_LINK'` + nạp lại `external_url` đã lưu.
4. **Khóa Đúng Tên File Giỏ Hàng (`cart/items/*`), Đặt Đơn (`seller-orders/*`), Resell, Deal Hunter & Tinh Chỉnh `OFF_PLATFORM_LURE`:**
   - Tuân thủ `ISSUE-424` (Auth `401/403` trước), khóa `EXTERNAL_LINK` ở đủ **6 cửa giao dịch nội sàn**:
     1) `functions/api/seller-orders/multi.ts` (`L385` → `409 EXTERNAL_LISTING_REDIRECT_ONLY` kèm `outbound_path`);
     2) `functions/api/seller-orders/index.ts` (`L230` → `409`);
     3) `functions/api/cart/items/index.ts` (`POST` → `409`), `functions/api/cart/items/[id].ts` (`PUT` → `409`), còn ở `functions/api/cart/sync.ts` và `loadLiveProductsMap` trong `functions/api/cart/index.ts` (`L50`) thì **lọc bỏ êm** các ID `EXTERNAL_LINK` để không làm hỏng giỏ hàng chứa món hàng số khác;
     4) `functions/api/seller/products/[id]/resell.ts` (`L40` → `400 EXTERNAL_LINK_RESELL_FORBIDDEN`, ép `resell_enabled = 0`);
     5) `functions/api/seller/deal-hunter/offers.ts` (`400 EXTERNAL_LINK_DEAL_FORBIDDEN`);
     6) Buyer MCP `create_direct_order` (`409`) & ép `rfq_enabled = 0` (nếu đã mở Chặng 2/4).
   - Giữ bắt buộc `price_core > 0` (giá niêm yết tham khảo); tại `functions/services/gemini_ai_service.ts` (`L1463`), miễn trừ `OFF_PLATFORM_LURE` riêng cho việc nhắc tên sàn đích của sản phẩm `EXTERNAL_LINK` nhưng **VẪN CHẶN CỨNG** SĐT/Zalo/Telegram/STK ngân hàng cá nhân trong mô tả; ép `status = 'PENDING_REVIEW'` cho mọi sản phẩm `OTHER_EXTERNAL` và mọi sản phẩm `EXTERNAL_LINK` của shop `TRIAL` (trần tối đa 5 sản phẩm `EXTERNAL_LINK` trên shop `TRIAL`).
   - Mở rộng `functions/services/search_service.ts` (`L217–253`, nối vào `GET /api/search` tại `handleCustomerExperienceRoutes` `customer_experience_routes.ts#L349, L402`) truy vấn thêm `seller_products` `APPROVED` + lọc `?external_platform=...`.
5. **Cổng `GET` / `HEAD /api/out/:productId`: Lọc Bot Prefetch Không Phình Ảo Click & `Referrer-Policy: strict-origin`:**
   - Đăng ký trong `functions/_worker.ts` **phía trước khối chốt chặn catch-all `404` cho `/api*` (`Endpoint not found`, quanh `L2677–2678`)** (không nhận `?url=`, tự động được `public/sw.js#L51–59` bypass), đọc đích qua `caches.default` gắn `catalogEpoch`, áp bucket `outbound_redirect` trong `edge_rate_limit_service.ts`.
   - Chỉ cộng `outbound_click_count` qua `ctx.waitUntil` khi `request.method === 'GET'`, không có header `Purpose/Sec-Purpose/X-Purpose: prefetch|preview` / `Moz-Prefetch`, và `User-Agent` không khớp bot/preview (`bot|crawler|spider|preview|facebookexternalhit|Facebot|TelegramBot|Zalo|Twitterbot|Slackbot|WhatsApp|Discordbot|curl|wget`); trả `302` kèm `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

#### 6.3. Migration D1 Cho Chặng 6 (Thực Hiện Đủ Bộ 3 Đồng Bộ D1: `functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`)

```sql
ALTER TABLE seller_products ADD COLUMN external_url TEXT;
ALTER TABLE seller_products ADD COLUMN external_platform TEXT;
ALTER TABLE seller_products ADD COLUMN external_domain TEXT;
ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status
  ON seller_products(external_platform, status);
```

## Phần IV. Bộ Mẫu Prompt Copy-Paste Giao Việc Cho Anti (`Mẫu 0 → Mẫu 9B` — Bản Gold Master)

### Mẫu 0 — Khóa sổ sạch luồng Chịu tải cao & dọn tệp tạm hiện tại (Chạy đầu tiên)

```text
Hãy kiểm tra `git status --short`, hoàn tất dứt điểm và chạy đủ cổng kiểm chứng cho luồng chịu tải cao đang sửa dở (`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`: `_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `package.json`, `test_high_traffic_resilience.ts`), xử lý gọn các tệp tài liệu cập nhật trong phiên (`GEMINI.md`, `docs/*_13_12.md`, `docs/*_14_12.md`), đồng thời xóa bỏ/loại trừ tệp nén tạm `47web_context_for_gemini.zip` (tuyệt đối không commit tệp `.zip` tạm lên Git) rồi commit sạch để working tree đạt `DIRTY_FILES=0`. Sau khi `git status` sạch hoàn toàn thì dừng lại báo cáo 6 mục để tôi lưu `docs/MASTER_PLAN_47WEB.md` (bản v4.4.2 Final) vào triển khai.
```

### Mẫu 1 — Chặng 0: Nâng cấp Harness tiết kiệm token

```text
Xác nhận `git status` đã sạch (`DIRTY_FILES=0`), đọc `docs/MASTER_PLAN_47WEB.md` (Phần II — Chặng 0) và triển khai nâng cấp Harness (chưa sửa logic nghiệp vụ ứng dụng):
1. Tạo `scripts/run-smart-tests.mjs`: hỗ trợ `--quiet` (PASS chỉ in 1 dòng tổng, FAIL mới bung log) và `--changed` (chỉ dùng kiểm nhanh giữa đợt; trước khi commit hoặc khi chạm `functions/services/` lõi vẫn bắt buộc chạy đủ toàn bộ 83+ suite qua `--all --quiet`). Thêm `"test:smart"` và `"test:quiet"` vào `package.json`, giữ nguyên `npm test` và quy chuẩn `docs/*.log` của `AGENTS.md` §14.3. Tuyệt đối không tạo/chạy load-test trỏ vào Preview/Prod D1.
2. Trong `scripts/check-lean-budgets.cjs`: giữ trần cứng `10.00 MB`, đặt cảnh báo theo dõi `dist/_worker.js` phù hợp hiện trạng `7.97 MiB` (cảnh báo ở `8.20 MiB` hoặc khi tăng đột biến `> +35 KB`).
3. Mở rộng `scripts/check-hardcoded-i18n.cjs` quét 100% `src/**/*.tsx` với bánh cóc `scripts/i18n-baseline.json` (bắt buộc giữ lại mảng và `module.exports` của `IN_SCOPE_UI_FILES` cho tương thích 4 test cũ), và thêm kiểm tra ký tự lỗi font (`\uFFFD`, `▯`, `☒`) + 2 `<svg>` trùng nhau liền kề trong cùng nút vào `scripts/verify-visual-cdp.mjs`.
Chạy `npm run test:quiet` xác nhận đủ toàn bộ suite PASS và báo cáo chuẩn 6 mục.
```

### Mẫu 2 — Chặng 0.5: Đưa lỗi TypeScript cụm Route & Thanh toán về 0

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 0.5) và đưa lỗi TypeScript về `0` cho toàn bộ `functions/routes/*` cùng nhóm `functions/services/seller_gateway_shared.ts`, `seller_sepay_service.ts`, `seller_crypto_service.ts`, `seller_alipay_service.ts`, `seller_momo_service.ts`, `seller_affiliate_service.ts` (không dùng `@ts-ignore`/`any` che lỗi phân quyền hay công thức tiền tệ). Chạy `npm run tsc:ratchet`, chạy đủ `npm run test:quiet` và báo cáo chuẩn 6 mục.
```

### Mẫu 3 — Chặng 1: Cắt triệt để Game/Code (`410 Gone`), nối thật `SecurityLogsModule.tsx` (`snake_case → camelCase`), khóa `wcg_sk_*` nhạy cảm & Vá Vận hành

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Phần III — Chặng 1, các Đợt 1.1, 1.2, 1.3) và triển khai:
1. Đợt 1.1 (`410 Gone` theo đúng tọa độ sau tách module `be0cda2b`): Tạo helper `isLegacyGamePortalEnabled(env)` (mặc định `false`); chặn `410 Gone` ở `functions/_worker.ts`, `functions/routes/game_icon_routes.ts` (`/game_icons/*`), `functions/routes/customer_experience_routes.ts` (`handleCommunityAndEngagementRoutes` `L61`: `/api/codes/today` `L336`), `functions/routes/seo_entity_resolvers.ts` VÀ các handler công khai (`/api/games*`, `/api/codes*`, `/api/code-reports*`, `/api/game-icon` `_worker.ts#L2335`); trước khi chặn `410` trên `/game_icons/*`, gỡ fallback `/game_icons/` riêng trên thẻ sản phẩm thương mại số (`universal-digital`) và dọn nhánh cache `/game_icons/` trong `public/sw.js#L72–L92` (không sửa lan sang bài viết `News` hay test legacy ngoài phạm vi). Với các handler có phân quyền (`games/upload-icon.ts`, `games/[slug]/comments/[id].ts` `customer_experience_routes.ts#L295,304`, `admin/free-codes/*`, `admin/crawler/*`), tuân thủ `ISSUE-424` chạy kiểm tra Auth/RBAC (`401/403`) TRƯỚC rồi mới trả `410` khi cờ tắt; ẩn 3 mục Game/Free Codes/Crawler trên UI Khách & Sidebar Admin; ngắt query `games`/`codes` khỏi `sync.ts`, `sync-lite.ts`, `dataService`; gỡ sạch URL game khỏi `sitemap_routes.ts`; tắt lịch Crawler; mặc định `game_slug = 'universal-digital'` cho sản phẩm số mới; cập nhật đồng bộ 4 bộ test cùng `scripts/audit-hot-query-plans.mjs`.
2. Đợt 1.2: Tại `MessagesModule.tsx` khóa `aiCskhEnabled` khi `!geminiConfigured`; tại `functions/api/admin/automation/status.ts` hiển thị `DISABLED (Non-Custodial Direct Mode)` cho kênh ví sàn khi `Platform Wallet OFF`; bảo toàn `BLOCKED_GOOGLE_ROLES` cấm Admin Google OAuth.
3. Đợt 1.3: Sửa `src/admin/modules/SecurityLogsModule.tsx` gọi bất đồng bộ thật tới `GET /api/admin/security-logs` (quyền `SECURITY_LOGS_FULL`), ánh xạ `snake_case` (`actor_name`, `actor_email`, `target_id`, `ip_address`, `created_at`) sang `camelCase`, nối lọc `severity`/`search`/`page`/`limit` và quốc tế hóa toàn bộ chuỗi tiếng Việt cứng trên toàn tệp (`L53–L170+`) sang đủ 6 locales; tại `functions/services/store_api_service.ts` (`L205–218`) chặn `wcg_sk_*` (`authType === 'STORE_API_KEY'`, kể cả `scope = 'FULL'`) trả `403 INTERACTIVE_SESSION_REQUIRED` khi `method !== 'GET' && method !== 'HEAD'` trên `/api/seller/(sepay|crypto|momo|alipay|webhooks|mcp-endpoint|rotate-key|api-keys)` (và chặn cả `GET` trên `api-keys|rotate-key` theo `seller/api-keys/index.ts#L103`), bảo toàn `GET` chỉ đọc đã che mask (`test_admin_and_user_api_rbac.ts#L1618`); bổ sung ghi `security_logs` cho đổi cổng Seller / giao mã `AUTO_VAULT`; gắn `autoComplete` cho các ô password phụ và sửa lỗi ký tự `▯`/`☒`.
Bắt buộc chạy đủ `npm run test:quiet`, `npm run tsc:ratchet`, `npm run check:i18n`, `npm run check:locale-parity` và kiểm chứng trực quan bằng Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) trước khi báo cáo 6 mục.
```

### Mẫu 4 — Chặng 2: Mở UCP, Markdown for Agents, `/api/mcp/buyer`, `/api/mcp/seller`, Trust Gate & Sandbox

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Phần III — Chặng 2, các Đợt 2.1, 2.2, 2.3) và triển khai với `0` thư viện ngoài, `0` lỗi TS trên mọi file mới:
1. Tạo `functions/routes/agent_protocol_routes.ts` (`/.well-known/ucp`, `/llms.txt`, `Accept: text/markdown` hỗ trợ cả trên `/gian-hang/*`) qua `caches.default` + `getCatalogEpoch(env.DB)`, đặt trước `resolveEdgeGeoLanguageRedirect` và trước `env.ASSETS.fetch` (`_worker.ts` quanh `L3148–3149`), thêm bypass `/.well-known/` và `*/llms.txt` tại `public/sw.js#L51–L59`, gắn bucket `agent_discovery` trong `edge_rate_limit_service.ts`.
2. Tạo 2 endpoint JSON-RPC 2.0 mỏng đăng ký tường minh trong `functions/_worker.ts` phía trước khối catch-all `/api*` `404` (`Endpoint not found`, quanh `L2677–2678`):
   - `POST /api/mcp/buyer` (`wcg_ai_usr_*`): khai báo tường minh scope `'shopping'` trong `resolveUserAiEndpointPolicy` (không để rơi xuống fallback `PUBLIC` L253) và thêm `/^\/api\/mcp\/seller(\/|$)/` vào danh sách `forbidden`.
   - `POST /api/mcp/seller` (`wcg_sk_*`): xác thực và kiểm tra scope (`FULL`/`PRODUCTS`/`CODES`/`ORDERS`/`READ_ONLY`) qua `store_api_service.ts`, luôn lấy `seller_id` từ bản ghi khóa D1.
3. Thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) cho `mcp_eligible` (mặc định `0`), `mcp_quarantined_until` trên `sellers`, bổ sung `reputation_score` tường minh ở 2 chỗ tạo Official Store (`d1_service.ts` L2374, `escrow_service.ts` L84), xét duyệt `mcp_eligible = 1`, cài Soft-Quarantine ghi `security_logs`, và mở chế độ Sandbox (`X-Mall-Mode: sandbox`) cô lập `sbx_*`.
Viết test trên `createProdSchemaD1Harness()`, chạy đủ `npm run test:quiet` và báo cáo chuẩn 6 mục.
```

### Mẫu 5 — Chặng 3: Thanh toán P2P Non-Custodial `X402_DIRECT` & WebMCP

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Phần III — Chặng 3, Đợt 3.1 & 3.2) và triển khai:
1. Mở rộng `CryptoGatewayProvider` trong `seller_crypto_service.ts` (L24) thêm `'X402_DIRECT'`; thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) thêm `x402_wallet_address`, `x402_network` (`BASE_USDC` | `ARB_USDC` | `BSC_USDT`) vào `seller_crypto_config` (không bắt buộc `api_key_encrypted`/`ipn_secret_encrypted` cho `X402_DIRECT`, xóa secret cũ khi đổi provider theo `ISSUE-426`) và tạo unique index `(pay_currency, tx_hash)` trên `seller_crypto_transactions` (tách riêng sau `ALTER TABLE` theo `ISSUE-410`).
2. Tạo allowlist `ALLOWED_X402_RPC_HOSTS` kiểm qua `ssrf_service.ts` (`redirect: 'manual'`, timeout `4-6s`); trả HTTP `402` trỏ thẳng ví `gateway_payee_seller_id` theo trần FX Spread `ISSUE-426`; trả `202 CONFIRMING_ONCHAIN` (`Retry-After: 3`) nếu chưa đủ confirm; khi finality khớp địa chỉ & số tiền thì khóa chống replay trong `db.batch()` có rào `json('{"bad_invariant')` + bắt `|malformed JSON` và gọi `settleDirectGatewayOrders` nhả mã nguyên tử.
3. Tích hợp `WebMCP` trên Storefront, ẩn popup chào mừng cho agent tự động, thêm `min_seller_trust_score` cho `wcg_ai_usr_*` và ngành hàng `agent_consumables`; khai báo đủ 6 ngôn ngữ trong `src/locales/*.json`.
Viết test chống replay `tx_hash` trên `createProdSchemaD1Harness()`, chạy đủ `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng trực quan Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) và báo cáo chuẩn 6 mục.
```

### Mẫu 6A — Đợt 4.1: Per-Shop MCP Server (`POST /api/mcp/stores/:slug` & `/gian-hang/:slug/llms.txt`)

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 4 — Đợt 4.1) và triển khai cổng MCP riêng cho từng gian hàng đạt chuẩn:
1. Mở `POST /api/mcp/stores/:slug` (trước khối catch-all `/api*` `404` quanh `_worker.ts#L2677–2678`) cùng `GET /stores/:slug/llms.txt` và alias mặt tiền `GET /gian-hang/:slug/llms.txt` (trước `env.ASSETS.fetch` quanh `_worker.ts#L3148–3149`, đã bypass ở `public/sw.js#L51–L59`): chỉ phục vụ khi `mcp_eligible = 1 AND status = 'ACTIVE' AND COALESCE(fraud_banned,0) = 0 AND is_vacation = 0` (khớp `stores/[slug]/index.ts` L82, ngược lại trả `403 SHOP_MCP_NOT_ELIGIBLE`); miễn trừ mọi đường dẫn kết thúc bằng `/llms.txt` khỏi `resolveEdgeGeoLanguageRedirect`.
2. Ép cứng `WHERE seller_id = scopedSeller.id` cho mọi tool, lọc chuỗi mô tả chống Indirect Prompt Injection, cache hồ sơ theo `(slug, catalogEpoch)` trên `caches.default` (kèm negative-cache `404` 60s cho slug rác) và khai báo scope `'shopping'` tường minh trong `resolveUserAiEndpointPolicy`.
Viết test cô lập chéo shop trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet` và báo cáo chuẩn 6 mục.
```

### Mẫu 6B — Đợt 4.2: Pre-Delivery Liveness Hook (CAS Lock) & Biên lai ký số ECDSA P-256

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 4 — Đợt 4.2) và triển khai kiểm tra mã sống trước khi giao + biên lai ký số:
1. Trong `settleDirectGatewayOrders` (`seller_gateway_shared.ts`), khóa tạm mã bằng CAS nguyên tử (`status = 'RESERVED'` gắn `order_id`) TRƯỚC khi gọi Liveness Hook HTTPS (`ssrf_service.ts`, `redirect: 'manual'`, ký HMAC, chỉ gửi `code_id` + `code_hash`, không gửi mã thô, tối đa 3 lần x `1500ms`). Nếu trả `{"alive": false}` hợp lệ thì cập nhật `status = 'RECALLED', recalled_at = nowIso` và khóa CAS mã kế tiếp; nếu timeout vẫn giao mã kèm `UNVERIFIED_TIMEOUT`; nếu 3 mã liên tiếp hỏng làm rỗng kho sau thu tiền thì kích hoạt Soft-Quarantine shop.
2. Tạo dịch vụ ký biên lai chuẩn **ECDSA P-256 (SHA-256)** bằng Web Crypto API (`RECEIPT_SIGNING_PRIVATE_KEY`, kèm `kid`) và mở `GET /.well-known/mall-receipt-pubkey.json` (trước `env.ASSETS.fetch` và bypass tại `public/sw.js#L51–L59`).
Viết test đủ 4 kịch bản trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet` và báo cáo 6 mục.
```

### Mẫu 6C — Đợt 4.3: Đấu thầu ngược tức thì dưới 50ms (Standing Sealed-Floor Auto-RFQ)

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 4 — Đợt 4.3) và triển khai cơ chế Auto-RFQ 0-polling dựa trên `digital_offer_service.ts`:
1. Thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) bổ sung `rfq_enabled INTEGER DEFAULT 0`, `rfq_floor_price_core INTEGER`, `rfq_min_qty INTEGER DEFAULT 1` trên `seller_products` và mở tool cài khung giá thầu ngầm trong `POST /api/mcp/seller`.
2. Mở tool `submit_buy_intent` trong `POST /api/mcp/buyer`: khớp tức thì trên tập `digital_offer_links` / `digital_catalog_items` (khử trùng `source_inventory_key`, lọc `mcp_eligible = 1`, `sellers.status = 'ACTIVE'` và `IN_STOCK >= qty`), định giá Vickrey không lộ `rfq_floor_price_core`, trả `quote_token` ký HMAC sống 120s và chỉ khóa tồn kho khi tạo đơn thật cho 1 shop thắng thầu.
Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet` và báo cáo 6 mục.
```

### Mẫu 6D — Đợt 4.4: Cho AI thuê tài nguyên số theo giờ (`PREPAID_HOURLY_AGENT`)

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 4 — Đợt 4.4) và mở rộng `billing_service.ts` hỗ trợ thuê tài nguyên số theo giờ (`billing_interval_hours < 24`):
1. Sửa đủ cả 4 vị trí kẹp `grace_minutes` trong `billing_service.ts` (`L703`, `L1346`, `L2123`, `L2184`) từ `|| 60` sang `?? 60`, cho phép `graceMinutes = 0` khi `mode === 'PREPAID_CYCLE' && intervalHours < 24` (cấm `POSTPAID_DAILY` cho gói `< 24h`); nới cả `L2126` lẫn `L1325` (`runBillingSweep`) chấp nhận shop có Direct SePay HOẶC `X402_DIRECT` đang hoạt động, và nối cầu gia hạn kỳ #2+ cho `X402_DIRECT` tại `L785`.
2. Khi `billing_interval_hours < 24`, bắt buộc `delivery_mode` là `'WEBHOOK'` hoặc `'REMOTE_MCP'` (cấm `'INVENTORY'`), định nghĩa `agent.provision` (mang `expires_at`) và `agent.revoke` trên `supplier_connector_service.ts`, gộp giờ tối thiểu `>= 10.000 VND` nếu qua SePay/MoMo/Alipay.
Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet` và báo cáo chuẩn 6 mục.
```

### Mẫu 7A — Đợt 4.5 (Backend): Dựng Cầu Nối Seller Remote MCP (`supplier_connector_service.ts`)

```text
Đảm bảo working tree sạch (`DIRTY_FILES=0`). Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 4 — Đợt 4.5) và triển khai tầng Backend với `0` thư viện ngoài, `0` lỗi TypeScript mới:
1. Thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) cho `seller_mcp_endpoints` (1 cột `secret_encrypted`) và `seller_mcp_call_logs` (KHÔNG đặt UNIQUE trên `idempotency_key`, tách riêng `CREATE UNIQUE INDEX` theo `ISSUE-410`).
2. Mở rộng `delivery_mode` thêm `'REMOTE_MCP'` (`seller/products/index.ts` L238, `[id].ts` L478, song hành với `'WEBHOOK'` ở gói thuê giờ `< 24h`); bắt buộc `seller_products.sku` không rỗng và duy nhất trong cùng `seller_id`.
3. Tạo `functions/services/seller_remote_mcp_service.ts` tái sử dụng `encryptSupplierSecret`/`decryptSupplierSecret` và `validateOutboundHttpsUrlWithDns`: khóa cứng chỉ cổng `443` (chặn `8443`), chặn domain sàn (`*.pages.dev`, `codegame.shop`), `redirect: 'manual'`, timeout `4500ms`, trần stream `64 KB`; ký HMAC-SHA256 chuỗi 4 thành phần `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}` cho 5 tool cố định, Circuit Breaker mở `CIRCUIT_OPEN` 5 phút sau 5 lỗi liên tiếp.
4. Trong `settleDirectGatewayOrders`, chạy đúng 2 pha (Pha 1 khóa CAS đơn `'PAID'` + `pending_manual_code = 1` trong D1 trước; Pha 2 gọi `mall_provision_item`, nếu timeout giữ nguyên đơn `PAID` để retry/giao bù an toàn). Mở API cấu hình Seller trong `seller_portal_routes.ts` tuân thủ `ISSUE-424`.
Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet` xanh toàn bộ rồi báo cáo gọn 6 mục.
```

### Mẫu 7B — Đợt 4.5 (Seller Portal UI): Xuất File Mẫu v2.0.1 (`/templates/*`) & Nhúng UI Giữ Nguyên 17 Tab

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 4 — Đợt 4.5) và triển khai giao diện Kênh Người Bán cho Remote MCP:
1. Đặt nguyên bản file mẫu `v2.0.1` trong tài liệu tại `public/templates/seller-mcp-starter.mjs` (đủ `shop_products` với cột `mode`, `INSERT OR REPLACE INTO shop_leases`, rollback nguyên tử khi `quantity >= 2`, dùng `import("node:" + name)`, chạy `node --check public/templates/seller-mcp-starter.mjs`), thêm `"/templates/*"` vào `exclude` của `public/_routes.json` VÀ gắn `Content-Disposition: attachment` cho `/templates/*` trong `public/_headers` (0 lượt gọi `_worker.ts`).
2. Nhúng khung cấu hình "Kết nối Kho & Cấp phát qua Remote MCP" vào bên trong tab Tích hợp / Webhooks / API hiện có của Seller Portal (GIỮ NGUYÊN `ALL_SELLER_TABS.length === 17`), khai báo đủ chuỗi dịch cho cả 6 ngôn ngữ trong `src/locales/*.json` (`0` lỗi `check:i18n`, `0` lỗi TS mới).
Chạy `npm run test:quiet` (xác nhận `test_seller_portal_standalone.ts` PASS), `npm run check:i18n`, `npm run check:locale-parity`, kiểm tra ngân sách `dist/_worker.js` và kiểm chứng trực quan bằng Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) trước khi báo cáo gọn 6 mục.
```

### Mẫu 8A — Đợt 5.1: Giao Tệp Số Qua Cloudflare R2 + Signed URL 15 Phút + Quản Lý Phiên Bản (Tuân Thủ Rule 15)

```text
Đảm bảo `DIRTY_FILES=0`. Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 5 — Đợt 5.1) và triển khai phân phối tệp sản phẩm số qua optional binding gốc `env.DIGITAL_ASSETS_BUCKET` (`R2Bucket`, `0` thư viện `@aws-sdk`, `0` lỗi TS mới, tuân thủ nghiêm ngặt **Rule 15** không tự bật R2 Billing trên `wrangler.toml`/Production khi chưa được xác nhận):
1. Thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) tạo `seller_product_releases` và `digital_file_grants` (`ISSUE-410`); mở rộng `delivery_mode` thêm `'R2_FILE'` tại `seller/products/index.ts#L233–240` và `products/[id].ts#L79–85`.
2. Tạo `functions/services/r2_digital_delivery_service.ts` tuân thủ `ISSUE-424` (kiểm tra Auth/RBAC `401/403` TRƯỚC khi trả `503` nếu chưa gắn `DIGITAL_ASSETS_BUCKET`), đặt các sub-route `/api/seller/products/:id/releases*` phía trước nhánh `/api/seller/products/:id` trong `functions/routes/seller_portal_routes.ts` (`L110–L143`), đặt `GET /api/downloads/:grantId` phía trước khối catch-all `/api*` `404` trong `functions/_worker.ts` (quanh `L2677–2678`), stream upload qua `request.body.tee()` + `computeStreamSha256Hex` (`crypto.DigestStream` trên Workers, fallback `import('node:' + 'crypto')` trên Node v24 `tsx`), chặn đuôi thực thi nguy hiểm (`.exe, .bat, .cmd, .msi, .dll, .scr, .ps1, .vbs, .jar`), nối cấp `digital_file_grants` vào `seller_gateway_shared.ts`, mở Signed URL HMAC-SHA256 hạn 15 phút tăng `download_count` bằng CAS + stream `r2Object.body` (`Cache-Control: private, no-store`).
3. Nhúng UI quản lý phiên bản tệp R2 vào form sản phẩm Seller Portal (giữ nguyên `ALL_SELLER_TABS.length === 17`) và dịch đủ 6 ngôn ngữ trong `src/locales/*.json`.
Viết test với mock `R2Bucket` trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) và báo cáo 6 mục.
```

### Mẫu 8B — Đợt 5.2: Metadata Giấy Phép, Snapshot Hợp Đồng Đơn Hàng & Đồng Hồ SLA Trên `seller_disputes`

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 5 — Đợt 5.2) và triển khai:
1. Thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) bổ sung `license_type`, `artifact_format`, `refund_policy_code`, `compatibility_tags_json` (KHÔNG thêm trùng `warranty_hours`), `sellers.seller_kyc_tier`, cột `contract_snapshot_json` trên `seller_orders`, mở rộng trực tiếp `ALTER TABLE seller_disputes` (KHÔNG tạo bảng trùng `order_disputes`) thêm `seller_sla_deadline_at` (`created_at + 24h`), `sla_breached_at`, `evidence_json`, `resolution_action`, và bảng `ip_copyright_reports`.
2. Sửa `seller_gateway_shared.ts#L606` từ `|| 48` sang `?? 24` để bảo toàn đúng `warranty_hours = 0`, và cập nhật `functions/api/seller-orders/[id]/dispute.ts#L80–88` đọc `warranty_hours` từ `contract_snapshot_json` (fallback đơn cũ). Tuân thủ quy tắc **Non-Custodial không tự trừ ví sàn**: mở 2 nút xử lý nhanh 1 chạm cho Seller (*Đổi mã/tệp mới* và *Xác nhận đã hoàn tiền trực tiếp kèm bằng chứng vào `evidence_json`*); quá hạn SLA 24h đánh dấu `SLA_BREACHED`, ghi `sla_breached_at`, phạt uy tín + nối vào Soft-Quarantine; dịch đủ 6 ngôn ngữ trong `src/locales/*.json`.
Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) và báo cáo 6 mục.
```

### Mẫu 8C — Đợt 5.3: Tìm Kiếm Ngữ Nghĩa Lai (`@cf/baai/bge-m3` + Vectorize `topK: 24` + D1 RRF) & UI Nhu Cầu 0 Kết Quả (Rule 15)

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 5 — Đợt 5.3) và triển khai tuân thủ **Rule 15** (cả `env.AI` và `env.PRODUCT_VECTOR_INDEX` là optional bindings, không tự bật Billing khi chưa xác nhận, tự fallback `LEXICAL_ONLY` khi thiếu binding):
1. Thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) tạo bảng `zero_result_search_stats` (lọc sạch PII trước khi lưu) và tạo `functions/services/hybrid_search_service.ts`: nhúng sản phẩm `APPROVED` qua `@cf/baai/bge-m3` trong `ctx.waitUntil`; gọi `deleteByIds([productId])` khi sản phẩm xóa/ẩn, khi shop bị khóa `fraud_banned = 1` / `SUSPENDED` hoặc hết hàng dài hạn.
2. Nối trực tiếp vào `GET /api/search` bên trong hàm `handleCustomerExperienceRoutes` (`functions/routes/customer_experience_routes.ts#L349, L402`), truy vấn `PRODUCT_VECTOR_INDEX.query` với `topK: 24` kết hợp từ khóa D1 qua Reciprocal Rank Fusion (`k = 60`), luôn lọc và lấy giá/tồn kho thật từ D1 Read Replica.
3. Mở khung UI "Top nhu cầu khách tìm chưa có hàng" trên cả Seller Portal (giữ nguyên 17 tab) và Admin Console, dịch đủ 6 ngôn ngữ trong `src/locales/*.json`.
Viết test cho cả RRF và fallback `LEXICAL_ONLY`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) và báo cáo 6 mục.
```

### Mẫu 8D — Đợt 5.4: Quản Trị Hành Động Agent 5 Cấp & Cổng Duyệt Con Người (Khớp 100% `user_ai_api_service.ts`)

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 5 — Đợt 5.4) và triển khai:
1. Đối chiếu `schema/d1_prod_schema.sql#L2387–2410` và `functions/services/user_ai_api_service.ts` (`L31–60, L734, L752`): dùng thẳng các cột `daily_spend_limit`, `daily_spent_today`, `daily_spent_date` và 2 khóa JSON sẵn có `wallet_permissions.auto_approve_pay` + `wallet_permissions.per_order_spend_limit` trên `user_ai_api_keys` (TUYỆT ĐỐI KHÔNG tạo các cột trùng `auto_approve_limit_core`, `daily_spend_cap_core` hay `per_order_auto_approve_limit`); thực hiện đủ Bộ 3 Đồng Bộ D1 (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) chỉ thêm duy nhất 1 cột mới `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1` cùng bảng `agent_action_approvals`, đồng thời cộng dồn `daily_spent_today` theo `daily_spent_date` ngay cả cho đơn trực tiếp Non-Custodial (`Platform Wallet OFF`).
2. Mở `/api/user/ai-approvals/*` phía trước khối catch-all `/api*` `404` trong `functions/_worker.ts` (quanh `L2677–2678`), trả `AWAITING_HUMAN_APPROVAL` kèm `approval_url` hạn 15 phút, và thêm `/^\/api\/user\/ai-approvals(\/|$)/` vào danh sách `FORBIDDEN` trong `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L165–180`) để chặn cứng khóa `wcg_ai_usr_*` tự bấm duyệt.
3. Trên `/api/mcp/seller` (`wcg_sk_*`): giữ chặn `403 INTERACTIVE_SESSION_REQUIRED` với đổi tài khoản nhận tiền/ví/bí mật Remote MCP; chuyển lệnh giảm giá sâu `> 30%` hoặc sửa hàng loạt `> 20` sản phẩm/phút sang trạng thái nháp chờ chủ shop duyệt trên UI; dịch đủ 6 ngôn ngữ trong `src/locales/*.json`.
Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) và báo cáo 6 mục.
```

### Mẫu 8E — Đợt 5.5: Sao Lưu D1 Mã Hóa Sang R2 (Kèm Script Diễn Tập Khôi Phục) & Bảng KPI Sàn / AI (Rule 15)

```text
Đọc `docs/MASTER_PLAN_47WEB.md` (Chặng 5 — Đợt 5.5) và triển khai tuân thủ **Rule 15** (optional binding `env.BACKUP_R2_BUCKET`, khóa `env.BACKUP_ENCRYPTION_KEY || env.MARKETPLACE_CODE_KEY`):
1. Tạo `functions/services/d1_backup_service.ts` đọc phân trang con trỏ `500` dòng/lượt, gom xuất phân đoạn `5.000` dòng/tệp `.ndjson.gz.enc` (`CompressionStream('gzip')` + `AES-256-GCM`) lên R2 (`dr-backups/YYYY-MM-DD/`) kèm `manifest.json`, hỗ trợ chạy tách theo `?table=<name>` tránh trần subrequest, dùng đúng bảng `seller_disputes` (không gọi bảng giả `order_disputes`) và cửa sổ 90 ngày cho `security_logs`; tạo `scripts/verify-dr-backup-restore.mjs` kiểm thử khôi phục SQLite local.
2. Mở `GET /api/admin/analytics/ai-marketplace-kpis` phía trước khối catch-all `/api*` `404` trong `functions/_worker.ts` (quanh `L2677–2678`, quyền `DASHBOARD_STATS_FULL`, múi giờ `Asia/Ho_Chi_Minh`), nạp thẻ KPI trên Admin Console qua `React.lazy()`, dịch đủ 6 ngôn ngữ trong `src/locales/*.json`.
Viết test trên `createProdSchemaD1Harness()`, chạy `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, kiểm chứng ngân sách `dist/_worker.js` + Chrome DevTools MCP (`1366x768` & `390x844`, `/` và `/en/`) và báo cáo 6 mục.
```

### Mẫu 9A — Đợt 6.1: Backend Liên Kết Sàn Ngoài (`EXTERNAL_LINK`), Bộ 3 Đồng Bộ D1, Khóa 6 Cửa Giao Dịch & Cổng `/api/out/:productId`

```text
Kiểm tra `git status --short` đảm bảo working tree sạch (`DIRTY_FILES=0`). Đọc `docs/MASTER_PLAN_47WEB.md` (Phần III — Chặng 6; hoặc `docs/PLAN_CH6_EXTERNAL_LINKS.md` nếu có) và triển khai tầng Backend cho tính năng Sản phẩm gắn liên kết sàn ngoài (`EXTERNAL_LINK`) với `0` thư viện npm ngoài, `0` lỗi TypeScript mới:

1. Đọc đúng các điểm chạm thật đã đối chiếu: `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs`, `functions/services/ssrf_service.ts`, `functions/services/scam_risk_service.ts` (`L1963–1982`), `functions/services/gemini_ai_service.ts` (`L1463–1520`), `functions/services/d1_service.ts` (`loadAllStoreProductsD1` cả `L7955–8029` và `L8147–8158`), `functions/services/search_service.ts` (`L217–253`), `functions/routes/customer_experience_routes.ts` (`handleCustomerExperienceRoutes` `L349, L402`), `functions/services/edge_rate_limit_service.ts`, `functions/services/cache_service.ts`, `functions/api/seller/products/index.ts` (`L433`), `functions/api/seller/products/[id].ts` (`L431`), `functions/api/products/index.ts`, `functions/api/products/[id].ts`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/index.ts`, `functions/api/cart/items/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/index.ts` (`L50`), `functions/api/cart/sync.ts`, `functions/api/seller/products/[id]/resell.ts`, `functions/api/seller/deal-hunter/offers.ts`, `functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts` và `functions/_worker.ts`.

2. Thực hiện đủ Bộ 3 Đồng Bộ D1: tạo tệp migration mới đánh số nối tiếp động tại `functions/migrations/0093+_external_link_products.sql` thêm `external_url TEXT`, `external_platform TEXT`, `external_domain TEXT`, `outbound_click_count INTEGER NOT NULL DEFAULT 0` trên `seller_products` (tách riêng `CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status ON seller_products(external_platform, status)` sau `ALTER TABLE` đúng `ISSUE-410`), cập nhật đồng bộ `schema/d1_prod_schema.sql` VÀ đăng ký tường minh cả SQL áp + bước kiểm tra hậu kiểm vào `scripts/verify-and-apply-d1-migrations.mjs`.

3. Tạo `functions/services/external_link_service.ts` (< 8 KB, 0 SDK ngoài):
   - Dùng trực tiếp `isSafeExternalUrl` + `resolveAndValidateHostDns` từ `functions/services/ssrf_service.ts` (ép cứng `https:` và `port === '' || port === '443'`, cấm `username`/`password`, cấm IP trần/localhost, chặn toàn bộ domain thuộc sàn `*.pages.dev`, `codegame.shop`).
   - Quét chống lừa đảo đúng chữ ký 1-object của `scam_risk_service.ts` có bọc guard `PEPPER_SALT`: `if (isPepperSaltConfigured(env)) { const risk = await lookupIdentifierRisk({ db: env.DB, env, idType: 'DOMAIN', rawValue: host }); ... }` — nếu dính domain scam trả `400 SCAM_DOMAIN_BLOCKED` + ghi `security_logs` (không để văng `ScamRiskConfigError` khi môi trường test thiếu `PEPPER_SALT`).
   - Chặn cứng shortlink mù bên thứ 3 (`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl`) trả `400 BLIND_SHORTENER_NOT_ALLOWED`.
   - Khớp chính xác hậu tố hostname (`host === d || host.endsWith('.' + d)`, cấm `.includes()`) cho `SHOPEE`, `AMAZON`, `TIKTOK_SHOP`, `LAZADA`, `TIKI`, `ALIEXPRESS`, `EBAY`, `ETSY`, `GUMROAD`, `LEMON_SQUEEZY`, `STEAM`, `GOOGLE_PLAY`, `APP_STORE` và `OTHER_EXTERNAL`.
   - Với `OFFICIAL_MARKETPLACE_SHORTENERS` (`shp.ee`, `s.shopee.vn`, `vn.shp.ee`, `amzn.to`, `a.co`, `vt.tiktok.com`, `vm.tiktok.com`, `s.lazada.vn`, `lzd.co`, `ti.ki`, `s.click.aliexpress.com`, `a.aliexpress.com`, `ebay.to`, `etsy.me`, `s.team`): kiểm tối đa 3 hop với `redirect: 'manual'`, `AbortSignal.timeout(2500)`, hủy `res.body?.cancel()`. Nếu nhận `Location` trỏ lệch khỏi hệ sinh thái sàn ban đầu hoặc vi phạm SSRF/scam thì chặn `400 SHORTLINK_DESTINATION_MISMATCH`; nếu CDN chặn IP Workers (`403`/`429`/`5xx`/timeout/challenge không có `Location` lạ) thì fallback mềm giữ nguyên link chính chủ. Cho phép inject mock `fetch`/`dnsResolver` trong unit test offline.

4. Cập nhật luồng sản phẩm, kiểm duyệt & khóa đủ 6 cửa giao dịch nội sàn (tuân thủ `ISSUE-424` kiểm Auth/RBAC `401/403` TRƯỚC):
   - Tại `seller/products/index.ts` (`L433`) & `[id].ts` (`L431`) (và `/api/mcp/seller` nếu có): lưu đồng bộ `seller_products.fulfillment_mode = 'EXTERNAL_LINK'`, `seller_products.delivery_type = 'EXTERNAL'` VÀ `seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`, luôn tự tính `external_platform`/`external_domain` ở Server (bỏ qua nhãn từ client), giữ bắt buộc `price_core > 0`, ép `resell_enabled = 0` (và `rfq_enabled = 0` nếu cột tồn tại). Khi Seller đổi một sản phẩm cũ ở `[id].ts#L431` từ `EXTERNAL_LINK` quay về mode giao nội sàn thì xóa sạch `external_url = NULL, external_platform = NULL, external_domain = NULL` đồng thời đặt lại `delivery_type` chuẩn (`'AUTO'`/`'MANUAL'`). Đảm bảo nhánh `GET` của chủ shop trả đủ `external_url`, `external_platform`, `external_domain`, `outbound_click_count` để mở form sửa. Mọi sản phẩm `OTHER_EXTERNAL` hoặc sản phẩm `EXTERNAL_LINK` của shop `TRIAL` bắt buộc vào `status = 'PENDING_REVIEW'` (giới hạn tối đa 5 sản phẩm `EXTERNAL_LINK` trên shop `TRIAL`).
   - Tại `gemini_ai_service.ts` (`L1463`): khi `fulfillment_mode === 'EXTERNAL_LINK'`, miễn trừ `OFF_PLATFORM_LURE` riêng cho việc nhắc tên sàn đích, nhưng VẪN CHẶN CỨNG SĐT/Zalo/Telegram/STK ngân hàng cá nhân trong mô tả.
   - Khóa cứng `EXTERNAL_LINK` tại: `seller-orders/multi.ts` (`409 EXTERNAL_LISTING_REDIRECT_ONLY` kèm `outbound_path`), `seller-orders/index.ts` (`409`), `cart/items/index.ts` (`POST` trả `409`), `cart/items/[id].ts` (`PUT` trả `409`), `cart/sync.ts` + `loadLiveProductsMap` trong `cart/index.ts` (`L50`, lọc bỏ êm các ID `EXTERNAL_LINK` để không làm gãy giỏ hàng còn lại), `seller/products/[id]/resell.ts` (`400 EXTERNAL_LINK_RESELL_FORBIDDEN`), `seller/deal-hunter/offers.ts` (`400`) và Buyer MCP `create_direct_order` (nếu có).
   - Xuất `fulfillment_mode`, `external_platform`, `external_domain` (KHÔNG xuất `external_url` thô vào `/api/sync-lite` để giữ Lean ~49 KB; giữ `stock_quantity = 0` đúng kho thật) ở **cả 2 câu query** (`L7955–8029` và query fallback `L8147–8158`) của `loadAllStoreProductsD1` (`d1_service.ts`), cùng `products/index.ts`, `products/[id].ts`, `stores/[slug]/products.ts`; mở rộng `search_service.ts` (gọi qua `GET /api/search` tại `customer_experience_routes.ts#L402`) tìm kiếm `seller_products` có `UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused,0) = 0 AND sp.deleted_at IS NULL` + lọc `?external_platform=...`.
   - Bổ sung `await bumpCatalogEpoch(env.DB)` vào đủ cả 4 route Admin (`admin/seller-products/[id]/approve.ts`, `reject.ts`, `admin/sellers/[id]/suspend.ts`, `unsuspend.ts`) và khi pause/unpause/delete ở `seller/products/[id].ts`.

5. Mở `GET` & `HEAD /api/out/:productId` trong `functions/_worker.ts` **phía trước khối chốt chặn catch-all `404` cho `/api*` (`Endpoint not found`, quanh `L2677–2678`)** (không nhận `?url=`): chỉ chuyển hướng khi `sp.fulfillment_mode = 'EXTERNAL_LINK' AND UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused,0) = 0 AND sp.deleted_at IS NULL` VÀ `UPPER(s.status) IN ('ACTIVE','TRIAL') AND COALESCE(s.fraud_banned,0) = 0 AND COALESCE(s.is_vacation,0) = 0 AND s.deleted_at IS NULL` (cache qua `caches.default` gắn `catalogEpoch`); áp `edge_rate_limit_service.ts`; chỉ cộng `outbound_click_count` qua `ctx.waitUntil` khi là `GET` thật của người dùng (bỏ qua `HEAD`, header `Purpose/Sec-Purpose: prefetch`, và `User-Agent` bot/preview Telegram/Zalo/Facebook/curl); trả `302` kèm `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

6. Viết bộ test đầy đủ trên `createProdSchemaD1Harness()` kiểm chứng toàn bộ các nhánh trên (bao gồm cả 2 trường hợp có và không có `PEPPER_SALT` với `scam_risk_service.ts`, chặn `shopee.vn.evil.com`/`bit.ly`/cổng `8443`, fallback shortlink `403`, xóa `external_* = NULL` + khôi phục `delivery_type` khi đổi mode ngược lại, khóa `cart/items/*` + lọc êm `cart/sync.ts`, lọc bot prefetch, và cả `approve.ts` lẫn `suspend.ts` cập nhật tức thì `/api/out/:id` nhờ `bumpCatalogEpoch`). Chạy đủ `npm run test:quiet` xanh toàn bộ rồi báo cáo gọn 6 mục.
```

### Mẫu 9B — Đợt 6.2: Giao diện Seller Portal (Giữ nguyên 17 Tab), Mặt tiền Storefront, `dataService.ts` (`snake_case`) & 6 Ngôn ngữ + CDP

```text
Đảm bảo Đợt 6.1 đã PASS sạch và `DIRTY_FILES=0`. Đọc `docs/MASTER_PLAN_47WEB.md` (Phần III — Chặng 6; hoặc `docs/PLAN_CH6_EXTERNAL_LINKS.md` nếu có) và triển khai tầng Frontend + Đa ngôn ngữ cho tính năng Liên kết sàn ngoài (`EXTERNAL_LINK`):

1. Tạo `src/utils/externalLinkClassifier.ts` dùng chung quy tắc khớp hậu tố hostname với `external_link_service.ts` để preview huy hiệu sàn tức thì (`0ms`), và cập nhật `src/services/dataService.ts` (`L3150–3166`):
   - Ánh xạ đầy đủ `fulfillment_mode` / `fulfillmentMode`, `external_platform` / `externalPlatform`, `external_domain` / `externalDomain`, `outbound_click_count` / `outboundClickCount`.
   - Trong `.sort()` (`L3157–3162`), bắt buộc kiểm tra an toàn cả `snake_case` gốc từ `/api/sync-lite` lẫn `camelCase`: `String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'` để luôn xếp sản phẩm `EXTERNAL_LINK` ngang nhóm còn hàng (không bị `undefined` đẩy xuống đáy danh sách dù `stock_quantity === 0`, và không bịa số tồn kho giả).

2. Cập nhật `src/components/seller/SellerProductEditorModal.tsx` (`L137–140`, `L300–332`) và `src/components/seller/SellerCenterView.tsx` (BẮT BUỘC giữ nguyên `ALL_SELLER_TABS.length === 17` để bảo toàn `scripts/tests/test_seller_portal_standalone.ts`):
   - Tại `L137–140` (khởi tạo form khi bấm Sửa sản phẩm cũ): khôi phục đúng mode `'EXTERNAL_LINK'` và nạp lại `external_url` đã lưu của sản phẩm để Seller chỉnh sửa không bị reset nhầm về `'AUTO_VAULT'`.
   - Khi chọn `EXTERNAL_LINK` (`L300–332`), gửi đồng bộ `fulfillment_mode: 'EXTERNAL_LINK'`, `delivery_type: 'EXTERNAL'` và `delivery_mode: 'EXTERNAL_LINK'`, ẩn khung nạp kho mã `AUTO_VAULT`/`INVENTORY` và khóa nút Resell; hiện ô nhập URL `https://...` kèm huy hiệu "Tự động nhận diện: [Tên Sàn] (`domain`)" ở chế độ readonly (báo lỗi ngay nếu dán `http://`, cổng lạ hoặc `bit.ly`/`tinyurl.com`; ghi chú rõ nếu thuộc `OTHER_EXTERNAL` sẽ chờ Admin duyệt); đổi nhãn giá thành "Giá niêm yết tham khảo" (vẫn yêu cầu `> 0`).
   - Hiển thị huy hiệu sàn ngoài + lượt click rời sàn (`outbound_click_count`) trên bảng sản phẩm của Seller.

3. Cập nhật mặt tiền công khai tại `src/components/mall/UniversalMallView.tsx` (`L652`), `src/components/seller/PublicStoreView.tsx` và `src/components/ProductDetailModal.tsx` (`L471–473`) cho mọi khách truy cập không bắt buộc đăng nhập:
   - Luôn xét `fulfillment_mode === 'EXTERNAL_LINK'` ưu tiên cao nhất trước `delivery_type`; hiển thị Huy hiệu Sàn nổi bật (`Shopee`, `Amazon`, `TikTok Shop`, `Lazada`, `Tiki`, `AliExpress`, `Steam`, `Gumroad`... hoặc `Web ngoài`) kèm tên miền đích (`↗ shopee.vn`) thay cho nhãn đếm tồn kho mã số hoặc nhãn giao tự động, tuyệt đối không báo "Hết hàng" khi `stock_quantity === 0`.
   - Thêm dải Chip lọc nhanh theo Nguồn / Sàn (`Tất cả`, `Mua trực tiếp trên sàn`, cùng các sàn ngoài đang thực sự có ít nhất `1` sản phẩm hiển thị — tự ẩn sàn có `0` sản phẩm để gọn đẹp trên Mobile `390x844`).
   - Thay cụm nút Thêm vào giỏ / Mua nội sàn của sản phẩm `EXTERNAL_LINK` bằng nút mở liên kết ngoài (`Mua tại Shopee ↗` / `Xem trên Amazon ↗`...) trỏ tới `/api/out/${product.id}` với `target="_blank" rel="noopener noreferrer nofollow sponsored"` (khách vãng lai bấm mở ngay không bắt đăng nhập). Riêng với `OTHER_EXTERNAL`, bật hộp xác nhận gọn 1 chạm báo rõ tên miền đích trước khi mở tab mới.

4. Khai báo đầy đủ toàn bộ khóa dịch mới vào cả **6 tệp ngôn ngữ** `src/locales/vi.json`, `en.json`, `zh.json`, `th.json`, `lo.json`, `ru.json` (`0` lỗi `npm run check:i18n`, `0` lỗi `npm run check:locale-parity`, `0` lỗi TypeScript mới).

5. Chạy đủ `npm run test:quiet` (xác nhận cả `test_seller_portal_standalone.ts` PASS), `npm run check:i18n`, `npm run check:locale-parity`, kiểm tra ngân sách `dist/_worker.js` (< 8.20 MiB) và kiểm chứng trực quan bằng Chrome DevTools MCP ở cả Desktop `1366x768` & Mobile `390x844` trên `/` (VI) và `/en/` (EN) không có lỗi cắt chữ, lỗi font hay trùng SVG trước khi báo cáo chuẩn 6 mục.
```
