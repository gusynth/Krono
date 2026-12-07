import { useLayoutEffect, type KeyboardEvent, type RefObject } from 'react';

type Bounds = { left: number; right: number; top: number; bottom: number };

export function placePopover(
  anchor: Bounds,
  viewport: Bounds,
  width: number,
  height: number,
  gap: number,
) {
  const inset = 12;
  const left = Math.max(
    viewport.left + inset,
    Math.min(anchor.left, viewport.right - inset - width),
  );
  const topEdge = viewport.top + inset;
  const bottomEdge = Math.max(topEdge + 1, viewport.bottom - inset);
  const below = Math.max(topEdge, Math.min(bottomEdge, anchor.bottom + gap));
  const above = Math.max(topEdge, Math.min(bottomEdge, anchor.top - gap));
  const bottomRoom = bottomEdge - below;
  const topRoom = above - topEdge;
  const useBelow = height <= bottomRoom || bottomRoom >= topRoom;
  const room = Math.max(1, useBelow ? bottomRoom : topRoom);
  const top = useBelow ? below : above - Math.min(height, room);
  return { left: Math.round(left), top: Math.round(top), room: Math.round(room) };
}

/** Calcula e grava coordenadas inteiras antes da primeira pintura da top-layer. */
export function applyPopoverPosition(popup: HTMLElement, anchor: HTMLElement, gap = 8) {
  const visual = window.visualViewport;
  const left = visual?.offsetLeft ?? 0;
  const top = visual?.offsetTop ?? 0;
  const width = visual?.width ?? document.documentElement.clientWidth;
  const height = visual?.height ?? document.documentElement.clientHeight;
  const bounds = { left, top, right: left + width, bottom: top + height };
  const maxWidth = Math.max(1, Math.round(width - 24));
  popup.style.setProperty('--popover-width', `${maxWidth}px`);
  const edge = popup.offsetHeight - popup.clientHeight;
  const preferredHeight = Math.min(
    popup.scrollHeight + edge,
    Number.parseFloat(getComputedStyle(popup).getPropertyValue('--popover-height-limit')) || height,
  );
  const position = placePopover(
    anchor.getBoundingClientRect(),
    bounds,
    popup.offsetWidth || Math.min(300, maxWidth),
    preferredHeight,
    gap,
  );
  popup.style.setProperty('--popover-left', `${position.left}px`);
  popup.style.setProperty('--popover-top', `${position.top}px`);
  popup.style.setProperty('--popover-room', `${position.room}px`);
}

/** Keep the native popover's top layer and dismissal while positioning it in either WebView. */
export function usePopoverPosition(
  open: boolean,
  popupRef: RefObject<HTMLDivElement | null>,
  anchorRef: RefObject<HTMLElement | null>,
  gap = 8,
) {
  useLayoutEffect(() => {
    const popup = popupRef.current;
    const anchor = anchorRef.current;
    if (!open || !popup || !anchor) return;
    const visual = window.visualViewport;
    let frame = 0;
    const update = () => applyPopoverPosition(popup, anchor, gap);
    const schedule = (event?: Event) => {
      if (event?.target === popup || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    update();
    const observer = new ResizeObserver(() => schedule());
    observer.observe(anchor);
    observer.observe(popup);
    if (popup.firstElementChild) observer.observe(popup.firstElementChild);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    visual?.addEventListener('resize', schedule);
    visual?.addEventListener('scroll', schedule);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      visual?.removeEventListener('resize', schedule);
      visual?.removeEventListener('scroll', schedule);
    };
  }, [open, popupRef, anchorRef, gap]);
}

export function dismissPopoverOnEscape(
  event: KeyboardEvent<HTMLDivElement>,
  trigger: HTMLButtonElement | null,
) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.preventDefault();
  event.stopPropagation();
  event.currentTarget.hidePopover();
  trigger?.focus();
}
