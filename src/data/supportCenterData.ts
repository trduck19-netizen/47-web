/**
 * Universal Mall — Bilingual Support Center & FAQ Knowledge Base (5 Categories, 18 Practical Q&As)
 *
 * Strictly reflects live Universal Mall workflows:
 * - Multi-industry shopping (Physical + Digital AUTO_VAULT + Licensed Games/Utilities)
 * - Trust Score (70/75 initial), Scam Risk (SAFE/CAUTION/HIGH/BLOCKED), 2-tier Shopee Vouchers
 * - 48h digital / 168h physical escrow, GHTK/GHN/Viettel Post, Direct SePay/MoMo 0%, Daily Billing
 * - User AI API Keys (wcg_ai_usr_*), On-platform Live Support Chat & Hotline
 */

import { interpolateLegalTokens, type LegalBrandVars, type LegalLang } from './legalTypes';

export interface SupportFaqEntry {
  id: string;
  question: string;
  answer: string;
}

export interface SupportCategoryGroup {
  id: 'buyers' | 'sellers' | 'orders_disputes' | 'wallet_payments' | 'account_security';
  title: string;
  subtitle: string;
  items: SupportFaqEntry[];
}

export interface SupportQuickGuideStep {
  step: string;
  title: string;
  desc: string;
}

export interface SupportCenterBundle {
  categories: SupportCategoryGroup[];
  quickSteps: SupportQuickGuideStep[];
}

interface RawSupportCategorySpec {
  id: SupportCategoryGroup['id'];
  titleVi: string;
  titleEn: string;
  subtitleVi: string;
  subtitleEn: string;
  items: Array<{
    id: string;
    qVi: string;
    qEn: string;
    aVi: string;
    aEn: string;
  }>;
}

