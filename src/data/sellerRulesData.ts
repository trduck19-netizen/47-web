/**
 * Universal Mall — Bilingual Seller & Platform Rules Dataset (8 Sections, VI & EN)
 *
 * Strictly aligned with live Universal Mall operations:
 * - Multi-industry physical (GHTK/GHN/Viettel Post, 168h escrow, 2% fee) + digital AUTO_VAULT (AES-256-GCM, 48h escrow, 5% fee)
 * - Strict Real Inventory Rule (0 stock = OUT OF STOCK), 2-Layer AI Moderation, Inter-Shop Affiliate (max 500% markup)
 * - Direct SePay / MoMo Direct (0% platform fee, direct seller refund obligation), Daily Billing (Trust >= 60)
 * - 4-Level Sanctions, Trust Score (75 initial, 5 tiers, anti-buff 3/30d min 10,000), Scam Risk (4 tiers + EXPIRE appeal)
 * - Continuous 2-Way Video Evidence (6-sided physical unboxing / uninterrupted digital activation recording)
 */

import {
  buildLegalOfflineHtml,
  interpolateLegalTokens,
  type LegalArticle,
  type LegalBrandVars,
  type LegalCmsOverride,
  type LegalDocumentBundle,
  type LegalFaqItem,
  type LegalLang,
  type RawLegalArticleSpec,
  type RawLegalFaqSpec,
} from './legalTypes';

export const DEFAULT_SELLER_RULES_VERSION = 'v2.0';
export const DEFAULT_SELLER_RULES_EFFECTIVE_DATE = '2026-12-05';
export const DEFAULT_SELLER_RULES_UPDATED_VI = 'Tháng 12, 2026';
export const DEFAULT_SELLER_RULES_UPDATED_EN = 'December 2026';

const RAW_IMPORTANT_NOTES_VI: string[] = [
  'Nghiêm cấm chèn số điện thoại, Zalo, Telegram hoặc đường dẫn nhóm riêng vào ảnh bìa/mô tả sản phẩm để lôi kéo giao dịch ngoài sàn né bảo chứng.',
  'Quy tắc Tồn kho Thật: chỉ niêm yết số lượng sẵn có trong kho; kho mã AUTO_VAULT phải nạp đúng định dạng hợp lệ, tuyệt đối không nạp mã rỗng hay trùng lặp.',
  'Bảo chứng mặc định là 48 giờ đối với sản phẩm số và 168 giờ (7 ngày) đối với hàng vật lý; Gian hàng dùng Direct SePay/MoMo (0% phí sàn) chịu trách nhiệm hoàn tiền trực tiếp.',
  'Điểm Uy Tín Gian hàng khởi điểm 75 điểm; vi phạm nghiêm trọng hoặc bị gắn cờ Scam Risk có thể bị đóng băng số dư, hạ hạng hoặc khóa vĩnh viễn.',
];

const RAW_IMPORTANT_NOTES_EN: string[] = [
  'Never insert personal phone numbers, Zalo, Telegram handles, or external group links into product thumbnails/descriptions to steer buyers off-platform.',
  'Strict Real Inventory Rule: list only genuinely available stock; AUTO_VAULT digital stock must be valid and properly formatted—empty or duplicate entries are forbidden.',
  'Default escrow protection is 48 hours for digital goods and 168 hours (7 days) for physical parcels; Direct SePay/MoMo sellers (0% platform fee) bear direct refund liability.',
  'Sellers start at 75 Trust Score points; severe violations or verified Scam Risk flags can trigger balance freezes, tier downgrades, or permanent termination.',
];

