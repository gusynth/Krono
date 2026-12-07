use crate::domain::time::{allocate_days, civil_date};
use crate::domain::timer::{active_ms, TimerPhase, TimerRecord, TimerSession};
use rusqlite::{params, Connection, OptionalExtension};

#[derive(Debug, Clone)]
pub struct TimerCommandMeta {
    pub id: String,
    pub fingerprint: String,
}

#[derive(Debug, Clone)]
pub struct SessionOutcome {
    pub session: TimerSession,
    pub outcome: String,
    pub completed_utc_ms: i64,
}

#[derive(Debug, Clone)]
pub struct TimerCommit {
    pub expected_revision: i64,
    pub record: TimerRecord,
    pub command: TimerCommandMeta,
    pub result: Option<SessionOutcome>,
}

pub const CHECKPOINT: &str = "checkpoint";

impl TimerCommit {
    pub fn is_checkpoint(&self) -> bool {
        self.command.fingerprint == CHECKPOINT
    }
}

pub fn load(conn: &Connection) -> Result<TimerRecord, String> {
    let payload: Option<String> = conn
        .query_row("SELECT payload FROM timer_head WHERE id = 1", [], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|e| format!("TIMER_LOAD:{e}"))?;
    match payload {
        Some(raw) => {
            let record: TimerRecord =
                serde_json::from_str(&raw).map_err(|e| format!("TIMER_JSON:{e}"))?;
            if !record.is_valid() {
                return Err("INVALID_TIMER_RECORD".to_string());
            }
            Ok(record)
        }
        None => Ok(TimerRecord::initial()),
    }
}

pub fn lookup(conn: &Connection, id: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT fingerprint FROM timer_commands WHERE id = ?",
        params![id],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("TIMER_LOOKUP:{e}"))
}

