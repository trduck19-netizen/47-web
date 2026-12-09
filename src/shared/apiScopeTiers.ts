/**
 * §4(l) post-55979bb: 3-tier security classification of admin API scopes, shown as visible
 * `Tier-0` / `Tier-1` / `Tier-2` chips in `src/admin/modules/ApiKeysModule.tsx`.
 *
 * - Tier-0: super-admin-only scopes, SSOT `TIER0_RESTRICTED_SCOPES` (also enforced server-side).
 * - Tier-1: finance / wallet / settlement / escrow / disputes / member PII / sensitive operations.
 * - Tier-2: content, read-only and routine catalogue/ops scopes.
 *
 * Pure module (no React) so the regression suite can import it under `npx tsx`.
 */
import { TIER0_RESTRICTED_SCOPES } from './tier0Scopes';

export type ScopeSecurityTier = 'TIER_0' | 'TIER_1' | 'TIER_2';

export const TIER1_SENSITIVE_SCOPE_LIST = [
  'WALLET_MANAGE',
  'ESCROW_MANAGE',
  'MARKETPLACE_FINANCE_MANAGE',
  'ORDERS_FULL',
  'ORDERS_DISPUTES_MANAGE',
  'MARKETPLACE_DISPUTES_MANAGE',
  'PEER_MARKET_MANAGE',
  'PEER_MARKET_DISPUTES_MANAGE',
  'MEMBERS_FULL',
  'SCAM_RISK_MANAGE',
  'SUPPLIER_CONNECTORS_FULL',
  'SUPPLIER_FULFILLMENT_MANAGE',
  'INTERSHOP_AFFILIATE_MANAGE',
  'SPONSORED_SLOTS_MANAGE',
  'VOUCHERS_MANAGE',
  'ADMIN_SELLER_VOUCHERS_MANAGE',
  'FIRST_PURCHASE_MANAGE',
  'ESCALATING_MANAGE',
  'MARKETPLACE_MANAGE',
  'PLATFORM_LEADS_FULL',
  'MESSAGES_MANAGE',
  'SHIPPING_FULL',
  'SYNC_FULL',
  'AI_AUTOMATION_MANAGE',
  'TELEGRAM_FULL',
  'DIGITAL_FEATURES_MANAGE',
  'DEAL_HUNTER_MANAGE',
  'BUNDLE_COMMERCE_OPS',
  'BUNDLE_MARKETPLACE_MOD',
  'BUNDLE_FULL_OPERATIONS',
] as const;

export const TIER1_SENSITIVE_SCOPES: ReadonlySet<string> = new Set<string>(TIER1_SENSITIVE_SCOPE_LIST);

export function getScopeSecurityTier(scopeId: string | null | undefined): ScopeSecurityTier {
  const id = String(scopeId || '').toUpperCase().trim();
  if (TIER0_RESTRICTED_SCOPES.has(id)) return 'TIER_0';
  if (TIER1_SENSITIVE_SCOPES.has(id)) return 'TIER_1';
  return 'TIER_2';
}

/** Highest (most sensitive) tier among a key's scopes; empty → TIER_2. */
export function getHighestScopeTier(scopes: ReadonlyArray<string>): ScopeSecurityTier {
  let best: ScopeSecurityTier = 'TIER_2';
  for (const s of scopes) {
    const tier = getScopeSecurityTier(s);
    if (tier === 'TIER_0') return 'TIER_0';
    if (tier === 'TIER_1') best = 'TIER_1';
  }
  return best;
}

export const SCOPE_TIER_LABEL: Record<ScopeSecurityTier, string> = {
  TIER_0: 'Tier-0',
  TIER_1: 'Tier-1',
  TIER_2: 'Tier-2',
};

/** Explicit light/dark Tailwind classes (rose / amber / emerald) for compact chips. */
export const SCOPE_TIER_CHIP_CLASS: Record<ScopeSecurityTier, string> = {
  TIER_0:
    'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/40',
  TIER_1:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40',
  TIER_2:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40',
};
