import { expect, it } from 'vitest';
import { habitDashboard, timeHabitProgress } from '../../shared/domain/habit-dashboard';
import type { HabitView } from '../../shared/contracts/habits';
const habit = (changes: Partial<HabitView> = {}): HabitView => ({
  id: 'a',
  name: 'Leitura',
  kind: 'time',
  timezone: 'America/Sao_Paulo',
  archived: false,
  frequency: { kind: 'daily' },
  targetMinutes: 25,
  pendingChange: false,
  nextFrequency: null,
  nextTargetMinutes: null,
  today: { date: '2026-11-11', status: 'pending', durationMs: 0 },
  history: [],
  streak: 0,
  completed: 0,
  expected: 0,
  ...changes,
});
it('resumo usa somente ocorrências atuais ativas e preserva o snapshot', () => {
  const pending = habit({ today: { date: '2026-11-11', status: 'pending', durationMs: 30_000 } });
  const done = habit({
    kind: 'action',
    today: { date: '2026-11-11', status: 'completed', durationMs: 0 },
  });
  const rest = habit({ today: { date: '2026-11-11', status: 'rest', durationMs: 0 } });
  const archived = habit({ archived: true });
  const inputs = [pending, done, rest, archived];
  const before = structuredClone(inputs);
  expect(habitDashboard(inputs)).toEqual({
    expected: 2,
    completed: 1,
    pending: 1,
    resting: 1,
    remainingMs: 1470000,
  });
  expect(inputs).toEqual(before);
  expect(habitDashboard([])).toEqual({
    expected: 0,
    completed: 0,
    pending: 0,
    resting: 0,
    remainingMs: 0,
  });
});
it('barra conserva frações de minuto, limita excedentes e usa a meta vigente', () => {
  const v = habit({
    targetMinutes: 25,
    nextTargetMinutes: 60,
    today: { date: '2026-11-11', status: 'pending', durationMs: 750000 },
  });
  expect(timeHabitProgress(v)).toEqual({ fraction: 0.5, remainingMs: 750000 });
  expect(
    timeHabitProgress(
      habit({ today: { date: '2026-11-11', status: 'completed', durationMs: 2000000 } }),
    ),
  ).toEqual({ fraction: 1, remainingMs: 0 });
});
