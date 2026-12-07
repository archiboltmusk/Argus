use axum::body::{to_bytes, Body};
use axum::extract::{Path, State};
#[cfg(target_os = "linux")]
use axum::http::{header, Method};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
#[cfg(target_os = "linux")]
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::net::TcpListener;
use tokio::sync::{watch, RwLock};
use uuid::Uuid;

use crate::cast_hls::HlsState;
use crate::cast_transcode::CastJob;
use crate::transcode::{handle_transcode, TranscodeProfile};
#[path = "cast_audio.rs"]
mod cast_audio;
pub(crate) use cast_audio::{AudioCastFormat, AudioCastInput};
use cast_audio::AudioCastState;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemuxSubtitleTrack {
    pub url: String,
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub format: Option<String>,
}

#[derive(Clone)]
struct RemuxSession {
    temp_dir: PathBuf,
    process: Arc<tokio::sync::Mutex<Option<tokio::process::Child>>>,
    has_audio_group: bool,
    webvtt_tracks: Vec<RemuxSubtitleTrack>,
    last_access: Arc<std::sync::Mutex<Instant>>,
}

#[derive(Clone)]
struct Session {
    url: String,
    audio_url: Option<String>,
    base_url: Option<String>,
    headers: HashMap<String, String>,
    fallback_urls: Vec<String>,
    fallback_headers: HashMap<String, HashMap<String, String>>,
    transcode: bool,
    remux_fmp4: bool,
    remux: Option<Arc<RemuxSession>>,
    profile: TranscodeProfile,
    burn_sub: Option<(String, String)>,
    prebuffer: Option<watch::Receiver<PrebufferState>>,
    created_at: Instant,
    /// A cast conversion served as one continuous MPEG-TS response (DLNA).
    cast: Option<Arc<CastJob>>,
    /// Ends every response of this session when the cast is stopped or replaced.
    cancel: tokio_util::sync::CancellationToken,
    /// The response currently converting this cast stream (MPEG-TS), so a new request ends it.
    current_response: Arc<std::sync::Mutex<Option<tokio_util::sync::CancellationToken>>>,
}

#[derive(Clone)]
#[cfg(target_os = "linux")]
struct LocalFile {
    path: PathBuf,
    created_at: Instant,
}

#[derive(Clone)]
enum PrebufferState {
    Loading,
    Ready(Arc<PreparedPrefix>),
    Failed,
}

struct PreparedPrefix {
    bytes: Vec<u8>,
    total_size: u64,
    response_headers: HeaderMap,
}

#[derive(Clone)]
pub struct ProxyState {
    sessions: Arc<RwLock<HashMap<String, Session>>>,
    #[cfg(target_os = "linux")]
    local_files: Arc<RwLock<HashMap<String, LocalFile>>>,
    port: u16,
    #[cfg(target_os = "linux")]
    local_port: u16,
    client: reqwest::Client,
    hls: HlsState,
    audio: AudioCastState,
}

#[derive(Serialize)]
pub struct RegisterResult {
    pub session_id: String,
    pub url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterArgs {
    pub url: String,
    #[serde(default)]
    pub audio_url: Option<String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub fallback_urls: Vec<String>,
    #[serde(default)]
    pub fallback_headers: HashMap<String, HashMap<String, String>>,
    #[serde(default)]
    pub transcode: bool,
    #[serde(default)]
    pub remux_fmp4: bool,
    #[serde(default)]
    pub subtitle_tracks: Vec<RemuxSubtitleTrack>,
    #[serde(default)]
    pub prebuffer_bytes: Option<usize>,
    #[serde(default)]
    pub profile: Option<TranscodeProfile>,
    #[serde(default)]
    pub target_host: Option<String>,
    #[serde(default)]
    pub burn_sub_path: Option<String>,
    #[serde(default)]
    pub burn_sub_style: Option<String>,
}

impl ProxyState {
    pub fn placeholder() -> Self {
        ProxyState {
            sessions: Arc::new(RwLock::new(HashMap::new())),
            #[cfg(target_os = "linux")]
            local_files: Arc::new(RwLock::new(HashMap::new())),
            port: 0,
            #[cfg(target_os = "linux")]
            local_port: 0,
            client: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                // Providers are frequently on the LAN (NzbDAV, media servers) while
                // VPN and proxy tools export HTTP(S)_PROXY for the public internet.
                // Every other Argus HTTP client disables the environment proxy;
                // without this the relay fails for exactly those sources.
                .no_proxy()
                .build()
                .expect("proxy HTTP client"),
            hls: HlsState::new(),
            audio: AudioCastState::default(),
        }
    }

