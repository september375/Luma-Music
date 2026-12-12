mod api;
mod audio;
mod database;
mod embed;
use api::Service;
use database::{Db, Result};
use std::time::Duration;
use tauri::{Manager, State};
use tokio::sync::{watch, Mutex};
#[tauri::command]
async fn library(service: State<'_, Service>, data: Option<String>) -> Result<String> {
    let db = Db(service.db.0.clone());
    tauri::async_runtime::spawn_blocking(move || db.state(data))
        .await
        .map_err(|_| "Library task failed")?
}
#[tauri::command]
async fn clear(service: State<'_, Service>) -> Result<()> {
    service.db.clear()
}
#[tauri::command]
async fn durations(
    service: State<'_, Service>,
    ids: Vec<String>,
    limit: u32,
) -> Result<serde_json::Value> {
    let mut rx = service.changes.subscribe();
    tokio::select! {
        _=rx.changed()=>Err("Cancelled".into()),
        r=service.durations(ids,limit)=>r
    }
}
#[tauri::command]
async fn art(service: State<'_, Service>, path: String, limit: u32) -> Result<String> {
    service.art(path, limit).await
}
#[tauri::command]
fn cancel(service: State<'_, Service>) {
    service.changes.send_modify(|n| *n = n.wrapping_add(1));
}
#[tauri::command]
async fn browse(
    service: State<'_, Service>,
    mode: String,
    q: String,
    page: String,
    region: String,
    limit: u32,
) -> Result<serde_json::Value> {
    let mut rx = service.changes.subscribe();
    tokio::select! {_=rx.changed()=>Err("Cancelled".into()),r=service.browse(&mode,&q,&page,&region,limit)=>r}
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Service {
                db: Db(dir.join("luma.sqlite")),
                client: reqwest::Client::builder()
                    .timeout(Duration::from_secs(15))
                    .redirect(reqwest::redirect::Policy::none())
                    .build()?,
                changes: watch::channel(0).0,
                serial: Mutex::new(()),
                artwork: (0..8).map(|_| Mutex::new(())).collect(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            audio::decode_audio,
            embed::player_shell,
            library,
            clear,
            art,
            cancel,
            durations,
            browse
        ])
        .run(tauri::generate_context!())
        .expect("Luma could not start")
}
