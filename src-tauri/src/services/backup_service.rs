use crate::services::timer::{now_utc_ms, RestoreStartError, TimerService};
use crate::storage::backup::{
    inspect_backup, restore_backup, write_backup, BackupReply, BackupSummary, RestoreRequest,
    MAX_BACKUP_BYTES,
};
use crate::storage::rescue::rescue_database;
use rusqlite::Connection;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::{fs, io};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

const RESTORE_COPY_LIMIT: usize = 3;
const RESTORE_COPY_BYTES: u64 = 2 * MAX_BACKUP_BYTES;

fn owned_backup_name(name: &str) -> bool {
    name.strip_suffix(".krono-backup")
        .and_then(|stem| Uuid::parse_str(stem).ok().map(|id| (stem, id)))
        .is_some_and(|(stem, id)| id.to_string() == stem)
}

fn link_like(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

fn validate_private_dir(path: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    if meta.is_dir() && !link_like(&meta) {
        Ok(())
    } else {
        Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "unsafe backup folder",
        ))
    }
}

fn rotate_restore_copies(dir: &Path, protected: Option<&Path>) -> Result<(), String> {
    match validate_private_dir(dir) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
    }
    let mut copies = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !entry.file_name().to_str().is_some_and(owned_backup_name) {
            continue;
        }
        let meta = fs::symlink_metadata(entry.path()).map_err(|e| e.to_string())?;
        if meta.is_file() && !link_like(&meta) {
            copies.push((
                meta.modified().map_err(|e| e.to_string())?,
                entry.path(),
                meta.len(),
            ));
        }
    }

    let mut total = copies
        .iter()
        .map(|copy| copy.2)
        .fold(0u64, u64::saturating_add);
    if copies.len() <= RESTORE_COPY_LIMIT && total <= RESTORE_COPY_BYTES {
        return Ok(());
    }
    copies.sort_unstable();
    // Protect the new, confirmed copy or the most recent copy we can verify.
    let keep = match protected {
        Some(path) => path,
        None => copies
            .iter()
            .rev()
            .find(|(_, path, _)| inspect_backup(path, None).is_ok())
            .map(|(_, path, _)| path.as_path())
            .ok_or("RESTORE_COPY_UNVERIFIED")?,
    }
    .to_path_buf();
    let mut count = copies.len();
    for (_, path, bytes) in copies {
        if count <= RESTORE_COPY_LIMIT && total <= RESTORE_COPY_BYTES {
            break;
        }
        if path == keep {
            continue;
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
        total = total.saturating_sub(bytes);
        count -= 1;
    }
    if total > RESTORE_COPY_BYTES {
        return Err("RESTORE_COPY_LIMIT".into());
    }
    Ok(())
}

struct StagedBackup {
    path: PathBuf,
    token: String,
    summary: BackupSummary,
    expires_ms: i64,
    rescue: bool,
}

pub(super) struct TemporaryCloudCopy(PathBuf);

impl TemporaryCloudCopy {
    pub(super) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TemporaryCloudCopy {
    fn drop(&mut self) {
        BackupService::remove_stage_files(&self.0);
    }
}

pub struct BackupService {
    data_root: PathBuf,
    db: Arc<Mutex<Option<Connection>>>,
    rescue_allowed: bool,
    state: Mutex<(bool, bool, Option<StagedBackup>)>,
}

fn make_reply(
    code: &str,
    summary: Option<BackupSummary>,
    token: Option<String>,
    rescue: Option<bool>,
) -> BackupReply {
    BackupReply {
        code: code.to_string(),
        summary,
        token,
        rescue,
    }
}

impl BackupService {
    pub fn new(
        data_root: PathBuf,
        db: Arc<Mutex<Option<Connection>>>,
        rescue_allowed: bool,
    ) -> Self {
        let svc = Self {
            data_root,
            db,
            rescue_allowed,
            state: Mutex::new((false, false, None)),
        };
        svc.clean_staging();
        if let Err(error) = rotate_restore_copies(&svc.data_root.join("backups"), None) {
            eprintln!("Krono: could not rotate restore copies: {error}");
        }
        svc
    }