    pub async fn start() -> Result<Self, String> {
        let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], 0)))
            .await
            .map_err(|e| format!("bind failed: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("local_addr: {}", e))?
            .port();
        #[cfg(target_os = "linux")]
        let (local_listener, local_port) =
            match TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await {
                Ok(listener) => {
                    let port = listener
                        .local_addr()
                        .map_err(|e| format!("local media local_addr: {e}"))?
                        .port();
                    (Some(listener), port)
                }
                Err(error) => {
                    eprintln!("[stream-proxy] local media bind failed: {error}");
                    (None, 0)
                }
            };
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .pool_idle_timeout(std::time::Duration::from_secs(60))
            // See ProxyState::placeholder: a LAN provider must not be routed
            // through an environment proxy meant for public traffic.
            .no_proxy()
            .build()
            .map_err(|e| format!("client build: {}", e))?;
        let hls = HlsState::new();
        let state = ProxyState {
            sessions: Arc::new(RwLock::new(HashMap::new())),
            #[cfg(target_os = "linux")]
            local_files: Arc::new(RwLock::new(HashMap::new())),
            port,
            #[cfg(target_os = "linux")]
            local_port,
            client,
            hls: hls.clone(),
            audio: AudioCastState::default(),
        };
        let proxy_routes = Router::new()
            .route("/s/{id}", get(handle_stream).head(handle_stream))
            .route(
                "/swarm/{merkle_root}",
                get(handle_swarm_stream).head(handle_swarm_stream),
            )
            .route(
                "/p/{id}/{*path}",
                get(handle_playlist).head(handle_playlist),
            )
            .route(
                "/remux/{id}/{*path}",
                get(handle_remux_hls).head(handle_remux_hls),
            )
            .route("/health", get(handle_health).options(handle_cors_preflight))
            .route(
                "/api/proxy/register",
                post(handle_api_proxy_register).options(handle_cors_preflight),
            )
            .route(
                "/api/proxy/unregister",
                post(handle_api_proxy_unregister).options(handle_cors_preflight),
            )
            .with_state(state.clone());
        let app = proxy_routes.merge(crate::cast_hls::router(hls)).merge(state.audio.clone().router());
        #[cfg(target_os = "linux")]
        let local_media = Router::new()
            .route(
                "/trailer/{id}",
                get(handle_local_file).head(handle_local_file),
            )
            .with_state(state.clone());
        tokio::spawn(async move {
            if let Err(e) = axum::serve(listener, app).await {
                eprintln!("[stream-proxy] server error: {}", e);
            }
        });
        #[cfg(target_os = "linux")]
        if let Some(local_listener) = local_listener {
            tokio::spawn(async move {
                if let Err(e) = axum::serve(local_listener, local_media).await {
                    eprintln!("[stream-proxy] local media server error: {e}");
                }
            });
        }
        Ok(state)
    }

    #[cfg(target_os = "linux")]
    pub async fn register_local_file(&self, path: PathBuf) -> Result<String, String> {
        if self.local_port == 0 {
            return Err("local media server is unavailable".to_string());
        }
        let path = tokio::fs::canonicalize(path)
            .await
            .map_err(|e| format!("local media path: {e}"))?;
        let metadata = tokio::fs::metadata(&path)
            .await
            .map_err(|e| format!("local media metadata: {e}"))?;
        if !metadata.is_file() {
            return Err("local media path is not a file".to_string());
        }
        let size = metadata.len();
        let id = Uuid::new_v4().to_string();
        self.local_files.write().await.insert(
            id.clone(),
            LocalFile {
                path,
                created_at: Instant::now(),
            },
        );
        let url = format!("http://127.0.0.1:{}/trailer/{}.mp4", self.local_port, id);
        eprintln!("[stream-proxy] serving local trailer bytes={size} url={url}");
        Ok(url)
    }

    pub async fn register(&self, args: RegisterArgs) -> RegisterResult {
        let id = Uuid::new_v4().to_string();
        if args.remux_fmp4 && !args.transcode {
            if let Ok(remux) = start_fmp4_remux_session(&args).await {
                let session = Session {
                    url: args.url.clone(),
                    audio_url: args.audio_url.clone(),
                    base_url: None,
                    headers: args.headers,
                    fallback_urls: args.fallback_urls,
                    fallback_headers: args.fallback_headers,
                    transcode: false,
                    remux_fmp4: true,
                    remux: Some(remux),
                    profile: args.profile.unwrap_or_default(),
                    burn_sub: None,
                    prebuffer: None,
                    created_at: Instant::now(),
                    cast: None,
                    cancel: tokio_util::sync::CancellationToken::new(),
                    current_response: Default::default(),
                };
                self.sessions.write().await.insert(id.clone(), session);
                let url = format!("http://127.0.0.1:{}/remux/{}/master.m3u8", self.port, id);
                return RegisterResult {
                    session_id: id,
                    url,
                };
            }
        }
        if !args.transcode {
            if let Some((base, last_seg, query)) = split_playlist_url(&args.url) {
                let session = Session {
                    url: args.url.clone(),
                    audio_url: None,
                    base_url: Some(base),
                    headers: args.headers,
                    fallback_urls: args.fallback_urls,
                    fallback_headers: args.fallback_headers,
                    transcode: false,
                    remux_fmp4: false,
                    remux: None,
                    profile: args.profile.unwrap_or_default(),
                    burn_sub: None,
                    prebuffer: None,
                    created_at: Instant::now(),
                    cast: None,
                    cancel: tokio_util::sync::CancellationToken::new(),
                    current_response: Default::default(),
                };
                self.sessions.write().await.insert(id.clone(), session);
                let qs = query.map(|q| format!("?{}", q)).unwrap_or_default();
                let url = format!("http://127.0.0.1:{}/p/{}/{}{}", self.port, id, last_seg, qs);
                return RegisterResult {
                    session_id: id,
                    url,
                };
            }
        }
        let prebuffer = if !args.transcode {
            args.prebuffer_bytes
                .filter(|bytes| *bytes > 0)
                .map(|bytes| {
                    start_prebuffer(
                        self.client.clone(),
                        args.url.clone(),
                        args.headers.clone(),
                        bytes,
                    )
                })
        } else {
            None
        };
        let session = Session {
            url: args.url.clone(),
            audio_url: args.audio_url,
            base_url: None,
            headers: args.headers,
            fallback_urls: args.fallback_urls,
            fallback_headers: args.fallback_headers,
            transcode: args.transcode,
            remux_fmp4: false,
            remux: None,
            profile: args.profile.unwrap_or_default(),
            burn_sub: None,
            prebuffer,
            created_at: Instant::now(),
            cast: None,
            cancel: tokio_util::sync::CancellationToken::new(),
            current_response: Default::default(),
        };
        self.sessions.write().await.insert(id.clone(), session);
        let suffix = if args.transcode { ".ts" } else { "" };
        let url = format!("http://127.0.0.1:{}/s/{}{}", self.port, id, suffix);
        RegisterResult {
            session_id: id,
            url,
        }
    }

    pub async fn register_cast(&self, args: RegisterArgs) -> RegisterResult {
        let id = Uuid::new_v4().to_string();
        let host = args
            .target_host
            .as_deref()
            .and_then(reachable_ip_for)
            .or_else(lan_ip)
            .unwrap_or_else(|| "127.0.0.1".to_string());
        // Converted casts go through `register_cast_job`; a transcode requested here is served as
        // one MPEG-TS response.
        let burn_sub = args
            .burn_sub_path
            .clone()
            .map(|path| (path, args.burn_sub_style.clone().unwrap_or_default()));
        let playlist_parts = if args.transcode {
            None
        } else {
            split_playlist_url(&args.url)
        };
        if let Some((base, last_seg, query)) = playlist_parts {
            let session = Session {
                url: args.url.clone(),
                audio_url: None,
                base_url: Some(base),
                headers: args.headers,
                fallback_urls: args.fallback_urls,
                fallback_headers: args.fallback_headers,
                transcode: false,
                remux_fmp4: false,
                remux: None,
                profile: args.profile.unwrap_or_default(),
                burn_sub: None,
                prebuffer: None,
                created_at: Instant::now(),
                cast: None,
                cancel: tokio_util::sync::CancellationToken::new(),
                current_response: Default::default(),
            };
            self.sessions.write().await.insert(id.clone(), session);
            let qs = query.map(|q| format!("?{}", q)).unwrap_or_default();
            let url = format!("http://{}:{}/p/{}/{}{}", host, self.port, id, last_seg, qs);
            return RegisterResult {
                session_id: id,
                url,
            };
        }
        let session = Session {
            url: args.url.clone(),
            audio_url: args.audio_url,
            base_url: None,
            headers: args.headers,
            fallback_urls: args.fallback_urls,
            fallback_headers: args.fallback_headers,
            transcode: args.transcode,
            remux_fmp4: false,
            remux: None,
            profile: args.profile.unwrap_or_default(),
            burn_sub,
            prebuffer: None,
            created_at: Instant::now(),
            cast: None,
            cancel: tokio_util::sync::CancellationToken::new(),
            current_response: Default::default(),
        };
        self.sessions.write().await.insert(id.clone(), session);
        let suffix = if args.transcode { ".ts" } else { "" };
        let url = format!("http://{}:{}/s/{}{}", host, self.port, id, suffix);
        RegisterResult {
            session_id: id,
            url,
        }
    }

    pub async fn unregister(&self, session_id: &str) {
        if let Some(session) = self.sessions.write().await.remove(session_id) {
            session.cancel.cancel();
            if let Some(remux) = session.remux {
                stop_remux_session(remux).await;
            }
        }
    }

    /// Starts serving a cast conversion: an HLS event playlist, or one continuous MPEG-TS response
    /// for receivers (most DLNA TVs) that do not take HLS.
    pub async fn register_cast_job(&self, job: CastJob, target_host: &str, hls: bool) -> Result<RegisterResult, String> {
        let host = reachable_ip_for(target_host)
            .or_else(lan_ip)
            .unwrap_or_else(|| "127.0.0.1".to_string());
        if self.port == 0 {
            return Err("The cast server is not ready".into());
        }
        if hls {
            let id = self.hls.register_job(job).await?;
            let url = format!("http://{}:{}/cast/hls/{}/master.m3u8", host, self.port, id);
            eprintln!("[argus::proxy] cast HLS session: {url}");
            return Ok(RegisterResult { session_id: id, url });
        }
        let id = format!("ts-{}", Uuid::new_v4());
        let session = Session {
            url: job.url.clone(),
            audio_url: None,
            base_url: None,
            headers: job.headers.clone(),
            fallback_urls: Vec::new(),
            fallback_headers: HashMap::new(),
            transcode: true,
            remux_fmp4: false,
            remux: None,
            profile: TranscodeProfile::default(),
            burn_sub: None,
            prebuffer: None,
            created_at: Instant::now(),
            cast: Some(Arc::new(job)),
            cancel: tokio_util::sync::CancellationToken::new(),
            current_response: Default::default(),
        };
        self.sessions.write().await.insert(id.clone(), session);
        let url = format!("http://{}:{}/s/{}.ts", host, self.port, id);
        eprintln!("[argus::proxy] cast MPEG-TS session: {url}");
        Ok(RegisterResult { session_id: id, url })
    }

    pub(crate) async fn register_audio_cast(&self, input: AudioCastInput) -> Result<RegisterResult, String> {
        let host = reachable_ip_for(&input.target_host).or_else(lan_ip)
            .ok_or("No network route to the speaker")?;
        if self.port == 0 { return Err("Speaker audio server is not ready".into()); }
        let session_id = self.audio.register(input).await?;
        let url = format!("http://{host}:{}/cast/audio/{session_id}", self.port);
        Ok(RegisterResult { session_id, url })
    }

    pub(crate) async fn audio_cast_input(&self, id: &str) -> Option<AudioCastInput> {
        self.audio.input(id).await
    }

    pub async fn stop_hls_session(&self, session_id: &str) -> bool {
        if session_id.starts_with("audio-") { return self.audio.stop(session_id).await; }
        if session_id.starts_with("ts-") {
            let removed = self.sessions.write().await.remove(session_id);
            if let Some(session) = removed.as_ref() {
                session.cancel.cancel();
            }
            return removed.is_some();
        }
        self.hls.stop_session(session_id).await
    }

    pub async fn stop_all_hls(&self) -> usize {
        self.audio.stop_all().await;
        {
            let mut map = self.sessions.write().await;
            map.retain(|_, session| {
                if session.cast.is_some() {
                    session.cancel.cancel();
                    return false;
                }
                true
            });
        }
        self.hls.stop_all().await
    }

    /// Marks the active cast's stream as in use. Casting status is polled every second while a cast
    /// runs, so a receiver paused for longer than the idle limit keeps its stream.
    pub async fn keep_alive(&self, session_id: &str) {
        if !session_id.starts_with("ts-") && !session_id.starts_with("audio-") {
            self.hls.touch_session(session_id).await;
        }
    }

    pub async fn gc_idle(&self) -> usize {
        const HLS_IDLE: Duration = Duration::from_secs(5 * 60);
        let now = Instant::now();
        let mut stale_remux = Vec::new();
        let mut removed = {
            let mut map = self.sessions.write().await;
            let stale: Vec<String> = map
                .iter()
                .filter(|(_, s)| session_expired(s, now))
                .map(|(k, _)| k.clone())
                .collect();
            for k in &stale {
                // A response still streaming from it ends with it.
                if let Some(session) = map.remove(k) {
                    session.cancel.cancel();
                    if let Some(remux) = session.remux {
                        stale_remux.push(remux);
                    }
                }
            }
            stale.len()
        };
        for remux in stale_remux {
            stop_remux_session(remux).await;
        }
        #[cfg(target_os = "linux")]
        {
            let mut map = self.local_files.write().await;
            let before = map.len();
            map.retain(|_, file| now.duration_since(file.created_at) <= PROXY_MAX_AGE);
            removed += before - map.len();
        }
        removed += self.hls.evict_idle(HLS_IDLE).await;
        removed += self.audio.gc().await;
        removed
    }
}

