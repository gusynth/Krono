use crate::domain::time::civil_date;
use crate::domain::timer::TimerSession;
use rusqlite::{params, Connection};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
#[cfg(target_os = "linux")]
use std::process::Command;

#[cfg(target_os = "linux")]
fn has_nocow(path: &Path) -> Option<bool> {
    let attrs = Command::new("lsattr")
        .args(["-d", "--"])
        .arg(path)
        .output()
        .ok()?;
    if !attrs.status.success() {
        return None;
    }
    let output = String::from_utf8_lossy(&attrs.stdout);
    Some(output.split_ascii_whitespace().next()?.contains('C'))
}

pub fn apply_linux_btrfs_nocow(db_path: &Path) {
    #[cfg(target_os = "linux")]
    {
        let Some(dir) = db_path.parent() else { return };
        let Ok(fs_type) = Command::new("stat")
            .args(["-f", "-c", "%T", "--"])
            .arg(dir)
            .output()
        else {
            eprintln!("Krono: nao foi possivel verificar o sistema de arquivos dos dados.");
            return;
        };
        if !fs_type.status.success() {
            eprintln!("Krono: nao foi possivel verificar o sistema de arquivos dos dados.");
            return;
        }
        if String::from_utf8_lossy(&fs_type.stdout).trim() != "btrfs" {
            return;
        }
        if has_nocow(dir) != Some(true) {
            let applied = Command::new("chattr")
                .args(["+C", "--"])
                .arg(dir)
                .output()
                .is_ok_and(|output| output.status.success());
            if !applied || has_nocow(dir) != Some(true) {
                eprintln!("Krono: NOCOW nao confirmado no diretorio de dados.");
            }
        }
        // Btrfs only permits changing NOCOW on empty files. Existing data stays in place.
        for path in [
            db_path.to_path_buf(),
            db_path.with_file_name("krono.sqlite-wal"),
        ] {
            if path.exists() && has_nocow(&path) != Some(true) {
                eprintln!(
                    "Krono: NOCOW nao confirmado para {} existente.",
                    path.file_name().unwrap_or_default().to_string_lossy()
                );
            }
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = db_path;
}

fn is_symlink(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => Ok(meta.file_type().is_symlink()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!("METADATA_ERROR:{e}")),
    }
}

pub fn assert_storage_present(root: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(root).map_err(|_| "STORAGE_FILES_UNAVAILABLE".to_string())?;
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return Err("STORAGE_FILES_UNAVAILABLE".to_string());
    }
    let known = root.join("data-initialized").exists()
        || root.join("staging").exists()
        || root.join("backups").exists()
        || root.join("rescue").exists();

    let data = root.join("data");
    if !data.exists() {
        if known {
            return Err("STORAGE_FILES_UNAVAILABLE".to_string());
        }
        return Ok(());
    }
    let dir_meta =
        fs::symlink_metadata(&data).map_err(|_| "STORAGE_FILES_UNAVAILABLE".to_string())?;
    if !dir_meta.is_dir() || dir_meta.file_type().is_symlink() {
        return Err("STORAGE_FILES_UNAVAILABLE".to_string());
    }
    let db_path = data.join("krono.sqlite");
    if let Ok(db_meta) = fs::symlink_metadata(&db_path) {
        if !db_meta.is_file() || db_meta.file_type().is_symlink() || db_meta.len() == 0 {
            return Err("STORAGE_FILES_UNAVAILABLE".to_string());
        }
        return Ok(());
    }
    if known {
        return Err("STORAGE_FILES_UNAVAILABLE".to_string());
    }
    for name in [
        "krono.sqlite-wal",
        "krono.sqlite-shm",
        "krono.sqlite-journal",
    ] {
        if data.join(name).exists() {
            return Err("STORAGE_FILES_UNAVAILABLE".to_string());
        }
    }
    Ok(())
}

