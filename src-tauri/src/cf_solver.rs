use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{oneshot, Mutex as AsyncMutex};

const SOLVER_LABEL: &str = "argus-cf-solver";
const CF_TTL_MS: u64 = 20 * 60 * 1000;
const CF_RETRY_COOLDOWN: Duration = Duration::from_secs(30 * 60);
const STATE_FILE: &str = "cf_state.json";

static PENDING: Mutex<Option<oneshot::Sender<String>>> = Mutex::new(None);
static STATE_INIT: OnceLock<()> = OnceLock::new();

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn request_lock() -> &'static AsyncMutex<()> {
    static LOCK: OnceLock<AsyncMutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| AsyncMutex::new(()))
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct CfEntry {
    cookie: String,
    ua: String,
    expires_at_ms: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct CfPersistedState {
    #[serde(default)]
    cache: HashMap<String, CfEntry>,
    #[serde(default)]
    muted_hosts: HashMap<String, u64>,
}

fn cf_state() -> &'static Mutex<CfPersistedState> {
    static S: OnceLock<Mutex<CfPersistedState>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(CfPersistedState::default()))
}

fn state_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join(STATE_FILE))
}

fn persist_state(app: &AppHandle) {
    let Some(path) = state_path(app) else {
        return;
    };
    let snapshot = {
        let mut guard = cf_state().lock().unwrap();
        let now = now_ms();
        guard.cache.retain(|_, v| v.expires_at_ms > now);
        guard.muted_hosts.retain(|_, until| *until > now);
        guard.clone()
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(&snapshot) {
        let _ = std::fs::write(path, json);
    }
}

pub fn cf_init(app: &AppHandle) {
    STATE_INIT.get_or_init(|| {
        let Some(path) = state_path(app) else {
            return;
        };
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return;
        };
        let Ok(mut loaded) = serde_json::from_str::<CfPersistedState>(&raw) else {
            return;
        };
        let now = now_ms();
        loaded.cache.retain(|_, v| v.expires_at_ms > now);
        loaded.muted_hosts.retain(|_, until| *until > now);
        *cf_state().lock().unwrap() = loaded;
    });
}

fn last_ua() -> &'static Mutex<String> {
    static U: OnceLock<Mutex<String>> = OnceLock::new();
    U.get_or_init(|| Mutex::new(String::new()))
}

// Cached (Cookie header, User-Agent) for a host that already cleared a Cloudflare
// challenge in the solver webview. cf_clearance is UA-bound, so both must be replayed
// together, and only for the exact host that solved.
pub fn cf_cached(host: &str) -> Option<(String, String)> {
    let mut state = cf_state().lock().unwrap();
    let e = state.cache.get(host)?;
    if e.expires_at_ms <= now_ms() {
        state.cache.remove(host);
        return None;
    }
    Some((e.cookie.clone(), e.ua.clone()))
}

pub fn cf_invalidate(host: &str) {
    cf_state().lock().unwrap().cache.remove(host);
}

pub fn cf_is_muted(host: &str) -> bool {
    let mut state = cf_state().lock().unwrap();
    let key = host.trim_end_matches('.').to_ascii_lowercase();
    match state.muted_hosts.get(&key).copied() {
        Some(until) if until > now_ms() => true,
        Some(_) => {
            state.muted_hosts.remove(&key);
            false
        }
        None => false,
    }
}

#[tauri::command]
pub fn cf_mute_host(app: AppHandle, host: String, hours: Option<u64>) {
    cf_init(&app);
    let key = host.trim_end_matches('.').to_ascii_lowercase();
    let duration_ms = hours.unwrap_or(24).max(1) * 60 * 60 * 1000;
    cf_state()
        .lock()
        .unwrap()
        .muted_hosts
        .insert(key, now_ms().saturating_add(duration_ms));
    persist_state(&app);
}

#[tauri::command]
pub fn cf_unmute_host(app: AppHandle, host: String) {
    cf_init(&app);
    let key = host.trim_end_matches('.').to_ascii_lowercase();
    cf_state().lock().unwrap().muted_hosts.remove(&key);
    persist_state(&app);
}

#[tauri::command]
pub async fn cf_verify_host(app: AppHandle, url: String) -> Result<(), String> {
    cf_init(&app);
    if let Some(h) = host_of(&url) {
        let key = h.trim_end_matches('.').to_ascii_lowercase();
        cf_state().lock().unwrap().muted_hosts.remove(&key);
        cf_clear_failure(&h);
        persist_state(&app);
    }
    cf_fetch(app, url).await.map(|_| ())
}

