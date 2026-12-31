// All sampling and blur happens on small, fixed-size buffers when a cover
// changes. Only the opacity of the two finished images is animated.
const fallback = ["#c25097", "#456fe5", "#8151da", "#189ab2"];
const squareDistance = (a, b) =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const hex = (rgb) =>
  "#" +
  rgb
    .map((v) =>
      Math.min(255, Math.max(0, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

export function dominantColors(rgba) {
  // Group pixels into 4-bit RGB cells. Transparent margins have little
  // influence. Include neutral colors, even for monochrome covers.
  const bins = new Map();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i],
      g = rgba[i + 1],
      b = rgba[i + 2],
      a = rgba[i + 3] / 255;
    if (a < 0.12) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cell = bins.get(key) || [0, 0, 0, 0];
    cell[0] += r * a;
    cell[1] += g * a;
    cell[2] += b * a;
    cell[3] += a;
    bins.set(key, cell);
  }
  if (!bins.size) return [...fallback];
  const points = Array.from(bins.values(), ([r, g, b, w]) => ({
    rgb: [r / w, g / w, b / w],
    w,
  }));
  // Choose frequent, well separated seeds before a few weighted k-means passes.
  let centers = [];
  while (centers.length < 4) {
    let best = 0,
      next;
    for (const { rgb, w } of points) {
      const separation = centers.length
        ? Math.min(...centers.map((c) => squareDistance(c, rgb)))
        : 1;
      const score = w * separation;
      if (score > best) {
        best = score;
        next = rgb;
      }
    }
    if (!next) break;
    centers.push(next);
  }
  for (let pass = 0; pass < 5; pass++) {
    const groups = centers.map(() => ({ sum: [0, 0, 0], weight: 0 }));
    for (const { rgb, w } of points) {
      let nearest = 0,
        min = Infinity;
      centers.forEach((c, i) => {
        const d = squareDistance(c, rgb);
        if (d < min) {
          min = d;
          nearest = i;
        }
      });
      const group = groups[nearest];
      for (let j = 0; j < 3; j++) group.sum[j] += rgb[j] * w;
      group.weight += w;
    }
    centers = groups
      .filter((g) => g.weight)
      .sort((a, b) => b.weight - a.weight)
      .map(({ sum, weight }) => sum.map((v) => v / weight));
  }
  const original = centers.slice();
  // A flat sleeve cannot supply four distinct colors. Stay in its own hue.
  while (centers.length < 4) {
    const i = centers.length;
    centers.push(
      original[i % original.length].map(
        (v) => v * [1, 0.72, 0.88, 0.52][i] + (i === 2 ? 28 : 0),
      ),
    );
  }
  return centers.map(hex);
}

function surface(width, height = width) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c.getContext("2d", { willReadFrequently: true });
}

function field(colors) {
  const ctx = surface(448, 336);
  ctx.scale(3.5, 3.5);
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, 128, 96);
  const spots = [
    [14, 13, 94],
    [112, 22, 86],
    [86, 95, 92],
    [8, 89, 74],
  ];
  spots.forEach(([x, y, r], i) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colors[i]);
    g.addColorStop(0.45, colors[i] + "bb");
    g.addColorStop(1, colors[i] + "00");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 96);
  });
  // Soft overlapping bands supply contours for the frosted rims to refract.
  // Paint just once per cover at a fraction of the window resolution.
  ctx.fillStyle = "#080b26a0";
  ctx.fillRect(0, 0, 128, 96);
  for (const [x, y, w, h, turn, i] of [
    [65, 47, 102, 38, -0.67, 1],
    [106, 76, 68, 47, -0.43, 2],
    [10, 92, 110, 23, -0.28, 0],
  ]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.scale(w, h);
    const ring = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    ring.addColorStop(0, colors[i] + "04");
    ring.addColorStop(0.74, colors[i] + "17");
    ring.addColorStop(0.96, colors[i] + "48");
    ring.addColorStop(0.991, "#ffffff24");
    ring.addColorStop(1, "#ffffff00");
    ctx.fillStyle = ring;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  return ctx.canvas;
}

// Blur the duplicate, including its alpha channel, once. Sampling the result
// as a regular image keeps the glow cheap even with software rendering.
function glow(source) {
  const ctx = surface(64);
  if ("filter" in ctx) ctx.filter = "blur(6px)";
  else ctx.globalAlpha = 0.18;
  ctx.drawImage(source, 11, 11, 42, 42);
  if (!("filter" in ctx)) {
    for (const [x, y] of [
      [8, 8],
      [14, 14],
      [8, 14],
      [14, 8],
    ])
      ctx.drawImage(source, x, y, 42, 42);
  }
  return 'url("' + ctx.canvas.toDataURL() + '")';
}

