use crate::services::timer::now_utc_ms;
use crate::storage::production_repo::{export_history_page, ProductionQuery};
use rusqlite::Connection;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

fn csv_cell(value: &str) -> String {
    let trimmed_start = value.trim_start_matches([' ', '\n']);
    let needs_prefix = trimmed_start
        .chars()
        .next()
        .map(|c| matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r'))
        .unwrap_or(false);
    let escaped = value.replace('"', "\"\"");
    if needs_prefix {
        format!("\"' {escaped}\"")
            .replacen("\"' ", "\"'", 1)
    } else {
        format!("\"{escaped}\"")
    }
}

pub struct HistoryExportService {
    root: PathBuf,
    db: Arc<Mutex<Option<Connection>>>,
    timezone: String,
    busy: Mutex<bool>,
}

impl HistoryExportService {
    pub fn new(root: PathBuf, db: Arc<Mutex<Option<Connection>>>, timezone: String) -> Self {
        Self {
            root,
            db,
            timezone,
            busy: Mutex::new(false),
        }
    }

    pub fn export_csv(&self, app: &AppHandle) -> Result<&'static str, String> {
        {
            let mut guard = self.busy.lock().map_err(|_| "BUSY_LOCK".to_string())?;
            if *guard {
                return Ok("busy");
            }
            *guard = true;
        }

        let mut temp_path: Option<PathBuf> = None;
        let result = (|| -> Result<&'static str, String> {
            let chosen = app
                .dialog()
                .file()
                .set_title("Exportar histórico dos últimos 365 dias")
                .set_file_name("Krono-historico.csv")
                .add_filter("Histórico CSV", &["csv"])
                .blocking_save_file();

            let Some(dest) = chosen.and_then(|f| f.into_path().ok()) else {
                return Ok("canceled");
            };

            let ext_ok = dest
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("csv"))
                .unwrap_or(false);
            let parent = dest.parent().ok_or_else(|| "INVALID_DEST".to_string())?;
            if let (Ok(root_c), Ok(parent_c)) =
                (fs::canonicalize(&self.root), fs::canonicalize(parent))
            {
                if parent_c.starts_with(&root_c) {
                    return Err("INVALID_EXPORT_DESTINATION".to_string());
                }
            }
            if !ext_ok {
                return Err("INVALID_EXPORT_DESTINATION".to_string());
            }

            let tmp = parent.join(format!(".krono-{}.tmp", uuid::Uuid::new_v4()));
            temp_path = Some(tmp.clone());

            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&tmp)
                .map_err(|e| e.to_string())?;

            file.write_all(
                "\u{FEFF}Data;Fuso;Tipo;Resultado;Hábito;Intenção;Tempo ativo (s);Foco concluído (s)\r\n"
                    .as_bytes(),
            )
            .map_err(|e| e.to_string())?;

            let now = now_utc_ms();
            let mut page = {
                let db_guard = self.db.lock().map_err(|_| "DB_LOCK".to_string())?;
                let conn = db_guard.as_ref().ok_or_else(|| "DB_CLOSED".to_string())?;
                export_history_page(
                    conn,
                    &ProductionQuery {
                        days: 365,
                        end_date: None,
                        habit_id: None,
                        cursor: None,
                        ceiling: None,
                    },
                    now,
                    &self.timezone,
                )?
            };

            let end_date = page.end_date.clone();
            let ceiling = page.ceiling;
            let mut pages = 0;

            loop {
                pages += 1;
                if pages > 400 {
                    return Err("EXPORT_LIMIT".to_string());
                }
                for s in &page.history {
                    let kind_label = if s.phase == "free" { "Livre" } else { "Foco" };
                    let outcome_label = if s.outcome == "completed" {
                        "Concluído"
                    } else {
                        "Interrompido"
                    };
                    let active_sec = format_seconds_number(s.active_ms);
                    let eligible_sec = format_seconds_number(s.eligible_ms);
                    let cols = [
                        csv_cell(&s.completion_date),
                        csv_cell(&s.timezone),
                        csv_cell(kind_label),
                        csv_cell(outcome_label),
                        csv_cell(s.habit_name.as_deref().unwrap_or("")),
                        csv_cell(s.intention.as_deref().unwrap_or("")),
                        csv_cell(&active_sec),
                        csv_cell(&eligible_sec),
                    ];
                    let line = format!("{}\r\n", cols.join(";"));
                    file.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
                }
                let Some(next_cur) = page.next_cursor.take() else {
                    break;
                };
                page = {
                    let db_guard = self.db.lock().map_err(|_| "DB_LOCK".to_string())?;
                    let conn = db_guard.as_ref().ok_or_else(|| "DB_CLOSED".to_string())?;
                    export_history_page(
                        conn,
                        &ProductionQuery {
                            days: 365,
                            end_date: Some(end_date.clone()),
                            habit_id: None,
                            cursor: Some(next_cur),
                            ceiling: Some(ceiling),
                        },
                        now,
                        &self.timezone,
                    )?
                };
            }

            file.sync_all().map_err(|e| e.to_string())?;
            drop(file);
            fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
            temp_path = None;
            Ok("saved")
        })();

        if let Some(t) = temp_path {
            let _ = fs::remove_file(t);
        }
        if let Ok(mut guard) = self.busy.lock() {
            *guard = false;
        }
        result
    }
}

fn format_seconds_number(ms: i64) -> String {
    if ms % 1000 == 0 {
        format!("{}", ms / 1000)
    } else {
        format!("{}", ms as f64 / 1000.0)
    }
}
