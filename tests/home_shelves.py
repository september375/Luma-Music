"""Exercise Home on desktop and Android with a synthetic library and native bridge."""
import os
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
def art(route):
    n=int(route.request.url.split('/')[-1])%7
    a,b=[('#ff7545','#341d43'),('#7fc9cc','#012546'),('#f6c8b7','#c92a55'),('#a19fff','#27153d'),('#efd792','#b8533d'),('#ffa8c9','#4047ab'),('#b6d882','#024a45')][n]
    waves=''.join(f'<ellipse cx="115" cy="115" rx="{10+i*4}" ry="{34+i*2}" fill="none" stroke="{a}" transform="rotate({i*4+n*55} 115 115)" />' for i in range(48))
    route.fulfill(content_type='image/svg+xml',body=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 230 230"><defs><linearGradient id="a" x2="0.3" y2="1"><stop stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient></defs><rect width="230" height="230" fill="url(#a)"/><circle cx="{55+n*18}" cy="{78+n*8}" r="{35+n*4}" fill="{b}"/>{waves}</svg>')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    for w,h in [(1250,840),(390,844)]:
        p=b.new_page(viewport={'width':w,'height':h},reduced_motion='reduce')
        errors=[]
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.route("https://i.ytimg.com/**",art)
        p.set_default_timeout(5000)
        p.add_init_script("""
        window.isTauri=true;
        const items=['Afterglow','Low Tide','In Bloom','Dream State','Long Way Home','Satellites','Wild June','Summer Dawn','The Avenue','Borrowed Time'].map((title,i)=>({id:'yt_abcdefghij'+i,title,artist:['Sol Avery','Eli Moon','Florence Vale','Atlas Zero','Coastline','Rumi','The Pines'][i%7],kind:'Music',duration:235,art:'https://i.ytimg.com/'+i}));
        const ids=items.map(t=>t.id);
        const state={online:items,queue:ids,id:ids[0],time:73,recent:ids,likes:ids.slice(2,9),searchHistory:['Piano']};
        window.__TAURI_INTERNALS__={invoke:async(cmd,a)=>cmd==='library'?JSON.stringify(state):cmd==='music_browse'?{items:items.map((t,i)=>({...t,id:'yt_abcdefghix'+i}))}:null};
        window.calls=[];window.LumaAudio={postMessage(d){calls.push(JSON.parse(d))}};
        window.send=(event,time)=>LumaAudio.onmessage({data:JSON.stringify({request:calls[0].request,event,time,duration:235})});
        """)
        p.goto('http://127.0.0.1:'+str(server.server_port))
        p.wait_for_selector('#rail-picks0')
        p.wait_for_function("document.querySelector('#rail-recent img')?.naturalWidth>0")
        p.wait_for_timeout(300)
        if os.getenv('PREVIEW'):p.screenshot(path='../Luma-home-'+str(w)+'.png')
        assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
        p.click('[data-do="slide:recent:1"]')
        p.wait_for_function("document.querySelector('#rail-recent').scrollLeft>0")
        p.click('[data-do="listen:recent:1"]')
        p.wait_for_function("calls.length===1")
        assert p.evaluate('calls[0].id')=='abcdefghij1'
        p.evaluate("send('playing',1)")
        p.wait_for_selector('footer [aria-label=Pause]')
        p.evaluate("send('time',221);send('time',222)")
        assert p.evaluate("calls.filter(c=>c.op==='prime').map(c=>c.id)")==['abcdefghij2']
        p.click('[data-do="mood:0"]')
        p.wait_for_selector('#remoteResults .row')
        assert p.input_value('#search')=='Dream pop'
        assert not errors,errors
        p.close()
        print(w,'passed')
    b.close()
server.shutdown()