const PROXY_MAX_AGE: Duration = Duration::from_secs(3 * 60 * 60);

/// A relayed stream expires after three hours. A cast conversion (MPEG-TS) does not: it lasts as
/// long as its cast, and stopping or replacing the cast removes it.
fn session_expired(session: &Session, now: Instant) -> bool {
    session.cast.is_none() && now.duration_since(session.created_at) > PROXY_MAX_AGE
}

pub(crate) fn shutdown(app: &tauri::AppHandle) {
    use tauri::Manager;

    let state = app.state::<ProxyState>().inner().clone();
    let _ = tauri::async_runtime::block_on(async move {
        tokio::time::timeout(
            std::time::Duration::from_millis(400),
            state.stop_all_hls(),
        )
        .await
    });
}

pub(crate) fn lan_ip() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    let addr = socket.local_addr().ok()?;
    let ip = addr.ip();
    if ip.is_unspecified() || ip.is_loopback() {
        return None;
    }
    Some(ip.to_string())
}

/// Find the local interface IP that the OS would use to reach `target_host`.
/// Used so the URL we hand a cast device is on the same subnet as the device,
/// not the Tailscale/VPN interface that `lan_ip()` might pick up.
pub(crate) fn reachable_ip_for(target_host: &str) -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect((target_host, 1u16)).ok()?;
    let addr = socket.local_addr().ok()?;
    let ip = addr.ip();
    if ip.is_unspecified() || ip.is_loopback() {
        return None;
    }
    Some(ip.to_string())
}

async fn handle_health() -> impl IntoResponse {
    (
        StatusCode::OK,
        [(
            HeaderName::from_static("access-control-allow-origin"),
            HeaderValue::from_static("*"),
        )],
        "ok",
    )
}

async fn handle_cors_preflight() -> impl IntoResponse {
    (
        StatusCode::NO_CONTENT,
        [
            (
                HeaderName::from_static("access-control-allow-origin"),
                HeaderValue::from_static("*"),
            ),
            (
                HeaderName::from_static("access-control-allow-methods"),
                HeaderValue::from_static("GET, HEAD, POST, OPTIONS"),
            ),
            (
                HeaderName::from_static("access-control-allow-headers"),
                HeaderValue::from_static("Content-Type, Range, If-Range"),
            ),
        ],
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UnregisterArgs {
    session_id: String,
}

async fn handle_api_proxy_register(
    State(state): State<ProxyState>,
    Json(args): Json<RegisterArgs>,
) -> impl IntoResponse {
    let result = state.register(args).await;
    (
        StatusCode::OK,
        [(
            HeaderName::from_static("access-control-allow-origin"),
            HeaderValue::from_static("*"),
        )],
        Json(serde_json::json!({
            "sessionId": result.session_id,
            "url": result.url,
        })),
    )
}

async fn handle_api_proxy_unregister(
    State(state): State<ProxyState>,
    Json(args): Json<UnregisterArgs>,
) -> impl IntoResponse {
    state.unregister(&args.session_id).await;
    (
        StatusCode::OK,
        [(
            HeaderName::from_static("access-control-allow-origin"),
            HeaderValue::from_static("*"),
        )],
        Json(serde_json::json!({ "ok": true })),
    )
}

#[cfg(target_os = "linux")]
async fn handle_local_file(
    State(state): State<ProxyState>,
    Path(id_with_ext): Path<String>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    let id = id_with_ext.trim_end_matches(".mp4");
    let path = {
        let files = state.local_files.read().await;
        match files.get(id) {
            Some(file) => file.path.clone(),
            None => return (StatusCode::NOT_FOUND, "trailer not found").into_response(),
        }
    };
    let mut file = match tokio::fs::File::open(&path).await {
        Ok(file) => file,
        Err(_) => return (StatusCode::NOT_FOUND, "trailer file missing").into_response(),
    };
    let len = match file.metadata().await {
        Ok(metadata) => metadata.len(),
        Err(error) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("trailer metadata: {error}"),
            )
                .into_response();
        }
    };
    let requested_range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let (status, start, end) = match requested_range {
        Some(raw) => match parse_file_range(raw, len) {
            Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, end),
            None => {
                let mut response =
                    (StatusCode::RANGE_NOT_SATISFIABLE, Body::empty()).into_response();
                response.headers_mut().insert(
                    header::CONTENT_RANGE,
                    HeaderValue::from_str(&format!("bytes */{len}")).unwrap(),
                );
                return response;
            }
        },
        None => (StatusCode::OK, 0, len),
    };
    if start > 0 && file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, "trailer seek failed").into_response();
    }
    let content_len = end - start;
    let mut response_headers = HeaderMap::new();
    response_headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    response_headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("video/mp4"));
    response_headers.insert(
        header::CONTENT_LENGTH,
        HeaderValue::from_str(&content_len.to_string()).unwrap(),
    );
    response_headers.insert(
        header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    response_headers.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges"),
    );
    if status == StatusCode::PARTIAL_CONTENT {
        response_headers.insert(
            header::CONTENT_RANGE,
            HeaderValue::from_str(&format!("bytes {}-{}/{len}", start, end - 1)).unwrap(),
        );
    }
    if method == Method::HEAD {
        return (status, response_headers, Body::empty()).into_response();
    }
    let stream = tokio_util::io::ReaderStream::with_capacity(file.take(content_len), 64 * 1024);
    (status, response_headers, Body::from_stream(stream)).into_response()
}

fn parse_file_range(raw: &str, len: u64) -> Option<(u64, u64)> {
    if len == 0 {
        return None;
    }
    let spec = raw.trim().strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None;
    }
    let (start, end) = spec.split_once('-')?;
    if start.trim().is_empty() {
        let suffix = end.trim().parse::<u64>().ok()?.min(len);
        if suffix == 0 {
            return None;
        }
        return Some((len - suffix, len));
    }
    let start = start.trim().parse::<u64>().ok()?;
    if start >= len {
        return None;
    }
    let end = if end.trim().is_empty() {
        len
    } else {
        end.trim().parse::<u64>().ok()?.saturating_add(1).min(len)
    };
    (end > start).then_some((start, end))
}

fn split_playlist_url(url: &str) -> Option<(String, String, Option<String>)> {
    let (path_part, query) = match url.split_once('?') {
        Some((p, q)) => (p, Some(q.to_string())),
        None => (url, None),
    };
    let scheme_end = path_part.find("://")? + 3;
    let host_end = scheme_end + path_part[scheme_end..].find('/')?;
    let last_slash = path_part[host_end..].rfind('/').map(|i| i + host_end)?;
    let last_seg = &path_part[last_slash + 1..];
    if !last_seg.to_lowercase().ends_with(".m3u8") {
        return None;
    }
    let base = path_part[..last_slash].to_string();
    Some((base, last_seg.to_string(), query))
}

/** A manifest is a few kB, and only a text answer is ever buffered. */
const MANIFEST_PROBE_MAX: usize = 4 * 1024 * 1024;

/** Where a url's references are relative to, and the segment it names. Unlike [split_playlist_url]
 * this asks nothing of that segment: it is only used on an answer already known to be a manifest. */
