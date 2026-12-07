use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::time::{Duration, Instant};
use ureq::{Agent, Body};
use url::Url;
use uuid::Uuid;

const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct DesktopClient {
    client_id: String,
    client_secret: String,
}

#[derive(Deserialize)]
struct ClientFile {
    installed: DesktopClient,
}

#[derive(Deserialize)]
struct Token {
    access_token: String,
    refresh_token: Option<String>,
}

pub(super) fn agent() -> Agent {
    Agent::config_builder()
        .https_only(true)
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(150)))
        .timeout_connect(Some(Duration::from_secs(8)))
        .build()
        .into()
}

pub(super) fn checked(
    result: Result<ureq::http::Response<Body>, ureq::Error>,
) -> Result<ureq::http::Response<Body>, &'static str> {
    let response = result.map_err(|_| "network")?;
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let error: serde_json::Value = response
        .into_body()
        .with_config()
        .limit(64 * 1024)
        .read_json()
        .unwrap_or_default();
    Err(error_code(status.as_u16(), &error))
}

fn error_code(status: u16, body: &serde_json::Value) -> &'static str {
    let error = &body["error"];
    if matches!(error.as_str(), Some("invalid_grant" | "invalid_client")) || status == 401 {
        return "reauthorize";
    }
    let reasons = ["errors", "details"]
        .into_iter()
        .filter_map(|field| error[field].as_array())
        .flatten()
        .filter_map(|detail| detail["reason"].as_str());
    for reason in reasons {
        match reason {
            "accessNotConfigured" | "SERVICE_DISABLED" => return "api_disabled",
            "storageQuotaExceeded" => return "drive_full",
            "ACCESS_TOKEN_SCOPE_INSUFFICIENT" => return "insufficient_scope",
            "domainPolicy" => return "domain_policy",
            "dailyLimitExceeded" | "userRateLimitExceeded" | "rateLimitExceeded" => return "quota",
            _ => {}
        }
    }
    match status {
        403 => "permission",
        429 => "quota",
        _ => "drive",
    }
}

pub(super) fn decode<T: serde::de::DeserializeOwned>(
    result: Result<ureq::http::Response<Body>, ureq::Error>,
) -> Result<T, &'static str> {
    checked(result)?
        .into_body()
        .read_json()
        .map_err(|_| "drive")
}

impl DesktopClient {
    pub(super) fn bundled() -> Option<Self> {
        Self {
            client_id: option_env!("KRONO_DRIVE_CLIENT_ID")?.into(),
            client_secret: option_env!("KRONO_DRIVE_CLIENT_SECRET")?.into(),
        }
        .validate()
        .ok()
    }

