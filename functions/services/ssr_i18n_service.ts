/**
 * Shared 6-language Edge SSR & Error Response localization service (`en`, `zh`, `th`, `vi`, `lo`, `ru`).
 * Pure TypeScript (zero DOM/Node deps) so Cloudflare Pages Workers & tests share one canonical source.
 */

export type ActiveSsrLang = 'en' | 'zh' | 'th' | 'vi' | 'lo' | 'ru';

export const ACTIVE_SSR_LANGS: readonly ActiveSsrLang[] = ['en', 'zh', 'th', 'vi', 'lo', 'ru'];

const PREFIX_LANG_RE = /^\/(en|zh|th|vi|lo|ru)(?=\/|$)/i;
const ADMIN_ROUTE_RE = /^\/(?:(?:vi|en|zh|lo|th|ru)\/)?admin(?:\/|$)/i;
const LEGACY_SELLER_REDIRECT_RE = /^\/(?:(vi|en|zh|lo|th|ru)\/)?(ban-hang|seller-center)(\/.*)?$/i;

export function normalizeSsrLang(input?: string | null): ActiveSsrLang {
  const clean = String(input || '').trim().toLowerCase().split(/[-_]/)[0];
  if (clean === 'zh' || clean === 'th' || clean === 'vi' || clean === 'lo' || clean === 'ru') {
    return clean;
  }
  return 'en';
}

export function extractRequestLang(
  pathname: string,
  acceptLanguage?: string | null,
  explicitHeaderLang?: string | null
): ActiveSsrLang {
  const pathMatch = PREFIX_LANG_RE.exec(String(pathname || ''));
  if (pathMatch) {
    return normalizeSsrLang(pathMatch[1]);
  }
  if (explicitHeaderLang && explicitHeaderLang.trim()) {
    return normalizeSsrLang(explicitHeaderLang);
  }
  const al = String(acceptLanguage || '').toLowerCase();
  if (al) {
    for (const part of al.split(',')) {
      const code = part.trim().split(';')[0]?.trim().split('-')[0];
      if (code === 'vi' || code === 'en' || code === 'zh' || code === 'th' || code === 'lo' || code === 'ru') {
        return code;
      }
    }
  }
  return 'en';
}

export function isAdminRoutePath(pathname: string): boolean {
  return ADMIN_ROUTE_RE.test(String(pathname || ''));
}

export function resolveLegacySellerPortalRedirect(
  pathname: string,
  origin: string,
  search = ''
): Response | null {
  const m = LEGACY_SELLER_REDIRECT_RE.exec(String(pathname || ''));
  if (!m) return null;
  const langPrefix = m[1] ? `/${m[1].toLowerCase()}` : '';
  const subPath = m[3] || '';
  return Response.redirect(`${origin}${langPrefix}/seller${subPath}${search}`, 301);
}

const ADMIN_CONSOLE_LABEL: Record<ActiveSsrLang, string> = {
  en: 'Admin Console',
  zh: '管理控制台',
  th: 'คอนโซลผู้ดูแลระบบ',
  vi: 'Trang Quản Trị',
  lo: 'ຄອນໂຊນຜູ້ດູແລລະບົບ',
  ru: 'Панель администратора',
};

const BCP47_BY_SSR_LANG: Record<ActiveSsrLang, string> = {
  en: 'en-US',
  zh: 'zh-CN',
  th: 'th-TH',
  vi: 'vi-VN',
  lo: 'lo-LA',
  ru: 'ru-RU',
};

export function getBcp47ForLang(input?: string | null): string {
  return BCP47_BY_SSR_LANG[normalizeSsrLang(input)] || 'en-US';
}

export function getAdminPortalSsrTitle(langInput: string, adminPortalName: string): string {
  const lang = normalizeSsrLang(langInput);
  return `${ADMIN_CONSOLE_LABEL[lang]} | ${adminPortalName}`;
}

const SELLER_PORTAL_META: Record<
  ActiveSsrLang,
  { titlePrefix: string; descTemplate: (brandName: string) => string }
