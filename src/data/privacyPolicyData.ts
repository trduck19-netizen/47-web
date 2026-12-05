/**
 * Universal Mall — Bilingual Privacy Policy & Data Security Dataset (9 Sections, VI & EN)
 *
 * Strictly aligned with Vietnamese law (Decree 13/2023/ND-CP, Personal Data Protection Law 2025)
 * and actual live Cloudflare Edge security architecture:
 * - Server-side one-way password hashing with Pepper (zero server pepper in client bundles)
 * - AES-256-GCM Web Crypto encryption for AUTO_VAULT digital codes & sensitive payloads
 * - SHA-256 + Pepper Salt one-way identifier hashing for Scam Risk screening
 * - SHA-256-only storage for User AI API keys (zero raw keys stored in D1)
 * - Cloudflare Turnstile bot protection, RBAC JWT auth, 72h breach notification, 3-business-day SLA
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

export const DEFAULT_PRIVACY_VERSION = 'v2.0';
export const DEFAULT_PRIVACY_EFFECTIVE_DATE = '2026-12-05';
export const DEFAULT_PRIVACY_UPDATED_VI = 'Tháng 12, 2026';
export const DEFAULT_PRIVACY_UPDATED_EN = 'December 2026';

const RAW_IMPORTANT_NOTES_VI: string[] = [
  '{brandName} cam kết tuyệt đối KHÔNG bán, cho thuê hay trao đổi dữ liệu cá nhân của bạn cho bên thứ ba vì mục đích thương mại.',
  'Mật khẩu được băm một chiều phía máy chủ kết hợp khóa Pepper; kho mã số AUTO_VAULT được mã hóa AES-256-GCM; Khóa API AI chỉ lưu mã băm SHA-256.',
  'Hệ thống sàng lọc Scam Risk chỉ xử lý định danh dạng băm một chiều (SHA-256 + Pepper Salt), không công khai dữ liệu cá nhân thô.',
  'Bạn có toàn quyền xem, chỉnh sửa hồ sơ hoặc yêu cầu đóng tài khoản/xóa dữ liệu khi đã hoàn tất mọi đơn hàng, tranh chấp và tất toán số dư.',
];

const RAW_IMPORTANT_NOTES_EN: string[] = [
  '{brandName} strictly NEVER sells, rents, or trades your personal data to third parties for commercial gain.',
  'Passwords are one-way hashed server-side with Pepper; AUTO_VAULT codes use AES-256-GCM encryption; AI API keys store SHA-256 hashes only.',
  'Scam Risk screening processes payment/contact identifiers via one-way SHA-256 + Pepper Salt without exposing raw personal data.',
  'You retain full rights to access, correct, or request deletion of your account once all active orders, disputes, and wallet balances are settled.',
];

const RAW_PRIVACY_SPECS: RawLegalArticleSpec[] = [
  {
    index: 1,
    id: 'privacy-section-1',
    titleVi: 'Lời mở đầu & Cam kết Bảo vệ Dữ liệu Cá nhân',
    titleEn: 'Preamble & Personal Data Protection Commitment',
    summaryVi: 'Nguyên tắc tôn trọng quyền riêng tư và tuân thủ Nghị định 13/2023/NĐ-CP & Luật Bảo vệ dữ liệu cá nhân 2025.',
    summaryEn: 'Privacy-first principles aligned with Decree 13/2023/ND-CP and Vietnam’s Personal Data Protection Law 2025.',
    clausesVi: [
      'Quyền riêng tư và an toàn dữ liệu cá nhân là nền tảng vận hành cốt lõi của {brandName}. Chính sách Bảo mật này giải thích rõ loại dữ liệu chúng tôi thu thập, mục đích sử dụng, biện pháp bảo vệ kỹ thuật trên hạ tầng Cloudflare Edge và các quyền hợp pháp của bạn.',
      'Hoạt động thu thập và xử lý dữ liệu cá nhân trên {brandName} tuân thủ nghiêm ngặt Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân, Luật Bảo vệ dữ liệu cá nhân 2025 và Luật An ninh mạng 2018 của nước Cộng hòa Xã hội Chủ nghĩa Việt Nam.',
      'Bằng việc đăng ký tài khoản, mở gian hàng hoặc giao dịch trên {brandName}, bạn xác nhận đã đọc, hiểu và đồng ý với phạm vi xử lý dữ liệu được mô tả minh bạch dưới đây.',
    ],
    clausesEn: [
      'Privacy and personal data security are foundational to {brandName}. This Privacy Policy explains what data we collect, why we process it, the cryptographic controls protecting it on Cloudflare Edge, and your legal rights.',
      'All personal data processing on {brandName} complies strictly with Vietnam’s Decree 13/2023/ND-CP on Personal Data Protection, the Personal Data Protection Law 2025, and the 2018 Cybersecurity Law.',
      'By registering an account, opening a store, or transacting on {brandName}, you acknowledge and consent to the transparent processing practices detailed below.',
    ],
  },
  {
    index: 2,
    id: 'privacy-section-2',
    titleVi: 'Các nhóm Dữ liệu chúng tôi Thu thập',
    titleEn: 'Categories of Information We Collect',
    summaryVi: 'Dữ liệu tài khoản, thông tin giao hàng vật lý, hồ sơ thanh toán/rút tiền, lịch sử giao dịch và nhật ký an ninh.',
    summaryEn: 'Account profile, physical shipping details, payout/gateway info, transaction history, and security telemetry.',
    clausesVi: [
      'Thông tin đăng ký tài khoản: Tên hiển thị, tên đăng nhập, địa chỉ email, số điện thoại liên hệ và mật khẩu (được băm một chiều ngay tại máy chủ, không lưu bản rõ).',
      'Thông tin giao nhận hàng vật lý: Họ tên người nhận, số điện thoại nhận hàng và địa chỉ giao hàng mà Người mua chủ động cung cấp khi đặt mua sản phẩm vật lý.',
      'Thông tin Gian hàng, Đối soát & Rút tiền: Tên gian hàng, thông tin tài khoản ngân hàng chính chủ (số tài khoản, tên chủ tài khoản, tên ngân hàng) phục vụ rút số dư khả dụng hoặc kết nối cổng Direct SePay/MoMo; giấy tờ xác minh danh tính (nếu phát sinh yêu cầu xác minh chống rửa tiền/rút tiền lớn).',
      'Lịch sử giao dịch & tương tác: Chi tiết đơn hàng, lịch sử nạp/rút Ví {coreUnitName}, mã vận đơn, lịch sử áp dụng Voucher, nội dung tin nhắn trong Trung tâm Tin nhắn, bằng chứng khiếu nại tranh chấp và nhật ký chấp nhận điều khoản.',
      'Dữ liệu kỹ thuật & an toàn hệ thống: Địa chỉ IP kết nối, loại trình duyệt, hệ điều hành, dấu thời gian truy cập, tín hiệu xác thực chống bot Cloudflare Turnstile và nhật ký bảo mật phục vụ phòng chống xâm nhập/tấn công DDoS.',
    ],
    clausesEn: [
      'Account Registration Data: Display name, username, email address, phone number, and password (immediately one-way hashed server-side; plaintext passwords are never stored).',
      'Physical Delivery Information: Recipient name, delivery phone number, and shipping address provided by Buyers when purchasing physical goods.',
      'Store, Payout & Gateway Information: Store profile, verified bank account details (account number, holder name, bank name) for withdrawals or Direct SePay/MoMo connections, plus identity verification documents where required for AML or high-value payout checks.',
      'Transaction & Communication Records: Order history, {coreUnitName} Wallet top-up/withdrawal logs, shipping tracking records, voucher usage, on-platform Messaging Center threads, dispute evidence, and legal acceptance logs.',
      'Technical & Security Telemetry: Connecting IP address, browser/OS metadata, access timestamps, Cloudflare Turnstile anti-bot verification tokens, and security audit logs used to prevent unauthorized access and DDoS attacks.',
    ],
  },
  {
    index: 3,
    id: 'privacy-section-3',
    titleVi: 'Mục đích Xử lý & Sử dụng Thông tin',
    titleEn: 'Purposes of Data Processing',
    summaryVi: 'Vận hành đơn hàng, bảo chứng 48h/168h, giao mã 0s, vận chuyển, tính Trust Score/Scam Risk và bảo vệ người dùng.',
    summaryEn: 'Order fulfillment, 48h/168h escrow, 0s delivery, courier logistics, Trust/Scam Risk protection, and customer support.',
    clausesVi: [
      'Cung cấp dịch vụ cốt lõi: Khởi tạo và xác thực tài khoản, xử lý thanh toán Ví {coreUnitName} 3 pha nguyên tử, giữ tiền bảo chứng (48h hàng số / 168h hàng vật lý), bàn giao mã tự động 0s và tạo vận đơn giao hàng vật lý.',
      'Đối soát tài chính & Rút tiền: Tự động đối soát webhook nạp tiền VietQR/SePay và cổng thanh toán trực tiếp của Gian hàng; thẩm định và giải ngân lệnh rút tiền về đúng chủ tài khoản.',
      'Phòng chống gian lận & Quản trị rủi ro: Tính toán Điểm Uy Tín (Trust Score), sàng lọc cảnh báo lừa đảo (Scam Risk), phát hiện hành vi buff đơn/tạo nhiều tài khoản trục lợi khuyến mãi và ngăn chặn chiếm đoạt tài khoản.',
      'Giải quyết tranh chấp & CSKH: Làm căn cứ đối chiếu khách quan khi Người mua/Gian hàng gửi khiếu nại, yêu cầu bảo hành hoặc hỗ trợ kỹ thuật 24/7.',
      'Thông báo giao dịch & Cải tiến nền tảng: Gửi cảnh báo biến động số dư, trạng thái đơn hàng, nhắc gia hạn gói chu kỳ (Daily Billing) và nâng cấp hiệu năng/độ ổn định của hệ thống.',
    ],
    clausesEn: [
      'Core Service Delivery: Account authentication, 3-phase atomic {coreUnitName} Wallet checkouts, multi-tier escrow holds (48h digital / 168h physical), 0s automated code delivery, and physical shipment dispatch.',
      'Financial Reconciliation & Payouts: Automated webhook reconciliation for VietQR/SePay top-ups and Direct Seller Gateways; verification and settlement of bank payouts.',
      'Anti-Fraud & Risk Management: Computing Trust Scores, running Scam Risk identifier screening, detecting promo abuse or wash-trading, and preventing account takeovers.',
      'Dispute Arbitration & Support: Providing objective audit trails for warranty claims, buyer/seller disputes, and 24/7 customer support.',
      'Transactional Alerts & Platform Reliability: Sending balance/order notifications, Daily Billing expiry reminders, and diagnosing bugs to maintain edge performance.',
    ],
  },
  {
    index: 4,
    id: 'privacy-section-4',
    highlightTagVi: 'AES-256-GCM & Zero Raw Key',
    highlightTagEn: 'AES-256-GCM & Zero Raw Keys',
    titleVi: 'Tiêu chuẩn Mã hóa & Kiến trúc Bảo mật trên Cloudflare Edge',
    titleEn: 'Cryptographic Standards & Cloudflare Edge Security',
    summaryVi: 'Mật khẩu băm kèm Pepper phía máy chủ, kho mã AES-256-GCM, Scam Risk SHA-256+Pepper và khóa API không lưu thô.',
    summaryEn: 'Server-side peppered password hashing, AES-256-GCM vaults, SHA-256+Pepper scam screening, and hash-only API keys.',
    clausesVi: [
      'Mã hóa đường truyền toàn trình: 100% lưu lượng truy cập giữa trình duyệt người dùng và máy chủ {brandName} được mã hóa HTTPS/TLS cùng lớp tường lửa chống DDoS trên mạng lưới Cloudflare Edge.',
      'Bảo vệ mật khẩu tuyệt đối: Mật khẩu người dùng được băm một chiều 100% ở tầng máy chủ Edge Worker kết hợp chuỗi bí mật Pepper riêng biệt; chuỗi Pepper không bao giờ xuất hiện trong mã nguồn giao diện hay trình duyệt khách.',
      'Mã hóa Kho mã số (AUTO_VAULT): Toàn bộ mã thẻ, key bản quyền và dữ liệu bàn giao nhạy cảm được mã hóa bằng thuật toán AES-256-GCM (Web Crypto API) theo cơ chế fail-closed (từ chối xử lý nếu thiếu khóa môi trường hợp lệ). Chỉ Người mua hợp lệ của đơn hàng mới được giải mã xem nội dung.',
      'Sàng lọc Scam Risk không lộ dữ liệu thô: Các định danh báo cáo rủi ro (STK, SĐT, mạng xã hội, tên miền) được chuẩn hóa và băm một chiều bằng SHA-256 + Pepper Salt trước khi đối chiếu, tuyệt đối không công khai thông tin cá nhân thô của bên thứ ba.',
      'Nguyên tắc Zero Raw API Key & Phân quyền tối thiểu (RBAC): Khóa API AI cá nhân (wcg_ai_usr_*) và khóa quản trị chỉ lưu dưới dạng mã băm SHA-256 trong cơ sở dữ liệu D1 (không lưu chuỗi thô). Quyền truy cập dữ liệu nội bộ tuân theo chữ ký số JWT theo vai trò và ghi nhận đầy đủ trong nhật ký kiểm toán security_logs.',
    ],
    clausesEn: [
      'End-to-End Transport Security: 100% of traffic between user browsers and {brandName} is protected via HTTPS/TLS with Cloudflare Edge WAF and anti-DDoS mitigation.',
      'Server-Side Password Hardening: User passwords are one-way hashed exclusively at the server Edge Worker layer using an isolated server Pepper secret that is never embedded in frontend bundles.',
      'AUTO_VAULT Cryptographic Storage: Digital codes, license keys, and sensitive fulfillment payloads are encrypted with AES-256-GCM (Web Crypto API) under strict fail-closed key checks; only the legitimate purchasing Buyer can decrypt their assigned items.',
      'Privacy-Preserving Scam Risk Screening: Risk identifiers (bank accounts, phones, social links, domains) are normalized and one-way hashed with SHA-256 + Pepper Salt prior to lookup—raw third-party PII is never publicly exposed.',
      'Zero Raw API Keys & Least-Privilege RBAC: User AI API keys (wcg_ai_usr_*) and administrative keys are stored strictly as SHA-256 hashes in D1 (raw keys are never persisted). Internal access relies on signed role-based JWT tokens with full audit trails in security_logs.',
    ],
  },
  {
    index: 5,
    id: 'privacy-section-5',
    titleVi: 'Chia sẻ & Tiết lộ Thông tin Có kiểm soát',
    titleEn: 'Controlled Sharing & Disclosure of Information',
    summaryVi: 'Không bán dữ liệu; chỉ chia sẻ tối thiểu cho vận chuyển vật lý, cổng thanh toán đối soát và cơ quan chức năng theo luật.',
    summaryEn: 'Never sold; minimal necessary sharing only with physical couriers, payment reconcilers, and lawful authorities.',
    clausesVi: [
      '{brandName} cam kết KHÔNG bán, cho thuê, trao đổi hay chia sẻ dữ liệu cá nhân của bạn cho bất kỳ bên quảng cáo hoặc môi giới dữ liệu nào.',
      'Hiển thị tối thiểu trong giao dịch: Người mua chỉ nhìn thấy tên gian hàng, hạng Điểm Uy Tín và kênh liên hệ công khai của Gian hàng; số CCCD, địa chỉ riêng hay tài khoản ngân hàng cá nhân của người dùng được bảo vệ nghiêm ngặt.',
      'Đối tác vận chuyển & Thanh toán: Đối với đơn hàng vật lý, hệ thống chỉ truyền thông tin giao nhận bắt buộc (họ tên người nhận, SĐT, địa chỉ) cho đơn vị vận chuyển bạn chọn (GHTK, GHN, Viettel Post) để giao hàng. Các cổng đối soát thanh toán (VietQR/SePay/MoMo) chỉ nhận dữ liệu giao dịch tối thiểu theo hợp đồng bảo mật.',
      'Yêu cầu pháp lý bắt buộc: Chúng tôi chỉ cung cấp thông tin cho cơ quan nhà nước có thẩm quyền khi có văn bản yêu cầu hợp lệ theo quy định pháp luật Việt Nam, hoặc khi cần thiết để ngăn chặn hành vi lừa đảo/tấn công mạng gây thiệt hại nghiêm trọng.',
    ],
    clausesEn: [
      '{brandName} NEVER sells, rents, trades, or transfers your personal data to data brokers or third-party advertisers.',
      'Minimal Transactional Visibility: Buyers see only a Seller’s store name, Trust tier, and public support channels; national IDs, private addresses, and personal payout accounts remain strictly shielded.',
      'Logistics & Payment Partners: For physical deliveries, only mandatory shipping fields (recipient name, phone, address) are shared with your chosen carrier (GHTK, GHN, Viettel Post). Payment gateways (VietQR/SePay/MoMo) receive only minimal settlement metadata under confidentiality obligations.',
      'Lawful Disclosure: Information is disclosed to competent Vietnamese authorities only upon valid legal order, or where strictly necessary to prevent serious fraud, cybercrime, or unlawful harm.',
    ],
  },
  {
    index: 6,
    id: 'privacy-section-6',
    titleVi: 'Thời hạn Lưu trữ & Thông báo Sự cố An toàn Dữ liệu',
    titleEn: 'Data Retention & Security Breach Notification',
    summaryVi: 'Lưu trữ trong thời gian hoạt động + lưu nhật ký tối thiểu theo luật kế toán/tranh chấp; thông báo sự cố trong 72 giờ.',
    summaryEn: 'Retained while active plus statutory reconciliation minimums; 72-hour breach notice under Decree 13/2023.',
    clausesVi: [
      'Dữ liệu tài khoản và hồ sơ của bạn được lưu trữ xuyên suốt thời gian tài khoản còn hoạt động để đảm bảo trải nghiệm mua sắm, bảo hành và tra cứu Tủ Mã liên tục.',
      'Sau khi bạn yêu cầu đóng tài khoản hoặc xóa dữ liệu cá nhân, các nhật ký giao dịch tài chính, hóa đơn đối soát và bằng chứng tranh chấp tối thiểu vẫn có thể được lưu trữ ở trạng thái cô lập theo thời hạn bắt buộc của pháp luật về thương mại điện tử, thuế và phòng chống rửa tiền.',
      'Ứng phó sự cố dữ liệu: Trong trường hợp xảy ra sự cố an toàn thông tin ảnh hưởng nghiêm trọng đến dữ liệu cá nhân, {brandName} sẽ khoanh vùng khắc phục ngay lập tức và thông báo tới cơ quan quản lý cùng người dùng bị ảnh hưởng trong vòng 72 giờ theo quy định của Nghị định 13/2023/NĐ-CP.',
    ],
    clausesEn: [
      'Account and profile data are retained while your account remains active so you retain uninterrupted access to orders, warranties, and your Code Vault.',
      'Following an approved account closure or deletion request, minimal financial transaction ledgers, tax reconciliation records, and dispute archives may remain isolated for the statutory retention periods required under e-commerce, tax, and AML laws.',
      'Breach Response: In the event of a serious personal data incident, {brandName} will immediately contain and remediate the issue and notify competent regulators and affected users within 72 hours per Decree 13/2023/ND-CP.',
    ],
  },
  {
    index: 7,
    id: 'privacy-section-7',
    titleVi: 'Quyền của Chủ thể Dữ liệu Cá nhân',
    titleEn: 'Your Rights Regarding Personal Data',
    summaryVi: 'Quyền truy cập, chỉnh sửa hồ sơ, yêu cầu xóa tài khoản (sau khi tất toán), từ chối tin tiếp thị và kháng nghị minh oan.',
    summaryEn: 'Rights to access, update profile, request deletion after settlement, opt out of marketing, and appeal risk flags.',
    clausesVi: [
      'Quyền được biết & truy cập: Bạn có quyền xem toàn bộ thông tin hồ sơ, lịch sử đơn hàng, lịch sử ví và các Khóa API AI đang hoạt động ngay trong mục Tài khoản của mình.',
      'Quyền chỉnh sửa: Bạn có thể chủ động cập nhật tên hiển thị, thông tin liên hệ, địa chỉ giao hàng hoặc đổi mật khẩu bất cứ lúc nào trong phần Cài đặt tài khoản.',
      'Quyền yêu cầu xóa dữ liệu & đóng tài khoản: Bạn có quyền gửi yêu cầu đóng tài khoản và xóa dữ liệu cá nhân không bắt buộc lưu trữ. Yêu cầu sẽ được phê duyệt ngay khi tài khoản không còn đơn hàng đang giao/trong hạn bảo chứng, không có tranh chấp đang mở, không còn công nợ và đã rút/tất toán hết số dư Ví {coreUnitName}.',
      'Quyền rút lại sự đồng ý & Khiếu nại: Bạn có quyền tắt thông báo tiếp thị/email quảng bá bất cứ lúc nào và có quyền yêu cầu rà soát, đính chính nếu phát hiện dữ liệu rủi ro (Scam Risk) gắn nhầm.',
    ],
    clausesEn: [
      'Right to Access & Transparency: You may view your profile, order history, wallet ledger, and active AI API keys at any time inside your Account dashboard.',
      'Right to Rectification: You may update your display name, contact info, shipping addresses, or password directly in Account Settings.',
      'Right to Account Closure & Deletion: You may request account closure and deletion of non-statutory personal data. Requests are approved once there are no active/escrowed orders, open disputes, unpaid debts, or unsettled {coreUnitName} Wallet balances.',
      'Right to Opt Out & Object: You may opt out of promotional emails/alerts at any time and request review or correction of any inaccurate risk record.',
    ],
  },
  {
    index: 8,
    id: 'privacy-section-8',
    titleVi: 'Cookies, Bộ nhớ Cục bộ (LocalStorage) & Bảo vệ Chống Bot',
    titleEn: 'Cookies, LocalStorage & Bot Protection',
    summaryVi: 'Duy trì phiên đăng nhập, ngôn ngữ VI/EN, giao diện Sáng/Tối, giỏ hàng và xác thực Cloudflare Turnstile.',
    summaryEn: 'Session persistence, VI/EN language preference, Light/Dark theme, shopping cart state, and Cloudflare Turnstile.',
    clausesVi: [
      '{brandName} sử dụng Cookies và Bộ nhớ cục bộ trình duyệt (LocalStorage/SessionStorage) thiết yếu để duy trì phiên đăng nhập an toàn, ghi nhớ ngôn ngữ hiển thị (Tiếng Việt / Tiếng Anh), chế độ giao diện Sáng/Tối, giỏ hàng và trạng thái đã đọc thông báo.',
      'Các biểu mẫu nhạy cảm (Đăng nhập, Đăng ký) được tích hợp Cloudflare Turnstile nhằm phân biệt người dùng thật với phần mềm tự động (bot) mà không theo dõi quảng cáo xâm lấn.',
      'Bạn có thể xóa hoặc tắt Cookies/LocalStorage trong phần cài đặt trình duyệt, tuy nhiên việc tắt hoàn toàn bộ nhớ thiết yếu có thể khiến tính năng đăng nhập, giỏ hàng hoặc thanh toán không hoạt động ổn định.',
    ],
    clausesEn: [
      '{brandName} uses essential Cookies and browser storage (LocalStorage/SessionStorage) to keep your login session active, remember your VI/EN language and Light/Dark theme preferences, preserve your cart, and track legal acknowledgments.',
      'Sensitive authentication forms (Login, Registration) integrate Cloudflare Turnstile to stop automated bots without invasive ad-tracking.',
      'You may clear or disable cookies/storage in your browser settings, though disabling essential storage may impair sign-in, cart persistence, or checkout reliability.',
    ],
  },
  {
    index: 9,
    id: 'privacy-section-9',
    titleVi: 'Thay đổi Chính sách & Liên hệ Bảo vệ Dữ liệu',
    titleEn: 'Policy Amendments & Data Protection Contact',
    summaryVi: 'Thông báo trước khi cập nhật trọng yếu và cam kết phản hồi yêu cầu bảo mật trong vòng 03 ngày làm việc.',
    summaryEn: 'Advance notice of material updates and guaranteed 3-business-day SLA on privacy inquiries.',
    clausesVi: [
      '{brandName} có quyền cập nhật Chính sách Bảo mật để phù hợp với quy định pháp luật mới và nâng cấp kỹ thuật. Mọi thay đổi trọng yếu sẽ được công bố kèm phiên bản & ngày hiệu lực ngay đầu trang này hoặc thông báo qua hệ thống.',
      'Mọi câu hỏi, yêu cầu thực thi quyền dữ liệu cá nhân, báo cáo lỗ hổng bảo mật hoặc yêu cầu xóa tài khoản xin gửi qua: Trung tâm Hỗ trợ trực tuyến (/ho-tro), Chat CSKH trực tiếp trên sàn, Hotline {hotline} hoặc email bảo mật được niêm yết tại mục Đơn vị vận hành.',
      'Đội ngũ Phụ trách An toàn Thông tin của {brandName} cam kết tiếp nhận và phản hồi mọi yêu cầu hợp lệ trong vòng 03 ngày làm việc kể từ khi nhận đủ thông tin xác minh chủ tài khoản.',
    ],
    clausesEn: [
      '{brandName} may revise this Privacy Policy to reflect legal updates or security enhancements. Material changes will be published with an updated version and effective date at the top of this page or via platform alerts.',
      'For privacy inquiries, data-subject requests, vulnerability disclosures, or account deletion requests, please contact us via the Support Center (/en/ho-tro), on-platform Live Support Chat, Hotline {hotline}, or the operator email listed below.',
      'Our Data Security team commits to responding to verified requests within 03 business days of receiving account ownership confirmation.',
    ],
  },
];

const RAW_PRIVACY_FAQS: RawLegalFaqSpec[] = [
  {
    id: 'privacy-faq-1',
    qVi: 'Mật khẩu và mã trong Tủ Mã của tôi được lưu trữ an toàn như thế nào?',
    qEn: 'How are my password and Code Vault items stored securely?',
    aVi: 'Mật khẩu của bạn được băm một chiều phía máy chủ kết hợp Pepper bí mật nên ngay cả quản trị viên cũng không thể đọc ngược. Toàn bộ mã thẻ/tài khoản số trong AUTO_VAULT được mã hóa chuẩn AES-256-GCM trên Cloudflare Edge.',
    aEn: 'Passwords are one-way hashed server-side with a secret Pepper so even administrators cannot read them. Digital codes inside AUTO_VAULT are encrypted using AES-256-GCM on Cloudflare Edge.',
  },
  {
    id: 'privacy-faq-2',
    qVi: 'Sàn có chia sẻ số điện thoại hay địa chỉ của tôi cho bên thứ ba không?',
    qEn: 'Does the platform share my phone number or address with third parties?',
    aVi: 'Tuyệt đối không bán hay chia sẻ cho bên quảng cáo. Chỉ khi bạn đặt mua hàng vật lý, thông tin giao hàng cần thiết mới được chuyển cho đơn vị vận chuyển (GHTK, GHN, Viettel Post) để giao bưu kiện đến tận tay bạn.',
    aEn: 'We never sell or share your info with advertisers. Only when you order physical goods are essential delivery details passed to your selected carrier (GHTK, GHN, Viettel Post) to fulfill shipment.',
  },
  {
    id: 'privacy-faq-3',
    qVi: 'Điều kiện để tôi yêu cầu xóa tài khoản và dữ liệu cá nhân là gì?',
    qEn: 'What are the prerequisites to request account closure and data deletion?',
    aVi: 'Bạn cần hoàn tất toàn bộ đơn hàng đang xử lý hoặc đang trong hạn bảo chứng, giải quyết xong các tranh chấp đang mở (nếu có) và rút/tất toán hết số dư Ví {coreUnitName}. Sau đó hãy nhắn Chat CSKH để được xử lý trong tối đa 03 ngày làm việc.',
    aEn: 'All active or escrowed orders and open disputes must be resolved, and your {coreUnitName} Wallet balance must be settled. Once cleared, contact Live Support Chat for processing within 03 business days.',
  },
  {
    id: 'privacy-faq-4',
    qVi: 'Khóa API AI cá nhân (wcg_ai_usr_*) có lưu dạng văn bản thuần trên máy chủ không?',
    qEn: 'Are personal AI API keys (wcg_ai_usr_*) stored in plaintext on the server?',
    aVi: 'Không. Ngay khi khởi tạo, khóa thô chỉ hiển thị duy nhất 1 lần trên màn hình của bạn; cơ sở dữ liệu chỉ lưu mã băm SHA-256 và tiền tố rút gọn để đối chiếu, bảo đảm tuyệt đối nguyên tắc Zero Raw Secret.',
    aEn: 'No. At creation, the raw key is displayed once on your screen; our database stores only its SHA-256 hash and masked prefix under our strict Zero Raw Secret architecture.',
  },
];

export function buildPrivacyPolicyDocument(
  lang: LegalLang,
  vars: LegalBrandVars,
  cms?: LegalCmsOverride | null
): LegalDocumentBundle {
  const isEn = lang === 'en';
  const version = (cms?.version || DEFAULT_PRIVACY_VERSION).trim();
  const effectiveDate = (cms?.effectiveDate || DEFAULT_PRIVACY_EFFECTIVE_DATE).trim();
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_PRIVACY_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_PRIVACY_UPDATED_VI).trim();

  const pageTitle = isEn
    ? 'Privacy Policy & Data Security'
    : (cms?.title && cms.title.trim()) || 'Chính Sách Bảo Mật & An Toàn Thông Tin';

  const intro = isEn
    ? interpolateLegalTokens(
        'How {brandName} collects, encrypts, protects, and governs your personal data across physical e-commerce, AUTO_VAULT digital delivery, and Cloudflare Edge infrastructure.',
        vars
      )
    : interpolateLegalTokens(
        'Cách {brandName} thu thập, mã hóa, bảo vệ và quản trị dữ liệu cá nhân của bạn trên toàn bộ sàn TMĐT đa ngành, kho mã AUTO_VAULT và hạ tầng Cloudflare Edge.',
        vars
      );

  const quickSummaryTitle = isEn ? 'Quick Summary' : 'Tóm tắt nhanh';
  const quickSummaryText = isEn
    ? interpolateLegalTokens(
        '{brandName} protects your data under Decree 13/2023/ND-CP and the Personal Data Protection Law 2025. We never sell personal data, encrypt vaults with AES-256-GCM, hash passwords/API keys/Scam Risk one-way, and respond to privacy requests within 3 business days.',
        vars
      )
    : interpolateLegalTokens(
        '{brandName} bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP và Luật BVDLCN 2025. Chúng tôi tuyệt đối không bán dữ liệu, mã hóa kho mã bằng AES-256-GCM, băm một chiều mật khẩu/API Key/Scam Risk và phản hồi yêu cầu bảo mật trong 03 ngày làm việc.',
        vars
      );

  const importantNotes = (isEn ? RAW_IMPORTANT_NOTES_EN : RAW_IMPORTANT_NOTES_VI).map((n) =>
    interpolateLegalTokens(n, vars)
  );

  const articles: LegalArticle[] = RAW_PRIVACY_SPECS.map((spec) => {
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

  const faqs: LegalFaqItem[] = RAW_PRIVACY_FAQS.map((item) => ({
    id: item.id,
    question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  const fallbackCmsAddendum =
    !cms?.customAddendumVi && !isEn && cms?.content && cms.content.trim().length > 20
      ? cms.content.trim()
      : '';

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
      : (cms?.customAddendumVi || fallbackCmsAddendum).trim(),
  };
}

export function buildPrivacyPolicyOfflineHtml(
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars
): string {
  return buildLegalOfflineHtml(lang, doc, vars, '/bao-mat');
}
