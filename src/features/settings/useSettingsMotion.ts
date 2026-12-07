import { useLayoutEffect, useRef } from 'react';
import { pixelConstructAnimate, settingsMotion } from '../../design/motion';

/** Only decorates category changes; pages stay mounted and commands stay immediate. */
export function useSettingsMotion(open: boolean, section: string, reduced: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef(section);

  useLayoutEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const nav = element.querySelector<HTMLElement>('.settings-sections')!;
    const indicator = nav.querySelector<HTMLElement>('.settings-selection')!;
    const pages = [...element.querySelectorAll<HTMLElement>('[data-settings-page]')];
    const current = pages.find((page) => page.id === section)!;
    const changed = previous.current !== section;
    previous.current = section;
    const animations: Animation[] = [];
    const canAnimate = () => !reduced && !document.hidden;

    const settlePages = () => {
      pages.forEach((page) => {
        page.hidden = page !== current;
        page.inert = page !== current;
        page.classList.remove('settings-page-outgoing');
        page.style.clipPath = '';
      });
    };

    const align = (animate: boolean) => {
      const button = nav.querySelector<HTMLElement>('[aria-pressed=true]')!;
      const before = indicator.getBoundingClientRect(),
        parent = nav.getBoundingClientRect(),
        target = button.getBoundingClientRect();
      const x = Math.round(target.left - parent.left - nav.clientLeft),
        y = Math.round(target.top - parent.top - nav.clientTop);
      const from = {
        transform: `translate(${Math.round(before.left - parent.left - nav.clientLeft)}px,${Math.round(before.top - parent.top - nav.clientTop)}px)`,
        width: `${Math.round(before.width)}px`,
        height: `${Math.round(before.height)}px`,
      };
      animations
        .filter((animation) => animation.id === 'settings-selection')
        .forEach((animation) => animation.cancel());
      Object.assign(indicator.style, {
        transform: `translate(${x}px,${y}px)`,
        width: `${Math.round(target.width)}px`,
        height: `${Math.round(target.height)}px`,
      });
      if (animate && canAnimate()) {
        const anim = indicator.animate(
          [
            from,
            {
              transform: indicator.style.transform,
              width: indicator.style.width,
              height: indicator.style.height,
            },
          ],
          { duration: settingsMotion.selection, easing: 'steps(4, end)' },
        );
        anim.id = 'settings-selection';
        animations.push(anim);
      }
    };

    settlePages();
    align(changed);

    if (changed && canAnimate()) {
      animations.push(
        pixelConstructAnimate(current, {
          duration: settingsMotion.enter,
          id: 'settings-construct',
        }),
      );
    }

    const stop = () => {
      animations.forEach((animation) => animation.cancel());
      settlePages();
      align(false);
    };
    const visibility = () => {
      if (document.hidden) stop();
    };
    const geometry = () =>
      [...nav.querySelectorAll('button')]
        .map(
          (button) =>
            `${button.offsetLeft}:${button.offsetTop}:${button.offsetWidth}:${button.offsetHeight}`,
        )
        .join('|');
    let bounds = geometry();
    const observer = new ResizeObserver(() => {
      const next = geometry();
      if (next !== bounds) {
        bounds = next;
        align(false);
      }
    });
    observer.observe(nav);
    nav.querySelectorAll('button').forEach((button) => observer.observe(button));
    document.addEventListener('visibilitychange', visibility);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      const selection = getComputedStyle(indicator);
      Object.assign(indicator.style, {
        transform: selection.transform,
        width: selection.width,
        height: selection.height,
      });
      animations.forEach((animation) => animation.cancel());
      settlePages();
    };
  }, [open, section, reduced]);

  return root;
}