const RAW_SELLER_RULES_SPECS: RawLegalArticleSpec[] = [
  {
    index: 1,
    id: 'rules-section-1',
    titleVi: 'Lời mở đầu & Phạm vi áp dụng',
    titleEn: 'Preamble & Scope of Application',
    summaryVi: 'Thiết lập tiêu chuẩn vận hành minh bạch, công bằng và an toàn cho mọi Gian hàng trên {brandName}.',
    summaryEn: 'Transparent, fair, and safe operating standards binding all Sellers on {brandName}.',
    clausesVi: [
      'Quy định Người bán này được ban hành nhằm xây dựng môi trường thương mại điện tử đa ngành minh bạch, bảo vệ quyền lợi hợp pháp của cả Người mua và Gian hàng đối với hàng hóa vật lý, sản phẩm số, tiện ích công nghệ và dịch vụ game có giấy phép trên {brandName}.',
      'Mọi tổ chức, cá nhân đăng ký mở gian hàng hoặc sử dụng Cổng Quản Trị Người Bán (/seller) mặc nhiên cam kết tuân thủ toàn bộ 08 mục trong Quy định này cùng Điều khoản Sử dụng (22 Điều) và Chính sách Bảo mật.',
      'Mọi hành vi gian lận, bán hàng cấm, lôi kéo thanh toán ngoài sàn hoặc cố tình gây thiệt hại cho người dùng đều bị xử lý nghiêm theo thang chế tài 04 cấp độ, bao gồm đóng băng số dư để bồi hoàn và khóa tài khoản vĩnh viễn.',
    ],
    clausesEn: [
      'These Seller Rules establish a transparent multi-industry marketplace protecting both Buyers and Sellers across physical goods, digital products, tech utilities, and licensed gaming services on {brandName}.',
      'Every individual or business registering a store or accessing the Seller Portal (/seller) agrees to comply with all 8 sections herein together with the 22-Article Terms of Service and Privacy Policy.',
      'Fraud, prohibited listings, off-platform payment solicitation, or intentional user harm triggers strict enforcement under our 4-level sanction matrix, up to balance freezes for restitution and permanent bans.',
    ],
  },
  {
    index: 2,
    id: 'rules-section-2',
    highlightTagVi: 'Tồn kho thật & AI 2 lớp',
    highlightTagEn: 'Real Stock & 2-Layer AI',
    titleVi: 'Quy định Đăng tải Sản phẩm, Tồn kho Thật & Kiểm duyệt AI',
    titleEn: 'Product Listing Standards, Real Inventory & AI Moderation',
    summaryVi: 'Phân loại chuẩn ngành hàng, cấm tồn kho ảo, cấm chèn liên hệ ngoài sàn, kiểm duyệt AI 2 lớp và trần Liên Shop 500%.',
    summaryEn: 'Accurate categorization, zero phantom stock, no off-platform contacts, 2-layer AI moderation, and 500% Affiliate cap.',
    clausesVi: [
      'Gian hàng phải chọn đúng ngành hàng (Hàng vật lý, Sản phẩm số, Tiện ích công nghệ, Game bản quyền), đặt tiêu đề trung thực, không spam ký tự đặc biệt hay nhồi nhét từ khóa gây hiểu nhầm.',
      'Mô tả sản phẩm phải nêu rõ quy cách, nguồn gốc, hình thức giao hàng (Giao tự động AUTO_VAULT, giao thủ công hay vận chuyển bưu chính), thời hạn sử dụng, điều kiện bảo hành và giới hạn khu vực/nền tảng (nếu có).',
      'Quy tắc Tồn kho Thật: Gian hàng chỉ được niêm yết đúng số lượng sẵn sàng bàn giao. Khi tồn kho thật bằng 0, sản phẩm bắt buộc hiển thị trạng thái HẾT HÀNG; nghiêm cấm tạo tồn kho ảo hoặc đăng bán lặp trùng nhiều tin giống hệt nhau để chiếm vị trí hiển thị.',
      'Cấm tuyệt đối chèn số điện thoại cá nhân, Zalo, Telegram, liên kết nhóm chat ngoài sàn hoặc mã QR cá nhân vào ảnh sản phẩm/mô tả nhằm điều hướng khách hàng thanh toán ngoài hệ thống bảo chứng.',
      'Mọi tin đăng mới hoặc cập nhật đều đi qua hệ thống kiểm duyệt tự động AI 2 lớp (Lớp 1 kiểm tra bộ lọc quy tắc & từ khóa cấm; Lớp 2 đánh giá ngữ cảnh bằng mô hình ngôn ngữ). Tin bị gắn cờ vi phạm sẽ tạm ẩn chờ Quản trị viên xét duyệt.',
      'Đối với tính năng Liên Shop bán lại (Inter-Shop Affiliate) và Kết nối Nhà cung cấp API ngoài: Gian hàng phải tuân thủ quy trình phê duyệt, không đặt biên độ tăng giá vượt trần mặc định 500%, chấp nhận cơ chế tự động tạm dừng khi giá gốc tăng gây bán lỗ và tuân thủ giới hạn tần suất API (600 yêu cầu/phút/khóa).',
    ],
    clausesEn: [
      'Sellers must place each listing in the accurate industry category (Physical Goods, Digital Products, Tech Utilities, Licensed Games) with honest titles free of clickbait, excessive symbols, or keyword spam.',
      'Product descriptions must clearly state specifications, origin, delivery method (AUTO_VAULT instant delivery, manual delivery, or courier shipping), validity period, warranty scope, and any platform/regional restrictions.',
      'Strict Real Inventory Rule: Sellers may only list quantities genuinely available to fulfill. When real stock reaches 0, listings must display OUT OF STOCK; phantom stock and duplicate spam listings are strictly prohibited.',
      'Inserting personal phone numbers, Zalo, Telegram handles, external group links, or personal payment QR codes inside product thumbnails or descriptions to bypass escrow is strictly prohibited.',
      'All new or edited listings pass through our automated 2-Layer AI Moderation pipeline (Layer 1 rule & banned-term engine + Layer 2 LLM contextual audit). Flagged listings are held pending administrative review.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain approval where required, observe the default 500% markup cap, accept automatic pause-on-loss safeguards, and stay within API limits (600 req/min/key).',
    ],
  },
  {
    index: 3,
    id: 'rules-section-3',
    highlightTagVi: 'Bảo chứng 48h / 168h',
    highlightTagEn: '48h / 168h Escrow',
    titleVi: 'Quy trình Bàn giao, Vận chuyển & Cơ chế Bảo hành',
    titleEn: 'Fulfillment, Courier Shipping & Warranty Mechanics',
    summaryVi: 'Chuẩn kho mã AUTO_VAULT AES-256-GCM, giao vận GHTK/GHN/Viettel Post và cam kết bảo chứng 48h số / 168h vật lý.',
    summaryEn: 'AES-256-GCM AUTO_VAULT standards, GHTK/GHN/Viettel Post dispatch, and 48h digital / 168h physical escrow terms.',
    clausesVi: [
      'Bàn giao hàng số tự động (AUTO_VAULT): Mọi mã kích hoạt, key bản quyền hoặc thông tin tài khoản nạp lên kho tự động được mã hóa chuẩn AES-256-GCM. Gian hàng chịu trách nhiệm 100% về tính hợp lệ của dữ liệu nạp kho; nghiêm cấm nạp dòng rỗng, mã giả, mã đã sử dụng hoặc sai định dạng.',
      'Bàn giao hàng số thủ công & dịch vụ: Gian hàng phải xử lý và bàn giao đúng khung thời gian đã cam kết trên trang sản phẩm. Nếu trễ hạn không có lý do chính đáng, Người mua có quyền hủy đơn và nhận hoàn tiền toàn phần.',
      'Đóng gói & Vận chuyển hàng vật lý: Gian hàng có nghĩa vụ đóng gói chống sốc phù hợp, in và tạo vận đơn chính xác qua các đơn vị liên kết (GHTK, GHN, Viettel Post) trong hạn xử lý đơn, bảo đảm hàng giao đúng mẫu mã và số lượng.',
      'Thời hạn bảo chứng mặc định trên sàn là 48 giờ đối với sản phẩm số và 168 giờ (7 ngày) đối với hàng hóa vật lý kể từ thời điểm bàn giao/giao thành công. Nếu Gian hàng không công bố chính sách bảo hành dài hơn, mức bảo vệ tối thiểu của sàn sẽ được áp dụng.',
      'Đối với dịch vụ thuê bao dài hạn (tài khoản theo tháng, VPS, gói tiện ích theo chu kỳ): Gian hàng phải bảo hành xuyên suốt thời gian cam kết; nếu xảy ra lỗi không thể khắc phục giữa kỳ, Gian hàng phải đổi mới hoặc hoàn tiền theo tỷ lệ thời gian chưa sử dụng.',
    ],
    clausesEn: [
      'Automated Digital Fulfillment (AUTO_VAULT): Uploaded license keys, giftcodes, and digital credentials are encrypted with AES-256-GCM. Sellers are 100% responsible for uploaded stock integrity—empty lines, fake codes, reused items, or malformed payloads are strictly prohibited.',
      'Manual Digital Delivery & Services: Sellers must fulfill within the stated processing window. Unjustified delays entitle Buyers to cancel and receive a full refund.',
      'Physical Packaging & Shipping: Sellers must package items securely and generate accurate shipping labels through integrated carriers (GHTK, GHN, Viettel Post) within handling deadlines, matching the exact advertised specs and quantities.',
      'Platform default escrow holds apply for 48 hours on digital orders and 168 hours (7 days) on physical deliveries. Where a Seller states no longer warranty, the platform baseline protection applies.',
      'For subscription/fixed-term digital services (monthly plans, VPS, recurring tools), warranty covers the entire purchased duration; unfixable mid-term failures require replacement or pro-rata refund for unused time.',
    ],
  },
  {
    index: 4,
    id: 'rules-section-4',
    titleVi: 'Biểu phí, Cổng thanh toán trực tiếp (SePay/MoMo 0%), Voucher & Rút tiền',
    titleEn: 'Fees, Direct Payment Gateways (SePay/MoMo 0%), Vouchers & Payouts',
    summaryVi: 'Minh bạch phí 5% số / 2% vật lý qua quỹ bảo chứng, 0% phí sàn Direct SePay/MoMo, Daily Billing và ngưỡng duyệt rút 500 {coreUnitName}.',
    summaryEn: 'Transparent 5% digital / 2% physical escrow fees, 0% Direct SePay/MoMo commission, Daily Billing, and 500 {coreUnitName} payout review.',
    clausesVi: [
      'Đối với đơn hàng thanh toán qua Ví {coreUnitName} / quỹ bảo chứng sàn, mức phí dịch vụ tham chiếu công bố trong Cổng Người Bán mặc định là 5% với sản phẩm số và 2% với hàng vật lý. Tiền đơn hàng được tạm giữ ở trạng thái HOLD và tự động giải ngân sang số dư khả dụng khi Người mua xác nhận hoặc hết hạn bảo chứng không có tranh chấp.',
      'Rút tiền Người bán: Gian hàng rút số dư khả dụng về tài khoản ngân hàng chính chủ đã xác minh. Các lệnh rút từ ngưỡng kiểm soát an toàn (mặc định 500 {coreUnitName}) sẽ đi qua bước phê duyệt của Ban Quản Trị để phòng chống rửa tiền và gian lận.',
      'Cổng thanh toán trực tiếp của Gian hàng (DIRECT_SEPAY & MOMO_DIRECT): Gian hàng tự liên kết tài khoản ngân hàng/MoMo để nhận tiền trực tiếp với mức phí hoa hồng sàn mặc định 0% (phí đối tác cổng thanh toán nếu có do Gian hàng tự chịu). Do tiền chuyển thẳng về Gian hàng, Gian hàng có nghĩa vụ hoàn tiền trực tiếp, nhanh chóng nếu đơn lỗi/hủy; hành vi chây ì hoàn tiền sẽ bị trừ Điểm Uy Tín và khóa cổng thanh toán trực tiếp.',
      'Gói Thu phí định kỳ & Trả sau hằng ngày (PREPAID_CYCLE / POSTPAID_DAILY): Gian hàng cấu hình chu kỳ rõ ràng qua Direct SePay. Hệ thống chỉ mở hình thức trả sau cho Người mua có Điểm Uy Tín tối thiểu 60 điểm và tự động gửi cảnh báo hết hạn trước khi tạm ngắt dịch vụ.',
      'Mã giảm giá Gian hàng (Shop Vouchers): Gian hàng tạo và quản lý voucher trong Cổng Người Bán theo chuẩn cộng dồn 2 tầng Shopee-Style (tối đa 01 Freeship + 01 Giảm giá Đơn hàng) và không được nâng giá khống trước khi giảm để lừa dối người mua.',
    ],
    clausesEn: [
      'For standard escrow-protected orders via {coreUnitName} Wallet, reference platform commission published in Seller Center defaults to 5% for digital items and 2% for physical items. Order proceeds remain in HOLD ledger status until buyer confirmation or dispute-free escrow expiry.',
      'Seller Payouts: Sellers withdraw available balances to verified bank accounts in their own name. Payout requests at or above the security threshold (default 500 {coreUnitName}) undergo administrative review for AML and anti-fraud safety.',
      'Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT): Sellers may connect their own SePay bank or MoMo gateway at 0% default platform commission (any gateway provider fee is borne by the Seller). Because funds settle directly to the Seller, the Seller bears direct refund duty for defective/canceled orders; refusing valid refunds triggers Trust Score penalties and gateway revocation.',
      'Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY): Sellers must disclose billing cycles clearly via Direct SePay. Postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated pre-expiry reminders before suspension.',
      'Shop Vouchers: Sellers configure vouchers in Seller Center under Shopee-style 2-tier stacking rules (max 1 Freeship + 1 Order Discount) and must not artificially inflate base prices to fabricate fake discounts.',
    ],
  },
  {
    index: 5,
    id: 'rules-section-5',
    highlightTagVi: 'Không khoan nhượng',
    highlightTagEn: 'Zero Tolerance',
    titleVi: 'Các Hành vi bị Nghiêm cấm đối với Người bán',
    titleEn: 'Strictly Prohibited Seller Conduct',
    summaryVi: 'Cấm bán hàng cấm, bán trùng mã/tài khoản, lôi kéo ngoài sàn, buff đơn ảo/đánh giá 5 sao và cạnh tranh không lành mạnh.',
    summaryEn: 'Zero tolerance for banned items, duplicate code sales, off-platform steering, review/trust buffing, and competitor defamation.',
    clausesVi: [
      'Nghiêm cấm tuyệt đối niêm yết, quảng cáo hoặc giao dịch bất kỳ hàng hóa, tài khoản, dữ liệu hay công cụ nào thuộc danh mục Sản phẩm cấm bán tại Điều 09 Điều khoản Sử dụng (/dieu-khoan#san-pham-cam-ban), bao gồm: dữ liệu cá nhân (CCCD/PII), tài khoản ngân hàng/ví điện tử của người khác (Điều 291 BLHS), mã độc/công cụ tấn công mạng, phần mềm crack, hàng giả và dịch vụ game không có giấy phép.',
      'Nghiêm cấm bán trùng một mã code, key bản quyền hoặc tài khoản cá nhân cho nhiều Người mua khác nhau (trừ trường hợp ghi minh bạch ngay trên tiêu đề & mô tả là gói "Dùng chung / Shared" và được phép theo quy định).',
      'Nghiêm cấm bán tài khoản đã bị khóa, sai thông số công bố hoặc cố tình thu hồi lại tài khoản (back account) sau khi đã bàn giao cho Người mua.',
      'Nghiêm cấm lôi kéo, dụ dỗ hoặc ép Người mua thanh toán ngoài hệ thống (chuyển khoản riêng không khai báo) cho các đơn hàng thương mại tiêu chuẩn nhằm né cơ chế bảo chứng và đối soát của sàn.',
      'Nghiêm cấm tự tạo tài khoản phụ để đặt đơn ảo, đẩy lượt bán, tự đánh giá 5 sao ("buff feedback") hoặc cố tình tạo giao dịch vòng tròn để tăng Điểm Uy Tín gian lận.',
      'Nghiêm cấm đặt đơn phá hoại, để lại đánh giá xấu vô căn cứ hoặc bôi nhọ danh dự các Gian hàng đối thủ trên nền tảng.',
    ],
    clausesEn: [
      'Listing, advertising, or trading any item under Prohibited Goods in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban) is strictly forbidden—including personal data/PII/national IDs, third-party bank/e-wallet accounts (Penal Code Art. 291), malware/cyberattack tools, cracked software, counterfeits, and unlicensed gaming services.',
      'Selling the exact same license key, giftcode, or private account to multiple Buyers is strictly prohibited unless explicitly labeled as a "Shared" plan in both title and description where lawful.',
      'Selling pre-locked, misdescribed, or subsequently reclaimed ("pulled back") accounts after delivery is strictly prohibited.',
      'Soliciting or pressuring Buyers to pay outside the platform for standard marketplace orders to bypass escrow and audit trails is strictly prohibited.',
      'Creating sockpuppet accounts for self-purchasing, fake sales inflation, fake 5-star reviews ("review buffing"), or circular wash-trading to inflate Trust Scores is strictly prohibited.',
      'Placing sabotage orders, posting fabricated negative reviews, or defaming competing stores on the platform is strictly prohibited.',
    ],
  },
  {
    index: 6,
    id: 'rules-section-6',
    titleVi: 'Hệ thống Xử phạt & Chế tài 04 Cấp độ',
    titleEn: 'Four-Level Violation & Sanction Framework',
    summaryVi: 'Thang xử lý minh bạch từ Cấp 1 Cảnh cáo đến Cấp 4 Khóa vĩnh viễn, trích số dư bồi hoàn và ghi nhận Scam Risk.',
    summaryEn: 'Graduated enforcement from Level 1 Warning to Level 4 Permanent Ban, victim restitution, and Scam Risk listing.',
    clausesVi: [
      'Cấp 1 — Cảnh cáo & Nhắc nhở: Áp dụng cho sai danh mục, đăng lặp tin trùng, chậm phản hồi tin nhắn hoặc trễ bàn giao lần đầu. Chế tài: gỡ bỏ tin đăng vi phạm, gửi cảnh báo hệ thống và hạn chế tạo sản phẩm mới trong 03 ngày.',
      'Cấp 2 — Hạn chế quyền bán & Trừ uy tín: Áp dụng cho buff đánh giá lần đầu, từ chối bảo hành khi Người mua có bằng chứng hợp lệ, nâng giá ảo tạo voucher giả hoặc sử dụng ngôn từ xúc phạm khách hàng/Quản trị viên. Chế tài: tạm ngưng quyền đăng bán 07–14 ngày, khấu trừ Điểm Uy Tín và gỡ bỏ toàn bộ đánh giá gian lận.',
      'Cấp 3 — Tạm khóa Gian hàng & Đóng băng số dư: Áp dụng khi có dấu hiệu gian lận có hệ thống, bán mã lỗi/trùng hàng loạt, cố tình chèo kéo giao dịch ngoài sàn hoặc chây ì hoàn tiền đơn Direct SePay/MoMo. Chế tài: khóa gian hàng 30 ngày (hoặc đến khi xử lý dứt điểm mọi tranh chấp), khóa cổng thanh toán trực tiếp và đóng băng toàn bộ số dư ví để đối soát bồi thường.',
      'Cấp 4 — Khóa vĩnh viễn & Tịch thu bồi hoàn: Áp dụng cho hành vi lừa đảo chiếm đoạt tài sản, bán hàng thuộc danh mục cấm (mã độc, PII, tài khoản ngân hàng, hàng quốc cấm), cố tình thu hồi tài khoản đã bán hoặc tái phạm Cấp 3. Chế tài: khóa vĩnh viễn toàn bộ tài khoản liên kết (cùng IP, thiết bị hoặc tài khoản ngân hàng), ghi nhận định danh băm vào hệ thống cảnh báo Scam Risk, trích số dư bị đóng băng bồi hoàn cho nạn nhân và cung cấp hồ sơ cho cơ quan chức năng khi có yêu cầu.',
    ],
    clausesEn: [
      'Level 1 — Warning: Misplaced categories, duplicate spam listings, slow customer response, or first-time delivery delay. Penalty: listing removal, formal warning, and 3-day new-listing cooldown.',
      'Level 2 — Selling Restriction & Trust Deduction: First-offense review manipulation, refusing valid warranty despite clear buyer proof, fake discount inflation, or abusive conduct toward Buyers/Staff. Penalty: 7–14 day selling suspension, Trust Score deduction, and removal of fraudulent reviews.',
      'Level 3 — Temporary Suspension & Balance Freeze: Suspected systematic fraud, mass duplicate/defective fulfillment, off-platform steering, or refusing valid Direct SePay/MoMo refunds. Penalty: 30-day store lock (or until all disputes settle), direct gateway revocation, and full wallet balance freeze for loss reconciliation.',
      'Level 4 — Permanent Ban & Restitution: Asset misappropriation/scams, prohibited listings (malware, PII, bank accounts, illegal items), reclaiming sold accounts, or repeated Level 3 offenses. Penalty: permanent ban across linked accounts (IP, device, bank info), hashed identifier logging in Scam Risk, balance forfeiture toward victim restitution, and full cooperation with law enforcement.',
    ],
  },
  {
    index: 7,
    id: 'rules-section-7',
    titleVi: 'Cơ chế Điểm Uy Tín (Trust Score 0–100) & Cảnh báo Rủi ro (Scam Risk)',
    titleEn: 'Trust Score (0–100) & Scam Risk Screening',
    summaryVi: 'Gian hàng khởi điểm 75 điểm qua 5 hạng, cơ chế chống buff 3 lần/30 ngày và hệ thống cảnh báo Scam Risk 4 tầng kèm quyền kháng nghị.',
    summaryEn: '75-point starting score across 5 tiers, 3/30-day anti-buff cap, and 4-tier Scam Risk screening with audited appeals.',
    clausesVi: [
      'Điểm Uy Tín (Trust Score) phản ánh lịch sử giao dịch thực tế của Gian hàng trên thang 0–100. Gian hàng mới kích hoạt khởi điểm ở mức 75 điểm, phân chia thành 05 hạng: DIAMOND (≥ 90 điểm — ưu tiên hiển thị & tin cậy cao), TRUSTED (≥ 75 điểm), STANDARD (≥ 60 điểm), WARNING (≥ 40 điểm — hiển thị cảnh báo lưu ý cho khách) và HIGH_RISK (< 40 điểm — hạn chế hiển thị/tạm khóa tạo sản phẩm).',
      'Cơ chế cộng điểm chống gian lận: Hệ thống chỉ cộng điểm uy tín khi đơn hàng hoàn tất đạt giá trị tối thiểu theo cấu hình (mặc định 10.000 {coreUnitName}) và giới hạn tối đa 03 lần cộng điểm trong 30 ngày giữa cùng một cặp Người mua – Gian hàng.',
      'Điểm Uy Tín tự động bị khấu trừ kèm nhật ký minh bạch khi Gian hàng thua tranh chấp do lỗi cố ý, giao hàng lỗi/thiếu, vi phạm nghĩa vụ hoàn tiền Direct SePay/MoMo hoặc nhận báo cáo vi phạm đã xác minh.',
      'Hệ thống sàng lọc Cảnh báo Rủi ro (Scam Risk) kiểm tra các định danh thanh toán/liên hệ (STK ngân hàng, SĐT, Facebook, TikTok, Tên miền, Email) bằng hàm băm một chiều SHA-256 + Pepper Salt, phân làm 04 mức: SAFE, CAUTION (≥ 30 điểm rủi ro), HIGH (≥ 70 điểm rủi ro) và BLOCKED (chỉ kích hoạt từ nguồn NCSC/VNEID hoặc liên kết với tài khoản bị cấm nội bộ).',
      'Quyền kháng nghị minh oan: Gian hàng bị gắn cảnh báo CAUTION/HIGH/BLOCKED do nhầm lẫn có quyền gửi chứng cứ xác thực qua Quản trị viên. Khi được minh oan hoặc báo cáo hết hiệu lực (EXPIRE), hệ thống ghi nhật ký kiểm toán nguyên tử và tính lại điểm rủi ro tức thì.',
    ],
    clausesEn: [
      'Trust Score measures verified Seller reliability on a 0–100 scale. Newly activated stores start at 75 points across five tiers: DIAMOND (≥ 90 — priority trust badge), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40 — caution banner shown to buyers), and HIGH_RISK (< 40 — listing restrictions/probation).',
      'Anti-Buff Accrual Safeguards: Positive Trust awards trigger only on completed orders meeting the minimum qualifying value (default 10,000 {coreUnitName}) and are capped at 3 awards per 30 days for the same Buyer–Seller pair.',
      'Trust Score is automatically deducted with transparent audit logs for seller-at-fault dispute losses, defective/missing deliveries, Direct SePay/MoMo refund non-compliance, or verified abuse reports.',
      'Scam Risk Screening checks payment/contact identifiers (bank account, phone, Facebook, TikTok, domain, email) using one-way SHA-256 + Pepper Salt across four levels: SAFE, CAUTION (risk ≥ 30), HIGH (risk ≥ 70), and BLOCKED (exclusively from NCSC/VNEID feeds or verified links to internally banned accounts).',
      'Right of Appeal & Clearance: Sellers mistakenly flagged as CAUTION/HIGH/BLOCKED may submit verified evidence for administrative review. Approved clearances or report expirations (EXPIRE) create atomic audit logs and recalculate shop risk immediately.',
    ],
  },
  {
    index: 8,
    id: 'rules-section-8',
    titleVi: 'Quy chuẩn Bằng chứng Video & Đối soát Tranh chấp Hai chiều',
    titleEn: 'Video Evidence Standards & Two-Way Dispute Reconciliation',
    summaryVi: 'Chuẩn quay video không cắt ghép cho cả hàng vật lý (mở hộp 6 mặt) & hàng số (quay màn hình liên tục), mọi thương lượng lưu tại Chat trên sàn.',
    summaryEn: 'Unedited video standards for physical unboxing (all 6 sides) and digital activation, with all mediation kept in on-platform chat.',
    clausesVi: [
      'Đối với hàng hóa vật lý: Người mua được khuyến nghị quay video liên tục không cắt ghép rõ 06 mặt kiện hàng, mã vận đơn và quá trình mở hộp kiểm tra; Gian hàng nên lưu video/ảnh đóng gói có mã vận đơn để đối chiếu khi vận chuyển xảy ra móp méo hoặc thiếu hàng.',
      'Đối với sản phẩm số & tài khoản: Người mua quay video màn hình liên tục không cắt ghép từ lúc mở đơn hàng/Tủ Mã trên {brandName}, sao chép mã hoặc thông tin đăng nhập cho đến thao tác kích hoạt/đăng nhập lần đầu, thấy rõ đồng hồ hệ thống và thông báo lỗi (nếu có).',
      'Video ghi hình liên tục, rõ thời gian và chưa qua chỉnh sửa là chứng cứ ưu tiên cao nhất khi Ban Quản Trị phân xử tranh chấp. Các yêu cầu khiếu nại thiếu chứng cứ đối soát tối thiểu có thể bị từ chối và tiền được giải ngân cho bên còn lại theo tiến độ bảo chứng.',
      'Toàn bộ trao đổi thương lượng, cung cấp mã thay thế hoặc xác nhận hoàn tiền phải được thực hiện trực tiếp trong Trung tâm Tin nhắn trên {brandName}. Mọi thỏa thuận ngoài sàn (Zalo/Telegram cá nhân) không có giá trị ràng buộc đối soát tự động khi xảy ra tranh chấp.',
    ],
    clausesEn: [
      'Physical Orders: Buyers are strongly advised to record continuous, unedited unboxing videos clearly showing all 6 sides of the parcel and the shipping label; Sellers should retain packing videos/photos bearing the tracking label to reconcile transit damage or shortages.',
      'Digital Goods & Accounts: Buyers should capture continuous, unedited screen recordings starting from opening the Order/Code Vault on {brandName}, copying credentials/keys, through the first login/activation attempt, with system clock and any error message clearly visible.',
      'Continuous, unedited, time-stamped video recordings serve as highest-priority evidence during administrative dispute arbitration. Claims lacking verifiable evidence may be declined and escrowed funds released per standard timelines.',
      'All troubleshooting, replacement deliveries, and refund agreements must occur inside on-platform messaging on {brandName}. Off-platform chat logs (personal Zalo/Telegram) cannot automatically override on-platform audit trails.',
    ],
  },
];

