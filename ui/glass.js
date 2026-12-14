// Refract the backdrop only. A rounded rectangle's inward normal gives the
// sample direction, and its distance to the bevel controls the offset.
const namespace = "http://www.w3.org/2000/svg";
function svg(tag, attrs) {
  const node = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  return node;
}
function lens(w, h, r) {
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1, 760 / Math.max(w, h), Math.sqrt(95000 / (w * h)));
  const width = (canvas.width = Math.ceil(w * ratio));
  const height = (canvas.height = Math.ceil(h * ratio));
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(width, height);
  const rim = Math.min(14, r * 0.68);
  for (let y = 0, i = 0; y < height; y++) {
    const dy = ((y + 0.5) * h) / height - h / 2;
    const ny = Math.max(0, Math.abs(dy) - h / 2 + r);
    for (let x = 0; x < width; x++, i += 4) {
      const dx = ((x + 0.5) * w) / width - w / 2;
      const nx = Math.max(0, Math.abs(dx) - w / 2 + r);
      const len = Math.sqrt(nx * nx + ny * ny);
      const t = Math.min(1, Math.max(0, (r - len) / rim));
      // Sample deeper into the scene near the edge and ease to neutral.
      const bend = len ? (126 * Math.pow(1 - t, 2.3)) / len : 0;
      pixels.data[i] = 128 - Math.sign(dx) * nx * bend;
      pixels.data[i + 1] = 128 - Math.sign(dy) * ny * bend;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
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
      href: canvas.toDataURL(),
      width: w,
      height: h,
      preserveAspectRatio: "none",
      result: "normal",
    }),
    svg("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "normal",
      scale: rim * 4.5,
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
  frame,
  resizeTimer,
  serial = 0;
const surfaces = new Set(),
  filters = new Map();
function refresh() {
  frame = 0;
  const used = new Set();
  for (const el of surfaces) {
    const w = el.offsetWidth,
      h = el.offsetHeight;
    if (!w || !h) {
      el.style.removeProperty("--refraction");
      continue;
    }
    const radius = getComputedStyle(el).borderTopLeftRadius;
    const r = Math.min(
      w / 2,
      h / 2,
      radius.endsWith("%") ? Math.min(w, h) / 2 : parseFloat(radius) || 12,
    );
    const key = [w, h, r].join("-");
    if (!filters.has(key)) {
      const filter = lens(w, h, r);
      filter.id = "luma-lens-" + ++serial;
      defs.append(filter);
      filters.set(key, filter);
    }
    used.add(key);
    el.style.setProperty("--refraction", "url(#" + filters.get(key).id + ")");
  }
  for (const [key, filter] of filters)
    if (!used.has(key)) {
      filter.remove();
      filters.delete(key);
    }
}
function schedule() {
  if (!frame) frame = requestAnimationFrame(refresh);
}
export function syncGlass() {
  if (!supported) return;
  const body = document.body;
  if (body.dataset.theme !== "Glass" || body.classList.contains("fast")) {
    clearTimeout(resizeTimer);
    cancelAnimationFrame(frame);
    frame = 0;
    observer?.disconnect();
    for (const el of surfaces) el.style.removeProperty("--refraction");
    surfaces.clear();
    filters.clear();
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
    observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(schedule, 110);
    });
  }
  for (const el of surfaces)
    if (!el.isConnected) {
      observer.unobserve(el);
      surfaces.delete(el);
    }
  for (const el of document.querySelectorAll(
    "aside,footer,nav,#search,.shortcuts button,.greeting .pill,.for-you,.record-head",
  )) {
    if (!surfaces.has(el)) {
      surfaces.add(el);
      observer.observe(el);
    }
  }
  schedule();
}
