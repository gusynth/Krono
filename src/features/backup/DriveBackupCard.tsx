import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { PixelIcon } from '../../design/PixelIcons';
import {
  driveStatusSchema,
  type DriveAction,
  type DriveStatus,
} from '../../../shared/contracts/drive-backup';
import { backupReplySchema, type BackupReply } from '../../../shared/contracts/backup';
import { AppDialog } from '../../design/AppDialog';
import { useDialogDismiss } from '../../design/useDialogDismiss';

const messages: Record<string, string> = {
  busy: 'outra operação está em andamento. tente novamente em instantes.',
  invalid_client: 'o arquivo selecionado precisa ser de um cliente google para computador.',
  not_configured: 'o google drive ainda não está disponível nesta versão do krono.',
  reauthorize: 'a autorização do google expirou. desconecte e conecte novamente.',
  browser: 'não foi possível abrir a autorização no navegador.',
  timeout: 'o tempo para autorizar terminou. tente conectar novamente.',
  api_disabled:
    'ative a google drive api no mesmo projeto do google cloud que gerou a configuração do krono. depois, tente de novo.',
  drive_full: 'o google drive está sem espaço. libere espaço na sua conta e tente novamente.',
  insufficient_scope:
    'o google drive não recebeu a permissão para salvar cópias. desconecte e autorize novamente.',
  domain_policy:
    'a organização desta conta bloqueia o acesso do krono ao drive. use uma conta pessoal ou consulte o administrador.',
  permission: 'o google drive recusou esta operação. confira se a conta conectada tem acesso.',
  quota: 'o drive limitou as solicitações. tente novamente mais tarde.',
  vault: 'não foi possível acessar o cofre de credenciais. confira se ele está desbloqueado.',
  network: 'o krono não conseguiu falar com o google drive. confira a conexão e tente novamente.',
  drive: 'o google drive não concluiu a operação.',
  large_backup: 'este backup excede o limite de 128 mb para envio.',
  invalid_backup: 'o arquivo do drive está incompleto ou incompatível com o krono.',
  storage: 'o krono não conseguiu acessar os dados locais.',
  focus: 'termine ou pause o foco antes de enviar uma cópia.',
  disconnected: 'conecte o google drive para continuar.',
};

const phases = {
  idle: '',
  'choosing-client': 'aguardando a configuração de teste…',
  connecting: 'aguardando autorização no navegador…',
  disconnecting: 'desconectando…',
  uploading: 'enviando backup…',
  listing: 'buscando backups no drive…',
  downloading: 'baixando e verificando a cópia…',
};

const formatDate = (date: number) => new Date(date).toLocaleString('pt-BR');

function RestoreFromDrive({
  source,
  onClose,
}: {
  source: BackupReply & { code: 'inspected' };
  onClose: () => void;
}) {
  const { surface, dismiss } = useDialogDismiss(onClose);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const working = useRef(false);

  async function restore() {
    const api = window.krono?.backup;
    if (!api || !source.token || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const reply = backupReplySchema.parse(
        await api.restore({
          token: source.token,
          confirmReplacement: true,
          ...(source.rescue ? { rescue: true } : {}),
        }),
      );
      if (reply.code === 'busy') {
        setMessage('encerre a sessão atual antes de restaurar, mesmo se ela estiver pausada.');
      } else if (reply.code === 'restored' || reply.code === 'uncertain') {
        setMessage(
          import.meta.env.DEV
            ? 'execute npm run dev no terminal após o krono fechar para conferir os dados.'
            : 'aguarde o krono reabrir antes de tentar outra restauração.',
        );
        return;
      } else {
        setMessage('não foi possível restaurar. feche esta janela e selecione a cópia novamente.');
      }
    } catch {
      setMessage(
        'não foi possível confirmar a operação. confira os dados antes de tentar novamente.',
      );
    }
    setBusy(false);
    working.current = false;
  }

  return (
    <AppDialog
      className="backup-drive-dialog"
      surfaceRef={surface}
      title="restaurar backup do drive?"
      onCancel={() => {
        if (!working.current) dismiss();
      }}
    >
      {source.summary && (
        <p>
          cópia de {formatDate(source.summary.createdUtcMs)} · {source.summary.sessions}{' '}
          {source.summary.sessions === 1 ? 'sessão' : 'sessões'} · {source.summary.habits}{' '}
          {source.summary.habits === 1 ? 'hábito' : 'hábitos'}
        </p>
      )}
      <p>
        {source.rescue
          ? 'o krono guarda os arquivos originais antes de substituir a base.'
          : 'o krono guarda uma cópia dos dados atuais antes de substituí-los.'}
        {import.meta.env.DEV
          ? ' quando o krono dev fechar, execute npm run dev no terminal para reabrir.'
          : ' o krono reinicia ao concluir.'}
      </p>
      {message && <p role="alert">{message}</p>}
      <div className="dialog-actions">
        <button type="button" data-dialog-cancel disabled={busy} onClick={dismiss}>
          cancelar
        </button>
        <button type="button" data-primary="true" disabled={busy} onClick={() => void restore()}>
          {busy
            ? 'restaurando…'
            : import.meta.env.DEV
              ? 'restaurar e fechar'
              : 'restaurar e reiniciar'}
        </button>
      </div>
    </AppDialog>
  );
}