const RAW_SELLER_RULES_FAQS: RawLegalFaqSpec[] = [
  {
    id: 'rules-faq-1',
    qVi: 'Tôi có được ghi Telegram hoặc Zalo cá nhân lên ảnh bìa sản phẩm để hỗ trợ khách không?',
    qEn: 'Can I put my personal Telegram or Zalo handle on product images for customer support?',
    aVi: 'Không. Mọi hành vi chèn SĐT, Zalo, Telegram hoặc link nhóm riêng vào ảnh/mô tả nhằm điều hướng khách giao dịch ngoài sàn đều bị cấm và có thể bị ẩn sản phẩm hoặc khóa gian hàng. Hãy sử dụng Trung tâm Tin nhắn tích hợp sẵn trên sàn.',
    aEn: 'No. Placing phone numbers, Zalo, Telegram handles, or external group links in thumbnails/descriptions to steer deals off-platform is prohibited and risks listing removal or suspension. Use the built-in Messaging Center instead.',
  },
  {
    id: 'rules-faq-2',
    qVi: 'Thời hạn bảo chứng giữ tiền cho đơn sản phẩm số và hàng vật lý khác nhau thế nào?',
    qEn: 'How do escrow hold periods differ between digital and physical orders?',
    aVi: 'Đơn hàng thanh toán qua quỹ bảo chứng giữ tiền mặc định 48 giờ đối với sản phẩm số và 168 giờ (7 ngày) đối với hàng vật lý. Tiền sẽ tự động giải ngân ngay khi Người mua bấm xác nhận hài lòng hoặc khi hết thời hạn mà không có tranh chấp.',
    aEn: 'Escrow-protected orders hold funds for 48 hours by default for digital items and 168 hours (7 days) for physical items. Funds release immediately upon buyer confirmation or dispute-free expiry.',
  },
  {
    id: 'rules-faq-3',
    qVi: 'Dùng cổng Direct SePay / MoMo 0% phí sàn thì ai chịu trách nhiệm hoàn tiền nếu đơn lỗi?',
    qEn: 'With 0% commission Direct SePay / MoMo gateways, who handles refunds if an order fails?',
    aVi: 'Vì tiền chuyển thẳng vào tài khoản ngân hàng/MoMo của Gian hàng (sàn thu 0% hoa hồng), Gian hàng chịu trách nhiệm hoàn tiền trực tiếp cho Người mua. Nếu Gian hàng từ chối hoàn tiền chính đáng, sàn sẽ trừ Điểm Uy Tín và khóa cổng thanh toán trực tiếp.',
    aEn: 'Because funds transfer directly to the Seller’s bank/MoMo account (0% platform commission), the Seller bears direct refund responsibility. Refusing valid refunds triggers Trust Score penalties and gateway revocation.',
  },
  {
    id: 'rules-faq-4',
    qVi: 'Gian hàng mới bắt đầu có bao nhiêu Điểm Uy Tín và làm sao lên hạng DIAMOND?',
    qEn: 'What Trust Score does a new Seller start with and how do I reach DIAMOND tier?',
    aVi: 'Gian hàng mới kích hoạt khởi điểm ở 75 điểm (hạng TRUSTED). Hoàn thành đều đặn các đơn hàng thực (tối thiểu 10.000 {coreUnitName}), giao đúng cam kết và không phát sinh tranh chấp sẽ giúp bạn đạt mốc ≥ 90 điểm (hạng DIAMOND).',
    aEn: 'Newly activated stores start at 75 points (TRUSTED tier). Consistently completing real qualifying orders (min 10,000 {coreUnitName}) on time without disputes moves your store to ≥ 90 points (DIAMOND tier).',
  },
];

