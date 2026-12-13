"""Check the click route and player teardown without contacting YouTube."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import os
from playwright.sync_api import sync_playwright

server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    p=browser.new_page()
    p.set_default_timeout(3500)
    p.add_init_script("""window.isTauri=true;window.calls=[];window.__TAURI_INTERNALS__={
    invoke:async (cmd,args)=>{calls.push(cmd); if(cmd==='library')return '{}';
    if(cmd==='browse')return {items:[{kind:'Video',id:'M7lc1UVf-VE',title:'YouTube API test'}]};}
    }""")
    p.route('https://www.youtube.com/**',lambda r:r.fulfill(body='<body></body>',content_type='text/html'))
    p.goto('http://127.0.0.1:'+str(server.server_port))
    p.locator('[data-do="nav:2"]:visible').first.click()
    p.click('[data-do="mode:Videos"]')
    p.fill('#search','test')
    p.press('#search','Enter')
    for w,h in [(1190,780),(390,844),(844,390)]:
        p.set_viewport_size({'width':w,'height':h})
        p.locator('.card').first.click()
        frame=p.locator('dialog iframe')
        frame.wait_for()
        assert frame.get_attribute('src').startswith('https://www.youtube.com/embed/M7lc1UVf-VE?')
        box=frame.bounding_box()
        print(w,h,box)
        assert box['width']>=200 and box['height']>=200 and box['width']<=w
        assert not any('open_url' in c for c in p.evaluate('calls'))
        assert len(p.context.pages)==1
        p.locator('[data-do=close]').click()
        frame.wait_for(state='detached')
    p.locator('.card').first.click()
    p.locator('[data-do^="external:"]').click()
    assert any('open_url' in c for c in p.evaluate('calls'))
    print('Embedded player route passed')
    browser.close()
server.shutdown()
