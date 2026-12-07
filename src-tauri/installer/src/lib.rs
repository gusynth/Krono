use flate2::read::ZlibDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;

pub const CANONICAL_UNINSTALL_SUBKEY: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Uninstall\com.krono.desktop";
pub const UNINSTALL_PARENT_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
pub const AUMID_SUBKEY: &str = r"Software\Classes\AppUserModelId\com.krono.desktop";
pub const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

pub static ICON_32_PNG: &[u8] = include_bytes!("../../icons/32x32.png");
pub static ICON_256_PNG: &[u8] = include_bytes!("../../icons/128x128@2x.png");

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "cmd", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum SetupIpcCmd {
    Ready,
    Drag,
    Minimize,
    Close,
    BrowseFolder {
        current_dir: String,
    },
    ListFolders {
        path: Option<String>,
        request_id: u32,
    },
    Install {
        destination: String,
        desktop_shortcut: bool,
        downgrade_ack: bool,
    },
    Uninstall {
        delete_data: bool,
    },
    LaunchAndExit,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "cmd", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum UninstallIpcCmd {
    Ready,
    Drag,
    Minimize,
    Close,
    Uninstall { delete_data: bool },
}

pub fn decode_png_icon(png_bytes: &[u8]) -> Option<tao::window::Icon> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    let bytes = &buf[..info.buffer_size()];
    let rgba = match info.color_type {
        png::ColorType::Rgba => bytes.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in bytes.chunks_exact(3) {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in bytes.chunks_exact(2) {
                out.extend_from_slice(&[chunk[0], chunk[0], chunk[0], chunk[1]]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for &g in bytes {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        png::ColorType::Indexed => return None,
    };
    tao::window::Icon::from_rgba(rgba, info.width, info.height).ok()
}

pub fn window_small_icon() -> Option<tao::window::Icon> {
    decode_png_icon(ICON_32_PNG)
}

pub fn window_taskbar_icon() -> Option<tao::window::Icon> {
    decode_png_icon(ICON_256_PNG)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum InstallMode {
    Fresh,
    Update,
    Reinstall,
    Downgrade,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedInstall {
    pub installed_version: Option<String>,
    pub install_dir: String,
    pub mode: InstallMode,
    pub superseded_nsis_keys: Vec<String>,
    pub machine_wide: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PayloadMeta {
    pub version: String,
    pub app_sha256: String,
    pub uninstall_sha256: String,
    pub estimated_size_kb: u32,
}

pub fn parse_semver(raw: &str) -> Option<(u32, u32, u32)> {
    let clean = raw.trim().trim_start_matches('v').trim_start_matches('V');
    let core = clean.split(['-', '+']).next()?;
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let major = parts[0].parse::<u32>().ok()?;
    let minor = parts[1].parse::<u32>().ok()?;
    let patch = parts[2].parse::<u32>().ok()?;
    Some((major, minor, patch))
}

pub fn classify_version(installed: Option<&str>, candidate: &str) -> InstallMode {
    let Some(inst_raw) = installed.map(str::trim).filter(|s| !s.is_empty()) else {
        return InstallMode::Fresh;
    };
    let Some(cand) = parse_semver(candidate) else {
        return InstallMode::Reinstall;
    };
    let Some(inst) = parse_semver(inst_raw) else {
        return InstallMode::Unknown;
    };
    if inst < cand {
        InstallMode::Update
    } else if inst > cand {
        InstallMode::Downgrade
    } else {
        InstallMode::Reinstall
    }
}

pub fn default_install_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from(r"C:\Users\Public\AppData\Local"))
        .join("Programs")
        .join("Krono")
}

pub fn normalize_destination(selected: &Path) -> PathBuf {
    let cleaned = selected.to_path_buf();
    let ends_with_krono = cleaned
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("Krono"))
        .unwrap_or(false);
    if ends_with_krono {
        cleaned
    } else {
        cleaned.join("Krono")
    }
}

#[derive(Serialize)]
pub struct FolderEntry {
    name: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderListing {
    path: Option<String>,
    parent: Option<String>,
    target: Option<String>,
    entries: Vec<FolderEntry>,
}

pub fn list_install_folders(path: Option<&Path>) -> Result<FolderListing, String> {
    let Some(path) = path else {
        #[cfg(windows)]
        let entries = {
            use windows_sys::Win32::Storage::FileSystem::GetLogicalDrives;
            let drives = unsafe { GetLogicalDrives() };
            if drives == 0 {
                return Err("Não foi possível listar as unidades do Windows.".to_string());
            }
            (0..26)
                .filter(|index| drives & (1 << index) != 0)
                .map(|index| {
                    let name = format!("{}:", (b'A' + index) as char);
                    FolderEntry {
                        path: format!("{name}\\"),
                        name,
                    }
                })
                .collect()
        };
        #[cfg(not(windows))]
        let entries = vec![];
        return Ok(FolderListing {
            path: None,
            parent: None,
            target: None,
            entries,
        });
    };
    let label = path.to_string_lossy();
    if !path.is_absolute()
        || label.starts_with(r"\\")
        || path
            .components()
            .any(|part| part == std::path::Component::ParentDir)
    {
        return Err("Escolha uma pasta em uma unidade local.".to_string());
    }

    let mut entries = fs::read_dir(path)
        .map_err(|err| format!("Não foi possível abrir esta pasta: {err}"))?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| FolderEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: entry.path().to_string_lossy().into_owned(),
        })
        .collect::<Vec<_>>();
    entries.sort_by_cached_key(|entry| entry.name.to_lowercase());

    let target = normalize_destination(path);
    Ok(FolderListing {
        path: Some(label.into_owned()),
        parent: path
            .parent()
            .map(|parent| parent.to_string_lossy().into_owned()),
        target: is_safe_install_dir(&target).then(|| target.to_string_lossy().into_owned()),
        entries,
    })
}

pub fn is_safe_install_dir(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty()
        || raw.contains(['"', '\r', '\n', '\0'])
        || raw.starts_with(r"\\")
        || !path.is_absolute()
        || path
            .components()
            .any(|part| part == std::path::Component::ParentDir)
    {
        return false;
    }
    let Some(parent) = path.parent() else {
        return false;
    };
    if parent.as_os_str().is_empty() || parent.parent().is_none() {
        // Recusa instalar direto na raiz do disco como C:\Krono? Não, C:\Krono tem parent="C:\" cujo parent() é None,
        // mas C:\Apps\Krono tem parent.parent(). Vamos recusar apenas a própria raiz "C:\" e pastas de sistema/dados!
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if name.trim().is_empty() {
        return false;
    }

    let lower = raw.replace('/', "\\").to_lowercase();
    let trimmed = lower.trim_end_matches('\\');

    // Protege os diretórios de banco de dados SQLite do usuário (Roaming\krono e com.krono.desktop),
    // permitindo Local\Krono (padrão Tauri NSIS) e Local\Programs\Krono!
    if let Some(roaming) = dirs::data_dir() {
        for protected in ["com.krono.desktop", "krono"] {
            let p = roaming
                .join(protected)
                .to_string_lossy()
                .replace('/', "\\")
                .to_lowercase();
            if trimmed == p.trim_end_matches('\\') {
                return false;
            }
        }
    }
    if let Some(local) = dirs::data_local_dir() {
        let p = local
            .join("com.krono.desktop")
            .to_string_lossy()
            .replace('/', "\\")
            .to_lowercase();
        if trimmed == p.trim_end_matches('\\') {
            return false;
        }
    }

    if trimmed.ends_with(":\\windows") || trimmed.ends_with(":\\system32") {
        return false;
    }

    // Rejeita symlinks/junctions (ReparsePoint = 0x400)
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        let mut cursor = Some(path);
        while let Some(cur) = cursor {
            if let Ok(meta) = fs::symlink_metadata(cur) {
                if (meta.file_attributes() & 0x400) != 0 {
                    return false;
                }
            }
            cursor = cur.parent();
        }
    }

    true
}

fn infer_dir_from_command(cmd_or_icon: &str) -> Option<PathBuf> {
    let trimmed = cmd_or_icon.trim();
    if trimmed.is_empty() {
        return None;
    }
    let exe_part = if let Some(rest) = trimmed.strip_prefix('"') {
        rest.split('"').next()?
    } else {
        trimmed.split(',').next()?.split_whitespace().next()?
    };
    let p = Path::new(exe_part.trim());
    let dir = p.parent()?;
    if dir.as_os_str().is_empty() {
        None
    } else {
        Some(dir.to_path_buf())
    }
}

#[cfg(windows)]
pub fn detect_installation(candidate_version: &str) -> DetectedInstall {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    struct CandidateEntry {
        sub_name: String,
        is_canonical: bool,
        is_machine: bool,
        version: String,
        dir: PathBuf,
        exe_exists: bool,
    }

    let mut entries: Vec<CandidateEntry> = Vec::new();

    for (hive, is_machine) in [(HKEY_CURRENT_USER, false), (HKEY_LOCAL_MACHINE, true)] {
        let root = RegKey::predef(hive);
        let Ok(uninst_parent) = root.open_subkey_with_flags(UNINSTALL_PARENT_KEY, KEY_READ) else {
            continue;
        };

        for sub_res in uninst_parent.enum_keys() {
            let Ok(sub_name) = sub_res else { continue };
            let Ok(sub) = uninst_parent.open_subkey_with_flags(&sub_name, KEY_READ) else {
                continue;
            };

            let display_name: String = sub.get_value("DisplayName").unwrap_or_default();
            let dn_trim = display_name.trim();
            let dn_lower = dn_trim.to_lowercase();
            let uninst_str: String = sub.get_value("UninstallString").unwrap_or_default();
            let is_canonical = sub_name.eq_ignore_ascii_case("com.krono.desktop");
            let is_tauri_nsis = sub_name.eq_ignore_ascii_case("Krono")
                && dn_lower == "krono"
                && uninst_str.to_ascii_lowercase().contains("uninstall.exe");
            if !is_canonical && !is_tauri_nsis {
                continue;
            }

            let ver: String = sub.get_value("DisplayVersion").unwrap_or_default();
            let loc: String = sub.get_value("InstallLocation").unwrap_or_default();
            let icon: String = sub.get_value("DisplayIcon").unwrap_or_default();

            let loc_clean = loc.trim().trim_matches('"').trim();
            let resolved_dir = if !loc_clean.is_empty() {
                Some(PathBuf::from(loc_clean))
            } else {
                infer_dir_from_command(&icon).or_else(|| infer_dir_from_command(&uninst_str))
            };

            let Some(dir) = resolved_dir else { continue };
            let exe_exists = dir.join("Krono.exe").exists() || dir.join("krono.exe").exists();

            entries.push(CandidateEntry {
                sub_name,
                is_canonical,
                is_machine,
                version: ver.trim().to_string(),
                dir,
                exe_exists,
            });
        }
    }

    // Prioriza entradas cujo executável existe no disco, depois canônica, depois maior SemVer!
    entries.sort_by(|a, b| {
        a.exe_exists
            .cmp(&b.exe_exists)
            .then_with(|| {
                parse_semver(&a.version)
                    .is_some()
                    .cmp(&parse_semver(&b.version).is_some())
            })
            .then_with(|| a.is_canonical.cmp(&b.is_canonical))
            .then_with(|| parse_semver(&a.version).cmp(&parse_semver(&b.version)))
    });

    if let Some(best) = entries.last() {
        if best.exe_exists {
            let best_dir_norm = best
                .dir
                .to_string_lossy()
                .trim_end_matches(['\\', '/'])
                .to_lowercase();
            // Remove apenas chaves NSIS duplicadas que apontam para a MESMA pasta sendo atualizada!
            let superseded_nsis_keys: Vec<String> = entries
                .iter()
                .filter(|e| {
                    !e.is_machine
                        && !e.is_canonical
                        && e.dir
                            .to_string_lossy()
                            .trim_end_matches(['\\', '/'])
                            .to_lowercase()
                            == best_dir_norm
                })
                .map(|e| e.sub_name.clone())
                .collect();

            let install_dir = best.dir.to_string_lossy().to_string();
            let mode = if best.version.is_empty() {
                InstallMode::Unknown
            } else {
                classify_version(Some(&best.version), candidate_version)
            };
            return DetectedInstall {
                installed_version: Some(best.version.clone()),
                install_dir,
                mode,
                superseded_nsis_keys,
                machine_wide: best.is_machine,
            };
        }
    }

    let dir = default_install_dir();
    let mode = if dir.join("Krono.exe").is_file() {
        InstallMode::Unknown
    } else {
        InstallMode::Fresh
    };
    DetectedInstall {
        installed_version: None,
        install_dir: dir.to_string_lossy().into_owned(),
        mode,
        superseded_nsis_keys: Vec::new(),
        machine_wide: false,
    }
}

#[cfg(not(windows))]
pub fn detect_installation(candidate_version: &str) -> DetectedInstall {
    DetectedInstall {
        installed_version: None,
        install_dir: default_install_dir().to_string_lossy().to_string(),
        mode: classify_version(None, candidate_version),
        superseded_nsis_keys: Vec::new(),
        machine_wide: false,
    }
}

#[cfg(windows)]
pub fn is_krono_app_running() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() {
            return false;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let my_pid = std::process::id();
        let mut running = false;

        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                if entry.th32ProcessID != my_pid {
                    let len = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_lowercase();
                    if name == "krono.exe" {
                        running = true;
                        break;
                    }
                }
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
        running
    }
}

#[cfg(not(windows))]
pub fn is_krono_app_running() -> bool {
    false
}

pub fn decompress_verified(compressed: &[u8], expected_sha256: &str) -> Result<Vec<u8>, String> {
    let mut decoder = ZlibDecoder::new(compressed);
    let mut out = Vec::new();
    decoder
        .read_to_end(&mut out)
        .map_err(|e| format!("Falha ao descompactar pacote interno: {e}"))?;

    let mut hasher = Sha256::new();
    hasher.update(&out);
    let actual = hex::encode(hasher.finalize());
    if !actual.eq_ignore_ascii_case(expected_sha256.trim()) {
        return Err("Falha na verificação de integridade SHA-256 do pacote.".to_string());
    }
    Ok(out)
}

fn write_atomic_file(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = dest.with_extension("krono_new");
    {
        let mut f = File::create(&tmp)
            .map_err(|e| format!("Não foi possível gravar em {}: {e}", dest.display()))?;
        f.write_all(bytes)
            .map_err(|e| format!("Erro de escrita em {}: {e}", dest.display()))?;
        f.sync_all()
            .map_err(|e| format!("Erro ao sincronizar {}: {e}", dest.display()))?;
    }
    fs::rename(&tmp, dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!(
            "Não foi possível substituir {} (verifique se o Krono está fechado): {e}",
            dest.display()
        )
    })
}

#[cfg(windows)]
fn create_windows_shortcut(
    lnk_path: &Path,
    target_exe: &Path,
    work_dir: &Path,
) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    if let Some(parent) = lnk_path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let script = r#"
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($env:KRONO_LNK)
$s.TargetPath = $env:KRONO_EXE
$s.WorkingDirectory = $env:KRONO_WORKDIR
$s.IconLocation = "$($env:KRONO_EXE),0"
$s.Description = "Krono — Foco, hábitos e estudos"
$s.Save()
"#;

    let status = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .env("KRONO_LNK", lnk_path)
        .env("KRONO_EXE", target_exe)
        .env("KRONO_WORKDIR", work_dir)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Falha ao criar atalho: {e}"))?;

    if status.success() {
        Ok(())
    } else {
        Err("Não foi possível registrar o atalho do Windows.".to_string())
    }
}

