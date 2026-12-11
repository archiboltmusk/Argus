//! YouTube Music as a real webview, rather than a client rebuilt against innertube.
//!
//! Rebuilding the client means re-earning playlists, radio, likes and video one endpoint at a
//! time, against a service that keeps tightening (PO tokens, range caps). Loading Google's own
//! web app gets all of it at once and keeps working when they change it.

use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

/// Embed and unembed must not interleave. React re-mounts this surface (StrictMode does it on
/// every mount in development), and without serialising, a cleanup can slip between the
/// "already embedded?" check and the build, leaving two queued builds for one label, where the
/// second fails with WindowLabelAlreadyExists and the surface never reports ready.
#[cfg(windows)]
fn embed_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: std::sync::OnceLock<tokio::sync::Mutex<()>> = std::sync::OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

const YTM_LABEL: &str = "argus-ytmusic";
const YTM_URL: &str = "https://music.youtube.com/";
#[cfg(windows)]
const YTM_EMBED_LABEL: &str = "argus-ytmusic-embed";
/// A short-lived hidden window that reads the persisted cookie jar when no music window is open.
const YTM_PROBE_LABEL: &str = "argus-ytmusic-session";
const YTM_BLANK_URL: &str = "about:blank";

#[tauri::command]
pub async fn ytmusic_open(app: AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(YTM_LABEL) {
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let parsed = Url::parse(YTM_URL).map_err(|error| format!("parse url: {error}"))?;
    let data_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("app_data_dir: {error}"))?
        .join("ytmusic");

    let app_for_main = app.clone();
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let mut builder =
            WebviewWindowBuilder::new(&app_for_main, YTM_LABEL, WebviewUrl::External(parsed))
                .title("YouTube Music — Sign In")
                .inner_size(1100.0, 760.0)
                .min_inner_size(760.0, 560.0)
                .center()
                .resizable(true)
                .focused(true);
        #[cfg(any(target_os = "windows", target_os = "macos"))]
        {
            builder = builder.data_directory(data_directory);
        }
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        let _ = data_directory;
        let result = builder
            .build()
            .map(|window| {
                let _ = window.show();
                let _ = window.set_focus();
            })
            .map_err(|error| format!("open YouTube Music window: {error}"));
        let _ = tx.send(result);
    })
    .map_err(|error| format!("run_on_main_thread: {error}"))?;

    rx.recv()
        .map_err(|error| format!("YouTube Music window did not report back: {error}"))?
}

#[tauri::command]
pub async fn ytmusic_close(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(YTM_LABEL) {
        let _ = window.close();
    }
    Ok(())
}

#[tauri::command]
pub fn ytmusic_is_open(app: AppHandle) -> bool {
    app.get_webview_window(YTM_LABEL).is_some()
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AccountCookie {
    pub domain: String,
    pub path: String,
    pub secure: bool,
    pub name: String,
    pub value: String,
}

const GOOGLE_AUTH_COOKIES: &[&str] = &[
    "SID",
    "HSID",
    "SSID",
    "APISID",
    "SAPISID",
    "__Secure-1PSID",
    "__Secure-3PSID",
    "__Secure-1PAPISID",
    "__Secure-3PAPISID",
    "LOGIN_INFO",
];

fn wanted_cookie(domain: &str, name: &str) -> bool {
    let domain = domain.trim_start_matches('.');
    let youtube = domain == "youtube.com" || domain.ends_with(".youtube.com");
    let google = domain == "google.com" || domain.ends_with(".google.com");
    youtube || (google && GOOGLE_AUTH_COOKIES.contains(&name))
}

fn has_auth_cookie(cookies: &[AccountCookie]) -> bool {
    cookies.iter().any(|cookie| {
        matches!(
            cookie.name.as_str(),
            "__Secure-3PAPISID" | "SAPISID" | "__Secure-1PAPISID" | "LOGIN_INFO"
        ) && !cookie.value.is_empty()
    })
}

struct TempCookiePath(std::path::PathBuf);

impl Drop for TempCookiePath {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn parse_netscape_cookies(raw: &str) -> Vec<AccountCookie> {
    raw.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                return None;
            }
            let mut parts = trimmed.split('\t');
            let domain = parts.next()?.trim().to_string();
            let _flag = parts.next()?;
            let path = parts.next()?.trim().to_string();
            let secure = parts.next()?.trim().eq_ignore_ascii_case("TRUE");
            let _expires = parts.next()?;
            let name = parts.next()?.trim().to_string();
            let value = parts.next().unwrap_or_default().trim().to_string();
            if name.is_empty() || !wanted_cookie(&domain, &name) {
                return None;
            }
            Some(AccountCookie {
                domain,
                path: if path.is_empty() { "/".to_string() } else { path },
                secure,
                name,
                value,
            })
        })
        .collect()
}

