"""Real touch dispatch in Chromium, with an optional folder of tagged demo MP3s."""
import os, tempfile, subprocess
from pathlib import Path
from threading import Thread
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from playwright.sync_api import sync_playwright

server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw, tempfile.TemporaryDirectory() as temp:
    demo=os.getenv('DEMO_AUDIO')
    tracks=sorted(Path(demo).glob("*.mp3")) if demo else []
    if not demo:
        for i in range(3):
            f=Path(temp)/f"track{i}.mp3"
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','anullsrc','-t','90',str(f)],check=True)
            tracks.append(f)
    b=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    p=b.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
    p.set_default_timeout(7000)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.goto(f'http://127.0.0.1:{server.server_port}')
    c=p.context.new_cdp_session(p)
    def touch(what,x=0,y=0):
        c.send("Input.dispatchTouchEvent",{"type":"touch"+what,"touchPoints":[] if what in ('End','Cancel') else [{'x':x,'y':y,'id':1}]})
    def center(sel):
        r=p.locator(sel).first.bounding_box()
        return (r['x']+r['width']/2,r['y']+r['height']/2)
    def drag(sel,dx,dy,finish='End'):
        x,y=center(sel)
        touch('Start',x,y)
        for j in range(1,7):touch('Move',x+j*dx/6,y+j*dy/6)
        if finish:touch(finish)
    def shot(n):
        p.wait_for_timeout(510)
        if demo:p.screenshot(path='../Luma-'+n+'.png')
    def click(key):p.locator('[data-do="'+key+'"]:visible').first.click()
    with p.expect_file_chooser() as fc:click('import')
    fc.value.set_files(tracks)
    p.wait_for_selector('.row')
    click('all')
    p.wait_for_selector('footer [aria-label=Pause]')
    click('toggle')
    click('nav:0')
    p.wait_for_timeout(4550)
    shot('Dock')
    p.evaluate('document.querySelector("article").scrollTop=196')
    p.wait_for_selector("body.fold24")
    assert p.locator("nav button:visible").count()==2
    assert p.locator("nav").evaluate("e=>getComputedStyle(e).backdropFilter==='none'")
    shot("Fold")
    p.locator('nav .selected').tap()
    p.wait_for_selector("body:not(.fold24)")
    p.evaluate('document.querySelector("article").scrollTop=0')
    x,y=center('nav button.selected')
    dest=center('nav [data-do="nav:3"]')[0]
    touch('Start',x,y)
    p.wait_for_timeout(470)
    touch('Move',(x+dest)/2,y)
    touch('Move',dest,y)
    assert p.locator('.home-view').count()
    p.wait_for_selector('nav.holding [data-do="nav:3"].selected')
    assert p.locator('nav.holding .selected').get_attribute('data-do')=='nav:3'
    touch('End')
    p.wait_for_selector('.row')
    drag('nav .selected',106,0,'Cancel')
    p.wait_for_selector('nav:not(.holding)')
    assert p.locator('nav .selected').get_attribute('data-do')=='nav:3'
    p.evaluate('document.querySelector("article").scrollTop=65')
    pos=p.evaluate('document.querySelector("article").scrollTop')
    drag('footer .summary',0,-110,'Cancel')
    p.wait_for_selector('#deck',state='hidden')
    drag('footer .summary',0,-420,None)
    assert 125<p.locator('#deck').bounding_box()['y']<600
    touch('End')
    p.wait_for_selector('#deck.raised')
    assert p.locator('#deck').evaluate("e=>e.scrollWidth<=e.clientWidth")
    p.locator('#deck .seek').evaluate("e=>{e.value=47;e.dispatchEvent(new Event('input',{bubbles:true}))}")
    p.wait_for_function("document.querySelector('#deck .elapsed').textContent==='0:47'")
    shot('Mobile')
    drag('#deck .grip',0,440)
    p.wait_for_selector('#deck',state='hidden')
    assert p.evaluate('document.querySelector("article").scrollTop')==pos
    old=p.inner_text('footer .label b')
    drag('footer .summary',-90,0)
    p.wait_for_function('t=>document.querySelector("footer .label b").textContent!==t',arg=old)
    assert p.locator('#deck[hidden]').count()
    p.set_viewport_size({'width':1160,'height':744})
    p.click('footer .summary')
    p.wait_for_selector('#deck.raised')
    p.click('#deck [data-do=prev]')
    p.wait_for_function('t=>document.querySelector("#deck .label b")?.textContent===t',arg=old)
    p.mouse.move(2,2)
    shot('Desktop')
    p.keyboard.press('Escape')
    p.wait_for_selector('#deck',state='hidden')
    # Luma 2.5. Search a setting, open a track menu, and drag to dismiss.
    p.set_viewport_size({'width':390,'height':844})
    click('nav:10')
    p.fill('#findSetting','Performance mode')
    assert p.locator('.settingGroup:visible').count()==1
    assert p.locator('[data-pref=fast]').is_visible()
    p.fill('#findSetting','no-matching-setting-xyz')
    assert p.locator('#nothing25').is_visible()
    click('nav:0')
    p.locator('.chips25 [data-do="dial:Added"]').click()
    assert p.locator('.speed25 button').count()>=3
    click('nav:3')
    assert p.locator('.shortcuts button').first.bounding_box()['height']<62
    p.locator('article [data-do^="menu:"]').first.click()
    p.wait_for_selector('dialog[open] .menuTrack')
    p.wait_for_timeout(400)
    drag('.sheetHandle',0,156,'Cancel')
    assert p.locator('dialog').is_visible()
    p.wait_for_timeout(400)
    drag('.sheetHandle',0,216)
    p.wait_for_selector('dialog',state='hidden')
    p.wait_for_function('document.querySelectorAll(".travelling-cover").length===0')
    p.emulate_media(reduced_motion='reduce')
    p.click("footer .summary")
    assert p.locator('#deck.raised').count()
    assert not p.locator('.travelling-cover').count()
    p.keyboard.press('Escape')
    assert not errors,errors
    print("Dock drag, cancellation, swipe, position, PC and keyboard passed")
    b.close()
server.shutdown()
