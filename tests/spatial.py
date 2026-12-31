"""Run the bundled UI against a local, deterministic library. No remote playback."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory="dist"))
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}'
setup = """
window.motionLog=[];
const original=Element.prototype.animate;
Element.prototype.animate=function(frames,opts){
 if(opts?.id)motionLog.push(opts.id);
 return original.call(this,frames,opts);
};
const tracks=Array.from({length:6},(_,n)=>({id:"local"+n,title:"Home "+n,artist:"Luma tests",duration:80}));
const ids=tracks.map(t=>t.id);
localStorage.luma=JSON.stringify({tracks,recent:ids,id:ids[0],queue:ids,pref:{theme:"Glass",motion:105}});
window.isTauri=true;
window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
 if(cmd==="library"){
   if(args.data)localStorage.luma=args.data;
   return localStorage.luma;
 }
 if(cmd==="music_browse"){
   if(args.q==="spatial")await new Promise(done=>window.searchDone=done);
   return {items:tracks.slice(0,3).map((t,n)=>({...t,title:"Match "+n,id:"yt_abcdefghij"+n,kind:"Music"}))};
 }
 return null;
}};
"""
native = """
window.requests=[];
window.LumaGlasmio={ postMessage(text) {
  const data=JSON.parse(text);
  requests.push(data);
  queueMicrotask(()=>this.onmessage({data:JSON.stringify({generation:data.generation,visible:data.show})}));
}};
"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=['--disable-gpu'])
    for width,height in [(1280,1024),(390,844)]:
        p=browser.new_page(viewport={"width":width,"height":height},has_touch=width<760,is_mobile=width<760)
        p.set_default_timeout(20000)
        errors=[]
        p.on("pageerror",lambda e: errors.append(str(e)))
        p.add_init_script(setup)
        p.goto(url)
        p.wait_for_selector(".quick25")
        def nav(i):
            p.locator(f'[data-do="nav:{i}"]:visible').first.click()
        def motion(name):
            p.wait_for_function("k=>motionLog.includes(k)",arg=name)
        assert p.locator(".focus26").is_visible()==(width>760)
        assert p.locator("article").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        p.locator('.chips25 [data-do="dial:Added"]').click()
        motion("gliding-tab")
        p.locator("footer .summary").click()
        p.wait_for_selector('#deck.raised')
        p.locator("#deck button.heart").click()
        motion("liquid-heart")
        p.wait_for_function("JSON.parse(localStorage.luma).likes?.includes('local0')")
        p.keyboard.press("Escape")
        p.wait_for_selector('#deck',state='hidden')
        p.locator("#search").focus()
        motion("search-unroll")
        p.fill("#search","spatial")
        p.press("#search","Enter")
        p.wait_for_selector(".skeleton")
        p.wait_for_function("typeof searchDone==='function'")
        p.evaluate("searchDone()")
        p.wait_for_selector("#remoteResults .row")
        motion("skeleton-handoff")
        p.wait_for_selector('.departing26',state='detached')
        nav(10)
        p.locator('[data-pref=compact]').check()
        motion("toggle-squash")
        p.locator('[data-do="theme:Dark"]').click()
        p.wait_for_selector('body[data-theme="Dark"]')
        motion("dark-mode-wipe")
        assert not errors, errors
        print(width,"all six effects passed")
        p.close()
    p=browser.new_page(viewport={"width":390,"height":844},has_touch=True,is_mobile=True)
    p.set_default_timeout(18000)
    p.add_init_script(setup+native)
    p.goto(url)
    p.wait_for_selector("nav[data-native]")
    p.evaluate("""()=>{const {generation}=requests.at(-1);
    LumaGlasmio.onmessage({data:JSON.stringify({tab:3,generation})});}""")
    p.wait_for_selector('body[data-view="Library"]')
    p.wait_for_function("requests.at(-1).tab===3")
    p.locator("footer .summary").click()
    p.wait_for_function("!requests.at(-1).show")
    p.keyboard.press("Escape")
    p.wait_for_selector('nav[data-native]')
    p.emulate_media(reduced_motion="reduce")
    p.wait_for_selector('nav:not([data-native]) button')
    p.evaluate("motionLog.length=0")
    p.locator("nav [data-do='nav:10']").click()
    p.locator('[data-pref=compact]').check()
    p.locator('[data-do="theme:Dark"]').click()
    assert not p.evaluate('motionLog')
    assert not p.locator('nav[data-native]').count()
    print("Dock handshake, expanded player, fallback and reduced motion passed")
    browser.close()
server.shutdown()
