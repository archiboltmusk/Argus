use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Response, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use std::collections::HashSet;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, oneshot, Mutex as AsyncMutex};

pub const WEB_PORT: u16 = 11471;
const DEV_FRONTEND: &str = "http://127.0.0.1:1420";

/// True when built/run via `tauri dev` (CLI sets `--cfg dev`).
fn is_tauri_dev() -> bool {
    tauri::is_dev()
}

static RUNNING: AtomicBool = AtomicBool::new(false);
static NEXT_CLIENT_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
struct ServeState {
    app: AppHandle,
    outbound: broadcast::Sender<String>,
    clients: Arc<AsyncMutex<HashSet<u64>>>,
}

fn shutdown_slot() -> &'static Mutex<Option<oneshot::Sender<()>>> {
    static S: OnceLock<Mutex<Option<oneshot::Sender<()>>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

fn serve_state_slot() -> &'static Mutex<Option<ServeState>> {
    static S: OnceLock<Mutex<Option<ServeState>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

fn is_spa_path(raw_path: &str) -> bool {
    raw_path == "/"
        || raw_path.is_empty()
        || raw_path == "/remote"
        || raw_path.starts_with("/remote/")
        || raw_path == "/setup"
        || raw_path.starts_with("/setup/")
        || raw_path == "/reader"
        || raw_path.starts_with("/reader/")
}

#[derive(Clone)]
struct CachedBundledAsset {
    mime_type: String,
    bytes: axum::body::Bytes,
}

fn bundled_asset_cache(
) -> &'static std::sync::RwLock<std::collections::HashMap<String, CachedBundledAsset>> {
    static CACHE: OnceLock<std::sync::RwLock<std::collections::HashMap<String, CachedBundledAsset>>> =
        OnceLock::new();
    CACHE.get_or_init(|| std::sync::RwLock::new(std::collections::HashMap::new()))
}

fn serve_bundled_asset(app: &AppHandle, raw_path: &str) -> Response<Body> {
    let path = if is_spa_path(raw_path) {
        "/index.html".to_string()
    } else {
        raw_path.to_string()
    };
    let cache_control = if path.ends_with(".html") || path == "/index.html" {
        "no-cache"
    } else {
        "public, max-age=31536000, immutable"
    };

    if let Ok(guard) = bundled_asset_cache().read() {
        if let Some(hit) = guard.get(&path) {
            return Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, hit.mime_type.as_str())
                .header(header::CACHE_CONTROL, cache_control)
                .body(Body::from(hit.bytes.clone()))
                .unwrap();
        }
    }

    let resolver = app.asset_resolver();
    let asset = resolver
        .get(path.clone())
        .or_else(|| resolver.get("/index.html".to_string()));
    match asset {
        Some(a) => {
            let cached = CachedBundledAsset {
                mime_type: a.mime_type,
                bytes: axum::body::Bytes::from(a.bytes),
            };
            if cached.bytes.len() <= 8 * 1024 * 1024 {
                if let Ok(mut guard) = bundled_asset_cache().write() {
                    if guard.len() < 128 {
                        guard.insert(path, cached.clone());
                    }
                }
            }
            Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, cached.mime_type.as_str())
                .header(header::CACHE_CONTROL, cache_control)
                .body(Body::from(cached.bytes))
                .unwrap()
        }
        None => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::CONTENT_TYPE, "text/plain")
            .body(Body::from(
                "Argus web assets are not available in this build.",
            ))
            .unwrap(),
    }
}

/// In `tauri dev`, the desktop window loads Vite live assets, but `:11471`
/// previously only served Tauri's asset resolver (often stale). Proxy those
/// requests to the Vite dev server so phone `/remote` tracks HMR.
async fn proxy_dev_frontend(path_and_query: &str) -> Option<Response<Body>> {
    if !is_tauri_dev() {
        return None;
    }
    let url = format!("{DEV_FRONTEND}{path_and_query}");
    let client = reqwest::Client::new();
    let upstream = client.get(&url).send().await.ok()?;
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let headers = upstream.headers().clone();
    let bytes = upstream.bytes().await.ok()?;
    let mut builder = Response::builder().status(status);
    let mut out_headers = HeaderMap::new();
    for (name, value) in headers.iter() {
        let skip = matches!(
            name.as_str(),
            "transfer-encoding" | "content-length" | "connection" | "content-encoding"
        );
        if skip {
            continue;
        }
        if let Ok(n) = HeaderName::from_bytes(name.as_str().as_bytes()) {
            if let Ok(v) = HeaderValue::from_bytes(value.as_bytes()) {
                out_headers.insert(n, v);
            }
        }
    }
    out_headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    *builder.headers_mut().unwrap() = out_headers;
    builder.body(Body::from(bytes)).ok()
}

