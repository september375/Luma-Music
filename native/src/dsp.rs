// Four low-pass splits give five bands. One set of filters per channel.
// The audio callback never locks or allocates.
use rodio::{source::SeekError, Source};
use std::sync::{
    atomic::{AtomicU32, Ordering::Relaxed},
    Arc,
};
#[derive(Default)]
pub struct Meter {
    pub mono: AtomicU32,
    pub balance: AtomicU32,
    pub gain: AtomicU32,
    pub bass: AtomicU32,
    pub skip: AtomicU32,
    pub skipped: AtomicU32,
    pub preset: AtomicU32,
    pub levels: [AtomicU32; 5],
}
pub const NAMES: [&str; 5] = ["Flat", "Bass", "Voice", "Bright", "Warm"];
const GAINS: [[f32; 5]; 5] = [
    [1.; 5],
    [1.78, 1.26, 1., 0.89, 1.],
    [0.71, 0.89, 1.41, 1.41, 1.],
    [0.89, 1., 1., 1.26, 1.58],
    [1.41, 1.26, 1., 0.89, 0.79],
];
pub struct Filter<S> {
    source: S,
    control: Arc<Meter>,
    state: Vec<[f32; 4]>,
    alpha: [f32; 4],
    peak: [f32; 5],
    right: f32,
    quiet: u32,
    channel: usize,
    count: u32,
    interval: u32,
}
impl<S: Source<Item = f32>> Filter<S> {
    pub fn new(source: S, control: Arc<Meter>) -> Self {
        let rate = source.sample_rate().max(1);
        let alpha = [180., 600., 2000., 7000.]
            .map(|hz| 1. - (-std::f32::consts::TAU * hz / rate as f32).exp());
        Self {
            state: vec![[0.; 4]; source.channels().max(1) as usize],
            source,
            control,
            alpha,
            peak: [0.; 5],
            right: 0.,
            quiet: 0,
            channel: 0,
            count: 0,
            interval: (rate / 20).max(1),
        }
    }
}
impl<S: Source<Item = f32>> Iterator for Filter<S> {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        let x = if self.state.len() != 2 {
            self.source.next()?
        } else if self.channel == 1 {
            self.right
        } else {
            let mut n = 0;
            loop {
                let l = self.source.next()?;
                let r = self.source.next()?;
                if self.control.skip.load(Relaxed) > 0 && l.abs().max(r.abs()) < 0.0001 {
                    self.quiet += 1;
                    if self.quiet > self.interval * 7 && n < 64 {
                        n += 1;
                        continue;
                    }
                } else {
                    self.quiet = 0
                }
                if n > 0 {
                    self.control.skipped.fetch_add(n, Relaxed);
                }
                let (l, r) = if self.control.mono.load(Relaxed) > 0 {
                    ((l + r) * 0.5, (l + r) * 0.5)
                } else {
                    (l, r)
                };
                let b = self.control.balance.load(Relaxed) as i32 as f32 / 100.;
                self.right = r * (1. + b.min(0.));
                break l * (1. - b.max(0.));
            }
        };
        let channels = self.state.len();
        let z = &mut self.state[self.channel];
        let preset = self.control.preset.load(Relaxed).min(4) as usize;
        let mut prev = 0.;
        let mut y = 0.;
        for i in 0..5 {
            let low = if i == 4 {
                x
            } else {
                z[i] += self.alpha[i] * (x - z[i]);
                z[i]
            };
            let band = low - prev;
            self.peak[i] = self.peak[i].max(band.abs());
            y += band * GAINS[preset][i];
            prev = low;
        }
        self.channel += 1;
        if self.channel == channels {
            self.channel = 0;
            self.count += 1;
            if self.count >= self.interval {
                for (i, v) in self.peak.iter().enumerate() {
                    self.control.levels[i].store((v.sqrt() * 100.).min(100.) as u32, Relaxed);
                }
                self.count = 0;
                self.peak = [0.; 5];
            }
        }
        let mut out = if preset == 0 { x } else { y };
        if self.control.bass.load(Relaxed) > 0 {
            out += (z[0] * 0.8).clamp(-0.32, 0.32);
        }
        let gain = f32::from_bits(self.control.gain.load(Relaxed));
        Some((if gain > 0. { out * gain } else { out }).clamp(-1., 1.))
    }
}
impl<S: Source<Item = f32>> Source for Filter<S> {
    fn current_frame_len(&self) -> Option<usize> {
        self.source.current_frame_len()
    }
    fn channels(&self) -> u16 {
        self.source.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.source.sample_rate()
    }
    fn total_duration(&self) -> Option<std::time::Duration> {
        self.source.total_duration()
    }
    fn try_seek(&mut self, pos: std::time::Duration) -> Result<(), SeekError> {
        self.source.try_seek(pos)?;
        self.quiet = 0;
        self.control.skipped.store(0, Relaxed);
        self.state.fill([0.; 4]);
        self.channel = 0;
        self.peak = [0.; 5];
        Ok(())
    }
}
#[test]
fn flat_is_transparent() {
    let input = vec![0.92f32, -0.23, 0., 0.5];
    let src = rodio::buffer::SamplesBuffer::new(2, 44100, input.clone());
    assert_eq!(
        Filter::new(src, Default::default()).collect::<Vec<_>>(),
        input
    );
}

#[test]
fn stereo_controls_and_silence() {
    let meter = Arc::new(Meter::default());
    meter.mono.store(1, Relaxed);
    meter.balance.store(100, Relaxed);
    let src = rodio::buffer::SamplesBuffer::new(2, 44100, vec![1f32, 0., -1., 1.]);
    assert_eq!(
        Filter::new(src, meter.clone()).collect::<Vec<_>>(),
        vec![0., 0.5, 0., 0.]
    );
    meter.skip.store(1, Relaxed);
    let src = rodio::buffer::SamplesBuffer::new(2, 1000, vec![0f32; 2000]);
    let count = Filter::new(src, meter.clone()).count();
    assert!(count < 800);
    assert_eq!(count as u32 + meter.skipped.load(Relaxed) * 2, 2000);
}