fn playlist_parts(url: &str) -> Option<(String, String, Option<String>)> {
    let (path_part, query) = match url.split_once('?') {
        Some((p, q)) => (p, Some(q.to_string())),
        None => (url, None),
    };
    let scheme_end = path_part.find("://")? + 3;
    let host_end = scheme_end + path_part[scheme_end..].find('/')?;
    let last_slash = path_part[host_end..].rfind('/').map(|i| i + host_end)?;
    let last_seg = &path_part[last_slash + 1..];
    if last_seg.is_empty() {
        return None;
    }
    Some((path_part[..last_slash].to_string(), last_seg.to_string(), query))
}

/** True when a request names the manifest itself rather than something it refers to.
 *
 * A manifest whose url does not end in `.m3u8` is still served through the playlist route, and a
 * playlist is only read as HLS when its url or its content type says so. Everything else the
 * manifest names is left alone: segments are not manifests. */
fn names_the_manifest(session_url: &str, rest: &str) -> bool {
    playlist_parts(session_url)
        .map(|(_, last, _)| last == rest)
        .unwrap_or(false)
}

/** Serves a manifest from the playlist route when its url did not say it was one.
 *
 * Such a session was registered as a plain stream, and served as it stands its references resolve
 * against this proxy rather than the upstream, so playback stops at the first entry. */
async fn manifest_route(
    state: &ProxyState,
    session: &Session,
    id: &str,
    response: Response,
) -> Response {
    let Some((base, last, query)) = playlist_parts(&session.url) else {
        return response;
    };
    let qs = query.map(|q| format!("?{}", q)).unwrap_or_default();
    let route = || Redirect::temporary(&format!("/p/{}/{}{}", id, last, qs)).into_response();

    // Known to be a manifest already, so send it on rather than hand back the raw body.
    if session.base_url.is_some() {
        return route();
    }
    if response.status() != StatusCode::OK {
        return response;
    }
    let kind = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    let declared = kind.contains("mpegurl");
    if !declared && !kind.starts_with("text/plain") {
        return response;
    }

    let (mut parts, body) = response.into_parts();
    let stated = parts
        .headers
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<usize>().ok());
    if stated.map(|n| n > MANIFEST_PROBE_MAX).unwrap_or(false) {
        return Response::from_parts(parts, body);
    }
    let bytes = match to_bytes(body, MANIFEST_PROBE_MAX).await {
        Ok(bytes) => bytes,
        Err(_) => return (StatusCode::BAD_GATEWAY, "answer could not be read").into_response(),
    };
    // A manifest and an ordinary text answer both arrive as `text/plain`; the first line tells.
    if !declared {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]);
        if !head.trim_start().starts_with("#EXTM3U") {
            // The read bytes are the body, so the stated length is replaced: it came from an
            // upstream that may have been compressed, and this is the decoded length.
            if let Ok(len) = HeaderValue::from_str(&bytes.len().to_string()) {
                parts.headers.insert("content-length", len);
            }
            return Response::from_parts(parts, Body::from(bytes));
        }
    }

    // Give the session the base its references are relative to, then send the client there.
    if let Some(held) = state.sessions.write().await.get_mut(id) {
        held.base_url = Some(base);
    }
    route()
}

fn guess_ct_from_url(url: &str) -> &'static str {
    let lower = url.split('?').next().unwrap_or(url).to_lowercase();
    if lower.ends_with(".mp4") || lower.ends_with(".m4v") {
        return "video/mp4";
    }
    if lower.ends_with(".mkv") {
        return "video/x-matroska";
    }
    if lower.ends_with(".webm") {
        return "video/webm";
    }
    if lower.ends_with(".m3u8") {
        return "application/vnd.apple.mpegurl";
    }
    if lower.ends_with(".mpd") {
        return "application/dash+xml";
    }
    if lower.ends_with(".ts") {
        return "video/mp2t";
    }
    "video/mp4"
}

const PREBUFFER_MIN_BYTES: usize = 256 * 1024;
const PREBUFFER_MAX_BYTES: usize = 2 * 1024 * 1024;
const PREBUFFER_TIMEOUT: Duration = Duration::from_millis(2500);

fn start_prebuffer(
    client: reqwest::Client,
    url: String,
    headers: HashMap<String, String>,
    requested_bytes: usize,
) -> watch::Receiver<PrebufferState> {
    let (tx, rx) = watch::channel(PrebufferState::Loading);
    let byte_limit = requested_bytes.clamp(PREBUFFER_MIN_BYTES, PREBUFFER_MAX_BYTES);
    tokio::spawn(async move {
        let state = match fetch_prebuffer_prefix(client, &url, &headers, byte_limit).await {
            Ok(prefix) => {
                eprintln!(
                    "[argus::proxy] playback prefix ready bytes={} total={}",
                    prefix.bytes.len(),
                    prefix.total_size
                );
                PrebufferState::Ready(Arc::new(prefix))
            }
            Err(reason) => {
                eprintln!("[argus::proxy] playback prefix unavailable reason={reason}");
                PrebufferState::Failed
            }
        };
        tx.send_replace(state);
    });
    rx
}

async fn fetch_prebuffer_prefix(
    client: reqwest::Client,
    url: &str,
    headers: &HashMap<String, String>,
    byte_limit: usize,
) -> Result<PreparedPrefix, &'static str> {
    let mut req = client
        .get(url)
        .timeout(PREBUFFER_TIMEOUT)
        .header("range", format!("bytes=0-{}", byte_limit - 1));
    for (key, value) in headers {
        if key.eq_ignore_ascii_case("accept-encoding") || key.eq_ignore_ascii_case("range") {
            continue;
        }
        req = req.header(key, value);
    }
    let upstream = crate::http_redirect::send_get_playback(&client, req, url).await?;
    let status = upstream.status();
    if status != StatusCode::PARTIAL_CONTENT {
        return Err("range");
    }
    let total_size = upstream
        .headers()
        .get("content-range")
        .and_then(|value| value.to_str().ok())
        .and_then(content_range_total)
        .ok_or("size")?;
    if total_size == 0 {
        return Err("empty");
    }

    let mut response_headers = HeaderMap::new();
    for name in ["content-type", "etag", "last-modified", "cache-control"] {
        if let Some(value) = upstream.headers().get(name) {
            if let (Ok(name), Ok(value)) = (
                HeaderName::try_from(name),
                HeaderValue::from_bytes(value.as_bytes()),
            ) {
                response_headers.insert(name, value);
            }
        }
    }

    let total_capacity = usize::try_from(total_size).unwrap_or(usize::MAX);
    let mut bytes = Vec::with_capacity(byte_limit.min(total_capacity));
    let mut stream = upstream.bytes_stream();
    while bytes.len() < byte_limit {
        let Some(chunk) = stream.next().await else {
            break;
        };
        let chunk = chunk.map_err(|_| "body")?;
        let remaining = byte_limit - bytes.len();
        bytes.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
    }
    if bytes.is_empty() {
        return Err("empty");
    }
    Ok(PreparedPrefix {
        bytes,
        total_size,
        response_headers,
    })
}

fn content_range_total(value: &str) -> Option<u64> {
    let range = value.trim().strip_prefix("bytes ")?;
    let (bounds, total) = range.split_once('/')?;
    let (start, _) = bounds.split_once('-')?;
    if start != "0" {
        return None;
    }
    total.parse::<u64>().ok()
}

fn requested_prefix_len(headers: &HeaderMap, available: usize, total_size: u64) -> Option<usize> {
    let value = headers.get("range")?.to_str().ok()?.trim();
    let value = value.strip_prefix("bytes=")?;
    if value.contains(',') {
        return None;
    }
    let (start, end) = value.split_once('-')?;
    if start != "0" {
        return None;
    }
    let requested = if end.is_empty() {
        available
    } else {
        end.parse::<usize>().ok()?.saturating_add(1)
    };
    let representation_len = usize::try_from(total_size).unwrap_or(usize::MAX);
    let requested = requested.min(representation_len);
    (requested > 0 && requested <= available).then_some(requested)
}

