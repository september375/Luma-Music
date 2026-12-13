"""Exercise search, fallback and paging through a controlled Tauri bridge."""
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import os
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    p=b.new_page(viewport={'width':390,'height':844})
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(3500)
    p.add_init_script("""window.isTauri=true;window.sent=[];window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
       if(cmd==='library')return JSON.stringify({tracks:[{id:'abc',title:'Déjà vu',album:'Collection',artist:'Test'}]});
       if(cmd==='durations'){await new Promise(r=>setTimeout(r,250));return {abcdefghijk:'PT2M5S'}}
       if(cmd!=='browse')return;
       sent.push(args.q);
       if(args.q==='slow')await new Promise(r=>setTimeout(r,900));
       if(args.q==='error')throw Error('Quota test');
       const row={kind:'Video',id:'abcdefghijk',title:args.q+' &amp; result',artist:'Test'};
       return {items:args.page?[row,{...row,id:'12345678901'}]:[row],next:args.page?null:'more'}
    }}""")
    p.goto('http://127.0.0.1:'+str(server.server_port))
    p.locator('[data-do="nav:2"]:visible').first.click()
    p.click('[data-do="mode:Videos"]')
    search=p.locator('#search')
    search.fill('slow')
    p.wait_for_function('sent.length===1')
    search.fill('deja')
    search.press('Enter')
    p.wait_for_selector('.row')
    p.wait_for_selector('.card')
    assert p.locator('.card b').first.inner_text()=='deja & result'
    p.wait_for_timeout(1050)
    assert '2:05' in p.locator('.card').inner_text()
    assert 'slow' not in p.locator('.card').inner_text()
    p.click('[data-do=more]')
    p.wait_for_function('document.querySelectorAll(".card").length===2')
    search.fill('error')
    search.press('Enter')
    p.wait_for_selector('.empty')
    assert 'Quota test' in p.locator('.empty').inner_text()
    search.fill('deja')
    search.press('Enter')
    p.wait_for_selector('.card')
    assert p.evaluate('sent')==['slow','deja','deja','error']
    p.click('[data-do="mode:Library"]')
    search.fill('colleciton')
    p.wait_for_selector('.row')
    p.wait_for_timeout(550)
    assert len(p.evaluate('sent'))==4
    assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
    search.fill('')
    p.wait_for_selector('[data-do="recent:0"]')
    p.click('[data-do="forgetSearch"]')
    assert not errors, errors
    print('Search UI test passed')
    b.close()
server.shutdown()
