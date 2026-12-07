import { flushSync } from 'react-dom';
import { applyPopoverPosition, dismissPopoverOnEscape, usePopoverPosition } from '../design/usePopoverPosition';
import { type ReactNode, useId, useRef, useState } from 'react';
export function StudyPopover({
  trigger,
  label,
  className = '',
  children,
  onOpen,
}: {
  trigger: ReactNode;
  label: string;
  className?: string;
  children: ReactNode;
  onOpen?: () => void;
}) {
  const id = useId();
  const popup = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  usePopoverPosition(open, popup, button);
  return (
    <div className={`study-popover-anchor ${className}`}>
      <button
        ref={button}
        type="button"
        className="study-popover-trigger"
        popoverTarget={id}
        aria-label={label}
        aria-expanded={open}
      >
        {trigger}
      </button>
      <div
        id={id}
        ref={popup}
        popover="auto"
        data-viewport-popover
        onToggle={(event) => setOpen((event.nativeEvent as ToggleEvent).newState === 'open')}
        onKeyDown={(event) => dismissPopoverOnEscape(event, button.current)}
        className="study-popover"
        role="region"
        aria-label={label}
        onBeforeToggle={(event) => {
          if ((event.nativeEvent as ToggleEvent).newState === 'open') {
            flushSync(() => {
              onOpen?.();
              setOpen(true);
            });
            if (popup.current && button.current) {
              applyPopoverPosition(popup.current, button.current, 8);
            }
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