#[cfg(target_os = "macos")]
fn map_macos_bundle_to_ytdlp(bundle_id: &str) -> Option<String> {
    let id = bundle_id.trim().to_ascii_lowercase();
    match id.as_str() {
        "com.google.chrome" | "com.google.chrome.beta" | "com.google.chrome.canary" => {
            Some("chrome".to_string())
        }
        "com.apple.safari" | "com.apple.safaritechnologypreview" => Some("safari".to_string()),
        "org.mozilla.firefox" | "org.mozilla.firefoxdeveloperedition" | "org.mozilla.nightly" => {
            Some("firefox".to_string())
        }
        "com.brave.browser" | "com.brave.browser.beta" | "com.brave.browser.nightly" => {
            Some("brave".to_string())
        }
        "com.microsoft.edgemac" | "com.microsoft.edgemac.beta" => Some("edge".to_string()),
        "com.vivaldi.vivaldi" => Some("vivaldi".to_string()),
        "com.operasoftware.opera" | "com.operasoftware.operagx" => Some("opera".to_string()),
        "org.chromium.chromium" => Some("chromium".to_string()),
        "company.thebrowser.browser" => {
            let home = std::env::var_os("HOME")?;
            let arc_dir = std::path::PathBuf::from(home)
                .join("Library/Application Support/Arc/User Data");
            if arc_dir.exists() {
                Some(format!("chromium:{}", arc_dir.to_string_lossy()))
            } else {
                None
            }
        }
        _ => None,
    }
}

#[cfg(target_os = "macos")]
fn default_browser_spec() -> Option<String> {
    let home = std::env::var_os("HOME")?;
    let plist_path = std::path::PathBuf::from(home)
        .join("Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist");
    let value = plist::Value::from_file(plist_path).ok()?;
    let handlers = value.as_dictionary()?.get("LSHandlers")?.as_array()?;
    for item in handlers {
        let Some(dict) = item.as_dictionary() else {
            continue;
        };
        let scheme = dict
            .get("LSHandlerURLScheme")
            .and_then(|v| v.as_string())
            .unwrap_or_default();
        if scheme.eq_ignore_ascii_case("https") {
            if let Some(role) = dict.get("LSHandlerRoleAll").and_then(|v| v.as_string()) {
                return map_macos_bundle_to_ytdlp(role);
            }
        }
    }
    None
}

#[cfg(not(target_os = "macos"))]
fn default_browser_spec() -> Option<String> {
    None
}

fn browser_candidates() -> Vec<String> {
    let mut candidates = Vec::new();
    if let Some(default) = default_browser_spec() {
        candidates.push(default);
    }
    for fallback in ["chrome", "safari", "firefox", "brave", "edge", "chromium", "vivaldi", "opera"] {
        if !candidates.iter().any(|existing| existing == fallback) {
            candidates.push(fallback.to_string());
        }
    }
    candidates
}

async fn extract_browser_cookies(
    app: &AppHandle,
    browser: &str,
) -> Result<Vec<AccountCookie>, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or_default();
    let cookie_path = std::env::temp_dir().join(format!(
        "argus-browser-cookies-{}-{stamp}.txt",
        std::process::id()
    ));
    let guard = TempCookiePath(cookie_path.clone());
    let args = vec![
        "--cookies-from-browser".to_string(),
        browser.to_string(),
        "--cookies".to_string(),
        cookie_path.to_string_lossy().into_owned(),
        "--skip-download".to_string(),
        "--no-playlist".to_string(),
        "--quiet".to_string(),
        "--no-warnings".to_string(),
        "https://www.youtube.com/watch?v=jfKfPfyJRdk".to_string(),
    ];
    let output = crate::trailer::run_yt_dlp(
        app,
        args,
        std::time::Duration::from_secs(20),
        "browser cookies",
    )
    .await?;
    if let Ok(raw) = std::fs::read_to_string(&guard.0) {
        let cookies = parse_netscape_cookies(&raw);
        if has_auth_cookie(&cookies) {
            return Ok(cookies);
        }
    }
    let stderr = String::from_utf8_lossy(&output.stderr);
    let detail = stderr.trim();
    if detail.is_empty() {
        Err(format!("No signed-in YouTube session found in {browser}"))
    } else {
        Err(format!("{browser}: {detail}"))
    }
}

