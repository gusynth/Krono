import { useEffect, useState } from 'react';
import { PixelIcon } from '../../design/PixelIcons';
import { maintenanceStatusSchema } from '../../../shared/contracts/maintenance';
import { useDesktop } from '../settings/useDesktop';
import { BackupFiles } from './BackupFiles';
import { DriveBackupCard } from './DriveBackupCard';

function LocalBackup({ active }: { active: boolean }) {
  const { value, busy, update, error } = useDesktop();
  const api = window.krono?.maintenance;
  const enabled = value?.preferences.autoBackup ?? false;
  const [last, setLast] = useState<number | null>();
  const [statusError, setStatusError] = useState('');
  const [folderError, setFolderError] = useState('');

  useEffect(() => {
    if (!active || !api) return;
    let current = true;
    let request = 0;
    function refresh() {
      const pending = ++request;
      void api!
        .status()
        .then((result) => {
          const info = maintenanceStatusSchema.parse(result);
          if (!current || pending !== request) return;
          setLast(info.lastBackupUtcMs);
          setStatusError(info.error ?? '');
        })
        .catch(() => {
          if (!current || pending !== request) return;
          setLast(undefined);
          setStatusError('não foi possível verificar os backups locais.');
        });
    }
    const unsubscribe = api.onBackupChanged(refresh);
    refresh();
    return () => {
      current = false;
      unsubscribe();
    };
  }, [active, api, enabled]);

  if (!api) return null;
  return (
    <section className="backup-card backup-settings" aria-labelledby="backup-local-title">
      <header className="backup-card-heading">
        <PixelIcon name="drive" size={24} />
        <h2 id="backup-local-title">neste dispositivo</h2>
      </header>
      <label className="backup-preference">
        <span>backup automático local</span>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          disabled={!value || busy}
          onChange={(event) => void update({ autoBackup: event.target.checked })}
        />
      </label>
      <p>
        uma cópia por dia enquanto o krono estiver aberto e sem foco em andamento. até sete cópias,
        limitadas a 256 mb no total.
      </p>
      {last !== undefined && (
        <p role="status">
          última cópia automática ·{' '}
          {last === null ? 'nenhuma' : new Date(last).toLocaleString('pt-BR')}
        </p>
      )}
      <div className="backup-actions">
        <button
          data-primary="true"
          onClick={() => {
            setFolderError('');
            void api.openBackups().catch(() => setFolderError('não foi possível abrir a pasta.'));
          }}
        >
          abrir pasta de backups
        </button>
      </div>
      {(folderError || statusError || error) && (
        <p role="alert">{folderError || statusError || error}</p>
      )}
    </section>
  );
}

export function Backup({ active, review }: { active: boolean; review: { id: string } | null }) {
  return (
    <div className="backup-route">
      <DriveBackupCard review={review} />
      <LocalBackup active={active} />
      <BackupFiles />
    </div>
  );
}
