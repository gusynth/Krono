use super::*;
use crate::storage::database::open_database;
use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

fn start(phase: TimerPhase, automatic: bool) -> (TimerService, Anchor) {
    let db = open_database(Path::new(":memory:")).unwrap();
    start_with_database(db, phase, automatic)
}

fn start_with_database(
    db: Connection,
    phase: TimerPhase,
    automatic: bool,
) -> (TimerService, Anchor) {
    let svc = TimerService::new(Arc::new(Mutex::new(Some(db))), "UTC".into(), true);
    let mut revision = svc.initialize().revision;
    if automatic {
        let configured = svc.command(serde_json::json!({
            "commandId": uuid::Uuid::new_v4().to_string(), "expectedRevision": revision,
            "sessionId": null, "action": "configure", "configuration": {
                "focusMinutes": 25, "shortBreakMinutes": 5, "longBreakMinutes": 15,
                "longEvery": 4, "proportional": false, "autoAdvance": true
            }
        }));
        assert_eq!(configured.code, "ok");
        revision = configured.snapshot.revision;
    }
    let reply = svc.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(), "expectedRevision": revision,
        "sessionId": null, "action": "start", "phase": phase
    }));
    assert_eq!(reply.code, "ok");
    // Keep the simulated study period within one UTC day, even if tests run at midnight.
    let mut inner = svc.inner.lock().unwrap();
    let mut base = inner.anchor.unwrap();
    base.civil_ms = base.civil_ms.div_euclid(86_400_000) * 86_400_000 + 43_200_000;
    inner.anchor = Some(base);
    drop(inner);
    (svc, base)
}

fn after(base: Anchor, ms: i64) -> Anchor {
    Anchor {
        monotonic: base.monotonic + Duration::from_millis(ms as u64),
        civil_ms: base.civil_ms + ms,
    }
}

fn advance(svc: &TimerService, base: Anchor, intervals: i64) {
    for i in 1..=intervals {
        let end = i * CHECKPOINT_MS;
        let (_, remaining) = svc.next_wake_at(after(base, end - 1)).unwrap();
        assert_eq!(remaining, 1);
        let now = after(base, end);
        let (generation, remaining) = svc.next_wake_at(now).unwrap();
        assert_eq!(remaining, 0);
        let saved = svc.wake_at(generation, now).unwrap();
        assert_ne!(saved.state, TimerState::Recovering);
        assert_ne!(saved.state, TimerState::StorageError);
        assert!(svc.wake_at(generation, now).is_none());
    }
}