    pub(super) fn read(path: &Path) -> Result<Self, &'static str> {
        let file = std::fs::File::open(path).map_err(|_| "invalid_client")?;
        let mut json = Vec::new();
        file.take(16 * 1024 + 1)
            .read_to_end(&mut json)
            .map_err(|_| "invalid_client")?;
        if json.len() > 16 * 1024 {
            return Err("invalid_client");
        }
        serde_json::from_slice::<ClientFile>(&json)
            .map_err(|_| "invalid_client")?
            .installed
            .validate()
    }

    fn validate(self) -> Result<Self, &'static str> {
        if self.client_id.len() > 256
            || !self.client_id.ends_with(".apps.googleusercontent.com")
            || self.client_secret.is_empty()
            || self.client_secret.len() > 256
            || self.client_id.chars().any(char::is_whitespace)
            || self.client_secret.chars().any(char::is_whitespace)
        {
            return Err("invalid_client");
        }
        Ok(self)
    }

    pub(super) fn authorize(
        &self,
        agent: &Agent,
        online: impl Fn() -> bool,
    ) -> Result<String, &'static str> {
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| "browser")?;
        listener.set_nonblocking(true).map_err(|_| "browser")?;
        let redirect = format!(
            "http://127.0.0.1:{}/krono-drive",
            listener.local_addr().map_err(|_| "browser")?.port()
        );
        let state = Uuid::new_v4().simple().to_string();
        let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
        url.query_pairs_mut().extend_pairs([
            ("client_id", self.client_id.as_str()),
            ("scope", SCOPE),
            ("response_type", "code"),
            ("redirect_uri", &redirect),
            ("state", &state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("access_type", "offline"),
            ("prompt", "consent select_account"),
        ]);
        if !online() {
            return Err("offline");
        }
        open::that(url.as_str()).map_err(|_| "browser")?;
        let deadline = Instant::now() + Duration::from_secs(120);
        while Instant::now() < deadline {
            if !online() {
                return Err("offline");
            }
            let (mut stream, _) = match listener.accept() {
                Ok(value) => value,
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(150));
                    continue;
                }
                Err(_) => return Err("browser"),
            };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
            let _ = stream.set_write_timeout(Some(Duration::from_secs(1)));
            let mut request = String::new();
            let response = BufReader::new(&stream)
                .take(8192)
                .read_line(&mut request)
                .ok()
                .and_then(|_| callback(&request, &state));
            let page = match response {
                Some(Ok(_)) => "Autorização recebida. Você pode voltar ao Krono.",
                Some(Err(())) => "Autorização cancelada. Você pode voltar ao Krono.",
                None => "Esta solicitação não pertence à sessão atual do Krono.",
            };
            let status = if response.is_some() {
                "200 OK"
            } else {
                "400 Bad Request"
            };
            let _ = write!(
                stream,
                "HTTP/1.1 {status}\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{page}",
                page.len()
            );
            if let Some(result) = response {
                let code = result.map_err(|_| "canceled")?;
                if !online() {
                    return Err("offline");
                }
                return self
                    .token(
                        agent,
                        [
                            ("grant_type", "authorization_code"),
                            ("code", &code),
                            ("redirect_uri", &redirect),
                            ("code_verifier", &verifier),
                        ],
                    )?
                    .refresh_token
                    .filter(|token| !token.is_empty())
                    .ok_or("reauthorize");
            }
        }
        Err("timeout")
    }

    pub(super) fn refresh(
        &self,
        agent: &Agent,
        refresh_token: &str,
    ) -> Result<String, &'static str> {
        self.token(
            agent,
            [
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh_token),
            ],
        )
        .map(|token| token.access_token)
    }

    fn token<'a>(
        &'a self,
        agent: &Agent,
        grant: impl IntoIterator<Item = (&'a str, &'a str)>,
    ) -> Result<Token, &'static str> {
        decode(
            agent.post(TOKEN_ENDPOINT).send_form(
                [
                    ("client_id", self.client_id.as_str()),
                    ("client_secret", self.client_secret.as_str()),
                ]
                .into_iter()
                .chain(grant),
            ),
        )
    }
}

fn callback(request: &str, expected_state: &str) -> Option<Result<String, ()>> {
    let mut parts = request.split_ascii_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    if !target.starts_with("/krono-drive?") {
        return None;
    }
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let mut state = None;
    let mut code = None;
    let mut denied = false;
    for (name, value) in url.query_pairs() {
        match name.as_ref() {
            "state" if state.is_none() => state = Some(value),
            "code" if code.is_none() => code = Some(value),
            "state" | "code" => return None,
            "error" => denied = true,
            _ => {}
        }
    }
    if state.as_deref() != Some(expected_state) {
        return None;
    }
    if denied {
        return Some(Err(()));
    }
    code.filter(|value| !value.is_empty())
        .map(|value| Ok(value.into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distinguishes_drive_refusals_and_expired_oauth() {
        use serde_json::json;
        for (reason, code) in [
            ("accessNotConfigured", "api_disabled"),
            ("SERVICE_DISABLED", "api_disabled"),
            ("storageQuotaExceeded", "drive_full"),
            ("ACCESS_TOKEN_SCOPE_INSUFFICIENT", "insufficient_scope"),
            ("domainPolicy", "domain_policy"),
            ("dailyLimitExceeded", "quota"),
        ] {
            for field in ["errors", "details"] {
                let body = json!({ "error": { (field): [{ "reason": reason }] } });
                assert_eq!(error_code(403, &body), code);
            }
        }
        assert_eq!(
            error_code(400, &json!({"error": "invalid_grant"})),
            "reauthorize"
        );
        assert_eq!(error_code(403, &json!({})), "permission");
    }

    #[test]
    fn accepts_only_the_intended_callback_and_state() {
        assert_eq!(
            callback("GET /krono-drive?code=a%2Bb&state=valid HTTP/1.1", "valid"),
            Some(Ok("a+b".into()))
        );
        assert_eq!(
            callback(
                "GET /krono-drive?state=valid&error=access_denied HTTP/1.1",
                "valid"
            ),
            Some(Err(()))
        );
        for request in [
            "GET /krono-drive?state=wrong&code=a HTTP/1.1",
            "GET /krono-drive?code=a HTTP/1.1",
            "GET /about?state=valid&code=a HTTP/1.1",
            "POST /krono-drive?state=valid&code=a HTTP/1.1",
            "GET /krono-drive?state=valid&state=valid&code=a HTTP/1.1",
        ] {
            assert_eq!(callback(request, "valid"), None);
        }
    }
}
