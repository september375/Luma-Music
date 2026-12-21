// The WebView sends only a query, collection ID or video ID. All network
// endpoints are selected by the native InnerTube client.
use rustypipe::{
    client::RustyPipe,
    model::{
        paginator::{ContinuationEndpoint, Paginator},
        AlbumItem, AlbumType, ArtistItem, MusicPlaylistItem, Thumbnail, TrackItem,
    },
    param::Country,
};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::Duration,
};
const PART: u64 = 512 * 1024;
const FIRST: u64 = 128 * 1024;
#[derive(Clone)]
struct Source {
    ticket: u64,
    agent: String,
    url: String,
    size: u64,
}
#[derive(Default)]
struct Tickets {
    serial: u64,
    entries: VecDeque<Source>,
}
impl Tickets {
    fn issue(&mut self, url: String, size: u64, agent: String) -> u64 {
        self.serial += 1;
        self.entries.push_back(Source {
            ticket: self.serial,
            agent,
            url,
            size,
        });
        while self.entries.len() > 32 {
            self.entries.pop_front();
        }
        self.serial
    }
}

type Result<T> = std::result::Result<T, String>;
#[derive(Clone)]
pub struct Music(pub RustyPipe, reqwest::Client, Arc<Mutex<Tickets>>);

pub fn client() -> Result<Music> {
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(14))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 3 && audio_host(attempt.url().as_str()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| "Could not start the audio connection.")?;
    RustyPipe::builder()
        .country(Country::In)
        .timeout(Duration::from_secs(25))
        .no_storage()
        .no_reporter()
        .no_botguard()
        .build()
        .map(|api| Music(api, http, Default::default()))
        .map_err(|_| "YouTube Music could not start.".to_string())
}

fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 150
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn image(images: &[Thumbnail], width: u32) -> Option<&str> {
    images
        .iter()
        .min_by_key(|t| t.width.abs_diff(width))
        .map(|t| t.url.as_str())
}

// Select an actual source for the large player. Lists keep a small thumbnail.
// Prefer the largest file within our display budget. If only larger files
// exist, use the smallest of those.
fn cover(images: &[Thumbnail]) -> Option<&str> {
    images.iter().filter(|t| !t.url.is_empty()).min_by_key(|t| {
        let edge = t.width.max(t.height);
        if edge > 2048 { (1,edge) } else { (0,2048-edge) }
    }).map(|t| t.url.as_str())
}

fn song(t: TrackItem) -> Option<Value> {
    if !valid_id(&t.id) || t.id.len() != 11 || t.name.trim().is_empty() {
        return None;
    }
    let artist = t
        .artists
        .iter()
        .map(|a| a.name.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    Some(
        json!({"id":format!("yt_{}",t.id),"kind":"Music","title":t.name,
        "artist":artist,"album":t.album.as_ref().map(|a|a.name.as_str()).unwrap_or_default(),
        "albumId":t.album.as_ref().map(|a|a.id.as_str()).filter(|id|valid_id(id)),
        "number":t.track_nr,
        "duration":t.duration.unwrap_or(0),"art":image(&t.cover,144),"cover":cover(&t.cover)}),
    )
}

fn release_kind(kind: &AlbumType) -> &'static str {
    match kind {
        AlbumType::Ep => "EP",
        AlbumType::Single => "Single",
        AlbumType::Album => "Album",
        _ => "Release",
    }
}

fn release(a: AlbumItem) -> Option<Value> {
    if !valid_id(&a.id) { return None; }
    let artist = a.artists.iter().map(|v|v.name.as_str()).collect::<Vec<_>>().join(", ");
    Some(json!({"id":a.id,"kind":"Release","title":a.name,"artist":artist,
        "year":a.year,"type":release_kind(&a.album_type),
        "art":image(&a.cover,144),"cover":cover(&a.cover)}))
}

fn artist(t: ArtistItem) -> Option<Value> {
    valid_id(&t.id).then(|| {
        json!({"id":t.id,"kind":"Artist","title":t.name,"artist":"Artist",
       "art":image(&t.avatar,144),"cover":cover(&t.avatar)})
    })
}

fn playlist(t: MusicPlaylistItem) -> Option<Value> {
    (valid_id(&t.id) && !t.is_podcast).then(|| {
        json!({"id":t.id,"kind":"Playlist","title":t.name,
        "artist":t.channel.map(|c|c.name).unwrap_or_else(||"Playlist".into()),
        "art":image(&t.thumbnail,144),"cover":cover(&t.thumbnail)})
    })
}

fn page<T>(p: Paginator<T>, map: fn(T) -> Option<Value>) -> Value {
    json!({"items":p.items.into_iter().filter_map(map).collect::<Vec<_>>(),"next":p.ctoken.unwrap_or_default()})
}

fn unavailable(_: rustypipe::error::Error) -> String {
    "Could not load these results. Check your connection and retry.".into()
}

