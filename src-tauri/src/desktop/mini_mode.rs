use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, WebviewWindow,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MiniState {
    pub active: bool,
    pub pinned: bool,
    pub comfortable: bool,
    pub can_reposition: bool,
    pub corner: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MiniLayout {
    version: u8,
    x: i32,
    y: i32,
    comfortable: bool,
    #[serde(default)]
    corner: Option<String>,
    #[serde(default)]
    size: Option<(f64, f64)>,
}

struct MiniInner {
    state: MiniState,
    normal_bounds: Option<(i32, i32, u32, u32)>,
    was_maximized: bool,
    layout: Option<MiniLayout>,
}

pub struct MiniModeService {
    layout_path: PathBuf,
    inner: Mutex<MiniInner>,
}

impl MiniModeService {
    pub fn new(user_data: PathBuf) -> Self {
        let layout_path = user_data.join("mini-layout.json");
        let loaded = fs::read_to_string(&layout_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<MiniLayout>(&raw).ok())
            .filter(|l| l.version == 1);
        let comfortable = loaded.as_ref().map(|l| l.comfortable).unwrap_or(false);

        Self {
            layout_path,
            inner: Mutex::new(MiniInner {
                state: MiniState {
                    active: false,
                    pinned: false,
                    comfortable,
                    can_reposition: !Self::is_wayland(),
                    corner: loaded.as_ref().and_then(|layout| layout.corner.clone()),
                },
                normal_bounds: None,
                was_maximized: false,
                layout: loaded,
            }),
        }
    }

    fn is_wayland() -> bool {
        #[cfg(target_os = "linux")]
        {
            (std::env::var_os("WAYLAND_DISPLAY").is_some()
                || std::env::var("XDG_SESSION_TYPE")
                    .map(|v| v == "wayland")
                    .unwrap_or(false))
                && std::env::var("KRONO_FORCE_X11").as_deref() != Ok("1")
        }
        #[cfg(not(target_os = "linux"))]
        {
            false
        }
    }

    fn target_dimensions(comfortable: bool) -> (f64, f64) {
        if comfortable {
            (460.0, 320.0)
        } else {
            (380.0, 280.0)
        }
    }

    fn save_layout(&self, inner: &mut MiniInner, window: &WebviewWindow) {
        if !inner.state.active {
            return;
        }
        let pos = window
            .outer_position()
            .unwrap_or(PhysicalPosition::new(80, 80));
        let layout = MiniLayout {
            version: 1,
            x: pos.x,
            y: pos.y,
            comfortable: inner.state.comfortable,
            corner: inner.state.corner.clone(),
            size: window
                .inner_size()
                .ok()
                .zip(window.scale_factor().ok())
                .map(|(size, scale)| (size.width as f64 / scale, size.height as f64 / scale)),
        };
        inner.layout = Some(layout.clone());
        if let Ok(json) = serde_json::to_string(&layout) {
            let _ = fs::write(&self.layout_path, json);
        }
    }

    fn align(window: &WebviewWindow, corner: &str) -> Result<(), String> {
        let monitor = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten())
            .ok_or("MINI_POSITION_UNAVAILABLE")?;
        let work = monitor.work_area();
        let size = window
            .outer_size()
            .map_err(|_| "MINI_POSITION_UNAVAILABLE")?;
        let margin = (12.0 * monitor.scale_factor()).round() as i32;
        let free_x = work.size.width.saturating_sub(size.width) as i32;
        let free_y = work.size.height.saturating_sub(size.height) as i32;
        let offset = |free: i32, far| {
            let pad = margin.min(free / 2);
            if far {
                free - pad
            } else {
                pad
            }
        };
        let target = PhysicalPosition::new(
            work.position.x + offset(free_x, corner.ends_with("right")),
            work.position.y + offset(free_y, corner.starts_with("bottom")),
        );
        if window.outer_position().ok() != Some(target) {
            window
                .set_position(target)
                .map_err(|_| "MINI_POSITION_UNAVAILABLE")?;
        }
        Ok(())
    }

    pub fn align_after_resize(&self, window: &WebviewWindow) {
        if let Ok(inner) = self.inner.try_lock() {
            if inner.state.active && inner.state.pinned {
                if let Some(corner) = inner.state.corner.as_deref() {
                    let _ = Self::align(window, corner);
                }
            }
        }
    }

    pub fn leave_if_active(&self, app: &AppHandle) {
        if let Some(window) = app.get_webview_window("main") {
            let active = self.inner.lock().map(|g| g.state.active).unwrap_or(false);
            if active {
                let _ = self.command(app, &window, "leave");
            }
        }
    }

    pub fn flush(&self, app: &AppHandle) {
        if let Some(window) = app.get_webview_window("main") {
            if let Ok(mut inner) = self.inner.lock() {
                self.save_layout(&mut inner, &window);
            }
        }
    }

    pub fn command(
        &self,
        app: &AppHandle,
        window: &WebviewWindow,
        action: &str,
    ) -> Result<MiniState, String> {
        let mut inner = self.inner.lock().map_err(|_| "MINI_LOCK".to_string())?;

        match action {
            "read" => return Ok(inner.state.clone()),
            "enter" => {
                if !inner.state.active && !window.is_fullscreen().unwrap_or(false) {
                    inner.was_maximized = window.is_maximized().unwrap_or(false);
                    if inner.was_maximized {
                        let _ = window.unmaximize();
                    }
                    let scale = window.scale_factor().unwrap_or(1.0);
                    let pos = window
                        .outer_position()
                        .unwrap_or(PhysicalPosition::new(100, 100));
                    let size = window.inner_size().unwrap_or_default();
                    let logical_w = (size.width as f64 / scale).round().max(800.0) as u32;
                    let logical_h = (size.height as f64 / scale).round().max(640.0) as u32;
                    inner.normal_bounds = Some((pos.x, pos.y, logical_w, logical_h));

                    let _ = window.set_maximizable(false);
                    let _ = window.set_min_size(Some(LogicalSize::new(360.0, 250.0)));
                    let (w, h) = inner
                        .layout
                        .as_ref()
                        .and_then(|layout| layout.size)
                        .unwrap_or_else(|| Self::target_dimensions(inner.state.comfortable));
                    if window.set_size(LogicalSize::new(w, h)).is_err() {
                        let _ = window.set_maximizable(true);
                        let _ = window.set_min_size(Some(LogicalSize::new(800.0, 640.0)));
                        if inner.was_maximized {
                            let _ = window.maximize();
                        }
                        return Err("MINI_RESIZE_UNAVAILABLE".into());
                    }
                    if inner.state.can_reposition {
                        if let Some(ref lay) = inner.layout {
                            let _ = window.set_position(PhysicalPosition::new(lay.x, lay.y));
                        }
                    }
                    inner.state.active = true;
                    inner.state.pinned = false;
                    if inner.state.can_reposition {
                        if let Some(corner) = inner.state.corner.as_deref() {
                            inner.state.pinned = Self::align(window, corner).is_ok()
                                && window.set_always_on_top(true).is_ok();
                            if !inner.state.pinned {
                                inner.state.corner = None;
                            }
                        }
                    }
                    self.save_layout(&mut inner, window);
                }
            }
            "leave" => {
                if inner.state.active {
                    self.save_layout(&mut inner, window);
                    inner.state.active = false;
                    inner.state.pinned = false;
                    let _ = window.set_always_on_top(false);
                    let _ = window.set_maximizable(true);
                    let _ = window.set_min_size(Some(LogicalSize::new(800.0, 640.0)));
                    if let Some((x, y, w, h)) = inner.normal_bounds {
                        let _ = window.set_size(LogicalSize::new(w as f64, h as f64));
                        if !Self::is_wayland() {
                            let _ = window.set_position(PhysicalPosition::new(x, y));
                        }
                    } else {
                        let _ = window.set_size(LogicalSize::new(1280.0, 860.0));
                    }
                    if inner.was_maximized {
                        let _ = window.maximize();
                    }
                }
            }
            "size" => {
                if inner.state.active {
                    let comfortable = !inner.state.comfortable;
                    let (w, h) = Self::target_dimensions(comfortable);
                    window
                        .set_size(LogicalSize::new(w, h))
                        .map_err(|_| "MINI_RESIZE_UNAVAILABLE")?;
                    inner.state.comfortable = comfortable;
                    if let Some(corner) = inner.state.corner.as_deref() {
                        let _ = Self::align(window, corner);
                    }
                    self.save_layout(&mut inner, window);
                }
            }
            "reset-position" => {
                if inner.state.active {
                    if !inner.state.can_reposition {
                        return Err("MINI_POSITION_UNAVAILABLE".into());
                    }
                    let (w, h) = Self::target_dimensions(inner.state.comfortable);
                    {
                        if let Ok(Some(mon)) = window.primary_monitor() {
                            let scale = mon.scale_factor();
                            let msize = mon.size();
                            let mpos = mon.position();
                            let lw = msize.width as f64 / scale;
                            let lh = msize.height as f64 / scale;
                            let cx = (mpos.x as f64 / scale) + (lw - w) / 2.0;
                            let cy = (mpos.y as f64 / scale) + (lh - h) / 2.0;
                            window
                                .set_position(LogicalPosition::new(cx, cy))
                                .map_err(|_| "MINI_POSITION_UNAVAILABLE")?;
                        } else {
                            window.center().map_err(|_| "MINI_POSITION_UNAVAILABLE")?;
                        }
                    }
                    self.save_layout(&mut inner, window);
                }
            }
            "top-left" | "top-right" | "bottom-left" | "bottom-right" => {
                if !inner.state.active || !inner.state.can_reposition {
                    return Err("MINI_POSITION_UNAVAILABLE".into());
                }
                Self::align(window, action)?;
                window
                    .set_always_on_top(true)
                    .map_err(|_| "MINI_PIN_UNAVAILABLE")?;
                inner.state.corner = Some(action.into());
                inner.state.pinned = true;
                self.save_layout(&mut inner, window);
            }
            "floating" => {
                if inner.state.active {
                    window
                        .set_always_on_top(false)
                        .map_err(|_| "MINI_PIN_UNAVAILABLE")?;
                    inner.state.corner = None;
                    inner.state.pinned = false;
                    self.save_layout(&mut inner, window);
                }
            }
            "pin" => {
                if inner.state.active {
                    let pinned = !inner.state.pinned;
                    window
                        .set_always_on_top(pinned)
                        .map_err(|_| "MINI_PIN_UNAVAILABLE")?;
                    inner.state.pinned = pinned;
                }
            }
            _ => return Err("INVALID_MINI_ACTION".to_string()),
        }

        let snapshot = inner.state.clone();
        let _ = app.emit("mini:changed", &snapshot);
        Ok(snapshot)
    }
}
