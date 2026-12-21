// Decode off the UI thread. Only the currently playing track needs a master.
use image::{imageops::FilterType, RgbImage};
use std::{path::Path, sync::Arc};
use tokio::sync::Semaphore;

pub struct Cover {
    pub pixels: RgbImage,
    pub haze: RgbImage,
    pub palette: [u8; 3],
}

fn decode(data: &[u8], limit: u32) -> Option<Cover> {
    if data.is_empty() || data.len() > 16_000_000 {
        return None;
    }
    let mut reader = image::ImageReader::new(std::io::Cursor::new(data))
        .with_guessed_format()
        .ok()?;
    let mut bounds = image::Limits::default();
    bounds.max_image_width = Some(4096);
    bounds.max_image_height = Some(4096);
    bounds.max_alloc = Some(96 << 20);
    reader.limits(bounds);
    let original = reader.decode().ok()?;
    let side = original.width().min(original.height());
    if side == 0 {
        return None;
    }
    let pixels = if original.width() == original.height() && side <= limit {
        original.into_rgb8()
    } else {
        // Crop before scaling, keeping the original proportions.
        let square = original.crop_imm(
            (original.width() - side) / 2,
            (original.height() - side) / 2,
            side,
            side,
        );
        drop(original);
        if side > limit {
            square
                .resize_exact(limit, limit, FilterType::Lanczos3)
                .into_rgb8()
        } else {
            square.into_rgb8()
        }
    };
    // The tiny colour field is sufficient for the dock and palette.
    let field = image::imageops::thumbnail(&pixels, 8, 8);
    let haze = image::imageops::resize(&field, 96, 96, FilterType::Triangle);
    let mut sum = [0u32; 3];
    for px in field.pixels() {
        for (v, c) in sum.iter_mut().zip(px.0) {
            *v += u32::from(c);
        }
    }
    Some(Cover {
        pixels,
        haze,
        palette: sum.map(|v| (v / 64) as u8),
    })
}
pub fn embedded(path: &Path, limit: u32) -> Option<Cover> {
    use lofty::{picture::PictureType, prelude::*};
    let song = lofty::read_from_path(path).ok()?;
    let pics = song.primary_tag().or_else(|| song.first_tag())?.pictures();
    let mut choices = pics.iter().collect::<Vec<_>>();
    choices.sort_by_key(|p| {
        (
            p.pic_type() != PictureType::CoverFront,
            std::cmp::Reverse(p.data().len()),
        )
    });
    choices.into_iter().find_map(|p| decode(p.data(), limit))
}

fn sources(track: &serde_json::Value, limit: u32) -> Vec<String> {
    let mut result = Vec::new();
    for key in ["cover", "art"] {
        let Some(value) = track[key].as_str() else {
            continue;
        };
        let Ok(url) = reqwest::Url::parse(value) else {
            continue;
        };
        let host = url.host_str().unwrap_or_default();
        let scalable = host.ends_with(".ggpht.com") || host.ends_with(".googleusercontent.com");
        if url.scheme() != "https"
            || !url.username().is_empty()
            || url.password().is_some()
            || url.port().is_some()
            || (!scalable && !host.ends_with(".ytimg.com"))
        {
            continue;
        }
        // Only replace an explicit square thumbnail size, never query strings.
        if result.is_empty() && scalable && url.query().is_none() && url.fragment().is_none() {
            if let Some((base, opts)) = value.rsplit_once('=') {
                let (size, rest) = opts.split_once('-').unwrap_or((opts, ""));
                let edge = size
                    .get(1..)
                    .and_then(|n| n.parse::<u32>().ok())
                    .unwrap_or(0);
                if edge > 0 && edge < limit {
                    let resized = if size.starts_with('w')
                        && rest.split('-').next() == Some(format!("h{edge}").as_str())
                    {
                        Some(opts.replacen(
                            &format!("w{edge}-h{edge}"),
                            &format!("w{limit}-h{limit}"),
                            1,
                        ))
                    } else if size.starts_with('s') {
                        Some(opts.replacen(size, &format!("s{limit}"), 1))
                    } else {
                        None
                    };
                    if let Some(resized) = resized {
                        result.push(format!("{base}={resized}"));
                    }
                }
            }
        }
        if !result.iter().any(|s| s == value) {
            result.push(value.to_owned());
        }
    }
    result
}
async fn fetch(http: &reqwest::Client, url: &str) -> Option<Vec<u8>> {
    let mut r = http
        .get(url)
        .timeout(std::time::Duration::from_secs(8))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    if r.content_length().is_some_and(|n| n > 8_000_000) {
        return None;
    }
    let mut data = Vec::new();
    while let Some(bytes) = r.chunk().await.ok()? {
        if data.len() + bytes.len() > 8_000_000 {
            return None;
        }
        data.extend_from_slice(&bytes);
    }
    Some(data)
}

pub async fn load(track: &serde_json::Value, http: &reqwest::Client, limit: u32) -> Option<Cover> {
    static SLOT: std::sync::OnceLock<Arc<Semaphore>> = std::sync::OnceLock::new();
    let slot = SLOT.get_or_init(|| Arc::new(Semaphore::new(1)));
    if let Some(path) = track["path"].as_str() {
        let path = std::path::PathBuf::from(path);
        let permit = slot.clone().acquire_owned().await.ok()?;
        return tokio::task::spawn_blocking(move || {
            let _hold = permit;
            embedded(&path, limit)
        })
        .await
        .ok()
        .flatten();
    }
    for url in sources(track, limit) {
        let Some(data) = fetch(http, &url).await else {
            continue;
        };
        let permit = slot.clone().acquire_owned().await.ok()?;
        let pic = tokio::task::spawn_blocking(move || {
            let _hold = permit;
            decode(&data, limit)
        })
        .await
        .ok()
        .flatten();
        if pic.is_some() {
            return pic;
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_source_then_original_then_preview() {
        let t = serde_json::json!({"cover":"https://lh3.googleusercontent.com/abc=w544-h544-l90-rj","art":"https://lh3.googleusercontent.com/abc=w144-h144"});
        assert_eq!(
            sources(&t, 1536),
            [
                "https://lh3.googleusercontent.com/abc=w1536-h1536-l90-rj",
                t["cover"].as_str().unwrap(),
                t["art"].as_str().unwrap()
            ]
        );
        let signed = serde_json::json!({"cover":"https://lh3.googleusercontent.com/p=s64?sig=x","art":"https://untrusted.invalid/t"});
        assert_eq!(sources(&signed, 1536), [signed["cover"].as_str().unwrap()]);
    }
    #[test]
    fn proportional_center_crop_and_no_fake_upscale() {
        let mut data = std::io::Cursor::new(Vec::new());
        let src = RgbImage::from_fn(800, 500, |x, _| {
            image::Rgb(if (150..650).contains(&x) {
                [255, 0, 0]
            } else {
                [0, 0, 255]
            })
        });
        src.write_to(&mut data, image::ImageFormat::Png).unwrap();
        let full = decode(data.get_ref(), 1536).unwrap();
        assert_eq!(full.pixels.dimensions(), (500, 500));
        assert_eq!(full.palette, [255, 0, 0]);
        assert_eq!(
            decode(data.get_ref(), 256).unwrap().pixels.dimensions(),
            (256, 256)
        );
        assert!(decode(b"bad data", 1536).is_none());
    }
}
