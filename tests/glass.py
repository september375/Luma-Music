"""Verify that the backdrop bends pixels and releases filters outside Glass."""
import os
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from functools import partial

server = ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=['--disable-gpu'])
    page = browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce')
    page.set_default_timeout(5000)
    page.add_init_script("""
      window.encoded=0;
      const encode = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL=function(...args){
        encoded++;
        return encode.apply(this,args);
      };
    """)
    page.goto(f'http://127.0.0.1:{server.server_port}')
    page.wait_for_function('document.querySelector("nav").style.getPropertyValue("--refraction")')
    def switch_views():
        for tab in (3,0):
            page.click(f'nav [data-do="nav:{tab}"]')
            page.wait_for_selector('.greeting .pill,.shortcuts button')
            assert page.locator('.greeting .pill,.shortcuts button').evaluate_all(
                '''items=>items.every(el=>!el.style.getPropertyValue("--refraction")
                    && getComputedStyle(el).backdropFilter==="none")''')
    switch_views()
    built=page.evaluate("encoded")
    switch_views()
    assert page.evaluate("encoded")==built
    page.evaluate("""Object.defineProperty(document,'hidden',{configurable:true,value:true});
                     document.dispatchEvent(new Event('visibilitychange'))""")
    assert page.locator("feDisplacementMap").count()==0
    page.evaluate("""delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))""")
    page.wait_for_function('document.querySelector("nav").style.getPropertyValue("--refraction")')
    page.add_style_tag(content='#aura{background:repeating-linear-gradient(115deg,#181830 0 29px,#abdeff 30px 66px,#181830 67px 120px)!important}#aura:before,#aura canvas{display:none!important}')
    nav = page.locator("nav")
    page.wait_for_timeout(350)
    bent = nav.screenshot()
    assert bent == nav.screenshot()
    page.evaluate('document.querySelectorAll("feDisplacementMap").forEach(el=>el.setAttribute("scale","0"))')
    assert nav.screenshot() != bent
    page.click('nav [data-do="nav:10"]')
    fast = page.locator('[data-pref=fast]')
    fast.check()
    assert not page.locator('feDisplacementMap').count()
    fast.uncheck()
    page.wait_for_function('document.querySelector("feDisplacementMap") !== null')
    page.click('[data-do="theme:Studio"]')
    assert not page.locator('feDisplacementMap').count()
    page.click('[data-do="theme:Glass"]')
    page.set_viewport_size({'width':1180,'height':800})
    page.wait_for_function('document.querySelector("aside").style.getPropertyValue("--refraction")')
    assert page.locator("feDisplacementMap").count() <= 8
    browser.close()
server.shutdown()
print("Glass displacement, cleanup and resize passed")