fn prepared_prefix_response(session: &Session, headers: &HeaderMap) -> Option<Response> {
    let receiver = session.prebuffer.as_ref()?;
    // Prebuffering is an opportunistic fast path. The real player request must
    // never wait for it: if the prefix is not already complete, immediately
    // forward upstream below and let mpv own startup.
    let prepared = match receiver.borrow().clone() {
        PrebufferState::Ready(prefix) => prefix,
        PrebufferState::Loading | PrebufferState::Failed => return None,
    };
    let len = requested_prefix_len(headers, prepared.bytes.len(), prepared.total_size)?;
    let mut response_headers = prepared.response_headers.clone();
    response_headers.insert(
        HeaderName::from_static("content-length"),
        HeaderValue::from_str(&len.to_string()).ok()?,
    );
    response_headers.insert(
        HeaderName::from_static("content-range"),
        HeaderValue::from_str(&format!("bytes 0-{}/{}", len - 1, prepared.total_size)).ok()?,
    );
    response_headers.insert(
        HeaderName::from_static("accept-ranges"),
        HeaderValue::from_static("bytes"),
    );
    response_headers.insert(
        HeaderName::from_static("access-control-allow-origin"),
        HeaderValue::from_static("*"),
    );
    response_headers.insert(
        HeaderName::from_static("access-control-expose-headers"),
        HeaderValue::from_static("Content-Length, Content-Range"),
    );
    let mut response = Response::builder().status(StatusCode::PARTIAL_CONTENT);
    if let Some(out_headers) = response.headers_mut() {
        out_headers.extend(response_headers);
    }
    response
        .body(Body::from(prepared.bytes[..len].to_vec()))
        .ok()
}

/// Makes `token` the one response converting a cast stream and ends the previous one. A TV that
/// asks for the stream again (after a probe, a stall or its own retry) must not leave the earlier
/// conversion running: two FFmpeg processes would share the GPU encoder and the disk for nothing.
fn take_over_response(
    current: &std::sync::Mutex<Option<tokio_util::sync::CancellationToken>>,
    token: tokio_util::sync::CancellationToken,
) {
    let previous = current.lock().ok().and_then(|mut slot| slot.replace(token));
    if let Some(previous) = previous {
        previous.cancel();
    }
}

/// One continuous MPEG-TS response converted on the fly. A HEAD request (receivers probe before
/// they play) is answered without starting FFmpeg.
async fn serve_cast_ts(
    job: Arc<CastJob>,
    cancel: tokio_util::sync::CancellationToken,
    current: Arc<std::sync::Mutex<Option<tokio_util::sync::CancellationToken>>>,
    head: bool,
) -> Response {
    let mut headers = HeaderMap::new();
    headers.insert("content-type", HeaderValue::from_static("video/mp2t"));
    headers.insert("cache-control", HeaderValue::from_static("no-cache"));
    headers.insert("transferMode.dlna.org", HeaderValue::from_static("Streaming"));
    headers.insert(
        "contentFeatures.dlna.org",
        HeaderValue::from_static("DLNA.ORG_OP=00;DLNA.ORG_CI=1;DLNA.ORG_FLAGS=01700000000000000000000000000000"),
    );
    headers.insert("access-control-allow-origin", HeaderValue::from_static("*"));
    if head {
        return (StatusCode::OK, headers, Body::empty()).into_response();
    }
    let Some(ffmpeg) = crate::transcode::locate_ffmpeg() else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "ffmpeg not found").into_response();
    };
    // Ends with the cast (the session token) or with the next request for this stream.
    let response = cancel.child_token();
    take_over_response(&current, response.clone());
    let caps = crate::cast_transcode::caps().await;
    let mut cmd = tokio::process::Command::new(&ffmpeg);
    // The receiver's reading paces the conversion through the pipe, so no read-rate limit.
    cmd.args(job.input_args(false, &caps))
        .args(&job.plan.output)
        .args(["-f", "mpegts", "-mpegts_flags", "+resend_headers+initial_discontinuity", "-muxdelay", "0", "pipe:1"]);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    cmd.kill_on_drop(true)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    crate::proc_guard::configure_command(&mut cmd);
    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(error) => {
            return (StatusCode::INTERNAL_SERVER_ERROR, format!("ffmpeg spawn failed: {error}")).into_response();
        }
    };
    crate::proc_guard::adopt(&child);
    eprintln!(
        "[argus::proxy] cast MPEG-TS started seek={:.1} video={} audio={}",
        job.seek_sec, job.plan.summary.video, job.plan.summary.audio
    );
    if let Some(stderr) = child.stderr.take() {
        crate::cast_hls::watch_stderr(stderr, job.stats.clone(), "cast-ts");
    }
    let Some(stdout) = child.stdout.take() else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "ffmpeg stdout missing").into_response();
    };
    // The stream owns the child: when the receiver disconnects or the cast is stopped, dropping the
    // body kills FFmpeg.
    let body = tokio_util::io::ReaderStream::with_capacity(stdout, 64 * 1024)
        .map(move |chunk| {
            let _owned = &child;
            chunk
        })
        .take_until(response.cancelled_owned());
    (StatusCode::OK, headers, Body::from_stream(body)).into_response()
}

async fn handle_stream(
    State(state): State<ProxyState>,
    Path(id_with_ext): Path<String>,
    method: axum::http::Method,
    headers: HeaderMap,
) -> Response {
    let id = id_with_ext.trim_end_matches(".ts").to_string();
    let ua = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(no-ua)");
    let range = headers
        .get("range")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(no-range)");
    eprintln!("[argus::proxy] req id={id} ua={ua} range={range}");
    let session = {
        let map = state.sessions.read().await;
        match map.get(&id) {
            Some(s) => s.clone(),
            None => {
                return (StatusCode::NOT_FOUND, "session not found").into_response();
            }
        }
    };

    if let Some(job) = session.cast.clone() {
        return serve_cast_ts(job, session.cancel.clone(), session.current_response.clone(), method == axum::http::Method::HEAD).await;
    }

    if session.transcode {
        return handle_transcode(
            &session.url,
            session.audio_url.as_deref(),
            &session.headers,
            &session.profile,
            session.burn_sub.as_ref(),
        )
        .await;
    }

    if let Some(response) = prepared_prefix_response(&session, &headers) {
        eprintln!("[argus::proxy] served playback prefix id={id}");
        return response;
    }

    let response = forward_upstream(&state, &session, &session.url, &headers, false).await;
    manifest_route(&state, &session, &id, response).await
}

async fn handle_playlist(
    State(state): State<ProxyState>,
    Path((id, rest)): Path<(String, String)>,
    headers: HeaderMap,
    uri: axum::http::Uri,
) -> Response {
    let ua = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(no-ua)");
    let range = headers
        .get("range")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(no-range)");
    eprintln!("[argus::proxy] playlist req id={id} path={rest} ua={ua} range={range}");
    let session = {
        let map = state.sessions.read().await;
        match map.get(&id) {
            Some(s) => s.clone(),
            None => return (StatusCode::NOT_FOUND, "session not found").into_response(),
        }
    };
    let base = match session.base_url.as_deref() {
        Some(b) => b,
        None => return (StatusCode::NOT_FOUND, "not a playlist session").into_response(),
    };
    let qs = uri.query().map(|q| format!("?{}", q)).unwrap_or_default();
    let upstream_url = format!("{}/{}{}", base, rest, qs);
    let is_manifest = names_the_manifest(&session.url, &rest);
    forward_upstream(&state, &session, &upstream_url, &headers, is_manifest).await
}

async fn start_fmp4_remux_session(args: &RegisterArgs) -> Result<Arc<RemuxSession>, String> {
    let ffmpeg = crate::transcode::locate_ffmpeg().ok_or_else(|| "ffmpeg not found".to_string())?;
    let id = Uuid::new_v4().to_string();
    let temp_dir = std::env::temp_dir().join(format!("argus-remux-{id}"));
    std::fs::create_dir_all(&temp_dir).map_err(|e| format!("remux mkdir: {e}"))?;

    let mut cmd = tokio::process::Command::new(&ffmpeg);
    cmd.arg("-hide_banner").arg("-loglevel").arg("error");
    if crate::cast_transcode::is_http(&args.url) {
        cmd.args(["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_on_network_error", "1"]);
    }
    if let Some((_, ua)) = args.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("user-agent")) {
        if !ua.contains(['\r', '\n']) {
            cmd.arg("-user_agent").arg(ua);
        }
    }
    let mut header_blob = String::new();
    for (k, v) in &args.headers {
        if k.eq_ignore_ascii_case("user-agent") || k.contains(['\r', '\n']) || v.contains(['\r', '\n']) {
            continue;
        }
        header_blob.push_str(&format!("{k}: {v}\r\n"));
    }
    if !header_blob.is_empty() {
        cmd.arg("-headers").arg(header_blob);
    }
    cmd.arg("-i").arg(&args.url);
    let has_audio_group = args.audio_url.as_deref().is_some_and(|u| !u.trim().is_empty());
    if let Some(audio_url) = args.audio_url.as_deref().filter(|u| !u.trim().is_empty()) {
        cmd.arg("-i").arg(audio_url);
        cmd.args(["-map", "0:v:0?", "-map", "1:a:0?"]);
    } else {
        cmd.args(["-map", "0:v:0?", "-map", "0:a:0?"]);
    }
    // Zero-reencode copy into fMP4 HLS Event segments with EXT-X-MAP init.mp4.
    cmd.args([
        "-c:v", "copy",
        "-c:a", "copy",
        "-hls_time", "4",
        "-hls_segment_type", "fmp4",
        "-hls_fmp4_init_filename", "init.mp4",
        "-hls_playlist_type", "event",
        "-hls_list_size", "0",
        "-hls_flags", "independent_segments+temp_file",
        "-hls_segment_filename", "seg%05d.m4s",
        "-f", "hls",
        "video.m3u8",
    ]);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    cmd.current_dir(&temp_dir)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());
    crate::proc_guard::configure_command(&mut cmd);
    let child = cmd.spawn().map_err(|e| {
        let _ = std::fs::remove_dir_all(&temp_dir);
        format!("remux ffmpeg spawn: {e}")
    })?;
    crate::proc_guard::adopt(&child);

    // Keep ASS/PGS on libmpv; only expose WebVTT/SRT tracks as HLS #EXT-X-MEDIA subtitles.
    let webvtt_tracks: Vec<RemuxSubtitleTrack> = args
        .subtitle_tracks
        .iter()
        .filter(|t| {
            let fmt = t.format.as_deref().unwrap_or("").to_ascii_lowercase();
            let lower_url = t.url.to_ascii_lowercase();
            !matches!(fmt.as_str(), "ass" | "ssa" | "pgs" | "sup")
                && !lower_url.ends_with(".ass")
                && !lower_url.ends_with(".ssa")
                && !lower_url.ends_with(".sup")
        })
        .cloned()
        .collect();

    Ok(Arc::new(RemuxSession {
        temp_dir,
        process: Arc::new(tokio::sync::Mutex::new(Some(child))),
        has_audio_group,
        webvtt_tracks,
        last_access: Arc::new(std::sync::Mutex::new(Instant::now())),
    }))
}