pub fn mark_storage_initialized(root: &Path) -> Result<(), String> {
    let marker = root.join("data-initialized");
    if marker.exists() {
        if is_symlink(&marker)? {
            return Err("STORAGE_FILES_UNAVAILABLE".to_string());
        }
        return Ok(());
    }
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&marker)
        .map_err(|e| format!("STORAGE_INIT_FAILED:{e}"))?;
    file.write_all(b"Krono data v1\n")
        .map_err(|e| format!("STORAGE_INIT_FAILED:{e}"))?;
    file.sync_all()
        .map_err(|e| format!("STORAGE_INIT_FAILED:{e}"))?;
    Ok(())
}

pub fn verify_storage_files(db_path: &Path) -> Result<(), String> {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let candidate = Path::new(&format!("{}{}", db_path.display(), suffix)).to_path_buf();
        if !candidate.exists() {
            continue;
        }
        let meta =
            fs::symlink_metadata(&candidate).map_err(|_| "STORAGE_LINK_REFUSED".to_string())?;
        if !meta.is_file() || meta.file_type().is_symlink() {
            return Err("STORAGE_LINK_REFUSED".to_string());
        }
    }
    Ok(())
}

pub fn verify_integrity(conn: &Connection) -> Result<(), String> {
    let quick: String = conn
        .pragma_query_value(None, "quick_check", |row| row.get(0))
        .map_err(|e| format!("QUICK_CHECK:{e}"))?;
    if quick != "ok" {
        return Err("STORAGE_INTEGRITY_FAILED".to_string());
    }
    let mut fk_stmt = conn
        .prepare("PRAGMA foreign_key_check")
        .map_err(|e| format!("FK_CHECK:{e}"))?;
    let has_fk_error = fk_stmt
        .exists([])
        .map_err(|e| format!("FK_CHECK_EXEC:{e}"))?;
    if has_fk_error {
        return Err("STORAGE_INTEGRITY_FAILED".to_string());
    }
    Ok(())
}