> = {
  en: {
    titlePrefix: 'Seller Portal & Store Management',
    descTemplate: (b) =>
      `Manage your digital storefront, license keys, instant code vault, and direct payouts on ${b}.`,
  },
  zh: {
    titlePrefix: '卖家中心与店铺管理',
    descTemplate: (b) => `在 ${b} 上管理数字店铺、商品库存、自动发卡仓库与实时收款结算。`,
  },
  th: {
    titlePrefix: 'ศูนย์ผู้ขายและจัดการร้านค้า',
    descTemplate: (b) =>
      `จัดการหน้าร้านดิจิทัล สินค้า คลังโค้ดส่งอัตโนมัติ และยอดรับชำระโดยตรงบน ${b}`,
  },
  vi: {
    titlePrefix: 'Kênh Người Bán & Quản Lý Gian Hàng',
    descTemplate: (b) =>
      `Quản trị gian hàng số, sản phẩm, kho mã tự động và doanh thu trực tiếp trên ${b}.`,
  },
  lo: {
    titlePrefix: 'ສູນຜູ້ຂາຍ ແລະ ຈັດການຮ້ານຄ້າ',
    descTemplate: (b) =>
      `ຈັດການຮ້ານຄ້າດິຈິຕອນ, ສິນຄ້າ, ຄັງລະຫັດອັດຕະໂນມັດ ແລະ ລາຍຮັບໂດຍກົງເທິງ ${b}.`,
  },
  ru: {
    titlePrefix: 'Кабинет продавца и управление магазином',
    descTemplate: (b) =>
      `Управляйте цифровым магазином, товарами, складом автодоставки кодов и выплатами на ${b}.`,
  },
};

export function getSellerPortalSsrMeta(
  langInput: string,
  sellerPortalName: string,
  brandName: string
): { title: string; description: string } {
  const lang = normalizeSsrLang(langInput);
  const copy = SELLER_PORTAL_META[lang];
  return {
    title: `${copy.titlePrefix} | ${sellerPortalName}`,
    description: copy.descTemplate(brandName),
  };
}

const STOREFRONT_META: Record<
  ActiveSsrLang,
  {
    defaultName: string;
    titleTemplate: (storeName: string, brandName: string) => string;
    descTemplate: (storeName: string, brandName: string) => string;
  }
> = {
  en: {
    defaultName: 'Official Partner Store',
    titleTemplate: (s, b) => `${s} - Official Store | ${b}`,
    descTemplate: (s, b) =>
      `Shop verified digital keys & products from ${s} on ${b} with instant 0s delivery & digital code warranty.`,
  },
  zh: {
    defaultName: '官方合作店铺',
    titleTemplate: (s, b) => `${s} - 官方认证店铺 | ${b}`,
    descTemplate: (s, b) => `在 ${b} 的 ${s} 选购正品数字密钥与服务，支持 0 秒自动发货与售后保障。`,
  },
  th: {
    defaultName: 'ร้านค้าพันธมิตรอย่างเป็นทางการ',
    titleTemplate: (s, b) => `${s} - ร้านค้าอย่างเป็นทางการ | ${b}`,
    descTemplate: (s, b) =>
      `ช้อปโค้ดดิจิทัลและสินค้าลิขสิทธิ์แท้จากร้าน ${s} บน ${b} จัดส่งอัตโนมัติใน 0 วินาที พร้อมการคุ้มครองผู้ซื้อ`,
  },
  vi: {
    defaultName: 'Gian Hàng Đối Tác',
    titleTemplate: (s, b) => `Gian Hàng ${s} Chính Hãng | ${b}`,
    descTemplate: (s, b) =>
      `Mua sắm mã số & sản phẩm chính hãng tại Gian hàng ${s} trên ${b} — giao tự động 0s và bảo chứng người mua.`,
  },
  lo: {
    defaultName: 'ຮ້ານຄ້າພັນທະມິດຢ່າງເປັນທາງການ',
    titleTemplate: (s, b) => `${s} - ຮ້ານຄ້າຢ່າງເປັນທາງການ | ${b}`,
    descTemplate: (s, b) =>
      `ຊື້ລະຫັດດິຈິຕອນ ແລະ ສິນຄ້າແທ້ຈາກຮ້ານ ${s} ເທິງ ${b} ຈັດສົ່ງອັດຕະໂນມັດ 0 ວິນາທີ ພ້ອມການຄຸ້ມຄອງຜູ້ຊື້.`,
  },
  ru: {
    defaultName: 'Официальный магазин-партнёр',
    titleTemplate: (s, b) => `${s} — Официальный магазин | ${b}`,
    descTemplate: (s, b) =>
      `Покупайте проверенные цифровые ключи и товары в магазине ${s} на ${b} с мгновенной выдачей за 0 с и гарантией покупателя.`,
  },
};