    fn clean_staging(&self) {
        let dir = self.data_root.join("staging");
        if validate_private_dir(&dir).is_err() {
            return;
        }
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let os_name = entry.file_name();
                let Some(name) = os_name.to_str() else {
                    continue;
                };
                let base = ["-wal", "-shm", "-journal"]
                    .iter()
                    .find_map(|suffix| name.strip_suffix(suffix))
                    .unwrap_or(name);
                if owned_backup_name(base)
                    && fs::symlink_metadata(entry.path())
                        .is_ok_and(|meta| meta.is_file() && !link_like(&meta))
                {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
    }

    fn remove_stage_files(path: &Path) {
        for suffix in ["", "-wal", "-shm", "-journal"] {
            let p = PathBuf::from(format!("{}{}", path.display(), suffix));
            let _ = fs::remove_file(p);
        }
    }

    pub fn cancel(&self) {
        let mut guard = self.state.lock().unwrap();
        if !guard.0 && !guard.1 {
            if let Some(prev) = guard.2.take() {
                Self::remove_stage_files(&prev.path);
            }
        }
    }

    fn private_path(&self, folder: &str) -> Result<PathBuf, String> {
        let dir = self.data_root.join(folder);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        validate_private_dir(&dir).map_err(|e| e.to_string())?;
        Ok(dir.join(format!("{}.krono-backup", uuid::Uuid::new_v4())))
    }

    fn is_outside_root(&self, dest: &Path) -> bool {
        let Ok(root_canon) = fs::canonicalize(&self.data_root) else {
            return true;
        };
        let Some(parent) = dest.parent() else {
            return false;
        };
        let Ok(parent_canon) = fs::canonicalize(parent) else {
            return false;
        };
        !parent_canon.starts_with(&root_canon)
    }

    pub fn export(&self, app: &AppHandle) -> BackupReply {
        {
            let mut guard = self.state.lock().unwrap();
            if guard.0 || guard.1 {
                return make_reply("busy", None, None, None);
            }
            guard.0 = true;
        }

        let res = (|| -> BackupReply {
            let date_tag = chrono::Utc::now().format("%Y-%m-%d").to_string();
            let chosen = app
                .dialog()
                .file()
                .set_title("Salvar backup do Krono")
                .set_file_name(format!("Krono-{date_tag}.krono-backup"))
                .add_filter("Backup do Krono", &["krono-backup"])
                .blocking_save_file();

            let Some(file_path) = chosen.and_then(|f| f.into_path().ok()) else {
                return make_reply("canceled", None, None, None);
            };

            let ext_ok = file_path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("krono-backup"))
                .unwrap_or(false);
            if !ext_ok || !self.is_outside_root(&file_path) {
                return make_reply("invalid", None, None, None);
            }

            let Some(parent) = file_path.parent() else {
                return make_reply("invalid", None, None, None);
            };
            let temp = parent.join(format!(".krono-{}.tmp", uuid::Uuid::new_v4()));
            let write_res = {
                let db_guard = self.db.lock().unwrap();
                match db_guard.as_ref() {
                    Some(conn) => write_backup(conn, &temp, now_utc_ms()),
                    None => Err("DB_UNAVAILABLE".to_string()),
                }
            };
            if write_res.is_err() {
                Self::remove_stage_files(&temp);
                return make_reply("error", None, None, None);
            }
            let summary = match inspect_backup(&temp, None) {
                Ok(s) => s,
                Err(_) => {
                    Self::remove_stage_files(&temp);
                    return make_reply("error", None, None, None);
                }
            };
            if fs::rename(&temp, &file_path).is_err() {
                Self::remove_stage_files(&temp);
                return make_reply("error", None, None, None);
            }
            make_reply("saved", Some(summary), None, None)
        })();

        if let Ok(mut guard) = self.state.lock() {
            guard.0 = false;
        }
        res
    }

