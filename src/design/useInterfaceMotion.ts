import { useLayoutEffect, type RefObject } from 'react';
import { interfaceMotion, pixelConstructAnimate, retargetAnimate } from './motion';

/** Feedback físico e retargetável dos estados confirmados. Não observa texto/ticks do contador. */
export function useInterfaceMotion(surface: RefObject<HTMLDivElement | null>, reduced: boolean) {
  useLayoutEffect(() => {
    const root = surface.current;
    if (!root) return;
    if (reduced) {
      root
        .querySelectorAll('.clean-main, .study-popover, .desktop-feedback')
        .forEach((element) =>
          element.getAnimations({ subtree: true }).forEach((animation) => animation.cancel()),
        );
      return;
    }
    const active = new Map<Element, Animation>();
    const prevHabitState = new WeakMap<Element, string | null>();
    root.querySelectorAll('.habit-record').forEach((el) => {
      prevHabitState.set(el, el.getAttribute('data-state'));
    });

    const entrances =
      '.habit-form, .focus-message, .desktop-feedback, .profile-welcome, .backup-confirm, .drive-operation, .drive-newer-notice';

    function track(element: Element, animation: Animation) {
      active.set(element, animation);
      animation.onfinish = animation.oncancel = () => {
        if (active.get(element) === animation) active.delete(element);
      };
    }

    function play(element: Element, kind: 'enter' | 'feedback' | 'complete') {
      if (
        !(element instanceof HTMLElement || element instanceof SVGElement) ||
        !element.getClientRects().length ||
        element.closest('[hidden], [inert]') ||
        document.hidden
      )
        return;
      const bounds = element.getBoundingClientRect();
      if (bounds.bottom < 0 || bounds.top > innerHeight) return;

      if (kind === 'complete') {
        active.get(element)?.cancel();
        const anim = element.animate(interfaceMotion.complete.frames, {
          duration: interfaceMotion.complete.duration,
          easing: 'steps(3, end)',
        });
        anim.id = 'interface-complete';
        track(element, anim);
        return;
      }

      if (kind === 'enter') {
        active.get(element)?.cancel();
        const anim = pixelConstructAnimate(element, {
          duration: interfaceMotion.enter.duration,
          id: 'interface-enter',
        });
        track(element, anim);
        return;
      }

      const preset = interfaceMotion[kind];
      const anim = retargetAnimate(element, preset.from, preset.to, {
        duration: preset.duration,
        easing: 'steps(3, end)',
        id: `interface-${kind}`,
      });
      track(element, anim);
    }

    const observer = new MutationObserver((records) => {
      const targets = new Map<Element, 'enter' | 'feedback' | 'complete'>();
      for (const record of records) {
        if (record.type === 'childList') {
          for (const node of record.addedNodes) {
            if (!(node instanceof Element)) continue;
            if (node.matches('.habit-record')) {
              prevHabitState.set(node, node.getAttribute('data-state'));
            }
            node.querySelectorAll('.habit-record').forEach((el) => {
              prevHabitState.set(el, el.getAttribute('data-state'));
            });
            if (node.matches(entrances)) targets.set(node, 'enter');
            node.querySelectorAll(entrances).forEach((element) => targets.set(element, 'enter'));
          }
        } else if (record.target instanceof Element) {
          const target = record.target;
          if (target.matches('.clean-time')) {
            const status = target.querySelector('.time-state');
            if (status) targets.set(status, 'feedback');
          } else if (target.matches('.habit-record') && record.attributeName === 'data-state') {
            const nextState = target.getAttribute('data-state');
            const wasState = prevHabitState.get(target);
            prevHabitState.set(target, nextState);
            const status = target.querySelector('.habit-status');
            const glyph = target.querySelector('.habit-glyph');
            if (nextState === 'completed' && wasState !== 'completed') {
              if (glyph) targets.set(glyph, 'complete');
              if (status) targets.set(status, 'complete');
            } else if (status) {
              targets.set(status, 'feedback');
            }
          } else if (target.matches('.example-check')) {
            targets.set(target, 'feedback');
          } else if (
            target.matches('.production-route') &&
            record.attributeName === 'data-refresh'
          ) {
            target
              .querySelectorAll('.production-kpi-card dd, .production-metrics dd, .kairos-period-value')
              .forEach((element) => targets.set(element, 'feedback'));
          } else if (
            target.matches('.daily-review-content') &&
            record.attributeName === 'data-refresh'
          ) {
            const metrics = target.querySelector('.daily-review-metrics');
            if (metrics) targets.set(metrics, 'feedback');
          } else if (target.matches('details[open]')) {
            const content = target.querySelector(':scope > .history-content');
            if (content) targets.set(content, 'enter');
          }
        }
      }
      targets.forEach((kind, element) => play(element, kind));
      for (const [element, animation] of active)
        if (!element.isConnected || element.closest('[hidden], [inert], details:not([open])')) {
          animation.cancel();
          active.delete(element);
        }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'data-refresh',
        'data-state',
        'aria-pressed',
        'hidden',
        'aria-busy',
        'open',
      ],
    });
    return () => {
      observer.disconnect();
      active.forEach((animation) => animation.cancel());
      active.clear();
    };
  }, [surface, reduced]);
}
