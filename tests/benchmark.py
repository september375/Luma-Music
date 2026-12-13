"""Compare UI work on identical synthetic metadata. No external API requests."""
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import os,sys,statistics
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    for path in sys.argv[1:] or ['dist']:
        server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=path))
        Thread(target=server.serve_forever,daemon=True).start()
        p=browser.new_page(viewport={'width':1280,'height':1024})
        p.add_init_script("""window.isTauri=true; window.__TAURI_INTERNALS__={invoke:async(cmd)=>{
        if(cmd==='library')return JSON.stringify({tracks:Array.from({length:2500},(_,i)=>({id:String(i),title:'Keyword '+i,artist:'Artist '+i,album:'Record '+i}))});
        }}""")
        p.route("https://api.audius.co/**",lambda r:r.fulfill(headers={"Access-Control-Allow-Origin":"*"},json={"data":[]}))
        p.goto('http://127.0.0.1:'+str(server.server_port))
        p.locator('[data-do="nav:2"]:visible').first.click()
        p.wait_for_timeout(400)
        times=p.evaluate("""async()=>{
          const box=document.querySelector('#search'),el=document.querySelector('article'),out=[]
          for(let i=0;i<8;i++){
            box.value='';box.dispatchEvent(new Event('input',{bubbles:true}));
            await new Promise(r=>requestAnimationFrame(r))
            const t=performance.now()
            for(const c of 'keyword 207'){
              box.value+=c;box.dispatchEvent(new Event('input',{bubbles:true}))
            }
            await new Promise(r=>requestAnimationFrame(r))
            const row=el.querySelector('.row')
            if(!row||!row.textContent.includes('207'))throw Error('Missing local result')
            void el.offsetHeight
            out.push(performance.now()-t)
          }return out}""")
        print(path, 'median burst to layout after warmup (ms)',round(statistics.median(times[1:]),1),times)
        p.close()
        server.shutdown()
    browser.close()
