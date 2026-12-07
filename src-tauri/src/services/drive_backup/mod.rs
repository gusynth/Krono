mod oauth;

use super::backup_service::BackupService;
use super::timer::{now_utc_ms, TimerService};
use crate::storage::backup::BackupReply;
use oauth::{agent, checked, decode, DesktopClient};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tauri_plugin_dialog::DialogExt;
use tokio::sync::Notify;
use ureq::{Agent, Body};
use url::Url;
use uuid::Uuid;

pub(super) const FILE_LIMIT: u64 = 128 * 1024 * 1024;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
const RETRY_MS: i64 = 15 * 60 * 1000;
const FILES: &str = "https://www.googleapis.com/drive/v3/files";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FILE_FIELDS: &str = "id,name,modifiedTime,size,appProperties";
const BACKUP_QUERY: &str = "trashed = false and 'me' in owners and mimeType = 'application/octet-stream' and appProperties has { key='kronoFormat' and value='1' }";
const STATUS_EVENT: &str = "drive-backup:status";

type DriveResult<T> = Result<T, &'static str>;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Credentials {
    client: DesktopClient,
    refresh: String,
    device: Uuid,
    last_upload_utc_ms: Option<i64>,
    #[serde(default)]
    seen_copy_utc_ms: Option<i64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CloudFile {
    id: String,
    name: String,
    modified_utc_ms: i64,
    #[serde(skip)]
    device: Option<Uuid>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudStatus {
    ready: bool,
    bundled: bool,
    can_import_client: bool,
    list_checked: bool,
    online: bool,
    connected: bool,
    phase: &'static str,
    error: Option<&'static str>,
    last_upload_utc_ms: Option<i64>,
    files: Vec<CloudFile>,
    newer_copy: Option<CloudFile>,
}

struct Runtime {
    status: CloudStatus,
    credentials: Option<Credentials>,
    next_ms: i64,
    check_at: Option<i64>,
    inspected_copy: Option<(String, CloudFile)>,
    last_saved_changes: Option<u64>,
}

pub struct DriveBackup {
    vault_name: String,
    marker: PathBuf,
    client: Agent,
    runtime: Mutex<Runtime>,
    operation: Mutex<()>,
    wake: Notify,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveFile {
    id: String,
    name: String,
    modified_time: String,
    size: String,
    app_properties: DriveProperties,
}

#[derive(Deserialize)]
struct DriveProperties {
    device: Option<Uuid>,
    #[serde(rename = "sha256")]
    sha256: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveList {
    next_page_token: Option<String>,
    #[serde(default)]
    files: Vec<DriveFile>,
}

fn valid_file_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

impl DriveFile {
    fn overview(&self) -> Option<CloudFile> {
        if !valid_file_id(&self.id) || !self.name.ends_with(".krono-backup") {
            return None;
        }
        let modified = chrono::DateTime::parse_from_rfc3339(&self.modified_time).ok()?;
        Some(CloudFile {
            id: self.id.clone(),
            name: self.name.clone(),
            modified_utc_ms: modified.timestamp_millis(),
            device: self.app_properties.device,
        })
    }

    fn size(&self) -> DriveResult<u64> {
        let size = self.size.parse::<u64>().map_err(|_| "invalid_backup")?;
        if size == 0
            || size > FILE_LIMIT
            || self.app_properties.sha256.len() != 64
            || !self
                .app_properties
                .sha256
                .bytes()
                .all(|b| b.is_ascii_hexdigit())
        {
            return Err("invalid_backup");
        }
        Ok(size)
    }
}

fn newer_copy(files: &[CloudFile], credentials: &Credentials) -> Option<CloudFile> {
    let latest = files.first()?;
    if latest.device.is_none()
        || latest.device == Some(credentials.device)
        || credentials
            .seen_copy_utc_ms
            .is_some_and(|seen| seen >= latest.modified_utc_ms)
    {
        return None;
    }
    Some(latest.clone())
}

fn upload_url(location: &str) -> DriveResult<Url> {
    let url = Url::parse(location).map_err(|_| "drive")?;
    if url.scheme() != "https"
        || !matches!(
            url.host_str(),
            Some("www.googleapis.com" | "content.googleapis.com")
        )
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || !url.path().starts_with("/upload/drive/v3/files")
    {
        return Err("drive");
    }
    Ok(url)
}

impl DriveBackup {
    pub fn new(root: &Path, identifier: &str) -> Self {
        Self {
            vault_name: format!("{identifier}.drive"),
            marker: root.join("drive-device-id"),
            client: agent(),
            runtime: Mutex::new(Runtime {
                status: CloudStatus {
                    ready: false,
                    bundled: DesktopClient::bundled().is_some(),
                    can_import_client: identifier == crate::DEV_IDENTIFIER,
                    list_checked: false,
                    online: false,
                    connected: false,
                    phase: "idle",
                    error: None,
                    last_upload_utc_ms: None,
                    files: vec![],
                    newer_copy: None,
                },
                credentials: None,
                next_ms: 0,
                check_at: None,
                inspected_copy: None,
                last_saved_changes: None,
            }),
            operation: Mutex::new(()),
            wake: Notify::new(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Runtime> {
        self.runtime.lock().unwrap()
    }

    fn vault(&self) -> DriveResult<keyring::Entry> {
        keyring::Entry::new(&self.vault_name, "google-drive").map_err(|_| "vault")
    }

    fn device_id(&self) -> DriveResult<Uuid> {
        match fs::read_to_string(&self.marker) {
            Ok(existing) => Uuid::parse_str(&existing).map_err(|_| "vault"),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                let id = Uuid::new_v4();
                fs::write(&self.marker, id.to_string()).map_err(|_| "vault")?;
                Ok(id)
            }
            Err(_) => Err("vault"),
        }
    }

    fn save_credentials(&self, credentials: &Credentials) -> DriveResult<()> {
        let secret = serde_json::to_string(credentials).map_err(|_| "vault")?;
        self.vault()?.set_password(&secret).map_err(|_| "vault")
    }

    pub fn initialize(&self, app: &AppHandle) {
        let _operation = self.operation.lock().unwrap();
        let result = if self.marker.is_file() {
            self.vault().and_then(|entry| match entry.get_password() {
                Ok(secret) => serde_json::from_str::<Credentials>(&secret)
                    .map(Some)
                    .map_err(|_| "vault"),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(_) => Err("vault"),
            })
        } else {
            Ok(None)
        };
        {
            let mut state = self.lock();
            state.status.ready = true;
            match result {
                Ok(Some(credentials)) => {
                    state.status.connected = true;
                    state.status.last_upload_utc_ms = credentials.last_upload_utc_ms;
                    state.next_ms = credentials
                        .last_upload_utc_ms
                        .unwrap_or(0)
                        .saturating_add(DAY_MS);
                    state.credentials = Some(credentials);
                    state.check_at = Some(0);
                }
                Ok(None) => {}
                Err(error) => state.status.error = Some(error),
            }
        }
        self.emit(app);
    }

    pub fn status(&self) -> CloudStatus {
        self.lock().status.clone()
    }

    fn emit(&self, app: &AppHandle) {
        let _ = app.emit(STATUS_EVENT, self.status());
    }

    pub fn online(&self, app: &AppHandle, online: bool) {
        let changed = {
            let mut state = self.lock();
            let changed = state.status.online != online;
            state.status.online = online;
            if changed && online && state.status.connected {
                state.check_at = Some(0);
            }
            if changed && online && matches!(state.status.error, Some("offline" | "network")) {
                state.status.error = None;
                state.next_ms = state
                    .status
                    .last_upload_utc_ms
                    .unwrap_or(0)
                    .saturating_add(DAY_MS);
            }
            changed
        };
        if changed {
            self.emit(app);
            self.wake.notify_one();
        }
    }

    fn require_online(&self) -> DriveResult<()> {
        if self.lock().status.online {
            Ok(())
        } else {
            Err("offline")
        }
    }

    pub fn delay(&self) -> Option<Duration> {
        let state = self.lock();
        if !state.status.online
            || !state.status.connected
            || state.status.phase != "idle"
            || matches!(state.status.error, Some("reauthorize" | "vault"))
        {
            return None;
        }
        let at = match state.check_at {
            Some(value) => value,
            None if state.status.newer_copy.is_none() => state.next_ms,
            None => return None,
        };
        Some(Duration::from_millis(
            at.saturating_sub(now_utc_ms()).clamp(0, DAY_MS) as u64,
        ))
    }

    pub fn check_pending(&self) -> bool {
        self.lock().check_at.is_some()
    }

    pub async fn notified(&self) {
        self.wake.notified().await;
    }

    fn run<T>(
        &self,
        app: &AppHandle,
        phase: &'static str,
        action: impl FnOnce() -> DriveResult<T>,
    ) -> DriveResult<T> {
        let _guard = self.operation.try_lock().map_err(|_| "busy")?;
        {
            let mut state = self.lock();
            state.status.phase = phase;
            state.status.error = None;
        }
        self.emit(app);
        let result = action();
        {
            let mut state = self.lock();
            state.status.phase = "idle";
            if let Err(error) = result {
                if error != "canceled" {
                    state.status.error = Some(error);
                }
            }
        }
        self.emit(app);
        self.wake.notify_one();
        result
    }

    pub fn connect(&self, app: &AppHandle, import_client: bool) -> DriveResult<()> {
        if import_client && !self.lock().status.can_import_client {
            return Err("invalid_action");
        }
        let phase = if import_client {
            "choosing-client"
        } else {
            "connecting"
        };
        self.run(app, phase, || {
            self.require_online()?;
            if self.lock().status.connected {
                return Err("already_connected");
            }
            let client = if import_client {
                let path = app
                    .dialog()
                    .file()
                    .set_title("Selecionar configuração de teste do Google")
                    .add_filter("Configuração do Google", &["json"])
                    .blocking_pick_file()
                    .and_then(|file| file.into_path().ok())
                    .ok_or("canceled")?;
                let client = DesktopClient::read(&path)?;
                self.lock().status.phase = "connecting";
                self.emit(app);
                client
            } else {
                DesktopClient::bundled().ok_or("not_configured")?
            };
            let refresh = client.authorize(&self.client, || self.require_online().is_ok())?;
            let credentials = Credentials {
                client,
                refresh,
                device: self.device_id()?,
                last_upload_utc_ms: None,
                seen_copy_utc_ms: None,
            };
            self.save_credentials(&credentials)?;
            let mut state = self.lock();
            state.credentials = Some(credentials);
            state.status.connected = true;
            state.next_ms = 0;
            state.check_at = Some(0);
            Ok(())
        })
    }

    pub fn disconnect(&self, app: &AppHandle) -> DriveResult<()> {
        self.run(app, "disconnecting", || {
            match self.vault()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(_) => return Err("vault"),
            }
            {
                let mut state = self.lock();
                state.credentials = None;
                state.status.connected = false;
                state.status.files.clear();
                state.status.newer_copy = None;
                state.check_at = None;
                state.inspected_copy = None;
                state.status.list_checked = false;
                state.status.last_upload_utc_ms = None;
                state.last_saved_changes = None;
                state.next_ms = 0;
            }
            Ok(())
        })
    }

    fn session(&self) -> DriveResult<(Credentials, String)> {
        self.require_online()?;
        let credentials = self.lock().credentials.clone().ok_or("disconnected")?;
        let token = credentials
            .client
            .refresh(&self.client, &credentials.refresh)?;
        Ok((credentials, token))
    }

    fn list(&self, token: &str, device: Option<Uuid>) -> DriveResult<Vec<DriveFile>> {
        self.require_online()?;
        let query = device.map_or_else(
            || BACKUP_QUERY.to_string(),
            |id| {
                format!("{BACKUP_QUERY} and appProperties has {{ key='device' and value='{id}' }}")
            },
        );
        let mut next = None;
        let mut files = Vec::new();
        for _ in 0..10 {
            self.require_online()?;
            let mut request = self
                .client
                .get(FILES)
                .header("Authorization", format!("Bearer {token}"))
                .query("q", &query)
                .query("spaces", "drive")
                .query("orderBy", "modifiedTime desc")
                .query("pageSize", if device.is_some() { "8" } else { "100" })
                .query("fields", format!("nextPageToken,files({FILE_FIELDS})"));
            if let Some(ref page) = next {
                request = request.query("pageToken", page);
            }
            let batch: DriveList = decode(request.call())?;
            files.extend(batch.files);
            if batch.next_page_token.is_none() || (!files.is_empty() && device.is_some()) {
                return Ok(files);
            }
            if files.len() >= 100 {
                files.truncate(100);
                return Ok(files);
            }
            next = batch.next_page_token;
        }
        Err("drive")
    }

    fn replace_listing(&self, files: &[DriveFile], credentials: &Credentials) {
        let mut state = self.lock();
        state.status.files = files.iter().filter_map(DriveFile::overview).collect();
        state
            .status
            .files
            .sort_by(|a, b| b.modified_utc_ms.cmp(&a.modified_utc_ms));
        state.status.newer_copy = newer_copy(&state.status.files, credentials);
        state.status.list_checked = true;
        state.check_at = None;
    }

    pub fn refresh(&self, app: &AppHandle) -> DriveResult<()> {
        self.run(app, "listing", || {
            if self.lock().check_at.is_some() {
                self.lock().check_at = Some(now_utc_ms().saturating_add(RETRY_MS));
            }
            let (credentials, token) = self.session()?;
            let files = self.list(&token, None)?;
            self.replace_listing(&files, &credentials);
            Ok(())
        })
    }

    fn remember_copy(&self, app: &AppHandle, copy: &CloudFile) -> DriveResult<()> {
        let mut credentials = self.lock().credentials.clone().ok_or("disconnected")?;
        credentials.seen_copy_utc_ms = Some(
            credentials
                .seen_copy_utc_ms
                .map_or(copy.modified_utc_ms, |seen| seen.max(copy.modified_utc_ms)),
        );
        self.save_credentials(&credentials)?;
        {
            let mut state = self.lock();
            state.status.newer_copy = newer_copy(&state.status.files, &credentials);
            state.credentials = Some(credentials);
        }
        self.emit(app);
        self.wake.notify_one();
        Ok(())
    }

    pub fn dismiss_copy(&self, app: &AppHandle, id: &str, modified: i64) -> DriveResult<()> {
        let _operation = self.operation.try_lock().map_err(|_| "busy")?;
        let copy = self.lock().status.newer_copy.clone();
        if let Some(copy) = copy.filter(|item| item.id == id && item.modified_utc_ms == modified) {
            self.remember_copy(app, &copy)?;
        }
        Ok(())
    }

    pub fn restored_copy(&self, app: &AppHandle, token: &str) {
        let Ok(_operation) = self.operation.try_lock() else {
            return;
        };
        let copy = {
            let mut state = self.lock();
            if !state
                .inspected_copy
                .as_ref()
                .is_some_and(|(inspected, _)| inspected == token)
            {
                return;
            }
            state.inspected_copy.take().map(|(_, copy)| copy)
        };
        if let Some(copy) = copy {
            if let Err(error) = self.remember_copy(app, &copy) {
                eprintln!("Krono: could not mark the restored Drive copy as seen: {error}");
            }
        }
    }

    pub fn inspect(
        &self,
        app: &AppHandle,
        backup: &BackupService,
        timer: &TimerService,
        id: &str,
    ) -> DriveResult<BackupReply> {
        self.run(app, "downloading", || {
            self.require_online()?;
            if !valid_file_id(id) || !self.lock().status.files.iter().any(|file| file.id == id) {
                return Err("invalid_backup");
            }
            let (_, token) = self.session()?;
            let file: DriveFile = decode(
                self.client
                    .get(format!("{FILES}/{id}"))
                    .header("Authorization", format!("Bearer {token}"))
                    .query("fields", FILE_FIELDS)
                    .call(),
            )?;
            let size = file.size()?;
            let copy = file.overview().ok_or("invalid_backup")?;
            self.require_online()?;
            let response = checked(
                self.client
                    .get(format!("{FILES}/{id}"))
                    .header("Authorization", format!("Bearer {token}"))
                    .query("alt", "media")
                    .call(),
            )?;
            let mut download_error = None;
            let reply = backup.inspect_source(timer, |path| {
                let res = download(response.into_body(), path, size);
                if let Err(error) = res {
                    download_error = Some(error);
                    return Err("error");
                }
                Ok(Some(file.app_properties.sha256))
            });
            match download_error {
                Some(error) => Err(error),
                None => {
                    if let Some(token) = reply.token.as_ref().filter(|_| reply.code == "inspected")
                    {
                        self.lock().inspected_copy = Some((token.clone(), copy));
                    }
                    Ok(reply)
                }
            }
        })
    }

    pub fn upload(
        &self,
        app: &AppHandle,
        backup: &BackupService,
        timer: &TimerService,
        manual: bool,
    ) -> DriveResult<()> {
        self.run(app, "uploading", || {
            let now = now_utc_ms();
            {
                let mut state = self.lock();
                if !manual && (state.next_ms > now || state.status.newer_copy.is_some()) {
                    return Ok(());
                }
                state.next_ms = now.saturating_add(RETRY_MS);
            }
            self.require_online()?;
            if timer.is_storage_error() {
                return Err("storage");
            }
            if timer.read().state == crate::domain::timer::TimerState::Running {
                return if manual { Err("focus") } else { Ok(()) };
            }

            let already_saved = if manual {
                None
            } else {
                self.lock().last_saved_changes
            };
            if let Some(previous) = already_saved {
                if previous == backup.cloud_change_counter()? {
                    self.lock().next_ms = now.saturating_add(DAY_MS);
                    return Ok(());
                }
            }
            let (mut credentials, token) = self.session()?;
            let files = self.list(&token, None)?;
            self.replace_listing(&files, &credentials);
            if !manual && self.lock().status.newer_copy.is_some() {
                self.lock().next_ms = now;
                return Ok(());
            }
            let own_files = if files
                .iter()
                .any(|file| file.app_properties.device == Some(credentials.device))
            {
                files
                    .into_iter()
                    .filter(|file| file.app_properties.device == Some(credentials.device))
                    .collect()
            } else {
                self.list(&token, Some(credentials.device))?
            };
            self.require_online()?;
            if timer.read().state == crate::domain::timer::TimerState::Running {
                return if manual { Err("focus") } else { Ok(()) };
            }
            let Some((snapshot, summary, changes)) =
                backup.cloud_snapshot(already_saved, FILE_LIMIT)?
            else {
                self.lock().next_ms = now.saturating_add(DAY_MS);
                return Ok(());
            };

            let own = own_files.first();
            if own.is_some_and(|file| !valid_file_id(&file.id)) {
                return Err("drive");
            }
            let name = backup_name(credentials.device);
            let file = self.send(
                &token,
                &name,
                credentials.device,
                own.map(|file| file.id.as_str()),
                snapshot.path(),
                summary.bytes,
                &summary.digest,
            )?;
            let entry = file.overview().ok_or("drive")?;
            if file.app_properties.sha256 != summary.digest || file.size()? != summary.bytes {
                return Err("drive");
            }
            let completed = now_utc_ms();
            credentials.last_upload_utc_ms = Some(completed);
            let persisted = self.save_credentials(&credentials);
            {
                let mut state = self.lock();
                state.status.last_upload_utc_ms = Some(completed);
                state.next_ms = completed.saturating_add(DAY_MS);
                state.last_saved_changes = Some(changes);
                state
                    .status
                    .files
                    .retain(|previous| previous.id != entry.id);
                state.status.files.push(entry);
                state
                    .status
                    .files
                    .sort_by(|a, b| b.modified_utc_ms.cmp(&a.modified_utc_ms));
                state.status.newer_copy = newer_copy(&state.status.files, &credentials);
                state.credentials = Some(credentials);
            }
            persisted
        })
    }

    fn send(
        &self,
        token: &str,
        name: &str,
        device: Uuid,
        existing: Option<&str>,
        path: &Path,
        size: u64,
        digest: &str,
    ) -> DriveResult<DriveFile> {
        self.require_online()?;
        let body = json!({
            "name": name,
            "mimeType": "application/octet-stream",
            "appProperties": { "kronoFormat": "1", "device": device.to_string(), "sha256": digest },
        });
        let request = match existing {
            Some(id) => self.client.patch(format!("{UPLOAD}/{id}")),
            None => self.client.post(UPLOAD),
        };
        let response = checked(
            request
                .header("Authorization", format!("Bearer {token}"))
                .header("X-Upload-Content-Type", "application/octet-stream")
                .header("X-Upload-Content-Length", size)
                .query("uploadType", "resumable")
                .query("fields", FILE_FIELDS)
                .send_json(body),
        )?;
        let location = response
            .headers()
            .get("location")
            .and_then(|value| value.to_str().ok())
            .ok_or("drive")?;
        let url = upload_url(location)?;
        self.require_online()?;
        let file = File::open(path).map_err(|_| "storage")?;
        decode(
            self.client
                .put(url.as_str())
                .header("Authorization", format!("Bearer {token}"))
                .header("Content-Type", "application/octet-stream")
                .header("Content-Length", size)
                .send(file),
        )
    }
}

fn download(body: Body, path: &Path, size: u64) -> DriveResult<()> {
    let mut target = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(path)
        .map_err(|_| "storage")?;
    let mut reader = body.into_reader().take(size + 1);
    let bytes = io::copy(&mut reader, &mut target).map_err(|_| "network")?;
    if bytes != size {
        return Err("invalid_backup");
    }
    Ok(())
}

fn backup_name(device: Uuid) -> String {
    let platform = if cfg!(target_os = "windows") {
        "Windows"
    } else {
        "Linux"
    };
    format!(
        "Krono — {platform} {}.krono-backup",
        &device.simple().to_string()[..6]
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newest_remote_copy_remains_pending_until_seen_or_superseded() {
        let device = Uuid::new_v4();
        let remote = Uuid::new_v4();
        let mut credentials: Credentials = serde_json::from_value(json!({
            "client": { "client_id": "test", "client_secret": "test" },
            "refresh": "test", "device": device, "lastUploadUtcMs": 5000
        }))
        .unwrap();
        let mut files = vec![
            CloudFile {
                id: "windows".into(),
                name: "Windows".into(),
                modified_utc_ms: 300,
                device: Some(remote),
            },
            CloudFile {
                id: "linux".into(),
                name: "Linux".into(),
                modified_utc_ms: 200,
                device: Some(device),
            },
        ];
        assert_eq!(newer_copy(&files, &credentials).unwrap().id, "windows");
        credentials.seen_copy_utc_ms = Some(300);
        assert!(newer_copy(&files, &credentials).is_none());
        files[0].modified_utc_ms = 400;
        assert_eq!(
            newer_copy(&files, &credentials).unwrap().modified_utc_ms,
            400
        );
        files.swap(0, 1);
        files[0].modified_utc_ms = 500;
        assert!(newer_copy(&files, &credentials).is_none());
    }

    #[test]
    fn background_check_precedes_upload_and_offline_never_schedules_work() {
        let cloud = DriveBackup::new(Path::new("."), "test.drive");
        {
            let mut state = cloud.lock();
            state.status.connected = true;
            state.check_at = Some(0);
        }
        assert!(cloud.delay().is_none());
        {
            let mut state = cloud.lock();
            state.status.online = true;
            state.status.newer_copy = Some(CloudFile {
                id: "windows".into(),
                name: "Windows".into(),
                modified_utc_ms: 1,
                device: Some(Uuid::new_v4()),
            });
        }
        assert!(cloud.check_pending());
        assert_eq!(cloud.delay(), Some(Duration::ZERO));
        cloud.lock().check_at = None;
        assert!(cloud.delay().is_none());
        cloud.lock().status.newer_copy = None;
        assert_eq!(cloud.delay(), Some(Duration::ZERO));
    }

    #[test]
    fn session_upload_never_follows_a_foreign_location() {
        assert!(upload_url("https://www.googleapis.com/upload/drive/v3/files?upload_id=a").is_ok());
        assert!(
            upload_url("https://content.googleapis.com/upload/drive/v3/files/id?upload_id=a")
                .is_ok()
        );
        for location in [
            "https://www.googleapis.com.evil.example/upload/drive/v3/files",
            "http://www.googleapis.com/upload/drive/v3/files",
            "https://name@www.googleapis.com/upload/drive/v3/files",
            "https://www.googleapis.com:444/upload/drive/v3/files",
            "https://www.googleapis.com/drive/v3/files",
        ] {
            assert!(upload_url(location).is_err(), "{location}");
        }
    }

    #[test]
    fn drive_file_ids_are_safe_path_segments() {
        assert!(valid_file_id("0_BK-test"));
        for id in ["", "..", "a/b", "a?b", "a%2fb", "a#b"] {
            assert!(!valid_file_id(id), "{id}");
        }
    }
}
