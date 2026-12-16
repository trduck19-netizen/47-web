# Universal Mall Platform (`universal-commerce-platform`)

Sàn Thương Mại Điện Tử Đa Ngành & Nền Tảng Tiện Ích Số trên **Cloudflare Edge** + **Capacitor Mobile** — hợp nhất Storefront đa ngôn ngữ, Cổng Người Bán (`/seller`) và Admin Console (`/admin`) theo mô hình vận hành **Zero Platform Custody**.

- **Storefront**: `https://universal-mall-shop.pages.dev/` (`/en/`, `/vi/`, `/zh/`, `/th/`, `/lo/`, `/ru/`)
- **Seller Portal**: `https://universal-mall-shop.pages.dev/seller` (`/en/seller`)
- **Admin Console**: `https://admin-universal-mall.pages.dev/admin`

---

## Kiến Trúc Hệ Thống (5 Tầng)

1. **Frontend (`src/`)**
   - Stack: **React `18.3`**, **TypeScript `5.6`**, **Vite `5`**, **Tailwind CSS `3`**.
   - Hỗ trợ **6 ngôn ngữ** (`en`, `vi`, `zh`, `lo`, `th`, `ru`) với `en` mặc định toàn cầu, bộ từ điển nền tại `src/locales/*.json` và **6 gói phân khu nạp lười** tại `src/locales/packs/` (`storefront`, `seller`, `admin-core`, `admin-growth`, `admin-ops`, `admin-ops-b`).
   - Gồm **Storefront** (`src/App.tsx`, `src/utils/appRoutingHelpers.ts`, `src/hooks/*`, `src/components/app/AppSecondaryModals.tsx`, `src/components/mall/*`), **Seller Portal** (`/seller`, `17` tab, `src/components/seller/*`) và **Admin Console** (`/admin`, lazy-loaded dưới `src/admin/modules/`).