fn pct_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn pct_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (pct_hex(bytes[i + 1]), pct_hex(bytes[i + 2])) {
                out.push(h * 16 + l);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn blocked_host(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let after = lower.split("://").nth(1).unwrap_or("");
    let host = after.split(['/', '?', '#', ':']).next().unwrap_or("");
    host == "localhost"
        || host.starts_with("127.")
        || host.starts_with("0.")
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.starts_with("169.254.")
        || host.starts_with("[::1]")
        || (host.starts_with("172.")
            && host
                .split('.')
                .nth(1)
                .and_then(|o| o.parse::<u8>().ok())
                .map(|o| (16..=31).contains(&o))
                .unwrap_or(false))
}

async fn manga_img_proxy(uri: axum::http::Uri) -> Response<Body> {
    let query = uri.query().unwrap_or("");
    let target = query
        .split('&')
        .find_map(|pair| pair.strip_prefix("u=").map(pct_decode));
    let url = match target {
        Some(u) if (u.starts_with("http://") || u.starts_with("https://")) && !blocked_host(&u) => {
            u
        }
        _ => {
            return Response::builder()
                .status(StatusCode::BAD_REQUEST)
                .body(Body::empty())
                .unwrap()
        }
    };
    let client = reqwest::Client::new();
    let upstream = match client
        .get(&url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        )
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => {
            return Response::builder()
                .status(StatusCode::BAD_GATEWAY)
                .body(Body::empty())
                .unwrap()
        }
    };
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let ctype = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();
    let bytes = match upstream.bytes().await {
        Ok(b) => b,
        Err(_) => {
            return Response::builder()
                .status(StatusCode::BAD_GATEWAY)
                .body(Body::empty())
                .unwrap()
        }
    };
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, ctype)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "public, max-age=86400")
        .body(Body::from(bytes))
        .unwrap()
}

async fn serve_http(State(state): State<ServeState>, uri: axum::http::Uri) -> Response<Body> {
    let path_and_query = uri
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    if let Some(proxied) = proxy_dev_frontend(&path_and_query).await {
        return proxied;
    }
    serve_bundled_asset(&state.app, uri.path())
}

fn is_allowed_ws_origin(origin: &str) -> bool {
    let lower = origin.to_lowercase();
    if lower.starts_with("http://localhost:")
        || lower.starts_with("https://localhost:")
        || lower.starts_with("http://127.0.0.1:")
        || lower.starts_with("https://127.0.0.1:")
        || lower.starts_with("tauri://")
        || lower.starts_with("nuvio://")
        || lower.starts_with("argus://")
    {
        return true;
    }
    if lower.starts_with("http://192.168.")
        || lower.starts_with("https://192.168.")
        || lower.starts_with("http://10.")
        || lower.starts_with("https://10.")
    {
        return true;
    }
    for i in 16..=31 {
        let prefix_http = format!("http://172.{}.", i);
        let prefix_https = format!("https://172.{}.", i);
        if lower.starts_with(&prefix_http) || lower.starts_with(&prefix_https) {
            return true;
        }
    }
    false
}

async fn remote_ws_handler(
    headers: HeaderMap,
    ws: WebSocketUpgrade,
    State(state): State<ServeState>,
) -> Response<Body> {
    // Cross-origin WebSocket hijack protection:
    // If an Origin header is present, ensure it is from a trusted local/LAN origin.
    if let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        if !is_allowed_ws_origin(origin) {
            return Response::builder()
                .status(StatusCode::FORBIDDEN)
                .body(Body::from("Cross-origin WebSocket connection forbidden"))
                .unwrap();
        }
    }
    ws.on_upgrade(move |socket| handle_remote_socket(socket, state)).into_response()
}