async fn stop_remux_session(remux: Arc<RemuxSession>) {
    if let Some(mut child) = remux.process.lock().await.take() {
        let _ = child.start_kill();
        let _ = child.wait().await;
    }
    let _ = tokio::fs::remove_dir_all(&remux.temp_dir).await;
}

fn build_remux_master_playlist(remux: &RemuxSession) -> String {
    let mut out = String::from("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n");
    let mut audio_attr = String::new();
    if remux.has_audio_group {
        out.push_str("#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\",NAME=\"Primary\",DEFAULT=YES,AUTOSELECT=YES,URI=\"video.m3u8\"\n");
        audio_attr = ",AUDIO=\"audio\"".to_string();
    }
    let mut sub_attr = String::new();
    if !remux.webvtt_tracks.is_empty() {
        sub_attr = ",SUBTITLES=\"subs\"".to_string();
        for (idx, track) in remux.webvtt_tracks.iter().enumerate() {
            let lang = track.lang.as_deref().unwrap_or("und");
            let name = track.label.as_deref().unwrap_or(lang);
            let default_str = if idx == 0 { "YES" } else { "NO" };
            out.push_str(&format!(
                "#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"subs\",NAME=\"{name}\",LANGUAGE=\"{lang}\",DEFAULT={default_str},AUTOSELECT={default_str},URI=\"subs/{idx}.m3u8\"\n"
            ));
        }
    }
    out.push_str(&format!(
        "#EXT-X-STREAM-INF:BANDWIDTH=8000000{audio_attr}{sub_attr}\nvideo.m3u8\n"
    ));
    out
}

async fn handle_remux_hls(
    State(state): State<ProxyState>,
    Path((id, rest)): Path<(String, String)>,
    method: axum::http::Method,
) -> Response {
    let remux = {
        let map = state.sessions.read().await;
        match map.get(&id).and_then(|s| s.remux.clone()) {
            Some(r) => r,
            None => return (StatusCode::NOT_FOUND, "remux session not found").into_response(),
        }
    };
    if let Ok(mut t) = remux.last_access.lock() {
        *t = Instant::now();
    }
    if rest == "master.m3u8" {
        let body = build_remux_master_playlist(&remux);
        return (
            StatusCode::OK,
            [
                ("content-type", "application/vnd.apple.mpegurl"),
                ("cache-control", "no-cache"),
                ("access-control-allow-origin", "*"),
            ],
            body,
        )
            .into_response();
    }
    if let Some(sub_rest) = rest.strip_prefix("subs/") {
        if let Some(idx_str) = sub_rest.strip_suffix(".m3u8") {
            if let Ok(idx) = idx_str.parse::<usize>() {
                if let Some(track) = remux.webvtt_tracks.get(idx) {
                    let playlist = format!(
                        "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:36000\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:36000.0,\n{}\n#EXT-X-ENDLIST\n",
                        track.url
                    );
                    return (
                        StatusCode::OK,
                        [
                            ("content-type", "application/vnd.apple.mpegurl"),
                            ("cache-control", "no-cache"),
                            ("access-control-allow-origin", "*"),
                        ],
                        playlist,
                    )
                        .into_response();
                }
            }
        }
        return (StatusCode::NOT_FOUND, "subtitle track not found").into_response();
    }
    if rest.contains("..") || rest.contains('/') || rest.contains('\\') {
        return (StatusCode::BAD_REQUEST, "invalid remux path").into_response();
    }
    let file_path = remux.temp_dir.join(&rest);
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if let Ok(bytes) = tokio::fs::read(&file_path).await {
            if !rest.ends_with(".m3u8") || bytes.windows(7).any(|w| w == b"#EXTINF") {
                let ct = if rest.ends_with(".m3u8") {
                    "application/vnd.apple.mpegurl"
                } else {
                    "video/mp4"
                };
                let mut hdrs = HeaderMap::new();
                hdrs.insert(HeaderName::from_static("content-type"), HeaderValue::from_static(ct));
                hdrs.insert(HeaderName::from_static("access-control-allow-origin"), HeaderValue::from_static("*"));
                hdrs.insert(HeaderName::from_static("accept-ranges"), HeaderValue::from_static("bytes"));
                if method == axum::http::Method::HEAD {
                    return (StatusCode::OK, hdrs, Body::empty()).into_response();
                }
                return (StatusCode::OK, hdrs, Body::from(bytes)).into_response();
            }
        }
        if Instant::now() >= deadline {
            return (StatusCode::SERVICE_UNAVAILABLE, "remux output not ready").into_response();
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
}

fn build_upstream_request(
    client: &reqwest::Client,
    target_url: &str,
    base_headers: &HashMap<String, String>,
    override_headers: Option<&HashMap<String, String>>,
    incoming_headers: &HeaderMap,
) -> reqwest::RequestBuilder {
    let mut merged = base_headers.clone();
    if let Some(overrides) = override_headers {
        for (k, v) in overrides {
            merged.insert(k.clone(), v.clone());
        }
    }
    let mut req = client.get(target_url);
    let merged_keys: std::collections::HashSet<String> =
        merged.keys().map(|k| k.to_lowercase()).collect();
    // NOTE: do NOT forward `accept-encoding` — reqwest manages compression
    // itself and rejects manual setting of this header.
    for forward in [
        "range",
        "accept",
        "user-agent",
        "referer",
        "origin",
        "if-range",
        "if-none-match",
        "if-modified-since",
    ] {
        if merged_keys.contains(forward) {
            continue;
        }
        if let Some(val) = incoming_headers.get(forward) {
            req = req.header(forward, val);
        }
    }
    for (k, v) in &merged {
        if k.to_lowercase() == "accept-encoding" {
            continue;
        }
        req = req.header(k, v);
    }
    req
}

fn should_failover_status(status: reqwest::StatusCode) -> bool {
    matches!(status.as_u16(), 403 | 404 | 410 | 429) || status.is_server_error()
}

async fn forward_upstream(
    state: &ProxyState,
    session: &Session,
    upstream_url: &str,
    headers: &HeaderMap,
    is_manifest: bool,
) -> Response {
    let primary_req = build_upstream_request(&state.client, upstream_url, &session.headers, None, headers);
    let mut active_url = upstream_url.to_string();
    let mut upstream_result = crate::http_redirect::send_get_playback(&state.client, primary_req, &session.url).await;

    let needs_failover = match &upstream_result {
        Err(_) => true,
        Ok(resp) => should_failover_status(resp.status()),
    };
    if needs_failover && !is_manifest && !session.fallback_urls.is_empty() {
        for fallback in &session.fallback_urls {
            let fb_headers = session.fallback_headers.get(fallback);
            let fb_req = build_upstream_request(&state.client, fallback, &session.headers, fb_headers, headers);
            match crate::http_redirect::send_get_playback(&state.client, fb_req, fallback).await {
                Ok(resp) if !should_failover_status(resp.status()) => {
                    eprintln!("[argus::proxy] mid-stream failover stitched mirror={}", fallback);
                    active_url = fallback.clone();
                    upstream_result = Ok(resp);
                    break;
                }
                Ok(resp) => {
                    eprintln!("[argus::proxy] fallback mirror {} returned {}", fallback, resp.status());
                }
                Err(err) => {
                    eprintln!("[argus::proxy] fallback mirror {} failed: {}", fallback, err);
                }
            }
        }
    }

    let upstream = match upstream_result {
        Ok(r) => r,
        Err(e) => {
            return (StatusCode::BAD_GATEWAY, format!("upstream error: {}", e)).into_response();
        }
    };
    let upstream_url = active_url.as_str();

    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let upstream_ct = upstream
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(none)")
        .to_string();
    let upstream_cr = upstream
        .headers()
        .get("content-range")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(none)")
        .to_string();
    let upstream_cl = upstream
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("(none)")
        .to_string();
    eprintln!(
        "[argus::proxy] upstream status={} ct={} content-range={} content-length={}",
        status, upstream_ct, upstream_cr, upstream_cl
    );
    let mut response_headers = HeaderMap::new();
    for forward in [
        "content-type",
        "content-length",
        "content-range",
        "accept-ranges",
        "etag",
        "last-modified",
        "cache-control",
    ] {
        if let Some(val) = upstream.headers().get(forward) {
            if let (Ok(name), Ok(value)) = (
                HeaderName::try_from(forward),
                HeaderValue::from_bytes(val.as_bytes()),
            ) {
                response_headers.insert(name, value);
            }
        }
    }
    // Cast receivers reject `application/octet-stream` for video — force-set
    // a reasonable video MIME if the upstream is unhelpful. The URL extension
    // is the best hint we have.
    let needs_ct_override = response_headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|ct| ct.starts_with("application/octet-stream") || ct.starts_with("binary/"))
        .unwrap_or(true);
    if needs_ct_override {
        let ct = guess_ct_from_url(upstream_url);
        if let Ok(value) = HeaderValue::from_str(ct) {
            response_headers.insert(HeaderName::from_static("content-type"), value);
            eprintln!("[argus::proxy] forced content-type={ct} (upstream was {upstream_ct})");
        }
    }
    if response_headers.get("accept-ranges").is_none() {
        response_headers.insert(
            HeaderName::from_static("accept-ranges"),
            HeaderValue::from_static("bytes"),
        );
    }
    response_headers.insert(
        HeaderName::from_static("access-control-allow-origin"),
        HeaderValue::from_static("*"),
    );
    response_headers.insert(
        HeaderName::from_static("access-control-allow-headers"),
        HeaderValue::from_static("Content-Type, Accept-Encoding, Range"),
    );
    response_headers.insert(
        HeaderName::from_static("access-control-expose-headers"),
        HeaderValue::from_static("Content-Length, Content-Range"),
    );

    let body_ct = response_headers
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    let is_m3u8 = is_manifest
        || body_ct.contains("mpegurl")
        || upstream_url
            .split('?')
            .next()
            .unwrap_or("")
            .to_lowercase()
            .ends_with(".m3u8");

    if is_m3u8 {
        response_headers.insert(
            HeaderName::from_static("cache-control"),
            HeaderValue::from_static("no-cache"),
        );
        response_headers.insert(
            HeaderName::from_static("content-type"),
            HeaderValue::from_static("application/x-mpegURL"),
        );
        let original = match upstream.bytes().await {
            Ok(b) => b,
            Err(e) => {
                return (StatusCode::BAD_GATEWAY, format!("body read: {}", e)).into_response();
            }
        };
        let rewritten = inject_hls_codecs(std::str::from_utf8(&original).unwrap_or(""));
        let bytes = rewritten.into_bytes();
        response_headers.remove("content-length");
        response_headers.insert(
            HeaderName::from_static("content-length"),
            HeaderValue::from_str(&bytes.len().to_string()).unwrap(),
        );
        let mut resp = Response::builder().status(status);
        if let Some(h) = resp.headers_mut() {
            h.extend(response_headers);
        }
        return resp.body(Body::from(bytes)).unwrap_or_else(|_| {
            (StatusCode::INTERNAL_SERVER_ERROR, "response build failed").into_response()
        });
    }

    let stream = upstream.bytes_stream();
    let body = Body::from_stream(stream);
    let mut resp = Response::builder().status(status);
    if let Some(h) = resp.headers_mut() {
        h.extend(response_headers);
    }
    resp.body(body).unwrap_or_else(|_| {
        (StatusCode::INTERNAL_SERVER_ERROR, "response build failed").into_response()
    })
}

