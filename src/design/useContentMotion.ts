import { useLayoutEffect, useRef } from 'react';
import { horologyMotion, retargetAnimate } from './motion';

/** Transição por mudança semântica à prova de spam; nunca recebe o tick do contador como chave. */
export function useContentMotion<T extends HTMLElement = HTMLSpanElement>(
  key: string,
  reduced: boolean,
) {
  const root = useRef<T>(null);
  const previous = useRef(key);
  const animation = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const changed = previous.current !== key;
    previous.current = key;
    if (reduced || document.hidden || !root.current) {
      animation.current?.cancel();
      return;
    }
    if (changed) {
      animation.current = retargetAnimate(
        root.current,
        { opacity: 0.62, transform: 'translateY(3.5px)' },
        { opacity: 1, transform: 'translateY(0)' },
        { duration: 195, easing: horologyMotion.settleEase, id: 'semantic-content' },
      );
    }
    return () => animation.current?.cancel();
  }, [key, reduced]);
  return root;
}
