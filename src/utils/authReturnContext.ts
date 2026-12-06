export type ProductAuthTriggerSlot =
  | 'desktop-buy'
  | 'mobile-buy'
  | 'watch'
  | 'offer-banner'
  | 'reviews';

export interface ProductAuthReturnContext<TProduct = any> {
  source: 'product_detail';
  product: TProduct;
  packageId: string | null;
  triggerSlot: ProductAuthTriggerSlot;
  descExpanded?: boolean;
}

export interface ProductRestoreFocusRequest {
  productId?: string;
  slot: ProductAuthTriggerSlot;
  nonce: number;
  outcome: 'cancel' | 'success';
}

export interface AuthReturnStateController<TProduct = any> {
  captureFromProduct(ctx: Omit<ProductAuthReturnContext<TProduct>, 'source'>): void;
  clearForHeaderOrExternal(): void;
  consumeOnSuccess(): ProductAuthReturnContext<TProduct> | null;
  consumeOnClose(reason?: 'cancel' | 'success'): ProductAuthReturnContext<TProduct> | null;
  peek(): ProductAuthReturnContext<TProduct> | null;
}

/**
 * Single-consumption state controller coordinating AuthModal dismissal vs login success
 * when AuthModal was invoked from ProductDetailModal (Muse #5).
 *
 * Guarantees:
 * - Opening auth from header / non-product entry points clears pending product context.
 * - AuthModal calling `onSuccess(user)` followed immediately by `onClose('success')`
 *   consumes the return context strictly ONCE (cancel path can NEVER run after success).
 * - Dismissing AuthModal via Escape, X button, or backdrop consumes the context strictly ONCE
 *   and restores the exact product, selected package, and trigger button focus.
 */
export function createAuthReturnController<TProduct = any>(): AuthReturnStateController<TProduct> {
  let pending: ProductAuthReturnContext<TProduct> | null = null;
  let lastFinishedWithSuccess = false;

  return {
    captureFromProduct(ctx) {
      lastFinishedWithSuccess = false;
      pending = {
        source: 'product_detail',
        product: ctx.product,
        packageId: ctx.packageId ?? null,
        triggerSlot: ctx.triggerSlot,
        descExpanded: Boolean(ctx.descExpanded),
      };
    },
    clearForHeaderOrExternal() {
      lastFinishedWithSuccess = false;
      pending = null;
    },
    consumeOnSuccess() {
      const ctx = pending;
      pending = null;
      lastFinishedWithSuccess = true;
      return ctx;
    },
    consumeOnClose(reason = 'cancel') {
      if (reason === 'success' || lastFinishedWithSuccess) {
        lastFinishedWithSuccess = false;
        pending = null;
        return null;
      }
      const ctx = pending;
      pending = null;
      return ctx;
    },
    peek() {
      return pending;
    },
  };
}

/**
 * Returns candidate CSS selectors in priority order to restore focus inside ProductDetailModal
 * once its native <dialog> mounts (handling responsive desktop vs mobile CTA visibility and
 * post-login UI changes such as hidden guest banners).
 *
 * For `slot === 'reviews'` (Muse #1 / §5): NEVER fall back to `desktop-buy` or `mobile-buy`,
 * because reviews load asynchronously and premature buy-button fallback discards the reviews focus intent.
 */
export function getProductRestoreFocusSelectors(
  slot: ProductAuthTriggerSlot,
  outcome: 'cancel' | 'success' = 'cancel'
): string[] {
  switch (slot) {
    case 'mobile-buy':
      return ['[data-auth-trigger="mobile-buy"]', '[data-auth-trigger="desktop-buy"]'];
    case 'desktop-buy':
      return ['[data-auth-trigger="desktop-buy"]', '[data-auth-trigger="mobile-buy"]'];
    case 'watch':
      return [
        '[data-auth-trigger="watch"]',
        '[data-auth-trigger="desktop-buy"]',
        '[data-auth-trigger="mobile-buy"]',
      ];
    case 'offer-banner':
      return [
        '[data-auth-trigger="offer-banner"]',
        '[data-auth-trigger="desktop-buy"]',
        '[data-auth-trigger="mobile-buy"]',
      ];
    case 'reviews':
      return outcome === 'success'
        ? [
            '[data-auth-trigger="reviews-input"]',
            '[data-auth-trigger="reviews-retry"]',
            '[data-auth-trigger="reviews-heading"]',
            '[data-auth-trigger="reviews"]',
          ]
        : [
            '[data-auth-trigger="reviews"]',
            '[data-auth-trigger="reviews-retry"]',
            '[data-auth-trigger="reviews-heading"]',
            '[data-auth-trigger="reviews-input"]',
          ];
  }
}

const activeFocusRestoredDisposers = new WeakMap<HTMLElement, () => void>();

/**
 * Restores focus specifically for a post-AuthModal return trigger so mouse-click
 * dismissals (e.g. clicking X on AuthModal) keep a visible focus ring matching Escape.
 * Automatically clears `data-auth-focus-restored` and unbinds all listeners on blur,
 * keyboard/pointer interaction, duplicate call, or explicit dispose() (zero leaked listeners).
 */
export function focusRestoredAuthTrigger(el: HTMLElement | null): () => void {
  if (!el || !el.isConnected) return () => {};
  const existingDispose = activeFocusRestoredDisposers.get(el);
  if (existingDispose) {
    existingDispose();
  }

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (activeFocusRestoredDisposers.get(el) === dispose) {
      activeFocusRestoredDisposers.delete(el);
    }
    try {
      el.removeAttribute('data-auth-focus-restored');
    } catch {}
    el.removeEventListener('blur', dispose);
    el.removeEventListener('keydown', dispose);
    el.removeEventListener('pointerdown', dispose);
  };

  activeFocusRestoredDisposers.set(el, dispose);
  try {
    el.setAttribute('data-auth-focus-restored', 'true');
  } catch {}
  el.addEventListener('blur', dispose);
  el.addEventListener('keydown', dispose);
  el.addEventListener('pointerdown', dispose);

  try {
    el.focus({ preventScroll: true });
  } catch {
    dispose();
  }

  return dispose;
}
