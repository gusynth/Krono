import { useDialogDismiss } from '../../design/useDialogDismiss';
import { useState } from 'react';
import { AppDialog } from '../../design/AppDialog';
import type { useFocusTimer } from './useFocusTimer';

export function FocusCycleActions({ timer }: { timer: ReturnType<typeof useFocusTimer> }) {
  const [confirm, setConfirm] = useState(false);
  const exit = useDialogDismiss(() => setConfirm(false));
  if (!timer.live) return null;
  const { state, phase, canEndCycle, singleFocus } = timer.value;
  const interrupted = ['running', 'paused', 'recovering'].includes(state);
  return (
    <>
      {state === 'idle' && phase === 'focus' && (
        <button
          type="button"
          role="switch"
          aria-checked={singleFocus ?? false}
          className="single-focus-option"
          disabled={!timer.ready || timer.busy}
          onClick={() => {
            void timer.send('set-single-focus', undefined, undefined, !singleFocus);
          }}
        >
          <i aria-hidden="true" />
          <span>somente este foco</span>
        </button>
      )}
      {canEndCycle && state !== 'storage-error' && (
        <button
          type="button"
          className="focus-cycle-end"
          disabled={!timer.ready || timer.busy}
          onClick={() => {
            if (interrupted) setConfirm(true);
            else void timer.send('end-cycle');
          }}
        >
          encerrar ciclo
        </button>
      )}
      {confirm && (
        <AppDialog surfaceRef={exit.surface} alert title="encerrar ciclo" onCancel={exit.dismiss}>
          <p>
            encerrar a sessão e este ciclo? o tempo desta sessão será preservado como parcial, sem
            contar como foco concluído. os focos já concluídos permanecem registrados. o próximo
            começa em 1 de {timer.value.longEvery}.
          </p>
          <div className="dialog-actions">
            <button autoFocus onClick={exit.dismiss}>
              continuar sessão
            </button>
            <button
              data-danger="true"
              disabled={timer.busy}
              onClick={() => {
                void timer.send('end-cycle').then((ok) => {
                  if (ok) exit.dismiss();
                });
              }}
            >
              encerrar ciclo
            </button>
          </div>
        </AppDialog>
      )}
    </>
  );
}
