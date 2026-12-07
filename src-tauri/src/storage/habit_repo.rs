use crate::domain::habits::{
    occurrence, statistics, Frequency, HabitVersion, Occurrence, ALLOWED_HABIT_ICONS,
};
use crate::domain::time::{add_days, civil_date, next_civil_day, validate_local_date};
use crate::domain::timer::{TimerRecord, TimerSession};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HabitInput {
    pub name: String,
    pub kind: String,
    pub frequency: Frequency,
    pub target_minutes: i64,
    #[serde(default)]
    pub icon: Option<String>,
}

impl HabitInput {
    pub fn normalized(&self) -> Option<Self> {
        let trimmed = self.name.trim().to_string();
        if trimmed.is_empty() || trimmed.chars().count() > 80 {
            return None;
        }
        if !matches!(self.kind.as_str(), "action" | "time") {
            return None;
        }
        if !self.frequency.is_valid() || !(1..=480).contains(&self.target_minutes) {
            return None;
        }
        if let Some(ref ic) = self.icon {
            if !ALLOWED_HABIT_ICONS.contains(&ic.as_str()) {
                return None;
            }
        }
        Some(Self {
            name: trimmed,
            kind: self.kind.clone(),
            frequency: self.frequency.clone(),
            target_minutes: self.target_minutes,
            icon: self.icon.clone(),
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HabitCommand {
    pub command_id: String,
    pub expected_revision: i64,
    pub action: String,
    pub habit_id: Option<String>,
    #[serde(default)]
    pub input: Option<HabitInput>,
    #[serde(default)]
    pub apply_today: Option<bool>,
    #[serde(default)]
    pub expected_date: Option<String>,
    #[serde(default)]
    pub confirm_permanent: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitView {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub icon: String,
    pub timezone: String,
    pub archived: bool,
    pub frequency: Frequency,
    pub target_minutes: i64,
    pub pending_change: bool,
    pub next_frequency: Option<Frequency>,
    pub next_target_minutes: Option<i64>,
    pub today: Occurrence,
    pub history: Vec<Occurrence>,
    pub streak: i64,
    pub completed: i64,
    pub expected: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitsSnapshot {
    pub version: u8,
    pub revision: i64,
    pub today: String,
    pub refresh_after_ms: i64,
    pub habits: Vec<HabitView>,
    pub selected_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HabitReply {
    pub code: String,
    pub snapshot: Option<HabitsSnapshot>,
}

struct HabitRow {
    id: String,
    name: String,
    kind: String,
    timezone: String,
    created_date: String,
}

fn read_state(conn: &Connection) -> Result<(i64, Option<String>), String> {
    let mut stmt = conn
        .prepare_cached("SELECT revision, selected_id FROM habit_state WHERE id = 1")
        .map_err(|e| format!("HABIT_STATE:{e}"))?;
    stmt.query_row([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| format!("HABIT_STATE:{e}"))
}

fn read_versions(conn: &Connection, habit_id: &str) -> Result<Vec<HabitVersion>, String> {
    let mut stmt = conn
        .prepare_cached(
            "SELECT payload FROM habit_versions WHERE habit_id = ? ORDER BY effective_date",
        )
        .map_err(|e| format!("HABIT_VERSIONS:{e}"))?;
    let rows = stmt
        .query_map(params![habit_id], |r| r.get::<_, String>(0))
        .map_err(|e| format!("HABIT_VERSIONS_MAP:{e}"))?;
    let mut out = Vec::new();
    for raw in rows {
        let raw = raw.map_err(|e| e.to_string())?;
        let parsed: HabitVersion =
            serde_json::from_str(&raw).map_err(|e| format!("HABIT_VERSION_JSON:{e}"))?;
        out.push(parsed);
    }
    Ok(out)
}

pub fn selected(conn: &Connection, now: i64) -> Result<Option<String>, String> {
    let (_, selected_id) = read_state(conn)?;
    let Some(id) = selected_id else {
        return Ok(None);
    };
    let mut stmt = conn
        .prepare_cached("SELECT kind, timezone FROM habits WHERE id = ?")
        .map_err(|e| format!("HABIT_SELECTED:{e}"))?;
    let row: Option<(String, String)> = stmt
        .query_row(params![id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(|e| format!("HABIT_SELECTED:{e}"))?;
    let Some((kind, tz)) = row else {
        return Ok(None);
    };
    if kind != "time" {
        return Ok(None);
    }
    let today = civil_date(now, &tz)?;
    let versions = read_versions(conn, &id)?;
    let active = versions
        .iter()
        .rfind(|v| v.date <= today)
        .map(|v| v.active)
        .unwrap_or(false);
    Ok(if active { Some(id) } else { None })
}

pub fn read(conn: &Connection, now: i64, timezone: &str) -> Result<HabitsSnapshot, String> {
    let (revision, raw_selected_id) = read_state(conn)?;
    let mut stmt = conn
        .prepare_cached(
            "SELECT id, name, kind, timezone, created_date FROM habits ORDER BY created_date, id",
        )
        .map_err(|e| format!("HABITS_SELECT:{e}"))?;
    let rows: Vec<HabitRow> = stmt
        .query_map([], |r| {
            Ok(HabitRow {
                id: r.get(0)?,
                name: r.get(1)?,
                kind: r.get(2)?,
                timezone: r.get(3)?,
                created_date: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut versions_by_habit: HashMap<String, Vec<HabitVersion>> =
        HashMap::with_capacity(rows.len());
    let mut checks_by_habit: HashMap<String, HashSet<String>> = HashMap::with_capacity(rows.len());
    let mut credits_by_habit: HashMap<String, HashMap<String, i64>> =
        HashMap::with_capacity(rows.len());

    if !rows.is_empty() {
        let mut v_stmt = conn
            .prepare_cached(
                "SELECT habit_id, payload FROM habit_versions ORDER BY habit_id, effective_date",
            )
            .map_err(|e| format!("HABIT_VERSIONS_ALL:{e}"))?;
        let v_rows = v_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for item in v_rows {
            let (hid, raw) = item.map_err(|e| e.to_string())?;
            let parsed: HabitVersion =
                serde_json::from_str(&raw).map_err(|e| format!("HABIT_VERSION_JSON:{e}"))?;
            versions_by_habit.entry(hid).or_default().push(parsed);
        }

        let mut c_stmt = conn
            .prepare_cached("SELECT habit_id, local_date FROM habit_checks")
            .map_err(|e| e.to_string())?;
        let c_rows = c_stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for item in c_rows {
            let (hid, d) = item.map_err(|e| e.to_string())?;
            checks_by_habit.entry(hid).or_default().insert(d);
        }

        let mut cr_stmt = conn
            .prepare_cached(
                "SELECT habit_id, local_date, SUM(duration_ms) FROM habit_contributions GROUP BY habit_id, local_date",
            )
            .map_err(|e| e.to_string())?;
        let cr_rows = cr_stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for item in cr_rows {
            let (hid, d, dur) = item.map_err(|e| e.to_string())?;
            credits_by_habit.entry(hid).or_default().insert(d, dur);
        }
    }

    let mut zones: HashSet<String> = HashSet::new();
    zones.insert(timezone.to_string());
    let mut active_selected_id: Option<String> = None;

    let mut habits = Vec::with_capacity(rows.len());
    for row in rows {
        zones.insert(row.timezone.clone());
        let today = civil_date(now, &row.timezone)?;
        let all_versions = versions_by_habit
            .remove(&row.id)
            .ok_or_else(|| "HABIT_VERSIONS_MISSING".to_string())?;
        if all_versions.is_empty() {
            return Err("HABIT_VERSIONS_EMPTY".to_string());
        }
        let current = all_versions
            .iter()
            .rfind(|v| v.date <= today)
            .cloned()
            .unwrap_or_else(|| {
                let mut fallback = all_versions[0].clone();
                fallback.active = false;
                fallback
            });

        if raw_selected_id.as_deref() == Some(row.id.as_str())
            && row.kind == "time"
            && current.active
        {
            active_selected_id = Some(row.id.clone());
        }

        let empty_checks = HashSet::new();
        let checks = checks_by_habit.get(&row.id).unwrap_or(&empty_checks);
        let empty_credits = HashMap::new();
        let credits = credits_by_habit.get(&row.id).unwrap_or(&empty_credits);

        let build_day = |d: &str| -> Occurrence {
            occurrence(
                d,
                &today,
                &all_versions,
                checks.contains(d),
                *credits.get(d).unwrap_or(&0),
                &row.kind,
            )
        };

        let mut elapsed = Vec::new();
        let mut cursor = row.created_date.clone();
        while cursor <= today {
            elapsed.push(build_day(&cursor));
            cursor = add_days(&cursor, 1)?;
        }

        let mut history = Vec::with_capacity(28);
        for i in 0..28 {
            let d = add_days(&today, i - 27)?;
            history.push(build_day(&d));
        }

        let next_ver = all_versions.iter().find(|v| v.date > today);
        let hist_stats = statistics(&history);
        let full_streak = statistics(&elapsed).streak;
        let icon = all_versions
            .last()
            .and_then(|v| v.icon.clone())
            .unwrap_or_else(|| {
                if row.kind == "time" {
                    "timer".to_string()
                } else {
                    "book".to_string()
                }
            });

        let today_occurrence = build_day(&today);

        habits.push(HabitView {
            id: row.id,
            name: row.name,
            kind: row.kind,
            icon,
            timezone: row.timezone,
            archived: !current.active,
            frequency: current.frequency,
            target_minutes: current.target_minutes,
            pending_change: next_ver.is_some(),
            next_frequency: next_ver.map(|v| v.frequency.clone()),
            next_target_minutes: next_ver.map(|v| v.target_minutes),
            today: today_occurrence,
            history,
            streak: full_streak,
            completed: hist_stats.completed,
            expected: hist_stats.expected,
        });
    }

    let mut refresh_after_ms = i64::MAX;
    for z in zones {
        refresh_after_ms = refresh_after_ms.min(next_civil_day(now, &z)?);
    }

    Ok(HabitsSnapshot {
        version: 1,
        revision,
        today: civil_date(now, timezone)?,
        refresh_after_ms,
        habits,
        selected_id: active_selected_id,
    })
}

pub fn command(
    conn: &mut Connection,
    raw_cmd: serde_json::Value,
    now: i64,
    timezone: &str,
) -> Result<HabitReply, String> {
    let parsed: Result<HabitCommand, _> = serde_json::from_value(raw_cmd);
    let Ok(mut cmd) = parsed else {
        return Ok(HabitReply {
            code: "invalid".to_string(),
            snapshot: Some(read(conn, now, timezone)?),
        });
    };
    if uuid::Uuid::parse_str(&cmd.command_id).is_err() || cmd.expected_revision < 0 {
        return Ok(HabitReply {
            code: "invalid".to_string(),
            snapshot: Some(read(conn, now, timezone)?),
        });
    }
    if let Some(ref hid) = cmd.habit_id {
        if uuid::Uuid::parse_str(hid).is_err() {
            return Ok(HabitReply {
                code: "invalid".to_string(),
                snapshot: Some(read(conn, now, timezone)?),
            });
        }
    }
    if let Some(ref expected_d) = cmd.expected_date {
        if !validate_local_date(expected_d) {
            return Ok(HabitReply {
                code: "invalid".to_string(),
                snapshot: Some(read(conn, now, timezone)?),
            });
        }
    }
    if let Some(ref inp) = cmd.input {
        let Some(norm) = inp.normalized() else {
            return Ok(HabitReply {
                code: "invalid".to_string(),
                snapshot: Some(read(conn, now, timezone)?),
            });
        };
        cmd.input = Some(norm);
    }

    let fingerprint = serde_json::to_string(&cmd).unwrap_or_default();
    let code = {
        let tx = conn.transaction().map_err(|e| format!("HABIT_TX:{e}"))?;

        let prev: Option<String> = tx
            .query_row(
                "SELECT fingerprint FROM habit_commands WHERE id = ?",
                params![cmd.command_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(prev_fp) = prev {
            return Ok(HabitReply {
                code: if prev_fp == fingerprint {
                    "ok".to_string()
                } else {
                    "conflict".to_string()
                },
                snapshot: Some(read(&tx, now, timezone)?),
            });
        }

        let (current_rev, _) = read_state(&tx)?;
        if current_rev != cmd.expected_revision {
            return Ok(HabitReply {
                code: "conflict".to_string(),
                snapshot: Some(read(&tx, now, timezone)?),
            });
        }

        let row: Option<HabitRow> = match cmd.habit_id.as_deref() {
            Some(id) => tx
                .query_row(
                    "SELECT id, name, kind, timezone, created_date FROM habits WHERE id = ?",
                    params![id],
                    |r| {
                        Ok(HabitRow {
                            id: r.get(0)?,
                            name: r.get(1)?,
                            kind: r.get(2)?,
                            timezone: r.get(3)?,
                            created_date: r.get(4)?,
                        })
                    },
                )
                .optional()
                .map_err(|e| e.to_string())?,
            None => None,
        };

        let target_tz = row.as_ref().map(|r| r.timezone.as_str()).unwrap_or(timezone);
        let today = civil_date(now, target_tz)?;
        let list = match row.as_ref() {
            Some(r) => read_versions(&tx, &r.id)?,
            None => Vec::new(),
        };
        let current_ver = list.iter().rfind(|v| v.date <= today).cloned();

        let resolved_icon = cmd
            .input
            .as_ref()
            .and_then(|i| i.icon.clone())
            .or_else(|| list.last().and_then(|v| v.icon.clone()))
            .unwrap_or_else(|| {
                if row.as_ref().map(|r| r.kind.as_str()) == Some("time") {
                    "timer".to_string()
                } else {
                    "book".to_string()
                }
            });

        let write_version = |id: &str, ver: &HabitVersion| -> Result<(), String> {
            let payload = serde_json::to_string(ver).map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO habit_versions VALUES (?, ?, ?) ON CONFLICT(habit_id, effective_date) DO UPDATE SET payload = excluded.payload",
                params![id, ver.date, payload],
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        };

        let outcome_code = if cmd.action != "create" && cmd.input.is_some() && cmd.action != "edit" {
            "invalid"
        } else {
            match cmd.action.as_str() {
                "create" => {
                    let count: i64 = tx
                        .query_row("SELECT COUNT(*) FROM habits", [], |r| r.get(0))
                        .map_err(|e| e.to_string())?;
                    let (Some(ref input), Some(ref hid)) = (&cmd.input, &cmd.habit_id) else {
                        return Ok(HabitReply {
                            code: "invalid".to_string(),
                            snapshot: Some(read(&tx, now, timezone)?),
                        });
                    };
                    if row.is_some() || count >= 100 {
                        "invalid"
                    } else {
                        tx.execute(
                            "INSERT INTO habits VALUES (?, ?, ?, ?, ?)",
                            params![hid, input.name, input.kind, timezone, today],
                        )
                        .map_err(|e| e.to_string())?;
                        let default_ic = input.icon.clone().unwrap_or_else(|| {
                            if input.kind == "time" {
                                "timer".to_string()
                            } else {
                                "book".to_string()
                            }
                        });
                        write_version(
                            hid,
                            &HabitVersion {
                                date: today.clone(),
                                active: true,
                                frequency: input.frequency.clone(),
                                target_minutes: input.target_minutes,
                                icon: Some(default_ic),
                            },
                        )?;
                        "ok"
                    }
                }
                "select" => {
                    if let Some(ref hid) = cmd.habit_id {
                        let valid = row
                            .as_ref()
                            .map(|r| r.kind == "time")
                            .unwrap_or(false)
                            && current_ver.as_ref().map(|v| v.active).unwrap_or(false);
                        if !valid {
                            "invalid"
                        } else {
                            tx.execute(
                                "UPDATE habit_state SET selected_id = ? WHERE id = 1",
                                params![hid],
                            )
                            .map_err(|e| e.to_string())?;
                            "ok"
                        }
                    } else {
                        tx.execute("UPDATE habit_state SET selected_id = NULL WHERE id = 1", [])
                            .map_err(|e| e.to_string())?;
                        "ok"
                    }
                }
                other => {
                    let (Some(ref r), Some(ref cur)) = (&row, &current_ver) else {
                        return Ok(HabitReply {
                            code: "invalid".to_string(),
                            snapshot: Some(read(&tx, now, timezone)?),
                        });
                    };
                    match other {
                        "delete" => {
                            if cmd.confirm_permanent != Some(true) {
                                "invalid"
                            } else {
                                let head_raw: Option<String> = tx
                                    .query_row(
                                        "SELECT payload FROM timer_head WHERE id = 1",
                                        [],
                                        |rw| rw.get(0),
                                    )
                                    .optional()
                                    .map_err(|e| e.to_string())?;
                                let bound = head_raw
                                    .and_then(|raw| serde_json::from_str::<TimerRecord>(&raw).ok())
                                    .and_then(|rec| {
                                        rec.session
                                            .and_then(|s| s.habit_id_str().map(ToOwned::to_owned))
                                    })
                                    .as_deref()
                                    == Some(r.id.as_str());
                                if bound {
                                    "invalid"
                                } else {
                                    tx.execute(
                                        "UPDATE habit_state SET selected_id = NULL WHERE selected_id = ?",
                                        params![r.id],
                                    )
                                    .map_err(|e| e.to_string())?;
                                    let sessions: Vec<(String, String)> = {
                                        let mut s_stmt = tx
                                            .prepare("SELECT id, payload FROM focus_sessions WHERE habit_id = ?")
                                            .map_err(|e| e.to_string())?;
                                        let mapped = s_stmt
                                            .query_map(params![r.id], |rw| Ok((rw.get(0)?, rw.get(1)?)))
                                            .map_err(|e| e.to_string())?;
                                        mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
                                    };
                                    for (sid, spayload) in sessions {
                                        let mut parsed_sess: TimerSession =
                                            serde_json::from_str(&spayload)
                                                .map_err(|e| e.to_string())?;
                                        parsed_sess.habit_id = Some(None);
                                        let updated = serde_json::to_string(&parsed_sess)
                                            .map_err(|e| e.to_string())?;
                                        tx.execute(
                                            "UPDATE focus_sessions SET habit_id = NULL, payload = ? WHERE id = ?",
                                            params![updated, sid],
                                        )
                                        .map_err(|e| e.to_string())?;
                                    }
                                    for table in ["habit_contributions", "habit_checks", "habit_versions"] {
                                        tx.execute(
                                            &format!("DELETE FROM {table} WHERE habit_id = ?"),
                                            params![r.id],
                                        )
                                        .map_err(|e| e.to_string())?;
                                    }
                                    let removed_goals = tx
                                        .execute(
                                            "DELETE FROM production_goal_versions WHERE scope = ?",
                                            params![format!("habit:{}", r.id)],
                                        )
                                        .map_err(|e| e.to_string())?;
                                    if removed_goals > 0 {
                                        tx.execute(
                                            "UPDATE production_goal_state SET revision = revision + 1 WHERE id = 1",
                                            [],
                                        )
                                        .map_err(|e| e.to_string())?;
                                    }
                                    tx.execute("DELETE FROM habits WHERE id = ?", params![r.id])
                                        .map_err(|e| e.to_string())?;
                                    "ok"
                                }
                            }
                        }
                        "edit" => {
                            let Some(ref inp) = cmd.input else {
                                return Ok(HabitReply {
                                    code: "invalid".to_string(),
                                    snapshot: Some(read(&tx, now, timezone)?),
                                });
                            };
                            if inp.kind != r.kind || !cur.active {
                                "invalid"
                            } else {
                                tx.execute(
                                    "UPDATE habits SET name = ? WHERE id = ?",
                                    params![inp.name, r.id],
                                )
                                .map_err(|e| e.to_string())?;
                                let eff_date = if cmd.apply_today == Some(true) {
                                    today.clone()
                                } else {
                                    add_days(&today, 1)?
                                };
                                tx.execute(
                                    "DELETE FROM habit_versions WHERE habit_id = ? AND effective_date > ?",
                                    params![r.id, today],
                                )
                                .map_err(|e| e.to_string())?;
                                write_version(
                                    &r.id,
                                    &HabitVersion {
                                        date: eff_date,
                                        active: true,
                                        frequency: inp.frequency.clone(),
                                        target_minutes: inp.target_minutes,
                                        icon: Some(resolved_icon),
                                    },
                                )?;
                                "ok"
                            }
                        }
                        "archive" | "restore" => {
                            let target_active = other == "restore";
                            if cur.active == target_active {
                                "invalid"
                            } else {
                                tx.execute(
                                    "DELETE FROM habit_versions WHERE habit_id = ? AND effective_date > ?",
                                    params![r.id, today],
                                )
                                .map_err(|e| e.to_string())?;
                                write_version(
                                    &r.id,
                                    &HabitVersion {
                                        date: today.clone(),
                                        active: target_active,
                                        frequency: cur.frequency.clone(),
                                        target_minutes: cur.target_minutes,
                                        icon: Some(resolved_icon),
                                    },
                                )?;
                                if other == "archive" {
                                    tx.execute(
                                        "UPDATE habit_state SET selected_id = NULL WHERE selected_id = ?",
                                        params![r.id],
                                    )
                                    .map_err(|e| e.to_string())?;
                                }
                                "ok"
                            }
                        }
                        "check" | "undo" => {
                            if cmd.expected_date.as_deref() != Some(today.as_str()) {
                                "conflict"
                            } else if r.kind != "action"
                                || occurrence(&today, &today, &list, false, 0, "action").status
                                    != "pending"
                            {
                                "invalid"
                            } else {
                                if other == "check" {
                                    tx.execute(
                                        "INSERT OR IGNORE INTO habit_checks VALUES (?, ?)",
                                        params![r.id, today],
                                    )
                                    .map_err(|e| e.to_string())?;
                                } else {
                                    tx.execute(
                                        "DELETE FROM habit_checks WHERE habit_id = ? AND local_date = ?",
                                        params![r.id, today],
                                    )
                                    .map_err(|e| e.to_string())?;
                                }
                                "ok"
                            }
                        }
                        _ => "invalid",
                    }
                }
            }
        };

        if outcome_code == "ok" {
            tx.execute(
                "INSERT INTO habit_commands VALUES (?, ?, ?)",
                params![cmd.command_id, fingerprint, now],
            )
            .map_err(|e| e.to_string())?;
            tx.execute("UPDATE habit_state SET revision = revision + 1 WHERE id = 1", [])
                .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        }
        outcome_code
    };

    Ok(HabitReply {
        code: code.to_string(),
        snapshot: Some(read(conn, now, timezone)?),
    })
}
