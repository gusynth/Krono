use crate::storage::backup::{file_digest, inspect_backup, sync_file};
use crate::storage::database::mark_storage_initialized;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct FileEntry {
    name: String,
    bytes: u64,
    digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RescueOperation {
    version: u8,
    id: String,
    created_utc_ms: i64,
    backup_digest: String,
    candidate_digest: String,
    source_directory_missing: bool,
    files: Vec<FileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PendingMarker {
    version: u8,
    id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Receipt {
    version: u8,
    id: String,
    candidate_digest: String,
}

pub enum RescueResult {
    None,
    Restored(String),
}

struct RescuePaths {
    base: PathBuf,
    pending: PathBuf,
    data: PathBuf,
    original: PathBuf,
    candidate: PathBuf,
    manifest: PathBuf,
    receipt: PathBuf,
}

fn build_paths(root: &Path, id: &str) -> RescuePaths {
    let base = root.join("rescue");
    let operation = base.join(id);
    RescuePaths {
        pending: base.join("pending.json"),
        data: root.join("data"),
        original: operation.join("original-data"),
        candidate: operation.join("replacement-data"),
        manifest: operation.join("operation.json"),
        receipt: operation.join("committed.json"),
        base,
    }
}

fn write_durable(path: &Path, text: &str) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| format!("RESCUE_WRITE:{e}"))?;
    file.write_all(text.as_bytes())
        .map_err(|e| format!("RESCUE_WRITE_DATA:{e}"))?;
    file.sync_all().map_err(|e| format!("RESCUE_SYNC:{e}"))
}

fn list_files(dir: &Path) -> Result<Vec<FileEntry>, String> {
    let meta = fs::symlink_metadata(dir).map_err(|_| "RESCUE_UNSAFE".to_string())?;
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return Err("RESCUE_UNSAFE".to_string());
    }
    let mut names: Vec<String> = fs::read_dir(dir)
        .map_err(|_| "RESCUE_UNSAFE".to_string())?
        .filter_map(|e| e.ok().and_then(|ent| ent.file_name().into_string().ok()))
        .collect();
    names.sort();
    let mut out = Vec::with_capacity(names.len());
    for name in names {
        let full = dir.join(&name);
        let fmeta = fs::symlink_metadata(&full).map_err(|_| "RESCUE_UNSAFE".to_string())?;
        if !fmeta.is_file() || fmeta.file_type().is_symlink() {
            return Err("RESCUE_UNSAFE".to_string());
        }
        out.push(FileEntry {
            name,
            bytes: fmeta.len(),
            digest: file_digest(&full)?,
        });
    }
    Ok(out)
}

fn verify_candidate(dir: &Path, expected_digest: &str) -> Result<(), String> {
    let entries = list_files(dir)?;
    if entries.len() != 1 || entries[0].name != "krono.sqlite" || entries[0].digest != expected_digest
    {
        return Err("RESCUE_UNSAFE".to_string());
    }
    Ok(())
}

