# Cold-Context Adversarial Review Log — Commit `eff5f21` (`e895b9e..eff5f21`, 09/12/2026)

Toàn bộ chu trình phản biện độc lập ngữ cảnh lạnh (3 vòng, chỉ đọc, `0` chỉnh sửa mã nguồn bởi reviewer) cho đợt **Hậu Kiểm Sau `c03f233` (4 Hạng Mục: `§2 INFO-2` Chuyển Ngôn Ngữ Trong App Mạng Chậm, `§3 INFO-4` Nhật Ký `tsc` Ratchet Theo Commit, `§4 INFO-5` In Trực Tiếp Tổng Log Giám Sát & `§5` Đồng Nhất Theme Sáng Mặc Định Trên 6 Ngôn Ngữ)**:

| Vòng | Phạm Vi Kiểm Toán | Subagent Độc Lập | Kết Quả | Phát Hiện Chính & Trạng Thái Đóng |
| :--- | :--- | :--- | :--- | :--- |
| **Vòng 1** | `09c3c5f` (`e895b9e..09c3c5f`) | `cold-reviewer-post-c03f233-r1` | `FAIL (0 P0 / 1 P1 / 3 P2 / 4 LOW)` | Xác nhận `setLanguage`, `update-tsc-baseline.mjs`, `check-docs-logs-utf8.mjs`, Admin dark mode & `5` bộ test trọng tâm PASS; phát hiện 4 điểm P0–P2 (`0 P0 / 1 P1 / 3 P2`) và 4 điểm LOW (tổng 8 mục): `R1-P1-1` (`App.tsx` chưa cô lập `currentTab === 'seller'` nên sự kiện cross-tab `THEME_UPDATED: 'dark'` đè `<html>` khi Seller Portal khóa `allow_dark_mode === false`), `R1-P2-1` (`syncLanguageFromUrl` xóa `pendingSwitchTimerRef` không đối chiếu danh tính timer làm hủy nhầm `busyCapTimer` của `setLanguage` mới hơn), `R1-P2-2` (`syncLanguageFromUrl` vẫn commit sớm dict chưa nạp ở mốc 8000ms hoặc khi lỗi mạng), `R1-P2-3` (`App.tsx` & `SellerPortalApp.tsx` gọi `persistStorefrontTheme` bên trong hàm cập nhật `setState` không thuần dưới `React.StrictMode`), và `R1-LOW-1..4` (`inBaseline=` thay `new=`, `formatLogPathLabel` cho stdout JSON `--log-file`, xử lý `localStorage.clear()` `ev.key === null`, `aria-busy` trên cả biến thể `pill`/`footer` của `LanguageSelector`). Đã vá 8/8 tại `8f08c1a`. |
| **Vòng 2** | `8f08c1a` (`09c3c5f..8f08c1a`) | `cold-reviewer-post-c03f233-r2` | **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** | Xác nhận đóng sạch 8/8 điểm Vòng 1 (`0` LOW tồn đọng, `0` hồi quy trên Suites `#47`, `#55`, `#61`, `#62`, `#65`, `seller-portal` `47/47`, `post-2460494-ui-polish` `5/5`, `check:i18n`, `check:log-hygiene`, `tsc`). |
| **Vòng 3** | `eff5f21` (`8f08c1a..eff5f21`) | `cold-reviewer-post-c03f233-r3` | **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** | Ký duyệt delta 2 dòng vá CSP `§4(d1)` gỡ `.style.colorScheme` khỏi script inline `index.html` (`test:post-2460494-auth-csp` `19/19 PASS`, `test:post-802e12b` `12/12 PASS`, giữ nguyên anti-FOUC qua `html.light`/`dark` + `<meta name="color-scheme">` + CSS `:root:has(...)`). |

## Tổng Hợp Đếm Máy Toàn Bộ 8 Phát Hiện (`R1`, 8/8 Đã Đóng) & Xác Nhận `SIGN_OFF: PASS` (`R2 → R3`)
- **Tổng phát hiện qua 1 vòng cần khắc phục (`R1`, đếm máy bằng `check-release-report-integrity.mjs --summary`)**: **4 điểm P0–P2 (`0 P0 / 1 P1 / 3 P2`) + 4 điểm LOW = 8 tổng** — **8/8 đã vá sạch trước khi phát hành `eff5f21`**.
- **Vòng 2 (`8f08c1a`) & Vòng 3 (`eff5f21`)**: Chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** với `0` điểm tồn đọng.

## Bảng Theo Dõi Chi Tiết Các Phát Hiện (`R1 → R3`)

| ID | Mức Độ | Tệp:Dòng | Vấn Đề & Bản Vá Đã Xác Minh | Trạng Thái | Vòng |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `R1-P1-1` | `P1` | `src/App.tsx:518-527`, `SellerPortalApp.tsx:137-153` | `App.tsx` chưa cô lập `currentTab === 'seller'`, khiến `THEME_UPDATED: 'dark'` từ tab khác ghi đè `<html>` dù Seller Portal khóa `allow_dark_mode === false`. Đã thêm `if (currentTab === 'seller') return;` ngay sau `if (currentTab === 'admin') return;`. | CLOSED | R1 → R2 |
| `R1-P2-1` | `P2` | `src/context/LanguageContext.tsx:639-656` | `syncLanguageFromUrl` xóa `pendingSwitchTimerRef` không kiểm `=== busyCapTimer`, có thể hủy nhầm timer của `setLanguage` mới hơn. Đã đối chiếu đúng danh tính timer. | CLOSED | R1 → R2 |
| `R1-P2-2` | `P2` | `src/context/LanguageContext.tsx:635-658` | `syncLanguageFromUrl` vẫn commit dict chưa nạp khi timeout 8000ms hoặc lỗi mạng. Đã đồng bộ hoàn toàn cơ chế hoãn commit như `setLanguage` (`if (loadedDict && isLocaleChunkLoaded(nextLang)) commitUrlSync()`). | CLOSED | R1 → R2 |
| `R1-P2-3` | `P2` | `src/App.tsx:529-535`, `SellerPortalApp.tsx:442-449` | Gọi `persistStorefrontTheme(...)` bên trong updater `setIsDarkMode((prev) => ...)` gây phát sự kiện/ghi đúp dưới `React.StrictMode`. Đã dời `persistStorefrontTheme` ra ngoài updater. | CLOSED | R1 → R2 |
| `R1-LOW-1` | `LOW` | `scripts/update-tsc-baseline.mjs:121-125` | Nhãn `new=true` gây hiểu nhầm trên file cũ 0 lỗi. Đã đổi sang `inBaseline=true|false`. | CLOSED | R1 → R2 |
| `R1-LOW-2` | `LOW` | `scripts/update-tsc-baseline.mjs:255` | `writtenLogRel` trong stdout JSON dùng `path.relative` thô. Đã chuẩn hóa qua `formatLogPathLabel(..., 'EXTERNAL_LOG')`. | CLOSED | R1 → R2 |
| `R1-LOW-3` | `LOW` | `src/utils/storefrontTheme.ts:90-99` | Chưa bắt sự kiện `localStorage.clear()` chéo tab (`ev.key === null && ev.newValue === null`). Đã bổ sung nhánh khôi phục theme mặc định. | CLOSED | R1 → R2 |
| `R1-LOW-4` | `LOW` | `src/components/LanguageSelector.tsx:241-274` | Thiếu `aria-busy` ở biến thể `pill`/`footer`. Đã gắn đồng bộ `aria-busy={isSwitchingLocale || undefined}` ở cả 2 biến thể. | CLOSED | R1 → R2 |
