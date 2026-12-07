use crate::domain::time::{validate_local_date, validate_timezone, Segment};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum TimerPhase {
    #[serde(rename = "focus")]
    Focus,
    #[serde(rename = "short-break")]
    ShortBreak,
    #[serde(rename = "long-break")]
    LongBreak,
    #[serde(rename = "free")]
    Free,
}

impl TimerPhase {
    pub fn is_break(self) -> bool {
        matches!(self, TimerPhase::ShortBreak | TimerPhase::LongBreak)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            TimerPhase::Focus => "focus",
            TimerPhase::ShortBreak => "short-break",
            TimerPhase::LongBreak => "long-break",
            TimerPhase::Free => "free",
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum TimerState {
    #[serde(rename = "idle")]
    Idle,
    #[serde(rename = "running")]
    Running,
    #[serde(rename = "paused")]
    Paused,
    #[serde(rename = "awaiting-next")]
    AwaitingNext,
    #[serde(rename = "recovering")]
    Recovering,
    #[serde(rename = "storage-error")]
    StorageError,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preset {
    pub focus_ms: i64,
    pub short_break_ms: i64,
    pub long_break_ms: i64,
    pub long_every: i64,
}

impl Default for Preset {
    fn default() -> Self {
        Self {
            focus_ms: 1_500_000,
            short_break_ms: 300_000,
            long_break_ms: 900_000,
            long_every: 4,
        }
    }
}

impl Preset {
    pub fn is_valid(&self) -> bool {
        let valid_ms = |v: i64| (1_000..=28_800_000).contains(&v);
        valid_ms(self.focus_ms)
            && valid_ms(self.short_break_ms)
            && valid_ms(self.long_break_ms)
            && (1..=12).contains(&self.long_every)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimerConfiguration {
    pub focus_minutes: i64,
    pub short_break_minutes: i64,
    pub long_break_minutes: i64,
    pub long_every: i64,
    pub proportional: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_advance: Option<bool>,
}

impl Default for TimerConfiguration {
    fn default() -> Self {
        Self {
            focus_minutes: 25,
            short_break_minutes: 5,
            long_break_minutes: 15,
            long_every: 4,
            proportional: true,
            auto_advance: None,
        }
    }
}

impl TimerConfiguration {
    pub fn is_valid(&self) -> bool {
        (1..=240).contains(&self.focus_minutes)
            && (1..=120).contains(&self.short_break_minutes)
            && (1..=120).contains(&self.long_break_minutes)
            && (1..=12).contains(&self.long_every)
    }
}

pub fn configured_preset(config: Option<&TimerConfiguration>) -> Preset {
    let default = TimerConfiguration::default();
    let cfg = config.unwrap_or(&default);
    Preset {
        focus_ms: cfg.focus_minutes * 60_000,
        short_break_ms: if cfg.proportional {
            cfg.focus_minutes * 12_000
        } else {
            cfg.short_break_minutes * 60_000
        },
        long_break_ms: if cfg.proportional {
            cfg.focus_minutes * 36_000
        } else {
            cfg.long_break_minutes * 60_000
        },
        long_every: cfg.long_every,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimerSession {
    pub id: String,
    pub phase: TimerPhase,
    pub preset: Preset,
    pub timezone: String,
    pub started_utc_ms: i64,
    pub segments: Vec<Segment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub habit_id: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intention: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub single_focus: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_advance: Option<bool>,
}

impl TimerSession {
    pub fn habit_id_str(&self) -> Option<&str> {
        self.habit_id.as_ref().and_then(|inner| inner.as_deref())
    }

    pub fn intention_str(&self) -> Option<&str> {
        self.intention
            .as_ref()
            .and_then(|inner| inner.as_deref())
            .filter(|s| !s.is_empty())
    }

    pub fn is_valid(&self) -> bool {
        uuid::Uuid::parse_str(&self.id).is_ok()
            && self.preset.is_valid()
            && validate_timezone(&self.timezone)
            && self.started_utc_ms >= 0
            && self
                .segments
                .iter()
                .all(|s| s.start_utc_ms >= 0 && s.duration_ms >= 0)
            && self
                .habit_id_str()
                .map(|id| uuid::Uuid::parse_str(id).is_ok())
                .unwrap_or(true)
            && self
                .intention_str()
                .map(|t| t.chars().count() <= 100 && !t.chars().any(|c| (c as u32) < 32))
                .unwrap_or(true)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimerRecord {
    pub version: u8,
    pub revision: i64,
    pub state: TimerState,
    pub phase: TimerPhase,
    pub next_phase: TimerPhase,
    pub cycle: i64,
    pub session: Option<TimerSession>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub configuration: Option<TimerConfiguration>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cycle_base: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cycle_every: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cycle_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub single_focus: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focus_completed: Option<bool>,
}

impl TimerRecord {
    pub fn initial() -> Self {
        Self {
            version: 1,
            revision: 0,
            state: TimerState::Idle,
            phase: TimerPhase::Focus,
            next_phase: TimerPhase::Focus,
            cycle: 0,
            session: None,
            configuration: None,
            cycle_base: None,
            cycle_every: None,
            cycle_date: None,
            single_focus: None,
            focus_completed: None,
        }
    }

    pub fn is_valid(&self) -> bool {
        if self.version != 1 || self.revision < 0 || self.cycle < 0 {
            return false;
        }
        if self.state == TimerState::StorageError {
            return false;
        }
        if self.cycle_base.unwrap_or(0) < 0 || self.cycle_base.unwrap_or(0) > self.cycle {
            return false;
        }
        if let Some(every) = self.cycle_every {
            if !(1..=12).contains(&every) {
                return false;
            }
        }
        if let Some(ref date) = self.cycle_date {
            if !validate_local_date(date) {
                return false;
            }
        }
        if let Some(ref cfg) = self.configuration {
            if !cfg.is_valid() {
                return false;
            }
        }
        if (self.state == TimerState::Idle) != self.session.is_none() {
            return false;
        }
        if let Some(ref s) = self.session {
            if !s.is_valid() || s.phase != self.phase {
                return false;
            }
            if let Some(limit) = duration(self.phase, Some(&s.preset)) {
                if active_ms(Some(s)) > limit {
                    return false;
                }
            }
        }
        true
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerSnapshot {
    pub version: u8,
    pub revision: i64,
    pub state: TimerState,
    pub phase: TimerPhase,
    pub next_phase: TimerPhase,
    pub cycle: i64,
    pub focus_number: i64,
    pub long_every: i64,
    pub session_id: Option<String>,
    pub elapsed_ms: i64,
    pub remaining_ms: Option<i64>,
    pub duration_ms: Option<i64>,
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub habit_id: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intention: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub configuration: Option<TimerConfiguration>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_preset: Option<Preset>,
    pub single_focus: bool,
    pub can_end_cycle: bool,
    pub focus_completed: bool,
    pub auto_advance: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimerCommand {
    pub command_id: String,
    pub expected_revision: i64,
    pub session_id: Option<String>,
    pub action: String,
    #[serde(default)]
    pub phase: Option<TimerPhase>,
    #[serde(default)]
    pub preset: Option<Preset>,
    #[serde(default)]
    pub configuration: Option<TimerConfiguration>,
    #[serde(default)]
    pub single_focus: Option<bool>,
    #[serde(default)]
    pub intention: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerReply {
    pub code: String,
    pub snapshot: TimerSnapshot,
}

pub fn active_ms(session: Option<&TimerSession>) -> i64 {
    session
        .map(|s| s.segments.iter().map(|seg| seg.duration_ms).sum())
        .unwrap_or(0)
}

pub fn can_end_cycle(record: &TimerRecord) -> bool {
    record.state != TimerState::Idle || record.cycle > record.cycle_base.unwrap_or(0)
}

pub fn close_cycle(record: &TimerRecord, date: String, focus_completed: bool) -> TimerRecord {
    let mut next = record.clone();
    next.state = TimerState::Idle;
    next.phase = TimerPhase::Focus;
    next.next_phase = TimerPhase::Focus;
    next.session = None;
    next.cycle_base = Some(record.cycle);
    next.cycle_date = Some(date);
    next.single_focus = Some(false);
    next.focus_completed = Some(focus_completed);
    next
}

pub fn duration(phase: TimerPhase, preset: Option<&Preset>) -> Option<i64> {
    let default = Preset::default();
    let p = preset.unwrap_or(&default);
    match phase {
        TimerPhase::Free => None,
        TimerPhase::Focus => Some(p.focus_ms),
        TimerPhase::ShortBreak => Some(p.short_break_ms),
        TimerPhase::LongBreak => Some(p.long_break_ms),
    }
}

pub fn complete(record: &TimerRecord) -> TimerRecord {
    let cycle = record.cycle + if record.phase == TimerPhase::Focus { 1 } else { 0 };
    let long_every = record
        .session
        .as_ref()
        .map(|s| s.preset.long_every)
        .unwrap_or(4);
    let next_phase = if record.phase == TimerPhase::Focus {
        if (cycle - record.cycle_base.unwrap_or(0)) % long_every == 0 {
            TimerPhase::LongBreak
        } else {
            TimerPhase::ShortBreak
        }
    } else {
        TimerPhase::Focus
    };
    let mut next = record.clone();
    next.state = TimerState::AwaitingNext;
    next.next_phase = next_phase;
    next.cycle = cycle;
    next
}

pub fn snapshot(record: &TimerRecord, extra_ms: i64, error: Option<String>) -> TimerSnapshot {
    let fallback_preset = configured_preset(record.configuration.as_ref());
    let active_preset = record
        .session
        .as_ref()
        .map(|s| &s.preset)
        .unwrap_or(&fallback_preset);
    let limit = duration(record.phase, Some(active_preset));
    let raw_elapsed = active_ms(record.session.as_ref()) + extra_ms;
    let elapsed = match limit {
        Some(l) => raw_elapsed.min(l),
        None => raw_elapsed,
    };
    let long_every = active_preset.long_every;
    let starts_new_group = record.state == TimerState::Idle
        && record
            .configuration
            .as_ref()
            .map(|c| c.long_every != record.cycle_every.unwrap_or(Preset::default().long_every))
            .unwrap_or(false);
    let completed = if starts_new_group {
        0
    } else {
        record.cycle - record.cycle_base.unwrap_or(0)
    };
    let focus_number = if record.state == TimerState::AwaitingNext || record.phase != TimerPhase::Focus
    {
        ((completed - 1).max(0) % long_every) + 1
    } else {
        (completed % long_every) + 1
    };

    let message = error.clone().or_else(|| {
        if record.state == TimerState::Recovering {
            Some("Sessão interrompida. Recupere o tempo confirmado ou descarte. O intervalo offline não foi contado.".to_string())
        } else {
            None
        }
    });

    TimerSnapshot {
        version: 1,
        revision: record.revision,
        state: if error.is_some() {
            TimerState::StorageError
        } else {
            record.state
        },
        phase: record.phase,
        next_phase: record.next_phase,
        cycle: record.cycle,
        focus_number,
        long_every,
        session_id: record.session.as_ref().map(|s| s.id.clone()),
        elapsed_ms: elapsed,
        remaining_ms: limit.map(|l| (l - elapsed).max(0)),
        duration_ms: limit,
        message,
        habit_id: record
            .session
            .as_ref()
            .map(|s| s.habit_id_str().map(ToOwned::to_owned)),
        intention: record
            .session
            .as_ref()
            .map(|s| s.intention_str().map(ToOwned::to_owned)),
        configuration: record.configuration.clone(),
        active_preset: record.session.as_ref().map(|s| s.preset.clone()),
        single_focus: record
            .session
            .as_ref()
            .and_then(|s| s.single_focus)
            .or(record.single_focus)
            .unwrap_or(false),
        can_end_cycle: can_end_cycle(record),
        focus_completed: record.focus_completed.unwrap_or(false),
        auto_advance: record
            .session
            .as_ref()
            .map(|s| s.auto_advance == Some(true))
            .unwrap_or_else(|| {
                record
                    .configuration
                    .as_ref()
                    .and_then(|c| c.auto_advance)
                    == Some(true)
            }),
    }
}

pub fn observe_history_transition(prev: &TimerSnapshot, next: &TimerSnapshot) -> bool {
    if next.revision < prev.revision {
        return false;
    }
    let terminal = matches!(next.state, TimerState::Idle | TimerState::AwaitingNext);
    next.cycle != prev.cycle
        || (terminal && (prev.session_id != next.session_id || prev.state != next.state))
}
