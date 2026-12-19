from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os,subprocess
from playwright.sync_api import sync_playwright
http=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory="dist"))
Thread(target=http.serve_forever,daemon=True).start()
relay=subprocess.Popen(["node","relay/server.mjs"],env={**os.environ,"PORT":"8147"})
try:
 with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    errors=[]
    def page(size):
        p=b.new_page(viewport={"width":size,"height":820})
        p.set_default_timeout(7200)
        p.on("pageerror",lambda e:errors.append(str(e)))
        if size>500:p.add_init_script("""localStorage.luma=JSON.stringify({lists:[{name:"Sync test",id:"abc",ids:["yt_12345678901"]}],queue:["yt_12345678901"],likes:["yt_12345678901"],online:[{id:"yt_12345678901",kind:"Music",title:"First track",artist:"Listener"}]})""")
        p.goto("http://127.0.0.1:"+str(http.server_port))
        return p
    def click(p,key):
        p.locator('[data-do="'+key+'"]:visible').last.click()
    host=page(1280);guest=page(390)
    click(host,"v23Hub");click(host,"v23Mix:week")
    host.wait_for_selector(".mix")
    click(host,"nav:10");click(host,"v23Cloud")
    host.fill("#cloud23","http://127.0.0.1:8147");host.fill("#cloudpass23","test sync secret");click(host,"v23Upload")
    host.wait_for_selector("dialog input[readonly]");link=host.input_value("dialog input")
    click(guest,"nav:10");click(guest,"v23Cloud");guest.fill("#cloud23",link);guest.fill("#cloudpass23","test sync secret");click(guest,"v23Merge")
    guest.wait_for_selector('text=Sync test')
    click(host,"close");click(host,"xParty");host.fill("#relay","http://127.0.0.1:8147");host.fill("#nick","Aria");click(host,"xHost")
    host.wait_for_selector(".qr svg");link=host.input_value("dialog input")
    click(guest,"nav:10");click(guest,"xParty");guest.fill("#relay",link);click(guest,"xHost")
    guest.wait_for_selector(".qr svg");click(guest,"v23Chat");click(host,"v23Chat")
    host.fill("#message23","Welcome to Luma");click(host,"v23Post");guest.wait_for_selector("#messages23 >> text=Welcome to Luma")
    assert not errors,errors
    print("Mix, encrypted cross-device merge and live room chat passed")
    b.close()
finally:
 relay.terminate();relay.wait();http.shutdown()
