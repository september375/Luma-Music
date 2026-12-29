// The WebView can display a remote <img> without permission to read its
// pixels. Fetch only a bounded cover thumbnail, independently of playback.
use reqwest::{redirect::Policy, Client, Url};
use std::{sync::OnceLock, time::Duration};

const LIMIT: usize = 1024 * 1024;
static CLIENT: OnceLock<Result<Client, reqwest::Error>> = OnceLock::new();

fn cover_url(raw: &str) -> Option<Url> {
    let url = Url::parse(raw).ok()?;
    let host = url.host_str()?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || ![".ytimg.com", ".ggpht.com", ".googleusercontent.com"]
            .iter()
            .any(|suffix| host.ends_with(suffix))
    {
        return None;
    }
    Some(url)
}

#[tauri::command]
pub async fn cover_sample(url: String) -> Result<tauri::ipc::Response, String> {
    let url = cover_url(&url).ok_or("Unsupported artwork host")?;
    let client = CLIENT
        .get_or_init(|| {
            Client::builder()
                .redirect(Policy::none())
                .timeout(Duration::from_secs(5))
                .pool_max_idle_per_host(1)
                .build()
        })
        .as_ref()
        .map_err(|_| "Artwork unavailable")?;
    let mut res = client
        .get(url)
        .send()
        .await
        .map_err(|_| "Artwork unavailable")?;
    let mime = res
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.split(';').next())
        .unwrap_or_default()
        .trim();
    if !res.status().is_success()
        || !matches!(
            mime,
            "image/jpeg" | "image/png" | "image/webp" | "image/avif"
        )
        || res.content_length().is_some_and(|n| n > LIMIT as u64)
    {
        return Err("Invalid artwork".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "Artwork unavailable")? {
        if chunk.len() > LIMIT - bytes.len() {
            return Err("Artwork too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn thumbnail_hosts_only() {
        assert!(cover_url("https://lh3.googleusercontent.com/a=w144-h144").is_some());
        assert!(cover_url("https://i.ytimg.com/vi/a.jpg").is_some());
        for invalid in [
            "https://unrelated.test/a.jpg",
            "https://i.ytimg.com.other.test/",
            "https://example.org@i.ytimg.com/a",
            "http://i.ytimg.com/a",
            "https://i.ytimg.com:8080/a",
            "file:///a",
        ] {
            assert!(cover_url(invalid).is_none());
        }
    }
}
