import { useEffect, useRef, useState } from 'react';
import {
  shellDialogSchema,
  type ShellDialogRequest,
  type ShellChoice,
} from '../../../shared/contracts/shell-dialog';
import { AppDialog } from '../../design/AppDialog';

export function ShellDialog() {
  const api = window.krono?.shellDialog;
  const [request, setRequest] = useState<ShellDialogRequest | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const returnFocus = useRef(true);
  const responding = useRef(false);
  useEffect(() => {
    if (!api) return;
    let alive = true,
      received = false;
    const accept = (value: unknown) => {
      const parsed = shellDialogSchema.nullable().safeParse(value);
      if (alive && parsed.success) {
        if (parsed.data) returnFocus.current = true;
        setRequest(parsed.data);
        setBusy(false);
        setError(false);
      }
    };
    const off = api.subscribe((value) => {
      received = true;
      accept(value);
    });
    void api
      .read()
      .then((value) => {
        if (!received) accept(value);
      })
      .catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, [api]);
  async function respond(choice: ShellChoice) {
    if (!api || !request || responding.current) return;
    responding.current = true;
    returnFocus.current = choice === 'cancel';
    setBusy(true);
    try {
      if (await api.respond({ id: request.id, choice })) setRequest(null);
      else setError(true);
    } catch {
      setError(true);
    } finally {
      responding.current = false;
      setBusy(false);
    }
  }
  if (!request) return null;
  return (
    <AppDialog
      key={request.id}
      restoreFocus={returnFocus}
      icon="exit-app"
      className="shell-close-dialog"
      title="fechar o krono?"
      onCancel={() => {
        void respond('cancel');
      }}
    >
      <p>
        {request.canHide
          ? 'mantenha o krono na bandeja para reabrir pelo ícone quando quiser, ou feche o aplicativo.'
          : 'feche o aplicativo ou cancele para continuar nesta janela.'}
      </p>
      {request.storageError ? (
        <p role="alert">
          há uma falha ao salvar. somente o último registro confirmado poderá ser recuperado.
        </p>
      ) : (
        request.running && (
          <p className="shell-close-note">
            {request.canHide ? 'na bandeja, o temporizador continua rodando. ' : ''}ao fechar, a
            sessão atual é pausada.
          </p>
        )
      )}
      {error && <p role="alert">não foi possível confirmar a ação. tente novamente.</p>}
      <div className="dialog-actions shell-dialog-actions">
        <button
          type="button"
          className="shell-btn-cancel"
          autoFocus
          disabled={busy}
          onClick={() => {
            void respond('cancel');
          }}
        >
          cancelar
        </button>
        <div className="shell-dialog-right">
          <button
            type="button"
            data-danger="true"
            data-primary={request.kind === 'quit' && !request.canHide ? 'true' : undefined}
            disabled={busy}
            onClick={() => {
              void respond('quit');
            }}
          >
            fechar
          </button>
          {request.canHide && (
            <button
              type="button"
              data-primary="true"
              disabled={busy}
              onClick={() => {
                void respond('hide');
              }}
            >
              manter na bandeja
            </button>
          )}
        </div>
      </div>
    </AppDialog>
  );
}
