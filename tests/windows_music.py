"""Exercise the Windows native command channel and media controls."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="dist"))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    p=b.new_page(viewport={"width":1190,"height":780}, user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64)")
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.set_default_timeout(6000)
    p.add_init_script("""
      window.isTauri=true;
      const timer=window.setTimeout.bind(window);
      window.setTimeout=(fn,ms,...args)=>timer(fn,ms===30000?250:ms,...args);
      window.calls=[];
      window.nativeCalls=[];
      window.__TAURI_INTERNALS__={transformCallback:()=>1,unregisterCallback:()=>{},invoke:async(cmd,args)=>{
        nativeCalls.push(cmd);
        if(cmd==='windows_audio'){
          const item=JSON.parse(args.data);
          calls.push(item);
          if(item.op==='load')window.reply=args.events;
          return;
        }
        if(cmd==='library')return '{}';
        if(cmd==='music_browse')return {items:['One','Two','Three'].map((title,i)=>({
          title,artist:'Band',kind:'Music',id:'yt_abcdefghij'+i,duration:135}))};
        throw Error(cmd);
      }};

      window.send=(event,time=0,request=calls.at(-1).request)=>window.reply.onmessage(
        JSON.stringify({request,event,time,duration:135,detail:'Audio server returned HTTP 403.'}));
    """)
    p.goto(f"http://127.0.0.1:{server.server_port}")
    p.fill("#search","Artist")
    p.press("#search","Enter")
    first=p.locator('[data-do="remote:0"]')
    first.hover()
    p.wait_for_timeout(520)
    assert p.evaluate("calls")==[]
    first.click()
    p.wait_for_function("calls.at(-1)?.op==='load'")
    p.wait_for_selector('.buffering[aria-busy="true"]')
    assert not p.locator("output.show").count()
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
    p.wait_for_timeout(350)
    assert 'idle' not in p.evaluate('calls.map(c=>c.op)')
    p.click('footer [aria-label=Play]')
    assert p.evaluate("calls.at(-1).op")=='play'
    p.evaluate("send('ended',135)")
    p.wait_for_function("calls.at(-1)?.id==='abcdefghij2'")
    p.evaluate("send('error')")
    p.wait_for_selector("output.show:text('HTTP 403')")
    p.wait_for_function("calls.at(-1)?.op==='idle'")
    assert p.evaluate("calls.at(-2).op")== 'release'
    assert 'music_audio' not in p.evaluate("nativeCalls")
    assert not p.locator("video,iframe").count() and len(b.contexts[0].pages)==1
    assert not errors,errors
    print("Windows channel, superseded request, progress, pause, resume, next and denial passed")
    b.close()
server.shutdown()
