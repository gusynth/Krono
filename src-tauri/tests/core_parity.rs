use krono_lib::domain::habits::{scheduled, Frequency};
use krono_lib::domain::time::{allocate_days, civil_date, Segment};
use krono_lib::domain::timer::{Preset, TimerPhase, TimerRecord, TimerSession, TimerState};
use krono_lib::services::timer::TimerService;
use krono_lib::storage::backup::{
    create_backup, inspect_backup, restore_backup, BACKUP_APPLICATION_ID,
};
use krono_lib::storage::database::{open_database, verify_integrity, verify_storage_files};
use krono_lib::storage::habit_repo;
use krono_lib::storage::production_repo::{self, ProductionQuery};
use krono_lib::storage::timer_repo::{self, SessionOutcome, TimerCommandMeta, TimerCommit};
use rusqlite::params;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

fn temp_test_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("krono-rust-test-{tag}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn timezone_midnight_split_and_alternate_habits_match_typescript() {
    // 2026-11-26 23:50:00 em America/Sao_Paulo (UTC-3 = 2026-11-27 02:50:00Z)
    // Duração de 25 min (1_500_000 ms): 10 min em 2026-11-26 e 15 min em 2026-11-27!
    let start_utc = 1_795_747_800_000_i64; // 2026-11-27T02:50:00Z
    assert_eq!(
        civil_date(start_utc, "America/Sao_Paulo").unwrap(),
        "2026-11-26"
    );

    let alloc = allocate_days(
        &[Segment {
            start_utc_ms: start_utc,
            duration_ms: 1_500_000,
        }],
        "America/Sao_Paulo",
    )
    .unwrap();
    assert_eq!(alloc.len(), 2);
    assert_eq!(alloc[0].date, "2026-11-26");
    assert_eq!(alloc[0].duration_ms, 600_000);
    assert_eq!(alloc[1].date, "2026-11-27");
    assert_eq!(alloc[1].duration_ms, 900_000);

    let freq = Frequency::Alternate {
        anchor: "2026-11-20".to_string(),
    };
    assert!(scheduled("2026-11-20", &freq));
    assert!(!scheduled("2026-11-21", &freq));
    assert!(scheduled("2026-11-22", &freq));
}

