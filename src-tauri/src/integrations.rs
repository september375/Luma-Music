use crate::database::Result;
use serde_json::Value;
use std::time::Duration;

fn http() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent("LumaMusic/1.2 (https://github.com/september375/Luma-Music)")
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn lyrics_lookup(
    title: String,
    artist: String,
    album: String,
    duration: u32,
) -> Result<String> {
    if title.trim().is_empty() || artist.trim().is_empty() {
        return Err("Missing title or artist".into());
    }
    let mut params = vec![("track_name", title), ("artist_name", artist)];
    if !album.is_empty() {
        params.push(("album_name", album));
    }
    if duration > 0 {
        params.push(("duration", duration.to_string()));
    }
    let result: Value = http()?
        .get("https://lrclib.net/api/get")
        .query(&params)
        .send()
        .await
        .map_err(|_| "Cannot reach LRCLIB")?
        .error_for_status()
        .map_err(|_| "No matching lyrics. Try an LRC file.")?
        .json()
        .await
        .map_err(|_| "Invalid lyrics response")?;
    result["syncedLyrics"]
        .as_str()
        .filter(|s| s.len() <= 500000)
        .map(String::from)
        .ok_or_else(|| "No timed lyrics available".into())
}
#[cfg(desktop)]
use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
#[cfg(desktop)]
#[derive(Default)]
pub struct Discord(std::sync::Mutex<Option<DiscordIpcClient>>);
#[tauri::command]
pub async fn presence(
    app: tauri::AppHandle,
    client: String,
    title: String,
    artist: String,
) -> Result<()> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        return tauri::async_runtime::spawn_blocking(move || {
            let state = app.state::<Discord>();
            let mut slot = state.0.lock().map_err(|_| "Discord is busy")?;
            if let Some(mut prior) = slot.take() {
                let _ = prior.close();
            }
            if title.is_empty() {
                return Ok(());
            }
            if !(16..=20).contains(&client.len()) || !client.bytes().all(|c| c.is_ascii_digit()) {
                return Err("Set a Discord application ID".into());
            }
            let mut ipc = DiscordIpcClient::new(&client).map_err(|_| "Invalid application ID")?;
            ipc.connect()
                .map_err(|_| "Open Discord to share playback")?;
            let title = title.chars().take(64).collect::<String>();
            let artist = artist.chars().take(64).collect::<String>();
            ipc.set_activity(activity::Activity::new().details(&title).state(&artist))
                .map_err(|_| "Discord rejected the track")?;
            *slot = Some(ipc);
            Ok(())
        })
        .await
        .map_err(|_| "Discord unavailable")?;
    }
    #[cfg(mobile)]
    {
        let _ = (app, client, title, artist);
        Ok(())
    }
}
#[cfg(desktop)]
pub fn tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::{
        menu::{Menu, MenuItem},
        tray::TrayIconBuilder,
        Emitter, Manager,
    };
    let menu = Menu::new(app)?;
    for (id, text) in [
        ("show", "Show Luma"),
        ("toggle", "Play / Pause"),
        ("prev", "Previous"),
        ("next", "Next"),
        ("hide", "Hide window"),
        ("quit", "Quit"),
    ] {
        menu.append(&MenuItem::with_id(app, id, text, true, None::<&str>)?)?;
    }
    let mut tray = TrayIconBuilder::new().menu(&menu).tooltip("Luma Music");
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(|app, event| {
        if let Some(w) = app.get_webview_window("main") {
            match event.id().as_ref() {
                "show" => {
                    let _ = w.show();
                    let _ = w.unminimize();
                    let _ = w.set_focus();
                }
                "hide" => {
                    let _ = w.hide();
                }
                "quit" => {
                    let _ = w.emit("luma-control", "quit");
                }
                cmd => {
                    let _ = w.emit("luma-control", cmd);
                }
            }
        }
    })
    .build(app)?;
    Ok(())
}
#[tauri::command]
pub async fn latest_version() -> Result<String> {
    let data: Value = http()?
        .get("https://api.github.com/repos/september375/Luma-Music/releases/latest")
        .send()
        .await
        .map_err(|_| "Cannot reach GitHub")?
        .error_for_status()
        .map_err(|_| "Release unavailable")?
        .json()
        .await
        .map_err(|_| "Invalid release response")?;
    fn parts(v: &str) -> Option<[u32; 3]> {
        let mut it = v.trim_start_matches('v').split('.');
        Some([
            it.next()?.parse().ok()?,
            it.next()?.parse().ok()?,
            it.next().unwrap_or("0").parse().ok()?,
        ])
    }
    let tag = data["tag_name"].as_str().ok_or("Missing version")?;
    Ok(
        if parts(tag).ok_or("Unknown version")? > parts(env!("CARGO_PKG_VERSION")).unwrap() {
            tag.to_owned()
        } else {
            String::new()
        },
    )
}
#[tauri::command]
pub fn open_releases() -> Result<()> {
    #[cfg(desktop)]
    {
        use std::process::Command;
        #[cfg(windows)]
        let binary = "explorer.exe";
        #[cfg(target_os = "linux")]
        let binary = "xdg-open";
        #[cfg(target_os = "macos")]
        let binary = "open";
        Command::new(binary)
            .arg("https://github.com/september375/Luma-Music/releases/latest")
            .spawn()
            .map_err(|_| "Cannot open browser")?;
    }
    Ok(())
}
#[tauri::command]
pub async fn signed_update(app: tauri::AppHandle, install: bool) -> Result<String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_updater::UpdaterExt;
        let Some(key) = option_env!("LUMA_UPDATE_PUBLIC_KEY").filter(|k| !k.trim().is_empty())
        else {
            return Err("Unsigned distribution".into());
        };
        let updater = app
            .updater_builder()
            .pubkey(key)
            .endpoints(vec![
                "https://github.com/september375/Luma-Music/releases/latest/download/latest.json"
                    .parse()
                    .unwrap(),
            ])
            .map_err(|e| e.to_string())?
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| e.to_string())?;
        if let Some(update) = updater.check().await.map_err(|e| e.to_string())? {
            if install {
                update
                    .download_and_install(|_, _| {}, || {})
                    .await
                    .map_err(|e| e.to_string())?;
                app.restart();
            }
            return Ok(update.version);
        }
        Ok(String::new())
    }
    #[cfg(mobile)]
    {
        let _ = (app, install);
        Err("Use Android releases".into())
    }
}
