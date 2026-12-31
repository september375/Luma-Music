// Native composition is opt-in at the bridge. No web element changes its paint
// until Android has accepted the scene for this generation.
import { syncGlass } from "./glass.js";

const roles = [
  ["header", "bar", 28],
  ["#search, #findSetting, #filter", "search", 26],
  ["header #add button, #deck .controls .round", "primary", 36],
  ["footer", "player", 32],
  ["aside, #panel23", "side", 26],
  [".lyric-tools", "lyrics", 24],
  [".queueTools, #deck .deck-tools, #deck .verse", "tools", 22],
  ["#deck .controls", "transport", 40],
  ["#deck .grip i, #deck .deck-title button, .shelf-head button", "pill", 28],
  [
    ".pulse23, .shortcuts, .speed25, .settingGroup, .record-head, .for-you, .menuTrack, .hit25, .empty, .mix, .panel",
    "card",
    20,
  ],
  [".row.playing:not(.hit25), .line.on", "playing", 18],
  [
    'input:not([type]):not(#filter), input[type="text"], input[type="number"], textarea, select',
    "well",
    16,
  ],
  ["dialog[open]", "sheet", 30],
  ["output.show", "tools", 22],
];

const round = (v) => Math.round(v * 4) / 4;
const clip = (n, max) => Math.max(0, Math.min(max, n));
let sendTime;
export function syncAndroidSeek(progress) {
  sendTime?.(clip(progress, 1));
}

