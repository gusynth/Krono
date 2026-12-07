import { observeTimerHistory } from '../../../shared/contracts/timer';
import { useEffect, useState } from 'react';
import { goalsSnapshotSchema, type GoalsSnapshot } from '../../../shared/contracts/production';
import { refreshBatch } from '../../design/refreshBatch';
import { durationLabel } from './format';
export function DailyGoalContext({ active }: { active: boolean }) {
  const [value, setValue] = useState<GoalsSnapshot | null>(null),
    [error, setError] = useState(false);
  useEffect(() => {
    const api = window.krono?.production;
    if (!api || !active) return;
    let alive = true,
      sequence = 0,
      timeout: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const ticket = ++sequence;
      try {
        const next = goalsSnapshotSchema.parse(await api.goals());
        if (alive && ticket === sequence) {
          setValue(next);
          setError(false);
          clearTimeout(timeout);
          timeout = setTimeout(() => {
            void read();
          }, next.refreshAfterMs + 100);
        }
      } catch {
        if (alive && ticket === sequence) setError(true);
      }
    };
    const batch = refreshBatch(() => {
      void read();
    });
    const resume = () => {
      if (!document.hidden) batch.schedule();
    };
    void read();
    const off = api.subscribe(() => {
        batch.schedule();
      }),
      offTimer = window.krono?.timer?.subscribe(observeTimerHistory(() => batch.schedule()));
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      alive = false;
      clearTimeout(timeout);
      batch.cancel();
      off();
      offTimer?.();
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [active]);
  return (
    <strong>
      {error
        ? 'meta indisponível'
        : value?.daily.definition?.targetMs
          ? `${durationLabel(value.daily.actualMs)} / ${durationLabel(value.daily.definition.targetMs)}`
          : value?.daily.pending?.targetMs
            ? 'meta agendada'
            : window.krono?.production && !value
              ? 'carregando…'
              : 'sem meta'}
    </strong>
  );
}
