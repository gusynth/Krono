import { z } from 'zod';
export const miniCorners = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type MiniCorner = (typeof miniCorners)[number];
export const miniStateSchema = z
  .object({
    active: z.boolean(),
    pinned: z.boolean(),
    comfortable: z.boolean().optional(),
    corner: z.enum(miniCorners).nullish(),
    canReposition: z.boolean().optional(),
  })
  .strict();
export const miniActionSchema = z.enum([
  'read',
  'enter',
  'leave',
  'pin',
  'size',
  'reset-position',
  'floating',
  ...miniCorners,
]);
export type MiniState = z.infer<typeof miniStateSchema>;
export type MiniAction = z.infer<typeof miniActionSchema>;
export interface MiniAPI {
  command: (action: MiniAction) => Promise<MiniState>;
  subscribe: (listener: (value: unknown) => void) => () => void;
}
