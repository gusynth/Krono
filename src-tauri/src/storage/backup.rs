use crate::domain::habits::HabitVersion;
use crate::domain::time::{
    allocate_days, civil_date, validate_local_date, validate_timezone, Segment,
};
use crate::domain::timer::{active_ms, duration, TimerPhase, TimerSession, TimerState};
use crate::storage::database::open_database;
use crate::storage::desktop_repo::{DesktopPreferences, ALLOWED_DELIVERIES};
use crate::storage::timer_repo;
use rusqlite::{backup::Backup, params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::path::Path;
use std::time::Duration;

pub const BACKUP_APPLICATION_ID: i32 = 0x4b524e4f;
pub const MAX_BACKUP_BYTES: u64 = 512 * 1024 * 1024;
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

pub const ALLOWED_BACKUP_VERSIONS: &[&str] = &[
    "0.1.0", "1.0.0", "1.0.1", "1.0.2", "1.0.90", "1.0.91", "1.0.92", "1.0.93", "1.0.94", "1.0.95",
    "1.1.0", "1.1.90", "1.1.91", "1.1.92", "1.1.93", "1.1.94", "1.1.95", "1.1.96", "1.2.0",
    "1.3.0", "1.3.1", "1.4.0",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub format: i64,
    pub schema: i64,
    pub app_version: String,
    pub created_utc_ms: i64,
    pub sessions: i64,
    pub habits: i64,
    pub bytes: u64,
    pub digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReply {
    pub code: String,
    pub summary: Option<BackupSummary>,
    pub token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rescue: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestoreRequest {
    pub token: String,
    pub confirm_replacement: bool,
    #[serde(default)]
    pub rescue: Option<bool>,
}

fn require_valid(cond: bool) -> Result<(), String> {
    if cond {
        Ok(())
    } else {
        Err("INVALID_BACKUP".to_string())
    }
}

pub fn file_digest(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("DIGEST_OPEN:{e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("DIGEST_READ:{e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn sync_file(path: &Path) -> Result<(), String> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .map_err(|e| format!("SYNC_OPEN:{e}"))?;
    file.sync_all().map_err(|e| format!("SYNC_ALL:{e}"))
}

fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

fn user_tables(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT name FROM sqlite_master
             WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'backup_manifest'
             ORDER BY name",
        )
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let rows = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| "INVALID_BACKUP".to_string())
}

fn table_columns_sig(
    conn: &Connection,
    table: &str,
) -> Result<Vec<(i64, String, String, i64, Option<String>, i64)>, String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info({})", quote_ident(table)))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        })
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| "INVALID_BACKUP".to_string())
}

fn sorted_allocations(segments: &[Segment], tz: &str) -> Result<Vec<(String, i64)>, String> {
    let mut sum: BTreeMap<String, i64> = BTreeMap::new();
    for seg in segments {
        if seg.duration_ms == 0 {
            continue;
        }
        let first = civil_date(seg.start_utc_ms, tz).map_err(|_| "INVALID_BACKUP".to_string())?;
        let last = civil_date(seg.start_utc_ms + seg.duration_ms - 1, tz)
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        if first == last {
            *sum.entry(first).or_insert(0) += seg.duration_ms;
        } else {
            for day in allocate_days(std::slice::from_ref(seg), tz)
                .map_err(|_| "INVALID_BACKUP".to_string())?
            {
                *sum.entry(day.date).or_insert(0) += day.duration_ms;
            }
        }
    }
    Ok(sum.into_iter().collect())
}

fn validate_data(db: &Connection) -> Result<(), String> {
    let integrity: String = db
        .pragma_query_value(None, "integrity_check", |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(integrity == "ok")?;

    let mut fk_stmt = db
        .prepare("PRAGMA foreign_key_check")
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let has_fk = fk_stmt
        .exists([])
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(!has_fk)?;

    let triggers_views: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type IN ('trigger', 'view')",
            [],
            |r| r.get(0),
        )
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(triggers_views == 0)?;

    let model = open_database(Path::new(":memory:")).map_err(|_| "INVALID_BACKUP".to_string())?;
    let db_tables = user_tables(db)?;
    let model_tables = user_tables(&model)?;
    require_valid(db_tables == model_tables)?;
    for table in &model_tables {
        require_valid(table_columns_sig(db, table)? == table_columns_sig(&model, table)?)?;
    }

    let migrations: Vec<i64> = {
        let mut s = db
            .prepare("SELECT version FROM schema_migrations ORDER BY version")
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let m = s
            .query_map([], |r| r.get(0))
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        m.collect::<Result<Vec<_>, _>>()
            .map_err(|_| "INVALID_BACKUP".to_string())?
    };
    require_valid(migrations == vec![1, 2, 3, 4, 5])?;

    let head = timer_repo::load(db).map_err(|_| "INVALID_BACKUP".to_string())?;
    if let Some(ref sess) = head.session {
        if let Some(hid) = sess.habit_id_str() {
            let exists: Option<i32> = db
                .query_row(
                    "SELECT 1 FROM habits WHERE id = ? AND kind = 'time'",
                    params![hid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(exists.is_some())?;
        }
    }

    {
        let mut s = db
            .prepare("SELECT payload FROM desktop_preferences")
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        for raw in rows {
            let raw = raw.map_err(|_| "INVALID_BACKUP".to_string())?;
            let p: DesktopPreferences =
                serde_json::from_str(&raw).map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(p.is_valid())?;
        }
    }

    {
        let mut s = db
            .prepare("SELECT notification, sound FROM desktop_alerts")
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        for pair in rows {
            let (n, snd) = pair.map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(
                ALLOWED_DELIVERIES.contains(&n.as_str())
                    && ALLOWED_DELIVERIES.contains(&snd.as_str()),
            )?;
        }
    }

    {
        let mut s = db
            .prepare(
                "SELECT id, phase, outcome, timezone, started_utc, completed_utc, active_ms, eligible_ms, payload, completion_date, habit_id
                 FROM focus_sessions",
            )
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, i64>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, Option<String>>(10)?,
                ))
            })
            .map_err(|_| "INVALID_BACKUP".to_string())?;

        for row in rows {
            let (
                id,
                phase,
                outcome,
                tz,
                started_utc,
                completed_utc,
                active_val,
                eligible_val,
                payload,
                comp_date,
                habit_id,
            ) = row.map_err(|_| "INVALID_BACKUP".to_string())?;
            let sess: TimerSession =
                serde_json::from_str(&payload).map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(sess.is_valid())?;
            require_valid(
                completed_utc >= 0 && matches!(outcome.as_str(), "completed" | "interrupted"),
            )?;
            require_valid(
                sess.id == id
                    && sess.phase.as_str() == phase
                    && sess.timezone == tz
                    && sess.started_utc_ms == started_utc
                    && sess.habit_id_str() == habit_id.as_deref(),
            )?;
            let expected_comp_date =
                civil_date(completed_utc, &tz).map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(expected_comp_date == comp_date && active_ms(Some(&sess)) == active_val)?;

            let limit = duration(sess.phase, Some(&sess.preset));
            if let Some(lim) = limit {
                require_valid(if outcome == "completed" {
                    active_val == lim
                } else {
                    active_val <= lim
                })?;
            }
            let expected_eligible = if outcome == "completed"
                && matches!(sess.phase, TimerPhase::Focus | TimerPhase::Free)
            {
                active_val
            } else {
                0
            };
            require_valid(eligible_val == expected_eligible)?;

            let db_segments: Vec<Segment> = {
                let mut seg_stmt = db
                    .prepare("SELECT start_utc, duration_ms FROM focus_segments WHERE session_id = ? ORDER BY ordinal")
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                let mapped = seg_stmt
                    .query_map(params![id], |r| {
                        Ok(Segment {
                            start_utc_ms: r.get(0)?,
                            duration_ms: r.get(1)?,
                        })
                    })
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                mapped
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "INVALID_BACKUP".to_string())?
            };
            require_valid(db_segments == sess.segments)?;

            let db_credits: Vec<(String, i64)> = {
                let mut c_stmt = db
                    .prepare("SELECT local_date, duration_ms FROM focus_daily_credit WHERE session_id = ? ORDER BY local_date")
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                let mapped = c_stmt
                    .query_map(params![id], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                mapped
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "INVALID_BACKUP".to_string())?
            };
            let expected_credits = if eligible_val > 0 {
                sorted_allocations(&sess.segments, &sess.timezone)?
            } else {
                Vec::new()
            };
            require_valid(db_credits == expected_credits)?;

            let habit_tz: Option<String> = if let Some(hid) = sess.habit_id_str() {
                let found: Option<String> = db
                    .query_row(
                        "SELECT timezone FROM habits WHERE id = ? AND kind = 'time'",
                        params![hid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                require_valid(found.is_some())?;
                found
            } else {
                None
            };

            let db_contribs: Vec<(String, i64)> = {
                let mut hc_stmt = db
                    .prepare("SELECT local_date, duration_ms FROM habit_contributions WHERE session_id = ? ORDER BY local_date")
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                let mapped = hc_stmt
                    .query_map(params![id], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                mapped
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "INVALID_BACKUP".to_string())?
            };
            let expected_contribs = match habit_tz {
                Some(ref htz) if eligible_val > 0 => sorted_allocations(&sess.segments, htz)?,
                _ => Vec::new(),
            };
            require_valid(db_contribs == expected_contribs)?;
        }
    }

    let credit_mismatch: Option<String> = db
        .query_row(
            "SELECT s.id FROM focus_sessions s
             LEFT JOIN (SELECT session_id, SUM(duration_ms) AS total FROM focus_daily_credit GROUP BY session_id) c ON c.session_id = s.id
             WHERE s.eligible_ms <> COALESCE(c.total, 0) LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(credit_mismatch.is_none())?;

    let contrib_mismatch: Option<String> = db
        .query_row(
            "SELECT c.session_id FROM habit_contributions c JOIN focus_sessions s ON s.id = c.session_id
             WHERE s.habit_id IS NULL OR s.habit_id <> c.habit_id LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(contrib_mismatch.is_none())?;

    let habit_count: i64 = db
        .query_row("SELECT COUNT(*) FROM habits", [], |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(habit_count <= 100)?;

    {
        let mut s = db
            .prepare("SELECT id, name, timezone, created_date FROM habits")
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        for r in rows {
            let (id, name, tz, cdate) = r.map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(
                uuid::Uuid::parse_str(&id).is_ok()
                    && !name.is_empty()
                    && name.chars().count() <= 80
                    && validate_local_date(&cdate)
                    && validate_timezone(&tz),
            )?;
            let has_ver: Option<i32> = db
                .query_row(
                    "SELECT 1 FROM habit_versions WHERE habit_id = ?",
                    params![id],
                    |rw| rw.get(0),
                )
                .optional()
                .map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(has_ver.is_some())?;
        }
    }

    {
        let mut s = db
            .prepare("SELECT effective_date, payload FROM habit_versions")
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        for r in rows {
            let (eff, payload) = r.map_err(|_| "INVALID_BACKUP".to_string())?;
            let ver: HabitVersion =
                serde_json::from_str(&payload).map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(ver.is_valid() && ver.date == eff)?;
        }
    }

    for table in ["habit_checks", "habit_contributions", "focus_daily_credit"] {
        let mut s = db
            .prepare(&format!("SELECT local_date FROM {table}"))
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        for d in rows {
            let d = d.map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(validate_local_date(&d))?;
        }
    }

    let (h_rev, h_sel): (i64, Option<String>) = db
        .query_row(
            "SELECT revision, selected_id FROM habit_state WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(
        h_rev >= 0
            && h_sel
                .as_deref()
                .map(|id| uuid::Uuid::parse_str(id).is_ok())
                .unwrap_or(true),
    )?;

    let g_rev: i64 = db
        .query_row(
            "SELECT revision FROM production_goal_state WHERE id = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(g_rev >= 0)?;

    {
        let mut s = db
            .prepare(
                "SELECT scope, cadence, effective_date, timezone, target_ms FROM production_goal_versions",
            )
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        let rows = s
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<i64>>(4)?,
                ))
            })
            .map_err(|_| "INVALID_BACKUP".to_string())?;
        for r in rows {
            let (scope, cadence, eff, tz, target_ms) =
                r.map_err(|_| "INVALID_BACKUP".to_string())?;
            require_valid(validate_local_date(&eff) && validate_timezone(&tz))?;
            if scope != "global" {
                require_valid(scope.starts_with("habit:"))?;
                let hid = &scope[6..];
                let exists: Option<i32> = db
                    .query_row(
                        "SELECT 1 FROM habits WHERE id = ? AND kind = 'time'",
                        params![hid],
                        |rw| rw.get(0),
                    )
                    .optional()
                    .map_err(|_| "INVALID_BACKUP".to_string())?;
                require_valid(exists.is_some())?;
            }
            require_valid(matches!(cadence.as_str(), "daily" | "weekly"))?;
            if let Some(t) = target_ms {
                let max_t = if cadence == "daily" {
                    86_400_000
                } else {
                    604_800_000
                };
                require_valid(t > 0 && t <= max_t)?;
            }
        }
    }

    Ok(())
}