#[test]
fn schema5_habits_sessions_garden_and_backup_0x4b524e4f_roundtrip() {
    let dir = temp_test_dir("roundtrip");
    let src_db_path = dir.join("src.sqlite");
    let backup_path = dir.join("test-1.0.95.krono-backup");
    let dst_db_path = dir.join("dst.sqlite");
    let prev_backup_path = dir.join("prev.krono-backup");

    let mut conn = open_database(&src_db_path).unwrap();
    let now_ms = 1_795_700_000_000_i64;
    let tz = "America/Sao_Paulo";
    let habit_id = uuid::Uuid::new_v4().to_string();

    // 1. Cria hábito de tempo
    let create_cmd = serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": 0,
        "action": "create",
        "habitId": habit_id,
        "input": {
            "name": "Leitura Técnica",
            "kind": "time",
            "frequency": { "kind": "daily" },
            "targetMinutes": 25,
            "icon": "book"
        }
    });
    let reply = habit_repo::command(&mut conn, create_cmd, now_ms, tz).unwrap();
    assert_eq!(reply.code, "ok");
    assert_eq!(reply.snapshot.as_ref().unwrap().habits.len(), 1);

    // 2. Registra sessão concluída de 25 min vinculada ao hábito e com intenção de estudo
    let session_id = uuid::Uuid::new_v4().to_string();
    let preset = Preset::default();
    let sess = TimerSession {
        id: session_id.clone(),
        phase: TimerPhase::Focus,
        preset: preset.clone(),
        timezone: tz.to_string(),
        started_utc_ms: now_ms - 1_500_000,
        segments: vec![Segment {
            start_utc_ms: now_ms - 1_500_000,
            duration_ms: 1_500_000,
        }],
        habit_id: Some(Some(habit_id.clone())),
        intention: Some(Some("Capítulo 4 — Cálculo".to_string())),
        single_focus: Some(false),
        auto_advance: Some(false),
    };
    let mut rec = TimerRecord::initial();
    rec.revision = 1;
    rec.cycle = 1;
    rec.state = TimerState::Idle;

    timer_repo::commit(
        &mut conn,
        &TimerCommit {
            expected_revision: 0,
            record: rec,
            command: TimerCommandMeta {
                id: format!("complete:{session_id}"),
                fingerprint: "deadline".to_string(),
            },
            result: Some(SessionOutcome {
                session: sess,
                outcome: "completed".to_string(),
                completed_utc_ms: now_ms,
            }),
        },
    )
    .unwrap();

    // 3. Confere Jardim e Produção
    let garden = production_repo::read_garden(&conn).unwrap();
    assert_eq!(garden.eligible_ms, 1_500_000);
    assert_eq!(garden.sessions, 1);

    let prod = production_repo::read(
        &conn,
        &ProductionQuery {
            days: 7,
            end_date: None,
            habit_id: None,
            cursor: None,
            ceiling: None,
        },
        now_ms,
        tz,
    )
    .unwrap();
    assert_eq!(prod.metrics.eligible_ms, 1_500_000);
    assert_eq!(prod.metrics.sessions, 1);
    assert_eq!(
        prod.history[0].intention.as_deref(),
        Some("Capítulo 4 — Cálculo")
    );
    assert_eq!(prod.streaks.current_days, 1);
    assert_eq!(prod.streaks.best_days, 1);
    assert_eq!(
        prod.kairos.hourly_eligible_ms.iter().sum::<i64>(),
        1_500_000
    );
    assert!(prod.kairos.peak_period.is_some());
    assert_eq!(prod.kairos.completion_percent, Some(100.0));

    // Salva avatar original ("coruja") nas preferências locais
    let pref_updated = krono_lib::storage::desktop_repo::update(
        &mut conn,
        &krono_lib::storage::desktop_repo::PreferenceUpdate {
            expected_revision: 0,
            patch: krono_lib::storage::desktop_repo::PreferencePatch {
                profile: Some(krono_lib::storage::desktop_repo::LocalProfile {
                    name: "Gustavo".to_string(),
                    avatar: Some("coruja".to_string()),
                    onboarded: true,
                }),
                ..Default::default()
            },
        },
    )
    .unwrap();
    assert_eq!(
        pref_updated.profile.as_ref().unwrap().avatar.as_deref(),
        Some("coruja")
    );

    let dungeon_profile = krono_lib::storage::desktop_repo::update(
        &mut conn,
        &krono_lib::storage::desktop_repo::PreferenceUpdate {
            expected_revision: pref_updated.revision,
            patch: krono_lib::storage::desktop_repo::PreferencePatch {
                profile: Some(krono_lib::storage::desktop_repo::LocalProfile {
                    name: "Gustavo".to_string(),
                    avatar: Some("goblin".to_string()),
                    onboarded: true,
                }),
                ..Default::default()
            },
        },
    )
    .unwrap();
    assert_eq!(
        dungeon_profile.profile.as_ref().unwrap().avatar.as_deref(),
        Some("goblin")
    );

    // 4. Gera backup .krono-backup e simula também uma versão anterior do formato de backup
    let summary = create_backup(&conn, &backup_path, now_ms).unwrap();
    assert_eq!(summary.format, 1);
    assert_eq!(summary.schema, 5);
    assert_eq!(summary.sessions, 1);
    assert_eq!(summary.habits, 1);

    {
        let bconn = rusqlite::Connection::open(&backup_path).unwrap();
        let app_id: i32 = bconn
            .pragma_query_value(None, "application_id", |r| r.get(0))
            .unwrap();
        assert_eq!(app_id, BACKUP_APPLICATION_ID);
        bconn
            .execute(
                "UPDATE backup_manifest SET app_version = '1.0.95' WHERE id = 1",
                params![],
            )
            .unwrap();
    }

    let inspected_95 = inspect_backup(&backup_path, None).unwrap();
    assert_eq!(inspected_95.app_version, "1.0.95");

    // 5. Restaura o backup 1.0.95 em um banco novo do zero!
    let mut dst_conn = open_database(&dst_db_path).unwrap();
    restore_backup(
        &mut dst_conn,
        &backup_path,
        &inspected_95.digest,
        &prev_backup_path,
        now_ms + 1_000,
    )
    .unwrap();

    let restored_preferences = krono_lib::storage::desktop_repo::preferences(&dst_conn).unwrap();
    assert_eq!(
        restored_preferences.profile.unwrap().avatar.as_deref(),
        Some("goblin")
    );

    let restored_garden = production_repo::read_garden(&dst_conn).unwrap();
    assert_eq!(restored_garden.eligible_ms, 1_500_000);
    assert_eq!(restored_garden.sessions, 1);

    let restored_habits = habit_repo::read(&dst_conn, now_ms, tz).unwrap();
    assert_eq!(restored_habits.habits.len(), 1);
    assert_eq!(restored_habits.habits[0].name, "Leitura Técnica");
    assert_eq!(restored_habits.habits[0].today.status, "completed");

    // 6. Exclusão permanente do hábito preserva o crédito global do Jardim/Produção
    let del_cmd = serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": restored_habits.revision,
        "action": "delete",
        "habitId": habit_id,
        "confirmPermanent": true
    });
    let del_reply = habit_repo::command(&mut dst_conn, del_cmd, now_ms, tz).unwrap();
    assert_eq!(del_reply.code, "ok");
    assert_eq!(del_reply.snapshot.unwrap().habits.len(), 0);
    assert_eq!(
        production_repo::read_garden(&dst_conn).unwrap().eligible_ms,
        1_500_000
    );

    drop(conn);
    drop(dst_conn);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn timer_service_lifecycle_and_startup_recovery() {
    let dir = temp_test_dir("timer-svc");
    let db_path = dir.join("krono.sqlite");
    let conn = open_database(&db_path).unwrap();
    let db_arc = Arc::new(Mutex::new(Some(conn)));

    let svc = TimerService::new(db_arc.clone(), "America/Sao_Paulo".to_string(), true);
    let init = svc.initialize();
    assert_eq!(init.state, TimerState::Idle);
    assert_eq!(init.revision, 0);

    // Start
    let start_reply = svc.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": 0,
        "sessionId": null,
        "action": "start"
    }));
    assert_eq!(start_reply.code, "ok");
    assert_eq!(start_reply.snapshot.state, TimerState::Running);
    let sid = start_reply.snapshot.session_id.clone().unwrap();

    // Simula reinicialização abrupta enquanto running -> deve entrar em Recovering sem contar offline
    let svc_restarted = TimerService::new(db_arc.clone(), "America/Sao_Paulo".to_string(), true);
    let recovered = svc_restarted.initialize();
    assert_eq!(recovered.state, TimerState::Recovering);

    // Recover -> Pause -> Cancel
    let rec_reply = svc_restarted.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": recovered.revision,
        "sessionId": sid,
        "action": "recover"
    }));
    assert_eq!(rec_reply.code, "ok");
    assert_eq!(rec_reply.snapshot.state, TimerState::Running);

    let pause_reply = svc_restarted.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": rec_reply.snapshot.revision,
        "sessionId": sid,
        "action": "pause"
    }));
    assert_eq!(pause_reply.code, "ok");
    assert_eq!(pause_reply.snapshot.state, TimerState::Paused);

    let cancel_reply = svc_restarted.command(serde_json::json!({
        "commandId": uuid::Uuid::new_v4().to_string(),
        "expectedRevision": pause_reply.snapshot.revision,
        "sessionId": sid,
        "action": "cancel"
    }));
    assert_eq!(cancel_reply.code, "ok");
    assert_eq!(cancel_reply.snapshot.state, TimerState::Idle);

    *db_arc.lock().unwrap() = None;
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn batch_habits_and_production_scale_under_budget() {
    let dir = temp_test_dir("scale-batch");
    let db_path = dir.join("krono.sqlite");
    let mut conn = open_database(&db_path).unwrap();
    let now_ms = 1_795_700_000_000_i64;
    let tz = "America/Sao_Paulo";

    let mut rev = 0_i64;
    let mut first_time_habit = String::new();
    for idx in 0..50 {
        let hid = uuid::Uuid::new_v4().to_string();
        let kind = if idx % 2 == 0 { "time" } else { "action" };
        if first_time_habit.is_empty() && kind == "time" {
            first_time_habit = hid.clone();
        }
        let reply = habit_repo::command(
            &mut conn,
            serde_json::json!({
                "commandId": uuid::Uuid::new_v4().to_string(),
                "expectedRevision": rev,
                "action": "create",
                "habitId": hid,
                "input": {
                    "name": format!("Hábito #{idx}"),
                    "kind": kind,
                    "frequency": { "kind": "daily" },
                    "targetMinutes": 25,
                    "icon": "book"
                }
            }),
            now_ms,
            tz,
        )
        .unwrap();
        assert_eq!(reply.code, "ok");
        rev = reply.snapshot.unwrap().revision;
    }

    let sel_reply = habit_repo::command(
        &mut conn,
        serde_json::json!({
            "commandId": uuid::Uuid::new_v4().to_string(),
            "expectedRevision": rev,
            "action": "select",
            "habitId": first_time_habit
        }),
        now_ms,
        tz,
    )
    .unwrap();
    assert_eq!(sel_reply.code, "ok");
    assert_eq!(
        sel_reply.snapshot.as_ref().unwrap().selected_id.as_deref(),
        Some(first_time_habit.as_str())
    );

    let preset = Preset::default();
    for s_idx in 0..200_i64 {
        let sid = uuid::Uuid::new_v4().to_string();
        let end_utc = now_ms - (s_idx * 3_600_000);
        let start_utc = end_utc - 1_500_000;
        let mut rec = TimerRecord::initial();
        rec.revision = s_idx + 1;
        rec.cycle = s_idx + 1;
        rec.state = TimerState::Idle;
        timer_repo::commit(
            &mut conn,
            &TimerCommit {
                expected_revision: s_idx,
                record: rec,
                command: TimerCommandMeta {
                    id: format!("complete:{sid}"),
                    fingerprint: "deadline".to_string(),
                },
                result: Some(SessionOutcome {
                    session: TimerSession {
                        id: sid,
                        phase: TimerPhase::Focus,
                        preset: preset.clone(),
                        timezone: tz.to_string(),
                        started_utc_ms: start_utc,
                        segments: vec![Segment {
                            start_utc_ms: start_utc,
                            duration_ms: 1_500_000,
                        }],
                        habit_id: Some(Some(first_time_habit.clone())),
                        intention: Some(Some("Estudo intensivo".to_string())),
                        single_focus: Some(false),
                        auto_advance: Some(false),
                    },
                    outcome: "completed".to_string(),
                    completed_utc_ms: end_utc,
                }),
            },
        )
        .unwrap();
    }

    verify_storage_files(&db_path).unwrap();
    verify_integrity(&conn).unwrap();

    let t0 = std::time::Instant::now();
    let habits_snap = habit_repo::read(&conn, now_ms, tz).unwrap();
    let habits_ms = t0.elapsed().as_millis();
    assert_eq!(habits_snap.habits.len(), 50);
    assert_eq!(
        habits_snap.selected_id.as_deref(),
        Some(first_time_habit.as_str())
    );
    assert!(
        habits_ms < 250,
        "habit_repo::read(50 habits) took {habits_ms}ms"
    );

    let t1 = std::time::Instant::now();
    let prod_snap = production_repo::read(
        &conn,
        &ProductionQuery {
            days: 30,
            end_date: None,
            habit_id: None,
            cursor: None,
            ceiling: None,
        },
        now_ms,
        tz,
    )
    .unwrap();
    let prod_ms = t1.elapsed().as_millis();
    assert_eq!(prod_snap.metrics.sessions, 200);
    assert_eq!(prod_snap.metrics.eligible_ms, 200 * 1_500_000);
    assert!(
        prod_ms < 250,
        "production_repo::read(200 sessions) took {prod_ms}ms"
    );

    drop(conn);
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn opening_existing_schema_does_not_append_to_wal() {
    let root = temp_test_dir("idle-open");
    let path = root.join("krono.sqlite");
    let wal = root.join("krono.sqlite-wal");
    let keeper = open_database(&path).unwrap();
    keeper
        .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
        .unwrap();
    for _ in 0..10 {
        let conn = open_database(&path).unwrap();
        verify_integrity(&conn).unwrap();
        assert_eq!(fs::metadata(&wal).map_or(0, |m| m.len()), 0);
    }
    drop(keeper);
    fs::remove_dir_all(root).unwrap();
}
