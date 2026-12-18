/**
 * Pure multi-language Storefront helper for 6 active storefront locales:
 * `vi`, `en`, `zh` (Simplified Chinese), `lo` (Lao), `th` (Thai), `ru` (Russian).
 *
 * Used by Storefront components for inline strings that do not yet have keys in `vi.json`,
 * as well as locale-aware BCP-47 tags, URL prefixes, and CMS bilingual field resolution,
 * eliminating binary `isEn ? ... : ...` fallbacks that previously forced `zh/lo/th/ru` to Vietnamese.
 */

export type StorefrontActiveLang = 'vi' | 'en' | 'zh' | 'lo' | 'th' | 'ru';

export interface StorefrontMultilangEntry {
  vi: string;
  en: string;
  zh?: string;
  lo?: string;
  th?: string;
  ru?: string;
}

const ACTIVE_NON_VI_LANGS = new Set<string>(['en', 'zh', 'lo', 'th', 'ru']);

const LOCALE_BCP47_MAP: Record<string, string> = {
  vi: 'vi-VN',
  en: 'en-US',
  zh: 'zh-CN',
  lo: 'lo-LA',
  th: 'th-TH',
  ru: 'ru-RU',
};

export function normalizeStorefrontLang(language: string | undefined | null): StorefrontActiveLang {
  const clean = String(language || 'en').trim().toLowerCase().split(/[-_]/)[0];
  if (clean === 'vi') return 'vi';
  if (ACTIVE_NON_VI_LANGS.has(clean)) return clean as StorefrontActiveLang;
  return 'en';
}

export function pickStorefrontText(
  language: string | undefined | null,
  entry: StorefrontMultilangEntry,
  params?: Record<string, string | number>
): string {
  const lang = normalizeStorefrontLang(language);
  let template =
    lang === 'vi'
      ? entry.vi || entry.en
      : entry[lang] || entry.en || entry.vi;

  if (params && template && template.includes('{')) {
    template = template.replace(/\{(\w+)\}/g, (match, key) =>
      params[key] !== undefined ? String(params[key]) : match
    );
  }
  return template;
}

export function getStorefrontLocaleTag(language: string | undefined | null): string {
  const lang = normalizeStorefrontLang(language);
  return LOCALE_BCP47_MAP[lang] || 'en-US';
}

export function getStorefrontLangPrefix(language: string | undefined | null): string {
  const clean = String(language || 'en').trim().toLowerCase().split(/[-_]/)[0];
  if (!clean || clean === 'en') return '';
  if (clean === 'vi' || ACTIVE_NON_VI_LANGS.has(clean)) return `/${clean}`;
  return '';
}

/**
 * Seller Center supports all 6 active platform languages (`en` -> `/seller`, `zh|th|vi|lo|ru` -> `/{lang}/seller`).
 */
export function getSellerPortalHref(language: string | undefined | null, suffix = ''): string {
  const prefix = getStorefrontLangPrefix(language);
  const base = prefix ? `${prefix}/seller` : '/seller';
  return `${base}${suffix}`;
}

/**
 * Resolves an optional CMS override (`title_vi` / `title_en`) ONLY when the active language matches `vi` or `en`.
 * For `zh`, `lo`, `th`, `ru`, returns `undefined` so the component falls through to its native `t('...')` dictionary key
 * rather than leaking Vietnamese or English CMS copy.
 */
export function pickCmsLocaleOverride(
  language: string | undefined | null,
  viVal?: string | null,
  enVal?: string | null
): string | undefined {
  const lang = normalizeStorefrontLang(language);
  if (lang === 'vi') {
    const v = String(viVal || '').trim();
    return v || undefined;
  }
  if (lang === 'en') {
    const e = String(enVal || '').trim();
    return e || undefined;
  }
  return undefined;
}

/**
 * Resolves a dynamic DB record field that only stores Vietnamese and English variants (no `t()` key).
 * Uses `viVal` for `vi`, and prefers `enVal` (international fallback) for `en`, `zh`, `lo`, `th`, `ru`.
 */
export function pickBilingualRecordField(
  language: string | undefined | null,
  viVal?: string | null,
  enVal?: string | null
): string {
  const lang = normalizeStorefrontLang(language);
  const v = String(viVal || '').trim();
  const e = String(enVal || '').trim();
  return lang === 'vi' ? v || e : e || v;
}