    pub(super) fn cloud_change_counter(&self) -> Result<u64, &'static str> {
        let db = self.db.lock().map_err(|_| "storage")?;
        Ok(db.as_ref().ok_or("storage")?.total_changes())
    }

    pub(super) fn cloud_snapshot(
        &self,
        previous_changes: Option<u64>,
        max_bytes: u64,
    ) -> Result<Option<(TemporaryCloudCopy, BackupSummary, u64)>, &'static str> {
        let (copy, changes) = {
            let db = self.db.lock().map_err(|_| "storage")?;
            let db = db.as_ref().ok_or("storage")?;
            let changes = db.total_changes();
            if previous_changes == Some(changes) {
                return Ok(None);
            }
            let pages: u64 = db
                .pragma_query_value(None, "page_count", |row| row.get(0))
                .map_err(|_| "storage")?;
            let page_size: u64 = db
                .pragma_query_value(None, "page_size", |row| row.get(0))
                .map_err(|_| "storage")?;
            if pages.saturating_mul(page_size) > max_bytes {
                return Err("large_backup");
            }
            let copy = TemporaryCloudCopy(self.private_path("staging").map_err(|_| "storage")?);
            write_backup(db, copy.path(), now_utc_ms()).map_err(|_| "storage")?;
            (copy, changes)
        };
        let summary = inspect_backup(copy.path(), None).map_err(|_| "invalid_backup")?;
        if summary.bytes > max_bytes {
            return Err("large_backup");
        }
        Ok(Some((copy, summary, changes)))
    }

    pub fn inspect(&self, app: &AppHandle, timer: &TimerService) -> BackupReply {
        self.inspect_source(timer, |stage_path| {
            let chosen = app
                .dialog()
                .file()
                .set_title("Selecionar backup do Krono")
                .add_filter("Backup do Krono", &["krono-backup"])
                .blocking_pick_file();

            let Some(source) = chosen.and_then(|f| f.into_path().ok()) else {
                return Err("canceled");
            };

            let Ok(meta) = fs::metadata(&source) else {
                return Err("invalid");
            };
            if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_BACKUP_BYTES {
                return Err("invalid");
            }

            fs::copy(&source, stage_path).map_err(|_| "error")?;
            Ok(None)
        })
    }

    pub(super) fn inspect_source(
        &self,
        timer: &TimerService,
        prepare: impl FnOnce(&Path) -> Result<Option<String>, &'static str>,
    ) -> BackupReply {
        {
            let mut guard = self.state.lock().unwrap();
            if guard.0 || guard.1 {
                return make_reply("busy", None, None, None);
            }
            guard.0 = true;
            if let Some(prev) = guard.2.take() {
                Self::remove_stage_files(&prev.path);
            }
        }

        let res = (|| -> BackupReply {
            let Ok(stage_path) = self.private_path("staging") else {
                return make_reply("error", None, None, None);
            };
            let digest = match prepare(&stage_path) {
                Ok(value) => value,
                Err(code) => {
                    Self::remove_stage_files(&stage_path);
                    return make_reply(code, None, None, None);
                }
            };

            let summary = match inspect_backup(&stage_path, digest.as_deref()) {
                Ok(s) => s,
                Err(_) => {
                    Self::remove_stage_files(&stage_path);
                    return make_reply("invalid", None, None, None);
                }
            };

            let token = uuid::Uuid::new_v4().to_string();
            let rescue = self.rescue_allowed && timer.is_storage_error();
            let staged = StagedBackup {
                path: stage_path,
                token: token.clone(),
                summary: summary.clone(),
                expires_ms: now_utc_ms() + 10 * 60_000,
                rescue,
            };
            if let Ok(mut guard) = self.state.lock() {
                guard.2 = Some(staged);
            }
            make_reply("inspected", Some(summary), Some(token), Some(rescue))
        })();

        if let Ok(mut guard) = self.state.lock() {
            guard.0 = false;
        }
        res
    }

    pub fn restore(&self, timer: &TimerService, raw_input: serde_json::Value) -> BackupReply {
        let staged = {
            let mut guard = self.state.lock().unwrap();
            if guard.0 || guard.1 {
                return make_reply("busy", None, None, None);
            }
            guard.0 = true;
            guard.2.take()
        };

        let res = (|| -> BackupReply {
            let parsed: Result<RestoreRequest, _> = serde_json::from_value(raw_input);
            let Some(st) = staged else {
                return make_reply("invalid", None, None, None);
            };
            let Ok(req) = parsed else {
                Self::remove_stage_files(&st.path);
                return make_reply("invalid", None, None, None);
            };
            if !req.confirm_replacement || req.token != st.token || now_utc_ms() >= st.expires_ms {
                Self::remove_stage_files(&st.path);
                return make_reply("invalid", None, None, None);
            }

            if req.rescue != st.rescue.then_some(true) || (st.rescue && !self.rescue_allowed) {
                Self::remove_stage_files(&st.path);
                return make_reply("invalid", None, None, None);
            }
            let reservation = match timer.begin_restore(st.rescue) {
                Ok(guard) => guard,
                Err(RestoreStartError::Busy) => {
                    if let Ok(mut state) = self.state.lock() {
                        state.2 = Some(st);
                    }
                    return make_reply("busy", None, None, None);
                }
                Err(RestoreStartError::StorageUnavailable) => {
                    Self::remove_stage_files(&st.path);
                    return make_reply(
                        if st.rescue { "invalid" } else { "error" },
                        None,
                        None,
                        None,
                    );
                }
            };

            if st.rescue {
                {
                    let mut db_guard = self.db.lock().unwrap();
                    *db_guard = None;
                }
                let rescue_res =
                    rescue_database(&self.data_root, &st.path, &st.summary.digest, now_utc_ms());
                Self::remove_stage_files(&st.path);
                if rescue_res.is_err() {
                    return make_reply("error", None, None, None);
                }
                reservation.commit();
                if let Ok(mut state) = self.state.lock() {
                    state.1 = true;
                }
                return make_reply("restored", None, None, Some(true));
            }

            let Ok(prev_path) = self.private_path("backups") else {
                Self::remove_stage_files(&st.path);
                return make_reply("error", None, None, None);
            };

            let restore_res = {
                let mut db_guard = self.db.lock().unwrap();
                match db_guard.as_mut() {
                    Some(conn) => {
                        restore_backup(conn, &st.path, &st.summary.digest, &prev_path, now_utc_ms())
                    }
                    None => Err("DB_CLOSED".to_string()),
                }
            };
            Self::remove_stage_files(&st.path);

            match restore_res {
                Ok(()) => {
                    reservation.commit();
                    if let Err(error) =
                        rotate_restore_copies(&self.data_root.join("backups"), Some(&prev_path))
                    {
                        eprintln!("Krono: could not rotate restore copies: {error}");
                    }
                    if let Ok(mut g) = self.state.lock() {
                        g.1 = true;
                    }
                    make_reply("restored", None, None, None)
                }
                Err(_) => {
                    if let Err(error) = rotate_restore_copies(&self.data_root.join("backups"), None)
                    {
                        eprintln!("Krono: could not rotate restore copies: {error}");
                    }
                    make_reply("error", None, None, None)
                }
            }
        })();

        if let Ok(mut guard) = self.state.lock() {
            guard.0 = false;
        }
        res
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_snapshot_verifies_the_file_and_releases_its_temporary_copy() {
        let dir = std::env::temp_dir().join(format!("krono-cloud-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let db = crate::storage::database::open_database(&dir.join("source.sqlite")).unwrap();
        let service = BackupService::new(dir.clone(), Arc::new(Mutex::new(Some(db))), false);
        assert_eq!(service.cloud_snapshot(None, 1).err(), Some("large_backup"));
        let (copy, manifest, changes) = service
            .cloud_snapshot(None, 128 * 1024 * 1024)
            .unwrap()
            .unwrap();
        let path = copy.path().to_path_buf();
        assert!(inspect_backup(&path, Some("invalid checksum")).is_err());
        assert_eq!(
            inspect_backup(&path, Some(&manifest.digest)).unwrap(),
            manifest
        );
        assert!(service
            .cloud_snapshot(Some(changes), 128 * 1024 * 1024)
            .unwrap()
            .is_none());
        drop(copy);
        assert!(!path.exists());
        drop(service);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn confirmed_restore_persists_after_closing_and_keeps_the_previous_copy() {
        use crate::storage::{database::open_database, desktop_repo::preferences};
        let dir = std::env::temp_dir().join(format!("krono-restore-reopen-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let source = open_database(&dir.join("source.sqlite")).unwrap();
        let mut from = preferences(&source).unwrap();
        from.volume = 0.73;
        source
            .execute(
                "INSERT INTO desktop_preferences (id, payload) VALUES (1, ?)",
                [serde_json::to_string(&from).unwrap()],
            )
            .unwrap();
        let backup_path = dir.join("source.krono-backup");
        write_backup(&source, &backup_path, now_utc_ms()).unwrap();
        let incoming = inspect_backup(&backup_path, None).unwrap();
        drop(source);

        let target_path = dir.join("target.sqlite");
        let target = open_database(&target_path).unwrap();
        let old_volume = preferences(&target).unwrap().volume;
        let db = Arc::new(Mutex::new(Some(target)));
        let timer = TimerService::new(db.clone(), "UTC".into(), true);
        assert_eq!(
            timer.initialize().state,
            crate::domain::timer::TimerState::Idle
        );
        let service = BackupService::new(dir.clone(), db.clone(), false);
        let inspected = service.inspect_source(&timer, |path| {
            fs::copy(&backup_path, path).unwrap();
            Ok(Some(incoming.digest.clone()))
        });
        assert_eq!(inspected.code, "inspected");
        let result = service.restore(
            &timer,
            serde_json::json!({ "token": inspected.token.unwrap(), "confirmReplacement": true }),
        );
        assert_eq!(result.code, "restored");
        assert_eq!(
            service.restore(&timer, serde_json::Value::Null).code,
            "busy"
        );
        db.lock().unwrap().take();
        drop(service);
        drop(timer);

        let reopened = open_database(&target_path).unwrap();
        assert_eq!(preferences(&reopened).unwrap().volume, 0.73);
        drop(reopened);
        let previous = fs::read_dir(dir.join("backups"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        inspect_backup(&previous, None).unwrap();
        let old =
            Connection::open_with_flags(&previous, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .unwrap();
        assert_eq!(preferences(&old).unwrap().volume, old_volume);
        drop(old);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn restore_rotation_preserves_the_confirmed_copy_and_other_files() {
        let dir = std::env::temp_dir().join(format!("krono-restore-retention-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let copies: Vec<_> = (0..5)
            .map(|_| {
                let path = dir.join(format!("{}.krono-backup", Uuid::new_v4()));
                fs::write(&path, [0]).unwrap();
                path
            })
            .collect();
        let personal = dir.join("meu-backup.krono-backup");
        fs::write(&personal, [1]).unwrap();

        // In the absence of a confirmed copy, refuse cleanup of unverified files.
        assert!(rotate_restore_copies(&dir, None).is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 6);
        rotate_restore_copies(&dir, Some(&copies[0])).unwrap();
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 4);
        assert!(copies[0].is_file());
        assert_eq!(fs::read(&personal).unwrap(), [1]);
        for entry in fs::read_dir(&dir).unwrap() {
            fs::remove_file(entry.unwrap().path()).unwrap();
        }
        fs::remove_dir(dir).unwrap();
    }
}
