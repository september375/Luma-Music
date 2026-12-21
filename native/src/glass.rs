// Sample the artwork colour field only when a new cover arrives. The Slint
// software renderer can then reuse the strip as a regular, clipped image.
pub fn bevel(field: &image::RgbImage) -> Vec<u8> {
    let (w, h) = (384usize, 30usize);
    let mut out = Vec::with_capacity(w * h * 4);
    for y in 0..h {
        for x in 0..w {
            let u = (x as f32 + 0.5) / w as f32;
            let v = (y as f32 + 0.5) / h as f32;
            let nx = (2. * u - 1.).signum() * ((u - 0.5).abs() * w as f32 - 177.).max(0.);
            let ny = (v - 0.5) * h as f32;
            let length = nx.hypot(ny);
            let t = ((length - 4.) / 11.).clamp(0., 1.);
            let curve = t * t * (3. - 2. * t) / length.max(1.);
            let sx = (u - nx * curve * 0.05).clamp(0., 1.);
            let sy = (0.42 + 0.44 * v - ny * curve * 0.29).clamp(0., 1.);
            let texel = field.get_pixel(
                (sx * (field.width() - 1) as f32).round() as u32,
                (sy * (field.height() - 1) as f32).round() as u32,
            );
            let spec = (length - 13.).clamp(0., 1.) * (0.5 + 0.5 * (6. * u + 2. * v).cos());
            for (i, c) in texel.0.iter().enumerate() {
                let base = [22., 21., 30.][i];
                out.push((base + f32::from(*c) * 0.31 + 42. * spec + (1. - v) * 9.) as u8);
            }
            // Clip the capsule here since the CPU renderer uses rectangular image clips.
            out.push(((15.1 - length).clamp(0., 1.) * 255.) as u8);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strip_is_bounded_and_tinted() {
        let pixels = bevel(&image::RgbImage::from_pixel(
            96,
            96,
            image::Rgb([200, 80, 42]),
        ));
        assert_eq!(pixels.len(), 384 * 30 * 4);
        assert!(pixels.chunks_exact(4).all(|c| c[0] > c[1] && c[0] < 150));
        assert_eq!(pixels[3], 0);
        assert_eq!(pixels[(384 * 14 + 192) * 4 + 3], 255);
        assert_ne!(
            &pixels[60..63],
            &pixels[384 * 14 * 4 + 60..384 * 14 * 4 + 63]
        );
    }
}

// Sample Luma's own window only once, before opening the track menu. Never
// read other windows or retain a full-size bitmap between frames.
use crate::Player;
use slint::{ComponentHandle, Image, Rgba8Pixel, SharedPixelBuffer};
pub fn attach(p: &Player) {
    let weak = p.as_weak();
    p.on_sample_sheet(move || {
        let Some(p) = weak.upgrade() else { return };
        p.set_frost(Default::default());
        let sz = p.window().size();
        if p.get_lite() || p.get_black() || sz.width as u64 * sz.height as u64 > 1_650_000 {
            return;
        }
        if let Ok(snap) = p.window().take_snapshot() {
            let pixels = menu(&snap, p.window().scale_factor());
            p.set_frost(Image::from_rgba8(pixels));
        }
    });
    let weak = p.as_weak();
    p.on_discard_sheet(move || {
        let weak = weak.clone();
        slint::Timer::single_shot(std::time::Duration::from_millis(230), move || {
            if let Some(p) = weak.upgrade() {
                if !p.get_sheet() {
                    p.set_frost(Default::default());
                }
            }
        });
    });
}

fn menu(snap: &SharedPixelBuffer<Rgba8Pixel>, scale: f32) -> SharedPixelBuffer<Rgba8Pixel> {
    let (w, h) = (snap.width(), snap.height());
    let sw = (420. * scale).min(w as f32 - 32. * scale).max(1.);
    let sh = 337. * scale;
    let (left, top) = ((w as f32 - sw) * 0.5, h as f32 - sh - 18. * scale);
    // A quarter-resolution colour field is sufficient for the optical blur.
    let field = image::RgbImage::from_fn(105, 84, |x, y| {
        let u = (left + (x as f32 + 0.5) * sw / 105.).clamp(0., (w - 1) as f32) as u32;
        let v = (top + (y as f32 + 0.5) * sh / 84.).clamp(0., (h - 1) as f32) as u32;
        let c = snap.as_slice()[(v * w + u) as usize];
        image::Rgb([c.r, c.g, c.b])
    });
    let blurred = image::imageops::blur(&field, 2.35);
    let mut pixels = SharedPixelBuffer::<Rgba8Pixel>::new(210, 168);
    for (i, pix) in pixels.make_mut_slice().iter_mut().enumerate() {
        let x = (i % 210) as f32 + 0.5;
        let y = (i / 210) as f32 + 0.5;
        let dx = x - x.clamp(14., 196.);
        let dy = y - y.clamp(14., 154.);
        let radius = dx.hypot(dy);
        let bend = ((radius - 5.) / 9.).clamp(0., 1.).powi(2) * 0.57;
        let u = ((x - dx * bend) * 0.5) as u32;
        let v = ((y - dy * bend) * 0.5) as u32;
        let [r, g, b] = blurred.get_pixel(u.min(104), v.min(83)).0;
        let light = (radius - 12.7).clamp(0., 1.) * (19. - 10. * (dy - dx) / 14.);
        let tint = |v: u8, base: f32| (base + v as f32 * 0.52 + light) as u8;
        *pix = Rgba8Pixel::new(
            tint(r, 11.),
            tint(g, 11.),
            tint(b, 20.),
            ((14. - radius).clamp(0., 1.) * 224.) as u8,
        );
    }
    pixels
}
#[test]
fn menu_uses_visible_pixels_and_keeps_transparent_corners() {
    let mut snap = SharedPixelBuffer::<Rgba8Pixel>::new(800, 600);
    let dark = menu(&snap, 1.);
    snap.make_mut_slice()
        .fill(Rgba8Pixel::new(233, 18, 42, 255));
    let light = menu(&snap, 1.);
    let i = 210 * 84 + 105;
    assert_eq!(light.as_slice()[0].a, 0);
    assert!(light.as_slice()[i].r > dark.as_slice()[i].r + 70);
    assert!(light.as_slice()[i].a < 255);
}
