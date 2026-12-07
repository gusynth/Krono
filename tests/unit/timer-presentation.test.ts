import { describe, expect, it } from 'vitest';
import { timerPresentation } from '../../src/features/focus/timerPresentation';
import { initialTimer, snapshot } from '../../shared/domain/timer';

describe('timer presentation', () => {
  const initial = snapshot(initialTimer());
  it.each([
    ['short-break', 300_000, 'iniciar pausa curta'],
    ['long-break', 900_000, 'iniciar pausa longa'],
  ] as const)('shows a full manual %s without starting it', (nextPhase, ms, label) => {
    const ready = { ...initial, state: 'awaiting-next', nextPhase } as const;
    expect(timerPresentation(ready, 0, 1_500_000)).toMatchObject({
      phase: nextPhase,
      currentMs: ms,
      progress: 0,
      action: 'start',
      actionLabel: label,
      completedFocus: true,
      rest: true,
    });
  });

  it('continues to show the running automatic pause and its remaining time', () => {
    const active = {
      ...initial,
      state: 'running',
      phase: 'short-break',
      autoAdvance: true,
      durationMs: 300_000,
    } as const;
    expect(timerPresentation(active, 290_000, 10_000)).toMatchObject({
      phase: 'short-break',
      currentMs: 290_000,
      action: 'pause',
      completedFocus: false,
    });
  });

  it('labels a free focus distinctly', () => {
    const free = { ...initial, phase: 'free', durationMs: null } as const;
    expect(timerPresentation(free, null, 0).actionLabel).toBe('iniciar foco livre');
  });
});
