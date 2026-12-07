import { useState } from 'react';
import { useDesktop } from './useDesktop';
export function DesktopSettings() {
  const desktop = useDesktop();
  const [preview, setPreview] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const [reminderDraft, setReminderDraft] = useState<string | null>(null),
    [reminderError, setReminderError] = useState<string | null>(null);
  if (!desktop.api) return null;
  const value = desktop.value?.preferences;
  const linux = window.krono?.platform === 'linux';
  const development = import.meta.env.DEV;
  return (
    <div className="desktop-settings">
      <h3>sistema</h3>
      {!value && !desktop.error && <p>carregando preferências…</p>}
      {value && (
        <>
          <section className="settings-system-group" aria-label="janela">
            <h4>janela</h4>
            <label>
              <span>{linux ? 'iniciar ao entrar na sessão' : 'iniciar com o windows'}</span>
              <input
                role="switch"
                type="checkbox"
                disabled={desktop.busy || development}
                checked={value.startWithWindows ?? false}
                onChange={(event) => {
                  void desktop.update({ startWithWindows: event.target.checked });
                }}
              />
            </label>
            <small>
              {development
                ? 'disponível no aplicativo instalado.'
                : 'o krono abre sem iniciar o temporizador.'}
            </small>
            <label>
              <span>priorizar manter na bandeja ao fechar</span>
              <input
                role="switch"
                type="checkbox"
                aria-disabled={desktop.busy}
                checked={value.closeToTray}
                onChange={(event) => {
                  void desktop.update({ closeToTray: event.target.checked });
                }}
              />
            </label>
            <label>
              <span>pausar ao bloquear a tela</span>
              <input
                role="switch"
                type="checkbox"
                disabled={desktop.busy || !desktop.value?.screenLockAvailable}
                checked={Boolean(desktop.value?.screenLockAvailable && value.pauseOnLock)}
                onChange={(event) => {
                  void desktop.update({ pauseOnLock: event.target.checked });
                }}
              />
            </label>
            {!desktop.value?.screenLockAvailable && (
              <small>o aviso de bloqueio de tela está indisponível nesta sessão.</small>
            )}
          </section>
          <section className="settings-system-group" aria-label="avisos">
            <h4>avisos</h4>
            <div className="reminder-setting">
              <label>
                <span>lembrete diário de hábitos</span>
                <input
                  aria-label="lembrete diário de hábitos"
                  type="text"
                  className="reminder-time"
                  inputMode="numeric"
                  placeholder="hh:mm"
                  maxLength={5}
                  disabled={desktop.busy}
                  value={reminderDraft ?? value.habitReminder ?? ''}
                  onChange={(event) => {
                    setReminderDraft(event.target.value);
                    setReminderError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                  onBlur={(event) => {
                    if (reminderDraft === null) return;
                    const time = event.currentTarget.value.trim();
                    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
                      setReminderError('use um horário entre 00:00 e 23:59.');
                      return;
                    }
                    void desktop.update({ habitReminder: time || null }).then((ok) => {
                      if (ok) setReminderDraft(null);
                    });
                  }}
                />
              </label>
              <button
                className="reminder-clear"
                disabled={desktop.busy || !value.habitReminder}
                onClick={() => {
                  setReminderDraft(null);
                  setReminderError(null);
                  void desktop.update({ habitReminder: null });
                }}
              >
                desativar lembrete
              </button>
            </div>
            {reminderError && <p role="alert">{reminderError}</p>}
            <small>
              somente enquanto o krono estiver aberto, se houver hábitos pendentes e notificações
              ativadas. sem recuperar avisos atrasados.
            </small>
            <label>
              <span>notificação ao concluir</span>
              <input
                role="switch"
                type="checkbox"
                aria-disabled={desktop.busy}
                checked={value.notificationsEnabled}
                onChange={(event) => {
                  void desktop.update({ notificationsEnabled: event.target.checked });
                }}
              />
            </label>
          </section>
          <section
            className="settings-system-group desktop-audio"
            role="group"
            aria-label="áudio do aplicativo"
          >
            <h4>áudio</h4>
            <label>
              <span>som ao concluir</span>
              <input
                role="switch"
                type="checkbox"
                aria-disabled={desktop.busy}
                checked={value.soundEnabled}
                onChange={(event) => {
                  void desktop.update({ soundEnabled: event.target.checked });
                }}
              />
            </label>
            <div className="desktop-volume-row">
              <span id="desktop-volume-label">volume do aplicativo</span>
              <div className="desktop-volume-controls">
                <input
                  aria-labelledby="desktop-volume-label"
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  disabled={!value.soundEnabled}
                  aria-disabled={desktop.busy}
                  value={volumeDraft ?? value.volume}
                  onChange={(event) => setVolumeDraft(Number(event.target.value))}
                  onPointerUp={(event) => {
                    void desktop.update({ volume: Number(event.currentTarget.value) });
                    setVolumeDraft(null);
                  }}
                  onKeyUp={(event) => {
                    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                      void desktop.update({ volume: Number(event.currentTarget.value) });
                      setVolumeDraft(null);
                    }
                  }}
                  onBlur={(event) => {
                    if (volumeDraft !== null) {
                      void desktop.update({ volume: Number(event.currentTarget.value) });
                      setVolumeDraft(null);
                    }
                  }}
                />
                <output aria-hidden="true">
                  {Math.round((volumeDraft ?? value.volume) * 100)}%
                </output>
                <button
                  className="desktop-preview"
                  disabled={!value.soundEnabled || value.volume === 0}
                  aria-disabled={playing || desktop.busy}
                  onClick={() => {
                    if (playing || desktop.busy) return;
                    setPlaying(true);
                    void desktop
                      .api!.preview()
                      .then((result) =>
                        setPreview(
                          result === 'finished'
                            ? 'prévia concluída. o volume do sistema não foi alterado.'
                            : result === 'disabled'
                              ? 'som desativado.'
                              : 'não foi possível reproduzir a prévia.',
                        ),
                      )
                      .catch(() => setPreview('não foi possível reproduzir a prévia.'))
                      .finally(() => setPlaying(false));
                  }}
                >
                  testar som
                </button>
              </div>
            </div>
            <p className="desktop-preview-status" role="status">
              {preview}
            </p>
          </section>
        </>
      )}
      {desktop.busy && <p role="status">salvando preferência…</p>}
      {(desktop.error || desktop.value?.error) && (
        <p role="alert">{desktop.error ?? desktop.value?.error}</p>
      )}
    </div>
  );
}
