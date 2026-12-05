# Phương Án Thiết Kế & Triển Khai: Hệ Thống Slot Tài Trợ & Đấu Giá Vị Trí Nổi Bật (`Self-Serve Sponsored Slots & Daily Auction`)

> **Trạng thái tài liệu**: Đã chốt toàn bộ 8 nhánh thiết kế qua `/grill-me` ngày `05/12/2026` — **Chờ lệnh triển khai (Chưa can thiệp code hệ thống)**.  
> **Mục tiêu cốt lõi**: Mở nguồn doanh thu thuần biên lợi nhuận ~100% cho Chủ Sàn thông qua cơ chế tự phục vụ (**Mua Ngay Gói Ngày** kết hợp **Đấu Giá Phiên Ngày**) dành cho cả **Gian Hàng Nội Bộ** lẫn **Đối Tác Website Bên Ngoài**, đảm bảo an toàn chống lừa đảo và tuân thủ nghiêm ngặt khung kiến trúc tinh gọn (Rules 6, 8, 9, 10, 12).

---

## 1. Tóm Tắt 8 Quyết Định Thiết Kế Đã Chốt

| # | Hạng mục quyết định | Phương án đã chốt |
|---|---|---|
| **1** | **Khu vực mở bán Slot** | **3 khu vực**: (1) Top Flash Sale Trang Chủ, (2) Top Kệ Ngành Hàng / Kết Quả Tìm Kiếm, (3) Dải Gian Hàng & Đối Tác Nổi Bật *(không mở Hero Banner lớn để giữ tốc độ tải & thẩm mỹ trang chủ)*. |
| **2** | **Định giá & Xếp chỗ** | **Kết hợp Mua Ngay + Đấu Giá**: Gói cố định `1 / 3 / 7 / 30 ngày` (có chiết khấu %) khi còn chỗ trống **VÀ** Đấu giá đặt mức Core/ngày (ai trả cao xếp trên; lấy Top `N` giá thầu cao nhất khi vượt số chỗ). |
| **3** | **Nguồn ví thanh toán** | Hỗ trợ trừ từ **Ví Core cá nhân (`members.balance`)** HOẶC **Số dư doanh thu khả dụng của Shop (`sellers.available_balance_core`)** + **Công tắc Admin bật/tắt** cho phép dùng doanh thu Shop + Công tắc **Tự động gia hạn**. |
| **4** | **Đối tượng tham gia** | Mở cho cả **Gian hàng trong sàn (`INTERNAL_SHOP`)** tại `/seller#/sponsored` **VÀ** **Đối tác Web Ngoài (`EXTERNAL_PARTNER`)** tại cổng riêng `/quang-cao` (`/en/ads`) không cần mở gian hàng. |
| **5** | **Cơ chế chốt đấu giá** | **Đấu giá theo Phiên Ngày tự động**: Tạm giữ (`Escrow Hold`) Core khi đặt thầu → Chốt phiên lấy **Top `N` cao nhất** lên sóng ngày kế tiếp → Người trượt thầu được **mở khóa hoàn trả 100% Core tức thì (`0đ` phí)**; vẫn hiện nút **Mua Ngay** nếu trong ngày còn slot trống. |
| **6** | **Kiểm soát an toàn Web Ngoài** | **Linh hoạt 2 chế độ (có công tắc Admin)**: (1) Quét chống lừa đảo + Admin duyệt tên miền lần đầu (`Domain Allowlist`) hoặc (2) Tự động 100% bằng AI + Scam Shield. Luôn gắn nhãn **`Tài trợ • Web ngoài ↗`** và hiện hộp cảnh báo *"Giao dịch ngoài sàn không thuộc Bảo chứng 168h"* khi mở tab mới. |
| **7** | **Điều kiện, Chống độc quyền & Vi phạm** | Shop nội bộ cần mức `SAFE` & `Điểm Uy Tín >= 60` (Admin chỉnh được ngưỡng + bật/tắt cho `TRIAL`); tối đa **`2` slot/đơn vị/khu vực**; hết kho tạm ẩn thẻ đến khi nạp lại; có công tắc **Duyệt tay / AI tự duyệt / Kết hợp**; vi phạm lừa đảo cắt ngay **0 hoàn tiền**, Admin hủy vận hành thì **hoàn tiền theo ngày còn lại (`Pro-rata`)**. |
| **8** | **Kích cầu & Đo lường hiệu quả** | Admin có nút **"Tặng Slot 0đ"** & **Voucher Quảng Cáo** mồi Shop mới; cổng `/quang-cao` dùng tài khoản thành viên nạp Ví Core đấu giá ngay; thống kê **Lượt xem – Lượt bấm (chống spam F5) – Đơn hàng & Doanh thu chuyển đổi**. |