export const STOREFRONT_TEXT = {
  // CyberLoader
  loaderClaimingCode: {
    vi: 'CLAIMING CODE...',
    en: 'CLAIMING CODE...',
    zh: '正在领取兑换码...',
    lo: 'ກຳລັງຮັບລະຫັດ...',
    th: 'กำลังรับโค้ด...',
    ru: 'ПОЛУЧЕНИЕ КОДА...',
  },
  loaderProcessingOrder: {
    vi: 'PROCESSING ORDER...',
    en: 'PROCESSING ORDER...',
    zh: '正在处理订单...',
    lo: 'ກຳລັງດຳເນີນການສັ່ງຊື້...',
    th: 'กำลังดำเนินการคำสั่งซื้อ...',
    ru: 'ОБРАБОТКА ЗАКАЗА...',
  },
  loaderCreatingQr: {
    vi: 'CREATING QR CODE...',
    en: 'CREATING QR CODE...',
    zh: '正在生成二维码...',
    lo: 'ກຳລັງສ້າງລະຫັດ QR...',
    th: 'กำลังสร้างคิวอาร์โค้ด...',
    ru: 'СОЗДАНИЕ QR-КОДА...',
  },
  loaderProcessingUtility: {
    vi: 'PROCESSING UTILITY...',
    en: 'PROCESSING UTILITY...',
    zh: '正在处理数字服务...',
    lo: 'ກຳລັງດຳເນີນການບໍລິການ...',
    th: 'กำลังประมวลผลบริการ...',
    ru: 'ОБРАБОТКА СЕРВИСА...',
  },
  loaderLoadingInterface: {
    vi: 'LOADING INTERFACE...',
    en: 'LOADING INTERFACE...',
    zh: '正在加载界面...',
    lo: 'ກຳລັງໂຫຼດໜ້າຈໍ...',
    th: 'กำลังโหลดอินเทอร์เฟซ...',
    ru: 'ЗАГРУЗКА...',
  },
  loaderSubVaultConnect: {
    vi: 'Connecting to Cloudflare D1 vault to distribute giftcode reward...',
    en: 'Connecting to Cloudflare D1 vault to distribute giftcode reward...',
    zh: '正在连接 Cloudflare D1 安全库发放兑换码奖励...',
    lo: 'ກຳລັງເຊື່ອມຕໍ່ສາງ Cloudflare D1 ເພື່ອແຈກລະຫັດຂອງຂວັນ...',
    th: 'กำลังเชื่อมต่อคลัง Cloudflare D1 เพื่อแจกรางวัลโค้ด...',
    ru: 'Подключение к хранилищу Cloudflare D1 для выдачи промокода...',
  },
  loaderSubWalletCheck: {
    vi: 'Verifying wallet balance & exporting voucher from Cloudflare D1 secure vault...',
    en: 'Verifying wallet balance & exporting voucher from Cloudflare D1 secure vault...',
    zh: '正在核验钱包余额并从 Cloudflare D1 安全库导出卡密...',
    lo: 'ກຳລັງກວດຍອດເງິນກະເປົາ ແລະ ສົ່ງອອກລະຫັດຈາກສາງ Cloudflare D1...',
    th: 'กำลังตรวจสอบยอดกระเป๋าและส่งออกโค้ดจากคลังนิรภัย Cloudflare D1...',
    ru: 'Проверка баланса и выдача кода из защищённого хранилища Cloudflare D1...',
  },
  loaderSubReserveCode: {
    vi: 'Temporarily reserving giftcode in secure vault for your order...',
    en: 'Temporarily reserving giftcode in secure vault for your order...',
    zh: '正在安全库中为您的订单临时锁定兑换码...',
    lo: 'ກຳລັງຈອງລະຫັດຊົ່ວຄາວໃນສາງຄວາມປອດໄພສຳລັບຄຳສັ່ງຊື້ຂອງທ່ານ...',
    th: 'กำลังสำรองโค้ดชั่วคราวในคลังนิรภัยสำหรับคำสั่งซื้อของคุณ...',
    ru: 'Резервирование кода в защищённом хранилище для вашего заказа...',
  },
  loaderSubUtilityCheck: {
    vi: 'Verifying balance & exporting utility code from Cloudflare D1 secure vault...',
    en: 'Verifying balance & exporting utility code from Cloudflare D1 secure vault...',
    zh: '正在核验余额并从 Cloudflare D1 安全库导出服务码...',
    lo: 'ກຳລັງກວດຍອດເງິນ ແລະ ສົ່ງອອກລະຫັດບໍລິການຈາກ Cloudflare D1...',
    th: 'กำลังตรวจสอบยอดเงินและส่งออกรหัสบริการจากคลัง Cloudflare D1...',
    ru: 'Проверка баланса и выдача кода сервиса из хранилища Cloudflare D1...',
  },
  loaderSubLoadingData: {
    vi: 'Loading data...',
    en: 'Loading data...',
    zh: '正在加载数据...',
    lo: 'ກຳລັງໂຫຼດຂໍ້ມູນ...',
    th: 'กำลังโหลดข้อมูล...',
    ru: 'Загрузка данных...',
  },

  // UserWalletModal
  walletNotConfigured: {
    vi: 'Not configured yet',
    en: 'Not configured yet',
    zh: '尚未配置',
    lo: 'ຍັງບໍ່ໄດ້ຕັ້ງຄ່າ',
    th: 'ยังไม่ได้กำหนดค่า',
    ru: 'Не настроено',
  },
  walletBankAwaitingSetup: {
    vi: 'Bank gateway awaiting setup',
    en: 'Bank gateway awaiting setup',
    zh: '银行通道等待配置',
    lo: 'ຊ່ອງທາງທະນາຄານກຳລັງລໍຖ້າການຕັ້ງຄ່າ',
    th: 'ช่องทางธนาคารกำลังรอการตั้งค่า',
    ru: 'Банковский шлюз ожидает настройки',
  },
  walletMemberDefault: {
    vi: 'Member',
    en: 'Member',
    zh: '会员',
    lo: 'ສະມາຊິກ',
    th: 'สมาชิก',
    ru: 'Участник',
  },
  walletGuestDefault: {
    vi: 'Guest',
    en: 'Guest',
    zh: '访客',
    lo: 'ແຂກ',
    th: 'ผู้เยี่ยมชม',
    ru: 'Гость',
  },
  walletHeaderTitle: {
    vi: 'Top Up Core & History',
    en: 'Top Up Core & History',
    zh: '充值 Core 与记录',
    lo: 'ເຕີມ Core ແລະ ປະຫວັດ',
    th: 'เติม Core และประวัติ',
    ru: 'Пополнение Core и история',
  },
  walletAuto247: {
    vi: 'Auto 24/7',
    en: 'Auto 24/7',
    zh: '24/7 自动到账',
    lo: 'ອັດຕະໂນມັດ 24/7',
    th: 'อัตโนมัติ 24/7',
    ru: 'Авто 24/7',
  },
  walletAccountLabel: {
    vi: 'Account:',
    en: 'Account:',
    zh: '账户：',
    lo: 'ບັນຊີ:',
    th: 'บัญชี:',
    ru: 'Аккаунт:',
  },
  walletTabTopup: {
    vi: 'Top Up (VietQR)',
    en: 'Top Up (VietQR)',
    zh: '充值 Core (VietQR)',
    lo: 'ເຕີມ Core (VietQR)',
    th: 'เติม Core (VietQR)',
    ru: 'Пополнить (VietQR)',
  },
  walletTabHistory: {
    vi: 'History',
    en: 'History',
    zh: '充值记录',
    lo: 'ປະຫວັດການເຕີມ',
    th: 'ประวัติการเติม',
    ru: 'История',
  },
  walletAvailableBalance: {
    vi: 'Available Balance',
    en: 'Available Balance',
    zh: '可用余额',
    lo: 'ຍອດເງິນທີ່ໃຊ້ໄດ້',
    th: 'ยอดคงเหลือที่ใช้ได้',
    ru: 'Доступный баланс',
  },
  walletSampleAmounts: {
    vi: 'Quick amount presets:',
    en: 'Quick amount presets:',
    zh: '快捷充值金额：',
    lo: 'ຈຳນວນເງິນແນະນຳ:',
    th: 'จำนวนเงินแนะนำ:',
    ru: 'Быстрый выбор суммы:',
  },
  walletMinLabel: {
    vi: 'Min:',
    en: 'Min:',
    zh: '最低：',
    lo: 'ຂັ້ນຕ່ຳ:',
    th: 'ขั้นต่ำ:',
    ru: 'Мин.:',
  },
  walletBelowMinWarn: {
    vi: 'Minimum top-up amount is {min} VND',
    en: 'Minimum top-up amount is {min} VND',
    zh: '最低充值金额为 {min} VND',
    lo: 'ຍອດເຕີມຂັ້ນຕ່ຳແມ່ນ {min} VND',
    th: 'ยอดเติมขั้นต่ำคือ {min} VND',
    ru: 'Минимальная сумма пополнения: {min} VND',
  },
  walletMinShort: {
    vi: 'Min {min} VND',
    en: 'Min {min} VND',
    zh: '最低 {min} VND',
    lo: 'ຂັ້ນຕ່ຳ {min} VND',
    th: 'ขั้นต่ำ {min} VND',
    ru: 'Мин. {min} VND',
  },
  walletScanOrTransfer: {
    vi: 'Scan VietQR or bank transfer:',
    en: 'Scan VietQR or bank transfer:',
    zh: '扫描 VietQR 或银行转账：',
    lo: 'ສະແກນ VietQR ຫຼື ໂອນຜ່ານທະນາຄານ:',
    th: 'สแกน VietQR หรือโอนผ่านธนาคาร:',
    ru: 'Сканируйте VietQR или переведите:',
  },
  walletFreeAmount: {
    vi: 'Flexible amount',
    en: 'Flexible amount',
    zh: '任意金额',
    lo: 'ຈຳນວນເງິນຕາມໃຈ',
    th: 'ระบุจำนวนได้เอง',
    ru: 'Любая сумма',
  },
  walletQrAlt: {
    vi: 'VietQR Core Top-Up Code',
    en: 'VietQR Core Top-Up Code',
    zh: 'VietQR Core 充值二维码',
    lo: 'ລະຫັດ QR ເຕີມເງິນ Core',
    th: 'คิวอาร์โค้ดเติม Core',
    ru: 'QR-код пополнения Core',
  },
  walletEnterAmountLabel: {
    vi: 'Amount:',
    en: 'Amount:',
    zh: '输入金额：',
    lo: 'ປ້ອນຈຳນວນເງິນ:',
    th: 'ระบุจำนวนเงิน:',
    ru: 'Сумма:',
  },
  walletEnterAmountPlaceholder: {
    vi: 'Enter amount',
    en: 'Enter amount',
    zh: '输入金额',
    lo: 'ປ້ອນຈຳນວນເງິນ',
    th: 'ระบุจำนวนเงิน',
    ru: 'Введите сумму',
  },
  walletEnterAmountTitle: {
    vi: 'Click to enter amount',
    en: 'Click to enter amount',
    zh: '点击输入金额',
    lo: 'ກົດເພື່ອປ້ອນຈຳນວນເງິນ',
    th: 'คลิกเพื่อกรอกจำนวนเงิน',
    ru: 'Нажмите для ввода суммы',
  },
  walletClearAmountTitle: {
    vi: 'Clear amount',
    en: 'Clear amount',
    zh: '清空金额',
    lo: 'ລຶບຈຳນວນເງິນ',
    th: 'ล้างจำนวนเงิน',
    ru: 'Очистить сумму',
  },
  walletCopyAmountTitle: {
    vi: 'Copy amount',
    en: 'Copy amount',
    zh: '复制金额',
    lo: 'ສຳເນົາຈຳນວນເງິນ',
    th: 'คัดลอกจำนวนเงิน',
    ru: 'Копировать сумму',
  },
  walletTransferNoteLabel: {
    vi: 'Memo / Note:',
    en: 'Memo / Note:',
    zh: '转账备注：',
    lo: 'ເນື້ອໃນການໂອນ:',
    th: 'บันทึกการโอน:',
    ru: 'Назначение:',
  },
  walletCopyNoteTitle: {
    vi: 'Copy transfer memo',
    en: 'Copy transfer memo',
    zh: '复制转账备注',
    lo: 'ສຳເນົາເນື້ອໃນການໂອນ',
    th: 'คัดลอกบันทึกการโอน',
    ru: 'Копировать назначение платежа',
  },
  walletCopiedShort: {
    vi: 'Copied',
    en: 'Copied',
    zh: '已复制',
    lo: 'ສຳເນົາແລ້ວ',
    th: 'คัดลอกแล้ว',
    ru: 'Скопировано',
  },
  walletCopyBtn: {
    vi: 'Copy',
    en: 'Copy',
    zh: '复制',
    lo: 'ສຳເນົາ',
    th: 'คัดลอก',
    ru: 'Копировать',
  },
  walletAccountNumberLabel: {
    vi: 'Account No.:',
    en: 'Account No.:',
    zh: '银行账号：',
    lo: 'ເລກບັນຊີ:',
    th: 'เลขที่บัญชี:',
    ru: 'Счёт:',
  },
  walletCopyAccTitle: {
    vi: 'Copy account number',
    en: 'Copy account number',
    zh: '复制银行账号',
    lo: 'ສຳເນົາເລກບັນຊີ',
    th: 'คัดลอกเลขบัญชี',
    ru: 'Копировать номер счёта',
  },
  walletBankLabel: {
    vi: 'Bank:',
    en: 'Bank:',
    zh: '银行：',
    lo: 'ທະນາຄານ:',
    th: 'ธนาคาร:',
    ru: 'Банк:',
  },
  walletExactMemoHint: {
    vi: 'Keep the exact transfer memo so the system automatically credits Core within 15s – 2 mins.',
    en: 'Keep the exact transfer memo so the system automatically credits Core within 15s – 2 mins.',
    zh: '请保持转账备注完全一致，系统将在 15 秒至 2 分钟内自动入账 Core。',
    lo: 'ກະລຸນາໃສ່ເນື້ອໃນການໂອນໃຫ້ຖືກຕ້ອງ ເພື່ອລະບົບຈະເພີ່ມ Core ອັດຕະໂນມັດພາຍໃນ 15 ວິ - 2 ນາທີ.',
    th: 'กรุณาระบุบันทึกการโอนให้ตรงกัน ระบบจะเติม Core อัตโนมัติภายใน 15 วินาที – 2 นาที',
    ru: 'Укажите точное назначение платежа — Core зачислятся автоматически за 15 сек – 2 мин.',
  },
  walletCloseAndWaitBtn: {
    vi: 'Close & wait for auto-verification (15s – 2m)',
    en: 'Close & wait for auto-verification (15s – 2m)',
    zh: '关闭并等待系统自动确认（15秒 - 2分钟）',
    lo: 'ປິດ ແລະ ລໍຖ້າລະບົບຢືນຢັນ (15 ວິ - 2 ນາທີ)',
    th: 'ปิดและรอระบบตรวจสอบอัตโนมัติ (15 วินาที – 2 นาที)',
    ru: 'Закрыть и ждать подтверждения (15 с – 2 мин)',
  },
  walletVerifyingToastTitle: {
    vi: 'Verifying your transaction',
    en: 'Verifying your transaction',
    zh: '系统正在核验交易',
    lo: 'ລະບົບກຳລັງກວດສອບທຸລະກຳ',
    th: 'ระบบกำลังตรวจสอบธุรกรรม',
    ru: 'Проверка транзакции',
  },
  walletVerifyingToastDesc: {
    vi: 'SePay will automatically verify and credit Core within 30s – 2 mins. Check Top-Up History anytime.',
    en: 'SePay will automatically verify and credit Core within 30s – 2 mins. Check Top-Up History anytime.',
    zh: 'SePay 将在 30 秒至 2 分钟内自动核验并入账 Core，您可随时在充值记录中查看。',
    lo: 'SePay ຈະກວດສອບ ແລະ ເພີ່ມ Core ອັດຕະໂນມັດພາຍໃນ 30 ວິ - 2 ນາທີ. ທ່ານສາມາດກວດເບິ່ງໃນປະຫວັດການເຕີມ.',
    th: 'SePay จะตรวจสอบและเติม Core อัตโนมัติภายใน 30 วินาที – 2 นาที สามารถดูได้ที่ประวัติการเติม',
    ru: 'SePay автоматически проверит платёж и зачислит Core за 30 сек – 2 мин. Проверьте вкладку «История».',
  },
  walletCopiedToastTitle: {
    vi: 'Copied!',
    en: 'Copied!',
    zh: '已复制！',
    lo: 'ສຳເນົາແລ້ວ!',
    th: 'คัดลอกแล้ว!',
    ru: 'Скопировано!',
  },
  walletSuccessToastTitle: {
    vi: 'Core Top-Up Successful!',
    en: 'Core Top-Up Successful!',
    zh: 'Core 充值成功！',
    lo: 'ເຕີມ Core ສຳເລັດແລ້ວ!',
    th: 'เติม Core สำเร็จ!',
    ru: 'Кошелёк Core пополнен!',
  },
  walletSuccessToastDesc: {
    vi: 'Automatically credited +{amount} to your wallet.',
    en: 'Automatically credited +{amount} to your wallet.',
    zh: '系统已自动为您的钱包充值 +{amount}。',
    lo: 'ລະບົບໄດ້ເພີ່ມ +{amount} ເຂົ້າກະເປົາຂອງທ່ານແລ້ວ.',
    th: 'ระบบเติม +{amount} เข้ากระเป๋าของคุณเรียบร้อยแล้ว',
    ru: 'На ваш кошелёк автоматически зачислено +{amount}.',
  },
  walletSuccessHeading: {
    vi: 'TOP-UP SUCCESSFUL!',
    en: 'TOP-UP SUCCESSFUL!',
    zh: 'CORE 充值成功！',
    lo: 'ເຕີມ CORE ສຳເລັດແລ້ວ!',
    th: 'เติม CORE สำเร็จ!',
    ru: 'ПОПОЛНЕНИЕ УСПЕШНО!',
  },
  walletSuccessDesc: {
    vi: 'SePay automatically verified your transfer and credited your wallet.',
    en: 'SePay automatically verified your transfer and credited your wallet.',
    zh: 'SePay 已自动识别您的转账并计入账户余额。',
    lo: 'SePay ໄດ້ຢືນຢັນທຸລະກຳອັດຕະໂນມັດ ແລະ ເພີ່ມຍອດເງິນເຂົ້າບັນຊີແລ້ວ.',
    th: 'ระบบ SePay ตรวจสอบรายการโอนและเติมเงินเข้าบัญชีของคุณอัตโนมัติแล้ว',
    ru: 'Система SePay автоматически подтвердила перевод и зачислила средства.',
  },
  walletReceivedCoreLabel: {
    vi: 'Credited amount:',
    en: 'Credited amount:',
    zh: '到账 Core：',
    lo: 'ຈຳນວນ Core ທີ່ໄດ້ຮັບ:',
    th: 'จำนวน Core ที่ได้รับ:',
    ru: 'Зачислено Core:',
  },
  walletNewBalanceLabel: {
    vi: 'New available balance:',
    en: 'New available balance:',
    zh: '最新可用余额：',
    lo: 'ຍອດເງິນໃໝ່ທີ່ໃຊ້ໄດ້:',
    th: 'ยอดคงเหลือใหม่:',
    ru: 'Новый баланс:',
  },
  walletRecipientLabel: {
    vi: 'Recipient account:',
    en: 'Recipient account:',
    zh: '收款账户：',
    lo: 'ບັນຊີຜູ້ຮັບ:',
    th: 'บัญชีผู้รับ:',
    ru: 'Аккаунт:',
  },
  walletRecordedTimeLabel: {
    vi: 'Recorded at:',
    en: 'Recorded at:',
    zh: '入账时间：',
    lo: 'ເວລາບັນທຶກ:',
    th: 'เวลาที่บันทึก:',
    ru: 'Время:',
  },
  walletConfirmContinueBtn: {
    vi: 'Confirm & Continue Shopping',
    en: 'Confirm & Continue Shopping',
    zh: '确认并继续购物',
    lo: 'ຢືນຢັນ ແລະ ຊື້ເຄື່ອງຕໍ່',
    th: 'ยืนยันและเลือกซื้อสินค้าต่อ',
    ru: 'Готово — продолжить покупки',
  },
  walletTotalTopupsLabel: {
    vi: 'Completed top-ups',
    en: 'Completed top-ups',
    zh: '累计充值次数',
    lo: 'ຈຳນວນຄັ້ງທີ່ເຕີມ',
    th: 'จำนวนครั้งที่เติม',
    ru: 'Всего пополнений',
  },
  walletTimesUnit: {
    vi: 'times',
    en: 'times',
    zh: '次',
    lo: 'ຄັ້ງ',
    th: 'ครั้ง',
    ru: '',
  },
  walletTotalCoreLabel: {
    vi: 'Total Core credited',
    en: 'Total Core credited',
    zh: '累计充值 Core',
    lo: 'ລວມ Core ທີ່ເຕີມແລ້ວ',
    th: 'รวม Core ที่เติมแล้ว',
    ru: 'Всего пополнено',
  },
  walletEmptyHistoryTitle: {
    vi: 'No top-up history yet',
    en: 'No top-up history yet',
    zh: '暂无充值记录',
    lo: 'ຍັງບໍ່ມີປະຫວັດການເຕີມ Core',
    th: 'ยังไม่มีประวัติการเติม Core',
    ru: 'История пополнений пуста',
  },
  walletEmptyHistoryDesc: {
    vi: 'Deposits via VietQR SePay are automatically recorded and displayed here.',
    en: 'Deposits via VietQR SePay are automatically recorded and displayed here.',
    zh: '通过 VietQR SePay 充值的交易将自动保存并在此展示详情。',
    lo: 'ທຸລະກຳການເຕີມເງິນຜ່ານ VietQR SePay ຈະຖືກບັນທຶກ ແລະ ສະແດງຢູ່ທີ່ນີ້.',
    th: 'รายการเติมเงินผ่าน VietQR SePay จะถูกบันทึกและแสดงรายละเอียดที่นี่โดยอัตโนมัติ',
    ru: 'Пополнения через VietQR SePay автоматически сохраняются и отображаются здесь.',
  },
  walletTopupNowBtn: {
    vi: 'Top Up Now',
    en: 'Top Up Now',
    zh: '立即充值',
    lo: 'ເຕີມ Core ດຽວນີ້',
    th: 'เติม Core ตอนนี้',
    ru: 'Пополнить сейчас',
  },
  walletTxListHeading: {
    vi: 'Transactions ({count})',
    en: 'Transactions ({count})',
    zh: '交易记录 ({count})',
    lo: 'ລາຍການທຸລະກຳ ({count})',
    th: 'รายการธุรกรรม ({count})',
    ru: 'Транзакции ({count})',
  },
  walletRefreshBtn: {
    vi: 'Refresh',
    en: 'Refresh',
    zh: '刷新',
    lo: 'ໂຫຼດໃໝ່',
    th: 'รีเฟรช',
    ru: 'Обновить',
  },
  walletSepayTxTitle: {
    vi: 'Core Top-Up via SePay (VietQR)',
    en: 'Core Top-Up via SePay (VietQR)',
    zh: 'SePay (VietQR) 充值 Core',
    lo: 'ເຕີມ Core ຜ່ານ SePay (VietQR)',
    th: 'เติม Core ผ่าน SePay (VietQR)',
    ru: 'Пополнение Core через SePay (VietQR)',
  },
  walletTxCodePrefix: {
    vi: 'Ref:',
    en: 'Ref:',
    zh: '交易号：',
    lo: 'ລະຫັດທຸລະກຳ:',
    th: 'รหัสอ้างอิง:',
    ru: 'ID:',
  },
  walletStatusSuccess: {
    vi: 'Completed',
    en: 'Completed',
    zh: '已完成',
    lo: 'ສຳເລັດ',
    th: 'สำเร็จ',
    ru: 'Успешно',
  },
  walletStatusProcessing: {
    vi: 'Processing',
    en: 'Processing',
    zh: '处理中',
    lo: 'ກຳລັງດຳເນີນການ',
    th: 'กำลังดำเนินการ',
    ru: 'В обработке',
  },
  walletBalanceAfterLabel: {
    vi: 'Balance after:',
    en: 'Balance after:',
    zh: '充值后余额：',
    lo: 'ຍອດເງິນຫຼັງເຕີມ:',
    th: 'ยอดคงเหลือหลังเติม:',
    ru: 'Баланс после:',
  },

  // UniversalMallView
  toastOpenVaultOrders: {
    vi: 'Open Order History to view orders',
    en: 'Open Order History to view orders',
    zh: '打开订单记录查看订单',
    lo: 'ເປີດປະຫວັດຄຳສັ່ງຊື້ເພື່ອເບິ່ງຄຳສັ່ງຊື້',
    th: 'เปิดประวัติคำสั่งซื้อเพื่อดูคำสั่งซื้อ',
    ru: 'Откройте историю заказов для просмотра заказов',
  },
  toastOpenProfile: {
    vi: 'Open Profile',
    en: 'Open Profile',
    zh: '打开个人资料',
    lo: 'ເປີດໂປຣໄຟລ໌ສ່ວນຕົວ',
    th: 'เปิดโปรไฟล์ส่วนตัว',
    ru: 'Открыть профиль',
  },
  toastOpenLuckyWheel: {
    vi: 'Open Lucky Wheel',
    en: 'Open Lucky Wheel',
    zh: '打开幸运转盘',
    lo: 'ເປີດວົງລໍ້ໂຊກດີ',
    th: 'เปิดวงล้อนำโชค',
    ru: 'Открыть колесо удачи',
  },
  shortcutAltFallback: {
    vi: 'Shortcut',
    en: 'Shortcut',
    zh: '快捷入口',
    lo: 'ທາງລັດ',
    th: 'ทางลัด',
    ru: 'Быстрый доступ',
  },
  newItemFallback: {
    vi: 'New Item',
    en: 'New Item',
    zh: '新项目',
    lo: 'ລາຍການໃໝ່',
    th: 'รายการใหม่',
    ru: 'Раздел',
  },
  clearSearchAria: {
    vi: 'Clear search',
    en: 'Clear search',
    zh: '清除搜索词',
    lo: 'ລຶບຄຳຄົ້ນຫາ',
    th: 'ล้างคำค้นหา',
    ru: 'Очистить поиск',
  },
  savedWishlistAria: {
    vi: 'Saved Wishlist',
    en: 'Saved Wishlist',
    zh: '收藏夹',
    lo: 'ລາຍການທີ່ມັກ',
    th: 'รายการโปรด',
    ru: 'Избранное',
  },
  newsSectionDefaultTitle: {
    vi: 'GAMING & TECH NEWS',
    en: 'GAMING & TECH NEWS',
    zh: '游戏资讯与购物指南',
    lo: 'ຂ່າວເກມ ແລະ ຄູ່ມືການຊື້ເຄື່ອງ',
    th: 'ข่าวเกมและคู่มือช้อปปิ้ง',
    ru: 'НОВОСТИ ИГР И ГИД ПОКУПАТЕЛЯ',
  },
  newsViewAllFallback: {
    vi: 'View all news',
    en: 'View all news',
    zh: '查看全部资讯',
    lo: 'ເບິ່ງຂ່າວທັງໝົດ',
    th: 'ดูข่าวทั้งหมด',
    ru: 'Все новости',
  },
  newsReadsUnit: {
    vi: 'reads',
    en: 'reads',
    zh: '次阅读',
    lo: 'ຄັ້ງອ່ານ',
    th: 'ครั้ง',
    ru: 'просм.',
  },
  newsCatGaming: {
    vi: 'Gaming',
    en: 'Gaming',
    zh: '游戏',
    lo: 'ເກມ',
    th: 'เกม',
    ru: 'Игры',
  },
  newsCatNews: {
    vi: 'News',
    en: 'News',
    zh: '资讯',
    lo: 'ຂ່າວສານ',
    th: 'ข่าวสาร',
    ru: 'Новости',
  },
  newsCatGamingNews: {
    vi: 'Gaming News',
    en: 'Gaming News',
    zh: '游戏资讯',
    lo: 'ຂ່າວເກມ',
    th: 'ข่าวเกม',
    ru: 'Игровые новости',
  },
  newsCatEvents: {
    vi: 'Events',
    en: 'Events',
    zh: '活动',
    lo: 'ກິດຈະກຳ',
    th: 'กิจกรรม',
    ru: 'События',
  },
  newsCatGuides: {
    vi: 'Guides',
    en: 'Guides',
    zh: '攻略指南',
    lo: 'ຄູ່ມື',
    th: 'คู่มือ',
    ru: 'Гайды',
  },
  newsCatPromotions: {
    vi: 'Promotions',
    en: 'Promotions',
    zh: '优惠活动',
    lo: 'ໂປຣໂມຊັນ',
    th: 'โปรโมชัน',
    ru: 'Акции',
  },
  emptyHomepageSections: {
    vi: 'No homepage sections are currently displayed.',
    en: 'No homepage sections are currently displayed.',
    zh: '首页当前暂无启用的展示模块。',
    lo: 'ປະຈຸບັນຍັງບໍ່ມີໝວດໃດເປີດສະແດງໃນໜ້າຫຼັກ.',
    th: 'ขณะนี้ยังไม่มีส่วนที่เปิดแสดงบนหน้าแรก',
    ru: 'На главной странице пока нет активных разделов.',
  },
  upcomingPublisherFallback: {
    vi: 'Publisher',
    en: 'Publisher',
    zh: '发行商',
    lo: 'ຜູ້ພັດທະນາ',
    th: 'ผู้ให้บริการ',
    ru: 'Издатель',
  },
  upcomingUnknownDate: {
    vi: 'Release date TBA',
    en: 'Release date TBA',
    zh: '上线日期待定',
    lo: 'ຍັງບໍ່ກຳນົດວັນເປີດໂຕ',
    th: 'ยังไม่ระบุวันเปิดตัว',
    ru: 'Дата выхода уточняется',
  },
  upcomingStatusLaunched: {
    vi: 'Launched',
    en: 'Launched',
    zh: '已上线',
    lo: 'ເປີດໂຕແລ້ວ',
    th: 'เปิดตัวแล้ว',
    ru: 'Вышла',
  },
  upcomingStatusPending: {
    vi: 'Pending',
    en: 'Pending',
    zh: '待审核',
    lo: 'ລໍຖ້າອະນຸມັດ',
    th: 'รออนุมัติ',
    ru: 'На проверке',
  },
  upcomingStatusSoon: {
    vi: 'Coming Soon',
    en: 'Coming Soon',
    zh: '即将开服',
    lo: 'ໃກ້ຈະເປີດເຊີບເວີ',
    th: 'กำลังจะเปิดเซิร์ฟ',
    ru: 'Скоро запуск',
  },
  upcomingExpectedGifts: {
    vi: 'Expected Gifts:',
    en: 'Expected Gifts:',
    zh: '预计礼包：',
    lo: 'ຂອງຂວັນຄາດຄະເນ:',
    th: 'ของรางวัลที่คาดการณ์:',
    ru: 'Ожидаемые бонусы:',
  },
  upcomingNoGiftsYet: {
    vi: 'No expected gifts yet (Updating from publisher)',
    en: 'No expected gifts yet (Updating from publisher)',
    zh: '暂无预计礼包（正在同步发行商信息）',
    lo: 'ຍັງບໍ່ມີຂອງຂວັນຄາດຄະເນ (ກຳລັງອັບເດດ)',
    th: 'ยังไม่มีของรางวัลคาดการณ์ (กำลังอัปเดตจากผู้ให้บริการ)',
    ru: 'Бонусы уточняются у издателя',
  },
  upcomingSubscribersCount: {
    vi: '{count} watching',
    en: '{count} watching',
    zh: '{count} 人关注',
    lo: 'ຕິດຕາມ {count} ຄົນ',
    th: 'ติดตาม {count} คน',
    ru: 'Следят: {count}',
  },
  upcomingAlertBtn: {
    vi: 'Notify Me',
    en: 'Notify Me',
    zh: '开服提醒',
    lo: 'ແຈ້ງເຕືອນລະຫັດ',
    th: 'แจ้งเตือนโค้ด',
    ru: 'Уведомить',
  },
  accountMemberTitle: {
    vi: '{brand} Member',
    en: '{brand} Member',
    zh: '{brand} 会员',
    lo: 'ສະມາຊິກ {brand}',
    th: 'สมาชิก {brand}',
    ru: 'Участник {brand}',
  },
  accountAdminBadge: {
    vi: 'Administrator',
    en: 'Administrator',
    zh: '管理员',
    lo: 'ຜູ້ດູແລລະບົບ',
    th: 'ผู้ดูแลระบบ',
    ru: 'Администратор',
  },
  accountEmailFallback: {
    vi: '{brand} Account',
    en: '{brand} Account',
    zh: '{brand} 购物账户',
    lo: 'ບັນຊີຊື້ເຄື່ອງ {brand}',
    th: 'บัญชีช้อปปิ้ง {brand}',
    ru: 'Аккаунт {brand}',
  },
  accountProfileSecurityBtn: {
    vi: 'Profile & Security',
    en: 'Profile & Security',
    zh: '个人资料与安全',
    lo: 'ໂປຣໄຟລ໌ ແລະ ຄວາມປອດໄພ',
    th: 'โปรไฟล์และความปลอดภัย',
    ru: 'Профиль и защита',
  },
  accountLoginRegisterBtn: {
    vi: 'Log In / Register',
    en: 'Log In / Register',
    zh: '登录 / 注册',
    lo: 'ເຂົ້າສູ່ລະບົບ / ລົງທະບຽນ',
    th: 'เข้าสู่ระบบ / สมัครสมาชิก',
    ru: 'Войти / Регистрация',
  },
  accountWalletTitle: {
    vi: 'Mall Core Wallet',
    en: 'Mall Core Wallet',
    zh: '平台 Core 钱包',
    lo: 'ກະເປົາ Core ແພລດຟອມ',
    th: 'กระเป๋า Core แพลตฟอร์ม',
    ru: 'Кошелёк Core',
  },
  accountActualBalance: {
    vi: 'Actual balance',
    en: 'Actual balance',
    zh: '实时真实余额',
    lo: 'ຍອດເງິນຕົວຈິງ',
    th: 'ยอดคงเหลือจริง',
    ru: 'Актуальный баланс',
  },
  accountDeposit247Btn: {
    vi: 'Deposit 24/7',
    en: 'Deposit 24/7',
    zh: '24/7 扫码充值',
    lo: 'ເຕີມເງິນ 24/7',
    th: 'เติมเงิน 24/7',
    ru: 'Пополнить 24/7',
  },
  accountHistoryBtn: {
    vi: 'History',
    en: 'History',
    zh: '记录',
    lo: 'ປະຫວັດ',
    th: 'ประวัติ',
    ru: 'История',
  },
  accountVaultOrdersTitle: {
    vi: 'Order History',
    en: 'Order History',
    zh: '订单记录',
    lo: 'ປະຫວັດຄຳສັ່ງຊື້',
    th: 'ประวัติคำสั่งซื้อ',
    ru: 'История заказов',
  },
  accountVaultOrdersDesc: {
    vi: 'Track orders, license keys, downloads, shipping & 48h/168h escrow',
    en: 'Track orders, license keys, downloads, shipping & 48h/168h escrow',
    zh: '查看订单、数字卡密、文件下载、物流与 48h/168h 担保',
    lo: 'ຕິດຕາມຄຳສັ່ງຊື້, ລະຫັດ, ດາວໂຫຼດ, ຂົນສົ່ງ ແລະ ຄ້ຳປະກັນ 48h/168h',
    th: 'ติดตามคำสั่งซื้อ โค้ด ไฟล์ดาวน์โหลด การจัดส่ง และคุ้มครอง 48/168 ชม.',
    ru: 'Заказы, ключи, загрузки, доставка и эскроу 48ч/168ч',
  },
  accountReadyBadge: {
    vi: 'Ready',
    en: 'Ready',
    zh: '就绪',
    lo: 'ພ້ອມໃຊ້',
    th: 'พร้อมใช้งาน',
    ru: 'Готово',
  },
  accountMallOrdersBtn: {
    vi: 'My Orders',
    en: 'My Orders',
    zh: '我的订单',
    lo: 'ຄຳສັ່ງຊື້ຂອງຂ້ອຍ',
    th: 'คำสั่งซื้อของฉัน',
    ru: 'Мои заказы',
  },
  accountEventCodesBtn: {
    vi: 'Rewards & Perks',
    en: 'Rewards & Perks',
    zh: '任务奖励与优惠',
    lo: 'ລາງວັນ & ສິດທິພິເສດ',
    th: 'รางวัล & สิทธิพิเศษ',
    ru: 'Награды и бонусы',
  },
  accountTrackedGamesTitle: {
    vi: 'Tracked Games',
    en: 'Tracked Games',
    zh: '关注的游戏',
    lo: 'ເກມທີ່ຕິດຕາມ',
    th: 'เกมที่ติดตาม',
    ru: 'Избранные игры',
  },
  accountTrackedGamesDesc: {
    vi: 'Anti-duplicate • New code alerts',
    en: 'Anti-duplicate • New code alerts',
    zh: '防重复 • 新兑换码提醒',
    lo: 'ກັນຊ້ຳ • ແຈ້ງເຕືອນລະຫັດໃໝ່',
    th: 'กันโค้ดซ้ำ • แจ้งเตือนโค้ดใหม่',
    ru: 'Без дублей • Уведомления о новых кодах',
  },
  accountGamesUnit: {
    vi: 'games',
    en: 'games',
    zh: '款游戏',
    lo: 'ເກມ',
    th: 'เกม',
    ru: 'игр',
  },
  accountOpenTrackedBtn: {
    vi: 'Open Tracked Games ({count})',
    en: 'Open Tracked Games ({count})',
    zh: '查看已关注游戏 ({count})',
    lo: 'ເປີດເກມທີ່ບັນທຶກໄວ້ ({count})',
    th: 'เปิดรายการเกมที่บันทึกไว้ ({count})',
    ru: 'Открыть избранные игры ({count})',
  },
  accountSecurityTitle: {
    vi: 'Security & Compliance',
    en: 'Security & Compliance',
    zh: '安全与合规保障',
    lo: 'ຄວາມປອດໄພ ແລະ ກົດໝາຍ',
    th: 'ความปลอดภัยและข้อกำหนด',
    ru: 'Безопасность и правила',
  },
  accountSecurityDesc: {
    vi: '48h/168h Escrow Guarantee • Verified Marketplace',
    en: '48h/168h Escrow Guarantee • Verified Marketplace',
    zh: '48h/168h 交易担保 • 官方认证交易平台',
    lo: 'ຄ້ຳປະກັນ 48/168 ຊມ • ຕະຫຼາດທີ່ຢືນຢັນແລ້ວ',
    th: 'รับประกันเอสโครว์ 48/168 ชม. • ตลาดซื้อขายที่ผ่านการยืนยัน',
    ru: 'Эскроу-защита 48ч/168ч • Проверенный маркетплейс',
  },
  accountProtectedBadge: {
    vi: 'Protected',
    en: 'Protected',
    zh: '受保护',
    lo: 'ຄຸ້ມຄອງ',
    th: 'คุ้มครอง',
    ru: 'Защищено',
  },
  accountTermsBtn: {
    vi: 'Terms',
    en: 'Terms',
    zh: '服务条款',
    lo: 'ເງື່ອນໄຂ',
    th: 'ข้อกำหนด',
    ru: 'Условия',
  },
  accountPrivacyBtn: {
    vi: 'Privacy',
    en: 'Privacy',
    zh: '隐私政策',
    lo: 'ຄວາມເປັນສ່ວນຕົວ',
    th: 'ความเป็นส่วนตัว',
    ru: 'Конфиденц.',
  },
} as const satisfies Record<string, StorefrontMultilangEntry>;

