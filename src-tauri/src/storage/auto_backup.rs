use crate::storage::backup::{inspect_backup, write_backup};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use uuid::Uuid;

const DAY_MS: i64 = 86_400_000;
const RETRY_MS: i64 = 3_600_000;
const MAX_FILES: usize = 7;
const MAX_BYTES: u64 = 256 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = MAX_BYTES / 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaintenanceStatus {
    pub last_backup_utc_ms: Option<i64>,
    pub error: Option<String>,
}

#[derive(Default)]
struct Schedule {
    running: bool,
    next_check_ms: i64,
    error: Option<String>,
}

struct BackupFile {
    path: PathBuf,
    time_ms: i64,
    bytes: u64,
}

pub struct AutomaticBackup {
    root: PathBuf,
    schedule: Mutex<Schedule>,
}

fn canonical_uuid(value: &str) -> bool {
    Uuid::parse_str(value).is_ok_and(|id| id.to_string() == value)
}

fn backup_time(name: &str) -> Option<i64> {
    let (stamp, id) = name
        .strip_prefix("auto-")?
        .strip_suffix(".krono-backup")?
        .split_once('-')?;
    if stamp.len() == 13 && stamp.bytes().all(|b| b.is_ascii_digit()) && canonical_uuid(id) {
        stamp.parse().ok()
    } else {
        None
    }
}

fn pending_name(name: &str) -> bool {
    let base = ["-journal", "-wal", "-shm"]
        .iter()
        .find_map(|s| name.strip_suffix(*s))
        .unwrap_or(name);
    base.strip_prefix("pending-")
        .and_then(|s| s.strip_suffix(".tmp"))
        .is_some_and(canonical_uuid)
}

fn io_error(error: io::Error) -> String {
    error.to_string()
}

fn list_files(folder: &Path, clean_orphans: bool) -> Result<Vec<BackupFile>, String> {
    let mut files = Vec::new();
    for entry in fs::read_dir(folder).map_err(io_error)? {
        let entry = entry.map_err(io_error)?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let path = entry.path();
        if let Some(time_ms) = backup_time(&name) {
            let meta = fs::symlink_metadata(&path).map_err(io_error)?;
            if !meta.is_file() {
                return Err("BACKUP_FILE_UNSAFE".into());
            }
            files.push(BackupFile {
                path,
                time_ms,
                bytes: meta.len(),
            });
        } else if clean_orphans && pending_name(&name) {
            let meta = fs::symlink_metadata(&path).map_err(io_error)?;
            if meta.is_file()
                && meta
                    .modified()
                    .map_err(io_error)?
                    .elapsed()
                    .is_ok_and(|age| age >= Duration::from_millis(DAY_MS as u64))
            {
                fs::remove_file(path).map_err(io_error)?;
            }
        }
    }
    files.sort_by(|a, b| (a.time_ms, &a.path).cmp(&(b.time_ms, &b.path)));
    Ok(files)
}

fn rotate(files: &[BackupFile], max_files: usize, max_bytes: u64) -> Result<(), String> {
    let mut total: u64 = files.iter().map(|f| f.bytes).sum();
    for (idx, file) in files.iter().enumerate() {
        if files.len() - idx <= max_files && total <= max_bytes {
            return Ok(());
        }
        // Keep the last published backup even if a foreign program enlarged it.
        if idx + 1 == files.len() {
            return Err("BACKUP_RETENTION_LIMIT".into());
        }
        fs::remove_file(&file.path).map_err(io_error)?;
        total -= file.bytes;
    }
    Ok(())
}