function grain() {
  const ctx = surface(96);
  const image = ctx.createImageData(96, 96);
  let seed = 149;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = seed >>> 24;
    image.data[i + 3] = 6;
  }
  ctx.putImageData(image, 0, 0);
  return 'url("' + ctx.canvas.toDataURL() + '")';
}

export function createAmbient(aura, deck) {
  const [base, top] = aura.querySelectorAll("canvas");
  const bottom = base.getContext("2d"),
    front = top.getContext("2d");
  const initial = field(fallback);
  bottom.drawImage(initial, 0, 0);
  let current = "",
    serial = 0,
    fade,
    deckFade,
    active = false,
    texture;
  const cache = new Map();
  const encoded = new WeakMap();
  function show(sample, animate) {
    // Flatten the in-flight blend on rapid skips so the next fade begins
    // exactly where the last one left off. Never retain more than two layers.
    if (fade) {
      bottom.globalAlpha = Number(getComputedStyle(top).opacity);
      bottom.drawImage(top, 0, 0);
      bottom.globalAlpha = 1;
      fade.cancel();
      deckFade?.cancel();
      fade = null;
    }
    const wash = sample?.wash || initial;
    const prior = deck.style.getPropertyValue("--wash");
    if (!encoded.has(wash))
      encoded.set(wash, 'url("' + wash.toDataURL("image/jpeg", 0.94) + '")');
    const next = encoded.get(wash);
    deck.style.setProperty("--previous-wash", prior || next);
    deck.style.setProperty("--wash", next);
    document.body.style.setProperty("--static-wash", next);
    document.body.style.setProperty("--cover-glow", sample?.glow || "none");
    const palette = sample?.palette || fallback;
    if (window.LumaGlasmio) aura.glassCover = sample?.thumbnail || "";
    aura.dataset.palette = palette.join(" ");
    palette.forEach((v, i) => document.body.style.setProperty("--tone" + i, v));
    aura.dispatchEvent(new CustomEvent("palette", { detail: wash }));
    if (!animate || !top.animate || document.hidden) {
      bottom.drawImage(wash, 0, 0);
      deck.style.setProperty("--previous-wash", next);
      return;
    }
    front.drawImage(wash, 0, 0);
    const move = top.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 520,
      easing: "ease-in-out",
      fill: "forwards",
    });
    fade = move;
    // A WebView without pseudo-element support would fade the controls too.
    deckFade = null;
    if (
      !deck.hidden &&
      globalThis.KeyframeEffect &&
      "pseudoElement" in KeyframeEffect.prototype
    ) {
      deckFade = deck.animate([{ opacity: 0 }, { opacity: 1 }], {
        pseudoElement: "::after",
        duration: 520,
        easing: "ease-in-out",
      });
    }
    move.onfinish = () => {
      if (fade !== move) return;
      bottom.drawImage(wash, 0, 0);
      move.cancel();
      fade = null;
      deck.style.setProperty("--previous-wash", next);
      deckFade?.cancel();
    };
  }
  return async function ambient({ key, load, enabled, animate }) {
    if (!enabled) {
      if (active) {
        serial++;
        current = "";
        active = false;
        show(null, false);
        deck.style.removeProperty("--wash");
        deck.style.removeProperty("--previous-wash");
        document.body.style.removeProperty("--grain");
        document.body.style.removeProperty("--static-wash");
        document.body.style.removeProperty("--cover-glow");
        cache.clear();
      }
      return;
    }
    texture ||= grain();
    if (!active) document.body.style.setProperty("--grain", texture);
    if (!active) show(null, false);
    active = true;
    if (key === current) {
      if (!animate) fade?.finish();
      return;
    }
    const ticket = ++serial;
    current = key;
    if (!key) return show(null, animate);
    const old = cache.get(key);
    if (old) return show(old, animate);
    let url;
    try {
      const blob = await load();
      if (ticket !== serial) return;
      if (!blob) return show(null, animate);
      const image = new Image();
      image.decoding = "async";
      image.src = url = URL.createObjectURL(blob);
      await image.decode();
      if (ticket !== serial) return;
      const ctx = surface(48);
      ctx.drawImage(image, 0, 0, 48, 48);
      const palette = dominantColors(ctx.getImageData(0, 0, 48, 48).data);
      const sample = { palette, wash: field(palette), glow: glow(ctx.canvas) };
      // Only the Android renderer needs a tiny artwork sample. The original
      // full-size image, URLs, tags and file paths never cross this bridge.
      if (window.LumaGlasmio) {
        const thumb = surface(128);
        thumb.drawImage(image, 0, 0, 128, 128);
        sample.thumbnail = thumb.canvas.toDataURL("image/jpeg", .78).split(",")[1];
      }
      if (cache.size >= 4) cache.delete(cache.keys().next().value);
      cache.set(key, sample);
      show(sample, animate);
    } catch {
      if (ticket === serial) show(null, animate);
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  };
}
