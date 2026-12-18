from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
import os,subprocess
from playwright.sync_api import sync_playwright
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory="dist"))
Thread(target=server.serve_forever,daemon=True).start()
relay=subprocess.Popen(["node","relay/server.mjs"])
try:
 with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    errors=[]
    def page():
        p=b.new_page()
        p.set_default_timeout(5000)
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.add_init_script("""localStorage.luma=JSON.stringify({lists:[{name:"Mix",id:"mix1",ids:["yt_12345678901","yt_12345678902"]}],online:[{id:"yt_12345678901",title:"Z",artist:"M"},{id:"yt_12345678902",title:"A",artist:"Q"}]})""")
        p.goto("http://127.0.0.1:"+str(server.server_port))
        return p
    def click(p,what):p.locator('[data-do="'+what+'"]:visible').first.click()
    p=page()
    click(p,"nav:10");click(p,"xPrivate");assert p.locator("article").inner_text().find("End private")>=0
    click(p,"xPrivate")
    p.check("[data-pref=oled]");assert p.locator("body.blackout").count()
    click(p,"nav:6");click(p,"list:mix1");click(p,"xTools");click(p,"xTitle");click(p,"xTools");click(p,"xRecover");p.wait_for_selector('[data-do="xVersion:0"]');click(p,"close")
    click(p,"xTools");click(p,"xShare");p.fill("#relay","http://127.0.0.1:8147");click(p,"xHostList")
    p.wait_for_selector(".qr svg");link=p.input_value("dialog input")
    q=page();click(q,"nav:10");click(q,"xParty");q.fill("#relay",link);click(q,"xHost")
    q.wait_for_selector(".qr svg");assert "2 songs" in q.inner_text("dialog")
    click(q,"xKeep");q.wait_for_selector("text=Party mix")
    click(q,"nav:10");click(q,"xLeave") if q.locator("[data-do=xLeave]:visible").count() else None
    click(q,"xFriends");q.fill("#profileUrl","http://127.0.0.1:8147");q.fill("#profileName","Listener");click(q,"xPublish");q.wait_for_selector("dialog input[readonly]");profile=q.input_value("dialog input")
    q.click("dialog [data-do=xFriends]");q.fill("#profileUrl",profile);click(q,"xViewProfile");q.wait_for_selector("dialog input[readonly]");assert "Listener" in q.inner_text("dialog")
    assert not errors,errors
    print("Studio, history and party invite passed")
finally:
 relay.terminate();relay.wait()
