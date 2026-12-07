use crate::domain::habits::HabitVersion;
use crate::domain::production::{
    change_percent, comparison_window, date_range, goal_effective_date, goal_progress, week_start,
};
use crate::domain::time::{add_days, civil_date, next_civil_day, validate_local_date};
use crate::domain::timer::TimerSession;
use chrono::{Datelike, Duration, NaiveDate, TimeZone, Timelike, Utc};
use chrono_tz::Tz;
use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GardenSnapshot {
    pub version: u8,
    pub eligible_ms: i64,
    pub sessions: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductionCursor {
    pub before_utc_ms: i64,
    pub before_id: String,
    pub ceiling: i64,
    pub context: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductionQuery {
    #[serde(default = "default_days")]
    pub days: i64,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(default)]
    pub habit_id: Option<String>,
    #[serde(default)]
    pub cursor: Option<ProductionCursor>,
    #[serde(default)]
    pub ceiling: Option<i64>,
}

fn default_days() -> i64 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GoalCommand {
    pub command_id: String,
    pub expected_revision: i64,
    pub expected_date: String,
    pub habit_id: Option<String>,
    pub cadence: String,
    pub target_minutes: Option<i64>,
    pub apply_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalDefinition {
    pub effective_date: String,
    pub timezone: String,
    pub target_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalView {
    pub cadence: String,
    pub definition: Option<GoalDefinition>,
    pub pending: Option<GoalDefinition>,
    pub start_date: String,
    pub end_date: String,
    pub actual_ms: i64,
    pub percent: Option<f64>,
    pub ring_percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalsSnapshot {
    pub revision: i64,
    pub today: String,
    pub timezone: String,
    pub refresh_after_ms: i64,
    pub daily: GoalView,
    pub weekly: GoalView,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalReply {
    pub code: String,
    pub revision: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionMetrics {
    pub eligible_ms: i64,
    pub interrupted_ms: i64,
    pub sessions: i64,
    pub active_days: i64,
    pub average_per_day_ms: f64,
    pub average_per_active_day_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionPrevious {
    pub days: i64,
    pub current_ms: i64,
    pub previous_ms: i64,
    pub percent_change: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayDuration {
    pub date: String,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionHabitSummary {
    pub id: String,
    pub name: String,
    pub archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub id: String,
    pub phase: String,
    pub outcome: String,
    pub completed_utc_ms: i64,
    pub completion_date: String,
    pub timezone: String,
    pub active_ms: i64,
    pub eligible_ms: i64,
    pub habit_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intention: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusStreaks {
    pub current_days: i64,
    pub best_days: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KairosPeriod {
    pub id: String,
    pub label: String,
    pub range_label: String,
    pub eligible_ms: i64,
    pub completed_sessions: i64,
    pub interrupted_sessions: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KairosSnapshot {
    pub hourly_eligible_ms: Vec<i64>,
    pub periods: Vec<KairosPeriod>,
    pub peak_period: Option<String>,
    pub completion_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionSnapshot {
    pub version: u8,
    pub today: String,
    pub timezone: String,
    pub start_date: String,
    pub end_date: String,
    pub days: i64,
    pub habit_id: Option<String>,
    pub ceiling: i64,
    pub refresh_after_ms: i64,
    pub metrics: ProductionMetrics,
    pub streaks: FocusStreaks,
    pub kairos: KairosSnapshot,
    pub previous: ProductionPrevious,
    pub days_data: Vec<DayDuration>,
    pub goals: GoalsSnapshot,
    pub habits: Vec<ProductionHabitSummary>,
    pub history: Vec<HistoryItem>,
    pub next_cursor: Option<ProductionCursor>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductionDayQuery {
    pub date: String,
    pub habit_id: Option<String>,
    pub ceiling: i64,
    #[serde(default)]
    pub cursor: Option<ProductionCursor>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayHistoryItem {
    pub id: String,
    pub phase: String,
    pub outcome: String,
    pub started_utc_ms: i64,
    pub completed_utc_ms: i64,
    pub completion_date: String,
    pub timezone: String,
    pub active_ms: i64,
    pub eligible_ms: i64,
    pub habit_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intention: Option<String>,
    pub day_credit_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductionDay {
    pub date: String,
    pub eligible_ms: i64,
    pub interrupted_ms: i64,
    pub history: Vec<DayHistoryItem>,
    pub next_cursor: Option<ProductionCursor>,
}

#[derive(Debug, Clone)]
pub struct ProductionHistoryPage {
    pub end_date: String,
    pub ceiling: i64,
    pub history: Vec<HistoryItem>,
    pub next_cursor: Option<ProductionCursor>,
}

pub fn read_garden(conn: &Connection) -> Result<GardenSnapshot, String> {
    let mut stmt = conn
        .prepare_cached(
            "SELECT COALESCE(SUM(eligible_ms), 0), COUNT(*)
             FROM focus_sessions
             WHERE outcome = 'completed' AND phase IN ('focus', 'free') AND eligible_ms > 0",
        )
        .map_err(|e| format!("GARDEN_READ:{e}"))?;
    let (eligible_ms, sessions): (i64, i64) = stmt
        .query_row([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| format!("GARDEN_READ:{e}"))?;
    Ok(GardenSnapshot {
        version: 1,
        eligible_ms,
        sessions,
    })
}

fn data_ceiling(conn: &Connection) -> Result<i64, String> {
    let mut stmt = conn
        .prepare_cached("SELECT COALESCE(MAX(rowid), 0) FROM focus_sessions")
        .map_err(|e| e.to_string())?;
    stmt.query_row([], |r| r.get(0)).map_err(|e| e.to_string())
}

fn credit_days(
    conn: &Connection,
    start: &str,
    end: &str,
    habit_id: Option<&str>,
    ceiling: i64,
    habit_calendar: bool,
) -> Result<Vec<DayDuration>, String> {
    let table = if habit_id.is_some() && habit_calendar {
        "habit_contributions"
    } else {
        "focus_daily_credit"
    };
    let filter = if habit_id.is_some() {
        if habit_calendar {
            " AND c.habit_id = ?"
        } else {
            " AND s.habit_id = ?"
        }
    } else {
        ""
    };
    let sql = format!(
        "SELECT c.local_date, SUM(c.duration_ms)
         FROM {table} c JOIN focus_sessions s ON s.id = c.session_id
         WHERE c.local_date BETWEEN ? AND ? AND s.rowid <= ? AND s.outcome = 'completed' AND s.phase IN ('focus', 'free'){filter}
         GROUP BY c.local_date ORDER BY c.local_date"
    );
    let mut params_vec: Vec<SqlValue> = vec![
        SqlValue::Text(start.to_string()),
        SqlValue::Text(end.to_string()),
        SqlValue::Integer(ceiling),
    ];
    if let Some(hid) = habit_id {
        params_vec.push(SqlValue::Text(hid.to_string()));
    }
    let mut stmt = conn.prepare_cached(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params_from_iter(params_vec), |r| {
            Ok(DayDuration {
                date: r.get(0)?,
                duration_ms: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

fn credit_total(
    conn: &Connection,
    start: &str,
    end: &str,
    habit_id: Option<&str>,
    ceiling: i64,
    habit_calendar: bool,
) -> Result<i64, String> {
    Ok(credit_days(conn, start, end, habit_id, ceiling, habit_calendar)?
        .iter()
        .map(|d| d.duration_ms)
        .sum())
}

fn scope_name(habit_id: Option<&str>) -> String {
    match habit_id {
        Some(id) => format!("habit:{id}"),
        None => "global".to_string(),
    }
}

fn scope_timezone(conn: &Connection, fallback: &str, habit_id: Option<&str>) -> Result<String, String> {
    let found: Option<String> = conn
        .query_row(
            "SELECT timezone FROM production_goal_versions WHERE scope = ? ORDER BY created_utc, effective_date LIMIT 1",
            params![scope_name(habit_id)],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    Ok(found.unwrap_or_else(|| fallback.to_string()))
}

fn goal_revision(conn: &Connection) -> Result<i64, String> {
    conn.query_row(
        "SELECT revision FROM production_goal_state WHERE id = 1",
        [],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

fn read_goals_for(
    conn: &Connection,
    date: &str,
    today: &str,
    timezone: &str,
    habit_id: Option<&str>,
    ceiling: i64,
    now: i64,
) -> Result<GoalsSnapshot, String> {
    let build_view = |cadence: &str| -> Result<GoalView, String> {
        let sc = scope_name(habit_id);
        let definition: Option<GoalDefinition> = conn
            .query_row(
                "SELECT effective_date, timezone, target_ms FROM production_goal_versions
                 WHERE scope = ? AND cadence = ? AND effective_date <= ? ORDER BY effective_date DESC LIMIT 1",
                params![sc, cadence, date],
                |r| {
                    Ok(GoalDefinition {
                        effective_date: r.get(0)?,
                        timezone: r.get(1)?,
                        target_ms: r.get(2)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let pending: Option<GoalDefinition> = if date == today {
            conn.query_row(
                "SELECT effective_date, timezone, target_ms FROM production_goal_versions
                 WHERE scope = ? AND cadence = ? AND effective_date > ? ORDER BY effective_date LIMIT 1",
                params![sc, cadence, date],
                |r| {
                    Ok(GoalDefinition {
                        effective_date: r.get(0)?,
                        timezone: r.get(1)?,
                        target_ms: r.get(2)?,
                    })
                },
            )
            .optional()
            .map_err(|e| e.to_string())?
        } else {
            None
        };

        let start_date = if cadence == "daily" {
            date.to_string()
        } else {
            week_start(date)?
        };
        let actual_ms = credit_total(conn, &start_date, date, habit_id, ceiling, true)?;
        let target_ms = definition.as_ref().and_then(|d| d.target_ms);
        let (percent, ring_percent) = goal_progress(actual_ms, target_ms);

        Ok(GoalView {
            cadence: cadence.to_string(),
            definition,
            pending,
            start_date,
            end_date: date.to_string(),
            actual_ms,
            percent,
            ring_percent,
        })
    };

    Ok(GoalsSnapshot {
        revision: goal_revision(conn)?,
        today: today.to_string(),
        timezone: timezone.to_string(),
        refresh_after_ms: next_civil_day(now, timezone)?,
        daily: build_view("daily")?,
        weekly: build_view("weekly")?,
    })
}

pub fn read_goals(conn: &Connection, now: i64, fallback_tz: &str) -> Result<GoalsSnapshot, String> {
    let tz = scope_timezone(conn, fallback_tz, None)?;
    let today = civil_date(now, &tz)?;
    let ceiling = data_ceiling(conn)?;
    read_goals_for(conn, &today, &today, &tz, None, ceiling, now)
}

pub fn command_goal(
    conn: &mut Connection,
    raw: serde_json::Value,
    now: i64,
    fallback_tz: &str,
) -> Result<GoalReply, String> {
    let parsed: Result<GoalCommand, _> = serde_json::from_value(raw);
    let Ok(cmd) = parsed else {
        return Ok(GoalReply {
            code: "invalid".to_string(),
            revision: Some(goal_revision(conn)?),
        });
    };
    if uuid::Uuid::parse_str(&cmd.command_id).is_err()
        || cmd.expected_revision < 0
        || !validate_local_date(&cmd.expected_date)
        || !matches!(cmd.cadence.as_str(), "daily" | "weekly")
    {
        return Ok(GoalReply {
            code: "invalid".to_string(),
            revision: Some(goal_revision(conn)?),
        });
    }
    if let Some(ref hid) = cmd.habit_id {
        if uuid::Uuid::parse_str(hid).is_err() {
            return Ok(GoalReply {
                code: "invalid".to_string(),
                revision: Some(goal_revision(conn)?),
            });
        }
    }
    if let Some(mins) = cmd.target_minutes {
        let max_mins = if cmd.cadence == "daily" { 1440 } else { 10080 };
        if mins <= 0 || mins > max_mins {
            return Ok(GoalReply {
                code: "invalid".to_string(),
                revision: Some(goal_revision(conn)?),
            });
        }
    }

    let fingerprint = serde_json::to_string(&cmd).unwrap_or_default();
    let code = {
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let prior: Option<String> = tx
            .query_row(
                "SELECT fingerprint FROM production_goal_commands WHERE id = ?",
                params![cmd.command_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(p) = prior {
            return Ok(GoalReply {
                code: if p == fingerprint {
                    "ok".to_string()
                } else {
                    "conflict".to_string()
                },
                revision: Some(goal_revision(&tx)?),
            });
        }
        if cmd.expected_revision != goal_revision(&tx)? {
            return Ok(GoalReply {
                code: "conflict".to_string(),
                revision: Some(goal_revision(&tx)?),
            });
        }

        let mut tz = fallback_tz.to_string();
        if let Some(ref hid) = cmd.habit_id {
            let h_tz: Option<String> = tx
                .query_row(
                    "SELECT timezone FROM habits WHERE id = ? AND kind = 'time'",
                    params![hid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            let Some(h_tz) = h_tz else {
                return Ok(GoalReply {
                    code: "invalid".to_string(),
                    revision: Some(goal_revision(&tx)?),
                });
            };
            tz = h_tz;
            let today_h = civil_date(now, &tz)?;
            let ver_raw: Option<String> = tx
                .query_row(
                    "SELECT payload FROM habit_versions WHERE habit_id = ? AND effective_date <= ? ORDER BY effective_date DESC LIMIT 1",
                    params![hid, today_h],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            let active = ver_raw
                .and_then(|raw| serde_json::from_str::<HabitVersion>(&raw).ok())
                .map(|v| v.active)
                .unwrap_or(false);
            if !active {
                return Ok(GoalReply {
                    code: "invalid".to_string(),
                    revision: Some(goal_revision(&tx)?),
                });
            }
        }

        tz = scope_timezone(&tx, &tz, cmd.habit_id.as_deref())?;
        let today = civil_date(now, &tz)?;
        if today != cmd.expected_date {
            return Ok(GoalReply {
                code: "conflict".to_string(),
                revision: Some(goal_revision(&tx)?),
            });
        }

        let sc = scope_name(cmd.habit_id.as_deref());
        let latest: Option<i64> = tx
            .query_row(
                "SELECT MAX(created_utc) FROM production_goal_versions WHERE scope = ?",
                params![sc],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if let Some(lat) = latest {
            if now < lat {
                return Ok(GoalReply {
                    code: "invalid".to_string(),
                    revision: Some(goal_revision(&tx)?),
                });
            }
        }

        let effective = goal_effective_date(&today, &cmd.cadence, cmd.apply_current)?;
        tx.execute(
            "DELETE FROM production_goal_versions WHERE scope = ? AND cadence = ? AND effective_date > ?",
            params![sc, cmd.cadence, today],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO production_goal_versions VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(scope, cadence, effective_date)
             DO UPDATE SET target_ms = excluded.target_ms, timezone = excluded.timezone, created_utc = excluded.created_utc",
            params![
                sc,
                cmd.cadence,
                effective,
                tz,
                cmd.target_minutes.map(|m| m * 60_000),
                now
            ],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO production_goal_commands VALUES (?, ?, ?)",
            params![cmd.command_id, fingerprint, now],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE production_goal_state SET revision = revision + 1 WHERE id = 1",
            [],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        "ok"
    };

    Ok(GoalReply {
        code: code.to_string(),
        revision: Some(goal_revision(conn)?),
    })
}

fn utc_midnight_ms(date: &str) -> Result<i64, String> {
    let parsed =
        NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| "INVALID_DATE".to_string())?;
    Ok(parsed
        .and_hms_opt(0, 0, 0)
        .ok_or_else(|| "INVALID_TIME".to_string())?
        .and_utc()
        .timestamp_millis())
}

fn extract_intention(payload: &str) -> Option<String> {
    serde_json::from_str::<TimerSession>(payload)
        .ok()
        .and_then(|s| s.intention_str().map(|v| v.to_string()))
}

fn compute_streaks(
    conn: &Connection,
    today: &str,
    habit_id: Option<&str>,
    ceiling: i64,
) -> Result<FocusStreaks, String> {
    let filter = if habit_id.is_some() {
        " AND s.habit_id = ?"
    } else {
        ""
    };
    let sql = format!(
        "SELECT c.local_date
         FROM focus_daily_credit c JOIN focus_sessions s ON s.id = c.session_id
         WHERE c.local_date <= ? AND s.rowid <= ? AND s.outcome = 'completed' AND s.phase IN ('focus', 'free'){filter}
         GROUP BY c.local_date HAVING SUM(c.duration_ms) > 0
         ORDER BY c.local_date ASC"
    );
    let mut params_vec: Vec<SqlValue> = vec![
        SqlValue::Text(today.to_string()),
        SqlValue::Integer(ceiling),
    ];
    if let Some(hid) = habit_id {
        params_vec.push(SqlValue::Text(hid.to_string()));
    }
    let dates: Vec<String> = {
        let mut stmt = conn.prepare_cached(&sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params_from_iter(params_vec), |r| r.get(0))
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    if dates.is_empty() {
        return Ok(FocusStreaks {
            current_days: 0,
            best_days: 0,
        });
    }

    let today_nd =
        NaiveDate::parse_from_str(today, "%Y-%m-%d").map_err(|_| "INVALID_DATE".to_string())?;
    let yesterday_nd = today_nd - Duration::days(1);

    let mut best_days = 0_i64;
    let mut run = 0_i64;
    let mut prev: Option<NaiveDate> = None;

    for raw in &dates {
        let Ok(nd) = NaiveDate::parse_from_str(raw, "%Y-%m-%d") else {
            continue;
        };
        if let Some(p) = prev {
            if nd == p + Duration::days(1) {
                run += 1;
            } else {
                run = 1;
            }
        } else {
            run = 1;
        }
        if run > best_days {
            best_days = run;
        }
        prev = Some(nd);
    }

    let current_days = match prev {
        Some(last) if last == today_nd || last == yesterday_nd => run,
        _ => 0,
    };

    Ok(FocusStreaks {
        current_days,
        best_days,
    })
}

fn compute_kairos(
    conn: &Connection,
    start_date: &str,
    end_date: &str,
    timezone: &str,
    habit_id: Option<&str>,
    ceiling: i64,
) -> Result<KairosSnapshot, String> {
    let tz: Tz = timezone
        .parse()
        .map_err(|_| format!("INVALID_TIMEZONE:{timezone}"))?;
    let habit_filter = if habit_id.is_some() {
        " AND s.habit_id = ?"
    } else {
        ""
    };

    let seg_sql = format!(
        "SELECT seg.start_utc, seg.duration_ms
         FROM focus_segments seg
         JOIN focus_sessions s ON s.id = seg.session_id
         WHERE s.rowid <= ? AND s.outcome = 'completed' AND s.phase IN ('focus', 'free')
           AND s.id IN (SELECT session_id FROM focus_daily_credit WHERE local_date BETWEEN ? AND ?){habit_filter}"
    );
    let mut seg_params: Vec<SqlValue> = vec![
        SqlValue::Integer(ceiling),
        SqlValue::Text(start_date.to_string()),
        SqlValue::Text(end_date.to_string()),
    ];
    if let Some(hid) = habit_id {
        seg_params.push(SqlValue::Text(hid.to_string()));
    }

    let mut hourly = [0_i64; 24];
    {
        let mut stmt = conn.prepare(&seg_sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params_from_iter(seg_params), |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (start_utc, dur_ms) = row.map_err(|e| e.to_string())?;
            if dur_ms <= 0 {
                continue;
            }
            let mut cursor = start_utc;
            let end = start_utc + dur_ms;
            while cursor < end {
                let Some(dt) = Utc.timestamp_millis_opt(cursor).single() else {
                    break;
                };
                let local = dt.with_timezone(&tz);
                let day_str = format!(
                    "{:04}-{:02}-{:02}",
                    local.year(),
                    local.month(),
                    local.day()
                );
                let ms_left_in_hour = ((59 - local.minute() as i64) * 60
                    + (59 - local.second() as i64))
                    * 1000
                    + (1000 - cursor.rem_euclid(1000));
                let step = ms_left_in_hour.clamp(1, end - cursor);
                if day_str.as_str() >= start_date && day_str.as_str() <= end_date {
                    hourly[local.hour() as usize] += step;
                }
                cursor += step;
            }
        }
    }

    let sess_sql = format!(
        "SELECT s.started_utc, s.outcome, s.eligible_ms
         FROM focus_sessions s
         WHERE s.completion_date BETWEEN ? AND ? AND s.rowid <= ? AND s.phase IN ('focus', 'free'){habit_filter}"
    );
    let mut sess_params: Vec<SqlValue> = vec![
        SqlValue::Text(start_date.to_string()),
        SqlValue::Text(end_date.to_string()),
        SqlValue::Integer(ceiling),
    ];
    if let Some(hid) = habit_id {
        sess_params.push(SqlValue::Text(hid.to_string()));
    }

    let mut comp_counts = [0_i64; 4];
    let mut inter_counts = [0_i64; 4];
    {
        let mut stmt = conn.prepare(&sess_sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params_from_iter(sess_params), |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (started_utc, outcome, elig_ms) = row.map_err(|e| e.to_string())?;
            let Some(dt) = Utc.timestamp_millis_opt(started_utc).single() else {
                continue;
            };
            let h = dt.with_timezone(&tz).hour() as usize;
            let p_idx = (h / 6).min(3);
            if outcome == "completed" && elig_ms > 0 {
                comp_counts[p_idx] += 1;
            } else if outcome == "interrupted" {
                inter_counts[p_idx] += 1;
            }
        }
    }

    let defs = [
        ("dawn", "Madrugada", "00h–06h", 0..6),
        ("morning", "Manhã", "06h–12h", 6..12),
        ("afternoon", "Tarde", "12h–18h", 12..18),
        ("evening", "Noite", "18h–24h", 18..24),
    ];
    let periods: Vec<KairosPeriod> = defs
        .into_iter()
        .enumerate()
        .map(|(idx, (id, label, range_label, hrs))| KairosPeriod {
            id: id.to_string(),
            label: label.to_string(),
            range_label: range_label.to_string(),
            eligible_ms: hourly[hrs].iter().sum(),
            completed_sessions: comp_counts[idx],
            interrupted_sessions: inter_counts[idx],
        })
        .collect();

    let peak_period = periods
        .iter()
        .filter(|p| p.eligible_ms > 0)
        .max_by_key(|p| p.eligible_ms)
        .map(|p| p.id.clone());

    let total_comp: i64 = comp_counts.iter().sum();
    let total_inter: i64 = inter_counts.iter().sum();
    let completion_percent = if total_comp + total_inter > 0 {
        Some((total_comp as f64 / (total_comp + total_inter) as f64) * 100.0)
    } else {
        None
    };

    Ok(KairosSnapshot {
        hourly_eligible_ms: hourly.to_vec(),
        periods,
        peak_period,
        completion_percent,
    })
}

pub fn read(
    conn: &Connection,
    query: &ProductionQuery,
    now: i64,
    fallback_tz: &str,
) -> Result<ProductionSnapshot, String> {
    if !(1..=366).contains(&query.days) {
        return Err("INVALID_DAYS".to_string());
    }
    if let Some(ref ed) = query.end_date {
        if !validate_local_date(ed) {
            return Err("INVALID_END_DATE".to_string());
        }
    }

    let raw_habits: Vec<(String, String, String)> = {
        let mut stmt = conn
            .prepare("SELECT id, name, timezone FROM habits WHERE kind = 'time' ORDER BY name, id")
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(|e| e.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let mut habits = Vec::with_capacity(raw_habits.len());
    let mut habit_tz_map: HashMap<String, String> = HashMap::new();
    for (id, name, htz) in raw_habits {
        let today_h = civil_date(now, &htz)?;
        let ver_raw: Option<String> = conn
            .query_row(
                "SELECT payload FROM habit_versions WHERE habit_id = ? AND effective_date <= ? ORDER BY effective_date DESC LIMIT 1",
                params![id, today_h],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let active = ver_raw
            .and_then(|raw| serde_json::from_str::<HabitVersion>(&raw).ok())
            .map(|v| v.active)
            .unwrap_or(false);
        habit_tz_map.insert(id.clone(), htz);
        habits.push(ProductionHabitSummary {
            id,
            name,
            archived: !active,
        });
    }

    let timezone = if let Some(ref hid) = query.habit_id {
        habit_tz_map
            .get(hid)
            .cloned()
            .ok_or_else(|| "INVALID_HABIT".to_string())?
    } else {
        scope_timezone(conn, fallback_tz, None)?
    };

    let today = civil_date(now, &timezone)?;
    let end_date = query.end_date.clone().unwrap_or_else(|| today.clone());
    if end_date > today {
        return Err("FUTURE_PERIOD".to_string());
    }
    let dates = date_range(&end_date, query.days)?;
    let start_date = dates[0].clone();

    let context = format!(
        "{}:{}:{}",
        query.days,
        end_date,
        query.habit_id.as_deref().unwrap_or("global")
    );
    let maximum = data_ceiling(conn)?;
    let ceiling = query
        .cursor
        .as_ref()
        .map(|c| c.ceiling)
        .or(query.ceiling)
        .unwrap_or(maximum);

    if ceiling > maximum {
        return Err("INVALID_CURSOR".to_string());
    }
    if let Some(ref cur) = query.cursor {
        if cur.context != context || (query.ceiling.is_some() && query.ceiling != Some(ceiling)) {
            return Err("INVALID_CURSOR".to_string());
        }
    }

    let totals_map: HashMap<String, i64> = credit_days(
        conn,
        &start_date,
        &end_date,
        query.habit_id.as_deref(),
        ceiling,
        false,
    )?
    .into_iter()
    .map(|d| (d.date, d.duration_ms))
    .collect();

    let days_data: Vec<DayDuration> = dates
        .iter()
        .map(|d| DayDuration {
            date: d.clone(),
            duration_ms: *totals_map.get(d).unwrap_or(&0),
        })
        .collect();

    let eligible_ms: i64 = days_data.iter().map(|d| d.duration_ms).sum();
    let active_days = days_data.iter().filter(|d| d.duration_ms > 0).count() as i64;

    let scope_clause = if query.habit_id.is_some() {
        " AND habit_id = ?"
    } else {
        ""
    };
    let count_sql = format!(
        "SELECT COALESCE(SUM(CASE WHEN outcome = 'completed' AND eligible_ms > 0 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN outcome = 'interrupted' THEN active_ms ELSE 0 END), 0)
         FROM focus_sessions
         WHERE completion_date BETWEEN ? AND ? AND rowid <= ? AND phase IN ('focus', 'free'){scope_clause}"
    );
    let mut count_params: Vec<SqlValue> = vec![
        SqlValue::Text(start_date.clone()),
        SqlValue::Text(end_date.clone()),
        SqlValue::Integer(ceiling),
    ];
    if let Some(ref hid) = query.habit_id {
        count_params.push(SqlValue::Text(hid.clone()));
    }
    let (sessions, interrupted_ms): (i64, i64) = conn
        .query_row(&count_sql, params_from_iter(count_params), |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(|e| e.to_string())?;

    let comp = comparison_window(&start_date, query.days, &end_date, &today)?;
    let current_ms = if comp.days > 0 {
        days_data
            .iter()
            .filter(|d| d.date <= comp.current_end)
            .map(|d| d.duration_ms)
            .sum()
    } else {
        0
    };
    let previous_ms = if comp.days > 0 {
        credit_total(
            conn,
            &comp.previous_start,
            &comp.previous_end,
            query.habit_id.as_deref(),
            ceiling,
            false,
        )?
    } else {
        0
    };

    let lower_utc = utc_midnight_ms(&start_date)? - 36 * 3_600_000;
    let upper_utc = utc_midnight_ms(&add_days(&end_date, 1)?)? + 36 * 3_600_000;
    let mut hist_params: Vec<SqlValue> = vec![
        SqlValue::Text(start_date.clone()),
        SqlValue::Text(end_date.clone()),
        SqlValue::Integer(ceiling),
        SqlValue::Integer(lower_utc),
        SqlValue::Integer(upper_utc),
    ];
    if let Some(ref hid) = query.habit_id {
        hist_params.push(SqlValue::Text(hid.clone()));
    }
    let before_clause = if let Some(ref cur) = query.cursor {
        hist_params.push(SqlValue::Integer(cur.before_utc_ms));
        hist_params.push(SqlValue::Integer(cur.before_utc_ms));
        hist_params.push(SqlValue::Text(cur.before_id.clone()));
        " AND (s.completed_utc < ? OR (s.completed_utc = ? AND s.id < ?))"
    } else {
        ""
    };
    let habit_filter = if query.habit_id.is_some() {
        " AND s.habit_id = ?"
    } else {
        ""
    };
    let hist_sql = format!(
        "SELECT s.id, s.phase, s.outcome, s.completed_utc, s.completion_date, s.timezone, s.active_ms, s.eligible_ms, h.name, s.payload
         FROM focus_sessions s LEFT JOIN habits h ON h.id = s.habit_id
         WHERE s.completion_date BETWEEN ? AND ? AND s.rowid <= ? AND s.completed_utc >= ? AND s.completed_utc < ? AND s.phase IN ('focus', 'free'){habit_filter}{before_clause}
         ORDER BY s.completed_utc DESC, s.id DESC LIMIT 21"
    );
    let history_rows: Vec<HistoryItem> = {
        let mut stmt = conn.prepare(&hist_sql).map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params_from_iter(hist_params), |r| {
                let payload: String = r.get(9)?;
                Ok(HistoryItem {
                    id: r.get(0)?,
                    phase: r.get(1)?,
                    outcome: r.get(2)?,
                    completed_utc_ms: r.get(3)?,
                    completion_date: r.get(4)?,
                    timezone: r.get(5)?,
                    active_ms: r.get(6)?,
                    eligible_ms: r.get(7)?,
                    habit_name: r.get(8)?,
                    intention: extract_intention(&payload),
                })
            })
            .map_err(|e| e.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let has_more = history_rows.len() > 20;
    let history: Vec<HistoryItem> = history_rows.into_iter().take(20).collect();
    let next_cursor = if has_more {
        history.last().map(|last| ProductionCursor {
            before_utc_ms: last.completed_utc_ms,
            before_id: last.id.clone(),
            ceiling,
            context,
        })
    } else {
        None
    };

    let streaks = compute_streaks(conn, &today, query.habit_id.as_deref(), ceiling)?;
    let kairos = compute_kairos(
        conn,
        &start_date,
        &end_date,
        &timezone,
        query.habit_id.as_deref(),
        ceiling,
    )?;

    let goals = read_goals_for(
        conn,
        &end_date,
        &today,
        &timezone,
        query.habit_id.as_deref(),
        ceiling,
        now,
    )?;

    Ok(ProductionSnapshot {
        version: 1,
        today,
        timezone,
        start_date,
        end_date,
        days: query.days,
        habit_id: query.habit_id.clone(),
        ceiling,
        refresh_after_ms: next_civil_day(now, &goals.timezone)?,
        metrics: ProductionMetrics {
            eligible_ms,
            interrupted_ms,
            sessions,
            active_days,
            average_per_day_ms: eligible_ms as f64 / query.days as f64,
            average_per_active_day_ms: if active_days > 0 {
                Some(eligible_ms as f64 / active_days as f64)
            } else {
                None
            },
        },
        streaks,
        kairos,
        previous: ProductionPrevious {
            days: comp.days,
            current_ms,
            previous_ms,
            percent_change: if comp.days > 0 {
                change_percent(current_ms, previous_ms)
            } else {
                None
            },
        },
        days_data,
        goals,
        habits,
        history,
        next_cursor,
    })
}

pub fn read_day(
    conn: &Connection,
    q: &ProductionDayQuery,
    now: i64,
    fallback_tz: &str,
) -> Result<ProductionDay, String> {
    if !validate_local_date(&q.date) || q.ceiling < 0 {
        return Err("INVALID_DAY_QUERY".to_string());
    }
    let context = format!(
        "day:{}:{}",
        q.date,
        q.habit_id.as_deref().unwrap_or("global")
    );
    if let Some(ref cur) = q.cursor {
        if cur.context != context || cur.ceiling != q.ceiling {
            return Err("INVALID_CURSOR".to_string());
        }
    }
    let meta = read(
        conn,
        &ProductionQuery {
            days: 1,
            end_date: Some(q.date.clone()),
            habit_id: q.habit_id.clone(),
            cursor: None,
            ceiling: Some(q.ceiling),
        },
        now,
        fallback_tz,
    )?;

    let mut params_vec: Vec<SqlValue> = vec![
        SqlValue::Text(q.date.clone()),
        SqlValue::Integer(q.ceiling),
        SqlValue::Text(q.date.clone()),
        SqlValue::Text(q.date.clone()),
    ];
    let mut filter = String::new();
    if let Some(ref hid) = q.habit_id {
        filter.push_str(" AND s.habit_id = ?");
        params_vec.push(SqlValue::Text(hid.clone()));
    }
    if let Some(ref cur) = q.cursor {
        filter.push_str(" AND (s.completed_utc < ? OR (s.completed_utc = ? AND s.id < ?))");
        params_vec.push(SqlValue::Integer(cur.before_utc_ms));
        params_vec.push(SqlValue::Integer(cur.before_utc_ms));
        params_vec.push(SqlValue::Text(cur.before_id.clone()));
    }

    let sql = format!(
        "SELECT s.id, s.phase, s.outcome, s.started_utc, s.completed_utc, s.completion_date, s.timezone, s.active_ms, s.eligible_ms, h.name, COALESCE(c.duration_ms, 0), s.payload
         FROM focus_sessions s
         LEFT JOIN habits h ON h.id = s.habit_id
         LEFT JOIN focus_daily_credit c ON c.session_id = s.id AND c.local_date = ?
         WHERE s.rowid <= ? AND s.phase IN ('focus', 'free')
           AND (s.id IN (SELECT session_id FROM focus_daily_credit WHERE local_date = ?) OR s.completion_date = ?){filter}
         ORDER BY s.completed_utc DESC, s.id DESC LIMIT 21"
    );
    let rows: Vec<DayHistoryItem> = {
        let mut stmt = conn.prepare_cached(&sql).map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params_from_iter(params_vec), |r| {
                let payload: String = r.get(11)?;
                Ok(DayHistoryItem {
                    id: r.get(0)?,
                    phase: r.get(1)?,
                    outcome: r.get(2)?,
                    started_utc_ms: r.get(3)?,
                    completed_utc_ms: r.get(4)?,
                    completion_date: r.get(5)?,
                    timezone: r.get(6)?,
                    active_ms: r.get(7)?,
                    eligible_ms: r.get(8)?,
                    habit_name: r.get(9)?,
                    intention: extract_intention(&payload),
                    day_credit_ms: r.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let has_more = rows.len() > 20;
    let history: Vec<DayHistoryItem> = rows.into_iter().take(20).collect();
    let next_cursor = if has_more {
        history.last().map(|last| ProductionCursor {
            before_utc_ms: last.completed_utc_ms,
            before_id: last.id.clone(),
            ceiling: q.ceiling,
            context,
        })
    } else {
        None
    };

    Ok(ProductionDay {
        date: q.date.clone(),
        eligible_ms: meta.metrics.eligible_ms,
        interrupted_ms: meta.metrics.interrupted_ms,
        history,
        next_cursor,
    })
}

pub fn export_history_page(
    conn: &Connection,
    query: &ProductionQuery,
    now: i64,
    fallback_tz: &str,
) -> Result<ProductionHistoryPage, String> {
    if query.habit_id.is_some() {
        return Err("EXPORT_GLOBAL_ONLY".to_string());
    }
    let tz = scope_timezone(conn, fallback_tz, None)?;
    let today = civil_date(now, &tz)?;
    let end_date = query.end_date.clone().unwrap_or_else(|| today.clone());
    if end_date > today {
        return Err("FUTURE_PERIOD".to_string());
    }
    let start_date = date_range(&end_date, query.days)?[0].clone();
    let context = format!("{}:{}:global", query.days, end_date);
    let maximum = data_ceiling(conn)?;
    let ceiling = query
        .cursor
        .as_ref()
        .map(|c| c.ceiling)
        .or(query.ceiling)
        .unwrap_or(maximum);
    if ceiling > maximum {
        return Err("INVALID_CURSOR".to_string());
    }
    if let Some(ref cur) = query.cursor {
        if cur.context != context || (query.ceiling.is_some() && query.ceiling != Some(ceiling)) {
            return Err("INVALID_CURSOR".to_string());
        }
    }

    let lower_utc = utc_midnight_ms(&start_date)? - 36 * 3_600_000;
    let upper_utc = utc_midnight_ms(&add_days(&end_date, 1)?)? + 36 * 3_600_000;
    let mut params_vec: Vec<SqlValue> = vec![
        SqlValue::Text(start_date),
        SqlValue::Text(end_date.clone()),
        SqlValue::Integer(ceiling),
        SqlValue::Integer(lower_utc),
        SqlValue::Integer(upper_utc),
    ];
    let before_clause = if let Some(ref cur) = query.cursor {
        params_vec.push(SqlValue::Integer(cur.before_utc_ms));
        params_vec.push(SqlValue::Integer(cur.before_utc_ms));
        params_vec.push(SqlValue::Text(cur.before_id.clone()));
        " AND (s.completed_utc < ? OR (s.completed_utc = ? AND s.id < ?))"
    } else {
        ""
    };

    let sql = format!(
        "SELECT s.id, s.phase, s.outcome, s.completed_utc, s.completion_date, s.timezone, s.active_ms, s.eligible_ms, h.name, s.payload
         FROM focus_sessions s LEFT JOIN habits h ON h.id = s.habit_id
         WHERE s.completion_date BETWEEN ? AND ? AND s.rowid <= ? AND s.completed_utc >= ? AND s.completed_utc < ? AND s.phase IN ('focus', 'free'){before_clause}
         ORDER BY s.completed_utc DESC, s.id DESC LIMIT 501"
    );
    let rows: Vec<HistoryItem> = {
        let mut stmt = conn.prepare_cached(&sql).map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map(params_from_iter(params_vec), |r| {
                let payload: String = r.get(9)?;
                Ok(HistoryItem {
                    id: r.get(0)?,
                    phase: r.get(1)?,
                    outcome: r.get(2)?,
                    completed_utc_ms: r.get(3)?,
                    completion_date: r.get(4)?,
                    timezone: r.get(5)?,
                    active_ms: r.get(6)?,
                    eligible_ms: r.get(7)?,
                    habit_name: r.get(8)?,
                    intention: extract_intention(&payload),
                })
            })
            .map_err(|e| e.to_string())?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
    };

    let has_more = rows.len() > 500;
    let history: Vec<HistoryItem> = rows.into_iter().take(500).collect();
    let next_cursor = if has_more {
        history.last().map(|last| ProductionCursor {
            before_utc_ms: last.completed_utc_ms,
            before_id: last.id.clone(),
            ceiling,
            context,
        })
    } else {
        None
    };

    Ok(ProductionHistoryPage {
        end_date,
        ceiling,
        history,
        next_cursor,
    })
}
