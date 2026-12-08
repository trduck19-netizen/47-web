import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { focusRestoredAuthTrigger } from '../../utils/authReturnContext';

let openTopLayerModalCount = 0;
const openTopLayerDialogStack: HTMLDialogElement[] = [];
let lastNestedChildDismissTs = 0;

function updateTopLayerModalState(delta: 1 | -1): void {
  if (typeof document === 'undefined') return;
  openTopLayerModalCount = Math.max(0, openTopLayerModalCount + delta);
  if (openTopLayerModalCount > 0) {
    document.documentElement.dataset.topLayerModalOpen = String(openTopLayerModalCount);
  } else {
    delete document.documentElement.dataset.topLayerModalOpen;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('pine_top_layer_modal_change', {
        detail: { count: openTopLayerModalCount },
      })
    );
  }
}

export function getOpenTopLayerModalCount(): number {
  return openTopLayerModalCount;
}

export interface AccessibleModalShellProps {
  isOpen: boolean;
  onClose: () => void;
  /** ID of visible heading inside the dialog (preferred over ariaLabel). */
  labelledBy?: string;
  /** Accessible name when there is no visible heading element. */
  ariaLabel?: string;
  /** Alignment & padding classes for the full-viewport native <dialog> wrapper. */
  containerClassName?: string;
  /** Visual panel classes for the modal/drawer surface inside <dialog>. */
  panelClassName?: string;
  /** Backdrop tone: 'default' | 'dark' | 'light'. */
  backdropTone?: 'default' | 'dark' | 'subtle';
  /** Allow dismissing by clicking outside the inner panel (default: true). */
  closeOnBackdrop?: boolean;
  /** Prevent dismissal (e.g. during in-flight destructive action). */
  disableDismiss?: boolean;
  /** Optional priority list of CSS selectors to focus when the dialog opens (first visible, enabled match wins). */
  initialFocusSelectors?: string[];
  /** Strictly scoped post-AuthModal flag: apply visible focus ring marker when focusing an initialFocusSelectors match. */
  restoreFocusRingOnInitialFocus?: boolean;
  children: React.ReactNode;
}

function isFocusableVisibleElement(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const rects = typeof el.getClientRects === 'function' ? el.getClientRects() : [];
  return rects.length > 0 && (el.offsetWidth > 0 || el.offsetHeight > 0);
}

/**
 * Shared Top-Layer modal/drawer shell built on native HTML <dialog> + showModal().
 * Provides browser-native Top Layer stacking (above sticky headers/popups), inert background,
 * focus containment, single-layer Escape dismissal, and automatic focus restoration without
 * locking html/body overflow (prevent-page-scroll-under-modal-dialog).
 */
