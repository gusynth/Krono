#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    {
        // Suporte a sessões Wayland e X11 durante o uso no Linux.
        if std::env::var_os("GDK_BACKEND").is_none() {
            std::env::set_var("GDK_BACKEND", "wayland,x11");
        }
        // Proteção contra tela branca do WebKitGTK 4.1 em placas NVIDIA proprietárias sob Wayland,
        // preservando aceleração total DMA-BUF em AMD Radeon / Intel Mesa.
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none()
            && std::env::var_os("WAYLAND_DISPLAY").is_some()
            && std::path::Path::new("/sys/module/nvidia_drm").exists()
        {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }
    krono_lib::run()
}
