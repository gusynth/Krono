use crate::domain::timer::{TimerConfiguration, TimerPhase};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const ALLOWED_AVATARS: &[&str] = &[
    "brasa",
    "musgo",
    "nimbo",
    "amora",
    "lumi",
    "mare",
    "gato",
    "cachorro",
    "tigre",
    "raposa",
    "coruja",
    "coelho",
    "trinco",
    "cocheira",
    "rosacea",
    "calha",
    "contraforte",
    "goblin",
    "fuso",
    "umbal",
    "gonzal",
    "estante",
    "sarrafo",
    "lacuna",
    "roldana",
    "palimpsesto",
    "mao-fria",
    "vao-cego",
];

pub const ALLOWED_SHORTCUTS: &[&str] = &[
    "off",
    "Control+Alt+K",
    "Control+Shift+K",
    "Control+Alt+Space",
];

pub const ALLOWED_DELIVERIES: &[&str] = &[
    "claimed",
    "requested",
    "shown",
    "failed",
    "unsupported",
    "disabled",
    "ambiguous",
    "finished",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalProfile {
    pub name: String,
    pub avatar: Option<String>,
    pub onboarded: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IntroductionState {
    pub version: u8,
    pub step: i64,
    pub completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GardenPreferences {
    pub version: u8,
    pub introduction_seen: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NamedPreset {
    pub name: String,
    pub configuration: TimerConfiguration,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopPreferences {
    pub version: u8,
    pub revision: i64,
    pub sound_enabled: bool,
    pub volume: f64,
    pub notifications_enabled: bool,
    pub pause_on_lock: bool,
    pub close_to_tray: bool,
    pub first_hide_seen: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<LocalProfile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub introduction: Option<IntroductionState>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub global_shortcut: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub habit_order: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_backup: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_with_windows: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub habit_reminder: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub presets: Option<Vec<NamedPreset>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub garden: Option<GardenPreferences>,
}

impl Default for DesktopPreferences {
    fn default() -> Self {
        Self {
            version: 1,
            revision: 0,
            sound_enabled: true,
            volume: 0.4,
            notifications_enabled: true,
            pause_on_lock: false,
            close_to_tray: true,
            first_hide_seen: false,
            profile: None,
            introduction: None,
            global_shortcut: None,
            habit_order: None,
            auto_backup: None,
            start_with_windows: None,
            habit_reminder: None,
            presets: None,
            garden: None,
        }
    }
}

impl DesktopPreferences {
    pub fn is_valid(&self) -> bool {
        if self.version != 1
            || self.revision < 0
            || !self.volume.is_finite()
            || !(0.0..=1.0).contains(&self.volume)
        {
            return false;
        }
        if let Some(ref prof) = self.profile {
            let trimmed = prof.name.trim();
            if trimmed.chars().count() > 40
                || prof
                    .name
                    .chars()
                    .any(|c| (c as u32) < 32 || (c as u32) == 127)
            {
                return false;
            }
            if let Some(ref av) = prof.avatar {
                if !ALLOWED_AVATARS.contains(&av.as_str()) {
                    return false;
                }
            }
        }
        if let Some(ref intro) = self.introduction {
            if intro.version != 1 || !(0..=4).contains(&intro.step) {
                return false;
            }
        }
        if let Some(ref sc) = self.global_shortcut {
            if !ALLOWED_SHORTCUTS.contains(&sc.as_str()) {
                return false;
            }
        }
        if let Some(ref order) = self.habit_order {
            if order.len() > 100 {
                return false;
            }
            let unique: HashSet<&String> = order.iter().collect();
            if unique.len() != order.len()
                || !order.iter().all(|id| uuid::Uuid::parse_str(id).is_ok())
            {
                return false;
            }
        }
        if let Some(Some(ref rem)) = self.habit_reminder {
            if rem.len() != 5 || rem.as_bytes()[2] != b':' {
                return false;
            }
            let hh: Option<u8> = rem[0..2].parse().ok();
            let mm: Option<u8> = rem[3..5].parse().ok();
            if !matches!((hh, mm), (Some(h), Some(m)) if h <= 23 && m <= 59) {
                return false;
            }
        }
        if let Some(ref presets) = self.presets {
            if presets.len() > 6 {
                return false;
            }
            for p in presets {
                let t = p.name.trim();
                if t.is_empty() || t.chars().count() > 30 || !p.configuration.is_valid() {
                    return false;
                }
            }
        }
        if let Some(ref g) = self.garden {
            if g.version != 1 {
                return false;
            }
        }
        true
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreferencePatch {
    pub sound_enabled: Option<bool>,
    pub volume: Option<f64>,
    pub notifications_enabled: Option<bool>,
    pub pause_on_lock: Option<bool>,
    pub close_to_tray: Option<bool>,
    pub profile: Option<LocalProfile>,
    pub introduction: Option<IntroductionState>,
    pub global_shortcut: Option<String>,
    pub auto_backup: Option<bool>,
    pub start_with_windows: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub habit_reminder: Option<Option<String>>,
    pub presets: Option<Vec<NamedPreset>>,
    pub habit_order: Option<Vec<String>>,
    pub garden: Option<GardenPreferences>,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreferenceUpdate {
    pub expected_revision: i64,
    pub patch: PreferencePatch,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionAlert {
    pub session_id: String,
    pub phase: TimerPhase,
    pub notification: String,
    pub sound: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSnapshot {
    pub revision: i64,
    pub preferences: DesktopPreferences,
    pub alerts: Vec<CompletionAlert>,
    pub unread: i64,
    pub tray_available: bool,
    pub screen_lock_available: bool,
    pub error: Option<String>,
}

pub fn preferences(conn: &Connection) -> Result<DesktopPreferences, String> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT payload FROM desktop_preferences WHERE id = 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| format!("PREFS_LOAD:{e}"))?;
    match raw {
        Some(text) => {
            let prefs: DesktopPreferences =
                serde_json::from_str(&text).map_err(|e| format!("PREFS_JSON:{e}"))?;
            if !prefs.is_valid() {
                return Err("INVALID_PREFERENCES".to_string());
            }
            Ok(prefs)
        }
        None => Ok(DesktopPreferences::default()),
    }
}

fn write_prefs(tx: &Connection, value: &DesktopPreferences) -> Result<(), String> {
    if !value.is_valid() {
        return Err("INVALID_PREFERENCES".to_string());
    }
    let json = serde_json::to_string(value).map_err(|e| e.to_string())?;
    tx.execute(
        "INSERT INTO desktop_preferences(id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![json],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn update(conn: &mut Connection, upd: &PreferenceUpdate) -> Result<DesktopPreferences, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut current = preferences(&tx)?;
    if current.revision != upd.expected_revision {
        return Err("PREFERENCE_CONFLICT".to_string());
    }
    let p = &upd.patch;
    if let Some(v) = p.sound_enabled {
        current.sound_enabled = v;
    }
    if let Some(v) = p.volume {
        current.volume = v;
    }
    if let Some(v) = p.notifications_enabled {
        current.notifications_enabled = v;
    }
    if let Some(v) = p.pause_on_lock {
        current.pause_on_lock = v;
    }
    if let Some(v) = p.close_to_tray {
        current.close_to_tray = v;
    }
    if let Some(mut prof) = p.profile.clone() {
        prof.name = prof.name.trim().to_string();
        current.profile = Some(prof);
    }
    if let Some(ref intro) = p.introduction {
        current.introduction = Some(intro.clone());
    }
    if let Some(ref sc) = p.global_shortcut {
        current.global_shortcut = Some(sc.clone());
    }
    if let Some(v) = p.auto_backup {
        current.auto_backup = Some(v);
    }
    if let Some(v) = p.start_with_windows {
        current.start_with_windows = Some(v);
    }
    if let Some(ref rem) = p.habit_reminder {
        current.habit_reminder = Some(rem.clone());
    }
    if let Some(ref presets) = p.presets {
        let normalized: Vec<NamedPreset> = presets
            .iter()
            .map(|np| NamedPreset {
                name: np.name.trim().to_string(),
                configuration: np.configuration.clone(),
            })
            .collect();
        current.presets = Some(normalized);
    }
    if let Some(ref order) = p.habit_order {
        current.habit_order = Some(order.clone());
    }
    if let Some(ref garden) = p.garden {
        current.garden = Some(garden.clone());
    }
    current.revision += 1;
    write_prefs(&tx, &current)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(current)
}

pub fn acknowledge_hide(conn: &mut Connection) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut current = preferences(&tx)?;
    if !current.first_hide_seen {
        current.first_hide_seen = true;
        current.revision += 1;
        write_prefs(&tx, &current)?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn recover_alerts(conn: &mut Connection) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    tx.execute_batch(
        "UPDATE desktop_alerts SET notification = 'ambiguous' WHERE notification = 'claimed';
         UPDATE desktop_alerts SET sound = 'ambiguous' WHERE sound = 'claimed';
         INSERT OR IGNORE INTO desktop_alerts(session_id, notification, sound, dismissed)
           SELECT session_id, 'ambiguous', 'ambiguous', 0 FROM focus_events WHERE delivery = 'pending';
         UPDATE focus_events SET delivery = 'delivered' WHERE delivery = 'pending';",
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn pending(conn: &Connection) -> Result<Vec<(String, String)>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT e.session_id, s.phase FROM focus_events e JOIN focus_sessions s ON s.id = e.session_id
             WHERE e.delivery = 'pending' ORDER BY s.completed_utc, s.id LIMIT 20",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn claim(conn: &mut Connection, session_id: &str) -> Result<bool, String> {
    if uuid::Uuid::parse_str(session_id).is_err() {
        return Err("INVALID_UUID".to_string());
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let changes = tx
        .execute(
            "INSERT OR IGNORE INTO desktop_alerts(session_id, notification, sound, dismissed)
             SELECT session_id, 'claimed', 'claimed', 0 FROM focus_events WHERE session_id = ? AND delivery = 'pending'",
            params![session_id],
        )
        .map_err(|e| e.to_string())?;
    if changes == 0 {
        return Ok(false);
    }
    tx.execute(
        "UPDATE focus_events SET delivery = 'delivered' WHERE session_id = ?",
        params![session_id],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn outcome(
    conn: &Connection,
    session_id: &str,
    notification: &str,
    sound: &str,
) -> Result<(), String> {
    if uuid::Uuid::parse_str(session_id).is_err()
        || !ALLOWED_DELIVERIES.contains(&notification)
        || !ALLOWED_DELIVERIES.contains(&sound)
    {
        return Err("INVALID_OUTCOME".to_string());
    }
    conn.execute(
        "UPDATE desktop_alerts SET notification = ?, sound = ? WHERE session_id = ?",
        params![notification, sound, session_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn alerts(conn: &Connection) -> Result<(Vec<CompletionAlert>, i64), String> {
    let mut stmt = conn
        .prepare(
            "SELECT a.session_id, s.phase, a.notification, a.sound
             FROM desktop_alerts a JOIN focus_sessions s ON s.id = a.session_id
             WHERE a.dismissed = 0 ORDER BY s.completed_utc DESC, s.id DESC LIMIT 5",
        )
        .map_err(|e| e.to_string())?;
    let list = stmt
        .query_map([], |r| {
            let phase_str: String = r.get(1)?;
            let phase: TimerPhase = serde_json::from_value(serde_json::Value::String(phase_str))
                .unwrap_or(TimerPhase::Focus);
            Ok(CompletionAlert {
                session_id: r.get(0)?,
                phase,
                notification: r.get(2)?,
                sound: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let unread: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM desktop_alerts WHERE dismissed = 0",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok((list, unread))
}

pub fn dismiss(conn: &Connection, session_id: &str) -> Result<(), String> {
    if uuid::Uuid::parse_str(session_id).is_err() {
        return Err("INVALID_UUID".to_string());
    }
    conn.execute(
        "UPDATE desktop_alerts SET dismissed = 1 WHERE session_id = ?",
        params![session_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