impl AutomaticBackup {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            schedule: Mutex::new(Schedule::default()),
        }
    }

    pub fn directory(&self) -> Result<PathBuf, String> {
        let folder = self.root.join("automatic-backups");
        fs::create_dir_all(&folder).map_err(io_error)?;
        if !fs::symlink_metadata(&folder).map_err(io_error)?.is_dir() {
            return Err("BACKUP_DIRECTORY_UNSAFE".into());
        }
        Ok(folder)
    }

    pub fn status(&self) -> MaintenanceStatus {
        let error = self.schedule.lock().ok().and_then(|g| g.error.clone());
        match self.directory().and_then(|dir| list_files(&dir, false)) {
            Ok(files) => MaintenanceStatus {
                last_backup_utc_ms: files.last().map(|f| f.time_ms),
                error,
            },
            Err(_) => MaintenanceStatus {
                last_backup_utc_ms: None,
                error: Some("Não foi possível consultar os backups automáticos.".into()),
            },
        }
    }

    pub fn next_check_delay_ms(&self, now_ms: i64) -> u64 {
        self.schedule
            .lock()
            .map(|s| s.next_check_ms.saturating_sub(now_ms).clamp(0, DAY_MS) as u64)
            .unwrap_or(RETRY_MS as u64)
    }

    pub fn run_if_due(&self, db_mutex: &Arc<Mutex<Option<Connection>>>, now_ms: i64) {
        {
            let Ok(mut schedule) = self.schedule.lock() else {
                return;
            };
            if schedule.running || now_ms < schedule.next_check_ms {
                return;
            }
            schedule.running = true;
            schedule.next_check_ms = now_ms.saturating_add(RETRY_MS);
        }
        let outcome = self.maintain(db_mutex, now_ms);
        if let Ok(mut schedule) = self.schedule.lock() {
            schedule.running = false;
            match outcome {
                Ok(next) => {
                    schedule.next_check_ms = next;
                    schedule.error = None;
                }
                Err(_) => {
                    schedule.next_check_ms = now_ms.saturating_add(RETRY_MS);
                    schedule.error = Some("O backup automático não foi concluído. Seus registros atuais foram preservados.".into());
                }
            }
        }
    }

    fn maintain(&self, db_mutex: &Mutex<Option<Connection>>, now_ms: i64) -> Result<i64, String> {
        let dir = self.directory()?;
        let files = list_files(&dir, true)?;
        if let Some(last) = files.last() {
            let due = last.time_ms.saturating_add(DAY_MS);
            if now_ms < due {
                rotate(&files, MAX_FILES, MAX_BYTES)?;
                return Ok(due);
            }
        }

        let tmp = dir.join(format!("pending-{}.tmp", Uuid::new_v4()));
        let result = (|| {
            {
                let guard = db_mutex.lock().map_err(|_| "DB_LOCK".to_string())?;
                let conn = guard.as_ref().ok_or("DB_CLOSED")?;
                let pages: u64 = conn
                    .pragma_query_value(None, "page_count", |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                let page_size: u64 = conn
                    .pragma_query_value(None, "page_size", |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                if pages.saturating_mul(page_size) > MAX_FILE_BYTES {
                    return Err("AUTOMATIC_BACKUP_SIZE_LIMIT".into());
                }
                write_backup(conn, &tmp, now_ms)?;
            }
            let bytes = fs::metadata(&tmp).map_err(io_error)?.len();
            if bytes > MAX_FILE_BYTES {
                return Err("AUTOMATIC_BACKUP_SIZE_LIMIT".into());
            }
            inspect_backup(&tmp, None)?;
            rotate(&files, MAX_FILES - 1, MAX_BYTES - bytes)?;
            let dest = dir.join(format!(
                "auto-{:013}-{}.krono-backup",
                now_ms,
                Uuid::new_v4()
            ));
            fs::rename(&tmp, dest).map_err(io_error)?;
            Ok(now_ms.saturating_add(DAY_MS))
        })();
        if result.is_err() {
            for suffix in ["", "-journal", "-wal", "-shm"] {
                let mut name = tmp.as_os_str().to_owned();
                name.push(suffix);
                match fs::remove_file(PathBuf::from(name)) {
                    Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(io_error(e)),
                    _ => {}
                }
            }
        }
        result
    }

    pub fn root(&self) -> &Path {
        &self.root
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::database::open_database;

    struct Folder(PathBuf);
    impl Folder {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("krono-backup-test-{}", Uuid::new_v4()));
            fs::create_dir(&root).unwrap();
            Self(root)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    const NOW: i64 = 1_795_700_000_000;

    #[test]
    fn recognizes_original_names_and_does_not_repeat_a_daily_backup() {
        let folder = Folder::new();
        let db = Arc::new(Mutex::new(Some(
            open_database(Path::new(":memory:")).unwrap(),
        )));
        let service = AutomaticBackup::new(folder.0.clone());
        service.run_if_due(&db, NOW);
        assert_eq!(service.status().last_backup_utc_ms, Some(NOW));
        let reopened = AutomaticBackup::new(folder.0.clone());
        reopened.run_if_due(&db, NOW + 45_000);
        reopened.run_if_due(&db, NOW + DAY_MS - 1);
        let dir = reopened.directory().unwrap();
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        reopened.run_if_due(&db, NOW + DAY_MS);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        assert!(reopened.status().error.is_none());
    }

    #[test]
    fn cleans_old_owned_files_and_rotates_even_with_recent_backup() {
        let folder = Folder::new();
        let service = AutomaticBackup::new(folder.0.clone());
        let dir = service.directory().unwrap();
        for n in 0..10 {
            fs::write(
                dir.join(format!("auto-{}-{}.krono-backup", NOW - n, Uuid::new_v4())),
                [0],
            )
            .unwrap();
        }
        let recent = dir.join(format!("pending-{}.tmp", Uuid::new_v4()));
        fs::write(&recent, []).unwrap();
        let orphan = dir.join(format!("pending-{}.tmp-journal", Uuid::new_v4()));
        let alien = dir.join("pending-xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.tmp");
        for path in [&orphan, &alien] {
            fs::File::create(path)
                .unwrap()
                .set_modified(std::time::SystemTime::UNIX_EPOCH + Duration::from_secs(86_400))
                .unwrap();
        }
        service.run_if_due(&Arc::new(Mutex::new(None)), NOW);
        assert!(service.status().error.is_none());
        assert_eq!(list_files(&dir, false).unwrap().len(), 7);
        assert!(!orphan.exists());
        assert!(alien.exists() && recent.exists());
        assert_eq!(service.status().last_backup_utc_ms, Some(NOW));
    }

    #[test]
    fn rotation_checks_byte_budget_and_propagates_delete_failures() {
        let folder = Folder::new();
        for n in 0..4 {
            fs::write(
                folder
                    .0
                    .join(format!("auto-{}-{}.krono-backup", NOW + n, Uuid::new_v4())),
                [0; 10],
            )
            .unwrap();
        }
        let files = list_files(&folder.0, false).unwrap();
        rotate(&files, 7, 25).unwrap();
        assert_eq!(list_files(&folder.0, false).unwrap().len(), 2);
        assert!(rotate(&files, 7, 25).is_err());
    }

    #[test]
    fn failed_attempt_waits_before_trying_again() {
        let folder = Folder::new();
        let service = AutomaticBackup::new(folder.0.clone());
        let db = Arc::new(Mutex::new(None));
        service.run_if_due(&db, NOW);
        assert!(service.status().error.is_some());
        *db.lock().unwrap() = Some(open_database(Path::new(":memory:")).unwrap());
        service.run_if_due(&db, NOW + 45_000);
        assert_eq!(service.status().last_backup_utc_ms, None);
        service.run_if_due(&db, NOW + RETRY_MS);
        assert_eq!(service.status().last_backup_utc_ms, Some(NOW + RETRY_MS));
    }
}
