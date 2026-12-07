use crate::domain::time::{civil_date, next_civil_day, Segment};
use crate::domain::timer::{
    active_ms, can_end_cycle, close_cycle, complete, configured_preset, duration, snapshot, Preset,
    TimerCommand, TimerPhase, TimerRecord, TimerReply, TimerSession, TimerSnapshot, TimerState,
};
use crate::storage::habit_repo;
use crate::storage::timer_repo::{self, SessionOutcome, TimerCommandMeta, TimerCommit};
use rusqlite::Connection;
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::Notify;

const CHECKPOINT_MS: i64 = 15_000;

const STORAGE_MESSAGE: &str = "Não foi possível salvar a sessão. A contagem foi suspensa. Tente novamente; nenhum resultado foi confirmado na interface. Se o erro persistir, feche e reabra o aplicativo.";

#[derive(Debug, Clone, Copy)]
struct Anchor {
    monotonic: Instant,
    civil_ms: i64,
}

struct PendingCommit {
    commit: TimerCommit,
    anchor_active: bool,
}

struct Inner {
    record: TimerRecord,
    anchor: Option<Anchor>,
    extend_segment: bool,
    failure: bool,
    pending: Option<PendingCommit>,
    disposed: bool,
    restoring: bool,
    generation: u64,
}

pub struct TimerService {
    db: Arc<Mutex<Option<Connection>>>,
    timezone: String,
    inner: Mutex<Inner>,
    wake_notify: Notify,
}

pub(crate) enum RestoreStartError {
    Busy,
    StorageUnavailable,
}

pub(crate) struct RestoreGuard<'a> {
    timer: &'a TimerService,
    committed: bool,
}

impl RestoreGuard<'_> {
    pub(crate) fn commit(mut self) {
        self.committed = true;
    }
}

impl Drop for RestoreGuard<'_> {
    fn drop(&mut self) {
        let mut inner = self.timer.inner.lock().unwrap();
        inner.restoring = false;
        if self.committed {
            inner.disposed = true;
        }
        inner.generation += 1;
        drop(inner);
        self.timer.wake_notify.notify_one();
    }
}