const RAW_SUPPORT_CATEGORIES: RawSupportCategorySpec[] = [
  {
    id: 'buyers',
    titleVi: 'Dành cho Người mua',
    titleEn: 'For Buyers',
    subtitleVi: 'Chọn gian hàng uy tín, nhận mã tự động 0s và tối ưu mã giảm giá 2 tầng.',
    subtitleEn: 'Choosing verified shops, instant 0s Vault delivery, and 2-tier voucher stacking.',
    items: [
      {
        id: 'buyer-safe-shop',
        qVi: 'Làm sao kiểm tra Gian hàng có uy tín trước khi đặt mua?',
        qEn: 'How do I verify a Seller’s trustworthiness before placing an order?',
        aVi: 'Trên mỗi trang sản phẩm và gian hàng đều hiển thị hạng Điểm Uy Tín (Trust Score 0–100), đánh giá từ khách đã mua hàng thật, tồn kho thực tế và bảng Cảnh báo Rủi ro (Scam Risk). Ưu tiên gian hàng hạng TRUSTED/DIAMOND và đọc kỹ điều kiện bảo hành trước khi thanh toán.',
        aEn: 'Every product and store page displays the Seller’s Trust Score (0–100), verified buyer reviews, live stock count, and Scam Risk status. Prefer TRUSTED/DIAMOND stores and always review warranty terms before checkout.',
      },
      {
        id: 'buyer-receive-code',
        qVi: 'Tôi nhận mã thẻ, key bản quyền hoặc tài khoản số đã mua ở đâu?',
        qEn: 'Where do I receive purchased digital codes, license keys, or accounts?',
        aVi: 'Với sản phẩm giao tự động (AUTO_VAULT), ngay khi thanh toán thành công hệ thống sẽ giải mã và giao tức thì 0 giây vào mục "Tủ Mã / Đơn hàng của tôi". Với sản phẩm giao thủ công, bạn theo dõi trực tiếp tiến độ bàn giao và trao đổi trong Trung tâm Tin nhắn trên sàn.',
        aEn: 'For automated digital items (AUTO_VAULT), credentials decrypt and appear instantly (0s) inside "My Code Vault / Orders" right after payment. For manual items, track progress and keep all chat/proof inside the on-platform Messaging Center.',
      },
      {
        id: 'buyer-voucher-stack',
        qVi: 'Quy tắc cộng dồn Mã giảm giá (Voucher) trên {brandName} như thế nào?',
        qEn: 'How does Voucher stacking work on {brandName}?',
        aVi: 'Sàn áp dụng chuẩn cộng dồn 2 tầng Shopee-Style: mỗi đơn hàng có thể kết hợp tối đa 01 Mã Miễn phí Vận chuyển (Freeship) cùng 01 Mã Giảm Giá Đơn Hàng (Voucher Sàn hoặc Voucher Gian hàng) hợp lệ để tiết kiệm tối đa.',
        aEn: 'We follow Shopee-style 2-tier stacking: each order can combine up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher (Platform or Store Voucher) simultaneously.',
      },
      {
        id: 'buyer-direct-vs-escrow',
        qVi: 'Thanh toán bằng Ví {coreUnitName} khác gì so với Direct SePay / MoMo của Gian hàng?',
        qEn: 'How does {coreUnitName} Wallet checkout differ from a Seller’s Direct SePay / MoMo?',
        aVi: 'Thanh toán bằng Ví {coreUnitName} đi qua quỹ bảo chứng của sàn (giữ tiền an toàn 48h cho hàng số / 168h cho hàng vật lý). Thanh toán qua Direct SePay/MoMo chuyển thẳng tới tài khoản của Gian hàng (0% phí sàn) và Gian hàng chịu trách nhiệm hoàn tiền trực tiếp nếu đơn hủy/lỗi; sàn hỗ trợ đối soát chứng từ và xử lý kỷ luật nếu gian hàng vi phạm.',
        aEn: '{coreUnitName} Wallet checkouts route through platform escrow (48h digital / 168h physical protection). Direct SePay/MoMo settles directly to the Seller (0% platform commission), where the Seller handles direct refunds while the platform audits proof and enforces Trust penalties if violated.',
      },
    ],
  },
  {
    id: 'sellers',
    titleVi: 'Người bán & Thiết lập Gian hàng',
    titleEn: 'Sellers & Store Setup',
    subtitleVi: 'Mở gian hàng, nạp kho mã AUTO_VAULT, kiểm duyệt AI 2 lớp và tối ưu doanh thu.',
    subtitleEn: 'Opening your store, AUTO_VAULT uploads, 2-layer AI moderation, and growth tools.',
    items: [
      {
        id: 'seller-open-store',
        qVi: 'Làm thế nào để mở Gian hàng và đăng bán sản phẩm đầu tiên?',
        qEn: 'How do I open a store and publish my first product?',
        aVi: 'Bấm "Mở gian hàng" (/seller), hoàn tất thiết lập hồ sơ gian hàng, chọn loại hình sản phẩm (Vật lý hoặc Sản phẩm số), điền tiêu đề trung thực, giá bán, tồn kho thật, hình ảnh rõ nét và chính sách bảo hành rồi bấm Đăng bán.',
        aEn: 'Click "Open a Store" (/en/seller), complete your storefront profile, choose Physical or Digital product type, fill in an honest title, price, real stock, clear images, and warranty terms, then publish.',
      },
      {
        id: 'seller-ai-moderation',
        qVi: 'Vì sao sản phẩm mới đăng có thể tạm ẩn chờ duyệt (AI kiểm duyệt 2 lớp)?',
        qEn: 'Why might a new listing be held for review under 2-Layer AI Moderation?',
        aVi: 'Mọi tin đăng đều qua hệ thống AI 2 lớp kiểm tra từ khóa cấm, thông tin liên hệ ngoài sàn (SĐT/Zalo/Telegram) và tuân thủ Điều 09 Hàng hóa cấm bán. Hãy bảo đảm tiêu đề/mô tả minh bạch, đúng tồn kho thật và không chèn link giao dịch ngoài sàn để được duyệt tự động ngay.',
        aEn: 'Every listing passes through our 2-layer AI filter checking banned goods (Article 09) and off-platform contact steering (phone/Zalo/Telegram). Keep copy accurate with real stock and no external payment links for fast approval.',
      },
      {
        id: 'seller-autovault-direct',
        qVi: 'Cách nạp kho mã tự động (AUTO_VAULT) và bật Direct SePay / MoMo 0% phí sàn?',
        qEn: 'How do I load AUTO_VAULT digital stock and enable 0% Direct SePay / MoMo?',
        aVi: 'Trong Cổng Người Bán (/seller), vào mục Kho Mã để tải từng dòng mã/tài khoản (mã hóa AES-256-GCM tự động và đồng bộ số lượng tồn kho thật). Để nhận tiền trực tiếp 0% phí sàn, mở mục Cổng Thanh Toán trong Cổng Người Bán để cấu hình webhook SePay hoặc MoMo chính chủ.',
        aEn: 'Inside Seller Portal (/en/seller), open Code Vault to upload digital lines (automatically encrypted via AES-256-GCM and synced to real inventory). To accept 0% commission direct payments, configure your verified SePay or MoMo webhook inside Seller Payment Settings.',
      },
      {
        id: 'seller-affiliate-vouchers',
        qVi: 'Tính năng Liên Shop Bán Lại (Affiliate) và Voucher Gian hàng hoạt động ra sao?',
        qEn: 'How do Inter-Shop Affiliate reselling and Store Vouchers work?',
        aVi: 'Liên Shop cho phép Gian hàng liên kết phân phối lại sản phẩm được duyệt từ shop nguồn với biên độ tăng giá tối đa 500% và tự động tạm dừng nếu giá nguồn tăng gây bán lỗ. Bạn cũng có thể tự tạo Voucher Gian hàng ngay trong Cổng Người Bán để thu hút đơn hàng.',
        aEn: 'Inter-Shop Affiliate lets approved stores resell partner products with up to a 500% markup cap and automatic pause-on-loss protection. You can also create Store Vouchers inside Seller Portal to boost conversions.',
      },
    ],
  },
  {
    id: 'orders_disputes',
    titleVi: 'Đơn hàng, Vận chuyển & Khiếu nại',
    titleEn: 'Orders, Shipping & Disputes',
    subtitleVi: 'Bảo chứng 48h/168h, vận đơn GHTK/GHN/Viettel Post và quy trình khiếu nại hoàn tiền.',
    subtitleEn: '48h/168h escrow, GHTK/GHN/Viettel Post tracking, and dispute refund workflow.',
    items: [
      {
        id: 'order-escrow-window',
        qVi: 'Thời hạn bảo chứng giữ tiền (48 giờ và 168 giờ) được tính từ lúc nào?',
        qEn: 'When do the 48-hour and 168-hour escrow protection windows start?',
        aVi: 'Với sản phẩm số, mốc bảo chứng mặc định 48 giờ tính từ thời điểm hệ thống bàn giao mã/tài khoản vào Tủ Mã. Với hàng vật lý, mốc 168 giờ (7 ngày) tính từ khi đơn vị vận chuyển cập nhật giao hàng thành công. Trong thời gian này tiền chưa giải ngân cho Người bán.',
        aEn: 'For digital products, the 48-hour hold begins when credentials deliver to your Vault. For physical goods, the 168-hour (7-day) window starts once the courier marks the parcel delivered. Seller payout stays locked throughout this window.',
      },
      {
        id: 'order-shipping-tracking',
        qVi: 'Tôi theo dõi vận đơn GHTK, GHN, Viettel Post cho hàng vật lý ở đâu?',
        qEn: 'Where can I track GHTK, GHN, or Viettel Post shipments for physical orders?',
        aVi: 'Mở mục Đơn hàng trong Tài khoản để xem mã vận đơn và trạng thái hành trình cập nhật tự động theo thời gian thực từ webhook của GHTK, GHN và Viettel Post.',
        aEn: 'Open Orders in your Account dashboard to view tracking numbers and live carrier milestones synced automatically from GHTK, GHN, and Viettel Post webhooks.',
      },
      {
        id: 'order-video-proof',
        qVi: 'Tôi cần chuẩn bị bằng chứng gì nếu sản phẩm nhận được bị lỗi hoặc sai mô tả?',
        qEn: 'What evidence should I prepare if an order is defective or not as described?',
        aVi: 'Hãy giữ video quay liên tục không cắt ghép: với hàng vật lý là video quay đủ 06 mặt kiện hàng, mã vận đơn và quá trình mở hộp; với hàng số là video quay màn hình từ lúc mở Tủ Mã đến thao tác kích hoạt/đăng nhập lần đầu thấy rõ đồng hồ hệ thống và thông báo lỗi.',
        aEn: 'Record continuous, unedited video: all 6 parcel sides, shipping label, and unboxing for physical orders; or full screen video from opening your Code Vault through first login/activation with system clock and error shown for digital items.',
      },
      {
        id: 'order-open-dispute',
        qVi: 'Khi nào nên bấm "Báo lỗi / Khiếu nại" và mất bao lâu để được hoàn tiền?',
        qEn: 'When should I open a dispute and how long does a refund take?',
        aVi: 'Hãy bấm Báo lỗi/Khiếu nại ngay trong thời hạn bảo chứng (48h/168h) nếu chưa nhận được hàng, mã không hợp lệ hoặc không thể thương lượng với Gian hàng qua Chat. Lệnh giải ngân lập tức bị đóng băng để Quản trị viên đối soát; nếu khiếu nại đúng, tiền được hoàn 100% về Ví {coreUnitName}.',
        aEn: 'Open a dispute within the 48h/168h escrow window if undelivered, invalid, or unresolved in order chat. Escrow release freezes immediately for admin audit; verified claims refund 100% back to your {coreUnitName} Wallet.',
      },
    ],
  },
  {
    id: 'wallet_payments',
    titleVi: 'Ví {coreUnitName}, Thanh toán & Rút tiền',
    titleEn: '{coreUnitName} Wallet, Payments & Payouts',
    subtitleVi: 'Nạp tiền VietQR 0s, đối soát tự động, lịch rút tiền người bán và Daily Billing.',
    subtitleEn: 'Instant 0s VietQR top-ups, automated reconciliation, seller withdrawals, and Daily Billing.',
    items: [
      {
        id: 'wallet-topup',
        qVi: 'Nạp tiền vào Ví {coreUnitName} qua VietQR / SePay mất bao lâu để cộng số dư?',
        qEn: 'How long does a VietQR / SePay {coreUnitName} Wallet top-up take to credit?',
        aVi: 'Hệ thống đối soát tự động 24/7. Chỉ cần chuyển đúng số tiền và giữ nguyên nội dung chuyển khoản theo mã QR hiển thị trong mục Nạp Ví, số dư sẽ tự động cộng sau vài giây (0–30 giây). Nếu quên ghi mã giao dịch, hãy liên hệ Chat CSKH kèm biên lai.',
        aEn: 'Reconciliation runs automatically 24/7. Transfer the exact amount with the exact memo shown on your Wallet QR code to credit within seconds (0–30s). If the transfer memo was omitted, message Live Support with your receipt.',
      },
      {
        id: 'wallet-seller-payout',
        qVi: 'Người bán rút doanh thu về ngân hàng mất bao lâu và ngưỡng duyệt là bao nhiêu?',
        qEn: 'How do Seller bank withdrawals work and what is the security review threshold?',
        aVi: 'Sau khi đơn hết bảo chứng và chuyển sang số dư khả dụng, Gian hàng tạo lệnh rút về tài khoản ngân hàng chính chủ. Các lệnh rút từ 500 {coreUnitName} trở lên đi qua bước duyệt an toàn của Ban Quản Trị và giải ngân theo lịch liên ngân hàng.',
        aEn: 'Once escrowed funds become available, Sellers request withdrawals to their verified bank account. Requests of 500 {coreUnitName} or more pass through administrative security review before bank settlement.',
      },
      {
        id: 'wallet-daily-billing',
        qVi: 'Gói Thu phí định kỳ / Trả sau hằng ngày (Daily Billing) yêu cầu điều kiện gì?',
        qEn: 'What is required to use Recurring / Daily Postpaid Billing?',
        aVi: 'Hình thức Trả sau hằng ngày (POSTPAID_DAILY) yêu cầu Người mua đạt Điểm Uy Tín tối thiểu 60 điểm. Hệ thống gửi cảnh báo tự động qua In-app, Chat và Telegram trước hạn thanh toán để bạn gia hạn kịp thời, tránh bị tạm ngắt dịch vụ.',
        aEn: 'Postpaid Daily Billing (POSTPAID_DAILY) requires a minimum Buyer Trust Score of 60. Automated pre-expiry reminders fire via In-app alerts, Chat, and Telegram so you can renew before suspension.',
      },
    ],
  },
  {
    id: 'account_security',
    titleVi: 'Tài khoản, Bảo mật & API AI',
    titleEn: 'Account, Security & AI API Keys',
    subtitleVi: 'An toàn đăng nhập, Khóa API AI cá nhân (wcg_ai_usr_*) và kháng nghị Scam Risk.',
    subtitleEn: 'Account hygiene, personal AI API keys (wcg_ai_usr_*), and Scam Risk appeals.',
    items: [
      {
        id: 'sec-keep-safe',
        qVi: 'Làm sao bảo vệ tài khoản và tránh các chiêu trò lừa đảo giao dịch ngoài sàn?',
        qEn: 'How do I protect my account and avoid off-platform scams?',
        aVi: 'Đặt mật khẩu mạnh không dùng chung với trang khác, bảo vệ email đăng ký, tuyệt đối không chia sẻ phiên đăng nhập hay mã OTP, và cảnh giác mọi lời mời chuyển khoản riêng qua Zalo/Telegram để mua giá rẻ hơn.',
        aEn: 'Use a unique strong password, secure your email, never share login tokens or OTPs, and reject any invitation to pay privately via Zalo/Telegram for discounted off-platform deals.',
      },
      {
        id: 'sec-ai-api-keys',
        qVi: 'Khóa API AI cá nhân (wcg_ai_usr_*) có những giới hạn an toàn nào?',
        qEn: 'What safety limits protect Personal AI API Keys (wcg_ai_usr_*)?',
        aVi: 'Khóa API cá nhân mặc định TẮT quyền chi tiêu ví, chỉ lưu mã băm SHA-256 trên máy chủ, giới hạn tối đa 03 thiết bị và 600 yêu cầu/phút. Nếu bạn chủ động bật quyền ví cho tác nhân AI, bắt buộc phải cấu hình hạn mức chi tiêu theo ngày và có thể thu hồi khóa 1 chạm bất cứ lúc nào.',
        aEn: 'Personal AI keys disable wallet spend by default, store only SHA-256 hashes server-side, and cap access at 3 devices and 600 req/min. Enabling wallet scope requires an explicit daily spend cap and can be revoked in one click.',
      },
      {
        id: 'sec-scam-risk-appeal',
        qVi: 'Nếu Gian hàng hoặc tài khoản bị gắn cảnh báo Scam Risk nhầm thì xử lý thế nào?',
        qEn: 'What should I do if my store or account receives an inaccurate Scam Risk flag?',
        aVi: 'Hãy bấm "Chat CSKH trực tuyến" bên dưới hoặc gửi hồ sơ chứng minh quyền sở hữu hợp lệ qua kênh hỗ trợ. Quản trị viên sẽ kiểm tra, thực hiện minh oan / đánh dấu hết hạn báo cáo (EXPIRE) có nhật ký kiểm toán và hệ thống sẽ tự động tính lại điểm rủi ro tức thì.',
        aEn: 'Open "Live Support Chat" below and submit proof of legitimate ownership/resolution. Administrators will audit and clear/expire the report (EXPIRE) with a full audit log, immediately recalculating your shop risk score.',
      },
    ],
  },
];

