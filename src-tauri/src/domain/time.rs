use chrono::{Datelike, Duration, NaiveDate, TimeZone, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub start_utc_ms: i64,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DayAllocation {
    pub date: String,
    pub duration_ms: i64,
}

pub fn system_timezone() -> String {
    iana_time_zone::get_timezone()
        .ok()
        .filter(|tz| validate_timezone(tz))
        .unwrap_or_else(|| "UTC".to_string())
}

pub fn validate_timezone(tz: &str) -> bool {
    !tz.is_empty() && tz.len() <= 80 && tz.parse::<Tz>().is_ok()
}

pub fn validate_local_date(value: &str) -> bool {
    if value.len() != 10 {
        return false;
    }
    let bytes = value.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    match NaiveDate::parse_from_str(value, "%Y-%m-%d") {
        Ok(parsed) => parsed.format("%Y-%m-%d").to_string() == value,
        Err(_) => false,
    }
}

/// Formata a data civil "YYYY-MM-DD" exatamente no fuso IANA informado.
pub fn civil_date(utc_ms: i64, timezone: &str) -> Result<String, String> {
    let tz: Tz = timezone
        .parse()
        .map_err(|_| format!("INVALID_TIMEZONE:{timezone}"))?;
    let dt = Utc
        .timestamp_millis_opt(utc_ms)
        .single()
        .ok_or_else(|| "INVALID_TIMESTAMP".to_string())?;
    let local = dt.with_timezone(&tz);
    Ok(format!(
        "{:04}-{:02}-{:02}",
        local.year(),
        local.month(),
        local.day()
    ))
}

/// Aritmética de calendário civil ao meio-dia UTC (idêntica a addDays do TypeScript).
pub fn add_days(date: &str, count: i64) -> Result<String, String> {
    let parsed =
        NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| "INVALID_DATE".to_string())?;
    let next = parsed
        .checked_add_signed(Duration::days(count))
        .ok_or_else(|| "DATE_OVERFLOW".to_string())?;
    Ok(format!(
        "{:04}-{:02}-{:02}",
        next.year(),
        next.month(),
        next.day()
    ))
}

/// Dia da semana 0..=6 (Domingo=0 .. Sábado=6), idêntico a Date.getUTCDay().
pub fn weekday_sunday_zero(date: &str) -> Result<u8, String> {
    let parsed =
        NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| "INVALID_DATE".to_string())?;
    Ok(parsed.weekday().num_days_from_sunday() as u8)
}

/// Milissegundos até a próxima virada de dia civil no fuso informado (busca binária idêntica a nextCivilDay,
/// tratando dias de 23h e 25h em transições de horário de verão).
pub fn next_civil_day(now_utc_ms: i64, timezone: &str) -> Result<i64, String> {
    let today = civil_date(now_utc_ms, timezone)?;
    let mut low = now_utc_ms + 1;
    let mut high = now_utc_ms + 27 * 3_600_000;
    while low < high {
        let middle = low + (high - low) / 2;
        if civil_date(middle, timezone)? == today {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    Ok((low - now_utc_ms).max(1))
}

/// Divide segmentos entre dias civis do fuso informado, tratando viradas de meia-noite e DST (23h/25h)
/// com o mesmo algoritmo de busca binária de shared/domain/timer.ts.
pub fn allocate_days(segments: &[Segment], timezone: &str) -> Result<Vec<DayAllocation>, String> {
    let tz: Tz = timezone
        .parse()
        .map_err(|_| format!("INVALID_TIMEZONE:{timezone}"))?;
    let date_at = |utc_ms: i64| -> String {
        let dt = Utc
            .timestamp_millis_opt(utc_ms)
            .single()
            .expect("valid timestamp");
        let local = dt.with_timezone(&tz);
        format!(
            "{:04}-{:02}-{:02}",
            local.year(),
            local.month(),
            local.day()
        )
    };

    // Preserva a ordem de inserção idêntica ao Map do JavaScript quando usado em timer.ts,
    // porém para somatórios por dia usamos Vec mantendo ordem de 1ª aparição (e ordenado em backup.ts).
    let mut order: Vec<String> = Vec::new();
    let mut totals: BTreeMap<String, i64> = BTreeMap::new();

    for segment in segments {
        if segment.duration_ms <= 0 {
            continue;
        }
        let mut cursor = segment.start_utc_ms;
        let end = cursor + segment.duration_ms;
        while cursor < end {
            let day = date_at(cursor);
            let mut boundary = end;
            if date_at(end - 1) != day {
                let mut low = cursor + 1;
                let mut high = end.min(cursor + 27 * 3_600_000);
                while low < high {
                    let middle = low + (high - low) / 2;
                    if date_at(middle) == day {
                        low = middle + 1;
                    } else {
                        high = middle;
                    }
                }
                boundary = low;
            }
            if !totals.contains_key(&day) {
                order.push(day.clone());
            }
            *totals.entry(day).or_insert(0) += boundary - cursor;
            cursor = boundary;
        }
    }

    Ok(order
        .into_iter()
        .map(|date| DayAllocation {
            duration_ms: totals[&date],
            date,
        })
        .collect())
}
