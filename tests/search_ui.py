"""Mobile search, paging, collections, failure recovery and local-only mode."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from urllib.parse import parse_qs, urlsplit
import os
from playwright.sync_api import sync_playwright

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory='dist'))
Thread(target=server.serve_forever, daemon=True).start()
requests = []
headers = {'Access-Control-Allow-Origin': '*'}
track = dict(id='abc', title='Demo', duration=125, is_streamable=True, access={'stream': True})

def respond(route):
    url = urlsplit(route.request.url)
    query = parse_qs(url.query)
    path = url.path
    requests.append(path)
    if query.get('query') == ['error']:
        return route.fulfill(status=429, headers=headers, json={})
    if path.endswith('/tracks/search'):
        data = [track] * 20 if query['offset'] == ['0'] else [track, dict(track, id='xyz')]
    elif path.endswith('/users/search'):
        data = [dict(id='ABC', name='DJ Demo', handle='demo')]
    elif path.endswith('/playlists/search'):
        data = [dict(id='XYZ', playlist_name='Sunday', user={'name': 'DJ Demo'})]
    elif path in ['/v1/users/ABC/tracks', '/v1/playlists/XYZ/tracks']:
        data = [dict(track, title='From collection')]
    else:
        raise AssertionError(path)
    route.fulfill(json={'data': data}, headers=headers)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('BROWSER'), args=['--disable-gpu'])
    p = browser.new_page(viewport={'width': 390, 'height': 844})
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(5000)
    p.route('https://api.audius.co/**', respond)
    p.add_init_script("""if (!localStorage.luma) localStorage.luma=JSON.stringify({
      tracks:[{id:'abc',title:'Déjà vu',album:'Collection',artist:'Test'}]})""")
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
    assert '429' in p.locator('#remoteResults .empty').inner_text()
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
    p.wait_for_selector('[data-do="track:aud_abc"]')
    p.reload()
    p.wait_for_selector('.hero')
    assert p.evaluate("JSON.parse(localStorage.luma).lists[0].ids") == ['aud_abc']
    p.locator('[data-do="nav:2"]:visible').first.click()
    p.click('[data-do="mode:Library"]')
    count = len(requests)
    search.fill('colleciton')
    p.wait_for_selector('.row')
    p.wait_for_timeout(550)
    assert len(requests) == count
    assert p.evaluate("document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth")
    assert not errors, errors
    print('Search and Audius collections passed')
    browser.close()
server.shutdown()
