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

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=['--disable-gpu'])
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://test.googlevideo.com/**',lambda route:route.fulfill(body=audio.getvalue(), content_type='audio/wav'))
    page.add_init_script("""window.isTauri=true;window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      if(cmd==='library'){
        if(args.data) localStorage.luma=args.data;
        return localStorage.luma||'{}';
      }
      if(cmd==='music_browse')return {items:['First','Second'].map((title,i)=>({
        title,artist:'Band',kind:'Music',id:'yt_abcdefghij'+i,duration:10})),next:''};
      if(cmd==='music_audio')return [{url:'https://test.googlevideo.com/temporary-token/'+args.id,mime:'audio/wav'}];
      throw Error(cmd);
    }}""")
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
    page.click('[data-do="menu:yt_abcdefghij1"]')
    page.click('dialog [data-do="like:yt_abcdefghij1"]')
    page.wait_for_function("JSON.parse(localStorage.luma || '{}').likes?.includes('yt_abcdefghij1')")
    assert 'temporary-token' not in page.evaluate('localStorage.luma')
    assert page.locator('iframe').count() == 0 and len(page.context.pages) == 1
    page.reload()
    page.locator('[data-do="nav:3"]:visible').first.click()
    page.locator('[data-do="nav:7"]:visible').first.click()
    page.wait_for_selector('[data-do="track:yt_abcdefghij1"]')
    page.locator('[data-do="nav:1"]:visible').first.click()
    page.wait_for_selector('#remoteResults .row')
    assert not errors, errors
    print('InnerTube playback test passed')
    browser.close()
server.shutdown()
