"""Exercise the actual shell with generated local covers and silent WAVs."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

seed = """async () => {
  const db = await new Promise(resolve=>{
    const req=indexedDB.open('luma',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('media');
    req.onsuccess=()=>resolve(req.result);
  });
  const titles=['Southern Light','Blue Hour','Into the Garden','Low Tide'];
  const colors=[['#d43342','#ff8d36','#602341','#ffb464'],
                ['#135ad8','#8a94ef','#0f2290','#42ccff'],
                ['#20985c','#24b1a9','#17475c','#cccf31'],
                ['#5b366d','#b84a9f','#2b1e49','#863fa0']];
  const tracks=titles.map((title,i)=>({id:'local'+i,title,artist:'Studio '+(i+1),
    duration:90,color:colors[i][0],lines:[{t:0,text:'Timing check'}]}));
  const covers=await Promise.all(colors.map(swatches=>{
    const c=document.createElement('canvas');
    c.width=c.height=384;
    const g=c.getContext('2d');
    swatches.forEach((color,i)=>{
      g.fillStyle=color;
      g.fillRect((i%2)*192,(i>>1)*192,192,192);
    });
    return new Promise(resolve=>c.toBlob(resolve));
  }));
  const samples=90*8000;
  const wav=new DataView(new ArrayBuffer(44+samples*2));
  for (const [offset,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])
    [...text].forEach((ch,i)=>wav.setUint8(offset+i,ch.charCodeAt(0)));
  [36+samples*2,16,8000,16000,samples*2].forEach((v,i)=>
      wav.setUint32([4,16,24,28,40][i],v,true));
  [1,1,2,16].forEach((v,i)=>wav.setUint16([20,22,32,34][i],v,true));
  const tx=db.transaction('media','readwrite'), store=tx.objectStore('media');
  tracks.forEach(({id},i)=>{
    store.put(new Blob([wav],{type:'audio/wav'}),id);
    for(const size of [144,640,'full']) store.put(covers[i],id+':'+size);
  });
  await new Promise(done=>tx.oncomplete=done);
  const queue=tracks.map(t=>t.id);
  localStorage.luma=JSON.stringify({tracks,id:queue[0],queue,recent:queue,
    pref:{theme:'Glass',visual:false}});
}"""

def tier(page, selector, blur, alpha):
    info = page.locator(selector).first.evaluate("""el=>{
      const s=getComputedStyle(el);
      return [s.backdropFilter,s.backgroundColor,s.borderTopColor,s.borderRightColor,
              s.borderRadius,s.boxShadow];
    }""")
    assert f'blur({blur}px)' in info[0] and 'saturate(1.5)' in info[0], info
    assert f', {alpha})' in info[1], info
    assert 'inset' in info[5], info
    if page.evaluate("CSS.supports('background-clip','border-area')"):
        assert page.locator(selector).first.evaluate(
            'e=>getComputedStyle(e).backgroundClip.includes("border-area")')
    else:
        assert '0.22)' in info[2] and '0.05)' in info[3], info
    if selector == 'footer':
        expected = '16px' if page.locator("body.mini").count() else '30px'
        assert info[4] == expected and '0px 12px 32px' in info[5], info

def shot(p, name):
    if os.getenv('LUMA_SHOTS'):
        p.screenshot(path=os.path.join(os.environ['LUMA_SHOTS'], name+'.png'))

server = ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory='dist'))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('BROWSER'),args=['--disable-gpu'])
    for w,h in [(1280,1024),(390,844),(320,640)]:
        p=browser.new_page(viewport=dict(width=w,height=h),has_touch=w<760,is_mobile=w<760)
        p.set_default_timeout(9000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        url='http://127.0.0.1:'+str(server.server_port)
        p.route('**/seed', lambda route:route.fulfill(content_type='text/html',body='<title>Fixture</title>'))
        p.goto(url+'/seed')
        p.evaluate(seed)
        p.goto(url)
        p.wait_for_function('document.querySelector("#aura").dataset.palette?.includes("#d43342")')
        p.wait_for_function('!document.querySelector("#aura canvas+canvas").getAnimations().length')
        assert p.locator('#aura').evaluate("e=>getComputedStyle(e).opacity")=='0.61'
        assert p.locator('footer .summary').evaluate("""e=>{
            const s=getComputedStyle(e,'::before');
            return s.opacity==='0.4' && s.backgroundImage.startsWith('url("data:image/png');
        }""")
        p.wait_for_function("document.querySelector('footer').style.getPropertyValue('--album-rim').startsWith('url')")
        assert p.locator('#aura canvas').first.evaluate('e=>e.width===448 && e.height===336')
        shot(p,'home'+str(w))
        tier(p,'footer',20,0.72)
        tier(p,'header',28,0.55)
        tier(p,'aside' if w>760 else 'nav',28,0.55)
        if w>760:
            p.click('footer [data-do=volumeSheet]')
            p.wait_for_selector('dialog[open] .volumeSheet')
            tier(p,'dialog',16,0.66)
            p.locator('dialog input[aria-label=Volume]').fill('0.41')
            assert p.locator('#level').inner_text()=='41%'
            assert p.locator('footer .volume input').input_value()=='0.41'
            shot(p,'volume')
            p.click('dialog [data-do=close]')
            p.click('footer [data-do=mini]')
            p.wait_for_selector('body.mini')
            tier(p,'footer',20,0.72)
            p.click('footer [data-do=mini]')
            p.wait_for_selector('body:not(.mini)')
        p.click('footer .summary')
        p.wait_for_selector('#deck.raised')
        p.wait_for_timeout(500)
        shot(p,'deck'+str(w))
        assert p.locator('#deck').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        art=p.locator('#deck .deck-art .art').bounding_box()
        assert abs(art['width']-art['height'])<1,art
        if w==390:
            p.click('#deck [data-do=volumeSheet]')
            p.wait_for_selector('dialog[open] .volumeSheet')
            tier(p,'dialog',16,0.66)
            p.click('dialog [data-do=close]')
        p.click('#deck [data-do=next]')
        p.wait_for_function('document.querySelector("#aura").dataset.palette.includes("#135ad8")')
        assert p.locator('#aura canvas+canvas').evaluate('e=>e.getAnimations().length===1')
        p.click('#deck [data-do=next]')
        p.wait_for_function('document.querySelector("#aura").dataset.palette.includes("#20985c")')
        p.wait_for_function('!document.querySelector("#aura canvas+canvas").getAnimations().length')
        p.wait_for_selector('#deck [aria-label=Pause]')
        p.click('#deck [data-do=toggle]')
        p.click('#deck .verse')
        p.wait_for_selector('article .lyric-tools')
        p.wait_for_timeout(500)
        tier(p,'article .lyric-tools',16,0.66)
        shot(p,'lyrics'+str(w))
        p.click('[data-do="nav:3"]:visible')
        p.wait_for_selector('article .row')
        assert p.locator('article .row,article .row *,#search').evaluate_all(
            'es=>es.every(e=>getComputedStyle(e).backdropFilter==="none")')
        p.wait_for_timeout(350)
        shot(p,'library'+str(w))
        p.click('article [data-do="nav:9"]')
        p.wait_for_selector('.queueTools')
        p.wait_for_timeout(360)
        tier(p,'.queueTools',16,0.66)
        shot(p,'queue'+str(w))
        p.click('[data-do="nav:10"]:visible')
        p.locator('[data-pref=reduceTransparency]').check()
        p.wait_for_selector('body.leanGlass')
        p.wait_for_function('JSON.parse(localStorage.luma).pref.reduceTransparency')
        p.reload()
        p.wait_for_selector('body.leanGlass')
        p.wait_for_function('document.querySelector("#aura").dataset.palette.includes("#20985c")')
        assert p.evaluate('''()=>[...document.querySelectorAll('body *')].every(
            e=>getComputedStyle(e).backdropFilter==='none')''')
        assert p.locator('feDisplacementMap').count()==0
        assert not p.locator('#aura canvas+canvas').evaluate('e=>e.getAnimations().length')
        shot(p,'lean'+str(w))
        assert not errors,errors
        print('Liquid Glass passed at',w)
        p.close()
    # The native command can supply raw binary or a byte array over the
    # WebView bridge. No network access is needed for either case.
    for as_array in [True,False]:
        p=browser.new_page(viewport=dict(width=1080,height=720))
        p.set_default_timeout(8000)
        p.route("https://**",lambda route:route.abort())
        p.add_init_script("window.asArray="+str(as_array).lower()+";"+"""
          window.isTauri=true;
          window.samples=[];
          const id="yt_abcdefghij0";
          const track={id,title:'Sample',artist:'Studio',duration:180,
            art:'https://lh3.googleusercontent.com/a=w512-h512'};
          window.__TAURI_INTERNALS__={transformCallback:()=>1,unregisterCallback:()=>{},
            invoke:async(cmd,args)=>{
              if(cmd==='library') return JSON.stringify({online:[track],id,queue:[id]});
              if(cmd==='cover_sample'){
                samples.push(args.url);
                const c=document.createElement('canvas'),g=c.getContext('2d');
                c.width=c.height=16;
                g.fillStyle='#0099ee';g.fillRect(0,0,16,16);
                const blob=await new Promise(done=>c.toBlob(done));
                const data=await blob.arrayBuffer();
                return asArray?Array.from(new Uint8Array(data)):data;
              }
              throw Error(cmd);
            }};
        """)
        p.goto(url)
        p.wait_for_function('document.querySelector("#aura").dataset.palette?.includes("#0099ee")')
        assert p.evaluate("samples")==["https://lh3.googleusercontent.com/a=w144-h144"]
        p.close()
    print("Native artwork bridge fixtures passed")
    browser.close()
server.shutdown()
