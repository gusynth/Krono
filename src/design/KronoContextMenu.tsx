import { useEffect, useRef, useState } from 'react';
import { PixelKMark } from './PixelKMark';

const KRONO_QUIPS = [
  'nada por aqui, vai estudar.',
  'botão direito não dá xp.',
  'inspecionar? o foco tá na outra aba.',
  'erro 403: procrastinação bloqueada.',
  'sem atalhos secretos hoje.',
  'o cronômetro tá te olhando.',
  'clicar direito não conclui hábito.',
  'menu indisponível. só existe foco.',
  'menos clique direito, mais pomodoro.',
  'krono.sys: desvio detectado. volta pro foco.',
] as const;

interface MenuState {
  x: number;
  y: number;
  quip: string;
  key: number;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return true;
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
}

export function KronoContextMenu({
  onFocus,
  inFocus,
}: {
  onFocus: () => void;
  inFocus: boolean;
}) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const lastIndex = useRef(-1);
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      if (isEditableTarget(event.target)) return;
      event.preventDefault();

      let idx = Math.floor(Math.random() * KRONO_QUIPS.length);
      if (idx === lastIndex.current) {
        idx = (idx + 1) % KRONO_QUIPS.length;
      }
      lastIndex.current = idx;

      const menuWidth = 286;
      const menuHeight = 132;
      const pad = 12;
      const x = Math.min(Math.max(pad, event.clientX), Math.max(pad, window.innerWidth - menuWidth - pad));
      const y = Math.min(Math.max(pad, event.clientY), Math.max(pad, window.innerHeight - menuHeight - pad));

      setMenu((prev) => ({
        x,
        y,
        quip: KRONO_QUIPS[idx],
        key: (prev?.key ?? 0) + 1,
      }));
    };

    window.addEventListener('contextmenu', onContextMenu);
    return () => window.removeEventListener('contextmenu', onContextMenu);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const dismiss = () => setMenu(null);
    const onPointerDown = (event: MouseEvent) => {
      if (event.button === 2) return;
      if (popupRef.current?.contains(event.target as Node)) return;
      dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };

    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', dismiss);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [menu]);

  if (!menu) return null;

  return (
    <div
      key={menu.key}
      ref={popupRef}
      role="dialog"
      aria-label="aviso do krono"
      className="krono-context-menu"
      style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
    >
      <div className="krono-context-head">
        <span className="krono-context-tag">:: krono.ctx</span>
        <button
          type="button"
          className="krono-context-x"
          aria-label="fechar menu"
          onClick={() => setMenu(null)}
        >
          [×]
        </button>
      </div>
      <div className="krono-context-body">
        <PixelKMark size={24} />
        <p>{menu.quip}</p>
      </div>
      <div className="krono-context-actions">
        <button
          type="button"
          className="krono-context-primary"
          onClick={() => {
            setMenu(null);
            if (!inFocus) onFocus();
          }}
        >
          {inFocus ? '[ok, vou focar]' : '[voltar ao foco]'}
        </button>
        <button type="button" className="krono-context-dismiss" onClick={() => setMenu(null)}>
          [fechar]
        </button>
      </div>
    </div>
  );
}