impl Music {
    pub async fn browse(&self, mode: &str, q: &str, token: &str) -> Result<Value> {
        let q = q.trim();
        if q.len() > 512
            || q.chars().any(char::is_control)
            || token.len() > 16384
            || (matches!(mode, "Artist" | "Playlist" | "Release" | "Discography") && !valid_id(q))
        {
            return Err("Invalid music query.".into());
        }
        let api = self.0.query();
        use ContinuationEndpoint::{MusicBrowse, MusicSearch};
        if !token.is_empty() {
            return match mode {
                "Music" => Ok(page(
                    api.continuation(token, MusicSearch, None)
                        .await
                        .map_err(unavailable)?,
                    song,
                )),
                "Playlist" => Ok(page(
                    api.continuation(token, MusicBrowse, None)
                        .await
                        .map_err(unavailable)?,
                    song,
                )),
                "Albums" => Ok(page(
                    api.continuation(token, MusicSearch, None).await.map_err(unavailable)?,
                    release,
                )),
                "Artists" => Ok(page(
                    api.continuation(token, MusicSearch, None)
                        .await
                        .map_err(unavailable)?,
                    artist,
                )),
                "Playlists" => Ok(page(
                    api.continuation(token, MusicSearch, None)
                        .await
                        .map_err(unavailable)?,
                    playlist,
                )),
                _ => Err("Invalid music page.".into()),
            };
        }
        match mode {
            "Music" => {
                if q.is_empty() {
                    return Ok(json!({"items":[],"next":""}));
                }
                Ok(page(
                    api.music_search_tracks(q).await.map_err(unavailable)?.items,
                    song,
                ))
            }
            "Albums" => Ok(page(
                api.music_search_albums(q).await.map_err(unavailable)?.items,
                release,
            )),
            "Discography" => {
                let records = api.music_artist_albums(q, None, None).await.map_err(unavailable)?;
                Ok(json!({"items":records.into_iter().filter_map(release).collect::<Vec<_>>(),"next":""}))
            }
            "Release" => {
                let a = api.music_album(q).await.map_err(unavailable)?;
                let artist = a.artists.iter().map(|v|v.name.as_str()).collect::<Vec<_>>().join(", ");
                let meta = json!({"id":a.id,"kind":"Release","title":a.name,"artist":artist,
                    "type":release_kind(&a.album_type),"year":a.year,
                    "art":image(&a.cover,144),"cover":cover(&a.cover)});
                let items = a.tracks.into_iter().filter_map(song).map(|mut track| {
                    for field in ["artist", "art", "cover"] {
                        if track[field].as_str().unwrap_or_default().is_empty() {
                            track[field] = meta[field].clone();
                        }
                    }
                    track["albumId"] = meta["id"].clone();
                    track["album"] = meta["title"].clone();
                    track
                }).collect::<Vec<_>>();
                Ok(json!({"items":items, "release":meta, "next":""}))
            }
            "Artists" => Ok(page(
                api.music_search_artists(q)
                    .await
                    .map_err(unavailable)?
                    .items,
                artist,
            )),
            "Playlists" => Ok(page(
                api.music_search_playlists(q, true)
                    .await
                    .map_err(unavailable)?
                    .items,
                playlist,
            )),
            "Playlist" => Ok(page(
                api.music_playlist(q).await.map_err(unavailable)?.tracks,
                song,
            )),
            "Artist" => {
                let a = api.music_artist(q, false).await.map_err(unavailable)?;
                let albums = a.albums.into_iter().filter_map(release).collect::<Vec<_>>();
                if let Some(id) = a.tracks_playlist_id {
                    if let Ok(p) = api.music_playlist(id).await {
                        if !p.tracks.items.is_empty() {
                            let mut result = page(p.tracks, song);
                            result["albums"] = Value::Array(albums);
                            return Ok(result);
                        }
                    }
                }
                Ok(
                    json!({"albums":albums,"items":a.tracks.into_iter().filter_map(song).collect::<Vec<_>>(),"next":""}),
                )
            }
            _ => Err("Unknown search category.".into()),
        }
    }

    pub async fn audio(&self, id: &str) -> Result<Value> {
        if id.len() != 11 || !valid_id(id) {
            return Err("Invalid song ID.".into());
        }
        let query = self.0.query();
        let player = query.player(id).await.map_err(|_| {
            "YouTube Music did not provide audio. This track may require sign-in or be unavailable."
        })?;
        // Keep the resolver and media request on the same RustyPipe client profile.
        let agent = query.user_agent(player.client_type);
        let mut streams = player.audio_streams;
        streams.retain(|s| {
            s.drm_track_type.is_none()
                && s.drm_systems.is_empty()
                && s.mime.starts_with("audio/")
                && audio_host(&s.url)
        });
        streams.sort_by_key(|s| {
            (
                !s.track.as_ref().is_none_or(|t| t.is_default),
                !s.mime.starts_with("audio/mp4"),
                s.bitrate.abs_diff(128000),
            )
        });
        if streams.is_empty() {
            return Err("No supported audio-only stream is available.".into());
        }
        let mut cache = self.2.lock().map_err(|_| "Playback cache unavailable.")?;
        Ok(Value::Array(
            streams
                .into_iter()
                .take(8)
                .map(|s| {
                    let ticket = cache.issue(s.url.clone(), s.size, agent.to_string());
                    json!({"url":s.url,"mime":s.mime,"bitrate":s.bitrate,"size":s.size,"ticket":ticket,"part":PART,"first":FIRST})
                })
                .collect(),
        ))
    }