---

## 2. Sơ Đồ Luồng Nghiệp Vụ Tổng Thể

```mermaid
flowchart TD
    subgraph Actor["Nhà Quảng Cáo (2 Nhóm)"]
        S["Gian Hàng Nội Bộ (/seller#/sponsored)"]
        E["Đối Tác Web Ngoài (/quang-cao)"]
    end

    S -->|"Chọn SP nội bộ / Gian hàng"| Gate["Cổng Kiểm Tra Tư Cách & Chống Lừa Đảo"]
    E -->|"Nhập URL ngoài + Ảnh WebP + Tiêu đề VI/EN"| Gate

    Gate -->|"Quét ScamRisk + Rule Engine + Gemini AI"| Mod{"Chế độ Duyệt (Admin Config)"}
    Mod -->|"AI_AUTO (Sạch >= 90đ)"| Pay["Trừ Ví / Tạm Giữ Core Nguyên Tử"]
    Mod -->|"HYBRID (Web ngoài tên miền mới)"| Queue["Hàng Chờ Admin Duyệt (Có nút AI gợi ý)"]
    Mod -->|"MANUAL_ONLY"| Queue
    Queue -->|"Admin bấm Duyệt"| Pay

    Pay --> Mode{"Loại Mua Slot"}
    Mode -->|"Mua Ngay (Còn chỗ trống trong ngày)"| Live["Lên Sóng Hiển Thị Ngay (ACTIVE)"]
    Mode -->|"Đặt Thầu Phiên Ngày (Escrow Hold)"| Cron["Chốt Phiên Tự Động Hằng Ngày"]

    Cron -->|"Top N giá thầu cao nhất"| Live
    Cron -->|"Trượt thầu"| Refund100["Hoàn Trả 100% Core Tức Thì (0đ phí)"]

    Live --> Guard["Giám Sát Thời Gian Thực"]
    Guard -->|"Hết kho (stock = 0)"| TempHide["Tạm ẩn thẻ, nạp kho tự hiện lại"]
    Guard -->|"Bị gắn cờ BLOCKED / Lừa đảo"| Forfeit["Ngắt 0s & Thu Hồi Không Hoàn Tiền"]
    Guard -->|"Hết hạn + Bật Auto-Renew"| Pay
```

---

## 3. Chi Tiết 3 Khu Vực Hiển Thị & Quy Tắc Trải Nghiệm Người Mua

### 3.1. Khu vực 1 — Top Flash Sale Trang Chủ (`FLASH_SALE_TOP`)
- **Vị trí**: Nằm ở các ô đầu tiên bên trái của khối **Flash Sale Giờ Vàng** trên Trang Chủ (`UniversalMallView.tsx`).
- **Sức chứa mặc định**: Tối đa `4` slot tài trợ đứng đầu (các ô tiếp theo vẫn hiển thị sản phẩm Flash Sale tự nhiên của sàn để đảm bảo tính phong phú).
- **Đối tượng phù hợp**: Gói sản phẩm số giảm giá sâu, thẻ game, tài khoản AI/phần mềm hoặc ưu đãi giới hạn từ Web đối tác.

