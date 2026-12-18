/**
 * Single Source of Truth (SSOT) for Tier-0 / Super-Admin-Only Restricted API Scopes.
 * Imported by BOTH backend (`functions/services/mission_service.ts`) and Admin UI (`src/admin/modules/ApiKeysModule.tsx`).
 *
 * Only SUPER_ADMIN, OWNER_MASTER, or an ADMIN_FULL / Master key may create, modify, rotate,
 * or delete API keys holding or requesting any of these 24 canonical + legacy-alias scopes.
 */
export const TIER0_RESTRICTED_SCOPE_LIST = [
  'ADMIN_FULL',
  'FULL',
  '*',
  'SUPER_ADMIN',
  'ALL',
  'API_KEYS_FULL',
  'SYSTEM_SETTINGS_FULL',
  'SYSTEM_SETTINGS_MANAGE',
  'SYSTEM_MAINTENANCE_MANAGE',
  'SYSTEM_READINESS_READ',
  'D1_GUARD_MANAGE',
  'WALLET_ADJUST_MANAGE',
  'SELLER_SEPAY_MANAGE',
  'SELLER_GATEWAYS_MANAGE',
  'SELLER_TELEGRAM_BOT_MANAGE',
  'SELLER_DISCORD_BOT_MANAGE',
  'DEAL_HUNTER_SETTLE',
  'CARRIER_API_MANAGE',
  'SECURITY_LOGS_FULL',
  'SECURITY_LOGS_VIEW',
  'AUTOMATION_CENTER_FULL',
  'TRUST_MANAGE',
  'TRUST_FULL',
  'MESSAGES_OVERSIGHT',
  'SEPAY_FULL',
  'BUNDLE_FINANCE_WALLET',
  'BUNDLE_FULL_OPERATIONS',
  'UNIVERSAL_MALL_FULL',
  'SYNC_FULL',
] as const;

export const TIER0_RESTRICTED_SCOPES: ReadonlySet<string> = new Set<string>(TIER0_RESTRICTED_SCOPE_LIST);
