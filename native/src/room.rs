use super::*;
fn period() -> String {
    let now = time::OffsetDateTime::now_utc();
    format!("{}-{:02}", now.year(), now.month() as u8)
}
pub fn receive(input: &str) -> Option<(Value, u64)> {
    if input.len() > 2048 {
        return None;
    }
    let v: Value = serde_json::from_str(input).ok()?;
    let id = v[1].as_str()?;
    let seconds = v[2].as_u64()?;
    if v[0] != "Luma1"
        || v.as_array()?.len() != 5
        || !id.starts_with("yt_")
        || id.len() != 14
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        || seconds > 86400
    {
        return None;
    }
    Some((
        json!({"id":id,"kind":"Music","title":v[3].as_str()?,"artist":v[4].as_str()?}),
        seconds,
    ))
}
impl State {
    pub fn record(&mut self, pos: f32) {
        if self.room["private"] == true {
            return;
        }
        let now = Instant::now();
        let delta = pos - self.last_pos;
        let elapsed = now.duration_since(self.last_tick).as_secs_f32();
        self.last_tick = now;
        self.last_pos = pos;
        if delta > 0. && delta < (elapsed + 0.2).min(5.) {
            self.credit += delta
        }
        if self.credit >= 1. {
            let n = self.credit.floor() as u64;
            self.credit -= n as f32;
            let t = &self.queue[self.index];
            let id = text(t, "id");
            let slot = (time::OffsetDateTime::now_utc().hour() / 6).to_string();
            let artist = text(t, "artist");
            let weight = &mut self.room["hours"][slot][artist];
            *weight = json!(weight.as_u64().unwrap_or_default() + n);
            let day = time::OffsetDateTime::now_utc().date().to_string();
            self.room["days"][day][id] = json!(true);
            let month = period();
            let row = &mut self.room["months"][&month][id];
            if row.is_null() {
                *row = json!({"song":t,"secs":0})
            }
            row["secs"] = json!(row["secs"].as_u64().unwrap_or(0) + n);
            if self.last_save.elapsed().as_secs() > 45 {
                self.save();
                self.last_save = now;
            }
        }
    }
    pub fn room_action(&mut self, p: &Player, k: &str) -> bool {
        let current = self.queue.get(self.index).cloned().unwrap_or_default();
        let artist = text(&current, "artist");
        let input = p.get_input().trim().to_owned();
        let mut rows = vec![];
        let mut title = k.to_string();
        let mut status = String::new();
        match k {
            "More" => {
                title = "Listening room".into();
                for (key, name, hint) in [
                    ("Spark", "Luma 2.5.2", "DJ · Connect · Clips · Stats"),
                    ("Mixes", "Discover", "Daily mix · Flow · Match"),
                    ("Studio", "Sound studio", "Devices · balance · A–B"),
                    ("Desk", "Desktop", "Game mode · vinyl · widget"),
                    ("Calendar", "Memories", "Journey by date"),
                    ("Vault", "Collections", "Spaces · capsules · recovery"),
                    ("Wrapped", "Wrapped", "Year to date"),
                    ("Months", "Time Machine", "Monthly listening"),
                    ("Follow", "Follow / unfollow", "Playing artist"),
                    ("Following", "Following", "Saved artists"),
                    ("Rediscover", "Rediscover", "Older favourites"),
                    ("Add", "Add to playlist", "Name in search box"),
                    ("Lists", "My playlists", "Saved on this device"),
                    ("Send", "Luma Connect", "Get code"),
                    ("Receive", "Resume here", "Paste code in search"),
                    ("ArtistRadio", "Artist radio", "Play similar tracks"),
                    #[cfg(windows)]
                    ("Discord", "Discord", "Enter app ID or clear to disable"),
                    ("Mini", "Mini player", "Resize window"),
                ] {
                    rows.push(json!({"id":key,"kind":"Action","artist":hint,"title":name}))
                }
            }
            "Discord" => {
                if input.is_empty()
                    || ((16..=20).contains(&input.len())
                        && input.bytes().all(|b| b.is_ascii_digit()))
                {
                    self.room["discord"] = json!(input);
                    self.save();
                    p.set_status(
                        if input.is_empty() {
                            "Discord sharing disabled"
                        } else {
                            "Discord sharing enabled"
                        }
                        .into(),
                    )
                } else {
                    p.set_status("Enter your numeric Discord application ID in Search".into())
                }
                return true;
            }
            "Mini" => {
                p.window().set_size(slint::LogicalSize::new(490., 460.));
                p.set_focus_mode(true);
                return true;
            }
            "Send" => {
                if !text(&current, "id").starts_with("yt_") {
                    p.set_status("Play a YouTube Music track first".into());
                    return true;
                }
                let seconds = self
                    .audio
                    .as_ref()
                    .map_or(0, |a| a.sink.get_pos().as_secs());
                p.set_input(
                    json!([
                        "Luma1",
                        current["id"],
                        seconds,
                        text(&current, "title")
                            .chars()
                            .take(150)
                            .collect::<String>(),
                        artist.chars().take(150).collect::<String>()
                    ])
                    .to_string()
                    .into(),
                );
                p.set_status("Copy the code from the search box".into());
                return true;
            }
            "Receive" => {
                if let Some((t, seconds)) = receive(&input) {
                    self.queue = vec![t];
                    self.play(p, 0);
                    self.resume = seconds;
                } else {
                    p.set_status("Paste a Luma Connect code in the search box first".into())
                }
                return true;
            }
            "ArtistRadio" => {
                if artist.is_empty() {
                    p.set_status("Choose a song first".into())
                } else {
                    p.set_radio(true);
                    self.query(p, "Radio".into(), artist.into())
                }
                return true;
            }
            "Follow" => {
                if artist.is_empty() {
                    p.set_status("Choose a song first".into());
                    return true;
                }
                let entry = &mut self.room["following"][artist];
                *entry = json!(!entry.as_bool().unwrap_or(false));
                p.set_status(
                    format!(
                        "{} {}",
                        if *entry == true {
                            "Following"
                        } else {
                            "Unfollowed"
                        },
                        artist
                    )
                    .into(),
                );
                self.save();
                return true;
            }
            "Following" => {
                if let Some(m) = self.room["following"].as_object() {
                    for (a, b) in m {
                        if *b == true {
                            rows.push(json!({"kind":"MusicSearch","id":a,"title":a,"artist":"Find songs"}))
                        }
                    }
                }
            }
            "Rediscover" => {
                rows = self
                    .likes
                    .iter()
                    .filter(|t| !self.recent.iter().take(20).any(|r| r["id"] == t["id"]))
                    .cloned()
                    .collect()
            }
            "Add" => {
                if current.is_null() || input.is_empty() || input.len() > 120 {
                    p.set_status("Play a song, type a playlist name above, then click Add".into());
                    return true;
                }
                self.backup(&input);
                let list = &mut self.room["lists"][&input];
                if list.is_null() {
                    *list = json!([])
                }
                if let Some(a) = list.as_array_mut() {
                    if !a.iter().any(|t| t["id"] == current["id"]) {
                        a.push(current)
                    }
                }
                self.save();
                p.set_status(format!("Saved to {input}").into());
                return true;
            }
            "Lists" => {
                if let Some(lists) = self.room["lists"].as_object() {
                    for (name, v) in lists {
                        rows.push(json!({"id":format!("list/{name}"),"title":name,"artist":format!("{} songs",v.as_array().map_or(0,Vec::len)),"kind":"Action"}))
                    }
                }
            }
            "Months" => {
                if let Some(months) = self.room["months"].as_object() {
                    for name in months.keys().rev() {
                        rows.push(json!({"id":format!("month/{name}"),"title":name,"artist":"Top tracks","kind":"Action"}))
                    }
                }
            }
            _ if k.starts_with("list/") => {
                title = k[5..].into();
                rows = self.room["lists"][&title]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
            }
            _ if k == "Wrapped" || k.starts_with("month/") => {
                let prefix = k
                    .strip_prefix("month/")
                    .map(str::to_owned)
                    .unwrap_or_else(|| period()[..4].into());
                title = format!("Top tracks · {prefix}");
                let mut rank = std::collections::HashMap::new();
                let mut total = 0;
                if let Some(months) = self.room["months"].as_object() {
                    for (key, v) in months {
                        if key.starts_with(&prefix) {
                            if let Some(map) = v.as_object() {
                                for (id, row) in map {
                                    let n = row["secs"].as_u64().unwrap_or(0);
                                    total += n;
                                    rank.entry(id).or_insert((0, &row["song"])).0 += n;
                                }
                            }
                        }
                    }
                }
                let mut sorted = rank.into_values().collect::<Vec<_>>();
                sorted.sort_by_key(|v| std::cmp::Reverse(v.0));
                rows = sorted.into_iter().map(|(_, t)| t.clone()).collect();
                status = format!("{} min • {} tracks", total / 60, rows.len());
            }
            _ => return false,
        }
        self.search += 1;
        if rows.is_empty() {
            status = "Nothing here yet".into()
        }
        self.display(p, &title, rows);
        p.set_status(status.into());
        true
    }
}
#[test]
fn handoff() {
    assert_eq!(
        receive(r#"["Luma1","yt_abcdefghijk",14,"title","artist"]"#)
            .unwrap()
            .1,
        14
    );
    assert!(receive(r#"["Luma1","file:///foo",14,"title","artist"]"#).is_none());
}
