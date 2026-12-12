// Linux WebKit uses a custom tauri: origin which cannot supply an HTTP
// referrer. Serve only the player shell on a short-lived loopback port.
// No media, credentials, IPC bridge, or library data pass through this port.
#[tauri::command]
pub fn player_shell(id: String) -> Result<String, String> {
    if id.len() != 11
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid video ID".into());
    }
    let url = format!("https://www.youtube.com/embed/{id}?autoplay=1&playsinline=1&controls=1");
    #[cfg(not(target_os = "linux"))]
    return Ok(url);
    #[cfg(target_os = "linux")]
    {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::time::{Duration, Instant};
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|_| "Local player unavailable")?;
        let addr = listener
            .local_addr()
            .map_err(|_| "Local player unavailable")?;
        listener
            .set_nonblocking(true)
            .map_err(|_| "Local player unavailable")?;
        let path = format!("/player/{id}");
        let location = format!("http://{addr}{path}");
        std::thread::Builder::new().spawn(move || {
            let until = Instant::now() + Duration::from_secs(10);
            while Instant::now() < until {
                let Ok((mut stream, _)) = listener.accept() else {
                    std::thread::sleep(Duration::from_millis(25));
                    continue;
                };
                let timeout = Some(Duration::from_millis(750));
                let _ = stream.set_read_timeout(timeout);
                let _ = stream.set_write_timeout(timeout);
                let mut buffer = [0u8; 8192];
                let mut n = 0;
                while n < buffer.len() {
                    let Ok(count) = stream.read(&mut buffer[n..]) else {break};
                    if count == 0 { break; }
                    n += count;
                    if buffer[..n].windows(4).any(|w| w == b"\r\n\r\n") {break}
                }
                let req = String::from_utf8_lossy(&buffer[..n]);
                if !req.starts_with(&format!("GET {path} HTTP/1.")) ||
                    !req.lines().any(|line| line.eq_ignore_ascii_case(&format!("Host: {addr}"))) {
                    continue;
                }
                let body = format!(r#"<!doctype html><style>body{{margin:0;background:black}}iframe{{display:block;width:100%;height:100vh;border:0}}</style><iframe title="YouTube" src="{url}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>"#);
                let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: strict-origin-when-cross-origin\r\nContent-Security-Policy: default-src 'none'; frame-src https://www.youtube.com; style-src 'unsafe-inline'\r\nConnection: close\r\n\r\n{}", body.len(), body);
                break;
            }
        }).map_err(|_| "Cannot start the local player")?;
        Ok(location)
    }
}