pub async fn account_cookies(app: &AppHandle) -> Result<Vec<AccountCookie>, String> {
    if let Some(window) = session_window(app) {
        let cookies = read_cookies(window).await?;
        let parsed = account_cookies_from(cookies);
        if has_auth_cookie(&parsed) {
            return Ok(parsed);
        }
    }

    let mut permission_error: Option<String> = None;
    for browser in browser_candidates() {
        match extract_browser_cookies(app, &browser).await {
            Ok(cookies) => return Ok(cookies),
            Err(error) => {
                let lower = error.to_ascii_lowercase();
                if permission_error.is_none()
                    && (lower.contains("operation not permitted")
                        || lower.contains("permission denied")
                        || lower.contains("keychain"))
                {
                    permission_error = Some(error);
                }
            }
        }
    }

    let _guard = probe_lock().lock().await;
    if let Some(window) = session_window(app) {
        let cookies = read_cookies(window).await?;
        return Ok(account_cookies_from(cookies));
    }
    if let Ok(window) = probe_window(app).await {
        let cookies = read_cookies(window.clone()).await;
        let _ = window.close();
        if let Ok(raw_cookies) = cookies {
            let parsed = account_cookies_from(raw_cookies);
            if has_auth_cookie(&parsed) {
                return Ok(parsed);
            }
        }
    }

    if let Some(error) = permission_error {
        return Err(format!(
            "Could not read YouTube cookies from your browser ({error}). If you use Safari, grant Full Disk Access or sign in with Chrome, Brave, Edge, or Firefox."
        ));
    }

    Err(
        "No signed-in YouTube Music session found in your default browser. Sign in at music.youtube.com in your browser, then choose Use this session."
            .to_string(),
    )
}

fn session_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    #[cfg(windows)]
    let window = app
        .get_webview_window(YTM_EMBED_LABEL)
        .or_else(|| app.get_webview_window(YTM_LABEL));
    #[cfg(not(windows))]
    let window = app.get_webview_window(YTM_LABEL);
    window
}

fn account_cookies_from(cookies: Vec<tauri::webview::Cookie<'static>>) -> Vec<AccountCookie> {
    cookies
        .into_iter()
        .filter_map(|cookie| {
            let name = cookie.name().to_string();
            let domain = cookie.domain().unwrap_or("music.youtube.com").to_string();
            if name.is_empty() || !wanted_cookie(&domain, &name) {
                return None;
            }
            Some(AccountCookie {
                domain,
                path: cookie.path().unwrap_or("/").to_string(),
                secure: cookie.secure() == Some(true),
                name,
                value: cookie.value().to_string(),
            })
        })
        .collect()
}

async fn read_cookies(
    window: tauri::WebviewWindow,
) -> Result<Vec<tauri::webview::Cookie<'static>>, String> {
    tauri::async_runtime::spawn_blocking(move || window.cookies())
        .await
        .map_err(|error| format!("read YouTube Music cookies: {error}"))?
        .map_err(|error| format!("read YouTube Music cookies: {error}"))?
        .pipe_ok()
}

trait PipeOk: Sized {
    fn pipe_ok(self) -> Result<Self, String> {
        Ok(self)
    }
}
impl<T> PipeOk for T {}

fn probe_lock() -> &'static tokio::sync::Mutex<()> {
    static LOCK: std::sync::OnceLock<tokio::sync::Mutex<()>> = std::sync::OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

async fn probe_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(YTM_PROBE_LABEL) {
        return Ok(window);
    }
    let data_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("app_data_dir: {error}"))?
        .join("ytmusic");
    let app_for_main = app.clone();
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let parsed = match Url::parse(YTM_BLANK_URL) {
            Ok(parsed) => parsed,
            Err(error) => {
                let _ = tx.send(Err(format!("parse url: {error}")));
                return;
            }
        };
        let mut builder =
            WebviewWindowBuilder::new(&app_for_main, YTM_PROBE_LABEL, WebviewUrl::External(parsed))
                .title("Argus session")
                .visible(false)
                .skip_taskbar(true)
                .focused(false)
                .resizable(false)
                .decorations(false)
                .shadow(false);
        #[cfg(any(target_os = "windows", target_os = "macos"))]
        {
            builder = builder.data_directory(data_directory);
        }
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        let _ = data_directory;
        let result = builder
            .build()
            .map(|_| ())
            .map_err(|error| format!("restore YouTube Music session: {error}"));
        let _ = tx.send(result);
    })
    .map_err(|error| format!("run_on_main_thread: {error}"))?;
    rx.recv()
        .map_err(|error| format!("session window did not report back: {error}"))??;
    app.get_webview_window(YTM_PROBE_LABEL)
        .ok_or_else(|| "YouTube Music session window disappeared".to_string())
}

