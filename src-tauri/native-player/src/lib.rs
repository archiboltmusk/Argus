use tauri::{
    plugin::{Builder, PluginHandle, TauriPlugin},
    Manager, Runtime, State,
};

struct NativePlayer<R: Runtime>(PluginHandle<R>);

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_native_player);

#[tauri::command]
async fn request<R: Runtime>(
    _app: tauri::AppHandle<R>,
    state: State<'_, NativePlayer<R>>,
    method: String,
    payload: serde_json::Value,
) -> Result<serde_json::Value, String> {
    if !matches!(method.as_str(), "load" | "control" | "snapshot" | "close") {
        return Err("Unsupported native player operation".into());
    }
    state
        .0
        .run_mobile_plugin(&method, payload)
        .map_err(|e| e.to_string())
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("native-player")
        .invoke_handler(tauri::generate_handler![request])
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin("app.argus.player", "NativePlayerPlugin")?;
            #[cfg(target_os = "ios")]
            let handle = api.register_ios_plugin(init_plugin_native_player)?;
            #[cfg(any(target_os = "android", target_os = "ios"))]
            app.manage(NativePlayer(handle));
            let _ = (app, api);
            Ok(())
        })
        .build()
}
