mod audio;
mod database;

use database::{Db, Result};
use tauri::{Manager, State};

#[tauri::command]
async fn library(db: State<'_, Db>, data: Option<String>) -> Result<String> {
    let db = Db(db.inner().0.clone());
    tauri::async_runtime::spawn_blocking(move || db.state(data))
        .await
        .map_err(|_| "Library task failed")?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Db(dir.join("luma.sqlite")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![audio::decode_audio, library])
        .run(tauri::generate_context!())
        .expect("Luma could not start")
}
