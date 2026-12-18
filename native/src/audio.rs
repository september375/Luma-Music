use crate::{innertube::Music, text};
use rodio::{Decoder, OutputStream, Sink, Source};
use serde_json::Value;
use std::{
    fs::File,
    io::{BufReader, Seek, Write},
    time::Duration,
};

pub struct Output {
    _stream: OutputStream,
    pub rate: f32,
    pub sink: Sink,
}
impl Output {
    pub fn play(
        device: &str,
        file: File,
        volume: f32,
        meter: std::sync::Arc<crate::dsp::Meter>,
    ) -> Result<(Self, f32), String> {
        let decoder = Decoder::new(BufReader::new(file)).map_err(|e| e.to_string())?;
        let duration = decoder
            .total_duration()
            .unwrap_or(Duration::ZERO)
            .as_secs_f32();
        use cpal::traits::{DeviceTrait, HostTrait};
        let rate = decoder.sample_rate() as f32;
        let (stream, handle) = if device.is_empty() {
            OutputStream::try_default()
        } else {
            let d = cpal::default_host()
                .output_devices()
                .map_err(|e| e.to_string())?
                .find(|d| d.name().ok().as_deref() == Some(device))
                .ok_or("Output unavailable. Select System default.")?;
            OutputStream::try_from_device(&d)
        }
        .map_err(|e| e.to_string())?;
        let sink = Sink::try_new(&handle).map_err(|e| e.to_string())?;
        sink.set_volume(volume);
        sink.append(crate::dsp::Filter::new(
            decoder.convert_samples::<f32>(),
            meter,
        ));
        Ok((
            Self {
                rate,
                _stream: stream,
                sink,
            },
            duration,
        ))
    }
}
pub async fn prepare(m: Music, t: Value) -> Result<File, String> {
    if let Some(path) = t["path"].as_str() {
        return File::open(path).map_err(|e| e.to_string());
    }
    let id = text(&t, "id").trim_start_matches("yt_");
    let sources = m.audio(id).await?;
    let mut error = "No compatible AAC stream".to_owned();
    for src in sources
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| text(s, "mime").starts_with("audio/mp4"))
        .take(3)
    {
        let size = src["size"].as_u64().unwrap_or(0);
        if size == 0 || size > 12 * 1024 * 1024 {
            continue;
        }
        let mut file = tempfile::tempfile().map_err(|e| e.to_string())?;
        let mut offset = 0;
        while offset < size {
            match m.part(src["ticket"].as_u64().unwrap(), offset).await {
                Ok(data) => {
                    file.write_all(&data).map_err(|e| e.to_string())?;
                    offset += data.len() as u64;
                }
                Err(e) => {
                    error = e;
                    break;
                }
            }
        }
        if offset == size {
            file.rewind().map_err(|e| e.to_string())?;
            return Ok(file);
        }
    }
    Err(error)
}
