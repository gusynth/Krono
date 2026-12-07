use crate::domain::time::{add_days, weekday_sunday_zero};

pub struct ComparisonWindow {
    pub days: i64,
    pub current_end: String,
    pub previous_start: String,
    pub previous_end: String,
}

pub fn week_start(date: &str) -> Result<String, String> {
    let day = weekday_sunday_zero(date)? as i64;
    add_days(date, -((day + 6) % 7))
}

pub fn date_range(end: &str, days: i64) -> Result<Vec<String>, String> {
    let mut out = Vec::with_capacity(days.max(0) as usize);
    for idx in 0..days {
        out.push(add_days(end, idx - days + 1)?);
    }
    Ok(out)
}

pub fn comparison_window(
    start: &str,
    days: i64,
    end: &str,
    today: &str,
) -> Result<ComparisonWindow, String> {
    let closed_days = if end == today { days - 1 } else { days };
    Ok(ComparisonWindow {
        days: closed_days,
        current_end: add_days(start, closed_days - 1)?,
        previous_start: add_days(start, -closed_days)?,
        previous_end: add_days(start, -1)?,
    })
}

pub fn change_percent(current: i64, previous: i64) -> Option<f64> {
    if previous > 0 {
        Some(((current - previous) as f64 * 100.0) / previous as f64)
    } else {
        None
    }
}

pub fn goal_progress(actual_ms: i64, target_ms: Option<i64>) -> (Option<f64>, f64) {
    let percent = match target_ms {
        Some(t) if t > 0 => Some((actual_ms as f64 * 100.0) / t as f64),
        _ => None,
    };
    let ring = percent.map(|p| p.min(100.0)).unwrap_or(0.0);
    (percent, ring)
}

pub fn goal_effective_date(
    today: &str,
    cadence: &str,
    apply_current: bool,
) -> Result<String, String> {
    if apply_current {
        Ok(today.to_string())
    } else if cadence == "daily" {
        add_days(today, 1)
    } else {
        let start = week_start(today)?;
        add_days(&start, 7)
    }
}
