import { useEffect, useState } from 'react';
import { PixelIcon } from '../../design/PixelIcons';
import { driveStatusSchema, type DriveStatus } from '../../../shared/contracts/drive-backup';

export function DriveBackupNotice({
  compact,
  onReview,
}: {
  compact: boolean;
  onReview: (id: string) => void;
}) {
  const api = window.krono?.driveBackup;
  const [status, setStatus] = useState<DriveStatus>();
  const [dismissing, setDismissing] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    let receivedEvent = false;
    const accept = (value: unknown) => {
      const parsed = driveStatusSchema.safeParse(value);
      if (alive && parsed.success) setStatus(parsed.data);
    };
    const unsubscribe = api.subscribe((value) => {
      receivedEvent = true;
      accept(value);
    });
    void api
      .status()
      .then((value) => {
        if (!receivedEvent) accept(value);
      })
      .catch(() => {});
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [api]);

  const copy = status?.newerCopy;
  if (!api || !copy || !status.connected) return null;
  const name = copy.name.replace(/^Krono\s+—\s+/, '').replace(/\.krono-backup$/, '');
  const busy = dismissing || status.phase !== 'idle';
  return (
    <aside className="drive-newer-notice" data-compact={compact} aria-label="backup atualizado">
      {!compact && <PixelIcon name="download" size={24} />}
      <div role="status">
        <strong>nova cópia no drive</strong>
        {!compact && (
          <>
            <p>
              {name} · {new Date(copy.modifiedUtcMs).toLocaleString('pt-BR')}
            </p>
            <p>o próximo envio automático aguarda sua decisão.</p>
          </>
        )}
        {error && <p role="alert">não foi possível dispensar o aviso. tente de novo.</p>}
      </div>
      <div className="drive-notice-actions">
        <button
          type="button"
          disabled={busy || !status.online}
          onClick={() => {
            onReview(copy.id);
          }}
        >
          revisar cópia
        </button>
        {!compact && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDismissing(true);
              setError(false);
              void api
                .dismissCopy(copy.id, copy.modifiedUtcMs)
                .catch(() => setError(true))
                .finally(() => setDismissing(false));
            }}
          >
            agora não
          </button>
        )}
      </div>
    </aside>
  );
}
