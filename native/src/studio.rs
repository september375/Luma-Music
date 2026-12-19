use super::*;
use std::sync::atomic::Ordering::Relaxed;
impl State {
    pub fn speed(&self) -> f32 {
        self.room["speed"].as_i64().unwrap_or(100).clamp(50, 200) as f32 / 100.
    }
    pub fn apply_studio(&self, p: &Player) {
        self.new_controls(p);
        let speed = self.speed() * self.blend_speed;
        let shift = 2f32.powf(self.room["pitch"].as_i64().unwrap_or_default() as f32 / 12.) / speed;
        self.meter.shift.store(shift.to_bits(), Relaxed);
        self.meter
            .normalize
            .store((self.room["normalize"] == true) as u32, Relaxed);
        for (i, b) in self.meter.bands.iter().enumerate() {
            let db = self.room["bands"][text(&self.room, "device")][i.to_string()]
                .as_i64()
                .unwrap_or_default();
            b.store(10f32.powf(db as f32 / 20.).to_bits(), Relaxed)
        }
        if let Some(a) = &self.audio {
            a.sink.set_speed(speed)
        }
        p.set_lite(self.room["mode"] == "Lite");
        p.set_canvas(self.room["canvas"] != false);
    }
    pub fn sound_settings(&mut self, p: &Player, k: &str) -> bool {
        let device = text(&self.room, "device").to_owned();
        let row = |id: &str, name: &str, hint: String| json!({"kind":"Action","id":id,"title":name,"artist":hint});
        match k {
            "Theatre" => {
                let on = !p.get_theatre();
                p.set_theatre(on);
                p.set_focus_mode(on);
                p.window().set_fullscreen(on);
                return true;
            }
            "canvas" => {
                self.room[k] = json!(self.room[k] == false);
                self.apply_studio(p);
                self.save();
                return true;
            }
            "Mixer" => {
                let mut rows = vec![];
                rows.push(row(
                    "MixLab",
                    "Sound lab",
                    "Automix · spatial · presets".into(),
                ));
                for (key, title, default) in [
                    ("speed", "Speed · 50–200%", 100),
                    ("pitch", "Pitch · ±12 semitones", 0),
                    ("fade", "Crossfade · 0–10 s", 0),
                ] {
                    rows.push(row(
                        key,
                        title,
                        self.room[key].as_i64().unwrap_or(default).to_string(),
                    ))
                }
                rows.push(row(
                    "normalize",
                    "Adaptive volume",
                    if self.room["normalize"] == true {
                        "On"
                    } else {
                        "Off"
                    }
                    .into(),
                ));
                for (i, hz) in [
                    "31", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
                ]
                .iter()
                .enumerate()
                {
                    rows.push(row(
                        &format!("band/{i}"),
                        &format!("{hz} Hz"),
                        format!(
                            "{:+} dB",
                            self.room["bands"][&device][i.to_string()]
                                .as_i64()
                                .unwrap_or(0)
                        ),
                    ))
                }
                self.display(p, "Equalizer", rows);
                p.set_status("Type a value in Search, then click its row. EQ range ±12 dB.".into());
                return true;
            }
            "normalize" => self.room[k] = json!(self.room[k] != true),
            _ if matches!(k, "speed" | "pitch" | "fade") || k.starts_with("band/") => {
                let Ok(v) = p.get_input().trim().parse::<i64>() else {
                    p.set_status("Type a number first".into());
                    return true;
                };
                if let Some(key) = k.strip_prefix("band/") {
                    self.room["bands"][device][key] = json!(v.clamp(-12, 12))
                } else {
                    self.room[k] = json!(match k {
                        "speed" => v.clamp(50, 200),
                        "fade" => v.clamp(0, 10),
                        _ => v.clamp(-12, 12),
                    })
                }
                p.set_input("".into());
            }
            _ => return false,
        }
        self.apply_studio(p);
        self.save();
        self.sound_settings(p, "Mixer")
    }
    pub fn transition(&mut self, p: &Player) {
        let base_speed = self.speed();
        let Some(a) = self.audio.as_mut() else { return };
        if let Some((old, d)) = &self.fading {
            if a.sink.is_paused() {
                old.pause()
            } else {
                old.play()
            }
            let f = (a.sink.get_pos().as_secs_f32() / d).min(1.);
            if f > 0.75 && self.blend_speed != 1. {
                let rate = base_speed * (1. + (self.blend_speed - 1.) * (1. - f) * 4.);
                a.sink.set_speed(rate);
                self.meter.shift.store(
                    (2f32.powf(self.room["pitch"].as_i64().unwrap_or_default() as f32 / 12.)
                        / rate)
                        .to_bits(),
                    Relaxed,
                );
            }
            old.set_volume(self.vol * (1. - f));
            a.sink.set_volume(self.vol * f);
            if f >= 1. || old.empty() {
                a.sink.set_volume(self.vol);
                self.fading = None;
                self.blend_speed = 1.;
                a.sink.set_speed(base_speed);
                self.meter.shift.store(
                    (2f32.powf(self.room["pitch"].as_i64().unwrap_or_default() as f32 / 12.)
                        / base_speed)
                        .to_bits(),
                    Relaxed,
                );
            }
        }
        let mut advance = None;
        if let Some(info) = self.joined {
            if a.sink.len() > 1 {
                return;
            }
            advance = Some(info);
        } else if !self.shuffle
            && !self.repeat
            && self.index + 1 < self.queue.len()
            && self.room["loop"].is_null()
            && !a.sink.is_paused()
            && self.total > 0.
        {
            let left = self.total
                - a.sink.get_pos().as_secs_f32()
                - self.meter.skipped.load(Relaxed) as f32 / a.rate;
            if !self.warming && left <= 24. {
                self.warming = true;
                let m = self.music.clone();
                let mut t = self.queue[self.index + 1].clone();
                t["quality"] = self.room["quality"].clone();
                if self.room["automix"] == true {
                    if let (Some(a), Some(b)) =
                        (self.queue[self.index]["path"].as_str(), t["path"].as_str())
                    {
                        let (a, b) = (a.to_owned(), b.to_owned());
                        let tx = self.tx.clone();
                        let id = self.serial;
                        self.jobs.push(tokio::task::spawn_blocking(move || {
                            let _ = tx.send(Event::Beats(id, beats::pair(&a, &b)));
                        }));
                    }
                }
                let tx = self.tx.clone();
                let id = self.serial;
                self.jobs.push(tokio::spawn(async move {
                    if let Ok(d) = audio::prepare(m, t).await {
                        let _ = tx.send(Event::Warm(id, d));
                    }
                }));
            }
            let auto = self.room["automix"] == true;
            let mut fade =
                (self.room["fade"].as_i64().unwrap_or_default() as f32).min(self.total / 2.);
            if auto {
                fade = fade.max(5.).min(self.total / 2.);
            }
            let mut ratio = 1.;
            if auto && left <= fade && left > 1. && self.warm.is_some() {
                if let Some(pair) = self.grid {
                    let (r, wait) = beats::alignment(pair, a.sink.get_pos().as_secs_f32());
                    if wait > 0.075 && pair.0 .0 - wait > 0.04 && left > fade - 1.0 {
                        return;
                    }
                    ratio = r;
                }
            }
            if left <= fade.max(0.65) {
                if let Some(d) = self.warm.take() {
                    let info = (d.duration, d.rate);
                    if fade > 0. && left > 0.05 && d.duration > left {
                        if let Ok(next) = rodio::Sink::try_new(&a.handle) {
                            self.blend_speed = ratio;
                            next.set_speed(base_speed * ratio);
                            next.set_volume(0.);
                            d.append(&next, self.meter.clone());
                            self.fading = Some((std::mem::replace(&mut a.sink, next), left));
                            advance = Some(info)
                        }
                    } else {
                        d.append(&a.sink, self.meter.clone());
                        self.joined = Some(info);
                    }
                }
            }
        }
        if let Some((duration, rate)) = advance {
            a.rate = rate;
            self.begin(p, self.index + 1, true);
            if duration > 0. {
                self.total = duration
            }
            if self.room["private"] != true {
                let t = self.queue[self.index].clone();
                self.recent.retain(|v| v["id"] != t["id"]);
                self.recent.insert(0, t);
                self.recent.truncate(80);
                self.save()
            }
        }
    }
}
