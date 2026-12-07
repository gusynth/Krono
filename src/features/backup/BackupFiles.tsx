import { PixelIcon } from '../../design/PixelIcons';
import { useEffect, useRef, useState } from 'react';
import { backupReplySchema, type BackupReply } from '../../../shared/contracts/backup';

function focusControl(element: HTMLElement | null) {
  if (!element) return;
  element.focus();
}

export function BackupFiles() {
  const api = window.krono?.backup;
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState<BackupReply | null>(null),
    [error, setError] = useState(false),
    [restoreBusy, setRestoreBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const working = useRef(false),
    confirm = useRef<HTMLInputElement>(null),
    choose = useRef<HTMLButtonElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const inspecting = result?.code === 'inspected';
  useEffect(() => {
    if (inspecting) focusControl(confirm.current);
  }, [inspecting]);
  useEffect(() => {
    if (result?.code === 'canceled') focusControl(choose.current);
  }, [result]);
  if (!api) return null;
  async function run(work: () => Promise<BackupReply>, keepInspectionOnBusy = false) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(false);
    setRestoreBusy(false);
    try {
      const next = backupReplySchema.parse(await work());
      if (alive.current) {
        if (keepInspectionOnBusy && next.code === 'busy') {
          setRestoreBusy(true);
        } else {
          setResult(next);
          setConfirmed(false);
        }
      }
    } catch {
      if (alive.current) setError(true);
    } finally {
      working.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const messages: Partial<Record<BackupReply['code'], string>> = {
    saved:
      'backup salvo e validado. inclui somente dados confirmados. o arquivo não é criptografado.',
    restored: import.meta.env.DEV
      ? 'dados restaurados. execute npm run dev no terminal após o krono fechar.'
      : 'dados restaurados. a cópia anterior está na pasta backups do perfil do krono. feche e reabra o aplicativo se ele não reiniciar.',
    uncertain:
      'a comunicação foi interrompida durante a restauração. confira os dados ao reabrir o krono antes de tentar novamente.',
    canceled: 'operação cancelada.',
    busy: 'encerre a sessão atual antes de restaurar. uma sessão pausada ou em recuperação também precisa ser encerrada.',
    invalid:
      'arquivo incompatível, inválido ou confirmação expirada. nenhum dado foi substituído. selecione novamente.',
    error:
      'não foi possível concluir a operação. a restauração não foi confirmada. feche e reabra o krono antes de tentar novamente.',
  };
  return (
    <section className="backup-card backup-settings" aria-labelledby="backup-title">
      <header className="backup-card-heading">
        <PixelIcon name="archive" size={24} />
        <h2 id="backup-title">arquivos de backup</h2>
      </header>
      <p>
        salve um arquivo para guardar onde preferir. restaurar substitui os dados locais do krono.
      </p>
      <div className="backup-actions">
        <button
          data-primary={!inspecting || undefined}
          disabled={
            busy || inspecting || result?.code === 'restored' || result?.code === 'uncertain'
          }
          onClick={() => {
            void run(() => api.export());
          }}
        >
          salvar backup
        </button>
        <button
          ref={choose}
          disabled={
            busy || inspecting || result?.code === 'restored' || result?.code === 'uncertain'
          }
          onClick={() => {
            void run(() => api.inspect());
          }}
        >
          selecionar backup
        </button>
      </div>
      {inspecting && result.summary && (
        <div className="backup-confirm" role="group" aria-label="confirmar restauração">
          <p>
            backup de {new Date(result.summary.createdUtcMs).toLocaleString('pt-BR')}:{' '}
            {result.summary.sessions} {result.summary.sessions === 1 ? 'sessão' : 'sessões'} e{' '}
            {result.summary.habits} {result.summary.habits === 1 ? 'hábito' : 'hábitos'}. formato{' '}
            {result.summary.format}, versão {result.summary.appVersion}.
          </p>
          <p>
            {result.rescue
              ? 'os arquivos originais serão preservados na pasta rescue antes de substituir a base.'
              : 'uma cópia dos dados atuais será preservada antes de restaurar. encerre a sessão em andamento.'}
            {import.meta.env.DEV
              ? ' quando o krono dev fechar, execute npm run dev no terminal para reabrir.'
              : ' o krono reinicia ao concluir.'}
          </p>
          <label>
            <input
              ref={confirm}
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>
              {result.rescue
                ? 'confirmo substituir a base indisponível por este backup.'
                : 'confirmo substituir os dados locais por este backup.'}
            </span>
          </label>
          <div className="backup-actions">
            <button
              data-primary="true"
              disabled={busy || !confirmed}
              onClick={() => {
                void run(
                  () =>
                    api.restore({
                      token: result.token!,
                      confirmReplacement: true,
                      ...(result.rescue ? { rescue: true } : {}),
                    }),
                  true,
                );
              }}
            >
              {result.rescue ? 'resgatar' : 'restaurar'} e{' '}
              {import.meta.env.DEV ? 'fechar' : 'reiniciar'}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                void run(async () => {
                  await api.cancel();
                  return { code: 'canceled', summary: null, token: null };
                });
              }}
            >
              cancelar restauração
            </button>
          </div>
        </div>
      )}
      {restoreBusy && <p role="alert">{messages.busy}</p>}
      {busy && <p role="status">processando dados locais…</p>}
      {result && messages[result.code] && (
        <p role={['invalid', 'error', 'busy'].includes(result.code) ? 'alert' : 'status'}>
          {result.rescue && result.code === 'restored'
            ? 'resgate concluído. os arquivos originais estão na pasta rescue do perfil do krono.'
            : messages[result.code]}
        </p>
      )}
      {error && (
        <p role="alert">
          falha de comunicação. a restauração não foi confirmada; feche e reabra o aplicativo antes
          de tentar novamente.
        </p>
      )}
    </section>
  );
}