fn inject_hls_codecs(body: &str) -> String {
    const CODECS: &str = "avc1.640029,mp4a.40.2";
    let needs_fmp4_map = body.contains(".m4s") && !body.contains("#EXT-X-MAP");
    let mut map_inserted = false;
    let mut out = String::with_capacity(body.len() + 96);
    for line in body.split_inclusive('\n') {
        if line.starts_with("#EXT-X-STREAM-INF:") && !line.contains("CODECS=") {
            let (tag, rest) = line.split_at("#EXT-X-STREAM-INF:".len());
            out.push_str(tag);
            out.push_str("CODECS=\"");
            out.push_str(CODECS);
            out.push_str("\",");
            out.push_str(rest);
        } else {
            if needs_fmp4_map && !map_inserted && line.starts_with("#EXTINF:") {
                out.push_str("#EXT-X-MAP:URI=\"init.mp4\"\n");
                map_inserted = true;
            }
            out.push_str(line);
        }
    }
    out
}

#[tauri::command]
pub async fn proxy_register(
    args: RegisterArgs,
    state: tauri::State<'_, ProxyState>,
) -> Result<RegisterResult, String> {
    Ok(state.register(args).await)
}

#[tauri::command]
pub async fn proxy_unregister(
    session_id: String,
    state: tauri::State<'_, ProxyState>,
) -> Result<(), String> {
    state.unregister(&session_id).await;
    Ok(())
}

