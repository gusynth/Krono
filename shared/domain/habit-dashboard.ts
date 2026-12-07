import type { HabitView } from '../contracts/habits';

/** Presentation derived from the confirmed snapshot; never writes occurrences or credit. */
export function timeHabitProgress(habit: HabitView) {
  const targetMs = habit.targetMinutes * 60000;
  const eligibleMs = Math.max(0, habit.today.durationMs);
  return {
    fraction: Math.min(1, eligibleMs / targetMs),
    remainingMs: Math.max(0, targetMs - eligibleMs),
  };
}
export function habitDashboard(habits: readonly HabitView[]) {
  const active = habits.filter((habit) => !habit.archived);
  const due = active.filter((habit) => ['pending', 'completed'].includes(habit.today.status));
  const completed = due.filter((habit) => habit.today.status === 'completed').length;
  return {
    expected: due.length,
    completed,
    pending: due.length - completed,
    resting: active.filter((habit) => habit.today.status === 'rest').length,
    remainingMs: due
      .filter((habit) => habit.kind === 'time' && habit.today.status === 'pending')
      .reduce((total, habit) => total + timeHabitProgress(habit).remainingMs, 0),
  };
}