    // Only use URLs resolved by this process. Never accept arbitrary URLs from JS.
    pub async fn part(&self, ticket: u64, offset: u64) -> Result<Vec<u8>> {
        let src = self
            .2
            .lock()
            .map_err(|_| "Playback cache unavailable.")?
            .entries
            .iter()
            .find(|s| s.ticket == ticket)
            .cloned()
            .ok_or("Audio link expired. Select the song again.")?;
        let end = range_end(offset, src.size)?;
        let mut response = self
            .1
            .get(src.url)
            .header(reqwest::header::USER_AGENT, src.agent)
            .header(reqwest::header::ACCEPT_ENCODING, "identity")
            .header(reqwest::header::RANGE, format!("bytes={offset}-{end}"))
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    "Audio request timed out."
                } else {
                    "Could not connect to the audio server."
                }
            })?;
        let status = response.status().as_u16();
        validate_response(
            status,
            response
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok()),
            response
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok()),
            offset,
            end,
            src.size,
        )?;
        let count = (end - offset + 1) as usize;
        let mut bytes = Vec::with_capacity(count);
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| "Audio transfer interrupted.")?
        {
            if bytes.len() + chunk.len() > count {
                return Err("Unexpected audio response length.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        if bytes.len() != count {
            return Err("Incomplete audio response.".into());
        }
        Ok(bytes)
    }
}

fn range_end(offset: u64, size: u64) -> Result<u64> {
    if offset >= size || (offset != FIRST && offset % PART != 0) || size > 12 * 1024 * 1024 {
        return Err("Outside audio buffer limits.".into());
    }
    let limit = match offset {
        0 => FIRST,
        FIRST => PART,
        _ => offset + PART,
    };
    Ok(limit.min(size) - 1)
}

fn validate_response(
    status: u16,
    range: Option<&str>,
    mime: Option<&str>,
    offset: u64,
    end: u64,
    size: u64,
) -> Result<()> {
    match status {
        206 if range == Some(format!("bytes {offset}-{end}/{size}").as_str()) => {}
        200 if offset == 0 && end + 1 == size => {}
        200 | 206 => return Err("Audio server returned an invalid byte range.".into()),
        401 | 403 => {
            return Err(format!(
                "Audio request denied (HTTP {status}). Playlist sign-in cannot unlock this stream."
            ))
        }
        429 => return Err("YouTube is limiting playback requests (HTTP 429). Try later.".into()),
        _ => return Err(format!("Audio server returned HTTP {status}.")),
    }
    if let Some(m) = mime {
        if !m.starts_with("audio/") && !m.starts_with("application/octet-stream") {
            return Err("The server returned non-audio data.".into());
        }
    }
    Ok(())
}

fn audio_host(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && u.port().is_none()
            && u.host_str()
                .is_some_and(|h| h.ends_with(".googlevideo.com"))
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn artwork_uses_separate_thumbnail_and_player_sources() {
        let pics: Vec<super::Thumbnail> = [480, 144, 4096, 1920, 720]
            .into_iter()
            .map(|edge| serde_json::from_value(serde_json::json!({
                "width":edge,"height":edge,"url":edge.to_string()
            })).unwrap())
            .collect();
        assert_eq!(super::image(&pics, 144), Some("144"));
        assert_eq!(super::cover(&pics), Some("1920"));
        assert_eq!(super::cover(&[]), None);
    }

    use super::*;
    #[test]
    fn enforce_audio_boundaries() {
        assert_eq!(range_end(0, PART + 1).unwrap(), FIRST - 1);
        assert_eq!(range_end(FIRST, PART + 1).unwrap(), PART - 1);
        assert_eq!(range_end(PART, PART + 1).unwrap(), PART);
        assert!(range_end(0, 0).is_err());
        assert!(range_end(1, 10).is_err());
        assert!(range_end(0, 13 * 1024 * 1024).is_err());
        assert!(validate_response(206, Some("bytes 0-9/15"), Some("audio/mp4"), 0, 9, 15).is_ok());
        assert!(validate_response(200, None, Some("text/html"), 0, 9, 10).is_err());
        assert!(validate_response(206, Some("bytes 1-9/15"), None, 0, 9, 15).is_err());
        assert!(validate_response(403, None, None, 0, 9, 15)
            .unwrap_err()
            .contains("403"));
    }
    #[test]
    fn validate_provider_ids_and_hosts() {
        assert!(valid_id("H3Kzh6RrnMc"));
        assert!(!valid_id("../track"));
        assert!(audio_host("https://media.googlevideo.com/videoplayback"));
        assert!(!audio_host("https://media.googlevideo.com.example.org/"));
        assert!(!audio_host("http://test.googlevideo.com/"));
    }
}