export function getStorefrontSsrMeta(
  langInput: string,
  storeName: string | null | undefined,
  brandName: string,
  storeDescription?: string | null
): { title: string; description: string } {
  const lang = normalizeSsrLang(langInput);
  const copy = STOREFRONT_META[lang];
  const displayName = String(storeName || '').trim() || copy.defaultName;
  const trimmedDesc = String(storeDescription || '').trim().slice(0, 160);
  return {
    title: copy.titleTemplate(displayName, brandName),
    description: trimmedDesc || copy.descTemplate(displayName, brandName),
  };
}

interface KillSwitchLocalizedCopy {
  htmlLang: ActiveSsrLang;
  title: string;
  heading: string;
  bodyPrimary: string;
  bodySecondary: string;
  apiError: string;
  apiMessage: string;
  apiMessageEn: string;
}

const KILL_SWITCH_503_COPY: Record<ActiveSsrLang, Omit<KillSwitchLocalizedCopy, 'htmlLang' | 'apiMessageEn'>> = {
  en: {
    title: 'Scheduled Capacity Protection Maintenance | Universal Mall',
    heading: 'Temporary Maintenance Mode',
    bodyPrimary:
      'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.',
    bodySecondary:
      'Hệ thống đang tạm ngưng truy cập cơ sở dữ liệu tự động để đảm bảo an toàn vận hành và hạn mức máy chủ. Trang quản trị vẫn hoạt động bình thường.',
    apiError: 'Service is temporarily in maintenance mode to protect database capacity.',
    apiMessage: 'Service is temporarily in maintenance mode to protect database capacity. Please try again shortly.',
  },
  zh: {
    title: '系统容量保护维护中 | Universal Mall',
    heading: '系统临时维护中',
    bodyPrimary: '系统已自动暂停数据库访问以保护容量与运行安全，管理后台仍可正常使用，请几分钟后重试。',
    bodySecondary:
      'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.',
    apiError: '系统正在临时维护以保护数据库容量。',
    apiMessage: '系统正在临时维护以保护数据库容量，请几分钟后重试。',
  },
  th: {
    title: 'ปิดปรับปรุงชั่วคราวเพื่อปกป้องระบบ | Universal Mall',
    heading: 'โหมดบำรุงรักษาชั่วคราว',
    bodyPrimary:
      'ระบบระงับการเข้าถึงฐานข้อมูลชั่วคราวโดยอัตโนมัติเพื่อรักษาความปลอดภัยและขีดจำกัดเซิร์ฟเวอร์ หน้าผู้ดูแลระบบยังใช้งานได้ตามปกติ โปรดลองใหม่ในอีกสักครู่',
    bodySecondary:
      'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.',
    apiError: 'ระบบอยู่ในโหมดบำรุงรักษาชั่วคราวเพื่อปกป้องขีดจำกัดฐานข้อมูล',
    apiMessage: 'ระบบอยู่ในโหมดบำรุงรักษาชั่วคราวเพื่อปกป้องขีดจำกัดฐานข้อมูล โปรดลองใหม่อีกครั้งในอีกสักครู่',
  },
  vi: {
    title: 'Bảo Trì Bảo Vệ Hệ Thống | Universal Mall',
    heading: 'Hệ Thống Đang Bảo Trì Tạm Thời',
    bodyPrimary:
      'Hệ thống đang tạm ngưng truy cập cơ sở dữ liệu tự động để đảm bảo an toàn vận hành và hạn mức máy chủ. Trang quản trị vẫn hoạt động bình thường.',
    bodySecondary:
      'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.',
    apiError: 'Hệ thống đang tạm bảo trì để bảo vệ hạn mức cơ sở dữ liệu.',
    apiMessage: 'Hệ thống đang tạm bảo trì để bảo vệ hạn mức cơ sở dữ liệu. Vui lòng thử lại sau ít phút.',
  },
  lo: {
    title: 'ປິດປັບປຸງຊົ່ວຄາວເພື່ອປົກປ້ອງລະບົບ | Universal Mall',
    heading: 'ໂໝດບຳລຸງຮັກສາຊົ່ວຄາວ',
    bodyPrimary:
      'ລະບົບໄດ້ຢຸດການເຂົ້າເຖິງຖານຂໍ້ມູນຊົ່ວຄາວໂດຍອັດຕະໂນມັດເພື່ອຮັກສາຄວາມປອດໄພ ແລະ ຂີດຈຳກັດເຊີບເວີ. ໜ້າຜູ້ດູແລຍັງໃຊ້ງານໄດ້ປົກກະຕິ, ກະລຸນາລອງໃໝ່ໃນອີກສອງສາມນາທີ.',
    bodySecondary:
      'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.',
    apiError: 'ລະບົບກຳລັງຢູ່ໃນໂໝດບຳລຸງຮັກສາຊົ່ວຄາວເພື່ອປົກປ້ອງຂີດຈຳກັດຖານຂໍ້ມູນ.',
    apiMessage: 'ລະບົບກຳລັງຢູ່ໃນໂໝດບຳລຸງຮັກສາຊົ່ວຄາວເພື່ອປົກປ້ອງຂີດຈຳກັດຖານຂໍ້ມູນ. ກະລຸນາລອງໃໝ່ໃນໄວໆນີ້.',
  },
  ru: {
    title: 'Временное техническое обслуживание | Universal Mall',
    heading: 'Временное обслуживание системы',
    bodyPrimary:
      'Доступ к базе данных временно приостановлен автоматической защитой квоты. Панель администратора остаётся доступной; повторите попытку через несколько минут.',
    bodySecondary:
      'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.',
    apiError: 'Сервис временно находится на обслуживании для защиты лимита базы данных.',
    apiMessage: 'Сервис временно находится на обслуживании для защиты лимита базы данных. Попробуйте позже.',
  },
};

