"""UI regression checks. Requires a built dist, ffmpeg and Playwright."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist"))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}"
android = dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True,
               user_agent="Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0 Mobile Safari/537.36")
errors = []


def run(*options):
    return subprocess.check_output(["ffmpeg", "-loglevel", "error", *options])


def page(browser, mobile=True):
    p = browser.new_page(**(android if mobile else {"viewport": {"width": 1200, "height": 830}}))
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(9000)
    return p


with sync_playwright() as pw, TemporaryDirectory() as tmp:
    root = Path(tmp)
    song = root / "Afterglow.mp3"
    blank = root / "No cover.mp3"
    run("-f", "lavfi", "-i", "sine=duration=60", "-i", "native/src/dusk.jpg",
        "-map", "0:a", "-map", "1:v", "-c:a", "libmp3lame", "-c:v", "copy",
        "-id3v2_version", "3", "-metadata", "title=Afterglow", "-metadata", "artist=Sol Avery",
        "-metadata:s:v", "comment=Cover (front)", "-disposition:v", "attached_pic", str(song))
    run("-f", "lavfi", "-i", "sine=duration=20", str(blank))
    lyric = root / "song.lrc"
    lyric.write_text("""[00:00]Red light on the hillside
[00:05]One last train to catch
[00:10]We leave our shoes by the door
[00:15]<00:15>Hold <00:16>on <00:17>to <00:18>the <00:19>afterglow<00:21>
[00:21]The sky is turning gold
[00:26]Your shadow on the tiles
[00:31]A quiet kind of summer
[00:36]The city wakes below
[00:41]And all the lights go out
[00:46]We still have time
[00:51]We still have time""")
    browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"), args=["--disable-gpu"])
    p = page(browser)

    def click(key):
        p.locator(f'[data-do="{key}"]:visible').first.click()

    def upload(key, files):
        with p.expect_file_chooser() as picker:
            click(key)
        picker.value.set_files(files)

    p.goto(url)
    upload("import", [song, blank])
    p.wait_for_selector(".row")
    click("all")
    p.wait_for_selector("footer [aria-label=Pause]")
    click("toggle")
    click("now")
    btn = p.locator('#deck [data-do^="download:"]')
    btn.wait_for()
    with p.expect_download() as saving:
        btn.click()
    assert saving.value.path().read_bytes() == song.read_bytes()
    p.set_viewport_size({"width": 320, "height": 700})
    assert p.locator(".deck-tools button").evaluate_all("els=>els.every(el=>el.getBoundingClientRect().right<=320)")
    p.set_viewport_size({"width": 390, "height": 844})
    click("lyrics")
    p.wait_for_selector("body.artLyrics #lyricBackdrop.ready img")
    assert p.locator("#lyricBackdrop img").evaluate("i=>i.naturalWidth") == 448
    upload("lrc", lyric)
    p.wait_for_selector(".line.on span")
    p.evaluate("window.originalLine = document.querySelector('.line.on')")
    click("toggle")
    p.wait_for_selector("footer [aria-label=Pause]")
    click("toggle")
    p.wait_for_selector("footer [aria-label=Play]")
    assert p.evaluate("window.originalLine === document.querySelector('.line.on')")
    p.locator('[data-do="line:3"]').click()
    p.locator(".line.on span").nth(3).click()
    p.wait_for_function('document.querySelector("footer .elapsed").textContent==="0:18"')
    p.mouse.move(5, 5)
    p.wait_for_timeout(650)
    if os.getenv("LYRICS_PREVIEW"):
        p.wait_for_selector("output.show", state="detached")
        p.wait_for_timeout(300)
        p.screenshot(path=os.environ["LYRICS_PREVIEW"])
    p.locator('article').evaluate('e=>e.scrollTop=300')
    p.wait_for_timeout(100)
    assert not p.locator("body.fold24").count()
    click("next")
    p.wait_for_selector('footer b:text("No cover")')
    p.wait_for_selector('body:not(.artLyrics) #lyricBackdrop:empty', state="attached")
    p.locator('footer [data-do=prev]').evaluate("e=>e.click()")
    p.wait_for_selector("#lyricBackdrop.ready img")
    click("nav:3")
    assert p.locator("#lyricBackdrop img").count() == 0
    assert not errors, errors
    print("Android lyric cover, seek, track switch, mini player and local export passed", flush=True)
    p.close()

    audio = run("-f", "lavfi", "-i", "sine=duration=19", "-f", "wav", "pipe:1")
    image = run("-f", "lavfi", "-i", "color=blue:size=2048x2048", "-frames:v", "1", "-f", "mjpeg", "pipe:1")
    for mobile in [True, False]:
        p = page(browser, mobile)
        p.route("https://art.ggpht.com/**", lambda r: r.fulfill(body=image,
                content_type="image/jpeg", headers={"Access-Control-Allow-Origin": "*"}))
        p.expose_function("part", lambda start: base64.b64encode(audio[start:131072 if start == 0
            else (start // 524288 + 1) * 524288]).decode())
        p.add_init_script("""
          window.isTauri=true;
          window.resolves=0;
          window.__TAURI_INTERNALS__={invoke:async(cmd,a)=>{
            if(cmd==='library'){if(a.data && window.failSave && JSON.parse(a.data).tracks.length)throw Error("Disk full");if(a.data)localStorage.luma=a.data;return localStorage.luma||'{}'}
            if(cmd==='music_browse'){
              await new Promise(r=>window.releaseSearch=r);
              return {items:[{id:'yt_abcdefghijk',title:'Ember',artist:'Nara',kind:'Music',duration:19,
              art:'https://art.ggpht.com/photo=w144-h144',cover:'https://art.ggpht.com/photo=w640-h640'}]};
            }
            if(cmd==='music_audio'){
              window.resolves++;
              if(localStorage.offline)throw Error('No network');
              return [{url:'https://test.googlevideo.com/audio',ticket:1,part:524288,first:131072,
                  size:SIZE,mime:'audio/wav'}];
            }
            if(cmd==='music_part'){
              if(a.offset===131072&&window.truncate)return new Uint8Array([42]).buffer;
              if(a.offset===131072&&window.hold)await new Promise(r=>window.resumePart=r);
              return Uint8Array.from(atob(await part(a.offset)),x=>x.charCodeAt(0)).buffer;
            }
            throw Error(cmd);
          }};
        """.replace("SIZE", str(len(audio))))
        p.goto(url)
        p.fill("#search", "Ember")
        p.press("#search", "Enter")
        p.wait_for_function("!!window.releaseSearch")
        assert "youtube" not in p.locator("body").inner_text().lower()
        p.evaluate("releaseSearch()")
        p.wait_for_selector("#remoteResults .row")
        assert "youtube" not in p.locator("body").inner_text().lower()

        def download():
            click("menu:yt_abcdefghijk")
            click("download:yt_abcdefghijk")

        p.evaluate("window.truncate=true")
        download()
        p.wait_for_function("document.querySelector('output').textContent.includes('Incomplete')")
        assert not p.evaluate("JSON.parse(localStorage.luma||'{}').tracks?.length")
        p.evaluate("window.truncate=false; window.hold=true")
        download()
        p.wait_for_function("!!window.resumePart")
        download()
        p.evaluate("window.hold=false;window.resumePart()")
        p.wait_for_function("document.querySelector('output').textContent.includes('cancelled')")
        assert not p.evaluate("JSON.parse(localStorage.luma||'{}').tracks?.length")
        p.evaluate("window.failSave=true")
        download()
        p.wait_for_function("document.querySelector('output').textContent.includes('Check free space')")
        assert not p.evaluate("JSON.parse(localStorage.luma||'{}').tracks?.length")
        p.evaluate("window.failSave=false")
        download()
        p.wait_for_function("JSON.parse(localStorage.luma||'{}').tracks?.length===1")
        saved = p.evaluate("JSON.parse(localStorage.luma).tracks[0]")
        assert saved["linkedSong"] == "yt_abcdefghijk" and saved["size"] == len(audio)
        assert "googlevideo" not in p.evaluate("localStorage.luma")
        p.evaluate("localStorage.offline=1")
        click("remote:0")
        p.wait_for_selector("footer [aria-label=Pause]")
        assert p.evaluate("window.resolves") == 4
        p.wait_for_timeout(300)
        p.reload()
        p.wait_for_selector("footer.loaded")
        click("toggle")
        p.wait_for_selector("footer [aria-label=Pause]")
        click("now")
        p.wait_for_function("document.querySelector('.deck-art img')?.naturalWidth===2048")
        click("lyrics")
        p.wait_for_selector(".lyric-tools")
        if mobile:
            for width in (320, 390):
                p.set_viewport_size({"width": width, "height": 844})
                assert p.locator(".lyric-tools").evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        if mobile:
            p.wait_for_selector("#lyricBackdrop.ready img")
        else:
            assert p.locator("#lyricBackdrop img").count() == 0
        assert p.evaluate("window.resolves") == 0
        assert not errors, errors
        print("Provider-neutral search, failed/cancelled saves, 2048px art, offline replay passed", mobile)
        p.close()
    browser.close()
server.shutdown()