### 3.2. Khu vực 2 — Top Kệ Ngành Hàng & Kết Quả Tìm Kiếm (`CATEGORY_SEARCH_TOP`)
- **Vị trí**: Ghim tại hàng đầu tiên khi khách lọc theo **Ngành hàng (`industry_id`)** hoặc gõ từ khóa tại thanh tìm kiếm (`/`, `/store`, `/api/search`).
- **Nhắm mục tiêu (`Targeting`)**: Cho phép chọn đúng ngành hàng mục tiêu (ví dụ: *Tài khoản & Phần mềm*, *Thẻ Game*, *Thời trang*, *Tiện ích số*...) để quảng cáo hiển thị đúng tệp khách đang có nhu cầu mua thật.
- **Sức chứa mặc định**: Tối đa `4` slot tài trợ trên mỗi ngành hàng.

### 3.3. Khu vực 3 — Dải Gian Hàng & Đối Tác Nổi Bật (`FEATURED_STORES_STRIP`)
- **Vị trí**: Dải thẻ ngang gọn đẹp nằm ngay trên kệ sản phẩm chính của Trang Chủ (đăng ký vào `HOMEPAGE_SECTIONS_REGISTRY` để Admin có thể bật/tắt hoặc đổi thứ tự lên/xuống tùy ý trong mục *Tùy Chỉnh Hiển Thị Trang Chủ*).
- **Hiển thị**: Logo đại diện (WebP nén `<= 150 KB`), tên Shop / Thương hiệu đối tác, điểm Uy tín (với Shop nội bộ) hoặc nhãn Đối tác đã kiểm duyệt, câu mô tả ngắn 1 dòng và nút mở Gian hàng / Trang đối tác.
- **Sức chứa mặc định**: Tối đa `6` thẻ (hiển thị vừa khít 1 hàng trên màn hình máy tính, cuộn mượt trên di động).

### 3.4. Nhãn Minh Bạch & Hộp Chắn Chuyển Hướng Web Ngoài
1. **Thẻ Sản Phẩm / Shop Nội Bộ**: Gắn huy hiệu nhỏ tinh tế góc thẻ **`Tài trợ`** (`Sponsored`), giữ nguyên toàn bộ luồng Mua Ngay / Giỏ Hàng / Bảo chứng 168 giờ của sàn.
2. **Thẻ Đối Tác Web Ngoài**:
   - Gắn huy hiệu phân biệt rõ màu sắc: **`Tài trợ • Web ngoài ↗`** (`Sponsored • External Site ↗`).
   - Khi người mua bấm vào thẻ: Mở **Modal cảnh báo an toàn 1 chạm** (song ngữ VI/EN) hiển thị rõ tên miền đích (`https://ten-mien-doi-tac.com`) kèm thông báo:
     > *"Bạn đang rời Universal Mall để truy cập website của đối tác quảng cáo bên ngoài. Mọi giao dịch phát sinh ngoài sàn không thuộc phạm vi Bảo chứng 168 giờ của Universal Mall."*
   - Gồm 2 nút: **`Quay lại Sàn`** và **`Tiếp tục mở trang ngoài ↗`** (mở tab mới với `target="_blank" rel="noopener noreferrer nofollow sponsored"`).
   - **Lọc an toàn URL**: Cấm tuyệt đối giao thức khác `https://`, cấm dịch vụ rút gọn link che giấu đích (`bit.ly`, `tinyurl`...), cấm IP nội bộ/private (SSRF Guard).

---

## 4. Cơ Chế Tài Chính, Đấu Giá & Bút Toán Nguyên Tử

### 4.1. Cấu hình nguồn tiền linh hoạt (Nguyên tắc State-Guard-First)
- **Ví 1 — Ví Core Cá Nhân (`members.balance`)**: Luôn khả dụng cho cả Chủ Shop nội bộ và Đối tác Web Ngoài (nạp tự động 24/7 qua VietQR SePay sẵn có).
- **Ví 2 — Số Dư Doanh Thu Khả Dụng Gian Hàng (`sellers.available_balance_core`)**: Chỉ hiện cho Chủ Shop nội bộ khi `allow_seller_revenue_wallet = true` trong Cấu hình Admin:
  - Khi **BẬT**: Chủ shop dùng tiền bán hàng sau 168h mua quảng cáo ngay mà không rút tiền ra khỏi sàn (kích thích tái đầu tư).
  - Khi **TẮT**: Bắt buộc nạp Core mới vào ví cá nhân (tăng dòng tiền mặt nạp ròng cho sàn).
