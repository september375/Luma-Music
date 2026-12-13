"""Exercise per-format access failures, binary IPC, offline audio linking and the opt-in UI."""
import base64
import io
import os
import wave
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist"))
Thread(target=server.serve_forever, daemon=True).start()
audio = io.BytesIO()
with wave.open(audio, "wb") as wav:
    wav.setparams((1, 2, 8000, 0, "NONE", ""))
    wav.writeframes(bytes(560000))

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"), args=["--disable-gpu"])
    p = browser.new_page(viewport={"width":390,"height":844})
    p.set_default_timeout(8000)
    errors = []
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.route("https://test.googlevideo.com/**", lambda r:r.fulfill(status=403))
    p.add_init_script("""
    window.isTauri=true;
    const audio=Uint8Array.from(atob('BASE64'), c=>c.charCodeAt(0));
    const part=524288;
    window.chunks=[];window.tickets=[];
    window.lookups=0;
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      if(cmd==='library'){if(args.data)localStorage.luma=args.data;return localStorage.luma||'{}';}
      if(cmd==='music_browse'){
        await new Promise(resolve=>window.finishSearch=resolve);
        return {items:[0,1].map(i=>({kind:"Music",title:"Track "+i,artist:"Band",id:"yt_abcdefghij"+i,duration:35}))};
      }
      if(cmd==='music_audio'){
        lookups++;
        return ['audio/webm','audio/wav'].map((mime,i)=>({ticket:1+i,part,size:audio.length,mime,url:'https://test.googlevideo.com/'+i}));
      }
      if(cmd==='music_part'){
        tickets.push(args.ticket);
        if(args.ticket===1 || window.deny)throw 'Audio request denied (HTTP 403).';
        chunks.push(args.offset);
        return audio.slice(args.offset,args.offset+part).buffer;
      }
      if(cmd==='plugin:dialog|open')return '/tmp/test.wav';
      if(cmd==='plugin:fs|stat')return {size:audio.length};
      if(cmd==='plugin:fs|read_file')return audio.buffer;
      throw Error(cmd);
    }};
    """.replace("BASE64",base64.b64encode(audio.getvalue()).decode()))
    def click(name):
        p.locator('[data-do="'+name+'"]:visible').first.click()
    def shot(name):
        if os.getenv("SHOTS"):
            p.screenshot(path=os.path.join(os.environ["SHOTS"], name+".png"))
    p.goto("http://127.0.0.1:"+str(server.server_port))
    p.wait_for_selector('body[data-theme="Glass"]')
    click("nav:10")
    click("theme:Studio")
    p.wait_for_function("localStorage.luma && JSON.parse(localStorage.luma).pref.theme==='Studio'")
    p.reload()
    p.wait_for_selector('body[data-theme="Studio"]')
    shot("studio")
    p.fill("#search","Band")
    p.press("#search","Enter")
    p.wait_for_function("!!window.finishSearch")
    p.wait_for_selector(".skeleton")
    assert p.locator(".skeleton").first.bounding_box()["height"] < 80
    shot("skeleton")
    p.evaluate("finishSearch()")
    click("remote:0")
    p.wait_for_selector('footer [aria-label="Pause"]')
    assert p.evaluate("chunks")==[0,524288]
    assert p.evaluate("tickets")==[1,2,2]
    p.evaluate("window.deny=true")
    click("remote:1")
    p.wait_for_selector("output.show:text('403')")
    assert p.evaluate("tickets")==[1,2,2,1,2]
    assert not p.locator(".buffering").count()
    click("menu:yt_abcdefghij1")
    click("linkAudio:yt_abcdefghij1")
    p.wait_for_selector('footer b:text("Track 1")')
    p.wait_for_selector('footer [aria-label="Pause"]')
    click("remote:1")
    p.wait_for_timeout(350)
    assert p.evaluate("lookups")==2
    assert not p.locator("video,iframe").count()
    click("nav:10")
    click("theme:Glass")
    p.wait_for_selector('body[data-theme="Glass"]')
    assert not errors, errors
    print("Studio persistence, skeleton, native buffer, HTTP error and linked audio passed")
    browser.close()
server.shutdown()
