import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { KronoAPI } from '../../shared/contracts/foundation';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function subscribeEvent<T>(eventName: string, callback: (payload: T) => void): () => void {
  let disposed = false;
  let unlisten: UnlistenFn | null = null;

  void listen<T>(eventName, (event) => {
    if (!disposed) callback(event.payload);
  }).then((fn) => {
    if (disposed) fn();
    else unlisten = fn;
  });

  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

export function installTauriKronoBridge(): void {
  if (!isTauriRuntime() || window.krono) return;

  const isLinux =
    typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent || navigator.platform);
  if (isLinux) {
    document.documentElement?.setAttribute('data-native-frame', 'true');
  }

  void listen<boolean>('window:fullscreen', (event) => {
    if (typeof event.payload === 'boolean') {
      document.documentElement?.toggleAttribute('data-window-fullscreen', event.payload);
    }
  });

  void listen<boolean>('window:visibility', (event) => {
    if (typeof event.payload !== 'boolean') return;
    document.documentElement.dataset.windowVisible = String(event.payload);
    window.dispatchEvent(new Event('krono-visibility'));
  });

  const reportConnectivity = () => {
    void invoke('drive_online', { online: navigator.onLine }).catch(() => {});
  };
  window.addEventListener('online', reportConnectivity);
  window.addEventListener('offline', reportConnectivity);
  reportConnectivity();

  const api: KronoAPI = {
    platform: isLinux ? 'linux' : 'win32',
    nativeFrame: isLinux,
    foundation: () => invoke('foundation_read'),
    windowTheme: (theme) => invoke('window_theme', { theme }),
    windowControl: {
      command: (action) => invoke('window_control', { action }),
      subscribeMaximized: (listener) => subscribeEvent<boolean>('window:maximized', listener),
    },
    mini: {
      command: (action) => invoke('mini_command', { action }),
      subscribe: (listener) => subscribeEvent('mini:changed', listener),
    },
    shellDialog: {
      read: () => invoke('shell_dialog_read'),
      respond: (value) => invoke('shell_dialog_respond', { input: value }),
      subscribe: (listener) => subscribeEvent('shell-dialog:changed', listener),
    },
    shortcut: {
      read: () => invoke('shortcut_read'),
      set: (value) => invoke('shortcut_set', { key: value }),
      subscribe: (listener) => subscribeEvent('shortcut:changed', listener),
    },
    maintenance: {
      status: () => invoke('maintenance_status'),
      onBackupChanged: (listener) => subscribeEvent<void>('maintenance:backup-changed', listener),
      openBackups: () => invoke('maintenance_open_backups'),
      exportCSV: () => invoke('maintenance_export_csv'),
    },
    driveBackup: {
      status: () => invoke('drive_status'),
      action: (action) => invoke('drive_action', { action }),
      inspect: (id) => invoke('drive_inspect', { id }),
      dismissCopy: (id, modifiedUtcMs) => invoke('drive_dismiss_copy', { id, modifiedUtcMs }),
      subscribe: (listener) => subscribeEvent('drive-backup:status', listener),
    },
    backup: {
      export: () => invoke('backup_export'),
      inspect: () => invoke('backup_inspect'),
      cancel: () => invoke('backup_cancel'),
      restore: (input) => invoke('backup_restore', { input }),
    },
    production: {
      garden: () => invoke('production_garden'),
      day: (query) => invoke('production_day', { query }),
      read: (query) => invoke('production_read', { query }),
      goals: () => invoke('production_goals'),
      command: (command) => invoke('production_command', { command }),
      subscribe: (listener) => subscribeEvent<void>('production:changed', () => listener()),
    },
    habits: {
      read: () => invoke('habits_read'),
      command: (command) => invoke('habits_command', { command }),
    },
    desktop: {
      read: () => invoke('desktop_read'),
      update: (value) => invoke('desktop_update', { value }),
      dismiss: (sessionId) => invoke('desktop_dismiss', { sessionId }),
      preview: () => invoke('desktop_preview'),
      subscribe: (listener) => subscribeEvent('desktop:snapshot', listener),
      onFocus: (listener) => subscribeEvent<void>('desktop:focus', () => listener()),
    },
    timer: {
      read: () => invoke('timer_read'),
      command: (command) => invoke('timer_command', { command }),
      subscribe: (listener) => subscribeEvent('timer:snapshot', listener),
    },
  };

  Object.defineProperty(window, 'krono', {
    value: Object.freeze(api),
    writable: false,
    configurable: false,
    enumerable: true,
  });
}
