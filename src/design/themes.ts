import { themeSchema, type Theme } from '../../shared/contracts/appearance';
export const themes = [
  {
    id: 'original',
    name: 'Krono 16-bit',
    description: 'Preto, branco, verde e vermelho em grade 16-bit monocromática.',
  },
] as const;
export type { Theme };
export const isTheme = (value: unknown): value is Theme => themeSchema.safeParse(value).success;
