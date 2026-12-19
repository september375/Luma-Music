use super::*;
use cpal::traits::{DeviceTrait, HostTrait};
use lofty::prelude::*;
use std::sync::atomic::Ordering::Relaxed;
fn row(id: &str, title: &str, hint: &str) -> Value {
    json!({"id":id,"kind":"Action","title":title,"artist":hint})
}
fn today() -> String {
    time::OffsetDateTime::now_utc().date().to_string()
}
fn replay(path: &str) -> Option<f32> {
    let file = lofty::read_from_path(path).ok()?;
    let tag = file.primary_tag().or_else(|| file.first_tag())?;
    tag.get_string(&ItemKey::ReplayGainTrackGain)?
        .split_whitespace()
        .next()?
        .parse()
        .ok()
}
fn score(t: &Value, seed: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (text(t, "id"), seed).hash(&mut h);
    h.finish() % 100
}
impl State {
    pub fn allowed(&self, t: &Value) -> bool {
        self.room["hidden"][text(t, "id")] != true && self.room["muted"][text(t, "artist")] != true
    }
    pub fn backup(&mut self, name: &str) {
        let old = self.room["lists"][name].clone();
        if !old.is_array() {
            return;
        }
        let mut v = self.room["versions"][name]
            .as_array()
            .cloned()
            .unwrap_or_default();
        v.insert(0, old);
        v.truncate(5);
        self.room["versions"][name] = json!(v);
    }
    pub fn configure(&mut self, p: &Player, new: bool) {
        self.apply_studio(p);
        let r = &self.room;
        for (key, a) in [
            ("mono", &self.meter.mono),
            ("bass", &self.meter.bass),
            ("silence", &self.meter.skip),
        ] {
            a.store((r[key] == true) as u32, Relaxed);
        }
        self.meter
            .balance
            .store(r["balance"].as_i64().unwrap_or_default() as u32, Relaxed);
        if new {
            self.meter.skipped.store(0, Relaxed);
        }
        if let Some(t) = self.queue.get(self.index) {
            let db = r["gain"][text(t, "id")].as_f64().unwrap_or(0.) as f32
                + if r["ReplayGain"] == true {
                    replay(text(t, "path")).unwrap_or(0.)
                } else {
                    0.
                };
            self.meter
                .gain
                .store(10f32.powf(db.clamp(-30., 12.) / 20.).to_bits(), Relaxed);
        }
        let preset = r["eqs"][text(r, "device")]
            .as_u64()
            .or_else(|| {
                if r["eqs"].is_null() {
                    r["preset"].as_u64()
                } else {
                    None
                }
            })
            .unwrap_or(0)
            .min(4);
        self.meter.preset.store(preset as u32, Relaxed);
        p.set_eq(dsp::NAMES[preset as usize].into());
        p.set_pinned(r["pinned"] == true);
        p.set_frameless(r["frameless"] == true);
        p.set_black(r["OLED"] == true);
        p.set_vinyl(r["vinyl"] == true);
        p.set_atmosphere(r["mode"] == "Max" || r["atmosphere"] == true && r["mode"] != "Lite");
    }
    pub fn pool(&self) -> Tracks {
        let mut seen = std::collections::HashSet::new();
        self.likes
            .iter()
            .chain(&self.recent)
            .chain(self.library.iter())
            .chain(
                self.room["months"]
                    .as_object()
                    .into_iter()
                    .flat_map(|m| m.values())
                    .filter_map(Value::as_object)
                    .flat_map(|m| m.values())
                    .map(|v| &v["song"]),
            )
            .filter(|t| self.allowed(t) && seen.insert(text(t, "id")))
            .cloned()
            .collect()
    }
    pub fn plus(&mut self, p: &Player, k: &str) -> bool {
        let cur = self.queue.get(self.index).cloned().unwrap_or_default();
        let id = text(&cur, "id");
        let artist = text(&cur, "artist");
        let input = p.get_input().trim().to_owned();
        let mut rows = vec![];
        let mut page = k.to_string();
        let mut msg = "Enter values in Search, then click an option".to_string();
        match k {
            "Mixes" => {
                for (a, b, c) in [
                    ("Daily", "Daily mix", "Local recommendations"),
                    ("Flow", "Luma Flow", "Mix + online radio"),
                    ("Gems", "Forgotten gems", "60+ days"),
                    ("Match", "Luma Match", "Artist and title similarity"),
                    ("Mood", "Mood radio", "Enter a mood"),
                    ("Decade", "Decade explorer", "Enter e.g. 1990"),
                    ("DNA", "Artist DNA", "Related search"),
                    ("Hide", "Hide song", "Exclude from mixes"),
                    ("Mute", "Mute artist", "Exclude from mixes"),
                    ("ClearHidden", "Reset exclusions", "All artists and songs"),
                ] {
                    rows.push(row(a, b, c))
                }
                rows.push(row(
                    "discovery",
                    "Discovery 0–100",
                    &self.room["discovery"].as_i64().unwrap_or(50).to_string(),
                ));
            }
            "Studio" => {
                rows.push(row(
                    "Mixer",
                    "10-band equalizer",
                    "Speed · pitch · crossfade",
                ));
                for (a, b) in [
                    ("mono", "Mono"),
                    ("bass", "Bass boost + limiter"),
                    ("silence", "Skip stereo silence"),
                    ("ReplayGain", "ReplayGain · local tags"),
                ] {
                    rows.push(row(a, b, if self.room[a] == true { "On" } else { "Off" }))
                }
                for (a, b) in [
                    ("balance", "Balance −100 to 100"),
                    ("delay", "Lyrics delay ±1000 ms"),
                    ("gain", "Song gain −24 to 6 dB"),
                ] {
                    rows.push(row(
                        a,
                        b,
                        &(if a == "gain" {
                            &self.room[a][id]
                        } else {
                            &self.room[a]
                        })
                        .as_i64()
                        .unwrap_or(0)
                        .to_string(),
                    ))
                }
                rows.push(row(
                    "Loop",
                    "A–B loop",
                    match self.room["loop"].as_array().map(Vec::len) {
                        Some(1) => "Mark end",
                        Some(2) => "Clear",
                        _ => "Mark start",
                    },
                ));
                rows.push(row("Devices", "Audio output", text(&self.room, "device")));
            }
            "Devices" => {
                rows.push(row("device/", "System default", "From next playback"));
                if let Ok(d) = cpal::default_host().output_devices() {
                    for name in d.filter_map(|v| v.name().ok()) {
                        rows.push(row(&format!("device/{name}"), &name, "From next playback"))
                    }
                }
            }
            _ if k.starts_with("device/") => {
                self.room["device"] = json!(&k[7..]);
                self.configure(p, false);
                self.save();
                return self.plus(p, "Studio");
            }
            "Desk" => {
                for (a, b) in [
                    ("pinned", "Always on top"),
                    ("frameless", "Borderless"),
                    ("vinyl", "Vinyl · click disc to seek"),
                    ("atmosphere", "Atmosphere"),
                    ("OLED", "OLED black"),
                    ("private", "Private listening"),
                ] {
                    rows.push(row(a, b, if self.room[a] == true { "On" } else { "Off" }))
                }
                rows.push(row("Widget", "Floating lyrics", "Toggle desktop widget"));
                rows.push(row(
                    "Icon",
                    "Window icon",
                    "Enter a local PNG path, blank to reset",
                ));
                rows.push(row("Mini", "Mini player", "Compact player"));
                for mode in ["Lite", "Balanced", "Max"] {
                    rows.push(row(
                        &format!("mode/{mode}"),
                        mode,
                        if text(&self.room, "mode") == mode {
                            "Active"
                        } else if mode == "Lite" {
                            "Game mode"
                        } else {
                            ""
                        },
                    ));
                }
                #[cfg(windows)]
                {
                    rows.push(row(
                        "autoPause",
                        "Pause for other audio",
                        if self.room["autoPause"] == true {
                            "On"
                        } else {
                            "Off"
                        },
                    ));
                    rows.push(row("Accent", "Match Windows accent", "Use system colour"));
                    rows.push(row("Hotkey", "Global play / pause", "e.g. Ctrl+Shift+P"));
                    rows.push(row("Startup", "Start minimized with Windows", "Toggle"));
                }
            }
            #[cfg(windows)]
            "Startup" | "Hotkey" => {
                let result = desktop::settings(k, &input, &mut self.room);
                self.save();
                p.set_status(result.into());
                return true;
            }
            "Widget" => {
                p.set_widget(!p.get_widget());
                return true;
            }
            "Icon" => {
                if input.is_empty() {
                    p.set_custom_icon(Default::default());
                    self.room["icon"] = Value::Null;
                } else if let Ok(icon) = slint::Image::load_from_path(Path::new(&input)) {
                    p.set_custom_icon(icon);
                    self.room["icon"] = json!(input)
                } else {
                    p.set_status("Enter a valid local image path".into());
                    return true;
                }
                self.save();
                return true;
            }
            #[cfg(windows)]
            "Accent" => {
                if let Some(c) = desktop::accent() {
                    p.set_tint(c);
                    self.room["tint"] = json!(c.as_argb_encoded());
                    self.save();
                }
                return true;
            }
            "autoPause" | "private" | "pinned" | "frameless" | "vinyl" | "atmosphere" | "OLED"
            | "mono" | "bass" | "silence" | "ReplayGain" => {
                self.room[k] = json!(self.room[k] != true);
                self.configure(p, false);
                self.save();
                return self.plus(
                    p,
                    if matches!(k, "mono" | "bass" | "silence" | "ReplayGain") {
                        "Studio"
                    } else {
                        "Desk"
                    },
                );
            }
            _ if k.starts_with("mode/") => {
                self.room["mode"] = json!(&k[5..]);
                self.configure(p, false);
                self.save();
                return self.plus(p, "Desk");
            }
            "delay" | "gain" | "balance" | "discovery" => {
                let (lo, hi) = match k {
                    "delay" => (-1000, 1000),
                    "balance" => (-100, 100),
                    "gain" => (-24, 6),
                    _ => (0, 100),
                };
                if let Ok(v) = input.parse::<i64>() {
                    if k == "gain" && !id.is_empty() {
                        self.room[k][id] = json!(v.clamp(lo, hi))
                    } else if k != "gain" {
                        self.room[k] = json!(v.clamp(lo, hi))
                    }
                    self.configure(p, false);
                    self.save();
                    p.set_input("".into());
                    return self.plus(p, if k == "discovery" { "Mixes" } else { "Studio" });
                }
                p.set_status("Type a number in Search".into());
                return true;
            }
            "Loop" => {
                if let Some(a) = &self.audio {
                    let pos = a.sink.get_pos().as_secs_f64()
                        + self.meter.skipped.load(Relaxed) as f64 / a.rate as f64;
                    let l = &mut self.room["loop"];
                    *l = match l.as_array().map(Vec::len) {
                        Some(2) => Value::Null,
                        Some(1) if pos > l[0].as_f64().unwrap_or_default() + 0.25 => {
                            json!([l[0], pos])
                        }
                        _ => json!([pos]),
                    };
                    return self.plus(p, "Studio");
                }
                return true;
            }
            "Mood" | "Decade" | "DNA" => {
                let q = match k {
                    "DNA" => format!("artists like {artist}"),
                    "Decade" => format!("{input}s hits"),
                    _ => format!("{input} music"),
                };
                self.query(p, if k == "Mood" { "Radio" } else { "Music" }.into(), q);
                return true;
            }
            "Hide" | "Mute" | "ClearHidden" => {
                if k == "ClearHidden" {
                    self.room["hidden"] = Value::Null;
                    self.room["muted"] = Value::Null;
                } else if !id.is_empty() {
                    if k == "Hide" {
                        self.room["hidden"][id] = json!(true)
                    } else {
                        self.room["muted"][artist] = json!(true)
                    }
                }
                self.save();
                return self.plus(p, "Mixes");
            }
            "Daily" | "Flow" | "Gems" | "Match" => {
                rows = self.pool();
                let day = today();
                let d = self.room["discovery"].as_u64().unwrap_or(50);
                let fav: std::collections::HashSet<_> = self
                    .likes
                    .iter()
                    .chain(self.recent.iter().take(10))
                    .map(|v| text(v, "artist"))
                    .collect();
                rows.sort_by_cached_key(|t| {
                    score(t, &day)
                        + if fav.contains(text(t, "artist")) {
                            d
                        } else {
                            100 - d
                        }
                });
                if k == "Match" {
                    let title = text(&cur, "title").to_lowercase();
                    rows.retain(|t| text(t, "id") != id);
                    rows.sort_by_key(|t| {
                        std::cmp::Reverse(
                            4 * (text(t, "artist") == artist) as usize
                                + text(t, "title")
                                    .to_lowercase()
                                    .split_whitespace()
                                    .filter(|w| w.len() > 2 && title.contains(w))
                                    .count(),
                        )
                    });
                }
                if k == "Gems" {
                    let cutoff = (time::OffsetDateTime::now_utc() - time::Duration::days(60))
                        .date()
                        .to_string();
                    rows.retain(|t| {
                        self.room["days"]
                            .as_object()
                            .and_then(|m| m.iter().rev().find(|(_, v)| v[text(t, "id")] == true))
                            .is_some_and(|(a, _)| a < &cutoff)
                    });
                }
                rows.truncate(50);
                if k == "Flow" && !rows.is_empty() {
                    self.queue = rows;
                    p.set_radio(true);
                    self.play(p, 0);
                    return true;
                }
                msg = format!("{} tracks · generated on this device", rows.len());
            }
            "Calendar" => {
                if let Some(days) = self.room["days"].as_object() {
                    for (day, v) in days.iter().rev() {
                        rows.push(row(
                            &format!("day/{day}"),
                            day,
                            &format!("{} songs", v.as_object().map_or(0, |v| v.len())),
                        ))
                    }
                }
                msg = "Listening journey · UTC".into();
            }
            _ if k.starts_with("day/") => {
                page = k[4..].into();
                rows = self
                    .pool()
                    .into_iter()
                    .filter(|v| self.room["days"][&page][text(v, "id")] == true)
                    .collect();
                msg = "Memories".into();
            }
            "Vault" => {
                for name in ["Home", "Gaming", "Study", "Relax"] {
                    rows.push(row(
                        &format!("space/{name}"),
                        name,
                        "Switch library and history",
                    ))
                }
                rows.push(row(
                    "Capture",
                    "Time capsule",
                    "Enter YYYY-MM-DD to save queue",
                ));
                rows.push(row("SaveQueue", "Save entire queue", "Enter playlist name"));
                rows.push(row("Recovery", "Playlist history", "Last five versions"));
                if let Some(m) = self.room["capsules"].as_object() {
                    for date in m.keys() {
                        rows.push(row(
                            &format!("cap/{date}"),
                            date,
                            if *date <= today() {
                                "Open capsule"
                            } else {
                                "Locked"
                            },
                        ))
                    }
                }
                msg = format!("Space · {}", self.room["space"].as_str().unwrap_or("Home"));
            }
            "SaveQueue" | "Capture" => {
                if k == "Capture"
                    && input.len() == 10
                    && input > today()
                    && input.bytes().enumerate().all(|(i, c)| {
                        if i == 4 || i == 7 {
                            c == 45
                        } else {
                            c.is_ascii_digit()
                        }
                    })
                {
                    self.room["capsules"][&input] = json!(self.queue)
                } else if k == "SaveQueue" && !input.is_empty() {
                    self.backup(&input);
                    self.room["lists"][&input] = json!(self.queue)
                } else {
                    p.set_status("Check the name or future date".into());
                    return true;
                }
                self.save();
                return self.plus(p, "Vault");
            }
            _ if k.starts_with("cap/") => {
                if &k[4..] > today().as_str() {
                    p.set_status("Still sealed".into());
                    return true;
                }
                rows = self.room["capsules"][&k[4..]]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
            }
            _ if k.starts_with("space/") => {
                let old = self.room["space"].as_str().unwrap_or("Home").to_owned();
                let name = &k[6..];
                let mut v = json!({"likes":self.likes,"recent":self.recent});
                for key in [
                    "sealed",
                    "hours",
                    "skips",
                    "clips",
                    "months",
                    "days",
                    "lists",
                    "versions",
                    "capsules",
                    "following",
                    "hidden",
                    "muted",
                ] {
                    v[key] = self.room[key].take();
                }
                self.room["spaces"][old] = v;
                let v = self.room["spaces"][name].take();
                self.likes = v["likes"].as_array().cloned().unwrap_or_default();
                self.recent = v["recent"].as_array().cloned().unwrap_or_default();
                if let Some(m) = v.as_object() {
                    for (key, value) in m {
                        if key != "likes" && key != "recent" {
                            self.room[key] = value.clone()
                        }
                    }
                }
                self.room["space"] = json!(name);
                self.save();
                self.select(p);
                return self.plus(p, "Vault");
            }
            "Recovery" => {
                if let Some(m) = self.room["versions"].as_object() {
                    for (name, v) in m {
                        for (i, list) in v.as_array().into_iter().flatten().enumerate() {
                            rows.push(row(
                                &format!("restore/{i}/{name}"),
                                name,
                                &format!(
                                    "Restore v−{} · {} songs",
                                    i + 1,
                                    list.as_array().map_or(0, Vec::len)
                                ),
                            ))
                        }
                    }
                }
            }
            _ if k.starts_with("restore/") => {
                let name = &k[10..];
                let i = k.as_bytes()[8] - 48;
                let v = self.room["versions"][name][i as usize].clone();
                self.backup(name);
                self.room["lists"][name] = v;
                self.save();
                return self.room_action(p, "Lists");
            }
            _ => return false,
        }
        self.search += 1;
        self.display(p, &page, rows);
        p.set_status(msg.into());
        true
    }
}
