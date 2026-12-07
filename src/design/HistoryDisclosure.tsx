import { useId, useState, type ReactNode } from 'react';
import { PixelIcon } from './PixelIcons';

/** Disclosure expansível com transição amortecida em altura e montagem sob demanda. */
export function HistoryDisclosure({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: 'info' | 'history';
  children: () => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const panelId = useId();
  const resolvedIcon =
    icon ?? (title.toLocaleLowerCase('pt-BR').startsWith('sobre') ? 'info' : 'history');
  const leadingIcon = resolvedIcon === 'info' ? 'info' : 'clock';

  return (
    <div className="krono-disclosure" data-open={open}>
      <button
        type="button"
        className="krono-disclosure-trigger detail-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          const next = !open;
          if (next && !everOpened) setEverOpened(true);
          setOpen(next);
        }}
      >
        <PixelIcon name={leadingIcon} size={12} className="krono-disclosure-lead" />
        <span>{title}</span>
      </button>
      <div id={panelId} className="krono-disclosure-grid" aria-hidden={!open} inert={!open}>
        <div className="krono-disclosure-inner">
          {everOpened && <div className="history-content">{children()}</div>}
        </div>
      </div>
    </div>
  );
}
