"""Verify music mode, playback and saved tracks with a local WAV fixture."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from urllib.parse import urlsplit
import io
import os
import wave
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory='dist'))
Thread(target=server.serve_forever, daemon=True).start()
audio = io.BytesIO()
with wave.open(audio, 'wb') as wav:
    wav.setparams((1, 2, 8000, 0, 'NONE', ''))
    wav.writeframes(bytes(160000))

def respond(route):
    path = urlsplit(route.request.url).path
    if path.endswith('/stream'):
        assert path.split('/')[-2] in ('A1', 'B2')
        return route.fulfill(body=audio.getvalue(), content_type='audio/wav')
    assert path.endswith(('/search', '/trending'))
    track = dict(id='A1', title='First', is_streamable=True, access={'stream': True},
                 stream={'url': 'temporary-token'}, user={'name': 'Artist'}, duration=10)
    route.fulfill(headers={'Access-Control-Allow-Origin': '*'}, json={'data': [
        track, track, dict(track, id='B2', title='Second'),
        dict(track, id='C3', is_stream_gated=True), dict(track, id='D4', access={'stream': False})
    ]})

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=['--disable-gpu'])
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://api.audius.co/**', respond)
    page.goto('http://127.0.0.1:' + str(server.server_port))
    page.fill('#search', 'Artist')
    page.press('#search', 'Enter')
    page.wait_for_selector('#remoteResults .row')
    assert page.locator('#remoteResults .row').count() == 2
    page.click('[data-do="remote:0"]')
    page.wait_for_selector('footer [aria-label=Pause]')
    page.wait_for_function("document.querySelector('footer .elapsed').textContent.includes('01')")
    page.click('footer [data-do=next]')
    page.wait_for_selector('footer b:text("Second")')
    page.click('footer [aria-label=Pause]')
    page.click('[data-do="menu:aud_B2"]')
    page.click('dialog [data-do="like:aud_B2"]')
    page.wait_for_function("JSON.parse(localStorage.luma || '{}').likes?.includes('aud_B2')")
    assert 'temporary-token' not in page.evaluate('localStorage.luma')
    assert page.locator('iframe').count() == 0 and len(page.context.pages) == 1
    page.reload()
    page.locator('[data-do="nav:3"]:visible').first.click()
    page.locator('[data-do="nav:7"]:visible').first.click()
    page.wait_for_selector('[data-do="track:aud_B2"]')
    page.locator('[data-do="nav:1"]:visible').first.click()
    page.wait_for_selector('#remoteResults .row')
    assert not errors, errors
    print('Audius playback test passed')
    browser.close()
server.shutdown()