- Mọi thao tác trừ tiền / tạm giữ đều dùng câu lệnh SQL nguyên tử có điều kiện `WHERE balance >= ?` và ghi nhận đầy đủ vào sổ cái (`wallet_transactions` / `seller_ledger`) kèm mã tham chiếu chiến dịch.

### 4.2. Quy tắc Gói Ngày Cố Định (`FIXED_PACKAGE`)
- Bảng gói mặc định (Admin tùy chỉnh giá sàn và % giảm giá cho từng khu vực):
  - **1 Ngày**: `100%` đơn giá ngày (dùng thử nhanh).
  - **3 Ngày**: Giảm `5%`.
  - **7 Ngày**: Giảm `12%`.
  - **30 Ngày**: Giảm `25%`.
- Áp dụng được **Voucher Quảng Cáo (`Ad Voucher`)** do Admin phát hành hoặc **Cấp miễn phí `0 Core` (`ADMIN_FREE_GRANT`)**.

### 4.3. Quy tắc Đấu Giá Phiên Ngày (`DAILY_AUCTION`)
1. **Đặt thầu / Nâng thầu**:
   - Phiên đấu giá ngày `D+1` mở nhận thầu xuyên suốt ngày `D` cho đến giờ chốt sổ (mặc định `23:55` giờ Việt Nam, cấu hình được).
   - Nhà quảng cáo nhập mức `bid_core >= floor_core` (bước giá tối thiểu mặc định `5.000 Core`). Hệ thống xem trước thứ hạng dự kiến hiện tại (ví dụ: *"Mức thầu của bạn đang đứng #2/6 slot"*).
   - Nếu cùng nhà quảng cáo nâng giá thầu của chính mình trong phiên: chỉ tạm giữ thêm phần chênh lệch `new_bid - old_bid`.
2. **Chốt sổ tự động & Mở khóa tiền trượt thầu**:
   - Đúng giờ chốt phiên, Worker lấy các hồ sơ `APPROVED` hợp lệ, áp dụng giới hạn **tối đa `2` slot / nhà quảng cáo / khu vực**, chọn ra **Top `N` mức thầu cao nhất** (nếu bằng giá, ưu tiên người đặt sớm hơn).
   - **Người trúng thầu**: Chuyển bút toán tạm giữ thành `SETTLED` và kích hoạt hiển thị tự động cho ngày `D+1`, xếp thứ tự từ trái qua phải theo mức thầu giảm dần.
   - **Người trượt thầu**: Tự động hoàn trả `100%` số Core đang tạm giữ về đúng ví gốc trong cùng giao dịch `db.batch()`, cộng thông báo trong web.

---

## 5. Thiết Kế Cơ Sở Dữ Liệu D1 Tinh Gọn (5 Bảng Mới)

Dự kiến đóng gói trong 1 file migration duy nhất `functions/migrations/0073_sponsored_slots_and_auctions_v1.sql` (không chạm cấu trúc bảng cũ, không chạy migration trên các endpoint đọc):

