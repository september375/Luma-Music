// Short, input-driven animations. No ticker, audio hooks or per-track listeners.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const body = document.body;
const speed = () =>
  reduced.matches || document.hidden || body.classList.contains("quiet")
    ? 0
    : Math.min(
        1.45,
        parseFloat(body.style.getPropertyValue("--speed")) / 250 || 1,
      );
const running = new WeakMap();

function play(
  el,
  id,
  frames,
  ms,
  easing = "cubic-bezier(.19,.78,.28,1)",
  delay = 0,
) {
  if (!el?.animate || !speed()) return;
  running.get(el)?.cancel();
  const anim = el.animate(frames, {
    duration: ms * speed(),
    easing,
    delay: delay * speed(),
    fill: "backwards",
    id,
  });
  running.set(el, anim);
  return anim;
}

function squash(e) {
  const el = e.target;
  if (!el.matches("input[type=checkbox]")) return;
  play(
    el,
    "toggle-squash",
    [
      { transform: "scale(1)" },
      { transform: "scale(1.09,.78)", offset: 0.28 },
      { transform: "scale(.965,1.08)", offset: 0.68 },
      { transform: "scale(1)" },
    ],
    310,
    "cubic-bezier(.34,.02,.21,1)",
  );
}

function unroll(input) {
  play(
    input,
    "search-unroll",
    [
      { clipPath: "inset(0 61% 0 0 round 24px)", opacity: 0.72 },
      { clipPath: "inset(0 0% 0 0 round 24px)", opacity: 1 },
    ],
    285,
  );
}

// Preserve only the old loading silhouettes. They are inert and fade in
// place while the real results immediately accept taps and keyboard focus.
export function swapResults(box, html) {
  const old = box.querySelector(".song-loading:not(.departing26)");
  if (!old || !speed() || html.includes('class="song-loading"')) {
    box.innerHTML = html;
    return false;
  }
  const top = old.getBoundingClientRect().top - box.getBoundingClientRect().top;
  const width = old.offsetWidth;
  box.innerHTML = html;
  if (!box.children.length) return false;
  old.removeAttribute("role");
  old.setAttribute("aria-hidden", "true");
  old.className = "song-loading departing26";
  old.style.top = top + "px";
  old.style.width = width + "px";
  box.append(old);
  const fade = play(
    old,
    "skeleton-handoff",
    [{ opacity: 0.78 }, { opacity: 0 }],
    175,
  );
  if (fade) fade.oncancel = fade.onfinish = () => old.remove();
  else old.remove();
  const rows = box.querySelectorAll(
    ".row,.top-result,.record-head,.card,.result-head,.empty",
  );
  const nodes = rows.length ? rows : box.children;
  for (let i = 0; i < Math.min(6, nodes.length); i++) {
    if (nodes[i] !== old)
      play(
        nodes[i],
        "result-arrive",
        [
          { opacity: 0, transform: "translateY(6px) scale(.987)" },
          { opacity: 1, transform: "none" },
        ],
        215,
        undefined,
        i * 18,
      );
  }
  return true;
}

function glide(button) {
  const group = button.closest(".chips25,.filters");
  if (!group) return;
  const previous = group.querySelector('[aria-pressed="true"],.primary');
  if (!previous || button === previous) return;
  const start = previous.getBoundingClientRect();
  const selector = group.classList.contains("filters")
    ? ".filters .primary"
    : '.chips25 [aria-pressed="true"]';
  requestAnimationFrame(() => {
    const end = document.querySelector(selector);
    if (!end?.offsetWidth) return;
    const next = end.getBoundingClientRect();
    const dx = start.left - next.left + (start.width - next.width) / 2;
    const dy = start.top - next.top;
    if (Math.abs(dy) > 70 || Math.abs(dx) > innerWidth) return;
    const lens = document.createElement("i");
    lens.className = "slide26";
    lens.setAttribute("aria-hidden", "true");
    end.append(lens);
    const anim = play(
      lens,
      "gliding-tab",
      [
        {
          transform:
            "translate(" +
            dx +
            "px," +
            dy +
            "px) scaleX(" +
            start.width / next.width +
            ")",
        },
        {
          transform: "translateX(" + dx * 0.28 + "px) scale(1.22,.91)",
          offset: 0.46,
        },
        {
          transform: "translateX(" + -dx * 0.035 + "px) scale(.98,1.04)",
          offset: 0.78,
        },
        { transform: "none" },
      ],
      370,
      "cubic-bezier(.35,0,.15,1)",
    );
    if (anim) anim.onfinish = anim.oncancel = () => lens.remove();
    else lens.remove();
  });
}