pub fn resume_rescue(root: &Path) -> Result<RescueResult, String> {
    let base = root.join("rescue");
    if !base.exists() {
        return Ok(RescueResult::None);
    }
    let pending_path = base.join("pending.json");
    if !pending_path.exists() {
        return Ok(RescueResult::None);
    }
    let marker_raw = fs::read_to_string(&pending_path).map_err(|_| "RESCUE_UNSAFE".to_string())?;
    let marker: PendingMarker =
        serde_json::from_str(&marker_raw).map_err(|_| "RESCUE_UNSAFE".to_string())?;
    if marker.version != 1 || uuid::Uuid::parse_str(&marker.id).is_err() {
        return Err("RESCUE_UNSAFE".to_string());
    }

    let p = build_paths(root, &marker.id);
    let op_raw = fs::read_to_string(&p.manifest).map_err(|_| "RESCUE_UNSAFE".to_string())?;
    let op: RescueOperation =
        serde_json::from_str(&op_raw).map_err(|_| "RESCUE_UNSAFE".to_string())?;
    if op.version != 1 || op.id != marker.id {
        return Err("RESCUE_UNSAFE".to_string());
    }

    let has_data = p.data.exists();
    let has_orig = p.original.exists();
    let has_cand = p.candidate.exists();

    if has_data && !has_orig && has_cand {
        if list_files(&p.data)? != op.files {
            return Err("RESCUE_UNSAFE".to_string());
        }
        verify_candidate(&p.candidate, &op.candidate_digest)?;
        fs::rename(&p.data, &p.original).map_err(|_| "RESCUE_RENAME_ORIG".to_string())?;
    } else if !(has_orig && ((!has_data && has_cand) || (has_data && !has_cand))) {
        return Err("RESCUE_UNSAFE".to_string());
    }

    if list_files(&p.original)? != op.files {
        return Err("RESCUE_UNSAFE".to_string());
    }
    if !p.data.exists() {
        verify_candidate(&p.candidate, &op.candidate_digest)?;
        fs::rename(&p.candidate, &p.data).map_err(|_| "RESCUE_RENAME_DATA".to_string())?;
    }
    verify_candidate(&p.data, &op.candidate_digest)?;

    let expected_receipt = Receipt {
        version: 1,
        id: marker.id.clone(),
        candidate_digest: op.candidate_digest,
    };
    if p.receipt.exists() {
        let existing: Receipt = serde_json::from_str(
            &fs::read_to_string(&p.receipt).map_err(|_| "RESCUE_UNSAFE".to_string())?,
        )
        .map_err(|_| "RESCUE_UNSAFE".to_string())?;
        if existing != expected_receipt {
            return Err("RESCUE_UNSAFE".to_string());
        }
    } else {
        write_durable(
            &p.receipt,
            &serde_json::to_string(&expected_receipt).map_err(|e| e.to_string())?,
        )?;
    }

    fs::remove_file(&p.pending).map_err(|e| e.to_string())?;
    Ok(RescueResult::Restored(marker.id))
}

pub fn rescue_database(
    root: &Path,
    source_backup: &Path,
    digest: &str,
    now_utc_ms: i64,
) -> Result<RescueResult, String> {
    let id = uuid::Uuid::new_v4().to_string();
    let p = build_paths(root, &id);
    fs::create_dir_all(&p.base).map_err(|e| e.to_string())?;
    if p.pending.exists() {
        return Err("RESCUE_UNSAFE".to_string());
    }

    inspect_backup(source_backup, Some(digest))?;

    let source_missing = !p.data.exists();
    if source_missing {
        mark_storage_initialized(root)?;
        fs::create_dir_all(&p.data).map_err(|e| e.to_string())?;
    }

    let originals = list_files(&p.data)?;
    fs::create_dir_all(&p.candidate).map_err(|e| e.to_string())?;
    let candidate_db = p.candidate.join("krono.sqlite");
    fs::copy(source_backup, &candidate_db).map_err(|e| e.to_string())?;
    inspect_backup(&candidate_db, Some(digest))?;

    {
        let mut conn = Connection::open(&candidate_db).map_err(|e| e.to_string())?;
        conn.pragma_update(None, "synchronous", "FULL")
            .map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute_batch("DROP TABLE backup_manifest;")
            .map_err(|e| e.to_string())?;
        tx.pragma_update(None, "application_id", 0)
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
    }
    sync_file(&candidate_db)?;

    let op = RescueOperation {
        version: 1,
        id: id.clone(),
        created_utc_ms: now_utc_ms,
        backup_digest: digest.to_string(),
        candidate_digest: file_digest(&candidate_db)?,
        source_directory_missing: source_missing,
        files: originals,
    };

    write_durable(
        &p.manifest,
        &serde_json::to_string(&op).map_err(|e| e.to_string())?,
    )?;
    if list_files(&p.data)? != op.files {
        return Err("RESCUE_UNSAFE".to_string());
    }
    write_durable(
        &p.pending,
        &serde_json::to_string(&PendingMarker {
            version: 1,
            id: id.clone(),
        })
        .map_err(|e| e.to_string())?,
    )?;

    resume_rescue(root)
}
