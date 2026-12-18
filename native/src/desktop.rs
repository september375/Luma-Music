use super::*;
use discord_rich_presence::{activity::Activity, DiscordIpc, DiscordIpcClient};
use tray_icon::{
    menu::{Menu, MenuEvent, MenuItem},
    Icon, TrayIcon, TrayIconBuilder,
};
use windows::{
    Foundation::TypedEventHandler,
    Media::{
        MediaPlaybackStatus, MediaPlaybackType, Playback::MediaPlayer,
        SystemMediaTransportControls as Controls, SystemMediaTransportControlsButton as Button,
        SystemMediaTransportControlsButtonPressedEventArgs as Args,
    },
};
type Presence = (String, String, String);
pub struct Desktop {
    check_at: Instant,
    _tray: Option<TrayIcon>,
    media: Option<(MediaPlayer, Controls)>,
    last: (u64, bool, String),
    discord: Sender<Presence>,
}
fn tray() -> Option<TrayIcon> {
    let menu = Menu::new();
    for (key, name) in [
        ("show", "Show Luma"),
        ("toggle", "Play / Pause"),
        ("prev", "Previous"),
        ("next", "Next"),
        ("quit", "Quit"),
    ] {
        menu.append(&MenuItem::with_id(key, name, true, None))
            .ok()?;
    }
    let data = image::load_from_memory(include_bytes!("../../src-tauri/icons/32x32.png"))
        .ok()?
        .into_rgba8();
    let icon = Icon::from_rgba(data.into_raw(), 32, 32).ok()?;
    TrayIconBuilder::new()
        .with_icon(icon)
        .with_tooltip("Luma Music")
        .with_menu(Box::new(menu))
        .build()
        .ok()
}
fn media(tx: Sender<Event>) -> windows::core::Result<(MediaPlayer, Controls)> {
    let mp = MediaPlayer::new()?;
    mp.CommandManager()?.SetIsEnabled(false)?;
    let c = mp.SystemMediaTransportControls()?;
    c.SetIsEnabled(true)?;
    c.SetIsNextEnabled(true)?;
    c.SetIsPreviousEnabled(true)?;
    c.SetIsPlayEnabled(true)?;
    c.SetIsPauseEnabled(true)?;
    c.ButtonPressed(&TypedEventHandler::<Controls, Args>::new(move |_, args| {
        if let Some(args) = args {
            let op = match args.Button()? {
                Button::Play => "play",
                Button::Pause => "pause",
                Button::Next => "next",
                Button::Previous => "prev",
                _ => return Ok(()),
            };
            let _ = tx.send(Event::Act(op.to_string()));
        }
        Ok(())
    }))?;
    Ok((mp, c))
}
fn publish(c: &Controls, p: &Player) -> windows::core::Result<()> {
    let display = c.DisplayUpdater()?;
    display.SetType(MediaPlaybackType::Music)?;
    let music = display.MusicProperties()?;
    music.SetTitle(&p.get_song().as_str().into())?;
    music.SetArtist(&p.get_artist().as_str().into())?;
    display.Update()?;
    c.SetPlaybackStatus(if p.get_playing() {
        MediaPlaybackStatus::Playing
    } else {
        MediaPlaybackStatus::Paused
    })
}
impl Desktop {
    pub fn new(tx: Sender<Event>) -> Self {
        let (discord, rx) = mpsc::channel::<Presence>();
        std::thread::spawn(move || {
            let mut ipc: Option<DiscordIpcClient> = None;
            while let Ok((client, title, artist)) = rx.recv() {
                if let Some(mut old) = ipc.take() {
                    let _ = old.close();
                }
                if client.is_empty() || title.is_empty() {
                    continue;
                }
                if let Ok(mut socket) = DiscordIpcClient::new(&client) {
                    if socket.connect().is_ok()
                        && socket
                            .set_activity(Activity::new().details(&title).state(&artist))
                            .is_ok()
                    {
                        ipc = Some(socket);
                    }
                }
            }
        });
        Self {
            check_at: Instant::now(),
            _tray: tray(),
            media: media(tx).ok(),
            last: Default::default(),
            discord,
        }
    }
    pub fn poll(&mut self, p: &Player, state: &mut State) {
        if state.room["autoPause"] == true
            && p.get_playing()
            && self.check_at.elapsed().as_millis() > 1250
        {
            self.check_at = Instant::now();
            if competing_sound().unwrap_or(false) {
                state.action(p, "pause");
                p.set_status("Paused for another Windows audio session".into());
            }
        }
        while let Ok(e) = GlobalHotKeyEvent::receiver().try_recv() {
            if e.state == HotKeyState::Pressed {
                state.action(p, "toggle")
            }
        }
        while let Ok(e) = MenuEvent::receiver().try_recv() {
            match e.id().as_ref() {
                "show" => {
                    p.window().set_minimized(false);
                    let _ = p.show();
                }
                "quit" => {
                    let _ = slint::quit_event_loop();
                }
                op => state.action(p, op),
            }
        }
        let id = if state.room["private"] == true {
            ""
        } else {
            text(&state.room, "discord")
        };
        if self.last.0 == state.serial && self.last.1 == p.get_playing() && self.last.2 == id {
            return;
        }
        self.last = (state.serial, p.get_playing(), id.to_owned());
        if let Some((_, c)) = &self.media {
            let _ = publish(c, p);
        }
        let _ = self.discord.send((
            id.into(),
            if p.get_playing() {
                p.get_song().chars().take(64).collect()
            } else {
                String::new()
            },
            p.get_artist().chars().take(64).collect(),
        ));
    }
}
use global_hotkey::{hotkey::HotKey, GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState};
thread_local! {static KEY: std::cell::RefCell<Option<(GlobalHotKeyManager,HotKey)>>=Default::default();}
pub fn settings(k: &str, input: &str, r: &mut Value) -> String {
    if k == "Hotkey" {
        if input.is_empty() {
            KEY.with(|c| {
                if let Some((m, h)) = c.take() {
                    let _ = m.unregister(h);
                }
            });
            r[k] = Value::Null;
            return "Shortcut cleared".into();
        }
        let Ok(h) = input.parse::<HotKey>() else {
            return "Invalid shortcut".into();
        };
        let Ok(m) = GlobalHotKeyManager::new() else {
            return "Shortcuts unavailable".into();
        };
        if m.register(h).is_err() {
            return "Shortcut unavailable".into();
        }
        KEY.with(|c| {
            if let Some((m, h)) = c.replace(Some((m, h))) {
                let _ = m.unregister(h);
            }
        });
        r[k] = json!(input);
        return "Shortcut set".into();
    }
    use std::os::windows::process::CommandExt;
    let enable = r[k] != true;
    let mut cmd = std::process::Command::new("reg.exe");
    cmd.creation_flags(0x08000000).args([
        if enable { "add" } else { "delete" },
        r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
        "/v",
        "LumaNative",
        "/f",
    ]);
    if enable {
        let Ok(exe) = std::env::current_exe() else {
            return "Missing executable".into();
        };
        cmd.args([
            "/t",
            "REG_SZ",
            "/d",
            &format!("\"{}\" --minimized", exe.display()),
        ]);
    }
    if cmd.status().is_ok_and(|s| s.success()) {
        r[k] = json!(enable);
        format!("Start at login: {enable}")
    } else {
        "Startup setting failed".into()
    }
}

fn competing_sound() -> windows::core::Result<bool> {
    use windows::{
        core::Interface,
        Win32::{Media::Audio::*, System::Com::*},
    };
    // All interfaces stay on the UI thread and are dropped before returning.
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let endpoint = devices.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
        let manager: IAudioSessionManager2 = endpoint.Activate(CLSCTX_ALL, None)?;
        let sessions = manager.GetSessionEnumerator()?;
        for i in 0..sessions.GetCount()? {
            let session = sessions.GetSession(i)?;
            if session.GetState()? == AudioSessionStateActive {
                let pid = session.cast::<IAudioSessionControl2>()?.GetProcessId()?;
                if pid != 0 && pid != std::process::id() {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
}

pub fn accent() -> Option<slint::Color> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("reg.exe")
        .creation_flags(0x08000000)
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\DWM",
            "/v",
            "AccentColor",
        ])
        .output()
        .ok()?;
    let data = String::from_utf8_lossy(&out.stdout);
    let n =
        u32::from_str_radix(data.split_whitespace().last()?.trim_start_matches("0x"), 16).ok()?;
    Some(slint::Color::from_rgb_u8(
        n as u8,
        (n >> 8) as u8,
        (n >> 16) as u8,
    ))
}
