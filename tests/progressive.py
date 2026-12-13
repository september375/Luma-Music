"""Use compressed Opus media and hold back the second range until playback advances."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import subprocess
from threading import Thread
from playwright.sync_api import sync_playwright

audio = subprocess.check_output([
    "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=330:duration=44",
    "-c:a", "libopus", "-b:a", "128k", "-vbr", "off", "-cluster_time_limit", "1000",
    "-f", "webm", "pipe:1"
])
part = 512 * 1024
first = 128 * 1024
assert part < len(audio) < 2 * part

class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path != "/test.webm":
            return super().do_GET()
        assert self.headers["User-Agent"]=="LumaTest"
        start, end = map(int,self.headers["Range"].split("=")[1].split("-"))
        self.send_response(206)
        self.send_header("Content-Type", "audio/webm")
        self.send_header("Content-Length", str(end-start+1))
        self.send_header("Content-Range", f"bytes {start}-{end}/{len(audio)}")
        self.end_headers()
        self.wfile.write(audio[start:end+1])

server = ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory="dist"))
Thread(target=server.serve_forever,daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}"
helper = os.getenv("LUMA_RANGE_TEST_HELPER")
proc = subprocess.Popen([helper,str(len(audio)),url+"/test.webm"],stdin=subprocess.PIPE,stdout=subprocess.PIPE) if helper else None
reads = []
def read(offset):
    reads.append(offset)
    data = audio[offset:first if offset==0 else part if offset==first else offset+part]
    if proc:
        proc.stdin.write(f"{offset}\n".encode())
        proc.stdin.flush()
        assert proc.stdout.read(len(data))==data
    return base64.b64encode(data).decode()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"),args=["--disable-gpu"])
    p=browser.new_page(viewport={"width":390,"height":844})
    p.set_default_timeout(9000)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.expose_function("readPart",read)
    p.add_init_script("""
    window.isTauri=true;
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      if(cmd==="library")return "{}";
      if(cmd==="music_browse")return {items:[{title:"Tone",kind:"Music",id:"yt_abcdefghijk",duration:44,artist:"Studio"}]};
      if(cmd==="music_audio")return [{ticket:1,mime:'audio/webm; codecs="opus"',part:524288,first:131072,size:SIZE,url:"https://test.googlevideo.com/unreachable"}];
      if(cmd==="music_part"){
        if(args.offset===131072)await new Promise(resolve=>window.sendRest=resolve);
        const data=await readPart(args.offset);
        return Uint8Array.from(atob(data),x=>x.charCodeAt(0)).buffer;
      }
      throw Error(cmd);
    }};
    """.replace("SIZE",str(len(audio))))
    p.goto(url)
    p.fill("#search","Tone")
    p.press("#search","Enter")
    p.click('[data-do="remote:0"]')
    p.wait_for_function("!!window.sendRest && document.querySelector('footer .elapsed')?.textContent.includes('01')")
    assert reads==[0]
    p.evaluate("sendRest()")
    p.wait_for_function("document.querySelector('footer .elapsed').textContent.includes('03')")
    assert reads==[0,first,part] and not errors, (reads, errors)
    assert not p.locator("video,iframe").count()
    print("Progressive Opus played before second range and continued afterwards")
    browser.close()
if proc:
    proc.stdin.close()
    assert proc.wait(timeout=3)==0
server.shutdown()