2. **Mobile**
   - Đóng gói ứng dụng di động qua **Capacitor `8`** (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`).

3. **Edge API & SSR (`functions/_worker.ts`, `functions/routes/*`, `functions/api/*`, `functions/services/*`)**
   - **Cloudflare Pages Functions** & **Edge Worker** biên dịch bằng `esbuild` thành `dist/_worker.js`.
   - Đảm nhiệm SSR SEO (`hreflang`, JSON-LD, sitemap động), định tuyến Geo-IP (`CF-IPCountry`), Rate Limiting 2 trục, xác thực PBKDF2/JWT/Passkeys, giao thức AI Agent (UCP, `/api/mcp/buyer`, `/api/mcp/seller`, `/api/mcp/stores/:slug`) và điều phối API nghiệp vụ.

4. **Storage & Queues (`schema/`, `wrangler.toml`, `wrangler.queue.toml`, `wrangler.d1-guard.toml`)**
   - **Cloudflare D1 SQLite (`47webdanganh`)**: **`111` migrations** tổng cộng (`functions/migrations/0069..0111` + phần nền `d1_service.ts`) cùng bản chụp DDL chuẩn tại `schema/d1_prod_schema.sql` (SSOT khai báo binding IDs chỉ nằm tại `wrangler.toml`, không lặp lại trong tài liệu Markdown).
   - **Cloudflare KV (`D1_GUARD_KV`)**: Cầu dao D1 Billing Guard bảo vệ hạn mức và chặn flood tại Edge.
   - **Cloudflare Queues (`scam-risk-sync-queue`)**: Hàng đợi đồng bộ điểm rủi ro gian hàng bất đồng bộ qua `workers/scam-sync-worker.ts` (kèm DLQ `scam-risk-sync-dlq`).

5. **Testing & Engineering Guardrails (`scripts/`)**
   - **`117` automated test suites** (`node --import tsx`) thực thi trên C-engine `node:sqlite` đối chiếu trực tiếp `schema/d1_prod_schema.sql`.
   - **10-Gate Clean-Worktree Release Verification** (`scripts/run-release-verification.mjs`) & CI/CD Auto-Rollback (`.github/workflows/ci-deploy-pages.yml`) tích hợp `check:i18n`, `check:hooks`, `check:locale-parity`, `check:lean`, `check:rule10`, `tsc:ratchet`, `check:log-hygiene`, `check:report-integrity` và `check:guardrails`.

---

## Tính Năng Nổi Bật

- **Thanh Toán Trực Tiếp & Universal QR Đa Quốc Gia (Zero Platform Custody)**: Hỗ trợ **VietQR SePay**, **MoMo**, **Crypto** (`NOWPayments` / `Binance Pay` / `OxaPay` / `X402_DIRECT`), **Alipay** và **Universal 4-Engine A2A QR Core** (`LOCAL_EMVCO`, `API_DYNAMIC_QR`, `BALANCE_WEBHOOK`, `SLIP_OCR`) cùng hiển thị cờ quốc gia thanh toán SVG và 10 danh mục sản phẩm số SSOT.
- **Bán Lại Liên Shop Tiền Về Trực Tiếp (`SUPPLIER_DIRECT` / `RESELLER_DIRECT`)**: Đại lý bán lại sản phẩm của nhà cung cấp không cần ký quỹ ví sàn; định tuyến người nhận `gateway_payee_seller_id`, cấp hạn mức tín dụng nguyên tử và đối soát công nợ 2 chiều (`seller_affiliate_settlements`).
- **AI Agent Commerce & Sàn Giá Đa Nền Tảng (MCP / UCP / Deal Hunter)**: Hỗ trợ giao thức MCP cho Buyer/Seller/Shop với giới hạn thiết bị mặc định `1` (tùy chỉnh `1..50`), Agent HITL, Bounty Board và Deal Hunter chống gian lận.
- **Bot Telegram & Discord Từng Gian Hàng**: Kết nối bot & webhook riêng cho từng shop để bán hàng tự động `AUTO_VAULT`, săn nguồn hàng API HTTPS qua `/api/mcp/seller` (2 chế độ tùy chỉnh `APPROVAL_REQUIRED` / `AUTO_PUBLISH`), cảnh báo đơn hàng/tồn kho và vận hành tức thời.
- **Bảo Mật Edge & Song Ngữ Toàn Diện**: PBKDF2-SHA256 (`100.000` vòng + `PASSWORD_PEPPER`), AES-GCM (`MARKETPLACE_CODE_KEY`), Cloudflare Turnstile fail-closed, SSRF 2 lớp và i18n đồng bộ trên 6 ngôn ngữ.

---

## Cài Đặt & Lệnh Phát Triển

### Yêu cầu & Biến môi trường
- **Node.js `>= 20`** và **`npm`**.
- Sao chép [`.env.example`](.env.example) thành `.dev.vars` (Wrangler/Functions) hoặc `.env` (Vite local), sau đó cấu hình bí mật riêng tại máy cá nhân hoặc Cloudflare Dashboard (**tuyệt đối không commit** `.env*`, `.dev.vars*`, ID tài nguyên hay secret lên Git):

```ini
# .dev.vars (placeholder mẫu — KHÔNG ghi secret, API key hoặc resource ID thật vào repository)
JWT_SECRET=<YOUR_SECRET>
PASSWORD_PEPPER=<YOUR_SECRET>
ADMIN_API_KEY=<YOUR_SECRET>
MARKETPLACE_CODE_KEY=<YOUR_SECRET>
```

### Lệnh cài đặt, phát triển & phát hành

```bash
# 1. Cài đặt dependencies
npm install

# 2. Chạy Vite dev server (cổng 3000, proxy /api)
npm run dev

# 3. Chạy toàn bộ 117 automated test suites
npm test

# 4. Build production (i18n + tsc homepage + check:hooks + lean pre/post + Vite + dist/_worker.js)
npm run build

# 5. Triển khai đồng thời cả Storefront và Admin Console qua gói dist đã xác minh
npm run deploy:all
```

### Nhóm lệnh kiểm tra nhanh (Engineering Guardrails)

| Lệnh | Chức năng kiểm tra |
| :--- | :--- |
| `npm run check:i18n` | Phát hiện chuỗi tiếng Việt ghi cứng trong mã nguồn UI (`src/`) |
| `npm run check:hooks` | Quét AST bảo đảm React Hook luôn đứng trước các lệnh `return` sớm |
| `npm run check:locale-parity` | Đối chiếu 100% khóa dịch & `{placeholder}` trên 6 tệp `src/locales/*.json` |
| `npm run check:lean` | Kiểm soát ngân sách media, JS chunks (`AdminApp`) và `_worker.js` |
| `npm run check:rule10` | Quét toàn repo bảo đảm `0` rò rỉ khóa bí mật, token bot và private key |
| `npm run tsc:ratchet` | Cổng TypeScript bánh cóc một chiều & Per-File Diff-Zero (`scripts/tsc-baseline.json`) |
| `npm run check:log-hygiene` | Xác thực `docs/*.log` chuẩn UTF-8 không BOM, không ANSI/đường dẫn nội bộ |
| `npm run check:report-integrity` | Đối soát tính nhất quán số liệu báo cáo phát hành và log kiểm chứng |
| `npm run check:guardrails` | Chạy tổng hợp bộ rào kiểm tra trước commit (`pre-commit-guard.mjs`) |

---

## Hệ Thống Tài Liệu Nội Bộ (SSOT)

Mọi đóng góp mã nguồn, kiểm thử và phát hành cần tuân thủ bộ tài liệu chuẩn hóa tại gốc repository:

- [`AGENTS.md`](AGENTS.md) — Luật lõi bắt buộc cho mọi AI Agent & Developer (Tầng 1 SSOT).
- [`PROJECT_MEMORY.md`](PROJECT_MEMORY.md) — Kiến trúc Sàn Đa Ngành, domain SSOT, D1 schema & nguyên tắc bảo mật.
- [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) — Bảng quy chuẩn bất biến (chuyên đề A–D) và nhật ký 20 ISSUE gần nhất.
- [`GIT_WORKFLOW.md`](GIT_WORKFLOW.md) — Quy trình Git an toàn, chuẩn commit và hướng dẫn khôi phục (`Rollback`).
- [`CHANGELOG.md`](CHANGELOG.md) — 20 đợt thay đổi gần nhất (lịch sử cũ hơn lưu tại [`docs/archive/`](docs/archive/)).
