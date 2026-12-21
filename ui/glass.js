// Refract the backdrop only. A rounded rectangle's inward normal gives the
// sample direction, and its distance to the bevel controls the offset.
const namespace = "http://www.w3.org/2000/svg";
function svg(tag, attrs) {
  const node = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  return node;
}
// Retain only compressed maps between views. Never retain old canvases.
const maps = new Map();
// Smooth, convex bevel. The refraction angle falls to zero where the
// curved lip meets the flat surface. Use the same curve along arcs and edges.
function slope(t) {
  const x = Math.max(0, Math.min(1, 1 - t));
  return (x * x * (3 - 2 * x)) / (1 + 0.75 * (1 - x));
}
function displacement(w, h, r, rim, key) {
  if (maps.has(key)) {
    const src = maps.get(key);
    maps.delete(key);
    maps.set(key, src);
    return src;
  }
  const canvas = document.createElement("canvas");
  const ratio = Math.min(0.8, 580 / Math.max(w, h), Math.sqrt(48000 / (w * h)));
  const width = (canvas.width = Math.ceil(w * ratio));
  const height = (canvas.height = Math.ceil(h * ratio));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const pixels = ctx.createImageData(width, height);
  const data = pixels.data;
  // Only the four corners curve in two axes. The long flat runs
  // and identical middle rows can be copied at the original resolution.
  const edge = Math.min(Math.ceil(width / 2), Math.ceil((r * width) / w));
  let straight = -1;
  for (let y = 0; y < height; y++) {
    const start = y * width * 4;
    const dy = ((y + 0.5) * h) / height - h / 2;
    const ny = Math.max(0, Math.abs(dy) - h / 2 + r);
    if (!ny && straight >= 0) {
      data.copyWithin(start, straight, straight + width * 4);
      continue;
    }
    if (!ny) straight = start;
    for (let x = 0; x < width; x++) {
      if (x === edge && width > 2 * edge) {
        const i = start + 4 * x;
        data[i] = 128;
        data[i + 1] = 128 - Math.sign(dy) * 126 * slope((r - ny) / rim);
        data[i + 3] = 255;
        const end = width - edge;
        for (let count = 1; x + count < end; count *= 2)
          data.copyWithin(
            i + count * 4,
            i,
            i + Math.min(count, end - x - count) * 4,
          );
        x = end - 1;
        continue;
      }
      const i = start + x * 4;
      const dx = ((x + 0.5) * w) / width - w / 2;
      const nx = Math.max(0, Math.abs(dx) - w / 2 + r);
      const len = Math.sqrt(nx * nx + ny * ny);
      const t = Math.min(1, Math.max(0, (r - len) / rim));
      const bend = len ? (126 * slope(t)) / len : 0;
      data[i] = 128 - Math.sign(dx) * nx * bend;
      data[i + 1] = 128 - Math.sign(dy) * ny * bend;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const src = canvas.toDataURL();
  canvas.width = canvas.height = 0;
  if (maps.size >= 12) maps.delete(maps.keys().next().value);
  maps.set(key, src);
  return src;
}
function lens(w, h, r, key) {
  const rim = Math.min(19, r * 0.78);
  const filter = svg("filter", {
    x: 0,
    y: 0,
    width: w,
    height: h,
    filterUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  filter.append(
    svg("feImage", {
      x: 0,
      y: 0,
      href: displacement(w, h, r, rim, key),
      width: w,
      height: h,
      preserveAspectRatio: "none",
      result: "normal",
    }),
    svg("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "normal",
      scale: rim * 1.47,
      xChannelSelector: "R",
      yChannelSelector: "G",
    }),
  );
  return filter;
}

const supported =
  /Chrom(e|ium)\//.test(navigator.userAgent) &&
  typeof ResizeObserver !== "undefined" &&
  typeof SVGFEDisplacementMapElement !== "undefined" &&
  CSS.supports("backdrop-filter", "url(#lens)");
let defs,
  observer,
  resizeTimer,
  serial = 0;
const surfaces = new Set(),
  filters = new Map();
function refresh() {
  const used = new Set();
  // Batch all layout reads before changing SVG definitions or styles.
  const sizes = [];
  for (const el of surfaces) {
    if (!el.isConnected) continue;
    const w = el.offsetWidth,
      h = el.offsetHeight;
    if (!w || !h || w * h > 330000) {
      sizes.push({ el });
      continue;
    }
    const prev = el.style.getPropertyValue("--refraction");
    if (prev && el.dataset.lensBox === w + "x" + h) {
      for (const [key, value] of filters)
        if (prev === "url(#" + value.id + ")") used.add(key);
      continue;
    }
    const radius = getComputedStyle(el).borderTopLeftRadius;
    const r = Math.min(
      w / 2,
      h / 2,
      radius.endsWith("%") ? Math.min(w, h) / 2 : parseFloat(radius) || 12,
    );
    sizes.push({ el, w, h, r, key: [w, h, r].join("-") });
  }
  for (const { el, w, h, r, key } of sizes) {
    if (!key) {
      el.style.removeProperty("--refraction");
      continue;
    }
    let filter = filters.get(key);
    if (!filter) {
      filter = lens(w, h, r, key);
      filter.id = "luma-lens-" + ++serial;
      defs.append(filter);
      filters.set(key, filter);
    }
    used.add(key);
    el.dataset.lensBox = w + "x" + h;
    const value = "url(#" + filter.id + ")";
    if (el.style.getPropertyValue("--refraction") !== value)
      el.style.setProperty("--refraction", value);
  }
  for (const [key, filter] of filters)
    if (!used.has(key)) {
      filter.remove();
      filters.delete(key);
    }
}
// Measure the real header once per size change. Never force a layout on
// scroll, even if Android changes the font scale or the display rotates.
const head = document.querySelector("header");
const main = document.querySelector("main");
if (head && main && typeof ResizeObserver !== "undefined") {
  const measure = new ResizeObserver(([entry]) => {
    const h = entry.borderBoxSize?.[0]?.blockSize || head.offsetHeight;
    if (h) main.style.setProperty("--headroom", Math.ceil(h) + "px");
  });
  measure.observe(head);
}
let still;
function glide(event) {
  const b = document.body;
  if (
    b.dataset.theme !== "Glass" ||
    b.classList.contains("fast") ||
    b.classList.contains("leanGlass") ||
    document.hidden
  )
    return;
  if (
    !event.target.matches?.(
      "article, .rail, dialog, #panel23, .chips25, .pulse23",
    )
  )
    return;
  if (!still) b.classList.add("gliding");
  clearTimeout(still);
  still = setTimeout(() => {
    still = 0;
    b.classList.remove("gliding");
  }, 135);
}
document.addEventListener("scroll", glide, { capture: true, passive: true });

export function syncGlass() {
  if (!supported) return;
  const body = document.body;
  if (
    document.hidden ||
    body.dataset.theme !== "Glass" ||
    body.classList.contains("fast") ||
    body.classList.contains("leanGlass")
  ) {
    clearTimeout(resizeTimer);
    clearTimeout(still);
    still = 0;
    body.classList.remove("gliding");
    observer?.disconnect();
    for (const el of surfaces) el.style.removeProperty("--refraction");
    surfaces.clear();
    filters.clear();
    maps.clear();
    defs?.remove();
    defs = null;
    return;
  }
  if (!defs) {
    defs = svg("svg", {
      width: 0,
      height: 0,
      "aria-hidden": "true",
      style: "position:fixed;pointer-events:none",
    });
    body.append(defs);
    observer = new ResizeObserver((entries) => {
      // Measure only after layout. Batch resize animations, but draw a
      // newly mounted control before its first paint.
      if (!defs || document.hidden) return;
      clearTimeout(resizeTimer);
      if (
        entries.some(
          ({ target }) => !target.style.getPropertyValue("--refraction"),
        )
      )
        refresh();
      else resizeTimer = setTimeout(refresh, 110);
    });
  }
  let removed = false;
  for (const el of surfaces)
    if (!el.isConnected || el.matches("dialog:not([open])")) {
      el.style.removeProperty("--refraction");
      removed = true;
      observer.unobserve(el);
      surfaces.delete(el);
    }
  for (const el of document.querySelectorAll(
    "aside,footer,nav,#search,.shortcuts button:first-child,.greeting .pill,.record-head,dialog[open],.lyric-tools",
  )) {
    if (!surfaces.has(el)) {
      surfaces.add(el);
      observer.observe(el, { box: "border-box" });
    }
  }
  if (removed) {
    // A view can remove all transient controls without resizing the shell.
    const live = new Set(
      Array.from(surfaces, (el) => el.style.getPropertyValue("--refraction")),
    );
    for (const [key, filter] of filters)
      if (!live.has("url(#" + filter.id + ")")) {
        filter.remove();
        filters.delete(key);
      }
  }
}