fn cf_failures() -> &'static Mutex<HashMap<String, Instant>> {
    static F: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
    F.get_or_init(|| Mutex::new(HashMap::new()))
}

fn host_of(url: &str) -> Option<String> {
    Url::parse(url).ok()?.host_str().map(|s| s.to_string())
}

fn cf_in_cooldown(host: &str) -> bool {
    let mut map = cf_failures().lock().unwrap();
    let fresh = map.get(host).map(|at| at.elapsed() < CF_RETRY_COOLDOWN);
    match fresh {
        Some(true) => true,
        Some(false) => {
            map.remove(host);
            false
        }
        None => false,
    }
}

fn cf_note_failure(host: &str) {
    cf_failures()
        .lock()
        .unwrap()
        .insert(host.to_string(), Instant::now());
}

fn cf_clear_failure(host: &str) {
    cf_failures().lock().unwrap().remove(host);
}

/// Must already be on the main thread. Topmost is set before the window is shown
/// only on Windows, because Windows refuses SetForegroundWindow to a process that
/// does not own the current foreground window, which left the check sitting behind Argus.
/// On macOS, always-on-top pins the challenge over every app and blocks normal switching.
fn raise_window(w: &tauri::WebviewWindow) {
    let _ = w.unminimize();
    #[cfg(target_os = "windows")]
    let _ = w.set_always_on_top(true);
    let _ = w.show();
    let _ = w.set_focus();
}

fn cancel_pending() {
    if let Some(tx) = PENDING.lock().unwrap().take() {
        let _ = tx.send(String::new());
    }
}

struct SolverDismiss(AppHandle);

impl Drop for SolverDismiss {
    fn drop(&mut self) {
        if let Some(w) = self.0.get_webview_window(SOLVER_LABEL) {
            let _ = w.set_always_on_top(false);
            let _ = w.hide();
        }
    }
}

fn harvest(app: &AppHandle, url: &str) -> bool {
    let Some(win) = app.get_webview_window(SOLVER_LABEL) else {
        return false;
    };
    let Ok(parsed) = Url::parse(url) else {
        return false;
    };
    let Some(host) = parsed.host_str().map(|s| s.to_string()) else {
        return false;
    };
    let ua = last_ua().lock().unwrap().clone();
    if ua.is_empty() {
        return false;
    }
    let cookies = match win.cookies_for_url(parsed) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("[cf] cookie read failed: {e}");
            return false;
        }
    };
    let mut parts: Vec<String> = Vec::new();
    for c in cookies {
        let name = c.name();
        if name == "cf_clearance" || name == "__cf_bm" || name.starts_with("cf_chl") {
            parts.push(format!("{}={}", name, c.value()));
        }
    }
    if parts.is_empty() {
        return false;
    }
    let cookie = parts.join("; ");
    cf_state().lock().unwrap().cache.insert(
        host.clone(),
        CfEntry {
            cookie,
            ua,
            expires_at_ms: now_ms().saturating_add(CF_TTL_MS),
        },
    );
    persist_state(app);
    eprintln!("[cf] harvested clearance for {}", host);
    true
}

const INIT_SCRIPT: &str = r#"
(function () {
  if (window.__argusCfBooted) return;
  window.__argusCfBooted = true;
  var done = false;
  function challenged() {
    var t = (document.title || '').toLowerCase();
    if (t.indexOf('just a moment') >= 0 || t.indexOf('attention required') >= 0) return true;
    if (document.getElementById('challenge-running') || document.getElementById('cf-please-wait')) return true;
    if (document.querySelector('#challenge-form, #cf-challenge-running, .cf-turnstile')) return true;
    return false;
  }
  function send(body) {
    try { window.__TAURI_INTERNALS__.invoke('cf_report', { body: body, ua: navigator.userAgent || '' }); } catch (e) {}
  }
  function report() {
    if (done || challenged()) return;
    done = true;
    fetch(location.href, { credentials: 'include', headers: { Accept: 'application/json, text/plain, */*' } })
      .then(function (r) { return r.text(); })
      .then(function (t) { send(t); })
      .catch(function () { send(document.body ? document.body.innerText || '' : ''); });
  }
  var tries = 0;
  var iv = setInterval(function () {
    tries += 1;
    report();
    if (done || tries > 220) clearInterval(iv);
  }, 400);
  document.addEventListener('DOMContentLoaded', report);
  window.addEventListener('load', report);
})();
"#;

