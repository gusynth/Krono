import { useEffect, useState } from 'react';
import type { WindowControlState } from '../../shared/contracts/window-control';

const controlShapes = {
  minimize: 'M2 6h8v2H2z',
  maximize: 'M2 2h8v8H2zM3 3v6h6V3z',
  restore: 'M4 1h7v7H9V7h1V2H5v1H4zM1 4h7v7H1zM2 5v5h5V5z',
  close:
    'M2 2h2v2H2zM8 2h2v2H8zM4 4h1v1H4zM7 4h1v1H7zM5 5h2v2H5zM4 7h1v1H4zM7 7h1v1H7zM2 8h2v2H2zM8 8h2v2H8z',
};

function WindowGlyph({ kind }: { kind: keyof typeof controlShapes }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true">
      <path d={controlShapes[kind]} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

interface Overlay extends EventTarget {
  visible: boolean;
}

export function WindowTitlebar({ compact = false }: { compact?: boolean }) {
  const nativeFrame = Boolean(typeof window !== 'undefined' && window.krono?.nativeFrame);
  const desktop = !nativeFrame && Boolean(typeof window !== 'undefined' && window.krono?.timer);
  const overlay =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { windowControlsOverlay?: Overlay }).windowControlsOverlay
      : undefined;
  const [overlayVisible, setOverlayVisible] = useState(!!overlay?.visible);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!overlay) return;
    const update = () => setOverlayVisible(overlay.visible);
    overlay.addEventListener('geometrychange', update);
    return () => overlay.removeEventListener('geometrychange', update);
  }, [overlay]);

  useEffect(() => {
    if (!desktop || !window.krono?.windowControl) return;
    const off = window.krono.windowControl.subscribeMaximized(setMaximized);
    void window.krono.windowControl
      .command('state')
      .then((state: WindowControlState | void) => {
        if (state && typeof state.maximized === 'boolean') setMaximized(state.maximized);
      })
      .catch(() => {});
    return () => {
      off();
    };
  }, [desktop]);

  const visible = desktop || overlayVisible;
  if (!visible) return null;

  return (
    <>
      <div className="window-titlebar" data-testid="window-titlebar" data-tauri-drag-region>
        <span>krono</span>
      </div>
      {desktop && (
        <div className="window-controls" aria-label="Controles da janela">
          <button
            type="button"
            className="window-control window-control-minimize"
            aria-label="Minimizar janela"
            title="Minimizar janela"
            onClick={() => {
              void window.krono?.windowControl?.command('minimize');
            }}
          >
            <WindowGlyph kind="minimize" />
          </button>
          {!compact && (
            <button
              type="button"
              className="window-control window-control-maximize"
              aria-label={maximized ? 'Restaurar janela' : 'Maximizar janela'}
              title={maximized ? 'Restaurar janela' : 'Maximizar janela'}
              onClick={() => {
                void window.krono?.windowControl?.command('maximize');
              }}
            >
              <WindowGlyph kind={maximized ? 'restore' : 'maximize'} />
            </button>
          )}
          <button
            type="button"
            className="window-control window-control-close"
            aria-label="Fechar janela"
            title="Fechar janela"
            onClick={() => {
              void window.krono?.windowControl?.command('close');
            }}
          >
            <WindowGlyph kind="close" />
          </button>
        </div>
      )}
    </>
  );
}
