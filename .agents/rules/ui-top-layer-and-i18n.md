---
trigger: model_decision
description: Quy chuẩn bắt buộc khi sửa giao diện React/Tailwind (Web Khách, Seller Portal, Admin Portal), hộp thoại <dialog> Top Layer, khôi phục focus, và đa ngôn ngữ VI/EN (check:i18n).
---

# Quy Chuẩn Chuyên Đề 2: Giao Diện Top Layer, Focus, Light/Dark Admin & Đa Ngôn Ngữ

### 1. Native `<dialog>` Top Layer, Popover & Phím `Escape`
- Không đặt `display: flex` trần lên thẻ `<dialog>` (chỉ áp dụng khi `[open]`); không khóa cuộn bằng `position: fixed` trên `body` (dùng `overscroll-behavior: contain`).
- `ToastContainer` dùng `popover="manual"` và tái gọi `showPopover()` khi có sự kiện mở modal Top Layer để thông báo không bị chìm dưới backdrop.
- Mọi overlay quản trị `fixed inset-0` và dropdown trên `AdminTopbar` bắt buộc gắn `useModalEscape`.
- **Khôi phục Focus bất đồng bộ (`ProductDetailModal` / `ProductReviewsSection`)**: Đặt toàn bộ React Hooks (`useEffect`, `useMemo`) phía trên mọi nhánh `return null` sớm (tránh React Error #310). Giữ chờ khôi phục focus cho tới khi vùng bất đồng bộ rời trạng thái `'loading'`, nhưng hủy can thiệp ngay nếu người dùng đã chủ động nhấn `Tab` hoặc click chuột.

### 2. Tương Phản Sáng/Tối Trong Admin & Ngân Sách Chunk (`AdminApp < 600 KB`)
- Biến CSS `--card` / `--background` gốc phục vụ giao diện tối của storefront; do đó mọi component trong `src/admin/` **BẮT BUỘC** dùng cặp lớp tường minh: `bg-white dark:bg-slate-900`, `bg-slate-50 dark:bg-slate-950`, `border-slate-200 dark:border-slate-800`, `text-slate-900 dark:text-white`.
- 100% module Admin tách chunk qua `React.lazy()`, tái sử dụng icon sẵn có ở Sidebar để giữ `AdminApp.js < 600 KB`.
- Trên các bảng dữ liệu: bắt buộc `table-fixed w-full`, tổng độ rộng cột `100%`, không dùng `window.confirm` / `window.prompt` (luôn dùng Modal xác nhận trong ứng dụng).

### 3. Quy Chuẩn Bộ Quét `check-hardcoded-i18n.cjs` & Đồng Bộ Tuyến
- Trong các file thuộc phạm vi quét của `scripts/check-hardcoded-i18n.cjs`, không viết toán tử `isEn ? ... : ...` trực tiếp trong JSX/thuộc tính (dùng `t('...')` hoặc `pickLocaleText(en, vi)` / `language === 'en'`).
- Khi chuyển SPA trong `App.tsx` tới liên kết có `#hash` (như `/dieu-khoan#san-pham-cam-ban`), phải truyền `{ hash }` và phát `HashChangeEvent`.
- Khi kiểm thử chuyển ngôn ngữ từ `/en/...` về tiếng Việt trong cùng phiên trình duyệt có `localStorage`, điều hướng tường minh sang `/vi/...`.