export function installAndroidGlass(bridge, reduced) {
  if (!bridge?.postMessage || !window.ResizeObserver) return;
  const body = document.body;
  const nav = document.querySelector("nav");
  const header = document.querySelector("header");
  const footer = document.querySelector("footer");
  const article = document.querySelector("article");
  const aura = document.getElementById("aura");
  const deck = document.getElementById("deck");
  const dialog = document.querySelector("dialog");
  const ids = new WeakMap();
  const dialIds = new Map();
  let serial = 0,
    generation = 0,
    frame = 0,
    watchdog,
    last = "",
    cover;
  let pending,
    active = new Map(),
    navigation = false,
    seek,
    time = 0;
  let queued = false,
    candidates = [],
    dirty = true,
    priorMode;
  const dimensions = new ResizeObserver(schedule);
  const observed = new Set();
  const enabled = () =>
    !document.hidden &&
    !reduced.matches &&
    body.dataset.theme === "Glass" &&
    !body.matches(".quiet,.solidGlass,.hidden,.webDock,.blackout") &&
    innerWidth >= 120 &&
    innerHeight >= 80;

  function schedule() {
    if (!frame) frame = requestAnimationFrame(update);
  }
  function invalidate() {
    dirty = true;
    schedule();
  }
  function idFor(node) {
    // Filter groups can be replaced as a unit when their selection changes.
    if (node.matches(".chips25,.filters")) {
      const k = node.matches(".chips25") ? "home" : "search";
      if (!dialIds.has(k)) dialIds.set(k, ++serial);
      return dialIds.get(k);
    }
    if (!ids.has(node)) ids.set(node, ++serial);
    return ids.get(node);
  }
  function collect(mode) {
    candidates = [];
    const live = new Set([header, nav, deck, footer, article, dialog]);
    const scope = mode === "modal" ? dialog : mode === "deck" ? deck : body;
    const taken = new Set();
    function add(node, role, radius) {
      if (!node || taken.has(node)) return;
      if (
        node.classList.contains("panel") &&
        node.querySelector(".settingGroup")
      )
        return;
      if (scope === body && node.closest("#deck,dialog")) return;
      taken.add(node);
      live.add(node);
      candidates.push({ node, id: idFor(node), role, radius });
    }
    if (scope === body) {
      if (
        mode === "queue" ||
        mode === "lyrics" ||
        body.dataset.view !== "Settings"
      )
        add(article, "group", 26);
      if (body.matches(".fold24")) {
        nav
          .querySelectorAll("button.selected,button:last-child")
          .forEach((n) => add(n, "tools", 30));
      } else if (
        !matchMedia("(max-width:760px) and (min-height:521px)").matches
      ) {
        add(nav, "bar", 32);
      }
    }
    if (scope === dialog) add(dialog, "sheet", 30);
    for (const [selector, role, radius] of roles) {
      for (const n of scope.querySelectorAll(selector)) add(n, role, radius);
    }
    for (const node of scope.querySelectorAll(".chips25,.filters")) {
      const length = node.children.length;
      add(node, length >= 2 && length <= 6 ? "segments" : "well", 28);
    }
    // These controls get priority over decorative buttons when a screen is dense.
    for (const n of scope.querySelectorAll(
      'input[type="checkbox"]:enabled, input[type="range"]:enabled',
    ))
      add(n, n.type === "range" ? "slider" : "switch", 18);
    for (const n of scope.querySelectorAll(
      ".pill:not(.filters button,.lyric-tools button,.queueTools button), dialog .actions button, .shortcuts button, .greeting button, .menuTrack button, .record-head button, .deck-title button",
    ))
      add(n, n.classList.contains("primary") ? "primary" : "pill", 24);
    for (const node of observed)
      if (!live.has(node)) {
        dimensions.unobserve(node);
        observed.delete(node);
      }
    for (const node of live)
      if (!observed.has(node)) {
        dimensions.observe(node);
        observed.add(node);
      }
    dirty = false;
    priorMode = mode;
  }

  function plan(mode) {
    if (dirty || mode !== priorMode) collect(mode);
    const nodes = new Map();
    const parts = [];
    const top = header.getBoundingClientRect();
    const bar = footer.getBoundingClientRect();
    const start = top.height ? top.bottom + 5 : 0;
    const end = bar.height ? bar.top - 5 : innerHeight;
    const limit = dialog.open ? dialog.getBoundingClientRect() : null;
    let seekNode;
    for (const { node, id, role, radius } of candidates) {
      if (parts.length >= 48) break;
      if (!node.isConnected || node.hidden) continue;
      const r = node.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        r.bottom <= 0 ||
        r.right <= 0 ||
        r.top >= innerHeight ||
        r.left >= innerWidth
      )
        continue;
      let { left: x, top: y, width: w, height: h } = r;
      let value = 0,
        count = 0;
      if (role === "group") {
        x += 10;
        w -= 20;
        y = top.height ? top.bottom + 9 : 8;
        h = (bar.height ? bar.top : innerHeight) - y - 9;
      } else if (node.closest("article") && !body.matches(".immersive")) {
        // Scrolling cards must not paint over the fixed player and search bar.
        // A control crossing either edge retains its web hit target and paint.
        if (r.bottom <= start || r.top >= end) continue;
        if (role === "card" || role === "playing") {
          y = Math.max(y, start);
          h = Math.min(r.bottom, end) - y;
        } else if (y < start || r.bottom > end) {
          continue;
        }
      }
      if (
        limit &&
        node !== dialog &&
        (y < limit.top || r.bottom > limit.bottom)
      )
        continue;
      if (role === "switch") {
        value = +node.checked;
      } else if (role === "slider") {
        const lo = Number(node.min || 0),
          hi = Number(node.max || 100);
        if (!(hi > lo) || w < 64) continue;
        value = clip((node.valueAsNumber - lo) / (hi - lo), 1);
        if (!Number.isFinite(value)) continue;
        if (node.matches(".seek")) seekNode = id;
      } else if (role === "segments") {
        count = node.children.length;
        value = Array.from(node.children).findIndex((n) =>
          n.matches("[aria-pressed=true],.primary"),
        );
        if (value < 0 || h < 12) continue;
      }
      if (w < 2 || h < 2 || x < -innerWidth) continue;
      if (h > innerHeight || y < -innerHeight) {
        h = Math.min(innerHeight, y + h) - Math.max(0, y);
        y = Math.max(0, y);
      }
      if (h < 2 || y <= -innerHeight) continue;
      w = Math.min(w, innerWidth);
      parts.push([
        id,
        role,
        round(x),
        round(y),
        round(w),
        round(h),
        radius,
        value,
        count,
      ]);
      nodes.set(id, { node, role });
    }
    const read = (name, fallback) =>
      parseFloat(body.style.getPropertyValue(name)) || fallback;
    const stage = {
      w: innerWidth,
      h: innerHeight,
      mode,
      parts,
      accent: body.style.getPropertyValue("--accent"),
      diffusion: read("--glass", 0.5),
      frost: read("--glass-radius", 18),
    };
    return { stage, nodes, seekNode };
  }

  function applyNav(on) {
    navigation = on;
    nav.toggleAttribute("data-native", on);
    if (on) nav.setAttribute("aria-hidden", "true");
    else nav.removeAttribute("aria-hidden");
  }
  function paint(scene) {
    for (const [id, { node }] of active) {
      if (scene?.nodes.get(id)?.node !== node)
        node.removeAttribute("data-material");
    }
    active = scene?.nodes || new Map();
    seek = scene?.seekNode;
    for (const { node, role } of active.values()) {
      if (node.dataset.material !== role) node.dataset.material = role;
    }
    const mode = scene?.stage.mode;
    if (mode === body.dataset.glasmio) return;
    if (mode) body.dataset.glasmio = mode;
    else delete body.dataset.glasmio;
    syncGlass();
    invalidate();
  }
  function fallback() {
    clearTimeout(watchdog);
    pending = undefined;
    applyNav(false);
    paint(null);
    last = "";
    cover = undefined;
  }
  function cancel() {
    if (pending || last || navigation || body.dataset.glasmio) {
      try {
        bridge.postMessage(
          JSON.stringify({ generation: ++generation, show: false }),
        );
      } catch {}
      fallback();
    }
  }
  function update() {
    frame = 0;
    if (!enabled()) {
      cancel();
      return;
    }
    if (pending) {
      queued = true;
      return;
    }
    const deckUp =
      !deck.hidden &&
      deck.matches(".raised") &&
      Math.abs(deck.getBoundingClientRect().top) < 1 &&
      !body.matches(".movingSheet");
    const mode = dialog.open
      ? "modal"
      : deckUp
        ? "deck"
        : body.matches(".cinema22")
          ? "lyrics"
          : body.dataset.view === "Playback Queue"
            ? "queue"
            : "page";
    const box = nav.getBoundingClientRect();
    const show = !!(
      deck.hidden &&
      !dialog.open &&
      !document.getElementById("panel23") &&
      !body.matches(".mini,.immersive,.fold24") &&
      box.width >= 265 &&
      box.height > 40 &&
      box.top > innerHeight * 0.5 &&
      getComputedStyle(nav).visibility !== "hidden" &&
      matchMedia("(max-width:760px) and (min-height:521px)").matches
    );
    const scene = plan(mode);
    const payload = {
      show,
      stage: scene.stage,
      palette: (aura.dataset.palette || "").split(" "),
    };
    if (show)
      Object.assign(payload, {
        tab: Number(nav.querySelector(".selected")?.dataset.do.slice(4) ?? -1),
        x: box.left / innerWidth,
        y: (box.top + box.height / 2) / innerHeight,
        width: box.width / innerWidth,
      });
    // Follow bounded layout transitions only while a container is moving.
    for (const node of [article, footer, dialog, deck]) {
      if (
        node
          .getAnimations?.()
          .some(
            (a) =>
              a.playState === "running" &&
              a.effect?.getTiming().iterations === 1,
          )
      ) {
        schedule();
        break;
      }
    }
    const next = JSON.stringify(payload);
    const thumbnail = aura.glassCover || "";
    if (last === next && thumbnail === cover) {
      // A fresh set of DOM labels may reuse an unchanged native segment group.
      if (
        body.dataset.glasmio &&
        [...scene.nodes].some(
          ([id, entry]) => active.get(id)?.node !== entry.node,
        )
      )
        paint(scene);
      return;
    }
    last = next;
    if (thumbnail !== cover) payload.stage.art = thumbnail;
    cover = thumbnail;
    pending = scene;
    clearTimeout(watchdog);
    watchdog = setTimeout(cancel, 1500);
    try {
      bridge.postMessage(
        JSON.stringify({ ...payload, generation: ++generation }),
      );
    } catch {
      fallback();
    }
  }

  function change(msg) {
    const entry = active.get(msg.control);
    if (!entry || !Number.isFinite(msg.value)) return;
    const { node, role } = entry;
    if (
      !node.isConnected ||
      node.disabled ||
      node.closest("[inert],[hidden]") ||
      dialog.open !== !!node.closest("dialog") ||
      (deck.matches(".raised") && !dialog.open && !deck.contains(node))
    )
      return;
    if (role === "switch" && node.checked !== msg.value > 0.5) node.click();
    if (role === "segments" && Number.isInteger(msg.value))
      node.children[msg.value]?.click();
    if (role === "slider") {
      const lo = Number(node.min || 0),
        hi = Number(node.max || 100);
      if (hi <= lo) return;
      node.value = String(lo + clip(msg.value, 1) * (hi - lo));
      node.dispatchEvent(new Event("input", { bubbles: true }));
    }
    schedule();
  }
  bridge.onmessage = ({ data }) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      cancel();
      return;
    }
    if (msg.generation !== generation || !enabled()) return;
    if (typeof msg.visible === "boolean" && pending) {
      clearTimeout(watchdog);
      const current = pending;
      pending = undefined;
      applyNav(msg.visible);
      paint(msg.scene ? current : null);
      if (queued) {
        queued = false;
        schedule();
      }
    }
    if (navigation && [0, 1, 3, 10, 2].includes(msg.tab))
      nav.querySelector('[data-do="nav:' + msg.tab + '"]')?.click();
    if (Number.isInteger(msg.control)) change(msg);
  };
  sendTime = (progress) => {
    const now = performance.now();
    if (
      !seek ||
      pending ||
      !enabled() ||
      !Number.isFinite(progress) ||
      now - time < 160
    )
      return;
    time = now;
    try {
      bridge.postMessage(JSON.stringify({ generation, seek, progress }));
    } catch {
      fallback();
    }
  };

  // Skip elapsed-time text updates, lyric word marks and changing artwork
  // attributes. A fixed number of surfaces is measured per animation frame.
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (
        r.type === "childList" &&
        ![...r.addedNodes, ...r.removedNodes].some((n) => n.nodeType === 1)
      )
        continue;
      if (r.target.closest?.(".elapsed,.duration,.verse,.line span,.art,#aura"))
        continue;
      if (r.type === "attributes" && r.attributeName === "style") {
        schedule();
        continue;
      }
      invalidate();
      break;
    }
  });
  observer.observe(body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "class",
      "hidden",
      "disabled",
      "aria-pressed",
      "open",
      "data-view",
      "data-theme",
    ],
  });
  for (const el of [deck, dialog])
    new MutationObserver(schedule).observe(el, {
      attributes: true,
      attributeFilter: ["style"],
    });
  aura.addEventListener("palette", schedule);
  document.addEventListener("scroll", schedule, {
    capture: true,
    passive: true,
  });
  document.addEventListener("input", schedule, true);
  document.addEventListener("visibilitychange", () =>
    document.hidden ? cancel() : invalidate(),
  );
  window.addEventListener("resize", invalidate);
  window.addEventListener("pagehide", cancel);
  window.addEventListener("pageshow", invalidate);
  window.visualViewport?.addEventListener("resize", invalidate);
  reduced.addEventListener?.("change", invalidate);
  invalidate();
}
