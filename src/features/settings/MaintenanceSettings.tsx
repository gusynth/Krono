import { useState } from 'react';

export function MaintenanceSettings() {
  const api = window.krono?.maintenance;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  if (!api) return null;
  return (
    <section className="maintenance-settings settings-system-group">
      <h3>exportação do histórico</h3>
      <div className="backup-actions">
        <button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api
              .exportCSV()
              .then((result) =>
                setMessage(
                  result === 'saved'
                    ? 'histórico exportado.'
                    : result === 'canceled'
                      ? 'exportação cancelada.'
                      : 'outra exportação está em andamento.',
                ),
              )
              .catch(() => setMessage('não foi possível exportar o histórico.'))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? 'exportando…' : 'exportar últimos 365 dias (csv)'}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
