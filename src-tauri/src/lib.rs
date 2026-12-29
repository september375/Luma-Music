mod artwork;
mod audio;
mod database;
mod innertube;
mod integrations;
#[cfg(windows)]
mod windows_player;

#[cfg(windows)]
#[tauri::command]
fn windows_audio(
    player: State<'_, windows_player::Player>,
    data: String,
    events: tauri::ipc::Channel<String>,
) -> Result<()> {
    player.control(data, events)
}

#[cfg(not(windows))]
#[tauri::command]
fn windows_audio() -> Result<()> {
    Err("Windows only.".into())
}

use database::{Db, Result};
use tauri::{Manager, State};

#[tauri::command]
async fn music_browse(
    music: State<'_, innertube::Music>,
    mode: String,
    q: String,
    page: String,
) -> Result<serde_json::Value> {
    let client = music.inner().clone();
    tauri::async_runtime::spawn(async move { client.browse(&mode, &q, &page).await })
        .await
        .map_err(|_| "Could not complete the search.")?
}

#[tauri::command]
async fn music_audio(music: State<'_, innertube::Music>, id: String) -> Result<serde_json::Value> {
    let client = music.inner().clone();
    tauri::async_runtime::spawn(async move { client.audio(&id).await })
        .await
        .map_err(|_| "YouTube Music playback unavailable.")?
}

#[tauri::command]
async fn music_part(
    music: State<'_, innertube::Music>,
    ticket: u64,
    offset: u64,
) -> Result<tauri::ipc::Response> {
    let client = music.inner().clone();
    tauri::async_runtime::spawn(async move { client.part(ticket, offset).await })
        .await
        .map_err(|_| "Audio transfer failed.")?
        .map(tauri::ipc::Response::new)
}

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
            #[cfg(desktop)]
            {
                app.manage(integrations::Discord::default());
                if option_env!("LUMA_UPDATE_PUBLIC_KEY").is_some() {
                    app.handle()
                        .plugin(tauri_plugin_updater::Builder::new().build())?;
                }
                if let Err(e) = integrations::tray(app) {
                    eprintln!("Tray unavailable: {e}");
                }
            }
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(innertube::client().map_err(std::io::Error::other)?);
            #[cfg(windows)]
            app.manage(windows_player::Player::default());
            app.manage(Db(dir.join("luma.sqlite")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            integrations::lyrics_lookup,
            integrations::presence,
            integrations::latest_version,
            integrations::open_releases,
            integrations::signed_update,
            artwork::cover_sample,
            audio::decode_audio,
            library,
            music_browse,
            music_audio,
            music_part,
            windows_audio
        ])
        .run(tauri::generate_context!())
        .expect("Luma could not start")
}