export const AccessibleModalShell: React.FC<AccessibleModalShellProps> = ({
  isOpen,
  onClose,
  labelledBy,
  ariaLabel,
  containerClassName = 'items-center justify-center p-3 sm:p-4',
  panelClassName = 'w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl',
  backdropTone = 'default',
  closeOnBackdrop = true,
  disableDismiss = false,
  initialFocusSelectors,
  restoreFocusRingOnInitialFocus = false,
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const disableDismissRef = useRef(disableDismiss);
  const initialFocusSelectorsRef = useRef(initialFocusSelectors);
  const restoreFocusRingOnInitialFocusRef = useRef(restoreFocusRingOnInitialFocus);
  const cleanupRestoredFocusRingRef = useRef<(() => void) | null>(null);
  const pressedOutsideRef = useRef(false);
  const prevFocusedRef = useRef<HTMLElement | null>(null);
  const isProgrammaticCloseRef = useRef(false);

  onCloseRef.current = onClose;
  disableDismissRef.current = disableDismiss;
  initialFocusSelectorsRef.current = initialFocusSelectors;
  restoreFocusRingOnInitialFocusRef.current = restoreFocusRingOnInitialFocus;

  useLayoutEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    prevFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    isProgrammaticCloseRef.current = false;

    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      } else {
        dialog.setAttribute('open', '');
      }
    }

    updateTopLayerModalState(1);
    const existingIdx = openTopLayerDialogStack.indexOf(dialog);
    if (existingIdx !== -1) openTopLayerDialogStack.splice(existingIdx, 1);
    openTopLayerDialogStack.push(dialog);

    // Move focus inside dialog if browser didn't focus an autofocus descendant (or when explicit initialFocusSelectors given)
    const panel = panelRef.current;
    const preferredSelectors = initialFocusSelectorsRef.current;
    let preferredTarget: HTMLElement | null = null;
    if (panel && Array.isArray(preferredSelectors) && preferredSelectors.length > 0) {
      for (const sel of preferredSelectors) {
        const candidate = panel.querySelector<HTMLElement>(sel);
        if (isFocusableVisibleElement(candidate)) {
          preferredTarget = candidate;
          break;
        }
      }
    }
    if (preferredTarget && typeof preferredTarget.focus === 'function') {
      if (restoreFocusRingOnInitialFocusRef.current) {
        cleanupRestoredFocusRingRef.current?.();
        cleanupRestoredFocusRingRef.current = focusRestoredAuthTrigger(preferredTarget);
      } else {
        preferredTarget.focus({ preventScroll: true });
      }
    } else {
      const active = document.activeElement;
      if (!active || !dialog.contains(active)) {
        const firstFocusable = panel?.querySelector<HTMLElement>(
          '[autofocus], button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (firstFocusable && typeof firstFocusable.focus === 'function') {
          firstFocusable.focus({ preventScroll: true });
        } else if (panel && typeof panel.focus === 'function') {
          panel.focus({ preventScroll: true });
        }
      }
    }

    return () => {
      cleanupRestoredFocusRingRef.current?.();
      cleanupRestoredFocusRingRef.current = null;
      const stackIdx = openTopLayerDialogStack.indexOf(dialog);
      if (stackIdx !== -1) openTopLayerDialogStack.splice(stackIdx, 1);
      updateTopLayerModalState(-1);
      if (dialog.open && typeof dialog.close === 'function') {
        isProgrammaticCloseRef.current = true;
        try {
          dialog.close();
        } catch {
          isProgrammaticCloseRef.current = false;
        }
      }
      // Restore focus to invoker when all modals closed OR when invoker belongs to the remaining top-layer dialog
      const invoker = prevFocusedRef.current;
      const remainingTopDialog = openTopLayerDialogStack[openTopLayerDialogStack.length - 1] || null;
      const invokerInsideRemainingTop = Boolean(invoker && remainingTopDialog && remainingTopDialog.contains(invoker));
      if (openTopLayerModalCount === 0 || invokerInsideRemainingTop) {
        if (invoker && invoker.isConnected && typeof invoker.focus === 'function') {
          try {
            invoker.focus({ preventScroll: true });
          } catch {}
        }
      }
      prevFocusedRef.current = null;
    };
  }, [isOpen]);

  const dismissedForOpenRef = useRef(false);

  // Intercept native Escape / cancel event so React state stays authoritative
  useEffect(() => {
    if (!isOpen) return;
    dismissedForOpenRef.current = false;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const invokeSingleDismiss = () => {
      if (dismissedForOpenRef.current) return;
      dismissedForOpenRef.current = true;
      onCloseRef.current();
    };

    const handleCancel = (event: Event) => {
      event.preventDefault();
      // Guard against Chromium CloseWatcher grouping: only the topmost open modal may dismiss on Escape
      const topDialog = openTopLayerDialogStack[openTopLayerDialogStack.length - 1];
      if (topDialog && topDialog !== dialog) {
        return;
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastNestedChildDismissTs < 120) {
        return;
      }
      if (!disableDismissRef.current) {
        if (openTopLayerDialogStack.length > 1) {
          lastNestedChildDismissTs = now;
        }
        invokeSingleDismiss();
      }
    };

    const handleNativeClose = () => {
      // Sync React state if browser closed the dialog via native closedby="any"
      if (dialog.returnValue) {
        dialog.returnValue = '';
      }
      // Guard against stale async 'close' tasks queued before showModal() reopened the dialog
      // (e.g. React.StrictMode double-effect or fast Suspense hide/show flips per WHATWG <dialog> spec)
      if (dialog.open) {
        isProgrammaticCloseRef.current = false;
        return;
      }
      // Ignore native `close` events fired by our own unmount / Suspense cleanup `dialog.close()`
      if (isProgrammaticCloseRef.current) {
        isProgrammaticCloseRef.current = false;
        return;
      }
      const topDialog = openTopLayerDialogStack[openTopLayerDialogStack.length - 1];
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if ((topDialog && topDialog !== dialog) || now - lastNestedChildDismissTs < 120) {
        // Restore parent modal if Chromium's grouped native CloseWatcher stripped `open` in the same Escape burst
        if (!dialog.open && typeof dialog.showModal === 'function') {
          try {
            dialog.showModal();
          } catch {}
        }
        return;
      }
      if (!disableDismissRef.current) {
        if (openTopLayerDialogStack.length > 1) {
          lastNestedChildDismissTs = now;
        }
        invokeSingleDismiss();
      }
    };

    dialog.addEventListener('cancel', handleCancel);
    dialog.addEventListener('close', handleNativeClose);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      dialog.removeEventListener('close', handleNativeClose);
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const isOutsidePanel = (e: React.PointerEvent<HTMLDialogElement>): boolean => {
    const panel = panelRef.current;
    if (!panel) return false;
    const r = panel.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  const backdropClass =
    backdropTone === 'dark'
      ? 'accessible-modal-backdrop-dark'
      : backdropTone === 'subtle'
        ? 'accessible-modal-backdrop-subtle'
        : 'accessible-modal-backdrop-default';

  const closedByValue = disableDismiss
    ? 'none'
    : closeOnBackdrop
      ? 'any'
      : 'closerequest';

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={labelledBy}
      aria-label={!labelledBy ? ariaLabel : undefined}
      {...({ closedby: closedByValue } as Record<string, unknown>)}
      className={`accessible-modal-dialog ${backdropClass} ${containerClassName}`}
      onPointerDown={(e) => {
        const dialog = dialogRef.current;
        // Ignore React synthetic events bubbling across createPortal from nested child modals
        if (!dialog || !dialog.contains(e.target as Node)) return;
        e.stopPropagation();
        if (
          openTopLayerDialogStack.length > 0 &&
          openTopLayerDialogStack[openTopLayerDialogStack.length - 1] !== dialog
        ) {
          pressedOutsideRef.current = false;
          return;
        }
        if (!closeOnBackdrop || disableDismiss) {
          pressedOutsideRef.current = false;
          return;
        }
        pressedOutsideRef.current = isOutsidePanel(e);
      }}
      onPointerUp={(e) => {
        const dialog = dialogRef.current;
        // Ignore React synthetic events bubbling across createPortal from nested child modals
        if (!dialog || !dialog.contains(e.target as Node)) return;
        e.stopPropagation();
        if (
          openTopLayerDialogStack.length > 0 &&
          openTopLayerDialogStack[openTopLayerDialogStack.length - 1] !== dialog
        ) {
          pressedOutsideRef.current = false;
          return;
        }
        if (!closeOnBackdrop || disableDismiss) return;
        const wasPressedOutside = pressedOutsideRef.current;
        pressedOutsideRef.current = false;
        // Require both press and release outside panel (prevents text-selection drag dismiss)
        // Guard with dismissedForOpenRef so Chromium closedby="any" cancel/close never double-fires onClose!
        if (wasPressedOutside && isOutsidePanel(e) && !dismissedForOpenRef.current) {
          e.preventDefault();
          dismissedForOpenRef.current = true;
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </dialog>,
    document.body
  );
};
