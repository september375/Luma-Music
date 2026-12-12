use crate::database::{Db, Result};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::sync::{watch, Mutex};
pub struct Service {
    pub db: Db,
    pub client: Client,
    pub changes: watch::Sender<u64>,
    pub serial: Mutex<()>,
    pub artwork: Vec<Mutex<()>>,
}
fn valid(s: &str) -> bool {
    !s.is_empty()
        && s.len() < 256
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn key() -> Option<String> {
    std::env::var("YOUTUBE_API_KEY")
        .ok()
        .filter(|k| !k.trim().is_empty())
        .or_else(|| option_env!("YOUTUBE_API_KEY").map(str::to_owned))
        .filter(|k| !k.trim().is_empty())
}
fn reason(code: u16, body: &str) -> String {
    match code {
        429 => "YouTube rate limit reached. Try later.",
        403 if body.contains("quota") || body.contains("LimitExceeded") => {
            "YouTube quota exhausted. Try after the quota resets."
        }
        400 if body.contains("API_KEY_INVALID") || body.contains("API key") => {
            "Invalid YouTube API key. Check the build configuration."
        }
        403 => "YouTube denied access. Check API enablement and key restrictions.",
        _ => "YouTube cannot serve this request. Try a different search.",
    }
    .into()
}
impl Service {
    async fn fetch(&self, url: Url, auth: bool, limit: u32) -> Result<Vec<u8>> {
        let id = url.as_str();
        if let Some(v) = self.db.get(id) {
            return Ok(v);
        }
        for n in 0..3 {
            let mut req = self.client.get(url.clone());
            if auth {
                req=req.header("X-Goog-Api-Key",key().ok_or("YouTube discovery needs YOUTUBE_API_KEY. Use a configured build or set the environment variable. Local music is available offline.")?)
            }
            if let Ok(mut r) = req.send().await {
                if r.status().is_success() {
                    let mut data = Vec::new();
                    while let Some(chunk) = r.chunk().await.map_err(|_| "Download interrupted")? {
                        if data.len() + chunk.len() > 3_000_000 {
                            return Err("Response too large".into());
                        }
                        data.extend_from_slice(&chunk)
                    }
                    self.db
                        .put(id, &data, if auth { 1800 } else { 604800 }, limit);
                    return Ok(data);
                }
                if !r.status().is_server_error() {
                    return Err(reason(
                        r.status().as_u16(),
                        &r.text().await.unwrap_or_default(),
                    ));
                }
            }
            if n < 2 {
                tokio::time::sleep(Duration::from_millis(400 << n)).await
            }
        }
        Err("Connection failed. Check your network or try again later.".into())
    }
    async fn list(&self, endpoint: &str, pairs: &[(&str, &str)], limit: u32) -> Result<Value> {
        let url = Url::parse_with_params(
            &format!("https://www.googleapis.com/youtube/v3/{endpoint}"),
            pairs,
        )
        .map_err(|_| "Invalid request")?;
        serde_json::from_slice(&self.fetch(url, true, limit).await?)
            .map_err(|_| "Unreadable YouTube response".into())
    }
    pub async fn browse(
        &self,
        mode: &str,
        q: &str,
        page: &str,
        region: &str,
        limit: u32,
    ) -> Result<Value> {
        let _guard = self.serial.lock().await;
        if q.len() > 500
            || page.len() > 512
            || region.len() != 2
            || !region.bytes().all(|b| b.is_ascii_uppercase())
        {
            return Err("Check search or region".into());
        }
        let mut p = vec![("part", "snippet"), ("maxResults", "20")];
        if !page.is_empty() {
            p.push(("pageToken", page))
        }
        let endpoint = match mode {
            "Trending" => {
                p[0].1 = "snippet,contentDetails";
                p.extend([
                    ("chart", "mostPopular"),
                    ("regionCode", region),
                    ("videoCategoryId", "10"),
                ]);
                "videos"
            }
            "Playlist" if valid(q) => {
                p.push(("playlistId", q));
                "playlistItems"
            }
            "Channel" if valid(q) => {
                p.push(("channelId", q));
                "playlists"
            }
            "Videos" | "Artists" | "Playlists" if !q.trim().is_empty() => {
                p.extend([
                    ("q", q),
                    ("regionCode", region),
                    ("order", "relevance"),
                    (
                        "type",
                        match mode {
                            "Artists" => "channel",
                            "Playlists" => "playlist",
                            _ => "video",
                        },
                    ),
                ]);
                if mode == "Videos" {
                    p.extend([("videoCategoryId", "10"), ("videoEmbeddable", "true")])
                }
                "search"
            }
            _ => return Err("Choose music or enter a search".into()),
        };
        if endpoint == "search" {
            p.push(("fields","nextPageToken,items(id,snippet(title,channelId,channelTitle,thumbnails(default,medium)))"));
        }
        let v = self.list(endpoint, &p, limit).await?;
        let mut rows = Vec::new();
        for item in v["items"].as_array().ok_or("Missing results")? {
            let s = &item["snippet"];
            let (kind, id) = match mode {
                "Artists" => ("Channel", &item["id"]["channelId"]),
                "Playlists" => ("Playlist", &item["id"]["playlistId"]),
                "Channel" => ("Playlist", &item["id"]),
                "Playlist" => ("Video", &s["resourceId"]["videoId"]),
                "Trending" => ("Video", &item["id"]),
                _ => ("Video", &item["id"]["videoId"]),
            };
            if !id.as_str().is_some_and(valid) {
                continue;
            }
            rows.push(json!({"kind":kind,"id":id,"title":s["title"],"artist":s["videoOwnerChannelTitle"].as_str().or(s["channelTitle"].as_str()),"channel":s["channelId"],"art":s["thumbnails"]["medium"]["url"].as_str().or(s["thumbnails"]["default"]["url"].as_str()),"duration":item["contentDetails"]["duration"]}));
        }
        Ok(json!({"items":rows,"next":v["nextPageToken"]}))
    }
    pub async fn durations(&self, ids: Vec<String>, limit: u32) -> Result<Value> {
        if ids.is_empty() || ids.len() > 20 || ids.iter().any(|id| id.len() != 11 || !valid(id)) {
            return Err("Invalid video list".into());
        }
        let ids = ids.join(",");
        let data = self
            .list(
                "videos",
                &[
                    ("part", "contentDetails"),
                    ("id", ids.as_str()),
                    ("fields", "items(id,contentDetails/duration)"),
                ],
                limit,
            )
            .await?;
        let mut times = json!({});
        for item in data["items"].as_array().into_iter().flatten() {
            if let Some(id) = item["id"].as_str() {
                times[id] = item["contentDetails"]["duration"].clone();
            }
        }
        Ok(times)
    }
    pub async fn art(&self, path: String, limit: u32) -> Result<String> {
        use base64::Engine;
        let url = Url::parse(&path).map_err(|_| "Invalid image")?;
        if url.scheme() != "https"
            || !matches!(
                url.host_str(),
                Some(
                    "i.ytimg.com" | "yt3.ggpht.com" | "yt3.googleusercontent.com" | "i1.ytimg.com"
                )
            )
            || url.port().is_some()
        {
            return Err("Invalid image host".into());
        }
        let _guard = self.artwork[path.bytes().map(usize::from).sum::<usize>() % 8]
            .lock()
            .await;
        let bytes = self.fetch(url, false, limit).await?;
        Ok(format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ))
    }
}
#[test]
fn errors() {
    assert!(reason(403, "quotaExceeded").contains("quota"));
    assert!(reason(400, "API_KEY_INVALID").contains("Invalid"));
    assert!(!valid("../a"));
}