export function buildKillSwitch503LocalizedCopy(langInput: string): KillSwitchLocalizedCopy {
  const lang = normalizeSsrLang(langInput);
  return {
    htmlLang: lang,
    ...KILL_SWITCH_503_COPY[lang],
    apiMessageEn: KILL_SWITCH_503_COPY.en.apiMessage,
  };
}

const RATE_LIMIT_429_COPY: Record<ActiveSsrLang, string> = {
  en: 'Too many requests. Please slow down and try again shortly.',
  zh: '请求过于频繁，请稍后再试。',
  th: 'ส่งคำขอถี่เกินไป โปรดรอสักครู่แล้วลองใหม่อีกครั้ง',
  vi: 'Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít giây.',
  lo: 'ທ່ານສົ່ງຄຳຂໍໄວເກີນໄປ. ກະລຸນາລອງໃໝ່ໃນອີກບໍ່ເທົ່າໃດວິນາທີ.',
  ru: 'Слишком много запросов. Пожалуйста, повторите попытку через несколько секунд.',
};

export function buildRateLimit429LocalizedCopy(langInput: string): {
  lang: ActiveSsrLang;
  message: string;
  messageEn: string;
} {
  const lang = normalizeSsrLang(langInput);
  return {
    lang,
    message: RATE_LIMIT_429_COPY[lang],
    messageEn: RATE_LIMIT_429_COPY.en,
  };
}
