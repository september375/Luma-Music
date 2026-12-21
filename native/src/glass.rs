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
