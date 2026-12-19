"""Artist and release navigation with fixture data and simulated playback."""
import os
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
 for w in (390,1200):
  p=b.new_page(viewport={'width':w,'height':820},reduced_motion='reduce')
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.set_default_timeout(5500)
  p.add_init_script("""
    window.isTauri=true;window.calls=[];
    window.LumaAudio={postMessage(d){calls.push(JSON.parse(d))}};
    const record={kind:'Release',title:'Summer Sky',id:'MPRE123',artist:'Artist One',year:2025,type:'Album'};
    const items=['Opening','Interlude','Finale'].map((title,i)=>({kind:'Music',number:i+1,title,artist:'Artist One',duration:175,album:record.title,albumId:record.id,id:'yt_abcdefghij'+i}));
    window.__TAURI_INTERNALS__={invoke:async(cmd,a)=>{
      if(cmd==='library'){if(a.data)localStorage.luma=a.data;return localStorage.luma||'{}'}
      if(cmd==='music_browse'){
        if(a.mode==='Artists')return {items:[{kind:'Artist',id:'UC123',title:'Artist One'}]};
        if(a.mode==='Artist')return {items,albums:[record]};
        if(a.mode==='Discography'||a.mode==='Albums')return {items:[record]};
        if(a.mode==='Release'&&a.q===record.id)return {items,release:record};
        return {items};
      }throw Error(cmd)
    }}
  """)
  p.goto('http://127.0.0.1:'+str(server.server_port))
  def click(code): p.locator('[data-do="'+code+'"]:visible').first.click()
  p.fill('#search','Artist One')
  click('mode:Artists')
  p.click('#remoteResults .card')
  click('release:0')
  p.wait_for_selector('.track-no')
  assert p.locator('.track-no').all_text_contents()==['1','2','3']
  assert '2025' in p.inner_text('.record-head')
  assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
  p.click('[aria-label="Play album"]')
  p.wait_for_function("calls[0]?.id==='abcdefghij0'")
  p.evaluate("LumaAudio.onmessage({data:JSON.stringify({request:calls[0].request,event:'playing',duration:175,time:0})})")
  click('back')
  click('discography')
  p.click('#remoteResults .card')
  click('saveMix')
  p.wait_for_selector('.mix')
  p.wait_for_function('localStorage.luma && JSON.parse(localStorage.luma).lists.length===1')
  assert p.evaluate('JSON.parse(localStorage.luma).lists[0].ids')==['yt_abcdefghij'+str(i) for i in range(3)]
  p.fill('#search','Summer Sky')
  click('mode:Albums')
  p.click('#remoteResults .card')
  p.wait_for_selector('.track-no')
  assert not errors,errors
  print(w,'passed')
  p.close()
 b.close()
server.shutdown()
