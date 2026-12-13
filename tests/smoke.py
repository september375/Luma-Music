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
    click('nav:6')
    click('new')
    p.fill('form input','Test')
    p.click('form button.primary')
    click('append')
    p.click('dialog .pill')
    click('close')
    click('edit')
    with p.expect_file_chooser() as fc:
        p.click('#photo')
    fc.value.set_files('src-tauri/icons/icon.png')
    p.wait_for_selector('.cover-preview img[src]')
    p.click('form button.primary')
    p.wait_for_selector('.mix img[src]')
    p.wait_for_timeout(500)
    p.reload()
    p.set_viewport_size({'width':390,'height':844})
    click('nav:3')
    click('nav:6')
    p.click('.card')
    p.wait_for_function("document.querySelector('.mix img')?.naturalWidth===640")
    assert p.locator('.row').count()==1
    click('nav:10')
    assert not p.locator('[data-do=homeIcon]').count()
    click('theme:Light')
    p.wait_for_timeout(450)
    p.reload()
    p.wait_for_selector('body[data-theme="Light"] .hero')
    p.context.set_offline(True)
    click('nav:3')
    click('all')
    p.wait_for_selector('footer button[aria-label=Pause]')
    click('nav:1')
    p.wait_for_selector('.empty')
    assert not errors,errors
    print('Browser smoke test passed')
    b.close()
server.shutdown()
