/**
 * Universal Mall — Structured Bilingual Terms of Service Dataset (22 Articles, VI & EN)
 *
 * Strictly aligned with actual live platform architecture & policies:
 * - Multi-industry e-commerce (Physical goods + Digital products/AUTO_VAULT + Licensed G1/G234 games/giftcodes)
 * - Multi-tier Escrow (48h default digital / 168h physical), Wallet Core (3-phase atomic pay-core), Direct SePay/MoMo (0% platform fee)
 * - Shopee-style 2-tier Vouchers (max 1 Freeship + 1 Order Discount), Daily/Cycle Billing (PREPAID_CYCLE / POSTPAID_DAILY)
 * - Zero-Fee Direct Peer Trading (Peer Direct Market — pilot-gated, 0 VND platform fee, non-custodial)
 * - Trust Score (70/75 initial, 5 tiers) & Scam Risk Screening (SHA-256 + Pepper, SAFE/CAUTION/HIGH/BLOCKED)
 * - User AI API Keys (wcg_ai_usr_*, 600 req/min, default 1 device adjustable 1..50, wallet off by default, mandatory daily spend limit)
 * - Vietnamese legal references (Civil Code 2015, Penal Code 2015 Art. 174/175/291, Cybersecurity Law 2018, Decree 13/2023/ND-CP, Personal Data Protection Law 2025)
 */

export type TermsLang = 'vi' | 'en';

export interface TermsBrandVars {
  brandName: string;
  coreUnitName: string;
  hotline: string;
  supportEmail?: string;
  zaloUrl?: string;
  telegramUrl?: string;
  siteUrl: string;
}

export interface TermsCmsOverride {
  title?: string;
  content?: string;
  version?: string;
  effectiveDate?: string;
  lastUpdatedLabelVi?: string;
  lastUpdatedLabelEn?: string;
  legalEntityNameVi?: string;
  legalEntityNameEn?: string;
  legalEntityAddress?: string;
  legalEmail?: string;
  customNoticeVi?: string;
  customNoticeEn?: string;
  customAddendumVi?: string;
  customAddendumEn?: string;
}

export interface TermsClause {
  number: string;
  id: string;
  text: string;
}

export interface TermsArticle {
  index: number;
  code: string;
  id: string;
  title: string;
  summary: string;
  clauses: TermsClause[];
  highlightTag?: string;
}

export interface TermsFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface TermsDocumentBundle {
  version: string;
  effectiveDate: string;
  lastUpdatedLabel: string;
  pageTitle: string;
  intro: string;
  quickSummaryTitle: string;
  quickSummaryText: string;
  importantNotes: string[];
  articles: TermsArticle[];
  faqs: TermsFaqItem[];
  legalEntityName: string;
  legalEntityAddress: string;
  legalEmail: string;
  customNotice: string;
  customAddendum: string;
}

interface RawArticleSpec {
  index: number;
  id: string;
  highlightTagVi?: string;
  highlightTagEn?: string;
  titleVi: string;
  titleEn: string;
  summaryVi: string;
  summaryEn: string;
  clausesVi: string[];
  clausesEn: string[];
}

interface RawFaqSpec {
  id: string;
  qVi: string;
  qEn: string;
  aVi: string;
  aEn: string;
}

export const DEFAULT_TERMS_VERSION = 'v2.0';
export const DEFAULT_TERMS_EFFECTIVE_DATE = '2026-12-05';
export const DEFAULT_TERMS_LAST_UPDATED_VI = 'Tháng 12, 2026';
export const DEFAULT_TERMS_LAST_UPDATED_EN = 'December 2026';

function interpolateTokens(template: string, vars: TermsBrandVars): string {
  return template
    .replace(/\{brandName\}/g, vars.brandName || 'Pine Universal Mall')
    .replace(/\{coreUnitName\}/g, vars.coreUnitName || 'Core')
    .replace(/\{hotline\}/g, vars.hotline || '0386.767.888')
    .replace(/\{siteUrl\}/g, vars.siteUrl || 'https://universal-mall-shop.pages.dev');
}

const RAW_IMPORTANT_NOTES_VI: string[] = [
  'Đọc kỹ toàn bộ điều khoản trước khi đăng ký tài khoản, mở gian hàng hoặc thực hiện bất kỳ giao dịch nào trên {brandName}.',
  'Phân biệt rõ: Đơn hàng có bảo chứng giữ tiền (48 giờ hàng số / 168 giờ hàng vật lý) được sàn bảo vệ qua escrow; còn khu vực Mua bán trực tiếp 0 ₫ (khi mở thí điểm) và cổng thanh toán trực tiếp về gian hàng có phạm vi trách nhiệm riêng.',
  'Chỉ đăng bán hàng hóa, mã số, tài khoản và dịch vụ hợp pháp, có quyền sở hữu hoặc quyền phân phối hợp lệ và phản ánh đúng tồn kho thực tế.',
  'Tuyệt đối không sử dụng hàng hóa, tài khoản, dữ liệu hay công cụ mua trên sàn cho hành vi lừa đảo, rửa tiền, tấn công mạng hoặc vi phạm pháp luật.',
  'Bảo vệ mật khẩu, mã OTP, phiên đăng nhập và Khóa API AI cá nhân (tắt quyền ví mặc định, đặt hạn mức chi tiêu ngày khi kích hoạt).',
  '{brandName} có quyền cập nhật điều khoản theo yêu cầu pháp luật và vận hành; việc tiếp tục sử dụng sau ngày hiệu lực đồng nghĩa bạn chấp nhận bản cập nhật.',
];

const RAW_IMPORTANT_NOTES_EN: string[] = [
  'Read these Terms carefully before registering an account, opening a store, or placing any order on {brandName}.',
  'Distinguish clearly: Escrow-protected orders (48h digital / 168h physical) are held safely by the platform; Zero-Fee Direct Peer Trading (pilot) and direct seller payment gateways carry separate settlement responsibilities.',
  'Only list legal goods, digital codes, accounts, and services that you lawfully own or are authorized to distribute, with accurate real inventory.',
  'Never use items, accounts, data, or tools purchased on the platform for fraud, money laundering, cyberattacks, or any unlawful purpose.',
  'Safeguard your password, OTP codes, login sessions, and User AI API Keys (wallet permissions disabled by default; daily spend limits mandatory when enabled).',
  '{brandName} may update these Terms for legal or operational reasons; continued use after the effective date constitutes acceptance of the updated Terms.',
];

const RAW_FAQ_SPECS: RawFaqSpec[] = [
  {
    id: 'faq-escrow',
    qVi: 'Cơ chế bảo chứng giữ tiền (48 giờ / 168 giờ) hoạt động như thế nào?',
    qEn: 'How does the multi-tier escrow protection (48h / 168h) work?',
    aVi: 'Khi thanh toán qua luồng có bảo chứng trên {brandName}, tiền đơn hàng được tạm giữ an toàn: mặc định 48 giờ (24–72 giờ tùy bảo hành sản phẩm) đối với hàng số và 168 giờ (7 ngày) đối với hàng vật lý. Tiền chỉ giải ngân cho Người bán khi bạn bấm xác nhận nhận hàng hoặc hết thời hạn bảo chứng mà không có tranh chấp.',
    aEn: 'On escrow-protected orders at {brandName}, payment funds are safely held for 48 hours by default (24–72h based on product warranty) for digital goods and 168 hours (7 days) for physical goods. Funds release to the Seller only after you confirm receipt or the hold window expires without a dispute.',
  },
  {
    id: 'faq-peer-market',
    qVi: 'Khu vực Mua bán trực tiếp 0 ₫ phí sàn có giữ tiền hộ không?',
    qEn: 'Does Zero-Fee Direct Peer Trading hold escrow funds?',
    aVi: 'Không. Khu vực Mua bán trực tiếp 0 ₫ (đang triển khai thí điểm có kiểm soát) thu 0 ₫ phí sàn và không giữ tiền hộ. Người mua và người bán tự thương lượng qua thẻ đề nghị trong chat, giữ món tạm thời (mặc định 24 giờ), tự thanh toán trực tiếp và xác nhận hoàn tất 2 chiều độc lập.',
    aEn: 'No. Zero-Fee Direct Peer Trading (controlled pilot) charges 0 VND platform fees and is strictly non-custodial. Buyers and sellers negotiate via chat offer cards, reserve an item (24h default hold), settle payment directly off-platform, and independently confirm completion.',
  },
  {
    id: 'faq-fees-direct',
    qVi: 'Phí sàn và cổng Direct SePay / Direct MoMo được tính ra sao?',
    qEn: 'How are platform fees and Direct SePay / Direct MoMo gateways calculated?',
    aVi: 'Với đơn qua quỹ bảo chứng sàn, hoa hồng tham chiếu mặc định là 5% cho hàng số và 2% cho hàng vật lý (công bố rõ tại Cổng Quản Trị Gian Hàng). Với Direct SePay và Direct MoMo, tiền chuyển thẳng về tài khoản gian hàng với 0% phí sàn (phí đối tác cổng thanh toán nếu có do gian hàng tự chi trả).',
    aEn: 'For escrow-settled orders, default reference commissions are 5% for digital items and 2% for physical items (published in Seller Center). For Direct SePay and Direct MoMo, funds transfer directly to the Seller with 0% platform fee (any third-party gateway processing fee is borne by the Seller).',
  },
  {
    id: 'faq-dispute-evidence',
    qVi: 'Khi mở khiếu nại đơn hàng tôi cần chuẩn bị bằng chứng gì?',
    qEn: 'What evidence should I prepare when opening an order dispute?',
    aVi: 'Hãy mở khiếu nại ngay trong thời hạn bảo chứng và cung cấp bằng chứng khách quan không cắt ghép: video quay liên tục từ lúc khui kiện hàng vật lý (thấy rõ mã vận đơn) hoặc video quay màn hình liên tục từ lúc nhận mã/tài khoản đến lần đăng nhập đầu tiên, kèm lịch sử chat trên sàn.',
    aEn: 'Open a dispute within the escrow hold window and provide unedited objective evidence: a continuous unboxing video clearly showing the shipping label for physical orders, or a continuous screen recording from code/account delivery through first login for digital items, alongside on-platform chat logs.',
  },
  {
    id: 'faq-trust-scam',
    qVi: 'Điểm Uy Tín (Trust Score) và Cảnh báo Scam Risk ảnh hưởng thế nào?',
    qEn: 'How do Trust Score and Scam Risk screening affect my account?',
    aVi: 'Thành viên khởi điểm 70 điểm và Gian hàng khởi điểm 75 điểm (5 hạng từ DIAMOND đến HIGH_RISK). Gói thu phí trả sau yêu cầu Điểm Uy Tín tối thiểu 60. Định danh trùng cảnh báo rủi ro lừa đảo được đánh dấu SAFE / CAUTION / HIGH / BLOCKED; gian hàng có quyền gửi kháng nghị kèm chứng cứ để Ban Quản Trị xem xét minh oan.',
    aEn: 'Members start at 70 points and Sellers at 75 points across 5 tiers (DIAMOND to HIGH_RISK). Postpaid billing requires at least 60 Trust Score. Identifiers matching scam intelligence are classified as SAFE / CAUTION / HIGH / BLOCKED; Sellers may submit evidence-backed appeals for administrative review.',
  },
  {
    id: 'faq-wallet-ban',
    qVi: 'Số dư ví {coreUnitName} hợp pháp được xử lý ra sao nếu tài khoản bị tạm khóa?',
    qEn: 'What happens to legitimate {coreUnitName} wallet balances if an account is suspended?',
    aVi: 'Số dư hợp pháp không liên quan đến tranh chấp, gian lận hay yêu cầu điều tra vẫn thuộc quyền sở hữu của người dùng. Phần tiền liên quan đến đơn hàng tranh chấp, hoàn tiền hoặc nghĩa vụ bồi thường có thể bị tạm giữ cho đến khi đối soát và xử lý xong theo quy định.',
    aEn: 'Legitimate wallet funds unrelated to disputes, fraud, or legal investigations remain your property. Funds linked to open disputes, refunds, or indemnification claims may be temporarily held pending reconciliation and resolution.',
  },
];