#[cfg(not(windows))]
fn create_windows_shortcut(
    _lnk_path: &Path,
    _target_exe: &Path,
    _work_dir: &Path,
) -> Result<(), String> {
    Ok(())
}

fn start_menu_shortcut_path() -> Option<PathBuf> {
    dirs::data_dir().map(|roaming| {
        roaming
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Krono.lnk")
    })
}

fn nsis_start_menu_folder() -> Option<PathBuf> {
    dirs::data_dir().map(|roaming| {
        roaming
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Krono")
    })
}

fn desktop_shortcut_path() -> Option<PathBuf> {
    dirs::desktop_dir().map(|d| d.join("Krono.lnk"))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InstallStage {
    Verify,
    Copy,
    Configure,
}

pub fn execute_install<F>(
    dest_dir: &Path,
    meta: &PayloadMeta,
    app_compressed: &[u8],
    uninst_compressed: &[u8],
    create_desktop_shortcut: bool,
    is_fresh: bool,
    superseded_nsis_keys: &[String],
    mut on_progress: F,
) -> Result<PathBuf, String>
where
    F: FnMut(InstallStage),
{
    if is_krono_app_running() {
        return Err(
            "O Krono ainda está aberto. Feche-o pelo ícone da bandeja antes de prosseguir."
                .to_string(),
        );
    }
    if !is_safe_install_dir(dest_dir) {
        return Err(
            "O caminho escolhido não é válido ou aponta para uma pasta protegida.".to_string(),
        );
    }

    if is_fresh && dest_dir.join("Krono.exe").is_file() {
        return Err("Já existe um Krono nessa pasta. Escolha outro destino para evitar substituir uma versão desconhecida.".to_string());
    }

    on_progress(InstallStage::Verify);
    let app_bytes = decompress_verified(app_compressed, &meta.app_sha256)?;
    let uninst_bytes = decompress_verified(uninst_compressed, &meta.uninstall_sha256)?;

    on_progress(InstallStage::Copy);
    fs::create_dir_all(dest_dir)
        .map_err(|e| format!("Não foi possível criar a pasta {}: {e}", dest_dir.display()))?;

    // Se havia Krono.exe com K maiúsculo de versão antiga, remove antes ou sobrescreve
    let main_exe = dest_dir.join("Krono.exe");
    let lower_exe = dest_dir.join("krono.exe");
    if lower_exe.exists() {
        let _ = fs::remove_file(&lower_exe);
    }
    write_atomic_file(&main_exe, &app_bytes)?;

    let uninst_exe = dest_dir.join("Uninstall Krono.exe");
    write_atomic_file(&uninst_exe, &uninst_bytes)?;

    on_progress(InstallStage::Configure);
    if let Some(nsis_folder) = nsis_start_menu_folder() {
        if nsis_folder.is_dir() {
            let _ = fs::remove_dir_all(nsis_folder);
        }
    }
    if let Some(sm_lnk) = start_menu_shortcut_path() {
        let _ = create_windows_shortcut(&sm_lnk, &main_exe, dest_dir);
    }
    if let Some(desk_lnk) = desktop_shortcut_path() {
        if (is_fresh && create_desktop_shortcut) || (!is_fresh && desk_lnk.exists()) {
            let _ = create_windows_shortcut(&desk_lnk, &main_exe, dest_dir);
        }
    }

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_WRITE};
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok((aumid, _)) = hkcu.create_subkey(AUMID_SUBKEY) {
            let _ = aumid.set_value("DisplayName", &"Krono");
            let _ = aumid.set_value("IconUri", &format!("{},0", main_exe.display()));
            let _ = aumid.set_value("IconBackgroundColor", &"00000000");
        }

        let (uninst_key, _) = hkcu
            .create_subkey(CANONICAL_UNINSTALL_SUBKEY)
            .map_err(|e| format!("Não foi possível registrar a instalação no Windows: {e}"))?;
        let dir_str = dest_dir.to_string_lossy().to_string();
        let icon_str = format!("{},0", main_exe.display());
        let uninst_cmd = format!("\"{}\"", uninst_exe.display());
        let quiet_cmd = format!("\"{}\" --quiet", uninst_exe.display());

        let _ = uninst_key.set_value("DisplayName", &"Krono");
        let _ = uninst_key.set_value("DisplayVersion", &meta.version);
        let _ = uninst_key.set_value("Publisher", &"gusynth");
        let _ = uninst_key.set_value("InstallLocation", &dir_str);
        let _ = uninst_key.set_value("DisplayIcon", &icon_str);
        let _ = uninst_key.set_value("UninstallString", &uninst_cmd);
        let _ = uninst_key.set_value("QuietUninstallString", &quiet_cmd);
        let _ = uninst_key.set_value("NoModify", &1_u32);
        let _ = uninst_key.set_value("NoRepair", &1_u32);
        let _ = uninst_key.set_value("EstimatedSize", &meta.estimated_size_kb);

        // Consolida entradas duplicadas do NSIS em HKCU com permissão de escrita
        if let Ok(parent) = hkcu.open_subkey_with_flags(UNINSTALL_PARENT_KEY, KEY_WRITE) {
            for old_key in superseded_nsis_keys {
                if !old_key.eq_ignore_ascii_case("com.krono.desktop") {
                    let _ = parent.delete_subkey_all(old_key);
                }
            }
        }
    }

    Ok(main_exe)
}

