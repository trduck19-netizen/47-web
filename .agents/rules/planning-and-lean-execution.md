---
trigger: always_on
---

# Quy Chuẩn Lập Kế Hoạch (`/plan`), Kiến Trúc Tinh Gọn & Chốt Trạng Thái (Đồng Bộ Cloud ↔ PC)

> Quy chuẩn này đồng bộ toàn bộ thói quen làm việc trên máy cá nhân sang môi trường Cloud Agent (`GitHub` / `Antigravity Cloud`):

### 1. Ước Lượng Thời Gian & Gợi Ý Tối Ưu Trước Mỗi Đợt Làm Việc
- Trước khi triển khai bất kỳ đợt nhiều bước hoặc bản `/plan` nào, luôn đính kèm 1 khung ngắn gồm:
  1. **Ước lượng thời gian dự kiến** (ví dụ: `3–8 phút`, `10–20 phút`, `25–45 phút`) theo khối lượng thực tế (code, test, build/deploy, kiểm tra trình duyệt).
  2. **Gợi ý tối ưu (nếu hữu ích):** Mức mô hình phù hợp và lệnh bổ trợ (`/grill-me`, `/goal`, `/teamwork`, `/compact`).

### 2. Chuẩn Lập `/plan` Chống Sai Hướng (`Auto-Grill` + 3 Vòng Phản Biện Đa Góc Nhìn)
- **Tự chốt Phương án Đề cử (`Auto-Grill`):** Tự chọn sẵn Phương án Đề cử tối ưu nhất và trình bày thành **Bảng Quyết Định Đã Tự Chốt** ngay đầu kế hoạch — không dừng hỏi câu lặt vặt *(chỉ hỏi người dùng nếu đụng chi phí/Billing, xóa dữ liệu thật, hoặc chính sách kinh doanh nhạy cảm)*.
- **Đủ 6 Mục Chốt Kín:** (1) Tiêu chí xong đo được (`Definition of Done`), (2) Vùng Cấm (`Non-Goals`), (3) Đối chiếu hiện trạng thật (code/Schema DB/live), (4) **3 Vòng Phản Biện Bắt Buộc** (Vòng 1: Kiến trúc, CSDL & Bảo mật; Vòng 2: Người dùng, UI `1366×768` & Mobile, Ca biên; Vòng 3: Chốt chặn hậu vá & `Rollback`), (5) Lát cắt mẫu nhỏ chạy thật sớm (`Vertical Slice`), (6) Ước lượng thời gian + `Rollback`.

### 3. Khung Kiến Trúc Tinh Gọn 6 Bước (`6-Step Lean Architecture`)
1. `CHANGELOG.md <= 20` mục gần nhất (cũ hơn chuyển `docs/archive/`).
2. Lazy-load 100% module Admin (`React.lazy()` + skeleton).
3. WebP First (`icon <= 150 KB`, ảnh thường `<= 350 KB`), không trùng tên khác đuôi.
4. Selective SQL Projection (chỉ `SELECT` cột cần thiết, bật Cache-Control Edge).
5. Tự động kiểm ngân sách (`check-lean-budgets.cjs` pre/post-build).
6. Không nhúng JSON/dữ liệu tĩnh nặng (`> 300 KB`) vào `_worker.js`.

### 4. Chốt Trạng Thái Cuối Phản Hồi
- Kết thúc mọi phản hồi thực thi công việc bằng đúng 1 dòng cuối:
  - `Trạng thái: ĐÃ HOÀN THÀNH`
  - `Trạng thái: CHƯA HOÀN THÀNH — Chờ bạn phản hồi (<lý do>)`
  - `Trạng thái: CHƯA HOÀN THÀNH — Bị chặn/Lỗi (<lý do>)`

### 5. Sổ Kế Hoạch Dùng Chung Trên Git (`docs/SHARED_PLANS.md`)
- Mọi kế hoạch chờ triển khai xuyên nền tảng (Đám mây, PC, thiết bị khác) được lưu tập trung tại [`docs/SHARED_PLANS.md`](../../docs/SHARED_PLANS.md).
- Khi người dùng hỏi về kế hoạch cũ, yêu cầu làm tiếp hoặc triển khai kế hoạch trên **bất kỳ nền tảng/thiết bị nào**: luôn đồng bộ `git pull --ff-only origin main`, đọc `docs/SHARED_PLANS.md` để nắm đủ trạng thái `[ ]`/`[x]` & ràng buộc rồi thực thi đúng lộ trình.
- **Quy tắc riêng khi làm trên máy cá nhân (PC):** Chỉ cập nhật/chỉnh sửa `docs/SHARED_PLANS.md` và đẩy lên Git khi người dùng yêu cầu trực tiếp.
