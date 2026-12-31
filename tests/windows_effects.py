"""Check PC rendering defaults, user overrides and the real app's scroll area."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist"))
Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}"
ua = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36 Edg/139.0.0.0")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=["--disable-gpu"])
    for ram, cores, light in [(4, 4, True), (4, 8, True), (8, 4, True), (8, 8, False)]:
        page = browser.new_page(viewport={"width": 1280, "height": 1024}, user_agent=ua)
        page.set_default_timeout(16000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.add_init_script("""
            Object.defineProperty(navigator, 'deviceMemory', {value:%d});
            Object.defineProperty(navigator, 'hardwareConcurrency', {value:%d});
            if (!localStorage.luma) {
              const tracks=Array.from({length:200},(_,i)=>({
                id:'t'+i,title:'Song '+i,artist:'Sundown',duration:150
              }));
              localStorage.luma=JSON.stringify({tracks,id:'t0',queue:['t0','t1'],
                pref:{theme:'Glass',motion:100,canvas22:true,animate:true}});
            }
        """ % (ram, cores))
        page.goto(url)
        page.locator('.links [data-do="nav:3"]').click()
        page.wait_for_selector("article .row")
        assert page.locator('body.pcLight').count() == int(light)
        if ram == cores == 4:
            page.wait_for_timeout(400)
            assert not page.locator("feDisplacementMap").count()
            assert page.locator("body.leanGlass:not(.solidGlass)").count()==1
            assert page.locator("footer").evaluate("el=>!!el.style.getPropertyValue('--album-rim')")
            assert page.evaluate("""()=>['footer','aside','#search'].every(
              sel=>getComputedStyle(document.querySelector(sel)).backdropFilter==='none')""")
            assert not page.locator("body.motion22,body.liveArt").count()
            assert page.locator("article .row").count() == 80
            page.locator("article").evaluate("el=>el.scrollTop=el.scrollHeight")
            page.locator('[data-do="expand"]').click()
            assert page.locator("article .row").count() == 160
            page.locator("article .row [data-do^='menu:']").last.click()
            page.wait_for_selector('dialog[open]')
            page.locator("dialog [data-do=close]").click()
            page.locator(".links [data-do='nav:10']").click()
            toggle = page.locator("[data-pref=pcLight]")
            assert toggle.is_checked()
            toggle.uncheck()
            page.wait_for_selector("feDisplacementMap", state="attached")
            page.wait_for_function("JSON.parse(localStorage.luma).pref.pcLight===false")
            page.reload()
            page.wait_for_selector("feDisplacementMap", state="attached")
            assert page.locator("body.motion22.liveArt").count()
            page.locator(".links [data-do='nav:10']").click()
            toggle.check()
            page.wait_for_function("JSON.parse(localStorage.luma).pref.pcLight===true")
            page.reload()
            page.wait_for_selector("body.pcLight")
            assert not page.locator("feDisplacementMap").count()
            assert page.evaluate("JSON.parse(localStorage.luma).tracks.length") == 200
        assert not errors, errors
        print(f"Windows {ram} GB / {cores} threads passed, lightweight effects = {light}")
        page.close()
    browser.close()
server.shutdown()
