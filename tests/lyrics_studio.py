"""Run against dist with Playwright and ffmpeg, without any API key."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from tempfile import TemporaryDirectory
from pathlib import Path
import subprocess, os
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw, TemporaryDirectory() as directory:
    track=Path(directory)/'tone.mp3'
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','sine=duration=30',str(track)],check=True)
    b=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    p=b.new_page(viewport={'width':1190,'height':780})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(6000)
    p.goto('http://127.0.0.1:'+str(server.server_port))
    def click(c):
        p.locator('[data-do="'+c+'"]:visible').first.click()
    def upload(c,f):
        with p.expect_file_chooser() as fc:
            click(c)
        fc.value.set_files(f)
    p.wait_for_selector('.hero')
    p.wait_for_timeout(550)
    print('DOM ready, ms',p.evaluate("performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd"))
    if os.getenv('SCREENSHOTS'):
        p.screenshot(path='docs/home.png')
        p.set_viewport_size({'width':390,'height':844})
        p.wait_for_timeout(500)
        p.screenshot(path='docs/mobile.png')
        p.set_viewport_size({'width':1190,'height':780})
        p.wait_for_timeout(400)
    upload('import',track)
    click('all')
    p.wait_for_function("document.querySelector('.elapsed')?.textContent==='0:01'")
    click('toggle')
    click("now")
    click("lyrics")
    lyric=Path(directory)/"test.lrc"
    lyric.write_text("[00:00]<00:00>Stars <00:02>align<00:04>\n[00:06]<00:06>One <00:08>two<00:10>")
    upload("lrc",lyric)
    p.wait_for_selector(".line.on span")
    p.locator(".line.on span").last.click()
    p.wait_for_function("document.querySelector('.elapsed')?.textContent==='0:02'")
    click("zLyrics")
    with p.expect_download() as dl:click("zLineCard")
    assert dl.value.path().read_bytes()[:8]==b"\x89PNG\r\n\x1a\n"
    click("zLyrics");upload("zHarmony",lyric)
    p.wait_for_selector(".harmony22")
    click("zLyrics");upload("zTranslated",lyric)
    p.wait_for_selector(".translation22")
    click("zLyrics");p.fill("#size22","44");p.select_option("#align22","center");click("zStyle")
    assert p.locator(".line.on").evaluate("e=>getComputedStyle(e).textAlign")=="center"
    assert not errors,errors
    print("Word seek, PNG card, backing lines, translations and styles passed")
    b.close()
