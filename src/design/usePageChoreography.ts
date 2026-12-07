import { useLayoutEffect, useRef, type RefObject } from 'react';
import { pixelConstructAnimate } from './motion';

export function usePageChoreography(
  root: RefObject<HTMLElement | null>,
  destination: string,
  reduced: boolean,
  visible: boolean,
) {
  const previous = useRef(destination);

  useLayoutEffect(() => {
    const prevDest = previous.current;
    const changed = prevDest !== destination;
    previous.current = destination;
    if (!changed || !visible) return;

    window.scrollTo({ top: 0, behavior: 'instant' });
    const page = root.current?.querySelector<HTMLElement>('.clean-page:not([hidden])');
    if (!page || reduced || matchMedia('(forced-colors: active)').matches) return;

    const arrival = pixelConstructAnimate(page, { duration: 135, id: 'page-construct' });
    const stop = () => {
      arrival.cancel();
      page.style.clipPath = '';
    };
    const hide = () => {
      if (document.hidden) stop();
    };
    const contrast = matchMedia('(forced-colors: active)');
    const forceStatic = () => {
      if (contrast.matches) stop();
    };
    contrast.addEventListener('change', forceStatic);
    document.addEventListener('visibilitychange', hide);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', hide);
      contrast.removeEventListener('change', forceStatic);
    };
  }, [destination, reduced, visible, root]);
}