pub fn commit(conn: &mut Connection, value: &TimerCommit) -> Result<(), String> {
    if !value.record.is_valid() {
        return Err("INVALID_RECORD".to_string());
    }
    if value.is_checkpoint() {
        if value.result.is_some() || value.record.revision != value.expected_revision + 1 {
            return Err("INVALID_CHECKPOINT".to_string());
        }
        // One atomic head update. Retrying a committed checkpoint after a lost reply
        // recognizes its exact payload without keeping a permanent command receipt.
        let payload =
            serde_json::to_string(&value.record).map_err(|e| format!("HEAD_SERIALIZE:{e}"))?;
        let updated = conn.execute(
            "UPDATE timer_head SET payload = ?1 WHERE id = 1 AND json_extract(payload, '$.revision') = ?2",
            params![payload, value.expected_revision],
        ).map_err(|e| format!("CHECKPOINT:{e}"))?;
        if updated == 0 {
            let confirmed: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM timer_head WHERE id = 1 AND payload = ?1)",
                    [payload],
                    |row| row.get(0),
                )
                .map_err(|e| format!("CHECKPOINT_VERIFY:{e}"))?;
            if !confirmed {
                return Err("REVISION_CONFLICT".to_string());
            }
        }
        return Ok(());
    }
    let tx = conn.transaction().map_err(|e| format!("TIMER_TX:{e}"))?;

    let existing: Option<String> = tx
        .query_row(
            "SELECT fingerprint FROM timer_commands WHERE id = ?",
            params![value.command.id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("TIMER_CMD_CHECK:{e}"))?;
    if existing.is_some() {
        return Err("DUPLICATE_COMMAND".to_string());
    }

    let current = {
        let payload: Option<String> = tx
            .query_row("SELECT payload FROM timer_head WHERE id = 1", [], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|e| format!("TIMER_HEAD:{e}"))?;
        match payload {
            Some(raw) => serde_json::from_str::<TimerRecord>(&raw)
                .map_err(|e| format!("TIMER_HEAD_JSON:{e}"))?,
            None => TimerRecord::initial(),
        }
    };

    if current.revision != value.expected_revision
        || value.record.revision != value.expected_revision + 1
    {
        return Err("REVISION_CONFLICT".to_string());
    }

    if let Some(ref next_session) = value.record.session {
        if let Some(habit_id) = next_session.habit_id_str() {
            if Some(next_session.id.as_str()) != current.session.as_ref().map(|s| s.id.as_str()) {
                let exists: Option<i32> = tx
                    .query_row(
                        "SELECT 1 FROM habits WHERE id = ? AND kind = 'time'",
                        params![habit_id],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| format!("HABIT_CHECK:{e}"))?;
                if exists.is_none() {
                    return Err("INVALID_HABIT".to_string());
                }
            }
        }
    }

    if let Some(ref res) = value.result {
        let session = &res.session;
        let total_active = active_ms(Some(session));
        let eligible = if res.outcome == "completed"
            && matches!(session.phase, TimerPhase::Focus | TimerPhase::Free)
        {
            total_active
        } else {
            0
        };
        let payload =
            serde_json::to_string(session).map_err(|e| format!("SESSION_SERIALIZE:{e}"))?;
        let completion_date = civil_date(res.completed_utc_ms, &session.timezone)?;

        tx.execute(
            "INSERT INTO focus_sessions(id, phase, outcome, timezone, started_utc, completed_utc, active_ms, eligible_ms, payload, completion_date, habit_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                session.id,
                session.phase.as_str(),
                res.outcome,
                session.timezone,
                session.started_utc_ms,
                res.completed_utc_ms,
                total_active,
                eligible,
                payload,
                completion_date,
                session.habit_id_str(),
            ],
        )
        .map_err(|e| format!("SESSION_INSERT:{e}"))?;

        for (idx, seg) in session.segments.iter().enumerate() {
            tx.execute(
                "INSERT INTO focus_segments(session_id, ordinal, start_utc, duration_ms) VALUES (?, ?, ?, ?)",
                params![session.id, idx as i64, seg.start_utc_ms, seg.duration_ms],
            )
            .map_err(|e| format!("SEGMENT_INSERT:{e}"))?;
        }

        if eligible > 0 {
            for alloc in allocate_days(&session.segments, &session.timezone)? {
                tx.execute(
                    "INSERT INTO focus_daily_credit(session_id, local_date, duration_ms) VALUES (?, ?, ?)",
                    params![session.id, alloc.date, alloc.duration_ms],
                )
                .map_err(|e| format!("CREDIT_INSERT:{e}"))?;
            }
            if let Some(habit_id) = session.habit_id_str() {
                let habit_tz: Option<String> = tx
                    .query_row(
                        "SELECT timezone FROM habits WHERE id = ? AND kind = 'time'",
                        params![habit_id],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| format!("HABIT_TZ:{e}"))?;
                let Some(habit_tz) = habit_tz else {
                    return Err("INVALID_HABIT".to_string());
                };
                for alloc in allocate_days(&session.segments, &habit_tz)? {
                    tx.execute(
                        "INSERT INTO habit_contributions VALUES (?, ?, ?, ?)",
                        params![session.id, habit_id, alloc.date, alloc.duration_ms],
                    )
                    .map_err(|e| format!("CONTRIB_INSERT:{e}"))?;
                }
                tx.execute(
                    "UPDATE habit_state SET revision = revision + 1 WHERE id = 1",
                    [],
                )
                .map_err(|e| format!("HABIT_REV:{e}"))?;
            }
        }

        if res.outcome == "completed" {
            tx.execute(
                "INSERT INTO focus_events(session_id, kind, delivery) VALUES (?, 'completed', 'pending')",
                params![session.id],
            )
            .map_err(|e| format!("EVENT_INSERT:{e}"))?;
        }
    }

    tx.execute(
        "INSERT INTO timer_commands(id, fingerprint) VALUES (?, ?)",
        params![value.command.id, value.command.fingerprint],
    )
    .map_err(|e| format!("CMD_INSERT:{e}"))?;

    let head_json =
        serde_json::to_string(&value.record).map_err(|e| format!("HEAD_SERIALIZE:{e}"))?;
    tx.execute(
        "INSERT INTO timer_head(id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![head_json],
    )
    .map_err(|e| format!("HEAD_UPSERT:{e}"))?;

    tx.commit().map_err(|e| format!("TIMER_COMMIT:{e}"))?;
    Ok(())
}
