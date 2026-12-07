import { CleanStudy } from '../study/CleanStudy';
import { useFoundationStatus } from './useFoundationStatus';
import { HudNoticeWindow } from '../features/focus/HudNoticeWindow';
import { TrayMenuWindow } from '../features/focus/TrayMenuWindow';

function windowView(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('view');
}

/** Desktop e prévia usam a mesma composição; somente o desktop consulta o diagnóstico IPC. */
export function App() {
  const storageStatus = useFoundationStatus();
  const view = windowView();
  if (view === 'toast') {
    return <HudNoticeWindow />;
  }
  if (view === 'tray') {
    return <TrayMenuWindow />;
  }
  return <CleanStudy storageStatus={storageStatus} />;
}
