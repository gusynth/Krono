use std::env;
use std::path::PathBuf;

fn main() {
    println!("cargo:rerun-if-changed=.generated-payload/krono.exe.zz");
    println!("cargo:rerun-if-changed=.generated-payload/uninstaller.exe.zz");
    println!("cargo:rerun-if-changed=.generated-payload/meta.json");
    println!("cargo:rerun-if-changed=../icons/icon.ico");

    #[cfg(windows)]
    {
        let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
        let icon_path = manifest_dir.join("../icons/icon.ico");
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon(icon_path.to_str().expect("valid icon path"));
        res.set("ProductName", "Krono");
        res.set("CompanyName", "gusynth");
        res.set("FileDescription", "Instalador do Krono");
        res.compile()
            .expect("Falha ao incorporar icone Windows no executavel");
    }
}
