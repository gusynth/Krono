import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PixelIcon } from '../../design/PixelIcons';
import { timerSnapshotSchema } from '../../../shared/contracts/timer';
import { hasCurrentSession, nextRoutineHabit } from '../../../shared/domain/routine-step';
import { useDesktop } from '../settings/useDesktop';
import type { HabitsModel } from '../habits/useHabits';

type Status = { state: string; phase: string; ready: boolean; error: boolean };
export function RoutineStep({
  active,
  habits,
  onFocus,
  onHabits,
}: {
  active: boolean;
  habits: HabitsModel;
  onFocus: () => void;
  onHabits?: () => void;
}) {
  const desktop = useDesktop();
  const [status, setStatus] = useState<Status>({
    state: 'idle',
    phase: 'focus',
    ready: false,
    error: false,
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const mounted = useRef(true),
    epoch = useRef({ value: 0 });
  useLayoutEffect(() => {
    const counter = epoch.current;
    counter.value++;
    return () => {
      counter.value++;
    };
  }, [active]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const api = window.krono?.timer;
    if (!active || !api) return;
    let alive = true,
      revision = -1;
    const accept = (raw: unknown) => {
      try {
        const next = timerSnapshotSchema.parse(raw);
        if (!alive || next.revision < revision) return;
        revision = next.revision;
        setStatus((old) =>
          old.ready && !old.error && old.state === next.state && old.phase === next.phase
            ? old
            : { state: next.state, phase: next.phase, ready: true, error: false },
        );
      } catch {
        if (alive) setStatus((old) => ({ ...old, ready: false, error: true }));
      }
    };
    const off = api.subscribe(accept);
    void api
      .read()
      .then(accept)
      .catch(() => {
        if (alive) setStatus((old) => ({ ...old, ready: false, error: true }));
      });
    return () => {
      alive = false;
      off();
    };
  }, [active]);
  const next = nextRoutineHabit(
    habits.value?.habits ?? [],
    habits.value?.selectedId ?? null,
    desktop.value?.preferences.habitOrder,
  );
  const unavailable = status.error || !!desktop.error;
  const continuing = hasCurrentSession(status.state),
    awaiting = status.state === 'awaiting-next';
  async function prepare() {
    if (busy) return;
    const ticket = epoch.current.value;
    setBusy(true);
    setError(null);
    try {
      const raw = await window.krono?.timer?.read();
      if (!mounted.current || ticket !== epoch.current.value) return;
      if (raw) {
        const latest = timerSnapshotSchema.parse(raw);
        if (hasCurrentSession(latest.state) || latest.state === 'awaiting-next') {
          onFocus();
          return;
        }
      }
      if (next && habits.value?.selectedId !== next.id && !(await habits.send('select', next.id)))
        return;
      if (mounted.current && ticket === epoch.current.value) onFocus();
    } catch {
      if (mounted.current && ticket === epoch.current.value)
        setError('não foi possível preparar o foco. abra o temporizador para conferir a sessão.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <section className="routine-step" aria-label="Próximo passo da sua rotina">
      <div
        className="routine-step-symbol"
        data-ready={!continuing && !awaiting ? 'true' : undefined}
        aria-hidden="true"
      >
        {continuing ? (
          <PixelIcon name="square-pause" size={24} />
        ) : awaiting ? (
          <PixelIcon name="leaf" size={24} />
        ) : (
          <PixelIcon name="play-focus" size={24} />
        )}
      </div>
      <div className="routine-step-copy">
        <span className="eyebrow">
          {continuing
            ? 'sua sessão atual'
            : awaiting
              ? 'uma etapa concluída'
              : 'para seu próximo foco'}
        </span>
        <h3>
          {continuing
            ? status.state === 'storage-error'
              ? 'confira o salvamento da sessão'
              : status.state === 'recovering'
                ? 'há uma sessão para recuperar'
                : status.state === 'paused'
                  ? 'sua sessão está pausada'
                  : status.phase.includes('break')
                    ? 'sua pausa está em andamento'
                    : 'seu foco está em andamento'
            : awaiting
              ? 'etapa concluída'
              : next
                ? next.name
                : 'prepare um foco'}
        </h3>
        <p>
          {continuing
            ? 'volte ao temporizador para acompanhar, retomar ou encerrar.'
            : awaiting
              ? 'a próxima etapa começa somente quando você confirmar no temporizador.'
              : next
                ? `meta deste hábito: ${next.targetMinutes} min. você escolhe quando iniciar o foco.`
                : 'ajuste o tempo no temporizador e comece quando estiver pronto.'}
        </p>
      </div>
      <div className="routine-step-actions">
        <button
          data-primary="true"
          disabled={
            busy ||
            (!continuing &&
              !awaiting &&
              !unavailable &&
              (!status.ready || !desktop.value || habits.busy || habits.blocked))
          }
          onClick={() => {
            if (continuing || awaiting || unavailable) onFocus();
            else void prepare();
          }}
        >
          {busy
            ? 'preparando…'
            : continuing
              ? 'voltar à sessão'
              : awaiting
                ? 'abrir próxima etapa'
                : unavailable
                  ? 'conferir temporizador'
                  : next
                    ? 'preparar foco'
                    : 'escolher um foco'}
          <PixelIcon name="arrow-right" size={12} />
        </button>
        {onHabits && !continuing && !awaiting && (
          <button className="routine-view-habits" onClick={onHabits}>
            ver minha rotina
          </button>
        )}
      </div>
      {(error || habits.error || unavailable) && (
        <p className="routine-step-error" role="alert">
          {error ??
            habits.error ??
            desktop.error ??
            'não foi possível consultar a sessão. abra o temporizador para conferir.'}
        </p>
      )}
    </section>
  );
}
