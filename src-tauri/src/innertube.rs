// The WebView sends only a query, collection ID or video ID. All network
// endpoints are selected by the native InnerTube client.
use rustypipe::{
    client::RustyPipe,
    model::{
        paginator::{ContinuationEndpoint, Paginator},
        ArtistItem, MusicPlaylistItem, Thumbnail, TrackItem,
    },
    param::Country,
};
use serde_json::{json, Value};
use std::time::Duration;

type Result<T> = std::result::Result<T, String>;
#[derive(Clone)]
pub struct Music(pub RustyPipe);

pub fn client() -> Result<Music> {
    RustyPipe::builder()
        .country(Country::In)
        .timeout(Duration::from_secs(25))
        .no_storage()
        .no_reporter()
        .no_botguard()
        .build()
        .map(Music)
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
        "artist":artist,"album":t.album.map(|a|a.name).unwrap_or_default(),
        "duration":t.duration.unwrap_or(0),"art":image(&t.cover,144),"cover":image(&t.cover,480)}),
    )
}

fn artist(t: ArtistItem) -> Option<Value> {
    valid_id(&t.id).then(|| {
        json!({"id":t.id,"kind":"Artist","title":t.name,"artist":"Artist",
       "art":image(&t.avatar,144),"cover":image(&t.avatar,400)})
    })
}

fn playlist(t: MusicPlaylistItem) -> Option<Value> {
    (valid_id(&t.id) && !t.is_podcast).then(|| {
        json!({"id":t.id,"kind":"Playlist","title":t.name,
        "artist":t.channel.map(|c|c.name).unwrap_or_else(||"YouTube Music".into()),
        "art":image(&t.thumbnail,144),"cover":image(&t.thumbnail,400)})
    })
}

fn page<T>(p: Paginator<T>, map: fn(T) -> Option<Value>) -> Value {
    json!({"items":p.items.into_iter().filter_map(map).collect::<Vec<_>>(),"next":p.ctoken.unwrap_or_default()})
}

fn unavailable(_: rustypipe::error::Error) -> String {
    "YouTube Music could not load these results. Check your connection and retry.".into()
}

impl Music {
    pub async fn browse(&self, mode: &str, q: &str, token: &str) -> Result<Value> {
        let q = q.trim();
        if q.len() > 512
            || q.chars().any(char::is_control)
            || token.len() > 16384
            || (matches!(mode, "Artist" | "Playlist") && !valid_id(q))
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
                    api.music_search_tracks(q)
                        .await
                        .map_err(unavailable)?
                        .items,
                    song,
                ))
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
                if let Some(id) = a.tracks_playlist_id {
                    if let Ok(p) = api.music_playlist(id).await {
                        if !p.tracks.items.is_empty() {
                            return Ok(page(p.tracks, song));
                        }
                    }
                }
                Ok(
                    json!({"items":a.tracks.into_iter().filter_map(song).collect::<Vec<_>>(),"next":""}),
                )
            }
            _ => Err("Unknown YouTube Music category.".into()),
        }
    }

    pub async fn audio(&self, id: &str) -> Result<Value> {
        if id.len() != 11 || !valid_id(id) {
            return Err("Invalid song ID.".into());
        }
        let player = self.0.query().player(id).await.map_err(|_| {
            "YouTube Music did not provide audio. This track may require sign-in or be unavailable."
        })?;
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
        Ok(Value::Array(
            streams
                .into_iter()
                .take(8)
                .map(|s| json!({"url":s.url,"mime":s.mime}))
                .collect(),
        ))
    }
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
    use super::*;
    #[test]
    fn validate_provider_ids_and_hosts() {
        assert!(valid_id("H3Kzh6RrnMc"));
        assert!(!valid_id("../track"));
        assert!(audio_host("https://media.googlevideo.com/videoplayback"));
        assert!(!audio_host("https://media.googlevideo.com.example.org/"));
        assert!(!audio_host("http://test.googlevideo.com/"));
    }
}
