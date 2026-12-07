import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { PixelIcon } from '../../design/PixelIcons';
import { PixelKMark } from '../../design/PixelKMark';

interface TrayMenuSnapshot {
  phase: string;
  phaseLabel: string;
  state: string;
  stateLabel: string;
  timeText: string;
  progress: number;
  actionLabel: string;
  unread: number;
  rest: boolean;
  running: boolean;
}

const BAR_BLOCKS = 16;

export function TrayMenuWindow() {
  const [snap, setSnap] = useState<TrayMenuSnapshot | null>(null);

  useEffect(() => {
    document.documentElement.dataset.trayMenu = 'true';
    let alive = true;

    const refresh = () => {
      void invoke<TrayMenuSnapshot>('tray_menu_read')
        .then((data) => {
          if (alive) setSnap(data);
        })
        .catch(() => {});
    };

    refresh();

    let unlisten: (() => void) | null = null;
    void listen<TrayMenuSnapshot>('tray:snapshot', (event) => {
      if (alive && event.payload) setSnap(event.payload);
    }).then((fn) => {
      if (alive) unlisten = fn;
      else fn();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void invoke('tray_menu_hide').catch(() => {});
      }
    };
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };
    const interval = window.setInterval(refresh, 1000);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('contextmenu', onContextMenu);

    return () => {
      alive = false;
      unlisten?.();
      window.clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  const act = (action: 'show' | 'toggle' | 'alerts' | 'quit') => {
    void invoke('tray_menu_action', { action }).catch(() => {});
  };

  const filledBlocks = snap
    ? Math.max(0, Math.min(BAR_BLOCKS, Math.round((snap.progress / 100) * BAR_BLOCKS)))
    : 0;

  return (
    <main
      className="tray-menu-shell"
      data-phase={snap?.rest ? 'rest' : 'focus'}
      data-running={snap?.running ? 'true' : undefined}
    >
      <header className="tray-menu-head">
        <span className="tray-menu-brand">
          <PixelKMark size={16} />
          <span>:: krono.tray</span>
        </span>
        <button
          type="button"
          className="tray-menu-x"
          aria-label="fechar menu da bandeja"
          onClick={() => {
            void invoke('tray_menu_hide').catch(() => {});
          }}
        >
          [×]
        </button>
      </header>

      <section className="tray-menu-status" aria-label="estado do temporizador">
        <div className="tray-menu-status-top">
          <span className="tray-menu-phase">
            <i className="tray-menu-dot" aria-hidden="true" />
            {snap ? `${snap.phaseLabel} · ${snap.stateLabel}` : 'carregando…'}
          </span>
          <strong className="tray-menu-time">{snap?.timeText ?? '00:00'}</strong>
        </div>
        <div className="tray-menu-progress" aria-hidden="true">
          {Array.from({ length: BAR_BLOCKS }, (_, idx) => (
            <span
              key={idx}
              className="tray-menu-block"
              data-filled={idx < filledBlocks ? 'true' : undefined}
            />
          ))}
        </div>
      </section>

      <nav className="tray-menu-actions" aria-label="ações rápidas">
        <button
          type="button"
          className="tray-menu-btn tray-menu-primary"
          onClick={() => act('toggle')}
        >
          <PixelIcon name={snap?.running ? 'pause' : 'play'} size={12} />
          <span>{snap?.actionLabel ?? 'iniciar foco'}</span>
        </button>

        <button type="button" className="tray-menu-btn" onClick={() => act('show')}>
          <PixelIcon name="maximize" size={12} />
          <span>abrir krono</span>
        </button>

        <button
          type="button"
          className="tray-menu-btn tray-menu-alerts"
          disabled={!snap || snap.unread <= 0}
          onClick={() => act('alerts')}
        >
          <PixelIcon name="info" size={12} />
          <span>
            {snap && snap.unread > 0
              ? `avisos pendentes (${snap.unread})`
              : 'sem avisos pendentes'}
          </span>
        </button>
      </nav>

      <footer className="tray-menu-footer">
        <button
          type="button"
          className="tray-menu-btn tray-menu-quit"
          onClick={() => act('quit')}
        >
          <PixelIcon name="exit-app" size={12} />
          <span>sair do krono</span>
        </button>
      </footer>
    </main>
  );
}