1. **`sponsored_zones_config`**: Cấu hình từng khu vực (`zone_id`, `enabled`, `sale_mode` [`FIXED_ONLY` | `AUCTION_ONLY` | `HYBRID_BOTH`], `max_slots`, `max_slots_per_advertiser`, `base_daily_core`, `auction_floor_core`, `min_bid_step_core`, `package_discounts_json`, `updated_at`).
2. **`sponsored_campaigns`**: Hồ sơ chiến dịch quảng cáo của cả Shop nội bộ lẫn Web Ngoài (`id`, `advertiser_type` [`INTERNAL_SHOP` | `EXTERNAL_PARTNER`], `owner_member_id`, `seller_id`, `zone_id`, `target_industry_id`, `product_id`, `ext_title_vi`, `ext_title_en`, `ext_desc_vi`, `ext_desc_en`, `ext_image_url`, `ext_target_url`, `ext_domain`, `purchase_mode` [`FIXED` | `AUCTION` | `ADMIN_GRANT`], `wallet_source`, `daily_rate_core`, `total_paid_core`, `moderation_status` [`PENDING_REVIEW` | `APPROVED` | `REJECTED`], `ai_safety_score`, `ai_review_note`, `status` [`SCHEDULED` | `ACTIVE` | `PAUSED_OOS` | `COMPLETED` | `CANCELLED_REFUNDED` | `FORFEITED_VIOLATION`], `auto_renew`, `starts_at`, `ends_at`, `impressions_count`, `clicks_count`, `attributed_orders_count`, `attributed_revenue_core`).
3. **`sponsored_auction_bids`**: Phiên đấu giá theo ngày & trạng thái tạm giữ Core (`id`, `auction_date`, `zone_id`, `target_industry_id`, `campaign_id`, `owner_member_id`, `seller_id`, `wallet_source`, `bid_amount_core`, `hold_status` [`HELD` | `SETTLED_WIN` | `REFUNDED_OUTBID` | `CANCELLED`], `rank_final`, `created_at`, `settled_at`).
4. **`sponsored_external_domain_allowlist`**: Danh sách tên miền ngoài đã được Admin/AI xác thực (`domain` PRIMARY KEY, `status` [`ALLOWED` | `BLOCKED`], `approved_by`, `note`, `created_at`, `updated_at`).
5. **`sponsored_click_dedup_logs`** & **`sponsored_ad_vouchers`**: Bảng chống spam F5 lượt bấm/lượt xem theo cửa sổ 30 phút (tự dọn các dòng quá 7 ngày để chống phình D1) và bảng mã giảm giá quảng cáo do Admin tạo.

---

## 6. Giao Diện 3 Phân Hệ (Chuẩn Rule 9 Single-Screen & Rule 12 Song Ngữ VI/EN)

### 6.1. Trang Quản Trị Admin (`SponsoredSlotsModule.tsx` — Lazy-Loaded)
Hiển thị trọn vẹn trong 1 màn hình `1366×768` (`table-fixed w-full`, `0px` tràn ngang) với 4 sub-tab gọn gàng:
1. **Tổng Quan & Cấu Hình Cổng**:
   - Thẻ doanh thu Core thu được hôm nay / 7 ngày / 30 ngày.
   - Bảng chỉnh nhanh giá sàn, số lượng slot tối đa, chế độ bán (`Mua Ngay / Đấu Giá / Cả Hai`) cho 3 khu vực.
   - Bộ công tắc quyền lực của Chủ Sàn:
     - Bật/tắt thanh toán bằng **Doanh thu khả dụng Gian hàng**.
     - Chọn chế độ duyệt Shop nội bộ & Web Ngoài: **`Tự động AI` / `Kết hợp (Hybrid)` / `Duyệt tay 100%`**.
     - Bật/tắt cho phép Shop `TRIAL` tham gia & chỉnh ngưỡng **Điểm Uy Tín tối thiểu** (mặc định `60`).
2. **Hàng Chờ Kiểm Duyệt & Đang Chạy**:
   - Duyệt/Từ chối chiến dịch, nút **"AI Thẩm Định Ngay"**, nút **Tạm dừng / Hủy hoàn tiền Pro-rata** hoặc **Thu hồi vi phạm (0 hoàn tiền)**.
3. **Phiên Đấu Giá Hằng Ngày**:
   - Xem bảng xếp hạng đặt thầu hiện tại của ngày kế tiếp, lịch sử chốt phiên và hoàn tiền tự động.
4. **Tặng Slot 0đ & Voucher Quảng Cáo**:
   - Cấp thẳng X ngày lên Top miễn phí cho bất kỳ Shop nào chỉ bằng 2 cú nhấp chuột + Tạo mã giảm giá % phí thuê Slot.