pub fn inspect_backup(path: &Path, expected_digest: Option<&str>) -> Result<BackupSummary, String> {
    let meta = fs::metadata(path).map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(meta.is_file() && meta.len() > 0 && meta.len() <= MAX_BACKUP_BYTES)?;
    let actual_digest = file_digest(path)?;
    if let Some(exp) = expected_digest {
        require_valid(exp == actual_digest)?;
    }

    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|_| "INVALID_BACKUP".to_string())?;
    db.busy_timeout(Duration::from_millis(1500))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let _ = db.pragma_update(None, "query_only", "ON");
    let _ = db.pragma_update(None, "trusted_schema", "OFF");

    let app_id: i32 = db
        .pragma_query_value(None, "application_id", |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let user_ver: i32 = db
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let journal: String = db
        .pragma_query_value(None, "journal_mode", |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(app_id == BACKUP_APPLICATION_ID && user_ver == 5 && journal == "delete")?;

    let manifest_count: i64 = db
        .query_row("SELECT COUNT(*) FROM backup_manifest", [], |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(manifest_count == 1)?;

    let (id, format, schema, app_version, created_utc): (i64, i64, i64, String, i64) = db
        .query_row(
            "SELECT id, format, schema, app_version, created_utc FROM backup_manifest WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    require_valid(
        id == 1
            && format == 1
            && schema == 5
            && created_utc >= 0
            && (ALLOWED_BACKUP_VERSIONS.contains(&app_version.as_str())
                || app_version == APP_VERSION),
    )?;

    validate_data(&db)?;

    let sessions: i64 = db
        .query_row("SELECT COUNT(*) FROM focus_sessions", [], |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;
    let habits: i64 = db
        .query_row("SELECT COUNT(*) FROM habits", [], |r| r.get(0))
        .map_err(|_| "INVALID_BACKUP".to_string())?;

    Ok(BackupSummary {
        format,
        schema,
        app_version,
        created_utc_ms: created_utc,
        sessions,
        habits,
        bytes: meta.len(),
        digest: actual_digest,
    })
}

pub fn write_backup(src_db: &Connection, dest_path: &Path, now_utc_ms: i64) -> Result<(), String> {
    {
        let mut dst = Connection::open(dest_path).map_err(|e| format!("BACKUP_OPEN:{e}"))?;
        let backup = Backup::new(src_db, &mut dst).map_err(|e| format!("BACKUP_INIT:{e}"))?;
        backup
            .run_to_completion(100, Duration::from_millis(5), None)
            .map_err(|e| format!("BACKUP_RUN:{e}"))?;
    }
    {
        let mut copy = Connection::open(dest_path).map_err(|e| format!("BACKUP_REOPEN:{e}"))?;
        copy.pragma_update(None, "journal_mode", "DELETE")
            .map_err(|e| format!("BACKUP_JOURNAL:{e}"))?;
        copy.pragma_update(None, "synchronous", "FULL")
            .map_err(|e| format!("BACKUP_SYNC:{e}"))?;
        let tx = copy.transaction().map_err(|e| e.to_string())?;
        tx.execute_batch(
            "DROP TABLE IF EXISTS backup_manifest;
             CREATE TABLE backup_manifest(
               id INTEGER PRIMARY KEY CHECK(id=1),
               format INTEGER NOT NULL,
               schema INTEGER NOT NULL,
               app_version TEXT NOT NULL,
               created_utc INTEGER NOT NULL
             );",
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO backup_manifest VALUES (1, 1, 5, ?, ?)",
            params![APP_VERSION, now_utc_ms],
        )
        .map_err(|e| e.to_string())?;
        tx.pragma_update(None, "application_id", BACKUP_APPLICATION_ID)
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
    }
    sync_file(dest_path)
}

pub fn create_backup(
    src_db: &Connection,
    dest_path: &Path,
    now_utc_ms: i64,
) -> Result<BackupSummary, String> {
    write_backup(src_db, dest_path, now_utc_ms)?;
    inspect_backup(dest_path, None)
}

pub fn replace_from_backup(db: &mut Connection, backup_path: &Path) -> Result<(), String> {
    db.execute(
        "ATTACH DATABASE ? AS incoming",
        params![backup_path.to_string_lossy().to_string()],
    )
    .map_err(|e| format!("ATTACH:{e}"))?;

    let replace_res = (|| -> Result<(), String> {
        let names = user_tables(db)?;
        let tx = db.transaction().map_err(|e| e.to_string())?;
        tx.pragma_update(None, "defer_foreign_keys", "ON")
            .map_err(|e| e.to_string())?;
        for table in &names {
            tx.execute(&format!("DELETE FROM main.{}", quote_ident(table)), [])
                .map_err(|e| e.to_string())?;
        }
        for table in &names {
            let cols: Vec<String> = {
                let mut s = tx
                    .prepare(&format!("PRAGMA main.table_info({})", quote_ident(table)))
                    .map_err(|e| e.to_string())?;
                let m = s
                    .query_map([], |r| r.get::<_, String>(1))
                    .map_err(|e| e.to_string())?;
                m.collect::<Result<Vec<_>, _>>()
                    .map_err(|e| e.to_string())?
            };
            let col_list = cols
                .iter()
                .map(|c| quote_ident(c))
                .collect::<Vec<_>>()
                .join(",");
            let qtable = quote_ident(table);
            tx.execute(
                &format!("INSERT INTO main.{qtable}({col_list}) SELECT {col_list} FROM incoming.{qtable}"),
                [],
            )
            .map_err(|e| e.to_string())?;
        }
        let has_fk = {
            let mut fk_stmt = tx
                .prepare("PRAGMA main.foreign_key_check")
                .map_err(|e| e.to_string())?;
            fk_stmt.exists([]).map_err(|e| e.to_string())?
        };
        require_valid(!has_fk)?;
        tx.commit().map_err(|e| e.to_string())
    })();

    let _ = db.execute_batch("DETACH DATABASE incoming;");
    replace_res
}

pub fn restore_backup(
    db: &mut Connection,
    backup_path: &Path,
    digest: &str,
    previous_path: &Path,
    now_utc_ms: i64,
) -> Result<(), String> {
    let head = timer_repo::load(db)?;
    require_valid(matches!(
        head.state,
        TimerState::Idle | TimerState::AwaitingNext
    ))?;
    inspect_backup(backup_path, Some(digest))?;
    create_backup(db, previous_path, now_utc_ms)?;
    replace_from_backup(db, backup_path)
}