function heart(button) {
  const before = button.getBoundingClientRect();
  const command = button.dataset.do;
  const liked = button.getAttribute("aria-label") === "Unlike";
  const deck = !!button.closest("#deck");
  requestAnimationFrame(() => {
    const matches = [
      ...document.querySelectorAll(
        (deck ? "#deck" : "footer") + ' [data-do^="like:"]',
      ),
    ];
    const target = matches.find(
      (b) => b.dataset.do === command && b.offsetWidth,
    );
    if (target) {
      play(
        target.querySelector("svg"),
        "liquid-heart",
        [
          { transform: "scale(.73,1.14)" },
          { transform: "scale(1.29,.85)", offset: 0.32 },
          { transform: "scale(.9,1.18)", offset: 0.59 },
          { transform: "scale(1)" },
        ],
        400,
      );
    }
    if (liked || !speed()) return;
    const host = deck ? document.querySelector("#deck") : body;
    const r = target?.getBoundingClientRect() || before;
    const ripple = document.createElement("i");
    ripple.className = "heart26";
    ripple.style.left = r.left + r.width / 2 + "px";
    ripple.style.top = r.top + r.height / 2 + "px";
    ripple.setAttribute("aria-hidden", "true");
    host.append(ripple);
    const anim = play(
      ripple,
      "heart-drops",
      [
        { transform: "scale(.12)", opacity: 0 },
        { transform: "scale(.75)", opacity: 1, offset: 0.36 },
        { transform: "scale(1.12)", opacity: 0 },
      ],
      440,
    );
    if (anim) anim.onfinish = anim.oncancel = () => ripple.remove();
    else ripple.remove();
  });
}

let transition;
function wipe(button, apply) {
  transition?.skipTransition?.();
  const { left, top, width, height } = button.getBoundingClientRect();
  const x = left + width / 2,
    y = top + height / 2;
  const radius = Math.ceil(
    Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)),
  );
  const circle = (n) => "circle(" + n + "px at " + x + "px " + y + "px)";
  const frames = [{ clipPath: circle(0) }, { clipPath: circle(radius) }];
  if (document.startViewTransition && !body.classList.contains("pcLight")) {
    const t = (transition = document.startViewTransition(apply));
    t.ready
      .then(() => {
        document.documentElement.animate(frames, {
          id: "dark-mode-wipe",
          duration: 425 * speed(),
          easing: "cubic-bezier(.3,.05,.18,1)",
          pseudoElement: "::view-transition-new(root)",
        });
      })
      .catch(() => {});
    t.finished.finally(() => {
      if (transition === t) transition = null;
    });
  } else {
    // Avoid taking two screen-sized snapshots on low-memory PCs.
    apply();
    const veil = document.createElement("i");
    veil.className = "wipe26";
    veil.setAttribute("aria-hidden", "true");
    body.append(veil);
    const anim = play(
      veil,
      "dark-mode-wipe",
      [
        { ...frames[0], opacity: 0.85 },
        { ...frames[1], opacity: 0 },
      ],
      310,
    );
    if (anim) anim.onfinish = anim.oncancel = () => veil.remove();
    else veil.remove();
  }
}

