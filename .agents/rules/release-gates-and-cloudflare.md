---
trigger: model_decision
description: Quy chuẩn bắt buộc khi chạy kiểm chứng phát hành 8 cổng (run-release-verification.mjs), cổng TypeScript Auto-Ratchet, build/deploy Cloudflare Pages & Workers, và trích xuất số liệu báo cáo.
---

# Quy Chuẩn Chuyên Đề 3: 8 Cổng Kiểm Chứng Phát Hành, Clean Worktree & Cloudflare Deploy

### 1. Quy Trình Build-Once & 8 Cổng Kiểm Chứng (`scripts/run-release-verification.mjs`)
- Chạy xác minh trong worktree sạch (`--clean-worktree`), truyền biến môi trường log phụ (như `TRUST_E2E_LOG_PATH`) ra `OUT_DOCS_DIR` để giữ `DIRTY_FILES=0` xuyên suốt cả 8 cổng.
- Khi triển khai lên Cloudflare Pages qua `scripts/deploy-all.mjs`: luôn dùng gói đã kiểm định (`--use-verified-dist dist --manifest .verified-dist-manifest.json`, đặt manifest ngoài `dist/`) và truyền đường dẫn tương đối `dist` không chứa dấu cách cho `cmd.exe`.
- Mọi tệp `.log` trong `docs/` phải đạt chuẩn UTF-8 không BOM (`npm run check:utf8-logs`). Trong hàm Node có `try { return; } finally { ... }`, luôn gán `process.exitCode` trước khi thoát.

### 2. Cổng TypeScript Bánh Cóc Một Chiều (`scripts/tsc-baseline.json`)
- **Pass 1**: `tsconfig.homepage.json` bắt buộc `0` lỗi (`exit 0`).
- **Pass 2 (`tsconfig.json`)**:
  1. Tổng lỗi toàn repo phải `<= maxTotalErrors` trong `scripts/tsc-baseline.json` (và `<= TSC_PASS2_BASELINE_CURRENT`).
  2. **Per-File Diff-Zero**: File tạo mới bắt buộc `0` lỗi; mọi file nằm trong `git diff` cấm tăng số lỗi so với `byFile[file]` trong baseline.
  3. Khi tổng lỗi giảm thấp hơn baseline trên nhánh chính, cập nhật hạ trần một chiều (`--ratchet`).
  4. Khai báo kiểu cho module `.mjs` dưới `moduleResolution: "bundler"` phải dùng đuôi `.d.mts`.

### 3. Phân Tách Quyền Token Cloudflare & Mạng Windows
- Ở máy cục bộ: `CLOUDFLARE_API_TOKEN` trong env chỉ dùng cho `wrangler deploy -c wrangler.queue.toml` / Queues; khi chạy D1 remote hoặc `deploy:all` cho Pages, gỡ biến `CLOUDFLARE_API_TOKEN` trong tiến trình con để dùng phiên Wrangler OAuth (`d1:write` + `pages:write`).
- Mọi script Node gọi `fetch` tới Cloudflare Pages trên Windows bắt buộc gọi `dns.setDefaultResultOrder('ipv4first')` kèm `AbortSignal.timeout(...)` để tránh treo kết nối IPv6.
- Mọi tập lệnh SQL nhiều câu chạy qua Wrangler CLI phải đưa vào file tạm và gọi `wrangler d1 execute --file=...` (tách riêng bước đọc JSON xác minh schema sau khi chạy file).

### 4. Quy Trình Chốt Phiên Bản Mới (`npm run release`)
- Khi người dùng yêu cầu **"chốt bản mới"**, chạy `npm run release -- [patch|minor|major] "Mô tả bản cập nhật"` từ nhánh `main` với working tree sạch hoàn toàn.
- Script tự động tăng `version` trong `package.json` & `package-lock.json`, tạo commit `chore(release): 47-web vX.Y.Z` (**không** gắn `[skip ci]`), tạo annotated tag `vX.Y.Z` và đẩy `main` + tag lên `origin` để kích hoạt `.github/workflows/gemini-release-notify.yml`.