export function DriveBackupCard({ review }: { review: { id: string } | null }) {
  const api = window.krono?.driveBackup;
  const [status, setStatus] = useState<DriveStatus>();
  const [pending, setPending] = useState(false);
  const [uploadConfirmed, setUploadConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [restore, setRestore] = useState<(BackupReply & { code: 'inspected' }) | null>(null);
  const operation = useRef(false);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    let eventSeen = false;
    let previous: DriveStatus | undefined;
    let confirmationTimer: number | undefined;
    const accept = (value: unknown) => {
      const parsed = driveStatusSchema.safeParse(value);
      if (!alive || !parsed.success) return;
      const next = parsed.data;
      if (!next.connected || next.phase === 'uploading' || next.error) {
        window.clearTimeout(confirmationTimer);
        setUploadConfirmed(false);
      } else if (
        previous?.connected &&
        next.lastUploadUtcMs !== null &&
        next.lastUploadUtcMs !== previous.lastUploadUtcMs
      ) {
        window.clearTimeout(confirmationTimer);
        setUploadConfirmed(true);
        confirmationTimer = window.setTimeout(() => setUploadConfirmed(false), 2600);
      }
      previous = next;
      setStatus(next);
    };
    const unsubscribe = api.subscribe((value) => {
      eventSeen = true;
      accept(value);
    });
    void api
      .status()
      .then((value) => {
        if (!eventSeen) accept(value);
      })
      .catch(() => {
        if (alive && !eventSeen) setError('não foi possível consultar o backup na nuvem.');
      });
    return () => {
      alive = false;
      window.clearTimeout(confirmationTimer);
      unsubscribe();
    };
  }, [api]);

  async function run(work: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setPending(true);
    setError('');
    try {
      await work();
    } catch (reason) {
      setError(
        typeof reason === 'string'
          ? (messages[reason] ?? 'não foi possível concluir a operação no drive.')
          : 'não foi possível concluir a operação no drive.',
      );
    } finally {
      setPending(false);
      operation.current = false;
    }
  }

  function act(action: DriveAction) {
    if (api) void run(() => api.action(action));
  }

  function inspect(id: string) {
    if (!api) return;
    void run(async () => {
      const reply = backupReplySchema.parse(await api.inspect(id));
      if (reply.code === 'inspected') setRestore({ ...reply, code: 'inspected' });
      else throw reply.code === 'busy' ? 'busy' : 'invalid_backup';
    });
  }

  const openRequestedCopy = useEffectEvent(inspect);
  useEffect(() => {
    if (!review) return;
    const request = window.setTimeout(() => openRequestedCopy(review.id), 0);
    return () => window.clearTimeout(request);
  }, [review]);

  const busy = pending || Boolean(status && status.phase !== 'idle');
  const uploadState = status?.phase === 'uploading' ? 'sending' : uploadConfirmed ? 'sent' : 'idle';
  const uploadIcon =
    uploadState === 'sending' ? 'upload' : uploadState === 'sent' ? 'check' : 'cloud-sync';
  const reported = error || (status?.error ? messages[status.error] : undefined);

  return (
    <section className="backup-card backup-settings" aria-labelledby="backup-cloud-title">
      <header className="backup-card-heading">
        <PixelIcon name="upload" size={24} />
        <h2 id="backup-cloud-title">google drive</h2>
      </header>
      <dl className="backup-cloud-modes">
        <div>
          <dt>backup na nuvem</dt>
          <dd>
            {!api
              ? 'disponível no aplicativo'
              : !status?.ready
                ? 'consultando…'
                : !status.connected
                  ? 'desconectado'
                  : !status.online
                    ? 'aguardando internet'
                    : 'conectado'}
          </dd>
        </div>
      </dl>
      <p>o krono precisa de internet para enviar ou buscar cópias.</p>
      {status?.ready &&
        (status.connected ? (
          <>
            <div className="drive-upload-state" data-state={uploadState}>
              <span className="drive-upload-symbol" aria-hidden="true">
                <PixelIcon name={uploadIcon} size={24} />
              </span>
              <div className="drive-upload-copy">
                <span className="drive-upload-label" role="status">
                  <span key={uploadState}>
                    {uploadState === 'sending'
                      ? phases.uploading
                      : uploadState === 'sent'
                        ? 'backup salvo no drive'
                        : 'último envio deste dispositivo'}
                  </span>
                </span>
                <small>
                  {status.lastUploadUtcMs === null
                    ? 'nenhum envio anterior'
                    : formatDate(status.lastUploadUtcMs)}
                </small>
              </div>
              <span className="drive-upload-track" aria-hidden="true">
                <i />
              </span>
            </div>
            <div className="backup-actions">
              <button
                type="button"
                data-primary="true"
                disabled={busy || !status.online}
                onClick={() => act('upload')}
              >
                fazer backup agora
              </button>
              <button
                type="button"
                disabled={busy || !status.online}
                onClick={() => act('refresh')}
              >
                buscar cópias no drive
              </button>
              <button type="button" disabled={busy} onClick={() => act('disconnect')}>
                desconectar
              </button>
            </div>
            {status.files.length > 0 && (
              <ul className="drive-backup-files" aria-label="cópias encontradas no drive">
                {status.files.map((file) => (
                  <li key={file.id}>
                    <span>
                      <strong>{file.name.replace(/\.krono-backup$/, '')}</strong>
                      <small className="drive-file-date">
                        {file.id === status.files[0]?.id && (
                          <>
                            <PixelIcon name="clock" size={12} className="drive-recent-icon" />
                            <span>mais recente ·</span>
                          </>
                        )}
                        <span>{formatDate(file.modifiedUtcMs)}</span>
                      </small>
                    </span>
                    <button
                      type="button"
                      disabled={busy || !status.online}
                      onClick={() => inspect(file.id)}
                      aria-label={'revisar cópia ' + file.name}
                    >
                      revisar cópia
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {status.listChecked && status.files.length === 0 && (
              <p role="status">nenhuma cópia do krono encontrada nessa conta.</p>
            )}
          </>
        ) : (
          <>
            {status.bundled ? (
              <>
                <p>autorize no navegador para ativar os backups automáticos neste dispositivo.</p>
                <div className="backup-actions">
                  <button
                    type="button"
                    disabled={busy || !status.online}
                    data-primary="true"
                    onClick={() => act('connect')}
                  >
                    conectar google drive
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>o login com google ainda não está disponível nesta versão.</p>
                {status.canImportClient && (
                  <div className="backup-actions">
                    <button
                      type="button"
                      disabled={busy || !status.online}
                      data-primary="true"
                      onClick={() => act('connect-test')}
                    >
                      usar configuração de teste
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        ))}
      {status && status.phase !== 'idle' && status.phase !== 'uploading' && (
        <p className="drive-operation" role="status">
          {phases[status.phase]}
        </p>
      )}
      <details className="backup-explanation">
        <summary className="detail-trigger">o que fica no drive?</summary>
        <p>
          cada dispositivo salva uma cópia com suas sessões, hábitos, metas e preferências. o krono
          só acessa os próprios arquivos. a conexão é segura e a cópia fica sem senha no seu drive.
          você escolhe quando restaurar os dados de outra máquina.
        </p>
      </details>
      {reported && <p role="alert">{reported}</p>}
      {restore && (
        <RestoreFromDrive
          source={restore}
          onClose={() => {
            setRestore(null);
            void window.krono?.backup?.cancel().catch(() => {});
          }}
        />
      )}
    </section>
  );
}
