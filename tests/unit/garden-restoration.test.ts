import { expect, it } from 'vitest';
import { gardenRestoration } from '../../shared/domain/garden-restoration';
import { gardenProgress, gardenChapters } from '../../shared/domain/garden';
import { gardenActorPose } from '../../src/features/garden/garden-motion';
it('marcos começam cedo, conservam limites e não concedem crédito em visitas', () => {
  expect(gardenRestoration(25 * 60000 - 1, 'garden').detail).toBe(0);
  expect(gardenRestoration(25 * 60000, 'garden').detail).toBe(1);
  expect(gardenRestoration(50 * 60000, 'garden').detail).toBe(2);
  const input = 1800 * 60000;
  for (const c of gardenChapters) {
    const a = gardenRestoration(input, c.id);
    expect(gardenRestoration(input, c.id)).toEqual(a);
    expect(a.completed.every((m) => m.minutes <= 1800)).toBe(true);
  }
  expect(gardenRestoration(299 * 60000, 'courtyard').unlocked).toBe(false);
  expect(gardenRestoration(300 * 60000, 'garden').detail).toBe(6);
  expect(gardenRestoration(300 * 60000, 'courtyard').detail).toBe(0);
  expect(gardenProgress(input).minutes).toBe(1800);
  for (const n of [-1, NaN, Infinity, 0.5]) expect(() => gardenRestoration(n, 'garden')).toThrow();
});
it('todos os 24 marcos são ordenados e estudos extras preservam o percurso anterior', () => {
  const ids = new Set<string>();
  for (const c of gardenChapters) {
    const v = gardenRestoration(3000 * 60000, c.id);
    expect(v.completed).toHaveLength(6);
    let previous: number = c.minutes;
    for (const m of v.discoveries) {
      expect(m.minutes).toBeGreaterThan(previous);
      previous = m.minutes;
      ids.add(m.id);
    }
    expect(previous).toBe(c.endMinutes);
  }
  expect(ids.size).toBe(24);
  expect(gardenRestoration(3000 * 60000, 'observatory').study).toBe(0);
  expect(gardenRestoration(3600 * 60000, 'observatory').study).toBe(1);
  expect(gardenRestoration(3600 * 60000, 'observatory').detail).toBe(6);
});
it('percursos são contínuos e pausar conserva a posição sem novos estados gravados', () => {
  for (const c of gardenChapters) {
    for (let t = 0.02; t < 90; t += 0.02) {
      const pose = gardenActorPose(c.id, t, true),
        prior = gardenActorPose(c.id, t - 0.02, true),
        paused = gardenActorPose(c.id, t, false);
      expect(Math.hypot(pose.x - prior.x, pose.y - prior.y)).toBeLessThan(2);
      expect(paused.x).toBe(pose.x);
      expect(paused.y).toBe(pose.y);
      expect(paused.task).toBe('idle');
      expect(pose.x).toBeGreaterThan(20);
      expect(pose.x).toBeLessThan(350);
    }
  }
});
