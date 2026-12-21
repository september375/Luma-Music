import { spring, reveal } from "./motion.js";
// Keep the playing surface independent of browsing history and list scroll.
export function installDock({
  nav,
  bar,
  sheet,
  track,
  render,
  run,
  motion,
  refresh,
}) {
  const tabs = [...nav.querySelectorAll("button")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const cap = (n, hi) => Math.max(0, Math.min(hi, n));
  let current = 0,
    expanded = false,
    active = null,
    closing,
    lastMarkup,
    returnFocus;
  let blocked = null;
  const main = document.querySelector("article");
  const mobile = matchMedia("(max-width:760px) and (min-height:521px)");
  let mark = 0;
  let morph;
  function fold(on) {
    const body = document.body;
    if (body.classList.contains("fold24") === on) return;
    body.classList.toggle("fold24", on);
    morph?.cancel();
    const ms = duration();
    if (!ms || !mobile.matches || active || !bar.classList.contains("loaded"))
      return;
    morph = bar.animate(
      [
        {
          transform:
            "translate3d(0," +
            (on ? -66 : 66) +
            "px,0) scale(" +
            (on ? 1.06 : 0.91) +
            ")",
          opacity: 0.8,
        },
        { transform: "translate3d(0,0,0) scale(1)", opacity: 1 },
      ],
      {
        duration: Math.min(ms * 0.72, 235),
        easing: "cubic-bezier(.2,.8,.21,1)",
      },
    );
  }
  main.addEventListener(
    "scroll",
    () => {
      const top = main.scrollTop,
        delta = top - mark;
      if (
        active ||
        expanded ||
        !mobile.matches ||
        // Lyric auto-follow is not a gesture. Keep transport buttons still.
        document.body.dataset.view === "Lyrics" ||
        !track() ||
        current === tabs.length - 1
      )
        return;
      if (top < 28 || delta < -20) {
        fold(false);
        mark = top;
      } else if (delta > 36 && top > 100) {
        fold(true);
        mark = top;
      }
    },
    { passive: true },
  );
  nav.addEventListener(
    "click",
    (e) => {
      if (
        document.body.classList.contains("fold24") &&
        e.target.closest(".selected")
      ) {
        e.stopPropagation();
        fold(false);
        mark = main.scrollTop;
      }
    },
    true,
  );
  const lens = nav.querySelector(".lens");
  const duration = () => (reduced.matches ? 0 : motion());
  let tabSlide, sheetSlide, shared, fadeTimer, artworkId;
  // A shared image travels between the mini-player and full artwork. Use
  // measured endpoints only on gesture start, even on small touch devices.
  function removeCover() {
    shared?.img.remove();
    shared = null;
    sheet.querySelector(".deck-art")?.style.removeProperty("opacity");
  }
  function startCover(y, height) {
    removeCover();
    if (!duration() || !height) return;
    const thumb = bar.querySelector(".summary .art img");
    const art = sheet.querySelector(".deck-art");
    if (!thumb?.naturalWidth || !art) return;
    const a = thumb.getBoundingClientRect(),
      b = art.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const img = new Image();
    img.alt = "";
    img.src = art.querySelector("img")?.currentSrc || thumb.currentSrc;
    img.className = "travelling-cover";
    const side = Math.max(b.width, b.height);
    img.style.width = img.style.height = side + "px";
    document.body.append(img);
    shared = {
      img,
      art,
      height,
      frame(n) {
        const f = cap(n, 1),
          size = a.width + (side - a.width) * f;
        const x = a.left + (b.left + (b.width - side) / 2 - a.left) * f;
        const top = a.top + (b.top - y + (b.height - side) / 2 - a.top) * f;
        return {
          transform:
            "translate3d(" +
            x +
            "px," +
            top +
            "px,0) scale(" +
            size / side +
            ")",
          opacity: cap((1 - f) * 3.5, 1),
          borderRadius: (1 - f) * 24 + "%",
        };
      },
    };
  }
  function followCover(offset) {
    if (!shared) return;
    const n = 1 - offset / shared.height;
    Object.assign(shared.img.style, shared.frame(n));
    shared.art.style.opacity = cap((n - 0.52) * 2.6, 1);
  }
  function select(index, snap = false) {
    mark = main.scrollTop;
    fold(false);
    if (
      index >= 0 &&
      (index !== current || snap) &&
      duration() &&
      lens.offsetWidth &&
      !active
    ) {
      const from = new DOMMatrixReadOnly(getComputedStyle(lens).transform).m41;
      const to = index * lens.offsetWidth;
      tabSlide?.cancel();
      tabSlide = spring(
        lens,
        duration(),
        (n) => ({
          transform:
            "translate3d(" +
            (from + (to - from) * n) +
            "px,0,0) scaleX(" +
            (1 + 0.11 * Math.sin(Math.PI * n)) +
            ")",
        }),
        0,
        0.67,
      );
    }
    if (index >= 0) current = index;
    lens.style.setProperty("--tab", current);
    tabs.forEach((t, i) => {
      t.classList.toggle("selected", i === current);
      if (i === current) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });
  }
  function update() {
    if (!track()) fold(false);
    if (sheet.hidden) return;
    if (!track()) return settle(false, true);
    const markup = render();
    if (markup === lastMarkup) return;
    const focused = sheet.contains(document.activeElement)
      ? document.activeElement.dataset.do
      : "";
    lastMarkup = markup;
    const old = sheet.querySelector(".deck-art img:not(.outgoing)");
    const prev = old?.naturalWidth
      ? old
      : sheet.querySelector(".deck-art img.outgoing");
    const change = artworkId !== track().id;
    artworkId = track().id;
    clearTimeout(fadeTimer);
    sheet.innerHTML = markup;
    if (change && expanded)
      reveal(
        sheet.querySelector(".deck-title .label"),
        duration() * 0.72,
        "cover",
      );
    const target = sheet.querySelector(".deck-art img");
    if (prev && duration() && change && target) {
      const layer = new Image();
      layer.src = prev.currentSrc || prev.src;
      layer.alt = "";
      layer.className = "outgoing";
      target.parentElement.append(layer);
      let started = false;
      const finish = () => {
        if (started || !layer.isConnected) return;
        started = true;
        clearTimeout(fadeTimer);
        const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: duration() * 0.85,
          easing: "ease-out",
        });
        fade.onfinish = () => layer.remove();
      };
      target.addEventListener("load", finish, { once: true });
      target.addEventListener("error", finish, { once: true });
      fadeTimer = setTimeout(finish, 2200);
    } else if (
      old?.naturalWidth &&
      target &&
      !change &&
      old.dataset.key === target.dataset.key &&
      old.dataset.cover === target.dataset.cover
    ) {
      target.src = old.currentSrc;
    }
    if (focused)
      [...sheet.querySelectorAll("button")]
        .find((b) => b.dataset.do === focused)
        ?.focus({ preventScroll: true });
    refresh();
  }
  function prepare() {
    clearTimeout(closing);
    if (sheet.hidden) {
      sheet.hidden = false;
      sheet.scrollTop = 0;
      update();
      sheet.getBoundingClientRect();
    }
  }
  function settle(open, immediate = false, speed = 0) {
    if (open && !track()) return;
    const focusBefore = document.activeElement;
    if (open) prepare();
    if (sheet.hidden) return;
    clearTimeout(closing);
    const ms = immediate ? 0 : duration();
    const y = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
    sheetSlide?.cancel();
    sheet.style.transitionDuration = "0ms";
    const height = sheet.offsetHeight,
      dest = open ? 0 : height;
    const velocity = (speed * ms) / (dest - y || 1);
    if (ms && !shared) startCover(y, height);
    sheet.style.transform = open
      ? "translate3d(0,0,0)"
      : "translate3d(0,100%,0)";
    // Keep the bottom edge covered during a small elastic overshoot.
    const top = (n) => y + (dest - y) * n;
    sheetSlide = spring(
      sheet,
      ms,
      (n) => ({
        transform: "translate3d(0," + Math.max(-10, top(n)) + "px,0)",
      }),
      velocity,
      0.8,
    );
    if (shared && ms) {
      shared.img.getAnimations().forEach((a) => a.cancel());
      shared.img.style.opacity = 0;
      shared.art.style.opacity = "";
      spring(
        shared.img,
        ms,
        (n) => shared.frame(1 - top(n) / height),
        velocity,
        0.8,
      );
    }
    if (ms) closing = setTimeout(removeCover, ms + 10);
    else removeCover();
    sheet.classList.toggle("raised", open);
    for (const el of document.querySelectorAll(
      "body > :is(main,aside,nav,footer,#panel23)",
    ))
      el.inert = open;
    sheet.inert = !open;
    if (open && !expanded) {
      returnFocus = focusBefore;
      sheet.querySelector(".grip")?.focus({ preventScroll: true });
    }
    if (!open && expanded && returnFocus?.isConnected)
      returnFocus.focus({ preventScroll: true });
    expanded = open;
    if (!open) {
      const clear = () => {
        removeCover();
        clearTimeout(fadeTimer);
        sheet.hidden = true;
        sheet.replaceChildren();
        lastMarkup = null;
        refresh();
      };
      if (ms) {
        clearTimeout(closing);
        closing = setTimeout(clear, ms + 15);
      } else clear();
    }
  }
  function begin(e) {
    if (
      active ||
      !e.isPrimary ||
      e.button !== 0 ||
      e.target.closest("input,textarea")
    )
      return;
    blocked = null;
    const host = e.currentTarget;
    if (
      host !== nav &&
      (!track() || (host === sheet && !e.target.closest(".grip,.deck-art")))
    )
      return;
    const rect = host === nav ? tabs[0].getBoundingClientRect() : null;
    const touched =
      host === nav ? tabs.indexOf(e.target.closest("button")) : -1;
    active = {
      host,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      last: e.clientY,
      t: e.timeStamp,
      step: rect ? rect.width || nav.clientWidth / 5 : 0,
      origin: touched < 0 ? current : touched,
      speed: 0,
      axis: "",
    };
    if (host === nav) {
      tabSlide?.cancel();
      nav.classList.add("holding");
    }
  }
  function move(e) {
    const g = active;
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y;
    if (!g.axis) {
      if (Math.hypot(dx, dy) < 7) return;
      g.axis =
        g.host === nav
          ? "tabs"
          : Math.abs(dx) > Math.abs(dy) * 1.12
            ? "track"
            : "sheet";
      g.host.setPointerCapture(e.pointerId);
      if (g.axis === "sheet") {
        prepare();
        document.body.classList.add("movingSheet");
        sheet.style.transitionDuration = "0ms";
        g.height = sheet.getBoundingClientRect().height;
        g.offset = new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42;
        sheetSlide?.cancel();
        startCover(g.offset, g.height);
      }
    }
    if (g.axis === "tabs") {
      if (document.body.classList.contains("fold24")) {
        fold(false);
        const first = tabs[0].getBoundingClientRect();
        g.step = first.width;
        g.origin = (g.x - first.left) / g.step - 0.5;
      }
      g.pos = cap(g.origin + dx / g.step, tabs.length - 1);
    } else if (g.axis === "sheet") {
      if (e.timeStamp > g.t)
        g.speed = (e.clientY - g.last) / (e.timeStamp - g.t);
      g.t = e.timeStamp;
      g.last = e.clientY;
      g.pos = cap(g.offset + dy, g.height);
    } else {
      g.pos = cap(dx + 120, 240) * 0.32 - 38.4;
    }
    // Keep the latest position and flick velocity, but paint once per frame.
    if (!g.frame) g.frame = requestAnimationFrame(() => paintDrag(g));
  }
  function paintDrag(g) {
    g.frame = 0;
    if (active !== g) return;
    if (g.axis === "tabs") {
      lens.style.setProperty("--tab", g.pos);
      const nearest = Math.round(g.pos);
      if (g.highlight !== nearest) {
        tabs.forEach((b, i) => b.classList.toggle("selected", i === nearest));
        g.highlight = nearest;
      }
    } else if (g.axis === "sheet") {
      followCover(g.pos);
      sheet.style.transform = "translate3d(0," + g.pos + "px,0)";
    } else {
      g.host.style.setProperty("--swipe", g.pos + "px");
    }
  }
  function end(e, cancel = false) {
    const g = active;
    if (!g || g.id !== e.pointerId) return;
    if (g.frame) {
      cancelAnimationFrame(g.frame);
      paintDrag(g);
    }
    active = null;
    nav.classList.remove("holding");
    if (!g.axis) return;
    blocked = { host: g.host, until: performance.now() + 440 };
    if (g.axis === "tabs") {
      const index = cancel ? current : Math.round(g.pos);
      const changed = index !== current;
      select(index, true);
      if (changed) run(tabs[index].dataset.do);
    } else if (g.axis === "sheet") {
      document.body.classList.remove("movingSheet");
      const v = e.timeStamp - g.t < 85 ? g.speed : 0;
      const flick = Math.abs(v) > 0.58 && Math.abs(g.y - e.clientY) > 24;
      settle(
        cancel
          ? expanded
          : flick
            ? v < 0
            : cap(g.offset + e.clientY - g.y, g.height) <
              g.height * (expanded ? 0.45 : 0.55),
        false,
        cancel ? 0 : v,
      );
    } else {
      g.host.style.removeProperty("--swipe");
      const tile =
        g.host === bar
          ? bar.querySelector(".summary")
          : sheet.querySelector(".deck-art .art");
      if (duration() && tile && Math.abs(g.pos) > 1)
        spring(tile, duration() * 0.78, (n) => ({
          translate: g.pos * (1 - n) + "px 0",
        }));
      const x = e.clientX - g.x;
      if (!cancel && Math.abs(x) >= 72) run(x < 0 ? "next" : "prev");
    }
  }
  for (const host of [nav, bar, sheet]) {
    host.addEventListener("pointerdown", begin);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerup", (e) => end(e));
    for (const type of ["lostpointercapture", "pointercancel"])
      host.addEventListener(type, (e) => {
        if (type === "pointercancel" || e.target === host) end(e, true);
      });
    host.addEventListener("dragstart", (e) => e.preventDefault());
    host.addEventListener("contextmenu", (e) => {
      if (!e.target.closest("input")) e.preventDefault();
    });
    host.addEventListener(
      "click",
      (e) => {
        if (
          e.detail &&
          blocked?.host === host &&
          performance.now() < blocked.until
        ) {
          blocked = null;
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
  }
  // Uncaptured taps may end outside the original button.
  window.addEventListener("pointerup", (e) => end(e, true));
  window.addEventListener("pointercancel", (e) => end(e, true));
  const abort = () => {
    if (active) end({ pointerId: active.id }, true);
  };
  window.addEventListener("blur", abort);
  window.addEventListener("resize", () => {
    abort();
    removeCover();
    fold(false);
  });
  return {
    select,
    reveal() {
      // An accessibility action can scroll its target into view just before
      // activation. Start counting scroll distance again at that position.
      mark = main.scrollTop;
      fold(false);
    },
    update,
    get open() {
      return expanded;
    },
    toggle() {
      settle(!expanded);
    },
    close(immediate = false) {
      abort();
      settle(false, immediate);
    },
  };
}
