pub mod desktop;
pub mod domain;
pub mod services;
pub mod storage;

use desktop::hud_notice::{hide_hud_notice, HudNoticePayload, HudNoticeState};
use desktop::tray_menu::{build_tray_snapshot, hide_tray_menu, TrayMenuSnapshot, TRAY_MENU_LABEL};
use desktop::mini_mode::{MiniModeService, MiniState};
use desktop::shell::{show_main_window, DesktopShell, ShellDialogRequest, ShortcutSnapshot};
use domain::time::system_timezone;
use domain::timer::{
    observe_history_transition, TimerPhase, TimerReply, TimerSnapshot, TimerState,
};
use rusqlite::Connection;
use serde::Serialize;
use services::backup_service::BackupService;
use services::drive_backup::{CloudStatus, DriveBackup};
use services::history_export::HistoryExportService;
use services::timer::{now_utc_ms, TimerService};
use std::fs;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use storage::auto_backup::{AutomaticBackup, MaintenanceStatus};
use storage::backup::{BackupReply, APP_VERSION};
use storage::database::{
    apply_linux_btrfs_nocow, assert_storage_present, mark_storage_initialized, open_database,
    verify_integrity, verify_storage_files,
};
use storage::desktop_repo::DesktopSnapshot;
use storage::habit_repo::{self, HabitReply, HabitsSnapshot};
use storage::production_repo::{
    self, GardenSnapshot, GoalReply, GoalsSnapshot, ProductionDay, ProductionDayQuery,
    ProductionQuery, ProductionSnapshot,
};
use storage::rescue::resume_rescue;
use tauri::window::{Color, ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

pub(crate) const DEV_IDENTIFIER: &str = "com.krono.desktop.dev";

pub struct AppState {
    pub db: Arc<Mutex<Option<Connection>>>,
    pub storage_ready: bool,
    pub timezone: String,
    pub timer: Arc<TimerService>,
    pub shell: Arc<DesktopShell>,
    pub mini: Arc<MiniModeService>,
    pub backup: Arc<BackupService>,
    pub auto_backup: Arc<AutomaticBackup>,
    pub drive_backup: Arc<DriveBackup>,
    pub history_export: Arc<HistoryExportService>,
    pub hud: Arc<HudNoticeState>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FoundationPayload {
    version: &'static str,
    storage: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowStateReply {
    maximized: bool,
    fullscreen: bool,
}

// --- Tauri IPC Commands ---

#[tauri::command]
fn tray_menu_read(state: State<'_, AppState>) -> TrayMenuSnapshot {
    build_tray_snapshot(&state)
}

#[tauri::command]
fn tray_menu_hide(app: AppHandle) {
    hide_tray_menu(&app);
}

#[tauri::command]
fn tray_menu_action(app: AppHandle, state: State<'_, AppState>, action: String) {
    hide_tray_menu(&app);
    match action.as_str() {
        "show" => show_main_window(&app, false),
        "alerts" => show_main_window(&app, true),
        "toggle" => {
            let snap = state.timer.read();
            let next_action = match snap.state {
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
                "action": next_action,
            });
            let reply = state.timer.command(cmd);
            if snap.revision != reply.snapshot.revision || snap.state != reply.snapshot.state {
                publish_timer_transition(&app, &state, &snap, &reply.snapshot);
            }
            if reply.code != "ok" {
                show_main_window(&app, true);
            }
        }
        "quit" => {
            state.shell.request_quit_from_tray(&app, &state.timer);
        }
        _ => {}
    }
}

#[tauri::command]
fn foundation_read(state: State<'_, AppState>) -> FoundationPayload {
    FoundationPayload {
        version: APP_VERSION,
        storage: if state.storage_ready && !state.timer.is_storage_error() {
            "ready"
        } else {
            "error"
        },
    }
}

#[tauri::command]
fn window_theme(app: AppHandle, theme: String) -> Result<(), String> {
    if !matches!(theme.as_str(), "original" | "terminal" | "aero" | "classic") {
        return Err("INVALID_THEME".to_string());
    }
    let color = Color(0x00, 0x00, 0x00, 0xff);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_background_color(Some(color));
    }
    Ok(())
}

#[tauri::command]
fn window_control(app: AppHandle, action: String) -> Result<Option<WindowStateReply>, String> {
    let Some(w) = app.get_webview_window("main") else {
        return Err("WINDOW_UNAVAILABLE".to_string());
    };
    match action.as_str() {
        "minimize" => {
            let _ = w.minimize();
            Ok(None)
        }
        "maximize" => {
            if w.is_fullscreen().unwrap_or(false) {
                let _ = w.set_fullscreen(false);
            } else if w.is_maximized().unwrap_or(false) {
                let _ = w.unmaximize();
            } else {
                let _ = w.maximize();
            }
            let _ = app.emit("window:maximized", w.is_maximized().unwrap_or(false));
            Ok(None)
        }
        "close" => {
            let _ = w.close();
            Ok(None)
        }
        "state" => Ok(Some(WindowStateReply {
            maximized: w.is_maximized().unwrap_or(false),
            fullscreen: w.is_fullscreen().unwrap_or(false),
        })),
        _ => Err("INVALID_WINDOW_ACTION".to_string()),
    }
}

#[tauri::command]
fn mini_command(
    app: AppHandle,
    state: State<'_, AppState>,
    action: String,
) -> Result<MiniState, String> {
    let Some(w) = app.get_webview_window("main") else {
        return Err("WINDOW_UNAVAILABLE".to_string());
    };
    state.mini.command(&app, &w, &action)
}

#[tauri::command]
fn shell_dialog_read(state: State<'_, AppState>) -> Option<ShellDialogRequest> {
    state.shell.read_dialog()
}

#[tauri::command]
fn shell_dialog_respond(
    app: AppHandle,
    state: State<'_, AppState>,
    input: serde_json::Value,
) -> bool {
    state.shell.respond_dialog(&app, &state.timer, input)
}

#[tauri::command]
fn shortcut_read(state: State<'_, AppState>) -> ShortcutSnapshot {
    state.shell.read_shortcut()
}

#[tauri::command]
fn shortcut_set(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> Result<ShortcutSnapshot, String> {
    state.shell.set_shortcut(&app, &key)
}

#[tauri::command]
fn timer_read(state: State<'_, AppState>) -> TimerSnapshot {
    state.timer.read()
}

#[tauri::command]
fn timer_command(
    app: AppHandle,
    state: State<'_, AppState>,
    command: serde_json::Value,
) -> TimerReply {
    let prev = state.timer.read();
    let reply = state.timer.command(command);
    if prev.revision != reply.snapshot.revision || prev.state != reply.snapshot.state {
        publish_timer_transition(&app, &state, &prev, &reply.snapshot);
    }
    reply
}

fn publish_timer_transition(
    app: &AppHandle,
    state: &AppState,
    prev: &TimerSnapshot,
    next: &TimerSnapshot,
) {
    let _ = app.emit("timer:snapshot", next);
    state.shell.refresh_tray(app);
    state.shell.flush_alerts(app);
    update_taskbar_progress(app, next);
    if observe_history_transition(prev, next) {
        let _ = app.emit("production:changed", ());
    }
    if prev.state == TimerState::Running
        && next.state != TimerState::Running
        && state.shell.preferences().auto_backup == Some(true)
        && !state.timer.is_storage_error()
    {
        state.shell.wake_routine();
    }
}

#[tauri::command]
fn habits_read(state: State<'_, AppState>) -> Result<HabitsSnapshot, String> {
    let guard = state.db.lock().map_err(|_| "DB_LOCK".to_string())?;
    let conn = guard
        .as_ref()
        .ok_or_else(|| "STORAGE_UNAVAILABLE".to_string())?;
    habit_repo::read(conn, now_utc_ms(), &state.timezone)
}

#[tauri::command]
fn habits_command(
    app: AppHandle,
    state: State<'_, AppState>,
    command: serde_json::Value,
) -> HabitReply {
    let res = {
        let mut guard = state.db.lock().unwrap();
        match guard.as_mut() {
            Some(conn) => habit_repo::command(conn, command, now_utc_ms(), &state.timezone),
            None => Err("STORAGE_UNAVAILABLE".to_string()),
        }
    };
    match res {
        Ok(reply) => {
            if reply.code == "ok" {
                let _ = app.emit("production:changed", ());
            }
            reply
        }
        Err(_) => HabitReply {
            code: "storage-error".to_string(),
            snapshot: None,
        },
    }
}

#[tauri::command]
fn production_garden(state: State<'_, AppState>) -> Result<GardenSnapshot, String> {
    let guard = state.db.lock().map_err(|_| "DB_LOCK".to_string())?;
    let conn = guard
        .as_ref()
        .ok_or_else(|| "STORAGE_UNAVAILABLE".to_string())?;
    production_repo::read_garden(conn)
}

#[tauri::command]
fn production_read(
    state: State<'_, AppState>,
    query: ProductionQuery,
) -> Result<ProductionSnapshot, String> {
    let guard = state.db.lock().map_err(|_| "DB_LOCK".to_string())?;
    let conn = guard
        .as_ref()
        .ok_or_else(|| "STORAGE_UNAVAILABLE".to_string())?;
    production_repo::read(conn, &query, now_utc_ms(), &state.timezone)
}

#[tauri::command]
fn production_day(
    state: State<'_, AppState>,
    query: ProductionDayQuery,
) -> Result<ProductionDay, String> {
    let guard = state.db.lock().map_err(|_| "DB_LOCK".to_string())?;
    let conn = guard
        .as_ref()
        .ok_or_else(|| "STORAGE_UNAVAILABLE".to_string())?;
    production_repo::read_day(conn, &query, now_utc_ms(), &state.timezone)
}

#[tauri::command]
fn production_goals(state: State<'_, AppState>) -> Result<GoalsSnapshot, String> {
    let guard = state.db.lock().map_err(|_| "DB_LOCK".to_string())?;
    let conn = guard
        .as_ref()
        .ok_or_else(|| "STORAGE_UNAVAILABLE".to_string())?;
    production_repo::read_goals(conn, now_utc_ms(), &state.timezone)
}

#[tauri::command]
fn production_command(
    app: AppHandle,
    state: State<'_, AppState>,
    command: serde_json::Value,
) -> GoalReply {
    let res = {
        let mut guard = state.db.lock().unwrap();
        match guard.as_mut() {
            Some(conn) => {
                production_repo::command_goal(conn, command, now_utc_ms(), &state.timezone)
            }
            None => Err("STORAGE_UNAVAILABLE".to_string()),
        }
    };
    match res {
        Ok(reply) => {
            if reply.code == "ok" {
                let _ = app.emit("production:changed", ());
            }
            reply
        }
        Err(_) => GoalReply {
            code: "storage-error".to_string(),
            revision: None,
        },
    }
}

#[tauri::command]
fn desktop_read(state: State<'_, AppState>) -> DesktopSnapshot {
    state.shell.read_snapshot()
}

#[tauri::command]
fn desktop_update(
    app: AppHandle,
    state: State<'_, AppState>,
    value: serde_json::Value,
) -> Result<DesktopSnapshot, String> {
    state.shell.update_preferences(&app, value)
}

#[tauri::command]
fn desktop_dismiss(
    app: AppHandle,
    state: State<'_, AppState>,
    session_id: String,
) -> DesktopSnapshot {
    let snap = state.shell.dismiss_alert(&app, &session_id);
    state.shell.refresh_tray(&app);
    snap
}

#[tauri::command]
async fn desktop_preview(state: State<'_, AppState>) -> Result<String, String> {
    let status = state.shell.preview_sound();
    Ok(status.to_string())
}

#[tauri::command]
fn hud_notice_read(state: State<'_, AppState>) -> Option<HudNoticePayload> {
    state.hud.read()
}

#[tauri::command]
fn hud_notice_dismiss(app: AppHandle, state: State<'_, AppState>, notice_id: String) {
    let Some(payload) = state.hud.take(&notice_id) else {
        return;
    };
    if let Some(sid) = payload.session_id {
        let _ = state.shell.dismiss_alert(&app, &sid);
        state.shell.refresh_tray(&app);
    }
    hide_hud_notice(&app);
}

#[tauri::command]
fn hud_notice_action(app: AppHandle, state: State<'_, AppState>, notice_id: String, kind: String) {
    if !matches!(kind.as_str(), "primary" | "open") {
        return;
    }
    let Some(payload) = state.hud.take(&notice_id) else {
        return;
    };
    if let Some(sid) = payload.session_id {
        let _ = state.shell.dismiss_alert(&app, &sid);
    }
    hide_hud_notice(&app);

    if kind == "primary" && !payload.reminder {
        let prev = state.timer.read();
        let focus_completed = matches!(payload.phase.as_str(), "focus" | "free");
        let next_phase = if prev.state == TimerState::AwaitingNext {
            prev.next_phase
        } else {
            prev.phase
        };
        let next_phase_matches = if focus_completed {
            next_phase.is_break()
        } else {
            next_phase == TimerPhase::Focus
        };
        if prev.revision == payload.timer_revision
            && next_phase_matches
            && matches!(prev.state, TimerState::AwaitingNext | TimerState::Idle)
        {
            let cmd = serde_json::json!({
                "commandId": uuid::Uuid::new_v4().to_string(),
                "expectedRevision": prev.revision,
                "sessionId": prev.session_id,
                "action": "start",
            });
            let reply = state.timer.command(cmd);
            if prev.revision != reply.snapshot.revision || prev.state != reply.snapshot.state {
                publish_timer_transition(&app, &state, &prev, &reply.snapshot);
            }
            if reply.code != "ok" {
                show_main_window(&app, true);
            }
        } else {
            show_main_window(&app, true);
        }
    } else {
        show_main_window(&app, true);
    }
    state.shell.refresh_tray(&app);
}

#[tauri::command]
async fn backup_export(app: AppHandle, state: State<'_, AppState>) -> Result<BackupReply, String> {
    let svc = state.backup.clone();
    tauri::async_runtime::spawn_blocking(move || svc.export(&app))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn backup_inspect(app: AppHandle, state: State<'_, AppState>) -> Result<BackupReply, String> {
    let svc = state.backup.clone();
    let timer = state.timer.clone();
    tauri::async_runtime::spawn_blocking(move || svc.inspect(&app, &timer))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn backup_cancel(state: State<'_, AppState>) {
    state.backup.cancel();
}

#[tauri::command]
async fn backup_restore(
    app: AppHandle,
    state: State<'_, AppState>,
    input: serde_json::Value,
) -> Result<BackupReply, String> {
    let svc = state.backup.clone();
    let timer = state.timer.clone();
    let shell = state.shell.clone();
    let cloud = state.drive_backup.clone();
    let token = input
        .get("token")
        .and_then(serde_json::Value::as_str)
        .map(str::to_owned);
    tauri::async_runtime::spawn_blocking(move || {
        let reply = svc.restore(&timer, input);
        if reply.code == "restored" {
            if let Some(token) = token {
                cloud.restored_copy(&app, &token);
            }
            if tauri::is_dev() || app.config().identifier == DEV_IDENTIFIER {
                // The Tauri CLI stops its Vite child when this process exits.
                eprintln!("Krono Dev: restauração concluída. Execute npm run dev para reabrir.");
                shell.perform_clean_exit(&app, &timer);
            } else {
                app.restart();
            }
        }
        reply
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn drive_status(state: State<'_, AppState>) -> CloudStatus {
    state.drive_backup.status()
}

#[tauri::command]
fn drive_online(app: AppHandle, state: State<'_, AppState>, online: bool) {
    state.drive_backup.online(&app, online);
}

#[tauri::command]
async fn drive_action(
    app: AppHandle,
    state: State<'_, AppState>,
    action: String,
) -> Result<(), String> {
    let cloud = state.drive_backup.clone();
    let backup = state.backup.clone();
    let timer = state.timer.clone();
    tauri::async_runtime::spawn_blocking(move || {
        match action.as_str() {
            "connect" => cloud.connect(&app, false),
            "connect-test" => cloud.connect(&app, true),
            "disconnect" => cloud.disconnect(&app),
            "refresh" => cloud.refresh(&app),
            "upload" => cloud.upload(&app, &backup, &timer, true),
            _ => Err("invalid_action"),
        }
        .map_err(str::to_string)
    })
    .await
    .map_err(|_| "storage".to_string())?
}

#[tauri::command]
async fn drive_dismiss_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    modified_utc_ms: i64,
) -> Result<(), String> {
    let cloud = state.drive_backup.clone();
    tauri::async_runtime::spawn_blocking(move || {
        cloud
            .dismiss_copy(&app, &id, modified_utc_ms)
            .map_err(str::to_owned)
    })
    .await
    .map_err(|_| "storage".to_string())?
}

#[tauri::command]
async fn drive_inspect(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<BackupReply, String> {
    let cloud = state.drive_backup.clone();
    let backup = state.backup.clone();
    let timer = state.timer.clone();
    tauri::async_runtime::spawn_blocking(move || {
        cloud
            .inspect(&app, &backup, &timer, &id)
            .map_err(str::to_string)
    })
    .await
    .map_err(|_| "storage".to_string())?
}

#[tauri::command]
fn maintenance_status(state: State<'_, AppState>) -> MaintenanceStatus {
    state.auto_backup.status()
}

#[tauri::command]
fn maintenance_open_backups(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.auto_backup.directory()?;
    open::that(dir).map_err(|e| format!("OPEN_BACKUPS_FAILED:{e}"))
}

#[tauri::command]
async fn maintenance_export_csv(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let svc = state.history_export.clone();
    tauri::async_runtime::spawn_blocking(move || svc.export_csv(&app).map(|s| s.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

fn update_taskbar_progress(app: &AppHandle, snap: &TimerSnapshot) {
    let Some(w) = app.get_webview_window("main") else {
        return;
    };
    if snap.state == TimerState::Running {
        if let Some(dur) = snap.duration_ms {
            let pct = ((snap.elapsed_ms as f64 / dur as f64) * 100.0).clamp(0.0, 100.0) as u64;
            let _ = w.set_progress_bar(ProgressBarState {
                status: Some(ProgressBarStatus::Normal),
                progress: Some(pct),
            });
            return;
        }
    }
    let _ = w.set_progress_bar(ProgressBarState {
        status: Some(ProgressBarStatus::None),
        progress: None,
    });
}

fn spawn_background_loops(app: AppHandle) {
    let app_timer = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut last_tray_sec: i64 = -1;
        let mut last_progress_pct: i64 = -1;
        loop {
            let Some(st) = app_timer.try_state::<AppState>() else {
                break;
            };
            if st.shell.is_exiting() {
                break;
            }

            if let Some((gen, delay_ms)) = st.timer.next_wake_delay_ms() {
                if delay_ms == 0 {
                    let prev = st.timer.read();
                    if let Some(next_snap) = st.timer.wake(gen) {
                        if prev.state == TimerState::Running
                            && next_snap.state == TimerState::Running
                            && prev.session_id == next_snap.session_id
                        {
                            let _ = app_timer.emit("timer:snapshot", &next_snap);
                        } else {
                            publish_timer_transition(&app_timer, &st, &prev, &next_snap);
                        }
                        continue;
                    }
                }
            }

            let snap = st.timer.read();
            if snap.state == TimerState::Running {
                let sec = (snap.remaining_ms.unwrap_or(snap.elapsed_ms) + 999) / 1000;
                if sec != last_tray_sec {
                    last_tray_sec = sec;
                    st.shell.refresh_tray(&app_timer);
                }
                if let Some(dur) = snap.duration_ms {
                    let pct = ((snap.elapsed_ms * 100) / dur).clamp(0, 100);
                    if pct != last_progress_pct {
                        last_progress_pct = pct;
                        update_taskbar_progress(&app_timer, &snap);
                    }
                }
                let sleep_ms = st
                    .timer
                    .next_wake_delay_ms()
                    .map(|(_, d)| d.min(500))
                    .unwrap_or(500)
                    .max(1);
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_millis(sleep_ms)) => {}
                    _ = st.timer.notified() => {}
                }
            } else {
                if last_progress_pct != -1 {
                    last_progress_pct = -1;
                    last_tray_sec = -1;
                    update_taskbar_progress(&app_timer, &snap);
                }
                if let Some((_, delay_ms)) = st.timer.next_wake_delay_ms() {
                    let bounded_ms = delay_ms.max(1);
                    tokio::select! {
                        _ = tokio::time::sleep(Duration::from_millis(bounded_ms)) => {}
                        _ = st.timer.notified() => {}
                    }
                } else {
                    st.timer.notified().await;
                }
            }
        }
    });

    // Rotinas diárias orientadas a eventos (0% de polling quando desativadas)
    let app_routine = app;
    tauri::async_runtime::spawn(async move {
        let mut reminded_date = String::new();
        loop {
            let Some(st) = app_routine.try_state::<AppState>() else {
                break;
            };
            if st.shell.is_exiting() {
                break;
            }
            let prefs = st.shell.preferences();
            let auto_backup_on = prefs.auto_backup == Some(true) && !st.timer.is_storage_error();
            let reminder_target = if prefs.notifications_enabled {
                prefs.habit_reminder.clone().flatten()
            } else {
                None
            };

            let mut delay_ms = None;
            if auto_backup_on && st.timer.read().state != TimerState::Running {
                let delay = st.auto_backup.next_check_delay_ms(now_utc_ms());
                if delay == 0 {
                    let backup = st.auto_backup.clone();
                    let db = st.db.clone();
                    let timer = st.timer.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || {
                        if timer.read().state != TimerState::Running {
                            backup.run_if_due(&db, now_utc_ms());
                        }
                    })
                    .await;
                    let _ = app_routine.emit("maintenance:backup-changed", ());
                    continue;
                }
                delay_ms = Some(delay);
            }

            if let Some(ref hhmm) = reminder_target {
                let now = chrono::Local::now();
                let day = now.format("%Y-%m-%d").to_string();
                if reminded_date != day && now.format("%H:%M").to_string().as_str() >= hhmm.as_str()
                {
                    let has_pending = {
                        let guard = st.db.lock().unwrap();
                        guard
                            .as_ref()
                            .and_then(|conn| {
                                habit_repo::read(conn, now_utc_ms(), &st.timezone).ok()
                            })
                            .is_some_and(|h| {
                                h.habits
                                    .iter()
                                    .any(|item| !item.archived && item.today.status == "pending")
                            })
                    };
                    reminded_date = day.clone();
                    if has_pending {
                        let _ = DesktopShell::notify_user(&app_routine, None, "focus", true);
                    }
                }
                if let Some(delay) =
                    services::schedule::reminder_delay_ms(&now, hhmm, reminded_date == day)
                {
                    delay_ms = Some(delay_ms.map_or(delay, |other| other.min(delay)));
                }
            }

            match delay_ms {
                Some(ms) => tokio::select! {
                    _ = tokio::time::sleep(Duration::from_millis(ms)) => {}
                    _ = st.shell.routine_notified() => {}
                },
                None => st.shell.routine_notified().await,
            }
        }
    });
}

fn spawn_drive_loop(app: AppHandle) {
    let state = app.state::<AppState>();
    let cloud = state.drive_backup.clone();
    let backup = state.backup.clone();
    let timer = state.timer.clone();
    tauri::async_runtime::spawn(async move {
        let service = cloud.clone();
        let handle = app.clone();
        if tauri::async_runtime::spawn_blocking(move || service.initialize(&handle))
            .await
            .is_err()
        {
            return;
        }
        loop {
            match cloud.delay() {
                Some(delay) if delay.is_zero() => {
                    let (service, handle, backup, timer) =
                        (cloud.clone(), app.clone(), backup.clone(), timer.clone());
                    let outcome = tauri::async_runtime::spawn_blocking(move || {
                        if service.check_pending() {
                            service.refresh(&handle)
                        } else {
                            service.upload(&handle, &backup, &timer, false)
                        }
                    })
                    .await;
                    match outcome {
                        Ok(Err("busy")) => cloud.notified().await,
                        Err(_) => break,
                        _ => (),
                    }
                }
                Some(delay) => tokio::select! {
                    _ = tokio::time::sleep(delay) => {},
                    _ = cloud.notified() => {},
                },
                None => cloud.notified().await,
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app, true);
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None::<Vec<&str>>,
        ))
        .setup(|app| {
            if app.config().identifier == DEV_IDENTIFIER {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_title("Krono Dev");
                }
            }
            let user_data = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join(&app.config().identifier));
            let _ = fs::create_dir_all(&user_data);

            let mut rescue_allowed = true;
            let mut db_conn: Option<Connection> = None;

            let init_res = (|| -> Result<Connection, String> {
                let _ = resume_rescue(&user_data)?;
                assert_storage_present(&user_data)?;
                let data_dir = user_data.join("data");
                fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
                let db_path = data_dir.join("krono.sqlite");
                verify_storage_files(&db_path)?;
                apply_linux_btrfs_nocow(&db_path);
                let conn = open_database(&db_path)?;
                verify_integrity(&conn)?;
                storage::timer_repo::load(&conn)?;
                storage::desktop_repo::preferences(&conn)?;
                mark_storage_initialized(&user_data)?;
                Ok(conn)
            })();

            match init_res {
                Ok(c) => db_conn = Some(c),
                Err(ref e) if e.contains("RESCUE") => {
                    rescue_allowed = false;
                }
                Err(_) => {}
            }

            let storage_ready = db_conn.is_some();
            let db_arc = Arc::new(Mutex::new(db_conn));
            let tz = system_timezone();

            let timer = Arc::new(TimerService::new(db_arc.clone(), tz.clone(), storage_ready));
            let _ = timer.initialize();

            let shell = Arc::new(DesktopShell::new(db_arc.clone()));
            let mini = Arc::new(MiniModeService::new(user_data.clone()));
            let backup = Arc::new(BackupService::new(
                user_data.clone(),
                db_arc.clone(),
                rescue_allowed,
            ));
            let auto_backup = Arc::new(AutomaticBackup::new(user_data.clone()));
            let drive_backup = Arc::new(DriveBackup::new(&user_data, &app.config().identifier));
            let history_export = Arc::new(HistoryExportService::new(
                user_data,
                db_arc.clone(),
                tz.clone(),
            ));
            let hud = Arc::new(HudNoticeState::default());

            app.manage(AppState {
                db: db_arc,
                storage_ready,
                timezone: tz,
                timer: timer.clone(),
                shell: shell.clone(),
                mini,
                backup,
                auto_backup,
                drive_backup,
                history_export,
                hud,
            });

            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                {
                    let _ = window.set_decorations(false);
                }
                #[cfg(target_os = "linux")]
                {
                    let _ = window.set_decorations(true);
                }
                if let Ok(app_icon) =
                    tauri::image::Image::from_bytes(include_bytes!("../icons/128x128@2x.png"))
                {
                    let _ = window.set_icon(app_icon);
                }
                let _ = window.set_background_color(Some(Color(0x00, 0x00, 0x00, 0xff)));
                let _ = window.show();
                let _ = window.set_focus();
            }

            let handle = app.handle().clone();
            shell.init_tray(&handle, &timer);
            shell.init_shortcuts(&handle);
            shell.flush_alerts(&handle);
            desktop::screen_lock::listen(&handle);
            spawn_drive_loop(handle.clone());
            spawn_background_loops(handle);

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    WindowEvent::Focused(false) if window.label() == TRAY_MENU_LABEL => {
                        let _ = window.hide();
                    }
                    _ => {}
                }
                return;
            }
            let app = window.app_handle();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if let Some(st) = app.try_state::<AppState>() {
                        if !st.shell.is_exiting() {
                            api.prevent_close();
                            st.shell.handle_window_close_request(app, &st.timer);
                        }
                    }
                }
                WindowEvent::Resized(_) => {
                    if let Some(w) = app.get_webview_window("main") {
                        if let Some(st) = app.try_state::<AppState>() {
                            st.mini.align_after_resize(&w);
                        }
                        let _ = app.emit("window:maximized", w.is_maximized().unwrap_or(false));
                        let _ = app.emit("window:fullscreen", w.is_fullscreen().unwrap_or(false));
                    }
                }
                WindowEvent::Focused(_) => {
                    if let Some(w) = app.get_webview_window("main") {
                        let vis =
                            w.is_visible().unwrap_or(true) && !w.is_minimized().unwrap_or(false);
                        let _ = app.emit("window:visibility", vis);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            foundation_read,
            window_theme,
            window_control,
            mini_command,
            shell_dialog_read,
            shell_dialog_respond,
            shortcut_read,
            shortcut_set,
            timer_read,
            timer_command,
            habits_read,
            habits_command,
            production_garden,
            production_read,
            production_day,
            production_goals,
            production_command,
            desktop_read,
            desktop_update,
            desktop_dismiss,
            desktop_preview,
            hud_notice_read,
            hud_notice_dismiss,
            hud_notice_action,
            tray_menu_read,
            tray_menu_hide,
            tray_menu_action,
            backup_export,
            backup_inspect,
            backup_cancel,
            backup_restore,
            drive_status,
            drive_online,
            drive_action,
            drive_inspect,
            drive_dismiss_copy,
            maintenance_status,
            maintenance_open_backups,
            maintenance_export_csv,
        ])
        .run(tauri::generate_context!())
        .expect("Erro ao iniciar o Krono nativo");
}