async fn handle_remote_socket(socket: WebSocket, state: ServeState) {
    let client_id = NEXT_CLIENT_ID.fetch_add(1, Ordering::SeqCst);
    {
        let mut clients = state.clients.lock().await;
        clients.insert(client_id);
    }
    let _ = state.app.emit(
        "remote://client",
        serde_json::json!({ "action": "join", "clientId": client_id }),
    );

    let (mut sender, mut receiver) = socket.split();
    let mut outbound_rx = state.outbound.subscribe();

    let send_task = tauri::async_runtime::spawn(async move {
        loop {
            match outbound_rx.recv().await {
                Ok(msg) => {
                    if sender.send(Message::Text(msg.into())).await.is_err() {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    });

    while let Some(Ok(msg)) = receiver.next().await {
        match msg {
            Message::Text(text) => {
                let _ = state.app.emit(
                    "remote://cmd",
                    serde_json::json!({
                        "clientId": client_id,
                        "raw": text.to_string(),
                    }),
                );
            }
            Message::Close(_) => break,
            Message::Ping(_) | Message::Pong(_) | Message::Binary(_) => {}
        }
    }

    send_task.abort();
    {
        let mut clients = state.clients.lock().await;
        clients.remove(&client_id);
    }
    let _ = state.app.emit(
        "remote://client",
        serde_json::json!({ "action": "leave", "clientId": client_id }),
    );
}

#[tauri::command]
pub async fn web_serve_start(app: AppHandle) -> Result<u16, String> {
    if RUNNING.load(Ordering::SeqCst) {
        return Ok(WEB_PORT);
    }
    let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], WEB_PORT)))
        .await
        .map_err(|e| format!("port {} unavailable: {}", WEB_PORT, e))?;
    let (tx, rx) = oneshot::channel::<()>();
    *shutdown_slot().lock().unwrap() = Some(tx);

    let (outbound, _) = broadcast::channel::<String>(256);
    let state = ServeState {
        app: app.clone(),
        outbound,
        clients: Arc::new(AsyncMutex::new(HashSet::new())),
    };
    *serve_state_slot().lock().unwrap() = Some(state.clone());
    RUNNING.store(true, Ordering::SeqCst);
    #[cfg(desktop)]
    let _ = crate::argus_lan::argus_lan_advertise(Some(WEB_PORT), true, None);

    let router = axum::Router::new()
        .route("/.well-known/argus", get(well_known_argus))
        .route("/api/ping", get(remote_http_ping))
        .route("/api/remote", get(remote_ws_handler))
        .route("/api/remote/command", axum::routing::post(remote_http_command))
        .route("/api/remote/volume", axum::routing::post(remote_http_volume))
        .route("/api/remote/search", axum::routing::post(remote_http_search))
        .route("/api/remote/open", axum::routing::post(remote_http_open))
        .route("/api/remote/library", get(remote_http_library).post(remote_http_library_post))
        .route("/api/handoff", axum::routing::post(remote_http_handoff))
        .route("/api/remote/handoff", get(remote_http_handoff_get).post(remote_http_handoff))
        .route("/api/usenet/stream/{session_id}", get(crate::usenet::stream_http_handler))
        .route("/manga-img", get(manga_img_proxy))
        .fallback(serve_http)
        .with_state(state);

    tauri::async_runtime::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
        RUNNING.store(false, Ordering::SeqCst);
        *serve_state_slot().lock().unwrap() = None;
    });
    if is_tauri_dev() {
        eprintln!(
            "[web-serve] Argus remote WS on 0.0.0.0:{} (UI proxied from {})",
            WEB_PORT, DEV_FRONTEND
        );
    } else {
        eprintln!(
            "[web-serve] Argus web UI + remote WS listening on 0.0.0.0:{}",
            WEB_PORT
        );
    }
    Ok(WEB_PORT)
}

#[tauri::command]
pub fn web_serve_stop() {
    if let Some(tx) = shutdown_slot().lock().unwrap().take() {
        let _ = tx.send(());
    }
    *serve_state_slot().lock().unwrap() = None;
    RUNNING.store(false, Ordering::SeqCst);
    #[cfg(desktop)]
    crate::argus_lan::argus_lan_stop_advertise();
}

#[tauri::command]
pub fn web_serve_status() -> bool {
    RUNNING.load(Ordering::SeqCst)
}

/// Push a JSON text frame to every connected remote client.
#[tauri::command]
pub fn remote_ws_broadcast(payload: String) -> Result<(), String> {
    let guard = serve_state_slot().lock().unwrap();
    let Some(state) = guard.as_ref() else {
        return Ok(());
    };
    let _ = state.outbound.send(payload);
    Ok(())
}

#[tauri::command]
pub async fn remote_ws_client_count() -> Result<usize, String> {
    let state = {
        let guard = serve_state_slot().lock().unwrap();
        guard.clone()
    };
    let Some(state) = state else {
        return Ok(0);
    };
    let count = state.clients.lock().await.len();
    Ok(count)
}

