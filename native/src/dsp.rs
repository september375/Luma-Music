// Nine low-pass splits give ten adjustable bands. One set of filters per channel.
// The audio callback never locks or allocates.
use rodio::{source::SeekError, Source};
use std::sync::{
    atomic::{AtomicU32, Ordering::Relaxed},
    Arc,
};
#[derive(Default)]
pub struct Meter {
    pub bands: [AtomicU32; 10],
    pub shift: AtomicU32,
    pub normalize: AtomicU32,
    pub spatial: AtomicU32,
    pub peak_eq: AtomicU32,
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
    state: Vec<[f32; 9]>,
    history: Vec<[f32; 2]>,
    coeff: [f32; 5],
    config: u32,
    hz: f32,
    alpha: [f32; 9],
    peak: [f32; 5],
    delay: Vec<f32>,
    cursor: usize,
    phase: f32,
    envelope: f32,
    right: f32,
    quiet: u32,
    channel: usize,
    count: u32,
    interval: u32,
}
impl<S: Source<Item = f32>> Filter<S> {
    pub fn new(source: S, control: Arc<Meter>) -> Self {
        let rate = source.sample_rate().max(1);
        let alpha = [44., 88., 177., 354., 707., 1414., 2828., 5657., 11314.]
            .map(|hz| 1. - (-std::f32::consts::TAU * hz / rate as f32).exp());
        Self {
            history: vec![[0.; 2]; source.channels().max(1) as usize],
            config: 0,
            hz: rate as f32,
            coeff: [1., 0., 0., 0., 0.],
            state: vec![[0.; 9]; source.channels().max(1) as usize],

            control,
            alpha,
            peak: [0.; 5],
            delay: vec![0.; (rate as usize / 22 + 4) * source.channels().max(1) as usize],
            cursor: 0,
            phase: 0.,
            envelope: 0.,
            right: 0.,
            quiet: 0,
            source,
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
                let (l, r) = if self.control.spatial.load(Relaxed) > 0 {
                    let side = (l - r) * 0.16;
                    ((l + side) * 0.88, (r - side) * 0.88)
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
        let mut adjusted = false;
        for i in 0..10 {
            let low = if i == 9 {
                x
            } else {
                z[i] += self.alpha[i] * (x - z[i]);
                z[i]
            };
            let band = low - prev;
            self.peak[i / 2] = self.peak[i / 2].max(band.abs());
            let scale = f32::from_bits(self.control.bands[i].load(Relaxed));
            adjusted |= scale > 0. && scale != 1.;
            y += band * GAINS[preset][i / 2] * if scale > 0. { scale } else { 1. };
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
        let mut out = if preset == 0 && !adjusted { x } else { y };
        if self.control.bass.load(Relaxed) > 0 {
            out += (z[0] * 0.8).clamp(-0.32, 0.32);
        }
        let config = self.control.peak_eq.load(Relaxed);
        if self.config != config {
            self.config = config;
            self.history.fill([0.; 2]);
            let db = (config >> 21) as f32 - 12.;
            let q = ((config >> 14) & 127).max(1) as f32 / 10.;
            let omega = std::f32::consts::TAU * ((config & 16383) as f32 / self.hz).min(0.47);
            let alpha = omega.sin() / (2. * q);
            let a = 10f32.powf(db / 40.);
            let d = 1. + alpha / a;
            self.coeff = [
                (1. + alpha * a) / d,
                -2. * omega.cos() / d,
                (1. - alpha * a) / d,
                -2. * omega.cos() / d,
                (1. - alpha / a) / d,
            ];
        }
        if config != 0 && config >> 21 != 12 {
            let v = &mut self.history[(self.channel + channels - 1) % channels];
            let [b0, b1, b2, a1, a2] = self.coeff;
            let val = out * b0 + v[0];
            v[0] = out * b1 - val * a1 + v[1];
            v[1] = out * b2 - val * a2;
            out = val;
        }
        let gain = f32::from_bits(self.control.gain.load(Relaxed));

        if gain > 0. {
            out *= gain;
        }
        if self.control.normalize.load(Relaxed) > 0 {
            self.envelope = out.abs().max(self.envelope * 0.99998);
            out *= (0.72 / self.envelope.max(0.1)).clamp(0.25, 2.);
        }
        // Two overlapping variable delays allow pitch to move independently of transport speed.
        let ratio = f32::from_bits(self.control.shift.load(Relaxed));
        if ratio > 0. && (ratio - 1.).abs() > 0.0001 {
            let n = self.delay.len();
            let window = (n / channels - 3) as f32;
            self.delay[self.cursor] = out;
            let tap = |phase: f32| {
                let d = 1. + phase * window;
                let i = (self.cursor + n - (d as usize) * channels) % n;
                self.delay[i] * (1. - d.fract()) + self.delay[(i + n - channels) % n] * d.fract()
            };
            let w = 1. - (2. * self.phase - 1.).abs();
            out = tap(self.phase) * w + tap((self.phase + 0.5) % 1.) * (1. - w);
            self.cursor = (self.cursor + 1) % n;
            if self.channel == 0 {
                self.phase = (self.phase + (1. - ratio) / window).rem_euclid(1.)
            }
        }
        Some(out.clamp(-1., 1.))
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
        self.history.fill([0.; 2]);
        self.delay.fill(0.);
        self.envelope = 0.;
        self.state.fill([0.; 9]);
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

#[test]
fn peak_filter_is_stable() {
    let m = Arc::new(Meter::default());
    m.peak_eq
        .store(crate::spark::peak_value(1000, 10, 6), Relaxed);
    let input = (0..4800)
        .map(|i| (std::f32::consts::TAU * i as f32 / 48.).sin() * 0.1)
        .collect::<Vec<f32>>();
    let src = rodio::buffer::SamplesBuffer::new(1, 48000, input);
    let out = Filter::new(src, m).collect::<Vec<_>>();
    assert!(out.iter().all(|v| v.is_finite()));
    assert!((out[2412] - 0.2).abs() < 0.005)
}