pub fn open_database(path: &Path) -> Result<Connection, String> {
    let mut conn = if path == Path::new(":memory:") {
        Connection::open_in_memory().map_err(|e| format!("DB_OPEN:{e}"))?
    } else {
        Connection::open(path).map_err(|e| format!("DB_OPEN:{e}"))?
    };
    conn.busy_timeout(std::time::Duration::from_millis(1500))
        .map_err(|e| format!("DB_TIMEOUT:{e}"))?;
    conn.set_prepared_statement_cache_capacity(64);

    let schema: i32 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|e| format!("USER_VERSION:{e}"))?;
    if !(0..=5).contains(&schema) {
        return Err("SCHEMA_UNSUPPORTED".to_string());
    }

    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -8000;",
    )
    .map_err(|e| format!("FK_ON:{e}"))?;
    if path != Path::new(":memory:") {
        let _: String = conn
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .unwrap_or_default();
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(|e| format!("WAL:{e}"))?;
        let _ = conn.pragma_update(None, "mmap_size", 67_108_864i64);
    }
    #[cfg(target_os = "linux")]
    {
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(|e| format!("SYNC:{e}"))?;
    }
    #[cfg(not(target_os = "linux"))]
    {
        conn.pragma_update(None, "synchronous", "FULL")
            .map_err(|e| format!("SYNC:{e}"))?;
    }

    if schema == 5 {
        return Ok(conn);
    }

    let tx = conn.transaction().map_err(|e| format!("MIGRATE_TX:{e}"))?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY CHECK(version > 0));",
    )
    .map_err(|e| format!("MIGRATE_INIT:{e}"))?;

    if schema < 1 {
        tx.execute("INSERT INTO schema_migrations VALUES (1)", [])
            .map_err(|e| format!("MIGRATE_1:{e}"))?;
    }
    if schema < 2 {
        tx.execute_batch(
            "CREATE TABLE timer_head (id INTEGER PRIMARY KEY CHECK(id = 1), payload TEXT NOT NULL);
             CREATE TABLE timer_commands (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL);
             CREATE TABLE focus_sessions (
               id TEXT PRIMARY KEY,
               phase TEXT NOT NULL CHECK(phase IN ('focus','short-break','long-break','free')),
               outcome TEXT NOT NULL CHECK(outcome IN ('completed','interrupted')),
               timezone TEXT NOT NULL,
               started_utc INTEGER NOT NULL,
               completed_utc INTEGER NOT NULL,
               active_ms INTEGER NOT NULL CHECK(active_ms >= 0),
               eligible_ms INTEGER NOT NULL CHECK(eligible_ms >= 0 AND eligible_ms <= active_ms),
               payload TEXT NOT NULL
             );
             CREATE INDEX focus_sessions_period ON focus_sessions(completed_utc, id);
             CREATE TABLE focus_segments (
               session_id TEXT NOT NULL REFERENCES focus_sessions(id),
               ordinal INTEGER NOT NULL,
               start_utc INTEGER NOT NULL,
               duration_ms INTEGER NOT NULL CHECK(duration_ms >= 0),
               PRIMARY KEY(session_id, ordinal)
             );
             CREATE TABLE focus_daily_credit (
               session_id TEXT NOT NULL REFERENCES focus_sessions(id),
               local_date TEXT NOT NULL,
               duration_ms INTEGER NOT NULL CHECK(duration_ms > 0),
               PRIMARY KEY(session_id, local_date)
             );
             CREATE INDEX focus_credit_period ON focus_daily_credit(local_date);
             CREATE TABLE focus_events (
               session_id TEXT NOT NULL REFERENCES focus_sessions(id),
               kind TEXT NOT NULL,
               delivery TEXT NOT NULL CHECK(delivery IN ('pending','delivered')),
               PRIMARY KEY(session_id, kind)
             );",
        )
        .map_err(|e| format!("MIGRATE_2:{e}"))?;
        tx.execute("INSERT INTO schema_migrations VALUES (2)", [])
            .map_err(|e| format!("MIGRATE_2_MARK:{e}"))?;
    }
    if schema < 3 {
        tx.execute_batch(
            "CREATE TABLE desktop_preferences (id INTEGER PRIMARY KEY CHECK(id = 1), payload TEXT NOT NULL);
             CREATE TABLE desktop_alerts (
               session_id TEXT PRIMARY KEY REFERENCES focus_sessions(id),
               notification TEXT NOT NULL,
               sound TEXT NOT NULL,
               dismissed INTEGER NOT NULL CHECK(dismissed IN (0,1))
             );
             CREATE INDEX desktop_alerts_unread ON desktop_alerts(dismissed);
             CREATE INDEX focus_events_pending ON focus_events(delivery, session_id);",
        )
        .map_err(|e| format!("MIGRATE_3:{e}"))?;
        tx.execute("INSERT INTO schema_migrations VALUES (3)", [])
            .map_err(|e| format!("MIGRATE_3_MARK:{e}"))?;
    }
    if schema < 4 {
        tx.execute_batch(
            "CREATE TABLE habits (
               id TEXT PRIMARY KEY,
               name TEXT NOT NULL,
               kind TEXT NOT NULL CHECK(kind IN ('action','time')),
               timezone TEXT NOT NULL,
               created_date TEXT NOT NULL
             );
             CREATE TABLE habit_versions (
               habit_id TEXT NOT NULL REFERENCES habits(id),
               effective_date TEXT NOT NULL,
               payload TEXT NOT NULL,
               PRIMARY KEY(habit_id, effective_date)
             );
             CREATE TABLE habit_checks (
               habit_id TEXT NOT NULL REFERENCES habits(id),
               local_date TEXT NOT NULL,
               PRIMARY KEY(habit_id, local_date)
             );
             CREATE TABLE habit_contributions (
               session_id TEXT NOT NULL REFERENCES focus_sessions(id),
               habit_id TEXT NOT NULL REFERENCES habits(id),
               local_date TEXT NOT NULL,
               duration_ms INTEGER NOT NULL CHECK(duration_ms > 0),
               PRIMARY KEY(session_id, habit_id, local_date)
             );
             CREATE INDEX habit_credit_period ON habit_contributions(habit_id, local_date);
             CREATE TABLE habit_commands (
               id TEXT PRIMARY KEY,
               fingerprint TEXT NOT NULL,
               created_utc INTEGER NOT NULL
             );
             CREATE TABLE habit_state (
               id INTEGER PRIMARY KEY CHECK(id=1),
               revision INTEGER NOT NULL,
               selected_id TEXT REFERENCES habits(id)
             );
             INSERT INTO habit_state VALUES (1, 0, NULL);",
        )
        .map_err(|e| format!("MIGRATE_4:{e}"))?;
        tx.execute("INSERT INTO schema_migrations VALUES (4)", [])
            .map_err(|e| format!("MIGRATE_4_MARK:{e}"))?;
    }
    if schema < 5 {
        migrate_production(&tx)?;
    }
    tx.pragma_update(None, "user_version", 5)
        .map_err(|e| format!("USER_VERSION_SET:{e}"))?;
    tx.commit().map_err(|e| format!("MIGRATE_COMMIT:{e}"))?;

    Ok(conn)
}

