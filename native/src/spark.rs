use super::*;
use std::hash::{Hash, Hasher};
fn row(k: &str, name: &str, detail: impl ToString) -> Value {
    json!({"id":k,"kind":"Action","title":name,"artist":detail.to_string()})
}
pub fn peak_value(freq: u32, q: u32, gain: i32) -> u32 {
    freq.clamp(30, 16000) | q.clamp(1, 100) << 14 | ((gain.clamp(-12, 12) + 12) as u32) << 21
}
fn ram() -> String {
    #[cfg(target_os = "linux")]
    if let Ok(data) = fs::read_to_string("/proc/self/status") {
        if let Some(v) = data.lines().find(|l| l.starts_with("VmRSS:")) {
            return v.into();
        }
    }
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::{
            ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS},
            Threading::GetCurrentProcess,
        };
        let mut v = PROCESS_MEMORY_COUNTERS::default();
        let n = std::mem::size_of_val(&v) as u32;
        v.cb = n;
        if GetProcessMemoryInfo(GetCurrentProcess(), &mut v, n).is_ok() {
            return format!("{:.1} MiB working set", v.WorkingSetSize as f64 / 1048576.);
        }
    }
    "Memory unavailable".into()
}
impl State {
    pub fn skip_vote(&mut self) {
        if self.room["private"] == true
            || self.pending
            || self.last_pos > 30.
            || self.audio.is_none()
        {
            return;
        }
        if let Some(t) = self.queue.get(self.index) {
            let v = &mut self.room["skips"][text(t, "id")];
            *v = json!((v.as_u64().unwrap_or(0) + 1).min(8));
            self.save()
        }
    }
    pub fn new_controls(&self, p: &Player) {
        use std::sync::atomic::Ordering::Relaxed;
        self.meter
            .spatial
            .store((self.room["spatial"] == true) as u32, Relaxed);
        let r = &self.room;
        self.meter.peak_eq.store(
            peak_value(
                r["Frequency"].as_u64().unwrap_or(1000) as u32,
                r["Width"].as_u64().unwrap_or(10) as u32,
                r["Boost"].as_i64().unwrap_or(0) as i32,
            ),
            Relaxed,
        );
        if let Some(n) = r["colour"].as_u64() {
            p.set_tint(slint::Color::from_argb_encoded(n as u32))
        }
    }
    pub fn spark(&mut self, p: &Player, k: &str) -> bool {
        let mut rows = vec![];
        let mut title = k.to_owned();
        let input = p.get_input().trim().to_owned();
        let now = time::OffsetDateTime::now_utc();
        let mut status = "Type a value in Search, then select the row".to_string();
        let device = text(&self.room, "device").to_owned();
        match k {
            "Spark" => {
                title = "Made for you".into();
                rows.push(row("Locker", "Luma Vault", "Lock and restore playlists"));
                for (key, label, detail) in [
                    ("DJ", "Luma DJ", "Time of day + listening history"),
                    ("Week", "Weekly rotation", "Local mix"),
                    ("MonthMix", "Monthly rotation", "Local mix"),
                    ("Explore", "Deep cuts", "Less played artists"),
                    ("Connect23", "Phone remote", "Trusted private Wi-Fi only"),
                    ("Clip", "Save clip", "Current position"),
                    ("Clips", "My clips", "Jump to a moment"),
                    ("Stats", "Stats & memory", "Refresh snapshot"),
                    ("MixLab", "Sound lab", "Automix + parametric EQ"),
                    ("Styles", "Appearance", "Colour and motion"),
                    ("Background", "Background playback", "Minimize to taskbar"),
                    (
                        "ResetVotes",
                        "Reset skips",
                        "Clear recommendation penalties",
                    ),
                ] {
                    rows.push(row(key, label, detail))
                }
            }
            "Background" => {
                p.window().set_minimized(true);
                return true;
            }
            "Connect23" => {
                self.connect(p);
                return true;
            }
            "QRHide" => {
                p.set_pairing(false);
                return true;
            }
            "ResetVotes" => {
                self.room["skips"] = Value::Null;
                self.save();
                p.set_status("Skip learning reset".into());
                return true;
            }
            "Clip" => {
                if let Some(t) = self.queue.get(self.index) {
                    if !self.room["clips"].is_array() {
                        self.room["clips"] = json!([])
                    }
                    let v = self.room["clips"].as_array_mut().unwrap();
                    v.insert(0, json!({"song":t,"pos":self.last_pos.max(0.)as u64}));
                    v.truncate(200);
                    self.save();
                    return self.spark(p, "Clips");
                }
                p.set_status("Play a track first".into());
                return true;
            }
            "Clips" => {
                for (i, v) in self.room["clips"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .enumerate()
                {
                    rows.push(row(
                        &format!("clip/{i}"),
                        text(&v["song"], "title"),
                        clock(v["pos"].as_u64().unwrap_or(0) as f32),
                    ))
                }
                status = "Up to 200 saved moments".into()
            }
            _ if k.starts_with("clip/") => {
                let v = self.room["clips"][k[5..].parse::<usize>().unwrap_or_default()].clone();
                if v["song"].is_object() {
                    self.queue = vec![v["song"].clone()];
                    self.play(p, 0);
                    self.resume = v["pos"].as_u64().unwrap_or(0)
                }
                return true;
            }
            "Stats" => {
                let mut artists = std::collections::HashMap::<String, u64>::new();
                let mut secs = 0;
                for bucket in self.room["months"]
                    .as_object()
                    .into_iter()
                    .flat_map(|m| m.values())
                {
                    for v in bucket.as_object().into_iter().flat_map(|m| m.values()) {
                        let n = v["secs"].as_u64().unwrap_or_default();
                        secs += n;
                        *artists
                            .entry(text(&v["song"], "artist").to_owned())
                            .or_default() += n
                    }
                }
                rows.push(row("Stats", "Memory · tap to refresh", ram()));
                rows.push(row(
                    "Calendar",
                    "Total listening",
                    format!(
                        "{}h {}m · {} artists",
                        secs / 3600,
                        secs / 60 % 60,
                        artists.len()
                    ),
                ));
                rows.push(row("Library", "Indexed tracks", self.library.len()));
                rows.push(row("Months", "Memories", "Browse past years"));
                let mut ranks = artists.into_iter().collect::<Vec<_>>();
                ranks.sort_by_key(|p| std::cmp::Reverse(p.1));
                for (a, n) in ranks.into_iter().take(25) {
                    rows.push(json!({"kind":"MusicSearch","id":a,"title":a,"artist":format!("{} min",n/60)}))
                }
                status = "Artist ranking by recorded time".into();
            }
            "Week" | "MonthMix" | "DJ" | "Explore" => {
                rows = self.pool();
                let slot = (now.hour() / 6).to_string();
                let date = match k {
                    "Week" => format!(
                        "{:?}",
                        now.date().to_iso_week_date().0.to_string()
                            + "-"
                            + &now.iso_week().to_string()
                    ),
                    "MonthMix" => format!("{}-{}", now.year(), now.month() as u8),
                    _ => now.date().to_string(),
                };
                let mut top = std::collections::HashMap::new();
                for t in self.recent.iter().chain(self.likes.iter()) {
                    *top.entry(text(t, "artist")).or_insert(0i64) += 1
                }
                rows.sort_by_cached_key(|t| {
                    let a = text(t, "artist");
                    let id = text(t, "id");
                    let mut h = std::collections::hash_map::DefaultHasher::new();
                    (id, &date, k).hash(&mut h);
                    let noise = (h.finish() % 100) as i64;
                    let played = *top.get(a).unwrap_or(&0);
                    let skips = self.room["skips"][id].as_i64().unwrap_or(0);
                    let timed = self.room["hours"][&slot][a].as_i64().unwrap_or_default();
                    noise
                        + skips * 85
                        + if k == "Explore" {
                            played * 80
                        } else {
                            -played.min(8) * 7 - (timed / 25).min(35)
                        }
                });
                rows.truncate(45);
                status = "Local mix · skip within 30s to train".into();
                if k == "DJ" && !rows.is_empty() {
                    self.queue = rows;
                    self.shuffle = false;
                    self.repeat = false;
                    p.set_radio(true);
                    self.play(p, 0);
                    return true;
                }
            }
            "MixLab" => {
                title = "Sound lab".into();
                for (key, label) in [
                    ("automix", "Automix · local beats"),
                    ("spatial", "Stereo widening"),
                ] {
                    rows.push(row(
                        key,
                        label,
                        if self.room[key] == true { "On" } else { "Off" },
                    ))
                }
                for (key, label, d) in [
                    ("Frequency", "Peak frequency · 30–16000 Hz", 1000),
                    ("Width", "Q × 10 · 1–100", 10),
                    ("Boost", "Peak gain · ±12 dB", 0),
                ] {
                    rows.push(row(key, label, self.room[key].as_i64().unwrap_or(d)))
                }
                rows.push(row("SaveSound", "Save EQ preset", "Enter name"));
                if let Some(m) = self.room["sounds"].as_object() {
                    for name in m.keys() {
                        rows.push(row(&format!("sound/{name}"), name, "Apply preset"))
                    }
                }
                for q in [64, 128, 192, 256] {
                    rows.push(row(
                        &format!("quality/{q}"),
                        &format!("Prefer {q} kbps"),
                        if self.room["quality"].as_u64().unwrap_or(128) == q {
                            "Selected"
                        } else {
                            "Nearest AAC"
                        },
                    ))
                }
                rows.push(row("Mixer", "10-band mixer", "Speed · pitch · fade"));
            }
            "Styles" => {
                for (i, name) in ["Plum", "Midnight", "Lagoon", "Coral", "Graphite"]
                    .iter()
                    .enumerate()
                {
                    rows.push(row(&format!("tone/{i}"), name, "Background tint"))
                }
                rows.push(row("Desk", "Desktop", "Performance and widgets"))
            }
            _ if k.starts_with("tone/") => {
                self.room["colour"] = json!(
                    [
                        0xff633859u32,
                        0xff253974,
                        0xff10545b,
                        0xff963b45,
                        0xff292930
                    ][k[5..].parse::<usize>().unwrap_or_default().min(4)]
                );
                self.new_controls(p);
                self.save();
                return true;
            }
            _ if matches!(
                k,
                "automix" | "spatial" | "Frequency" | "Width" | "Boost" | "SaveSound"
            ) || k.starts_with("sound/")
                || k.starts_with("quality/") =>
            {
                match k {
                    "automix" | "spatial" => self.room[k] = json!(self.room[k] != true),
                    "SaveSound" => {
                        if input.is_empty() {
                            p.set_status("Enter a preset name first".into());
                            return true;
                        }
                        self.room["sounds"][input] = json!({"bands":self.room["bands"][&device],"Frequency":self.room["Frequency"],"Width":self.room["Width"],"Boost":self.room["Boost"],"preset":self.room["preset"]});
                    }
                    _ if k.starts_with("sound/") => {
                        let v = self.room["sounds"][&k[6..]].clone();
                        self.room["bands"][&device] = v["bands"].clone();
                        self.room["eqs"][&device] = v["preset"].clone();
                        for key in ["Frequency", "Width", "Boost", "preset"] {
                            self.room[key] = v[key].clone();
                        }
                    }
                    _ if k.starts_with("quality/") => {
                        self.room["quality"] = json!(k[8..].parse::<u64>().unwrap_or(128))
                    }
                    _ => {
                        let Ok(n) = input.parse::<i64>() else {
                            p.set_status("Enter a number in Search".into());
                            return true;
                        };
                        self.room[k] = json!(match k {
                            "Width" => n.clamp(1, 100),
                            "Frequency" => n.clamp(30, 16000),
                            _ => n.clamp(-12, 12),
                        })
                    }
                }
                p.set_input("".into());
                self.configure(p, false);
                self.save();
                return self.spark(p, "MixLab");
            }
            _ => return false,
        }
        self.search += 1;
        self.display(p, &title, rows);
        p.set_status(status.into());
        true
    }
}
