use chrono::{DateTime, Duration, NaiveTime, TimeZone};

/// Wake once at the local reminder time. A missing minute during a DST jump
/// maps to the first valid minute afterwards.
pub(crate) fn reminder_delay_ms<T: TimeZone>(
    now: &DateTime<T>,
    hhmm: &str,
    delivered_today: bool,
) -> Option<u64> {
    let time = NaiveTime::parse_from_str(hhmm, "%H:%M").ok()?;
    let day = if delivered_today {
        now.date_naive().succ_opt()?
    } else {
        now.date_naive()
    };
    let timezone = now.timezone();
    let mut local = day.and_time(time);
    for _ in 0..=1440 {
        if let Some(target) = timezone.from_local_datetime(&local).earliest() {
            return Some((target.timestamp_millis() - now.timestamp_millis()).max(1) as u64);
        }
        local = local.checked_add_signed(Duration::minutes(1))?;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono_tz::America::New_York;

    #[test]
    fn reminder_sleeps_until_actual_deadline_including_spring_gap() {
        let now = New_York.with_ymd_and_hms(2026, 3, 8, 1, 30, 0).unwrap();
        assert_eq!(reminder_delay_ms(&now, "02:30", false), Some(1_800_000));
        assert_eq!(reminder_delay_ms(&now, "01:30", true), Some(23 * 3_600_000));
    }
}
