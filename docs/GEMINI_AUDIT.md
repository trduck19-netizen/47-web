STATUS: IDLE
COMMENT_ID: none
COMMENT_UPDATED_AT: none
COMMENT_URL: none
ISSUE_NUMBER: 2
AUTHOR: none
SYNCED_AT_UTC: none

# Báo Cáo Kiểm Tra Từ Gemini (47-web)

Hiện chưa có báo cáo `[GEMINI_AUDIT_REPORT]` nào đang chờ xử lý.

## Cách kích hoạt đồng bộ từ Gemini về repo
1. Khi GitHub gửi email chốt bản mới từ Issue #2 (`[47-web] Nhật ký phiên bản mới & thông báo tự động`), Gemini hoặc chủ repo phản hồi trực tiếp lên Issue #2 (qua Reply Email hoặc bình luận web) bằng tài khoản chủ sở hữu `trduck19-netizen`.
2. Nội dung phản hồi bắt buộc chứa thẻ `[GEMINI_AUDIT_REPORT]` và mục `DANH SÁCH HẠNG MỤC QUAN TRỌNG CẦN XỬ LÝ`.
3. Workflow `.github/workflows/gemini-audit-sync.yml` sẽ tự động kiểm tra quyền `OWNER` (`trduck19-netizen`), ghi nội dung vào tệp này với trạng thái `STATUS: PENDING_FIX` và commit `[skip ci]`.
4. Ở máy local, chỉ cần gọi Anti **"Xử lý báo cáo Gemini"** để kéo/đồng bộ bản mới nhất (hỗ trợ cả `npm run audit:sync-gemini` không cần `gh` login), sửa triệt để và chuyển trạng thái về `STATUS: FIXED`.
