#![cfg_attr(windows, windows_subsystem = "windows")]
slint::include_modules!();
mod audio;
mod beats;
mod bench;
#[cfg(windows)]
mod desktop;
mod download;
mod dsp;
mod glass;
#[path = "../../src-tauri/src/innertube.rs"]
mod innertube;
mod locker;
mod lyrics;
mod plus;
mod remote;
mod room;
mod spark;
mod studio;
use serde_json::{json, Value};
use slint::{ComponentHandle, ModelRc, Timer, TimerMode, VecModel};
use std::{
    fs,
    path::{Path, PathBuf},
    rc::Rc,
    sync::mpsc::{self, Sender},
    time::{Duration, Instant},
};
use tokio::task::JoinHandle;
mod artwork;
type Tracks = Vec<Value>;
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
fn clock(t: f32) -> String {
    format!("{}:{:02}", t as u32 / 60, t as u32 % 60)
}
fn scan(path: &Path, out: &mut Tracks, depth: u8) {
    if depth > 5 || out.len() >= 100000 {
        return;
    }
    if path.is_dir() {
        if let Ok(files) = path.read_dir() {
            for f in files.flatten() {
                if f.file_type().is_ok_and(|t| !t.is_symlink()) {
                    scan(&f.path(), out, depth + 1)
                }
            }
        }
    } else if matches!(
        path.extension()
            .and_then(|p| p.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "mp3" | "wav" | "flac" | "ogg" | "m4a" | "aac" | "alac" | "aiff" | "aif"
    ) {
        let name = path.file_stem().unwrap_or_default().to_string_lossy();
        let (artist, title) = name.split_once(" - ").unwrap_or(("Local library", &name));
        out.push(json!({"id":path,"path":path,"kind":"Music","title":title,"artist":artist}));
    }
}
enum Event {
    Remote(String, Sender<String>),
    Beats(u64, Option<(beats::Grid, beats::Grid)>),
    Act(String),
    Query(String, String),
    Choose(usize),
    Seek(f32),
    Volume(f32),
    Results(u64, String, Result<Tracks, String>),
    Ready(u64, Result<audio::Prepared, String>),
    Warm(u64, audio::Prepared),
    Lines(u64, Vec<lyrics::Line>),
    Art(u64, artwork::Cover),
    Library(Tracks),
    Saved(Result<PathBuf, String>),
}
struct State {
    remote: Option<remote::Remote>,
    grid: Option<(beats::Grid, beats::Grid)>,
    blend_speed: f32,
    tx: Sender<Event>,
    music: innertube::Music,
    http: reqwest::Client,
    library: Rc<Tracks>,
    items: Rc<Tracks>,
    queue: Tracks,
    likes: Tracks,
    recent: Tracks,
    file: PathBuf,
    index: usize,
    audio: Option<audio::Output>,
    meter: std::sync::Arc<dsp::Meter>,
    lines: Vec<lyrics::Line>,
    total: f32,
    vol: f32,
    serial: u64,
    search: u64,
    detail: String,
    jobs: Vec<JoinHandle<()>>,
    browse: Option<JoinHandle<()>>,
    repeat: bool,
    shuffle: bool,
    timer: Option<Instant>,
    last_line: Option<usize>,
    downloading: bool,
    warming: bool,
    warm: Option<audio::Prepared>,
    joined: Option<(f32, f32)>,
    fading: Option<(rodio::Sink, f32)>,
    pending: bool,
    room: Value,
    last_tick: Instant,
    last_save: Instant,
    last_pos: f32,
    credit: f32,
    resume: u64,
}
struct Rows(Rc<Tracks>);
impl slint::Model for Rows {
    type Data = LibraryEntry;
    fn row_count(&self) -> usize {
        self.0.len()
    }
    fn row_data(&self, i: usize) -> Option<Self::Data> {
        self.0.get(i).map(|t| LibraryEntry {
            title: text(t, "title").into(),
            artist: text(t, "artist").into(),
        })
    }
    fn model_tracker(&self) -> &dyn slint::ModelTracker {
        &()
    }
}
impl State {
    fn display(&mut self, p: &Player, page: &str, tracks: Tracks) {
        self.display_shared(p, page, Rc::new(tracks))
    }
    fn display_shared(&mut self, p: &Player, page: &str, tracks: Rc<Tracks>) {
        self.items = tracks;
        p.set_flip(!p.get_flip());
        p.set_page(page.into());
        p.set_heading(
            match page {
                "Release" | "Artist" | "Playlist" if !self.detail.is_empty() => {
                    self.detail.as_str()
                }
                "Music" => "Top results",
                "Desk" => "Settings",
                _ => page,
            }
            .into(),
        );
        p.set_can_play(self.items.iter().any(|t| text(t, "kind") == "Music"));
        p.set_tracks(ModelRc::new(Rows(self.items.clone())));
        self.select(p);
    }
    fn select(&self, p: &Player) {
        let current = self.queue.get(self.index);
        p.set_selected(
            current
                .and_then(|t| self.items.iter().position(|x| x["id"] == t["id"]))
                .map_or(-1, |i| i as i32),
        );
        p.set_liked(current.is_some_and(|t| self.likes.iter().any(|x| x["id"] == t["id"])));
    }
    fn save(&self) {
        let data = json!({"likes":self.likes,"recent":self.recent,"room":self.room});
        if let Ok(mut f) = tempfile::NamedTempFile::new_in(self.file.parent().unwrap()) {
            if serde_json::to_writer(&mut f, &data).is_ok() {
                let _ = f.persist(&self.file);
            }
        }
    }
    fn query(&mut self, p: &Player, kind: String, q: String) {
        if q.trim().is_empty() {
            p.set_status("Type a name first".into());
            return;
        }
        if let Some(job) = self.browse.take() {
            job.abort()
        }
        self.search += 1;
        let id = self.search;
        let m = self.music.clone();
        let tx = self.tx.clone();
        p.set_status("Searching…".into());
        self.browse = Some(tokio::spawn(async move {
            let mode = if kind == "Radio" { "Music" } else { &kind };
            let data = m.browse(mode, &q, "").await.map(|mut v| {
                let mut tracks = v["items"]
                    .as_array_mut()
                    .map(std::mem::take)
                    .unwrap_or_default();
                if let Some(albums) = v["albums"].as_array_mut() {
                    tracks.append(albums)
                }
                tracks
            });
            let _ = tx.send(Event::Results(id, kind, data));
        }));
    }
    fn play(&mut self, p: &Player, i: usize) {
        self.begin(p, i, false)
    }
    fn begin(&mut self, p: &Player, i: usize, continuing: bool) {
        let Some(track) = self.queue.get(i).cloned() else {
            return;
        };
        self.index = i;
        self.grid = None;
        if !continuing {
            self.blend_speed = 1.;
        }
        self.room["loop"] = Value::Null;
        self.configure(p, true);
        self.resume = 0;
        self.last_pos = 0.;
        self.credit = 0.;
        self.last_tick = Instant::now();
        self.search += 1;
        if !continuing {
            self.audio = None;
            self.fading = None;
        }
        self.warm = None;
        self.warming = false;
        self.joined = None;
        self.pending = !continuing;
        self.serial += 1;
        let id = self.serial;
        for job in self.jobs.drain(..) {
            job.abort()
        }
        self.lines.clear();
        self.last_line = None;
        p.set_before("".into());
        p.set_after("".into());
        p.set_word("".into());
        p.set_prefix("".into());
        p.set_phrase("Finding lyrics…".into());
        p.set_timing("".into());
        p.set_song(text(&track, "title").into());
        p.set_artist(text(&track, "artist").into());
        // Retain at most one previous texture while decoding the next cover.
        p.set_art_serial(id as i32);
        if p.get_has_art() && !p.get_lite() {
            p.set_prior(p.get_art());
            p.set_hold(true);
        } else if p.get_lite() {
            p.set_hold(false);
            p.set_prior(Default::default());
        }
        p.set_has_art(false);
        p.set_art(Default::default());
        if p.get_hold() {
            let weak = p.as_weak();
            Timer::single_shot(Duration::from_millis(1500), move || {
                if let Some(ui) = weak.upgrade() {
                    if ui.get_art_serial() == id as i32 && !ui.get_has_art() {
                        ui.set_hold(false);
                        ui.set_prior(Default::default());
                    }
                }
            });
        }
        p.set_status(if continuing { "" } else { "Preparing audio…" }.into());
        p.set_playing(continuing);
        self.total = track["duration"].as_f64().unwrap_or(0.) as f32;
        p.set_progress(0.);
        p.set_timecode(clock(self.total).into());
        self.select(p);
        let tx = self.tx.clone();
        let mut t = track.clone();
        t["quality"] = self.room["quality"].clone();
        let m = self.music.clone();
        if !continuing {
            self.jobs.push(tokio::spawn(async move {
                let _ = tx.send(Event::Ready(id, audio::prepare(m, t).await));
            }));
        }
        let tx = self.tx.clone();
        let http = self.http.clone();
        let t = track.clone();
        self.jobs.push(tokio::spawn(async move {
            let _ = tx.send(Event::Lines(id, lyrics::load(&http, &t).await));
        }));
        let limit = if p.get_lite() { 768 } else { 1536 };
        // Limit simultaneous decodes during a rapid sequence of skips.
        let tx = self.tx.clone();
        let http = self.http.clone();
        self.jobs.push(tokio::spawn(async move {
            if let Some(art) = artwork::load(&track, &http, limit).await {
                let _ = tx.send(Event::Art(id, art));
            }
        }));
    }
    fn next(&mut self, p: &Player, auto: bool) {
        let n = self.queue.len();
        if n == 0 {
            return;
        }
        if self.repeat && auto {
            self.play(p, self.index)
        } else if self.shuffle && n > 1 {
            let r = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .subsec_nanos() as usize;
            let j = (0..n)
                .map(|j| (j + r) % n)
                .find(|&j| {
                    j != self.index
                        && self.queue[j]["artist"] != self.queue[self.index]["artist"]
                        && self.allowed(&self.queue[j])
                })
                .unwrap_or((self.index + 1 + r % (n - 1)) % n);
            self.play(p, j)
        } else if self.index + 1 < n || !auto {
            self.play(p, (self.index + 1) % n)
        } else if p.get_radio() {
            self.query(
                p,
                "Radio".into(),
                text(&self.queue[self.index], "artist").into(),
            )
        }
    }
    fn action(&mut self, p: &Player, k: &str) {
        if self.lock_actions(p, k) {
            return;
        }
        if self.spark(p, k) {
            return;
        }
        if self.sound_settings(p, k) {
            return;
        }
        if self.plus(p, k) {
            return;
        }
        if self.room_action(p, k) {
            return;
        }
        match k {
            "DownloadSong" => {
                if self.downloading {
                    p.set_status("A download is already running.".into());
                    return;
                }
                let Some(track) = self.queue.get(self.index).cloned() else {
                    p.set_status("Choose a song first.".into());
                    return;
                };
                let (music, tx) = (self.music.clone(), self.tx.clone());
                self.downloading = true;
                p.set_status("Downloading to Music › Luma…".into());
                tokio::spawn(async move {
                    let _ = tx.send(Event::Saved(download::song(music, track).await));
                });
            }
            "SpeedDial" => {
                self.search += 1;
                let mut rows = vec![];
                for t in self
                    .recent
                    .iter()
                    .chain(self.likes.iter())
                    .chain(self.library.iter())
                {
                    if text(t, "kind") == "Music"
                        && !rows.iter().any(|v: &Value| v["id"] == t["id"])
                    {
                        rows.push(t.clone());
                        if rows.len() == 12 {
                            break;
                        }
                    }
                }
                self.display(p, "Speed dial", rows);
                p.set_status("From your history, favorites and library".into());
            }
            "StartList" | "RandomList" => {
                let tracks: Tracks = self
                    .items
                    .iter()
                    .filter(|x| text(x, "kind") == "Music")
                    .cloned()
                    .collect();
                if tracks.is_empty() {
                    return;
                }
                self.queue = tracks;
                self.shuffle = k == "RandomList";
                let index = if self.shuffle {
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .subsec_nanos() as usize
                        % self.queue.len()
                } else {
                    0
                };
                self.play(p, index);
            }
            "Library" | "Recent" | "Likes" | "Queue" => {
                self.search += 1;
                self.display_shared(
                    p,
                    k,
                    match k {
                        "Library" => self.library.clone(),
                        "Recent" => Rc::new(self.recent.clone()),
                        "Likes" => Rc::new(self.likes.clone()),
                        _ => Rc::new(self.queue.clone()),
                    },
                );
                p.set_status(format!("{} tracks", self.items.len()).into());
            }
            "eq" => {
                let next = (self.meter.preset.load(std::sync::atomic::Ordering::Relaxed) + 1) % 5;
                self.meter
                    .preset
                    .store(next, std::sync::atomic::Ordering::Relaxed);
                let key = text(&self.room, "device").to_owned();
                self.room["eqs"][key] = json!(next);
                self.room["preset"] = json!(next);
                p.set_eq(dsp::NAMES[next as usize].into());
                self.save();
            }
            "like" => {
                if let Some(t) = self.queue.get(self.index) {
                    if let Some(i) = self.likes.iter().position(|x| x["id"] == t["id"]) {
                        self.likes.remove(i);
                    } else {
                        self.likes.insert(0, t.clone())
                    }
                    self.save();
                    self.select(p);
                    if p.get_page() == "Likes" {
                        self.display(p, "Likes", self.likes.clone())
                    }
                }
            }
            "radio" => p.set_radio(!p.get_radio()),
            "sleep" => {
                if let Some(a) = &self.audio {
                    a.sink.set_volume(self.vol);
                }
                self.timer = if self.timer.is_some() {
                    None
                } else {
                    Some(Instant::now() + Duration::from_secs(1800))
                };
                p.set_status(
                    if self.timer.is_some() {
                        "Sleep in 30 minutes"
                    } else {
                        "Timer off"
                    }
                    .into(),
                );
            }
            "repeat" => {
                self.repeat = !self.repeat;
                p.set_status(
                    if self.repeat {
                        "Repeat one"
                    } else {
                        "Repeat off"
                    }
                    .into(),
                )
            }
            "shuffle" => {
                self.shuffle = !self.shuffle;
                p.set_status(
                    if self.shuffle {
                        "Shuffle on"
                    } else {
                        "Shuffle off"
                    }
                    .into(),
                )
            }
            "next" => {
                self.skip_vote();
                self.next(p, false)
            }
            "prev" => {
                if !self.queue.is_empty() {
                    self.play(p, (self.index + self.queue.len() - 1) % self.queue.len())
                }
            }
            "play" if !p.get_playing() => self.action(p, "toggle"),
            "pause" if p.get_playing() => self.action(p, "toggle"),
            "toggle" => {
                if let Some(a) = &self.audio {
                    if a.sink.is_paused() {
                        a.sink.play()
                    } else {
                        a.sink.pause()
                    }
                    p.set_playing(!a.sink.is_paused())
                } else if !self.pending {
                    if self.queue.is_empty() {
                        self.event(p, Event::Choose(0))
                    } else {
                        self.play(p, self.index)
                    }
                }
            }
            _ => {}
        }
    }
    fn event(&mut self, p: &Player, e: Event) {
        match e {
            Event::Remote(k, tx) => self.command(p, &k, tx),
            Event::Beats(id, v) if id == self.serial => self.grid = v,
            Event::Act(k) => self.action(p, &k),
            Event::Query(k, q) => self.query(p, k, q),
            Event::Choose(i) => {
                if let Some(t) = self.items.get(i) {
                    if text(t, "kind") == "Action" {
                        let k = text(t, "id").to_owned();
                        self.action(p, &k)
                    } else if text(t, "kind") == "MusicSearch" {
                        self.query(p, "Music".into(), text(t, "id").to_owned())
                    } else if text(t, "kind") != "Music" {
                        self.detail = text(t, "title").to_owned();
                        self.query(p, text(t, "kind").into(), text(t, "id").into())
                    } else {
                        self.search += 1;
                        self.queue = self
                            .items
                            .iter()
                            .filter(|x| text(x, "kind") == "Music")
                            .cloned()
                            .collect();
                        let n = self
                            .queue
                            .iter()
                            .position(|x| x["id"] == t["id"])
                            .unwrap_or(0);
                        self.play(p, n)
                    }
                }
            }
            Event::Results(id, k, res) if id == self.search => match res {
                Err(e) => p.set_status(e.into()),
                Ok(mut tracks) if k == "Radio" => {
                    tracks.retain(|t| {
                        self.allowed(t) && !self.recent.iter().any(|r| r["id"] == t["id"])
                    });
                    if tracks.is_empty() {
                        p.set_status("No more radio matches".into())
                    } else {
                        self.queue = tracks;
                        self.play(p, 0)
                    }
                }
                Ok(tracks) => {
                    p.set_status(format!("{} results", tracks.len()).into());
                    self.display(p, &k, tracks)
                }
            },
            Event::Saved(result) => {
                self.downloading = false;
                match result {
                    Ok(path) => {
                        let mut saved = Vec::new();
                        scan(&path, &mut saved, 0);
                        if let Some(track) = saved.pop() {
                            if !self.library.iter().any(|t| t["id"] == track["id"]) {
                                Rc::make_mut(&mut self.library).push(track);
                            }
                            if p.get_page() == "Library" {
                                self.action(p, "Library");
                            }
                        }
                        p.set_status("Saved to Music › Luma".into());
                    }
                    Err(e) => p.set_status(e.into()),
                }
            }
            Event::Library(tracks) => {
                self.library = Rc::new(tracks);
                if p.get_page() == "Library" {
                    self.action(p, "Library");
                    if self.items.is_empty() {
                        p.set_status(
                            "Search for music or place audio in your Music folder.".into(),
                        );
                    }
                }
            }
            Event::Warm(id, d) if id == self.serial => {
                self.warm = Some(d);
            }
            Event::Ready(id, res) if id == self.serial => {
                self.pending = false;
                match res.and_then(|file| {
                    audio::Output::play(
                        text(&self.room, "device"),
                        file,
                        self.vol,
                        self.meter.clone(),
                    )
                }) {
                    Ok((a, d)) => {
                        if self.resume > 0 {
                            let _ = a.sink.try_seek(Duration::from_secs(self.resume));
                            self.resume = 0;
                        }
                        a.sink.set_speed(self.speed());
                        self.audio = Some(a);
                        if d > 0. {
                            self.total = d
                        }
                        p.set_playing(true);
                        p.set_status("".into());
                        let t = self.queue[self.index].clone();
                        if self.room["private"] != true {
                            self.recent.retain(|r| r["id"] != t["id"]);
                            self.recent.insert(0, t);
                            self.recent.truncate(80);
                        }
                        self.save();
                    }
                    Err(e) => p.set_status(e.into()),
                }
            }
            Event::Lines(id, rows) if id == self.serial => {
                self.lines = rows;
                p.set_phrase(
                    if self.lines.is_empty() {
                        "No synced lyrics available"
                    } else {
                        " "
                    }
                    .into(),
                );
                p.set_timing(
                    if self.lines.is_empty() {
                        ""
                    } else if self.lines.iter().all(|r| !r.words.is_empty()) {
                        "Word timestamps"
                    } else {
                        "Estimated word timing"
                    }
                    .into(),
                );
                if let Some(row) = self.lines.first() {
                    p.set_after(row.text.as_str().into())
                }
            }
            Event::Art(id, art) if id == self.serial => {
                let [r, g, b] = art.palette;
                p.set_palette(slint::Color::from_rgb_u8(r, g, b));
                p.set_haze(slint::Image::from_rgb8(slint::SharedPixelBuffer::<
                    slint::Rgb8Pixel,
                >::clone_from_slice(
                    art.haze.as_raw(), 96, 96
                )));
                if !p.get_lite() {
                    p.set_prism(slint::Image::from_rgba8(slint::SharedPixelBuffer::<
                        slint::Rgba8Pixel,
                    >::clone_from_slice(
                        &glass::bevel(&art.haze),
                        384,
                        30,
                    )));
                } else {
                    p.set_prism(Default::default());
                }
                p.set_art(slint::Image::from_rgb8(slint::SharedPixelBuffer::<
                    slint::Rgb8Pixel,
                >::clone_from_slice(
                    art.pixels.as_raw(),
                    art.pixels.width(),
                    art.pixels.height(),
                )));
                p.set_has_art(true);
                if p.get_hold() {
                    p.set_hold(false);
                    let weak = p.as_weak();
                    Timer::single_shot(Duration::from_millis(410), move || {
                        if let Some(ui) = weak.upgrade() {
                            if ui.get_art_serial() == id as i32 {
                                ui.set_prior(Default::default());
                            }
                        }
                    });
                }
            }
            Event::Seek(v) => {
                if let Some(a) = &self.audio {
                    if a.sink
                        .try_seek(Duration::from_secs_f32(self.total * v / 1000.))
                        .is_err()
                    {
                        p.set_status("Seek unavailable for this track".into())
                    }
                }
            }
            Event::Volume(v) => {
                self.vol = v / 100.;
                if let Some(a) = &self.audio {
                    a.sink.set_volume(self.vol)
                }
            }
            _ => {}
        }
    }
    fn tick(&mut self, p: &Player) {
        let wide = p.window().size().width as f32 > 700. * p.window().scale_factor();
        let space = p.window().size().width as f32 / p.window().scale_factor();
        let short = (p.window().size().height as f32) < 555. * p.window().scale_factor();
        if p.get_space() != space {
            p.set_space(space);
        }
        if p.get_short_window() != short {
            p.set_short_window(short);
        }
        if wide != p.get_wide() {
            p.set_wide(wide);
        }
        if self.remote.is_some() && self.room["private"] == true {
            self.connect(p)
        }
        if self.room["mode"] != "Lite"
            && !p.window().is_minimized()
            && p.get_playing()
            && (wide || p.get_focus_mode())
        {
            let levels = self
                .meter
                .levels
                .each_ref()
                .map(|a| a.load(std::sync::atomic::Ordering::Relaxed) as f32);
            p.set_levels(ModelRc::new(VecModel::from(levels.to_vec())));
        }
        if let (Some(end), Some(a)) = (self.timer, &self.audio) {
            let left = end.saturating_duration_since(Instant::now()).as_secs_f32();
            if left <= 60. {
                a.sink.set_volume(self.vol * left / 60.);
            }
        }
        if self.timer.is_some_and(|t| Instant::now() >= t) {
            self.timer = None;
            if let Some(a) = &self.audio {
                a.sink.pause();
                a.sink.set_volume(self.vol);
                p.set_playing(false)
            } else if self.pending {
                self.serial += 1;
                self.pending = false;
                for j in self.jobs.drain(..) {
                    j.abort()
                }
            }
            p.set_status("Sleep timer finished".into())
        }
        self.transition(p);
        let Some(a) = &self.audio else { return };
        if a.sink.empty() {
            self.audio = None;
            p.set_playing(false);
            self.next(p, true);
            return;
        }
        let pos = a.sink.get_pos().as_secs_f32()
            + self
                .meter
                .skipped
                .load(std::sync::atomic::Ordering::Relaxed) as f32
                / a.rate;
        if let Some(b) = self.room["loop"][1].as_f64() {
            if pos >= b as f32 {
                let _ = a.sink.try_seek(Duration::from_secs_f64(
                    self.room["loop"][0].as_f64().unwrap_or(0.),
                ));
                return;
            }
        }
        if !a.sink.is_paused() {
            self.record(pos);
        }
        if !p.window().is_minimized() || p.get_widget() || self.remote.is_some() {
            self.paint(p, pos);
        }
    }
    fn paint(&mut self, p: &Player, pos: f32) {
        if self.total > 0. {
            p.set_progress((pos * 1000. / self.total).min(1000.))
        }
        let code = format!("{} / {}", clock(pos), clock(self.total));
        if p.get_timecode() != code.as_str() {
            p.set_timecode(code.into())
        }
        let pos = (pos - self.room["delay"].as_i64().unwrap_or_default() as f32 / 1000.).max(0.);
        let idx = self
            .lines
            .partition_point(|r| r.start <= pos)
            .checked_sub(1);
        if idx != self.last_line {
            self.last_line = idx;
            p.set_before(
                idx.and_then(|i| i.checked_sub(1))
                    .map(|i| self.lines[i].text.as_str())
                    .unwrap_or("")
                    .into(),
            );
            p.set_phrase(
                idx.map(|i| self.lines[i].text.as_str())
                    .unwrap_or("")
                    .into(),
            );
            p.set_after(
                self.lines
                    .get(idx.map_or(0, |i| i + 1))
                    .map(|r| r.text.as_str())
                    .unwrap_or("")
                    .into(),
            );
            p.set_word("".into());
            p.set_prefix("".into());
        }
        if let Some(i) = idx {
            let line = &self.lines[i];
            let (word, fill, offset) =
                line.active(pos, self.lines.get(i + 1).map_or(self.total, |l| l.start));
            if p.get_word() != word {
                p.set_word(word.into())
            }
            if p.get_prefix() != &line.text[..offset] {
                p.set_prefix(line.text[..offset].into());
            }
            p.set_fill(fill);
        }
    }
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os()
        .skip(1)
        .collect::<Vec<_>>()
        .into_iter()
        .peekable();
    let benchmark = args.peek().is_some_and(|a| a == "--bench");
    let window = if benchmark {
        args.next();
        Some(bench::setup())
    } else {
        None
    };
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()?;
    let _guard = rt.enter();
    let p = Player::new()?;
    glass::attach(&p);
    let (tx, rx) = mpsc::channel();
    let file = if benchmark {
        std::env::temp_dir().join("luma-test-library.json")
    } else {
        dirs::data_local_dir()
            .ok_or("Missing app data folder")?
            .join("LumaNative/library.json")
    };
    fs::create_dir_all(file.parent().unwrap())?;
    let mut db: Value = fs::read(&file)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or(json!({}));
    let mut s = State {
        downloading: false,
        remote: None,
        grid: None,
        blend_speed: 1.,
        tx: tx.clone(),
        music: innertube::client()?,
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .user_agent("LumaMusic/2.0")
            .build()?,
        library: Rc::default(),
        queue: vec![],
        items: Rc::default(),
        likes: db["likes"]
            .as_array_mut()
            .map(std::mem::take)
            .unwrap_or_default(),
        recent: db["recent"]
            .as_array_mut()
            .map(std::mem::take)
            .unwrap_or_default(),
        file,
        index: 0,
        audio: None,
        meter: Default::default(),
        lines: vec![],
        total: 0.,
        vol: 0.75,
        serial: 0,
        search: 0,
        detail: String::new(),
        jobs: vec![],
        browse: None,
        repeat: false,
        shuffle: false,
        timer: None,
        last_line: None,
        warming: false,
        warm: None,
        joined: None,
        fading: None,
        pending: false,
        room: db["room"].take(),
        last_tick: Instant::now(),
        last_save: Instant::now(),
        last_pos: 0.,
        credit: 0.,
        resume: 0,
    };
    let preset = s.room["preset"].as_u64().unwrap_or(0).min(4) as usize;
    s.meter
        .preset
        .store(preset as u32, std::sync::atomic::Ordering::Relaxed);
    p.set_eq(dsp::NAMES[preset].into());
    s.configure(&p, false);
    if let Some(col) = s.room["tint"].as_u64() {
        p.set_tint(slint::Color::from_argb_encoded(col as u32));
    }
    if let Some(icon) = s.room["icon"]
        .as_str()
        .and_then(|v| slint::Image::load_from_path(Path::new(v)).ok())
    {
        p.set_custom_icon(icon);
    }

    if args.peek().is_some_and(|a| a == "--minimized") {
        args.next();
        p.window().set_minimized(true);
    }
    if let Some(w) = window {
        return bench::run(w, &p, &mut s, args.next().map(PathBuf::from));
    }
    let t = tx.clone();
    p.on_act(move |k| {
        let _ = t.send(Event::Act(k.to_string()));
    });
    let t = tx.clone();
    p.on_query(move |k, q| {
        let _ = t.send(Event::Query(k.to_string(), q.to_string()));
    });
    let t = tx.clone();
    p.on_choose(move |i| {
        let _ = t.send(Event::Choose(i as usize));
    });
    let t = tx.clone();
    p.on_seek(move |v| {
        let _ = t.send(Event::Seek(v));
    });
    let t = tx.clone();
    p.on_volume(move |v| {
        let _ = t.send(Event::Volume(v));
    });
    #[cfg(windows)]
    let mut desktop = desktop::Desktop::new(tx.clone());
    #[cfg(windows)]
    if let Some(key) = s.room["Hotkey"].as_str().map(str::to_owned) {
        desktop::settings("Hotkey", &key, &mut s.room);
    }
    std::thread::spawn(move || {
        let mut tracks = vec![];
        if args.peek().is_none() {
            if let Some(path) = dirs::audio_dir() {
                scan(&path, &mut tracks, 0)
            }
        } else {
            for path in args {
                scan(Path::new(&path), &mut tracks, 0)
            }
        }
        let _ = tx.send(Event::Library(tracks));
    });
    let mut widget: Option<LyricsWidget> = None;
    p.window().on_close_requested(|| {
        let _ = slint::quit_event_loop();
        slint::CloseRequestResponse::HideWindow
    });
    let weak = p.as_weak();
    let guard = std::rc::Rc::new(std::cell::RefCell::new(s));
    let state = guard.clone();
    let mut last_frame = Instant::now();
    let timer = Rc::new(Timer::default());
    let adaptive = Rc::downgrade(&timer);
    let mut interval = 50;
    timer.start(TimerMode::Repeated, Duration::from_millis(50), move || {
        if let Some(p) = weak.upgrade() {
            let mut s = state.borrow_mut();
            for e in rx.try_iter() {
                s.event(&p, e)
            }
            #[cfg(windows)]
            desktop.poll(&p, &mut s);
            let target = if !p.get_playing() && !s.pending {
                130
            } else if s.room["mode"] == "Lite" || p.window().is_minimized() {
                67
            } else if s.room["mode"] == "Max" {
                17
            } else {
                33
            };
            if target != interval {
                if let Some(t) = adaptive.upgrade() {
                    t.set_interval(Duration::from_millis(target));
                }
                interval = target;
            }
            if s.room["mode"] == "Lite" && last_frame.elapsed().as_millis() < 60 {
                return;
            }
            last_frame = Instant::now();
            s.tick(&p);
            if p.get_widget() {
                if widget.is_none() {
                    if let Ok(w) = LyricsWidget::new() {
                        let t = s.tx.clone();
                        w.on_control(move |k| {
                            let _ = t.send(Event::Act(k.to_string()));
                        });
                        let v = p.as_weak();
                        w.window().on_close_requested(move || {
                            if let Some(p) = v.upgrade() {
                                p.set_widget(false)
                            }
                            slint::CloseRequestResponse::HideWindow
                        });
                        let _ = w.show();
                        widget = Some(w);
                    }
                }
                if let Some(w) = &widget {
                    if w.get_line() != p.get_phrase() {
                        w.set_line(p.get_phrase());
                    }
                    if w.get_track() != p.get_song() {
                        w.set_track(p.get_song());
                    }
                }
            } else if let Some(w) = widget.take() {
                let _ = w.hide();
            }
        }
    });
    p.run()?;
    guard.borrow().save();
    Ok(())
}
