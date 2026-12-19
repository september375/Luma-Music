// Positive energy changes in 10 ms windows. Only match steady, nearby tempos.
use rodio::Source;
pub type Grid = (f32, f32);
fn detect(samples: &[f32]) -> Option<Grid> {
    if samples.len() < 400 {
        return None;
    }
    let total = samples.iter().map(|x| x * x).sum::<f32>();
    if total < 1e-8 {
        return None;
    }
    let mut best = 0.;
    let mut period = 0;
    for lag in 33..=85 {
        let correlation = samples
            .iter()
            .zip(&samples[lag..])
            .map(|(x, y)| x * y)
            .sum::<f32>()
            / total;
        if correlation > best {
            best = correlation;
            period = lag
        }
    }
    if best < 0.22 {
        return None;
    }
    let mut phase = vec![0.; period];
    for (i, n) in samples.iter().enumerate() {
        phase[i % period] += n
    }
    let start = phase
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))?
        .0;
    Some((period as f32 / 100., start as f32 / 100.))
}
fn grid(path: &str, end: bool) -> Option<Grid> {
    let mut decoder =
        rodio::Decoder::new(std::io::BufReader::new(std::fs::File::open(path).ok()?)).ok()?;
    let base = if end {
        (decoder.total_duration()?.as_secs_f32() - 18.).max(0.)
    } else {
        0.
    };
    if base > 0. {
        decoder
            .try_seek(std::time::Duration::from_secs_f32(base))
            .ok()?
    }
    let window = (decoder.sample_rate() as usize / 100) * decoder.channels() as usize;
    let mut env = vec![];
    let mut prev = 0.;
    for _ in 0..1800 {
        let mut energy = 0.;
        let mut count = 0;
        for v in decoder.by_ref().take(window) {
            energy += (v as f32 / 32768.).powi(2);
            count += 1
        }
        if count < window {
            break;
        }
        env.push((energy - prev).max(0.));
        prev = energy;
    }
    let (step, start) = detect(&env)?;
    Some((step, base + start))
}
pub fn pair(current: &str, next: &str) -> Option<(Grid, Grid)> {
    let a = grid(current, true)?;
    let b = grid(next, false)?;
    ((b.0 / a.0 - 1.).abs() <= 0.085).then_some((a, b))
}
pub fn alignment((a, b): (Grid, Grid), time: f32) -> (f32, f32) {
    let ratio = b.0 / a.0;
    let wait = (a.1 - time - b.1 / ratio).rem_euclid(a.0);
    (ratio, wait)
}
#[test]
fn click_track() {
    let mut s = vec![0.; 1600];
    for i in (8..1600).step_by(50) {
        s[i] = 1.
    }
    assert_eq!(detect(&s), Some((0.5, 0.08)));
    assert!(detect(&[0.; 1500]).is_none());
    let (ratio, wait) = alignment(((0.5, 0.2), (0.52, 0.104)), 10.);
    assert!((ratio - 1.04).abs() < 0.001 && (wait - 0.1).abs() < 0.001);
}