const RAW_ARTICLE_SPECS: RawArticleSpec[] = [
  {
    index: 1,
    id: 'legal-section-1',
    titleVi: 'Lời mở đầu & Phạm vi áp dụng',
    titleEn: 'Preamble & Scope of Application',
    summaryVi: 'Giới thiệu nền tảng {brandName} và hiệu lực ràng buộc của Điều khoản Sử dụng.',
    summaryEn: 'Introduction to {brandName} and the legally binding effect of these Terms.',
    clausesVi: [
      'Chào mừng bạn đến với {brandName} ({siteUrl}) — sàn thương mại điện tử đa ngành kết hợp nền tảng sản phẩm số, kho mã quà tặng/giftcode bản quyền, dịch vụ tiện ích và công cụ kết nối giao dịch trực tuyến.',
      'Điều khoản Sử dụng này quy định quyền, nghĩa vụ và cơ chế vận hành giữa {brandName} và mọi cá nhân, tổ chức truy cập, đăng ký tài khoản, mở gian hàng, sử dụng Cổng Quản Trị Gian Hàng (/seller), giao tiếp qua Trung tâm Tin nhắn hoặc kết nối qua Khóa API trên hệ thống.',
      'Bằng việc truy cập, tạo tài khoản, bấm xác nhận đồng ý hoặc thực hiện bất kỳ giao dịch nào, bạn xác nhận đã đọc, hiểu đầy đủ và đồng ý chịu sự ràng buộc pháp lý của Điều khoản này cùng Chính sách Bảo mật và các quy chế chuyên đề được công bố trên sàn. Nếu không đồng ý với bất kỳ nội dung nào, vui lòng ngừng sử dụng dịch vụ ngay lập tức.',
    ],
    clausesEn: [
      'Welcome to {brandName} ({siteUrl}) — a multi-industry e-commerce marketplace integrating physical goods, digital products, licensed game giftcodes, digital utilities, and online trading tools.',
      'These Terms of Service govern the rights, obligations, and operational rules between {brandName} and any individual or organization accessing the platform, registering an account, operating a store via Seller Center (/seller), messaging users, or integrating via API Keys.',
      'By accessing the platform, creating an account, clicking acceptance, or completing any transaction, you confirm that you have read, understood, and agreed to be legally bound by these Terms along with our Privacy Policy and published operational policies. If you disagree with any part, please discontinue use immediately.',
    ],
  },
  {
    index: 2,
    id: 'legal-section-2',
    titleVi: 'Định nghĩa và Giải thích thuật ngữ',
    titleEn: 'Definitions & Interpretation',
    summaryVi: 'Làm rõ các khái niệm cốt lõi được sử dụng xuyên suốt trên toàn bộ hệ thống {brandName}.',
    summaryEn: 'Clear definitions of core concepts used across the {brandName} ecosystem.',
    clausesVi: [
      '"{brandName}" hoặc "Sàn" / "Chúng tôi": Đơn vị vận hành nền tảng website, hệ thống biên Cloudflare Edge, Cổng Khách Hàng, Cổng Người Bán và các dịch vụ kỹ thuật liên quan.',
      '"Thành viên" / "Người dùng": Cá nhân hoặc tổ chức đã đăng ký tài khoản hợp lệ trên sàn, bao gồm cả Người mua và Người bán (Gian hàng).',
      '"Gian hàng" / "Người bán": Thành viên đăng ký mở cửa hàng trên hệ thống để niêm yết hàng vật lý, sản phẩm số, dịch vụ theo chu kỳ hoặc tham gia Liên Shop bán lại theo quy định.',
      '"Sản phẩm số & Kho mã tự động (AUTO_VAULT)": Hàng hóa phi vật lý bao gồm mã kích hoạt phần mềm, giftcode, tài khoản dịch vụ hợp pháp, tiện ích số được lưu trữ mã hóa AES-GCM để giao tự động hoặc giao thủ công (MANUAL).',
      '"Hàng vật lý": Hàng hóa hữu hình được đóng gói và giao nhận qua các đơn vị vận chuyển liên kết (GHTK, GHN, Viettel Post) hoặc hình thức giao nhận thỏa thuận hợp pháp.',
      '"Ví {coreUnitName}": Tài khoản số dư nội bộ trên sàn dùng để nạp tiền, thanh toán đơn hàng, nhận giải ngân doanh thu, nhận hoàn tiền và thực hiện lệnh rút tiền theo quy định.',
      '"Cơ chế Bảo chứng giữ tiền (Escrow)": Hệ thống tạm giữ tiền thanh toán của đơn hàng trong một khung thời gian bảo vệ (mặc định 48 giờ đối với hàng số và 168 giờ đối với hàng vật lý) trước khi giải ngân cho Người bán.',
      '"Cổng thanh toán trực tiếp (DIRECT_SEPAY / MOMO_DIRECT)": Cơ chế cho phép Người mua chuyển khoản trực tiếp vào tài khoản ngân hàng hoặc ví MoMo của Gian hàng và được hệ thống đối soát tự động qua webhook mã hóa.',
      '"Khu vực Mua bán trực tiếp 0 ₫ (Peer Direct Market)": Phân khu thí điểm không thu phí sàn và không giữ tiền hộ, nơi các bên tự thỏa thuận và thanh toán trực tiếp với nhau.',
      '"Điểm Uy Tín (Trust Score)" & "Cảnh báo Rủi ro Lừa đảo (Scam Risk)": Hệ thống chấm điểm hành vi giao dịch (thang 0–100) và bộ máy sàng lọc định danh rủi ro bằng mã băm một chiều nhằm bảo vệ cộng đồng.',
    ],
    clausesEn: [
      '"{brandName}", "Platform", or "We": The operator of the website, Cloudflare Edge infrastructure, Customer Storefront, Seller Center, and related technical services.',
      '"Member" or "User": Any individual or organization holding a valid registered account on the platform, including both Buyers and Sellers.',
      '"Store" or "Seller": A Member registered to list physical goods, digital products, subscription services, or inter-shop resale products on the platform.',
      '"Digital Products & Automated Vault (AUTO_VAULT)": Non-physical goods including software keys, giftcodes, lawful digital accounts, and utilities stored with AES-GCM encryption for automated or manual (MANUAL) fulfillment.',
      '"Physical Goods": Tangible merchandise packed and shipped through integrated logistics carriers (GHTK, GHN, Viettel Post) or lawful agreed delivery methods.',
      '"{coreUnitName} Wallet": The internal balance ledger on the platform used for deposits, order payments, seller payouts, refunds, and approved withdrawals.',
      '"Multi-Tier Escrow Protection": The mechanism holding order payment funds safely during a protection window (48 hours default for digital goods; 168 hours for physical goods) before releasing payout to the Seller.',
      '"Direct Payment Gateways (DIRECT_SEPAY / MOMO_DIRECT)": Mechanisms allowing Buyers to pay directly into a Seller’s bank account or MoMo wallet with automated webhook reconciliation.',
      '"Zero-Fee Direct Peer Trading (Peer Direct Market)": A pilot-gated non-custodial marketplace charging 0 VND platform fees where participants settle payments directly off-platform.',
      '"Trust Score" & "Scam Risk Screening": Our 0–100 behavioral reputation system and one-way hashed identifier risk-screening engine protecting buyers and sellers.',
    ],
  },
  {
    index: 3,
    id: 'legal-section-3',
    titleVi: 'Điều kiện tham gia, Đăng ký & Bảo mật tài khoản',
    titleEn: 'Eligibility, Registration & Account Security',
    summaryVi: 'Yêu cầu độ tuổi, giới hạn chống spam tài khoản theo IP, cấm tự mua và nghĩa vụ bảo mật.',
    summaryEn: 'Age requirements, IP registration limits, anti-self-dealing rules, and account security duties.',
    clausesVi: [
      'Người dùng phải đủ từ 18 tuổi trở lên và có đầy đủ năng lực hành vi dân sự theo quy định pháp luật Việt Nam (hoặc có sự đồng ý, giám hộ hợp pháp của cha mẹ/người giám hộ đối với người chưa đủ 18 tuổi).',
      'Hệ thống áp dụng chính sách chống tạo tài khoản hàng loạt (giới hạn mặc định tối đa 02 tài khoản mới trên cùng một địa chỉ IP trong mỗi ngày) và xác thực chống bot Cloudflare Turnstile. Nghiêm cấm hành vi tạo nhiều tài khoản để trục lợi khuyến mãi, bào voucher, gian lận Điểm Uy Tín, tự mua hàng của chính gian hàng mình (self-dealing) hoặc né tránh biện pháp xử phạt.',
      'Người dùng cam kết cung cấp thông tin đăng ký, email, số điện thoại và thông tin thanh toán/nhận hàng chính xác, trung thực và tự chịu trách nhiệm cập nhật kịp thời khi có thay đổi.',
      'Mật khẩu được máy chủ băm bảo mật theo chuẩn PBKDF2 (100.000 vòng lặp kèm muối ngẫu nhiên và pepper máy chủ). Người dùng tự bảo quản mật khẩu, mã OTP và không được cho mượn, chuyển nhượng hay mua bán tài khoản khi chưa có sự đồng ý bằng văn bản của {brandName}.',
      'Khi thay đổi mật khẩu hoặc phát hiện dấu hiệu truy cập trái phép, toàn bộ phiên đăng nhập cũ sẽ bị thu hồi tức thì. {brandName} có quyền từ chối đăng ký, tạm khóa hoặc chấm dứt tài khoản có dấu hiệu giả mạo hoặc vi phạm nghiêm trọng mà không cần báo trước.',
    ],
    clausesEn: [
      'Users must be at least 18 years old with full civil legal capacity under Vietnamese law (or act with verifiable consent and supervision of a legal guardian if under 18).',
      'The platform enforces anti-spam registration controls (capped by default at 2 new accounts per IP address per day) and Cloudflare Turnstile bot verification. Creating multiple accounts to abuse promotions/vouchers, manipulate Trust Scores, self-deal with your own store, or evade penalties is strictly prohibited.',
      'Users warrant that all registration, email, phone, shipping, and payout details provided are truthful, accurate, and kept up to date.',
      'Passwords are hashed exclusively on the server using PBKDF2 (100,000 iterations with random salt and server pepper). Users are responsible for safeguarding credentials and OTP codes and must not lend, sell, or transfer accounts without prior written consent from {brandName}.',
      'Changing a password or reporting unauthorized access immediately revokes all existing login sessions. {brandName} may refuse registration, suspend, or terminate accounts exhibiting fraud or severe violations without prior notice.',
    ],
  },
  {
    index: 4,
    id: 'legal-section-4',
    titleVi: 'Cơ chế giao dịch & Bảo chứng giữ tiền (Hàng số & Hàng vật lý)',
    titleEn: 'Order Workflow & Multi-Tier Escrow Protection',
    summaryVi: 'Quy trình đặt hàng, giao kho mã AES-GCM / giao vận vật lý, giữ tiền 48h/168h và giải ngân.',
    summaryEn: 'End-to-end fulfillment for AES-GCM digital vaults and physical shipping, 48h/168h escrow holds, and payouts.',
    clausesVi: [
      'Gian hàng niêm yết sản phẩm với thông tin rõ ràng về loại hàng (vật lý hay hàng số), giá bán, tồn kho thực tế, thời gian bảo hành và điều kiện giao nhận.',
      'Với đơn hàng thanh toán qua Ví {coreUnitName} hoặc cổng bảo chứng sàn, khoản tiền thanh toán được ghi nhận vào trạng thái tạm giữ bảo chứng (HOLD) trên sổ cái gian hàng trước khi giải ngân.',
      'Đối với sản phẩm số có kho mã tự động (AUTO_VAULT), hệ thống chỉ giải mã AES-GCM và bàn giao mã sau khi bước trừ tiền nguyên tử thành công 100%. Với sản phẩm giao tay (MANUAL), Người bán phải bàn giao đúng hạn cam kết trong mô tả sản phẩm.',
      'Đối với hàng vật lý, hệ thống hỗ trợ tính cước và tạo vận đơn qua các đối tác vận chuyển liên kết (GHTK, GHN, Viettel Post) và đồng bộ trạng thái vận đơn tự động. Thời gian giao hàng thực tế phụ thuộc vào tuyến vận chuyển của đối tác bưu chính.',
      'Thời hạn bảo chứng kiểm tra đơn hàng được áp dụng đa tầng: mặc định 48 giờ (hoặc trong khung 24–72 giờ theo cấu hình bảo hành sản phẩm) đối với sản phẩm số, và 168 giờ (07 ngày) đối với hàng vật lý kể từ thời điểm đơn hàng được ghi nhận thanh toán/giao hàng theo quy chế từng loại.',
      'Trong thời hạn bảo chứng, Người mua có quyền bấm "Xác nhận đã nhận hàng" để giải ngân sớm cho Người bán, hoặc mở khiếu nại nếu phát hiện lỗi/sai mô tả. Khi Người mua xác nhận hoàn tất hoặc hết thời hạn bảo chứng mà không phát sinh tranh chấp, tiền đơn hàng (sau khi khấu trừ phí dịch vụ nếu có) được tự động giải ngân sang số dư khả dụng của Người bán.',
      'Sau thời điểm đơn hàng đã hoàn tất giải ngân cho Người bán, {brandName} không còn nắm giữ khoản tiền đó và không chịu trách nhiệm hoàn tiền qua cơ chế escrow; mọi yêu cầu bảo hành phát sinh sau thời hạn này (nếu có) sẽ do Người bán xử lý trực tiếp theo cam kết của gian hàng.',
    ],
    clausesEn: [
      'Sellers must publish truthful listings specifying product type (physical or digital), price, real stock quantity, warranty duration, and fulfillment conditions.',
      'For orders settled through {coreUnitName} Wallet or platform escrow, payment funds are recorded as HOLD on the seller ledger pending verification and release.',
      'For automated digital vault products (AUTO_VAULT), codes are decrypted via AES-GCM and delivered only after atomic balance deduction succeeds. For manual fulfillment (MANUAL), Sellers must deliver within their published timeframe.',
      'For physical merchandise, the platform calculates shipping fees and generates waybills with integrated carriers (GHTK, GHN, Viettel Post) with idempotent status synchronization. Actual transit times depend on carrier operations.',
      'Escrow inspection windows apply by product tier: 48 hours by default (24–72 hours based on product warranty configuration) for digital products, and 168 hours (7 days) for physical products.',
      'During the escrow window, Buyers may click "Confirm Received" for immediate release or open a dispute if deliverables are defective or misdescribed. Upon Buyer confirmation or expiry of the hold window without a dispute, net proceeds (after applicable fees) release automatically to the Seller’s available balance.',
      'Once funds are released to the Seller, {brandName} no longer holds those funds and cannot provide escrow refunds; any post-release warranty claims are handled directly between Buyer and Seller according to the Seller’s stated warranty.',
    ],
  },
  {
    index: 5,
    id: 'legal-section-5',
    highlightTagVi: 'Thí điểm 0 ₫ phí sàn',
    highlightTagEn: '0 VND Fee Pilot',
    titleVi: 'Quy định riêng cho Mua bán trực tiếp 0 ₫ (Peer Direct Market)',
    titleEn: 'Zero-Fee Direct Peer Trading (Peer Direct Market)',
    summaryVi: 'Cơ chế 0 ₫ phí sàn, không giữ tiền hộ (non-custodial), giữ món nguyên tử và xác nhận 2 chiều.',
    summaryEn: '0 VND platform fee, non-custodial direct settlement, atomic item hold, and mutual confirmation.',
    clausesVi: [
      'Khu vực Mua bán trực tiếp 0 ₫ phí sàn là phân khu giao dịch đồ vật lý đã qua sử dụng / giao dịch trực tiếp 1 món mỗi tin, được vận hành theo chế độ thí điểm có kiểm soát (có thể bật/tắt theo cấu hình máy chủ).',
      'Sàn cam kết áp dụng mức phí nền tảng 0 ₫ (bằng không) cho các giao dịch trong phân khu này và tách biệt hoàn toàn khỏi hệ thống đơn hàng thương mại, Ví {coreUnitName}, Voucher, kho mã số và cổng SePay/MoMo.',
      'MIỄN TRỪ GIỮ TIỀN HỘ (NON-CUSTODIAL): Trong khu vực Mua bán trực tiếp 0 ₫, {brandName} KHÔNG thu hộ, KHÔNG giữ tiền bảo chứng (escrow) và KHÔNG xác thực giao dịch chuyển khoản hay tiền mặt giữa hai bên. Người mua và Người bán tự chịu hoàn toàn trách nhiệm khi kiểm tra hàng hóa, thỏa thuận phí giao nhận và thanh toán trực tiếp ngoài sàn.',
      'Khi hai bên đạt thỏa thuận qua thẻ đề nghị trong chat (PEER_OFFER_CARD), hệ thống áp dụng cơ chế giữ món nguyên tử trong thời hạn thỏa thuận (từ 01 đến 168 giờ, mặc định 24 giờ) để ngăn việc bán trùng cùng một món đồ cho nhiều người.',
      'Giao dịch chỉ chuyển sang hoàn tất khi cả hai bên xác nhận độc lập. Sau khi một bên đã bấm xác nhận hoàn tất giao dịch, bên còn lại không được phép tự ý bấm hủy đơn phương; nếu có mâu thuẫn, các bên phải dùng chức năng Báo sự cố để khóa trạng thái giữ món và gửi bằng chứng cho Ban Quản Trị xem xét xử lý vi phạm tài khoản.',
    ],
    clausesEn: [
      'Zero-Fee Direct Peer Trading (Peer Direct Market) is a controlled-pilot section dedicated to direct single-item physical trades, toggled by server-side rollout configuration.',
      'The platform strictly applies a 0 VND platform fee to trades in this section and isolates them completely from standard marketplace orders, {coreUnitName} Wallet, Vouchers, digital code vaults, and SePay/MoMo gateways.',
      'NON-CUSTODIAL DISCLAIMER: Within Zero-Fee Direct Peer Trading, {brandName} does NOT collect payments, does NOT hold escrow funds, and does NOT verify cash or bank transfers between parties. Buyers and Sellers assume full responsibility for inspecting items, agreeing on delivery fees, and settling payments directly off-platform.',
      'Once both parties accept an offer via the in-chat PEER_OFFER_CARD, the system enforces an atomic single-active hold (1 to 168 hours, defaulting to 24 hours) to prevent double-selling the same item.',
      'A trade completes only upon independent confirmation by both parties. Once either party has confirmed completion, unilateral cancellation is blocked; disagreements must be raised via Incident Report to preserve the reserved lock and allow administrative review of account conduct.',
    ],
  },
  {
    index: 6,
    id: 'legal-section-6',
    titleVi: 'Quyền & Nghĩa vụ của Gian hàng, Liên Shop & Nguồn hàng API',
    titleEn: 'Seller, Inter-Shop Affiliate & External Supplier Obligations',
    summaryVi: 'Quy tắc tồn kho thật, trung thực nguồn hàng, Liên Shop bán lại và nghiêm cấm lôi kéo ngoài sàn.',
    summaryEn: 'Strict real inventory, truthful listings, inter-shop resale rules, and anti-off-platform solicitation.',
    clausesVi: [
      'Gian hàng bảo đảm mọi hàng hóa, mã số, tài khoản và dịch vụ đăng bán đều hợp pháp, thuộc quyền sở hữu hoặc quyền phân phối hợp lệ, không xâm phạm quyền sở hữu trí tuệ và khớp 100% với mô tả, hình ảnh và chế độ bảo hành đã công bố.',
      'Quy tắc Tồn kho Thật: Gian hàng chỉ được niêm yết số lượng hàng hóa thực có trong kho. Khi tồn kho thật bằng 0, sản phẩm bắt buộc hiển thị trạng thái HẾT HÀNG; nghiêm cấm hành vi tạo tồn kho ảo hoặc đăng bán hàng không có khả năng bàn giao.',
      'Với tính năng Liên Shop bán lại (Inter-Shop Affiliate) và Kết nối Nhà cung cấp API ngoài: Gian hàng phải tuân thủ quy trình xét duyệt của Quản trị viên, không đặt biên độ tăng giá vượt trần quy định (mặc định tối đa 500%), chấp nhận cơ chế tự động tạm dừng khi phát hiện bán lỗ và tuân thủ giới hạn tần suất gọi API (600 yêu cầu/phút/khóa).',
      'NGHIÊM CẤM LÔI KÉO GIAO DỊCH NGOÀI SÀN: Đối với các đơn hàng thuộc luồng mua bán thương mại có bảo chứng trên sàn, Gian hàng tuyệt đối không được chèo kéo, điều hướng Người mua chuyển khoản ngoài hệ thống (qua Telegram, Zalo, số tài khoản riêng không khai báo) nhằm né tránh cơ chế bảo chứng và quản lý rủi ro. Hành vi vi phạm có thể bị khóa gian hàng vĩnh viễn và đóng băng số dư liên quan.',
      'Gian hàng có nghĩa vụ hỗ trợ khách hàng kịp thời qua Trung tâm Tin nhắn, cung cấp chứng từ/bằng chứng đối soát khi có khiếu nại và thanh toán đầy đủ các khoản phí dịch vụ, phí chu kỳ hoặc công nợ hợp lệ phát sinh.',
    ],
    clausesEn: [
      'Sellers warrant that all listed goods, digital codes, accounts, and services are lawful, validly owned or authorized for resale, non-infringing, and 100% consistent with published descriptions, media, and warranty terms.',
      'Strict Real Inventory Rule: Sellers must list only genuinely available inventory. When real stock reaches 0, products must display OUT OF STOCK; artificial stock inflation or phantom listings are strictly prohibited.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain administrative approval where required, observe markup caps (default 500% maximum), accept automated pause-on-loss safeguards, and stay within API rate limits (600 requests/minute/key).',
      'PROHIBITION ON OFF-PLATFORM SOLICITATION: For standard escrow-protected marketplace orders, Sellers are strictly prohibited from soliciting buyers to pay outside the platform (via Telegram, Zalo, or undeclared bank accounts) to bypass escrow or risk controls. Violations risk permanent store termination and related balance freezes.',
      'Sellers must respond promptly via on-platform messaging, supply fulfillment evidence during disputes, and pay all applicable platform fees, billing cycles, or legitimate balances due.',
    ],
  },
  {
    index: 7,
    id: 'legal-section-7',
    titleVi: 'Quyền và Nghĩa vụ của Người mua',
    titleEn: 'Buyer Rights & Obligations',
    summaryVi: 'Nghĩa vụ kiểm tra hàng trong hạn bảo chứng, ghi hình bằng chứng và sử dụng hợp pháp.',
    summaryEn: 'Timely inspection duties, evidentiary recording recommendations, and lawful usage.',
    clausesVi: [
      'Người mua có quyền xem đầy đủ thông tin sản phẩm, Điểm Uy Tín, cảnh báo rủi ro gian hàng (Scam Risk) và áp dụng hợp lệ các mã giảm giá (Voucher) trước khi xác nhận đặt hàng.',
      'Người mua có trách nhiệm kiểm tra ngay tình trạng sản phẩm vật lý khi nhận bưu kiện hoặc kiểm tra hoạt động của mã/tài khoản số ngay sau khi nhận bàn giao, trong phạm vi thời hạn bảo chứng (48 giờ hàng số / 168 giờ hàng vật lý).',
      'Để bảo vệ tối đa quyền lợi khi phát sinh tranh chấp, Người mua được khuyến nghị quay video liên tục không cắt ghép: quay rõ 6 mặt bưu kiện và mã vận đơn khi mở hàng vật lý, hoặc quay màn hình liên tục từ thời điểm nhận mã/thông tin sản phẩm số đến thao tác đăng nhập/kích hoạt lần đầu.',
      'Người mua cam kết sử dụng sản phẩm, dịch vụ mua được cho mục đích hợp pháp, tuân thủ pháp luật Việt Nam và chính sách của bên thứ ba liên quan. Nghiêm cấm hành vi nhận hàng đúng cam kết nhưng cố tình mở tranh chấp giả mạo, báo lỗi sai sự thật hoặc lạm dụng hoàn tiền để trục lợi.',
    ],
    clausesEn: [
      'Buyers have the right to review full product details, Seller Trust Scores, Scam Risk warnings, and eligible Vouchers before confirming checkout.',
      'Buyers must inspect physical parcels upon delivery or test digital codes/accounts promptly upon receipt within the applicable escrow protection window (48h digital / 168h physical).',
      'To protect dispute rights, Buyers are strongly advised to capture continuous, unedited video evidence: recording all sides of the package and shipping label while unboxing physical orders, or continuous screen video from digital delivery through first login/activation.',
      'Buyers must use purchased items and services lawfully in compliance with Vietnamese law and applicable third-party policies. Filing fraudulent disputes, fabricating defects after receiving working items, or abusing refunds is strictly prohibited.',
    ],
  },
  {
    index: 8,
    id: 'legal-section-8',
    titleVi: 'Thanh toán, Ví nội bộ, Cổng trực tiếp (SePay/MoMo), Voucher & Phí',
    titleEn: 'Payments, Wallet, Direct Gateways (SePay/MoMo), Vouchers & Fees',
    summaryVi: 'Cơ chế Ví {coreUnitName} 3 pha nguyên tử, Direct SePay/MoMo, Daily Billing, Voucher 2 tầng và biểu phí.',
    summaryEn: '3-phase atomic wallet checkout, Direct SePay/MoMo settlement, recurring billing, 2-tier vouchers, and fees.',
    clausesVi: [
      'Tiền tệ giao dịch hiển thị trên sàn là Đồng Việt Nam (VNĐ) hoặc đơn vị quy đổi nội bộ ({coreUnitName}) theo cấu hình hiển thị của hệ thống. Khi thanh toán đa gian hàng bằng Ví {coreUnitName}, hệ thống thực thi cơ chế 3 pha nguyên tử (khóa đơn cha → trừ số dư có điều kiện → bàn giao & hoàn tác tự động nếu lỗi) để loại bỏ nguy cơ trừ tiền kép hoặc thất thoát mã.',
      'Biểu phí dịch vụ sàn cho các giao dịch qua quỹ bảo chứng được công bố minh bạch trong Cổng Quản Trị Gian Hàng (mức tham chiếu mặc định: 5% đối với sản phẩm số và 2% đối với hàng vật lý). Mọi thay đổi trọng yếu về biểu phí sẽ được thông báo trước khi áp dụng.',
      'Rút tiền Người bán: Yêu cầu rút số dư khả dụng về tài khoản ngân hàng chính chủ được xử lý theo lịch đối soát của ngân hàng/đối tác thanh toán. Các lệnh rút từ ngưỡng kiểm soát trở lên (mặc định 500 {coreUnitName}) sẽ đi qua bước phê duyệt an toàn của Ban Quản Trị; phí chuyển khoản ngân hàng (nếu có) do người rút chịu.',
      'Cổng thanh toán trực tiếp của Gian hàng (DIRECT_SEPAY & MOMO_DIRECT): Khi Người mua chọn thanh toán qua cổng riêng của Gian hàng, tiền được chuyển thẳng tới tài khoản ngân hàng hoặc ví MoMo của Gian hàng đó với mức phí hoa hồng sàn mặc định 0% (phí xử lý cổng đối tác nếu có do Gian hàng chịu). Hệ thống đối soát tự động qua webhook mã hóa. Lưu ý: vì tiền chuyển trực tiếp cho Gian hàng, Gian hàng chịu trách nhiệm trực tiếp về việc hoàn tiền nếu đơn hủy/lỗi; sàn hỗ trợ đối soát chứng từ và xử lý kỷ luật (trừ Điểm Uy Tín, khóa cổng thanh toán) nếu Gian hàng vi phạm.',
      'Gói Thu phí định kỳ & Trả sau hằng ngày (PREPAID_CYCLE / POSTPAID_DAILY): Các dịch vụ thuê bao theo chu kỳ đối soát qua Direct SePay yêu cầu Người mua đạt Điểm Uy Tín tối thiểu 60 điểm đối với hình thức trả sau. Hệ thống gửi cảnh báo tự động đa kênh (In-app, Chat, Telegram, Webhook HMAC) trước khi hết hạn; nếu quá hạn thanh toán sau thời gian ân hạn, Gian hàng có quyền tạm ngắt dịch vụ theo chính sách đã công bố.',
      'Quy tắc cộng dồn Voucher 2 tầng (Shopee-Style): Mỗi đơn hàng được áp dụng tối đa 01 Mã Miễn phí Vận chuyển (Freeship) kết hợp cùng 01 Mã Giảm Giá Đơn Hàng hợp lệ; tổng giá trị chiết khấu được tính độc lập và không vượt quá giá trị đơn hàng để không phát sinh số tiền âm.',
    ],
    clausesEn: [
      'Transactions are denominated in Vietnamese Dong (VND) or the internal settlement unit ({coreUnitName}). Multi-shop wallet checkouts execute via a 3-phase atomic protocol (parent lock → conditional debit → fulfillment with automatic rollback on failure) preventing double charges or leaked codes.',
      'Reference platform commissions on escrow-settled orders are published transparently in Seller Center (default reference: 5% for digital items and 2% for physical items). Material fee adjustments will be announced in advance.',
      'Seller Withdrawals: Payout requests from available balances to verified bank accounts settle according to banking partner schedules. Withdrawals at or above the review threshold (default 500 {coreUnitName}) undergo administrative security approval; any bank transfer fees are borne by the requester.',
      'Direct Seller Payment Gateways (DIRECT_SEPAY & MOMO_DIRECT): When Buyers choose a Seller’s direct gateway, funds go straight to the Seller’s bank or MoMo account with 0% default platform commission (third-party gateway fees, if any, are borne by the Seller) and are reconciled via signed webhooks. Because funds go directly to the Seller, the Seller bears direct refund responsibility; the platform assists with audit trails and enforces Trust penalties or gateway locks against non-compliant Sellers.',
      'Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY): Postpaid subscription access requires a minimum Buyer Trust Score of 60. Automated alerts dispatch across In-app, Chat, Telegram, and HMAC Webhooks prior to expiry; if payment remains overdue past the grace period, Sellers may suspend service per published terms.',
      'Two-Tier Voucher Stacking: Each order accepts at most one (1) Freeship Voucher and one (1) Order Discount Voucher computed independently, capped so the payable total never falls below zero.',
    ],
  },
  {
    index: 9,
    id: 'san-pham-cam-ban',
    highlightTagVi: 'Tuân thủ pháp luật VN',
    highlightTagEn: 'Strict Compliance',
    titleVi: 'Hàng hóa, Dịch vụ & Hành vi bị cấm',
    titleEn: 'Prohibited Goods, Services & Conduct',
    summaryVi: 'Danh mục cấm tuyệt đối theo pháp luật Việt Nam (BLHS 2015, Luật An ninh mạng, NĐ 13/2023 & Luật BVDLCN 2025).',
    summaryEn: 'Strictly prohibited items & acts under Vietnamese law (Penal Code 2015, Cybersecurity Law, Decree 13/2023 & PDPL 2025).',
    clausesVi: [
      '{brandName} nghiêm cấm niêm yết, mua bán, trao đổi hoặc quảng bá mọi hàng hóa, sản phẩm số và dịch vụ vi phạm pháp luật Việt Nam. Mọi vi phạm sẽ bị gỡ bỏ ngay lập tức, khóa vĩnh viễn tài khoản, đóng băng số dư liên quan và phối hợp cung cấp hồ sơ cho cơ quan có thẩm quyền khi có yêu cầu.',
      'Cấm mua bán tài khoản cá nhân của người khác, tài khoản đã định danh (KYC) bằng giấy tờ của bên thứ ba, SIM đăng ký tên người khác, tài khoản bị đánh cắp/hack hoặc có nguồn gốc trái phép. *(Lưu ý: tài khoản dịch vụ/nội dung số do chính Người bán tự tạo, tự phát triển và thuộc quyền sở hữu hợp pháp không vi phạm pháp luật và chính sách nền tảng có thể được xem xét lưu hành theo quy định kiểm duyệt.)*',
      'Cấm tuyệt đối việc mua bán, thu thập, phát tán trái phép dữ liệu cá nhân (PII): ảnh CCCD/CMND/hộ chiếu, ảnh chân dung KYC, danh sách số điện thoại, địa chỉ, hồ sơ y tế, dữ liệu tài chính hoặc cơ sở dữ liệu rò rỉ.',
      'Cấm mua bán, cho thuê, môi giới tài khoản ngân hàng, ví điện tử, thẻ tín dụng/thẻ ghi nợ, cổng thanh toán đứng tên người khác hoặc công cụ trung gian phục vụ giao dịch tài chính bất hợp pháp (căn cứ Điều 291 Bộ luật Hình sự 2015 về tội thu thập, tàng trữ, trao đổi, mua bán, công khai hóa trái phép thông tin về tài khoản ngân hàng).',
      'Cấm công cụ tấn công mạng, mã độc, virus, spyware, ransomware, công cụ DDoS, bộ công cụ phishing/spam, phần mềm bẻ khóa (crack/keygen lậu), hướng dẫn phạm tội, nội dung xâm hại trẻ em (CSAM), vũ khí, vật liệu nổ, chất ma túy, thuốc kê đơn không phép và hàng quốc cấm.',
      'Cấm hàng hóa/dịch vụ lừa đảo, không có giá trị sử dụng thực, dịch vụ KYC giả, mô hình làm giàu bất chính, rửa tiền, luân chuyển dòng tiền phi pháp hoặc sử dụng sản phẩm mua trên sàn để chiếm đoạt tài sản (căn cứ Điều 174 & Điều 175 Bộ luật Hình sự 2015).',
      'Cấm hàng giả, hàng nhái, hàng hóa vật lý không rõ nguồn gốc/cấm lưu hành, sản phẩm vi phạm bản quyền, phần mềm phân phối lại không có giấy phép, dịch vụ nạp/game trực tuyến không có giấy phép G1/G234 theo quy định hoặc nội dung vi phạm quyền sở hữu trí tuệ của bên thứ ba.',
      'Cấm nội dung kích động thù hận, bạo lực, đồi trụy, tổ chức đánh bạc/cá độ trái phép, giả mạo cơ quan nhà nước hoặc xâm phạm an ninh quốc gia, trật tự an toàn xã hội.',
      'Các hành vi trên chịu sự điều chỉnh nghiêm ngặt của Luật Bảo vệ dữ liệu cá nhân 2025, Nghị định 13/2023/NĐ-CP, Bộ luật Hình sự 2015 (sửa đổi, bổ sung) và Luật An ninh mạng 2018.',
    ],
    clausesEn: [
      '{brandName} strictly prohibits listing, buying, selling, or promoting any goods, digital items, or services violating Vietnamese law. Violations result in immediate removal, permanent account termination, related balance freezes, and full cooperation with law enforcement.',
      'Buying or selling third-party personal accounts, KYC-verified accounts registered with another person’s ID, SIM cards registered to others, or hacked/stolen accounts is strictly banned. *(Note: lawful digital accounts created, grown, and legitimately owned by the Seller may be permitted subject to moderation, applicable law, and platform rules.)*',
      'Trading, harvesting, or distributing unauthorized personal data (PII)—including national IDs/CCCD/passports, KYC portraits, phone lists, home addresses, medical/financial records, or leaked databases—is strictly banned.',
      'Buying, selling, renting, or brokering bank accounts, e-wallets, credit/debit cards, or payment accounts registered to others is strictly prohibited (citing Article 291 of Vietnam’s 2015 Penal Code).',
      'Cyberattack tools, malware, spyware, ransomware, DDoS tools, phishing/spam kits, pirated software/cracks, crime manuals, child sexual abuse material (CSAM), weapons, explosives, narcotics, and unlicensed prescription drugs are strictly banned.',
      'Fraudulent listings, worthless/deceptive goods, fake KYC services, money laundering, illicit fund transfers, or using purchased items to commit fraud or misappropriation are strictly banned (citing Articles 174 & 175 of the 2015 Penal Code).',
      'Counterfeit items, illicit or unverified physical goods, pirated digital content, unauthorized software resales, unlicensed G1/G234 online game services, and listings infringing third-party intellectual property rights are strictly prohibited.',
      'Hate speech, violence, pornography, illegal gambling, impersonating government authorities, or content undermining national security and social order are strictly prohibited.',
      'These prohibitions are enforced under Vietnam’s Personal Data Protection Law 2025, Decree 13/2023/ND-CP, the 2015 Penal Code (as amended), and the 2018 Cybersecurity Law.',
    ],
  },
  {
    index: 10,
    id: 'legal-section-10',
    titleVi: 'Hệ thống Điểm Uy Tín (Trust Score) & Cảnh báo Lừa đảo (Scam Risk)',
    titleEn: 'Trust Score & Scam Risk Screening System',
    summaryVi: 'Cơ chế chấm điểm uy tín 0–100, sàng lọc định danh băm một chiều và quyền kháng nghị minh oan.',
    summaryEn: '0–100 behavioral reputation scoring, one-way hashed scam screening, and appeal rights.',
    clausesVi: [
      'Điểm Uy Tín (Trust Score) được tính tự động trên thang 0–100 để phản ánh lịch sử giao dịch lành mạnh: Thành viên khởi điểm 70 điểm và Gian hàng khởi điểm 75 điểm, phân thành 5 hạng gồm DIAMOND (≥ 90), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40) và HIGH_RISK (< 40).',
      'Để chống gian lận đẩy điểm (buff uy tín), hệ thống chỉ cộng điểm uy tín cho giao dịch đạt giá trị tối thiểu theo cấu hình (mặc định 10.000 {coreUnitName}) và giới hạn tối đa 03 lần cộng điểm trong vòng 30 ngày giữa cùng một cặp Người mua – Gian hàng.',
      'Điểm Uy Tín sẽ bị khấu trừ tự động kèm nhật ký công khai nội bộ khi xảy ra hành vi tiêu cực: quá hạn chu kỳ thanh toán trả sau, bị khóa cổng thanh toán do sai phạm, thua tranh chấp do lỗi cố ý hoặc bị báo cáo/chặn hợp lệ.',
      'Hệ thống Cảnh báo Rủi ro Lừa đảo (Scam Risk) thực hiện sàng lọc định danh thanh toán/liên hệ (Số tài khoản ngân hàng, SĐT, Facebook, TikTok, Tên miền, Email) bằng cơ chế băm một chiều SHA-256 kết hợp khóa bí mật máy chủ (Pepper Salt), tuyệt đối không công khai dữ liệu thô trái phép.',
      'Mức cảnh báo rủi ro gồm 4 tầng: SAFE, CAUTION (≥ 30 điểm rủi ro), HIGH (≥ 70 điểm rủi ro) và BLOCKED (chỉ kích hoạt bởi nguồn cảnh báo chính thức NCSC/VNEID hoặc liên kết với tài khoản bị cấm nội bộ). Gian hàng/Người dùng bị gắn cảnh báo có quyền gửi kháng nghị kèm chứng cứ xác thực; khi kháng nghị được chấp thuận hoặc báo cáo hết hiệu lực, Quản trị viên thực hiện cập nhật minh oan / đánh dấu hết hạn (EXPIRE) có nhật ký kiểm toán đầy đủ và tính lại điểm rủi ro tức thì.',
    ],
    clausesEn: [
      'Trust Score is calculated automatically on a 0–100 scale reflecting verified transaction history: Members start at 70 and Sellers start at 75 across five tiers — DIAMOND (≥ 90), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40), and HIGH_RISK (< 40).',
      'To prevent reputation manipulation, positive Trust points accrue only on qualifying transactions meeting configured value thresholds (default 10,000 {coreUnitName}) and are capped at 3 positive awards per 30 days per Buyer–Seller pair.',
      'Trust Score is automatically deducted with logged audit trails for adverse events such as overdue postpaid billing cuts, payment gateway locks for non-compliance, lost disputes due to fault, or verified abuse blocks.',
      'Scam Risk Screening evaluates payment and contact identifiers (bank account, phone, Facebook, TikTok, domain, email) using one-way SHA-256 hashing with a server-side Pepper Salt, without exposing raw third-party PII.',
      'Risk tiers span four levels: SAFE, CAUTION (risk score ≥ 30), HIGH (≥ 70), and BLOCKED (triggered exclusively by official NCSC/VNEID alerts or verified links to internally banned accounts). Flagged Sellers may submit evidence-backed appeals; approved clearances or manual expirations (EXPIRE) are logged with full audit trails and trigger immediate score recalculation.',
    ],
  },
  {
    index: 11,
    id: 'legal-section-11',
    titleVi: 'Cơ chế Giải quyết Khiếu nại, Tranh chấp & Hoàn tiền',
    titleEn: 'Dispute Resolution, Claims & Refund Policy',
    summaryVi: 'Quy trình đóng băng giải ngân, thương lượng qua chat kiểm toán, trọng số bằng chứng và chống lạm dụng.',
    summaryEn: 'Escrow freeze workflow, audited chat mediation, evidentiary weights, refund criteria, and anti-abuse thresholds.',
    clausesVi: [
      'Người mua có quyền gửi yêu cầu khiếu nại ngay trong thời hạn bảo chứng (48 giờ hàng số / 168 giờ hàng vật lý) khi hàng hóa không đúng mô tả, sai số lượng, mã không hoạt động/đã qua sử dụng, không được giao đúng hạn hoặc có dấu hiệu gian lận.',
      'Ngay khi khiếu nại được mở hợp lệ, trạng thái bảo chứng của đơn hàng chuyển sang DISPUTED và tự động đóng băng lệnh giải ngân cho đến khi có kết luận cuối cùng.',
      'Hai bên được khuyến khích thương lượng thiện chí trực tiếp qua Trung tâm Tin nhắn của sàn. Quản trị viên có quyền truy cập kiểm toán chỉ đọc (DISPUTE_AUDIT) đối với hội thoại của đơn hàng đang tranh chấp để đối chiếu thỏa thuận và lịch sử giao nhận.',
      'Bằng chứng có trọng số cao nhất bao gồm: video quay liên tục không cắt ghép từ lúc mở hàng hoặc nhận mã/đăng nhập lần đầu, nhật ký giải mã kho mã hệ thống, dữ liệu webhook vận chuyển/thanh toán và lịch sử chat nội bộ. Nếu một bên không phản hồi trong thời hạn quy định, Ban Quản Trị có quyền ra quyết định căn cứ trên bằng chứng hiện có.',
      'Chính sách hoàn tiền / đổi mã: Người mua được hoàn tiền 100% về Ví {coreUnitName} (hoặc đổi mã thay thế 1-chạm nếu hai bên thống nhất) khi Gian hàng giao trễ/không giao, bằng chứng xác nhận sản phẩm lỗi do Người bán, đơn thất bại được hệ thống xác nhận hoặc hai bên đồng thuận hoàn tiền trong chat.',
      'Cơ chế chống lạm dụng & bảo vệ chất lượng kho: Người mua có từ 03 khiếu nại bị từ chối trong vòng 30 ngày sẽ bị gắn cờ lạm dụng tranh chấp và hạn chế quyền lợi. Ngược lại, lô sản phẩm số của Gian hàng có tỷ lệ báo lỗi đạt từ 25% trở lên (trên tối thiểu 05 đơn/mã) sẽ tự động bị đóng băng để kiểm định. Quyết định giải quyết tranh chấp của Ban Quản Trị là quyết định cuối cùng trong phạm vi vận hành của sàn.',
    ],
    clausesEn: [
      'Buyers may file a dispute within the active escrow window (48h digital / 168h physical) if an item is misdescribed, short-delivered, defective/already redeemed, undelivered on time, or suspected of fraud.',
      'Upon opening a valid dispute, the order’s escrow status transitions to DISPUTED, freezing seller payout until final resolution.',
      'Parties are encouraged to negotiate in good faith via on-platform messaging. Administrators hold read-only audit access (DISPUTE_AUDIT) to disputed order threads to inspect agreements and fulfillment logs.',
      'Highest evidentiary weight is accorded to continuous, unedited unboxing or first-login screen recordings, platform vault decryption logs, carrier/payment webhook records, and on-platform chat histories. Failure to respond within the prescribed deadline authorizes administration to rule based on available evidence.',
      'Refund & Exchange Criteria: Buyers receive a 100% refund to their {coreUnitName} Wallet (or a 1-tap replacement code if mutually agreed) when the Seller fails to deliver on time, evidence confirms seller-side defect, the system confirms a failed fulfillment, or both parties record mutual refund agreement.',
      'Anti-Abuse & Batch Quality Controls: Buyers accumulating 3 or more rejected disputes within 30 days are flagged for dispute abuse. Conversely, digital product batches exceeding a 25% error rate (across at least 5 deliveries) are automatically frozen for inspection. Administrative dispute rulings are final within platform operations.',
    ],
  },
  {
    index: 12,
    id: 'legal-section-12',
    titleVi: 'Hệ thống Xử phạt, Đóng băng số dư & Kháng nghị',
    titleEn: 'Graduated Penalties, Balance Holds & Appeals',
    summaryVi: 'Thang xử lý minh bạch dựa trên chứng cứ, xử phạt tức thì lỗi nghiêm trọng và quyền kháng nghị.',
    summaryEn: 'Evidence-based graduated enforcement, immediate bans for severe breaches, and appeal procedures.',
    clausesVi: [
      'Mọi quyết định xử phạt trên {brandName} đều dựa trên bằng chứng khách quan, nhật ký kiểm toán hệ thống, báo cáo xác minh hoặc kết luận kiểm duyệt của Ban Quản Trị.',
      'Thang xử lý theo mức độ đối với vi phạm thông thường: (a) Lần 1: Cảnh báo chính thức ghi vào hồ sơ tài khoản; (b) Lần 2: Cảnh báo tăng nặng, trừ Điểm Uy Tín và giám sát chặt; (c) Lần 3: Hạn chế số lượng sản phẩm/quyền bán, đóng băng lô hàng hoặc tạm khóa cổng thanh toán trực tiếp; (d) Lần 4: Tạm đình chỉ hoạt động gian hàng hoặc áp dụng điều kiện ký quỹ/phí giám sát đặc biệt; (e) Lần 5: Chấm dứt tài khoản và đóng cửa gian hàng vĩnh viễn.',
      'Xử phạt tức thì không qua nhắc nhở: Áp dụng khóa tài khoản vĩnh viễn ngay lần vi phạm đầu tiên đối với hành vi bán hàng cấm tại Điều 09, giao dịch tài khoản ngân hàng/dữ liệu cá nhân, phát tán mã độc, lừa đảo có tổ chức, rửa tiền, tấn công hệ thống hoặc lôi kéo giao dịch ngoài sàn gây thiệt hại nghiêm trọng.',
      'Tương tự, Người mua vi phạm (tạo tranh chấp giả mạo, lạm dụng hoàn tiền, spam tài nguyên, gian lận thanh toán hoặc gây hại cho gian hàng) chịu thang xử phạt tương ứng từ cảnh báo, trừ Điểm Uy Tín, hạn chế tính năng trả sau/khiếu nại cho tới khóa tài khoản vĩnh viễn.',
      'Quyền kháng nghị: Tài khoản bị xử phạt có quyền gửi kháng nghị kèm chứng cứ xác thực qua kênh Hỗ trợ chính thức. Nếu kháng nghị có cơ sở, Ban Quản Trị sẽ điều chỉnh hoặc gỡ bỏ án phạt và khôi phục Điểm Uy Tín tương ứng.',
      'Xử lý số dư khi bị khóa: Số dư hợp pháp không liên quan đến giao dịch gian lận, tranh chấp đang mở, nghĩa vụ hoàn tiền hoặc yêu cầu phong tỏa của cơ quan chức năng vẫn thuộc quyền sở hữu của người dùng và được hướng dẫn đối soát rút tiền sau khi hoàn tất nghĩa vụ liên quan.',
    ],
    clausesEn: [
      'All enforcement actions on {brandName} are grounded in objective evidence, system audit logs, verified reports, or administrative moderation findings.',
      'Graduated enforcement ladder for standard breaches: (a) 1st offense: formal logged warning; (b) 2nd offense: escalated warning, Trust Score deduction, and heightened monitoring; (c) 3rd offense: listing caps, batch freezes, or direct gateway lock; (d) 4th offense: temporary store suspension or enhanced compliance restrictions; (e) 5th offense: permanent account termination and store closure.',
      'Immediate Zero-Tolerance Termination: First-time severe violations—including prohibited items under Article 09, payment accounts/PII trading, malware, organized fraud, money laundering, cyberattacks, or damaging off-platform solicitation—result in immediate permanent banning without prior warnings.',
      'Buyers committing violations (fraudulent disputes, refund abuse, system spam, payment fraud, or defrauding sellers) face parallel penalties ranging from warnings, Trust deductions, and feature restrictions up to permanent account termination.',
      'Appeals: Penalized users may submit evidence-backed appeals via official support channels. Successful appeals result in penalty reversal/adjustment and Trust Score restoration.',
      'Post-Ban Balance Handling: Legitimate balances unconnected to fraud, open disputes, refunds, indemnification, or law enforcement holds remain the user’s property and may be reconciled for withdrawal once all pending obligations clear.',
    ],
  },
  {
    index: 13,
    id: 'legal-section-13',
    titleVi: 'Khóa API AI Cá nhân & Sử dụng Tự động hóa',
    titleEn: 'User AI API Keys & Automated Integrations',
    summaryVi: 'Giới hạn 600 req/phút, mặc định 1 thiết bị (tùy chỉnh 1–50), tắt quyền ví mặc định và bắt buộc hạn mức chi ngày.',
    summaryEn: '600 req/min rate cap, default 1-device limit (adjustable 1–50), wallet permissions off by default, and mandatory daily spend limits.',
    clausesVi: [
      '{brandName} cung cấp tính năng Khóa API AI cá nhân (tiền tố wcg_ai_usr_) cho phép Thành viên kết nối trợ lý AI hoặc công cụ tự động hóa hợp pháp trong phạm vi quyền thành viên của chính mình (xem hồ sơ, mua sắm, đánh giá đơn đã mua, quản lý gian hàng của chính mình, thông báo).',
      'Khóa thô chỉ hiển thị duy nhất một lần lúc khởi tạo; máy chủ chỉ lưu mã băm SHA-256. Người dùng chịu toàn bộ trách nhiệm bảo mật khóa và mọi yêu cầu phát sinh từ khóa do mình tạo ra.',
      'Bảo vệ tài chính mặc định: Toàn bộ nhóm quyền liên quan đến Ví {coreUnitName} (xem ví, nạp, chi tiêu, rút tiền) đều TẮT mặc định khi tạo khóa. Khi người dùng chủ động bật quyền chi tiêu trong phiên web đã đăng nhập, bắt buộc phải thiết lập hạn mức chi tiêu tối đa theo ngày (daily_spend_limit); mọi yêu cầu vượt hạn mức sẽ bị từ chối nguyên tử mà không trừ tiền.',
      'Kiểm soát thiết bị, tốc độ & kiểm toán: Mỗi khóa giới hạn tối đa 600 yêu cầu/phút và mặc định 01 thiết bị đồng thời (chủ khóa có thể điều chỉnh linh hoạt từ 1 đến 50 thiết bị; xác định ưu tiên qua X-Device-Id và IP; vượt ngưỡng sẽ chặn HTTP 403 và phát cảnh báo an toàn). Toàn bộ lịch sử gọi API được lưu nhật ký kiểm toán tối thiểu 30 ngày.',
      'Nghiêm cấm sử dụng Khóa API hoặc bot/script để truy cập endpoint quản trị, đổi mật khẩu/email, thu thập dữ liệu trái phép (scraping vượt chuẩn), tạo đơn ảo hoặc gây quá tải hạ tầng Cloudflare Edge.',
    ],
    clausesEn: [
      '{brandName} provides User AI API Keys (prefixed wcg_ai_usr_) enabling Members to connect personal AI assistants or lawful automation tools strictly within their own member scopes (profile, shopping, verified-purchase reviews, own-store management, notifications).',
      'Raw API keys are displayed only once upon creation; the server stores only SHA-256 hashes. Users bear full responsibility for key confidentiality and all actions authenticated with their keys.',
      'Wallet Safety by Default: All {coreUnitName} Wallet scopes (view, deposit, spend, withdraw) are DISABLED by default. Enabling spending scopes requires an authenticated web session and a mandatory daily spend limit (daily_spend_limit); requests exceeding the cap fail atomically without debiting funds.',
      'Device, Rate & Audit Controls: Each key is limited to 600 requests/minute and defaults to 1 concurrent device (adjustable by the key owner from 1 to 50 devices; tracked via X-Device-Id and IP; exceeding the cap triggers HTTP 403 blocking and security alerts). All API calls are retained in audit logs for at least 30 days.',
      'Using API keys, bots, or scripts to probe admin endpoints, alter credentials, perform abusive scraping, generate fake orders, or overload Cloudflare Edge infrastructure is strictly prohibited.',
    ],
  },
  {
    index: 14,
    id: 'legal-section-14',
    titleVi: 'Kho Game, Giftcode Miễn phí & Nội dung Cộng đồng',
    titleEn: 'Licensed Games, Free Giftcodes & Community Content',
    summaryVi: 'Quy định phân phối giftcode game có giấy phép G1/G234 và tính trung thực của đánh giá người dùng.',
    summaryEn: 'G1/G234 licensed game giftcode distribution and verified-buyer review integrity.',
    clausesVi: [
      'Danh mục game và mã quà tặng (giftcode) miễn phí trên {brandName} ưu tiên đồng bộ từ các tựa game có giấy phép phát hành hợp lệ (G1/G234 — Cục PTTH&TTĐT) và các sự kiện công khai từ nhà phát hành.',
      'Mã quà tặng miễn phí và chiến dịch Giveaway có thể bị giới hạn số lượng, thời hạn sử dụng hoặc điều kiện máy chủ/tài khoản theo quy định của nhà phát hành game; sàn không cam kết mọi mã cộng đồng chia sẻ sẽ còn hạn vô thời hạn.',
      'Chỉ những tài khoản đã phát sinh giao dịch thật hợp lệ mới có quyền đăng đánh giá sản phẩm và chấm sao Gian hàng. Nghiêm cấm bình luận spam, quảng cáo trái phép, công kích cá nhân hoặc tạo đánh giá sai lệch nhằm hạ uy tín đối thủ.',
    ],
    clausesEn: [
      'The game catalog and free giftcode archive on {brandName} prioritizes officially licensed titles (G1/G234 licenses) and public promotional events from official publishers.',
      'Free giftcodes and Giveaway campaigns may carry redemption limits, expiration dates, or server/account eligibility conditions set by game publishers; the platform does not warrant indefinite validity for community-shared codes.',
      'Only accounts with verified completed purchases may submit product reviews and Seller ratings. Spam, unauthorized advertising, personal harassment, or fabricated reviews aimed at boosting or defaming stores are strictly prohibited.',
    ],
  },
  {
    index: 15,
    id: 'legal-section-15',
    titleVi: 'Quyền Sở hữu Trí tuệ',
    titleEn: 'Intellectual Property Rights',
    summaryVi: 'Bảo hộ tài sản trí tuệ của sàn, trách nhiệm bản quyền của Gian hàng và quy trình gỡ bỏ vi phạm.',
    summaryEn: 'Ownership of platform assets, Seller copyright warranties, and takedown procedures.',
    clausesVi: [
      'Toàn bộ giao diện, mã nguồn, thiết kế đồ họa, logo, nhãn hiệu, cấu trúc cơ sở dữ liệu, tài liệu hướng dẫn và nội dung vận hành trên {brandName} thuộc quyền sở hữu hoặc quyền sử dụng hợp pháp của chúng tôi. Không cá nhân, tổ chức nào được sao chép, chỉnh sửa, phân phối lại hoặc khai thác thương mại khi chưa có chấp thuận bằng văn bản.',
      'Gian hàng giữ quyền sở hữu hoặc chịu hoàn toàn trách nhiệm pháp lý đối với hình ảnh, mô tả, thương hiệu và sản phẩm do mình đăng tải; đồng thời cấp cho {brandName} quyền hiển thị, tối ưu hóa định dạng (như nén WebP) và quảng bá hợp lệ các nội dung đó nhằm phục vụ vận hành sàn.',
      'Nếu bạn là chủ sở hữu quyền sở hữu trí tuệ và phát hiện nội dung vi phạm trên sàn, vui lòng gửi thông báo kèm tài liệu chứng minh quyền sở hữu qua kênh Liên hệ tại Điều 22 để chúng tôi xác minh và gỡ bỏ kịp thời.',
    ],
    clausesEn: [
      'All interfaces, source code, graphic designs, logos, trademarks, database structures, guides, and operational content on {brandName} are owned by or lawfully licensed to us. Unauthorized copying, modification, redistribution, or commercial exploitation is prohibited without written consent.',
      'Sellers retain ownership of—and bear sole legal responsibility for—the images, descriptions, trademarks, and listings they upload, and grant {brandName} a license to display, optimize (such as WebP compression), and promote such listings for marketplace operations.',
      'Intellectual property owners who identify infringing content may submit a notice with proof of ownership via our official contact channels in Article 22 for prompt review and takedown.',
    ],
  },
  {
    index: 16,
    id: 'legal-section-16',
    titleVi: 'Miễn trừ Bảo đảm & Giới hạn Trách nhiệm',
    titleEn: 'Disclaimers & Limitation of Liability',
    summaryVi: 'Vai trò trung gian công nghệ, các trường hợp miễn trừ, trần bồi thường 3 tháng phí và cam kết vận hành.',
    summaryEn: 'Technology intermediary role, liability exclusions, 3-month fee cap, and platform commitments.',
    clausesVi: [
      'Dịch vụ của {brandName} được cung cấp trên cơ sở "nguyên trạng" ("as is") và "theo khả năng sẵn có" ("as available"). Chúng tôi nỗ lực duy trì tính ổn định cao trên hạ tầng Cloudflare Edge nhưng không bảo đảm tuyệt đối hệ thống sẽ không bao giờ gián đoạn hay không phát sinh lỗi kỹ thuật ngoài ý muốn.',
      'Trừ các sản phẩm do chính gian hàng chính thức của sàn trực tiếp phát hành, {brandName} đóng vai trò là nền tảng trung gian công nghệ kết nối Người bán và Người mua; chúng tôi không phải là nhà sản xuất, nhà phân phối hay đại lý của Gian hàng độc lập.',
      '{brandName} không chịu trách nhiệm đối với: (a) tổn thất phát sinh từ giao dịch tự thỏa thuận ngoài sàn hoặc trong khu vực Mua bán trực tiếp 0 ₫ không giữ tiền hộ; (b) sai sót nhập nhầm thông tin thanh toán, nội dung chuyển khoản hoặc địa chỉ giao hàng từ phía Người dùng; (c) chia sẻ mật khẩu/Khóa API cho bên thứ ba; hoặc (d) hậu quả do Người dùng sử dụng sản phẩm trái pháp luật.',
      'Trần giới hạn trách nhiệm: Trong mọi trường hợp pháp luật cho phép, tổng mức trách nhiệm bồi thường tối đa của {brandName} đối với mọi khiếu nại phát sinh từ hoặc liên quan đến việc sử dụng dịch vụ sẽ không vượt quá tổng số phí dịch vụ mà Người dùng đã thực trả cho {brandName} trong 03 (ba) tháng gần nhất liên quan trực tiếp đến sự kiện gây thiệt hại.',
      'Cam kết cốt lõi của {brandName}: Chúng tôi cam kết vận hành cơ chế giữ tiền bảo chứng (48h/168h) công bằng và minh bạch, giải quyết tranh chấp căn cứ bằng chứng khách quan, thông báo trước các thay đổi trọng yếu về phí/điều khoản, tuân thủ Chính sách Bảo mật và tôn trọng quyền rút số dư hợp pháp của Người dùng.',
    ],
    clausesEn: [
      '{brandName} services are provided on an "as is" and "as available" basis. While we strive for high availability on Cloudflare Edge infrastructure, we do not guarantee uninterrupted or completely error-free operation.',
      'Except for products explicitly published by our official store, {brandName} operates strictly as a technology intermediary connecting independent Sellers and Buyers, and is not a manufacturer, distributor, or agent of third-party Sellers.',
      '{brandName} is not liable for: (a) losses from off-platform arrangements or non-custodial Zero-Fee Direct Peer Trading; (b) inaccurate payment references, bank details, or shipping addresses entered by Users; (c) user-shared passwords or API keys; or (d) unlawful use of purchased items.',
      'Liability Cap: To the maximum extent permitted by law, {brandName}’s aggregate liability for any claim arising out of or relating to the platform shall not exceed the total service fees actually paid by the User to {brandName} during the most recent three (3) months directly related to the event giving rise to liability.',
      'Our Core Commitments: {brandName} commits to administering escrow protection (48h/168h) fairly and transparently, adjudicating disputes based on objective evidence, announcing material fee or policy changes in advance, upholding our Privacy Policy, and honoring legitimate withdrawal rights.',
    ],
  },
  {
    index: 17,
    id: 'legal-section-17',
    titleVi: 'Bồi thường (Indemnification)',
    titleEn: 'Indemnification',
    summaryVi: 'Trách nhiệm bồi thường của Người dùng/Gian hàng đối với khiếu nại bên thứ ba do lỗi vi phạm của mình.',
    summaryEn: 'User and Seller obligations to indemnify the platform against third-party claims arising from breaches.',
    clausesVi: [
      'Người dùng đồng ý bồi thường, bảo vệ và giữ cho {brandName}, ban điều hành, nhân sự và các đối tác kỹ thuật không bị thiệt hại trước mọi khiếu nại, yêu cầu bồi thường, tổn thất, tiền phạt và chi phí pháp lý hợp lý phát sinh từ việc Người dùng vi phạm Điều khoản này, vi phạm pháp luật hoặc xâm phạm quyền hợp pháp của bên thứ ba.',
      'Gian hàng chịu toàn bộ trách nhiệm pháp lý và nghĩa vụ bồi thường đối với các tranh chấp, khiếu kiện từ bên thứ ba liên quan đến nguồn gốc hàng hóa, chất lượng sản phẩm, tài khoản, dữ liệu, bản quyền hoặc quyền phân phối sản phẩm mà Gian hàng đăng bán trên sàn.',
    ],
    clausesEn: [
      'Users agree to indemnify, defend, and hold harmless {brandName}, its operators, personnel, and technical partners from any claims, damages, losses, regulatory fines, and reasonable legal fees arising out of User breach of these Terms, violation of law, or infringement of third-party rights.',
      'Sellers bear sole legal and financial responsibility for third-party claims concerning the provenance, quality, legality, accounts, data, copyright, or distribution authorization of products they list on the platform.',
    ],
  },
  {
    index: 18,
    id: 'legal-section-18',
    titleVi: 'Sự kiện Bất khả kháng (Force Majeure)',
    titleEn: 'Force Majeure',
    summaryVi: 'Miễn trừ chậm trễ do thiên tai, gián đoạn hạ tầng mạng, ngân hàng, cổng thanh toán hoặc vận chuyển.',
    summaryEn: 'Excused performance delays caused by natural disasters, infrastructure/cloud outages, or banking/carrier disruptions.',
    clausesVi: [
      '{brandName} không bị coi là vi phạm nghĩa vụ và được miễn trừ trách nhiệm đối với việc chậm trễ hoặc gián đoạn dịch vụ phát sinh từ các sự kiện khách quan nằm ngoài khả năng kiểm soát hợp lý, bao gồm nhưng không giới hạn ở: thiên tai, hỏa hoạn, dịch bệnh, chiến tranh, bạo loạn, mất điện diện rộng, đứt cáp quang quốc tế, sự cố hạ tầng đám mây/máy chủ bên thứ ba, tấn công mạng quy mô lớn, gián đoạn hệ thống ngân hàng/SePay/MoMo/đơn vị vận chuyển hoặc quyết định bắt buộc từ cơ quan nhà nước có thẩm quyền.',
      'Khi xảy ra sự kiện bất khả kháng, {brandName} sẽ nỗ lực thông báo kịp thời tới cộng đồng và áp dụng các biện pháp kỹ thuật khả thi để khôi phục dịch vụ cũng như bảo toàn dữ liệu sổ cái tài chính.',
    ],
    clausesEn: [
      '{brandName} shall not be deemed in breach or held liable for service delays or interruptions resulting from events beyond reasonable control, including natural disasters, fires, pandemics, war, civil unrest, power outages, undersea cable cuts, third-party cloud/infrastructure outages, large-scale cyberattacks, disruptions at banking/SePay/MoMo/logistics partners, or mandatory government orders.',
      'Upon a Force Majeure event, {brandName} will notify users promptly where feasible and take commercially reasonable measures to restore services and safeguard financial ledger integrity.',
    ],
  },
  {
    index: 19,
    id: 'legal-section-19',
    titleVi: 'Tạm ngừng & Chấm dứt Dịch vụ',
    titleEn: 'Suspension & Termination of Service',
    summaryVi: 'Quyền ngừng sử dụng của Người dùng, quyền chấm dứt của sàn và xử lý số dư tồn đọng.',
    summaryEn: 'User voluntary closure, platform termination rights, and post-termination balance reconciliation.',
    clausesVi: [
      'Người dùng có quyền ngừng sử dụng dịch vụ bất cứ lúc nào. Trước khi yêu cầu đóng tài khoản, Người dùng cần hoàn tất mọi đơn hàng đang mở, kết thúc các chu kỳ thu phí còn nợ và thực hiện rút toàn bộ số dư khả dụng hợp pháp trong Ví {coreUnitName}.',
      '{brandName} có quyền tạm ngừng một phần tính năng hoặc chấm dứt vĩnh viễn tài khoản nếu phát hiện vi phạm Điều khoản, gian lận thanh toán, rủi ro rửa tiền, bán hàng cấm, gây mất an toàn hệ thống hoặc theo yêu cầu của cơ quan nhà nước có thẩm quyền.',
      'Việc chấm dứt dịch vụ không làm mất hiệu lực các nghĩa vụ đã phát sinh trước thời điểm chấm dứt (gồm xử lý đơn hàng đang giao, giải quyết khiếu nại mở, bồi thường thiệt hại, bảo mật và tuân thủ pháp luật).',
    ],
    clausesEn: [
      'Users may discontinue using the platform at any time. Before requesting account closure, Users should finalize all open orders, settle outstanding billing cycles, and withdraw all eligible available funds from their {coreUnitName} Wallet.',
      '{brandName} may restrict features, suspend, or permanently terminate accounts for Terms violations, payment fraud, AML risks, prohibited listings, platform security threats, or lawful authority orders.',
      'Termination does not extinguish obligations accrued prior to termination, including in-flight orders, open disputes, indemnification duties, confidentiality, and legal compliance.',
    ],
  },
  {
    index: 20,
    id: 'legal-section-20',
    titleVi: 'Tuân thủ Pháp luật, AML/CTF & Luật Điều chỉnh',
    titleEn: 'Legal Compliance, AML/CTF & Governing Law',
    summaryVi: 'Nghĩa vụ thuế, phòng chống rửa tiền, hợp tác cơ quan chức năng và thẩm quyền giải quyết tranh chấp.',
    summaryEn: 'Tax duties, AML/CTF compliance, authority cooperation, Vietnamese governing law, and dispute forums.',
    clausesVi: [
      'Người dùng và Gian hàng tự chịu trách nhiệm kê khai, nộp các loại thuế, phí theo quy định pháp luật hiện hành đối với thu nhập và doanh thu phát sinh từ hoạt động mua bán trên sàn.',
      'Người dùng cam kết tuân thủ đầy đủ quy định về phòng chống rửa tiền (AML), chống tài trợ khủng bố (CTF), bảo vệ dữ liệu cá nhân và an ninh mạng. Nghiêm cấm các cá nhân, tổ chức thuộc danh sách cấm vận hoặc sử dụng sàn để hợp thức hóa dòng tiền phi pháp.',
      '{brandName} có quyền từ chối, tạm giữ hoặc báo cáo các giao dịch có dấu hiệu bất thường, gian lận tài chính hoặc theo yêu cầu bằng văn bản hợp lệ của cơ quan chức năng có thẩm quyền.',
      'Điều khoản Sử dụng này được điều chỉnh và giải thích theo pháp luật nước Cộng hòa Xã hội Chủ nghĩa Việt Nam. Mọi tranh chấp phát sinh mà các bên không thể giải quyết qua thương lượng trong vòng 30 ngày sẽ được đưa ra giải quyết tại Trọng tài thương mại hoặc Tòa án nhân dân có thẩm quyền tại Việt Nam.',
    ],
    clausesEn: [
      'Users and Sellers are solely responsible for reporting and paying all applicable taxes and duties arising from income or sales generated on the platform.',
      'Users must comply with anti-money laundering (AML), counter-terrorist financing (CTF), personal data protection, and cybersecurity laws. Sanctioned individuals/entities and illicit fund laundering are strictly barred.',
      '{brandName} may decline, hold, or report suspicious transactions exhibiting financial fraud or respond to valid written directives from competent authorities.',
      'These Terms are governed by and construed in accordance with the laws of the Socialist Republic of Vietnam. Any dispute unresolved through good-faith negotiation within 30 days shall be submitted to competent commercial arbitration or a competent People’s Court in Vietnam.',
    ],
  },
  {
    index: 21,
    id: 'legal-section-21',
    titleVi: 'Bảo mật Dữ liệu & Thông báo Vi phạm Dữ liệu',
    titleEn: 'Data Protection & Security Breach Notification',
    summaryVi: 'Biện pháp bảo vệ kỹ thuật (PBKDF2, AES-GCM, che PII) và quy trình thông báo sự cố an toàn dữ liệu.',
    summaryEn: 'Technical safeguards (PBKDF2, AES-GCM, PII masking) and statutory breach notification commitments.',
    clausesVi: [
      'Việc thu thập, xử lý và lưu trữ dữ liệu cá nhân trên {brandName} tuân thủ Chính sách Bảo mật (/bao-mat), Nghị định 13/2023/NĐ-CP và Luật Bảo vệ dữ liệu cá nhân 2025.',
      'Hệ thống áp dụng nhiều lớp phòng vệ kỹ thuật gồm: băm mật khẩu PBKDF2 phía máy chủ, mã hóa kho mã số bằng AES-GCM (fail-closed), che dấu định danh nhạy cảm (PII masking), phòng vệ chống bot Turnstile và phân tách khóa bí mật trên hạ tầng Cloudflare Edge.',
      'Trong trường hợp xảy ra sự cố an ninh mạng ảnh hưởng đến dữ liệu cá nhân của Người dùng, {brandName} cam kết thông báo tới các tài khoản bị ảnh hưởng và cơ quan có thẩm quyền trong thời hạn luật định, nêu rõ bản chất sự cố, phạm vi dữ liệu bị tác động, biện pháp đã triển khai khắc phục và khuyến nghị tự bảo vệ cho Người dùng.',
    ],
    clausesEn: [
      'Collection, processing, and storage of personal data on {brandName} adhere to our Privacy Policy (/en/bao-mat), Decree 13/2023/ND-CP, and Vietnam’s Personal Data Protection Law 2025.',
      'We implement layered technical safeguards including server-side PBKDF2 password hashing, fail-closed AES-GCM code vault encryption, PII masking, Cloudflare Turnstile bot protection, and purpose-separated secrets on Cloudflare Edge.',
      'In the event of a security incident affecting Users’ personal data, {brandName} commits to notifying affected users and competent authorities within statutory timeframes, detailing the nature of the incident, affected data categories, remediation actions taken, and practical self-protection steps.',
    ],
  },
  {
    index: 22,
    id: 'legal-section-22',
    titleVi: 'Sửa đổi Điều khoản, Điều khoản chung & Kênh Liên hệ Chính thức',
    titleEn: 'Amendments, General Provisions & Official Contact',
    summaryVi: 'Thông báo thay đổi điều khoản, hiệu lực độc lập từng điều khoản và thông tin liên hệ chính thức.',
    summaryEn: 'Amendment notice rules, severability, entire agreement, non-waiver, and official contact details.',
    clausesVi: [
      'Sửa đổi Điều khoản: {brandName} có quyền điều chỉnh, bổ sung Điều khoản này khi cập nhật tính năng mới, tăng cường kiểm soát rủi ro hoặc theo thay đổi pháp luật. Các thay đổi trọng yếu sẽ được thông báo công khai trên website, thông báo tài khoản hoặc email trước ngày có hiệu lực; việc tiếp tục sử dụng dịch vụ sau ngày có hiệu lực thể hiện sự đồng ý của bạn.',
      'Tính độc lập (Severability): Nếu bất kỳ điều khoản hoặc tiểu khoản nào bị cơ quan có thẩm quyền tuyên bố vô hiệu hoặc không thể thi hành, phần còn lại của Điều khoản vẫn giữ nguyên giá trị pháp lý đầy đủ.',
      'Toàn bộ thỏa thuận & Không từ bỏ quyền: Điều khoản này cùng Chính sách Bảo mật và các quy chế công bố trên sàn tạo thành toàn bộ thỏa thuận giữa hai bên. Việc {brandName} chưa thực thi ngay một quyền nào đó không cấu thành việc từ bỏ quyền thực thi về sau.',
      'Kênh Liên hệ Chính thức: Mọi thắc mắc về Điều khoản Sử dụng, báo cáo hàng cấm, khiếu nại đơn hàng, kháng nghị tài khoản hoặc yêu cầu pháp lý, vui lòng liên hệ trực tiếp qua Trung tâm Hỗ trợ trên {brandName} hoặc Hotline chính thức {hotline} (và các kênh Email/Zalo/Telegram được niêm yết tại chân trang và mục Hỗ trợ).',
    ],
    clausesEn: [
      'Amendments: {brandName} may update these Terms to reflect new features, operational risk controls, or legal changes. Material updates will be announced via website notice, account alerts, or email before taking effect; continued use after the effective date constitutes acceptance.',
      'Severability: If any provision or clause is deemed invalid or unenforceable by a competent authority, all remaining provisions continue in full force and effect.',
      'Entire Agreement & Non-Waiver: These Terms, together with our Privacy Policy and published operational rules, constitute the entire agreement between the parties. Any delay or failure by {brandName} to enforce a right does not constitute a waiver of that right.',
      'Official Contact Channels: For inquiries regarding these Terms, prohibited-item reports, order disputes, account appeals, or legal notices, please contact us via the on-platform Support Center on {brandName} or our official Hotline {hotline} (as well as the Email/Zalo/Telegram channels published in our footer and support desk).',
    ],
  },
];

