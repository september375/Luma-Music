from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from threading import Thread
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="dist"))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    p=browser.new_page()
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.set_default_timeout(8000)
    p.add_init_script("""if(!localStorage.luma)localStorage.luma=JSON.stringify({lists:[{id:'list1',name:'My secret playlist',ids:['yt_12345678901']}],queue:['yt_12345678901'],online:[{id:'yt_12345678901',title:'Track',artist:'Band'}]})""")
    p.goto("http://127.0.0.1:"+str(server.server_port))
    def click(action):
        p.locator('[data-do="'+action+'"]:visible').first.click()
    click("nav:6");click("list:list1");click("xTools");click("zFolder")
    p.fill("#folder22","Gaming");click("zMove")
    click("xTools");click("zLock")
    for field in ["#vaultKey","#vaultRepeat"]:p.fill(field,"test-only-password")
    click("zSeal")
    p.wait_for_function("JSON.parse(localStorage.luma).vault?.length===1")
    assert p.evaluate("!localStorage.luma.includes('My secret playlist') && !localStorage.luma.includes('test-only-password')")
    p.reload()
    click("nav:6");click("zVault");click("zUnlock:0")
    p.fill("#vaultKey","test-only-password")
    click("zUnseal:0")
    p.wait_for_selector('[data-do="list:list1"]')
    assert p.evaluate("JSON.parse(localStorage.luma).lists[0].folder==='Gaming'")
    click("nav:10")
    assert p.locator("[data-pref^=eq]").count()==10
    click("zTransfer")
    with p.expect_download() as output:click("zSendQueue")
    assert "yt_12345678901" in output.value.path().read_text()
    assert not errors,errors
    print("Folder, lock, restart, unlock, 10 bands, queue export passed")
    browser.close()
