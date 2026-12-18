import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Gift,
  ShoppingBag,
  Wallet,
  Zap,
  X,
  ChevronRight,
  Sparkles,
  Wrench,
  Flame,
  BellOff,
  PackagePlus,
} from 'lucide-react';
import type { MarketingNotification, ToastPosition } from '../types/marketing';
import { normalizeAsciiLower } from '../utils/asciiNormalize';
import { marketingService } from '../services/marketingService';
import { dataService } from '../services/dataService';
import { contentTranslationService } from '../services/contentTranslationService';
import { useLanguage } from '../context/LanguageContext';
import { normalizeStorefrontLang } from '../i18n/storefrontMultilangText';
import { getActivePlatformWalletEnabled } from '../utils/brandRuntime';
import { isAutomatedBrowserAgent } from '../utils/webMcpRegistration';

const MARKETING_SNOOZE_KEY = 'pine_marketing_toast_snooze_until';

interface MarketingNotificationToastProps {
  onSelectGameSlug?: (slug: string) => void;
  onSelectProduct?: (productId: string) => void;
  onSelectUtility?: (utilityId: string) => void;
  onSelectGiveaway?: (giveawayId: string) => void;
  onOpenWallet?: () => void;
  onExploreClick?: () => void;
}

export const MarketingNotificationToast: React.FC<MarketingNotificationToastProps> = ({
  onSelectGameSlug,
  onSelectProduct,
  onSelectUtility,
  onSelectGiveaway,
  onOpenWallet,
  onExploreClick,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const [notification, setNotification] = useState<MarketingNotification | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
    const [isMobileSearchActive, setIsMobileSearchActive] = useState(false);
  const [isTopLayerModalOpen, setIsTopLayerModalOpen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return Number(document.documentElement.dataset.topLayerModalOpen || '0') > 0;
  });

  useEffect(() => {
    const handleMobileSearchToggle = (e: any) => {
      setIsMobileSearchActive(Boolean(e?.detail?.isOpen));
    };
    const handleTopLayerModalChange = (e: any) => {
      setIsTopLayerModalOpen(Number(e?.detail?.count || 0) > 0);
    };
    window.addEventListener('pine_mobile_search_toggled', handleMobileSearchToggle);
    window.addEventListener('pine_top_layer_modal_change', handleTopLayerModalChange);
    return () => {
      window.removeEventListener('pine_mobile_search_toggled', handleMobileSearchToggle);
      window.removeEventListener('pine_top_layer_modal_change', handleTopLayerModalChange);
    };
  }, []);

  const [toastPosition, setToastPosition] = useState<ToastPosition>(() => {
    return marketingService.getConfig().toastPosition || 'bottom-left';
  });

  useEffect(() => {
    const handleConfigChange = () => {
      setToastPosition(marketingService.getConfig().toastPosition || 'bottom-left');
    };
    window.addEventListener('pine_marketing_config_updated', handleConfigChange);
    return () => window.removeEventListener('pine_marketing_config_updated', handleConfigChange);
  }, []);

  const timerRef = useRef<any>(null);
  const hideTimerRef = useRef<any>(null);
  const dismissTimerRef = useRef<any>(null);
  const initialWelcomeTimerRef = useRef<any>(null);
  const isTabHiddenRef = useRef(false);
  const isHoveredRef = useRef(false);
  const lastToastDismissedTimeRef = useRef<number>(0);
  const currentNotificationIdRef = useRef<string | null>(null);
  const lastDisplayedSlotRef = useRef<number>(-1);
  isHoveredRef.current = isHovered;

  // Check if user has snoozed notifications within the last 1 hour
  const isSnoozed = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    try {
      const saved = localStorage.getItem(MARKETING_SNOOZE_KEY);
      if (saved) {
        const until = parseInt(saved, 10);
        if (!isNaN(until)) {
          if (until > Date.now()) {
            return true;
          } else {
            // Automatically clear expired snooze flag
            localStorage.removeItem(MARKETING_SNOOZE_KEY);
          }
        }
      }
    } catch {}
    return false;
  }, []);

  // Dismiss current notification smoothly
  const dismissNotification = useCallback(() => {
    setIsExiting(true);
    lastToastDismissedTimeRef.current = Date.now();
    const dismissingId = currentNotificationIdRef.current;
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    dismissTimerRef.current = setTimeout(() => {
      // Only hide when the closing toast ID still matches the active ID (avoids hiding a newly shown real event)
      if (currentNotificationIdRef.current === dismissingId) {
        setIsVisible(false);
        setIsExiting(false);
        setNotification(null);
        currentNotificationIdRef.current = null;
      }
      // After closing the current toast, only keep the loop running if FOMO marketing is still enabled
      const activeCfg = marketingService.getConfig();
      if (activeCfg.isEnabled) {
        const nextDelay = marketingService.hasPendingRealEvent() ? 1200 : 1500;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => scheduleRef.current(), nextDelay);
      }
    }, 300);
  }, []);

  // Mute notifications for 1 hour (3600 seconds)
  const snoozeForOneHour = useCallback((e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    try {
      const until = Date.now() + 60 * 60 * 1000;
      localStorage.setItem(MARKETING_SNOOZE_KEY, String(until));
    } catch {}
    dismissNotification();
  }, [dismissNotification]);

  // Display a notification
  const displayNotification = useCallback((notif: MarketingNotification, customDurationMs?: number) => {
    if (isAutomatedBrowserAgent()) return;
    if (isSnoozed()) return;
    if (!getActivePlatformWalletEnabled() && notif.type === 'DEPOSIT_WALLET') return;
    const isTest = Boolean(notif.id && notif.id.startsWith('test_'));
    if (!isTest && !marketingService.isTypeEnabled(notif.type, notif.itemType)) return;

    // Requirement 2: Strictly skip if this event ID was already shown in this browser
    if (notif.id && marketingService.isNotificationProcessed(notif.id)) {
      return;
    }

    // Requirement 1: Anti-spam copy cooldown of 20s max 1 toast per user (key = masked name + action type)
    if (notif.type === 'COPY_CODE') {
      const userKey = notif.userName || 'guest';
      if (!marketingService.canDisplayActionNotification(userKey, 'COPY_CODE', 20000)) {
        return; // Suppress toast while inside the 20s cooldown
      }
      marketingService.recordActionNotificationDisplayed(userKey, 'COPY_CODE');
    }

    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }

    // Safety guard: ensure not a deleted or unlisted product
    let deletedStoreSet = new Set<string>();
    let deletedUtilSet = new Set<string>();
    let deletedGwSet = new Set<string>();
    try {
      if (typeof window !== 'undefined') {
        const rawDelSp = localStorage.getItem('pine_deleted_store_products');
        if (rawDelSp) deletedStoreSet = new Set(JSON.parse(rawDelSp));
        const rawDelUt = localStorage.getItem('pine_deleted_utilities');
        if (rawDelUt) deletedUtilSet = new Set(JSON.parse(rawDelUt));
        const rawDelGw = localStorage.getItem('pine_deleted_giveaways');
        if (rawDelGw) deletedGwSet = new Set(JSON.parse(rawDelGw));
      }
    } catch {}

    if (notif.type === 'BUY_PRODUCT' && notif.productId) {
      if (deletedStoreSet.has(notif.productId) || deletedUtilSet.has(notif.productId)) {
        return;
      }
    }
    if (notif.type === 'CLAIM_GIVEAWAY' && notif.giveawayId) {
      if (deletedGwSet.has(notif.giveawayId)) {
        return;
      }
    }
    if (notif.type === 'RESTOCK_PRODUCT' && notif.productId) {
      if (deletedStoreSet.has(notif.productId) || deletedUtilSet.has(notif.productId) || deletedGwSet.has(notif.productId)) {
        return;
      }
      // MANDATORY RULE: Only announce items that are currently in stock and active on the site
      const realStock = marketingService.getRealStockFor(notif.productId);
      if (realStock <= 0) {
        return;
      }
      const displayStock = marketingService.getDisplayStock(notif.productId, realStock);
      if (displayStock <= 0) {
        return;
      }
    }

    const finalNotif = marketingService.sanitizeNotificationMasking(notif);

    setNotification(finalNotif);
    currentNotificationIdRef.current = finalNotif.id || null;
    setIsVisible(true);
    setIsExiting(false);

    // Mark as processed in marketingService so it is NEVER duplicated or replayed
    if (finalNotif.id) {
      const { currentSlotIndex } = marketingService.getVnDayAnchor();
      marketingService.markNotificationProcessed(finalNotif.id, currentSlotIndex);
      marketingService.removeSlotEvent(finalNotif.id);
    }

    // Always synchronize site counters with fired toasts (strict 1-to-1 parity for both real and virtual events):
    marketingService.recordToastFiredTime();
    if (notif.productId) {
      marketingService.notifyStockChanged(notif.productId, marketingService.getDisplayStock(notif.productId));
      marketingService.notifySoldCountChanged(notif.productId, marketingService.getSoldDisplay({ id: notif.productId }));
    }
    if (notif.giveawayId) {
      marketingService.notifyStockChanged(notif.giveawayId, marketingService.getDisplayStock(notif.giveawayId));
      marketingService.notifySoldCountChanged(notif.giveawayId, marketingService.getClaimedDisplay({ id: notif.giveawayId }));
    }
    if (notif.type === 'COPY_CODE') {
      const isSelf = Boolean(
        (notif as any).isSelfClick ||
        (notif as any).localOrigin ||
        (notif.id && marketingService.isSelfClickToast(notif.id))
      );
      if (!isSelf) {
        marketingService.incrementLiveCounter(1, notif.id);
      } else {
        marketingService.broadcastCurrentCount();
      }
    }

    const config = marketingService.getConfig();
    const defaultDuration = Math.max(3, config.displayDuration || 5) * 1000;
    const duration = customDurationMs !== undefined ? customDurationMs : defaultDuration;

    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (!isHoveredRef.current) {
        dismissNotification();
      }
    }, duration);
  }, [dismissNotification, isSnoozed]);

  // Helper to fetch current datasets
  const getDatasets = useCallback(() => {
    const games = typeof dataService.getGames === 'function' ? dataService.getGames() : [];
    const storeProducts = typeof dataService.getStoreProducts === 'function' ? dataService.getStoreProducts() : [];
    const utilityProducts = typeof dataService.getUtilityProducts === 'function' ? dataService.getUtilityProducts() : [];
    const giveaways = typeof dataService.getGiveaways === 'function' ? dataService.getGiveaways().filter((g) => g && g.is_active !== false) : [];
    let inventory: any[] = [];
    try {
      const invRaw = localStorage.getItem('pine_admin_inventory_v4');
      if (invRaw) inventory = JSON.parse(invRaw);
    } catch {}
    return { games, storeProducts, utilityProducts, giveaways, inventory };
  }, []);

  // Globally Synchronized Server Ledger Scheduler (Slot Clock Synchronized Engine)
  const scheduleDeterministicSlot = useCallback(() => {
    try {
      const config = marketingService.getConfig();
      if (!config.isEnabled) return;
      if (isTabHiddenRef.current) return;
      if (isSnoozed()) {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => scheduleRef.current(), 10000);
        return;
      }

      // Display duration must be shorter than the 10s slot cadence: max 4s to prevent overlap
      const maxDisplayDurationMs = 4000;
      const displayDurationMs = Math.min(maxDisplayDurationMs, Math.max(2500, Number(config.displayDuration) * 1000 || 4000));

      // =========================================================================
      // 1. LOCAL REAL USER EVENTS (Local click feedback - Top Priority, bypasses slot schedule)
      // =========================================================================
      const calibratedNow = marketingService.getCalibratedNow();
      const { dayStartMs, currentSlotIndex } = marketingService.getVnDayAnchor(calibratedNow);

      if (marketingService.hasPendingRealEvent()) {
        const nextRealEvent = marketingService.peekRealEvent();
        if (nextRealEvent) {
          marketingService.popRealEvent();
          // Deduplication check: Do not show if this real event ID has already been displayed
          if (nextRealEvent.id && marketingService.isNotificationProcessed(nextRealEvent.id)) {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => scheduleRef.current(), 100);
            return;
          }
          // Enforce per-user 20s anti-spam copy cooldown
          if (nextRealEvent.type === 'COPY_CODE' && !marketingService.canDisplayActionNotification(nextRealEvent.userName || '', 'COPY_CODE', 20000)) {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => scheduleRef.current(), 100);
            return;
          }

          // Requirement 2: Mark the current slot as served by a real event and drop it from the slot table to avoid duplicate display
          lastDisplayedSlotRef.current = currentSlotIndex;
          if (nextRealEvent.id) {
            marketingService.removeSlotEvent(nextRealEvent.id);
          }

          displayNotification(nextRealEvent, displayDurationMs);
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => scheduleRef.current(), displayDurationMs + 1000);
          return;
        }
      }

      // =========================================================================
      // 2. AUTHORITATIVE SERVER LEDGER EVENTS (Slot Clock Synchronized Engine)
      // Every browser displays the CURRENT SLOT event using the calibrated clock.
      // The same slot yields the same notification across all clients. No random replay.
      // Newly opened browsers and resumed background tabs both start from the current slot.
      // =========================================================================
      const slotDurationMs = 10000; // Fixed system-wide 10s slot interval
      const slotStartMs = dayStartMs + currentSlotIndex * slotDurationMs;
      const slotEndMs = slotStartMs + slotDurationMs;
      const slotFireTimeMs = slotStartMs + 1500; // 1.5s mark within the slot
      const slotHideTimeMs = slotFireTimeMs + displayDurationMs; // 5.5s mark (4s duration)

      // Case A: This slot was ALREADY DISPLAYED on this browser
      if (lastDisplayedSlotRef.current === currentSlotIndex) {
        // Already displayed in this slot -> Wait until the 1.5s mark of the next slot
        const msToNextSlot = Math.max(300, slotEndMs - calibratedNow + 1500);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => scheduleRef.current(), msToNextSlot);
        return;
      }

      // Case B: This slot has NOT YET BEEN DISPLAYED on this browser
      // B.1: Current slot fire time has not arrived yet
      if (calibratedNow < slotFireTimeMs) {
        const msWait = Math.max(50, slotFireTimeMs - calibratedNow);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => scheduleRef.current(), msWait);
        return;
      }

      // B.2: Inside the valid display window of the current slot (1.5s to 8.0s of the 10s slot)
      if (calibratedNow >= slotFireTimeMs && calibratedNow < slotEndMs - 2000) {
        let currentSlotEvt = marketingService.getCurrentSlotEvent(currentSlotIndex);
        // Fallback: If no exact slotIndex match, pick the next event from the server ledger queue so the slot is not empty
        if (!currentSlotEvt) {
          currentSlotEvt = marketingService.getNextLedgerEvent() || marketingService.getLatestLedgerEvent();
        }

        if (currentSlotEvt) {
          const datasets = getDatasets();
          let isValid = true;

          // Requirement 2: Strictly skip if this event was already displayed on this browser
          if (currentSlotEvt.id && marketingService.isNotificationProcessed(currentSlotEvt.id)) {
            isValid = false;
          }

          // Requirement 1: Skip if this copy event is within the 20s cooldown for that user
          if (currentSlotEvt.type === 'COPY_CODE' && !marketingService.canDisplayActionNotification(currentSlotEvt.userName || '', 'COPY_CODE', 20000)) {
            isValid = false;
          }

          let deletedStoreSet = new Set<string>();
          let deletedUtilSet = new Set<string>();
          let deletedGwSet = new Set<string>();
          try {
            if (typeof window !== 'undefined') {
              const rawDelSp = localStorage.getItem('pine_deleted_store_products');
              if (rawDelSp) deletedStoreSet = new Set(JSON.parse(rawDelSp));
              const rawDelUt = localStorage.getItem('pine_deleted_utilities');
              if (rawDelUt) deletedUtilSet = new Set(JSON.parse(rawDelUt));
              const rawDelGw = localStorage.getItem('pine_deleted_giveaways');
              if (rawDelGw) deletedGwSet = new Set(JSON.parse(rawDelGw));
            }
          } catch {}

          if (currentSlotEvt.type === 'BUY_PRODUCT' && currentSlotEvt.productId) {
            if (deletedStoreSet.has(currentSlotEvt.productId) || deletedUtilSet.has(currentSlotEvt.productId)) {
              isValid = false;
            } else {
              const storeProd = (datasets.storeProducts || []).find((p) => p && p.id === currentSlotEvt.productId);
              const utilProd = (datasets.utilityProducts || []).find((u) => u && u.id === currentSlotEvt.productId);
              const prod = storeProd || utilProd;
              if (prod && prod.is_active === false) isValid = false;
            }
          } else if (currentSlotEvt.type === 'CLAIM_GIVEAWAY' && currentSlotEvt.giveawayId) {
            if (deletedGwSet.has(currentSlotEvt.giveawayId)) {
              isValid = false;
            } else {
              const gw = (datasets.giveaways || []).find((g) => g && g.id === currentSlotEvt.giveawayId);
              if (gw && gw.is_active === false) isValid = false;
            }
          }

          if (isValid && !marketingService.isTypeEnabled(currentSlotEvt.type, currentSlotEvt.itemType)) {
            isValid = false;
          }

          if (isValid) {
            lastDisplayedSlotRef.current = currentSlotIndex;
            // Catch-up display within the remaining slot window (min 2s, max 4s)
            const remainingDurationMs = Math.min(displayDurationMs, Math.max(2000, slotEndMs - calibratedNow - 500));
            displayNotification(currentSlotEvt, remainingDurationMs);
            const msToNextSlot = Math.max(1000, slotEndMs - calibratedNow + 1500);
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => scheduleRef.current(), msToNextSlot);
            return;
          }
        } else {
          // No event yet for the current slot from the server ledger:
          // Retry quickly after 500ms while still inside the slot window to wait for poller backfill
          if (calibratedNow < slotEndMs - 2500) {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => scheduleRef.current(), 500);
            return;
          }
        }
      }

      // B.3: Past the valid display window of the current slot (after 8.0s)
      // On initial visit (no toast shown yet), fire the latest event immediately so first toast arrives within <= 20s (~3-4s typical)
      if (lastDisplayedSlotRef.current === -1) {
        const welcomeEvt = marketingService.getLatestLedgerEvent() || marketingService.getCurrentSlotEvent(currentSlotIndex);
        if (welcomeEvt && !marketingService.isNotificationProcessed(welcomeEvt.id || '')) {
          lastDisplayedSlotRef.current = currentSlotIndex;
          displayNotification(welcomeEvt, 3500);
          const msToNextSlot = Math.max(1000, slotEndMs - calibratedNow + 1500);
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => scheduleRef.current(), msToNextSlot);
          return;
        }
      }

      // Mark this slot as skipped to STRICTLY PREVENT REPLAY (slot deduplication, no random replay)
      lastDisplayedSlotRef.current = currentSlotIndex;
      const msToNextSlot = Math.max(500, slotEndMs - calibratedNow + 1500);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => scheduleRef.current(), msToNextSlot);
    } catch (err) {
      console.warn('[MarketingToast] Error scheduling slot event:', err);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => scheduleRef.current(), 5000);
    }
  }, [displayNotification, getDatasets, isSnoozed]);

  // Stable reference for timer loops
  const scheduleRef = useRef<() => void>(() => {});
  scheduleRef.current = scheduleDeterministicSlot;

  // Handle visibility changes (Pause when tab hidden, re-sync to exact clock slot on resume)
  useEffect(() => {
    const handleVisibility = () => {
      isTabHiddenRef.current = document.visibilityState === 'hidden';
      if (isTabHiddenRef.current) {
        if (timerRef.current) clearTimeout(timerRef.current);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      } else {
        if (timerRef.current) clearTimeout(timerRef.current);
        // Immediately sync to the deterministic slot when user returns to tab
        scheduleRef.current();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Listen for clear snooze event from Admin or reset triggers
  useEffect(() => {
    const handleClearSnooze = () => {
      try {
        localStorage.removeItem(MARKETING_SNOOZE_KEY);
      } catch {}
      // Immediately kick off schedule when snooze cleared
      scheduleRef.current();
    };
    window.addEventListener('pine_clear_marketing_snooze', handleClearSnooze);
    return () => window.removeEventListener('pine_clear_marketing_snooze', handleClearSnooze);
  }, []);

  // Cross-tab sync: Listen for events already shown in other tabs of the same browser
  useEffect(() => {
    const handleNotifProcessed = (e: any) => {
      const detail = e.detail;
      if (!detail) return;
      if (typeof detail.slotIndex === 'number') {
        lastDisplayedSlotRef.current = detail.slotIndex;
      }
      if (detail.notifId && currentNotificationIdRef.current === detail.notifId) {
        dismissNotification();
      }
    };
    window.addEventListener('pine_notif_processed', handleNotifProcessed);
    return () => window.removeEventListener('pine_notif_processed', handleNotifProcessed);
  }, [dismissNotification]);

  // Subscribe to real actions (local or broadcast)
  useEffect(() => {
    const unsubscribe = marketingService.subscribeNotification((event) => {
      if (event && !isTabHiddenRef.current && !isSnoozed()) {
        if (event.id && marketingService.isNotificationProcessed(event.id)) return;
        if (event.type === 'COPY_CODE' && !marketingService.canDisplayActionNotification(event.userName || '', 'COPY_CODE', 20000)) return;

        const { currentSlotIndex } = marketingService.getVnDayAnchor();
        lastDisplayedSlotRef.current = currentSlotIndex;
        if (event.id) {
          marketingService.removeSlotEvent(event.id);
        }

        const config = marketingService.getConfig();
        const displayDurationMs = Math.min(4000, Math.max(2500, Number(config.displayDuration) * 1000 || 4000));
        displayNotification(event, displayDurationMs);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          scheduleRef.current();
        }, displayDurationMs + 1000);
      }
    });
    return () => unsubscribe();
  }, [displayNotification, isSnoozed]);

  // Listen for ledger events arriving from poller or edge sync
  useEffect(() => {
    const handleNewEvents = () => {
      if (isTabHiddenRef.current || isSnoozed()) return;
      if (!currentNotificationIdRef.current) {
        if (timerRef.current) clearTimeout(timerRef.current);
        // Immediately catch up inside the slot window once server ledger events arrive
        scheduleRef.current();
      }
    };

    window.addEventListener('pine_new_ledger_events_available', handleNewEvents);
    window.addEventListener('pine_new_real_events_available', handleNewEvents);
    return () => {
      window.removeEventListener('pine_new_ledger_events_available', handleNewEvents);
      window.removeEventListener('pine_new_real_events_available', handleNewEvents);
    };
  }, [isSnoozed]);

  // Initial startup: calibrate with server atomic time, trigger welcome toast from server ledger & kick off schedule
  useEffect(() => {
    const config = marketingService.getConfig();
    if (!config.isEnabled) return;

    let isMounted = true;

    // 1. Initial Welcome Toast: Trigger right after initialDelay from server ledger events (ensures <= 20s, default 3s)
    const initDelaySec = Math.max(1, Math.min(10, Number(config.initialDelay) || 3));
    initialWelcomeTimerRef.current = setTimeout(() => {
      if (!isMounted || isTabHiddenRef.current || isSnoozed()) return;
      if (!marketingService.getConfig().isEnabled) return;
      if (!currentNotificationIdRef.current) {
        const welcomeEvt = marketingService.getLatestLedgerEvent() || marketingService.getCurrentSlotEvent(marketingService.getVnDayAnchor().currentSlotIndex);
        if (welcomeEvt && !marketingService.isNotificationProcessed(welcomeEvt.id || '')) {
          const displayDurationMs = Math.min(4000, Math.max(2500, Number(config.displayDuration) * 1000 || 4000));
          displayNotification(welcomeEvt, displayDurationMs);
          const { currentSlotIndex } = marketingService.getVnDayAnchor();
          lastDisplayedSlotRef.current = currentSlotIndex;
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => scheduleRef.current(), displayDurationMs + 1000);
          return;
        }
        scheduleRef.current();
      }
    }, initDelaySec * 1000);

    // 2. Calibrate atomic clock and sync stats & events immediately from edge server (/api/realtime-events)
    fetch(`/api/realtime-events?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (!isMounted) return;
        if (data && typeof data.server_time === 'number') {
          marketingService.calibrateServerTime(data.server_time);
        }
        if (data && data.success) {
          marketingService.syncFromHub(
            data.events,
            data.master_copy_clicks,
            data.real_product_sold_counts,
            data.real_giveaway_claimed_counts,
            data.master_copy_clicks_date,
            data.counters,
            data.peak_product_sold_counts,
            data.peak_giveaway_claimed_counts,
            data.lowest_product_stock,
            data.lowest_giveaway_remaining
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) {
          scheduleRef.current();
        }
      });

    return () => {
      isMounted = false;
      if (initialWelcomeTimerRef.current) clearTimeout(initialWelcomeTimerRef.current);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [displayNotification, getDatasets, isSnoozed]);

  // Listen for config updates or manual test triggers
  useEffect(() => {
    const handleConfigUpdate = () => {
      const newConfig = marketingService.getConfig();
      if (!newConfig.isEnabled) {
        if (initialWelcomeTimerRef.current) {
          clearTimeout(initialWelcomeTimerRef.current);
          initialWelcomeTimerRef.current = null;
        }
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        if (hideTimerRef.current) {
          clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        dismissNotification();
      } else {
        if (timerRef.current) clearTimeout(timerRef.current);
        scheduleRef.current();
      }
    };

    const handleTestTrigger = () => {
      const datasets = getDatasets();
      const testNotif = marketingService.generateNextNotification(
        datasets.games,
        datasets.storeProducts,
        datasets.inventory,
        datasets.utilityProducts,
        datasets.giveaways
      );
      if (testNotif) displayNotification(testNotif);
    };

    window.addEventListener('pine_marketing_config_updated', handleConfigUpdate);
    window.addEventListener('storage', handleConfigUpdate);
    window.addEventListener('pine_trigger_marketing_test', handleTestTrigger);

    return () => {
      window.removeEventListener('pine_marketing_config_updated', handleConfigUpdate);
      window.removeEventListener('storage', handleConfigUpdate);
      window.removeEventListener('pine_trigger_marketing_test', handleTestTrigger);
    };
  }, [dismissNotification, displayNotification, getDatasets]);

  // Handle click on the toast
  const handleClickToast = () => {
    if (!notification) return;

    if (notification.type === 'COPY_CODE' && notification.gameSlug) {
      onSelectGameSlug?.(notification.gameSlug);
      dismissNotification();
    } else if (notification.type === 'BUY_PRODUCT' && notification.productId) {
      if (notification.itemType === 'utility') {
        onSelectUtility ? onSelectUtility(notification.productId) : onSelectProduct?.(notification.productId);
      } else {
        onSelectProduct?.(notification.productId);
      }
      dismissNotification();
    } else if (notification.type === 'CLAIM_GIVEAWAY' && notification.giveawayId) {
      if (onSelectGiveaway) {
        onSelectGiveaway(notification.giveawayId);
      } else {
        onExploreClick?.();
      }
      dismissNotification();
    } else if (notification.type === 'DEPOSIT_WALLET') {
      if (getActivePlatformWalletEnabled()) {
        onOpenWallet?.();
      }
      dismissNotification();
    } else if (notification.type === 'RESTOCK_PRODUCT' && notification.productId) {
      if (notification.itemType === 'utility') {
        onSelectUtility ? onSelectUtility(notification.productId) : onSelectProduct?.(notification.productId);
      } else if (notification.itemType === 'giveaway') {
        onSelectGiveaway ? onSelectGiveaway(notification.productId) : onExploreClick?.();
      } else {
        onSelectProduct?.(notification.productId);
      }
      dismissNotification();
    } else if (notification.type === 'STATS_COPY') {
      onExploreClick?.();
      dismissNotification();
    } else {
      onExploreClick?.();
      dismissNotification();
    }
  };

  if (isMobileSearchActive || isTopLayerModalOpen || !notification || !isVisible || !marketingService.getConfig().isEnabled) return null;
  if (typeof document === 'undefined') return null;

  // Icon & Theme per notification type
  const getTypeMeta = () => {
    switch (notification.type) {
      case 'COPY_CODE':
        return {
          icon: Gift,
          badgeColor: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          dotColor: 'bg-emerald-400',
          hoverBorder: 'hover:border-emerald-500/50',
        };
      case 'BUY_PRODUCT':
        if (notification.itemType === 'utility') {
          return {
            icon: Wrench,
            badgeColor: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
            dotColor: 'bg-teal-400',
            hoverBorder: 'hover:border-teal-500/50',
          };
        }
        return {
          icon: ShoppingBag,
          badgeColor: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
          dotColor: 'bg-indigo-400',
          hoverBorder: 'hover:border-indigo-500/50',
        };
      case 'RESTOCK_PRODUCT':
        return {
          icon: PackagePlus,
          badgeColor: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          dotColor: 'bg-emerald-400',
          hoverBorder: 'hover:border-emerald-500/50',
        };
      case 'CLAIM_GIVEAWAY':
        return {
          icon: Flame,
          badgeColor: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
          dotColor: 'bg-rose-400',
          hoverBorder: 'hover:border-rose-500/50',
        };
      case 'DEPOSIT_WALLET':
        return {
          icon: Wallet,
          badgeColor: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
          dotColor: 'bg-amber-400',
          hoverBorder: 'hover:border-amber-500/50',
        };
      case 'STATS_COPY':
      default:
        return {
          icon: Zap,
          badgeColor: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
          dotColor: 'bg-cyan-400',
          hoverBorder: 'hover:border-cyan-500/50',
        };
    }
  };

  const getPositionStyles = (pos: ToastPosition) => {
    switch (pos) {
      case 'bottom-right':
        return {
          placement: 'bottom-[132px] left-3 right-3 sm:left-auto sm:right-4 sm:bottom-[78px] lg:bottom-[80px]',
          exitClass: 'opacity-0 translate-y-2 pointer-events-none',
        };
      case 'top-left':
        return {
          placement: 'top-20 bottom-auto left-3 right-3 sm:right-auto sm:left-6 sm:top-24 sm:bottom-auto',
          exitClass: 'opacity-0 -translate-y-2 pointer-events-none',
        };
      case 'top-right':
        return {
          placement: 'top-20 bottom-auto left-3 right-3 sm:left-auto sm:right-6 sm:top-24 sm:bottom-auto',
          exitClass: 'opacity-0 -translate-y-2 pointer-events-none',
        };
      case 'bottom-left':
      default:
        return {
          placement: 'bottom-24 left-3 right-3 sm:right-auto sm:left-6 sm:bottom-8 lg:bottom-10',
          exitClass: 'opacity-0 translate-y-2 pointer-events-none',
        };
    }
  };

  const meta = getTypeMeta();
  const IconComponent = meta.icon;
  const posStyle = getPositionStyles(toastPosition);

  const activeToastLang = normalizeStorefrontLang(language);
  const shouldTranslateFromVi =
    activeToastLang !== 'vi' ||
    (typeof window !== 'undefined' &&
      /^\/(en|zh|lo|th|ru)(?:\/|$)/i.test(window.location.pathname));

  const localizeToastActor = (rawActor?: string): string => {
    const trimmed = (rawActor || '').trim();
    if (!trimmed) return t('mall.socialToast.customer');
    if (!shouldTranslateFromVi) return trimmed;

    const guestMatch = trimmed.match(/^Kh[a\u00e1]ch\s*#(.*)$/i);
    if (guestMatch) {
      return t('mall.socialToast.guestPrefix', { code: guestMatch[1].trim() });
    }
    const actorAscii = normalizeAsciiLower(trimmed);
    if (actorAscii === 'khach hang') return t('mall.socialToast.customer');
    if (actorAscii === 'khach') return t('mall.socialToast.guest');
    if (actorAscii === 'thanh vien') return t('mall.socialToast.member');
    if (actorAscii === 'he thong') return t('mall.socialToast.system');
    return trimmed;
  };

  const localizeToastAmount = (rawAmount: string): string => {
    const trimmed = (rawAmount || '').trim();
    if (!shouldTranslateFromVi || !trimmed) return trimmed;
    return trimmed
      .replace(/(\d{1,3}(?:\.\d{3})+)\s*[\u0111\u20ab]/gi, (_m, digits: string) =>
        formatCurrency(Number(digits.replace(/\./g, '')))
      )
      .replace(/(\d+)\s*[\u0111\u20ab]/gi, (_m, digits: string) => formatCurrency(Number(digits)));
  };

  const localizeToastItemTitle = (rawTitle?: string): string => {
    const trimmed = (rawTitle || '').trim();
    if (!shouldTranslateFromVi || !trimmed) return trimmed;

    let resolved = trimmed;
    if (notification?.productId) {
      const storeProds = typeof dataService.getStoreProducts === 'function' ? dataService.getStoreProducts() : [];
      const matchedProd = storeProds.find((p) => p && p.id === notification.productId);
      if (matchedProd && (matchedProd as any).title_en) {
        resolved = String((matchedProd as any).title_en).trim();
      } else {
        const directTrans = contentTranslationService.translateField(
          'product',
          notification.productId,
          'name',
          resolved,
          activeToastLang
        );
        resolved =
          directTrans !== resolved
            ? directTrans
            : contentTranslationService.translateField('product', notification.productId, 'name', resolved, 'en');
      }
    }

    return resolved
      .replace(/\s*-\s*N\u1ea1p Game\s*&\s*G\u00f3i Qu\u00e0 T\u1eb7ng/gi, ` - ${t('sfCoreExt.toastTopupGiftSuffix')}`)
      .replace(/^Code ri\u00eang\s+/i, `${t('sfCoreExt.toastExclusiveCodePrefix')} `)
      .replace(/^S\u1ef1 ki\u1ec7n\s+/i, `${t('sfCoreExt.toastEventPrefix')} `)
      .replace(/^G\u00f3i Qu\u00e0 T\u1eb7ng\s*#(\d+)/i, (_m, num: string) => t('sfCoreExt.toastGiftPackageNum', { num }))
      .replace(/^M\u00e3 Qu\u00e0 T\u1eb7ng M\u1eb7c \u0110\u1ecbnh$/i, t('sfCoreExt.toastDefaultGiftcode'))
      .replace(/^G\u00f3i n\u1ea1p\s+/i, `${t('sfCoreExt.toastTopupPackPrefix')} `)
      .replace(/^Th\u1ebb n\u1ea1p\s+/i, `${t('sfCoreExt.toastTopupCardPrefix')} `);
  };

  // Dynamic message localization (6-language storefront) - Pure computation, zero hooks
  const getDisplayMessage = () => {
    if (!notification?.message) return '';
    const raw = notification.message.trim();
    const rawAscii = normalizeAsciiLower(raw);

    if (shouldTranslateFromVi) {
      // Pattern 1: STATS_COPY
      if (
        notification.type === 'STATS_COPY' ||
        rawAscii.includes('luot sao chep giftcode') ||
        rawAscii.includes('giftcode copies today')
      ) {
        const statsMatch = rawAscii.match(/(?:he thong vua ghi nhan|hom nay da co|system just recorded)\s+([\d.,]+)/i);
        const rawCount = statsMatch ? statsMatch[1] : (rawAscii.match(/([\d.,]+)\s+(?:luot sao chep|giftcode copies)/i)?.[1] || '');
        const normalizedCount = rawCount.replace(/\./g, ',');
        return t('mall.socialToast.trendingMessage', { count: normalizedCount || '1,000+' });
      }

      // Pattern 2: COPY_CODE
      if (rawAscii.includes('vua sao chep') || rawAscii.includes('just copied') || notification.type === 'COPY_CODE') {
        const copyMatch = rawAscii.match(/^(.*?)\s+vua sao chep\s+(?:tat ca\s+(\d+)|(\d+))?\s*(?:ma code cho|ma giftcode cho|giftcode game|giftcode)?\s*(.*)$/i);
        if (copyMatch) {
          const user = localizeToastActor(notification.userName || copyMatch[1]);
          const countNum = parseInt(copyMatch[2] || copyMatch[3] || '1', 10) || 1;
          const game = (notification.gameName || copyMatch[4]?.trim() || t('sfCoreExt.toastFallbackGame'));
          return countNum > 1
            ? t('mall.socialToast.copiedMultiple', { user, count: countNum, game })
            : t('mall.socialToast.copiedSingle', { user, game });
        }
        const enCopyMatch = raw.match(/^(.*?)\s+just copied\s+(?:all\s+(\d+)|(\d+)|a)?\s*(?:giftcodes?|codes?)\s+for\s+(.*)$/i);
        if (enCopyMatch) {
          const user = localizeToastActor(enCopyMatch[1] || notification.userName);
          const countNum = parseInt(enCopyMatch[2] || enCopyMatch[3] || '1', 10) || 1;
          const game = enCopyMatch[4]?.trim() || notification.gameName || t('sfCoreExt.toastFallbackGame');
          return countNum > 1
            ? t('mall.socialToast.copiedMultiple', { user, count: countNum, game })
            : t('mall.socialToast.copiedSingle', { user, game });
        }
        return t('mall.socialToast.copiedSingle', {
          user: localizeToastActor(notification.userName),
          game: notification.gameName || t('sfCoreExt.toastFallbackGame'),
        });
      }

      // Pattern 3: BUY_PRODUCT
      if (rawAscii.includes('vua mua') || rawAscii.includes('just purchased') || notification.type === 'BUY_PRODUCT') {
        const buyMatch = rawAscii.match(/^(.*?)\s+(?:vua mua(?: thanh cong)?|just purchased)\s+(?:(\d+x)\s+)?(.*)$/i);
        if (buyMatch) {
          const user = localizeToastActor(notification.userName || buyMatch[1]);
          const qty = buyMatch[2] ? `${buyMatch[2]} ` : '';
          const item = localizeToastItemTitle(notification.productName || buyMatch[3] || t('sfCoreExt.toastFallbackPackage'));
          return t('mall.socialToast.purchasedItem', { user, item: `${qty}${item}` });
        }
        return t('mall.socialToast.purchasedItem', {
          user: localizeToastActor(notification.userName),
          item: localizeToastItemTitle(notification.productName || t('sfCoreExt.toastFallbackPackage')),
        });
      }

      // Pattern 4: DEPOSIT_WALLET
      if (
        rawAscii.includes('vua nap') ||
        rawAscii.includes('vua duoc nap') ||
        rawAscii.includes('just topped up') ||
        notification.type === 'DEPOSIT_WALLET'
      ) {
        const creditedMatch = rawAscii.match(/^(.*?)\s+vua duoc nap\s+\+?([\d.,]+)\s*core(?:\s+vao vi)?/i);
        if (creditedMatch) {
          const user = localizeToastActor(notification.userName || creditedMatch[1]);
          const amount = creditedMatch[2].replace(/\./g, ',');
          return t('mall.socialToast.creditedCore', { user, amount });
        }

        const depositMatch = rawAscii.match(/^(.*?)\s+vua nap(?: thanh cong)?\s+([\d.,]+\s*(?:d|vnd|core)?)\s*(\(\+[\d.,]+\s*core\))?\s*(qua sepay|vao vi core)?(.*)$/i);
        if (depositMatch) {
          const user = localizeToastActor(notification.userName || depositMatch[1]);
          const baseAmount = localizeToastAmount(depositMatch[2] || '');
          const bonusCore = depositMatch[3] ? ` ${depositMatch[3].replace(/\./g, ',')}` : '';
          const fullAmount = `${baseAmount}${bonusCore}`.trim();
          const channel = (depositMatch[4] || '').toLowerCase();
          if (channel === 'qua sepay') {
            return t('mall.socialToast.toppedUpViaSepay', { user, amount: fullAmount });
          }
          if (channel === 'vao vi core') {
            return t('mall.socialToast.toppedUpCoreWallet', { user, amount: fullAmount });
          }
          return t('mall.socialToast.toppedUpGeneric', { user, amount: fullAmount });
        }

        return t('mall.socialToast.toppedUpGeneric', {
          user: localizeToastActor(notification.userName),
          amount: 'Core',
        });
      }

      // Pattern 5: CLAIM_GIVEAWAY
      if (rawAscii.includes('vua nhan') || rawAscii.includes('just claimed') || notification.type === 'CLAIM_GIVEAWAY') {
        const claimMatch = rawAscii.match(/^(.*?)\s+(?:vua nhan(?:\s+ma qua tang su kien|\s+thanh cong(?:\s+giftcode)?|\s+giftcode)?|just claimed(?:\s+event giftcode for)?)\s+(.*)$/i);
        if (claimMatch) {
          const user = localizeToastActor(notification.userName || claimMatch[1]);
          const rawCampaign = (notification.giveawayTitle || claimMatch[2] || t('sfCoreExt.toastFallbackEvent')).replace(/^giftcode\s+/i, '').trim();
          const campaign = localizeToastItemTitle(rawCampaign);
          return t('mall.socialToast.claimedGiveaway', { user, campaign });
        }
        return t('mall.socialToast.claimedGiveaway', {
          user: localizeToastActor(notification.userName),
          campaign: localizeToastItemTitle(notification.giveawayTitle || t('sfCoreExt.toastFallbackEvent')),
        });
      }

      // Pattern 6: RESTOCK_PRODUCT
      if (
        rawAscii.includes('vua duoc nap them') ||
        rawAscii.includes('vua bo sung them') ||
        rawAscii.includes('kho hang') ||
        rawAscii.includes('su kien') ||
        notification.type === 'RESTOCK_PRODUCT'
      ) {
        const restockGwMatch = rawAscii.match(/^su kien\s+(.*?)\s+vua duoc nap them\s+\+(\d+)\s+ma qua tang moi!?$/i);
        if (restockGwMatch) {
          return t('mall.socialToast.restockedGiveaway', {
            title: localizeToastItemTitle(notification.giveawayTitle || restockGwMatch[1]),
            count: restockGwMatch[2],
          });
        }
        const restockProdMatch = rawAscii.match(/^kho hang vua bo sung them\s+\+(\d+)\s+(.*?)!?$/i);
        if (restockProdMatch) {
          return t('mall.socialToast.restockedProduct', {
            count: restockProdMatch[1],
            title: localizeToastItemTitle(notification.productName || restockProdMatch[2]),
          });
        }
        return t('mall.socialToast.restockedProduct', {
          count: 5,
          title: localizeToastItemTitle(notification.productName || notification.giveawayTitle || t('sfCoreExt.toastFallbackItems')),
        });
      }

      return raw;
    }

    // Vietnamese locale
    const statsEnMatch = raw.match(/^System just recorded\s+([\d.,]+)\s+giftcode copies today!?$/i);
    if (statsEnMatch) {
      return t('mall.socialToast.trendingMessage', { count: statsEnMatch[1] });
    }

    return raw;
  };

  const getDisplayTitle = () => {
    if (!notification?.title) return '';
    const titleAscii = normalizeAsciiLower(notification.title);
    if (notification.type === 'COPY_CODE' || titleAscii.includes('sao chep')) {
      return t('mall.socialToast.copyCodeTitle');
    }
    if (notification.type === 'BUY_PRODUCT' || titleAscii.includes('don hang') || titleAscii.includes('mua hang')) {
      return t('mall.socialToast.orderTitle');
    }
    if (notification.type === 'CLAIM_GIVEAWAY' || titleAscii.includes('nhan qua')) {
      return t('mall.socialToast.claimTitle');
    }
    if (notification.type === 'DEPOSIT_WALLET' || titleAscii.includes('nap') || titleAscii.includes('cong core')) {
      return t('mall.socialToast.depositTitle');
    }
    if (
      notification.type === 'RESTOCK_PRODUCT' ||
      titleAscii.includes('cap nhat kho') ||
      titleAscii.includes('nap them') ||
      titleAscii.includes('bo sung')
    ) {
      return t('mall.socialToast.restockTitle');
    }
    if (notification.type === 'STATS_COPY' || titleAscii.includes('soi dong') || titleAscii.includes('thong ke')) {
      return t('mall.socialToast.trendingTitle');
    }
    if (shouldTranslateFromVi) {
      return t('mall.socialToast.orderTitle');
    }
    return notification.title;
  };

  const getDisplayTimeAgo = () => {
    if (!notification?.timeAgo) return '';
    const raw = notification.timeAgo.trim();
    const lower = normalizeAsciiLower(raw);

    if (lower === 'vua xong' || lower === 'vua nay' || lower === 'just now') {
      return t('mall.socialToast.justNow');
    }
    const minMatch = lower.match(/(\d+)\s*(?:phut truoc|m ago)/i);
    if (minMatch) {
      return t('mall.socialToast.minutesAgo', { count: minMatch[1] });
    }
    const hourMatch = lower.match(/(\d+)\s*(?:gio truoc|h ago)/i);
    if (hourMatch) {
      return t('mall.socialToast.hoursAgo', { count: hourMatch[1] });
    }
    const secMatch = lower.match(/(\d+)\s*(?:giay truoc|s truoc|s ago)/i);
    if (secMatch) {
      return t('mall.socialToast.secondsAgo', { count: secMatch[1] });
    }
    if (shouldTranslateFromVi) {
      return t('mall.socialToast.justNow');
    }
    return raw;
  };

  const displayMessage = getDisplayMessage();
  const displayTitle = getDisplayTitle();
  const displayTimeAgo = getDisplayTimeAgo();

  return (
    <div
      role="alert"
      aria-live="polite"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        setIsHovered(false);
        const config = marketingService.getConfig();
        const duration = Math.max(2, config.displayDuration || 4) * 1000;
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(dismissNotification, duration);
      }}
      onClick={handleClickToast}
      className={`fixed ${posStyle.placement} z-[95] pointer-events-auto sm:max-w-sm w-auto box-border transition-all duration-300 select-none cursor-pointer ${
        isExiting
          ? posStyle.exitClass
          : 'opacity-100 translate-y-0'
      }`}
      style={{
        maxWidth: 'calc(100vw - 24px)',
        willChange: 'transform, opacity',
      }}
    >
      <div
        className={`relative flex items-start gap-2.5 p-3 sm:p-3.5 pb-2.5 sm:pb-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 shadow-2xl ${meta.hoverBorder} transition-all duration-200 group active:scale-[0.98] w-full max-w-full box-border min-h-[76px] sm:min-h-[80px]`}
      >
        {/* Subtle accent highlight line */}
        <div
          className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-primary/50 to-transparent"
        />

        {/* Icon Avatar */}
        <div className="relative shrink-0">
          <div
            className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center border shadow-sm ${meta.badgeColor}`}
          >
            <IconComponent className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          {/* Pulsing online dot */}
          <span
            className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ${meta.dotColor} ring-2 ring-card animate-pulse`}
          />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 pr-4 overflow-hidden">
          <div className="flex items-center justify-between gap-1.5 mb-0.5">
            <span className="text-[10px] sm:text-[11px] font-bold tracking-tight text-foreground truncate flex items-center gap-1 min-w-0">
              <span className="truncate">{displayTitle}</span>
              <Sparkles className="w-2.5 h-2.5 text-amber-400 shrink-0" />
            </span>
            <span
              className="text-[9px] sm:text-[10px] font-mono shrink-0 px-1.5 py-0.5 rounded-md text-muted-foreground bg-muted/60"
            >
              {displayTimeAgo}
            </span>
          </div>

          <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug line-clamp-2 break-words break-all font-medium overflow-hidden">
            {displayMessage}
          </p>

          {/* Interactive Action Hint & Snooze Option */}
          <div className="flex items-center justify-between gap-2 mt-1.5 pt-1 border-t border-border/40 min-w-0">
            <div className="flex items-center gap-0.5 text-[10px] sm:text-[11px] text-primary dark:text-primary-light font-semibold group-hover:underline shrink-0">
              <span>{t('mall.socialToast.viewDetails')}</span>
              <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
            </div>

            <button
              type="button"
              onClick={snoozeForOneHour}
              className="text-[9px] sm:text-[10px] text-muted-foreground/80 hover:text-foreground hover:bg-muted/70 px-1.5 py-0.5 rounded transition-colors flex items-center gap-1 cursor-pointer shrink-0 truncate max-w-[140px]"
              title={t('mall.socialToast.muteTooltip')}
            >
              <BellOff className="w-2.5 h-2.5 shrink-0" />
              <span className="hidden sm:inline">{t('mall.socialToast.mute1h')}</span>
              <span className="sm:hidden">{t('mall.socialToast.mute1hShort')}</span>
            </button>
          </div>
        </div>

        {/* Close Button (✕) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismissNotification();
          }}
          className="absolute top-2 right-2 p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer"
          title={t('mall.socialToast.close')}
          aria-label={t('mall.socialToast.close')}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
