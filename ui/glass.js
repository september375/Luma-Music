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
      scale: rim * 3.25,
      xChannelSelector: "R",
      yChannelSelector: "G",
    }),
  );
  return filter;
}

// Sample a tiny version of the same album wash underneath each rounded edge.
// The reflection is static between cover or layout changes, even on PCs
// where the GPU cannot afford displacement or backdrop sampling.
const shell =
  "aside,header,footer,nav,dialog[open],.lyric-tools,.queueTools,#panel23,#deck .controls";
const rims = new Map();
const stillRims = new Set();
let sample,
  rimFrame,
  rimTimer,
  epoch = 0;
function edge(el, { width: w, height: h, x: left, y: top }, r) {
  const key = [
    Math.round(w),
    Math.round(h),
    Math.round(left / 40),
    Math.round(top / 40),
    Math.round(r),
    epoch,
  ].join("-");
  if (rims.has(key)) return rims.get(key);
  const ratio = Math.min(
    0.96,
    900 / Math.max(w, h),
    Math.sqrt(86000 / (w * h)),
  );
  const canvas = document.createElement("canvas");
  const W = (canvas.width = Math.ceil(w * ratio)),
    H = (canvas.height = Math.ceil(h * ratio));
  const ctx = canvas.getContext("2d"),
    img = ctx.createImageData(W, H);
  const clamp = (x, hi) => Math.min(hi, Math.max(0, x));
  const lip = Math.min(r, 11);
  for (let y = 0; y < H; y++) {
    const Y = ((y + 0.5) * h) / H - h / 2;
    const dy = Math.max(0, Math.abs(Y) - h / 2 + r);
    for (let x = 0; x < W; x++) {
      const X = ((x + 0.5) * w) / W - w / 2;
      if (!dy && Math.abs(X) < w / 2 - r) continue;
      const dx = Math.max(0, Math.abs(X) - w / 2 + r);
      const length = Math.sqrt(dx * dx + dy * dy);
      const inset = r - length;
      if (inset < -0.5 || inset > lip || !length) continue;
      const nx = (Math.sign(X) * dx) / length,
        ny = (Math.sign(Y) * dy) / length;
      const sx = clamp(
        Math.floor((96 * (left + X + w / 2 + nx * 95)) / innerWidth),
        95,
      );
      const sy = clamp(
        Math.floor((72 * (top + Y + h / 2 + ny * 95)) / innerHeight),
        71,
      );
      const scene = (sy * 96 + sx) * 4,
        index = (y * W + x) * 4;
      const light = Math.pow(Math.abs(nx * 0.69 + ny * 0.72), 6);
      const t = clamp(inset / lip, 1);
      const edge = Math.pow(1 - t, 5);
      const silk = Math.exp(-Math.pow((t - 0.33) * 5, 2));
      const mix = edge * (0.6 + light * 0.4);
      for (let c = 0; c < 3; c++) {
        const color = Math.min(255, sample[scene + c] * 1.7 + 55);
        img.data[index + c] = color + (255 - color) * mix;
      }
      img.data[index + 3] =
        255 *
        clamp(
          edge * (0.26 + 0.91 * light) + silk * (0.07 + 0.17 * light),
          0.99,
        );
    }
  }
  ctx.putImageData(img, 0, 0);
  const result = 'url("' + canvas.toDataURL() + '")';
  if (rims.size >= 10) rims.delete(rims.keys().next().value);
  rims.set(key, result);
  return result;
}
const rimObserver =
  typeof ResizeObserver === "undefined"
    ? null
    : new ResizeObserver((entries) => {
        clearTimeout(rimTimer);
        if (entries.some((e) => !e.target.style.getPropertyValue("--album-rim")))
          queueRims();
        else rimTimer = setTimeout(queueRims, 110);
      });
function queueRims() {
  if (rimFrame || !sample || document.hidden) return;
  rimFrame = requestAnimationFrame(() => {
    rimFrame = 0;
    const layouts = [];
    for (const el of stillRims) {
      if (!el.isConnected || !el.offsetWidth || !el.offsetHeight) continue;
      const box = el.getBoundingClientRect();
      const r = Math.min(
        parseFloat(getComputedStyle(el).borderTopLeftRadius) || 18,
        box.width / 2,
        box.height / 2,
      );
      if (box.width * box.height < 340000 && r > 0) layouts.push([el, box, r]);
    }
    for (const [el, box, r] of layouts)
      el.style.setProperty("--album-rim", edge(el, box, r));
  });
}
function syncRims() {
  const live =
    document.body.dataset.theme === "Glass" &&
    !document.hidden &&
    !document.body.matches(".solidGlass,[data-glasmio]");
  const next = new Set(live ? document.querySelectorAll(shell) : []);
  for (const el of stillRims)
    if (!next.has(el)) {
      rimObserver?.unobserve(el);
      stillRims.delete(el);
      el.style.removeProperty("--album-rim");
    }
  let changed = false;
  for (const el of next)
    if (!stillRims.has(el)) {
      stillRims.add(el);
      rimObserver?.observe(el);
      changed = true;
    }
  if (!live) {
    rims.clear();
    clearTimeout(rimTimer);
    releaseShine();
  } else if (changed) queueRims();
}
document.getElementById("aura").addEventListener("palette", (e) => {
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 72;
  const ctx = c.getContext("2d");
  ctx.drawImage(e.detail, 0, 0, 96, 72);
  sample = ctx.getImageData(0, 0, 96, 72).data;
  epoch++;
  rims.clear();
  queueRims();
});
let shine,
  shineFrame,
  shineX = 0,
  shineY = 0;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
function releaseShine() {
  cancelAnimationFrame(shineFrame);
  shineFrame = 0;
  shine?.style.removeProperty("--shine-x");
  shine?.style.removeProperty("--shine-y");
  shine = null;
}
function light(e) {
  const panel = e.target.closest?.(
    "header,footer,nav,dialog[open],#deck .controls",
  );
  if (
    !panel ||
    reduceMotion.matches ||
    document.body.matches(".leanGlass,.quiet,.gliding") ||
    !stillRims.has(panel)
  ) {
    if (shine) releaseShine();
    return;
  }
  if (shine !== panel) {
    releaseShine();
    shine = panel;
  }
  shineX = e.clientX;
  shineY = e.clientY;
  if (!shineFrame)
    shineFrame = requestAnimationFrame(() => {
      shineFrame = 0;
      const box = shine.getBoundingClientRect();
      shine.style.setProperty(
        "--shine-x",
        Math.round(shineX - box.left) + "px",
      );
      shine.style.setProperty("--shine-y", Math.round(shineY - box.top) + "px");
    });
}
document.addEventListener("pointermove", light, { passive: true });
document.addEventListener("pointerdown", light, { passive: true });
document.addEventListener("pointercancel", releaseShine, { passive: true });
document.addEventListener(
  "pointerup",
  (e) => {
    if (e.pointerType !== "mouse") releaseShine();
  },
  { passive: true },
);
document.addEventListener("pointerleave", releaseShine, { passive: true });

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
    b.dataset.glasmio ||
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
  syncRims();
  if (!supported) return;
  const body = document.body;
  if (
    document.hidden ||
    body.dataset.glasmio ||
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
  for (const el of document.querySelectorAll(shell)) {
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
