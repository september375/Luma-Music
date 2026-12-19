use crate::{innertube::Music, text};
use rodio::{Decoder, OutputStream, Sink, Source};
use serde_json::Value;
use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom, Write},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};

// The downloader owns a separate file cursor. Publish only fully written ranges.
struct Growing {
    file: File,
    pos: u64,
    size: u64,
    ready: Arc<AtomicU64>,
}
impl Read for Growing {
    fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.size || b.is_empty() {
            return Ok(0);
        }
        let until = std::time::Instant::now() + Duration::from_secs(12);
        loop {
            let available = self.ready.load(Ordering::Acquire);
            if available == u64::MAX || std::time::Instant::now() >= until {
                return Err(io::Error::other("Stream interrupted"));
            }
            if available > self.pos {
                let count = b.len().min((available - self.pos) as usize);
                let n = self.file.read(&mut b[..count])?;
                self.pos += n as u64;
                return Ok(n);
            }
            std::thread::sleep(Duration::from_millis(6));
        }
    }
}
impl Seek for Growing {
    fn seek(&mut self, v: SeekFrom) -> io::Result<u64> {
        let pos = match v {
            SeekFrom::End(n) => self.size as i128 + n as i128,
            SeekFrom::Current(n) => self.pos as i128 + n as i128,
            SeekFrom::Start(n) => n as i128,
        };
        let target = u64::try_from(pos).map_err(|_| io::Error::other("Invalid seek"))?;
        self.pos = self.file.seek(SeekFrom::Start(target))?;
        Ok(self.pos)
    }
}
trait Input: Read + Seek + Send + Sync {}
impl<T: Read + Seek + Send + Sync> Input for T {}
pub struct Prepared {
    decoder: Decoder<std::io::BufReader<Box<dyn Input>>>,
    pub duration: f32,
    pub rate: f32,
}
async fn decode(input: impl Input + 'static) -> Result<Prepared, String> {
    tokio::task::spawn_blocking(move || {
        let decoder = Decoder::new(std::io::BufReader::new(Box::new(input) as Box<dyn Input>))
            .map_err(|e| e.to_string())?;
        let duration = decoder.total_duration().unwrap_or_default().as_secs_f32();
        let rate = decoder.sample_rate() as f32;
        Ok(Prepared {
            decoder,
            duration,
            rate,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
impl Prepared {
    pub fn append(self, sink: &Sink, meter: Arc<crate::dsp::Meter>) {
        sink.append(crate::dsp::Filter::new(
            self.decoder.convert_samples::<f32>(),
            meter,
        ));
    }
}
pub struct Output {
    _stream: OutputStream,
    pub handle: rodio::OutputStreamHandle,
    pub rate: f32,
    pub sink: Sink,
}
impl Output {
    pub fn play(
        device: &str,
        file: Prepared,
        volume: f32,
        meter: std::sync::Arc<crate::dsp::Meter>,
    ) -> Result<(Self, f32), String> {
        let duration = file.duration;
        let rate = file.rate;
        use cpal::traits::{DeviceTrait, HostTrait};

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
        file.append(&sink, meter);
        Ok((
            Self {
                rate,
                _stream: stream,
                handle,
                sink,
            },
            duration,
        ))
    }
}
pub async fn prepare(m: Music, t: Value) -> Result<Prepared, String> {
    if let Some(path) = t["path"].as_str() {
        return decode(File::open(path).map_err(|e| e.to_string())?).await;
    }
    let id = text(&t, "id").trim_start_matches("yt_");
    let mut sources = m.audio(id).await?;
    if let Some(q) = t["quality"].as_u64() {
        if let Some(v) = sources.as_array_mut() {
            v.sort_by_key(|s| s["bitrate"].as_u64().unwrap_or_default().abs_diff(q * 1000))
        }
    }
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

        let Some(ticket) = src["ticket"].as_u64() else {
            continue;
        };
        let first = match m.part(ticket, 0).await {
            Ok(x) if !x.is_empty() => x,
            Err(e) => {
                error = e;
                continue;
            }
            _ => continue,
        };
        let mut file = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
        let reader = file.reopen().map_err(|e| e.to_string())?;
        file.write_all(&first).map_err(|e| e.to_string())?;
        let mut offset = first.len() as u64;
        let ready = Arc::new(AtomicU64::new(offset));
        let mark = ready.clone();
        let music = m.clone();
        tokio::spawn(async move {
            while offset < size && Arc::strong_count(&mark) > 1 {
                let mut chunk = None;
                for _ in 0..2 {
                    if let Ok(data) = music.part(ticket, offset).await {
                        if !data.is_empty() {
                            chunk = Some(data);
                            break;
                        }
                    }
                }
                let Some(data) = chunk else {
                    mark.store(u64::MAX, Ordering::Release);
                    return;
                };
                if file.write_all(&data).is_err() {
                    mark.store(u64::MAX, Ordering::Release);
                    return;
                }
                offset += data.len() as u64;
                mark.store(offset, Ordering::Release);
            }
        });
        match decode(Growing {
            file: reader,
            pos: 0,
            size,
            ready,
        })
        .await
        {
            Ok(d) => return Ok(d),
            Err(e) => error = e,
        }
    }
    Err(error)
}
#[test]
fn partial_reads() {
    let mut f = tempfile::tempfile().unwrap();
    f.write_all(b"abcde").unwrap();
    f.rewind().unwrap();
    let mut r = Growing {
        file: f,
        pos: 0,
        size: 5,
        ready: Arc::new(AtomicU64::new(2)),
    };
    let mut b = [0; 5];
    assert_eq!(r.read(&mut b).unwrap(), 2);
    r.ready.store(5, Ordering::Release);
    r.read_exact(&mut b[2..]).unwrap();
    assert_eq!(&b, b"abcde");
    assert_eq!(r.seek(SeekFrom::End(-1)).unwrap(), 4);
}
