import React, { useState, useEffect, useMemo } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import { TIER0_RESTRICTED_SCOPES } from '../../shared/tier0Scopes';
import {
  getScopeSecurityTier,
  getHighestScopeTier,
  SCOPE_TIER_LABEL,
  SCOPE_TIER_CHIP_CLASS,
  type ScopeSecurityTier,
} from '../../shared/apiScopeTiers';
import {
  Table,
  LayoutGrid,
  KeyRound,
  Key,
  Shield,
  ShieldCheck,
  Copy,
  Check,
  Plus,
  Trash2,
  Power,
  AlertTriangle,
  Code2,
  BookOpen,
  RefreshCw,
  Terminal,
  CheckCircle2,
  Clock,
  Newspaper,
  Zap,
  Search,
  Layers,
  Sparkles,
  X,
  Hourglass,
  Gamepad2,
  Gift,
  ShoppingBag,
  Users,
  SlidersHorizontal,
  Bot,
  Settings,
  Send,
  Coins,
  CreditCard,
  TrendingUp,
  FileText,
  Tag,
  Wrench,
  Inbox,
  Store,
  BarChart3,
  Boxes,
  Megaphone,
  Globe,
  Mail,
  Star,
  ShieldAlert,
  Truck,
  Ticket,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { getActiveBrandIdentity } from '../../utils/brandRuntime';

export type ApiKeyScope =
  | 'TELEGRAM_NOTIFY'
  | 'TELEGRAM_FULL'
  | 'NEWS_FULL'
  | 'EVENTS_FULL'
  | 'GAME_ICONS_FULL'
  | 'MISSIONS_FULL'
  | 'MISSIONS_REVIEW'
  | 'GAMES_FULL'
  | 'GAMES_MANAGE'
  | 'GIVEAWAYS_FULL'
  | 'EVENT_SCHEDULER_FULL'
  | 'STORE_FULL'
  | 'MARKETPLACE_MANAGE'
  | 'MARKETPLACE_FINANCE_MANAGE'
  | 'MARKETPLACE_RATINGS_MANAGE'
  | 'MARKETPLACE_DISPUTES_MANAGE'
  | 'TRUST_MANAGE'
  | 'FIRST_PURCHASE_MANAGE'
  | 'ESCALATING_MANAGE'
  | 'MEMBERS_FULL'
  | 'SHIPPING_MANAGE'
  | 'SHIPPING_FULL'
  | 'CARRIER_API_MANAGE'
  | 'VOUCHERS_MANAGE'
  | 'PRODUCTS_FULL'
  | 'CATEGORIES_FULL'
  | 'PLATFORM_LEADS_FULL'
  | 'UNIVERSAL_MALL_FULL'
  | 'WALLET_MANAGE'
  | 'ORDERS_FULL'
  | 'SEPAY_FULL'
  | 'FREE_CODES_FULL'
  | 'SUBMISSIONS_FULL'
  | 'CONTENT_FULL'
  | 'UTILITIES_FULL'
  | 'GROWTH_FULL'
  | 'DASHBOARD_STATS_FULL'
  | 'INVENTORY_ITEMS_MANAGE'
  | 'MARKETING_FULL'
  | 'CRAWLER_MANAGE'
  | 'NOTIFICATIONS_FULL'
  | 'SECURITY_LOGS_FULL'
  | 'SYSTEM_SETTINGS_FULL'
  | 'HOMEPAGE_SECTIONS_MANAGE'
  | 'BRAND_MANAGE'
  | 'AUTOMATION_CENTER_FULL'
  | 'SUPPLIER_CONNECTORS_FULL'
  | 'SUPPLIER_FULFILLMENT_MANAGE'
  | 'INTERSHOP_AFFILIATE_MANAGE'
  | 'SELLER_SEPAY_MANAGE'
  | 'SELLER_GATEWAYS_MANAGE'
  | 'SELLER_TELEGRAM_BOT_MANAGE'
  | 'SELLER_DISCORD_BOT_MANAGE'
  | 'SELLER_SOURCING_BOT_MANAGE'
  | 'SELLER_MEDIA_MANAGE'
  | 'SELLER_VOUCHERS_MANAGE'
  | 'ADMIN_SELLER_VOUCHERS_MANAGE'
  | 'MESSAGES_MANAGE'
  | 'MESSAGES_OVERSIGHT'
  | 'AI_AUTOMATION_MANAGE'
  | 'SCAM_RISK_MANAGE'
  | 'PEER_MARKET_MANAGE'
  | 'PEER_MARKET_DISPUTES_MANAGE'
  | 'SPONSORED_SLOTS_MANAGE'
  | 'DIGITAL_FEATURES_READ'
  | 'DIGITAL_FEATURES_MANAGE'
  | 'DEAL_HUNTER_MANAGE'
  | 'DEAL_HUNTER_SETTLE'
  | 'REVIEWS_MANAGE'
  | 'ORDERS_DISPUTES_MANAGE'
  | 'ESCROW_MANAGE'
  | 'MARKETING_AUDIT_READ'
  | 'TRANSLATIONS_MANAGE'
  | 'FLOATING_NOTIFICATIONS_MANAGE'
  | 'HOMEPAGE_SECTIONS_READ'
  | 'SYSTEM_SETTINGS_READ'
  | 'SYSTEM_DIAGNOSTICS_READ'
  | 'SYSTEM_MAINTENANCE_MANAGE'
  | 'D1_GUARD_MANAGE'
  | 'WALLET_ADJUST_MANAGE'
  | 'UPCOMING_GAMES_FULL'
  | 'BUNDLE_CONTENT_SEO'
  | 'BUNDLE_COMMERCE_OPS'
  | 'BUNDLE_MARKETPLACE_MOD'
  | 'BUNDLE_FINANCE_WALLET'
  | 'BUNDLE_GROWTH_CRM'
  | 'BUNDLE_FULL_OPERATIONS'
  | 'SYNC_FULL' 
  | 'API_KEYS_FULL'
  | 'HISTORY_FULL'
  | 'ADMIN_FULL'
  | string;

export interface RoleBundlePreset {
  id: string;
  labelKey: string;
  isTier0?: boolean;
  scopes: string[];
}

export const ADMIN_ROLE_BUNDLES_UI: RoleBundlePreset[] = [
  {
    id: 'BUNDLE_CONTENT_SEO',
    labelKey: 'apiKeys.bundleContentSeo',
    scopes: [
      'BUNDLE_CONTENT_SEO',
      'GAMES_FULL',
      'GAME_ICONS_FULL',
      'UPCOMING_GAMES_FULL',
      'FREE_CODES_FULL',
      'SUBMISSIONS_FULL',
      'NEWS_FULL',
      'EVENTS_FULL',
      'CONTENT_FULL',
      'TRANSLATIONS_MANAGE',
      'HOMEPAGE_SECTIONS_READ',
      'HOMEPAGE_SECTIONS_MANAGE',
      'FLOATING_NOTIFICATIONS_MANAGE',
      'CRAWLER_MANAGE',
      'EVENT_SCHEDULER_FULL',
      'GIVEAWAYS_FULL',
    ],
  },
  {
    id: 'BUNDLE_COMMERCE_OPS',
    labelKey: 'apiKeys.bundleCommerceOps',
    scopes: [
      'BUNDLE_COMMERCE_OPS',
      'STORE_FULL',
      'PRODUCTS_FULL',
      'CATEGORIES_FULL',
      'INVENTORY_ITEMS_MANAGE',
      'UTILITIES_FULL',
      'ORDERS_FULL',
      'ORDERS_DISPUTES_MANAGE',
      'SHIPPING_FULL',
      'VOUCHERS_MANAGE',
      'ADMIN_SELLER_VOUCHERS_MANAGE',
      'FIRST_PURCHASE_MANAGE',
      'ESCALATING_MANAGE',
      'REVIEWS_MANAGE',
      'DEAL_HUNTER_MANAGE',
    ],
  },
  {
    id: 'BUNDLE_MARKETPLACE_MOD',
    labelKey: 'apiKeys.bundleMarketplaceMod',
    scopes: [
      'BUNDLE_MARKETPLACE_MOD',
      'MARKETPLACE_MANAGE',
      'MARKETPLACE_DISPUTES_MANAGE',
      'MARKETPLACE_RATINGS_MANAGE',
      'SCAM_RISK_MANAGE',
      'INTERSHOP_AFFILIATE_MANAGE',
      'PEER_MARKET_MANAGE',
      'PEER_MARKET_DISPUTES_MANAGE',
      'SPONSORED_SLOTS_MANAGE',
      'DIGITAL_FEATURES_READ',
      'DIGITAL_FEATURES_MANAGE',
      'DEAL_HUNTER_MANAGE',
      'MESSAGES_MANAGE',
    ],
  },
  {
    id: 'BUNDLE_FINANCE_WALLET',
    labelKey: 'apiKeys.bundleFinanceWallet',
    isTier0: true,
    scopes: [
      'BUNDLE_FINANCE_WALLET',
      'WALLET_MANAGE',
      'WALLET_ADJUST_MANAGE',
      'SEPAY_FULL',
      'MARKETPLACE_FINANCE_MANAGE',
      'ESCROW_MANAGE',
      'SELLER_SEPAY_MANAGE',
      'SELLER_GATEWAYS_MANAGE',
      'DASHBOARD_STATS_FULL',
    ],
  },
  {
    id: 'BUNDLE_GROWTH_CRM',
    labelKey: 'apiKeys.bundleGrowthCrm',
    scopes: [
      'BUNDLE_GROWTH_CRM',
      'MEMBERS_FULL',
      'MISSIONS_FULL',
      'MISSIONS_REVIEW',
      'GROWTH_FULL',
      'MARKETING_FULL',
      'MARKETING_AUDIT_READ',
      'NOTIFICATIONS_FULL',
      'TELEGRAM_FULL',
      'TELEGRAM_NOTIFY',
      'PLATFORM_LEADS_FULL',
      'AI_AUTOMATION_MANAGE',
      'SUPPLIER_CONNECTORS_FULL',
      'SUPPLIER_FULFILLMENT_MANAGE',
    ],
  },
  {
    id: 'BUNDLE_FULL_OPERATIONS',
    labelKey: 'apiKeys.bundleFullOps',
    scopes: ['BUNDLE_FULL_OPERATIONS'],
  },
];

export interface ScopeOption {
  id: string;
  name: string;
  category: string;
  description: string;
  color: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  icon: any;
}

export const ALL_API_SCOPES: ScopeOption[] = [
  {
    id: 'DEAL_HUNTER_MANAGE',
    name: 'admApiExt.akScope_DEAL_HUNTER_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_DEAL_HUNTER_MANAGE_desc',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Sparkles,
  },
  {
    id: 'DEAL_HUNTER_SETTLE',
    name: 'admApiExt.akScope_DEAL_HUNTER_SETTLE_name',
    category: 'admApiExt.akCat_finance',
    description: 'admApiExt.akScope_DEAL_HUNTER_SETTLE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Coins,
  },
  {
    id: 'DIGITAL_FEATURES_READ',
    name: 'admApiExt.akScope_DIGITAL_FEATURES_READ_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_DIGITAL_FEATURES_READ_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: Shield,
  },
  {
    id: 'DIGITAL_FEATURES_MANAGE',
    name: 'admApiExt.akScope_DIGITAL_FEATURES_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_DIGITAL_FEATURES_MANAGE_desc',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: Zap,
  },
  {
    id: 'SPONSORED_SLOTS_MANAGE',
    name: 'admApiExt.akScope_SPONSORED_SLOTS_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SPONSORED_SLOTS_MANAGE_desc',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Sparkles,
  },
  {
    id: 'PEER_MARKET_MANAGE',
    name: 'admApiExt.akScope_PEER_MARKET_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_PEER_MARKET_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'PEER_MARKET_DISPUTES_MANAGE',
    name: 'admApiExt.akScope_PEER_MARKET_DISPUTES_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_PEER_MARKET_DISPUTES_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SCAM_RISK_MANAGE',
    name: 'admApiExt.akScope_SCAM_RISK_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SCAM_RISK_MANAGE_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'AI_AUTOMATION_MANAGE',
    name: 'admApiExt.akScope_AI_AUTOMATION_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_AI_AUTOMATION_MANAGE_desc',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: Sparkles,
  },
  {
    id: 'MESSAGES_OVERSIGHT',
    name: 'admApiExt.akScope_MESSAGES_OVERSIGHT_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_MESSAGES_OVERSIGHT_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'MESSAGES_MANAGE',
    name: 'admApiExt.akScope_MESSAGES_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_MESSAGES_MANAGE_desc',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Send,
  },
  {
    id: 'SELLER_GATEWAYS_MANAGE',
    name: 'admApiExt.akScope_SELLER_GATEWAYS_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SELLER_GATEWAYS_MANAGE_desc',
    color: 'fuchsia',
    badgeBg: 'bg-fuchsia-500/10',
    badgeText: 'text-fuchsia-500',
    badgeBorder: 'border-fuchsia-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SELLER_SEPAY_MANAGE',
    name: 'admApiExt.akScope_SELLER_SEPAY_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SELLER_SEPAY_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SELLER_TELEGRAM_BOT_MANAGE',
    name: 'admApiExt.akScope_SELLER_TELEGRAM_BOT_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SELLER_TELEGRAM_BOT_MANAGE_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SELLER_DISCORD_BOT_MANAGE',
    name: 'admApiExt.akScope_SELLER_DISCORD_BOT_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SELLER_DISCORD_BOT_MANAGE_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SELLER_SOURCING_BOT_MANAGE',
    name: 'admApiExt.akScope_SELLER_SOURCING_BOT_MANAGE_name',
    category: 'admApiExt.akCat_marketplace',
    description: 'admApiExt.akScope_SELLER_SOURCING_BOT_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-600 dark:text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: Boxes,
  },
  {
    id: 'AUTOMATION_CENTER_FULL',
    name: 'admApiExt.akScope_AUTOMATION_CENTER_FULL_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_AUTOMATION_CENTER_FULL_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Boxes,
  },
  {
    id: 'SUPPLIER_CONNECTORS_FULL',
    name: 'admApiExt.akScope_SUPPLIER_CONNECTORS_FULL_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_SUPPLIER_CONNECTORS_FULL_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Boxes,
  },
  {
    id: 'SUPPLIER_FULFILLMENT_MANAGE',
    name: 'admApiExt.akScope_SUPPLIER_FULFILLMENT_MANAGE_name',
    category: 'admApiExt.akCat_integrations',
    description: 'admApiExt.akScope_SUPPLIER_FULFILLMENT_MANAGE_desc',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-500',
    badgeBorder: 'border-teal-500/20',
    icon: Send,
  },
  {
    id: 'INTERSHOP_AFFILIATE_MANAGE',
    name: 'admApiExt.akScope_INTERSHOP_AFFILIATE_MANAGE_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_INTERSHOP_AFFILIATE_MANAGE_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Boxes,
  },
  {
    id: 'TELEGRAM_NOTIFY',
    name: 'admApiExt.akScope_TELEGRAM_NOTIFY_name',
    category: 'admApiExt.akCat_integrations',
    description: 'admApiExt.akScope_TELEGRAM_NOTIFY_desc',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Send,
  },
  {
    id: 'TELEGRAM_FULL',
    name: 'admApiExt.akScope_TELEGRAM_FULL_name',
    category: 'admApiExt.akCat_integrations',
    description: 'admApiExt.akScope_TELEGRAM_FULL_desc',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-500',
    badgeBorder: 'border-cyan-500/20',
    icon: Send,
  },
  {
    id: 'NEWS_FULL',
    name: 'admApiExt.akScope_NEWS_FULL_name',
    category: 'admApiExt.akCat_content',
    description: 'admApiExt.akScope_NEWS_FULL_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Newspaper,
  },
  {
    id: 'EVENTS_FULL',
    name: 'admApiExt.akScope_EVENTS_FULL_name',
    category: 'admApiExt.akCat_content',
    description: 'admApiExt.akScope_EVENTS_FULL_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Zap,
  },
  {
    id: 'GAME_ICONS_FULL',
    name: 'admApiExt.akScope_GAME_ICONS_FULL_name',
    category: 'admApiExt.akCat_data',
    description: 'admApiExt.akScope_GAME_ICONS_FULL_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: Sparkles,
  },
  {
    id: 'MISSIONS_FULL',
    name: 'admApiExt.akScope_MISSIONS_FULL_name',
    category: 'admApiExt.akCat_operations',
    description: 'admApiExt.akScope_MISSIONS_FULL_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Layers,
  },
  {
    id: 'MISSIONS_REVIEW',
    name: 'admApiExt.akScope_MISSIONS_REVIEW_name',
    category: 'admApiExt.akCat_aiAutomation',
    description: 'admApiExt.akScope_MISSIONS_REVIEW_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Bot,
  },
  {
    id: 'GAMES_FULL',
    name: 'admApiExt.akScope_GAMES_FULL_name',
    category: 'admApiExt.akCat_data',
    description: 'admApiExt.akScope_GAMES_FULL_desc',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-500',
    badgeBorder: 'border-teal-500/20',
    icon: Gamepad2,
  },
  {
    id: 'GAMES_MANAGE',
    name: 'admApiExt.akScope_GAMES_MANAGE_name',
    category: 'admApiExt.akCat_data',
    description: 'admApiExt.akScope_GAMES_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Gamepad2,
  },
  {
    id: 'GIVEAWAYS_FULL',
    name: 'admApiExt.akScope_GIVEAWAYS_FULL_name',
    category: 'admApiExt.akCat_operations',
    description: 'admApiExt.akScope_GIVEAWAYS_FULL_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Gift,
  },
  {
    id: 'EVENT_SCHEDULER_FULL',
    name: 'admApiExt.akScope_EVENT_SCHEDULER_FULL_name',
    category: 'admApiExt.akCat_operations',
    description: 'admApiExt.akScope_EVENT_SCHEDULER_FULL_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Clock,
  },
  {
    id: 'STORE_FULL',
    name: 'admApiExt.akScope_STORE_FULL_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_STORE_FULL_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-400',
    badgeBorder: 'border-purple-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'MARKETPLACE_MANAGE',
    name: 'admApiExt.akScope_MARKETPLACE_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_MARKETPLACE_MANAGE_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/20',
    icon: Store,
  },
  {
    id: 'TRUST_MANAGE',
    name: 'admApiExt.akScope_TRUST_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_TRUST_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'MARKETPLACE_FINANCE_MANAGE',
    name: 'admApiExt.akScope_MARKETPLACE_FINANCE_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_MARKETPLACE_FINANCE_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: Coins,
  },
  {
    id: 'MARKETPLACE_RATINGS_MANAGE',
    name: 'admApiExt.akScope_MARKETPLACE_RATINGS_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_MARKETPLACE_RATINGS_MANAGE_desc',
    color: 'yellow',
    badgeBg: 'bg-yellow-500/10',
    badgeText: 'text-yellow-400',
    badgeBorder: 'border-yellow-500/20',
    icon: Star,
  },
  {
    id: 'MARKETPLACE_DISPUTES_MANAGE',
    name: 'admApiExt.akScope_MARKETPLACE_DISPUTES_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_MARKETPLACE_DISPUTES_MANAGE_desc',
    color: 'red',
    badgeBg: 'bg-red-500/10',
    badgeText: 'text-red-400',
    badgeBorder: 'border-red-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'FIRST_PURCHASE_MANAGE',
    name: 'admApiExt.akScope_FIRST_PURCHASE_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_FIRST_PURCHASE_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-400',
    badgeBorder: 'border-rose-500/20',
    icon: Sparkles,
  },
  {
    id: 'ESCALATING_MANAGE',
    name: 'admApiExt.akScope_ESCALATING_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_ESCALATING_MANAGE_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/20',
    icon: SlidersHorizontal,
  },
  {
    id: 'MEMBERS_FULL',
    name: 'admApiExt.akScope_MEMBERS_FULL_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_MEMBERS_FULL_desc',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Users,
  },
  {
    id: 'WALLET_MANAGE',
    name: 'admApiExt.akScope_WALLET_MANAGE_name',
    category: 'admApiExt.akCat_financeWallet',
    description: 'admApiExt.akScope_WALLET_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: Coins,
  },
  {
    id: 'ORDERS_FULL',
    name: 'admApiExt.akScope_ORDERS_FULL_name',
    category: 'admApiExt.akCat_commerceInventory',
    description:
      'admApiExt.akScope_ORDERS_FULL_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'SEPAY_FULL',
    name: 'admApiExt.akScope_SEPAY_FULL_name',
    category: 'admApiExt.akCat_financeWallet',
    description: 'admApiExt.akScope_SEPAY_FULL_desc',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-400',
    badgeBorder: 'border-teal-500/20',
    icon: CreditCard,
  },
  {
    id: 'FREE_CODES_FULL',
    name: 'admApiExt.akScope_FREE_CODES_FULL_name',
    category: 'admApiExt.akCat_data',
    description: 'admApiExt.akScope_FREE_CODES_FULL_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-400',
    badgeBorder: 'border-indigo-500/20',
    icon: Tag,
  },
  {
    id: 'SUBMISSIONS_FULL',
    name: 'admApiExt.akScope_SUBMISSIONS_FULL_name',
    category: 'admApiExt.akCat_operations',
    description: 'admApiExt.akScope_SUBMISSIONS_FULL_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-400',
    badgeBorder: 'border-sky-500/20',
    icon: Inbox,
  },
  {
    id: 'CONTENT_FULL',
    name: 'admApiExt.akScope_CONTENT_FULL_name',
    category: 'admApiExt.akCat_content',
    description: 'admApiExt.akScope_CONTENT_FULL_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-400',
    badgeBorder: 'border-purple-500/20',
    icon: FileText,
  },
  {
    id: 'UTILITIES_FULL',
    name: 'admApiExt.akScope_UTILITIES_FULL_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_UTILITIES_FULL_desc',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-400',
    badgeBorder: 'border-cyan-500/20',
    icon: Wrench,
  },
  {
    id: 'GROWTH_FULL',
    name: 'admApiExt.akScope_GROWTH_FULL_name',
    category: 'admApiExt.akCat_operations',
    description: 'admApiExt.akScope_GROWTH_FULL_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: TrendingUp,
  },
  {
    id: 'DASHBOARD_STATS_FULL',
    name: 'admApiExt.akScope_DASHBOARD_STATS_FULL_name',
    category: 'admApiExt.akCat_analytics',
    description: 'admApiExt.akScope_DASHBOARD_STATS_FULL_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: BarChart3,
  },
  {
    id: 'INVENTORY_ITEMS_MANAGE',
    name: 'admApiExt.akScope_INVENTORY_ITEMS_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_INVENTORY_ITEMS_MANAGE_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-400',
    badgeBorder: 'border-purple-500/20',
    icon: Boxes,
  },
  {
    id: 'MARKETING_FULL',
    name: 'admApiExt.akScope_MARKETING_FULL_name',
    category: 'admApiExt.akCat_marketingFomo',
    description: 'admApiExt.akScope_MARKETING_FULL_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-400',
    badgeBorder: 'border-rose-500/20',
    icon: Megaphone,
  },
  {
    id: 'CRAWLER_MANAGE',
    name: 'admApiExt.akScope_CRAWLER_MANAGE_name',
    category: 'admApiExt.akCat_aiAutomation',
    description: 'admApiExt.akScope_CRAWLER_MANAGE_desc',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-400',
    badgeBorder: 'border-cyan-500/20',
    icon: Globe,
  },
  {
    id: 'NOTIFICATIONS_FULL',
    name: 'admApiExt.akScope_NOTIFICATIONS_FULL_name',
    category: 'admApiExt.akCat_notificationsEmail',
    description: 'admApiExt.akScope_NOTIFICATIONS_FULL_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-400',
    badgeBorder: 'border-indigo-500/20',
    icon: Mail,
  },
  {
    id: 'SECURITY_LOGS_FULL',
    name: 'admApiExt.akScope_SECURITY_LOGS_FULL_name',
    category: 'admApiExt.akCat_security',
    description: 'admApiExt.akScope_SECURITY_LOGS_FULL_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: ShieldCheck,
  },
  {
    id: 'SYSTEM_SETTINGS_FULL',
    name: 'admApiExt.akScope_SYSTEM_SETTINGS_FULL_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_SYSTEM_SETTINGS_FULL_desc',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Settings,
  },
  {
    id: 'HOMEPAGE_SECTIONS_MANAGE',
    name: 'admApiExt.akScope_HOMEPAGE_SECTIONS_MANAGE_name',
    category: 'admApiExt.akCat_ui',
    description: 'admApiExt.akScope_HOMEPAGE_SECTIONS_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: SlidersHorizontal,
  },
  {
    id: 'SYNC_FULL',
    name: 'admApiExt.akScope_SYNC_FULL_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_SYNC_FULL_desc',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: RefreshCw,
  },
  {
    id: 'HISTORY_FULL',
    name: 'admApiExt.akScope_HISTORY_FULL_name',
    category: 'admApiExt.akCat_operations',
    description: 'admApiExt.akScope_HISTORY_FULL_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Trash2,
  },
  {
    id: 'API_KEYS_FULL',
    name: 'admApiExt.akScope_API_KEYS_FULL_name',
    category: 'admApiExt.akCat_security',
    description: 'admApiExt.akScope_API_KEYS_FULL_desc',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: KeyRound,
  },
  {
    id: 'SHIPPING_MANAGE',
    name: 'admApiExt.akScope_SHIPPING_MANAGE_name',
    category: 'admApiExt.akCat_shipping',
    description: 'admApiExt.akScope_SHIPPING_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Truck,
  },
  {
    id: 'SHIPPING_FULL',
    name: 'admApiExt.akScope_SHIPPING_FULL_name',
    category: 'admApiExt.akCat_shipping',
    description: 'admApiExt.akScope_SHIPPING_FULL_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Truck,
  },
  {
    id: 'CARRIER_API_MANAGE',
    name: 'admApiExt.akScope_CARRIER_API_MANAGE_name',
    category: 'admApiExt.akCat_shipping',
    description: 'admApiExt.akScope_CARRIER_API_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'VOUCHERS_MANAGE',
    name: 'admApiExt.akScope_VOUCHERS_MANAGE_name',
    category: 'admApiExt.akCat_promotions',
    description: 'admApiExt.akScope_VOUCHERS_MANAGE_desc',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Ticket,
  },
  {
    id: 'PRODUCTS_FULL',
    name: 'admApiExt.akScope_PRODUCTS_FULL_name',
    category: 'admApiExt.akCat_products',
    description: 'admApiExt.akScope_PRODUCTS_FULL_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'CATEGORIES_FULL',
    name: 'admApiExt.akScope_CATEGORIES_FULL_name',
    category: 'admApiExt.akCat_products',
    description: 'admApiExt.akScope_CATEGORIES_FULL_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Layers,
  },
  {
    id: 'PLATFORM_LEADS_FULL',
    name: 'admApiExt.akScope_PLATFORM_LEADS_FULL_name',
    category: 'admApiExt.akCat_enterprise',
    description: 'admApiExt.akScope_PLATFORM_LEADS_FULL_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Globe,
  },
  {
    id: 'BRAND_MANAGE',
    name: 'admApiExt.akScope_BRAND_MANAGE_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_BRAND_MANAGE_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Sparkles,
  },
  {
    id: 'SELLER_MEDIA_MANAGE',
    name: 'admApiExt.akScope_SELLER_MEDIA_MANAGE_name',
    category: 'admApiExt.akCat_sellersPartners',
    description: 'admApiExt.akScope_SELLER_MEDIA_MANAGE_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'SELLER_VOUCHERS_MANAGE',
    name: 'admApiExt.akScope_SELLER_VOUCHERS_MANAGE_name',
    category: 'admApiExt.akCat_promotions',
    description: 'admApiExt.akScope_SELLER_VOUCHERS_MANAGE_desc',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Ticket,
  },
  {
    id: 'ADMIN_SELLER_VOUCHERS_MANAGE',
    name: 'admApiExt.akScope_ADMIN_SELLER_VOUCHERS_MANAGE_name',
    category: 'admApiExt.akCat_promotions',
    description: 'admApiExt.akScope_ADMIN_SELLER_VOUCHERS_MANAGE_desc',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Ticket,
  },
  {
    id: 'REVIEWS_MANAGE',
    name: 'admApiExt.akScope_REVIEWS_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_REVIEWS_MANAGE_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Star,
  },
  {
    id: 'ORDERS_DISPUTES_MANAGE',
    name: 'admApiExt.akScope_ORDERS_DISPUTES_MANAGE_name',
    category: 'admApiExt.akCat_commerceInventory',
    description: 'admApiExt.akScope_ORDERS_DISPUTES_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'ESCROW_MANAGE',
    name: 'admApiExt.akScope_ESCROW_MANAGE_name',
    category: 'admApiExt.akCat_financeWallet',
    description: 'admApiExt.akScope_ESCROW_MANAGE_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Coins,
  },
  {
    id: 'WALLET_ADJUST_MANAGE',
    name: 'admApiExt.akScope_WALLET_ADJUST_MANAGE_name',
    category: 'admApiExt.akCat_financeWallet',
    description: 'admApiExt.akScope_WALLET_ADJUST_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'MARKETING_AUDIT_READ',
    name: 'admApiExt.akScope_MARKETING_AUDIT_READ_name',
    category: 'admApiExt.akCat_marketingFomo',
    description: 'admApiExt.akScope_MARKETING_AUDIT_READ_desc',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-500',
    badgeBorder: 'border-cyan-500/20',
    icon: Megaphone,
  },
  {
    id: 'TRANSLATIONS_MANAGE',
    name: 'admApiExt.akScope_TRANSLATIONS_MANAGE_name',
    category: 'admApiExt.akCat_content',
    description: 'admApiExt.akScope_TRANSLATIONS_MANAGE_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: Globe,
  },
  {
    id: 'FLOATING_NOTIFICATIONS_MANAGE',
    name: 'admApiExt.akScope_FLOATING_NOTIFICATIONS_MANAGE_name',
    category: 'admApiExt.akCat_ui',
    description: 'admApiExt.akScope_FLOATING_NOTIFICATIONS_MANAGE_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Megaphone,
  },
  {
    id: 'HOMEPAGE_SECTIONS_READ',
    name: 'admApiExt.akScope_HOMEPAGE_SECTIONS_READ_name',
    category: 'admApiExt.akCat_ui',
    description: 'admApiExt.akScope_HOMEPAGE_SECTIONS_READ_desc',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-500',
    badgeBorder: 'border-teal-500/20',
    icon: SlidersHorizontal,
  },
  {
    id: 'SYSTEM_SETTINGS_READ',
    name: 'admApiExt.akScope_SYSTEM_SETTINGS_READ_name',
    category: 'admApiExt.akCat_system',
    description: 'admApiExt.akScope_SYSTEM_SETTINGS_READ_desc',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Settings,
  },
  {
    id: 'SYSTEM_DIAGNOSTICS_READ',
    name: 'admApiExt.akScope_SYSTEM_DIAGNOSTICS_READ_name',
    category: 'admApiExt.akCat_security',
    description: 'admApiExt.akScope_SYSTEM_DIAGNOSTICS_READ_desc',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-500',
    badgeBorder: 'border-cyan-500/20',
    icon: Terminal,
  },
  {
    id: 'SYSTEM_MAINTENANCE_MANAGE',
    name: 'admApiExt.akScope_SYSTEM_MAINTENANCE_MANAGE_name',
    category: 'admApiExt.akCat_security',
    description: 'admApiExt.akScope_SYSTEM_MAINTENANCE_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'D1_GUARD_MANAGE',
    name: 'admApiExt.akScope_D1_GUARD_MANAGE_name',
    category: 'admApiExt.akCat_security',
    description: 'admApiExt.akScope_D1_GUARD_MANAGE_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'UPCOMING_GAMES_FULL',
    name: 'admApiExt.akScope_UPCOMING_GAMES_FULL_name',
    category: 'admApiExt.akCat_data',
    description: 'admApiExt.akScope_UPCOMING_GAMES_FULL_desc',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Gamepad2,
  },
  {
    id: 'BUNDLE_CONTENT_SEO',
    name: 'admApiExt.akScope_BUNDLE_CONTENT_SEO_name',
    category: 'admApiExt.akCat_roleBundles',
    description: 'admApiExt.akScope_BUNDLE_CONTENT_SEO_desc',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Layers,
  },
  {
    id: 'BUNDLE_COMMERCE_OPS',
    name: 'admApiExt.akScope_BUNDLE_COMMERCE_OPS_name',
    category: 'admApiExt.akCat_roleBundles',
    description: 'admApiExt.akScope_BUNDLE_COMMERCE_OPS_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'BUNDLE_MARKETPLACE_MOD',
    name: 'admApiExt.akScope_BUNDLE_MARKETPLACE_MOD_name',
    category: 'admApiExt.akCat_roleBundles',
    description: 'admApiExt.akScope_BUNDLE_MARKETPLACE_MOD_desc',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: Store,
  },
  {
    id: 'BUNDLE_FINANCE_WALLET',
    name: 'admApiExt.akScope_BUNDLE_FINANCE_WALLET_name',
    category: 'admApiExt.akCat_roleBundles',
    description: 'admApiExt.akScope_BUNDLE_FINANCE_WALLET_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Coins,
  },
  {
    id: 'BUNDLE_GROWTH_CRM',
    name: 'admApiExt.akScope_BUNDLE_GROWTH_CRM_name',
    category: 'admApiExt.akCat_roleBundles',
    description: 'admApiExt.akScope_BUNDLE_GROWTH_CRM_desc',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: TrendingUp,
  },
  {
    id: 'BUNDLE_FULL_OPERATIONS',
    name: 'admApiExt.akScope_BUNDLE_FULL_OPERATIONS_name',
    category: 'admApiExt.akCat_roleBundles',
    description: 'admApiExt.akScope_BUNDLE_FULL_OPERATIONS_desc',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Sparkles,
  },
  {
    id: 'UNIVERSAL_MALL_FULL',
    name: 'admApiExt.akScope_UNIVERSAL_MALL_FULL_name',
    category: 'admApiExt.akCat_supreme',
    description: 'admApiExt.akScope_UNIVERSAL_MALL_FULL_desc',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Sparkles,
  },
  {
    id: 'ADMIN_FULL',
    name: 'admApiExt.akScope_ADMIN_FULL_name',
    category: 'admApiExt.akCat_supreme',
    description: 'admApiExt.akScope_ADMIN_FULL_desc',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Shield,
  },
];

export interface ManagedApiKey {
  id: string;
  key_name: string;
  key_prefix: string;
  raw_key?: string;
  scope: ApiKeyScope | string;
  description?: string;
  expires_at?: string;
  is_active: number;
  last_used_at?: string;
  created_at: string;
  is_master?: boolean;
  has_admin_generated_key?: boolean;
  has_cloudflare_env_key?: boolean;
}

interface ApiKeysModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const ApiKeysModule: React.FC<ApiKeysModuleProps> = ({ onShowToast }) => {
  const { t, language, formatDateTime } = useLanguage();
  const locale = getStorefrontLocaleTag(language);

  const [keys, setKeys] = useState<ManagedApiKey[]>([]);
  const [masterKey, setMasterKey] = useState<ManagedApiKey | null>(null);
  const [capabilities, setCapabilities] = useState<{
    canManageMasterKey: boolean;
    canCreateAdminFull: boolean;
    actorRole: string;
  }>({ canManageMasterKey: false, canCreateAdminFull: false, actorRole: 'ADMIN' });
  const selectableApiScopes = capabilities.canCreateAdminFull
    ? ALL_API_SCOPES
    : ALL_API_SCOPES.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s.id).toUpperCase().trim()));
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Modal Create state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'SINGLE' | 'MULTI'>('MULTI');
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScope, setNewKeyScope] = useState<ApiKeyScope>('NEWS_FULL');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>([
    'NEWS_FULL',
    'MISSIONS_FULL',
    'GAMES_FULL',
    'GIVEAWAYS_FULL',
    'SYNC_FULL',
  ]);
  const [newKeyDescription, setNewKeyDescription] = useState('');
  const [validityType, setValidityType] = useState<'30' | '90' | '365' | 'permanent' | 'custom'>('90');
  const [customExpiresAt, setCustomExpiresAt] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Modal Set Permissions state (Cài Đặt Phân Quyền Đa Năng)
  const [permissionModalKey, setPermissionModalKey] = useState<ManagedApiKey | null>(null);
  const [rotatingKeyId, setRotatingKeyId] = useState<string | null>(null);
  const [recentlyRotatedKeyId, setRecentlyRotatedKeyId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [modalScopeSearch, setModalScopeSearch] = useState<string>('');
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);

  // Modal Extend / Change Expiration
  const [extendingKey, setExtendingKey] = useState<ManagedApiKey | null>(null);
  const [extendDaysOption, setExtendDaysOption] = useState<number>(30);
  const [isExtending, setIsExtending] = useState(false);

  // Modal Newly Generated Key Reveal (Only once)
  const [generatedKeyResult, setGeneratedKeyResult] = useState<{
    key_name: string;
    raw_key: string;
    scope: ApiKeyScope;
    expires_at?: string;
  } | null>(null);

  // In-app Confirmation Modal (avoids window.confirm popup blocker / headless issues)
  const [confirmActionModal, setConfirmActionModal] = useState<{
    type: 'ROTATE_MASTER' | 'REVOKE_MASTER' | 'ROTATE_KEY' | 'DELETE_KEY';
    keyItem: ManagedApiKey;
  } | null>(null);
  const [isCreatingMaster, setIsCreatingMaster] = useState(false);
  const [isProcessingConfirm, setIsProcessingConfirm] = useState(false);

  // Escape-to-close in strict LIFO order across all 5 ApiKeys modals
  useModalEscape(Boolean(permissionModalKey), () => {
    if (!isSavingPermissions) setPermissionModalKey(null);
  });
  useModalEscape(isCreateModalOpen, () => {
    if (!isCreating) setIsCreateModalOpen(false);
  });
  useModalEscape(Boolean(extendingKey), () => {
    if (!isExtending) setExtendingKey(null);
  });
  useModalEscape(Boolean(generatedKeyResult), () => setGeneratedKeyResult(null));
  useModalEscape(Boolean(confirmActionModal), () => {
    if (!isProcessingConfirm) setConfirmActionModal(null);
  });

  // Active sub-tab
  const [activeTab, setActiveTab] = useState<'keys' | 'permissions' | 'docs'>('keys');
  const [scopeCatalogQuery, setScopeCatalogQuery] = useState<string>('');
  const [docCategory, setDocCategory] = useState<'universal' | 'remote' | 'store' | 'telegram' | 'news' | 'icons' | 'missions' | 'giveaways' | 'events' | 'games' | 'sync' | 'history'>('universal');

  const showToast = (msg: string, type: 'success' | 'error' | 'info' | 'warning' = 'success') => {
    if (onShowToast) {
      onShowToast(msg, '', type);
    }
  };

  const getAuthHeaders = (): Record<string, string> => {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      '';
    const syncKey =
      sessionStorage.getItem('pine_admin_sync_key') ||
      localStorage.getItem('pine_admin_sync_key') ||
      '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Sync-Key': syncKey,
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const loadApiKeys = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/api-keys', {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        setKeys(data.keys || []);
        if (data.master_key) {
          setMasterKey(data.master_key);
        }
        if (data.capabilities) {
          setCapabilities({
            canManageMasterKey: Boolean(data.capabilities.canManageMasterKey),
            canCreateAdminFull: Boolean(data.capabilities.canCreateAdminFull),
            actorRole: String(data.capabilities.actorRole || 'ADMIN'),
          });
        }
      } else {
        showToast(data.message || t('admApiExt.akErrLoadKeys'), 'error');
      }
    } catch (e: any) {
      showToast(t('admApiExt.akErrLoadKeysConn'), 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadApiKeys();
  }, []);

  const handleCopy = (text: string, id: string) => {
    if (!text) {
      showToast(t('admApiExt.akErrNoCopyValue'), 'error');
      return;
    }
    if (text.includes('•')) {
      showToast(t('apiKeys.maskedPrefixCopyHint'), 'info');
      return;
    }
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKeyId(id);
    showToast(t('admApiExt.akOkKeyCopied'), 'success');
    setTimeout(() => {
      setCopiedKeyId(null);
    }, 2000);
  };

  // Helper to parse scopes list from string
  const parseScopesList = (scopeStr?: string): string[] => {
    if (!scopeStr) return [];
    const upper = scopeStr.toUpperCase().trim();
    if (['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(upper)) {
      return ['ADMIN_FULL'];
    }
    return upper
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  // Helper to compute expiration ISO
  const computeExpirationIso = (): string => {
    if (validityType === 'permanent') return '';
    if (validityType === 'custom') return customExpiresAt;
    const days = parseInt(validityType, 10) || 30;
    return new Date(Date.now() + days * 86400000).toISOString();
  };

  // Handle Create API Key (Supports Single and Multi-Scope)
  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) {
      showToast(t('admApiExt.akErrKeyNameRequired'), 'error');
      return;
    }

    const expiresIso = computeExpirationIso();

    let finalPayload: any = {
      key_name: newKeyName.trim(),
      description: newKeyDescription.trim(),
      expires_at: expiresIso,
    };

    if (createMode === 'MULTI') {
      const effectiveNewScopes = capabilities.canCreateAdminFull
        ? newKeyScopes
        : newKeyScopes.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s).toUpperCase().trim()));
      if (effectiveNewScopes.length === 0) {
        showToast(t('admApiExt.akErrMultiScopeRequired'), 'error');
        return;
      }
      finalPayload.scopes = effectiveNewScopes;
    } else {
      // §4(o) post-55979bb: never silently downgrade a Tier-0 pick to NEWS_FULL — refuse explicitly.
      if (!capabilities.canCreateAdminFull && TIER0_RESTRICTED_SCOPES.has(String(newKeyScope).toUpperCase().trim())) {
        showToast(t('admApiExt.akErrTier0Refused', { scope: newKeyScope }), 'error');
        return;
      }
      finalPayload.scope = newKeyScope;
    }

    setIsCreating(true);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(finalPayload),
      });

      const data = await res.json();
      if (data.success && data.key) {
        showToast(t('admApiExt.akOkKeyCreated'), 'success');
        setGeneratedKeyResult({
          key_name: data.key.key_name,
          raw_key: data.key.raw_key,
          scope: data.key.scope,
          expires_at: data.key.expires_at,
        });
        setIsCreateModalOpen(false);
        setNewKeyName('');
        setNewKeyDescription('');
        setValidityType('90');
        loadApiKeys();
      } else {
        showToast(data.message || t('admApiExt.akErrCreateKey'), 'error');
      }
    } catch (e: any) {
      showToast(t('admApiExt.akErrCreateKeyServer'), 'error');
    } finally {
      setIsCreating(false);
    }
  };

  // Quick Preset Creators
  const handleQuickCreate = (
    scope: ApiKeyScope,
    defaultName: string,
    defaultValidity: '30' | '90' | '365' | 'permanent' = '90'
  ) => {
    setCreateMode('SINGLE');
    setNewKeyScope(scope);
    setNewKeyName(defaultName);
    setValidityType(defaultValidity);
    setIsCreateModalOpen(true);
  };

  // Generate or Rotate Master ADMIN_API_KEY directly on Spotlight 1 Card
  const executeGenerateMasterKey = async () => {
    setIsCreatingMaster(true);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          is_master: true,
          key_name: t('admApiExt.akDefaultMasterKeyName'),
          expires_at: '',
        }),
      });
      const data = await res.json();
      if (data.success && data.key) {
        setGeneratedKeyResult({
          key_name: data.key.key_name,
          raw_key: data.key.raw_key,
          scope: data.key.scope || 'ADMIN_FULL',
          expires_at: data.key.expires_at || '',
        });
        if (data.key.raw_key) {
          navigator.clipboard.writeText(data.key.raw_key).catch(() => {});
          setCopiedKeyId('newly_generated');
          setTimeout(() => setCopiedKeyId(null), 3000);
        }
        showToast(t('admApiExt.akOkMasterKeyCreated'), 'success');
        await loadApiKeys();
      } else {
        showToast(data.message || t('admApiExt.akErrMasterKeyCreate'), 'error');
      }
    } catch {
      showToast(t('admApiExt.akErrMasterKeyServer'), 'error');
    } finally {
      setIsCreatingMaster(false);
    }
  };

  const handleQuickCreateMulti = () => {
    setCreateMode('MULTI');
    setNewKeyName(t('admApiExt.akDefaultMultiKeyName'));
    setNewKeyScopes(['NEWS_FULL', 'MISSIONS_FULL', 'GAMES_FULL', 'GIVEAWAYS_FULL', 'SYNC_FULL']);
    setValidityType('90');
    setIsCreateModalOpen(true);
  };

  // Open Permission Modal for a key
  const handleOpenPermissionModal = (keyItem: ManagedApiKey) => {
    setPermissionModalKey(keyItem);
    const existing = parseScopesList(keyItem.scope);
    if (existing.includes('ADMIN_FULL')) {
      setSelectedScopes(selectableApiScopes.map((s) => s.id));
    } else {
      setSelectedScopes(
        capabilities.canCreateAdminFull
          ? existing
          : existing.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s).toUpperCase().trim()))
      );
    }
  };

  // Save Permissions Modal
  const handleSavePermissions = async () => {
    if (!permissionModalKey) return;

    const effectiveSelected = capabilities.canCreateAdminFull
      ? selectedScopes
      : selectedScopes.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s).toUpperCase().trim()));

    if (effectiveSelected.length === 0) {
      showToast(t('admApiExt.akErrAtLeastOneScope'), 'error');
      return;
    }

    setIsSavingPermissions(true);
    try {
      const hasAdminFull =
        capabilities.canCreateAdminFull &&
        (effectiveSelected.includes('ADMIN_FULL') || effectiveSelected.length === ALL_API_SCOPES.length);
      const scopesToSend = hasAdminFull ? ['ADMIN_FULL'] : effectiveSelected;

      const res = await fetch('/api/api-keys/set-permissions', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          key_id: permissionModalKey.id,
          scopes: scopesToSend,
        }),
      });

      const data = await res.json();
      if (data.success && data.key) {
        setKeys((prev) =>
          prev.map((k) =>
            k.id === permissionModalKey.id ? { ...k, scope: data.key.scope } : k
          )
        );
        showToast(t('admApiExt.akOkScopesUpdated', { name: permissionModalKey.key_name }), 'success');
        setPermissionModalKey(null);
      } else {
        showToast(data.message || t('admApiExt.akErrSaveScopes'), 'error');
      }
    } catch (e) {
      showToast(t('admApiExt.akErrSaveScopesConn'), 'error');
    } finally {
      setIsSavingPermissions(false);
    }
  };

  // Toggle Active / Deactivate
  const handleToggleActive = async (keyItem: ManagedApiKey) => {
    const nextState = keyItem.is_active === 1 ? 0 : 1;
    try {
      const res = await fetch(`/api/api-keys/${keyItem.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ is_active: nextState }),
      });
      const data = await res.json();
      if (data.success) {
        if (keyItem.is_master) {
          setMasterKey((prev) => (prev ? { ...prev, is_active: nextState } : prev));
        } else {
          setKeys((prev) =>
            prev.map((k) => (k.id === keyItem.id ? { ...k, is_active: nextState } : k))
          );
        }
        showToast(
          nextState === 1
            ? t('admApiExt.akOkKeyEnabled', { name: keyItem.key_name })
            : t('admApiExt.akOkKeyDisabled', { name: keyItem.key_name }),
          nextState === 1 ? 'success' : 'info'
        );
      } else {
        showToast(data.message || t('admApiExt.akErrToggleStatus'), 'error');
      }
    } catch (e) {
      showToast(t('admApiExt.akErrServerConn'), 'error');
    }
  };

  // Extend validity (phân quyền theo thời gian)
  const handleExtendKey = async () => {
    if (!extendingKey) return;
    setIsExtending(true);
    try {
      let nextExpiresAt = '';
      if (extendDaysOption > 0) {
        const base = extendingKey.expires_at
          ? Math.max(Date.now(), new Date(extendingKey.expires_at).getTime())
          : Date.now();
        nextExpiresAt = new Date(base + extendDaysOption * 86400000).toISOString();
      } else {
        nextExpiresAt = ''; // Permanent
      }

      const res = await fetch(`/api/api-keys/${extendingKey.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          expires_at: nextExpiresAt,
          is_active: 1, // Auto re-activate if extended
        }),
      });

      const data = await res.json();
      if (data.success) {
        setKeys((prev) =>
          prev.map((k) =>
            k.id === extendingKey.id ? { ...k, expires_at: nextExpiresAt, is_active: 1 } : k
          )
        );
        showToast(
          extendDaysOption > 0
            ? t('admApiExt.akOkKeyExtendedDays', { days: extendDaysOption, name: extendingKey.key_name })
            : t('admApiExt.akOkKeySetPermanent', { name: extendingKey.key_name }),
          'success'
        );
        setExtendingKey(null);
      } else {
        showToast(data.message || t('admApiExt.akErrExtendKey'), 'error');
      }
    } catch (e) {
      showToast(t('admApiExt.akErrExtendKeyConn'), 'error');
    } finally {
      setIsExtending(false);
    }
  };

  const handleDeleteKey = (keyItem: ManagedApiKey) => {
    setConfirmActionModal({
      type: keyItem.is_master ? 'REVOKE_MASTER' : 'DELETE_KEY',
      keyItem,
    });
  };

  // Rotate / Regenerate Key (Đổi Khóa Mới - Khóa cũ lập tức hết hạn)
  const handleRotateKey = (keyItem: ManagedApiKey) => {
    setConfirmActionModal({
      type: keyItem.is_master ? 'ROTATE_MASTER' : 'ROTATE_KEY',
      keyItem,
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmActionModal) return;
    const { type, keyItem } = confirmActionModal;
    setIsProcessingConfirm(true);

    try {
      if (type === 'ROTATE_MASTER') {
        setConfirmActionModal(null);
        await executeGenerateMasterKey();
        return;
      }

      if (type === 'REVOKE_MASTER' || type === 'DELETE_KEY') {
        const res = await fetch(`/api/api-keys/${keyItem.id}`, {
          method: 'DELETE',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (data.success) {
          if (type === 'REVOKE_MASTER') {
            await loadApiKeys();
            showToast(t('admApiExt.akOkMasterRevoked'), 'success');
          } else {
            setKeys((prev) => prev.filter((k) => k.id !== keyItem.id));
            showToast(t('admApiExt.akOkKeyDeleted'), 'success');
          }
          setConfirmActionModal(null);
        } else {
          showToast(data.message || t('admApiExt.akErrRevokeKey'), 'error');
        }
        return;
      }

      if (type === 'ROTATE_KEY') {
        setRotatingKeyId(keyItem.id);
        const res = await fetch(`/api/api-keys/${keyItem.id}`, {
          method: 'PATCH',
          headers: getAuthHeaders(),
          body: JSON.stringify({ action: 'rotate' }),
        });
        const data = await res.json();
        if (data.success && data.key) {
          setKeys((prev) =>
            prev.map((k) =>
              k.id === keyItem.id
                ? {
                    ...k,
                    raw_key: undefined,
                    key_prefix: data.key.key_prefix,
                    is_active: 1,
                    created_at: data.key.created_at || new Date().toISOString(),
                  }
                : k
            )
          );

          if (data.key.raw_key) {
            setGeneratedKeyResult({
              key_name: data.key.key_name || keyItem.key_name,
              raw_key: data.key.raw_key,
              scope: data.key.scope || keyItem.scope,
              expires_at: data.key.expires_at || keyItem.expires_at,
            });
            navigator.clipboard.writeText(data.key.raw_key).catch(() => {});
            setCopiedKeyId('newly_generated');
            setTimeout(() => setCopiedKeyId(null), 3000);
          }

          setRecentlyRotatedKeyId(keyItem.id);
          setTimeout(() => setRecentlyRotatedKeyId(null), 5000);
          setConfirmActionModal(null);

          showToast(t('admApiExt.akOkKeyRotated', { name: keyItem.key_name }), 'success');
        } else {
          showToast(data.message || t('admApiExt.akErrRotateKey'), 'error');
        }
      }
    } catch {
      showToast(t('admApiExt.akErrKeyActionConn'), 'error');
    } finally {
      setIsProcessingConfirm(false);
      setRotatingKeyId(null);
    }
  };

  // §4(l) post-55979bb: visible 3-tier security chips (Tier-0 rose / Tier-1 amber / Tier-2 emerald)
  const getTierTitle = (tier: ScopeSecurityTier) => {
    if (tier === 'TIER_0') return t('admApiExt.akTier0Title');
    if (tier === 'TIER_1') return t('admApiExt.akTier1Title');
    return t('admApiExt.akTier2Title');
  };

  const renderTierChip = (tier: ScopeSecurityTier) => (
    <span
      data-testid={`scope-tier-chip-${tier}`}
      className={`inline-flex items-center shrink-0 px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-none ${SCOPE_TIER_CHIP_CLASS[tier]}`}
      title={getTierTitle(tier)}
    >
      {SCOPE_TIER_LABEL[tier]}
    </span>
  );

  const renderTierLegend = () => (
    <div data-testid="scope-tier-legend" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
      {(['TIER_0', 'TIER_1', 'TIER_2'] as ScopeSecurityTier[]).map((tier) => (
        <span key={tier} className="inline-flex items-center gap-1 min-w-0">
          {renderTierChip(tier)}
          <span className="truncate">
            {tier === 'TIER_0'
              ? t('admApiExt.akTier0Short')
              : tier === 'TIER_1'
                ? t('admApiExt.akTier1Short')
                : t('admApiExt.akTier2Short')}
          </span>
        </span>
      ))}
    </div>
  );

  // Render scope badges for each key (highest tier chip first, then scope badges)
  const renderScopeBadges = (scopeStr?: string) => {
    const scopes = parseScopesList(scopeStr);
    const inner = renderScopeBadgesInner(scopeStr);
    if (scopes.length === 0) return inner;
    return (
      <div className="flex items-center gap-1 flex-wrap min-w-0">
        {renderTierChip(getHighestScopeTier(scopes))}
        {inner}
      </div>
    );
  };

  const renderScopeBadgesInner = (scopeStr?: string) => {
    const scopes = parseScopesList(scopeStr);
    if (scopes.includes('ADMIN_FULL')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20 shadow-sm">
          <Shield className="w-3.5 h-3.5" />
          {t('apiKeys.scopeAdminFullBadge')}
        </span>
      );
    }

    if (scopes.length === 0) {
      return (
        <span className="text-xs text-muted-foreground font-mono">{t('apiKeys.scopeUnassigned')}</span>
      );
    }

    if (scopes.length >= 3) {
      const scopeNames = scopes
        .map((s) => {
          const foundItem = ALL_API_SCOPES.find((item) => item.id === s);
          return foundItem ? t(foundItem.name) : s;
        })
        .join(', ');
      return (
        <div className="flex items-center gap-1 flex-wrap">
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/15 text-purple-400 border border-purple-500/30 shadow-sm cursor-help"
            title={`${t('admApiExt.akGrantedScopesTooltip', { count: scopes.length })}\n${scopeNames}`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{t('apiKeys.scopeMultiCount', { count: scopes.length })}</span>
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1 flex-wrap max-w-sm">
        {scopes.map((s) => {
          const found = ALL_API_SCOPES.find((item) => item.id === s);
          if (!found) {
            return (
              <span
                key={s}
                className="px-2 py-0.5 rounded-full text-[11px] bg-slate-500/10 text-slate-400 font-mono"
              >
                {s}
              </span>
            );
          }
          const Icon = found.icon;
          const shortLabel = t(found.name).split(' (')[0];
          return (
            <span
              key={s}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${found.badgeBg} ${found.badgeText} border ${found.badgeBorder}`}
              title={t(found.description)}
            >
              <Icon className="w-3 h-3" />
              {shortLabel}
            </span>
          );
        })}
      </div>
    );
  };

  // Helper to format time-based permission status
  const formatExpirationInfo = (expiresAt?: string) => {
    if (!expiresAt) {
      return {
        badge: (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-400 border border-purple-500/20">
            <Sparkles className="w-3 h-3" />
            {t('apiKeys.expPermanent')}
          </span>
        ),
        text: t('apiKeys.expNoLimit'),
        isExpired: false,
      };
    }

    const expTime = new Date(expiresAt).getTime();
    if (isNaN(expTime)) {
      return {
        badge: <span className="text-muted-foreground text-xs font-mono">{t('apiKeys.expUnknown')}</span>,
        text: '',
        isExpired: false,
      };
    }

    const diffMs = expTime - Date.now();
    const isExpired = diffMs <= 0;
    const formattedDate = new Date(expTime).toLocaleDateString(locale);

    if (isExpired) {
      return {
        badge: (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-500 border border-rose-500/30">
            <AlertTriangle className="w-3 h-3" />
            {t('apiKeys.expExpired')}
          </span>
        ),
        text: t('admApiExt.akExpExpiredPrefix', { date: formattedDate }),
        isExpired: true,
      };
    }

    const daysLeft = Math.ceil(diffMs / 86400000);
    const hoursLeft = Math.ceil(diffMs / 3600000);

    if (daysLeft <= 3) {
      return {
        badge: (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-500 border border-amber-500/30 animate-pulse">
            <Clock className="w-3 h-3" />
            {t('apiKeys.expHoursLeft', { count: hoursLeft })}
          </span>
        ),
        text: t('admApiExt.akExpExpiresPrefix', { date: formattedDate }),
        isExpired: false,
      };
    }

    return {
      badge: (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
          <Clock className="w-3 h-3" />
          {t('apiKeys.expDaysLeft', { count: daysLeft })}
        </span>
      ),
      text: t('admApiExt.akExpUntilPrefix', { date: formattedDate }),
      isExpired: false,
    };
  };

  // Find versatile key for spotlight card
  const versatileKey = useMemo(() => {
    return (
      keys.find((k) => k.id === 'ak_preset_multi_versatile') ||
      keys.find((k) => k.raw_key?.startsWith('pine_multi_')) ||
      keys.find((k) => String(k.scope).includes(',')) ||
      null
    );
  }, [keys]);

  const filteredKeys = useMemo(() => {
    return keys.filter((k) => {
      const matchSearch =
        k.key_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (k.description && k.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        k.key_prefix.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (k.raw_key && k.raw_key.toLowerCase().includes(searchQuery.toLowerCase()));

      let matchScope = true;
      if (scopeFilter !== 'ALL') {
        const scopes = parseScopesList(k.scope);
        if (scopeFilter === 'MULTI') {
          matchScope = scopes.length > 1;
        } else {
          matchScope = scopes.includes('ADMIN_FULL') || scopes.includes(scopeFilter);
        }
      }

      let matchStatus = true;
      if (statusFilter === 'ACTIVE') matchStatus = k.is_active === 1;
      else if (statusFilter === 'INACTIVE') matchStatus = k.is_active === 0;
      else if (statusFilter === 'EXPIRED') {
        matchStatus = Boolean(k.expires_at && new Date(k.expires_at).getTime() <= Date.now());
      } else if (statusFilter === 'PERMANENT') {
        matchStatus = !k.expires_at;
      }

      return matchSearch && matchScope && matchStatus;
    });
  }, [keys, searchQuery, scopeFilter, statusFilter]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-card to-card/60 p-6 rounded-2xl border border-border shadow-sm">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <KeyRound className="w-5 h-5 text-indigo-500" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold font-display text-foreground flex items-center gap-2">
                {t('apiKeys.pageTitle')}
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 font-mono font-medium">
                  v3.0 UNIVERSAL
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {t('apiKeys.pageSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={loadApiKeys}
            disabled={isLoading}
            className="p-2.5 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-all duration-200"
            title={t('apiKeys.refreshTooltip')}
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleQuickCreateMulti}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-semibold text-xs sm:text-sm shadow-md hover:shadow-lg transition-all duration-200"
          >
            <Sparkles className="w-4 h-4" />
            {t('apiKeys.createVersatileBtn')}
          </button>

          <button
            onClick={() => {
              setCreateMode('SINGLE');
              setIsCreateModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card border border-border hover:bg-muted text-foreground font-medium text-xs sm:text-sm shadow-sm transition-all duration-200"
          >
            <Plus className="w-4 h-4" />
            {t('apiKeys.createSingleBtn')}
          </button>
        </div>
      </div>

      {/* Quick Action Presets (1-Click) */}
      <div className="p-4 rounded-2xl border border-border/80 bg-muted/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
          <span>{t('apiKeys.quickPresetsLabel')}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {capabilities.canCreateAdminFull && (
            <button
              onClick={() =>
                handleQuickCreate(
                  'ADMIN_FULL',
                  t('admApiExt.akPresetAdminFullName'),
                  'permanent'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 border border-rose-500/35 transition-all shadow-sm cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              {t('apiKeys.presetMasterAdmin')}
            </button>
          )}
          <button
            onClick={handleQuickCreateMulti}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-500/15 text-purple-400 hover:bg-purple-500/25 border border-purple-500/30 transition-all shadow-sm"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t('apiKeys.presetVersatile')}
          </button>
          <button
            onClick={() => handleQuickCreate('NEWS_FULL', t('admApiExt.akPresetNewsBotName'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 border border-emerald-500/30 transition-all"
          >
            <Plus className="w-3 h-3" />
            {t('apiKeys.presetNews')}
          </button>
          <button
            onClick={() => handleQuickCreate('MISSIONS_FULL', t('admApiExt.akPresetMissionsAdminName'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 border border-indigo-500/30 transition-all"
          >
            <Plus className="w-3 h-3" />
            {t('apiKeys.presetMissions')}
          </button>
          <button
            onClick={() => {
              const aiLabel = getActiveBrandIdentity().aiBrandName;
              handleQuickCreate('MISSIONS_REVIEW', t('admApiExt.akPresetAiReviewerName', { aiLabel }));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 border border-amber-500/30 transition-all"
          >
            <Plus className="w-3 h-3" />
            {t('apiKeys.presetAi')}
          </button>
        </div>
      </div>

      {/* Nav Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-border pb-2 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveTab('keys')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
            activeTab === 'keys'
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Key className="w-4 h-4" />
          {t('apiKeys.tabKeys', { count: keys.length + (masterKey ? 1 : 0) })}
        </button>
        <button
          onClick={() => setActiveTab('permissions')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
            activeTab === 'permissions'
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          {t('apiKeys.tabPermissions')}
        </button>
        <button
          onClick={() => setActiveTab('docs')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
            activeTab === 'docs'
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          {t('apiKeys.tabDocs')}
        </button>
      </div>

      {activeTab === 'keys' && (
        <>
          {/* Spotlight VIP Cards: Master Key & Versatile API Key */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Spotlight 1: Master Key Card — Temporarily Unlocked in Admin Portal */}
            {masterKey && (
              <div className="relative overflow-hidden rounded-2xl border-2 border-amber-500/40 bg-gradient-to-br from-amber-500/10 via-card to-card p-5 sm:p-6 shadow-sm flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap justify-between">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-500/20 text-amber-500 border border-amber-500/30">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {t('apiKeys.masterBadge')}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        <Sparkles className="w-3 h-3" />
                        {t('apiKeys.masterTempUnlockedBadge')}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {masterKey.has_admin_generated_key && capabilities.canManageMasterKey && (
                        <button
                          type="button"
                          onClick={() => handleToggleActive(masterKey)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                            masterKey.is_active === 1
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                              : 'bg-rose-500/15 text-rose-400 border-rose-500/30 hover:bg-rose-500/25'
                          }`}
                          title={masterKey.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                        >
                          <Power className="w-3 h-3" />
                          <span>{masterKey.is_active === 1 ? t('apiKeys.stateActive') : t('apiKeys.stateDisabled')}</span>
                        </button>
                      )}
                      {masterKey.has_admin_generated_key && !capabilities.canManageMasterKey && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            masterKey.is_active === 1
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          <span>{masterKey.is_active === 1 ? t('apiKeys.stateActive') : t('apiKeys.stateDisabled')}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        {t('apiKeys.permanentBadge')}
                      </span>
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-foreground">
                    {t('apiKeys.masterTitle')}
                  </h3>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {t('apiKeys.masterDescUnlocked')}
                  </p>
                  {masterKey.has_cloudflare_env_key && (
                    <div className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('apiKeys.masterEnvActiveHint')}</span>
                    </div>
                  )}
                  {!capabilities.canManageMasterKey && (
                    <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                      <span>{t('apiKeys.masterSuperAdminOnlyNotice')}</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-4 border-t border-border/60">
                  {masterKey.has_admin_generated_key && masterKey.key_prefix ? (
                    <div className="flex items-center gap-2 bg-background/80 border border-border px-3 py-2 rounded-xl font-mono text-xs max-w-full overflow-hidden shadow-inner">
                      <span className="text-amber-500 select-none shrink-0 font-bold">KEY:</span>
                      <span
                        className="text-foreground select-all font-semibold truncate flex-1"
                        title={masterKey.key_prefix}
                      >
                        {masterKey.key_prefix}
                      </span>
                      {capabilities.canManageMasterKey && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRotateKey(masterKey)}
                            disabled={isCreatingMaster}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-sm cursor-pointer"
                            title={t('apiKeys.masterRegenerateBtn')}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isCreatingMaster ? 'animate-spin' : ''}`} />
                            <span>{isCreatingMaster ? t('apiKeys.masterCreatingBtn') : t('apiKeys.masterRegenerateBtn')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteKey(masterKey)}
                            className="p-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors shrink-0 cursor-pointer"
                            title={t('apiKeys.masterRevokeBtn')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 bg-background/80 border border-border px-3 py-2 rounded-xl text-xs text-muted-foreground shadow-inner">
                      <div className="flex items-center gap-2 min-w-0">
                        <KeyRound className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className="truncate text-[11px]">
                          {capabilities.canManageMasterKey
                            ? t('apiKeys.masterNotCreatedYet')
                            : t('apiKeys.masterSuperAdminOnlyNotice')}
                        </span>
                      </div>
                      {capabilities.canManageMasterKey && (
                        <button
                          type="button"
                          onClick={executeGenerateMasterKey}
                          disabled={isCreatingMaster}
                          className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-sm cursor-pointer"
                        >
                          {isCreatingMaster ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>{t('apiKeys.masterCreatingBtn')}</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                              <span>{t('apiKeys.masterCreateNewBtn')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Spotlight 2: Versatile Multi-Scope API Key */}
            {versatileKey && (
              <div className="relative overflow-hidden rounded-2xl border-2 border-purple-500/40 bg-gradient-to-br from-purple-500/10 via-indigo-500/5 to-card p-5 sm:p-6 shadow-sm flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap justify-between">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-purple-500/20 text-purple-400 border border-purple-500/30">
                      <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                      {t('apiKeys.versatileBadge')}
                    </span>
                    <button
                      onClick={() => handleOpenPermissionModal(versatileKey)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-sm transition-all"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {t('apiKeys.setPermissionsForKeyBtn')}
                    </button>
                  </div>
                  <h3 className="text-base font-bold text-foreground">
                    {versatileKey.key_name}
                  </h3>
                  <div className="text-xs text-muted-foreground">
                    {renderScopeBadges(versatileKey.scope)}
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-border/60">
                  <div className="flex items-center gap-2 bg-background/80 border border-border px-3 py-2 rounded-xl font-mono text-xs max-w-full overflow-hidden shadow-inner">
                    <span className="text-purple-400 select-none shrink-0 font-bold">KEY:</span>
                    <span className="text-foreground select-all font-semibold truncate flex-1">
                      {versatileKey.key_prefix}
                    </span>
                    <button
                      onClick={() => handleRotateKey(versatileKey)}
                      disabled={rotatingKeyId === versatileKey.id}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 border border-amber-500/30"
                      title={t('apiKeys.rotateBtn')}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotatingKeyId === versatileKey.id ? 'animate-spin' : ''}`} />
                      <span>{rotatingKeyId === versatileKey.id ? t('apiKeys.rotatingBtn') : t('apiKeys.rotateBtn')}</span>
                    </button>
                    <button
                      onClick={() => handleCopy(versatileKey.key_prefix, versatileKey.id)}
                      className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-400 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 border border-purple-500/30"
                      title={t('apiKeys.copyBtn')}
                    >
                      {copiedKeyId === versatileKey.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-500">{t('apiKeys.copiedBtn')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t('apiKeys.copyBtn')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Filters & Search */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={t('apiKeys.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-card border border-border text-xs sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                <span className="text-xs text-muted-foreground whitespace-nowrap">{t('apiKeys.filterScopeLabel')}</span>
                {[
                  { id: 'ALL', label: t('apiKeys.filterAll') },
                  { id: 'MULTI', label: t('apiKeys.filterMulti') },
                  { id: 'NEWS_FULL', label: t('apiKeys.filterNews') },
                  { id: 'MISSIONS_FULL', label: t('apiKeys.filterMissions') },
                  { id: 'MISSIONS_REVIEW', label: t('apiKeys.filterAi') },
                  { id: 'ADMIN_FULL', label: t('apiKeys.filterAdminFull') },
                ].map((filter) => (
                  <button
                    key={filter.id}
                    onClick={() => setScopeFilter(filter.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      scopeFilter === filter.id
                        ? 'bg-foreground text-background font-semibold'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none border-l border-border pl-3">
                <span className="text-xs text-muted-foreground whitespace-nowrap">{t('apiKeys.filterValidityLabel')}</span>
                {[
                  { id: 'ALL', label: t('apiKeys.filterAll') },
                  { id: 'ACTIVE', label: t('apiKeys.filterActive') },
                  { id: 'INACTIVE', label: t('apiKeys.filterInactive') },
                  { id: 'EXPIRED', label: t('apiKeys.filterExpired') },
                ].map((filter) => (
                  <button
                    key={filter.id}
                    onClick={() => setStatusFilter(filter.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      statusFilter === filter.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              {/* View Mode Switcher: Single-Screen Table vs Cards */}
              <div className="flex items-center gap-1 border-l border-border pl-3">
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-foreground text-background shadow-sm'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                  title={t('apiKeys.viewTableBtn')}
                >
                  <Table className="w-3.5 h-3.5" />
                  <span>{t('apiKeys.viewTableBtn')}</span>
                </button>
                <button
                  onClick={() => setViewMode('cards')}
                  className={`p-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    viewMode === 'cards'
                      ? 'bg-foreground text-background shadow-sm'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                  title={t('apiKeys.viewCardsBtn')}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{t('apiKeys.viewCardsBtn')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Dynamic Keys Display (Table or Cards) */}
          {filteredKeys.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground shadow-sm">
              <Key className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-medium">{t('apiKeys.emptyFiltered')}</p>
            </div>
          ) : viewMode === 'table' ? (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <table className="w-full table-fixed text-left text-xs">
                <thead className="bg-muted/40 border-b border-border text-muted-foreground font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 w-[24%]">{t('apiKeys.colNameStatus')}</th>
                    <th className="py-2.5 px-2.5 w-[16%]">{t('apiKeys.colScopes')}</th>
                    <th className="py-2.5 px-2.5 w-[25%]">{t('apiKeys.colKeyCopyRotate')}</th>
                    <th className="py-2.5 px-2.5 w-[12%]">{t('apiKeys.colValidity')}</th>
                    <th className="py-2.5 px-3 w-[23%] text-right">{t('apiKeys.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredKeys.map((item) => {
                    const expInfo = formatExpirationInfo(item.expires_at);

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-muted/20 transition-all ${
                          recentlyRotatedKeyId === item.id
                            ? 'bg-emerald-500/15 ring-2 ring-emerald-500/60 shadow-md'
                            : expInfo.isExpired || item.is_active === 0
                            ? 'opacity-70 bg-muted/5'
                            : ''
                        }`}
                      >
                        {/* Col 1: Name, Status & Last Used */}
                        <td className="py-2.5 px-3 align-middle">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-all shrink-0 cursor-pointer ${
                                item.is_active === 1 && !expInfo.isExpired
                                  ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/30'
                                  : 'bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border border-rose-500/30'
                              }`}
                              title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${item.is_active === 1 && !expInfo.isExpired ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
                              <span>{item.is_active === 1 && !expInfo.isExpired ? t('apiKeys.stateOn') : t('apiKeys.stateOff')}</span>
                            </button>

                            <span className="font-semibold text-foreground text-xs truncate" title={item.key_name}>
                              {item.key_name}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground min-w-0">
                            {item.description ? (
                              <span className="truncate max-w-[140px]" title={item.description}>{item.description}</span>
                            ) : (
                              <span className="font-mono text-[10px] opacity-60">ID: {item.id}</span>
                            )}
                            <span className="opacity-30">•</span>
                            <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0" title={item.last_used_at ? item.last_used_at : t('apiKeys.neverUsed')}>
                              {item.last_used_at
                                ? t('apiKeys.usedPrefix', { date: new Date(item.last_used_at).toLocaleDateString(locale) })
                                : t('apiKeys.neverUsed')}
                            </span>
                          </div>
                        </td>

                        {/* Col 2: Scope Badges */}
                        <td className="py-2.5 px-2.5 align-middle">
                          {renderScopeBadges(item.scope)}
                        </td>

                        {/* Col 3: Key Display, Quick Copy & Instant Rotate */}
                        <td className="py-2.5 px-2.5 align-middle">
                          <div className="inline-flex items-center gap-1 bg-background/80 border border-border/80 px-2 py-1 rounded-xl font-mono text-xs shadow-inner max-w-full">
                            <span className="text-foreground select-all font-semibold max-w-[120px] truncate text-[11px]" title={item.key_prefix}>
                              {item.key_prefix}
                            </span>

                            <button
                              onClick={() => handleCopy(item.key_prefix, item.id)}
                              className="px-1.5 py-0.5 rounded-md bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[11px] flex items-center gap-1 transition-all shrink-0 border border-primary/20 cursor-pointer"
                              title={t('apiKeys.copyBtn')}
                            >
                              {copiedKeyId === item.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span className="text-emerald-500">{t('apiKeys.copiedBtn')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>{t('apiKeys.copyBtn')}</span>
                                </>
                              )}
                            </button>

                            {!item.is_master && (
                              <button
                                onClick={() => handleRotateKey(item)}
                                disabled={rotatingKeyId === item.id}
                                className="px-1.5 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 font-bold text-[11px] flex items-center gap-1 transition-all shrink-0 border border-amber-500/30 cursor-pointer"
                                title={t('apiKeys.rotateBtn')}
                              >
                                <RefreshCw className={`w-3 h-3 ${rotatingKeyId === item.id ? 'animate-spin' : ''}`} />
                                <span>{rotatingKeyId === item.id ? t('apiKeys.rotatingBtn') : t('apiKeys.rotateBtn')}</span>
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Col 4: Expiration */}
                        <td className="py-2.5 px-2.5 align-middle whitespace-nowrap">
                          <div className="space-y-0.5">
                            <div>{expInfo.badge}</div>
                            {expInfo.text && (
                              <div className="text-[10px] text-muted-foreground/80 font-mono truncate max-w-[120px]">
                                {expInfo.text}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Col 5: Actions (Scopes, Extend, Toggle, Revoke) */}
                        <td className="py-2.5 px-3 align-middle text-right">
                          <div className="flex items-center justify-end gap-1 flex-nowrap">
                            <button
                              onClick={() => handleOpenPermissionModal(item)}
                              className="px-2 py-1 rounded-lg border border-purple-500/40 text-purple-400 hover:bg-purple-500/15 text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm cursor-pointer"
                              title={t('apiKeys.setPermissionsForKeyBtn')}
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>{t('apiKeys.setPermissionsShortBtn')}</span>
                            </button>

                            <button
                              onClick={() => setExtendingKey(item)}
                              className="px-2 py-1 rounded-lg border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/15 text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm cursor-pointer"
                              title={t('apiKeys.extendBtn')}
                            >
                              <Hourglass className="w-3 h-3" />
                              <span>{t('apiKeys.extendBtn')}</span>
                            </button>

                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm cursor-pointer ${
                                item.is_active === 1
                                  ? 'border-amber-500/40 text-amber-400 hover:bg-amber-500/15'
                                  : 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/15'
                              }`}
                              title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                            >
                              <Power className="w-3 h-3" />
                              <span>{item.is_active === 1 ? t('apiKeys.disableShortBtn') : t('apiKeys.enableBtn')}</span>
                            </button>

                            {!item.is_master && (
                              <button
                                onClick={() => handleDeleteKey(item)}
                                className="p-1 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors shrink-0 shadow-sm cursor-pointer"
                                title={t('admApiExt.akRevokeDeleteTooltip')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* Card Grid View */
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredKeys.map((item) => {
                const expInfo = formatExpirationInfo(item.expires_at);

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border bg-card p-4 shadow-sm flex flex-col justify-between transition-all hover:border-primary/40 ${
                      recentlyRotatedKeyId === item.id
                        ? 'ring-2 ring-emerald-500/60 bg-emerald-500/10 border-emerald-500/40'
                        : expInfo.isExpired || item.is_active === 0
                        ? 'opacity-75 border-border/60 bg-muted/10'
                        : 'border-border'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-foreground text-sm">{item.key_name}</span>
                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                                item.is_active === 1 && !expInfo.isExpired
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                              }`}
                              title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${item.is_active === 1 && !expInfo.isExpired ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
                              <span>{item.is_active === 1 && !expInfo.isExpired ? t('apiKeys.stateActive') : t('apiKeys.stateDisabled')}</span>
                            </button>
                          </div>
                          {item.description ? (
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{item.description}</p>
                          ) : (
                            <p className="text-[11px] font-mono text-muted-foreground/60 mt-1">ID: {item.id}</p>
                          )}
                        </div>
                        <div className="shrink-0">{expInfo.badge}</div>
                      </div>

                      <div className="my-2.5">
                        {renderScopeBadges(item.scope)}
                      </div>

                      <div className="my-3 flex items-center justify-between gap-2 bg-background border border-border/80 px-2.5 py-1.5 rounded-xl font-mono text-xs shadow-inner">
                        <span className="text-foreground select-all font-semibold truncate text-xs" title={item.key_prefix}>
                          {item.key_prefix}
                        </span>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleCopy(item.key_prefix, item.id)}
                            className="px-2 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-xs flex items-center gap-1 transition-all cursor-pointer border border-primary/20"
                            title={t('apiKeys.copyBtn')}
                          >
                            {copiedKeyId === item.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-500">{t('apiKeys.copiedBtn')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{t('apiKeys.copyBtn')}</span>
                              </>
                            )}
                          </button>

                          {!item.is_master && (
                            <button
                              onClick={() => handleRotateKey(item)}
                              disabled={rotatingKeyId === item.id}
                              className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 font-bold text-xs flex items-center gap-1 transition-all border border-amber-500/30 cursor-pointer"
                              title={t('apiKeys.rotateBtn')}
                            >
                              <RefreshCw className={`w-3 h-3 ${rotatingKeyId === item.id ? 'animate-spin' : ''}`} />
                              <span>{rotatingKeyId === item.id ? t('apiKeys.rotatingBtn') : t('apiKeys.rotateBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5 mb-2 font-mono">
                        <span>{expInfo.text || t('apiKeys.expPermanent')}</span>
                        <span>
                          {item.last_used_at
                            ? t('apiKeys.usedPrefix', { date: new Date(item.last_used_at).toLocaleDateString(locale) })
                            : t('apiKeys.neverUsed')}
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleOpenPermissionModal(item)}
                          className="px-2.5 py-1.5 rounded-xl border border-purple-500/40 text-purple-400 hover:bg-purple-500/15 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                          title={t('apiKeys.setPermissionsForKeyBtn')}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{t('apiKeys.setPermissionsShortBtn')}</span>
                        </button>

                        <button
                          onClick={() => setExtendingKey(item)}
                          className="px-2.5 py-1.5 rounded-xl border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/15 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                          title={t('apiKeys.extendBtn')}
                        >
                          <Hourglass className="w-3.5 h-3.5" />
                          <span>{t('apiKeys.extendBtn')}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleToggleActive(item)}
                          className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            item.is_active === 1
                              ? 'border-amber-500/40 text-amber-400 hover:bg-amber-500/15'
                              : 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/15'
                          }`}
                          title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}</span>
                        </button>

                        {!item.is_master && (
                          <button
                            onClick={() => handleDeleteKey(item)}
                            className="p-1.5 rounded-xl border border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                            title={t('admApiExt.akRevokeDeleteTooltip')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Permissions Breakdown Tab */}
      {activeTab === 'permissions' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl border border-purple-500/30 bg-purple-500/5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Sparkles className="w-6 h-6 text-purple-400 shrink-0" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-foreground">{t('apiKeys.permissionsBannerTitle')}</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                    {t('apiKeys.scopeCountBadge', { count: ALL_API_SCOPES.length })}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('apiKeys.permissionsBannerDesc')}
                </p>
                <div className="mt-1.5">{renderTierLegend()}</div>
              </div>
            </div>
            <div className="w-full sm:w-64 shrink-0">
              <input
                type="text"
                value={scopeCatalogQuery}
                onChange={(e) => setScopeCatalogQuery(e.target.value)}
                placeholder={t('apiKeys.scopeSearchPlaceholder')}
                className="w-full px-3 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ALL_API_SCOPES.filter((scopeItem) => {
              const q = scopeCatalogQuery.trim().toLowerCase();
              if (!q) return true;
              return (
                scopeItem.id.toLowerCase().includes(q) ||
                t(scopeItem.name).toLowerCase().includes(q) ||
                t(scopeItem.category).toLowerCase().includes(q) ||
                t(scopeItem.description).toLowerCase().includes(q)
              );
            }).map((scopeItem) => {
              const Icon = scopeItem.icon;
              return (
                <div
                  key={scopeItem.id}
                  className={`p-4 rounded-2xl border ${scopeItem.badgeBorder} bg-gradient-to-br from-card to-card/60 space-y-2.5 shadow-sm`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${scopeItem.badgeBg} ${scopeItem.badgeText}`}>
                      <Icon className="w-3.5 h-3.5" />
                      {t(scopeItem.category)}
                    </span>
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      {renderTierChip(getScopeSecurityTier(scopeItem.id))}
                      <span className="text-[11px] font-mono text-muted-foreground font-semibold truncate">
                        {scopeItem.id}
                      </span>
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-foreground">{t(scopeItem.name)}</h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">{t(scopeItem.description)}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* API Documentation Tab */}
      {activeTab === 'docs' && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 border-b border-border pb-2 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setDocCategory('remote')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'remote'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabRemote')}
            </button>
            <button
              onClick={() => setDocCategory('universal')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'universal'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabUniversal')}
            </button>
            <button
              onClick={() => setDocCategory('store')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'store'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabStore')}
            </button>
            <button
              onClick={() => setDocCategory('telegram')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'telegram'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabTelegram')}
            </button>
            <button
              onClick={() => setDocCategory('news')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'news'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Newspaper className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabNews')}
            </button>
            <button
              onClick={() => setDocCategory('icons')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'icons'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabIcons')}
            </button>
            <button
              onClick={() => setDocCategory('missions')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'missions'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabMissions')}
            </button>
            <button
              onClick={() => setDocCategory('giveaways')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'giveaways'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabGiveaways')}
            </button>
            <button
              onClick={() => setDocCategory('events')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'events'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabEvents')}
            </button>
            <button
              onClick={() => setDocCategory('games')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'games'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabGames')}
            </button>
            <button
              onClick={() => setDocCategory('sync')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'sync'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabSync')}
            </button>
            <button
              onClick={() => setDocCategory('history')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'history'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('admApiExt.akDocTabHistory')}
            </button>
          </div>
          
          {docCategory === 'store' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-4 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs leading-relaxed space-y-2">
                <div className="flex items-center gap-2 font-bold text-purple-400 text-sm">
                  <ShoppingBag className="w-4 h-4" />
                  <span>{t('admApiExt.akDocStoreTitle')}</span>
                </div>
                <p>
                  {t('admApiExt.akDocStoreDesc')}
                </p>
                <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">{t('admApiExt.akDocScopeRequiredStore')}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">Method: GET &amp; POST</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">{t('admApiExt.akDocEdgePurgeYes')}</span>
                </div>
              </div>

              {/* Example 1 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocStoreEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Fetch all store product packs
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_products" \
  -H "X-API-Key: YOUR_API_KEY_HERE"

# Filter by game_slug or category (pack, card, item...)
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_products&game_slug=3q-dao-dao-dao&status=ACTIVE" \
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 2 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocStoreEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "create_product",
    "title": "Starter 200K Diamonds Pack",
    "game_slug": "sword-x-staff",
    "game_name": "Sword x Staff",
    "category": "pack",
    "category_label": "Top-up Pack",
    "original_price": 200000,
    "current_price": 149000,
    "badge": "BEST SELLER",
    "description": "Receive 200,000 Diamonds and an Exclusive Starter Bonus.",
    "cover_image_url": "https://universal-mall-shop.pages.dev/game_icons/sword-x-staff.webp",
    "virtual_sold_count": 86,
    "show_sold_count": true,
    "initial_codes": [
      "SXS200K_A8F1",
      "SXS200K_B9C2",
      "SXS200K_D3E4"
    ]
  }'`}
                </pre>
              </div>

              {/* Example 3 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocStoreEx3')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \
  -d '{
    "action": "import_codes",
    "product_id": "sp_sword-x-staff_pack1",
    "codes": [
      "CODE_VIP_001",
      "CODE_VIP_002",
      "CODE_VIP_003",
      "CODE_VIP_004",
      "CODE_VIP_005"
    ]
  }'`}
                </pre>
              </div>

              {/* Example 4 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  {t('admApiExt.akDocStoreEx4')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# List AVAILABLE (unsold) codes for a product pack
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_codes&product_id=sp_sword-x-staff_pack1&status=AVAILABLE&limit=100" \
  -H "X-API-Key: YOUR_API_KEY_HERE"

# List all SOLD codes along with order IDs
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_codes&product_id=sp_sword-x-staff_pack1&status=SOLD" \
  -H "X-API-Key: YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 5 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocStoreEx5')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Update selling price and promo badge
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "update_product",
    "id": "sp_sword-x-staff_pack1",
    "current_price": 129000,
    "badge": "35% FLASH SALE",
    "is_active": true
  }'

# Adjust displayed sold count and FOMO metrics
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "adjust_fomo",
    "id": "sp_sword-x-staff_pack1",
    "virtual_sold_count": 120,
    "show_sold_count": true
  }'`}
                </pre>
              </div>

              {/* Example 6 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-400" />
                  {t('admApiExt.akDocStoreEx6')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Delete specific unsold codes from stock
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "delete_codes",
    "product_id": "sp_sword-x-staff_pack1",
    "codes": ["CODE_VIP_001", "CODE_VIP_002"]
  }'

# Permanently delete a store pack (including all unsold stock codes)
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "delete_product",
    "id": "sp_sword-x-staff_pack1"
  }'`}
                </pre>
              </div>

              {/* Example 7: JavaScript Fetch */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocStoreEx7')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/store/manage', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_API_KEY_HERE',
  },
  body: JSON.stringify({
    action: 'import_codes',
    product_id: 'sp_sword-x-staff_pack1',
    codes: ['GIFTCODE_AUTO_1', 'GIFTCODE_AUTO_2']
  }),
});

const data = await res.json();
console.log('Import result:', data.imported_count, 'New stock:', data.total_stock_now);`}
                </pre>
              </div>

              {/* Example 8: First Purchase Campaign Management */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-rose-400" />
                  {t('admApiExt.akDocStoreEx8')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Read full campaign config, stats, and claim logs
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/first-purchase" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# 2. Partial update campaign settings
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/first-purchase" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "enabled": true,
    "offer_price": 2000,
    "max_original_price": 30000,
    "require_verified_email": false,
    "excluded_product_ids": ["sp_1793943215070_fxm", "CODE_BUNDLE"]
  }'

# 3. Reset first-purchase eligibility for a member
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/first-purchase" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "action": "reset_offer",
    "memberEmail": "member@gmail.com",
    "productId": "sp_hiep-khach-hanh_nhu-lai",
    "reason": "Customer device switch support"
  }'

# 4. Query per-utility first-purchase flags
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/utilities/first-purchase" \\
  -H "Authorization: Bearer YOUR_API_KEY_OR_SECRET"

# 5. Update per-utility first-purchase flag (enable / price / cap)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/utilities/first-purchase/ut_vs_05_vip_7d" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_OR_SECRET" \\
  -d '{
    "first_purchase_enabled": true,
    "first_purchase_price": 5000,
    "first_purchase_max_price": 30000
  }'

# 6. Update per-pack first-purchase flag (Store Product)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/store/first-purchase/sp_hiep-khach-hanh_nhu-lai" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_OR_SECRET" \\
  -d '{
    "first_purchase_enabled": true,
    "first_purchase_price": 2000
  }'`}
                </pre>
              </div>

              {/* Example 9: Escalating Price Management */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocStoreEx9')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List all packs with escalating price enabled and current/next tiers
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/escalating/packages" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# 2. View escalating price purchase history for a pack
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/escalating/history?product_id=sp_idle-cat-gunner_mw5yrnka" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# 3. Reset escalating price tiers to base price
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/escalating/reset" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "productId": "sp_idle-cat-gunner_mw5yrnka",
    "reason": "New season launch, reset pricing to base tier"
  }'`}
                </pre>
              </div>

              {/* Example 10: Security & Audit Logs */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocStoreEx10')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Query first-purchase campaign audit logs (page 1, limit 20)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/audit-log?scope=first-purchase&page=1&limit=20" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# Query escalating price audit logs
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/audit-log?scope=escalating&page=1&limit=20" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 11: Member Wallet Balance Adjustment */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-400" />
                  {t('admApiExt.akDocStoreEx11')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Credit Core to a member (type: ADD)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/adjust-balance" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "memberId": "usr_1793366379892_cb88",
    "amount": 100,
    "type": "ADD",
    "reason": "Active community event reward",
    "idempotencyKey": "adj_muse_reward_001"
  }'

# 2. Debit Core from a member (type: SUBTRACT)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/adjust-balance" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "memberId": "muse@synqp.com",
    "amount": 50,
    "type": "SUBTRACT",
    "reason": "Reclaim mistaken Core deposit"
  }'`}
                </pre>
              </div>

              {/* Example 12: Members API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-400" />
                  {t('admApiExt.akDocStoreEx12')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List members (filter by role, status, search, pagination)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/members?page=1&limit=20&status=ACTIVE&search=minh" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Get details for a single member
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Update member profile (displayName, phone, status, role)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"displayName": "Minh Huynh Pro", "phone": "0987654321"}'

# 4. Lock a member account
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88/ban" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"reason": "Mission abuse detected"}'

# 5. Unlock a member account
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88/unban" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 13: Wallets API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Coins className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocStoreEx13')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Query platform-wide wallet ledger (filter by memberId, DEPOSIT/PURCHASE/REFUND, pagination)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/wallets/transactions?page=1&limit=20&type=DEPOSIT" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Query balance and latest 20 transactions of a member
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/wallets/usr_1793366379892_cb88" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 14: Orders API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocStoreEx14')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Unified platform + marketplace orders list (filter status, method/group, D1 SQL pagination + KPI)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/orders?page=1&limit=25&source=ALL&status=DELIVERED&paymentMethod=momo_direct" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# Or filter by paymentGroup=VIETQR|WALLET and orderType=PHYSICAL|DIGITAL
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/orders?page=1&limit=25&paymentGroup=VIETQR&orderType=DIGITAL" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Order details (supports both platform orders and seller_orders with delivered codes)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/orders/ORD-1793366379892" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Refund order (restore stock code, credit Core back to member wallet)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/orders/ORD-1793366379892/refund" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"reason": "Wrong pack purchased, refunded on request"}'`}
                </pre>
              </div>

              {/* Example 14b: Peer Direct Market API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocStoreEx14b')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Get pilot flags & 0-fee Peer Direct Market funnel metrics
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/peer-market/config" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Toggle pilot flags & pilot sellers (pausing allow_create preserves active deals)
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/peer-market/config" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"enabled": true, "allow_create": false, "pilot_seller_ids": ["sel_pilot_01"], "default_hold_hours": 24}'

# 3. List peer trade incident reports & record resolution
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/peer-market/reports?status=OPEN" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/peer-market/reports/prep_xxx/resolve" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"status": "RESOLVED_REOPEN_LISTING", "admin_resolution": "Confirmed no handoff occurred, reopened listing."}'`}
                </pre>
              </div>

              {/* Example 14c: Sponsored Slots & Auctions */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-400" />
                  {t('admApiExt.akDocStoreEx14c')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Get Core revenue overview, 3 ad zones config, review queue & auctions
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/sponsored/overview" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Grant a free slot to a partner shop or settle daily auctions
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/sponsored/grant-free" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"advertiser_type": "INTERNAL_SHOP", "seller_id": "sel_xxx", "zone_id": "FEATURED_STORES_STRIP", "duration_days": 3}'
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/sponsored/auctions/settle" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" -d '{}'`}
                </pre>
              </div>

              {/* Example 14d: Digital Features Hub */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Zap className="w-4 h-4 text-violet-400" />
                  {t('admApiExt.akDocStoreEx14d')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Read 7 digital feature flags & current version (Scope: DIGITAL_FEATURES_READ)
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/digital-features" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Toggle flag with optimistic lock expectedVersion (Scope: DIGITAL_FEATURES_MANAGE)
curl -X PATCH "https://admin-universal-mall.pages.dev/api/admin/digital-features/offer_compare" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"enabled": true, "expectedVersion": 1}'

# 3. Query flag toggle & offer approval audit logs (Scope: DIGITAL_FEATURES_READ)
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/digital-features/audit?limit=30" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 15: SePay API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-teal-400" />
                  {t('admApiExt.akDocStoreEx15')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. SePay D1 transaction history (paginated, searchable, with totals)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/sepay/transactions?page=1&limit=20&search=97104172" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Read SePay receiving bank account config
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/sepay/config" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Update SePay config (supports partial field updates)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/sepay/config" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"accountNumber": "0000000000", "bankName": "MBBank", "accountHolder": "SAMPLE SHOP"}'`}
                </pre>
              </div>

              {/* Example 16: Free Codes API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Tag className="w-4 h-4 text-indigo-400" />
                  {t('admApiExt.akDocStoreEx16')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List free giftcodes (filter by game_slug, status, search)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/free-codes?game_slug=genshin-impact&status=ACTIVE&limit=20" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Add a new giftcode
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/free-codes" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"code": "GENSHIN2026", "game_slug": "genshin-impact", "rewards": "300 Primogems", "status": "ACTIVE"}'

# 3. Update a giftcode
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/free-codes/code_12345" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"rewards": "500 Primogems + 50k Mora"}'

# 4. Delete a single code
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/free-codes/code_12345" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 5. Bulk delete codes
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/free-codes" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"ids": ["code_1", "code_2", "code_3"]}'`}
                </pre>
              </div>

              {/* Example 17: Submissions API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Inbox className="w-4 h-4 text-sky-400" />
                  {t('admApiExt.akDocStoreEx17')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List community-submitted codes (filter: PENDING / APPROVED / REJECTED)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/submissions?status=PENDING" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Approve code (auto-inserts into codes table)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/submissions/sub_1793366379892/approve" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Reject code with reason
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/submissions/sub_1793366379892/reject" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"reason": "Giftcode has expired"}'

# 4. List one-tap invalid code reports (PENDING / RESOLVED_CONFIRMED)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/code-reports?status=PENDING" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 5. Resolve code report (action: confirmed / invalid / dismiss)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/code-reports/rep_1794295831_abc/resolve" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"action": "confirmed", "note": "Confirmed code expired"}'

# 6. List pending game comments
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/comments?status=PENDING" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 7. Approve game comment for public display
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/comments/cm_1794295832_xyz/approve" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 18: Web Content CMS API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <FileText className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocStoreEx18')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List all CMS content blocks
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/content" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Get CMS content block by key
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/content/hero_banner" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Update CMS content block
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/content/hero_banner" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"title": "Premier Game Giftcode Hub 2026", "subtitle": "Updated 24/7"}'

# 4. Update mall name, AI label & wallet unit globally (Scope: BRAND_MANAGE)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/brand" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"brandName": "Nova Mega Mall", "shortName": "Nova Mall", "aiBrandName": "Nova AI", "coreUnitName": "Xu"}'`}
                </pre>
              </div>

              {/* Example 19: Utilities API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocStoreEx19')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List all 18 gaming utility packs
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/utilities" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Create a new utility pack
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/utilities" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"id": "ut_custom_vpn", "title": "VIP Gaming VPN 30-Day Pass", "price": 45000, "stock": 100}'

# 3. Update utility pack metadata
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/utilities/ut_custom_vpn" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"price": 39000, "description": "Ultra-low latency gaming VPN"}'

# 4. Update utility stock (absolute count or +/- delta)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/utilities/ut_custom_vpn/stock" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"stock_quantity": 250}'

# 5. Permanently delete utility pack from D1 and KV
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/utilities/ut_custom_vpn" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Example 20: Growth & Viral API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocStoreEx20')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Read growth config (lucky wheel, check-in, first top-up, leaderboard)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/growth" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Update growth config (partial update supported)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/growth" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"lucky_wheel_enabled": true, "checkin_streak_bonus": 500}'`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'telegram' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs leading-relaxed">
                <span className="font-bold text-cyan-400">{t('admApiExt.akDocTgBannerTitle')}</span> {t('admApiExt.akDocTgBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocTgEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Fetch group metadata (title, description, member count, permissions)
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{ "action": "get_chat" }'

# List group administrators
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{ "action": "get_administrators" }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocTgEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "get_recent_messages",
    "limit": 30,
    "offset": 0
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocTgEx3')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Pin an important announcement message
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "pin_message",
    "message_id": 12345,
    "disable_notification": false
  }'

# 2. Delete spam or rule-violating message
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "delete_message",
    "message_id": 12345
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocTgEx4')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Ban violating member and revoke past messages
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "ban_member",
    "user_id": 987654321,
    "revoke_messages": true
  }'

# Restrict member messaging for 24 hours
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "restrict_member",
    "user_id": 987654321,
    "duration_hours": 24,
    "permissions": {
      "can_send_messages": false,
      "can_send_media_messages": false
    }
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocTgEx5')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/notify \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_NOTIFY" \
  -d '{
    "kind": "new_code",
    "game_slug": "genshin-impact",
    "game_name": "Genshin Impact",
    "codes": ["GENSHINGIFT", "NATLAN2026"],
    "title": "New Natlan Exploration Codes",
    "source_name": "Pine Universal Mall",
    "source_url": "https://universal-mall-shop.pages.dev/code/genshin-impact"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocTgEx6')}
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('admApiExt.akDocTgEx6Desc')}
                </p>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/notify-followers \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_NOTIFY" \\
  -d '{
    "game_slug": "hiep-khach-hanh",
    "game_name": "Hiep Khach Hanh",
    "codes": [
      {
        "code": "HKHVIP888",
        "reward": "100 Diamonds, 5 Epic Gear Chests",
        "expired_at": "31/12/2026",
        "notes": "Newly released by Joy Game Publisher"
      }
    ],
    "source_name": "NPH Joy Game",
    "source_url": "https://universal-mall-shop.pages.dev/game/hiep-khach-hanh"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocTgEx7')}
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('admApiExt.akDocTgEx7Desc')}
                </p>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/send-pending-digest \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_NOTIFY"`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Universal Set Permissions API */}
          {docCategory === 'universal' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs leading-relaxed">
                <span className="font-bold text-purple-400">{t('admApiExt.akDocUniBannerTitle')}</span> {t('admApiExt.akDocUniBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocUniEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/api-keys/set-permissions \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_ADMIN_OR_VERSATILE_KEY" \\
  -d '{
    "key_id": "ak_preset_multi_versatile",
    "scopes": [
      "NEWS_FULL",
      "MISSIONS_FULL",
      "GAMES_FULL",
      "GIVEAWAYS_FULL",
      "SYNC_FULL"
    ]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocUniEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/api-keys/set-permissions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_ADMIN_OR_VERSATILE_KEY',
  },
  body: JSON.stringify({
    key_id: 'ak_preset_multi_versatile',
    scopes: ['NEWS_FULL', 'MISSIONS_FULL', 'SYNC_FULL'],
    description: 'Multi-scope key updated via automated API'
  })
});
const data = await res.json();
console.log('Update result:', data);`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'news' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-500" />
                  {t('admApiExt.akDocNewsEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/news \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "title": "New Game Giftcode Roundup Nov 2026",
    "content": "Detailed article body here...",
    "tags": ["News", "Giftcode"],
    "status": "SCHEDULED",
    "scheduled_publish_at": "2026-11-01T08:00:00.000Z"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-emerald-500" />
                  {t('admApiExt.akDocNewsEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/news/news_123', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_API_KEY_HERE',
  },
  body: JSON.stringify({
    title: 'Updated Article Title',
    content: 'Updated body content...',
    status: 'PUBLISHED'
  })
});
const data = await res.json();
console.log(data);`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'icons' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  {t('admApiExt.akDocIconsEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/games/upload-icon \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "slug": "kof-legend",
    "image_url": "https://play-lh.googleusercontent.com/F3o9a5E96MFcfrjlp526Goj6EMQtnCsp1t9Bwp_Kzg1kUsIKttc3VRVqxxP-NrbyZwKwx7fv8cE4n-Pk99A86g=s0-br30",
    "store_url": "https://play.google.com/store/apps/details?id=com.huanle.kof.sea",
    "verify": true
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  {t('admApiExt.akDocIconsEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/games/upload-icon \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -F "slug=kof-legend" \\
  -F "file=@icon_kyo_512.webp;type=image/webp" \\
  -F "store_url=https://play.google.com/store/apps/details?id=com.huanle.kof.sea"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-sky-400" />
                  {t('admApiExt.akDocIconsEx3')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/games/upload-icon', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_API_KEY_HERE',
  },
  body: JSON.stringify({
    slug: 'kof-legend',
    image_url: 'https://play-lh.googleusercontent.com/...',
    store_url: 'https://play.google.com/store/apps/details?id=com.huanle.kof.sea',
    verify: true,
  }),
});
const data = await res.json();
console.log(data); // { success: true, iconUrl: '/game_icons/kof-legend.webp?v=...', verified: true }`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Games & Codes API (GAMES_MANAGE & GAMES_FULL) */}
          {docCategory === 'games' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-300 text-xs leading-relaxed">
                <span className="font-bold text-teal-400">{t('admApiExt.akDocGamesBannerTitle')}</span> {t('admApiExt.akDocGamesBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-teal-400" />
                  {t('admApiExt.akDocGamesEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "update_game",
    "slug": "sword-x-staff",
    "publisher": "Boltray Games"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-400" />
                  {t('admApiExt.akDocGamesEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "delete_codes",
    "slug": "sword-x-staff",
    "codes": ["LEVELUPNOW", "SXSWITHYOU", "LUCKYGACHA", "SXSFACEBOOK"]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  {t('admApiExt.akDocGamesEx3')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "update_icon_live",
    "slug": "sword-x-staff-funtap",
    "iconUrl": "/game_icons/sword-x-staff.webp"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocGamesEx4')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "update_icon_from_url",
    "slug": "idle-cat-gunner",
    "image_url": "https://play-lh.googleusercontent.com/DP5-B3_N_pnc3SvmC2jXR61qDewhniXTQrIzhLKdVLkmLDcx8FtIi7Eh16KM59HhAHA3bTb0tDk0YP7WMFpUTWc=s0-br30"
  }'`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'missions' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-indigo-400" />
                  {t('admApiExt.akDocMissionsEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/missions/ai/pending?limit=20" \\
  -H "X-API-Key: YOUR_AI_KEY_HERE"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-indigo-400" />
                  {t('admApiExt.akDocMissionsEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/missions/ai/review', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_AI_KEY_HERE',
  },
  body: JSON.stringify({
    submission_id: 'sub_123456789',
    decision: 'APPROVED', // or 'REJECTED'
    reason: 'Valid group post URL with all required hashtags.',
    ai_confidence: 0.98
  })
});
const result = await res.json();
console.log(result);`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'sync' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-500" />
                  {t('admApiExt.akDocSyncEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/sync \\
  -H "Content-Type: application/json" \\
  -H "X-Sync-Key: YOUR_MASTER_KEY_HERE" \\
  -d '{
    "newsArticles": [...],
    "missions": [...]
  }'`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Soft-Delete History & Recovery API (HISTORY_FULL) */}
          {docCategory === 'history' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
                <span className="font-bold text-amber-400">🗂️ {t('apiKeys.historyDocBannerTitle')}</span>{' '}
                {t('apiKeys.historyDocBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  {t('apiKeys.historyDocExample1Title')}
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('apiKeys.historyDocExample1Params')}
                </p>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/admin/history?type=ALL&limit=50&offset=0&include_restored=false" \\
  -H "X-Api-Key: YOUR_HISTORY_OR_ADMIN_KEY"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-emerald-400" />
                  {t('apiKeys.historyDocExample2Title')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST "https://universal-mall-shop.pages.dev/api/admin/history" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_HISTORY_OR_ADMIN_KEY" \\
  -d '{
    "action": "restore",
    "id": "del_sample_record_001"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-400" />
                  {t('apiKeys.historyDocExample3Title')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST "https://universal-mall-shop.pages.dev/api/admin/history" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_HISTORY_OR_ADMIN_KEY" \\
  -d '{
    "action": "soft_delete",
    "recordType": "news",
    "recordId": "news_sample_001",
    "recordSlug": "sample-news-slug",
    "title": "Sample News Title",
    "deleteReason": "Archived by maintenance bot"
  }'`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Giveaways API (GIVEAWAYS_FULL) */}
          {docCategory === 'giveaways' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs leading-relaxed">
                <span className="font-bold text-purple-400">{t('admApiExt.akDocGiveBannerTitle')}</span> {t('admApiExt.akDocGiveBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocGiveEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/giveaways/manage?status=ALL" \\
  -H "X-Api-Key: YOUR_GIVEAWAY_OR_ADMIN_KEY"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocGiveEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X PUT https://universal-mall-shop.pages.dev/api/giveaways/manage \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_GIVEAWAY_OR_ADMIN_KEY" \\
  -d '{
    "action": "ADD_CODES",
    "giveaway_id": "gw_genshin-impact",
    "codes": [
      "GENSHIN_VIP_001",
      "GENSHIN_VIP_002",
      "GENSHIN_VIP_003"
    ]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocGiveEx3')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/giveaways/manage \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_GIVEAWAY_OR_ADMIN_KEY" \\
  -d '{
    "title": "Exclusive Honkai Star Rail VIP Code",
    "game_slug": "honkai-star-rail",
    "game_name": "Honkai: Star Rail",
    "description": "Exclusive VIP code for lucky members.",
    "rewards": "300 Stellar Jades + 50,000 Credits",
    "max_per_user": 1,
    "max_per_ip": 1,
    "cooldown_minutes": 60,
    "virtual_remaining_addition": 25,
    "is_active": true,
    "codes": [
      "HSR_STAR_01",
      "HSR_STAR_02"
    ]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocGiveEx4')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`// 1. Reset global cooldown (users can claim next code immediately)
await fetch('https://universal-mall-shop.pages.dev/api/giveaways/manage', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'YOUR_GIVEAWAY_OR_ADMIN_KEY',
  },
  body: JSON.stringify({
    action: 'RESET_COOLDOWN',
    id: 'gw_genshin-impact',
  }),
});

// 2. Tạm dừng / Kích hoạt lại đợt phát
await fetch('https://universal-mall-shop.pages.dev/api/giveaways/manage', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'YOUR_GIVEAWAY_OR_ADMIN_KEY',
  },
  body: JSON.stringify({
    action: 'TOGGLE_ACTIVE',
    id: 'gw_genshin-impact',
    is_active: false, // or true to re-enable
  }),
});`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Event Scheduler API (EVENT_SCHEDULER_FULL) */}
          {docCategory === 'events' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs leading-relaxed">
                <span className="font-bold text-amber-400">{t('admApiExt.akDocEvtBannerTitle')}</span> {t('admApiExt.akDocEvtBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocEvtEx1')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/event-scheduler?status=ALL" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocEvtEx2')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/event-scheduler \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY" \\
  -d '{
    "title": "VIP Giftcode Drop: Martial Odyssey",
    "subtitle": "Countdown to exclusive member code vault opening",
    "type": "GIVEAWAY",
    "target_id": "gw_giang-ho-ky-ngo",
    "game_slug": "giang-ho-ky-ngo",
    "game_name": "Martial Odyssey",
    "start_time": "2026-11-01T12:00:00.000Z",
    "end_time": "2026-11-01T18:00:00.000Z",
    "countdown_lead_hours": 72,
    "show_top_banner": true,
    "show_in_giveaways": true,
    "theme": "fire",
    "badge_label": "COMING SOON",
    "cta_text": "Claim Now",
    "is_active": true
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocEvtEx3')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Launch LIVE immediately for 120 minutes
curl -X PUT https://universal-mall-shop.pages.dev/api/event-scheduler \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY" \\
  -d '{
    "action": "TRIGGER_LIVE",
    "id": "ev_1793290359485_abc",
    "duration_minutes": 120
  }'

# 2. Extend live window by 60 minutes
curl -X PUT https://universal-mall-shop.pages.dev/api/event-scheduler \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY" \\
  -d '{
    "action": "EXTEND_TIME",
    "id": "ev_1793290359485_abc",
    "extend_minutes": 60
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-amber-400" />
                  {t('admApiExt.akDocEvtEx4')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`// Toggle event active state
await fetch('https://universal-mall-shop.pages.dev/api/event-scheduler', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'YOUR_EVENT_OR_ADMIN_KEY',
  },
  body: JSON.stringify({
    action: 'TOGGLE_ACTIVE',
    id: 'ev_1793290359485_abc',
  }),
});

// Xóa sự kiện
await fetch('https://universal-mall-shop.pages.dev/api/event-scheduler?id=ev_1793290359485_abc', {
  method: 'DELETE',
  headers: {
    'X-Api-Key': 'YOUR_EVENT_OR_ADMIN_KEY',
  },
});`}
                </pre>
              </div>
            </div>
          )}
          {docCategory === 'remote' && (
            <div className="space-y-6 bg-card border border-border p-5 rounded-2xl">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs leading-relaxed space-y-2">
                <div className="flex items-center gap-2 font-bold text-emerald-400 text-sm">
                  <Terminal className="w-4 h-4" />
                  <span>{t('admApiExt.akDocRemoteTitle')}</span>
                </div>
                <p>
                  {t('admApiExt.akDocRemoteDesc')}
                </p>
              </div>

              {/* Module 1: Dashboard Stats */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" />
                  {t('admApiExt.akDocRem1Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem1Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Fetch all real-time executive KPIs
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/dashboard/stats" \
  -H "Authorization: Bearer YOUR_API_KEY"`}
                </pre>
              </div>

              {/* Module 2: Inventory Items Manage */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Boxes className="w-4 h-4 text-purple-400" />
                  {t('admApiExt.akDocRem2Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem2Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List inventory codes for a store pack
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/store/products/sp_12345/codes?status=AVAILABLE&page=1&limit=50" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Batch import new codes (auto-deduplicates & syncs stock)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/store/products/sp_12345/codes" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "codes": ["CODE_A1_XYZ", "CODE_B2_ABC", "CODE_C3_123"]
  }'

# 3. Delete unsold stock codes
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/store/products/sp_12345/codes" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "code_ids": ["code_id_1", "code_id_2"]
  }'`}
                </pre>
              </div>

              {/* Module 3: Marketing FOMO */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-rose-400" />
                  {t('admApiExt.akDocRem3Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem3Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Read current FOMO marketing config
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/marketing/config" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Update FOMO notification config
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/marketing/config" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "fomo_enabled": true,
    "fomo_interval_min": 10,
    "fomo_interval_max": 30,
    "virtual_buyers_count": 88
  }'

# 3. Broadcast an instant simulated purchase event site-wide
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/marketing/trigger" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "type": "PURCHASE_POPUP",
    "buyer_name": "VIP Gamer ***9",
    "product_name": "10,000 Diamonds Pack",
    "game_slug": "3q-dao-dao-dao"
  }'`}
                </pre>
              </div>

              {/* Module 4: Crawler Sources */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Globe className="w-4 h-4 text-cyan-400" />
                  {t('admApiExt.akDocRem4Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem4Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List giftcode crawler sources
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/crawler/sources" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Add a new crawler source
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/crawler/sources" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "name": "GameK VIP Giftcode Feed",
    "url": "https://gamek.vn/giftcode",
    "game_slug": "3q-dao-dao-dao",
    "active": true
  }'

# 3. Trigger immediate giftcode crawl
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/crawler/trigger" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "game_slug": "3q-dao-dao-dao",
    "force": true
  }'`}
                </pre>
              </div>

              {/* Module 5: Notifications */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Mail className="w-4 h-4 text-indigo-400" />
                  {t('admApiExt.akDocRem5Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem5Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. List giftcode newsletter subscribers
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/notifications/subscribers?page=1&limit=50" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Send bulk email broadcast
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/notifications/broadcast" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "subject": "🎁 New VIP Giftcodes Live on Universal Mall!",
    "content_html": "<h2>Hello,</h2><p>Fresh VIP giftcodes are now available to claim!</p>",
    "target_game_slug": "3q-dao-dao-dao"
  }'

# 3. Update email provider settings
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/notifications/settings" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "provider": "resend",
    "sender_name": "Pine Universal Mall",
    "sender_email": "no-reply@codegame.shop"
  }'`}
                </pre>
              </div>

              {/* Module 6: Security Logs */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-500" />
                  {t('admApiExt.akDocRem6Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem6Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Query security audit logs (filter by action, actor, severity)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/security-logs?severity=WARNING&limit=30" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Append a remote agent audit log entry
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/security-logs" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "action": "REMOTE_MAINTENANCE_TRIGGER",
    "severity": "INFO",
    "details": { "module": "database_vacuum", "status": "COMPLETED" }
  }'`}
                </pre>
              </div>

              {/* Module 7: System Settings */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Settings className="w-4 h-4 text-blue-500" />
                  {t('admApiExt.akDocRem7Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem7Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Read current system settings
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/settings" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Enable deposit bonus or toggle maintenance mode
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/settings" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "deposit_bonus_percent": 10,
    "site_announcement": "🔥 10% wallet top-up bonus active all week!",
    "site_announcement_enabled": true
  }'`}
                </pre>
              </div>

              {/* Module 8: Seller 10-Image CDN & Shop Vouchers */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-orange-500" />
                  {t('admApiExt.akDocRem8Title')}
                </h4>
                <div className="text-xs text-muted-foreground">
                  {t('admApiExt.akDocRem8Desc')}
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Upload WebP product image (<= 350 KB) to Edge CDN
curl -X POST "https://universal-mall-shop.pages.dev/api/seller/media/upload" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_SELLER_OR_API_TOKEN" \\
  -d '{ "image_url": "https://example.com/product-photo-1.webp" }'

# 2. Create a seller shop voucher
curl -X POST "https://universal-mall-shop.pages.dev/api/seller/vouchers" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_SELLER_OR_API_TOKEN" \\
  -d '{
    "code": "SHOP30K",
    "title": "New Buyer 30K Off Voucher",
    "discount_type": "FIXED",
    "discount_value": 30,
    "min_order_core": 100,
    "usage_limit": 200
  }'`}
                </pre>
              </div>

              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-orange-500" />
                    {t('admApiExt.akDocRemDhTitle')}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderTierChip('TIER_1')}
                    {renderTierChip('TIER_0')}
                  </div>
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Update 5 mechanism switches & revenue split % (Scope: DEAL_HUNTER_MANAGE)
curl -X PUT "https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_ADMIN_OR_SCOPED_API_KEY" \\
  -d '{
    "master_enabled": true,
    "mech_cross_platform_compare": true,
    "mech_core_cashback": true,
    "split_pct": { "platform": 30, "seller": 20, "buyer_cashback": 50 }
  }'

# 2. Approve 2-step atomic Core cashback settlement (Scope Tier-0: DEAL_HUNTER_SETTLE)
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_TIER0_SETTLE_API_KEY" \\
  -d '{ "action": "approve_settle", "conversion_id": "dhc_sample_001" }'`}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Set Permissions for API Key */}
      {permissionModalKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-2xl bg-card rounded-2xl border border-border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                    {t('admApiExt.akPermModalTitle')}
                    <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 font-mono">
                      {permissionModalKey.id}
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t('admApiExt.akPermModalSubtitle', { name: permissionModalKey.key_name })}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPermissionModalKey(null)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Key Info Banner */}
              <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Key className="w-4 h-4 text-purple-400 shrink-0" />
                  <span className="text-muted-foreground shrink-0 font-medium">{t('admApiExt.akPermModalKeyPrefix')}</span>
                  <span className="font-mono font-semibold text-foreground truncate">
                    {permissionModalKey.key_prefix}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      permissionModalKey.key_prefix,
                      'modal_perm_copy'
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-xs shrink-0 flex items-center gap-1"
                >
                  {copiedKeyId === 'modal_perm_copy' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-500" />
                      <span className="text-emerald-500">{t('admApiExt.akCopiedShort')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Fast Role Bundle Presets Toolbar (3-Tier Multi-Purpose Bundles) */}
              <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                    {t('apiKeys.roleBundlesTitle')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedScopes(selectableApiScopes.map((s) => s.id))}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-purple-600/10 text-purple-600 dark:text-purple-300 hover:bg-purple-600/20 border border-purple-500/30 transition-all"
                    >
                      {t('apiKeys.selectAllBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedScopes([])}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-all"
                    >
                      {t('apiKeys.clearAllBtn')}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('apiKeys.roleBundlesHint')}</p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {ADMIN_ROLE_BUNDLES_UI.filter((b) => !b.isTier0 || capabilities.canCreateAdminFull).map((bundle) => (
                    <button
                      key={bundle.id}
                      type="button"
                      onClick={() =>
                        setSelectedScopes((prev) =>
                          Array.from(new Set([...prev, ...bundle.scopes.filter((s) => selectableApiScopes.some((opt) => opt.id === s))]))
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                        bundle.isTier0
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-purple-500/50 hover:text-purple-600 dark:hover:text-purple-300'
                      }`}
                    >
                      {t(bundle.labelKey)}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={modalScopeSearch}
                  onChange={(e) => setModalScopeSearch(e.target.value)}
                  placeholder={t('apiKeys.modalScopeSearchPlaceholder')}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40"
                />
              </div>

              {/* Permissions Checkbox Grid */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-foreground">
                  {t('apiKeys.multiScopeLabel', { selected: selectedScopes.length, total: selectableApiScopes.length })}
                </div>
                {renderTierLegend()}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {selectableApiScopes
                    .filter((s) => {
                      const q = modalScopeSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        s.id.toLowerCase().includes(q) ||
                        t(s.name).toLowerCase().includes(q) ||
                        t(s.category).toLowerCase().includes(q) ||
                        t(s.description).toLowerCase().includes(q)
                      );
                    })
                    .map((scopeItem) => {
                    const Icon = scopeItem.icon;
                    const isChecked = selectedScopes.includes(scopeItem.id);

                    const toggleScope = () => {
                      if (isChecked) {
                        setSelectedScopes((prev) => prev.filter((id) => id !== scopeItem.id));
                      } else {
                        setSelectedScopes((prev) => [...prev, scopeItem.id]);
                      }
                    };

                    return (
                      <div
                        key={scopeItem.id}
                        onClick={toggleScope}
                        className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 select-none ${
                          isChecked
                            ? 'bg-purple-500/10 border-purple-500/40 shadow-sm'
                            : 'bg-background/60 border-border hover:bg-muted/30'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-md border mt-0.5 flex items-center justify-center shrink-0 transition-colors ${
                            isChecked
                              ? 'bg-purple-600 border-purple-600 text-white'
                              : 'border-muted-foreground/40 bg-card'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-foreground truncate flex items-center gap-1.5">
                              <Icon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                              {t(scopeItem.name)}
                            </span>
                            {renderTierChip(getScopeSecurityTier(scopeItem.id))}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed line-clamp-2">
                            {t(scopeItem.description)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-border bg-muted/20 shrink-0 flex items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground">
                {t('admApiExt.akSelectedScopesCount', { count: selectedScopes.length })}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPermissionModalKey(null)}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-xs font-medium"
                >
                  {t('admApiExt.akCancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleSavePermissions}
                  disabled={isSavingPermissions}
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs shadow-md transition-all flex items-center gap-2"
                >
                  {isSavingPermissions ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {t('admApiExt.akSavingBtn')}
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      {t('admApiExt.akSavePermsBtn')}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create API Key (Supports Single and Multi-Scope) */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-card rounded-2xl border border-border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400">
                  <KeyRound className="w-5 h-5 text-purple-500" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground">{t('admApiExt.akCreateModalTitle')}</h3>
                  <p className="text-xs text-muted-foreground">{t('admApiExt.akCreateModalSubtitle')}</p>
                </div>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateKey} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  {t('admApiExt.akFieldKeyName')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder={t('admApiExt.akFieldKeyNamePlaceholder')}
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-xs sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  required
                />
              </div>

              {/* Mode Selection */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  {t('admApiExt.akFieldKeyType')} <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateMode('MULTI')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      createMode === 'MULTI'
                        ? 'bg-purple-500/10 border-purple-500/50 shadow-sm'
                        : 'bg-background border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                        {t('admApiExt.akModeMultiTitle')}
                      </span>
                      {createMode === 'MULTI' && <Check className="w-3.5 h-3.5 text-purple-400" />}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {t('admApiExt.akModeMultiDesc')}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreateMode('SINGLE')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      createMode === 'SINGLE'
                        ? 'bg-primary/10 border-primary shadow-sm'
                        : 'bg-background border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-indigo-400" />
                        {t('admApiExt.akModeSingleTitle')}
                      </span>
                      {createMode === 'SINGLE' && <Check className="w-3.5 h-3.5 text-primary" />}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {t('admApiExt.akModeSingleDesc')}
                    </div>
                  </button>
                </div>
              </div>

              {/* Multi-Scope Checkboxes */}
              {createMode === 'MULTI' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      {t('apiKeys.multiScopeLabel', { selected: newKeyScopes.length, total: selectableApiScopes.length })}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setNewKeyScopes(
                          newKeyScopes.length === selectableApiScopes.length
                            ? []
                            : selectableApiScopes.map((s) => s.id)
                        )
                      }
                      className="text-[11px] text-purple-400 hover:underline font-semibold"
                    >
                      {newKeyScopes.length === selectableApiScopes.length
                        ? t('apiKeys.clearAllBtn')
                        : t('apiKeys.selectAllBtn')}
                    </button>
                  </div>

                  {/* 1-Click Role Bundles inside Create Modal */}
                  <div className="flex items-center gap-1.5 flex-wrap p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    {ADMIN_ROLE_BUNDLES_UI.filter((b) => !b.isTier0 || capabilities.canCreateAdminFull).map((bundle) => (
                      <button
                        key={bundle.id}
                        type="button"
                        onClick={() =>
                          setNewKeyScopes((prev) =>
                            Array.from(new Set([...prev, ...bundle.scopes.filter((s) => selectableApiScopes.some((opt) => opt.id === s))]))
                          )
                        }
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                          bundle.isTier0
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-purple-500/50'
                        }`}
                      >
                        {t(bundle.labelKey)}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1 border border-border/60 rounded-xl bg-background/50">
                    {selectableApiScopes.map((s) => {
                      const isChecked = newKeyScopes.includes(s.id);
                      return (
                        <div
                          key={s.id}
                          onClick={() => {
                            if (isChecked) {
                              setNewKeyScopes((prev) => prev.filter((id) => id !== s.id));
                            } else {
                              setNewKeyScopes((prev) => [...prev, s.id]);
                            }
                          }}
                          className={`p-2 rounded-lg border cursor-pointer text-xs flex items-center gap-2 select-none ${
                            isChecked
                              ? 'bg-purple-500/10 border-purple-500/40 text-foreground font-semibold'
                              : 'bg-background border-border/80 text-muted-foreground'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              isChecked
                                ? 'bg-purple-600 border-purple-600 text-white'
                                : 'border-muted-foreground/40'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                          <span className="truncate flex-1 min-w-0">{t(s.name).split(' (')[0]}</span>
                          {renderTierChip(getScopeSecurityTier(s.id))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    {t('admApiExt.akFieldSelectScope')} <span className="text-rose-500">*</span>
                  </label>
                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto">
                    {selectableApiScopes.map((s) => {
                      const Icon = s.icon;
                      const isSelected = newKeyScope === s.id;
                      return (
                        <div
                          key={s.id}
                          onClick={() => setNewKeyScope(s.id as ApiKeyScope)}
                          className={`p-2.5 rounded-xl border cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-primary/5 border-primary shadow-sm text-foreground'
                              : 'bg-background/60 border-border hover:bg-muted/40'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Icon className={`w-4 h-4 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                            <div className="flex-1">
                              <div className="text-xs font-bold flex items-center justify-between gap-1.5">
                                <span className="min-w-0 truncate">{t(s.name)}</span>
                                <span className="inline-flex items-center gap-1 shrink-0">
                                  {renderTierChip(getScopeSecurityTier(s.id))}
                                  {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                                </span>
                              </div>
                              <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                                {t(s.description)}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Time-based Permission */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5">
                  <Hourglass className="w-3.5 h-3.5 text-purple-400" />
                  {t('admApiExt.akFieldValidity')}
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 mb-2">
                  {[
                    { id: '30', label: t('admApiExt.akVal30Days') },
                    { id: '90', label: t('admApiExt.akVal90Days') },
                    { id: '365', label: t('admApiExt.akVal1Year') },
                    { id: 'permanent', label: t('admApiExt.akValPermanent') },
                    { id: 'custom', label: t('admApiExt.akValCustom') },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setValidityType(opt.id as any)}
                      className={`py-2 px-2 rounded-xl text-xs font-medium border text-center transition-all ${
                        validityType === opt.id
                          ? 'bg-foreground text-background font-bold border-foreground shadow-sm'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {validityType === 'custom' && (
                  <div className="mt-2">
                    <input
                      type="datetime-local"
                      value={customExpiresAt}
                      onChange={(e) => setCustomExpiresAt(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                      required
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {t('admApiExt.akCustomExpiryHint')}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  {t('admApiExt.akFieldDescLabel')}
                </label>
                <textarea
                  placeholder={t('admApiExt.akFieldDescPlaceholder')}
                  value={newKeyDescription}
                  onChange={(e) => setNewKeyDescription(e.target.value)}
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-border hover:bg-muted text-xs sm:text-sm font-medium transition-colors"
                >
                  {t('admApiExt.akCancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-medium text-xs sm:text-sm shadow-md transition-all flex items-center gap-2"
                >
                  {isCreating ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {t('admApiExt.akCreatingBtn')}
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      {t('admApiExt.akConfirmCreateBtn')}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Extend / Modify Expiration */}
      {extendingKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-card rounded-2xl border border-border shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
                  <Hourglass className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground">{t('admApiExt.akExtendModalTitle')}</h3>
                  <p className="text-xs text-muted-foreground">{t('admApiExt.akExtendModalSubtitle', { name: extendingKey.key_name })}</p>
                </div>
              </div>
              <button
                onClick={() => setExtendingKey(null)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-muted/30 border border-border text-xs space-y-1">
                <div className="text-muted-foreground">{t('admApiExt.akCurrentExpiryLabel')}</div>
                <div className="font-semibold text-foreground">
                  {extendingKey.expires_at
                    ? formatDateTime(extendingKey.expires_at)
                    : t('admApiExt.akPermanentUnlimited')}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-2">
                  {t('admApiExt.akExtendSelectLabel')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { days: 7, label: t('admApiExt.akExtendPlus7') },
                    { days: 30, label: t('admApiExt.akExtendPlus30Rec') },
                    { days: 90, label: t('admApiExt.akExtendPlus90') },
                    { days: 0, label: t('admApiExt.akExtendSetPermanent') },
                  ].map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setExtendDaysOption(opt.days)}
                      className={`p-3 rounded-xl text-xs font-medium border text-center transition-all ${
                        extendDaysOption === opt.days
                          ? 'bg-primary text-primary-foreground font-bold border-primary shadow-sm'
                          : 'bg-background border-border text-foreground hover:bg-muted'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setExtendingKey(null)}
                  className="px-4 py-2.5 rounded-xl border border-border hover:bg-muted text-xs font-medium"
                >
                  {t('admApiExt.akCancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleExtendKey}
                  disabled={isExtending}
                  className="px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-medium text-xs shadow-md transition-all flex items-center gap-2"
                >
                  {isExtending ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      {t('admApiExt.akProcessingBtn')}
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      {t('admApiExt.akSaveExtendBtn')}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reveal Newly Generated Raw Key */}
      {generatedKeyResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-card rounded-2xl border-2 border-emerald-500/50 shadow-2xl overflow-hidden">
            <div className="p-6 bg-gradient-to-br from-emerald-500/10 via-card to-card space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-500">
                  <Sparkles className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">
                    {t('admApiExt.akRevealModalTitle')}
                  </h3>
                  <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                    <span>
                      {t('admApiExt.akRevealKeyLabel')} <strong>{generatedKeyResult.key_name}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs flex items-start gap-2.5 leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span>{t('apiKeys.revealOneTimeNotice')}</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  {t('admApiExt.akRevealRawKeyLabel')}
                </label>
                <div className="flex items-center gap-2 bg-slate-950 p-3 rounded-xl border border-border">
                  <code className="text-emerald-400 font-mono text-xs sm:text-sm select-all break-all flex-1">
                    {generatedKeyResult.raw_key}
                  </code>
                  <button
                    onClick={() => handleCopy(generatedKeyResult.raw_key, 'newly_generated')}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-sm cursor-pointer"
                  >
                    {copiedKeyId === 'newly_generated' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {t('apiKeys.copiedBtn')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        {t('apiKeys.copyBtn')}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  onClick={() => setGeneratedKeyResult(null)}
                  className="px-5 py-2.5 rounded-xl bg-foreground text-background font-semibold text-xs sm:text-sm hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {t('admApiExt.akRevealDoneBtn')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal for Key Rotate / Revoke */}
      {confirmActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-card rounded-2xl border border-border shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl ${
                    confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                      ? 'bg-rose-500/15 text-rose-400'
                      : 'bg-amber-500/15 text-amber-400'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-foreground text-sm sm:text-base">
                  {confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                    ? t('apiKeys.confirmDeleteTitle')
                    : t('apiKeys.confirmRotateTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmActionModal(null)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {confirmActionModal.type === 'ROTATE_MASTER'
                  ? t('apiKeys.confirmRotateMasterDesc')
                  : confirmActionModal.type === 'REVOKE_MASTER'
                  ? t('apiKeys.confirmRevokeMasterDesc')
                  : confirmActionModal.type === 'ROTATE_KEY'
                  ? t('apiKeys.confirmRotateRegularDesc', { name: confirmActionModal.keyItem.key_name })
                  : t('apiKeys.confirmDeleteRegularDesc', { name: confirmActionModal.keyItem.key_name })}
              </p>

              {(confirmActionModal.type === 'ROTATE_MASTER' || confirmActionModal.type === 'REVOKE_MASTER') &&
                masterKey?.has_cloudflare_env_key && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs leading-relaxed flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>{t('apiKeys.confirmMasterEnvStillActiveNotice')}</span>
                  </div>
                )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmActionModal(null)}
                  disabled={isProcessingConfirm}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-xs font-medium cursor-pointer"
                >
                  {t('apiKeys.confirmModalCancel')}
                </button>
                <button
                  type="button"
                  onClick={executeConfirmedAction}
                  disabled={isProcessingConfirm}
                  className={`px-4 py-2 rounded-xl font-semibold text-xs shadow-sm transition-all flex items-center gap-1.5 cursor-pointer ${
                    confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold'
                  }`}
                >
                  {isProcessingConfirm ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY' ? (
                    <Trash2 className="w-3.5 h-3.5" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                      ? t('apiKeys.confirmDeleteAction')
                      : t('apiKeys.confirmRotateAction')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