pub fn execute_uninstall(install_dir: &Path, delete_user_data: bool) -> Result<(), String> {
    if is_krono_app_running() {
        return Err("Feche o Krono pelo ícone da bandeja antes de desinstalar.".to_string());
    }

    if !is_safe_install_dir(install_dir) {
        return Err("A pasta do Krono não é válida para desinstalação.".to_string());
    }
    if install_dir.exists() {
        for bin in ["Krono.exe", "krono.exe", "Uninstall Krono.exe"] {
            let p = install_dir.join(bin);
            if p.is_file() {
                fs::remove_file(&p)
                    .map_err(|err| format!("Não foi possível remover {}: {err}", p.display()))?;
            }
        }
        // Remove a pasta apenas se estiver vazia (nunca apaga arquivos pessoais extras)
        let _ = fs::remove_dir(install_dir);
    }

    if let Some(sm_lnk) = start_menu_shortcut_path() {
        let _ = fs::remove_file(sm_lnk);
    }
    if let Some(sm_dir) = nsis_start_menu_folder() {
        if sm_dir.is_dir() {
            let _ = fs::remove_dir_all(sm_dir);
        }
    }
    if let Some(desk_lnk) = desktop_shortcut_path() {
        let _ = fs::remove_file(desk_lnk);
    }

    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_WRITE};
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let _ = hkcu.delete_subkey_all(AUMID_SUBKEY);
        let _ = hkcu.delete_subkey_all(CANONICAL_UNINSTALL_SUBKEY);
        if let Ok(parent) = hkcu.open_subkey_with_flags(UNINSTALL_PARENT_KEY, KEY_WRITE) {
            let _ = parent.delete_subkey_all("Krono");
        }
        if let Ok(run_key) = hkcu.open_subkey_with_flags(RUN_SUBKEY, KEY_WRITE) {
            let _ = run_key.delete_value("Krono");
            let _ = run_key.delete_value("com.krono.desktop");
        }
    }

    if delete_user_data {
        for base in [dirs::data_dir(), dirs::data_local_dir()]
            .into_iter()
            .flatten()
        {
            let dir = base.join("com.krono.desktop");
            if dir.is_dir() {
                fs::remove_dir_all(&dir).map_err(|err| {
                    format!(
                        "Não foi possível remover os dados em {}: {err}",
                        dir.display()
                    )
                })?;
            }
        }
    }

    Ok(())
}

