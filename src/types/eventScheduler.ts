/**
 * Event Scheduler & Countdown Types
 * Supports automated countdown schedules for Giveaways, Product Flash Sales, and Global Announcements.
 */

export type ScheduledEventType = 'GIVEAWAY' | 'FLASH_SALE_PRODUCT' | 'GLOBAL_ANNOUNCEMENT';

export type ScheduledEventTheme = 'fire' | 'cyber' | 'gold' | 'emerald';

export type ScheduledEventStatus = 'UPCOMING' | 'LIVE' | 'ENDED' | 'HIDDEN';

export interface ScheduledEventRecord {
  id: string; // e.g. "ev_1792345678901_abc"
  title: string; // e.g. "VIP Giftcode Hunt" or "Mega Flash Sale"
  subtitle?: string; // e.g. "Limited supply, countdown to claim now"
  type: ScheduledEventType;
  
  // Linked target entity
  target_id?: string; // Giveaway ID (gw_...) or product ID (ut_...)
  game_slug?: string; // e.g. "3q-dao-dao-dao"
  game_name?: string; // e.g. "3Q Dao Dao Dao"
  target_name?: string; // Giveaway or product display name for quick rendering
  
  // Flash Sale Pricing (for product discount events)
  original_price?: number;
  sale_price?: number;
  discount_percent?: number;
  
  // Schedule timestamps
  start_time: string; // ISO 8601 (event launch timestamp)
  end_time: string; // ISO 8601 (event end timestamp)
  countdown_lead_hours?: number; // Hours before start_time to show countdown (0 = always visible)
  
  // Web display placements
  show_top_banner: boolean; // Global top strip banner
  show_in_giveaways: boolean; // Card in /giveaways
  show_in_store: boolean; // Card in /store and /utilities
  show_in_game_detail: boolean; // Inside game detail modal
  
  // Style & CTA
  theme: ScheduledEventTheme;
  cta_text?: string; // e.g. "View Now", "Claim Code", "Set Reminder"
  cta_link?: string; // Target link when clicked
  badge_label?: string; // e.g. "UPCOMING", "FLASH SALE", "HOT EVENT"
  
  is_active: boolean; // Activation flag toggled by Admin
  created_at: string;
  updated_at?: string;
}

export interface CountdownTimeLeft {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalRemainingMs: number;
  isExpired: boolean;
  status: ScheduledEventStatus;
}
