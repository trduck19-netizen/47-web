import { useEffect, useRef } from 'react';

export type ModalEscapeHandler = () => void;

const activeEscapeStack: ModalEscapeHandler[] = [];
let listenerAttached = false;

export interface EscapeKeyEventLike {
  key: string;
  defaultPrevented?: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
  stopImmediatePropagation?: () => void;
}

export function dispatchModalEscapeEvent(event: EscapeKeyEventLike): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) {
    return false;
  }
  const topHandler = activeEscapeStack[activeEscapeStack.length - 1];
  if (!topHandler) {
    return false;
  }
  event.preventDefault();
  event.stopPropagation();
  if (typeof event.stopImmediatePropagation === 'function') {
    event.stopImmediatePropagation();
  }
  topHandler();
  return true;
}

const onGlobalKeyDown = (event: KeyboardEvent) => {
  dispatchModalEscapeEvent(event);
};

function attachGlobalListenerIfNeeded(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('keydown', onGlobalKeyDown, true);
  listenerAttached = true;
}

function detachGlobalListenerIfIdle(): void {
  if (!listenerAttached || activeEscapeStack.length > 0 || typeof window === 'undefined') return;
  window.removeEventListener('keydown', onGlobalKeyDown, true);
  listenerAttached = false;
}

export function registerModalEscape(handler: ModalEscapeHandler): () => void {
  activeEscapeStack.push(handler);
  attachGlobalListenerIfNeeded();

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = activeEscapeStack.lastIndexOf(handler);
    if (idx !== -1) {
      activeEscapeStack.splice(idx, 1);
    }
    detachGlobalListenerIfIdle();
  };
}

export function getActiveModalEscapeDepth(): number {
  return activeEscapeStack.length;
}

export function clearModalEscapeStackForTests(): void {
  activeEscapeStack.length = 0;
  detachGlobalListenerIfIdle();
}

/**
 * Shared LIFO Escape-key hook for storefront modals and drawers.
 * Always call unconditionally ABOVE any early `if (!isOpen) return null`
 * so hook call order never changes across renders (preventing React Error #310).
 */
export function useModalEscape(isOpen: boolean, onClose: ModalEscapeHandler): void {
  const onCloseRef = useRef<ModalEscapeHandler>(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    return registerModalEscape(() => {
      onCloseRef.current();
    });
  }, [isOpen]);
}