pub fn launch_krono_detached(exe_path: &Path) {
    if !exe_path.is_file() {
        return;
    }
    let work_dir = exe_path.parent().unwrap_or_else(|| Path::new("."));
    let _ = Command::new(exe_path).current_dir(work_dir).spawn();
}

#[cfg(windows)]
pub fn schedule_temp_cleanup(temp_exe: &Path, temp_wv2: &Path) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let cmd_line = format!(
        "ping 127.0.0.1 -n 3 > nul & del /f /q \"{}\" > nul 2>&1 & rmdir /s /q \"{}\" > nul 2>&1",
        temp_exe.display(),
        temp_wv2.display()
    );
    let _ = Command::new("cmd.exe")
        .args(["/C", &cmd_line])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
}

#[cfg(not(windows))]
pub fn schedule_temp_cleanup(_temp_exe: &Path, _temp_wv2: &Path) {}

pub fn protocol_asset_response(
    path: &str,
    index_html: &'static str,
) -> wry::http::Response<Cow<'static, [u8]>> {
    let clean = path.split('?').next().unwrap_or("/");
    let (mime, body): (&str, Cow<'static, [u8]>) = match clean {
        "/" | "/index.html" => (
            "text/html; charset=utf-8",
            Cow::Borrowed(index_html.as_bytes()),
        ),
        "/setup.css" => (
            "text/css; charset=utf-8",
            Cow::Borrowed(include_bytes!("setup/setup.css")),
        ),
        "/setup.js" => (
            "text/javascript; charset=utf-8",
            Cow::Borrowed(include_bytes!("setup/setup.js")),
        ),
        "/terminal.js" => (
            "text/javascript; charset=utf-8",
            Cow::Borrowed(include_bytes!("setup/terminal.js")),
        ),
        "/uninstall.js" => (
            "text/javascript; charset=utf-8",
            Cow::Borrowed(include_bytes!("setup/uninstall.js")),
        ),
        "/jetbrains-mono.woff2" => (
            "font/woff2",
            Cow::Borrowed(include_bytes!("setup/jetbrains-mono.woff2")),
        ),
        "/jersey-license.txt" => (
            "text/plain; charset=utf-8",
            Cow::Borrowed(include_bytes!("setup/JERSEY-15-LICENSE.txt")),
        ),
        "/jetbrains-license.txt" => (
            "text/plain; charset=utf-8",
            Cow::Borrowed(include_bytes!("setup/JETBRAINS-MONO-LICENSE.txt")),
        ),
        "/jersey-15.woff2" => (
            "font/woff2",
            Cow::Borrowed(include_bytes!("setup/jersey-15.woff2")),
        ),
        _ => ("text/plain; charset=utf-8", Cow::Borrowed(b"Not Found")),
    };
    let status = if body.as_ref() == b"Not Found" {
        404
    } else {
        200
    };
    wry::http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .header("Access-Control-Allow-Origin", "*")
        .body(body)
        .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;

    #[test]
    fn hotfix_updates_1_1_94_without_downgrading() {
        let hotfix = env!("CARGO_PKG_VERSION");
        assert_eq!(
            classify_version(Some("1.1.94"), hotfix),
            InstallMode::Update
        );
        assert_eq!(
            classify_version(Some(hotfix), "1.1.94"),
            InstallMode::Downgrade
        );
        assert_eq!(classify_version(Some(hotfix), "1.2.0"), InstallMode::Update);
    }

    #[test]
    fn experimental_1_1_94_updates_and_allows_the_next_stable_release() {
        assert_eq!(
            classify_version(Some("1.1.93"), "1.1.94"),
            InstallMode::Update
        );
        assert_eq!(
            classify_version(Some("1.1.94"), "1.2.0"),
            InstallMode::Update
        );
    }

    #[test]
    fn version_classification_handles_fresh_update_reinstall_and_downgrade() {
        assert_eq!(classify_version(None, "1.1.92"), InstallMode::Fresh);
        assert_eq!(classify_version(Some(""), "1.1.92"), InstallMode::Fresh);
        assert_eq!(
            classify_version(Some("experimental"), "1.1.92"),
            InstallMode::Unknown
        );
        assert_eq!(
            classify_version(Some("1.0.95"), "1.1.92"),
            InstallMode::Update
        );
        assert_eq!(
            classify_version(Some("1.1.90"), "1.1.92"),
            InstallMode::Update
        );
        assert_eq!(
            classify_version(Some("1.1.91"), "1.1.92"),
            InstallMode::Update
        );
        assert_eq!(
            classify_version(Some("1.1.92"), "1.1.92"),
            InstallMode::Reinstall
        );
        assert_eq!(
            classify_version(Some("1.1.92"), "1.1.91"),
            InstallMode::Downgrade
        );
        assert_eq!(
            classify_version(Some("1.2.0"), "1.1.92"),
            InstallMode::Downgrade
        );
    }

    #[cfg(windows)]
    #[test]
    fn folder_picker_lists_real_drives_and_normalizes_root_paths() {
        let drives = list_install_folders(None).unwrap();
        assert!(!drives.entries.is_empty());
        assert!(drives
            .entries
            .iter()
            .all(|drive| Path::new(&drive.path).is_absolute()));
        assert_eq!(
            normalize_destination(Path::new(r"C:\")),
            PathBuf::from(r"C:\Krono")
        );
        assert!(list_install_folders(Some(Path::new("relative"))).is_err());
    }

    #[test]
    fn destination_normalization_and_safety_protect_user_data() {
        assert_eq!(
            normalize_destination(Path::new(r"C:\Apps")),
            PathBuf::from(r"C:\Apps\Krono")
        );
        assert_eq!(
            normalize_destination(Path::new(r"C:\Apps\Krono")),
            PathBuf::from(r"C:\Apps\Krono")
        );
        assert!(is_safe_install_dir(Path::new(
            r"C:\Users\gusta\AppData\Local\Programs\Krono"
        )));
        if let Some(local) = dirs::data_local_dir() {
            assert!(is_safe_install_dir(&local.join("Krono")));
            assert!(!is_safe_install_dir(&local.join("com.krono.desktop")));
        }
        assert!(!is_safe_install_dir(Path::new(r"\\server\share\Krono")));
        if let Some(roaming) = dirs::data_dir() {
            assert!(!is_safe_install_dir(&roaming.join("com.krono.desktop")));
            assert!(!is_safe_install_dir(&roaming.join("Krono")));
        }
    }

    #[test]
    fn zlib_sha256_verification_accepts_valid_and_rejects_tampered() {
        let sample = b"krono-native-binary-payload-test";
        let mut hasher = Sha256::new();
        hasher.update(sample);
        let digest = hex::encode(hasher.finalize());

        let mut enc = ZlibEncoder::new(Vec::new(), Compression::best());
        enc.write_all(sample).unwrap();
        let compressed = enc.finish().unwrap();

        let unpacked = decompress_verified(&compressed, &digest).unwrap();
        assert_eq!(unpacked, sample);
        assert!(decompress_verified(&compressed, "00000000").is_err());
    }

    #[test]
    fn ipc_commands_deserialize_exact_js_camelcase_payloads_and_icons_decode() {
        let install_json = r#"{"cmd":"install","destination":"C:\\Users\\gusta\\AppData\\Local\\Krono","desktopShortcut":true,"downgradeAck":false}"#;
        let parsed: SetupIpcCmd = serde_json::from_str(install_json).unwrap();
        assert_eq!(
            parsed,
            SetupIpcCmd::Install {
                destination: r"C:\Users\gusta\AppData\Local\Krono".to_string(),
                desktop_shortcut: true,
                downgrade_ack: false,
            }
        );

        let browse_json = r#"{"cmd":"browseFolder","currentDir":"C:\\Apps"}"#;
        let parsed_browse: SetupIpcCmd = serde_json::from_str(browse_json).unwrap();
        assert_eq!(
            parsed_browse,
            SetupIpcCmd::BrowseFolder {
                current_dir: r"C:\Apps".to_string()
            }
        );

        let uninst_json = r#"{"cmd":"uninstall","deleteData":true}"#;
        let parsed_uninst: UninstallIpcCmd = serde_json::from_str(uninst_json).unwrap();
        assert_eq!(
            parsed_uninst,
            UninstallIpcCmd::Uninstall { delete_data: true }
        );

        assert!(window_small_icon().is_some());
        assert!(window_taskbar_icon().is_some());
    }
}