#[tauri::command]
pub fn cf_report(body: String, ua: String) {
    eprintln!("[cf] report {} bytes", body.len());
    if !ua.is_empty() {
        *last_ua().lock().unwrap() = ua;
    }
    if let Some(tx) = PENDING.lock().unwrap().take() {
        let _ = tx.send(body);
    }
}

fn open_solver(app: &AppHandle, url: &str) -> Result<(), String> {
    let title = host_of(url)
        .map(|h| format!("Argus · verify {h}"))
        .unwrap_or_else(|| "Argus · checking source".to_string());
    if let Some(existing) = app.get_webview_window(SOLVER_LABEL) {
        eprintln!("[cf] reusing solver window");
        let _ = existing.set_title(&title);
        let _ = existing.eval(&format!(
            "window.location.href = {};",
            serde_json::to_string(url).unwrap_or_else(|_| "''".into())
        ));
        let w = existing.clone();
        let _ = app.run_on_main_thread(move || raise_window(&w));
        return Ok(());
    }

    let parsed = Url::parse(url).map_err(|e| format!("url: {e}"))?;
    let app_main = app.clone();
    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let builder =
            WebviewWindowBuilder::new(&app_main, SOLVER_LABEL, WebviewUrl::External(parsed))
                .title(title)
                .inner_size(480.0, 640.0)
                .center()
                .resizable(true)
                .decorations(true)
                .shadow(true)
                .focused(true)
                .initialization_script(INIT_SCRIPT);
        let built = crate::browser_args::match_main(&app_main, builder).build();
        match built {
            Ok(window) => {
                let win_for_event = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        // Hide instead of destroying so we reuse the webview, and
                        // unblock the waiting caller immediately instead of hanging 90s.
                        api.prevent_close();
                        let _ = win_for_event.set_always_on_top(false);
                        let _ = win_for_event.hide();
                        cancel_pending();
                    }
                });
                raise_window(&window);
                eprintln!("[cf] solver window built + shown");
                let _ = tx.send(Ok(()));
            }
            Err(e) => {
                eprintln!("[cf] build FAILED: {e}");
                let _ = tx.send(Err(format!("build: {e}")));
            }
        }
    })
    .map_err(|e| format!("main thread: {e}"))?;
    rx.recv_timeout(Duration::from_secs(8))
        .map_err(|e| format!("build wait: {e}"))?
}

pub async fn cf_fetch(app: AppHandle, url: String) -> Result<String, String> {
    let _guard = request_lock().lock().await;
    let host = host_of(&url);
    if let Some(h) = host.as_deref() {
        if cf_in_cooldown(h) {
            eprintln!("[cf] skipping {}, a recent solve failed", h);
            return Err(format!("cloudflare challenge for {} recently failed", h));
        }
        cf_note_failure(h);
    }
    let (tx, rx) = oneshot::channel::<String>();
    *PENDING.lock().unwrap() = Some(tx);

    eprintln!("[cf] solving {}", url);
    open_solver(&app, &url)?;
    let _dismiss = SolverDismiss(app.clone());
    if let Some(w) = app.get_webview_window(SOLVER_LABEL) {
        // Raising a window re-enters the platform event loop. Driving that inline from
        // this async task overflowed the main thread's stack and took the app down, so
        // the raise is handed to the main thread and never blocks the solve.
        let raise = app.run_on_main_thread(move || raise_window(&w));
        if let Err(error) = raise {
            eprintln!("[cf] could not raise solver window: {error}");
        } else {
            eprintln!("[cf] raised solver window to front");
        }
    }

    match tokio::time::timeout(Duration::from_secs(90), rx).await {
        Ok(Ok(body)) if body.is_empty() => {
            eprintln!("[cf] CANCELLED {}", url);
            Err("cloudflare challenge dismissed".into())
        }
        Ok(Ok(body)) => {
            eprintln!("[cf] got {} bytes", body.len());
            let cleared = harvest(&app, &url);
            if cleared {
                if let Some(h) = host.as_deref() {
                    cf_clear_failure(h);
                }
            }
            Ok(body)
        }
        _ => {
            PENDING.lock().unwrap().take();
            eprintln!("[cf] TIMEOUT {}", url);
            Err("cloudflare challenge timed out".into())
        }
    }
}