#[test]
fn uninterrupted_pomodoro_completes_once_and_honors_manual_or_auto() {
    for automatic in [false, true] {
        let (svc, base) = start(TimerPhase::Focus, automatic);
        advance(&svc, base, 100);
        let state = svc.read();
        if automatic {
            assert_eq!(state.phase, TimerPhase::ShortBreak);
            assert_eq!(state.state, TimerState::Running);
        } else {
            assert_eq!(state.next_phase, TimerPhase::ShortBreak);
            assert_eq!(state.state, TimerState::AwaitingNext);
        }
        let db = svc.db.lock().unwrap();
        let conn = db.as_ref().unwrap();
        assert_eq!(
            conn.query_row(
                "SELECT count(*), sum(eligible_ms) FROM focus_sessions",
                [],
                |r| { Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)) }
            )
            .unwrap(),
            (1, 1_500_000)
        );
        assert_eq!(
            conn.query_row("SELECT count(*) FROM focus_segments", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
}

struct TempDatabase(PathBuf);

impl TempDatabase {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("krono-timer-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        Self(path)
    }
}

impl Drop for TempDatabase {
    fn drop(&mut self) {
        for name in ["krono.sqlite", "krono.sqlite-wal", "krono.sqlite-shm"] {
            let _ = fs::remove_file(self.0.join(name));
        }
        let backups = self.0.join("automatic-backups");
        if let Ok(entries) = fs::read_dir(&backups) {
            for entry in entries.flatten() {
                let _ = fs::remove_file(entry.path());
            }
            let _ = fs::remove_dir(backups);
        }
        let _ = fs::remove_dir(&self.0);
    }
}

#[test]
fn two_hours_free_focus_keep_database_and_wal_growth_bounded() {
    let root = TempDatabase::new();
    let db_path = root.0.join("krono.sqlite");
    let wal_path = root.0.join("krono.sqlite-wal");
    let conn = open_database(&db_path).unwrap();
    let (svc, base) = start_with_database(conn, TimerPhase::Free, false);
    let page_size: u64 = {
        let db = svc.db.lock().unwrap();
        let conn = db.as_ref().unwrap();
        // Merge previous writes and measure only this session's periodic saves.
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .unwrap();
        conn.pragma_query_value(None, "page_size", |row| row.get(0))
            .unwrap()
    };
    let initial_db_bytes = fs::metadata(&db_path).unwrap().len();
    assert_eq!(fs::metadata(&wal_path).unwrap().len(), 0);

    const CHECKPOINTS: i64 = 480;
    advance(&svc, base, CHECKPOINTS);

    let db_bytes = fs::metadata(&db_path).unwrap().len();
    let wal_bytes = fs::metadata(&wal_path).unwrap().len();
    eprintln!(
        "480 periodic saves: SQLite {initial_db_bytes} -> {db_bytes} bytes, WAL {wal_bytes} bytes"
    );
    assert_eq!(db_bytes, initial_db_bytes);
    // SQLite WAL format uses a 32-byte header and a 24-byte header per page.
    assert!((page_size..=32 + CHECKPOINTS as u64 * (page_size + 24)).contains(&wal_bytes));

    let db = svc.db.lock().unwrap();
    let conn = db.as_ref().unwrap();
    let record = timer_repo::load(conn).unwrap();
    assert_eq!(record.state, TimerState::Running);
    let session = record.session.unwrap();
    assert_eq!(session.segments.len(), 1);
    assert_eq!(session.segments[0].duration_ms, 7_200_000);
    assert_eq!(
        conn.query_row("SELECT count(*) FROM timer_commands", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    drop(db);
    let restart = TimerService::new(svc.db.clone(), "UTC".into(), true);
    let recovered = restart.initialize();
    assert_eq!(recovered.state, TimerState::Recovering);
    assert_eq!(recovered.elapsed_ms, 7_200_000);
}

#[test]
fn delayed_wake_recovers_only_the_confirmed_portion() {
    let (svc, base) = start(TimerPhase::Free, false);
    advance(&svc, base, 1);
    let now = after(base, 90_000);
    let (generation, delay) = svc.next_wake_at(now).unwrap();
    assert_eq!(delay, 0);
    let recovered = svc.wake_at(generation, now).unwrap();
    assert_eq!(recovered.state, TimerState::Recovering);
    assert_eq!(recovered.elapsed_ms, CHECKPOINT_MS);
}

#[test]
fn checkpoint_retry_requires_exact_state_and_stale_write_is_rejected() {
    let (svc, base) = start(TimerPhase::Free, false);
    advance(&svc, base, 1);
    let mut db = svc.db.lock().unwrap();
    let conn = db.as_mut().unwrap();
    let record = svc.inner.lock().unwrap().record.clone();
    let mut retry = TimerCommit {
        expected_revision: record.revision - 1,
        record,
        command: TimerCommandMeta {
            id: uuid::Uuid::new_v4().to_string(),
            fingerprint: timer_repo::CHECKPOINT.into(),
        },
        result: None,
    };
    assert!(timer_repo::commit(conn, &retry).is_ok());
    retry.record.session.as_mut().unwrap().segments[0].duration_ms -= 1;
    assert_eq!(
        timer_repo::commit(conn, &retry).unwrap_err(),
        "REVISION_CONFLICT"
    );
}

#[test]
fn screen_lock_saves_a_pause_once() {
    let (svc, _) = start(TimerPhase::Focus, false);
    svc.inner.lock().unwrap().anchor = Some(TimerService::current_anchor());
    let (before, after) = svc.pause_for_screen_lock().unwrap();
    assert_eq!(before.state, TimerState::Running);
    assert_eq!(after.state, TimerState::Paused);
    assert_eq!(after.session_id, before.session_id);
    assert!(svc.pause_for_screen_lock().is_none());
    assert!(svc.next_wake_delay_ms().is_none());
    let db = svc.db.lock().unwrap();
    let record = timer_repo::load(db.as_ref().unwrap()).unwrap();
    assert_eq!(record.state, TimerState::Paused);
    assert_eq!(record.revision, after.revision);
}

#[test]
fn idle_day_with_reminder_keeps_database_unchanged_and_only_backs_up_when_due() {
    use crate::services::schedule::reminder_delay_ms;
    use crate::storage::auto_backup::AutomaticBackup;
    use chrono::{TimeZone, Utc};

    const DAY_MS: i64 = 86_400_000;
    const HOUR_MS: i64 = 3_600_000;
    let root = TempDatabase::new();
    let db_path = root.0.join("krono.sqlite");
    let conn = open_database(&db_path).unwrap();
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
        .unwrap();
    let timer = TimerService::new(Arc::new(Mutex::new(Some(conn))), "UTC".into(), true);
    timer.initialize();
    let initial_db = fs::read(&db_path).unwrap();
    let backup = AutomaticBackup::new(root.0.clone());
    let start = Utc.with_ymd_and_hms(2026, 11, 28, 8, 0, 0).unwrap();
    let start_ms = start.timestamp_millis();

    assert_eq!(backup.next_check_delay_ms(start_ms), 0);
    backup.run_if_due(&timer.db, start_ms);
    assert_eq!(backup.status().last_backup_utc_ms, Some(start_ms));
    assert_eq!(
        reminder_delay_ms(&start, "09:00", false),
        Some(HOUR_MS as u64)
    );

    let reminder_time = Utc.timestamp_millis_opt(start_ms + HOUR_MS).unwrap();
    assert_eq!(
        reminder_delay_ms(&reminder_time, "09:00", true),
        Some(DAY_MS as u64)
    );
    for now in [reminder_time.timestamp_millis(), start_ms + DAY_MS - 1] {
        assert!(timer
            .next_wake_at(Anchor {
                monotonic: Instant::now(),
                civil_ms: now
            })
            .is_none());
        assert_eq!(
            backup.next_check_delay_ms(now),
            (start_ms + DAY_MS - now) as u64
        );
        backup.run_if_due(&timer.db, now);
        assert_eq!(backup.status().last_backup_utc_ms, Some(start_ms));
    }
    let folder = root.0.join("automatic-backups");
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
    backup.run_if_due(&timer.db, start_ms + DAY_MS);
    assert_eq!(backup.status().last_backup_utc_ms, Some(start_ms + DAY_MS));
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
    assert_eq!(fs::read(&db_path).unwrap(), initial_db);
    assert_eq!(
        fs::metadata(root.0.join("krono.sqlite-wal")).unwrap().len(),
        0
    );
}
#[test]
fn focus_intention_survives_checkpoint_and_pause() {
    let db = open_database(Path::new(":memory:")).unwrap();
    let service = TimerService::new(Arc::new(Mutex::new(Some(db))), "UTC".into(), true);
    let initial = service.initialize();
    let started = service.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": initial.revision, "sessionId": null,
        "action": "start", "phase": "focus", "intention": "Conceitos iniciais"
    }));
    assert_eq!(started.code, "ok");
    let anchor = service.inner.lock().unwrap().anchor.unwrap();
    let deadline = after(anchor, CHECKPOINT_MS);
    let (generation, delay) = service.next_wake_at(deadline).unwrap();
    assert_eq!(delay, 0);
    let saved = service.wake_at(generation, deadline).unwrap();
    assert_eq!(saved.state, TimerState::Running);
    assert_eq!(
        serde_json::to_value(&saved).unwrap()["intention"],
        "Conceitos iniciais"
    );
    service.inner.lock().unwrap().anchor = Some(TimerService::current_anchor());
    let paused = service.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": saved.revision, "sessionId": saved.session_id, "action": "pause"
    }));
    assert_eq!(paused.code, "ok");
    assert_eq!(paused.snapshot.state, TimerState::Paused);
    assert_eq!(
        serde_json::to_value(&paused.snapshot).unwrap()["intention"],
        "Conceitos iniciais"
    );
}

#[test]
fn restore_reservation_rejects_concurrent_start_and_releases_on_failure() {
    let db = open_database(Path::new(":memory:")).unwrap();
    let timer = TimerService::new(Arc::new(Mutex::new(Some(db))), "UTC".into(), true);
    let revision = timer.initialize().revision;
    let start = || {
        serde_json::json!({
            "commandId": uuid::Uuid::new_v4().to_string(), "expectedRevision": revision,
            "sessionId": null, "action": "start", "phase": "focus"
        })
    };
    let reservation = timer.begin_restore(false).ok().unwrap();
    std::thread::scope(|scope| {
        let command = start();
        let timer = &timer;
        let reply = scope.spawn(move || timer.command(command)).join().unwrap();
        assert_eq!(reply.code, "conflict");
        assert_eq!(reply.snapshot.state, TimerState::Idle);
    });
    drop(reservation);
    assert_eq!(timer.command(start()).code, "ok");
    assert!(matches!(
        timer.begin_restore(false),
        Err(RestoreStartError::Busy)
    ));
}
