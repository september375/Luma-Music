use super::*;
use ring::rand::{SecureRandom, SystemRandom};
use std::{
    io::{Read, Write},
    net::{IpAddr, TcpListener, TcpStream, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
pub struct Remote {
    stop: Arc<AtomicBool>,
}
impl Drop for Remote {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release)
    }
}
pub fn allowed(cmd: &str) -> bool {
    if matches!(cmd, "state" | "toggle" | "next" | "prev") {
        return true;
    }
    let Some((k, n)) = cmd.split_once('/') else {
        return false;
    };
    let Ok(n) = n.parse::<usize>() else {
        return false;
    };
    match k {
        "seek" => n <= 1000,
        "volume" => n <= 100,
        "jump" => n < 100000,
        _ => false,
    }
}
fn handle(
    mut s: TcpStream,
    key: &str,
    tx: &Sender<Event>,
    stop: &AtomicBool,
) -> std::io::Result<()> {
    s.set_read_timeout(Some(Duration::from_millis(750)))?;
    s.set_write_timeout(Some(Duration::from_secs(1)))?;
    let mut buf = [0u8; 8192];
    let mut n = 0;
    let limit = Instant::now();
    while n < buf.len() && limit.elapsed() < Duration::from_secs(2) {
        let len = s.read(&mut buf[n..])?;
        if len == 0 {
            return Ok(());
        }
        n += len;
        if buf[..n].windows(4).any(|s| s == b"\r\n\r\n") {
            break;
        }
    }
    let r = String::from_utf8_lossy(&buf[..n]);
    let mut lines = r.lines();
    let head = lines.next().unwrap_or_default();
    let token = format!("Bearer {key}");
    let auth = lines.take_while(|v| !v.is_empty()).any(|l| {
        l.split_once(':')
            .is_some_and(|(k, v)| k.eq_ignore_ascii_case("authorization") && v.trim() == token)
    });
    let mut status = "200 OK";
    let mut mime = "application/json";
    let body = if head.starts_with("GET / HTTP/") {
        mime = "text/html; charset=utf-8";
        include_str!("remote.html").to_owned()
    } else if let Some(cmd) = head
        .strip_prefix("POST /")
        .and_then(|v| v.split_once(' '))
        .map(|v| v.0)
        .filter(|c| allowed(c) && auth && !stop.load(Ordering::Acquire))
    {
        let (send, recv) = mpsc::channel();
        let _ = tx.send(Event::Remote(cmd.to_string(), send));
        recv.recv_timeout(Duration::from_secs(2))
            .unwrap_or_default()
    } else {
        status = "403 Forbidden";
        "{}".into()
    };
    write!(s,"HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nCache-Control: no-store\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",body.len())
}
fn launch(p: &Player, tx: Sender<Event>) -> Result<Remote, String> {
    let udp = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    udp.connect("192.0.2.1:9").map_err(|e| e.to_string())?;
    let ip = udp.local_addr().map_err(|e| e.to_string())?.ip();
    if !matches!(ip,IpAddr::V4(v) if v.is_private()) {
        return Err("Connect to private Wi-Fi first".into());
    }
    let listener = TcpListener::bind((ip, 0)).map_err(|e| e.to_string())?;
    let addr = listener.local_addr().map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let mut bytes = [0; 16];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "Unable to start pairing")?;
    let key = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let url = format!("http://{addr}/#{key}");
    let code = qrcode::QrCode::new(url.as_bytes()).map_err(|e| e.to_string())?;
    let w = code.width();
    let size = (w + 8) * 6;
    let mut rgb = vec![255u8; size * size * 3];
    for y in 0..w {
        for x in 0..w {
            if code[(x, y)] == qrcode::Color::Dark {
                for dy in 0..6 {
                    let i = (((y + 4) * 6 + dy) * size + (x + 4) * 6) * 3;
                    rgb[i..i + 18].fill(0)
                }
            }
        }
    }
    p.set_qr(slint::Image::from_rgb8(slint::SharedPixelBuffer::<
        slint::Rgb8Pixel,
    >::clone_from_slice(
        &rgb, size as u32, size as u32
    )));
    p.set_pairing(true);
    p.set_link(url.into());
    let stop = Arc::new(AtomicBool::new(false));
    let flag = stop.clone();
    std::thread::spawn(move || {
        while !flag.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let _ = handle(stream, &key, &tx, &flag);
                }
                Err(_) => std::thread::sleep(Duration::from_millis(65)),
            }
        }
    });
    Ok(Remote { stop })
}
impl State {
    pub fn connect(&mut self, p: &Player) {
        if self.remote.take().is_some() {
            p.set_pairing(false);
            p.set_link("".into());
            p.set_qr(Default::default());
            p.set_status("Remote disconnected".into());
            return;
        }
        if self.room["private"] == true {
            p.set_status("Exit private listening to pair".into());
            return;
        }
        match launch(p, self.tx.clone()) {
            Ok(remote) => {
                self.remote = Some(remote);
                p.set_status("Connect active · choose Connect again to disconnect".into())
            }
            Err(e) => p.set_status(e.into()),
        }
    }
    pub fn command(&mut self, p: &Player, k: &str, reply: Sender<String>) {
        if self.remote.is_none() || self.room["private"] == true || !allowed(k) {
            return;
        }
        if let Some((what, n)) = k.split_once('/') {
            let n = n.parse::<usize>().unwrap_or_default();
            match what {
                "seek" => self.event(p, Event::Seek(n as f32)),
                "volume" => {
                    self.event(p, Event::Volume(n as f32));
                    p.set_volume_level(n as f32)
                }
                "jump" if n < self.queue.len() => self.play(p, n),
                _ => {}
            }
        } else if k != "state" {
            self.action(p, k)
        }
        let start = self.index.saturating_sub(10);
        let names = self
            .queue
            .iter()
            .skip(start)
            .take(100)
            .map(|v| text(v, "title").chars().take(140).collect::<String>())
            .collect::<Vec<_>>();
        let _=reply.send(json!({"title":p.get_song().as_str(),"artist":p.get_artist().as_str(),"play":p.get_playing(),"seek":p.get_progress(),"volume":self.vol*100.,"queue":names,"index":self.index,"start":start}).to_string());
    }
}
#[test]
fn commands_are_limited() {
    assert!(allowed("volume/80"));
    for s in [
        "jump/-1",
        "volume/200",
        "Desktop",
        "startup",
        "seek/5000",
        "open/file",
        "toggle/1",
    ] {
        assert!(!allowed(s))
    }
}

#[test]
fn remote_http() {
    use std::io::{Read, Write};
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let (tx, rx) = mpsc::channel();
    let server = std::thread::spawn(move || {
        for _ in 0..3 {
            let (stream, _) = listener.accept().unwrap();
            handle(stream, "test-key", &tx, &AtomicBool::new(false)).unwrap()
        }
    });
    let controller = std::thread::spawn(move || {
        if let Event::Remote(cmd, reply) = rx.recv_timeout(Duration::from_secs(4)).unwrap() {
            assert_eq!(cmd, "seek/550");
            reply.send("success".into()).unwrap()
        } else {
            panic!()
        }
    });
    for (token, cmd, expected) in [
        ("wrong", "next", "403"),
        ("test-key", "startup", "403"),
        ("test-key", "seek/550", "success"),
    ] {
        let mut s = TcpStream::connect(address).unwrap();
        write!(
            s,
            "POST /{cmd} HTTP/1.1\r\nAuthorization: Bearer {token}\r\n\r\n"
        )
        .unwrap();
        let mut result = String::new();
        s.read_to_string(&mut result).unwrap();
        assert!(result.contains(expected));
    }
    server.join().unwrap();
    controller.join().unwrap();
}
