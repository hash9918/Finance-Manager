import { useEffect } from 'react';

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'range',
  'file',
  'button',
  'submit',
  'reset',
  'color',
  'image',
  'hidden',
]);

function isEditableInput(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (el as HTMLInputElement).type?.toLowerCase() ?? 'text';
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return el.isContentEditable;
}

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = window.getComputedStyle(parent);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      parent.scrollHeight > parent.clientHeight + 2
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function ensureElementVisibleInVisualViewport(target: HTMLElement): void {
  if (!target.isConnected) return;

  const vv = window.visualViewport;
  const vvTop = vv ? vv.offsetTop : 0;
  const vvHeight = vv ? vv.height : window.innerHeight;
  const vvBottom = vvTop + vvHeight;

  const scrollable = findScrollableAncestor(target);
  const insideDialog = Boolean(target.closest('[role="dialog"]'));

  const containerRect = scrollable ? scrollable.getBoundingClientRect() : null;
  const safeTop = Math.max(
    vvTop + (insideDialog ? 16 : 68),
    containerRect ? containerRect.top + 12 : 0,
  );
  const safeBottom = Math.min(
    vvBottom - 20,
    containerRect ? containerRect.bottom - 12 : vvBottom - 20,
  );

  if (safeBottom <= safeTop) return;

  const rect = target.getBoundingClientRect();
  if (rect.top >= safeTop && rect.bottom <= safeBottom) {
    return;
  }

  // Place focused field around the upper-middle region (~38%) of the usable viewport
  const targetY = safeTop + (safeBottom - safeTop) * 0.38;
  const delta = rect.top - targetY;

  if (Math.abs(delta) < 4) return;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

  if (scrollable) {
    scrollable.scrollBy({ top: delta, behavior });
  } else {
    window.scrollBy({ top: delta, behavior });
  }
}

/**
 * Global Visual Viewport & virtual keyboard manager for iOS Safari/PWA and Android Chrome/PWA.
 * - Handles both `resizes-visual` (iOS & default Android Chrome) and `resizes-content` (Android WebViews).
 * - Exposes `--vv-height`, `--vv-offset-top`, and `--keyboard-inset` CSS variables.
 * - Sets `data-keyboard-open="true"` on `<html>` while a soft keyboard is active.
 */
export function useMobileKeyboardViewport(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const root = document.documentElement;
    let settleTimer: number | null = null;
    let rafId: number | null = null;
    let lastWidth = window.innerWidth;
    let baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);

    const clearPendingScroll = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const syncViewportVars = () => {
      const vv = window.visualViewport;
      const vvHeight = vv ? vv.height : window.innerHeight;
      const vvOffsetTop = vv ? vv.offsetTop : 0;
      const layoutHeight = window.innerHeight;

      // Reset baseline on orientation / viewport width change
      if (Math.abs(window.innerWidth - lastWidth) > 20) {
        lastWidth = window.innerWidth;
        baselineHeight = Math.max(layoutHeight, vvHeight);
      } else if (layoutHeight > baselineHeight) {
        baselineHeight = layoutHeight;
      }

      const visualInset = Math.max(0, Math.round(layoutHeight - (vvHeight + vvOffsetTop)));
      const contentResizeInset = Math.max(0, Math.round(baselineHeight - vvHeight));
      const effectiveInset = Math.max(visualInset, contentResizeInset);

      const hasEditableFocus = isEditableInput(document.activeElement);
      const isCompactViewport = window.innerWidth < 1024;
      // Threshold >110px avoids false positives from mobile URL bar expand/collapse (~40-80px)
      const keyboardOpen = isCompactViewport && hasEditableFocus && effectiveInset > 110;

      root.style.setProperty('--vv-height', `${Math.round(vvHeight)}px`);
      root.style.setProperty('--vv-offset-top', `${Math.round(vvOffsetTop)}px`);
      root.style.setProperty('--keyboard-inset', `${keyboardOpen ? effectiveInset : 0}px`);

      if (keyboardOpen) {
        root.setAttribute('data-keyboard-open', 'true');
      } else {
        root.removeAttribute('data-keyboard-open');
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isEditableInput(e.target)) return;
      const target = e.target;
      syncViewportVars();
      clearPendingScroll();

      rafId = window.requestAnimationFrame(() => {
        ensureElementVisibleInVisualViewport(target);
        settleTimer = window.setTimeout(() => {
          if (document.activeElement === target) {
            syncViewportVars();
            ensureElementVisibleInVisualViewport(target);
          }
        }, 280);
      });
    };

    const handleFocusOut = () => {
      clearPendingScroll();
      window.setTimeout(syncViewportVars, 80);
    };

    syncViewportVars();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewportVars);
    vv?.addEventListener('scroll', syncViewportVars);
    window.addEventListener('resize', syncViewportVars);
    document.addEventListener('focusin', handleFocusIn, { passive: true });
    document.addEventListener('focusout', handleFocusOut, { passive: true });

    return () => {
      clearPendingScroll();
      vv?.removeEventListener('resize', syncViewportVars);
      vv?.removeEventListener('scroll', syncViewportVars);
      window.removeEventListener('resize', syncViewportVars);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);
}
