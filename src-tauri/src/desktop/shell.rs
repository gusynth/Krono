use crate::desktop::audio::play_completion_sound;
use crate::desktop::hud_notice::{hide_hud_notice, show_hud_notice, HudNoticePayload};
use crate::domain::timer::{TimerPhase, TimerState};
use crate::services::timer::TimerService;
use crate::storage::desktop_repo::{
    self, CompletionAlert, DesktopPreferences, DesktopSnapshot, PreferenceUpdate, ALLOWED_SHORTCUTS,
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tokio::sync::Notify;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellDialogRequest {
    pub id: String,
    pub kind: String,
    pub can_hide: bool,
    pub running: bool,
    pub storage_error: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShellDialogReply {
    pub id: String,
    pub choice: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutSnapshot {
    pub configured: String,
    pub active: String,
    pub status: String,
    pub message: Option<String>,
}

struct DesktopInner {
    revision: i64,
    preferences: DesktopPreferences,
    alerts: Vec<CompletionAlert>,
    unread: i64,
    tray_available: bool,
    screen_lock_available: bool,
    error: Option<String>,
}

struct TrayMenuItems {
    status: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
    alerts: MenuItem<tauri::Wry>,
}

pub struct DesktopShell {
    db: Arc<Mutex<Option<Connection>>>,
    inner: Mutex<DesktopInner>,
    dialog: Mutex<Option<ShellDialogRequest>>,
    shortcut: Mutex<ShortcutSnapshot>,
    tray: OnceLock<(TrayIcon, TrayMenuItems)>,
    tray_refresh_queued: AtomicBool,
    exiting: AtomicBool,
    routine_notify: Notify,
}

impl DesktopShell {
    pub fn new(db: Arc<Mutex<Option<Connection>>>) -> Self {
        let mut prefs = DesktopPreferences::default();
        let mut alerts = Vec::new();
        let mut unread = 0;

        if let Ok(mut guard) = db.lock() {
            if let Some(ref mut conn) = *guard {
                let _ = desktop_repo::recover_alerts(conn);
                if let Ok(p) = desktop_repo::preferences(conn) {
                    prefs = p;
                }
                if let Ok((a, u)) = desktop_repo::alerts(conn) {
                    alerts = a;
                    unread = u;
                }
            }
        }

        let configured = prefs
            .global_shortcut
            .clone()
            .unwrap_or_else(|| "off".to_string());

        Self {
            db,
            inner: Mutex::new(DesktopInner {
                revision: 1,
                preferences: prefs,
                alerts,
                unread,
                tray_available: false,
                screen_lock_available: false,
                error: None,
            }),
            dialog: Mutex::new(None),
            shortcut: Mutex::new(ShortcutSnapshot {
                configured,
                active: "off".to_string(),
                status: "off".to_string(),
                message: None,
            }),
            tray: OnceLock::new(),
            tray_refresh_queued: AtomicBool::new(false),
            exiting: AtomicBool::new(false),
            routine_notify: Notify::new(),
        }
    }

    pub fn routine_notified(&self) -> tokio::sync::futures::Notified<'_> {
        self.routine_notify.notified()
    }

    pub fn wake_routine(&self) {
        // One maintenance worker. Keep the permit if it is still computing a deadline.
        self.routine_notify.notify_one();
    }

    pub fn is_exiting(&self) -> bool {
        self.exiting.load(Ordering::SeqCst)
    }

    pub fn mark_exiting(&self) {
        self.exiting.store(true, Ordering::SeqCst);
        self.wake_routine();
    }

    pub fn preferences(&self) -> DesktopPreferences {
        self.inner.lock().unwrap().preferences.clone()
    }

    pub fn set_screen_lock_available(&self, app: &AppHandle, available: bool) {
        {
            let mut state = self.inner.lock().unwrap();
            if state.screen_lock_available == available {
                return;
            }
            state.screen_lock_available = available;
        }
        self.publish(app);
    }

    pub fn read_snapshot(&self) -> DesktopSnapshot {
        let g = self.inner.lock().unwrap();
        DesktopSnapshot {
            revision: g.revision,
            preferences: g.preferences.clone(),
            alerts: g.alerts.clone(),
            unread: g.unread,
            tray_available: g.tray_available,
            screen_lock_available: g.screen_lock_available,
            error: g.error.clone(),
        }
    }

    fn publish(&self, app: &AppHandle) -> DesktopSnapshot {
        let snap = {
            let mut g = self.inner.lock().unwrap();
            g.revision += 1;
            DesktopSnapshot {
                revision: g.revision,
                preferences: g.preferences.clone(),
                alerts: g.alerts.clone(),
                unread: g.unread,
                tray_available: g.tray_available,
                screen_lock_available: g.screen_lock_available,
                error: g.error.clone(),
            }
        };
        let _ = app.emit("desktop:snapshot", &snap);
        self.wake_routine();
        snap
    }

    fn reload_from_db(&self) {
        let (prefs_opt, alerts_opt) = {
            let guard = self.db.lock().unwrap();
            if let Some(ref conn) = *guard {
                (
                    desktop_repo::preferences(conn).ok(),
                    desktop_repo::alerts(conn).ok(),
                )
            } else {
                (None, None)
            }
        };
        let mut g = self.inner.lock().unwrap();
        if let Some(p) = prefs_opt {
            g.preferences = p;
        }
        if let Some((a, u)) = alerts_opt {
            g.alerts = a;
            g.unread = u;
        }
    }

    pub fn update_preferences(
        &self,
        app: &AppHandle,
        raw: serde_json::Value,
    ) -> Result<DesktopSnapshot, String> {
        let upd: PreferenceUpdate =
            serde_json::from_value(raw).map_err(|e| format!("INVALID_PREF_UPDATE:{e}"))?;

        if app.config().identifier == crate::DEV_IDENTIFIER
            && upd.patch.start_with_windows.is_some()
        {
            return Err("STARTUP_UNAVAILABLE_IN_DEV".into());
        }

        let prev_startup = self.preferences().start_with_windows.unwrap_or(false);
        let next_startup = upd.patch.start_with_windows;
        let startup_changed = next_startup.map(|v| v != prev_startup).unwrap_or(false);

        if startup_changed {
            let want = next_startup.unwrap_or(false);
            let autolaunch = app.autolaunch();
            let res = if want {
                autolaunch.enable()
            } else {
                autolaunch.disable()
            };
            if res.is_err() {
                let mut g = self.inner.lock().unwrap();
                g.error = Some(
                    "Não foi possível confirmar preferências ou avisos. Nenhum alarme será repetido automaticamente. Feche e reabra se o erro persistir."
                        .to_string(),
                );
                drop(g);
                return Ok(self.publish(app));
            }
        }

        let db_res = {
            let mut db_guard = self.db.lock().unwrap();
            match db_guard.as_mut() {
                Some(conn) => desktop_repo::update(conn, &upd),
                None => Err("DB_CLOSED".to_string()),
            }
        };

        match db_res {
            Ok(saved) => {
                {
                    let mut g = self.inner.lock().unwrap();
                    g.preferences = saved;
                    g.error = None;
                }
                Ok(self.publish(app))
            }
            Err(_) => {
                if startup_changed {
                    let autolaunch = app.autolaunch();
                    if prev_startup {
                        let _ = autolaunch.enable();
                    } else {
                        let _ = autolaunch.disable();
                    }
                }
                {
                    let mut g = self.inner.lock().unwrap();
                    g.error = Some(
                        "Não foi possível confirmar preferências ou avisos. Nenhum alarme será repetido automaticamente. Feche e reabra se o erro persistir."
                            .to_string(),
                    );
                }
                Ok(self.publish(app))
            }
        }
    }

    pub fn dismiss_alert(&self, app: &AppHandle, session_id: &str) -> DesktopSnapshot {
        {
            let guard = self.db.lock().unwrap();
            if let Some(ref conn) = *guard {
                let _ = desktop_repo::dismiss(conn, session_id);
            }
        }
        self.reload_from_db();
        self.publish(app)
    }

    pub fn preview_sound(&self) -> &'static str {
        let prefs = self.preferences();
        if !prefs.sound_enabled || prefs.volume <= 0.0 {
            return "disabled";
        }
        play_completion_sound(prefs.volume)
    }

    pub fn notify_user(
        app: &AppHandle,
        session_id: Option<&str>,
        phase: &str,
        reminder: bool,
    ) -> &'static str {
        let is_focus = matches!(phase, "focus" | "free");
        let title = if reminder {
            "HÁBITOS DO DIA"
        } else if is_focus {
            "FOCO CONCLUÍDO"
        } else {
            "PAUSA CONCLUÍDA"
        };
        let subtitle = if reminder {
            "Há hábitos pendentes previstos para hoje."
        } else if is_focus {
            "Sessão registrada · pronto para pausa."
        } else {
            "Intervalo encerrado · pronto para focar."
        };
        let action_label = if reminder {
            "ABRIR KRONO"
        } else if is_focus {
            "INICIAR PAUSA"
        } else {
            "INICIAR FOCO"
        };

        show_hud_notice(
            app,
            HudNoticePayload {
                notice_id: uuid::Uuid::new_v4().to_string(),
                timer_revision: app.state::<crate::AppState>().timer.read().revision,
                session_id: session_id.map(str::to_string),
                phase: phase.to_string(),
                title: title.to_string(),
                subtitle: subtitle.to_string(),
                action_label: action_label.to_string(),
                reminder,
            },
        )
    }

    pub fn flush_alerts(&self, app: &AppHandle) {
        let pending_list = {
            let guard = self.db.lock().unwrap();
            match guard.as_ref() {
                Some(conn) => desktop_repo::pending(conn).unwrap_or_default(),
                None => Vec::new(),
            }
        };
        if pending_list.is_empty() {
            return;
        }

        for (session_id, phase) in pending_list {
            let claimed = {
                let mut guard = self.db.lock().unwrap();
                match guard.as_mut() {
                    Some(conn) => desktop_repo::claim(conn, &session_id).unwrap_or(false),
                    None => false,
                }
            };
            if !claimed {
                continue;
            }
            self.reload_from_db();
            self.publish(app);

            let prefs = self.preferences();
            let notif_status = if prefs.notifications_enabled {
                Self::notify_user(app, Some(&session_id), &phase, false)
            } else {
                "disabled"
            };
            let sound_status = if prefs.sound_enabled && prefs.volume > 0.0 {
                play_completion_sound(prefs.volume)
            } else {
                "disabled"
            };

            {
                let guard = self.db.lock().unwrap();
                if let Some(ref conn) = *guard {
                    let _ = desktop_repo::outcome(conn, &session_id, notif_status, sound_status);
                }
            }
            self.reload_from_db();
            self.publish(app);
        }
    }

    // --- Global Shortcuts ---

    pub fn init_shortcuts(&self, app: &AppHandle) {
        let configured = self.shortcut.lock().unwrap().configured.clone();
        if configured != "off" {
            let registered = self.apply_shortcut_registration(app, &configured);
            let mut state = self.shortcut.lock().unwrap();
            if registered {
                state.active = configured;
                state.status = "active".into();
            } else {
                state.status = "conflict".into();
                state.message = Some("Não foi possível registrar o atalho salvo.".into());
            }
        }
    }

    fn apply_shortcut_registration(&self, app: &AppHandle, key: &str) -> bool {
        let gs = app.global_shortcut();
        if gs.unregister_all().is_err() {
            return false;
        }
        if key == "off" {
            return true;
        }
        let handle = app.clone();
        gs.on_shortcut(key, move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                show_main_window(&handle, false);
            }
        })
        .is_ok()
    }

    pub fn read_shortcut(&self) -> ShortcutSnapshot {
        self.shortcut.lock().unwrap().clone()
    }

    pub fn set_shortcut(&self, app: &AppHandle, key: &str) -> Result<ShortcutSnapshot, String> {
        if !ALLOWED_SHORTCUTS.contains(&key) {
            return Err("INVALID_SHORTCUT".to_string());
        }
        let previous = self.shortcut.lock().unwrap().active.clone();
        if key != previous && !self.apply_shortcut_registration(app, key) {
            let restored = self.apply_shortcut_registration(app, &previous);
            let snap = {
                let mut sc = self.shortcut.lock().unwrap();
                sc.status = "conflict".into();
                if !restored {
                    sc.active = "off".into();
                }
                sc.message = Some("Não foi possível alterar o atalho global.".into());
                sc.clone()
            };
            let _ = app.emit("shortcut:changed", &snap);
            return Ok(snap);
        }

        let current_rev = self.preferences().revision;
        let patch_json = serde_json::json!({
            "expectedRevision": current_rev,
            "patch": { "globalShortcut": key }
        });
        let saved = self.update_preferences(app, patch_json);
        if !saved
            .as_ref()
            .is_ok_and(|s| s.preferences.global_shortcut.as_deref() == Some(key))
        {
            let restored = key == previous || self.apply_shortcut_registration(app, &previous);
            let snap = {
                let mut sc = self.shortcut.lock().unwrap();
                if !restored {
                    sc.active = "off".into();
                }
                sc.status = "error".to_string();
                sc.message =
                    Some("Não foi possível confirmar o atalho. Tente novamente.".to_string());
                sc.clone()
            };
            let _ = app.emit("shortcut:changed", &snap);
            return Ok(snap);
        }

        let snap = {
            let mut sc = self.shortcut.lock().unwrap();
            sc.configured = key.to_string();
            sc.active = key.to_string();
            sc.status = if key == "off" {
                "off".to_string()
            } else {
                "active".to_string()
            };
            sc.message = None;
            sc.clone()
        };
        let _ = app.emit("shortcut:changed", &snap);
        Ok(snap)
    }

    // --- Shell Dialogs & Close Interception ---

    pub fn read_dialog(&self) -> Option<ShellDialogRequest> {
        self.dialog.lock().unwrap().clone()
    }

    pub fn handle_window_close_request(&self, app: &AppHandle, timer: &TimerService) {
        if self.is_exiting() {
            return;
        }
        let prefer_hide = self.preferences().close_to_tray;
        let tray_ok = self.inner.lock().unwrap().tray_available;
        let snapshot = timer.read();
        let request = ShellDialogRequest {
            id: uuid::Uuid::new_v4().to_string(),
            kind: if prefer_hide && tray_ok {
                "hide"
            } else {
                "quit"
            }
            .into(),
            can_hide: tray_ok,
            running: snapshot.state == TimerState::Running,
            storage_error: snapshot.state == TimerState::StorageError,
        };
        {
            let mut dialog = self.dialog.lock().unwrap();
            if dialog.is_some() {
                return;
            }
            *dialog = Some(request.clone());
        }
        show_main_window(app, false);
        let _ = app.emit("shell-dialog:changed", &request);
    }

    pub fn request_quit_from_tray(&self, app: &AppHandle, timer: &TimerService) {
        let t_snap = timer.read();
        let running = t_snap.state == TimerState::Running;
        let storage_err = t_snap.state == TimerState::StorageError;
        if !running && !storage_err {
            self.perform_clean_exit(app, timer);
            return;
        }
        let tray_ok = self.inner.lock().unwrap().tray_available;
        let req = ShellDialogRequest {
            id: uuid::Uuid::new_v4().to_string(),
            kind: "quit".to_string(),
            can_hide: tray_ok,
            running,
            storage_error: storage_err,
        };
        *self.dialog.lock().unwrap() = Some(req.clone());
        show_main_window(app, false);
        let _ = app.emit("shell-dialog:changed", &req);
    }

    pub fn respond_dialog(
        &self,
        app: &AppHandle,
        timer: &TimerService,
        raw: serde_json::Value,
    ) -> bool {
        let Ok(reply) = serde_json::from_value::<ShellDialogReply>(raw) else {
            return false;
        };
        {
            let mut guard = self.dialog.lock().unwrap();
            let Some(ref cur) = *guard else {
                return false;
            };
            if cur.id != reply.id
                || !matches!(reply.choice.as_str(), "hide" | "quit" | "cancel")
                || (reply.choice == "hide" && !cur.can_hide)
            {
                return false;
            }
            guard.take();
        }

        let _ = app.emit("shell-dialog:changed", Option::<ShellDialogRequest>::None);

        match reply.choice.as_str() {
            "hide" => {
                if !self.preferences().first_hide_seen {
                    let mut db_guard = self.db.lock().unwrap();
                    if let Some(ref mut conn) = *db_guard {
                        let _ = desktop_repo::acknowledge_hide(conn);
                    }
                    drop(db_guard);
                    self.reload_from_db();
                    self.publish(app);
                }
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                    let _ = app.emit("window:visibility", false);
                }
            }
            "quit" => {
                self.perform_clean_exit(app, timer);
            }
            _ => {}
        }
        true
    }

    pub fn perform_clean_exit(&self, app: &AppHandle, timer: &TimerService) {
        self.mark_exiting();
        hide_hud_notice(app);
        crate::desktop::tray_menu::hide_tray_menu(app);
        if let Some(toast) = app.get_webview_window(crate::desktop::hud_notice::TOAST_LABEL) {
            let _ = toast.close();
        }
        if let Some(tray_win) = app.get_webview_window(crate::desktop::tray_menu::TRAY_MENU_LABEL) {
            let _ = tray_win.close();
        }
        let _ = timer.pause_for_exit();
        if let Some(state) = app.try_state::<crate::AppState>() {
            state.mini.flush(app);
            if let Ok(mut db_guard) = state.db.lock() {
                *db_guard = None;
            }
        }
        app.exit(0);
    }

    // --- System Tray ---

    pub fn init_tray(&self, app: &AppHandle, timer: &TimerService) {
        let Ok((menu, items)) = self.build_tray_menu(app, timer) else {
            return;
        };
        let icon_bytes: &[u8] = include_bytes!("../../icons/tray-light.png");
        let Ok(icon) = tauri::image::Image::from_bytes(icon_bytes) else {
            return;
        };

        let mut builder = TrayIconBuilder::with_id("krono-tray")
            .icon(icon)
            .tooltip("krono · temporizador")
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button,
                    button_state: MouseButtonState::Up,
                    position,
                    ..
                } = event
                {
                    match button {
                        MouseButton::Left => {
                            crate::desktop::tray_menu::hide_tray_menu(tray.app_handle());
                            show_main_window(tray.app_handle(), false);
                        }
                        #[cfg(target_os = "windows")]
                        MouseButton::Right => {
                            crate::desktop::tray_menu::toggle_tray_menu(
                                tray.app_handle(),
                                Some((position.x, position.y)),
                            );
                        }
                        _ => {}
                    }
                }
            })
            .on_menu_event(|app_handle, event| match event.id().as_ref() {
                "tray_show" => show_main_window(app_handle, false),
                "tray_alerts" => show_main_window(app_handle, true),
                "tray_toggle" => {
                    if let Some(st) = app_handle.try_state::<crate::AppState>() {
                        let snap = st.timer.read();
                        let action = match snap.state {
                            TimerState::Running => "pause",
                            TimerState::Paused => "resume",
                            TimerState::Recovering => "recover",
                            TimerState::StorageError => "retry",
                            _ => "start",
                        };
                        let cmd = serde_json::json!({
                            "commandId": uuid::Uuid::new_v4().to_string(),
                            "expectedRevision": snap.revision,
                            "sessionId": snap.session_id,
                            "action": action,
                        });
                        let reply = st.timer.command(cmd);
                        if snap.revision != reply.snapshot.revision
                            || snap.state != reply.snapshot.state
                        {
                            crate::publish_timer_transition(
                                app_handle,
                                &st,
                                &snap,
                                &reply.snapshot,
                            );
                        }
                        if reply.code != "ok" {
                            show_main_window(app_handle, true);
                        }
                    }
                }
                "tray_quit" => {
                    if let Some(st) = app_handle.try_state::<crate::AppState>() {
                        st.shell.request_quit_from_tray(app_handle, &st.timer);
                    }
                }
                _ => {}
            });

        #[cfg(not(target_os = "windows"))]
        {
            builder = builder.menu(&menu);
        }
        #[cfg(target_os = "windows")]
        let _ = menu;

        let built = builder.build(app);

        if let Ok(tray) = built {
            let _ = self.tray.set((tray, items));
            self.inner.lock().unwrap().tray_available = true;
            self.publish(app);
        }
    }

    fn tray_labels(&self, timer: &TimerService) -> (String, String, String, bool) {
        let snap = timer.read();
        let phase_name = match snap.phase {
            TimerPhase::Focus => "Foco",
            TimerPhase::ShortBreak => "Pausa curta",
            TimerPhase::LongBreak => "Pausa longa",
            TimerPhase::Free => "Livre",
        };
        let next_name = match snap.next_phase {
            TimerPhase::Focus => "foco",
            TimerPhase::ShortBreak => "pausa curta",
            TimerPhase::LongBreak => "pausa longa",
            TimerPhase::Free => "livre",
        };
        let secs = ((snap.remaining_ms.unwrap_or(snap.elapsed_ms) + 999) / 1000).max(0);
        let state_label = match snap.state {
            TimerState::Running => "em andamento",
            TimerState::AwaitingNext => "concluído",
            TimerState::Paused => "pausado",
            TimerState::Recovering => "recuperação",
            TimerState::StorageError => "erro ao salvar",
            TimerState::Idle => "pronto",
        };
        let status_text = format!(
            "{phase_name} · {:02}:{:02} · {state_label}",
            secs / 60,
            secs % 60
        );
        let action_label = match snap.state {
            TimerState::Running => "Pausar".to_string(),
            TimerState::Paused => "Retomar".to_string(),
            TimerState::Recovering => "Recuperar sessão".to_string(),
            TimerState::StorageError => "Tentar salvar novamente".to_string(),
            TimerState::AwaitingNext => format!("Iniciar {next_name}"),
            TimerState::Idle => format!("Iniciar {}", phase_name.to_lowercase()),
        };

        let unread = self.inner.lock().unwrap().unread;
        let alerts_label = if unread > 0 {
            format!("Avisos pendentes ({unread})")
        } else {
            "Sem avisos pendentes".to_string()
        };

        (status_text, action_label, alerts_label, unread > 0)
    }

    fn build_tray_menu(
        &self,
        app: &AppHandle,
        timer: &TimerService,
    ) -> tauri::Result<(Menu<tauri::Wry>, TrayMenuItems)> {
        let (status_text, action_label, alerts_label, has_alerts) = self.tray_labels(timer);
        let item_show = MenuItem::with_id(app, "tray_show", "Mostrar Krono", true, None::<&str>)?;
        let item_status = MenuItem::with_id(app, "tray_status", status_text, false, None::<&str>)?;
        let item_toggle = MenuItem::with_id(app, "tray_toggle", action_label, true, None::<&str>)?;
        let sep = PredefinedMenuItem::separator(app)?;
        let item_alerts =
            MenuItem::with_id(app, "tray_alerts", alerts_label, has_alerts, None::<&str>)?;
        let item_quit = MenuItem::with_id(app, "tray_quit", "Sair", true, None::<&str>)?;

        let menu = Menu::with_items(
            app,
            &[
                &item_show,
                &item_status,
                &item_toggle,
                &sep,
                &item_alerts,
                &item_quit,
            ],
        )?;
        Ok((
            menu,
            TrayMenuItems {
                status: item_status,
                toggle: item_toggle,
                alerts: item_alerts,
            },
        ))
    }

    pub fn refresh_tray(&self, app: &AppHandle) {
        if self.tray.get().is_none() || self.tray_refresh_queued.swap(true, Ordering::AcqRel) {
            return;
        }
        let handle = app.clone();
        // GTK requires the original menu. Update its items on the main thread
        // without holding an application lock across a toolkit call.
        if app
            .run_on_main_thread(move || {
                let Some(state) = handle.try_state::<crate::AppState>() else {
                    return;
                };
                state
                    .shell
                    .tray_refresh_queued
                    .store(false, Ordering::Release);
                if state.shell.is_exiting() {
                    return;
                }
                if let Some((_, items)) = state.shell.tray.get() {
                    let (status, toggle, alerts, has_alerts) =
                        state.shell.tray_labels(&state.timer);
                    let _ = items.status.set_text(status);
                    let _ = items.toggle.set_text(toggle);
                    let _ = items.alerts.set_text(alerts);
                    let _ = items.alerts.set_enabled(has_alerts);
                }
                crate::desktop::tray_menu::emit_tray_snapshot(&handle);
            })
            .is_err()
        {
            self.tray_refresh_queued.store(false, Ordering::Release);
        }
    }
}

pub fn show_main_window(app: &AppHandle, focus_tab: bool) {
    if focus_tab {
        if let Some(st) = app.try_state::<crate::AppState>() {
            st.mini.leave_if_active(app);
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit("window:visibility", true);
        if focus_tab {
            let _ = app.emit("desktop:focus", ());
        }
    }
}