const RAW_QUICK_STEPS_VI: Array<{ step: string; title: string; desc: string }> = [
  {
    step: '01',
    title: 'Kiểm tra Shop & Tồn kho thật',
    desc: 'Xem hạng Điểm Uy Tín (Trust Score), trạng thái Scam Risk và đánh giá thực tế trước khi đặt mua.',
  },
  {
    step: '02',
    title: 'Thanh toán bảo chứng an toàn',
    desc: 'Chọn Ví {coreUnitName} (giữ tiền 48h số / 168h vật lý) hoặc Direct SePay / MoMo phù hợp nhu cầu (COD đang mở lộ trình).',
  },
  {
    step: '03',
    title: 'Nhận hàng tức thì & Lưu bằng chứng',
    desc: 'Nhận mã 0s tại Tủ Mã hoặc nhận bưu kiện bưu chính; trao đổi và khiếu nại trực tiếp trên sàn.',
  },
];

const RAW_QUICK_STEPS_EN: Array<{ step: string; title: string; desc: string }> = [
  {
    step: '01',
    title: 'Verify Shop & Live Inventory',
    desc: 'Check Seller Trust Score, Scam Risk badge, and real buyer reviews before placing your order.',
  },
  {
    step: '02',
    title: 'Pay Safely via Protected Channels',
    desc: 'Use {coreUnitName} Wallet (48h digital / 168h physical escrow) or Direct SePay / MoMo (COD coming soon).',
  },
  {
    step: '03',
    title: 'Receive Instantly & Stay Protected',
    desc: 'Access 0s codes in your Vault or track courier parcels; keep all chat and disputes on-platform.',
  },
];

