use std::sync::Mutex;
use tauri::Manager;

/// FCM/APNs device token captured by the native push integration.
/// Native code (Android FirebaseMessagingService / iOS AppDelegate) calls `set_push_token`;
/// the web layer reads it with `get_push_token` and registers it with the API.
#[derive(Default)]
struct PushState(Mutex<Option<PushToken>>);

#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct PushToken {
    token: String,
    platform: String,
}

#[tauri::command]
fn get_push_token(state: tauri::State<'_, PushState>) -> Option<PushToken> {
    state.0.lock().ok().and_then(|t| t.clone())
}

#[tauri::command]
fn set_push_token(state: tauri::State<'_, PushState>, token: String, platform: String) {
    if let Ok(mut t) = state.0.lock() {
        *t = Some(PushToken { token, platform });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(PushState::default())
        .setup(|app| {
            // Stronghold derives its vault key with Argon2 using a per-install salt file.
            let salt_path = app
                .path()
                .app_local_data_dir()
                .expect("could not resolve app local data path")
                .join("salt.txt");
            app.handle()
                .plugin(tauri_plugin_stronghold::Builder::with_argon2(&salt_path).build())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_push_token, set_push_token])
        .run(tauri::generate_context!())
        .expect("error while running Scholarity");
}
