import { expect, it } from 'vitest';
import { placePopover } from '../../src/design/usePopoverPosition';

it('opens above a bottom-edge trigger and stays inside the right edge', () => {
  const viewport = { left: 0, right: 800, top: 0, bottom: 640 };
  const anchor = { left: 760, right: 790, top: 590, bottom: 620 };
  expect(placePopover(anchor, viewport, 280, 160, 8)).toEqual({
    left: 508,
    top: 422,
    room: 570,
  });
});
