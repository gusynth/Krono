import { describe, expect, it } from 'vitest';
import {
  activeMs,
  allocateDays,
  closeCycle,
  complete,
  initialTimer,
  snapshot,
} from '../../shared/domain/timer';
import { defaultPreset } from '../../shared/contracts/timer';

describe('shared/domain/timer', () => {
  it('calcula snapshot inicial pronto para foco de 25 min', () => {
    const rec = initialTimer();
    const snap = snapshot(rec);
    expect(snap.state).toBe('idle');
    expect(snap.phase).toBe('focus');
    expect(snap.durationMs).toBe(1_500_000);
    expect(snap.remainingMs).toBe(1_500_000);
    expect(snap.focusNumber).toBe(1);
  });

  it('divide sessões que cruzam a meia-noite civil corretamente', () => {
    const startUtc = 1_795_747_800_000; // 2026-11-26 23:50 America/Sao_Paulo
    const session = {
      id: '00000000-0000-4000-8000-000000000001',
      phase: 'focus' as const,
      preset: defaultPreset,
      timezone: 'America/Sao_Paulo',
      startedUtcMs: startUtc,
      segments: [{ startUtcMs: startUtc, durationMs: 1_500_000 }],
    };
    expect(activeMs(session)).toBe(1_500_000);
    expect(allocateDays(session)).toEqual([
      { date: '2026-11-26', durationMs: 600_000 },
      { date: '2026-11-27', durationMs: 900_000 },
    ]);
  });

  it('avança ciclos até pausa longa e encerra conjunto preservando histórico', () => {
    let rec = initialTimer();
    for (let i = 1; i <= 3; i++) {
      rec = complete({ ...rec, phase: 'focus' });
      expect(rec.nextPhase).toBe('short-break');
    }
    rec = complete({ ...rec, phase: 'focus' });
    expect(rec.nextPhase).toBe('long-break');
    const closed = closeCycle(rec, '2026-11-27', true);
    expect(closed.cycle).toBe(4);
    expect(closed.cycleBase).toBe(4);
    expect(closed.focusCompleted).toBe(true);
  });
});
