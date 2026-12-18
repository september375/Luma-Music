// Only this process owns the portable helper. The UI sends player controls,
// never executable paths, command-line arguments or media URLs.
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
};
use tauri::ipc::Channel;

type Sink = Arc<Mutex<Option<(String, Channel<String>)>>>;
#[derive(Default)]
pub struct Player(pub Mutex<Option<Session>>);

pub struct Session {
    process: Child,
    current: Sink,
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

impl Session {
    fn start() -> Result<Self, String> {
        let app = std::env::current_exe().map_err(|_| "Cannot locate Luma.")?;
        let dir = app
            .parent()
            .ok_or("No application directory.")?
            .join("player");
        let java = dir.join("runtime/bin/java.exe");
        if !java.is_file() || !dir.join("libmpv-2.dll").is_file() {
            return Err(
                "Extract the whole Windows ZIP. Keep the player folder beside luma-music.exe."
                    .into(),
            );
        }
        let mut cmd = Command::new(java);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut process = cmd
            .current_dir(&dir)
            .args([
                "-Xms8m",
                "-XX:TieredStopAtLevel=1",
                "-XX:MinHeapFreeRatio=15",
                "-XX:MaxHeapFreeRatio=35",
                "-Xmx128m",
                "-XX:+UseSerialGC",
                "-Dfile.encoding=UTF-8",
                "-cp",
                "classes;lib/*",
                "io.shadowshady.lumamusic.PlayerKt",
            ])
            .env_remove("JAVA_TOOL_OPTIONS")
            .env_remove("_JAVA_OPTIONS")
            .env_remove("JDK_JAVA_OPTIONS")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "Could not start the Windows music engine.")?;
        let stdout = process.stdout.take().ok_or("No audio response channel.")?;
        let current: Sink = Default::default();
        let output = current.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let Ok(event) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                let Ok(sink) = output.lock() else { break };
                if let Some((key, tx)) = sink.as_ref() {
                    if event["request"].as_str() == Some(key.as_str()) {
                        let _ = tx.send(line);
                    }
                }
            }
            if let Ok(mut sink) = output.lock() {
                if let Some((key, tx)) = sink.take() {
                    let _=tx.send(json!({"request":key,"event":"error","detail":"Windows audio stopped. Press Play to restart it."}).to_string());
                }
            }
        });
        Ok(Self { process, current })
    }
}

impl Player {
    pub fn control(&self, data: String, events: Channel<String>) -> Result<(), String> {
        if data.len() > 1024 {
            return Err("Invalid playback data".into());
        }
        let msg: Value = serde_json::from_str(&data).map_err(|_| "Invalid playback data")?;
        let op = msg["op"].as_str().unwrap_or_default();
        let key = msg["request"].as_str().unwrap_or_default();
        if !matches!(
            op,
            "load" | "play" | "pause" | "release" | "seek" | "volume" | "prime" | "idle"
        ) || key.is_empty()
            || !key.bytes().all(|c| c.is_ascii_digit())
        {
            return Err("Invalid playback control".into());
        }
        let mut state = self.0.lock().map_err(|_| "Audio unavailable")?;
        if state
            .as_mut()
            .is_some_and(|s| !matches!(s.process.try_wait(), Ok(None)))
        {
            *state = None;
        }
        let preview = op == "prime" && key == "0";
        if op == "idle" {
            // The delayed release may race a new song. An active or paused
            // session always owns its event channel and must survive.
            let idle = match state.as_ref() {
                Some(s) => s.current.lock().map_err(|_| "Audio unavailable")?.is_none(),
                None => false,
            };
            if idle {
                let old = state.take();
                drop(state);
                drop(old);
            }
            return Ok(());
        }
        if state.is_none() && op == "load" {
            *state = Some(Session::start()?);
        }
        let Some(s) = state.as_mut() else {
            return Ok(());
        };
        if !preview {
            let mut sink = s.current.lock().map_err(|_| "Audio unavailable")?;
            if op == "load" {
                *sink = Some((key.to_owned(), events));
            } else if sink.as_ref().is_none_or(|(id, _)| id != key) {
                return Ok(());
            } else if op == "release" {
                *sink = None;
            }
        }
        writeln!(
            s.process.stdin.as_mut().ok_or("Audio unavailable")?,
            "{msg}"
        )
        .map_err(|_| "Windows audio disconnected. Press Play to reconnect.".into())
    }
}

