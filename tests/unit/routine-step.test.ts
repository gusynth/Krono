import { expect, it } from 'vitest';
import { hasCurrentSession, nextRoutineHabit } from '../../shared/domain/routine-step';
import type { HabitView } from '../../shared/contracts/habits';
const h = (id: string, changes: Partial<HabitView> = {}): HabitView => ({
  id,
  name: id,
  kind: 'time',
  timezone: 'UTC',
  archived: false,
  frequency: { kind: 'daily' },
  targetMinutes: 25,
  pendingChange: false,
  nextFrequency: null,
  nextTargetMinutes: null,
  today: { date: '2026-11-13', status: 'pending', durationMs: 0 },
  history: [],
  streak: 0,
  completed: 0,
  expected: 0,
  ...changes,
});
it('preparação respeita ordem manual, seleção elegível e dias de descanso sem alterar o histórico', () => {
  const habits = [
    h('a'),
    h('b'),
    h('c', { archived: true }),
    h('d', { kind: 'action' }),
    h('e', { today: { date: '2026-11-13', status: 'rest', durationMs: 0 } }),
  ];
  const original = structuredClone(habits);
  expect(nextRoutineHabit(habits, null, ['b', 'a'])?.id).toBe('b');
  expect(nextRoutineHabit(habits, 'a', ['b', 'a'])?.id).toBe('a');
  expect(nextRoutineHabit(habits, 'c', ['b', 'a'])?.id).toBe('b');
  expect(nextRoutineHabit(habits.slice(2), 'e')).toBeNull();
  expect(habits).toEqual(original);
});
it('sessão ativa, suspensa ou em recuperação nunca entra no fluxo de preparar outra', () => {
  for (const state of ['running', 'paused', 'recovering', 'storage-error'])
    expect(hasCurrentSession(state)).toBe(true);
  for (const state of ['idle', 'awaiting-next']) expect(hasCurrentSession(state)).toBe(false);
});
