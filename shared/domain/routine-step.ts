import type { HabitView } from '../contracts/habits';
import { orderedHabits } from './habit-order';

export function nextRoutineHabit(
  habits: readonly HabitView[],
  selectedId: string | null,
  order?: readonly string[],
) {
  const pending = orderedHabits([...habits], order ? [...order] : undefined).filter(
    (h) => !h.archived && h.kind === 'time' && h.today.status === 'pending',
  );
  return pending.find((h) => h.id === selectedId) ?? pending[0] ?? null;
}
export const hasCurrentSession = (state: string) =>
  ['running', 'paused', 'recovering', 'storage-error'].includes(state);
