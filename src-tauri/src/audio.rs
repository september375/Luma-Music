// Bounded fallback for audio the system WebView cannot decode.
use std::io::Cursor;
use symphonia::core::{audio::SampleBuffer, errors::Error, io::MediaSourceStream, probe::Hint};
fn decode(input: Vec<u8>) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let src = MediaSourceStream::new(Box::new(Cursor::new(input)), Default::default());
    let mut reader = symphonia::default::get_probe()
        .format(&Hint::new(), src, &Default::default(), &Default::default())?
        .format;
    let track = reader.default_track().ok_or("No audio")?;
    let id = track.id;
    let mut decoder =
        symphonia::default::get_codecs().make(&track.codec_params, &Default::default())?;
    let mut bytes = Cursor::new(Vec::new());
    let mut output = None;
    let mut target = Some(&mut bytes);
    loop {
        let packet = match reader.next_packet() {
            Ok(p) => p,
            Err(Error::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.into()),
        };
        if packet.track_id() != id {
            continue;
        }
        let data = decoder.decode(&packet)?;
        let spec = *data.spec();
        if spec.channels.count() > 2 || data.capacity() > 1_000_000 {
            return Err("Unsupported audio".into());
        }
        let mut samples = SampleBuffer::<i16>::new(data.capacity() as u64, spec);
        samples.copy_interleaved_ref(data);
        if output.is_none() {
            output = Some(hound::WavWriter::new(
                target.take().ok_or("Invalid writer")?,
                hound::WavSpec {
                    channels: spec.channels.count() as u16,
                    sample_rate: spec.rate,
                    bits_per_sample: 16,
                    sample_format: hound::SampleFormat::Int,
                },
            )?)
        }
        if let Some(w) = output.as_mut() {
            if (w.len() as usize + samples.len()) > 48 * 1024 * 1024 {
                return Err("Decoded audio too large".into());
            }
            for sample in samples.samples() {
                w.write_sample(*sample)?
            }
        }
    }
    let w = output.take().ok_or("Empty audio")?;
    w.finalize()?;
    drop(output);
    drop(target);
    Ok(bytes.into_inner())
}
#[tauri::command]
pub async fn decode_audio(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let input = match request.body() {
        tauri::ipc::InvokeBody::Raw(b) if b.len() <= 32 * 1024 * 1024 => b.clone(),
        _ => return Err("Audio too large for fallback decoder".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        decode(input)
            .map(tauri::ipc::Response::new)
            .map_err(|_| String::from("Unsupported, damaged or oversized audio"))
    })
    .await
    .map_err(|_| String::from("Decoder unavailable"))?
}

