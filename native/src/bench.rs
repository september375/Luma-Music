use super::*;
use slint::platform::{
    software_renderer::{MinimalSoftwareWindow, RepaintBufferType},
    Platform, WindowAdapter,
};
struct Headless(Rc<MinimalSoftwareWindow>);
impl Platform for Headless {
    fn create_window_adapter(&self) -> Result<Rc<dyn WindowAdapter>, slint::PlatformError> {
        Ok(self.0.clone())
    }
}
pub fn setup() -> Rc<MinimalSoftwareWindow> {
    let window = MinimalSoftwareWindow::new(RepaintBufferType::ReusedBuffer);
    slint::platform::set_platform(Box::new(Headless(window.clone()))).unwrap();
    window
}
pub fn run(
    w: Rc<MinimalSoftwareWindow>,
    p: &Player,
    s: &mut State,
    file: Option<PathBuf>,
) -> Result<(), Box<dyn std::error::Error>> {
    p.show()?;
    w.set_size(slint::PhysicalSize::new(1000, 680));
    let mut buf = vec![slint::Rgb8Pixel::default(); 680000];
    let mut render = || {
        slint::platform::update_timers_and_animations();
        w.draw_if_needed(|r| {
            r.render(&mut buf, 1000);
        });
    };
    render();
    rss("idle");
    let rows = (0..2500)
        .map(
            |n| json!({"id":n,"title":format!("Demo track {}",n+1),"artist":"Luma","kind":"Music"}),
        )
        .collect();
    s.event(p, Event::Library(rows));
    render();
    rss("2500 tracks");
    if let Some(file) = file {
        // Pass the demo file's embedded art through the real palette and glass pipeline.
        if let Some(cover) = artwork::embedded(&file, 1536) {
            println!(
                "Decoded cover {} x {}",
                cover.pixels.width(),
                cover.pixels.height()
            );
            s.event(p, Event::Art(s.serial, cover));
            assert!(p.get_has_art());
        }
        let source = rodio::Decoder::new(std::io::BufReader::new(fs::File::open(file)?))?;
        p.set_song("After midnight".into());
        p.set_artist("Luma  /  Test signal".into());
        p.set_playing(true);
        p.set_selected(0);
        s.lines=lyrics::parse("[00:00]The lights turn low\n[00:01]<00:01>Leave <00:01.40>the <00:01.65>window <00:02.00>open\n[00:03]Let the evening in");
        s.total = 10.;
        p.set_timing("Word timestamps".into());
        use rodio::Source;
        let sample_count = source.sample_rate() as usize * source.channels() as usize / 20;
        let mut samples = dsp::Filter::new(source.convert_samples::<f32>(), s.meter.clone());
        for n in 0..40 {
            assert_eq!(samples.by_ref().take(sample_count).count(), sample_count);
            s.paint(p, n as f32 / 20.);
            render();
        }
        rss("decode and lyrics");
    }
    let raw: Vec<u8> = buf.into_iter().flat_map(|v| [v.r, v.g, v.b]).collect();
    image::save_buffer(
        "native-preview.png",
        &raw,
        1000,
        680,
        image::ColorType::Rgb8,
    )?;
    p.hide()?;
    Ok(())
}
fn rss(tag: &str) {
    if let Ok(s) = fs::read_to_string("/proc/self/status") {
        println!(
            "{tag} {}",
            s.lines().find(|l| l.starts_with("VmRSS")).unwrap_or("")
        )
    }
}

#[test]
fn tab_drag_and_swipe() {
    use slint::platform::{PointerEventButton, WindowEvent};
    use slint::LogicalPosition;
    let w = setup();
    let p = Player::new().unwrap();
    let actions = Rc::new(std::cell::RefCell::new(Vec::new()));
    let received = actions.clone();
    p.on_act(move |k| received.borrow_mut().push(k.to_string()));
    p.show().unwrap();
    w.set_size(slint::PhysicalSize::new(1000, 680));
    let mut pixels = vec![slint::Rgb8Pixel::default(); 680000];
    slint::platform::update_timers_and_animations();
    w.draw_if_needed(|r| {
        r.render(&mut pixels, 1000);
    });
    let drag = |x1, y1, x2, y2| {
        let button = PointerEventButton::Left;
        p.window().dispatch_event(WindowEvent::PointerPressed {
            position: LogicalPosition::new(x1, y1),
            button,
        });
        let position = LogicalPosition::new(x2, y2);
        p.window()
            .dispatch_event(WindowEvent::PointerMoved { position });
        p.window()
            .dispatch_event(WindowEvent::PointerReleased { position, button });
    };
    drag(68., 103., 240., 103.);
    drag(195., 635., 64., 635.);
    drag(665., 251., 786., 251.);
    assert_eq!(actions.borrow().as_slice(), ["Recent", "next", "prev"]);
    glass::attach(&p);
    drag(939., 365., 939., 365.);
    assert!(p.get_sheet());
    assert_eq!(p.get_frost().size().width, 210);
    p.set_sheet(false);
    p.set_lite(true);
    drag(939., 365., 939., 365.);
    assert!(p.get_sheet());
    assert_eq!(p.get_frost().size().width, 0);
    slint::platform::update_timers_and_animations();
    w.draw_if_needed(|r| {
        r.render(&mut pixels, 1000);
    });
    drag(854., 240., 854., 240.);
    assert!(!p.get_sheet());
    p.hide().unwrap();
}
