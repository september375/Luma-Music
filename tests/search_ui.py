"""Mobile search, paging, collections, failure recovery and local-only mode."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from urllib.parse import parse_qs, urlsplit
import os
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory='dist'))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=['--disable-gpu'])
    p = browser.new_page(viewport={'width': 390, 'height': 844})
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(5000)
    p.add_init_script("""
    window.isTauri=true; window.calls=[];
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      if(cmd==='library'){
        if(args.data)localStorage.luma=args.data;
        return localStorage.luma||JSON.stringify({tracks:[{id:'abc',title:'Déjà vu',album:'Collection',artist:'Test'}]});
      }
      if(cmd!=='music_browse')throw Error(cmd);
      calls.push(args);
      if(args.q==='error')throw Error("Disconnected");
      const t={id:'yt_abcdefghijk',title:'Demo',artist:'Artist',kind:'Music',duration:125};
      if(args.mode==='Music') return args.page?{items:[t,{...t,id:'yt_abcdefghij2'}]}:{items:[t,t],next:"more"};
      if(args.mode==='Artists') return {items:[{kind:'Artist',id:'ABC',title:'DJ Demo'}]};
      if(args.mode==='Playlists')return {items:[{kind:'Playlist',id:'XYZ',title:'Sunday'}]};
      if(args.q==='ABC'||args.q==='XYZ')return {items:[{...t,title:'From collection'}]};
      throw Error("Wrong collection");
    }}""")
    p.goto('http://127.0.0.1:' + str(server.server_port))
    search = p.locator('#search')
    search.fill('deja')
    search.press('Enter')
    p.wait_for_selector('#remoteResults .row')
    assert '2:05' in p.locator('#remoteResults .row').text_content()
    p.click('[data-do=more]')
    p.wait_for_function('document.querySelectorAll("#remoteResults .row").length===2')
    search.fill('error')
    search.press('Enter')
    p.wait_for_selector('#remoteResults .empty')
    assert 'Disconnected' in p.locator('#remoteResults .empty').inner_text()
    search.fill('deja')
    search.press('Enter')
    p.wait_for_selector('#remoteResults .row')
    for mode, title in [('Artists', 'DJ Demo'), ('Playlists', 'Sunday')]:
        p.click('[data-do="mode:' + mode + '"]')
        p.click('#remoteResults .card')
        p.wait_for_selector('#remoteResults .row')
        assert p.locator('article h1').inner_text() == title
        assert 'From collection' in p.locator('#remoteResults .row').text_content()
        if mode == 'Artists':
            p.click('#back button')
    p.click('[data-do=saveMix]')
    p.wait_for_selector('[data-do="track:yt_abcdefghijk"]')
    p.reload()
    p.wait_for_selector('.hero')
    assert p.evaluate("JSON.parse(localStorage.luma).lists[0].ids") == ['yt_abcdefghijk']
    p.locator('[data-do="nav:2"]:visible').first.click()
    p.click('[data-do="mode:Library"]')
    count = p.evaluate('calls.length')
    search.fill('colleciton')
    p.wait_for_selector('.row')
    p.wait_for_timeout(550)
    assert p.evaluate('calls.length') == count
    assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
    assert not errors, errors
    print('Search and InnerTube collections passed')
    browser.close()
server.shutdown()