async fn remote_http_command(
    axum::extract::State(state): axum::extract::State<ServeState>,
    axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> axum::http::StatusCode {
    use tauri::Emitter;
    let Some(cmd) = q.get("cmd").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return axum::http::StatusCode::BAD_REQUEST;
    };
    let _ = state.app.emit("argus://media-key", cmd.as_str());
    let payload = serde_json::json!({ "type": "command", "cmd": cmd }).to_string();
    let _ = state.outbound.send(payload);
    axum::http::StatusCode::OK
}

async fn remote_http_volume(
    axum::extract::State(state): axum::extract::State<ServeState>,
    axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> axum::http::StatusCode {
    use tauri::Emitter;
    let value = q
        .get("value")
        .and_then(|v| v.parse::<u8>().ok())
        .unwrap_or(70)
        .min(100);
    let _ = state.app.emit("argus://remote-volume", value);
    let payload = serde_json::json!({ "type": "volume", "value": value }).to_string();
    let _ = state.outbound.send(payload);
    axum::http::StatusCode::OK
}

async fn remote_http_search(
    axum::extract::State(state): axum::extract::State<ServeState>,
    axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> axum::http::StatusCode {
    use tauri::Emitter;
    let Some(query) = q.get("q").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return axum::http::StatusCode::BAD_REQUEST;
    };
    let _ = state.app.emit("argus://remote-search", query.as_str());
    let payload = serde_json::json!({ "type": "search", "query": query }).to_string();
    let _ = state.outbound.send(payload);
    axum::http::StatusCode::OK
}

async fn remote_http_open(
    axum::extract::State(state): axum::extract::State<ServeState>,
    axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> axum::http::StatusCode {
    use tauri::Emitter;
    let Some(url) = q.get("url").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return axum::http::StatusCode::BAD_REQUEST;
    };
    let _ = state.app.emit("argus://remote-open", url.as_str());
    let payload = serde_json::json!({ "type": "open", "url": url }).to_string();
    let _ = state.outbound.send(payload);
    axum::http::StatusCode::OK
}

static REMOTE_LIBRARY: std::sync::OnceLock<std::sync::Mutex<Vec<serde_json::Value>>> =
    std::sync::OnceLock::new();

fn remote_library_store() -> &'static std::sync::Mutex<Vec<serde_json::Value>> {
    REMOTE_LIBRARY.get_or_init(|| std::sync::Mutex::new(Vec::new()))
}

async fn remote_http_library() -> axum::Json<serde_json::Value> {
    let items = remote_library_store()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default();
    axum::Json(serde_json::Value::Array(items))
}

async fn remote_http_library_post(
    axum::Json(items): axum::Json<Vec<serde_json::Value>>,
) -> axum::http::StatusCode {
    if let Ok(mut guard) = remote_library_store().lock() {
        *guard = items;
    }
    axum::http::StatusCode::OK
}

async fn well_known_argus() -> (axum::http::StatusCode, axum::Json<serde_json::Value>) {
    (
        axum::http::StatusCode::OK,
        axum::Json(serde_json::json!({
            "service": "argus",
            "version": env!("CARGO_PKG_VERSION"),
            "ping": "/api/ping",
            "remote": "/api/remote",
            "usenet": "/api/usenet/stream"
        })),
    )
}

async fn remote_http_ping() -> (axum::http::StatusCode, axum::Json<serde_json::Value>) {
    (
        axum::http::StatusCode::OK,
        axum::Json(serde_json::json!({ "ok": true, "app": "argus" })),
    )
}

static LATEST_HANDOFF: std::sync::OnceLock<std::sync::Mutex<Option<serde_json::Value>>> =
    std::sync::OnceLock::new();

fn latest_handoff_slot() -> &'static std::sync::Mutex<Option<serde_json::Value>> {
    LATEST_HANDOFF.get_or_init(|| std::sync::Mutex::new(None))
}

async fn remote_http_handoff_get() -> axum::Json<serde_json::Value> {
    let val = latest_handoff_slot()
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .unwrap_or(serde_json::Value::Null);
    axum::Json(val)
}

async fn remote_http_handoff(
    axum::extract::State(state): axum::extract::State<ServeState>,
    axum::Json(payload): axum::Json<serde_json::Value>,
) -> (axum::http::StatusCode, axum::Json<serde_json::Value>) {
    use tauri::Emitter;
    if let Ok(mut guard) = latest_handoff_slot().lock() {
        *guard = Some(payload.clone());
    }
    let _ = state.app.emit("argus://remote-handoff", &payload);
    let str_payload = payload.to_string();
    let _ = state.outbound.send(str_payload);
    (
        axum::http::StatusCode::OK,
        axum::Json(serde_json::json!({ "ok": true })),
    )
}
