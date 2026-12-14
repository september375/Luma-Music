"""Exercise the Android message channel and controls without a signed APK."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="dist"))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    p=b.new_page(viewport={"width":390,"height":844})
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.set_default_timeout(6000)
    p.add_init_script("""
      window.isTauri=true;
      window.calls=[];
      window.nativeCalls=[];
      window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
        nativeCalls.push(cmd);
        if(cmd==='library')return '{}';
        if(cmd==='music_browse')return {items:['One','Two','Three'].map((title,i)=>({
          title,artist:'Band',kind:'Music',id:'yt_abcdefghij'+i,duration:135}))};
        throw Error(cmd);
      }};
      window.LumaAudio={postMessage(data){ calls.push(JSON.parse(data)); }};
      window.send=(event,time=0,request=calls.at(-1).request)=>LumaAudio.onmessage({
        data: JSON.stringify({request,event,time,duration:135,detail:'Audio server returned HTTP 403.'})});
    """)
    p.goto(f"http://127.0.0.1:{server.server_port}")
    p.fill("#search","Artist")
    p.press("#search","Enter")
    target=p.locator('[data-do="remote:0"]')
    target.dispatch_event("pointerdown",{"pointerType":"touch"})
    p.wait_for_timeout(90)
    target.dispatch_event("pointercancel",{"pointerType":"touch"})
    assert p.evaluate("calls")==[]
    target.click()
    p.wait_for_function("calls.at(-1)?.id==='abcdefghij0'")
    p.click('[data-do="remote:1"]')
    p.wait_for_function("calls.at(-1)?.id==='abcdefghij1'")
    assert p.evaluate("calls.map(c=>c.op)")==['load','release','load']
    p.evaluate("send('error',0,calls[0].request)")
    p.evaluate("send('playing')")
    p.wait_for_selector('footer [aria-label=Pause]')
    p.evaluate("send('time',13)")
    p.wait_for_function("document.querySelector('footer .elapsed').textContent.includes('13')")
    p.click('footer [aria-label=Pause]')
    assert p.evaluate("calls.at(-1).op")=='pause'
    p.click('footer [aria-label=Play]')
    assert p.evaluate("calls.at(-1).op")=='play'
    p.evaluate("send('ended',135)")
    p.wait_for_function("calls.at(-1)?.id==='abcdefghij2'")
    p.evaluate("send('error')")
    p.wait_for_selector("output.show:text('HTTP 403')")
    assert 'music_audio' not in p.evaluate("nativeCalls")
    assert not p.locator("video,iframe").count() and len(b.contexts[0].pages)==1
    assert not errors,errors
    print("Android channel, superseded request, progress, pause, resume, next and denial passed")
    b.close()
server.shutdown()
