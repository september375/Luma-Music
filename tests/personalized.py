"""Mobile UI with simulated native search, import and playback responses."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import os, io, wave
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory='dist'))
Thread(target=server.serve_forever, daemon=True).start()
audio=io.BytesIO()
with wave.open(audio,"wb") as wav:
    wav.setparams((1,2,8000,0,"NONE",""))
    wav.writeframes(bytes(160000))
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=['--disable-gpu'])
    p=b.new_page(viewport={'width':390,'height':844})
    errors=[]
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.set_default_timeout(5000)
    p.add_init_script("""
    window.isTauri=true;
    window.LumaPlaylists={postMessage(data){
      const {request,playlist}=JSON.parse(data);
      this.onmessage({data:JSON.stringify({request,items:playlist?[{title:'Moon',artist:'Star',id:'12345678901'}]:[{title:'My list',id:'PL1234567890'}]})});
    }};
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      if(cmd==='library'){if(args.data)localStorage.luma=args.data;return localStorage.luma||'{}';}
      if(cmd==='plugin:dialog|open')return '/tmp/Playlist1.json';
      if(cmd==='plugin:fs|stat')return {size:135};
      if(cmd==='plugin:fs|read_file')return Array.from(new TextEncoder().encode(JSON.stringify({playlists:[{name:'Imported',items:[{track:{trackName:'Song',artistName:'Test'}}]}]})));
      if(cmd==='music_audio')return [{mime:"audio/webm",url:"https://one.googlevideo.com/bad"},{mime:'audio/wav',url:'https://one.googlevideo.com/good'}];
      if(cmd==='music_browse'){
        const q=args.q;
        if(q==='Song Test')return {items:[{id:'yt_12345678902',title:'Song',artist:'Test',kind:'Music'}]};
        return {items:Array.from({length:8},(_,i)=>({id:'yt_'+q.charCodeAt(0).toString().padStart(10,'0')+i,kind:"Music",title:q+" "+i,artist:"Band",duration:195}))};
      }
      throw Error(cmd);
    }}""")
    requests=[]
    def route(r):
        requests.append(r.request.url)
        if r.request.url.endswith('bad'):r.fulfill(status=403)
        else:r.fulfill(body=audio.getvalue(),content_type='audio/wav')
    p.route("https://one.googlevideo.com/**",route)
    def click(act):p.locator('[data-do="'+act+'"]:visible').first.click()
    p.goto("http://127.0.0.1:"+str(server.server_port))
    click("nav:1")
    p.wait_for_selector('.empty')
    for name in ["Radiohead","Arijit Singh"]:
        p.fill('#search',name)
        p.press('#search','Enter')
        p.wait_for_selector('#remoteResults .row')
        p.wait_for_timeout(350)
    p.reload()
    click("nav:1")
    p.wait_for_selector(".for-you .stack .art")
    assert "Radiohead" in p.inner_text(".for-you")
    assert "Arijit Singh" in p.inner_text(".for-you")
    assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
    if os.getenv("LUMA_PREVIEW"):p.screenshot(path=os.getenv('LUMA_PREVIEW'))
    click("remote:0")
    p.wait_for_selector('footer [aria-label=Pause]')
    assert [r.split('/')[-1] for r in requests][:2]==['bad','good'], requests
    click("nav:3")
    click("nav:6")
    click("bring")
    click("googleLists")
    click("takeList:0")
    p.wait_for_selector('[data-do="track:yt_12345678901"]')
    click("nav:3")
    click("nav:6")
    click("bring")
    click("spotifyFile")
    click("takeList:0")
    p.wait_for_selector('[data-do="track:yt_12345678902"]')
    click("nav:10")
    click("forgetSearch")
    p.wait_for_function("JSON.parse(localStorage.luma).searchHistory.length===0")
    assert not errors, errors
    print('Discovery, playback fallback, Google and Spotify imports and history clearing passed')
    b.close()
server.shutdown()
