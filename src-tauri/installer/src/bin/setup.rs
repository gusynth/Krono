#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use krono_installer::{
    classify_version, detect_installation, execute_install, execute_uninstall, is_krono_app_running,
    launch_krono_detached, list_install_folders, normalize_destination, protocol_asset_response,
    window_small_icon, window_taskbar_icon, DetectedInstall, InstallMode, PayloadMeta, SetupIpcCmd,
};
use std::env;
use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
#[cfg(windows)]
use tao::platform::windows::WindowBuilderExtWindows;
use tao::window::WindowBuilder;
use wry::{WebContext, WebViewBuilder};

static APP_COMPRESSED: &[u8] = include_bytes!("../../.generated-payload/krono.exe.zz");
static UNINST_COMPRESSED: &[u8] = include_bytes!("../../.generated-payload/uninstaller.exe.zz");
static META_JSON: &str = include_str!("../../.generated-payload/meta.json");

#[derive(Debug)]
enum UiEvent {
    Eval(String),
    Finish(String),
    Drag,
    Minimize,
    Exit,
}

fn hydrate_script(detected: &DetectedInstall, candidate_version: &str) -> String {
    let state = serde_json::json!({
        "mode": detected.mode,
        "candidateVersion": candidate_version,
        "installedVersion": detected.installed_version,
        "installDir": detected.install_dir,
        "appRunning": is_krono_app_running(),
    });
    format!("window.__hydrate({state});")
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut simulated_installed: Option<String> = None;
    let mut idx = 1;
    while idx < args.len() {
        if args[idx] == "--simulate-installed" && idx + 1 < args.len() {
            simulated_installed = Some(args[idx + 1].clone());
            idx += 1;
        }
        idx += 1;
    }

    let meta: PayloadMeta = serde_json::from_str(META_JSON).unwrap_or(PayloadMeta {
        version: env!("CARGO_PKG_VERSION").to_string(),
        app_sha256: String::new(),
        uninstall_sha256: String::new(),
        estimated_size_kb: 12_000,
    });

    let simulating = simulated_installed.is_some();
    let detected: DetectedInstall = if let Some(sim) = simulated_installed {
        let ver_opt = if sim == "none" { None } else { Some(sim) };
        let mode = classify_version(ver_opt.as_deref(), &meta.version);
        DetectedInstall {
            installed_version: ver_opt,
            install_dir: krono_installer::default_install_dir()
                .to_string_lossy()
                .to_string(),
            mode,
            superseded_nsis_keys: Vec::new(),
            machine_wide: false,
        }
    } else {
        detect_installation(&meta.version)
    };

    let installed_exe_holder: Arc<Mutex<Option<PathBuf>>> = Arc::new(Mutex::new(None));
    let installing = Arc::new(AtomicBool::new(false));
    let temp_wv2 = env::temp_dir().join(format!("krono-setup-wv2-{}", std::process::id()));
    let _ = fs::create_dir_all(&temp_wv2);

    let event_loop = EventLoopBuilder::<UiEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let mut wb = WindowBuilder::new()
        .with_title("Instalador do Krono")
        .with_inner_size(LogicalSize::new(760.0, 520.0))
        .with_window_icon(window_small_icon())
        .with_resizable(false)
        .with_decorations(false)
        .with_visible(false);
    #[cfg(windows)]
    {
        wb = wb.with_taskbar_icon(window_taskbar_icon());
    }
    let window = wb.build(&event_loop).expect("setup window");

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
    let proxy_ipc = proxy.clone();
    let meta_ipc = meta.clone();
    let detected_ipc = Mutex::new(detected);
    let exe_holder_ipc = installed_exe_holder.clone();
    let installing_ipc = installing.clone();

    let webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_background_color((0, 0, 0, 255))
        .with_custom_protocol("krono".to_string(), move |_id, req| {
            protocol_asset_response(req.uri().path(), include_str!("../setup/index.html"))
        })
        .with_url("krono://localhost/")
        .with_ipc_handler(move |req| {
            let cmd = match serde_json::from_str::<SetupIpcCmd>(req.body()) {
                Ok(c) => c,
                Err(err) => {
                    let res = serde_json::json!({
                        "ok": false,
                        "error": format!("Comando inválido no instalador: {err}")
                    });
                    let _ = proxy_ipc.send_event(UiEvent::Eval(format!("window.__onFinish({res});")));
                    return;
                }
            };
            match cmd {
                SetupIpcCmd::Ready => {
                    if let Ok(mut current) = detected_ipc.lock() {
                        if !simulating {
                            *current = detect_installation(&meta_ipc.version);
                        }
                        let _ = proxy_ipc.send_event(UiEvent::Eval(hydrate_script(&current, &meta_ipc.version)));
                    }
                }
                SetupIpcCmd::Drag => {
                    let _ = proxy_ipc.send_event(UiEvent::Drag);
                }
                SetupIpcCmd::Minimize => {
                    let _ = proxy_ipc.send_event(UiEvent::Minimize);
                }
                SetupIpcCmd::Close => {
                    let _ = proxy_ipc.send_event(UiEvent::Exit);
                }
                SetupIpcCmd::ListFolders { path, request_id } => {
                    let p = proxy_ipc.clone();
                    std::thread::spawn(move || {
                        let path = path.as_deref().map(Path::new);
                        let result = match list_install_folders(path) {
                            Ok(listing) => serde_json::json!({ "ok": true, "listing": listing }),
                            Err(error) => serde_json::json!({ "ok": false, "error": error }),
                        };
                        let _ = p.send_event(UiEvent::Eval(format!(
                            "window.__onFolders({request_id}, {result});"
                        )));
                    });
                }
                SetupIpcCmd::BrowseFolder { current_dir } => {
                    let p = proxy_ipc.clone();
                    std::thread::spawn(move || {
                        let start = PathBuf::from(&current_dir);
                        let mut dlg = rfd::FileDialog::new().set_title("Escolher pasta para o Krono");
                        if let Some(parent) = start.parent() {
                            if parent.exists() {
                                dlg = dlg.set_directory(parent);
                            }
                        }
                        if let Some(chosen) = dlg.pick_folder() {
                            let norm = normalize_destination(&chosen);
                            let js_dir = serde_json::to_string(&norm.to_string_lossy()).unwrap_or_default();
                            let _ = p.send_event(UiEvent::Eval(format!("window.__setDir({js_dir});")));
                        }
                    });
                }
                SetupIpcCmd::Install {
                    destination,
                    desktop_shortcut,
                    downgrade_ack,
                } => {
                    if simulating {
                        let _ = proxy_ipc.send_event(UiEvent::Eval(
                            "window.__onFinish({ok:false,error:'Modo de simulação. Nenhum arquivo foi alterado.'});".to_string(),
                        ));
                        return;
                    }
                    let detected = {
                        let Ok(mut shown) = detected_ipc.lock() else { return };
                        let now = detect_installation(&meta_ipc.version);
                        if shown.mode != now.mode
                            || shown.installed_version != now.installed_version
                            || shown.install_dir != now.install_dir
                        {
                            *shown = now;
                            let mut js = hydrate_script(&shown, &meta_ipc.version);
                            js.push_str("window.__onFinish({ok:false,error:'A instalação existente mudou. Confira a versão e tente novamente.'});");
                            let _ = proxy_ipc.send_event(UiEvent::Eval(js));
                            return;
                        }
                        now
                    };
                    let mode = detected.mode;
                    if matches!(mode, InstallMode::Downgrade | InstallMode::Unknown) && !downgrade_ack {
                        let _ = proxy_ipc.send_event(UiEvent::Eval(
                            "window.__onFinish({ok:false,error:'Confirme a versão antes de prosseguir.'});".to_string(),
                        ));
                        return;
                    }
                    let dest_path = if mode == InstallMode::Fresh {
                        normalize_destination(Path::new(&destination))
                    } else {
                        PathBuf::from(&detected.install_dir)
                    };
                    let p = proxy_ipc.clone();
                    let m = meta_ipc.clone();
                    if installing_ipc.swap(true, Ordering::AcqRel) {
                        return;
                    }
                    let superseded_nsis_keys = detected.superseded_nsis_keys;
                    let holder = exe_holder_ipc.clone();
                    let is_fresh = mode == InstallMode::Fresh;

                    std::thread::spawn(move || {
                        let outcome = catch_unwind(AssertUnwindSafe(|| {
                            execute_install(
                                &dest_path,
                                &m,
                                APP_COMPRESSED,
                                UNINST_COMPRESSED,
                                desktop_shortcut,
                                is_fresh,
                                &superseded_nsis_keys,
                                |step| {
                                    if let Ok(stage) = serde_json::to_string(&step) {
                                        let _ = p.send_event(UiEvent::Eval(format!(
                                            "window.__onProgress({stage});"
                                        )));
                                    }
                                },
                            )
                        }))
                        .unwrap_or_else(|_| Err("Falha inesperada durante a extração.".to_string()));
                        match outcome {
                            Ok(exe_path) => {
                                if let Ok(mut guard) = holder.lock() {
                                    *guard = Some(exe_path);
                                }
                                let res = serde_json::json!({ "ok": true });
                                let _ = p.send_event(UiEvent::Finish(format!(
                                    "window.__onFinish({res});"
                                )));
                            }
                            Err(err) => {
                                let res = serde_json::json!({ "ok": false, "error": err });
                                let _ = p.send_event(UiEvent::Finish(format!(
                                    "window.__onFinish({res});"
                                )));
                            }
                        }
                    });
                }
                SetupIpcCmd::Uninstall { delete_data } => {
                    if simulating {
                        let _ = proxy_ipc.send_event(UiEvent::Eval(
                            "window.__onUninstallFinish({ok:false,error:'modo de simulação. nenhum arquivo foi alterado.'});".to_string(),
                        ));
                        return;
                    }
                    let detected = {
                        let Ok(mut shown) = detected_ipc.lock() else { return };
                        let now = detect_installation(&meta_ipc.version);
                        *shown = now.clone();
                        now
                    };
                    if detected.mode == InstallMode::Fresh {
                        let _ = proxy_ipc.send_event(UiEvent::Eval(
                            "window.__onUninstallFinish({ok:false,error:'nenhuma instalação do krono encontrada para remover.'});".to_string(),
                        ));
                        return;
                    }
                    if installing_ipc.swap(true, Ordering::AcqRel) {
                        return;
                    }
                    let target_dir = PathBuf::from(&detected.install_dir);
                    let p = proxy_ipc.clone();
                    std::thread::spawn(move || {
                        let outcome = catch_unwind(AssertUnwindSafe(|| {
                            execute_uninstall(&target_dir, delete_data)
                        }))
                        .unwrap_or_else(|_| Err("falha inesperada ao desinstalar.".to_string()));
                        match outcome {
                            Ok(()) => {
                                let res = serde_json::json!({ "ok": true, "deletedData": delete_data });
                                let _ = p.send_event(UiEvent::Finish(format!(
                                    "window.__onUninstallFinish({res});"
                                )));
                            }
                            Err(err) => {
                                let res = serde_json::json!({ "ok": false, "error": err });
                                let _ = p.send_event(UiEvent::Finish(format!(
                                    "window.__onUninstallFinish({res});"
                                )));
                            }
                        }
                    });
                }
                SetupIpcCmd::LaunchAndExit => {
                    if installing_ipc.load(Ordering::Acquire) {
                        return;
                    }
                    if let Ok(guard) = exe_holder_ipc.lock() {
                        if let Some(ref exe) = *guard {
                            launch_krono_detached(exe);
                        }
                    }
                    let _ = proxy_ipc.send_event(UiEvent::Exit);
                }
            }
        })
        .build(&window)
        .expect("setup webview");

    window.set_visible(true);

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

    let cleanup_wv2 = temp_wv2.clone();
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } if !installing.load(Ordering::Acquire) => {
                let _ = fs::remove_dir_all(&cleanup_wv2);
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(ue) => match ue {
                UiEvent::Eval(js) => {
                    let _ = webview.evaluate_script(&js);
                }
                UiEvent::Finish(js) => {
                    installing.store(false, Ordering::Release);
                    let _ = webview.evaluate_script(&js);
                }
                UiEvent::Drag => {
                    let _ = window.drag_window();
                }
                UiEvent::Minimize => {
                    window.set_minimized(true);
                }
                UiEvent::Exit if !installing.load(Ordering::Acquire) => {
                    let _ = fs::remove_dir_all(&cleanup_wv2);
                    *control_flow = ControlFlow::Exit;
                }
                UiEvent::Exit => {}
            },
            _ => {}
        }
    });
}