/// Embedding puts YouTube Music inside Argus's own window, so the sidebar and title bar stay
/// around it, instead of it being a second window on the taskbar.
///
/// Windows only, and deliberately so. `parent_raw` is a real WS_CHILD there, clipped to the
/// parent's client area; on macOS it is a floating child window that is not clipped, and on
/// Linux there is only `transient_for`. That is the same ceiling multiview already accepts.
/// Multi-webview via tauri's `unstable` feature would embed on more platforms, but it flips
/// every window in the app from WindowContent to WindowChild, which costs frameless
/// edge-resize, drag-drop routing and focus routing. Not worth it for one surface.
#[cfg(windows)]
#[tauri::command]
pub async fn ytmusic_embed(app: AppHandle, geom: crate::mpv::MpvGeometry) -> Result<(), String> {
    let _guard = embed_lock().lock().await;
    if app.get_webview_window(YTM_EMBED_LABEL).is_some() {
        return ytmusic_set_geometry(app, geom).await;
    }

    let parsed = Url::parse(YTM_URL).map_err(|error| format!("parse url: {error}"))?;
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    // HWND wraps a raw pointer and is not Send, so only the numeric handle crosses into the
    // main-thread closure and the HWND is rebuilt there.
    let parent_raw = main.hwnd().map_err(|error| format!("main hwnd: {error}"))?.0 as isize;
    let data_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("app_data_dir: {error}"))?
        .join("ytmusic");

    let app_for_main = app.clone();
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    app.run_on_main_thread(move || {
        let parent = windows::Win32::Foundation::HWND(parent_raw as *mut _);
        let built =
            WebviewWindowBuilder::new(&app_for_main, YTM_EMBED_LABEL, WebviewUrl::External(parsed))
                // Do NOT let this title start with "Argus". mpv.rs finds its own embedded
                // child by enumerating children of the main HWND and matching
                // `class == "mpv"` or `(class.is_empty() && title.starts_with("Argus"))`.
                // A "Argus..." title here risks this webview being taken for mpv and shoved
                // to HWND_BOTTOM or hidden with it.
                .title("YouTube Music")
                .parent_raw(parent)
                .decorations(false)
                .resizable(false)
                .shadow(false)
                // A window.open() or target=_blank inside YouTube Music is cancelled by
                // default, silently. Anything it wants to pop out (a share link, a policy page)
                // belongs in the user's real browser, not a chromeless child of Argus.
                .on_new_window(|url, _features| {
                    let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                    tauri::webview::NewWindowResponse::Deny
                })
                .focused(false)
                // Built hidden on purpose: with no inner_size/position the window would be
                // created at CW_USEDEFAULT and flash full size at the top-left corner before
                // the first set_geometry lands. ytmusic_embed shows it after placing it.
                .visible(false)
                .data_directory(data_directory)
                .build();
        let _ = match built {
            Ok(window) => {
                let _ = window.show();
                tx.send(Ok(()))
            }
            Err(error) => {
                eprintln!("[argus::ytmusic] embed build failed: {error}");
                tx.send(Err(format!("embed YouTube Music: {error}")))
            }
        };
    })
    .map_err(|error| format!("run_on_main_thread: {error}"))?;

    rx.recv()
        .map_err(|error| format!("embed did not report back: {error}"))??;
    ytmusic_set_geometry(app.clone(), geom).await?;
    ytmusic_set_visible(app, true).await
}

/// Argus keeps an inactive view mounted and merely display:none's it for a minute, and a
/// native child window does not honour CSS. Leaving the Music tab therefore has to hide this
/// explicitly, or YouTube Music stays painted over whatever comes next.
#[cfg(windows)]
#[tauri::command]
pub async fn ytmusic_set_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(YTM_EMBED_LABEL) {
        let _ = if visible { window.show() } else { window.hide() };
    }
    Ok(())
}

/// Moves the embedded surface to a CSS rect measured by the page, the same contract the
/// embedded mpv child uses.
#[cfg(windows)]
#[tauri::command]
pub async fn ytmusic_set_geometry(
    app: AppHandle,
    geom: crate::mpv::MpvGeometry,
) -> Result<(), String> {
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    let child = app
        .get_webview_window(YTM_EMBED_LABEL)
        .ok_or_else(|| "YouTube Music is not embedded".to_string())?;
    let parent = main.hwnd().map_err(|error| format!("main hwnd: {error}"))?;
    let hwnd = child.hwnd().map_err(|error| format!("child hwnd: {error}"))?;
    let parent_raw = parent.0 as isize;
    let (x, y, w, h) = crate::multiview::css_to_physical(
        parent_raw,
        geom.css_left,
        geom.css_top,
        geom.css_width,
        geom.css_height,
        geom.css_view_w,
        geom.css_view_h,
    );
    crate::multiview::place_child(hwnd.0 as isize, parent_raw, x, y, w, h);
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
pub async fn ytmusic_unembed(app: AppHandle) -> Result<(), String> {
    let _guard = embed_lock().lock().await;
    if let Some(window) = app.get_webview_window(YTM_EMBED_LABEL) {
        let _ = window.close();
    }
    Ok(())
}
