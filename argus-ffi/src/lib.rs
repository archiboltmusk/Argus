pub mod iptv;
pub mod store;

use argus_core::{parser, scoring, trust, RankedPicker, Rejection, ScoreOptions, Stream, TrustOptions};
use serde::Serialize;
use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use store::{ArgusStore, SyncSnapshot};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PipelineOut {
    picker: RankedPicker,
    rejected: Vec<Rejection>,
}

fn cstr_to_str<'a>(ptr: *const c_char) -> Option<&'a str> {
    if ptr.is_null() {
        return None;
    }
    unsafe { CStr::from_ptr(ptr) }.to_str().ok()
}

fn string_to_c(s: String) -> *mut c_char {
    CString::new(s)
        .unwrap_or_else(|_| CString::new("{\"error\":\"interior nul\"}").unwrap())
        .into_raw()
}

#[no_mangle]
pub extern "C" fn argus_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        unsafe {
            let _ = CString::from_raw(ptr);
        }
    }
}

#[no_mangle]
pub extern "C" fn argus_ffi_version() -> *mut c_char {
    string_to_c(env!("CARGO_PKG_VERSION").to_string())
}

#[no_mangle]
pub extern "C" fn argus_rank_streams_json(
    streams_json: *const c_char,
    trust_opts_json: *const c_char,
    score_opts_json: *const c_char,
) -> *mut c_char {
    let raw_str = cstr_to_str(streams_json).unwrap_or("[]");
    let raw: Vec<Stream> = match serde_json::from_str(raw_str) {
        Ok(v) => v,
        Err(e) => return string_to_c(format!("{{\"error\":\"{e}\"}}")),
    };
    let trust_opts: TrustOptions = cstr_to_str(trust_opts_json)
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();
    let score_opts: ScoreOptions = cstr_to_str(score_opts_json)
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_default();

    let parsed: Vec<_> = raw.into_iter().map(parser::parse_stream).collect();
    let trust_res = trust::apply_trust(parsed, &trust_opts);
    let corpus = scoring::compute_corpus_stats(&trust_res.keep, &score_opts);
    let scored: Vec<_> = trust_res
        .keep
        .into_iter()
        .map(|p| scoring::score_stream(p, &score_opts, &corpus))
        .collect();
    let picker = scoring::rank_and_pick(
        scored,
        &score_opts.active_debrids,
        score_opts.respect_addon_order,
    );

    let out = PipelineOut {
        picker,
        rejected: trust_res.rejected,
    };
    string_to_c(serde_json::to_string(&out).unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}")))
}

#[no_mangle]
pub extern "C" fn argus_parse_m3u_json(m3u_text: *const c_char) -> *mut c_char {
    let input = cstr_to_str(m3u_text).unwrap_or("");
    let channels = iptv::parse_m3u(input);
    string_to_c(serde_json::to_string(&channels).unwrap_or_else(|_| "[]".to_string()))
}

