use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::window::Color;
use tauri::{AppHandle, Emitter, LogicalPosition, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;

pub const TOAST_LABEL: &str = "krono-toast";
const TOAST_WIDTH: f64 = 368.0;
const TOAST_HEIGHT: f64 = 136.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HudNoticePayload {
    pub notice_id: String,
    pub timer_revision: i64,
    pub session_id: Option<String>,
    pub phase: String,
    pub title: String,
    pub subtitle: String,
    pub action_label: String,
    pub reminder: bool,
}

pub struct HudNoticeState {
    current: Mutex<Option<HudNoticePayload>>,
}

impl Default for HudNoticeState {
    fn default() -> Self {
        Self {
            current: Mutex::new(None),
        }
    }
}

impl HudNoticeState {
    pub fn read(&self) -> Option<HudNoticePayload> {
        self.current.lock().ok().and_then(|g| g.clone())
    }

    pub fn set(&self, payload: HudNoticePayload) {
        if let Ok(mut guard) = self.current.lock() {
            *guard = Some(payload);
        }
    }

    pub fn take(&self, notice_id: &str) -> Option<HudNoticePayload> {
        let mut current = self.current.lock().ok()?;
        if current.as_ref()?.notice_id != notice_id {
            return None;
        }
        current.take()
    }
}

fn toast_position(app: &AppHandle) -> (f64, f64) {
    if let Ok(Some(mon)) = app.primary_monitor() {
        let scale = mon.scale_factor();
        let lw = mon.size().width as f64 / scale;
        let lh = mon.size().height as f64 / scale;
        let lx = mon.position().x as f64 / scale;
        let ly = mon.position().y as f64 / scale;
        (
            lx + (lw - TOAST_WIDTH - 20.0).max(16.0),
            ly + (lh - TOAST_HEIGHT - 64.0).max(16.0),
        )
    } else {
        (40.0, 40.0)
    }
}

fn set_toast_visible(win: &tauri::WebviewWindow, visible: bool) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = win.hwnd() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE};
        // The HUD shares the desktop with the user's editor. Showing it must not activate it.
        unsafe { ShowWindow(hwnd.0, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE }) };
        return;
    }

    let _ = if visible { win.show() } else { win.hide() };
}

fn show_or_create_toast(app: &AppHandle, payload: HudNoticePayload) {
    if app
        .state::<crate::AppState>()
        .hud
        .read()
        .is_none_or(|current| current.notice_id != payload.notice_id)
    {
        return;
    }

    let (x, y) = toast_position(app);

    if let Some(win) = app.get_webview_window(TOAST_LABEL) {
        let _ = win.set_position(LogicalPosition::new(x, y));
        set_toast_visible(&win, true);
        let _ = app.emit("hud:notice", &payload);
        return;
    }

    let built = WebviewWindowBuilder::new(
        app,
        TOAST_LABEL,
        WebviewUrl::App("index.html?view=toast".into()),
    )
    .title("Krono")
    .inner_size(TOAST_WIDTH, TOAST_HEIGHT)
    .position(x, y)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .focused(false)
    .focusable(false)
    .background_color(Color(0x00, 0x00, 0x00, 0xff))
    .build();

    match built {
        Ok(win) => {
            set_toast_visible(&win, true);
            let _ = app.emit("hud:notice", &payload);
        }
        Err(_) => {
            let _ = app
                .notification()
                .builder()
                .title(&payload.title)
                .body(&payload.subtitle)
                .show();
        }
    }
}

pub fn show_hud_notice(app: &AppHandle, payload: HudNoticePayload) -> &'static str {
    if let Some(st) = app.try_state::<crate::AppState>() {
        st.hud.set(payload.clone());
    }
    let handle = app.clone();
    if app
        .run_on_main_thread(move || {
            show_or_create_toast(&handle, payload);
        })
        .is_ok()
    {
        "requested"
    } else {
        "failed"
    }
}

pub fn hide_hud_notice(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if handle.state::<crate::AppState>().hud.read().is_none() {
            if let Some(win) = handle.get_webview_window(TOAST_LABEL) {
                set_toast_visible(&win, false);
            }
        }
    });
}
