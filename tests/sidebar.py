"""Check the painted sidebar highlight against the selected button in the built UI."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright


def check_indicator(page, client, button):
    # Read the actual border quad, including the glass rim, after the glide.
    button.evaluate("""async el => {
        const group = el.parentElement;
        await Promise.all(group.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{})));
    }""")
    root = client.send("DOM.getDocument")["root"]["nodeId"]
    group = client.send("DOM.querySelector", {"nodeId": root, "selector": ".links"})["nodeId"]
    node = client.send("DOM.describeNode", {"nodeId": group})["node"]
    lens = next(x for x in node["pseudoElements"] if x["pseudoType"] == "before")
    quad = client.send("DOM.getBoxModel", {"backendNodeId": lens["backendNodeId"]})["model"]["border"]
    box = button.bounding_box()
    edges = (box["x"], box["y"], box["x"] + box["width"], box["y"] + box["height"])
    assert max(abs(a - b) for a, b in zip(quad[0:2] + quad[4:6], edges)) < 0.1, (quad, edges)
    assert page.locator(".links button.selected").count() == 1
    assert button.evaluate("el=>el.matches('.selected')")
    if page.locator('body[data-theme="Glass"]').count():
        assert button.evaluate("""el=>{
            const css = getComputedStyle(el);
            return css.backgroundImage === 'none' && css.boxShadow === 'none'
                && css.backgroundColor === 'rgba(0, 0, 0, 0)';
        }""")


with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist")) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("BROWSER"), args=["--disable-gpu"])
        for width, height, theme, collapsed, light, reduced in [
            (1160, 780, "Glass", False, True, False),
            (1280, 1024, "Glass", False, False, False),
            (1280, 753, "Glass", True, True, False),
            (960, 570, "Glass", False, True, True),
            (1160, 780, "Studio", False, False, True),
            (1160, 780, "Dark", False, False, True),
            (1160, 780, "Light", False, False, True),
        ]:
            page = browser.new_page(viewport=dict(width=width, height=height),
                                    reduced_motion="reduce" if reduced else "no-preference")
            page.set_default_timeout(10000)
            page.route("https://**/*", lambda route: route.abort())
            page.add_init_script(f"""localStorage.luma = JSON.stringify({{pref:{{
                theme:'{theme}', motion:60, collapsed:{str(collapsed).lower()},
                pcLight:{str(light).lower()}
            }}}})""")
            page.goto(f"http://127.0.0.1:{server.server_port}")
            buttons = page.locator(".links button")
            buttons.first.wait_for()
            assert buttons.count() == 12
            client = page.context.new_cdp_session(page)
            for i in range(buttons.count()):
                button = buttons.nth(i)
                button.click()
                check_indicator(page, client, button)
            # Reverse direction mid-glide. The last request must win.
            buttons.evaluate_all("items=>[1,9,2,10].forEach(i=>items[i].click())")
            check_indicator(page, client, buttons.nth(10))
            print(width, height, theme, "collapsed" if collapsed else "normal", "passed", flush=True)
            page.close()
        browser.close()
    server.shutdown()
