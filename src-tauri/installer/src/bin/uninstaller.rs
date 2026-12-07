#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use krono_installer::{
    detect_installation, execute_uninstall, is_krono_app_running, protocol_asset_response,
    schedule_temp_cleanup, window_small_icon, window_taskbar_icon, UninstallIpcCmd,
};
use std::env;
use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
#[cfg(windows)]
use tao::platform::windows::WindowBuilderExtWindows;
use tao::window::WindowBuilder;
use wry::{WebContext, WebViewBuilder};

#[derive(Debug)]
enum UiEvent {
    Eval(String),
    Finish(String),
    Drag,
    Minimize,
    Exit,
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let quiet = args.iter().any(|a| a == "--quiet" || a == "/S");

    let mut target_dir: Option<PathBuf> = None;
    let mut relocated = false;
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--from-dir" && i + 1 < args.len() {
            target_dir = Some(PathBuf::from(&args[i + 1]));
            relocated = true;
            i += 1;
        }
        i += 1;
    }

    let current_exe = env::current_exe().unwrap_or_default();
    let detected = detect_installation("0.0.0");
    let resolved_dir = target_dir.unwrap_or_else(|| {
        if let Some(parent) = current_exe.parent() {
            if parent.join("Krono.exe").exists() || parent.join("krono.exe").exists() {
                return parent.to_path_buf();
            }
        }
        PathBuf::from(&detected.install_dir)
    });

    // Se executado de dentro da própria pasta de instalação, copia para %TEMP% e relança
    // para liberar 100% dos arquivos de $INSTDIR imediatamente.
    if !relocated {
        if let Some(exe_parent) = current_exe.parent() {
            if exe_parent
                .to_string_lossy()
                .eq_ignore_ascii_case(&resolved_dir.to_string_lossy())
            {
                let temp_exe =
                    env::temp_dir().join(format!("krono-uninstall-{}.exe", uuid::Uuid::new_v4()));
                if fs::copy(&current_exe, &temp_exe).is_ok() {
                    let mut cmd = Command::new(&temp_exe);
                    cmd.current_dir(env::temp_dir())
                        .arg("--from-dir")
                        .arg(&resolved_dir);
                    if quiet {
                        cmd.arg("--quiet");
                    }
                    if cmd.spawn().is_ok() {
                        return;
                    }
                }
            }
        }
    }

    if quiet {
        let _ = execute_uninstall(&resolved_dir, false);
        if relocated {
            schedule_temp_cleanup(&current_exe, &env::temp_dir().join("krono-noop"));
        }
        return;
    }

    let uninstalling = Arc::new(AtomicBool::new(false));
    let temp_wv2 = env::temp_dir().join(format!("krono-uninst-wv2-{}", std::process::id()));
    let _ = fs::create_dir_all(&temp_wv2);

    let event_loop = EventLoopBuilder::<UiEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let mut wb = WindowBuilder::new()
        .with_title("Desinstalar o Krono")
        .with_inner_size(LogicalSize::new(660.0, 420.0))
        .with_window_icon(window_small_icon())
        .with_resizable(false)
        .with_decorations(false)
        .with_visible(false);
    #[cfg(windows)]
    {
        wb = wb.with_taskbar_icon(window_taskbar_icon());
    }
    let window = wb.build(&event_loop).expect("window");

    if let Some(monitor) = window
        .current_monitor()
        .or_else(|| window.primary_monitor())
    {
        let m_size = monitor.size();
        let w_size = window.outer_size();
        let x = m_size.width.saturating_sub(w_size.width) as i32 / 2 + monitor.position().x;
        let y = m_size.height.saturating_sub(w_size.height) as i32 / 2 + monitor.position().y;
        window.set_outer_position(tao::dpi::PhysicalPosition::new(x, y));
    }

    let mut web_context = WebContext::new(Some(temp_wv2.clone()));
    let dir_for_ipc = resolved_dir.clone();
    let proxy_ipc = proxy.clone();
    let uninstalling_ipc = uninstalling.clone();

    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_background_color((0, 0, 0, 255))
        .with_custom_protocol("krono".to_string(), move |_id, req| {
            protocol_asset_response(req.uri().path(), include_str!("../setup/uninstall.html"))
        })
        .with_url("krono://localhost/")
        .with_ipc_handler(move |req| {
            let cmd = match serde_json::from_str::<UninstallIpcCmd>(req.body()) {
                Ok(c) => c,
                Err(err) => {
                    let res = serde_json::json!({
                        "ok": false,
                        "error": format!("Comando inválido no desinstalador: {err}")
                    });
                    let _ =
                        proxy_ipc.send_event(UiEvent::Eval(format!("window.__onResult({res});")));
                    return;
                }
            };
            match cmd {
                UninstallIpcCmd::Ready => {
                    let state = serde_json::json!({
                        "installDir": dir_for_ipc.to_string_lossy(),
                        "appRunning": is_krono_app_running(),
                    });
                    let _ =
                        proxy_ipc.send_event(UiEvent::Eval(format!("window.__hydrate({state});")));
                }
                UninstallIpcCmd::Drag => {
                    let _ = proxy_ipc.send_event(UiEvent::Drag);
                }
                UninstallIpcCmd::Minimize => {
                    let _ = proxy_ipc.send_event(UiEvent::Minimize);
                }
                UninstallIpcCmd::Close => {
                    let _ = proxy_ipc.send_event(UiEvent::Exit);
                }
                UninstallIpcCmd::Uninstall { delete_data } => {
                    if uninstalling_ipc.swap(true, Ordering::AcqRel) {
                        return;
                    }
                    let dir_clone = dir_for_ipc.clone();
                    let p = proxy_ipc.clone();
                    std::thread::spawn(move || {
                        let outcome = catch_unwind(AssertUnwindSafe(|| {
                            execute_uninstall(&dir_clone, delete_data)
                        }))
                        .unwrap_or_else(|_| Err("Falha inesperada durante a remoção.".to_string()));
                        let res = match outcome {
                            Ok(()) => serde_json::json!({ "ok": true, "deletedData": delete_data }),
                            Err(e) => serde_json::json!({ "ok": false, "error": e }),
                        };
                        let _ = p.send_event(UiEvent::Finish(format!("window.__onResult({res});")));
                    });
                }
            }
        })
        .build(&window)
        .expect("webview");

    window.set_visible(true);

    // Monitora discretamente caso o Krono estivesse aberto
    let proxy_poll = proxy.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(1200));
        let running = is_krono_app_running();
        if proxy_poll
            .send_event(UiEvent::Eval(format!(
                "window.__setRunning && window.__setRunning({running});"
            )))
            .is_err()
        {
            break;
        }
    });

    let cleanup_exe = current_exe.clone();
    let cleanup_wv2 = temp_wv2.clone();

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } if !uninstalling.load(Ordering::Acquire) => {
                if relocated {
                    schedule_temp_cleanup(&cleanup_exe, &cleanup_wv2);
                } else {
                    let _ = fs::remove_dir_all(&cleanup_wv2);
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(ue) => match ue {
                UiEvent::Eval(js) => {
                    let _ = webview.evaluate_script(&js);
                }
                UiEvent::Finish(js) => {
                    uninstalling.store(false, Ordering::Release);
                    let _ = webview.evaluate_script(&js);
                }
                UiEvent::Drag => {
                    let _ = window.drag_window();
                }
                UiEvent::Minimize => {
                    window.set_minimized(true);
                }
                UiEvent::Exit if !uninstalling.load(Ordering::Acquire) => {
                    if relocated {
                        schedule_temp_cleanup(&cleanup_exe, &cleanup_wv2);
                    } else {
                        let _ = fs::remove_dir_all(&cleanup_wv2);
                    }
                    *control_flow = ControlFlow::Exit;
                }
                UiEvent::Exit => {}
            },
            _ => {}
        }
    });
}
