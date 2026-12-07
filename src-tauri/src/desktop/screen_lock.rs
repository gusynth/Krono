use tauri::{AppHandle, Manager};

fn on_locked(app: &AppHandle) {
    if let Some(state) = app.try_state::<crate::AppState>() {
        if !state.shell.is_exiting() && state.shell.preferences().pause_on_lock {
            if let Some((before, after)) = state.timer.pause_for_screen_lock() {
                crate::publish_timer_transition(app, &state, &before, &after);
            }
        }
    }
}

fn set_available(app: &AppHandle, available: bool) {
    if let Some(state) = app.try_state::<crate::AppState>() {
        state.shell.set_screen_lock_available(app, available);
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn listen(app: &AppHandle) {
    use windows_sys::Win32::System::RemoteDesktop::{
        WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
    };
    use windows_sys::Win32::UI::Shell::{RemoveWindowSubclass, SetWindowSubclass};

    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let app_ptr = Box::into_raw(Box::new(app.clone()));
    let hwnd = hwnd.0;
    // Setup and the subclass callback run on the window's owning thread.
    unsafe {
        if SetWindowSubclass(hwnd, Some(window_event), 1, app_ptr as usize) == 0 {
            drop(Box::from_raw(app_ptr));
            return;
        }
        if WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) == 0 {
            RemoveWindowSubclass(hwnd, Some(window_event), 1);
            drop(Box::from_raw(app_ptr));
            return;
        }
    }
    set_available(app, true);
}

#[cfg(target_os = "windows")]
unsafe extern "system" fn window_event(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wparam: usize,
    lparam: isize,
    subclass: usize,
    data: usize,
) -> isize {
    use windows_sys::Win32::System::RemoteDesktop::WTSUnRegisterSessionNotification;
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        WM_NCDESTROY, WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK,
    };

    let ptr = data as *mut AppHandle;
    if msg == WM_WTSSESSION_CHANGE && wparam == WTS_SESSION_LOCK as usize {
        let app = (*ptr).clone();
        tauri::async_runtime::spawn(async move { on_locked(&app) });
    } else if msg == WM_NCDESTROY {
        WTSUnRegisterSessionNotification(hwnd);
        RemoveWindowSubclass(hwnd, Some(window_event), subclass);
        drop(Box::from_raw(ptr));
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

#[cfg(target_os = "linux")]
pub(crate) fn listen(app: &AppHandle) {
    use gio::glib::{
        self,
        variant::{ObjectPath, ToVariant},
        Variant,
    };
    use std::collections::HashMap;

    const LOGIN: &str = "org.freedesktop.login1";
    const SESSION: &str = "org.freedesktop.login1.Session";

    let app = app.clone();
    glib::MainContext::default().spawn_local(async move {
        let Ok(bus) = gio::bus_get_future(gio::BusType::System).await else {
            return;
        };
        let get_session = |method: &str, args: &Variant| {
            bus.call_future(
                Some(LOGIN),
                "/org/freedesktop/login1",
                "org.freedesktop.login1.Manager",
                method,
                Some(args),
                None,
                gio::DBusCallFlags::NONE,
                2500,
            )
        };
        let pid = (std::process::id(),).to_variant();
        let mut session = get_session("GetSessionByPID", &pid).await;
        if session.is_err() {
            if let Ok(id) = std::env::var("XDG_SESSION_ID") {
                session = get_session("GetSession", &(id,).to_variant()).await;
            }
        }
        let Some((path,)) = session.ok().and_then(|value| value.get::<(ObjectPath,)>()) else {
            return;
        };
        let listener_app = app.clone();
        let subscription = bus.signal_subscribe(
            Some(LOGIN),
            Some("org.freedesktop.DBus.Properties"),
            Some("PropertiesChanged"),
            Some(&path),
            Some(SESSION),
            gio::DBusSignalFlags::NONE,
            move |_, _, _, _, _, parameters| {
                if let Some((_, changes, _)) =
                    parameters.get::<(String, HashMap<String, Variant>, Vec<String>)>()
                {
                    if changes.get("LockedHint").and_then(Variant::get::<bool>) == Some(true) {
                        let app = listener_app.clone();
                        tauri::async_runtime::spawn(async move { on_locked(&app) });
                    }
                }
            },
        );
        let supported = bus
            .call_future(
                Some(LOGIN),
                &path,
                "org.freedesktop.DBus.Properties",
                "Get",
                Some(&(SESSION, "LockedHint").to_variant()),
                None,
                gio::DBusCallFlags::NONE,
                2500,
            )
            .await
            .is_ok();
        if supported {
            // Keep the shared connection alive for the lifetime of the GTK thread.
            thread_local! {
                static LISTENER: std::cell::RefCell<Option<gio::DBusConnection>> =
                    const { std::cell::RefCell::new(None) };
            }
            LISTENER.with(|slot| *slot.borrow_mut() = Some(bus));
        } else {
            bus.signal_unsubscribe(subscription);
        }
        set_available(&app, supported);
    });
}

#[cfg(not(any(target_os = "linux", target_os = "windows")))]
pub(crate) fn listen(_app: &AppHandle) {}
