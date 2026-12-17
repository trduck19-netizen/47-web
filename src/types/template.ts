/**
 * Universal Template System Types
 * Defines template configurations, snapshots, audit logs, and runtime resolution interfaces
 * for Giveaway, Catalog, Utilities, and Store Products.
 */

export interface GiveawayTemplateConfig {
  // Group 1: Global policies and display settings
  min_account_age_days: number;       // Default: 0
  max_per_user: number;               // Default: 1
  max_per_ip: number;                 // Default: 2
  cooldown_hours: number;             // Default: 1
  cooldown_minutes?: number;          // Cooldown in minutes (default: 60)

  custom_banner_enabled: boolean;     // Default: true
  custom_banner_text: string;         // e.g. "Join our official community group here"
  custom_banner_link: string;         // e.g. "https://zalo.me/g/qdtlmj2tebfa0baraedg"

  custom_success_msg: string;         // Code claim success message
  custom_cooldown_msg: string;        // Cooldown / waiting message
  custom_out_of_stock_msg: string;    // Out-of-stock message

  enable_waiting_room: boolean;       // Default: true
  waiting_users_min: number;          // Default: 0
  waiting_users_max: number;          // Default: 0

  show_claimed_count: boolean;        // Toggle visibility only (virtual_claimed_offset kept separately)
  global_cooldown_seconds: number;    // Sitewide dispensing interval: 0, 30s, 60s, 120s, 180s, 300s, 600s, 900s, 1800s, 2700s, 3600s

  // Group 2: Shared template content with placeholders
  title_pattern: string;              // e.g. "Exclusive code + {game_name}"
  rewards: string;                    // e.g. "Random code"
  description: string;                // e.g. "Valid for 1 account, 1 redemption per type."
}

export interface CatalogTemplateConfig {
  instruction_template: string;       // e.g. "Sign in to {game_name} -> Open Avatar -> Settings -> Redeem Giftcode -> Enter code to receive rewards via Mail."
  copy_button_label: string;          // e.g. "Copy"
  active_status_label: string;        // e.g. "Active"
  expired_status_label: string;       // e.g. "Expired"
  default_badge: string;              // e.g. "Official"
}

export interface UtilityTemplateConfig {
  title_pattern: string;              // "{title}"
  description_template: string;       // e.g. "100% instant digital delivery. 1-for-1 warranty throughout package duration. 24/7 activation support."
  action_button_label: string;        // e.g. "Get Utility"
  default_badge: string;              // e.g. "Authentic"
}

export interface StoreTemplateConfig {
  title_pattern: string;              // "{title}"
  description_template: string;       // e.g. "Licensed giftcode delivered directly from Cloudflare D1 vault immediately after payment confirmation."
  action_button_label: string;        // e.g. "Buy Code Now"
  in_stock_label: string;             // e.g. "In Stock"
  out_of_stock_label: string;         // e.g. "Out of Stock"
  default_badge: string;              // e.g. "Licensed"
}

export interface UniversalTemplatesConfig {
  version: number;
  updated_at: string;
  updated_by?: string;
  giveaway: GiveawayTemplateConfig;
  catalog: CatalogTemplateConfig;
  utility: UtilityTemplateConfig;
  store: StoreTemplateConfig;
}

export interface TemplateSnapshot {
  id: string;
  created_at: string;
  created_by: string;
  scope: 'all' | 'giveaway' | 'catalog' | 'utility' | 'store';
  note: string;
  affected_count: number;
  data: {
    templates: UniversalTemplatesConfig;
    giveaways?: any[];
    utilities?: any[];
    store_products?: any[];
  };
}

export interface TemplateAuditLog {
  id: string;
  timestamp: string;
  actor: string;
  action: 'UPDATE_TEMPLATE' | 'FORCE_APPLY_ALL' | 'RESTORE_SNAPSHOT' | 'TOGGLE_ITEM_TEMPLATE';
  scope: 'all' | 'giveaway' | 'catalog' | 'utility' | 'store';
  target_id?: string;
  target_title?: string;
  affected_count?: number;
  details: string;
}