/**
 * Validates and converts an admin-configured YouTube URL into a privacy-enhanced
 * `https://www.youtube-nocookie.com/embed/<id>` URL. Returns empty string if invalid.
 */
export function toSafeYoutubeEmbedUrl(rawUrl?: string): string {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  try {
    const u = new URL(input);
    const host = u.hostname.toLowerCase();
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = u.pathname.replace(/^\//, '').split('/')[0] || '';
    } else if (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'www.youtube-nocookie.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.slice('/embed/'.length).split('/')[0] || '';
      } else if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.slice('/shorts/'.length).split('/')[0] || '';
      } else {
        videoId = u.searchParams.get('v') || '';
      }
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
    }
  } catch {
    return '';
  }
  return '';
}

export function buildSupportCenterBundle(
  lang: LegalLang,
  vars: LegalBrandVars
): SupportCenterBundle {
  const isEn = lang === 'en';
  const categories: SupportCategoryGroup[] = RAW_SUPPORT_CATEGORIES.map((cat) => ({
    id: cat.id,
    title: interpolateLegalTokens(isEn ? cat.titleEn : cat.titleVi, vars),
    subtitle: interpolateLegalTokens(isEn ? cat.subtitleEn : cat.subtitleVi, vars),
    items: cat.items.map((item) => ({
      id: item.id,
      question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
      answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
    })),
  }));

  const quickSteps = (isEn ? RAW_QUICK_STEPS_EN : RAW_QUICK_STEPS_VI).map((s) => ({
    step: s.step,
    title: interpolateLegalTokens(s.title, vars),
    desc: interpolateLegalTokens(s.desc, vars),
  }));

  return { categories, quickSteps };
}
