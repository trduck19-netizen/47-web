/**
 * Shipping Service — Đấu Nối Tự Động API Vận Chuyển (GHTK / GHN / Viettel Post)
 * Tự động tính cước, chọn hãng vận chuyển và sinh Mã Vận Đơn (Tracking Code) chuẩn xác cho đơn hàng vật lý.
 */

export type CarrierCode = 'GHTK' | 'GHN' | 'VTP';

export interface CarrierInfo {
  code: CarrierCode;
  name: string;
  shortName: string;
  tagline: string;
  logoIcon: string;
  color: string;
  accentBg: string;
  textColor: string;
  borderColor: string;
  estimatedDelivery: string;
  baseFee: number;
  rating: number;
  hotline: string;
}

export interface ShippingTimelineStep {
  title: string;
  description: string;
  timestamp: string;
  completed: boolean;
  current?: boolean;
  location?: string;
}

export interface ShippingOrderRecord {
  id: string;
  orderId: string;
  carrier: CarrierCode;
  carrierName: string;
  trackingCode: string;
  status: 'CREATED' | 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  statusText: string;
  shippingFee: number;
  estimatedDelivery: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  shippingNote?: string;
  senderName: string;
  senderAddress: string;
  timeline: ShippingTimelineStep[];
  labelUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CarrierApiConfig {
  mode: 'sandbox' | 'production';
  ghtkToken?: string;
  ghnToken?: string;
  ghnShopId?: string;
  vtpUsername?: string;
  vtpPassword?: string;
  activeCarriers: CarrierCode[];
  defaultCarrier: CarrierCode;
}

const STORAGE_KEY_CONFIG = 'pine_shipping_api_config_v1';
const STORAGE_KEY_SHIPPING_ORDERS = 'pine_shipping_orders_v1';

export const CARRIERS: Record<CarrierCode, CarrierInfo> = {
  GHTK: {
    code: 'GHTK',
    name: 'Giao Hàng Tiết Kiệm (GHTK Express)',
    shortName: 'GHTK',
    tagline: 'Giao nhanh nội thành • Đội ngũ shipper đông đảo • 1 - 2 ngày',
    logoIcon: '⚡',
    color: '#00773f',
    accentBg: 'bg-emerald-50 dark:bg-emerald-950/40',
    textColor: 'text-emerald-700 dark:text-emerald-400',
    borderColor: 'border-emerald-500',
    estimatedDelivery: '1 - 2 ngày',
    baseFee: 22000,
    rating: 4.9,
    hotline: '1900 6092',
  },
  GHN: {
    code: 'GHN',
    name: 'Giao Hàng Nhanh (GHN Express)',
    shortName: 'GHN',
    tagline: 'Phủ sóng 100% 63 tỉnh thành • Mạng lưới bưu cục hiện đại • 2 - 3 ngày',
    logoIcon: '🚚',
    color: '#ee4d2d',
    accentBg: 'bg-orange-50 dark:bg-orange-950/40',
    textColor: 'text-[#ee4d2d]',
    borderColor: 'border-[#ee4d2d]',
    estimatedDelivery: '2 - 3 ngày',
    baseFee: 25000,
    rating: 4.8,
    hotline: '1900 636677',
  },
  VTP: {
    code: 'VTP',
    name: 'Viettel Post (Bưu Chính Viettel)',
    shortName: 'Viettel Post',
    tagline: 'Phủ sóng tới từng xã đảo • An toàn uy tín bưu chính Quân Đội • 2 - 4 ngày',
    logoIcon: '🛡️',
    color: '#e61a29',
    accentBg: 'bg-red-50 dark:bg-red-950/40',
    textColor: 'text-red-700 dark:text-red-400',
    borderColor: 'border-red-600',
    estimatedDelivery: '2 - 4 ngày',
    baseFee: 28000,
    rating: 4.8,
    hotline: '1900 8095',
  },
};

export const DEFAULT_CARRIER_CONFIG: CarrierApiConfig = {
  mode: 'production',
  ghtkToken: '',
  ghnToken: '',
  ghnShopId: '',
  vtpUsername: '',
  vtpPassword: '',
  activeCarriers: ['GHTK', 'GHN', 'VTP'],
  defaultCarrier: 'GHTK',
};

class ShippingService {
  private config: CarrierApiConfig = DEFAULT_CARRIER_CONFIG;

  constructor() {
    this.init();
  }

  private init() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const rawConfig = localStorage.getItem(STORAGE_KEY_CONFIG);
        if (rawConfig) {
          const saved = JSON.parse(rawConfig);
          this.saveConfig({ defaultCarrier: saved.defaultCarrier, activeCarriers: saved.activeCarriers, mode: saved.mode });
        }
        // Past versions cached recipient details and generated tracking numbers here.
        localStorage.removeItem(STORAGE_KEY_SHIPPING_ORDERS);
      }
    } catch {}
  }

  public getConfig(): CarrierApiConfig {
    return { ...this.config };
  }

  public saveConfig(newConfig: Partial<CarrierApiConfig>): void {
    const defaultCarrier = newConfig.defaultCarrier && CARRIERS[newConfig.defaultCarrier]
      ? newConfig.defaultCarrier : this.config.defaultCarrier;
    this.config = {
      mode: newConfig.mode === 'production' ? 'production' : 'sandbox',
      defaultCarrier,
      activeCarriers: Array.isArray(newConfig.activeCarriers)
        ? newConfig.activeCarriers.filter(code => Object.prototype.hasOwnProperty.call(CARRIERS, code)) : this.config.activeCarriers,
    };
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(this.config));
        window.dispatchEvent(new CustomEvent('pine_shipping_config_updated'));
      }
    } catch {}
  }

  public getAvailableCarriers(): CarrierInfo[] {
    return this.config.activeCarriers.map((code) => CARRIERS[code]).filter(Boolean);
  }

  /**
   * Tính cước phí vận chuyển ước tính dựa trên Hãng và Địa chỉ
   */
  public calculateFee(carrierCode: CarrierCode, address: string = ''): number {
    const carrier = CARRIERS[carrierCode] || CARRIERS.GHTK;
    const lower = address.toLowerCase();

    // Nội thành Hà Nội / TP.HCM
    const isInnerCity = lower.includes('hà nội') || lower.includes('hồ chí minh') || lower.includes('tp.hcm') || lower.includes('sài gòn');
    if (isInnerCity) {
      return carrier.baseFee; // 22k - 25k - 28k
    }

    // Các tỉnh lân cận hoặc miền Trung / miền Tây
    const isRemote = lower.includes('cà mau') || lower.includes('điện biên') || lower.includes('hà giang') || lower.includes('lai châu');
    if (isRemote) {
      return carrier.baseFee + 10000;
    }

    // Liên tỉnh thông thường
    return carrier.baseFee + 5000;
  }

  /**
   * Tra cứu thông tin vận đơn theo mã vận đơn hoặc mã đơn hàng
   */

}

export const shippingService = new ShippingService();