pub fn now_utc_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl TimerService {
    pub fn new(db: Arc<Mutex<Option<Connection>>>, timezone: String, initial_ok: bool) -> Self {
        Self {
            db,
            timezone,
            inner: Mutex::new(Inner {
                record: TimerRecord::initial(),
                anchor: None,
                extend_segment: false,
                failure: !initial_ok,
                pending: None,
                disposed: false,
                restoring: false,
                generation: 0,
            }),
            wake_notify: Notify::new(),
        }
    }

    pub fn notified(&self) -> tokio::sync::futures::Notified<'_> {
        self.wake_notify.notified()
    }

    fn current_anchor() -> Anchor {
        Anchor {
            monotonic: Instant::now(),
            civil_ms: now_utc_ms(),
        }
    }

    fn extra_ms(inner: &Inner, now: Anchor) -> i64 {
        if inner.record.state == TimerState::Running && !inner.failure {
            if let Some(a) = inner.anchor {
                return now
                    .monotonic
                    .checked_duration_since(a.monotonic)
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0);
            }
        }
        0
    }

    pub fn read(&self) -> TimerSnapshot {
        let inner = self.inner.lock().unwrap();
        let extra = Self::extra_ms(&inner, Self::current_anchor());
        let err = if inner.failure {
            Some(STORAGE_MESSAGE.to_string())
        } else {
            None
        };
        snapshot(&inner.record, extra, err)
    }

    pub fn timezone(&self) -> &str {
        &self.timezone
    }

    pub fn is_storage_error(&self) -> bool {
        self.inner.lock().map(|g| g.failure).unwrap_or(true)
    }

    pub fn initialize(&self) -> TimerSnapshot {
        let mut inner = self.inner.lock().unwrap();
        inner.generation += 1;
        if inner.failure {
            return snapshot(&inner.record, 0, Some(STORAGE_MESSAGE.to_string()));
        }
        let loaded = {
            let db_guard = self.db.lock().unwrap();
            match db_guard.as_ref() {
                Some(conn) => timer_repo::load(conn),
                None => Err("DB_UNAVAILABLE".to_string()),
            }
        };
        match loaded {
            Ok(rec) => {
                inner.record = rec;
                if inner.record.state == TimerState::Running {
                    let mut recovered = inner.record.clone();
                    recovered.state = TimerState::Recovering;
                    let _ = self.save_locked(
                        &mut inner,
                        recovered,
                        TimerCommandMeta {
                            id: uuid::Uuid::new_v4().to_string(),
                            fingerprint: "startup-recovery".to_string(),
                        },
                        None,
                        None,
                    );
                }
                if !inner.failure {
                    let _ = self.roll_day_locked(&mut inner, Self::current_anchor());
                }
            }
            Err(_) => {
                inner.failure = true;
            }
        }
        let err = if inner.failure {
            Some(STORAGE_MESSAGE.to_string())
        } else {
            None
        };
        let snap = snapshot(&inner.record, 0, err);
        drop(inner);
        self.wake_notify.notify_one();
        snap
    }

    pub fn next_wake_delay_ms(&self) -> Option<(u64, u64)> {
        self.next_wake_at(Self::current_anchor())
    }

    fn next_wake_at(&self, now: Anchor) -> Option<(u64, u64)> {
        let inner = self.inner.lock().unwrap();
        if inner.disposed || inner.restoring || inner.failure {
            return None;
        }
        let gen = inner.generation;
        if inner.record.state == TimerState::Running {
            let extra = Self::extra_ms(&inner, now);
            let snap = snapshot(&inner.record, extra, None);
            let checkpoint_in = (CHECKPOINT_MS - extra).max(0);
            let rem = snap
                .remaining_ms
                .unwrap_or(checkpoint_in)
                .min(checkpoint_in)
                .max(0) as u64;
            return Some((gen, rem));
        }
        if matches!(
            inner.record.state,
            TimerState::Idle | TimerState::AwaitingNext
        ) {
            if let Some(cday) = self.cycle_day(&inner.record) {
                if let Ok(today) = civil_date(now.civil_ms, &self.timezone) {
                    let delay = if cday != today {
                        0
                    } else {
                        next_civil_day(now.civil_ms, &self.timezone)
                            .unwrap_or(60_000)
                            .max(1) as u64
                    };
                    return Some((gen, delay));
                }
            }
        }
        None
    }

    fn cycle_day(&self, record: &TimerRecord) -> Option<String> {
        record.cycle_date.clone().or_else(|| {
            record
                .session
                .as_ref()
                .and_then(|s| civil_date(s.started_utc_ms, &self.timezone).ok())
        })
    }

    fn roll_day_locked(&self, inner: &mut Inner, now: Anchor) -> bool {
        if !matches!(
            inner.record.state,
            TimerState::Idle | TimerState::AwaitingNext
        ) {
            return false;
        }
        let Ok(today) = civil_date(now.civil_ms, &self.timezone) else {
            return false;
        };
        let day = self.cycle_day(&inner.record);
        if day.as_deref() == Some(today.as_str())
            || (day.is_none() && !can_end_cycle(&inner.record))
        {
            return false;
        }
        let closed = close_cycle(&inner.record, today, false);
        let _ = self.save_locked(
            inner,
            closed,
            TimerCommandMeta {
                id: uuid::Uuid::new_v4().to_string(),
                fingerprint: "daily-cycle-reset".to_string(),
            },
            None,
            None,
        );
        true
    }

    fn completed_record(
        &self,
        record: &TimerRecord,
        now: Anchor,
        continue_automatically: bool,
    ) -> TimerRecord {
        let today =
            civil_date(now.civil_ms, &self.timezone).unwrap_or_else(|_| "1970-01-01".to_string());
        let mut next = complete(record);
        next.cycle_date = Some(self.cycle_day(record).unwrap_or_else(|| today.clone()));

        let single = record
            .session
            .as_ref()
            .and_then(|s| s.single_focus)
            .unwrap_or(false);
        if single || self.cycle_day(record).as_deref() != Some(today.as_str()) {
            return close_cycle(&next, today, record.phase == TimerPhase::Focus);
        }
        let Some(ref sess) = record.session else {
            return next;
        };
        if sess.auto_advance == Some(true) && record.phase == TimerPhase::LongBreak {
            return close_cycle(&next, today, true);
        }
        if sess.auto_advance == Some(true)
            && continue_automatically
            && record.phase != TimerPhase::Free
        {
            let phase = next.next_phase;
            next.state = TimerState::Running;
            next.phase = phase;
            next.focus_completed = Some(false);
            next.session = Some(TimerSession {
                id: uuid::Uuid::new_v4().to_string(),
                phase,
                preset: sess.preset.clone(),
                timezone: self.timezone.clone(),
                started_utc_ms: now.civil_ms,
                segments: Vec::new(),
                habit_id: Some(sess.habit_id_str().map(ToOwned::to_owned)),
                intention: if phase == TimerPhase::Focus {
                    Some(sess.intention_str().map(ToOwned::to_owned))
                } else {
                    None
                },
                single_focus: None,
                auto_advance: Some(true),
            });
            return next;
        }
        if record.phase.is_break() {
            next.state = TimerState::Idle;
            next.phase = TimerPhase::Focus;
            next.next_phase = TimerPhase::Focus;
            next.session = None;
        }
        next
    }

    fn save_locked(
        &self,
        inner: &mut Inner,
        mut next: TimerRecord,
        command: TimerCommandMeta,
        anchor: Option<Anchor>,
        result: Option<SessionOutcome>,
    ) -> bool {
        let expected = inner.record.revision;
        next.revision = expected + 1;
        let commit = TimerCommit {
            expected_revision: expected,
            record: next,
            command,
            result,
        };
        inner.pending = Some(PendingCommit {
            commit,
            anchor_active: anchor.is_some(),
        });
        self.flush_locked(inner, anchor, false)
    }

    fn flush_locked(&self, inner: &mut Inner, anchor: Option<Anchor>, retry: bool) -> bool {
        let Some(ref pending) = inner.pending else {
            return false;
        };
        let mut db_guard = self.db.lock().unwrap();
        let Some(ref mut conn) = *db_guard else {
            inner.failure = true;
            inner.anchor = None;
            return false;
        };

        let was_continuous = inner.record.state == TimerState::Running
            && inner.record.session.as_ref().map(|s| &s.id)
                == pending.commit.record.session.as_ref().map(|s| &s.id);
        let existing = match if pending.commit.is_checkpoint() {
            Ok(None)
        } else {
            timer_repo::lookup(conn, &pending.commit.command.id)
        } {
            Ok(v) => v,
            Err(_) => {
                inner.failure = true;
                inner.anchor = None;
                return false;
            }
        };

        if let Some(fp) = existing {
            if fp != pending.commit.command.fingerprint {
                inner.failure = true;
                inner.anchor = None;
                return false;
            }
            match timer_repo::load(conn) {
                Ok(loaded) => inner.record = loaded,
                Err(_) => {
                    inner.failure = true;
                    inner.anchor = None;
                    return false;
                }
            }
        } else {
            if timer_repo::commit(conn, &pending.commit).is_err() {
                inner.failure = true;
                inner.anchor = None;
                return false;
            }
            inner.record = pending.commit.record.clone();
        }

        inner.extend_segment = was_continuous && !retry && pending.anchor_active;
        let want_anchor = pending.anchor_active;
        inner.pending = None;
        inner.failure = false;
        inner.anchor = if inner.record.state == TimerState::Running {
            if retry {
                Some(Self::current_anchor())
            } else if want_anchor {
                anchor.or_else(|| Some(Self::current_anchor()))
            } else {
                None
            }
        } else {
            None
        };
        true
    }

    fn accrue(&self, inner: &Inner, now: Anchor) -> TimerRecord {
        let (Some(anchor), Some(ref sess)) = (inner.anchor, &inner.record.session) else {
            return inner.record.clone();
        };
        let available = duration(inner.record.phase, Some(&sess.preset));
        let raw_extra = Self::extra_ms(inner, now);
        let elapsed = match available {
            None => raw_extra,
            Some(lim) => raw_extra.min((lim - active_ms(Some(sess))).max(0)),
        };
        let mut next = inner.record.clone();
        if elapsed > 0 {
            if let Some(ref mut s) = next.session {
                if let Some(last) = s.segments.last_mut().filter(|seg| {
                    inner.extend_segment
                        && (seg.start_utc_ms + seg.duration_ms).abs_diff(anchor.civil_ms) <= 2_000
                }) {
                    last.duration_ms += elapsed;
                } else {
                    s.segments.push(Segment {
                        start_utc_ms: anchor.civil_ms,
                        duration_ms: elapsed,
                    });
                }
            }
        }
        next
    }

    fn is_ambiguous(inner: &Inner, now: Anchor) -> bool {
        let Some(anchor) = inner.anchor else {
            return false;
        };
        let Some(mono_delta) = now.monotonic.checked_duration_since(anchor.monotonic) else {
            return true;
        };
        let mono_ms = mono_delta.as_millis() as i64;
        if mono_ms > 60_000 {
            return true;
        }
        let civil_delta = now.civil_ms - anchor.civil_ms;
        (civil_delta - mono_ms).abs() > 2_000
    }

    fn settle_locked(&self, inner: &mut Inner, now: Anchor, continue_automatically: bool) -> bool {
        if inner.record.state != TimerState::Running || inner.failure {
            return false;
        }
        if Self::is_ambiguous(inner, now) {
            let mut rec = inner.record.clone();
            rec.state = TimerState::Recovering;
            let _ = self.save_locked(
                inner,
                rec,
                TimerCommandMeta {
                    id: uuid::Uuid::new_v4().to_string(),
                    fingerprint: "clock-ambiguity".to_string(),
                },
                None,
                None,
            );
            return true;
        }
        let accrued = self.accrue(inner, now);
        let limit = duration(accrued.phase, accrued.session.as_ref().map(|s| &s.preset));
        if let Some(lim) = limit {
            if active_ms(accrued.session.as_ref()) >= lim {
                let sess = accrued.session.clone().unwrap();
                let completed_utc = sess
                    .segments
                    .last()
                    .map(|last| last.start_utc_ms + last.duration_ms)
                    .unwrap_or(now.civil_ms);
                let next = self.completed_record(&accrued, now, continue_automatically);
                let next_anchor = if next.state == TimerState::Running {
                    Some(now)
                } else {
                    None
                };
                let _ = self.save_locked(
                    inner,
                    next,
                    TimerCommandMeta {
                        id: format!("complete:{}", sess.id),
                        fingerprint: "deadline".to_string(),
                    },
                    next_anchor,
                    Some(SessionOutcome {
                        session: sess,
                        outcome: "completed".to_string(),
                        completed_utc_ms: completed_utc,
                    }),
                );
                return true;
            }
        }
        false
    }

    pub fn wake(&self, expected_gen: u64) -> Option<TimerSnapshot> {
        self.wake_at(expected_gen, Self::current_anchor())
    }

    fn wake_at(&self, expected_gen: u64, now: Anchor) -> Option<TimerSnapshot> {
        let mut inner = self.inner.lock().unwrap();
        if inner.disposed || inner.restoring || inner.failure || inner.generation != expected_gen {
            return None;
        }
        inner.generation += 1;
        if !self.roll_day_locked(&mut inner, now) && inner.record.state == TimerState::Running {
            if !self.settle_locked(&mut inner, now, true) {
                let accrued = self.accrue(&inner, now);
                let previous = inner.anchor?;
                // Carry sub-millisecond time to the next interval instead of rounding every save.
                let next_anchor = Anchor {
                    monotonic: previous.monotonic
                        + std::time::Duration::from_millis(Self::extra_ms(&inner, now) as u64),
                    civil_ms: now.civil_ms,
                };
                let _ = self.save_locked(
                    &mut inner,
                    accrued,
                    TimerCommandMeta {
                        id: uuid::Uuid::new_v4().to_string(),
                        fingerprint: timer_repo::CHECKPOINT.to_string(),
                    },
                    Some(next_anchor),
                    None,
                );
            }
        }
        let extra = Self::extra_ms(&inner, Self::current_anchor());
        let err = if inner.failure {
            Some(STORAGE_MESSAGE.to_string())
        } else {
            None
        };
        Some(snapshot(&inner.record, extra, err))
    }

    pub fn command(&self, raw: serde_json::Value) -> TimerReply {
        let parsed: Result<TimerCommand, _> = serde_json::from_value(raw);
        let mut inner = self.inner.lock().unwrap();
        if inner.restoring {
            return TimerReply {
                code: "conflict".to_string(),
                snapshot: Self::snapshot_locked(&inner),
            };
        }
        inner.generation += 1;

        let Ok(cmd) = parsed else {
            let snap = Self::snapshot_locked(&inner);
            return TimerReply {
                code: "invalid".to_string(),
                snapshot: snap,
            };
        };
        if inner.disposed
            || uuid::Uuid::parse_str(&cmd.command_id).is_err()
            || cmd.expected_revision < 0
            || cmd
                .session_id
                .as_deref()
                .map(|id| uuid::Uuid::parse_str(id).is_err())
                .unwrap_or(false)
            || cmd.preset.as_ref().map(|p| !p.is_valid()).unwrap_or(false)
            || cmd
                .configuration
                .as_ref()
                .map(|c| !c.is_valid())
                .unwrap_or(false)
        {
            return TimerReply {
                code: "invalid".to_string(),
                snapshot: Self::snapshot_locked(&inner),
            };
        }

        let code = self.execute_locked(&mut inner, &cmd);
        let reply = TimerReply {
            code: code.to_string(),
            snapshot: Self::snapshot_locked(&inner),
        };
        drop(inner);
        self.wake_notify.notify_one();
        reply
    }

    fn snapshot_locked(inner: &Inner) -> TimerSnapshot {
        let extra = Self::extra_ms(inner, Self::current_anchor());
        let err = if inner.failure {
            Some(STORAGE_MESSAGE.to_string())
        } else {
            None
        };
        snapshot(&inner.record, extra, err)
    }

    fn execute_locked(&self, inner: &mut Inner, cmd: &TimerCommand) -> &'static str {
        if cmd.action == "retry" {
            if !inner.failure {
                return "invalid";
            }
            if inner.pending.is_some() {
                return if self.flush_locked(inner, None, true) {
                    "ok"
                } else {
                    "storage-error"
                };
            }
            inner.failure = false;
            let loaded = {
                let db_guard = self.db.lock().unwrap();
                db_guard
                    .as_ref()
                    .ok_or(())
                    .and_then(|c| timer_repo::load(c).map_err(|_| ()))
            };
            match loaded {
                Ok(rec) => {
                    inner.record = rec;
                    if inner.record.state == TimerState::Running {
                        let mut rec2 = inner.record.clone();
                        rec2.state = TimerState::Recovering;
                        let _ = self.save_locked(
                            inner,
                            rec2,
                            TimerCommandMeta {
                                id: uuid::Uuid::new_v4().to_string(),
                                fingerprint: "startup-recovery".to_string(),
                            },
                            None,
                            None,
                        );
                    }
                    return if inner.failure { "storage-error" } else { "ok" };
                }
                Err(_) => {
                    inner.failure = true;
                    return "storage-error";
                }
            }
        }

        if inner.failure {
            return "storage-error";
        }

        let fingerprint = serde_json::to_string(cmd).unwrap_or_default();
        let prior = {
            let db_guard = self.db.lock().unwrap();
            match db_guard.as_ref() {
                Some(c) => match timer_repo::lookup(c, &cmd.command_id) {
                    Ok(v) => v,
                    Err(_) => {
                        inner.failure = true;
                        inner.anchor = None;
                        return "storage-error";
                    }
                },
                None => {
                    inner.failure = true;
                    inner.anchor = None;
                    return "storage-error";
                }
            }
        };
        if let Some(p) = prior {
            return if p == fingerprint { "ok" } else { "conflict" };
        }

        let now = Self::current_anchor();
        if self.roll_day_locked(inner, now) {
            return if inner.failure {
                "storage-error"
            } else {
                "conflict"
            };
        }

        let allow_auto = !matches!(cmd.action.as_str(), "pause" | "cancel" | "end-cycle");
        if self.settle_locked(inner, now, allow_auto) {
            return if inner.failure {
                "storage-error"
            } else {
                "conflict"
            };
        }

        if cmd.expected_revision != inner.record.revision
            || cmd.session_id.as_deref() != inner.record.session.as_ref().map(|s| s.id.as_str())
        {
            return "conflict";
        }

        let mut next = self.accrue(inner, now);
        if next.cycle_date.is_none() && next.session.is_some() {
            next.cycle_date = self.cycle_day(&next);
        }

        if cmd.action != "configure" && cmd.configuration.is_some() {
            return "invalid";
        }
        if cmd.action != "set-single-focus" && cmd.single_focus.is_some() {
            return "invalid";
        }
        if cmd.action != "start"
            && (cmd.preset.is_some()
                || cmd.intention.is_some()
                || (cmd.phase.is_some() && cmd.action != "select-phase"))
        {
            return "invalid";
        }

        let idle = matches!(next.state, TimerState::Idle | TimerState::AwaitingNext);
        let mut next_anchor: Option<Anchor> = None;
        let mut result: Option<SessionOutcome> = None;

        match cmd.action.as_str() {
            "set-single-focus" => {
                let Some(sf) = cmd.single_focus else {
                    return "invalid";
                };
                if next.state != TimerState::Idle || next.phase != TimerPhase::Focus {
                    return "invalid";
                }
                next.single_focus = Some(sf);
                next.cycle_date = civil_date(now.civil_ms, &self.timezone).ok();
            }
            "end-cycle" => {
                if !can_end_cycle(&next) {
                    return "invalid";
                }
                if let Some(ref sess) = next.session {
                    if next.state != TimerState::AwaitingNext {
                        result = Some(SessionOutcome {
                            session: sess.clone(),
                            outcome: "interrupted".to_string(),
                            completed_utc_ms: now.civil_ms,
                        });
                    }
                }
                let today = civil_date(now.civil_ms, &self.timezone)
                    .unwrap_or_else(|_| "1970-01-01".to_string());
                next = close_cycle(&next, today, false);
            }
            "configure" => {
                let Some(ref cfg) = cmd.configuration else {
                    return "invalid";
                };
                next.configuration = Some(cfg.clone());
                if next.state == TimerState::Running {
                    next_anchor = Some(now);
                }
            }
            "start" => {
                if !idle {
                    return "invalid";
                }
                let phase = cmd
                    .phase
                    .unwrap_or(if next.state == TimerState::AwaitingNext {
                        next.next_phase
                    } else {
                        next.phase
                    });
                let habit_id = if matches!(phase, TimerPhase::Focus | TimerPhase::Free) {
                    let db_guard = self.db.lock().unwrap();
                    db_guard
                        .as_ref()
                        .and_then(|c| habit_repo::selected(c, now.civil_ms).ok().flatten())
                } else {
                    None
                };
                let preset = cmd.preset.clone().unwrap_or_else(|| {
                    if matches!(phase, TimerPhase::Focus | TimerPhase::Free)
                        && next.configuration.is_some()
                    {
                        configured_preset(next.configuration.as_ref())
                    } else {
                        next.session
                            .as_ref()
                            .map(|s| s.preset.clone())
                            .unwrap_or_else(|| configured_preset(next.configuration.as_ref()))
                    }
                });
                let prev_every = next
                    .cycle_every
                    .or_else(|| next.session.as_ref().map(|s| s.preset.long_every))
                    .unwrap_or(Preset::default().long_every);

                let single_f = next.single_focus.unwrap_or(false);
                let auto_adv =
                    next.configuration.as_ref().and_then(|c| c.auto_advance) == Some(true);

                if next.cycle_date.is_none() {
                    next.cycle_date = civil_date(now.civil_ms, &self.timezone).ok();
                }
                next.focus_completed = Some(false);
                next.single_focus = Some(false);
                if phase == TimerPhase::Focus {
                    next.cycle_every = Some(preset.long_every);
                    if preset.long_every != prev_every {
                        next.cycle_base = Some(next.cycle);
                    }
                }
                let normalized_intention = if matches!(phase, TimerPhase::Focus | TimerPhase::Free)
                {
                    match cmd.intention.as_deref() {
                        Some(raw) => {
                            let cleaned: String = raw
                                .chars()
                                .filter(|c| (*c as u32) >= 32 && (*c as u32) != 127)
                                .collect::<String>()
                                .trim()
                                .chars()
                                .take(100)
                                .collect();
                            if cleaned.is_empty() {
                                None
                            } else {
                                Some(cleaned)
                            }
                        }
                        None => None,
                    }
                } else {
                    None
                };
                next.state = TimerState::Running;
                next.phase = phase;
                next.session = Some(TimerSession {
                    id: uuid::Uuid::new_v4().to_string(),
                    phase,
                    preset,
                    timezone: self.timezone.clone(),
                    started_utc_ms: now.civil_ms,
                    segments: Vec::new(),
                    habit_id: Some(habit_id),
                    intention: Some(normalized_intention),
                    single_focus: Some(phase == TimerPhase::Focus && single_f),
                    auto_advance: Some(phase == TimerPhase::Focus && auto_adv),
                });
                next_anchor = Some(now);
            }
            "pause" => {
                if next.state != TimerState::Running {
                    return "invalid";
                }
                next.state = TimerState::Paused;
            }
            "resume" => {
                if next.state != TimerState::Paused {
                    return "invalid";
                }
                next.state = TimerState::Running;
                next_anchor = Some(now);
            }
            "recover" => {
                if next.state != TimerState::Recovering {
                    return "invalid";
                }
                next.state = TimerState::Running;
                next_anchor = Some(now);
            }
            "finish" => {
                let Some(ref sess) = next.session else {
                    return "invalid";
                };
                if next.phase != TimerPhase::Free
                    || !matches!(next.state, TimerState::Running | TimerState::Paused)
                {
                    return "invalid";
                }
                result = Some(SessionOutcome {
                    session: sess.clone(),
                    outcome: "completed".to_string(),
                    completed_utc_ms: now.civil_ms,
                });
                next = self.completed_record(&next, now, true);
            }
            "select-phase" => {
                let Some(ph) = cmd.phase else {
                    return "invalid";
                };
                if !idle {
                    return "invalid";
                }
                next.state = TimerState::Idle;
                next.session = None;
                next.phase = ph;
                next.next_phase = ph;
            }
            "discard" | "cancel" => {
                if cmd.action == "discard" && next.state != TimerState::Recovering {
                    return "invalid";
                }
                let Some(ref sess) = next.session else {
                    return "invalid";
                };
                if !matches!(
                    next.state,
                    TimerState::Running | TimerState::Paused | TimerState::Recovering
                ) {
                    return "invalid";
                }
                result = Some(SessionOutcome {
                    session: sess.clone(),
                    outcome: "interrupted".to_string(),
                    completed_utc_ms: now.civil_ms,
                });
                next.state = TimerState::Idle;
                next.session = None;
                next.next_phase = next.phase;
            }
            _ => return "invalid",
        }

        if next.state == TimerState::Idle {
            if let (Some(cday), Ok(today)) = (
                self.cycle_day(&next),
                civil_date(now.civil_ms, &self.timezone),
            ) {
                if cday != today {
                    next = close_cycle(&next, today, false);
                }
            }
        }

        if self.save_locked(
            inner,
            next,
            TimerCommandMeta {
                id: cmd.command_id.clone(),
                fingerprint,
            },
            next_anchor,
            result,
        ) {
            "ok"
        } else {
            "storage-error"
        }
    }

    pub fn pause_for_exit(&self) -> TimerSnapshot {
        self.pause_running("pause-for-exit")
            .map(|(_, after)| after)
            .unwrap_or_else(|| self.read())
    }

    pub fn pause_for_screen_lock(&self) -> Option<(TimerSnapshot, TimerSnapshot)> {
        self.pause_running("screen-lock")
    }

    fn pause_running(&self, reason: &str) -> Option<(TimerSnapshot, TimerSnapshot)> {
        let mut inner = self.inner.lock().unwrap();
        if inner.disposed
            || inner.restoring
            || inner.failure
            || inner.record.state != TimerState::Running
        {
            return None;
        }
        inner.generation += 1;
        let before = Self::snapshot_locked(&inner);
        let now = Self::current_anchor();
        if !self.settle_locked(&mut inner, now, false) {
            let mut accrued = self.accrue(&inner, now);
            accrued.state = TimerState::Paused;
            let _ = self.save_locked(
                &mut inner,
                accrued,
                TimerCommandMeta {
                    id: uuid::Uuid::new_v4().to_string(),
                    fingerprint: reason.to_string(),
                },
                None,
                None,
            );
        }
        let after = Self::snapshot_locked(&inner);
        drop(inner);
        self.wake_notify.notify_one();
        Some((before, after))
    }

    pub(crate) fn begin_restore(
        &self,
        rescue: bool,
    ) -> Result<RestoreGuard<'_>, RestoreStartError> {
        let mut inner = self.inner.lock().unwrap();
        if inner.disposed || inner.restoring {
            return Err(RestoreStartError::Busy);
        }
        if inner.failure != rescue {
            return Err(RestoreStartError::StorageUnavailable);
        }
        if !rescue
            && !matches!(
                inner.record.state,
                TimerState::Idle | TimerState::AwaitingNext
            )
        {
            return Err(RestoreStartError::Busy);
        }
        // Reserve the timer before taking the database lock. Commands and scheduled
        // wake-ups reject the reservation without waiting for the database copy.
        inner.restoring = true;
        inner.generation += 1;
        drop(inner);
        self.wake_notify.notify_one();
        Ok(RestoreGuard {
            timer: self,
            committed: false,
        })
    }
}

#[cfg(test)]
#[path = "timer_tests.rs"]
mod tests;