fn migrate_production(tx: &rusqlite::Transaction<'_>) -> Result<(), String> {
    tx.execute_batch(
        "ALTER TABLE focus_sessions ADD COLUMN completion_date TEXT NOT NULL DEFAULT '';
         ALTER TABLE focus_sessions ADD COLUMN habit_id TEXT REFERENCES habits(id);
         CREATE TABLE production_goal_versions (
           scope TEXT NOT NULL,
           cadence TEXT NOT NULL CHECK(cadence IN ('daily','weekly')),
           effective_date TEXT NOT NULL,
           timezone TEXT NOT NULL,
           target_ms INTEGER CHECK(target_ms IS NULL OR target_ms > 0),
           created_utc INTEGER NOT NULL,
           PRIMARY KEY(scope, cadence, effective_date)
         );
         CREATE TABLE production_goal_state (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
         INSERT INTO production_goal_state VALUES (1, 0);
         CREATE TABLE production_goal_commands (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, created_utc INTEGER NOT NULL);",
    )
    .map_err(|e| format!("MIGRATE_5_DDL:{e}"))?;

    let mut after: i64 = 0;
    loop {
        let rows: Vec<(i64, String, i64, String)> = {
            let mut stmt = tx
                .prepare(
                    "SELECT rowid, timezone, completed_utc, payload FROM focus_sessions WHERE rowid > ? ORDER BY rowid LIMIT 500",
                )
                .map_err(|e| format!("MIGRATE_5_SELECT:{e}"))?;
            let mapped = stmt
                .query_map(params![after], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })
                .map_err(|e| format!("MIGRATE_5_MAP:{e}"))?;
            mapped
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?
        };
        if rows.is_empty() {
            break;
        }
        for (seq, tz, completed_utc, payload) in &rows {
            let session: TimerSession =
                serde_json::from_str(payload).map_err(|e| format!("MIGRATE_5_JSON:{e}"))?;
            let comp_date = civil_date(*completed_utc, tz)?;
            tx.execute(
                "UPDATE focus_sessions SET completion_date = ?, habit_id = ? WHERE rowid = ?",
                params![comp_date, session.habit_id_str(), seq],
            )
            .map_err(|e| format!("MIGRATE_5_UPDATE:{e}"))?;
            after = *seq;
        }
    }

    tx.execute_batch(
        "CREATE INDEX focus_completion_date ON focus_sessions(completion_date);
         CREATE INDEX focus_habit_date ON focus_sessions(habit_id, completion_date);
         CREATE INDEX focus_habit_history ON focus_sessions(habit_id, completed_utc, id);
         INSERT INTO schema_migrations VALUES (5);",
    )
    .map_err(|e| format!("MIGRATE_5_IDX:{e}"))?;
    Ok(())
}