export function withMotion(button, run) {
  const command = button.dataset.do;
  if (speed()) {
    if (command.startsWith("like:")) heart(button);
    if (command.startsWith("dial:") || command.startsWith("mode:"))
      glide(button);
    if (command.startsWith("theme:") && command.slice(6) !== body.dataset.theme)
      return wipe(button, () => run(command));
  }
  return run(command);
}

// The native overlay is optional. Keep the WebView buttons live until the
// Compose host has acknowledged this layout. Never send track or user data.
function attachNativeDock(bridge) {
  if (!bridge?.postMessage) return;
  const nav = document.querySelector("nav"),
    aura = document.querySelector("#aura");
  const deck = document.querySelector("#deck"),
    dialog = document.querySelector("dialog");
  const setNative = (visible) => {
    nav.toggleAttribute("data-native", visible);
    if (visible) nav.setAttribute("aria-hidden", "true");
    else nav.removeAttribute("aria-hidden");
  };
  let last = "",
    generation = 0,
    pending = 0,
    shown = false;
  function update() {
    pending = 0;
    const box = nav.getBoundingClientRect();
    const show = !!(
      speed() &&
      body.dataset.theme === "Glass" &&
      !body.matches(
        ".leanGlass,.solidGlass,.mini,.immersive,.fold24,.hidden,.webDock",
      ) &&
      deck.hidden &&
      !dialog.open &&
      !document.getElementById("panel23") &&
      box.width >= 265 &&
      box.height > 40 &&
      box.top > innerHeight * 0.5 &&
      getComputedStyle(nav).visibility !== "hidden" &&
      matchMedia("(max-width:760px) and (min-height:521px)").matches
    );
    const state = show
      ? {
          show,
          tab: Number(
            nav.querySelector(".selected")?.dataset.do.slice(4) ?? -1,
          ),
          x: box.left / innerWidth,
          y: (box.top + box.height / 2) / innerHeight,
          width: box.width / innerWidth,
          palette: (aura.dataset.palette || "").split(" "),
        }
      : { show: false };
    const key = JSON.stringify(state);
    if (key === last) return;
    last = key;
    if (!show) {
      shown = false;
      setNative(false);
    }
    try {
      bridge.postMessage(
        JSON.stringify({ ...state, generation: ++generation }),
      );
    } catch {
      shown = false;
      setNative(false);
    }
  }
  function schedule() {
    if (!pending) pending = requestAnimationFrame(update);
  }
  bridge.onmessage = ({ data }) => {
    try {
      const msg = JSON.parse(data);
      if (msg.generation !== generation) return;
      if (typeof msg.visible === "boolean") {
        shown = msg.visible;
        setNative(shown);
      }
      if (shown && [0, 1, 3, 10, 2].includes(msg.tab))
        nav.querySelector('[data-do="nav:' + msg.tab + '"]')?.click();
    } catch {
      setNative(false);
    }
  };
  const observer = new MutationObserver(schedule);
  observer.observe(body, {
    attributes: true,
    attributeFilter: ["class", "data-theme", "data-view"],
    childList: true,
  });
  observer.observe(nav, {
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
    childList: true,
  });
  observer.observe(aura, {
    attributes: true,
    attributeFilter: ["data-palette"],
  });
  observer.observe(deck, { attributes: true, attributeFilter: ["hidden"] });
  observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
  window.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("resize", schedule);
  document.addEventListener("visibilitychange", schedule);
  reduced.addEventListener?.("change", schedule);
  new ResizeObserver(schedule).observe(nav);
  schedule();
}

export function installSpatial() {
  document.addEventListener("input", squash);
  const input = document.getElementById("search");
  const narrow = matchMedia("(max-width: 360px)");
  function hint() {
    input.placeholder = narrow.matches
      ? "Search music"
      : "Search music or artists";
  }
  narrow.addEventListener?.("change", hint);
  hint();
  input.addEventListener("focus", () => unroll(input));
  if (window.ResizeObserver) attachNativeDock(window.LumaGlasmio);
}
