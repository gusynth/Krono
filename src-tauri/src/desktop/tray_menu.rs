use crate::domain::timer::{TimerPhase, TimerState};
use serde::Serialize;
use tauri::window::Color;
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, WebviewUrl, WebviewWindowBuilder};

pub const TRAY_MENU_LABEL: &str = "krono-tray-menu";
const MENU_WIDTH: f64 = 276.0;
const MENU_HEIGHT: f64 = 278.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayMenuSnapshot {
    pub phase: String,
    pub phase_label: String,
    pub state: String,
    pub state_label: String,
    pub time_text: String,
    pub progress: u8,
    pub action_label: String,
    pub unread: i64,
    pub rest: bool,
    pub running: bool,
}

pub fn build_tray_snapshot(state: &crate::AppState) -> TrayMenuSnapshot {
    let snap = state.timer.read();
    let active_phase = if snap.state == TimerState::AwaitingNext {
        snap.next_phase
    } else {
        snap.phase
    };
    let rest = matches!(
        active_phase,
        TimerPhase::ShortBreak | TimerPhase::LongBreak
    );
    let phase_str = match active_phase {
        TimerPhase::Focus => "focus",
        TimerPhase::ShortBreak => "short-break",
        TimerPhase::LongBreak => "long-break",
        TimerPhase::Free => "free",
    };
    let phase_label = match active_phase {
        TimerPhase::Focus => "foco",
        TimerPhase::ShortBreak => "pausa curta",
        TimerPhase::LongBreak => "pausa longa",
        TimerPhase::Free => "foco livre",
    };
    let state_str = match snap.state {
        TimerState::Running => "running",
        TimerState::Paused => "paused",
        TimerState::AwaitingNext => "awaiting-next",
        TimerState::Recovering => "recovering",
        TimerState::StorageError => "storage-error",
        TimerState::Idle => "idle",
    };
    let state_label = match snap.state {
        TimerState::Running => "em andamento",
        TimerState::AwaitingNext => "concluído",
        TimerState::Paused => "pausado",
        TimerState::Recovering => "recuperação",
        TimerState::StorageError => "erro ao salvar",
        TimerState::Idle => "pronto",
    };
    let current_ms = snap.remaining_ms.unwrap_or(snap.elapsed_ms).max(0);
    let secs = (current_ms + 999) / 1000;
    let time_text = format!("{:02}:{:02}", secs / 60, secs % 60);

    let progress = match (snap.duration_ms, snap.remaining_ms) {
        (Some(total), Some(rem)) if total > 0 => {
            let pct = ((total - rem).max(0) as f64 / total as f64) * 100.0;
            pct.round().clamp(0.0, 100.0) as u8
        }
        _ => 0,
    };

    let action_label = match snap.state {
        TimerState::Running => "pausar".to_string(),
        TimerState::Paused => "retomar".to_string(),
        TimerState::Recovering => "recuperar sessão".to_string(),
        TimerState::StorageError => "tentar salvar novamente".to_string(),
        TimerState::AwaitingNext => format!("iniciar {phase_label}"),
        TimerState::Idle => format!("iniciar {phase_label}"),
    };

    let unread = state.shell.read_snapshot().unread;

    TrayMenuSnapshot {
        phase: phase_str.to_string(),
        phase_label: phase_label.to_string(),
        state: state_str.to_string(),
        state_label: state_label.to_string(),
        time_text,
        progress,
        action_label,
        unread,
        rest,
        running: snap.state == TimerState::Running,
    }
}

fn compute_menu_position(app: &AppHandle, click_physical: Option<(f64, f64)>) -> (f64, f64) {
    let monitor = app
        .available_monitors()
        .ok()
        .and_then(|list| {
            if let Some((px, py)) = click_physical {
                list.into_iter().find(|m| {
                    let pos = m.position();
                    let size = m.size();
                    px >= pos.x as f64
                        && px <= (pos.x + size.width as i32) as f64
                        && py >= pos.y as f64
                        && py <= (pos.y + size.height as i32) as f64
                })
            } else {
                None
            }
        })
        .or_else(|| app.primary_monitor().ok().flatten());

    if let Some(mon) = monitor {
        let scale = mon.scale_factor();
        let lw = mon.size().width as f64 / scale;
        let lh = mon.size().height as f64 / scale;
        let lx = mon.position().x as f64 / scale;
        let ly = mon.position().y as f64 / scale;

        let (raw_x, raw_y) = if let Some((px, py)) = click_physical {
            let cx = px / scale;
            let cy = py / scale;
            let x = cx - MENU_WIDTH + 24.0;
            let y = if cy > ly + lh / 2.0 {
                cy - MENU_HEIGHT - 12.0
            } else {
                cy + 12.0
            };
            (x, y)
        } else {
            (lx + lw - MENU_WIDTH - 14.0, ly + lh - MENU_HEIGHT - 56.0)
        };

        let clamped_x = raw_x.clamp(lx + 10.0, (lx + lw - MENU_WIDTH - 10.0).max(lx + 10.0));
        let clamped_y = raw_y.clamp(ly + 10.0, (ly + lh - MENU_HEIGHT - 10.0).max(ly + 10.0));
        (clamped_x, clamped_y)
    } else {
        (40.0, 40.0)
    }
}

pub fn hide_tray_menu(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(win) = handle.get_webview_window(TRAY_MENU_LABEL) {
            let _ = win.hide();
        }
    });
}

pub fn toggle_tray_menu(app: &AppHandle, click_physical: Option<(f64, f64)>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(state) = handle.try_state::<crate::AppState>() else {
            return;
        };
        if state.shell.is_exiting() {
            return;
        }
        let payload = build_tray_snapshot(&state);
        let (x, y) = compute_menu_position(&handle, click_physical);

        if let Some(win) = handle.get_webview_window(TRAY_MENU_LABEL) {
            if win.is_visible().unwrap_or(false) {
                let _ = win.hide();
                return;
            }
            let _ = win.set_position(LogicalPosition::new(x, y));
            let _ = win.show();
            let _ = win.set_focus();
            let _ = handle.emit("tray:snapshot", &payload);
            return;
        }

        let built = WebviewWindowBuilder::new(
            &handle,
            TRAY_MENU_LABEL,
            WebviewUrl::App("index.html?view=tray".into()),
        )
        .title("Krono Tray")
        .inner_size(MENU_WIDTH, MENU_HEIGHT)
        .position(x, y)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(true)
        .background_color(Color(0x00, 0x00, 0x00, 0xff))
        .build();

        if let Ok(win) = built {
            let _ = win.show();
            let _ = win.set_focus();
            let _ = handle.emit("tray:snapshot", &payload);
        }
    });
}

pub fn emit_tray_snapshot(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(TRAY_MENU_LABEL) {
        if win.is_visible().unwrap_or(false) {
            if let Some(state) = app.try_state::<crate::AppState>() {
                let payload = build_tray_snapshot(&state);
                let _ = app.emit("tray:snapshot", &payload);
            }
        }
    }
}
