import { useDialogDismiss } from '../../design/useDialogDismiss';
import { FinishEstimate } from './FinishEstimate';
import { useContentMotion } from '../../design/useContentMotion';
import { FocusCycleActions } from './FocusCycleActions';
import { AppDialog } from '../../design/AppDialog';
import { useRef, useState } from 'react';
import { PixelIcon } from '../../design/PixelIcons';
import { timerSnapshotSchema } from '../../../shared/contracts/timer';
import { miniCorners, type MiniAction, type MiniCorner } from '../../../shared/contracts/mini';
import { useFocusTimer } from './useFocusTimer';
import { timerPresentation } from './timerPresentation';
import { SlotDigits } from './SlotDigits';
import { WindowTitlebar } from '../../design/WindowTitlebar';
import { PixelKMark } from '../../design/PixelKMark';

export function MiniTimer({
  active,
  corner,
  comfortable,
  canReposition = true,
  habitNames,
  command,
  prepareReview,
  onReviewError,
  reducedMotion = false,
}: {
  reducedMotion?: boolean;
  active: boolean;
  corner?: MiniCorner | null;
  comfortable?: boolean;
  canReposition?: boolean;
  habitNames?: Record<string, string>;
  command: (action: MiniAction) => Promise<boolean>;
  prepareReview: () => () => void;
  onReviewError: (message: string) => void;
}) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const exit = useDialogDismiss(() => setConfirmEnd(false));
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewing = useRef(false);
  const timer = useFocusTimer(active),
    state = timer.value.state;
  const { action, actionLabel, status, phaseLabel, rest, currentMs, progress, completedFocus } =
    timerPresentation(timer.value, timer.remaining, timer.elapsed);
  const seconds = Math.ceil(currentMs / 1000);
  const reduce = reducedMotion || !active;
  const motionKey = `${phaseLabel}:${state}`;
  const phaseMotion = useContentMotion(motionKey, reduce);
  const digitsMotion = useContentMotion<HTMLElement>(motionKey, reduce);
  const statusMotion = useContentMotion(motionKey, reduce);
  const habit = timer.value.habitId ? habitNames?.[timer.value.habitId] : undefined;
  const actionMotion = useContentMotion<HTMLButtonElement>(motionKey, reduce);
  async function review() {
    if (reviewing.current || timer.busy || !timer.ready) return;
    reviewing.current = true;
    setReviewBusy(true);
    setReviewError(null);
    const finishReview = prepareReview();
    let left = false;
    try {
      const latest = timerSnapshotSchema.parse(await window.krono!.timer!.read());
      if (!timerPresentation(latest, latest.remainingMs, latest.elapsedMs).completedFocus) return;
      if (!(await command('leave'))) return;
      left = true;
      const after = timerSnapshotSchema.parse(await window.krono!.timer!.read());
      if (after.revision === latest.revision) finishReview();
    } catch {
      const message = 'não foi possível abrir a rotina. tente novamente.';
      if (left) onReviewError(message);
      else setReviewError(message);
    } finally {
      reviewing.current = false;
      setReviewBusy(false);
    }
  }
  return (
    <section
      className="mini-timer"
      aria-label="Mini temporizador"
      data-phase={rest ? 'rest' : 'focus'}
      data-state={state}
      data-comfortable={!!comfortable}
    >
      <WindowTitlebar compact />
      <header className="mini-toolbar">
        <div className="mini-brand">
          <PixelKMark size={16} />
          <span>krono</span>
        </div>
        {canReposition ? (
          <select
            className="mini-position"
            aria-label="posição do mini timer"
            value={corner ?? 'floating'}
            onChange={(event) => {
              const next = miniCorners.find((position) => position === event.currentTarget.value);
              void command(next ?? 'floating');
            }}
          >
            <option value="floating">janela livre</option>
            <option value="top-left">superior esquerdo</option>
            <option value="top-right">superior direito</option>
            <option value="bottom-left">inferior esquerdo</option>
            <option value="bottom-right">inferior direito</option>
          </select>
        ) : (
          <small
            className="mini-position-note"
            title="o ambiente gráfico controla a posição da janela"
          >
            janela livre
          </small>
        )}
        <button
          className="mini-size"
          onClick={() => {
            void command('size');
          }}
          aria-label={comfortable ? 'Diminuir mini timer' : 'Ampliar mini timer'}
        >
          {comfortable ? (
            <PixelIcon name="minimize" size={12} />
          ) : (
            <PixelIcon name="maximize" size={12} />
          )}
        </button>
      </header>
      <div className="mini-card">
        <div className="mini-context">
          <span ref={phaseMotion} className="mini-badge" data-phase={rest ? 'rest' : 'focus'}>
            {phaseLabel}
          </span>
          <span
            className="mini-habit"
            title={timer.value.intention ?? habit ?? 'Sessão sem hábito vinculado'}
          >
            <PixelIcon name="link" size={12} />
            <span>{timer.value.intention ?? habit ?? 'sem vínculo'}</span>
          </span>
        </div>
        <span ref={statusMotion} className="mini-status" role="status">
          {status}
        </span>
        <strong ref={digitsMotion} className="mini-digits-wrap">
          <SlotDigits
            className="mini-digits"
            minutesText={String(Math.floor(seconds / 60)).padStart(2, '0')}
            secondsText={String(seconds % 60).padStart(2, '0')}
            running={state === 'running'}
            reduced={reduce}
          />
        </strong>
        {comfortable && (
          <FinishEstimate now={timer.civilNow} state={state} remaining={timer.remaining} />
        )}
        <div className="mini-progress" aria-hidden="true">
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="mini-actions" inert={reviewBusy}>
          <button
            ref={actionMotion}
            data-timer-primary
            className="mini-primary"
            data-state={state}
            disabled={!timer.ready}
            aria-disabled={timer.busy || reviewBusy}
            onClick={() => {
              void timer.send(action);
            }}
          >
            {state === 'running' ? (
              <PixelIcon name="pause" size={12} />
            ) : (
              <PixelIcon name="play" size={12} />
            )}
            {actionLabel}
          </button>
          <button
            className="mini-control mini-leave"
            aria-label="Voltar à janela completa"
            title="Fechar mini timer e voltar ao aplicativo"
            onClick={() => {
              void command('leave');
            }}
          >
            <PixelIcon name="maximize" size={12} />
            <span>voltar</span>
          </button>
        </div>
      </div>
      <div className="mini-cycle-actions" inert={reviewBusy}>
        {['running', 'paused', 'recovering'].includes(state) && (
          <button
            className="mini-end"
            disabled={!timer.ready || timer.busy}
            onClick={() => setConfirmEnd(true)}
          >
            encerrar sessão
          </button>
        )}
        <FocusCycleActions timer={timer} />
        {completedFocus && (
          <button
            className="mini-review"
            disabled={!timer.ready || timer.busy || reviewBusy}
            onClick={() => {
              void review();
            }}
          >
            ver minha rotina <PixelIcon name="arrow-right" size={12} />
          </button>
        )}
      </div>
      {confirmEnd && (
        <AppDialog surfaceRef={exit.surface} title="encerrar sessão" alert onCancel={exit.dismiss}>
          <p>o tempo parcial será preservado, sem contar como foco concluído.</p>
          <div className="dialog-actions">
            <button data-dialog-cancel onClick={exit.dismiss}>
              continuar sessão
            </button>
            <button
              data-danger="true"
              disabled={timer.busy}
              onClick={() => {
                void timer.send('cancel').then((ok) => {
                  if (ok) exit.dismiss();
                });
              }}
            >
              encerrar
            </button>
          </div>
        </AppDialog>
      )}
      {(reviewError || timer.error || timer.value.message) && (
        <p role="alert">{reviewError ?? timer.error ?? timer.value.message}</p>
      )}
    </section>
  );
}
