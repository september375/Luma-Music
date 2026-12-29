"""Exercise the actual scrolling content underneath Luma's fixed controls."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from threading import Thread
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist"))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"), args=["--disable-gpu"])
    for width, height in ((390, 844), (320, 640), (1190, 770)):
        page = browser.new_page(viewport=dict(width=width, height=height),
                                is_mobile=width < 760, has_touch=width < 760)
        page.set_default_timeout(11000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.add_init_script("""localStorage.luma = JSON.stringify({
          tracks:Array.from({length:48},(_,n)=>({id:'t'+n,title:'Test '+n,artist:'Sundown',duration:155})),
          queue:['t0'],id:'t0',pref:{theme:'Glass'}
        })""")
        page.goto('http://127.0.0.1:' + str(server.server_port))
        page.locator('[data-do="nav:3"]:visible').first.click()
        page.wait_for_selector('.row')
        page.wait_for_function("document.querySelector('footer').style.getPropertyValue('--refraction')")
        page.wait_for_timeout(480)
        a = page.locator('article')
        b = a.bounding_box()
        assert abs(b['y']+b['height']-height) <= 1, b
        assert b['y'] <= 1, b
        # Change only the actual page under the controls. Neither a blank band
        # nor an opaque screenshot overlay would change the captured pixels.
        page.add_style_tag(content="""article {background:var(--fixture,#3e0933)!important}
          body[data-theme] article{transition:none!important}""")
        page.evaluate("""async () => {
          await document.fonts.ready;
          await Promise.allSettled(document.getAnimations()
            .filter(a=>isFinite(a.effect.getComputedTiming().endTime))
            .map(a=>a.finished));
        }""")
        def pics():
            return [page.locator(s).screenshot(animations="disabled") for s in (['footer', '#search', 'nav']
                    if width < 760 else ['footer', '#search'])]
        # The filter map can finish decoding after the first composited
        # frame. Require two identical samples before switching colors.
        first = pics()
        for _ in range(4):
            sample = pics()
            if first == sample:
                break
            first = sample
        else:
            raise AssertionError("Glass did not settle at rest")
        a.evaluate("e=>e.style.setProperty('--fixture','#046883')")
        page.wait_for_timeout(100)
        assert all(before != after for before, after in zip(first,pics()))
        # In-flight scroll uses the inexpensive sampler. Restore prism once idle.
        moving = a.evaluate("""el=>new Promise(done=>{
          el.addEventListener("scroll",()=>{
            done(getComputedStyle(document.querySelector("footer")).backdropFilter)
          },{once:true}); el.scrollTop=el.scrollHeight;
        })""")
        assert 'blur(' in moving and 'url(' not in moving, moving
        page.wait_for_function("!document.body.classList.contains('gliding')")
        page.wait_for_timeout(310)
        assert 'url(' in page.locator('footer').evaluate("el=>getComputedStyle(el).backdropFilter")
        last = page.locator('article .row').last.bounding_box()
        assert last['y'] + last['height'] <= page.locator('footer').bounding_box()['y']+1, last
        page.locator('article .row [data-do^="menu:"]').last.click()
        page.wait_for_selector("dialog[open]")
        page.wait_for_timeout(410)
        assert page.locator("dialog").evaluate("e=>getComputedStyle(e).backdropFilter.includes('blur(')")
        # Keep menu text readable without the older, nearly solid dialog fill.
        alpha = page.locator('dialog').evaluate("""e=>{
          const c = document.createElement("canvas").getContext("2d");
          c.fillStyle = getComputedStyle(e).backgroundColor;
          c.fillRect(0,0,1,1);
          return c.getImageData(0,0,1,1).data[3]/255;
        }""")
        assert abs(alpha - 0.66) < 0.01, alpha
        assert page.locator('dialog').evaluate('''e=>{
          const s = getComputedStyle(e);
          return s.backdropFilter.includes("blur(16px)") &&
             s.backgroundImage.includes("255, 255, 255, 0.1");
        }''')
        before = page.locator("dialog").screenshot(animations="disabled")
        a.evaluate("e=>e.style.setProperty('--fixture','#6f1327')")
        page.wait_for_timeout(130)
        assert before != page.locator("dialog").screenshot(animations="disabled")
        page.locator("dialog [data-do=close]").click()
        page.emulate_media(reduced_motion='reduce')
        if page.locator("body.fold24").count():
            page.locator("nav .selected").click()
            page.wait_for_selector("body:not(.fold24)")
        page.locator('[data-do="nav:0"]:visible').first.click()
        assert not a.evaluate('el=>el.getAnimations().length')
        assert not errors, errors
        page.close()
        print("Live glass, scroll clearance and quiet motion passed at", width)
    browser.close()
server.shutdown()