export function buildSellerRulesDocument(
  lang: LegalLang,
  vars: LegalBrandVars,
  cms?: LegalCmsOverride | null
): LegalDocumentBundle {
  const isEn = lang === 'en';
  const version = (cms?.version || DEFAULT_SELLER_RULES_VERSION).trim();
  const effectiveDate = (cms?.effectiveDate || DEFAULT_SELLER_RULES_EFFECTIVE_DATE).trim();
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_SELLER_RULES_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_SELLER_RULES_UPDATED_VI).trim();

  const pageTitle = isEn
    ? 'Seller & Platform Rules'
    : (cms?.title && cms.title.trim()) || 'Quy Định Người Bán & Nền Tảng';

  const intro = isEn
    ? interpolateLegalTokens(
        'Operational standards, real-inventory requirements, fulfillment SLAs, fee transparency, Trust Score & Scam Risk rules, and 4-level enforcement governing Sellers on {brandName}.',
        vars
      )
    : interpolateLegalTokens(
        'Quy chuẩn vận hành, quy tắc tồn kho thật, bàn giao & vận chuyển, biểu phí minh bạch, cơ chế Điểm Uy Tín / Scam Risk và chế tài 4 cấp độ áp dụng cho Gian hàng trên {brandName}.',
        vars
      );

  const quickSummaryTitle = isEn ? 'Quick Summary' : 'Tóm tắt nhanh';
  const quickSummaryText = isEn
    ? interpolateLegalTokens(
        'Every Seller on {brandName} must list lawful goods with genuine stock, deliver accurately via AUTO_VAULT or courier, keep transactions on-platform, and honor 48h digital / 168h physical protection. Violations follow a transparent 4-level sanction matrix.',
        vars
      )
    : interpolateLegalTokens(
        'Mọi Gian hàng trên {brandName} bắt buộc niêm yết hàng hợp pháp đúng tồn kho thật, bàn giao chuẩn xác qua AUTO_VAULT hoặc vận chuyển bưu chính, không lôi kéo giao dịch ngoài sàn và tuân thủ bảo chứng 48h hàng số / 168h hàng vật lý.',
        vars
      );

  const importantNotes = (isEn ? RAW_IMPORTANT_NOTES_EN : RAW_IMPORTANT_NOTES_VI).map((n) =>
    interpolateLegalTokens(n, vars)
  );

  const articles: LegalArticle[] = RAW_SELLER_RULES_SPECS.map((spec) => {
    const code = String(spec.index).padStart(2, '0');
    const rawClauses = isEn ? spec.clausesEn : spec.clausesVi;
    return {
      index: spec.index,
      code,
      id: spec.id,
      title: interpolateLegalTokens(isEn ? spec.titleEn : spec.titleVi, vars),
      summary: interpolateLegalTokens(isEn ? spec.summaryEn : spec.summaryVi, vars),
      highlightTag: isEn ? spec.highlightTagEn : spec.highlightTagVi,
      clauses: rawClauses.map((txt, idx) => ({
        number: `${spec.index}.${idx + 1}`,
        id: `${spec.id}-clause-${idx + 1}`,
        text: interpolateLegalTokens(txt, vars),
      })),
    };
  });

  const faqs: LegalFaqItem[] = RAW_SELLER_RULES_FAQS.map((item) => ({
    id: item.id,
    question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  return {
    version,
    effectiveDate,
    lastUpdatedLabel,
    pageTitle,
    intro,
    quickSummaryTitle,
    quickSummaryText,
    importantNotes,
    articles,
    faqs,
    legalEntityName: isEn
      ? (cms?.legalEntityNameEn || cms?.legalEntityNameVi || vars.brandName).trim()
      : (cms?.legalEntityNameVi || vars.brandName).trim(),
    legalEntityAddress: (cms?.legalEntityAddress || '').trim(),
    legalEmail: (cms?.legalEmail || vars.supportEmail || '').trim(),
    customNotice: isEn ? (cms?.customNoticeEn || '').trim() : (cms?.customNoticeVi || '').trim(),
    customAddendum: isEn
      ? (cms?.customAddendumEn || '').trim()
      : (cms?.customAddendumVi || '').trim(),
  };
}

export function buildSellerRulesOfflineHtml(
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars
): string {
  return buildLegalOfflineHtml(lang, doc, vars, '/quy-dinh-nguoi-ban');
}
