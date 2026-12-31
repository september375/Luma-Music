"""Exercise Luma's bundled Android UI and message contract with a simulated native peer.

Run after npm run ui. Requires Playwright. No network, device or audio source needed.
"""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright


class Local(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


seed = """async () => {
  const db = await new Promise(resolve => {
    const req=indexedDB.open('luma',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('media');
    req.onsuccess=()=>resolve(req.result);
  });
  const colors=['#d43342','#2459bc','#148641','#7e4767'];
  const tracks=colors.map((color,i)=>({id:'local'+i,color,duration:12,title:'Test fixture '+i,
    artist:'Test artist',lines:[{t:0,text:'Timing check'}]}));
  const wav=new DataView(new ArrayBuffer(44+12*16000));
  for(const [offset,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])
    [...text].forEach((ch,i)=>wav.setUint8(offset+i,ch.charCodeAt(0)));
  [wav.byteLength-8,16,8000,16000,wav.byteLength-44].forEach((v,i)=>
    wav.setUint32([4,16,24,28,40][i],v,true));
  [1,1,2,16].forEach((v,i)=>wav.setUint16([20,22,32,34][i],v,true));
  const images=await Promise.all(colors.map(color=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=180;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle=color;
    ctx.fillRect(0,0,180,180);
    ctx.fillStyle='#ffbd66';
    ctx.fillRect(0,0,50,180);
    return new Promise(resolve=>canvas.toBlob(resolve));
  }));
  const tx=db.transaction('media','readwrite'), store=tx.objectStore('media');
  tracks.forEach(({id},i)=>{
    store.put(new Blob([wav],{type:'audio/wav'}),id);
    for(const size of [144,640,'full']) store.put(images[i],id+':'+size);
  });
  await new Promise(done=>tx.oncomplete=done);
  db.close();
  const queue=tracks.map(t=>t.id);
  localStorage.luma=JSON.stringify({tracks,id:queue[0],queue,recent:queue,
    pref:{theme:'Glass',motion:105,visual:false}});
}"""
bridge = """
window.requests=[];
window.ticks=[];
window.respond=true;
window.send=msg=>LumaGlasmio.onmessage({data:JSON.stringify({
  generation:requests.at(-1).generation,...msg
})});
window.LumaGlasmio={postMessage(text) {
  const msg=JSON.parse(text);
  if(msg.seek){ ticks.push(msg);return; }
  requests.push(msg);
  if(respond) setTimeout(()=>send({visible:msg.show,scene:!!msg.stage,generation:msg.generation}),15);
}};
window.latest=()=>requests.at(-1).stage;
window.change=(selector,value)=>{
  const r=document.querySelector(selector).getBoundingClientRect();
  const p=latest().parts.find(a=>Math.abs(a[2]-r.left)<1 && Math.abs(a[3]-r.top)<1);
  if(!p)throw Error('Missing control '+selector);
  send({control:p[0],value});
};
"""


def run(browser, url):
    errors = []
    p = browser.new_page(viewport=dict(width=390, height=844), has_touch=True, is_mobile=True,
                         user_agent='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36')
    p.set_default_timeout(7000)
    p.on('pageerror', lambda error: errors.append(str(error)))
    p.route('**/seed', lambda route: route.fulfill(content_type='text/html', body='<title>Fixture</title>'))
    p.goto(url + '/seed')
    p.evaluate(seed)
    p.add_init_script(bridge)
    p.goto(url)
    wait = p.wait_for_selector
    check = p.wait_for_function
    ev = p.evaluate

    def settled():
        p.wait_for_timeout(540)

    def navigate(index, name):
        wait('nav[data-native]', state='attached')
        ev('(tab)=>send({tab})', index)
        wait('body[data-view="' + name + '"][data-glasmio]', state='attached')
        settled()

    wait('body[data-glasmio=page] header[data-material=bar] #search[data-material=search]')
    wait('footer[data-material=player]')
    wait('nav[data-native]')
    check("requests.some(r=>r.stage?.art?.startsWith('/9j/'))")
    settled()
    assert ev("""[document.documentElement,document.body,...document.querySelectorAll(
      'header,footer,#search')].every(n=>getComputedStyle(n).backgroundColor==='rgba(0, 0, 0, 0)')""")
    count = ev('requests.length')
    p.wait_for_timeout(650)
    assert ev('requests.length') == count
    ev('send({tab:3,generation:-1})')
    assert ev('document.body.dataset.view') == 'Home'
    print('Artwork, transparent layers, stale replies and idle bridge passed', flush=True)
    navigate(2, 'Search')
    wait('.filters[data-material=segments]')
    ev("change('.filters',1)")
    check("latest().parts.some(a=>a[1]==='segments' && a[7]===1)")
    navigate(3, 'Library')
    wait('article[data-material=group]')
    navigate(10, 'Settings')
    ev('document.querySelector("[data-pref=nativeTabs]").scrollIntoView({block:"center"})')
    settled()
    wait('[data-pref=nativeTabs][data-material=switch]')
    ev('document.querySelector("[data-pref=glass]").scrollIntoView({block:"center"})')
    settled()
    wait('[data-pref=glass][data-material=slider]')
    assert ev("""latest().parts.filter(a=>a[1]==='card').every(a=>
      a[3]>=document.querySelector('header').getBoundingClientRect().bottom &&
      a[3]+a[5]<=document.querySelector('footer').getBoundingClientRect().top+1)""")
    ev("change('[data-pref=glass]',.6)")
    check("document.querySelector('[data-pref=glass]').value==='65'")
    settled()
    ev('document.querySelector("[data-pref=nativeTabs]").scrollIntoView({block:"center"})')
    settled()
    ev("change('[data-pref=nativeTabs]',0)")
    wait('body:not([data-glasmio]).webDock')
    assert ev("!document.querySelector('[data-material],nav[data-native]')")
    ev('document.querySelector("[data-pref=nativeTabs]").click()')
    wait('body[data-glasmio=page]')
    settled()
    print('Navigation, segments, scroll bounds, slider and switch events passed', flush=True)
    p.click('footer .summary')
    wait('body[data-glasmio=deck] #deck .controls[data-material=transport]')
    wait('#deck .seek[data-material=slider]')
    p.click('#deck [data-do^="menu:"]')
    wait('body[data-glasmio=modal] dialog[data-material=sheet]')
    assert not p.locator('nav[data-native]').count()
    p.keyboard.press('Escape')
    wait('body[data-glasmio=deck]')
    p.click('#deck [data-do=next]')
    check("new Set(requests.map(r=>r.stage?.art).filter(Boolean)).size>=2")
    check('ticks.some(m=>m.progress>0)')
    p.click('#deck [data-do=toggle]')
    p.click('#deck .verse')
    wait('body[data-glasmio=lyrics] .lyric-tools[data-material=lyrics]')
    settled()
    ev("""document.querySelector('[data-do="nav:9"]').click()""")
    wait('body[data-glasmio=queue] .queueTools[data-material=tools]')
    settled()
    for w, h in [(844,390),(320,640),(1024,768),(390,844)]:
        p.set_viewport_size(dict(width=w, height=h))
        check('latest()?.w===innerWidth && latest()?.h===innerHeight')
        settled()
        assert ev('document.body.dataset.glasmio') == 'queue'
    assert ev("""requests.every(r=>!r.stage || (r.stage.parts.length<=48 &&
      new Set(r.stage.parts.map(a=>a[0])).size===r.stage.parts.length &&
      !/Test fixture|Test artist|Timing check|https?:/.test(JSON.stringify(r))))""")
    print('Player, song change, sheet, lyrics, queue, four viewport sizes passed', flush=True)
    p.emulate_media(reduced_motion='reduce')
    wait('body:not([data-glasmio])')
    assert not p.locator('nav[data-native],[data-material]').count()
    p.emulate_media(reduced_motion='no-preference')
    wait('body[data-glasmio=queue]')
    settled()
    ev('respond=false')
    p.set_viewport_size(dict(width=360,height=780))
    wait('body:not([data-glasmio])')
    assert not p.locator('nav[data-native],[data-material]').count()
    assert not errors, errors
    print('Reduced motion and lost native response fallback passed', flush=True)
    p.close()


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Local, directory='dist'))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=['--disable-gpu'])
            run(browser, f'http://127.0.0.1:{server.server_port}')
            browser.close()
    finally:
        server.shutdown()
