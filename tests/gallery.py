"""Verify the playlist editor and Android bridge contract against the built UI."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import base64, os
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    p=b.new_page(viewport={'width':360,'height':760},has_touch=True)
    p.set_default_timeout(4500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    photo=base64.b64encode(Path('src-tauri/icons/icon.png').read_bytes()).decode()
    p.add_init_script("""
        window.calls=[];
        window.LumaGallery={postMessage(op){
            calls.push(op);
            this.onmessage({data:JSON.stringify(op==='cover'?{image:'%s'}:{cancel:''})});
        }};
    """%photo)
    p.goto('http://127.0.0.1:'+str(server.server_port))
    def click(key):
        p.locator('[data-do="'+key+'"]:visible').first.click()
    click('nav:3')
    click('nav:6')
    click('new')
    p.fill('form input','Photos')
    p.click('#photo')
    p.wait_for_selector('.cover-preview img[src]')
    assert p.evaluate("calls")==['cover']
    assert p.evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth")
    p.click('form button.primary')
    p.wait_for_function("document.querySelector('.mix img')?.naturalWidth===640")
    click('edit')
    p.click('#remove-photo')
    click('close')
    p.wait_for_selector('.mix img[src]')
    click('edit')
    p.click('#remove-photo')
    p.click('form button.primary')
    p.wait_for_selector('.mix img',state='detached')
    click('nav:10')
    click('homeIcon')
    assert p.evaluate('calls')==['cover','icon']
    assert not errors,errors
    print('Mobile gallery creation, preview, cancel, removal and shortcut command passed')
    b.close()
server.shutdown()