export type StorefrontTextKey = keyof typeof STOREFRONT_TEXT;

const RUNTIME_STOREFRONT_PACK_TEXTS: Partial<Record<StorefrontActiveLang, Record<string, string>>> = {};

export function registerStorefrontPackTexts(
  language: string | undefined | null,
  texts: Record<string, string> | undefined | null
): void {
  if (!texts || typeof texts !== 'object') return;
  const lang = normalizeStorefrontLang(language);
  RUNTIME_STOREFRONT_PACK_TEXTS[lang] = {
    ...(RUNTIME_STOREFRONT_PACK_TEXTS[lang] || {}),
    ...texts,
  };
}

function loadStorefrontPackSyncInNode(lang: StorefrontActiveLang): Record<string, string> | undefined {
  if (RUNTIME_STOREFRONT_PACK_TEXTS[lang]) return RUNTIME_STOREFRONT_PACK_TEXTS[lang];
  const nodeProc = (globalThis as any).process;
  if (!nodeProc || !nodeProc.versions?.node || typeof nodeProc.getBuiltinModule !== 'function') {
    return undefined;
  }
  try {
    const nodeFs = nodeProc.getBuiltinModule('node:fs');
    const nodePath = nodeProc.getBuiltinModule('node:path');
    const nodeUrl = nodeProc.getBuiltinModule('node:url');
    if (!nodeFs || !nodePath || !nodeUrl) return undefined;
    const pPath = nodePath.resolve(
      nodePath.dirname(nodeUrl.fileURLToPath(import.meta.url)),
      '..',
      'locales',
      'packs',
      `storefront-${lang}.json`
    );
    if (nodeFs.existsSync(pPath)) {
      const parsed = JSON.parse(nodeFs.readFileSync(pPath, 'utf8'));
      if (parsed?.storefrontText && typeof parsed.storefrontText === 'object') {
        registerStorefrontPackTexts(lang, parsed.storefrontText);
        return RUNTIME_STOREFRONT_PACK_TEXTS[lang];
      }
    }
  } catch {
    // Ignore non-Node / sandboxed runtimes
  }
  return undefined;
}

export function st(
  language: string | undefined | null,
  key: StorefrontTextKey,
  params?: Record<string, string | number>
): string {
  const lang = normalizeStorefrontLang(language);
  const packMap = RUNTIME_STOREFRONT_PACK_TEXTS[lang] || loadStorefrontPackSyncInNode(lang);
  const packOverride = packMap?.[key];
  if (typeof packOverride === 'string' && packOverride.length > 0) {
    let template = packOverride;
    if (params && template.includes('{')) {
      template = template.replace(/\{(\w+)\}/g, (match, pKey) =>
        params[pKey] !== undefined ? String(params[pKey]) : match
      );
    }
    return template;
  }
  return pickStorefrontText(language, STOREFRONT_TEXT[key], params);
}
