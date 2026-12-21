use crate::{innertube::Music, text};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

fn clean(name: &str) -> String {
    name.chars()
        .take(68)
        .map(|c| {
            if c.is_control() || "\\/:*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect::<String>()
        .trim_matches([' ', '.'])
        .to_owned()
}
fn io_error(e: std::io::Error) -> String {
    format!("Could not save the song. {e}")
}
fn publish(file: NamedTempFile, dir: &Path, t: &Value, ext: &str) -> Result<PathBuf, String> {
    let stem = format!("{} - {}", clean(text(t, "artist")), clean(text(t, "title")));
    let dest = dir.join(format!("{stem}.{ext}"));
    file.as_file().sync_all().map_err(io_error)?;
    file.persist_noclobber(&dest).map_err(|e| {
        if e.error.kind() == std::io::ErrorKind::AlreadyExists {
            "A file with that name already exists in Music › Luma.".to_owned()
        } else {
            io_error(e.error)
        }
    })?;
    Ok(dest)
}

fn copy_local(path: &Path, dir: &Path, t: &Value) -> Result<PathBuf, String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(
        ext.as_str(),
        "mp3" | "m4a" | "aac" | "flac" | "wav" | "ogg" | "alac" | "aiff" | "aif"
    ) {
        return Err("Choose a supported music file.".into());
    }
    let mut source = fs::File::open(path).map_err(io_error)?;
    let mut tmp = NamedTempFile::new_in(dir).map_err(io_error)?;
    let len = source.metadata().map_err(io_error)?.len();
    if len == 0 || std::io::copy(&mut source, &mut tmp).map_err(io_error)? != len {
        return Err("Could not read the full song.".into());
    }
    publish(tmp, dir, t, &ext)
}

// Use a separate ticket and a temporary file so changing tracks does not stop
// a save, and a failed transfer never appears in the music scanner.
pub async fn song(m: Music, t: Value) -> Result<PathBuf, String> {
    let dir = dirs::audio_dir()
        .or_else(|| dirs::home_dir().map(|p| p.join("Music")))
        .ok_or("Music folder unavailable.")?
        .join("Luma");
    fs::create_dir_all(&dir).map_err(io_error)?;
    if t["path"].is_string() {
        return tokio::task::spawn_blocking(move || {
            copy_local(Path::new(text(&t, "path")), &dir, &t)
        })
        .await
        .map_err(|_| "Copy interrupted.")?;
    }
    let sources = m.audio(text(&t, "id").trim_start_matches("yt_")).await?;
    let mut last = "No downloadable M4A for this track.".to_owned();
    'source: for s in sources
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| text(s, "mime").split(';').next() == Some("audio/mp4"))
        .take(3)
    {
        let (Some(ticket), Some(size)) = (s["ticket"].as_u64(), s["size"].as_u64()) else {
            continue;
        };
        if !(1..=12 * 1024 * 1024).contains(&size) {
            continue;
        }
        let mut tmp = NamedTempFile::new_in(&dir).map_err(io_error)?;
        let mut offset = 0;
        while offset < size {
            let buf = match m.part(ticket, offset).await {
                Ok(b) if !b.is_empty() && b.len() as u64 <= size - offset => b,
                Err(e) => {
                    last = e;
                    continue 'source;
                }
                _ => continue 'source,
            };
            if offset == 0 && buf.get(4..8) != Some(b"ftyp") {
                continue 'source;
            }
            tmp.write_all(&buf).map_err(io_error)?;
            offset += buf.len() as u64;
        }
        return publish(tmp, &dir, &t, "m4a");
    }
    Err(last)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn save_is_atomic_and_never_overwrites() {
        let dest = tempfile::tempdir().unwrap();
        let t = serde_json::json!({"title":"../Solo:*", "artist":"a\\b"});
        let src = dest.path().join("input.mp3");
        fs::write(&src, b"original").unwrap();
        let result = copy_local(&src, dest.path(), &t).unwrap();
        assert_eq!(result.parent(), Some(dest.path()));
        assert_eq!(result.file_name().unwrap(), "a_b - _Solo__.mp3");
        fs::write(&src, b"other").unwrap();
        assert!(copy_local(&src, dest.path(), &t).is_err());
        assert_eq!(fs::read(result).unwrap(), b"original");
        fs::write(&src, b"").unwrap();
        assert!(copy_local(&src, dest.path(), &t).is_err());
        assert_eq!(fs::read_dir(dest.path()).unwrap().count(), 2);
    }
}