export function buildTermsDocument(
  lang: TermsLang,
  vars: TermsBrandVars,
  cms?: TermsCmsOverride | null
): TermsDocumentBundle {
  const isEn = lang === 'en';
  const version = (cms?.version || DEFAULT_TERMS_VERSION).trim() || DEFAULT_TERMS_VERSION;
  const effectiveDate = (cms?.effectiveDate || DEFAULT_TERMS_EFFECTIVE_DATE).trim() || DEFAULT_TERMS_EFFECTIVE_DATE;
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_TERMS_LAST_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_TERMS_LAST_UPDATED_VI).trim();

  const defaultTitle = isEn
    ? 'Terms of Service'
    : 'Điều Khoản Sử Dụng';
  const pageTitle = !isEn && cms?.title?.trim() ? cms.title.trim() : defaultTitle;

  const intro = isEn
    ? interpolateTokens(
        'Legal framework governing access, account security, multi-tier escrow trading, direct payment gateways, zero-fee peer trading, and API usage on {brandName}.',
        vars
      )
    : interpolateTokens(
        'Khung quy định pháp lý điều chỉnh việc truy cập, bảo mật tài khoản, giao dịch bảo chứng đa tầng, cổng thanh toán trực tiếp, mua bán trực tiếp 0 ₫ và sử dụng API trên {brandName}.',
        vars
      );

  const quickSummaryTitle = isEn ? 'Quick Summary' : 'Tóm tắt nhanh';
  const quickSummaryText = isEn
    ? interpolateTokens(
        'By accessing, registering, or transacting on {brandName}, you agree to be bound by all 22 Articles below, our Privacy Policy, and published platform rules. Escrow protects standard marketplace orders (48h digital / 168h physical), whereas Zero-Fee Direct Peer Trading is non-custodial. If you disagree, please stop using the service immediately.',
        vars
      )
    : interpolateTokens(
        'Khi truy cập, đăng ký tài khoản hoặc thực hiện giao dịch trên {brandName}, bạn đồng ý chịu ràng buộc bởi toàn bộ 22 Điều bên dưới cùng Chính sách Bảo mật và quy chế sàn. Đơn hàng tiêu chuẩn được bảo chứng giữ tiền (48h hàng số / 168h hàng vật lý), trong khi khu vực Mua bán trực tiếp 0 ₫ không giữ tiền hộ. Nếu không đồng ý, vui lòng ngừng sử dụng dịch vụ ngay lập tức.',
        vars
      );

  const importantNotes = (isEn ? RAW_IMPORTANT_NOTES_EN : RAW_IMPORTANT_NOTES_VI).map((n) =>
    interpolateTokens(n, vars)
  );

  const articles: TermsArticle[] = RAW_ARTICLE_SPECS.map((spec) => {
    const code = String(spec.index).padStart(2, '0');
    const rawClauses = isEn ? spec.clausesEn : spec.clausesVi;
    return {
      index: spec.index,
      code,
      id: spec.id,
      title: interpolateTokens(isEn ? spec.titleEn : spec.titleVi, vars),
      summary: interpolateTokens(isEn ? spec.summaryEn : spec.summaryVi, vars),
      highlightTag: isEn ? spec.highlightTagEn : spec.highlightTagVi,
      clauses: rawClauses.map((txt, idx) => ({
        number: `${spec.index}.${idx + 1}`,
        id: `${spec.id}-clause-${idx + 1}`,
        text: interpolateTokens(txt, vars),
      })),
    };
  });

  const faqs: TermsFaqItem[] = RAW_FAQ_SPECS.map((item) => ({
    id: item.id,
    question: interpolateTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  const legalEntityName = isEn
    ? (cms?.legalEntityNameEn || cms?.legalEntityNameVi || vars.brandName).trim()
    : (cms?.legalEntityNameVi || vars.brandName).trim();

  const legalEntityAddress = (cms?.legalEntityAddress || '').trim();
  const legalEmail = (cms?.legalEmail || vars.supportEmail || '').trim();
  const customNotice = isEn ? (cms?.customNoticeEn || '').trim() : (cms?.customNoticeVi || '').trim();
  const customAddendum = isEn
    ? (cms?.customAddendumEn || '').trim()
    : (cms?.customAddendumVi || '').trim();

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
    legalEntityName,
    legalEntityAddress,
    legalEmail,
    customNotice,
    customAddendum,
  };
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a clean, self-contained printable offline HTML copy of the Terms of Service
 * (zero server/Edge Worker bloat; opens in any browser and prints cleanly to A4 PDF).
 */
export function buildTermsOfflineHtml(
  lang: TermsLang,
  doc: TermsDocumentBundle,
  vars: TermsBrandVars
): string {
  const isEn = lang === 'en';
  const canonicalUrl = `${vars.siteUrl.replace(/\/$/, '')}${isEn ? '/en/dieu-khoan' : '/dieu-khoan'}`;
  const articlesHtml = doc.articles
    .map(
      (art) => `
      <section id="${escapeHtml(art.id)}" style="margin-bottom:22px;page-break-inside:avoid;">
        <h2 style="font-size:16px;margin:0 0 6px;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">
          ${escapeHtml(art.code)}. ${escapeHtml(art.title)}
        </h2>
        <p style="font-size:13px;color:#475569;margin:0 0 8px;font-style:italic;">${escapeHtml(art.summary)}</p>
        <ol style="list-style:none;padding:0;margin:0;">
          ${art.clauses
            .map(
              (c) =>
                `<li style="margin-bottom:6px;font-size:13.5px;line-height:1.6;color:#1e293b;"><strong>${escapeHtml(c.number)}</strong> ${escapeHtml(c.text)}</li>`
            )
            .join('\n')}
        </ol>
      </section>`
    )
    .join('\n');

  const addendumHtml = doc.customAddendum
    ? `<section style="margin-top:24px;padding:14px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;">
        <h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">${isEn ? 'Supplementary Notice & Addendum' : 'Phụ lục & Quy định bổ sung'}</h2>
        <p style="white-space:pre-line;font-size:13.5px;line-height:1.6;margin:0;color:#1e293b;">${escapeHtml(doc.customAddendum)}</p>
      </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'vi'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.pageTitle)} (${escapeHtml(doc.version)}) — ${escapeHtml(vars.brandName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 820px; margin: 28px auto; padding: 0 20px; color: #0f172a; background: #fff; }
    header { border-bottom: 2px solid #ee4d2d; padding-bottom: 14px; margin-bottom: 20px; }
    .meta { font-size: 12.5px; color: #475569; margin-top: 6px; }
    .summary { background: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 12px 14px; margin-bottom: 22px; font-size: 13.5px; line-height: 1.55; }
    @media print { body { margin: 0; padding: 10mm; } }
  </style>
</head>
<body>
  <header>
    <h1 style="margin:0;font-size:22px;color:#0f172a;">${escapeHtml(doc.pageTitle)} — ${escapeHtml(vars.brandName)}</h1>
    <div class="meta">
      ${isEn ? 'Version' : 'Phiên bản'}: <strong>${escapeHtml(doc.version)}</strong> |
      ${isEn ? 'Effective Date' : 'Ngày hiệu lực'}: <strong>${escapeHtml(doc.effectiveDate)}</strong> |
      ${isEn ? 'Last Updated' : 'Cập nhật lần cuối'}: ${escapeHtml(doc.lastUpdatedLabel)}<br/>
      ${isEn ? 'Operator' : 'Đơn vị vận hành'}: ${escapeHtml(doc.legalEntityName)}${doc.legalEntityAddress ? ` — ${escapeHtml(doc.legalEntityAddress)}` : ''}<br/>
      URL: <a href="${escapeHtml(canonicalUrl)}">${escapeHtml(canonicalUrl)}</a>
    </div>
  </header>
  <div class="summary">
    <strong>${escapeHtml(doc.quickSummaryTitle)}:</strong> ${escapeHtml(doc.quickSummaryText)}
  </div>
  <main>
    ${articlesHtml}
    ${addendumHtml}
  </main>
  <footer style="margin-top:28px;border-top:1px solid #e2e8f0;padding-top:12px;font-size:12px;color:#64748b;">
    © ${new Date().getFullYear()} ${escapeHtml(vars.brandName)} — Hotline: ${escapeHtml(vars.hotline)}${doc.legalEmail ? ` | Email: ${escapeHtml(doc.legalEmail)}` : ''}
  </footer>
</body>
</html>`;
}
