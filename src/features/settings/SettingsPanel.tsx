import { useDialogDismiss } from '../../design/useDialogDismiss';
import { GlobalShortcutSettings } from './GlobalShortcutSettings';
import { PixelIcon } from '../../design/PixelIcons';
import { PixelWordmark } from '../../design/PixelWordmark';
import { useSettingsMotion } from './useSettingsMotion';
import { useSystemReducedMotion } from '../../design/useSystemReducedMotion';
import { usePageVisibility } from '../../study/usePageVisibility';
import { useState, useEffect } from 'react';
import { AppDialog } from '../../design/AppDialog';
import { CompactSelect } from '../../design/CompactSelect';
import type { AppearancePreferences } from '../../design/useAppearancePreferences';
import { appVersion } from '../../../shared/version';
import type { StorageStatus } from '../../app/useFoundationStatus';
import { MaintenanceSettings } from './MaintenanceSettings';
import { DesktopSettings } from './DesktopSettings';

/** Runs after switching to a mounted category section. */
function SettingsPageReady({ id, active }: { id: string; active: boolean }) {
  useEffect(() => {
    if (active) document.getElementById(id)?.querySelector<HTMLElement>('button,input')?.focus();
  }, [id, active]);
  return null;
}

export function SettingsPanel({
  appearance,
  timerUnavailable,
  storageStatus,
  onIntroduction,
}: {
  appearance: AppearancePreferences;
  timerUnavailable: boolean;
  storageStatus: StorageStatus;
  onIntroduction: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const exit = useDialogDismiss(close);
  const staticSettings = window.krono?.platform === 'linux';
  const dismiss = staticSettings ? close : exit.dismiss;
  const [copied, setCopied] = useState(false);
  const [section, setSection] = useState('appearance-settings');
  const systemReduced = useSystemReducedMotion();
  const visible = usePageVisibility();
  const surface = useSettingsMotion(
    open && !staticSettings,
    section,
    appearance.reducedMotion || systemReduced || !visible,
  );
  useEffect(() => {
    if (!staticSettings && open && section !== 'appearance-settings')
      document.getElementById(section)?.querySelector<HTMLElement>('button,input')?.focus();
  }, [section, open, staticSettings]);
  return (
    <div className="settings-popover">
      <button
        className="study-popover-trigger"
        aria-label="Ajustes"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <PixelIcon name="settings" size={24} />
      </button>
      {open && (
        <AppDialog
          surfaceRef={exit.surface}
          title="ajustes"
          className={`study-popover settings-dialog${staticSettings ? ' settings-dialog-static' : ''}`}
          onCancel={dismiss}
        >
          <div role="region" aria-label="ajustes" className="settings-content" ref={surface}>
            <button
              autoFocus
              className="settings-close"
              aria-label="fechar ajustes"
              onClick={dismiss}
            >
              <PixelIcon name="close" size={12} />
            </button>
            <div className="settings-sections" role="group" aria-label="seções dos ajustes">
              {[
                { id: 'appearance-settings', name: 'aparência' },
                { id: 'system-settings', name: 'sistema' },
                { id: 'data-settings', name: 'dados' },
                { id: 'shortcut-settings', name: 'atalhos' },
                { id: 'about-settings', name: 'sobre' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-controls={item.id}
                  aria-pressed={item.id === section}
                  onClick={() => {
                    setSection(item.id);
                  }}
                >
                  {item.name}
                </button>
              ))}
              {!staticSettings && <i className="settings-selection" aria-hidden="true" />}
            </div>
            <div className="settings-pages">
              <section
                hidden={section !== 'appearance-settings'}
                data-settings-page
                id="appearance-settings"
                className="settings-themes"
                aria-labelledby="themes-title"
              >
                <h3 id="themes-title">aparência</h3>
                <div className="pixel-identity-banner">
                  <div className="pixel-identity-mark">
                    <PixelWordmark
                      pixelSize={2}
                      reduced={appearance.reducedMotion || systemReduced || !visible}
                    />
                  </div>
                  <div className="pixel-identity-copy">
                    <strong>krono 16-bit · nocturne</strong>
                    <small>
                      preto absoluto, branco osso, verde espectral e vermelho arterial em grade
                      pixel-perfect.
                    </small>
                  </div>
                </div>
                <div className="settings-system-group">
                  <h4>interface e movimento</h4>
                  <div className="navigation-preference">
                    <span>posição da navegação</span>
                    <CompactSelect
                      label="posição da navegação"
                      value={appearance.navigation}
                      onChange={(navigation) =>
                        appearance.update({ navigation: navigation as 'side' | 'top' })
                      }
                      options={[
                        { value: 'side', label: 'lateral recolhível' },
                        { value: 'top', label: 'superior' },
                      ]}
                    />
                  </div>
                  <div className="settings-toggles">
                    {(
                      [
                        { key: 'rememberPage', name: 'reabrir na última tela' },
                        { key: 'ambient', name: 'dithering de canto 8×8' },
                        { key: 'reducedMotion', name: 'reduzir animações' },
                        { key: 'reducedEffects', name: 'reduzir efeitos e glitch' },
                      ] as const
                    ).map((item) => (
                      <label key={item.key}>
                        <span>{item.name}</span>
                        <input
                          type="checkbox"
                          role="switch"
                          checked={appearance[item.key]}
                          onChange={(event) =>
                            appearance.update({ [item.key]: event.target.checked })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <p className="appearance-ambient-note">
                    o dithering bayer 8×8 permanece estático durante o estudo para não distrair.
                    efeitos reduzidos removem micro-glitches de eventos.
                  </p>
                </div>
              </section>
              <div className="settings-columns">
                <div data-settings-page id="system-settings" hidden={section !== 'system-settings'}>
                  <DesktopSettings />
                  <SettingsPageReady
                    id="system-settings"
                    active={!staticSettings && section === 'system-settings'}
                  />
                </div>
                <div className="settings-secondary">
                  <div data-settings-page id="data-settings" hidden={section !== 'data-settings'}>
                    <MaintenanceSettings />
                    <SettingsPageReady
                      id="data-settings"
                      active={!staticSettings && section === 'data-settings'}
                    />
                  </div>
                  <section
                    hidden={section !== 'shortcut-settings'}
                    data-settings-page
                    id="shortcut-settings"
                    className="shortcut-settings"
                  >
                    <h3>atalhos nesta janela</h3>
                    <div className="settings-system-group">
                      <div className="shortcut-field">
                        <span>iniciar, pausar ou retomar em foco</span>
                        <CompactSelect
                          label="atalho do temporizador"
                          value={appearance.shortcut}
                          onChange={(shortcut) =>
                            appearance.update({
                              shortcut: shortcut as AppearancePreferences['shortcut'],
                            })
                          }
                          options={[
                            { value: 'ctrl-space', label: 'ctrl + espaço' },
                            { value: 'ctrl-shift-space', label: 'ctrl + shift + espaço' },
                            { value: 'off', label: 'desativado' },
                          ]}
                        />
                      </div>
                      <p>
                        alt + 1–5: navegar · ctrl + vírgula: ajustes.
                      </p>
                      <small>
                        os atalhos não atuam em campos de texto nem enquanto um diálogo ou menu está
                        aberto.
                      </small>
                    </div>
                    <GlobalShortcutSettings />
                  </section>
                </div>
              </div>
              <section
                hidden={section !== 'about-settings'}
                data-settings-page
                id="about-settings"
                className="settings-about"
              >
                <h3>sobre e diagnóstico</h3>
                <div className="settings-system-group">
                  <p className="settings-diagnostic">
                    krono {appVersion} ·{' '}
                    {timerUnavailable
                      ? 'temporizador indisponível · verifique o aviso'
                      : storageStatus === 'ready'
                        ? 'base local disponível'
                        : storageStatus === 'error'
                          ? 'base local indisponível'
                          : storageStatus === 'checking'
                            ? 'verificando base local…'
                            : 'prévia demonstrativa · sem registros locais'}
                  </p>
                  <div className="settings-about-actions">
                    <button
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(
                            `Krono ${appVersion}\nBase: ${storageStatus}\nTema: ${appearance.theme}\nNavegação: ${appearance.navigation}\nRedução: ${appearance.reducedMotion}/${appearance.reducedEffects}`,
                          )
                          .then(() => setCopied(true))
                          .catch(() => setCopied(false));
                      }}
                    >
                      copiar diagnóstico
                    </button>
                    <button
                      className="introduction-replay"
                      onClick={() => {
                        setOpen(false);
                        onIntroduction();
                      }}
                    >
                      rever apresentação
                    </button>
                  </div>
                  {copied && <p role="status">diagnóstico copiado, sem registros pessoais.</p>}
                  {appearance.nativeError && <p role="status">{appearance.nativeError}</p>}
                </div>
              </section>
            </div>
          </div>
        </AppDialog>
      )}
    </div>
  );
}
