use crate::domain::time::{validate_local_date, weekday_sunday_zero};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const ALLOWED_HABIT_ICONS: &[&str] = &[
    "book",
    "notebook",
    "dumbbell",
    "walk",
    "bike",
    "code",
    "music",
    "languages",
    "brush",
    "coffee",
    "water",
    "moon",
    "heart",
    "timer",
    "target",
    "leaf",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Frequency {
    Daily,
    Weekdays,
    Specific { days: Vec<u8> },
    Alternate { anchor: String },
}

impl Frequency {
    pub fn is_valid(&self) -> bool {
        match self {
            Frequency::Daily | Frequency::Weekdays => true,
            Frequency::Specific { days } => {
                if days.is_empty() || days.len() > 7 {
                    return false;
                }
                let unique: HashSet<u8> = days.iter().copied().collect();
                unique.len() == days.len() && days.iter().all(|&d| d <= 6)
            }
            Frequency::Alternate { anchor } => validate_local_date(anchor),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HabitVersion {
    pub date: String,
    pub active: bool,
    pub frequency: Frequency,
    pub target_minutes: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

impl HabitVersion {
    pub fn is_valid(&self) -> bool {
        validate_local_date(&self.date)
            && self.frequency.is_valid()
            && (1..=480).contains(&self.target_minutes)
            && self
                .icon
                .as_deref()
                .map(|ic| ALLOWED_HABIT_ICONS.contains(&ic))
                .unwrap_or(true)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Occurrence {
    pub date: String,
    pub status: String,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HabitStats {
    pub streak: i64,
    pub completed: i64,
    pub expected: i64,
}

fn gregorian_ordinal(value: &str) -> i64 {
    let parts: Vec<i64> = value.split('-').filter_map(|p| p.parse().ok()).collect();
    let (year, month, day) = (parts[0], parts[1], parts[2]);
    let previous = year - 1;
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let month_offsets = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    previous * 365 + previous.div_euclid(4) - previous.div_euclid(100)
        + previous.div_euclid(400)
        + month_offsets[(month - 1) as usize]
        + if leap && month > 2 { 1 } else { 0 }
        + day
}

pub fn scheduled(date: &str, frequency: &Frequency) -> bool {
    let day = weekday_sunday_zero(date).unwrap_or(0);
    match frequency {
        Frequency::Daily => true,
        Frequency::Weekdays => day > 0 && day < 6,
        Frequency::Specific { days } => days.contains(&day),
        Frequency::Alternate { anchor } => {
            (gregorian_ordinal(date) - gregorian_ordinal(anchor)).abs() % 2 == 0
        }
    }
}

pub fn occurrence(
    date: &str,
    today: &str,
    versions: &[HabitVersion],
    checked: bool,
    duration_ms: i64,
    kind: &str,
) -> Occurrence {
    let version = versions.iter().rfind(|v| v.date.as_str() <= date);
    let status = if date > today {
        "future"
    } else if !version.map(|v| v.active).unwrap_or(false) {
        "not-applicable"
    } else {
        let v = version.unwrap();
        if !scheduled(date, &v.frequency) {
            "rest"
        } else if (kind == "action" && checked)
            || (kind != "action" && duration_ms >= v.target_minutes * 60_000)
        {
            "completed"
        } else if date == today {
            "pending"
        } else {
            "missed"
        }
    };

    Occurrence {
        date: date.to_string(),
        status: status.to_string(),
        duration_ms,
    }
}

pub fn statistics(days: &[Occurrence]) -> HabitStats {
    let mut streak = 0;
    for day in days.iter().rev() {
        if day.status == "missed" {
            break;
        }
        if day.status == "completed" {
            streak += 1;
        }
    }
    let completed = days.iter().filter(|d| d.status == "completed").count() as i64;
    let expected = days
        .iter()
        .filter(|d| matches!(d.status.as_str(), "completed" | "missed" | "pending"))
        .count() as i64;

    HabitStats {
        streak,
        completed,
        expected,
    }
}