### 6.2. Cổng Gian Hàng (`/seller#/sponsored` & `/en/seller#/sponsored`)
- Màn hình đặt mua siêu nhanh 3 bước trên cùng 1 khung: **(1) Chọn khu vực & ngành hàng → (2) Chọn sản phẩm của Shop + Chọn Gói Ngày hoặc Đặt Giá Thầu → (3) Chọn nguồn Ví Core & Bấm Kích Hoạt**.
- Bảng theo dõi trực quan: Thứ hạng hiển thị hiện tại, thời gian còn lại, công tắc **Tự gia hạn**, số `Lượt xem → Lượt bấm → Đơn hàng chuyển đổi → Doanh thu mang về (ROAS)`.

### 6.3. Cổng Quảng Cáo Đối Tác Web Ngoài (`/quang-cao` & `/en/ads` — Lazy-Loaded)
- Đăng nhập bằng tài khoản thành viên thường, tích hợp sẵn nút **Nạp Core Tự Động (VietQR SePay)**.
- Trình tạo thẻ quảng cáo trực quan có **Xem trước trực tiếp (`Live Card Preview`)** giống hệt lúc lên Trang Chủ (tự động nén ảnh sang WebP `<= 150 KB` ngay trên trình duyệt theo Bước 3 Lean Framework).
- Đặt mua gói ngày hoặc tham gia đấu giá giành slot công khai, minh bạch.

---

## 7. Quy Chuẩn Bảo Mật, Phân Quyền API & Hiệu Năng

- **Rule 8 (Auto-register API Scope)**: Bổ sung quyền `SPONSORED_SLOTS_MANAGE` vào `ALL_API_SCOPES` (`ApiKeysModule.tsx`) và `hasScope()` (`mission_service.ts`) để Chủ Sàn có thể quản lý qua `ADMIN_API_KEY` hoặc AI Agent.
- **Rule 6 (Lean Architecture)**:
  - Dữ liệu Slot đang `ACTIVE` được gộp gọn nhẹ (chỉ chiếu đúng các cột hiển thị cần thiết, không `SELECT *`) vào phản hồi đọc trang chủ để không phát sinh thêm vòng gọi mạng làm chậm LCP.
  - 100% module Admin, tab Seller và trang `/quang-cao` tách chunk `React.lazy()`, giữ `AdminApp.js < 600 KB` và `dist/_worker.js <= 10 MB`.
- **Liên kết tự động với Hệ thống Cảnh báo Lừa đảo**: Hook trực tiếp vào `suspend.ts` (khóa gian hàng) và `scam_risk_service.ts` (khi shop/domain lên `HIGH`/`BLOCKED`) để tự động hạ mọi Slot Tài Trợ liên quan ngay lập tức.

---

## 8. Lộ Trình Triển Khai Đề Xuất (Chia 3 Đợt An Toàn Khi Bắt Đầu Làm)

1. **Đợt 1 — Nền Tảng CSDL, Engine Mua Ngay + Đấu Giá Phiên Ngày & Module Admin**:
   - Tạo Migration `0073`, xây dựng service trừ/tạm giữ/hoàn tiền nguyên tử 2 ví, Cron chốt phiên đấu giá, công cụ Tặng Slot 0đ / Voucher Quảng Cáo, kiểm duyệt AI/Tay và giao diện Admin chuẩn 1 màn hình.
2. **Đợt 2 — Cổng Gian Hàng Nội Bộ (`/seller#/sponsored`) & Hiển Thị 3 Khu Vực Trên Trang Chủ / Tìm Kiếm**:
   - Cho phép các Shop trong sàn tự mua gói / đấu giá, tự ẩn khi hết kho, tự gia hạn, gắn huy hiệu `Tài trợ` trên Flash Sale, Kệ Ngành Hàng/Tìm Kiếm, Dải Gian Hàng Nổi Bật và đo lường chuyển đổi đơn hàng.
3. **Đợt 3 — Cổng Đối Tác Web Ngoài (`/quang-cao`) & Hộp Chắn Chuyển Hướng An Toàn**:
   - Mở cổng tự phục vụ cho khách ngoài sàn tạo thẻ quảng cáo WebP, kiểm duyệt `Domain Allowlist` + AI Scam Shield, gắn nhãn `Tài trợ • Web ngoài ↗` và hộp cảnh báo rời sàn bảo vệ pháp lý 168 giờ.