#[no_mangle]
pub extern "C" fn argus_store_open(db_path: *const c_char) -> *mut ArgusStore {
    let Some(path) = cstr_to_str(db_path) else {
        return std::ptr::null_mut();
    };
    match ArgusStore::open(path) {
        Ok(s) => Box::into_raw(Box::new(s)),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "C" fn argus_store_close(handle: *mut ArgusStore) {
    if !handle.is_null() {
        unsafe {
            let _ = Box::from_raw(handle);
        }
    }
}

#[no_mangle]
pub extern "C" fn argus_store_upsert_progress(
    handle: *mut ArgusStore,
    profile_id: *const c_char,
    media_key: *const c_char,
    position_seconds: f64,
    duration_seconds: f64,
    device_id: *const c_char,
) -> i32 {
    if handle.is_null() {
        return -1;
    }
    let store = unsafe { &*handle };
    let profile = cstr_to_str(profile_id).unwrap_or("default");
    let key = match cstr_to_str(media_key) {
        Some(k) => k,
        None => return -2,
    };
    let dev = cstr_to_str(device_id).unwrap_or("local");
    match store.upsert_progress(profile, key, position_seconds, duration_seconds, dev) {
        Ok(()) => 0,
        Err(_) => -3,
    }
}

#[no_mangle]
pub extern "C" fn argus_store_get_progress_json(
    handle: *mut ArgusStore,
    profile_id: *const c_char,
    media_key: *const c_char,
) -> *mut c_char {
    if handle.is_null() {
        return string_to_c("null".to_string());
    }
    let store = unsafe { &*handle };
    let profile = cstr_to_str(profile_id).unwrap_or("default");
    let key = cstr_to_str(media_key).unwrap_or("");
    match store.get_progress(profile, key) {
        Ok(Some(rec)) => string_to_c(serde_json::to_string(&rec).unwrap_or_else(|_| "null".to_string())),
        _ => string_to_c("null".to_string()),
    }
}

#[no_mangle]
pub extern "C" fn argus_store_list_profiles_json(handle: *mut ArgusStore) -> *mut c_char {
    if handle.is_null() {
        return string_to_c("[]".to_string());
    }
    let store = unsafe { &*handle };
    match store.list_profiles() {
        Ok(list) => string_to_c(serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string())),
        Err(_) => string_to_c("[]".to_string()),
    }
}

#[no_mangle]
pub extern "C" fn argus_store_upsert_profile(
    handle: *mut ArgusStore,
    id: *const c_char,
    name: *const c_char,
    avatar_color: *const c_char,
    is_kids: i32,
) -> i32 {
    if handle.is_null() {
        return -1;
    }
    let store = unsafe { &*handle };
    let id = match cstr_to_str(id) {
        Some(s) => s,
        None => return -2,
    };
    let name = cstr_to_str(name).unwrap_or("Profile");
    let color = cstr_to_str(avatar_color).unwrap_or("#EAB06B");
    match store.upsert_profile(id, name, color, is_kids != 0) {
        Ok(()) => 0,
        Err(_) => -3,
    }
}

#[no_mangle]
pub extern "C" fn argus_store_export_sync_json(
    handle: *mut ArgusStore,
    profile_id: *const c_char,
) -> *mut c_char {
    if handle.is_null() {
        return string_to_c("{}".to_string());
    }
    let store = unsafe { &*handle };
    let profile = cstr_to_str(profile_id).unwrap_or("default");
    match store.export_sync(profile) {
        Ok(snap) => string_to_c(serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string())),
        Err(_) => string_to_c("{}".to_string()),
    }
}

#[no_mangle]
pub extern "C" fn argus_store_import_sync_json(
    handle: *mut ArgusStore,
    profile_id: *const c_char,
    snapshot_json: *const c_char,
) -> i32 {
    if handle.is_null() {
        return -1;
    }
    let store = unsafe { &*handle };
    let profile = cstr_to_str(profile_id).unwrap_or("default");
    let snap_str = match cstr_to_str(snapshot_json) {
        Some(s) => s,
        None => return -2,
    };
    let snap: SyncSnapshot = match serde_json::from_str(snap_str) {
        Ok(s) => s,
        Err(_) => return -3,
    };
    match store.import_sync(profile, &snap) {
        Ok(()) => 0,
        Err(_) => -4,
    }
}

#[no_mangle]
pub extern "C" fn argus_spec_version() -> *mut c_char {
    string_to_c(argus_spec::CONTRACT_VERSION.to_string())
}

#[no_mangle]
pub extern "C" fn argus_build_page_json(
    page_id_json: *const c_char,
    platform_json: *const c_char,
    width_dp: u32,
) -> *mut c_char {
    let page_raw = cstr_to_str(page_id_json).unwrap_or("\"home\"");
    let plat_raw = cstr_to_str(platform_json).unwrap_or("\"android_phone\"");
    let page_id: argus_spec::pages::PageId =
        serde_json::from_str(page_raw).unwrap_or(argus_spec::pages::PageId::Home);
    let platform: argus_spec::TargetPlatform =
        serde_json::from_str(plat_raw).unwrap_or(argus_spec::TargetPlatform::AndroidPhone);
    let spec = argus_spec::pages::build_skeleton_page(page_id, platform, width_dp);
    string_to_c(serde_json::to_string(&spec).unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}")))
}

#[no_mangle]
pub extern "C" fn argus_resolve_mkv_route_json(
    platform_json: *const c_char,
    probe_json: *const c_char,
) -> *mut c_char {
    let plat_raw = cstr_to_str(platform_json).unwrap_or("\"android_phone\"");
    let probe_raw = cstr_to_str(probe_json).unwrap_or("{}");
    let platform: argus_spec::TargetPlatform =
        serde_json::from_str(plat_raw).unwrap_or(argus_spec::TargetPlatform::AndroidPhone);
    let probe: argus_spec::mkv::MkvProbe = match serde_json::from_str(probe_raw) {
        Ok(p) => p,
        Err(e) => return string_to_c(format!("{{\"error\":\"{e}\"}}")),
    };
    let route = argus_spec::mkv::resolve_mkv_route(platform, &probe);
    string_to_c(serde_json::to_string(&route).unwrap_or_else(|e| format!("{{\"error\":\"{e}\"}}")))
}
