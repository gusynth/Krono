import { useCallback, useEffect, useRef } from 'react';
import { horologyMotion } from './motion';

/** Keep the real modal alive for a finite retargetable exit, safe under rapid Esc / click spam. */
export function useSurfaceDismiss<T extends HTMLElement>(onClosed: () => void) {
  const surface = useRef<T>(null);
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => pending.current?.(), []);
  const dismiss = useCallback(() => {
    const element = surface.current;
    if (pending.current) return;
    const media = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    const root = element?.closest('.clean-study');
    const reduced = () =>
      media.matches ||
      document.hidden ||
      document.documentElement.dataset.windowVisible === 'false' ||
      root?.getAttribute('data-motion') === 'reduced' ||
      root?.getAttribute('data-effects') === 'reduced';
    if (!element || (element instanceof HTMLDialogElement && !element.open) || reduced()) {
      onClosed();
      return;
    }
    // Captura estado exato em voo caso o usuário aperte Esc durante a animação de entrada!
    const style = getComputedStyle(element);
    const startOpacity = style.opacity || '1';
    element.style.animation = 'none';

    const animation = element.animate(
      [
        { opacity: startOpacity, clipPath: 'inset(0 0 0% 0)' },
        { opacity: 0, clipPath: 'inset(0 0 100% 0)' },
      ],
      { duration: 95, easing: horologyMotion.exitEase, fill: 'forwards' },
    );
    animation.id = 'dialog-exit';
    element.inert = true;
    element.dataset.closing = 'true';
    const finish = () => {
      pending.current?.();
      onClosed();
    };
    const reduceIfNeeded = () => {
      if (reduced()) finish();
    };
    const observer = new MutationObserver(reduceIfNeeded);
    if (root)
      observer.observe(root, {
        attributes: true,
        attributeFilter: ['data-motion', 'data-effects'],
      });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-window-visible'],
    });
    document.addEventListener('visibilitychange', reduceIfNeeded);
    media.addEventListener('change', reduceIfNeeded);
    pending.current = () => {
      pending.current = null;
      observer.disconnect();
      document.removeEventListener('visibilitychange', reduceIfNeeded);
      media.removeEventListener('change', reduceIfNeeded);
      animation.onfinish = null;
      animation.oncancel = null;
      animation.cancel();
      element.style.animation = '';
      element.inert = false;
      delete element.dataset.closing;
    };
    animation.onfinish = finish;
    animation.oncancel = finish;
  }, [onClosed]);
  return { surface, dismiss };
}

export const useDialogDismiss = (onClosed: () => void) =>
  useSurfaceDismiss<HTMLDialogElement>(onClosed);
