export declare const MIGRATION_0073_ID: '0073_purge_unverified_sepay_and_orphan_carts';

export interface DisconnectedSepayConfig {
  bankName: string;
  accountNumber: string;
  bankAccount: string;
  accountHolder: string;
  apiKey: string;
  paymentPrefix: string;
  qrTemplate: string;
  isActive: boolean;
  isConnected: boolean;
  hasApiKey: boolean;
  webhookSecretSet: boolean;
  autoConfirm: boolean;
  minQrAmount: number;
  qrOrderExpiryMinutes: number;
  autoCreditCoreRatio: number;
  webhookUrl: string;
}

export declare const DISCONNECTED_SEPAY_CONFIG_OBJECT: DisconnectedSepayConfig;
export declare const DISCONNECTED_SEPAY_JSON: string;

export declare function buildMigration0073Statements(tableSet?: Set<string> | null): string[];
