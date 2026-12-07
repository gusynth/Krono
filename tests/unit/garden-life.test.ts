import { expect, it } from 'vitest';
import { gardenLife, gardenLifeDiscoveries } from '../../shared/domain/garden-life';
import { gardenChapters, gardenProgress } from '../../shared/domain/garden';
it('vida é aditiva, determinística e conserva os capítulos originais', () => {
  expect(gardenLife(0, 'garden').total).toBe(0);
  for (const item of gardenLifeDiscoveries) {
    expect(
      gardenLife(item.minutes * 60000 - 1, item.chapter).entries.find((x) => x.id === item.id)
        ?.unlocked,
    ).toBe(false);
    expect(
      gardenLife(item.minutes * 60000, item.chapter).entries.find((x) => x.id === item.id)
        ?.unlocked,
    ).toBe(true);
  }
  expect(new Set(gardenLifeDiscoveries.map((x) => x.id)).size).toBe(12);
  for (const c of gardenChapters) {
    const view = gardenLife(3000 * 60000, c.id);
    expect(view.localCount).toBe(3);
    expect(view.total).toBe(12);
    expect(gardenLife(3000 * 60000, c.id)).toEqual(view);
  }
  expect(gardenProgress(300 * 60000).chapter.id).toBe('courtyard');
  expect(gardenProgress(900 * 60000).chapter.id).toBe('library');
  expect(gardenProgress(1800 * 60000).chapter.id).toBe('observatory');
});
it('progresso mantém frações, não inventa infinitas descobertas e rejeita crédito inválido', () => {
  expect(gardenLife(25 * 60000 - 1, 'garden').remainingMs).toBe(1);
  for (let n = 0; n < 4000; n += 13) {
    const v = gardenLife(n * 60000, 'garden');
    expect(v.fraction).toBeGreaterThanOrEqual(0);
    expect(v.fraction).toBeLessThanOrEqual(1);
    expect(v.remainingMs).toBeGreaterThanOrEqual(0);
  }
  expect(gardenLife(100000 * 60000, 'observatory').next).toBeNull();
  for (const value of [-1, NaN, Infinity, 0.5]) expect(() => gardenLife(value, 'garden')).toThrow();
});
