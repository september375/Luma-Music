"""Start with npm run ui. Tests the real frontend with simulated Tauri and Android transport."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="dist"))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    p=b.new_page(viewport={"width":390,"height":844})
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.set_default_timeout(4500)
    p.add_init_script("""
    window.isTauri=true;
    window.calls=[];
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      if(cmd==='library')return JSON.stringify({pref:{radio:true,updates:false},queue:['yt_abcdefghij0'],
        online:[{title:"Night",artist:"Sun",kind:"Music",id:"yt_abcdefghij0",duration:80}]});
      if(cmd==='music_browse')return {items:[{title:"Day",artist:"Sun",kind:"Music",id:"yt_abcdefghij1",duration:80}]};
      if(cmd==='lyrics_lookup'){window.lookups=(window.lookups||0)+1;return '[00:00]<00:00>Hello <00:02>again<00:04>\\n[00:05]World';}
      throw Error(cmd);
    }};
    window.send=(event,time=0)=>LumaAudio.onmessage({data:JSON.stringify({request:calls.at(-1).request,event,time,duration:80})});
    window.LumaAudio={postMessage(data){
        const msg=JSON.parse(data);calls.push(msg);
        if(msg.op==='load')setTimeout(()=>send('playing',msg.time),30);
    }};
    """)
    p.goto(f"http://127.0.0.1:{server.server_port}")
    def click(key):
        p.locator('[data-do="'+key+'"]:visible').first.click()
    click("toggle")
    p.wait_for_function('calls.some(c=>c.title==="Night")')
    p.wait_for_timeout(100)
    click("now")
    click("timer")
    click("sleep:15")
    assert p.evaluate('calls.at(-1).op')=='sleep'
    click("connect")
    code=p.input_value("#outgoing")
    assert "yt_abcdefghij0" in code
    click("close")
    click("menu:yt_abcdefghij0")
    click("follow:yt_abcdefghij0")
    click("lyrics")
    assert p.evaluate("window.lookups")==1
    p.wait_for_selector(".line.on .singing")
    assert p.locator(".singing").inner_text().strip()=="Hello"
    p.evaluate("send('time',2.25)")
    assert p.locator(".singing").inner_text()=="again"
    p.evaluate("send('time',0.1)")
    assert p.locator(".singing").inner_text().strip()=="Hello"
    click("lookup")
    p.wait_for_selector(".line.on")
    click("focus")
    assert p.locator("body.immersive").count()
    p.keyboard.press("Escape")
    p.evaluate("send('ended',80)")
    p.wait_for_function("calls.some(c=>c.title==='Day')")
    p.wait_for_timeout(100)
    click("nav:10")
    click("preset:Voice")
    assert p.input_value("[data-pref=eq4]")=="3"
    click("studio")
    click("smart:Following")
    assert p.locator(".row").count()==2
    assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
    assert not errors,errors
    b.close()
    print("Mobile listening room, sleep, lyrics, radio, EQ and follow passed")
