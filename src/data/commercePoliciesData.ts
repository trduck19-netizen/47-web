/**
 * Universal Mall — 5 Independent MOIT-Compliant E-Commerce Policies Dataset (VI & EN)
 *
 * Aligned with Vietnam Decree 52/2013/ND-CP & Decree 85/2021/ND-CP and Universal Mall's live mechanics:
 * 1. pricing              -> /chinh-sach-gia                 (/pricing-policy)
 * 2. payment              -> /chinh-sach-thanh-toan          (/payment-policy)
 * 3. delivery_refund      -> /chinh-sach-cung-cap-hoan-tien  (/delivery-refund-policy)
 * 4. complaint            -> /chinh-sach-khieu-nai           (/complaint-policy)
 * 5. service_restrictions -> /dieu-kien-han-che-cung-cap     (/service-restrictions)
 * (Policy #6 "Hỗ trợ trực tuyến" already lives at /ho-tro & alias /ho-tro-truc-tuyen.)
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

export type CommercePolicyType =
  | 'pricing'
  | 'payment'
  | 'delivery_refund'
  | 'complaint'
  | 'service_restrictions';

export const ALL_COMMERCE_POLICY_TYPES: CommercePolicyType[] = [
  'pricing',
  'payment',
  'delivery_refund',
  'complaint',
  'service_restrictions',
];

export interface CommercePolicyMeta {
  type: CommercePolicyType;
  canonicalPathVi: string;
  aliasPaths: string[];
  downloadPrefix: string;
  storageKey: string;
  titleVi: string;
  titleEn: string;
  introVi: string;
  introEn: string;
  quickSummaryVi: string;
  quickSummaryEn: string;
  notesVi: string[];
  notesEn: string[];
  articles: RawLegalArticleSpec[];
  faqs: RawLegalFaqSpec[];
}

export const DEFAULT_COMMERCE_POLICY_VERSION = 'v2.0';
export const DEFAULT_COMMERCE_POLICY_DATE = '2026-12-05';
export const DEFAULT_COMMERCE_POLICY_UPDATED_VI = 'Tháng 12, 2026';
export const DEFAULT_COMMERCE_POLICY_UPDATED_EN = 'December 2026';

export const COMMERCE_POLICIES_CATALOG: Record<CommercePolicyType, CommercePolicyMeta> = {
  pricing: {
    type: 'pricing',
    canonicalPathVi: '/chinh-sach-gia',
    aliasPaths: ['/pricing-policy'],
    downloadPrefix: 'pricing-policy',
    storageKey: 'wcg_legal_acceptance_pricing_v2',
    titleVi: 'Chính Sách Giá & Biểu Phí',
    titleEn: 'Pricing & Fee Policy',
    introVi: 'Nguyên tắc niêm yết giá minh bạch, phí vận chuyển, biểu phí sàn, quy tắc Voucher 2 tầng và nghĩa vụ thuế trên {brandName}.',
    introEn: 'Transparent pricing principles, courier shipping fees, platform commissions, 2-tier voucher rules, and tax obligations on {brandName}.',
    quickSummaryVi: 'Mọi sản phẩm trên {brandName} đều niêm yết giá công khai bằng VNĐ (hoặc đơn vị quy đổi {coreUnitName}), hiển thị tách bạch phí vận chuyển và chiết khấu Voucher trước bước xác nhận đặt hàng, không thu phụ phí ẩn.',
    quickSummaryEn: 'All items on {brandName} display transparent prices in VND (or {coreUnitName}), itemizing shipping fees and voucher discounts clearly before order confirmation with zero hidden surcharges.',
    notesVi: [
      'Tổng số tiền thanh toán cuối cùng (Giá hàng + Phí ship - Giảm giá Voucher) luôn hiển thị minh bạch trước khi bạn bấm Đặt hàng.',
      'Phí vận chuyển hàng vật lý được tính tự động theo cước đối tác GHTK, GHN, Viettel Post; sản phẩm số giao qua AUTO_VAULT có phí vận chuyển 0 ₫.',
      'Mỗi đơn hàng được cộng dồn tối đa 01 Mã Freeship + 01 Mã Giảm Giá Đơn Hàng hợp lệ theo chuẩn 2 tầng.',
      'Nghiêm cấm Gian hàng nâng giá khống trước khi áp mã giảm giá để gây hiểu nhầm cho Người mua.',
    ],
    notesEn: [
      'The final payable total (Subtotal + Shipping - Vouchers) is always itemized transparently before you confirm checkout.',
      'Physical shipping fees are calculated automatically via GHTK, GHN, and Viettel Post; digital AUTO_VAULT items incur 0 VND shipping.',
      'Each order stacks up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher.',
      'Sellers are strictly prohibited from inflating base prices to fabricate misleading discounts.',
    ],
    articles: [
      {
        index: 1,
        id: 'pricing-section-1',
        titleVi: 'Nguyên tắc Niêm yết Giá Công khai & Minh bạch',
        titleEn: 'Public & Transparent Pricing Principles',
        summaryVi: 'Niêm yết rõ đơn vị tiền tệ VNĐ / {coreUnitName}, khớp giữa trang danh sách, chi tiết gói và giỏ hàng.',
        summaryEn: 'Clear VND / {coreUnitName} pricing matching across catalog cards, variant pickers, and checkout.',
        clausesVi: [
          'Giá bán mọi sản phẩm vật lý, sản phẩm số, gói nạp và dịch vụ tiện ích trên {brandName} được công bố minh bạch bằng Đồng Việt Nam (VNĐ) hoặc đơn vị quy đổi nội bộ ({coreUnitName}) theo chế độ hiển thị của hệ thống.',
          'Với sản phẩm nhiều phân loại/gói (package variants), hệ thống hiển thị rõ giá cụ thể của từng gói ngay khi Người mua chọn biến thể trước khi thêm vào giỏ hàng.',
          'Giá hiển thị tại bước thanh toán cuối cùng đã tách rõ từng cấu phần: tiền hàng, phí vận chuyển (nếu là hàng vật lý) và tổng giảm giá Voucher. {brandName} không thu bất kỳ khoản phụ phí ẩn nào ngoài hóa đơn xác nhận.',
        ],
        clausesEn: [
          'Prices for all physical items, digital goods, packages, and services on {brandName} are published clearly in Vietnamese Dong (VND) or the platform unit ({coreUnitName}).',
          'For multi-variant listings, the exact price of each selected package is displayed clearly prior to adding to cart.',
          'The checkout breakdown itemizes subtotal, courier shipping (for physical goods), and voucher discounts transparently; {brandName} never charges hidden post-checkout surcharges.',
        ],
      },
      {
        index: 2,
        id: 'pricing-section-2',
        titleVi: 'Phí Vận chuyển Hàng Vật lý & Giao nhận Số',
        titleEn: 'Physical Courier Shipping Fees & 0 VND Digital Delivery',
        summaryVi: 'Tính cước tự động theo đơn vị vận chuyển GHTK/GHN/Viettel Post; sản phẩm số miễn phí vận chuyển.',
        summaryEn: 'Real-time GHTK/GHN/Viettel Post rate calculation for parcels; 0 VND delivery for digital items.',
        clausesVi: [
          'Sản phẩm số bàn giao điện tử (AUTO_VAULT hoặc giao mã/dịch vụ trực tuyến) có phí vận chuyển bằng 0 ₫.',
          'Hàng hóa vật lý được tính phí vận chuyển dựa trên trọng lượng, kích thước đóng gói, khoảng cách địa lý và biểu cước thực tế của đơn vị vận chuyển liên kết (GHTK, GHN, Viettel Post).',
          'Người mua được xem trước chính xác mức phí vận chuyển và có thể áp dụng Mã Miễn phí Vận chuyển (Freeship) hợp lệ trước khi xác nhận đơn hàng.',
        ],
        clausesEn: [
          'Digitally fulfilled products (AUTO_VAULT or online service delivery) carry a 0 VND shipping fee.',
          'Physical shipments calculate shipping rates based on parcel weight, dimensions, distance, and live tariffs from integrated carriers (GHTK, GHN, Viettel Post).',
          'Buyers review the exact shipping fee upfront and may apply eligible Freeship Vouchers prior to order confirmation.',
        ],
      },
      {
        index: 3,
        id: 'pricing-section-3',
        titleVi: 'Biểu phí Dịch vụ Sàn đối với Người bán',
        titleEn: 'Platform Service Fee Schedule for Sellers',
        summaryVi: 'Minh bạch 5% hàng số / 2% hàng vật lý qua quỹ bảo chứng; 0% phí sàn Direct SePay/MoMo và 0 ₫ khu vực P2P.',
        summaryEn: 'Transparent 5% digital / 2% physical escrow fees; 0% Direct SePay/MoMo commission and 0 VND peer trading.',
        clausesVi: [
          'Đối với giao dịch qua quỹ bảo chứng giữ tiền của sàn (Ví {coreUnitName}), mức phí dịch vụ tham chiếu công bố trong Cổng Quản Trị Người Bán mặc định là 5% trên giá trị đơn sản phẩm số và 2% trên giá trị đơn hàng vật lý.',
          'Đối với cổng thanh toán trực tiếp của Gian hàng (DIRECT_SEPAY & MOMO_DIRECT), mức phí hoa hồng sàn mặc định là 0% (phí giao dịch của cổng đối tác trung gian nếu có do Gian hàng tự chịu).',
          'Đối với khu vực Mua bán trực tiếp (khi được Quản trị viên mở thí điểm), sàn áp dụng mức 0 ₫ phí sàn cố định.',
          'Mọi điều chỉnh biểu phí dịch vụ (nếu có) sẽ được thông báo công khai trước trên hệ thống và Cổng Người Bán trước ngày hiệu lực.',
        ],
        clausesEn: [
          'For escrow-settled marketplace orders ({coreUnitName} Wallet), reference platform commissions published in Seller Portal default to 5% on digital orders and 2% on physical orders.',
          'For Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT), default platform commission is 0% (any third-party payment provider fee is borne by the Seller).',
          'For the Zero-Fee Direct Peer Market (when enabled in pilot mode), platform fee is fixed at 0 VND.',
          'Any material adjustment to platform service fees will be announced in advance prior to taking effect.',
        ],
      },
      {
        index: 4,
        id: 'pricing-section-4',
        titleVi: 'Chính sách Khuyến mãi, Flash Sale & Voucher 2 Tầng',
        titleEn: 'Promotions, Flash Sales & Two-Tier Voucher Rules',
        summaryVi: 'Cộng dồn độc lập tối đa 1 Freeship + 1 Giảm giá Đơn hàng, chống giá âm và cấm nâng giá ảo.',
        summaryEn: 'Independent stacking of max 1 Freeship + 1 Order Discount, zero negative totals, no fake price inflation.',
        clausesVi: [
          'Mỗi đơn hàng được áp dụng tối đa 01 Mã Miễn phí Vận chuyển (Freeship) kết hợp cùng 01 Mã Giảm Giá Đơn Hàng (Voucher Sàn hoặc Voucher Gian hàng) thỏa điều kiện đơn tối thiểu và thời gian hiệu lực.',
          'Tổng giá trị chiết khấu được tính toán độc lập và giới hạn không vượt quá tổng giá trị thanh toán để không phát sinh số tiền âm.',
          'Gian hàng bị nghiêm cấm nâng khống giá gốc trước khi mở Flash Sale hoặc tạo Voucher nhằm đánh lừa Người mua về tỷ lệ giảm giá.',
        ],
        clausesEn: [
          'Each order may apply at most 01 Freeship Voucher combined with 01 eligible Order Discount Voucher (Platform or Store Voucher) meeting minimum spend and validity rules.',
          'Discounts compute independently and are capped so the net payable amount never drops below zero.',
          'Sellers are prohibited from artificially inflating base list prices prior to Flash Sales or voucher promotions.',
        ],
      },
      {
        index: 5,
        id: 'pricing-section-5',
        titleVi: 'Điều chỉnh Giá, Sai sót Hiển thị & Thuế',
        titleEn: 'Price Adjustments, Display Errors & Taxes',
        summaryVi: 'Cố định giá tại thời điểm chốt đơn thành công; trách nhiệm xuất hóa đơn & nghĩa vụ thuế theo pháp luật.',
        summaryEn: 'Order prices lock upon confirmation; tax and invoicing obligations follow Vietnamese law.',
        clausesVi: [
          'Giá bán có thể được Gian hàng cập nhật theo biến động thị trường, tuy nhiên đơn hàng đã xác nhận thành công luôn giữ nguyên mức giá chốt tại thời điểm đặt mua.',
          'Với tính năng Liên Shop bán lại (Affiliate), hệ thống giới hạn biên độ tăng giá trần 500% và tự động tạm dừng niêm yết nếu giá nguồn tăng đột biến gây bán lỗ.',
          'Gian hàng và đơn vị vận hành thực hiện đầy đủ nghĩa vụ kê khai thuế và xuất hóa đơn (nếu thuộc diện bắt buộc) theo quy định pháp luật thuế Việt Nam.',
        ],
        clausesEn: [
          'Sellers may update listing prices over time, but confirmed orders lock strictly at the price agreed at checkout.',
          'For Inter-Shop Affiliate reselling, markup is capped at 500% and listings auto-pause if upstream cost increases would trigger below-cost sales.',
          'Sellers and the platform operator fulfill applicable tax filing and invoicing obligations under Vietnamese tax regulations.',
        ],
      },
    ],
    faqs: [
      {
        id: 'pricing-faq-1',
        qVi: 'Người mua có phải trả thêm phí dịch vụ sàn khi thanh toán không?',
        qEn: 'Do Buyers pay extra platform commission on top of the listed price?',
        aVi: 'Không. Người mua chỉ thanh toán đúng giá niêm yết của sản phẩm cộng phí vận chuyển (nếu là hàng vật lý) trừ đi các mã Voucher hợp lệ.',
        aEn: 'No. Buyers pay only the published item price plus courier shipping (for physical orders) minus eligible Voucher discounts.',
      },
      {
        id: 'pricing-faq-2',
        qVi: 'Tôi có thể dùng đồng thời 2 mã giảm giá trên cùng một đơn hàng không?',
        qEn: 'Can I apply two vouchers to a single order?',
        aVi: 'Có thể kết hợp tối đa 01 Mã Miễn phí Vận chuyển (Freeship) cùng 01 Mã Giảm Giá Đơn Hàng hợp lệ trên cùng một đơn hàng.',
        aEn: 'Yes—you can combine up to 01 Freeship Voucher and 01 Order Discount Voucher on the same order.',
      },
      {
        id: 'pricing-faq-3',
        qVi: 'Đơn vị {coreUnitName} quy đổi như thế nào so với VNĐ?',
        qEn: 'How does {coreUnitName} convert relative to VND?',
        aVi: 'Hệ thống hiển thị giá rõ ràng bằng VNĐ hoặc đơn vị quy đổi {coreUnitName} theo tỷ lệ công bố trực tiếp ngay trong màn hình Nạp Ví trước khi bạn chuyển khoản.',
        aEn: 'Conversion rates between VND and {coreUnitName} are displayed transparently inside the Wallet Top-up modal before you initiate any transfer.',
      },
    ],
  },

  payment: {
    type: 'payment',
    canonicalPathVi: '/chinh-sach-thanh-toan',
    aliasPaths: ['/payment-policy'],
    downloadPrefix: 'payment-policy',
    storageKey: 'wcg_legal_acceptance_payment_v2',
    titleVi: 'Chính Sách Thanh Toán',
    titleEn: 'Payment Policy',
    introVi: 'Các hình thức thanh toán được hỗ trợ, cơ chế bảo chứng Ví {coreUnitName}, cổng trực tiếp Direct SePay/MoMo, lộ trình COD và tiêu chuẩn bảo mật giao dịch trên {brandName}.',
    introEn: 'Supported payment methods, {coreUnitName} Wallet escrow checkout, Direct SePay/MoMo, COD roadmap, and transaction security on {brandName}.',
    quickSummaryVi: '{brandName} hỗ trợ thanh toán linh hoạt qua Ví {coreUnitName} (nạp VietQR/SePay tự động 0s có bảo chứng 48h/168h) và cổng Direct SePay / MoMo trực tiếp của Gian hàng. Thanh toán khi nhận hàng (COD) đang mở lộ trình cho hàng vật lý.',
    quickSummaryEn: '{brandName} supports {coreUnitName} Wallet (instant 0s VietQR/SePay top-up with 48h/168h escrow) and Seller Direct SePay / MoMo gateways. Cash on Delivery (COD) for physical items is on our upcoming roadmap.',
    notesVi: [
      'Thanh toán bằng Ví {coreUnitName} thực thi giao dịch 3 pha nguyên tử (chống trừ tiền kép) và được sàn bảo chứng giữ tiền 48h (hàng số) / 168h (hàng vật lý).',
      'Cổng Direct SePay / MoMo chuyển tiền trực tiếp về tài khoản Gian hàng (0% phí sàn); Gian hàng chịu trách nhiệm hoàn tiền trực tiếp nếu đơn hủy/lỗi.',
      'Chuyển khoản nạp Ví bắt buộc giữ đúng nội dung mã giao dịch hiển thị trên mã VietQR để hệ thống đối soát tự động 0–30 giây.',
      'Tuyệt đối không chuyển khoản riêng ngoài hệ thống theo lời mời qua Zalo/Telegram cá nhân.',
    ],
    notesEn: [
      '{coreUnitName} Wallet checkout executes a 3-phase atomic protocol (preventing double charges) backed by 48h digital / 168h physical escrow.',
      'Direct SePay / MoMo settles directly to the Seller (0% platform commission); the Seller bears direct refund duty for defective/canceled orders.',
      'Keep the exact transfer memo shown on your VietQR screen so top-ups credit automatically within 0–30 seconds.',
      'Never send private off-platform transfers via personal Zalo/Telegram requests.',
    ],
    articles: [
      {
        index: 1,
        id: 'payment-section-1',
        titleVi: 'Các Phương thức Thanh toán được Chấp nhận',
        titleEn: 'Accepted Payment Methods',
        summaryVi: 'Ví {coreUnitName} (VietQR/SePay 0s) và Cổng trực tiếp Direct SePay / MoMo (COD đang mở lộ trình).',
        summaryEn: '{coreUnitName} Wallet (0s VietQR/SePay) and Seller Direct SePay / MoMo (COD coming soon).',
        clausesVi: [
          'Thanh toán bằng Ví nội bộ ({coreUnitName}): Người mua nạp tiền vào Ví qua chuyển khoản ngân hàng quét mã VietQR/SePay tự động 24/7 và thanh toán trực tiếp cho cả đơn hàng đơn lẻ lẫn giỏ hàng đa gian hàng.',
          'Thanh toán trực tiếp qua cổng của Gian hàng (DIRECT_SEPAY & MOMO_DIRECT): Áp dụng đối với các Gian hàng đã xác minh và kết nối webhook thanh toán trực tiếp trên Cổng Người Bán.',
          'Thanh toán khi nhận hàng (COD — Đang mở lộ trình): Sẽ được mở cho các sản phẩm vật lý đủ điều kiện giao thu hộ qua GHTK, GHN, Viettel Post sau khi hoàn tất quy trình đối soát thu hộ (không áp dụng cho sản phẩm số giao tức thì).',
        ],
        clausesEn: [
          'Internal Wallet ({coreUnitName}): Buyers top up 24/7 via automated VietQR/SePay bank transfer and check out seamlessly across single or multi-shop carts.',
          'Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT): Available on stores with verified direct SePay bank or MoMo webhook connections configured in Seller Portal.',
          'Cash on Delivery (COD — Coming soon): Planned for eligible physical goods shipped through GHTK, GHN, or Viettel Post once courier reconciliation is enabled (not available for instant digital goods).',
        ],
      },
      {
        index: 2,
        id: 'payment-section-2',
        highlightTagVi: 'Bảo chứng 48h / 168h',
        highlightTagEn: '48h / 168h Escrow',
        titleVi: 'Cơ chế Thanh toán 3 Pha Nguyên tử & Bảo chứng Giữ tiền',
        titleEn: '3-Phase Atomic Checkout & Multi-Tier Escrow',
        summaryVi: 'Chống trừ tiền kép, tự động hoàn tác khi lỗi và giữ tiền an toàn 48h hàng số / 168h hàng vật lý.',
        summaryEn: 'Double-charge protection, automatic rollback on error, and 48h digital / 168h physical escrow hold.',
        clausesVi: [
          'Mọi giao dịch thanh toán bằng Ví {coreUnitName} đi qua quy trình 3 pha nguyên tử (khóa đơn độc quyền → trừ số dư có điều kiện kiểm chứng → bàn giao mã/đơn kèm hoàn tác tự động nếu phát sinh sự cố), đảm bảo không bao giờ trừ tiền kép hoặc thất thoát mã.',
          'Tiền thanh toán qua Ví {coreUnitName} được sàn tạm giữ ở trạng thái bảo chứng (HOLD): mặc định 48 giờ đối với sản phẩm số và 168 giờ (7 ngày) đối với hàng hóa vật lý kể từ thời điểm giao thành công.',
          'Tiền chỉ được giải ngân sang số dư khả dụng của Gian hàng sau khi Người mua bấm xác nhận hài lòng hoặc khi hết thời hạn bảo chứng mà không phát sinh khiếu nại.',
        ],
        clausesEn: [
          'Every {coreUnitName} Wallet checkout executes a 3-phase atomic protocol (exclusive order lock → conditional balance debit → fulfillment with automatic rollback on failure), preventing double charges or leaked codes.',
          'Escrowed funds remain safely in HOLD status for 48 hours by default on digital deliveries and 168 hours (7 days) on physical deliveries.',
          'Proceeds release to the Seller’s available balance only after buyer confirmation or dispute-free escrow expiry.',
        ],
      },
      {
        index: 3,
        id: 'payment-section-3',
        titleVi: 'Thanh toán qua Cổng trực tiếp Gian hàng & Gói Chu kỳ (Daily Billing)',
        titleEn: 'Direct Seller Gateways & Recurring Billing (Daily Billing)',
        summaryVi: 'Đối soát webhook chữ ký số, phân định rõ trách nhiệm hoàn tiền và ngưỡng Trust ≥ 60 cho trả sau.',
        summaryEn: 'Signed webhook reconciliation, direct Seller refund liability, and Trust ≥ 60 postpaid eligibility.',
        clausesVi: [
          'Khi chọn Direct SePay hoặc MoMo Direct của Gian hàng, trạng thái đơn được xác nhận tự động qua webhook ký số; tiền chuyển thẳng tới tài khoản ngân hàng/ví MoMo của Gian hàng đó với 0% phí hoa hồng sàn.',
          'Vì tiền chuyển trực tiếp cho Gian hàng, Gian hàng chịu trách nhiệm hoàn tiền trực tiếp cho Người mua nếu đơn hủy/lỗi; sàn lưu đầy đủ nhật ký đối soát và xử lý kỷ luật (trừ Điểm Uy Tín, khóa cổng) nếu Gian hàng vi phạm nghĩa vụ hoàn tiền.',
          'Đối với gói Thu phí định kỳ & Trả sau hằng ngày (PREPAID_CYCLE / POSTPAID_DAILY): hình thức trả sau yêu cầu Người mua đạt Điểm Uy Tín tối thiểu 60 điểm; hệ thống gửi thông báo nhắc hạn tự động trước khi tạm ngắt dịch vụ nếu quá hạn.',
        ],
        clausesEn: [
          'When paying via a Seller’s Direct SePay or MoMo Direct gateway, order payment reconciles automatically via signed webhooks and settles directly to the Seller at 0% platform commission.',
          'Because funds settle straight to the Seller, the Seller bears direct refund duty for canceled/defective orders; the platform maintains full audit trails and enforces Trust deductions or gateway locks against non-compliant Sellers.',
          'For Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY), postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated reminders prior to overdue service suspension.',
        ],
      },
      {
        index: 4,
        id: 'payment-section-4',
        titleVi: 'Quy định Đối soát Nạp Ví & Xử lý Giao dịch Chuyển nhầm',
        titleEn: 'Wallet Top-up Reconciliation & Transfer Error Resolution',
        summaryVi: 'Cộng tiền tự động 0–30 giây khi đúng mã VietQR; hỗ trợ tra soát biên lai khi ghi thiếu nội dung.',
        summaryEn: 'Automatic 0–30s crediting with exact VietQR memo; manual receipt reconciliation for memo typos.',
        clausesVi: [
          'Khi nạp Ví {coreUnitName} qua VietQR/SePay, Người mua cần chuyển đúng số tiền và giữ nguyên mã nội dung chuyển khoản hệ thống sinh ra. Giao dịch đúng cú pháp được tự động cộng số dư trong vòng 0–30 giây.',
          'Trường hợp chuyển thiếu nội dung, sai cú pháp hoặc nghẽn liên ngân hàng quá 15 phút chưa nhận số dư, Người mua vui lòng gửi ảnh chụp biên lai giao dịch thành công qua Hỗ trợ trực tuyến (/ho-tro) hoặc Chat CSKH để được đối soát thủ công.',
          'Số dư nạp vào Ví {coreUnitName} dùng để mua sắm trên sàn; các giao dịch rút số dư khả dụng của Người bán từ ngưỡng kiểm soát an toàn (mặc định 500 {coreUnitName}) sẽ đi qua bước phê duyệt chống rửa tiền.',
        ],
        clausesEn: [
          'When topping up your {coreUnitName} Wallet via VietQR/SePay, transfer the exact amount and preserve the generated transfer memo for automatic 0–30 second crediting.',
          'If a transfer memo is missing/mistyped or bank settlement lags over 15 minutes, submit your transfer receipt via Online Support (/en/ho-tro) or Live Chat for manual reconciliation.',
          'Wallet balances fund marketplace purchases; Seller withdrawals at or above the security threshold (default 500 {coreUnitName}) pass through AML administrative review.',
        ],
      },
      {
        index: 5,
        id: 'payment-section-5',
        titleVi: 'An toàn & Bảo mật Thông tin Thanh toán',
        titleEn: 'Payment Data Security & Anti-Fraud Safeguards',
        summaryVi: 'Mã hóa TLS/HTTPS, không lưu số thẻ/CVV người mua, sàng lọc Scam Risk trước khi thanh toán.',
        summaryEn: 'TLS/HTTPS transport encryption, zero stored card/CVV numbers, and pre-checkout Scam Risk screening.',
        clausesVi: [
          '100% phiên giao dịch trên {brandName} được mã hóa HTTPS/TLS trên hạ tầng Cloudflare Edge. Hệ thống không yêu cầu và không lưu trữ thông tin thẻ tín dụng, mã CVV hay mật khẩu ngân hàng của Người mua.',
          'Trước khi xác nhận thanh toán, hệ thống tự động rà soát Cảnh báo Rủi ro (Scam Risk) của Gian hàng và chặn thanh toán nếu Gian hàng đang ở trạng thái BLOCKED.',
          'Mọi hành vi dụ dỗ Người mua thanh toán ngoài hệ thống (qua tài khoản cá nhân không khai báo) đều không thuộc phạm vi bảo chứng của sàn và cần được báo cáo ngay cho Ban Quản Trị.',
        ],
        clausesEn: [
          '100% of checkout traffic on {brandName} is encrypted via HTTPS/TLS on Cloudflare Edge. We never request or store Buyer credit card numbers, CVV codes, or banking passwords.',
          'Before checkout completion, automated Scam Risk screening evaluates the Seller and blocks payment if the store is in BLOCKED status.',
          'Off-platform payment requests sent to undeclared private accounts fall outside platform escrow protection and should be reported immediately.',
        ],
      },
    ],
    faqs: [
      {
        id: 'payment-faq-1',
        qVi: 'Tôi chuyển khoản nạp Ví nhưng quên ghi nội dung chuyển khoản thì phải làm sao?',
        qEn: 'What if I forgot to include the transfer memo during a Wallet top-up?',
        aVi: 'Hãy mở Hỗ trợ trực tuyến (/ho-tro) hoặc bấm Chat CSKH và gửi ảnh biên lai chuyển khoản (rõ mã giao dịch, thời gian, số tiền) để Ban Quản Trị đối soát và cộng bù chính xác vào tài khoản của bạn.',
        aEn: 'Open Online Support (/en/ho-tro) or Live Support Chat and attach your bank receipt (transaction reference, timestamp, amount) for manual reconciliation and crediting.',
      },
      {
        id: 'payment-faq-2',
        qVi: 'Sản phẩm số có hỗ trợ thanh toán khi nhận hàng (COD) không?',
        qEn: 'Is Cash on Delivery (COD) supported for digital items?',
        aVi: 'Không. COD chỉ áp dụng cho hàng hóa vật lý giao qua bưu chính (GHTK, GHN, Viettel Post). Sản phẩm số thanh toán qua Ví {coreUnitName} hoặc Direct SePay/MoMo để nhận mã tự động 0 giây.',
        aEn: 'No. COD applies only to physical parcels via GHTK, GHN, or Viettel Post. Digital goods settle via {coreUnitName} Wallet or Direct SePay/MoMo for instant 0s Vault delivery.',
      },
      {
        id: 'payment-faq-3',
        qVi: 'Sàn có lưu thông tin thẻ ngân hàng hay mã OTP của tôi không?',
        qEn: 'Does the platform store my bank card details or OTP codes?',
        aVi: 'Tuyệt đối không. Mọi giao dịch nạp tiền đều thực hiện từ ứng dụng ngân hàng của chính bạn thông qua mã VietQR, sàn chỉ nhận thông báo biến động đối soát mã đơn.',
        aEn: 'Never. Bank transfers occur directly inside your own banking app via VietQR; our platform receives only reconciliation confirmation webhooks.',
      },
    ],
  },

  delivery_refund: {
    type: 'delivery_refund',
    canonicalPathVi: '/chinh-sach-cung-cap-hoan-tien',
    aliasPaths: ['/delivery-refund-policy'],
    downloadPrefix: 'delivery-refund-policy',
    storageKey: 'wcg_legal_acceptance_delivery_refund_v2',
    titleVi: 'Chính Sách Cung Cấp, Giao Nhận & Hoàn Tiền',
    titleEn: 'Delivery, Fulfillment & Refund Policy',
    introVi: 'Quy trình giao sản phẩm số 0s, vận chuyển hàng vật lý toàn quốc (GHTK/GHN/Viettel Post), điều kiện đổi trả và cơ chế hoàn tiền trên {brandName}.',
    introEn: '0s digital fulfillment, nationwide physical courier shipping (GHTK/GHN/Viettel Post), replacement terms, and refund procedures on {brandName}.',
    quickSummaryVi: 'Sản phẩm số AUTO_VAULT giao tự động 0 giây vào Tủ Mã; hàng vật lý giao toàn quốc qua GHTK/GHN/Viettel Post có mã vận đơn trực tuyến. Đơn hàng lỗi, sai mô tả hoặc không bàn giao đúng cam kết trong hạn bảo chứng (48h số / 168h vật lý) được đổi mới hoặc hoàn tiền 100%.',
    quickSummaryEn: 'AUTO_VAULT digital items deliver in 0 seconds to your Code Vault; physical parcels ship nationwide via GHTK/GHN/Viettel Post with live tracking. Defective, misdescribed, or undelivered orders within escrow (48h digital / 168h physical) qualify for replacement or 100% refund.',
    notesVi: [
      'Sản phẩm số AUTO_VAULT mã hóa AES-256-GCM được giải mã và hiển thị tức thì tại mục "Tủ Mã / Đơn hàng của tôi".',
      'Hàng vật lý theo dõi hành trình trực tiếp qua vận đơn GHTK, GHN, Viettel Post ngay trong tài khoản.',
      'Khuyến nghị quay video không cắt ghép (mở hộp 6 mặt với hàng vật lý; quay màn hình liên tục từ Tủ Mã đến đăng nhập lần đầu với hàng số).',
      'Hoàn tiền được thực hiện ngay sau khi chốt đối soát (về Ví {coreUnitName} đối với đơn bảo chứng, hoặc hoàn trực tiếp với đơn Direct SePay/MoMo).',
    ],
    notesEn: [
      'AES-256-GCM encrypted AUTO_VAULT digital codes decrypt immediately inside "My Code Vault / Orders".',
      'Physical shipments sync live tracking milestones directly from GHTK, GHN, and Viettel Post.',
      'Capture continuous unedited video (all 6 parcel sides for physical unboxing; uninterrupted screen video from Vault to first login for digital items).',
      'Verified refunds credit back to {coreUnitName} Wallet for escrow orders or settle directly from the Seller for Direct SePay/MoMo orders.',
    ],
    articles: [
      {
        index: 1,
        id: 'delivery-section-1',
        titleVi: 'Cung cấp Sản phẩm Số & Dịch vụ Trực tuyến',
        titleEn: 'Digital Product & Online Service Fulfillment',
        summaryVi: 'Giao tự động 0 giây qua kho mã AES-256-GCM (AUTO_VAULT) và bàn giao thủ công đúng khung giờ cam kết.',
        summaryEn: 'Instant 0s delivery via AES-256-GCM AUTO_VAULT and timely manual service delivery.',
        clausesVi: [
          'Giao tự động 0 giây (AUTO_VAULT): Ngay sau khi thanh toán thành công, hệ thống tự động cấp phát và giải mã mã thẻ, key bản quyền hoặc thông tin tài khoản vào mục "Tủ Mã / Đơn hàng của tôi". Dữ liệu bàn giao chỉ hiển thị cho duy nhất tài khoản Người mua hợp lệ.',
          'Giao thủ công & Dịch vụ theo yêu cầu: Gian hàng tiếp nhận đơn và bàn giao kết quả trong đúng thời hạn đã niêm yết trên trang sản phẩm. Toàn bộ thông tin bàn giao và xác nhận phải lưu trong đơn hàng / Trung tâm Tin nhắn trên sàn.',
          'Nếu quá thời hạn bàn giao cam kết mà Gian hàng không hoàn tất và không có thỏa thuận gia hạn hợp lệ từ Người mua, Người mua có quyền yêu cầu hủy đơn và nhận hoàn tiền 100%.',
        ],
        clausesEn: [
          'Instant 0-Second Fulfillment (AUTO_VAULT): Upon successful payment, license keys, giftcodes, or digital credentials automatically decrypt and appear in "My Code Vault / Orders" exclusively for the purchasing account.',
          'Manual Digital Delivery & Custom Services: Sellers process and deliver within the published timeframe on the product page, keeping all fulfillment records inside the order thread and Messaging Center.',
          'If a Seller exceeds the committed delivery window without Buyer-approved extension, the Buyer may cancel for a 100% refund.',
        ],
      },
      {
        index: 2,
        id: 'delivery-section-2',
        titleVi: 'Giao nhận Hàng hóa Vật lý Toàn quốc',
        titleEn: 'Nationwide Physical Parcel Delivery',
        summaryVi: 'Tích hợp GHTK, GHN, Viettel Post; thời gian giao dự kiến 1–5 ngày làm việc và quyền kiểm tra kiện hàng.',
        summaryEn: 'Integrated GHTK, GHN, and Viettel Post delivery in 1–5 business days with parcel inspection guidance.',
        clausesVi: [
          'Hàng hóa vật lý được Gian hàng đóng gói chống sốc phù hợp và bàn giao cho đơn vị vận chuyển liên kết (GHTK, GHN hoặc Viettel Post). Mã vận đơn và lịch trình giao nhận cập nhật tự động theo thời gian thực trên tài khoản Người mua.',
          'Thời gian giao hàng dự kiến thông thường từ 1–2 ngày làm việc (nội tỉnh/thành phố lớn) và 2–5 ngày làm việc (liên tỉnh/huyện xã), trừ trường hợp thiên tai, bão lũ hoặc bất khả kháng từ hãng vận chuyển.',
          'Khi nhận bưu kiện, Người mua vui lòng kiểm tra ngoại quan (tem niêm phong, tình trạng móp méo/ẩm ướt) và quay video liên tục 06 mặt kiện hàng trong quá trình mở hộp để làm cơ sở bảo vệ quyền lợi nếu hàng bị thiếu, hư hỏng hoặc giao sai mẫu.',
        ],
        clausesEn: [
          'Physical items are securely packaged by Sellers and handed to integrated couriers (GHTK, GHN, or Viettel Post) with real-time tracking synced to the Buyer’s account.',
          'Estimated transit times typically range from 1–2 business days (intra-city/major hubs) to 2–5 business days (inter-provincial/remote areas), excluding weather or carrier force majeure.',
          'Upon delivery, inspect exterior seals and record a continuous video showing all 6 sides of the parcel and unboxing to protect your rights in case of transit damage, shortage, or wrong item.',
        ],
      },
      {
        index: 3,
        id: 'delivery-section-3',
        highlightTagVi: 'Hoàn tiền 100% khi lỗi',
        highlightTagEn: '100% Fault Refund',
        titleVi: 'Điều kiện Đổi mới, Hủy đơn & Hoàn tiền',
        titleEn: 'Eligibility for Replacement, Cancellation & Refunds',
        summaryVi: 'Áp dụng trong hạn bảo chứng 48h hàng số / 168h hàng vật lý hoặc suốt kỳ hạn dịch vụ thuê bao.',
        summaryEn: 'Applies within 48h digital / 168h physical escrow windows or throughout subscription service terms.',
        clausesVi: [
          'Người mua được đổi mới miễn phí hoặc hoàn tiền 100% khi phát sinh một trong các trường hợp sau trong hạn bảo chứng (48 giờ hàng số / 168 giờ hàng vật lý) hoặc thời hạn bảo hành công bố: (a) Gian hàng không giao hàng hoặc giao trễ quá cam kết; (b) Mã code/key không hợp lệ, đã sử dụng trước đó hoặc tài khoản bị khóa ngay khi nhận; (c) Hàng vật lý giao sai mẫu mã, thiếu số lượng, hư hỏng do đóng gói/vận chuyển hoặc không đúng mô tả.',
          'Đối với dịch vụ thuê bao theo chu kỳ (VPS, tài khoản dài hạn theo tháng/năm): nếu phát sinh lỗi từ phía nhà cung cấp giữa kỳ mà Gian hàng không thể khắc phục hoặc đổi tương đương, Người mua được hoàn tiền theo tỷ lệ thời gian chưa sử dụng.',
          'Với đơn hàng vật lý chưa được Gian hàng bàn giao cho đơn vị vận chuyển, Người mua có thể gửi yêu cầu hủy đơn trực tiếp trên hệ thống.',
        ],
        clausesEn: [
          'Buyers qualify for free replacement or 100% refund within escrow (48h digital / 168h physical) or stated warranty when: (a) Seller fails to deliver or misses committed deadlines; (b) digital code/key is invalid, previously redeemed, or account is locked upon delivery; or (c) physical goods arrive damaged, incomplete, wrong variant, or materially different from description.',
          'For fixed-term/subscription digital services (VPS, monthly plans), unfixable mid-term failures require replacement or pro-rata refund for the unused period.',
          'Physical orders not yet handed over to the shipping carrier may be requested for cancellation directly on the platform.',
        ],
      },
      {
        index: 4,
        id: 'delivery-section-4',
        titleVi: 'Các Trường hợp Không Áp dụng Hoàn tiền',
        titleEn: 'Non-Refundable Exclusions',
        summaryVi: 'Sản phẩm số đã kích hoạt thành công đúng mô tả, hết hạn bảo chứng/bảo hành hoặc lỗi phát sinh do người dùng.',
        summaryEn: 'Successfully activated accurate digital items, expired windows, or buyer-caused misuse.',
        clausesVi: [
          'Sản phẩm số, mã thẻ, key bản quyền đã được bàn giao chính xác, còn nguyên giá trị và đã được Người mua sử dụng/kích hoạt thành công đúng như mô tả.',
          'Yêu cầu đổi trả/hoàn tiền gửi sau khi đã hết thời hạn bảo chứng (48h số / 168h vật lý) và hết thời hạn bảo hành công bố của Gian hàng.',
          'Sản phẩm hư hỏng do Người mua sử dụng sai hướng dẫn, tự ý thay đổi cấu hình vi phạm điều kiện bảo hành, hoặc khiếu nại không cung cấp đủ chứng cứ xác thực lỗi từ phía Gian hàng/vận chuyển.',
        ],
        clausesEn: [
          'Digital products, giftcodes, or license keys accurately delivered as described and successfully redeemed/used by the Buyer.',
          'Refund or return claims submitted after both the escrow window (48h digital / 168h physical) and any published Seller warranty have expired.',
          'Defects caused by buyer misuse, unauthorized modifications violating warranty terms, or claims lacking verifiable evidence of seller/carrier fault.',
        ],
      },
      {
        index: 5,
        id: 'delivery-section-5',
        titleVi: 'Phương thức & Thời hạn Thực hiện Hoàn tiền',
        titleEn: 'Refund Methods & Processing Timelines',
        summaryVi: 'Hoàn tức thì về Ví {coreUnitName} khi chốt tranh chấp bảo chứng; giám sát hoàn tiền trực tiếp với đơn Direct.',
        summaryEn: 'Immediate {coreUnitName} Wallet credit on escrow awards; audited direct refund enforcement for Direct gateways.',
        clausesVi: [
          'Đối với đơn hàng thanh toán qua quỹ bảo chứng Ví {coreUnitName}: ngay khi Gian hàng chấp thuận hoặc Ban Quản Trị ra phán quyết hoàn tiền, toàn bộ số tiền hoàn được cộng lại vào Ví {coreUnitName} của Người mua trong vòng 0–24 giờ.',
          'Đối với đơn hàng vật lý cần hoàn trả bưu kiện về Gian hàng: tiền bảo chứng được hoàn ngay sau khi Gian hàng xác nhận đã nhận lại hàng hoàn nguyên trạng (hoặc theo xác nhận giao hoàn thành công từ vận đơn).',
          'Đối với đơn hàng thanh toán qua Direct SePay / MoMo Direct của Gian hàng: Gian hàng có nghĩa vụ chuyển khoản hoàn tiền trực tiếp cho Người mua trong vòng 01–03 ngày làm việc sau khi xác nhận lỗi và tải biên lai hoàn tiền lên Trung tâm Tin nhắn để đối soát.',
        ],
        clausesEn: [
          'For {coreUnitName} Wallet escrow orders, approved refunds credit back to the Buyer’s {coreUnitName} Wallet within 0–24 hours of Seller acceptance or Admin arbitration.',
          'For physical returns requiring parcel return, escrowed funds release back to the Buyer once the return tracking confirms receipt in original condition.',
          'For Direct SePay / MoMo Direct orders, the Seller must issue a direct bank/MoMo refund within 01–03 business days of verified fault and upload the refund receipt in Messaging Center for audit verification.',
        ],
      },
    ],
    faqs: [
      {
        id: 'delivery-faq-1',
        qVi: 'Mua mã số AUTO_VAULT bao lâu thì nhận được hàng?',
        qEn: 'How fast are AUTO_VAULT digital items delivered?',
        aVi: 'Giao tự động 0 giây ngay sau khi thanh toán thành công; mã hiển thị tức thì tại mục "Tủ Mã / Đơn hàng của tôi".',
        aEn: 'Instantly (0 seconds) upon payment confirmation inside "My Code Vault / Orders".',
      },
      {
        id: 'delivery-faq-2',
        qVi: 'Nếu bưu kiện hàng vật lý giao tới bị rách vỏ hoặc thiếu món thì xử lý ra sao?',
        qEn: 'What if a physical parcel arrives damaged or missing items?',
        aVi: 'Giữ nguyên video mở hộp 06 mặt có mã vận đơn và bấm "Báo lỗi / Khiếu nại" ngay trong hạn 168 giờ (7 ngày) để đóng băng tiền giải ngân và yêu cầu đổi mới hoặc hoàn tiền.',
        aEn: 'Keep your 6-sided unboxing video showing the shipping label and open a dispute within the 168-hour (7-day) escrow window to freeze payout and request replacement or refund.',
      },
      {
        id: 'delivery-faq-3',
        qVi: 'Tiền hoàn cho đơn bảo chứng sẽ về đâu?',
        qEn: 'Where do escrow refunds get credited?',
        aVi: 'Tiền hoàn của đơn thanh toán qua quỹ bảo chứng sẽ được cộng trực tiếp về Ví {coreUnitName} của tài khoản mua hàng ngay sau khi chốt xử lý tranh chấp.',
        aEn: 'Escrow refunds credit directly back to the purchasing account’s {coreUnitName} Wallet upon dispute resolution.',
      },
    ],
  },

  complaint: {
    type: 'complaint',
    canonicalPathVi: '/chinh-sach-khieu-nai',
    aliasPaths: ['/complaint-policy'],
    downloadPrefix: 'complaint-policy',
    storageKey: 'wcg_legal_acceptance_complaint_v2',
    titleVi: 'Chính Sách Giải Quyết Khiếu Nại & Tranh Chấp',
    titleEn: 'Complaint & Dispute Resolution Policy',
    introVi: 'Cơ chế tiếp nhận phản ánh, quy trình xử lý tranh chấp 04 bước minh bạch, tiêu chuẩn bằng chứng và thời hạn giải quyết trên {brandName}.',
    introEn: 'Official complaint intake channels, transparent 4-step dispute arbitration, evidentiary standards, and resolution SLAs on {brandName}.',
    quickSummaryVi: 'Mọi khiếu nại phát sinh trong hạn bảo chứng (48h hàng số / 168h hàng vật lý) được đóng băng giải ngân ngay lập tức, ưu tiên thương lượng qua Chat kiểm toán và phân xử công tâm bởi Ban Quản Trị trong 03–07 ngày làm việc.',
    quickSummaryEn: 'Disputes opened within escrow (48h digital / 168h physical) freeze payout immediately, prioritize audited chat mediation, and receive impartial Admin arbitration within 03–07 business days.',
    notesVi: [
      'Khi mở khiếu nại trong hạn bảo chứng, lệnh giải ngân cho Người bán tự động bị ĐÓNG BĂNG cho đến khi có kết luận cuối cùng.',
      'Mọi trao đổi thương lượng phải giữ trong Trung tâm Tin nhắn của sàn để làm chứng cứ kiểm toán hợp lệ.',
      'Phản hồi xác nhận tiếp nhận trong vòng 24 giờ; thời hạn giải quyết tiêu chuẩn từ 03 đến 07 ngày làm việc tùy mức độ phức tạp.',
      'Các hành vi khiếu nại giả mạo sau khi đã dùng mã hợp lệ hoặc lạm dụng hoàn tiền sẽ bị từ chối và xử lý theo quy chế.',
    ],
    notesEn: [
      'Filing a dispute inside the escrow window immediately FREEZES Seller payout until final resolution.',
      'Keep all negotiation messages and proofs inside the on-platform Messaging Center for audited review.',
      'Intake acknowledgment occurs within 24 hours; standard resolution completes in 03–07 business days depending on complexity.',
      'Fraudulent claims after redeeming valid digital codes or refund abuse result in rejection and account sanctions.',
    ],
    articles: [
      {
        index: 1,
        id: 'complaint-section-1',
        titleVi: 'Phạm vi & Thời hạn Tiếp nhận Khiếu nại',
        titleEn: 'Scope & Filing Windows for Complaints',
        summaryVi: 'Bao phủ tranh chấp chất lượng hàng hóa/mã số, tiến độ giao hàng, bảo hành, sai lệch thanh toán và kháng nghị Scam Risk.',
        summaryEn: 'Covers product/code defects, delivery delays, warranties, billing discrepancies, and Scam Risk appeals.',
        clausesVi: [
          'Chính sách này áp dụng cho mọi phản ánh, khiếu nại giữa Người mua – Gian hàng hoặc giữa Người dùng với nền tảng liên quan đến chất lượng hàng hóa/sản phẩm số, bàn giao thiếu/sai, nghĩa vụ bảo hành, đối soát thanh toán và kháng nghị cảnh báo rủi ro (Scam Risk).',
          'Thời hạn gửi khiếu nại đơn hàng có bảo chứng: trong vòng 48 giờ đối với sản phẩm số và 168 giờ (7 ngày) đối với hàng vật lý kể từ thời điểm bàn giao thành công (hoặc trong thời hạn bảo hành dài hơn đã công bố trên trang sản phẩm).',
          'Đối với phản ánh về vi phạm sở hữu trí tuệ, hàng cấm hoặc lừa đảo ngoài sàn, {brandName} tiếp nhận xử lý bất cứ lúc nào ngay khi nhận đủ chứng cứ xác thực.',
        ],
        clausesEn: [
          'This policy governs all complaints and disputes between Buyers and Sellers or regarding platform services—including item/code defects, delivery shortages, warranty enforcement, payment reconciliation, and Scam Risk appeals.',
          'Standard escrow dispute windows are 48 hours for digital goods and 168 hours (7 days) for physical parcels from fulfillment/delivery (or longer where an explicit warranty applies).',
          'Reports of intellectual property infringement, prohibited goods, or fraud are accepted at any time with verifiable evidence.',
        ],
      },
      {
        index: 2,
        id: 'complaint-section-2',
        titleVi: 'Kênh Tiếp nhận Khiếu nại Chính thức',
        titleEn: 'Official Complaint Intake Channels',
        summaryVi: 'Nút Báo lỗi trong Tủ Mã / Đơn hàng, Trung tâm Tin nhắn, Hỗ trợ trực tuyến (/ho-tro), Hotline và Email pháp lý SSOT.',
        summaryEn: 'In-order Report Issue button, Messaging Center, Online Support (/en/ho-tro), Hotline, and official Email.',
        clausesVi: [
          'Kênh ưu tiên nhanh nhất cho đơn hàng: bấm trực tiếp nút "Báo lỗi / Khiếu nại" ngay trong chi tiết Đơn hàng hoặc Tủ Mã để hệ thống gắn mã đơn và tự động đóng băng giải ngân tức thì.',
          'Kênh hỗ trợ trực tuyến 24/7: truy cập trang Hỗ trợ trực tuyến (/ho-tro hoặc /ho-tro-truc-tuyen) và mở phiên Chat CSKH trực tiếp với Ban Quản Trị.',
          'Kênh liên hệ pháp lý chính thức: gọi Hotline {hotline} hoặc gửi email kèm mã đơn hàng và bằng chứng tới địa chỉ email được niêm yết đồng nhất tại mục Thông tin Đơn vị Vận hành cuối trang này và chân trang website.',
        ],
        clausesEn: [
          'Fastest order channel: click "Report Issue / Dispute" directly inside your Order detail or Code Vault to link the order ID and freeze escrow payout automatically.',
          '24/7 Online Support: visit Online Support (/en/ho-tro or /en/ho-tro-truc-tuyen) and open Live Support Chat with our administrative team.',
          'Formal legal contact: call Hotline {hotline} or email your order ID and evidence to the official email published identically in the Operator Information block below and in the site footer.',
        ],
      },
      {
        index: 3,
        id: 'complaint-section-3',
        highlightTagVi: 'Quy trình 4 bước minh bạch',
        highlightTagEn: 'Transparent 4-Step Flow',
        titleVi: 'Quy trình Xử lý Tranh chấp 04 Bước & Thời hạn Giải quyết',
        titleEn: '4-Step Dispute Arbitration & Resolution SLAs',
        summaryVi: 'Tiếp nhận trong 24h → Thương lượng Chat → Thẩm định chứng cứ → Phán quyết hoàn tiền/giải ngân trong 03–07 ngày làm việc.',
        summaryEn: '24h intake → Audited chat mediation → Evidence audit → Final ruling in 03–07 business days.',
        clausesVi: [
          'Bước 1 — Tiếp nhận & Đóng băng (Trong vòng 24 giờ): Hệ thống ghi nhận mã hồ sơ tranh chấp, tự động đóng băng lệnh giải ngân của đơn hàng liên quan và thông báo ngay cho cả Người mua và Gian hàng.',
          'Bước 2 — Thương lượng Trực tiếp (24–48 giờ đầu): Hai bên trao đổi, đối chiếu bằng chứng và thống nhất phương án đổi mới/bảo hành/hoàn tiền ngay trong Trung tâm Tin nhắn có lưu nhật ký kiểm toán.',
          'Bước 3 — Ban Quản Trị Thẩm định Độc lập: Nếu hai bên không tự thống nhất hoặc có dấu hiệu gian lận, Quản trị viên kiểm tra độc lập nhật ký kho mã AUTO_VAULT, trạng thái vận đơn GHTK/GHN/VTP, video bằng chứng và lịch sử tin nhắn.',
          'Bước 4 — Ra Phán quyết & Thi hành (03–07 ngày làm việc): Hệ thống thực thi hoàn tiền về Ví {coreUnitName}, yêu cầu Gian hàng hoàn tiền Direct hoặc giải ngân cho Gian hàng; đồng thời cập nhật Điểm Uy Tín (Trust Score) và chế tài vi phạm (nếu có).',
        ],
        clausesEn: [
          'Step 1 — Intake & Escrow Freeze (Within 24h): The platform logs the dispute ticket, automatically freezes escrowed payout on the order, and notifies both Buyer and Seller.',
          'Step 2 — Direct Mediation (First 24–48h): Both parties exchange evidence and negotiate replacement, warranty service, or refund inside the audited Messaging Center.',
          'Step 3 — Independent Admin Audit: If unresolved or fraud is suspected, Administrators independently audit AUTO_VAULT logs, courier tracking milestones, video evidence, and message transcripts.',
          'Step 4 — Ruling & Execution (03–07 Business Days): Funds refund to {coreUnitName} Wallet, direct Seller refund is enforced, or payout releases to the Seller; Trust Scores and violation sanctions update accordingly.',
        ],
      },
      {
        index: 4,
        id: 'complaint-section-4',
        titleVi: 'Tiêu chuẩn Bằng chứng & Chống Lạm dụng Tranh chấp',
        titleEn: 'Evidentiary Standards & Anti-Abuse Safeguards',
        summaryVi: 'Ưu tiên video liên tục không cắt ghép + nhật ký hệ thống; xử lý nghiêm khiếu nại giả mạo.',
        summaryEn: 'Priority weight for unedited video + system logs; strict penalties for fabricated claims.',
        clausesVi: [
          'Thứ tự ưu tiên bằng chứng: (1) Nhật ký giao dịch/giải mã AUTO_VAULT & webhook vận chuyển trực tiếp trên hệ thống; (2) Video liên tục không cắt ghép rõ thời gian (mở hộp 06 mặt hàng vật lý / quay màn hình kích hoạt lần đầu hàng số); (3) Nội dung trao đổi trong Trung tâm Tin nhắn trên sàn.',
          'Thỏa thuận qua kênh nhắn tin ngoài sàn (Zalo/Telegram cá nhân) không thay thế được chứng cứ kiểm toán trên hệ thống.',
          'Để bảo vệ Gian hàng làm ăn chân chính, hệ thống theo dõi tỷ lệ tranh chấp bất thường (ví dụ mở quá 03 tranh chấp vô căn cứ trong 30 ngày). Hành vi đã nhận hàng/kích hoạt mã hợp lệ nhưng cố tình báo lỗi giả để trục lợi sẽ bị bác đơn, trừ Điểm Uy Tín và có thể bị khóa tài khoản.',
        ],
        clausesEn: [
          'Evidentiary Priority: (1) On-platform AUTO_VAULT fulfillment logs and verified carrier webhooks; (2) continuous, unedited time-stamped video (6-sided physical unboxing / first-activation digital screen recording); (3) on-platform Messaging Center logs.',
          'Off-platform chat screenshots (personal Zalo/Telegram) cannot override verified platform audit trails.',
          'To protect honest Sellers, accounts exhibiting abusive dispute patterns (e.g., over 3 unsubstantiated claims in 30 days) or fabricating defects after valid redemption face claim rejection, Trust deductions, and account suspension.',
        ],
      },
      {
        index: 5,
        id: 'complaint-section-5',
        titleVi: 'Bảo mật Hồ sơ Khiếu nại & Giải quyết theo Pháp luật',
        titleEn: 'Dispute Confidentiality & Legal Recourse',
        summaryVi: 'Bảo mật chứng cứ hai bên; tôn trọng quyền khởi kiện/trọng tài theo pháp luật Việt Nam khi không đạt thỏa thuận.',
        summaryEn: 'Confidential evidence handling; preservation of legal remedies under Vietnamese law.',
        clausesVi: [
          'Mọi bằng chứng, chứng từ tài chính và dữ liệu cá nhân cung cấp trong hồ sơ tranh chấp chỉ được sử dụng cho mục đích xác minh giải quyết vụ việc và được bảo mật theo Chính sách Bảo mật.',
          'Trường hợp tranh chấp vượt quá thẩm quyền hòa giải nội bộ hoặc một bên không đồng ý với kết luận cuối cùng, các bên có quyền đưa vụ việc ra cơ quan bảo vệ quyền lợi người tiêu dùng hoặc Tòa án nhân dân có thẩm quyền tại Việt Nam để giải quyết theo pháp luật hiện hành.',
        ],
        clausesEn: [
          'All evidence, receipts, and personal records submitted in disputes are used strictly for resolution and safeguarded under our Privacy Policy.',
          'Where a dispute exceeds internal mediation or remains unresolved, either party retains full legal rights to pursue consumer protection authorities or competent courts in Vietnam under applicable law.',
        ],
      },
    ],
    faqs: [
      {
        id: 'complaint-faq-1',
        qVi: 'Khi tôi bấm Khiếu nại thì Người bán có rút được tiền đơn hàng đó không?',
        qEn: 'Can a Seller withdraw funds from an order while my dispute is open?',
        aVi: 'Không. Đối với đơn hàng qua quỹ bảo chứng Ví {coreUnitName}, ngay khi có khiếu nại hợp lệ, số tiền đó lập tức bị khóa đóng băng cho tới khi Ban Quản Trị chốt phương án xử lý.',
        aEn: 'No. On {coreUnitName} Wallet escrow orders, opening a timely dispute immediately freezes the escrowed payout until final Admin resolution.',
      },
      {
        id: 'complaint-faq-2',
        qVi: 'Mất bao lâu để Ban Quản Trị phản hồi và xử lý tranh chấp?',
        qEn: 'How long does Admin dispute review take?',
        aVi: 'Đội ngũ CSKH xác nhận tiếp nhận trong vòng 24 giờ và giải quyết tranh chấp tiêu chuẩn trong 03–07 ngày làm việc kể từ khi hai bên cung cấp đủ bằng chứng.',
        aEn: 'Support acknowledges intake within 24 hours and resolves standard disputes within 03–07 business days once both sides supply evidence.',
      },
      {
        id: 'complaint-faq-3',
        qVi: 'Tôi bị gắn cờ Scam Risk nhầm thì khiếu nại minh oan ở đâu?',
        qEn: 'Where do I appeal an inaccurate Scam Risk flag?',
        aVi: 'Hãy gửi chứng cứ xác thực qua Hỗ trợ trực tuyến (/ho-tro) hoặc Email pháp lý ở cuối trang để Quản trị viên thẩm định và thực hiện minh oan / đánh dấu hết hạn (EXPIRE) có nhật ký kiểm toán.',
        aEn: 'Submit ownership/resolution proof via Online Support (/en/ho-tro) or the legal email below so Administrators can audit and clear/expire (EXPIRE) the record.',
      },
    ],
  },

  service_restrictions: {
    type: 'service_restrictions',
    canonicalPathVi: '/dieu-kien-han-che-cung-cap',
    aliasPaths: ['/service-restrictions'],
    downloadPrefix: 'service-restrictions-policy',
    storageKey: 'wcg_legal_acceptance_restrictions_v2',
    titleVi: 'Điều Kiện & Hạn Chế Cung Cấp Hàng Hóa, Dịch Vụ',
    titleEn: 'Service & Supply Conditions and Restrictions',
    introVi: 'Các giới hạn về địa lý giao nhận, độ tuổi, tồn kho thật, hạn mức an toàn hệ thống, mức độ rủi ro tài khoản và danh mục từ chối cung cấp trên {brandName}.',
    introEn: 'Geographic delivery boundaries, eligibility requirements, real-inventory caps, system rate limits, risk restrictions, and refused categories on {brandName}.',
    quickSummaryVi: 'Việc cung cấp hàng hóa và dịch vụ trên {brandName} tuân thủ các điều kiện rõ ràng về phạm vi địa lý (toàn quốc Việt Nam với hàng vật lý), năng lực hành vi dân sự, Quy tắc Tồn kho Thật (= 0 ngừng bán), ngưỡng an toàn Điểm Uy Tín / Scam Risk và danh mục cấm theo pháp luật.',
    quickSummaryEn: 'Supply of goods and services on {brandName} is subject to clear geographic scope (Vietnam nationwide for physical shipping), legal capacity, Strict Real Inventory (= 0 halts supply), Trust/Scam Risk safeguards, and statutory prohibitions.',
    notesVi: [
      'Hàng hóa vật lý chỉ hỗ trợ giao trong phạm vi lãnh thổ Việt Nam qua mạng lưới GHTK, GHN và Viettel Post.',
      'Sản phẩm số/mã thẻ có thể giới hạn theo máy chủ, khu vực địa lý hoặc loại tài khoản — vui lòng đọc kỹ mô tả trước khi mua.',
      'Quy tắc Tồn kho Thật: khi số lượng kho thực tế = 0, hệ thống tự động dừng cung cấp và hiển thị HẾT HÀNG.',
      'Các giao dịch rủi ro cao (Shop Scam Risk BLOCKED) hoặc thuộc Điều 09 Hàng hóa cấm bán bị từ chối cung cấp tuyệt đối.',
    ],
    notesEn: [
      'Physical goods ship strictly within Vietnam through GHTK, GHN, and Viettel Post coverage areas.',
      'Digital codes and accounts may carry server, regional, or account-type limits—always verify specs before purchase.',
      'Strict Real Inventory Rule: when real stock reaches 0, supply halts automatically and displays OUT OF STOCK.',
      'High-risk transactions (Scam Risk BLOCKED stores) or items under Article 09 Prohibited Goods are strictly refused.',
    ],
    articles: [
      {
        index: 1,
        id: 'restrictions-section-1',
        titleVi: 'Giới hạn Địa lý & Phạm vi Cung cấp',
        titleEn: 'Geographic & Regional Supply Boundaries',
        summaryVi: 'Giao hàng vật lý toàn lãnh thổ Việt Nam; lưu ý giới hạn khu vực/máy chủ đối với mã số và gói nạp.',
        summaryEn: 'Physical shipping across Vietnam; regional/server restrictions disclosed on digital items.',
        clausesVi: [
          'Hàng hóa vật lý trên {brandName} chỉ cung cấp và giao nhận trong phạm vi lãnh thổ nước Cộng hòa Xã hội Chủ nghĩa Việt Nam thuộc vùng phục vụ của đối tác vận chuyển (GHTK, GHN, Viettel Post). Các khu vực hải đảo, vùng sâu vùng xa hoặc vùng đang phong tỏa/thiên tai có thể có thời gian giao dài hơn hoặc tạm ngưng giao nhận.',
          'Sản phẩm số, mã giftcode, key bản quyền và dịch vụ trực tuyến được bàn giao qua Internet nhưng có thể bị giới hạn vùng lãnh thổ kích hoạt (Region Lock), nền tảng hệ điều hành (iOS/Android/PC) hoặc máy chủ game cụ thể. Người mua có trách nhiệm kiểm tra kỹ thông số tương thích công bố trên trang sản phẩm trước khi thanh toán.',
        ],
        clausesEn: [
          'Physical goods on {brandName} are supplied and delivered exclusively within Vietnam inside service zones of GHTK, GHN, and Viettel Post. Offshore islands, remote communes, or disaster-affected areas may face extended transit times or temporary suspension.',
          'Digital codes, license keys, and online services deliver electronically but may carry activation region locks, OS compatibility limits (iOS/Android/PC), or server constraints published on the product page. Buyers must verify compatibility prior to checkout.',
        ],
      },
      {
        index: 2,
        id: 'restrictions-section-2',
        titleVi: 'Điều kiện Chủ thể & Năng lực Giao dịch',
        titleEn: 'User Eligibility & Legal Capacity',
        summaryVi: 'Yêu cầu từ đủ 18 tuổi hoặc có giám hộ hợp pháp; xác minh thông tin chính chủ đối với Gian hàng và rút tiền lớn.',
        summaryEn: '18+ legal capacity (or lawful guardian consent); verified identity for Sellers and large payouts.',
        clausesVi: [
          'Người sử dụng đăng ký tài khoản và thực hiện giao dịch mua bán phải từ đủ 18 tuổi và có đầy đủ năng lực hành vi dân sự theo pháp luật Việt Nam (hoặc có sự giám sát, đồng ý hợp pháp của cha mẹ/người giám hộ).',
          'Tài khoản mở Gian hàng bán hàng và tài khoản thực hiện lệnh rút số dư lớn phải cung cấp thông tin liên hệ và tài khoản ngân hàng chính chủ hợp lệ để đáp ứng yêu cầu đối soát và phòng chống rửa tiền.',
          '{brandName} có quyền tạm ngưng cung cấp dịch vụ đối với tài khoản có dấu hiệu mạo danh, dùng thông tin giả mạo hoặc bị hạn chế theo yêu cầu cơ quan chức năng.',
        ],
        clausesEn: [
          'Users registering and transacting must be at least 18 years old with full civil capacity under Vietnamese law (or act with lawful parent/guardian consent and supervision).',
          'Accounts opening a store or initiating high-value payouts must maintain valid, accurately owned contact and banking details for settlement and AML compliance.',
          '{brandName} reserves the right to restrict supply to accounts exhibiting impersonation, falsified details, or lawful authority holds.',
        ],
      },
      {
        index: 3,
        id: 'restrictions-section-3',
        titleVi: 'Hạn chế theo Tồn kho Thật, Số lượng Mua & Tần suất Kỹ thuật',
        titleEn: 'Real Inventory, Purchase Quantity & Technical Rate Limits',
        summaryVi: 'Tồn kho thật = 0 ngừng cung cấp ngay; giới hạn tần suất API 600 req/phút & tối đa 3 thiết bị.',
        summaryEn: 'Zero real stock halts supply immediately; API capped at 600 req/min and max 3 devices.',
        clausesVi: [
          'Quy tắc Tồn kho Thật: Hệ thống chỉ cho phép đặt mua trong phạm vi số lượng hàng hóa hoặc mã số còn sẵn thực tế. Khi tồn kho về 0, sản phẩm tự động khóa nút mua và hiển thị HẾT HÀNG.',
          'Với chương trình Flash Sale, quà tặng Giveaway hoặc mã ưu đãi số lượng có hạn, hệ thống có quyền giới hạn số lượng mua/nhận tối đa trên mỗi tài khoản, IP hoặc thiết bị để ngăn chặn đầu cơ và đảm bảo công bằng.',
          'Đối với truy cập tự động qua Khóa API AI cá nhân (wcg_ai_usr_*), hệ thống áp dụng giới hạn kỹ thuật tối đa 600 yêu cầu/phút/khóa, tối đa 03 thiết bị đồng thời, tắt quyền chi tiêu ví mặc định và yêu cầu hạn mức chi tiêu ngày khi kích hoạt.',
        ],
        clausesEn: [
          'Strict Real Inventory Rule: Purchases are strictly capped at genuinely available physical stock or digital vault inventory. At 0 stock, checkout locks automatically and displays OUT OF STOCK.',
          'During Flash Sales, Giveaways, or limited promotions, the platform may cap quantities per account, IP, or device to deter scalping and ensure fair access.',
          'Automated access via Personal AI API Keys (wcg_ai_usr_*) enforces technical caps of 600 requests/minute/key, max 3 concurrent devices, wallet spend disabled by default, and mandatory daily spend limits when enabled.',
        ],
      },
      {
        index: 4,
        id: 'restrictions-section-4',
        titleVi: 'Hạn chế theo Điểm Uy Tín, Rủi ro Lừa đảo & Chế độ Thí điểm',
        titleEn: 'Trust Score, Scam Risk & Pilot Feature Restrictions',
        summaryVi: 'Chặn giao dịch Shop BLOCKED, yêu cầu Trust ≥ 60 cho trả sau Daily Billing và giới hạn khu vực P2P theo Pilot.',
        summaryEn: 'Auto-blocking of BLOCKED Scam Risk shops, Trust ≥ 60 for Daily Billing postpaid, and Pilot-gated P2P access.',
        clausesVi: [
          'Các Gian hàng bị xếp hạng Scam Risk ở mức BLOCKED (từ nguồn cảnh báo chính thức NCSC/VNEID hoặc liên kết với tài khoản bị cấm do gian lận) sẽ bị hệ thống tự động chặn đặt mua/thanh toán để bảo vệ Người mua.',
          'Hình thức Thu phí trả sau hằng ngày (POSTPAID_DAILY) chỉ cung cấp cho tài khoản Người mua đạt Điểm Uy Tín từ 60 điểm trở lên; tài khoản quá hạn thanh toán sẽ bị tạm ngưng cung cấp dịch vụ định kỳ cho đến khi tất toán.',
          'Khu vực Mua bán trực tiếp 0 ₫ (Peer Direct Market) hoạt động theo cơ chế cờ thí điểm (Pilot) do Ban Quản Trị kiểm soát và chỉ hiển thị/cho phép đăng tin đối với nhóm tài khoản đủ điều kiện khi Pilot được mở.',
        ],
        clausesEn: [
          'Sellers classified as BLOCKED under Scam Risk (via official NCSC/VNEID feeds or verified links to banned fraud accounts) are automatically blocked from accepting checkouts to protect Buyers.',
          'Daily Postpaid Billing (POSTPAID_DAILY) is restricted to Buyers with a Trust Score of 60 or higher; overdue accounts face automatic service pause until settled.',
          'Zero-Fee Direct Peer Trading operates under administrative Pilot feature flags and is accessible only when enabled for eligible accounts.',
        ],
      },
      {
        index: 5,
        id: 'restrictions-section-5',
        titleVi: 'Danh mục Từ chối Cung cấp & Trường hợp Bất khả kháng',
        titleEn: 'Refused Categories & Force Majeure',
        summaryVi: 'Từ chối tuyệt đối mọi hàng hóa cấm theo Điều 09; tạm ngưng cung cấp khi bảo trì khẩn cấp hoặc bất khả kháng.',
        summaryEn: 'Absolute refusal of Article 09 Prohibited Goods; temporary pauses for emergency maintenance or force majeure.',
        clausesVi: [
          '{brandName} từ chối cung cấp, lưu trữ và xử lý giao dịch đối với toàn bộ danh mục hàng hóa, tài khoản, dữ liệu cá nhân (PII), tài khoản ngân hàng, mã độc, hàng giả và dịch vụ không có giấy phép được quy định chi tiết tại Điều 09 Điều khoản Sử dụng (/dieu-khoan#san-pham-cam-ban).',
          'Việc cung cấp dịch vụ có thể bị gián đoạn tạm thời trong các trường hợp bảo trì nâng cấp hạ tầng kỹ thuật, sự cố bất khả kháng từ nhà cung cấp viễn thông/ngân hàng/đơn vị vận chuyển, thiên tai hoặc yêu cầu bắt buộc từ cơ quan quản lý nhà nước.',
        ],
        clausesEn: [
          '{brandName} refuses to list, host, or process any goods, third-party accounts, personal data (PII), financial accounts, malware, counterfeits, or unlicensed services detailed in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban).',
          'Service supply may experience temporary interruptions during scheduled/emergency infrastructure maintenance, upstream banking/telecom/carrier outages, natural disasters, or binding regulatory directives.',
        ],
      },
    ],
    faqs: [
      {
        id: 'restrictions-faq-1',
        qVi: 'Sàn có giao hàng vật lý ra nước ngoài không?',
        qEn: 'Does the platform ship physical goods internationally?',
        aVi: 'Hiện tại hàng hóa vật lý chỉ hỗ trợ giao nhận trong phạm vi lãnh thổ Việt Nam thông qua GHTK, GHN và Viettel Post.',
        aEn: 'Currently physical shipments are delivered exclusively within Vietnam via GHTK, GHN, and Viettel Post.',
      },
      {
        id: 'restrictions-faq-2',
        qVi: 'Vì sao tôi không thấy mục Mua bán trực tiếp 0 ₫ hoặc không dùng được Trả sau hằng ngày?',
        qEn: 'Why is 0 VND Direct Peer Market hidden or Daily Postpaid unavailable?',
        aVi: 'Mua bán trực tiếp 0 ₫ chỉ hiển thị khi Ban Quản Trị kích hoạt thí điểm (Pilot), còn hình thức Trả sau hằng ngày (Daily Billing) yêu cầu tài khoản đạt Điểm Uy Tín tối thiểu 60 điểm.',
        aEn: 'Direct Peer Market appears only when enabled by Admin pilot settings, while Daily Postpaid Billing requires a minimum Buyer Trust Score of 60.',
      },
      {
        id: 'restrictions-faq-3',
        qVi: 'Vì sao một số sản phẩm không cho bấm Mua Ngay dù vẫn hiển thị trên sàn?',
        qEn: 'Why are some listings unavailable for checkout even if visible?',
        aVi: 'Theo Quy tắc Tồn kho Thật, sản phẩm hết tồn kho (= 0) hoặc Gian hàng đang bị gắn cờ cảnh báo rủi ro BLOCKED sẽ tự động khóa thanh toán để bảo vệ Người mua.',
        aEn: 'Under our Strict Real Inventory Rule and Scam Risk controls, out-of-stock items (= 0) or BLOCKED stores automatically disable checkout to protect Buyers.',
      },
    ],
  },
};

export function buildCommercePolicyDocument(
  type: CommercePolicyType,
  lang: LegalLang,
  vars: LegalBrandVars,
  cms?: LegalCmsOverride | null
): LegalDocumentBundle {
  const meta = COMMERCE_POLICIES_CATALOG[type];
  const isEn = lang === 'en';

  const version = (cms?.version || DEFAULT_COMMERCE_POLICY_VERSION).trim();
  const effectiveDate = (cms?.effectiveDate || DEFAULT_COMMERCE_POLICY_DATE).trim();
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_COMMERCE_POLICY_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_COMMERCE_POLICY_UPDATED_VI).trim();

  const pageTitle = isEn
    ? meta.titleEn
    : (cms?.title && cms.title.trim()) || meta.titleVi;

  const articles: LegalArticle[] = meta.articles.map((spec) => {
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

  const faqs: LegalFaqItem[] = meta.faqs.map((item) => ({
    id: item.id,
    question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  return {
    version,
    effectiveDate,
    lastUpdatedLabel,
    pageTitle,
    intro: interpolateLegalTokens(isEn ? meta.introEn : meta.introVi, vars),
    quickSummaryTitle: isEn ? 'Quick Summary' : 'Tóm tắt nhanh',
    quickSummaryText: interpolateLegalTokens(
      isEn ? meta.quickSummaryEn : meta.quickSummaryVi,
      vars
    ),
    importantNotes: (isEn ? meta.notesEn : meta.notesVi).map((n) =>
      interpolateLegalTokens(n, vars)
    ),
    articles,
    faqs,
    legalEntityName: (vars.legalEntityName || cms?.legalEntityNameVi || vars.brandName).trim(),
    taxCode: (vars.taxCode || '').trim(),
    legalEntityAddress: (vars.legalAddress || cms?.legalEntityAddress || '').trim(),
    legalEmail: (vars.supportEmail || cms?.legalEmail || '').trim(),
    customNotice: isEn ? (cms?.customNoticeEn || '').trim() : (cms?.customNoticeVi || '').trim(),
    customAddendum: isEn
      ? (cms?.customAddendumEn || '').trim()
      : (cms?.customAddendumVi || '').trim(),
  };
}

export function buildCommercePolicyOfflineHtml(
  type: CommercePolicyType,
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars
): string {
  return buildLegalOfflineHtml(lang, doc, vars, COMMERCE_POLICIES_CATALOG[type].canonicalPathVi);
}
