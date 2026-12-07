import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useImperativeHandle,
  type ReactNode,
  type RefObject,
} from 'react';

import { PixelIcon, type PixelIconName } from './PixelIcons';
export function AppDialog({
  title,
  icon,
  onCancel,
  children,
  restoreFocus,
  alert = false,
  className = '',
  surfaceRef,
}: {
  title: string;
  icon?: PixelIconName;
  onCancel: () => void;
  children: ReactNode;
  restoreFocus?: RefObject<boolean>;
  alert?: boolean;
  className?: string;
  surfaceRef?: RefObject<HTMLDialogElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    heading = useId();
  useImperativeHandle(surfaceRef, () => dialog.current!, []);
  const returnToOpener = useEffectEvent((opener: HTMLElement | null) => {
    if (
      (restoreFocus?.current ?? true) &&
      document.visibilityState === 'visible' &&
      opener?.isConnected
    )
      opener.focus();
  });
  useEffect(() => {
    const element = dialog.current!,
      opener = document.activeElement as HTMLElement | null;
    element.showModal();
    element.querySelector<HTMLElement>('[data-dialog-cancel]')?.focus();
    return () => {
      element.close();
      returnToOpener(opener);
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`app-dialog ${className}`}
      role={alert ? 'alertdialog' : undefined}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id={heading}>
        <PixelIcon
          name={icon ?? (alert ? 'alert' : className.includes('settings-dialog') ? 'settings' : 'sigil')}
          size={24}
          className="dialog-heading-icon"
        />
        <span>{title}</span>
      </h2>
      {children}
    </dialog>
  );
}