#[tauri::command]
pub async fn proxy_gc_idle(state: tauri::State<'_, ProxyState>) -> Result<usize, String> {
    Ok(state.gc_idle().await)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwarmSessionResult {
    pub merkle_root: String,
    pub url: String,
}

#[tauri::command]
pub async fn swarm_register_session(
    manifest: crate::swarm_scheduler::ArgusSwarmManifest,
    state: tauri::State<'_, ProxyState>,
) -> Result<SwarmSessionResult, String> {
    let merkle_root = crate::swarm_scheduler::swarm_register_manifest(manifest)?;
    let url = format!("http://127.0.0.1:{}/swarm/{}", state.port, merkle_root);
    Ok(SwarmSessionResult { merkle_root, url })
}

async fn handle_swarm_stream(
    State(state): State<ProxyState>,
    Path(merkle_root): Path<String>,
    method: axum::http::Method,
    headers: HeaderMap,
) -> Response {
    let Some(manifest) = crate::swarm_scheduler::swarm_get_manifest(merkle_root.clone()) else {
        return (StatusCode::NOT_FOUND, "swarm manifest not found").into_response();
    };
    if manifest.total_bytes == 0 {
        return (StatusCode::BAD_REQUEST, "swarm manifest totalBytes is 0").into_response();
    }

    let total = manifest.total_bytes;
    let requested_range = headers.get("range").and_then(|v| v.to_str().ok());
    let (status, start, end) = match requested_range {
        Some(raw) => match parse_file_range(raw, total) {
            Some((s, e)) => (StatusCode::PARTIAL_CONTENT, s, e),
            None => {
                let mut resp = (StatusCode::RANGE_NOT_SATISFIABLE, Body::empty()).into_response();
                if let Ok(val) = HeaderValue::from_str(&format!("bytes */{total}")) {
                    resp.headers_mut().insert(HeaderName::from_static("content-range"), val);
                }
                return resp;
            }
        },
        None => (StatusCode::OK, 0, total),
    };

    let content_len = end - start;
    let mut response_headers = HeaderMap::new();
    response_headers.insert(HeaderName::from_static("accept-ranges"), HeaderValue::from_static("bytes"));
    if let Ok(ct) = HeaderValue::from_str(&manifest.mime_type) {
        response_headers.insert(HeaderName::from_static("content-type"), ct);
    }
    if let Ok(cl) = HeaderValue::from_str(&content_len.to_string()) {
        response_headers.insert(HeaderName::from_static("content-length"), cl);
    }
    response_headers.insert(HeaderName::from_static("access-control-allow-origin"), HeaderValue::from_static("*"));
    response_headers.insert(
        HeaderName::from_static("access-control-expose-headers"),
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges, X-Argus-Swarm-Verified"),
    );
    response_headers.insert(HeaderName::from_static("x-argus-swarm-verified"), HeaderValue::from_static("blake3"));
    if status == StatusCode::PARTIAL_CONTENT {
        if let Ok(cr) = HeaderValue::from_str(&format!("bytes {}-{}/{total}", start, end - 1)) {
            response_headers.insert(HeaderName::from_static("content-range"), cr);
        }
    }

    if method == axum::http::Method::HEAD {
        return (status, response_headers, Body::empty()).into_response();
    }

    let mut mirrors = manifest.mirrors.clone();
    mirrors.sort_by_key(|m| (m.priority, m.avg_rtt_ms.unwrap_or(500), !m.supports_range));
    if mirrors.is_empty() {
        return (StatusCode::SERVICE_UNAVAILABLE, "no swarm mirrors available").into_response();
    }

    let overlapping: Vec<_> = manifest
        .gop_index
        .iter()
        .filter(|g| g.byte_end >= start && g.byte_start < end)
        .cloned()
        .collect();
    if overlapping.is_empty() {
        return (StatusCode::RANGE_NOT_SATISFIABLE, "no GOP segments cover requested range").into_response();
    }

    let mut out = Vec::with_capacity(usize::try_from(content_len).unwrap_or(1024 * 1024).min(16 * 1024 * 1024));
    for gop in overlapping {
        let gop_bytes = match fetch_verified_gop(&state.client, &mirrors, &gop).await {
            Ok(b) => b,
            Err(err) => return (StatusCode::BAD_GATEWAY, err).into_response(),
        };
        let gop_start = gop.byte_start;
        let gop_end_excl = gop.byte_end.saturating_add(1);
        let slice_start = start.max(gop_start).saturating_sub(gop_start) as usize;
        let slice_end = end.min(gop_end_excl).saturating_sub(gop_start) as usize;
        if slice_end > gop_bytes.len() || slice_start > slice_end {
            return (StatusCode::BAD_GATEWAY, "swarm GOP length mismatch").into_response();
        }
        out.extend_from_slice(&gop_bytes[slice_start..slice_end]);
    }

    (status, response_headers, Body::from(out)).into_response()
}

async fn fetch_verified_gop(
    client: &reqwest::Client,
    mirrors: &[crate::swarm_scheduler::SwarmMirror],
    gop: &crate::swarm_scheduler::SwarmGopSegment,
) -> Result<Vec<u8>, String> {
    let range_hdr = format!("bytes={}-{}", gop.byte_start, gop.byte_end);
    let mut last_err = String::from("all swarm mirrors failed");
    for mirror in mirrors {
        let req = client
            .get(&mirror.url)
            .timeout(Duration::from_secs(10))
            .header("range", &range_hdr);
        let resp = match crate::http_redirect::send_get_playback(client, req, &mirror.url).await {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("mirror {} request failed: {e}", mirror.id);
                continue;
            }
        };
        if !resp.status().is_success() {
            last_err = format!("mirror {} returned HTTP {}", mirror.id, resp.status());
            continue;
        }
        let bytes = match resp.bytes().await {
            Ok(b) => b,
            Err(e) => {
                last_err = format!("mirror {} body error: {e}", mirror.id);
                continue;
            }
        };
        if !crate::swarm_scheduler::verify_chunk_digest(&bytes, &gop.blake3) {
            last_err = format!("mirror {} failed BLAKE3 verification for GOP {}", mirror.id, gop.index);
            eprintln!("[argus::swarm] {last_err}");
            continue;
        }
        return Ok(bytes.to_vec());
    }
    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session_at(created_at: Instant, cast: Option<Arc<CastJob>>) -> Session {
        Session {
            url: "https://media.example/film.mkv".into(),
            audio_url: None,
            base_url: None,
            headers: HashMap::new(),
            fallback_urls: Vec::new(),
            fallback_headers: HashMap::new(),
            transcode: cast.is_some(),
            remux_fmp4: false,
            remux: None,
            profile: TranscodeProfile::default(),
            burn_sub: None,
            prebuffer: None,
            created_at,
            cast,
            cancel: tokio_util::sync::CancellationToken::new(),
            current_response: Default::default(),
        }
    }

    #[test]
    fn a_new_request_for_a_cast_stream_ends_the_previous_conversion() {
        let session = tokio_util::sync::CancellationToken::new();
        let current = std::sync::Mutex::new(None);
        let first = session.child_token();
        take_over_response(&current, first.clone());
        assert!(!first.is_cancelled());
        let second = session.child_token();
        take_over_response(&current, second.clone());
        assert!(first.is_cancelled(), "the earlier FFmpeg stops");
        assert!(!second.is_cancelled());
        // Stopping the cast still ends whichever response is running.
        session.cancel();
        assert!(second.is_cancelled());
    }

    #[test]
    fn a_running_cast_stream_never_ages_out() {
        let Some(long_ago) = Instant::now().checked_sub(PROXY_MAX_AGE + Duration::from_secs(60)) else {
            return;
        };
        let options = crate::cast_transcode::CastOptions::default();
        let plan = crate::cast_transcode::build_plan(
            &crate::cast_transcode::PlanInput {
                probe: None,
                options: &options,
                audio_ordinal: 0,
                burn_sub: None,
                burn_bitmap: None,
                force_video_encode: false,
                limits: Default::default(),
            },
            &Default::default(),
        );
        let job = Arc::new(CastJob {
            url: "C:/Films/film.mkv".into(),
            headers: HashMap::new(),
            seek_sec: 0.0,
            fast_seek: false,
            plan,
            stats: Default::default(),
        });
        let now = Instant::now();
        assert!(session_expired(&session_at(long_ago, None), now), "a relayed stream still expires");
        assert!(!session_expired(&session_at(long_ago, Some(job)), now), "a cast stream lasts as long as its cast");
        assert!(!session_expired(&session_at(now, None), now));
    }

    #[test]
    fn register_args_accept_a_separate_audio_url() {
        let args: RegisterArgs = serde_json::from_value(serde_json::json!({
            "url": "https://media.example/video.m3u8",
            "audioUrl": "https://media.example/audio.m3u8",
            "headers": {},
            "transcode": true
        }))
        .unwrap();
        assert_eq!(
            args.audio_url.as_deref(),
            Some("https://media.example/audio.m3u8")
        );
        assert!(args.transcode);
    }

    #[test]
    fn parses_media_byte_ranges() {
        assert_eq!(parse_file_range("bytes=0-", 100), Some((0, 100)));
        assert_eq!(parse_file_range("bytes=10-19", 100), Some((10, 20)));
        assert_eq!(parse_file_range("bytes=-10", 100), Some((90, 100)));
        assert_eq!(parse_file_range("bytes=99-200", 100), Some((99, 100)));
    }

    #[test]
    fn rejects_invalid_media_byte_ranges() {
        assert_eq!(parse_file_range("bytes=100-", 100), None);
        assert_eq!(parse_file_range("bytes=20-10", 100), None);
        assert_eq!(parse_file_range("bytes=0-1,4-5", 100), None);
        assert_eq!(parse_file_range("items=0-1", 100), None);
    }

    #[test]
    fn parses_only_zero_based_content_ranges() {
        assert_eq!(content_range_total("bytes 0-1023/4096"), Some(4096));
        assert_eq!(content_range_total("bytes 1-1023/4096"), None);
        assert_eq!(content_range_total("bytes */4096"), None);
    }

    #[test]
    fn serves_only_ranges_fully_covered_by_the_prefix() {
        let mut headers = HeaderMap::new();
        headers.insert("range", HeaderValue::from_static("bytes=0-1"));
        assert_eq!(requested_prefix_len(&headers, 1024, 4096), Some(2));
        headers.insert("range", HeaderValue::from_static("bytes=0-2047"));
        assert_eq!(requested_prefix_len(&headers, 1024, 4096), None);
        headers.insert("range", HeaderValue::from_static("bytes=20-40"));
        assert_eq!(requested_prefix_len(&headers, 1024, 4096), None);
    }

    #[test]
    fn serves_the_manifest_itself_as_a_manifest() {
        let hidden = "https://pervl9.xtremestream.xyz/cdn/xs1.php?token=abc";
        assert!(names_the_manifest(hidden, "xs1.php"));
        assert!(!names_the_manifest(hidden, "1080243.html"));
        assert!(!names_the_manifest(hidden, "other.php"));

        let declared = "https://host.tld/a/master.m3u8";
        assert!(names_the_manifest(declared, "master.m3u8"));
        assert!(!names_the_manifest(declared, "seg1.ts"));

        assert!(!names_the_manifest("https://host.tld", "anything"));
    }
}
