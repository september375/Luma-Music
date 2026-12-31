import { installDock } from "./dock.js";
import {
  presets,
  month,
  summary,
  record,
  recommendations,
  receive,
  handoff,
} from "./listening.js";
import { call } from "./platform.js";
import { listen } from "@tauri-apps/api/event";
import fontLicense from "luma-font-license";
import iconsLicense from "../docs/Material-Icons-LICENSE.txt";
import { menuMotion, reveal } from "./motion.js";
import { rounded } from "./glyphs.js";
import { syncAndroidSeek } from "./android-glass.js";
import { installSpatial, swapResults, withMotion } from "./spatial.js";
import { syncGlass } from "./glass.js";
import { createAmbient } from "./ambient.js";
import {
  remember,
  mixResults,
  parseSpotify,
  googlePage,
  playlistId,
  matchSong,
} from "./collections.js";
import {
  artSources,
  downloadAudio,
  browseMusic,
  isMusicId,
  isLegacy,
} from "./innertube.js";
import { rank, normalize } from "./search.js";
import { onBackButtonPress, exit } from "@tauri-apps/api/app";
import {
  FastForward,
  Rewind,
  Radio,
  Star,
  House,
  Compass,
  Search,
  Library,
  Disc3,
  Mic2,
  ListMusic,
  Heart,
  History,
  ListEnd,
  Settings,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Shuffle,
  Volume2,
  Plus,
  PanelLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Maximize2,
  Minimize2,
  Ellipsis,
  Square,
  Music2,
  FileAudio,
  Trash2,
  ArrowUp,
  ArrowDown,
  ImagePlus,
  Import,
  Download,
  Pencil,
  AudioLines,
  Check,
  X,
  GripVertical,
  Expand,
  SlidersHorizontal,
  FolderPlus,
} from "lucide";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import {
  native,
  load,
  persist,
  cover,
  masterCover,
  song,
  media,
  pick,
  exportList,
} from "./platform.js";
import { clock, move, lrc, wordTimes, shuffle, playlist } from "./model.js";
import { Player } from "./audio.js";
const $ = (x) => document.querySelector(x),
  all = (x) => [...document.querySelectorAll(x)];
const article = $("article"),
  search = $("#search"),
  dialog = $("dialog");
const enterMenu = menuMotion(
  dialog,
  () =>
    s.pref.fast ||
    s.pref.battery ||
    matchMedia("(prefers-reduced-motion:reduce)").matches
      ? 0
      : motionTime(3),
  syncGlass,
);
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const iconCache = new Map();
function icon(i) {
  if (!iconCache.has(i))
    iconCache.set(
      i,
      rounded.has(i)
        ? '<svg class="material" viewBox="0 0 24 24" aria-hidden="true">' +
            rounded.get(i) +
            "</svg>"
        : svgMarkup(i),
    );
  return iconCache.get(i);
}
const svgMarkup = (i) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  i
    .map(
      ([tag, attrs]) =>
        "<" +
        tag +
        " " +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + v + '"')
          .join(" ") +
        "/>",
    )
    .join("") +
  "</svg>";
const btn = (a, i, l, text = "", cl = "") =>
  `<button data-do="${esc(a)}" class="${cl}" aria-label="${esc(l)}" title="${esc(l)}">${i ? icon(i) : ""}${esc(text)}</button>`;
const pill = (a, i, l, cl = "") => btn(a, i, l, l, "pill " + cl);
const pages = [
  "Home",
  "Discover",
  "Search",
  "Library",
  "Albums",
  "Artists",
  "Playlists",
  "Liked Songs",
  "Recently Played",
  "Playback Queue",
  "Settings",
  "Listening room",
];
const symbols = [
  House,
  Compass,
  Search,
  Library,
  Disc3,
  Mic2,
  ListMusic,
  Heart,
  History,
  ListEnd,
  Settings,
  AudioLines,
];
// WebView2 reports coarse hardware hints. Use these only for the first
// default; explicit choices in the saved library always win.
const onWindows = /Windows NT/i.test(navigator.userAgent);
const lightDefault =
  onWindows &&
  ((navigator.deviceMemory || 8) <= 4 ||
    (navigator.hardwareConcurrency || 8) <= 4);
const pcLight = () => onWindows && s.pref.pcLight;
const defaults = () => ({
  pcLight: lightDefault,
  reduceTransparency: false,
  nativeTabs: true,
  theme: "Glass",
  oled: false,
  reflect: 35,
  font: "",
  bg: "",
  animate: false,
  lockLyrics: false,
  shake: false,
  headphones: false,
  reverseKeys: false,
  material: false,
  battery: false,
  rail: false,
  auto: true,
  accent: "#ff7085",
  glass: 65,
  blur: 28,
  motion: 100,
  scale: 100,
  fast: false,
  compact: false,
  collapsed: false,
  eq: Array(10).fill(0),
  canvas22: true,
  lyricFont: "",
  lyricSize: 32,
  lyricAlign: "left",
  lyricShift: 0,
  fade: 0,
  radio: false,
  visual: true,
  autoLyrics: true,
  discord: false,
  client: "",
  updates: true,
});
let s = {
  book: {},
  follows: [],
  tracks: [],
  lists: [],
  queue: [],
  likes: [],
  recent: [],
  pref: defaults(),
  volume: 0.75,
  time: 0,
  repeat: 0,
  random: false,
};
let saveTimer,
  notice,
  readonly = false,
  chain = Promise.resolve();
function toast(t) {
  $("output").textContent = String(t);
  $("output").className = "show";
  clearTimeout(notice);
  notice = setTimeout(() => ($("output").className = ""), 4400);
}
function referencedIds() {
  return new Set([
    s.id,
    ...s.queue,
    ...s.recent,
    ...(s.clips || []).map((v) => v.id),
    ...Object.values(s.book).flatMap((bucket) => Object.keys(bucket)),
    ...s.likes,
    ...s.lists.flatMap((p) => p.ids),
    ...Object.values(s.versions || {})
      .flat()
      .flatMap((p) => p.ids),
  ]);
}
function saveNow() {
  if (!readonly) snapshots();
  clearTimeout(saveTimer);
  if (readonly) return;
  savePosition();
  const keep = referencedIds();
  s.searchHistory = [...recentQueries];
  s.online = ids([...keep].filter(isMusicId));
  const data = JSON.stringify(s);
  chain = chain
    .then(() => persist(data))
    .then(
      () => true,
      (err) => {
        toast(err);
        return false;
      },
    );
  return chain;
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 160);
}
let rowLimit = 80;
let view = "Home",
  arg = "",
  mode = "Music",
  musicRequest,
  releases = [],
  remote = [],
  next = "",
  busy = false,
  problem = "",
  generation = 0,
  debounce,
  filter = "",
  mini = false,
  prior,
  historyStack = [],
  collection = [],
  local = new Map(),
  activeLine = -1;
const player = new Player(
  s,
  () => {
    save();
    bar();
    theme();
    // Play/pause should not rebuild hundreds of lines or recenter a manual scroll.
    if (
      view === "Lyrics" &&
      renderedLyrics === player.current &&
      renderedLyrics
    ) {
      const button = $('.lyric-tools [data-do="toggle"]');
      if (button) button.innerHTML = icon(player.playing ? Pause : Play);
      syncLyricArt();
      lyricClock();
    } else if (["Recently Played", "Lyrics", "Playback Queue"].includes(view))
      draw();
    else highlight();
  },
  tick,
  toast,
  (id) => local.get(id),
  (id, percent) => {
    if (percent !== undefined) return;
    for (const row of all(
      ".row.buffering,.home-song.buffering,.speed25 button.buffering",
    )) {
      row.classList.remove("buffering");
      row.removeAttribute("aria-busy");
    }
    if (!id) return;
    for (const row of all(".row,.home-song,.speed25 button")) {
      if (row.dataset.id === id) {
        row.classList.add("buffering");
        row.setAttribute("aria-busy", "true");
      }
    }
  },
);
const byId = (id) => local.get(id),
  ids = (arr) => arr.map(byId).filter(Boolean),
  list = () => s.lists.find((p) => p.id === arg);
const constrained =
  (navigator.deviceMemory || 8) <= 4 || /Android/i.test(navigator.userAgent);
const mobile = () =>
  matchMedia("(max-width: 760px), (pointer:coarse) and (max-height:520px)")
    .matches;
const ambient = createAmbient($("#aura"), $("#deck"));
const reduceGlass = matchMedia("(prefers-reduced-transparency: reduce)");
const canBlur =
  CSS.supports("backdrop-filter", "blur(1px)") ||
  CSS.supports("-webkit-backdrop-filter", "blur(1px)");
function staticGlass() {
  const p = s.pref;
  return (
    pcLight() ||
    p.reduceTransparency ||
    p.oled ||
    p.fast ||
    p.battery ||
    !canBlur ||
    reduceGlass.matches
  );
}
reduceGlass.addEventListener?.("change", () => {
  theme();
  syncGlass();
});

async function sampleCover(id, url) {
  if (id) {
    const localCover = (await media(id + ":144")) || (await media(id + ":640"));
    if (localCover) return localCover;
  }
  if (!url) return;
  // The native command is a size-limited image request, separate from audio.
  if (native) {
    const data = await call("cover_sample", { url });
    return new Blob([Array.isArray(data) ? Uint8Array.from(data) : data]);
  }
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (response.ok) return response.blob();
}
function ambience() {
  const t = player.current;
  const p = s.pref;
  const useArt = t && p.auto && p.theme === "Glass" && !p.oled;
  const cached = useArt && isMusicId(t.id) ? songCopy(t) : null;
  const id =
    useArt &&
    (t.custom || (cached?.downloaded && cached.id) || (t.color && t.id));
  const url =
    useArt &&
    !t.custom &&
    (artSources({ art: t.art || t.cover }, 144)[0] || "");
  return ambient({
    enabled: p.theme === "Glass" && !p.oled,
    key: id || url ? JSON.stringify([t.id, id, url, t.color]) : "",
    animate:
      !!p.motion &&
      !staticGlass() &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches,
    load: () => sampleCover(id, url),
  });
}
function theme() {
  document.body.classList.toggle("dock23", s.dock23 !== false);
  ambience().catch(() => {});
  const p = s.pref,
    b = document.body,
    r = b.style;
  b.dataset.theme = p.theme;
  b.classList.toggle("pcLight", pcLight());
  b.classList.toggle("leanGlass", staticGlass());
  b.classList.toggle(
    "solidGlass",
    !!(
      p.reduceTransparency ||
      reduceGlass.matches ||
      p.fast ||
      p.battery ||
      p.oled
    ),
  );
  b.classList.toggle("webDock", p.nativeTabs === false);
  b.classList.toggle("quiet", p.fast || p.battery || !p.motion);
  r.setProperty(
    "--tap",
    Math.min(pcLight() ? 90 : 165, p.motion * 1.24) + "ms",
  );
  applyStyle(p);
  for (const k of ["fast", "compact", "collapsed"])
    b.classList.toggle(k, !!p[k]);
  b.classList.toggle("mini", mini);
  r.setProperty("--accent", (p.auto && player.current?.color) || p.accent);
  r.setProperty("--glass", p.glass / 100);
  r.setProperty("--glass-radius", p.blur + "px");
  r.setProperty("--blur", p.fast ? "0px" : p.blur * 0.5 + "px");
  r.setProperty(
    "--cover-fade",
    p.fast || p.battery ? "0ms" : Math.min(320, p.motion * 2) + "ms",
  );
  r.setProperty("--speed", motionTime(2.5) + "ms");
  document.documentElement.style.fontSize = p.scale * 0.15 + "px";
}
let dock;
const tabs24 = [0, 1, 3, 10, 2];
function deckTrack() {
  return player.current || byId(s.queue[0]) || s.tracks[0];
}
function navigation() {
  const at = pages.indexOf(view);
  const existing = $(".links");
  const link = (i) =>
    btn("nav:" + i, symbols[i], pages[i], pages[i], i === at ? "selected" : "");
  if (!existing) {
    $("aside").innerHTML =
      `<div class="brand"><img src="logo.svg"><strong>Luma Music</strong>${btn("collapse", PanelLeft, "Toggle sidebar")}</div><div class="links" style="--at:${at};--show:${at < 0 ? 0 : 1}">${pages.map((_, i) => link(i)).join("")}</div>`;
    $("nav").innerHTML =
      '<span class="lens" aria-hidden="true"></span>' +
      tabs24.map(link).join("");
    dock = installDock({
      nav: $("nav"),
      bar: $("footer"),
      sheet: $("#deck"),
      track: deckTrack,
      render: now,
      run,
      motion: () => Math.min(400, motionTime(3.3)),
      refresh() {
        watch($("#deck"));
        syncGlass();
        tick();
        spectrum();
        lyricClock();
      },
    });
  } else {
    existing.style.setProperty("--at", at);
    existing.style.setProperty("--show", at < 0 ? 0 : 1);
    for (const b of all("nav button,.links button"))
      b.classList.toggle("selected", b.dataset.do === "nav:" + at);
  }
  dock.select(tabs24.indexOf(at));
  $("#back").innerHTML = historyStack.length
    ? btn("back", ChevronLeft, "Back")
    : icon(AudioLines);
  $("#add").innerHTML = btn("import", Plus, "Import audio", "", "primary");
}
function motionTime(multiplier = 1) {
  if (s.pref.fast || s.pref.battery) return 0;
  const ms = multiplier * s.pref.motion;
  return pcLight() ? Math.min(ms, 145) : ms;
}
function go(v, a = "", push = true) {
  dock?.close(true);
  theatre(false);
  if (push && (view !== v || arg !== a))
    historyStack.push([view, arg, search.value, mode]);
  if (historyStack.length > 40) historyStack.shift();
  const from = pages.indexOf(view);
  rowLimit = 80;
  if (v === "Discover") pickedSeed = "";
  view = v;
  releases = [];
  arg = a;
  filter = "";
  if (v !== "Search") search.value = "";
  stopQuery();
  searched = false;
  remote = [];
  problem = "";
  busy = v === "Search" && !!phrase() && mode !== "Library";
  next = "";
  article.scrollTop = 0;
  navigation();
  draw();
  // Avoid promoting the entire scrolling page to an animated layer on old GPUs.
  reveal(
    pcLight() ? article.querySelector("h1, .greeting, .lyric-tools") : article,
    motionTime(2.15),
    !push ? "page" : pages.includes(v) ? "page" : "detail",
    !push || pages.indexOf(v) < from ? -1 : 1,
  );
  if (v === "Search" && !phrase()) search.focus();
  if (
    v === "Discover" ||
    v === "Artist" ||
    v === "Release" ||
    v === "Discography" ||
    v === "Playlist" ||
    (v === "Search" && search.value.trim())
  )
    query();
}
function back() {
  if (document.body.classList.contains("immersive")) return theatre(false);
  if (dialog.open) return dialog.close();
  if (dock?.open) return dock.close();
  const [v, a, q, m] = historyStack.pop() || ["Home", "", "", "Music"];
  mode = m;
  search.value = q;
  go(v, a, false);
}
function art(t, large = false) {
  if (!t) return '<img class="logo" src="logo.svg" alt="">';
  const full = large === "full";
  const size = full ? 2048 : large ? 640 : 0;
  const online =
    isMusicId(t.id) || ["Artist", "Playlist", "Release"].includes(t.kind);
  let attributes = "";
  const cached = online && isMusicId(t.id) && !t.custom && large && songCopy(t);
  const offlineArt = cached?.downloaded && cached.color && cached.id;
  if (!t.custom && online && !offlineArt) {
    const [first, ...fallback] = artSources(t, size);
    if (first)
      attributes =
        'data-cover="' +
        esc(first) +
        '" data-backups="' +
        esc(JSON.stringify(fallback)) +
        '" referrerpolicy="no-referrer"';
  } else {
    const id = t.custom || offlineArt || (t.color && t.id);
    if (id)
      attributes =
        'data-key="' +
        esc(id) +
        ":" +
        (full ? "full" : large ? 640 : 144) +
        '"';
  }
  const hue = [...String(t.title || t.name)].reduce(
    (h, c) => (h * 19 + c.charCodeAt(0)) % 360,
    13,
  );
  return (
    '<span class="art" style="--h:' +
    hue +
    '">' +
    icon(t.name ? ListMusic : Music2) +
    (attributes
      ? '<img alt="" decoding="async" ' +
        attributes +
        (full ? ' fetchpriority="high"' : "") +
        ">"
      : "") +
    "</span>"
  );
}

function onlineArt(img) {
  const backup = JSON.parse(img.dataset.backups || "[]");
  const next = () => {
    if (!img.isConnected || !img.dataset.visible) return;
    if (backup.length) img.src = backup.shift();
    else {
      img.removeAttribute("src");
      img.onload = img.onerror = null;
    }
  };
  img.onerror = next;
  img.onload = () => {
    if (img.naturalWidth <= 120 && backup.length) next();
    else img.onload = img.onerror = null;
  };
  img.src = img.dataset.cover;
}

// Keep a stable image element while the lyric lines or play state repaint.
let lyricArtKey = "";
function syncLyricArt() {
  const t =
    view === "Lyrics" &&
    (window.LumaAudio || /Android/i.test(navigator.userAgent))
      ? player.current
      : null;
  const key = t
    ? JSON.stringify([t.id, t.custom, t.color, t.art, t.cover])
    : "";
  if (key === lyricArtKey) return;
  lyricArtKey = key;
  const layer = $("#lyricBackdrop");
  layer.replaceChildren();
  layer.classList.remove("ready");
  document.body.classList.remove("artLyrics");
  if (!t) return;
  layer.innerHTML = art(t, "full");
  const img = layer.querySelector("img");
  if (!img) return layer.replaceChildren();
  img.addEventListener("load", () => {
    if (!img.isConnected || key !== lyricArtKey || !img.naturalWidth) return;
    layer.classList.add("ready");
    document.body.classList.add("artLyrics");
  });
  watch(layer);
}
const urls = new Map(),
  waiting = new Set(),
  observed = new Set();
let loads = 0;
function drain() {
  while (loads < (s.pref.fast || constrained ? 2 : 3) && waiting.size) {
    const img = waiting.values().next().value;
    waiting.delete(img);
    if (!img.isConnected) continue;
    loads++;
    loadArt(img).finally(() => {
      loads--;
      drain();
    });
  }
}
function trimArt(limit) {
  while (urls.size > limit) {
    const first = urls.keys().next().value;
    const task = urls.get(first);
    urls.delete(first);
    task
      .then((u) => {
        if (u.startsWith("blob:")) URL.revokeObjectURL(u);
      })
      .catch(() => {});
  }
}
async function loadArt(img) {
  const k = img.dataset.key;
  try {
    let task = urls.get(k);
    if (task) urls.delete(k);
    else {
      const id = k.slice(0, -5);
      task = (k.endsWith(":full") ? masterCover(id, byId(id)) : media(k)).then(
        (b) => (b ? URL.createObjectURL(b) : ""),
      );
    }
    urls.set(k, task);
    if (k.endsWith(":full")) {
      const masters = [...urls.keys()].filter((key) => key.endsWith(":full"));
      for (const old of masters.slice(0, -2)) {
        urls
          .get(old)
          .then((u) => {
            if (u) URL.revokeObjectURL(u);
          })
          .catch(() => {});
        urls.delete(old);
      }
    }
    trimArt(s.pref.fast ? 10 : constrained ? 15 : 24);
    const u = await task;
    if (img.isConnected && img.dataset.key === k && img.dataset.visible && u) {
      if (k.endsWith(":full"))
        img.onerror = () => {
          img.onerror = null;
          img.dataset.key = k.slice(0, -5) + ":640";
          waiting.add(img);
          drain();
        };
      img.src = u;
    }
  } catch {
    urls.delete(k);
  }
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const img = e.target;
      if (document.hidden && pcLight()) continue;
      if (!img.isConnected || document.hidden || !e.isIntersecting) {
        waiting.delete(img);
        delete img.dataset.visible;
        img.removeAttribute("src");
      } else if (!img.hasAttribute("src")) {
        img.dataset.visible = "1";
        if (img.dataset.cover) {
          onlineArt(img);
          continue;
        }
        waiting.add(img);
      }
    }
    drain();
  },
  { rootMargin: constrained ? "100px" : "180px" },
);
function watch(root = article) {
  for (const img of observed)
    if (!img.isConnected) {
      observer.unobserve(img);
      observed.delete(img);
      waiting.delete(img);
    }
  for (const img of root.querySelectorAll("img[data-key], img[data-cover]"))
    if (!observed.has(img)) {
      img.decoding = "async";
      observed.add(img);
      observer.observe(img);
    }
}
function label(t) {
  return `<span class="label"><b>${esc(t.title || t.name)}</b><small>${esc(t.artist || t.description || "")}</small></span>`;
}
function card(t, a) {
  return `<button class="card" data-do="${esc(a)}">${art(t, true)}${label(t)}</button>`;
}
function grid(items) {
  return '<div class="grid">' + items.join("") + "</div>";
}
function empty(head, msg, action = "") {
  return `<section class="empty">${icon(AudioLines)}<h2>${esc(head)}</h2><p>${esc(msg)}</p>${action}</section>`;
}
const add = pill("import", Plus, "Import music", "primary");
function rows(tracks, order = false, first = 0) {
  collection = tracks.map((t) => t.id);
  return (
    tracks
      .slice(first, rowLimit)
      .map(
        (t, i) =>
          `<div class="row" data-id="${t.id}" ${order ? 'draggable="true" data-index="' + i + '"' : ""}>${order ? icon(GripVertical) : ""}<button data-do="track:${t.id}">${art(t)}${label(t)}</button>${order ? btn("up:" + i, ArrowUp, "Move up") + btn("down:" + i, ArrowDown, "Move down") : ""}<small>${clock(t.duration)}</small>${btn("menu:" + t.id, Ellipsis, "Track options")}</div>`,
      )
      .join("") +
    (tracks.length > rowLimit
      ? pill("expand", ChevronDown, "Show more songs")
      : "")
  );
}
const moods = [
  ["Late night", "Dream pop", "#28124b", "#d64e97", "#ffca92"],
  ["Slow mornings", "Acoustic soul", "#b0473e", "#ffb563", "#fff4c6"],
  ["Deep focus", "Ambient electronic", "#0b3650", "#4abdae", "#caf8f1"],
  ["Off the grid", "Indie rock", "#372351", "#8678d6", "#ffbeb1"],
  ["Golden hour", "Mellow R&B", "#79224c", "#fd7050", "#ffde85"],
  ["City lights", "Synthwave", "#141e60", "#395ce5", "#b8eaff"],
  ["On repeat", "Dance pop", "#6c1658", "#eb4980", "#ffe2ee"],
  ["Open roads", "Alternative rock", "#164342", "#8bc180", "#ffed9b"],
];
// The small landscapes are drawn locally. No image requests on first paint.
function sleeve([title, genre, top, bottom, sun], i) {
  let layers = "";
  for (let n = 0; n < 4; n++) {
    let d = "M0 160";
    for (let x = 0; x <= 300; x += 5) {
      const y =
        88 +
        15 * n +
        18 * Math.sin(x * 0.018 + n + i * 2) +
        9 * Math.sin(x * 0.043 + i * 4 + n) +
        3 * Math.cos(x * 0.13 + n + i);
      d += "L" + x + " " + Math.round(y);
    }
    layers +=
      '<path d="' +
      d +
      'L300 160Z" fill="#0a0c24" opacity="' +
      (0.24 + n * 0.13) +
      '"/>';
  }
  return `<button class="mood" data-do="mood:${i}" style="--sky:${top};--sunset:${bottom}" aria-label="Search ${genre} songs">
 <svg viewBox="0 0 300 160" preserveAspectRatio="none" aria-hidden="true"><circle cx="${205 + (i % 3) * 18}" cy="${50 + (i % 4) * 10}" r="${24 + (i % 3) * 8}" fill="${sun}"/>${layers}</svg>
 <small>${esc(genre)}</small><b>${esc(title)}</b>${icon(ChevronRight)}</button>`;
}
const landscapes = moods.map(sleeve).join("");
let homeRows = new Map(),
  homeTimer;
function shelf(key, title, content) {
  return `<section class="shelf" data-key-order="${key}" aria-label="${esc(title)}"><div class="shelf-head"><h2>${esc(title)}</h2>${btn("slide:" + key + ":-1", ChevronLeft, "Previous in " + title)}${btn("slide:" + key + ":1", ChevronRight, "Next in " + title)}</div><div class="rail" id="rail-${key}">${content}</div></section>`;
}
function songShelf(key, title, tracks) {
  const items = tracks.filter((t) => t && !isLegacy(t.id)).slice(0, 14);
  if (!items.length) return "";
  homeRows.set(key, items);
  return shelf(
    key,
    title,
    items
      .map(
        (t, i) =>
          `<button class="card home-song" data-id="${esc(t.id)}" data-do="listen:${key}:${i}">${art(t, true)}<span class="home-play">${icon(Play)}</span>${label(t)}</button>`,
      )
      .join(""),
  );
}
let dialChoice = "For you";
function speedDial(recent, liked) {
  const newSongs = s.tracks.slice(-8).reverse();
  const first = [
    ...new Map(
      [...recent, ...liked, ...newSongs].map((t) => [t.id, t]),
    ).values(),
  ];
  const groups = Object.entries({
    "For you": first,
    Recent: recent,
    Favorites: liked,
    Added: newSongs,
    "Up next": ids(
      s.queue.slice(
        Math.max(0, s.queue.indexOf(s.id) + 1),
        Math.max(0, s.queue.indexOf(s.id) + 1) + 8,
      ),
    ),
  })
    .map(([key, tracks]) => [
      key,
      tracks.filter((t) => !isLegacy(t.id)).slice(0, 8),
    ])
    .filter(([, tracks]) => tracks.length);
  if (!groups.length) return "";
  const [choice, songs] =
    groups.find(([key]) => key === dialChoice) || groups[0];
  homeRows.set("dial", songs);
  return (
    '<section class="quick25"><div class="chips25" aria-label="Speed dial filters">' +
    groups
      .map(
        ([name]) =>
          '<button data-do="dial:' +
          name +
          '" aria-pressed="' +
          (choice === name) +
          '">' +
          name +
          "</button>",
      )
      .join("") +
    '</div><h2>Speed dial</h2><div class="speed25">' +
    songs
      .map(
        (t, i) =>
          '<button data-do="listen:dial:' +
          i +
          '" data-id="' +
          esc(t.id) +
          '">' +
          art(t) +
          label(t) +
          "</button>",
      )
      .join("") +
    "</div></section>"
  );
}
// The full-width layout has a separate listening surface. Reuse the existing
// track resolver and controls so the artwork never starts a second player.
function focusCard() {
  const t = deckTrack();
  if (!t || isLegacy(t.id)) return "";
  const stack = ids(
    s.queue.slice(
      Math.max(0, s.queue.indexOf(t.id) + 1),
      Math.max(0, s.queue.indexOf(t.id) + 1) + 2,
    ),
  ).filter((x) => x.id !== t.id);
  const active = player.current?.id === t.id || s.id === t.id;
  return `<button class="focus26" data-do="${active ? "now" : "play:" + esc(t.id)}">
    <span class="stack26">${stack
      .reverse()
      .map((x) => art(x))
      .join("")}${art(t, true)}</span>
    <span class="focus-text"><small>${active ? (player.playing ? "Now playing" : "Continue listening") : "From your library"}</small>
    ${label(t)}<span class="focus-go">${icon(active ? Expand : Play)}${active ? "Open player" : "Play song"}</span></span>
  </button>`;
}
function home() {
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const recent = ids(s.recent.slice(0, 14)),
    loved = ids(s.likes.slice(-14).reverse());
  const start = Math.max(0, s.queue.indexOf(s.id) + 1);
  const playlists = s.lists.slice(0, 12).map((t) => card(t, "list:" + t.id));
  const spotlight = recent.find((t) => !isLegacy(t.id)) || s.tracks[0];
  const feature24 =
    spotlight && recent.length + s.tracks.length < 4
      ? `<button class="spotlight" data-do="play:${esc(spotlight.id)}">
  ${art(spotlight, "full")}<span class="spot-copy"><small>${recent[0] ? "Listen again" : "From your library"}</small>${label(spotlight)}</span><span class="spot-play">${icon(Play)}</span></button>`
      : "";
  return `<div class="home-view"><div class="hero greeting"><h1><img class="mark25" alt="" src="logo.svg">${greeting}</h1><div>${btn("import", Plus, "Import music", "Import", "pill")}${btn("nav:1", Compass, "Discover", "Discover", "pill")}</div></div>
 ${(s.pins || []).length ? '<div class="actions">' + s.pins.map((v, i) => pill("xPinOpen:" + i, v.kind == "artist" ? Mic2 : Disc3, v.name)).join("") + "</div>" : ""}
 ${feature24}
 ${s.pref.theme === "Glass" ? pulseHome() + '<div class="stage26">' + focusCard() + speedDial(recent, loved) + "</div>" : speedDial(recent, loved) + pulseHome()}
 ${songShelf("recent", "Recently played", recent.length === 1 && s.tracks.length > 1 ? [] : recent)}
 ${recent.length < 2 ? songShelf("fresh", "Recently added", s.tracks.slice(-14).reverse()) : ""}
 ${shelf("moods", "Mixes by mood", landscapes)}
 ${songShelf("liked", "Your favorites", loved)}
 ${playlists.length ? shelf("lists", "Your playlists", playlists.join("")) : ""}
 ${recent.length >= 2 ? songShelf("new", "Recently added", s.tracks.slice(-14).reverse()) : ""}
 ${songShelf("next", "Up next", ids(s.queue.slice(start, start + 14)))}
 <div id="home-picks"></div>
 ${!recent.length && !s.tracks.length ? "<h2>Quick access</h2>" + shortcuts([3, 6, 7]) : ""}</div>`;
}
async function fillHome(box) {
  if (
    !box?.isConnected ||
    document.hidden ||
    !native ||
    mode === "Library" ||
    navigator.onLine === false ||
    player.pending
  )
    return;
  const seeds = discoverySeeds().slice(0, 2);
  if (!seeds.length && s.tracks.length) return;
  const terms = seeds.length
    ? seeds
    : ["Indie & alternative", "Chill electronic"];
  const seen = new Set(s.recent.slice(0, 14));
  const controller = (musicRequest = new AbortController());
  for (const [i, q] of terms.entries()) {
    if (
      !box.isConnected ||
      controller.signal.aborted ||
      player.pending ||
      document.hidden
    )
      return;
    const params = { mode: "Music", q, page: "" },
      key = JSON.stringify(params);
    let cached = pagesCache.get(key);
    try {
      if (!cached || cached.expires <= Date.now()) {
        if (s.pref.fast) continue;
        const data = await browseMusic(params, controller);
        if (!box.isConnected || controller.signal.aborted) return;
        cachePage(key, data);
        cached = pagesCache.get(key);
      }
      const songs = [];
      for (const t of cached.data.items) {
        if (t.kind !== "Music" || !isMusicId(t.id) || seen.has(t.id)) continue;
        seen.add(t.id);
        songs.push(t);
        if (songs.length === 12) break;
      }
      const markup = songShelf(
        "picks" + i,
        seeds.length ? "Inspired by " + q : q,
        songs,
      );
      if (markup) {
        box.insertAdjacentHTML("beforeend", markup);
        watch(box);
        highlight();
      }
    } catch {
      /* Home remains usable with just the local library. */
    }
  }
}
function shortcuts(indices) {
  return (
    '<div class="shortcuts">' +
    indices.map((i) => pill("nav:" + i, symbols[i], pages[i])).join("") +
    "</div>"
  );
}
function groups(key) {
  const map = new Map();
  for (const t of s.tracks) {
    const k = t[key];
    if (!map.has(k) || !map.get(k).color) map.set(k, t);
  }
  return grid(
    [...map].map(([title, t]) =>
      card(
        { ...t, title, artist: key === "album" ? t.artist : "" },
        key + ":" + title,
      ),
    ),
  );
}
function localPage() {
  if (view === "Playlists")
    return (
      '<div class="actions">' +
      pill("new", Plus, "Create playlist", "primary") +
      pill("bring", Import, "Import playlists") +
      pill("m3u", Import, "Import M3U") +
      feature("Vault", "Vault") +
      folderTools() +
      "</div>" +
      grid(
        s.lists
          .filter((v) => !folder || v.folder === folder)
          .map((p) =>
            card(
              {
                ...p,
                description:
                  p.description ||
                  p.ids.length + (p.ids.length === 1 ? " track" : " tracks"),
              },
              "list:" + p.id,
            ),
          ),
      )
    );
  let head = view === "Library" ? shortcuts([6, 5, 4, 7, 8, 9]) : "";
  const savedLists =
    view === "Library" && s.lists.length
      ? shelf(
          "library-lists",
          "Playlists",
          s.lists
            .slice(0, 12)
            .map((p) =>
              card(
                {
                  ...p,
                  description:
                    p.description ||
                    p.ids.length + (p.ids.length === 1 ? " track" : " tracks"),
                },
                "list:" + p.id,
              ),
            )
            .join(""),
        )
      : "";
  if (view === "Mix") {
    const p = list();
    if (!p)
      return empty(
        "Playlist removed",
        "Return to Playlists.",
        pill("nav:6", ListMusic, "Playlists"),
      );
    head = `<div class="mix">${art(p, true)}<div><p>${esc(p.description)}</p><div class="actions">${pill("xTools", SlidersHorizontal, "Manage") + pill("edit", Pencil, "Edit") + pill("append", Plus, "Add songs") + btn("export", Download, "Export M3U8") + btn("delete", Trash2, "Delete playlist")}</div></div></div><input id="filter" placeholder="Search this playlist" value="${esc(filter)}">`;
  }
  if (
    !s.tracks.length &&
    !["Mix", "Liked Songs", "Recently Played", "Playback Queue"].includes(view)
  )
    return (
      head +
      savedLists +
      empty(
        "Start your library",
        "Choose audio from this device. Your files stay local.",
        add,
      )
    );
  if (view === "Artists" || view === "Albums")
    return groups(view === "Albums" ? "album" : "artist");
  const tracks =
    view === "Mix"
      ? filter.trim()
        ? rank(ids(list().ids), filter)
        : ids(list().ids)
      : view === "Liked Songs"
        ? ids(s.likes)
        : view === "Recently Played"
          ? ids(s.recent)
          : view === "Playback Queue"
            ? ids(s.queue)
            : view === "album" || view === "artist"
              ? s.tracks
                  .filter((t) => t[view] === arg)
                  .sort((a, b) => a.number - b.number)
              : s.tracks;
  if (view === "Mix")
    return head + '<div id="playlist-results">' + trackTable(tracks) + "</div>";
  if (tracks.length && (view === "artist" || view === "album")) {
    const t = tracks.find((v) => v.color || v.art) || tracks[0];
    head =
      view === "artist"
        ? portrait(art(t, "full"), arg)
        : albumIntro(
            t,
            arg,
            t.artist,
            tracks.length + (tracks.length === 1 ? " track" : " tracks"),
          );
    const tools =
      view === "artist"
        ? btn(
            "followArtist",
            Star,
            s.follows.includes(arg) ? "Unfollow artist" : "Follow artist",
            "",
            s.follows.includes(arg) ? "chosen" : "",
          )
        : btn("artist:" + t.artist, Mic2, "View artist");
    return (
      head +
      playStrip(
        "all",
        "mix",
        tools,
        view === "album" ? "Play album" : "Play all",
      ) +
      "<h2>" +
      (view === "album" ? "Tracks" : "Songs") +
      "</h2>" +
      rows(tracks)
    );
  }
  return head + trackTable(tracks, savedLists);
}
function trackTable(tracks, beforeRows = "") {
  if (!tracks.length) {
    collection = [];
    return empty(
      "No tracks here yet",
      view === "Mix"
        ? "Add music or change your filter."
        : "Choose a song from your library.",
      pill("nav:3", Library, "Library"),
    );
  }
  return (
    (view === "Playback Queue"
      ? '<div class="actions queueTools">'
      : '<div class="actions">') +
    pill("all", Play, "Play all", "primary") +
    pill("mix", Shuffle, "Shuffle") +
    "<small>" +
    tracks.length +
    (tracks.length === 1 ? " track" : " tracks") +
    "</small></div>" +
    beforeRows +
    rows(
      tracks,
      view === "Playback Queue" || (view === "Mix" && !filter.trim()),
    )
  );
}
let typingFrame = 0;
const recentQueries = [],
  pagesCache = new Map();
function phrase() {
  return search.value.trim().replace(/\s+/g, " ");
}
function stopQuery() {
  musicRequest?.abort();
  musicRequest = null;
  clearTimeout(debounce);
  cancelAnimationFrame(typingFrame);
  generation++;
}
function topResult(t, code) {
  return (
    '<h2>Top result</h2><div class="hit25 row" data-id="' +
    esc(t.id) +
    '"><button data-do="' +
    esc(code) +
    '">' +
    art(t) +
    label({
      ...t,
      artist: [t.artist, clock(t.duration)].filter(Boolean).join(" · "),
    }) +
    "</button>" +
    btn("top:" + code, Play, "Play top result", "", "primary") +
    btn("enqueue:" + t.id, ListEnd, "Add top result to queue") +
    btn("menu:" + t.id, Ellipsis, "Track options") +
    "</div>"
  );
}
function searchBody() {
  const q = phrase();
  if (!q)
    return (
      (recentQueries.length
        ? (s.artistHistory?.length
            ? '<h2>Recent artist searches</h2><div class="actions">' +
              s.artistHistory
                .map((v, i) => feature("Artist:" + i, v))
                .join("") +
              "</div>"
            : "") +
          '<h2>Recent searches</h2><div class="recent25">' +
          recentQueries
            .map((text, i) => pill("recent:" + i, History, text))
            .join("") +
          btn("forgetSearch", Trash2, "Clear recent searches") +
          "</div>"
        : "") + shelf("browse", "Browse by mood", landscapes)
    );
  const found = rank(s.tracks, q);
  const norm = normalize(q);
  const mixes = norm
    ? s.lists.filter((p) => normalize(p.name).includes(norm))
    : [];
  let localResults = "";
  if (mixes.length)
    localResults +=
      '<div class="actions">' +
      mixes
        .slice(0, 6)
        .map((p) => pill("list:" + p.id, ListMusic, p.name))
        .join("") +
      "</div>";
  if (found.length) {
    const original = rowLimit;
    if (mode !== "Library") rowLimit = Math.min(4, original);
    const best = mode === "Library" || !native;
    localResults +=
      (best ? topResult(found[0], "track:" + found[0].id) : "") +
      (found.length > Number(best)
        ? "<h2>On this device · " + found.length + "</h2>"
        : "") +
      rows(found, false, Number(best));
    rowLimit = original;
  }
  if (mode === "Library")
    return (
      localResults ||
      empty("No local matches", "Try fewer words or search Music.")
    );
  return (
    localResults + '<section id="remoteResults">' + resultsBody() + "</section>"
  );
}
function online() {
  if (view === "Search")
    return (
      '<div class="actions filters">' +
      ["Music", "Artists", "Albums", "Playlists", "Library"]
        .map((m) => pill("mode:" + m, null, m, mode === m ? "primary" : ""))
        .join("") +
      '</div><section id="matches">' +
      searchBody() +
      "</section>"
    );
  return '<section id="remoteResults">' + resultsBody() + "</section>";
}
let mixIndex = 0,
  pickedSeed = "";
function discoverySeeds() {
  const recentArtists = ids(s.recent)
    .filter((t) => isMusicId(t.id) && !isLegacy(t.id))
    .map((t) => t.artist?.split(",")[0]);
  return [
    ...new Set([...recentQueries, ...recentArtists].filter(Boolean)),
  ].slice(0, 6);
}
function selectedSeeds(seeds) {
  const selected = pickedSeed ? [pickedSeed] : seeds.slice(0, 3);
  if (!pickedSeed && seeds.length > 3)
    selected[2] = seeds[2 + (mixIndex % (seeds.length - 2))];
  return selected;
}
function discoverHeader() {
  const seeds = discoverySeeds();
  if (!seeds.length)
    return empty(
      "What do you like listening to?",
      "Search for a song or artist to start your mix. Your search history is saved on this device.",
      pill("nav:2", Search, "Search music", "primary"),
    );
  const stack = remote
    .slice(0, 3)
    .map((t) => art(t, true))
    .join("");
  return `<div class="for-you"><div><small>MADE FOR YOU</small><h2>${esc(pickedSeed || "Your mix")}</h2>
 <p>${esc(pickedSeed ? "More from your search" : "Inspired by " + selectedSeeds(seeds).join(" · "))}</p>
 <div class="actions">${remote.length ? pill("remote:0", Play, "Play mix", "white") : ""}${btn("remix", Shuffle, "Refresh mix")}</div></div>
 <div class="stack" aria-hidden="true">${stack}</div></div>
 <div class="tastes">${pill("seed:all", null, "For you", !pickedSeed ? "primary" : "")}${seeds.map((term, i) => pill("seed:" + i, null, term, pickedSeed === term ? "primary" : "")).join("")}</div>`;
}
async function discoverPage(gen) {
  const seeds = discoverySeeds();
  if (!seeds.length) return { items: [] };
  if (!seeds.includes(pickedSeed)) pickedSeed = "";
  const selected = selectedSeeds(seeds);
  const controller = (musicRequest = new AbortController());
  const parts = await Promise.allSettled(
    selected.map(async (q) => {
      const params = { mode: "Music", q, page: "" };
      const key = JSON.stringify(params),
        cached = pagesCache.get(key);
      if (cached?.expires > Date.now()) return cached.data;
      const data = await browseMusic(params, controller);
      if (gen === generation) cachePage(key, data);
      return data;
    }),
  );
  const pages = parts
    .filter((r) => r.status === "fulfilled")
    .map((r) => r.value);
  if (!pages.length) throw parts[0].reason;
  return { items: mixResults(pages, s.recent, mixIndex * 3), next: "" };
}
function cachePage(key, data) {
  pagesCache.set(key, { data, expires: Date.now() + 300000 });
  while (pagesCache.size > (s.pref.fast ? 3 : constrained ? 4 : 8))
    pagesCache.delete(pagesCache.keys().next().value);
}

function albumCard(t, action) {
  const sub = [
    t.artist || (view !== "Search" ? arg.title : ""),
    t.type || "Album",
    t.year,
  ]
    .filter(Boolean)
    .join(" · ");
  return card({ ...t, artist: sub }, action);
}
function portrait(image, title) {
  return (
    '<div class="artist23 portrait25">' +
    image +
    "<strong>" +
    esc(title) +
    "</strong></div>"
  );
}
function playStrip(play, shuffle, third, title) {
  return (
    '<div class="strip25">' +
    btn(shuffle, Shuffle, "Shuffle") +
    btn(play, Play, title, "", "primary") +
    third +
    "</div>"
  );
}
function albumIntro(t, title, artist, details) {
  return (
    '<section class="record-head album25">' +
    art(t, "full") +
    "<div><h2>" +
    esc(title) +
    "</h2><strong>" +
    esc(artist) +
    "</strong><p>" +
    esc(details) +
    "</p></div></section>"
  );
}
function collectionHead() {
  if (view === "Discover") return discoverHeader();
  if (view === "Artist") {
    const covers = releases
      .slice(0, 12)
      .map((a, i) => albumCard(a, "release:" + i))
      .join("");
    const portraitTrack =
      arg?.cover || arg?.art ? arg : releases[0] || remote[0] || arg;
    const following = s.follows.includes(arg?.title);
    return (
      portrait(art(portraitTrack, "full"), arg?.title || "Artist") +
      (remote.length
        ? playStrip(
            "remote:0",
            "shuffleRemote",
            btn(
              "followArtist",
              Star,
              following ? "Unfollow artist" : "Follow artist",
              "",
              following ? "chosen" : "",
            ),
            "Play all",
          )
        : "") +
      (covers ? shelf("records", "Albums & singles", covers) : "") +
      '<div class="actions">' +
      pill("discography", Disc3, "All releases") +
      "</div>" +
      (remote.length ? "<h2>Top songs</h2>" : "")
    );
  }
  if (view === "Release") {
    const sub = [
      arg.type || "Album",
      arg.year,
      remote.length
        ? remote.length + (remote.length === 1 ? " song" : " songs")
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      albumIntro(arg, arg.title, arg.artist, sub) +
      (remote.length
        ? playStrip(
            "remote:0",
            "shuffleRemote",
            btn("saveMix", ListMusic, "Save as playlist"),
            "Play album",
          )
        : "")
    );
  }
  if (view === "Search" && remote[0]?.kind === "Music")
    return (
      topResult(remote[0], "remote:0") +
      (remote.length > 1 ? "<h2>More songs</h2>" : "")
    );
  return "<h2>Songs</h2>";
}
function resultsBody() {
  if (view === "Discover" && !discoverySeeds().length) return discoverHeader();
  const music =
    view !== "Discography" && (view !== "Search" || mode === "Music");
  const html = music
    ? collectionHead() +
      (remote.length && ["Playlist", "Artist"].includes(view)
        ? '<div class="actions">' +
          (view === "Playlist"
            ? pill(
                "remote:0",
                Play,
                next ? "Play loaded songs" : "Play all",
                "primary",
              ) + pill("shuffleRemote", Shuffle, "Shuffle")
            : "") +
          pill("saveMix", ListMusic, "Save loaded songs") +
          "</div>"
        : "") +
      remote
        .map((t, i) =>
          view === "Search" && !i && t.kind === "Music"
            ? ""
            : `<div class="row" data-id="${t.id}"><button data-do="remote:${i}">${view === "Release" ? '<span class="track-no">' + esc(t.number || i + 1) + "</span>" : art(t)}${label(t)}</button><small>${clock(t.duration)}</small>${btn("menu:" + t.id, Ellipsis, "Track options")}</div>`,
        )
        .join("")
    : "<h2>" +
      esc(view === "Discography" ? "Discography" : mode) +
      "</h2>" +
      grid(
        remote.map((t, i) =>
          (t.kind === "Release" ? albumCard : card)(t, "remote:" + i),
        ),
      );
  if (problem)
    return (
      html +
      empty(
        view === "Discover"
          ? "Discovery unavailable"
          : "Could not load results",
        problem,
        pill("retry", Compass, "Retry"),
      )
    );
  if (busy)
    return (
      html +
      '<div class="song-loading" role="status" aria-label="Loading ' +
      (music ? "songs" : esc(mode)) +
      '">' +
      [62, 44, 56, 39, 52, 48]
        .map(
          (width) =>
            `<div class="skeleton" aria-hidden="true" style="--length:${width}%"><span>${icon(Music2)}</span><div></div><i></i></div>`,
        )
        .join("") +
      "</div>"
    );
  if (view === "Search" && phrase().length === 1 && !remote.length && !searched)
    return html + "<p>Press Enter to search for one character.</p>";
  return (
    html +
    (next
      ? pill("more", ChevronDown, "Load more")
      : !remote.length && !releases.length
        ? empty("No results", "Try another search or category.")
        : "")
  );
}
function renderRemote() {
  const box = $("#remoteResults");
  if (!box) return;
  const handedOff = swapResults(box, resultsBody());
  if (!handedOff && !busy && remote.length)
    reveal(box, motionTime(1.6), "results");
  highlight();
  watch(box);
}
let searched = false;
function refreshMatches() {
  const box = $("#matches");
  if (!box) return;
  collection = [];
  swapResults(box, searchBody());
  watch(box);
  highlight();
}
function typeSearch(immediate = false) {
  stopQuery();
  remote = [];
  next = "";
  problem = "";
  rowLimit = 80;
  searched = false;
  const q = phrase();
  const onlineNeeded = mode !== "Library" && q && (q.length > 1 || immediate);
  busy = !!onlineNeeded;
  article.scrollTop = 0;
  if (immediate) refreshMatches();
  else typingFrame = requestAnimationFrame(refreshMatches);
  if (onlineNeeded) {
    if (immediate) query();
    else debounce = setTimeout(() => query(), 400);
  }
}
async function query(more = false) {
  const isSearch = view === "Search";
  const q = isSearch ? phrase() : arg?.id || "";
  if (isSearch && (!q || mode === "Library")) return;
  const gen = ++generation;
  const params = {
    mode: view === "Discover" ? "Music" : isSearch ? mode : view,
    q,
    page: more ? next || "" : "",
  };
  const key = JSON.stringify(params);
  const cached = pagesCache.get(key);
  busy = true;
  problem = "";
  searched = true;
  if (!more) {
    remote = [];
    next = "";
  }
  if (!isSearch || more) renderRemote();
  try {
    let data;
    if (view === "Discover") data = await discoverPage(gen);
    else if (cached && cached.expires > Date.now()) data = cached.data;
    else {
      musicRequest = new AbortController();
      data = await browseMusic(params, musicRequest);
      if (gen !== generation) return;
      cachePage(key, data);
    }
    if (gen !== generation) return;
    if (isSearch && !more && data.items.length) {
      if (!privateSession) {
        remember(recentQueries, q);
        if (mode === "Artists") {
          s.artistHistory ??= [];
          remember(s.artistHistory, q);
        }
      }
      save();
    }
    if (view === "Artist" && !more) releases = data.albums || [];
    if (view === "Release" && data.release)
      arg = {
        ...arg,
        ...data.release,
        artist: data.release.artist || arg.artist,
      };
    if (["Music", "Artist", "Playlist", "Release"].includes(params.mode)) {
      // Discard unreferenced results when replacing a search.
      const keep = referencedIds();
      for (const t of remote) keep.add(t.id);
      for (const id of local.keys())
        if (isMusicId(id) && !keep.has(id)) local.delete(id);
      for (const t of data.items) {
        if (!local.has(t.id)) local.set(t.id, t);
        else if (t.albumId && !local.get(t.id).albumId)
          Object.assign(local.get(t.id), {
            albumId: t.albumId,
            album: t.album,
          });
      }
    }
    const previousCount = remote.length;
    const seen = new Set(remote.map((t) => t.id));
    for (const item of data.items)
      if (view === "Release" || !seen.has(item.id)) {
        seen.add(item.id);
        remote.push(item);
      }
    next =
      more &&
      remote.length &&
      data.items.length &&
      remote.length === previousCount
        ? ""
        : data.next;
  } catch (e) {
    if (gen === generation) problem = String(e);
  } finally {
    if (gen === generation) {
      busy = false;
      renderRemote();
    }
  }
}
let sleepUntil = 0,
  sleepJob,
  period = month().slice(0, 4),
  mixTab = "Top",
  lastAudio,
  lastTime = 0,
  lastWall = 0,
  played = 0;
let radioPending = false,
  visualFrame,
  visualDelay,
  discordState = "",
  lastFlush = 0;
function sampling() {
  const a = player.a,
    now = performance.now(),
    time = player.time;
  if (lastAudio !== a) {
    lastAudio = a;
    played = 0;
    lastTime = time;
    lastWall = now;
  }
  const delta = time - lastTime;
  if (
    player.playing &&
    delta > 0 &&
    delta <= Math.min(6, (now - lastWall) / 1000 + 0.45)
  ) {
    const threshold = Math.min(30, (player.current?.duration || 60) / 2);
    if (!privateSession)
      record(
        s.book,
        s.id,
        delta,
        played < threshold && played + delta >= threshold,
      );
    if (!privateSession) record23((s.taste ??= {}), s.id, delta);
    played += delta;
    if (now - lastFlush > 60000) {
      lastFlush = now;
      save();
    }
  }
  lastTime = time;
  lastWall = now;
  if (sleepUntil && Date.now() >= sleepUntil) {
    sleepUntil = 0;
    player.pause();
    player.apply();
    toast("Sleep timer finished");
  }
}
let radioCursor;
async function extendRadio() {
  const seed = player.current,
    token = player.token,
    queue = s.queue;
  if (!s.pref.radio || !seed || radioPending || navigator.onLine === false)
    return false;
  radioPending = true;
  const changed = () =>
    player.token !== token || queue !== s.queue || s.id !== seed.id;
  try {
    const artist = (seed.artist || seed.title).slice(0, 150);
    const fallback = s.recent
      .map(byId)
      .find((t) => t?.artist && t.artist !== artist);
    let q = artist,
      page = radioCursor?.q === q ? radioCursor.page : "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await browseMusic(
        { mode: "Music", q, page },
        new AbortController(),
      );
      if (changed()) return true;
      if (!s.pref.radio) return false;
      const next = player.next(1, true);
      if (next) {
        player.play(next);
        return true;
      }
      const top = summary(s.book, "", byId).artists.slice(0, 10);
      const picks = recommendations(result.items, queue, s.recent).sort(
        (a, b) =>
          Number(top.includes(b.artist)) - Number(top.includes(a.artist)),
      );
      if (picks.length) {
        // Finish the current result page before following its continuation.
        radioCursor = {
          q,
          page: picks.length === 8 ? page : result.next || "",
        };
        for (const t of picks) {
          if (!local.has(t.id)) local.set(t.id, t);
          queue.push(t.id);
        }
        if (queue.length > 200) queue.splice(0, queue.length - 200);
        player.play(picks[0].id);
        return true;
      }
      page = result.next || "";
      if (!page)
        q = (
          attempt === 0 ? fallback?.artist || seed.title : seed.title + " mix"
        ).slice(0, 150);
    }
    radioCursor = null;
    return false;
  } catch {
    radioCursor = null;
    if (!changed()) toast("Radio unavailable. Check your connection.");
    return changed();
  } finally {
    radioPending = false;
  }
}
function studio() {
  const report = summary(s.book, period, byId);
  const tabs = {
    Top: () => report.tracks,
    Following: () =>
      [...local.values()].filter((t) => s.follows.includes(t.artist)),
    Rediscover: () =>
      ids(s.likes.filter((id) => !s.recent.slice(0, 20).includes(id))),
    Offline: () => s.tracks,
  };
  const periods = [
    ...new Set([
      month().slice(0, 4),
      ...Object.keys(s.book).map((k) => k.slice(0, 4)),
      ...Object.keys(s.book).sort().reverse(),
    ]),
  ];
  const list = tabs[mixTab]();
  return `<section class="recap"><small>LUMA WRAPPED · ${esc(period)}</small>
  <h2>${Math.floor(report.seconds / 60).toLocaleString()} min</h2>
  <p>${report.plays} plays · ${report.artists.length} artists</p>
  <strong>${esc(report.artists[0] ? "Top artist · " + report.artists[0] : "Play music to start your recap")}</strong>
  </section><h2>Time Machine</h2><div class="actions">${periods.map((p) => pill("period:" + p, null, p, p === period ? "primary" : "")).join("")}</div>
  <h2>Smart playlists</h2><div class="actions">${Object.keys(tabs)
    .map((k) => pill("smart:" + k, null, k, k === mixTab ? "primary" : ""))
    .join("")}</div>
  ${mixTab === "Following" ? "<p>Saved tracks by artists you follow. Tap an artist to search.</p><div class='actions'>" + s.follows.map((name, i) => pill("findFollow:" + i, Mic2, name)).join("") + "</div>" : ""}
  ${mixTab === "Rediscover" ? "<p>Favourites outside your last 20 songs.</p>" : ""}
  ${mixTab === "Offline" ? pill("import", FileAudio, "Import audio") : ""}
  ${list.length ? trackTable(list) : "<p>No matches yet.</p>"}`;
}
function extras(field) {
  return `<h2>Listening</h2><div class="actions">${pill("studio", History, "Wrapped & smart playlists") + pill("timer", Disc3, "Sleep timer") + pill("connect", AudioLines, "Luma Connect")}</div>
  ${field("radio", "Keep playing with artist radio")}
  ${native ? field("autoLyrics", "Auto-fetch online lyrics from LRCLIB") : ""}
  ${field("visual", "Spectrum on local tracks")}
  ${native && !/Android/i.test(navigator.userAgent) ? field("discord", "Share playback with Discord") + pill("discordId", Settings, "Discord application ID") : ""}
  ${native ? field("updates", "Check for releases automatically") + pill("updates", Download, "Check for updates") : ""}
  <h2>Local equalizer</h2><div class="actions">${Object.entries(presets)
    .map(([k, v]) =>
      pill(
        "preset:" + k,
        null,
        k,
        String(v.flatMap((x) => [x, x])) === String(s.pref.eq) ? "primary" : "",
      ),
    )
    .join("")}</div>`;
}
function setSleep(minutes) {
  if (!minutes) {
    fadeFactor = 1;
    player.apply();
  }
  clearTimeout(sleepJob);
  sleepUntil = minutes ? Date.now() + minutes * 60000 : 0;
  if (minutes)
    sleepJob = setTimeout(
      () => {
        sampling();
      },
      minutes * 60000 + 10,
    );
  if (window.LumaAudio) player.a?.send?.("sleep", { until: sleepUntil });
  toast(minutes ? "Pausing in " + minutes + " minutes" : "Sleep timer off");
}
const pendingLyrics = new WeakMap(),
  lyricError = new WeakMap();
let renderedLyrics,
  karaokeFrame,
  karaokeDelay,
  wordNodes = [],
  activeWords = [],
  wordIndex = -1;
async function fetchLyrics(t = player.current, manual = false) {
  if (!t || !native || !t.artist || !t.title) return;
  if (pendingLyrics.has(t)) return pendingLyrics.get(t);
  if (!manual && (t.lines?.length || lyricError.has(t))) return;
  const before = t.lines;
  lyricError.delete(t);
  const request = call("lyrics_lookup", {
    title: t.title,
    artist: t.artist,
    album: t.album || "",
    duration: Math.round(t.duration || 0),
  })
    .then((raw) => {
      if (t.lines !== before) return;
      const lines = lrc(raw);
      if (!lines.length) throw Error("No synced lyrics found");
      t.lines = lines;
      if (player.current === t) save();
    })
    .catch(() =>
      lyricError.set(t, "No synced lyrics found. Retry or load an LRC file."),
    )
    .finally(() => {
      pendingLyrics.delete(t);
      if (view === "Lyrics" && player.current === t) draw();
    });
  pendingLyrics.set(t, request);
  if (view === "Lyrics" && player.current === t) draw();
  return request;
}
function showWords(time) {
  time -= s.pref.lyricShift / 1000;
  const lines = player.current?.lines || [];
  let lo = 0,
    hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= time) lo = mid + 1;
    else hi = mid;
  }
  if (activeLine !== lo - 1) {
    const old = $(".line.on");
    if (old) {
      old.classList.remove("on");
      old.textContent = lines[activeLine]?.text || "";
    }
    activeLine = lo - 1;
    wordIndex = -1;
    wordNodes = [];
    activeWords = [];
    const node = $('[data-do="line:' + activeLine + '"]');
    if (!node) return;
    activeWords = wordTimes(lines, activeLine, player.current.duration);
    wordNodes = activeWords.map((w) => {
      const span = document.createElement("span");
      span.textContent = w.text;
      span.onclick = (e) => {
        e.stopPropagation();
        player.seek(Math.max(0, w.t + s.pref.lyricShift / 1000));
      };
      return span;
    });
    node.replaceChildren(...wordNodes);
    node.classList.add("on");
    node.scrollIntoView({
      block: "center",
      behavior:
        s.pref.fast ||
        s.pref.battery ||
        !s.pref.motion ||
        matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
    });
  }
  let index = -1;
  while (index + 1 < activeWords.length && activeWords[index + 1].t <= time)
    index++;
  if (index !== wordIndex) {
    // An ordinary word boundary changes just two spans. Seeks can span many.
    for (
      let i = Math.max(0, Math.min(index, wordIndex));
      i <= Math.max(index, wordIndex);
      i++
    )
      wordNodes[i].className =
        i < index ? "sung" : i === index ? "singing" : "";
    wordIndex = index;
  }
  if (index >= 0) {
    const w = activeWords[index],
      pct = Math.min(
        100,
        Math.max(0, (100 * (time - w.t)) / Math.max(0.01, w.end - w.t)),
      );
    const fill = Math.round(pct) + "%";
    const style = wordNodes[index].style;
    if (style.getPropertyValue("--fill") !== fill)
      style.setProperty("--fill", fill);
  }
}
function lyricClock() {
  cancelAnimationFrame(karaokeFrame);
  clearTimeout(karaokeDelay);
  if (
    view !== "Lyrics" ||
    !player.current?.lines?.length ||
    document.hidden ||
    !player.playing ||
    dock?.open
  )
    return;
  const interval =
    s.pref.fast || s.pref.battery
      ? 80
      : !s.pref.motion || matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 40
        : 1000 / 60;
  // Sample the audio clock directly. Don't keep waking the renderer at the
  // display's full refresh rate to skip most of the frames.
  const delay = s.pref.fast || s.pref.battery ? 80 : pcLight() ? 40 : 0;
  function nextWordFrame() {
    karaokeFrame = requestAnimationFrame(frame);
  }
  let last = -100;
  function frame(now) {
    if (view !== "Lyrics" || document.hidden || !player.playing || dock?.open)
      return;
    if (now - last >= interval - 0.8) {
      showWords(player.a?.lyricTime ?? player.time);
      last = now;
    }
    if (delay) karaokeDelay = setTimeout(nextWordFrame, delay - 8);
    else nextWordFrame();
  }
  nextWordFrame();
}
function spectrum() {
  cancelAnimationFrame(visualFrame);
  clearTimeout(visualDelay);
  if (player.analyser) {
    try {
      player.filters[player.filters.length - 1].disconnect(player.analyser);
    } catch {}
  }
  const canvas = $("#spectrum");
  if (
    !canvas ||
    !player.playing ||
    document.hidden ||
    !player.a?.g ||
    s.pref.fast ||
    s.pref.battery
  )
    return;
  const ctx = canvas.getContext("2d"),
    an = (player.analyser ??= player.ctx.createAnalyser());
  an.fftSize = 256;
  player.filters[player.filters.length - 1].connect(an);
  const bins = new Uint8Array(an.frequencyBinCount);
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--accent");
  const cadence = pcLight() ? 80 : 48;
  function nextMeterFrame() {
    visualFrame = requestAnimationFrame(paint);
  }
  function paint() {
    if (!canvas.isConnected || !player.playing || document.hidden) return;
    an.getByteFrequencyData(bins);
    ctx.clearRect(0, 0, 480, 72);
    for (let i = 0; i < 60; i++) {
      const h = 2 + bins[i] * 0.26;
      ctx.fillRect(i * 8, 36 - h / 2, 5, h);
    }
    visualDelay = setTimeout(nextMeterFrame, cadence - 8);
  }
  paint();
}
function presence() {
  if (!native || /Android/i.test(navigator.userAgent)) return;
  const client = !privateSession && s.pref.discord ? s.pref.client : "";
  const state = client && player.playing ? client + s.id : "";
  if (state === discordState) return;
  discordState = state;
  call("presence", {
    client,
    title: state ? player.current.title : "",
    artist: player.current?.artist || "",
  }).catch((e) => {
    if (state) toast(e);
  });
}
async function releasesCheck(manual) {
  try {
    const signed = await call("signed_update", { install: false }).catch(
      () => null,
    );
    const version = signed ?? (await call("latest_version"));
    if (version && !manual && dialog.open) return;
    if (version)
      popup(
        "<h2>Luma " +
          esc(version) +
          " is available</h2>" +
          (signed ? pill("install", Download, "Install signed update") : "") +
          pill("releasePage", Download, "Open GitHub releases"),
      );
    else if (manual) toast("You're up to date");
  } catch (e) {
    if (manual) toast(e);
  }
}

player.radio = extendRadio;
player.onPrepare = (t) => {
  if (s.pref.autoLyrics && isMusicId(t?.id)) fetchLyrics(t);
};
player.onTrack = (a) => {
  if (s.side23) drawSide();
  if (window.LumaAudio && sleepUntil) a.send?.("sleep", { until: sleepUntil });
  a.oncontrol = (key) => {
    if (key === "shake") {
      s.random = true;
      run("next");
    } else run(key);
  };
};
function draw() {
  const oldResults =
    view === document.body.dataset.view &&
    article.querySelector(".song-loading:not(.departing26)");
  document.body.dataset.view = view;
  renderedLyrics = view === "Lyrics" ? player.current : null;
  syncLyricArt();
  const settingsQuery =
    view === "Settings" ? $("#findSetting")?.value || "" : "";
  document.body.classList.toggle("cinema22", view === "Lyrics");
  clearTimeout(homeTimer);
  homeRows.clear();
  collection = [];
  activeLine = wordIndex = -1;
  activeWords = [];
  wordNodes = [];
  const title = ["Artist", "Playlist", "Release", "Discography"].includes(view)
    ? arg.title
    : view === "Mix"
      ? list()?.name
      : view === "album" || view === "artist"
        ? arg
        : view;
  const markup26 =
    (view === "Home" || view === "Lyrics"
      ? ""
      : "<h1>" + esc(title) + "</h1>") +
    (view === "Home"
      ? home()
      : [
            "Discover",
            "Search",
            "Playlist",
            "Artist",
            "Release",
            "Discography",
          ].includes(view)
        ? online()
        : view === "Settings"
          ? settings()
          : view === "Lyrics"
            ? lyrics()
            : view === "Listening room"
              ? studio()
              : localPage());
  if (oldResults) swapResults(article, markup26);
  else article.innerHTML = markup26;
  if (view === "Search") {
    const selected = article.querySelector(".filters .primary");
    if (selected)
      selected.parentNode.scrollLeft = Math.max(
        0,
        selected.offsetLeft - selected.parentNode.clientWidth / 2,
      );
  }
  if (view === "Settings") groupSettings(settingsQuery);
  drawSide();
  if (view === "Home") {
    arrangeHome();
    const box = $("#home-picks");
    homeTimer = setTimeout(() => {
      if (!box?.isConnected) return;
      if (window.requestIdleCallback)
        requestIdleCallback(
          () => {
            if (box.isConnected) fillHome(box);
          },
          { timeout: 700 },
        );
      else fillHome(box);
    }, 350);
  }
  watch();
  lyricClock();
  spectrum();
  syncGlass();
  highlight();
  tick();
}
function highlight() {
  all(".row,.home-song,.speed25 button").forEach((r) =>
    r.classList.toggle("playing", r.dataset.id === s.id),
  );
}

function controls(big = false) {
  return (
    '<div class="controls">' +
    btn("random", Shuffle, "Shuffle", "", "extra " + (s.random ? "on" : "")) +
    btn("prev", big ? Rewind : SkipBack, "Previous") +
    btn(
      "toggle",
      player.playing ? Pause : Play,
      player.playing ? "Pause" : "Play",
      "",
      "round",
    ) +
    btn("next", big ? FastForward : SkipForward, "Next") +
    btn(
      "repeat",
      s.repeat === 2 ? Repeat1 : Repeat,
      ["Repeat off", "Repeat all", "Repeat one"][s.repeat],
      "",
      "extra " + (s.repeat ? "on" : ""),
    ) +
    "</div>"
  );
}
function progress() {
  return '<div class="progress"><small class="elapsed"></small><input aria-label="Seek" type="range" class="seek" min="0" step=".1"><small class="duration"></small></div>';
}
function volume(expanded = false) {
  return `<span class="volume">${expanded ? icon(Volume2) : btn("volumeSheet", Volume2, "Volume and devices")}<input aria-label="Volume" type="range" min="0" max="1" step=".01" value="${s.volume}"></span>`;
}
function like(id) {
  return btn(
    "like:" + id,
    Heart,
    s.likes.includes(id) ? "Unlike" : "Like",
    "",
    s.likes.includes(id) ? "on heart" : "heart",
  );
}
let previousBar = "",
  previousSummary = "",
  previousSong;
function bar() {
  presence();
  const t = player.current || byId(s.queue[0]) || s.tracks[0];
  const footer = $("footer");
  const focus = $(".stage26 .focus26");
  if (
    focus &&
    (previousSong !== t?.id || focus.dataset.playing !== String(player.playing))
  ) {
    focus.outerHTML = focusCard();
    const next = $(".stage26 .focus26");
    if (next) {
      next.dataset.playing = String(player.playing);
      watch(next);
    }
  }
  dock?.update();
  footer.classList.toggle("loaded", !!t);
  const summary = t ? art(t) + label(t) : "";
  const markup = t
    ? `<button class="summary" data-do="now">${summary}</button>${like(t.id)}<div class="center">${controls()}${progress()}</div><i class="micro"></i><div class="tools">${volume() + btn("nav:9", ListEnd, "Playback queue") + btn("now", Expand, "Now playing") + btn("mini", mini ? Maximize2 : Minimize2, mini ? "Restore" : "Mini player")}</div>`
    : '<div class="summary">' +
      art() +
      "<b>Luma Music</b></div>" +
      pill("import", FileAudio, "Choose audio");
  if (markup !== previousBar || footer.firstChild === null) {
    previousBar = markup;
    const renewed = !!previousSong && previousSong !== t?.id;
    const old = footer.querySelector(".summary");
    const same =
      old &&
      t &&
      !renewed &&
      old.dataset.do === "now" &&
      previousSummary === summary;
    previousSong = t?.id;
    previousSummary = summary;
    footer.innerHTML = markup;
    const next = footer.querySelector(".summary");
    if (same && next) next.replaceWith(old);
    else if (renewed && next && t)
      reveal(next.querySelector(".label"), motionTime(2.2), "cover");
    watch(footer);
  }
  tick();
}
function now() {
  const t = deckTrack();
  if (!t) return "";
  const loved = s.likes.includes(t.id);
  return `<div class="deck-art">${art(t, "full")}</div>
  <button class="grip" data-do="now" aria-label="Minimize player"><i></i><span>${isMusicId(t.id) ? "YouTube Music" : "From your library"}</span></button>
  <section class="deck-info">
  <div class="deck-title">${label(t)}${btn("like:" + t.id, Heart, loved ? "Unlike" : "Like", "", loved ? "starred heart" : "heart")}${btn("menu:" + t.id, Ellipsis, "Track options")}</div>
  ${s.pref.visual && player.a?.g && !s.pref.fast && !s.pref.battery ? '<canvas id="spectrum" width="480" height="72"></canvas>' : ""}
  <button data-do="lyrics" class="verse"><span>Lyrics</span>${icon(ChevronRight)}</button>
  ${progress() + controls(true) + volume()}
  <div class="deck-tools">${btn("lyrics", AudioLines, "Lyrics") + downloadButton(t) + btn("nav:9", ListEnd, "Playback queue") + btn("timer", Disc3, "Sleep timer") + btn("nav:10", SlidersHorizontal, "Equalizer") + btn("focus", Expand, "Theatre") + btn("connect", Radio, "Luma Connect") + btn("stop", Square, "Stop")}</div>
  </section>`;
}
function paintDeck(time, d) {
  const micro = mobile() ? $("footer .micro") : null;
  const pct = d ? Math.min(1, Math.max(0, time / d)) : 0;
  if (!$("#deck").hidden && window.LumaGlasmio) syncAndroidSeek(pct);
  if (micro) micro.style.transform = "scaleX(" + pct + ")";
  if ($("#deck").hidden) return;
  const verse = $("#deck .verse span");
  if (!verse) return;
  const lines = player.current?.lines || [];
  let low = 0,
    high = lines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lines[mid].t <= time - s.pref.lyricShift / 1000) low = mid + 1;
    else high = mid;
  }
  const line = lines[low - 1]?.text || "Lyrics";
  if (verse.textContent !== line) verse.textContent = line;
  $("#deck .seek").style.setProperty("--played", pct * 100 + "%");
}
function lyrics() {
  const t = player.current;
  return !t
    ? empty("Play a song", "Start playback to attach lyrics.")
    : `<div class="lyric-tools"><button class="summary" data-do="now">${art(t)}${label(t)}</button>` +
        btn("focus", Expand, "Toggle fullscreen lyrics") +
        btn("toggle", player.playing ? Pause : Play, "Play or pause") +
        (native ? pill("lookup", Search, "Find on LRCLIB") : "") +
        pill("lrc", Import, "Load LRC file") +
        pill("zLyrics", SlidersHorizontal, "Lyrics studio") +
        "</div>" +
        (t.lines?.length
          ? '<small class="timing">' +
            (t.lines.every((l) => l.words?.length)
              ? "Word timestamps"
              : "Estimated word timing") +
            "</small>" +
            t.lines
              .map(
                (l, i) =>
                  `<button class="line" data-do="line:${i}">${esc(l.text)}</button>${extraLine(t, i)}`,
              )
              .join("")
          : pendingLyrics.has(t)
            ? '<div class="lyric-loading" role="status">Finding lyrics…<i></i><i></i><i></i></div>'
            : "<p>" +
              (lyricError.get(t) ||
                "Find synced lyrics or import an enhanced LRC file.") +
              "</p>");
}
let checkpoint = 0;
// Store playback positions independently so a timer never serializes the library.
function savePosition() {
  if (readonly) return;
  try {
    localStorage.setItem(
      "luma-position",
      JSON.stringify({ id: s.id, time: s.time }),
    );
  } catch {}
}
function tick() {
  fadeSleep();
  mobileLine();
  sampling();
  const d =
    player.current?.duration ||
    byId(s.queue[0])?.duration ||
    s.tracks[0]?.duration ||
    0;
  if (document.hidden) return;
  const time = player.time;
  paintDeck(time, d);
  const elapsed = clock(time);
  for (const node of document.getElementsByClassName("elapsed"))
    if (node.textContent !== elapsed) node.textContent = elapsed;
  for (const node of document.getElementsByClassName("duration")) {
    const value = node.closest("#deck")
      ? "−" + clock(Math.max(0, d - time))
      : clock(d);
    if (node.textContent !== value) node.textContent = value;
  }
  for (const el of document.getElementsByClassName("seek")) {
    if (el.max !== String(d)) el.max = d;
    if (Math.abs(el.valueAsNumber - time) >= 0.05) el.value = time;
  }
  if (renderedLyrics && renderedLyrics === player.current && !dock?.open)
    showWords(player.a?.lyricTime ?? time);
  if (player.playing && Date.now() - checkpoint > 10000) {
    checkpoint = Date.now();
    savePosition();
  }
}
function settings() {
  const p = s.pref;
  const field = (k, l, type = "checkbox", a = 0, b = 100) =>
    `<label>${l}<input data-pref="${k}" type="${type}" ${type === "checkbox" ? (p[k] ? "checked" : "") : `min="${a}" max="${b}" value="${esc(k.startsWith("eq") ? p.eq[k[2]] : p[k])}"`}></label>`;
  return `<section class="panel">${plusSettings(field)}<h2>Appearance</h2><div class="actions">${["Glass", "Studio", "Dark", "Light"].map((t) => pill("theme:" + t, p.theme === t ? Check : null, t === "Glass" ? "Liquid Glass" : t, p.theme === t ? "primary" : "")).join("")}</div>
${(onWindows ? field("pcLight", "Lightweight glass for older PCs") : "") + (window.LumaGlasmio ? field("nativeTabs", "Glasmio across the app") : "") + field("reduceTransparency", "Reduce transparency") + field("fast", "Performance mode") + field("compact", "Compact player") + (p.theme === "Studio" ? "" : field("auto", "Match playing artwork") + field("accent", "Accent colour", "color")) + field("scale", "Interface scale", "range", 85, 120) + field("motion", "Animation duration", "range", 0, 180)}
${p.theme === "Glass" ? field("glass", "Glass opacity", "range", 20, 95) + field("blur", "Frost radius", "range", 0, 46) : ""}
${window.LumaGallery ? "<h2>Home screen icon</h2><p>Choose a photo for a Luma shortcut. The app drawer keeps the original icon.</p>" + pill("homeIcon", ImagePlus, "Choose from gallery") : ""}
${extras(field)}<h2>Local playback</h2>${field("fade", "Crossfade · seconds", "number", 0, 10)}
${window.AudioContext ? p.eq.map((_, i) => field("eq" + i, [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000][i] + " Hz · ±10 dB", "range", -10, 10)).join("") : ""}
<h2>Accounts & discovery</h2><div class="actions">${pill("bring", Import, "Import playlists") + pill("forgetSearch", Trash2, "Clear search history")}</div>
<div class="actions">${pill("clear", Trash2, "Clear online cache") + pill("reset", Settings, "Restore defaults") + pill("notices25", ListMusic, "Font and icon licenses")}</div></section>`;
}
function groupSettings(query) {
  const panel = article.querySelector(".panel");
  const blocks = [];
  for (const n of [...panel.children]) {
    if (n.tagName === "H2") {
      const block = document.createElement("section");
      block.className = "settingGroup";
      blocks.push(block);
      panel.append(block);
    }
    blocks[blocks.length - 1]?.append(n);
  }
  panel.insertAdjacentHTML(
    "beforebegin",
    '<input id="findSetting" type="search" placeholder="Search settings" aria-label="Search settings"><p id="nothing25" hidden>No matching settings</p>',
  );
  const input = $("#findSetting");
  input.value = query;
  input.oninput = () => {
    const q = normalize(input.value);
    for (const block of blocks) {
      const groupMatch =
        !q || normalize(block.firstChild.textContent).includes(q);
      let found = groupMatch;
      for (const el of [...block.children].slice(1)) {
        el.hidden = !groupMatch && !normalize(el.textContent).includes(q);
        found ||= !el.hidden;
      }
      block.hidden = !found;
    }
    $("#nothing25").hidden = blocks.some((b) => !b.hidden);
  };
  input.oninput();
}
function popup(html) {
  dialog.innerHTML =
    btn("close", X, "Close") +
    '<div aria-hidden="true" class="sheetHandle"><i></i></div>' +
    html;
  if (!dialog.open) dialog.showModal();
  watch(dialog);
  syncGlass();
  enterMenu();
}
let galleryBusy = false;
// Avoid allocating one boxed JS value per byte on older Android WebViews.
function galleryPhoto(base64) {
  if (base64.length > 22_000_000) throw Error("Cover exceeds 16 MB.");
  if (Uint8Array.fromBase64)
    return new Blob([Uint8Array.fromBase64(base64)], { type: "image/jpeg" });
  const blocks = [];
  for (let offset = 0; offset < base64.length; offset += 65536) {
    const chunk = atob(base64.slice(offset, offset + 65536));
    const bytes = new Uint8Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) bytes[i] = chunk.charCodeAt(i);
    blocks.push(bytes);
  }
  return new Blob(blocks, { type: "image/jpeg" });
}
async function gallery(action) {
  if (galleryBusy) throw Error("Finish choosing a photo first.");
  galleryBusy = true;
  const bridge = window.LumaGallery;
  try {
    return await new Promise((resolve, reject) => {
      bridge.onmessage = ({ data }) => {
        try {
          const r = JSON.parse(data);
          if (r.error) throw Error(r.error);
          if (r.message) toast(r.message);
          resolve(r.image ? galleryPhoto(r.image) : null);
        } catch (err) {
          reject(err);
        }
      };
      bridge.postMessage(action);
    });
  } finally {
    bridge.onmessage = null;
    galleryBusy = false;
  }
}

function editor(p, initial) {
  const item = p || { id: crypto.randomUUID(), ids: initial ? [initial] : [] };
  popup(
    `<h2>${p ? "Edit" : "Create"} playlist</h2><form>
    <input name="title" placeholder="Playlist name" required maxlength="90" value="${esc(p?.name)}">
    <div style="display:flex;align-items:center;gap:14px">
    <div class="cover-preview" style="width:84px;flex:none">${art(p || { name: "Playlist" })}</div>
    <div style="display:grid;gap:6px">
    <button type="button" class="pill" id="photo">${icon(ImagePlus)}${window.LumaGallery ? "Choose from gallery" : "Choose photo"}</button>
    <button type="button" class="pill" id="remove-photo" style="${p?.color ? "" : "display:none"}">${icon(Trash2)}Remove cover</button></div></div>
    <p role="alert" hidden></p>
    <textarea name="details" maxlength="500" placeholder="Description">${esc(p?.description)}</textarea>
    <button type="submit" class="pill primary">Save playlist</button></form>`,
  );
  const form = dialog.querySelector("form"),
    preview = form.querySelector(".cover-preview"),
    photo = form.querySelector("#photo"),
    remove = form.querySelector("#remove-photo"),
    alert = form.querySelector("[role=alert]");
  let draft, url;
  function cleanup() {
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  dialog.addEventListener(
    "close",
    () => {
      cleanup();
      draft = undefined;
    },
    { once: true },
  );
  function busy(value) {
    for (const b of form.querySelectorAll("button")) b.disabled = value;
  }
  function report(e) {
    alert.textContent = e.message || String(e);
    alert.hidden = false;
  }
  async function choose(file) {
    if (!file || !form.isConnected || !dialog.open) return;
    if (file.size > 16000000) throw Error("Choose a photo below 16 MB.");
    const next = URL.createObjectURL(file),
      img = new Image();
    img.src = next;
    img.alt = "Playlist cover preview";
    try {
      await img.decode();
    } catch {
      URL.revokeObjectURL(next);
      throw Error("Choose a valid image.");
    }
    if (!form.isConnected || !dialog.open) {
      URL.revokeObjectURL(next);
      return;
    }
    cleanup();
    url = next;
    draft = file;
    preview.querySelector(".art").replaceChildren(img);
    remove.style.display = "";
  }
  photo.onclick = async () => {
    busy(true);
    alert.hidden = true;
    try {
      if (window.LumaGallery) await choose(await gallery("cover"));
      else await pick(["png", "jpg", "jpeg", "webp"], false, choose);
    } catch (e) {
      report(e);
    } finally {
      busy(false);
    }
  };
  remove.onclick = () => {
    cleanup();
    draft = null;
    preview.innerHTML = art({ name: "Playlist" });
    remove.style.display = "none";
    alert.hidden = true;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form),
      name = f.get("title").trim();
    if (!name || photo.disabled) return;
    busy(true);
    try {
      if (draft) {
        item.color = await cover(draft, item.id);
        invalidate(item.id);
      } else if (draft === null && item.color) {
        await removeData(item.id);
        delete item.color;
      }
      item.name = name;
      item.description = f.get("details").trim();
      if (!p) s.lists.unshift(item);
      dialog.close();
      save();
      go("Mix", item.id);
    } catch (e) {
      report(e);
      busy(false);
    }
  };
}
let songTransfer = null;
function songCopy(t) {
  return isMusicId(t.id) ? s.tracks.find((row) => row.linkedSong === t.id) : t;
}
function downloadButton(t, menu = false) {
  const busy = songTransfer?.id === t.id;
  const label = busy
    ? "Cancel download"
    : songCopy(t)
      ? "Download a copy"
      : "Download song";
  return (menu ? pill : btn)("download:" + t.id, busy ? X : Download, label);
}
function audioName(t, ext) {
  return (
    [t.artist, t.title]
      .filter(Boolean)
      .join(" - ")
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .slice(0, 140)
      .trim() +
    "." +
    ext
  );
}

async function saveSong(id) {
  const t = byId(id);
  if (!t) return;
  if (songTransfer?.id === id) {
    songTransfer.controller.abort();
    return;
  }
  if (songTransfer) return toast("Finish the current download first.");
  const copy = songCopy(t);
  if (copy) {
    const blob = await media(copy.id);
    if (blob?.size) {
      const ext = copy.file?.match(
        /\.(mp3|m4a|wav|flac|ogg|opus|aac|webm|aif|aiff|alac)$/i,
      )?.[1];
      return download(audioName(copy, ext || "audio"), blob);
    }
    if (!isMusicId(id)) return toast("File missing. Import the song again.");
  }
  if (readonly) return toast("Library is read-only.");
  const controller = new AbortController();
  songTransfer = { id, controller };
  dock?.update();
  toast("Downloading “" + t.title + "”…");
  let last = 0;
  const row = {
    id: crypto.randomUUID(),
    linkedSong: id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    number: t.number,
    duration: t.duration,
    lines: t.lines,
    downloaded: true,
  };
  try {
    const { blob, ext } = await downloadAudio(id, controller.signal, (pct) => {
      if (pct >= last + 10 && pct < 100) {
        last = pct;
        toast("Downloading · " + pct + "%");
      }
    });
    row.file = audioName(row, ext);
    row.size = blob.size;
    // Keep the best available cover with the offline copy when the host allows it.
    if (t.custom) {
      const art =
        (await media(t.custom + ":full")) || (await media(t.custom + ":640"));
      if (art) row.color = await cover(art, row.id).catch(() => null);
    } else {
      const url = artSources(t, 2048)[0];
      if (url) row.color = await cover(url, row.id).catch(() => null);
    }
    await media(row.id, blob);
    if (controller.signal.aborted) throw Error("Download cancelled.");
    if (songCopy(t) !== copy)
      throw Error("The linked audio changed. Try again.");
    if (copy) delete copy.linkedSong;
    local.set(row.id, row);
    s.tracks.push(row);
    if (!(await saveNow())) {
      local.delete(row.id);
      s.tracks = s.tracks.filter((item) => item !== row);
      if (copy) copy.linkedSong = id;
      throw Error("Couldn't save the song in Library. Check free space.");
    }
    if (view === "Library") draw();
    if (view === "Lyrics" && player.current?.id === id && row.color) {
      lyricArtKey = "";
      syncLyricArt();
    }
    toast("Saved offline in Library · " + t.title);
  } catch (err) {
    if (!local.has(row.id)) {
      await media(row.id, null).catch(() => {});
      await removeData(row.id).catch(() => {});
    }
    toast(
      controller.signal.aborted
        ? "Download cancelled."
        : err?.message || String(err),
    );
  } finally {
    songTransfer = null;
    dock?.update();
  }
}

function menu(id) {
  const t = byId(id);
  if (!t) return;
  popup(
    '<div class="menuTrack">' +
      art(t) +
      label(t) +
      "</div>" +
      downloadButton(t, true) +
      pill("xEdit:" + id, Pencil, "Artwork, metadata and pins") +
      (t.artist
        ? pill(
            "follow:" + id,
            Mic2,
            s.follows.includes(t.artist) ? "Unfollow artist" : "Follow artist",
          )
        : "") +
      pill("like:" + id, Heart, s.likes.includes(id) ? "Unlike" : "Like") +
      pill("enqueue:" + id, ListEnd, "Add to queue") +
      pill("after:" + id, SkipForward, "Play next") +
      pill("choose:" + id, ListMusic, "Add to playlist") +
      (t.albumId && view !== "Release"
        ? pill("openRecord:" + id, Disc3, "Go to album")
        : "") +
      (["Mix", "Playback Queue"].includes(view)
        ? pill(
            "remove:" + id,
            Trash2,
            "Remove from " + (view === "Mix" ? "playlist" : "queue"),
          )
        : "") +
      (isMusicId(id)
        ? pill("linkAudio:" + id, FileAudio, "Use local audio file") +
          (s.tracks.some((t) => t.linkedSong === id)
            ? pill("unlinkAudio:" + id, X, "Unlink audio file")
            : "")
        : pill("forget:" + id, Trash2, "Remove from library")),
  );
}
function ordering() {
  return view === "Mix" ? list().ids : s.queue;
}
function invalidate(id) {
  if (id === player.current?.custom || id === s.id) lyricArtKey = "";
  for (const size of [144, 640, "full"]) {
    const k = id + ":" + size;
    urls.get(k)?.then((u) => URL.revokeObjectURL(u));
    urls.delete(k);
  }
}
async function removeData(id) {
  invalidate(id);
  await Promise.all([144, 640, "full"].map((w) => media(id + ":" + w, null)));
}
let importLists = [],
  importType = "",
  importRevision = 0;
function importOptions() {
  popup(
    "<h2>Bring your playlists</h2><p>Import track names and playlist order. Audio stays with the source.</p>" +
      (window.LumaPlaylists
        ? pill("googleLists", ListMusic, "Sign in with Google", "primary")
        : "<p>Google sign-in is available on the Android build with Google Play services.</p>") +
      pill("linkList", Import, "YouTube Music playlist link") +
      pill("spotifyFile", FileAudio, "Spotify JSON or CSV") +
      "<p>Google access is read-only. Spotify matching sends titles and artists to YouTube Music after you select a list.</p>",
  );
}
function progressDialog(title) {
  const revision = ++importRevision;
  popup(
    "<h2>" +
      esc(title) +
      '</h2><p id="transfer">Getting ready…</p>' +
      pill("close", X, "Cancel"),
  );
  return (text) => {
    const el = dialog.querySelector("#transfer");
    if (!dialog.open || !el || revision !== importRevision) return false;
    el.textContent = text;
    return true;
  };
}
function chooseImport(lists, type) {
  importType = type;
  importLists = lists;
  if (!lists.length) throw Error("No playlists found for this account.");
  popup(
    "<h2>Choose a playlist</h2>" +
      lists
        .map((l, i) =>
          pill(
            "takeList:" + i,
            ListMusic,
            l.name + (l.items ? " · " + l.items.length : ""),
          ),
        )
        .join(""),
  );
}
async function googleLists() {
  const show = progressDialog("Your YouTube playlists");
  const lists = [];
  let page = "";
  do {
    const result = await googlePage("", page);
    if (!show("Loading playlists…")) return;
    for (const row of result.items)
      if (/^[\w-]+$/.test(row.id)) lists.push({ id: row.id, name: row.title });
    page = result.next;
  } while (page);
  chooseImport(lists, "google");
}
async function importSelected(list, type) {
  if (!list) throw Error("Select a playlist again.");
  const show = progressDialog(list.name);
  const tracks = new Map();
  let skipped = 0;
  if (type === "spotify") {
    for (const [i, t] of list.items.entries()) {
      if (
        !show(
          "Matching " + (i + 1) + " of " + list.items.length + " · " + t.title,
        )
      )
        return;
      let found = matchSong(t, s.tracks);
      if (!found) {
        const data = await browseMusic(
          {
            mode: "Music",
            q: (t.title + " " + t.artist).slice(0, 150),
            page: "",
          },
          new AbortController(),
        );
        found = matchSong(t, data.items);
        await new Promise((done) => setTimeout(done, 250));
      }
      if (found) tracks.set(found.id, found);
      else skipped++;
    }
  } else {
    let page = "";
    const visited = new Set();
    do {
      if (visited.has(page)) break;
      visited.add(page);
      if (!show("Read " + tracks.size + " tracks…")) return;
      if (type === "google") {
        const result = await googlePage(list.id, page);
        skipped += result.skipped || 0;
        for (const t of result.items) {
          if (!/^[\w-]{11}$/.test(t.id)) {
            skipped++;
            continue;
          }
          const id = "yt_" + t.id;
          tracks.set(id, {
            kind: "Music",
            id,
            title: t.title,
            artist: t.artist,
            album: list.name,
            duration: 0,
            art: "https://i.ytimg.com/vi/" + t.id + "/mqdefault.jpg",
          });
        }
        page = result.next;
      } else {
        const result = await browseMusic(
          { mode: "Playlist", q: list.id, page },
          new AbortController(),
        );
        for (const t of result.items) if (isMusicId(t.id)) tracks.set(t.id, t);
        page = result.next;
      }
    } while (page);
  }
  if (!show("Saving…")) return;
  if (!tracks.size)
    throw Error("No tracks could be matched. Check the playlist or file.");
  for (const [id, t] of tracks) if (!local.has(id)) local.set(id, t);
  const mix = {
    id: crypto.randomUUID(),
    name: list.name,
    description:
      (type === "spotify" ? "Spotify export" : "YouTube Music") +
      " · " +
      tracks.size +
      " tracks",
    ids: [...tracks.keys()],
  };
  s.lists.unshift(mix);
  importLists = [];
  dialog.close();
  saveNow();
  go("Mix", mix.id);
  toast(
    "Imported " +
      tracks.size +
      " tracks" +
      (skipped ? " · " + skipped + " unmatched or unavailable" : ""),
  );
}
function importLink() {
  popup(
    '<h2>YouTube Music playlist</h2><form><input aria-label="Playlist link" required name="url" type="url" placeholder="Paste a public or unlisted playlist link"><input name="name" maxlength="90" placeholder="Playlist name"><button class="pill primary">Import playlist</button></form>',
  );
  dialog.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const fields = new FormData(e.target);
    try {
      const id = playlistId(fields.get("url"));
      importSelected(
        { id, name: fields.get("name").trim() || "Imported playlist" },
        "link",
      ).catch(importError);
    } catch {
      dialog.close();
      toast("Use a YouTube Music link containing a playlist ID.");
    }
  };
}
function importError(e) {
  if (!dialog.open) return;
  popup(
    "<h2>Import stopped</h2><p>" +
      esc(e.message || e) +
      "</p>" +
      pill("bring", Import, "Import options"),
  );
}

async function action(code) {
  const [k, ...parts] = code.split(":"),
    a = parts.join(":"),
    i = Number(a),
    p = list();
  if (dialog.open && k !== "check") dialog.close();
  if (["play", "track"].includes(k) && isLegacy(a)) {
    const old = byId(a);
    mode = "Music";
    search.value = [old?.title, old?.artist].filter(Boolean).join(" ");
    return go("Search");
  }
  if (k.startsWith("v23")) return pulseAction(k.slice(3), a);
  if (k.startsWith("z")) return experience(k, a, p);
  if (k.startsWith("x")) return extended(k, a, p);
  switch (k) {
    case "volumeSheet":
      return popup(
        '<h2>Volume</h2><div class="volumeSheet">' +
          volume(true) +
          '<span id="level">' +
          Math.round(s.volume * 100) +
          "%</span></div>" +
          pill("connect", Radio, "Luma Connect"),
      );
    case "studio":
      return go("Listening room");
    case "smart":
      mixTab = a;
      return draw();
    case "period":
      period = a;
      mixTab = "Top";
      return draw();
    case "findFollow":
      search.value = s.follows[i];
      mode = "Music";
      return go("Search");
    case "followArtist":
    case "follow": {
      const name =
        k === "followArtist"
          ? view === "artist"
            ? arg
            : arg?.title
          : byId(a)?.artist;
      if (!name) return;
      const following = s.follows.includes(name);
      s.follows = following
        ? s.follows.filter((n) => n !== name)
        : [name, ...s.follows];
      toast((following ? "Unfollowed " : "Following ") + name);
      break;
    }
    case "preset":
      s.pref.eq = presets[a].flatMap((v) => [v, v]);
      player.apply();
      break;
    case "lookup":
      return fetchLyrics(player.current, true);
    case "focus":
      theatre(!document.body.classList.contains("immersive"));
      return;
    case "timer":
      return popup(
        "<h2>Sleep timer</h2>" +
          (sleepUntil
            ? "<p>Pausing at " +
              new Date(sleepUntil).toLocaleTimeString() +
              "</p>"
            : "") +
          [15, 30, 45, 60, 90, 0]
            .map((n) => pill("sleep:" + n, null, n ? n + " min" : "Off"))
            .join(""),
      );
    case "sleep":
      return setSleep(i);
    case "connect": {
      const code = handoff(player.current, player.time);
      return popup(`<h2>Luma Connect</h2><p>Copy this code to another device to resume a YouTube Music track.</p>
      ${code ? '<textarea readonly id="outgoing">' + esc(code) + "</textarea>" + pill("copy", null, "Copy code") : "<p>Start an online track to share it.</p>"}
      <textarea id="incoming" maxlength="2048" placeholder="Paste a code"></textarea>${pill("receive", Play, "Resume here")}`);
    }
    case "copy": {
      const value = $("#outgoing").value;
      try {
        await navigator.clipboard.writeText(value);
        toast("Code copied");
      } catch {
        dialog.showModal();
        $("#outgoing").select();
      }
      return;
    }
    case "receive": {
      const { track, time } = receive($("#incoming").value);
      if (!local.has(track.id)) local.set(track.id, track);
      s.queue = [track.id];
      return player.play(track.id, time);
    }
    case "discordId":
      return popup(
        '<h2>Discord Rich Presence</h2><p>Enter your Discord application ID. No token is needed.</p><input id="client" inputmode="numeric" maxlength="20" value="' +
          esc(s.pref.client) +
          '">' +
          pill("client", Check, "Save ID"),
      );
    case "client": {
      const value = $("#client").value.trim();
      if (!/^\d{16,20}$/.test(value))
        throw Error("Enter a numeric Discord application ID");
      s.pref.client = value;
      presence();
      break;
    }
    case "updates":
      return releasesCheck(true);
    case "install":
      saveNow();
      await chain;
      toast("Downloading signed update…");
      return call("signed_update", { install: true });
    case "releasePage":
      if (window.LumaAudio)
        return window.LumaAudio.postMessage(
          JSON.stringify({ request: "0", op: "releases" }),
        );
      return call("open_releases");
    case "quit":
      saveNow();
      await chain;
      return exit(0);
    case "slide": {
      const rail = $("#rail-" + parts[0]);
      rail?.scrollBy({
        left: Number(parts[1]) * rail.clientWidth * 0.87,
        behavior:
          s.pref.fast || matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
      });
      return;
    }
    case "notices25":
      return popup(
        '<h2>Manrope</h2><pre class="notices">' +
          esc(fontLicense) +
          '</pre><h2>Google Material Icons</h2><p>Round icons adapted for Luma.</p><pre class="notices">' +
          esc(iconsLicense) +
          "</pre>",
      );
    case "top":
      return action(a);
    case "dial": {
      dialChoice = a;
      const section = $(".quick25");
      if (section) {
        // Keep the activated tab and its scroll anchor in place. Removing the
        // focused section used to jump the page and collapse the mobile dock.
        const next = document.createElement("template");
        next.innerHTML = speedDial(
          ids(s.recent.slice(0, 14)),
          ids(s.likes.slice(-14).reverse()),
        );
        const grid = next.content.querySelector(".speed25");
        if (!grid) return;
        const top = article.scrollTop;
        for (const chip of section.querySelectorAll(".chips25 button")) {
          chip.setAttribute(
            "aria-pressed",
            String(chip.dataset.do === "dial:" + a),
          );
        }
        section.querySelector(".speed25").replaceWith(grid);
        watch(grid);
        highlight();
        article.scrollTop = top;
        // Keyboard and touch focus can scroll the activated tab into view.
        // Reset the gesture baseline once the tab has its new layout.
        if (mobile()) {
          dock?.reveal();
          requestAnimationFrame(() => {
            if (section.isConnected) dock?.reveal();
          });
        }
      }
      return;
    }
    case "mood":
      mode = "Music";
      search.value = moods[i][1];
      return go("Search");
    case "listen": {
      const tracks = homeRows.get(parts[0]);
      const track = tracks?.[Number(parts[1])];
      if (!track) return;
      for (const t of tracks) if (!local.has(t.id)) local.set(t.id, t);
      s.queue = tracks.map((t) => t.id);
      s.random = false;
      return player.play(track.id);
    }
    case "close":
      importRevision++;
      importLists = [];
      return;
    case "bring":
      return importOptions();
    case "linkList":
      return importLink();
    case "googleLists":
      return googleLists().catch(importError);
    case "takeList":
      return importSelected(importLists[i], importType).catch(importError);
    case "spotifyFile":
      return pick(["json", "csv"], false, async (file) => {
        if (file.size > 16 * 1024 * 1024)
          throw Error("Choose a playlist file smaller than 16 MB.");
        chooseImport(
          parseSpotify(await file.text(), file.name.replace(/\.[^.]+$/, "")),
          "spotify",
        );
      });
    case "nav":
      return go(pages[i]);
    case "back":
      return back();
    case "collapse":
      s.pref.collapsed = !s.pref.collapsed;
      break;
    case "mode":
      if (mode === a) return search.focus();
      mode = a;
      return go("Search");
    case "recent":
      search.value = recentQueries[i];
      return typeSearch(true);
    case "seed":
      pickedSeed = a === "all" ? "" : discoverySeeds()[i] || "";
      mixIndex = 0;
      stopQuery();
      return query();
    case "remix":
      mixIndex++;
      stopQuery();
      return query();
    case "forgetSearch":
      s.artistHistory = [];
      recentQueries.length = 0;
      pickedSeed = "";
      pagesCache.clear();
      saveNow();
      if (view === "Search") return refreshMatches();
      return toast("Search history cleared.");
    case "retry":
      return query(!!next);
    case "expand":
      if (view === "Search" && mode !== "Library") {
        mode = "Library";
        return go("Search");
      }
      rowLimit += 80;
      return draw();
    case "more":
      return query(true);
    case "discography":
      return go("Discography", arg);
    case "release":
      if (releases[i])
        return go("Release", {
          ...releases[i],
          artist: releases[i].artist || arg.title,
        });
      return;
    case "openRecord": {
      const t = byId(a);
      if (t?.albumId)
        return go("Release", {
          ...t,
          id: t.albumId,
          title: t.album || "Album",
          kind: "Release",
        });
      return;
    }
    case "saveMix": {
      if (!["Artist", "Playlist", "Release"].includes(view) || !remote.length)
        return;
      const mix = {
        id: crypto.randomUUID(),
        name: arg.title,
        description: "YouTube Music · " + arg.artist,
        ids: remote.map((t) => t.id),
      };
      s.lists.unshift(mix);
      save();
      return go("Mix", mix.id);
    }
    case "shuffleRemote": {
      const songs = remote.filter((t) => t.kind === "Music");
      if (!songs.length) return;
      s.queue = shuffle(songs.map((t) => t.id));
      s.random = false;
      return player.play(s.queue[0]);
    }
    case "remote": {
      if (remote[i]?.kind === "Music") {
        s.queue = remote.map((t) => t.id);
        s.random = false;
        return player.play(remote[i].id);
      }
      const item = remote[i];
      if (item?.kind === "Release" && view === "Discography")
        return go("Release", { ...item, artist: item.artist || arg.title });
      if (item) return go(item.kind, item);
      return;
    }
    case "album":
    case "artist":
      return go(k, a);
    case "list":
      return go("Mix", a);
    case "download":
      return saveSong(a);
    case "unlinkAudio":
      for (const track of s.tracks)
        if (track.linkedSong === a) delete track.linkedSong;
      toast("Local file unlinked");
      break;
    case "linkAudio":
      if (!isMusicId(a) || !byId(a)) return;
      return pick(
        ["mp3", "m4a", "flac", "ogg", "opus", "wav", "aac"],
        false,
        async (file) => {
          let track = s.tracks.find(
            (t) => t.file === file.name && t.size === file.size,
          );
          if (!track) {
            track = await song(file);
            s.tracks.push(track);
            local.set(track.id, track);
          } else await media(track.id, file);
          for (const t of s.tracks) if (t.linkedSong === a) delete t.linkedSong;
          track.linkedSong = a;
          if (!s.queue.includes(a)) s.queue = [a];
          save();
          return player.play(a);
        },
      );
    case "import": {
      let count = 0;
      await pick(
        ["mp3", "m4a", "flac", "ogg", "opus", "wav", "aac"],
        true,
        async (f) => {
          if (s.tracks.some((t) => t.file === f.name && t.size === f.size))
            return;
          const t = await song(f);
          s.tracks.push(t);
          local.set(t.id, t);
          count++;
          save();
          toast("Imported " + count);
        },
      );
      if (count) {
        bar();
        go("Library");
      } else toast("No new tracks added");
      return;
    }
    case "new":
      return editor(null, a);
    case "edit":
      return editor(p);
    case "homeIcon":
      return gallery("icon");
    case "append":
      return popup(
        "<h2>Add songs</h2>" +
          s.tracks
            .map((t) =>
              pill(
                "check:" + t.id,
                p.ids.includes(t.id) ? Check : Plus,
                t.title,
              ),
            )
            .join("") +
          pill("close", Check, "Done"),
      );
    case "check":
      p.ids = p.ids.includes(a) ? p.ids.filter((x) => x !== a) : [...p.ids, a];
      save();
      draw();
      return action("append");
    case "delete":
      return popup(
        "<h2>Delete playlist?</h2>" +
          pill("confirm", Trash2, "Delete permanently"),
      );
    case "confirm":
      await removeData(p.id);
      s.lists = s.lists.filter((x) => x !== p);
      save();
      return go("Playlists");
    case "export":
      if (p.ids.length && p.ids.every(isMusicId))
        return toast("M3U8 export needs at least one local file.");
      if (p.ids.some(isMusicId))
        toast("M3U8 export only includes local files.");
      return exportList(ids(p.ids.filter((id) => !isMusicId(id))));
    case "m3u":
      return pick(["m3u", "m3u8"], false, async (f) => {
        if (f.size > 1000000) throw Error("Playlist too large");
        const matches = playlist(await f.text(), s.tracks);
        if (!matches.length)
          return toast("No unique filenames matched. Import audio first.");
        s.lists.unshift({
          id: crypto.randomUUID(),
          name: f.name,
          ids: matches,
        });
        save();
        draw();
        toast(matches.length + " tracks matched");
      });
    case "all":
    case "track":
    case "mix":
      dock?.reveal();
      s.queue = (k === "mix" ? shuffle(collection) : [...collection]).filter(
        (id) => !isLegacy(id),
      );
      s.random = false;
      return player.play(a || s.queue[0]);
    case "play":
      s.queue = isMusicId(a)
        ? s.recent.filter((id) => !isLegacy(id))
        : s.tracks.map((t) => t.id);
      return player.play(a);
    case "toggle":
      if (!s.id && !s.queue.length) s.queue = s.tracks.map((t) => t.id);
      return player.toggle();
    case "prev":
      return player.step(-1);
    case "next":
      if (!privateSession && player.time < 30 && player.current)
        record23((s.taste ??= {}), s.id, 0, true);
      return player.step(1);
    case "stop":
      return player.stop();
    case "random":
      s.random = !s.random;
      break;
    case "repeat":
      s.repeat = (s.repeat + 1) % 3;
      break;
    case "now":
      if (mini) await action("mini");
      return dock.toggle();
    case "lyrics":
      if (s.pref.autoLyrics && isMusicId(s.id)) fetchLyrics();
      return go("Lyrics");
    case "line":
      return player.seek(
        Math.max(0, player.current.lines[i].t + s.pref.lyricShift / 1000),
      );
    case "lrc": {
      const t = player.current;
      await pick(["lrc"], false, async (f) => {
        if (f.size > 500000) throw Error("Lyrics too large");
        const lines = lrc(await f.text());
        if (!lines.length) throw Error("No timestamps found");
        t.lines = lines;
        delete t.harmony;
        delete t.translation;
      });
      break;
    }
    case "like":
      s.likes = s.likes.includes(a)
        ? s.likes.filter((x) => x !== a)
        : [a, ...s.likes];
      break;
    case "menu":
      return menu(a);
    case "choose":
      return popup(
        "<h2>Add to playlist</h2>" +
          s.lists
            .map((l) => pill("put:" + l.id + ":" + a, ListMusic, l.name))
            .join("") +
          pill("new:" + a, Plus, "Create playlist"),
      );
    case "put": {
      const l = s.lists.find((x) => x.id === parts[0]);
      if (!l.ids.includes(parts[1])) l.ids.push(parts[1]);
      toast("Added to " + l.name);
      break;
    }
    case "enqueue":
    case "after":
      if (s.id === a) return toast("Already playing");
      s.queue = s.queue.filter((x) => x !== a);
      s.queue.splice(
        k === "after" ? s.queue.indexOf(s.id) + 1 : s.queue.length,
        0,
        a,
      );
      toast("Queue updated");
      break;
    case "remove": {
      const arr = ordering();
      if (view === "Playback Queue" && a === s.id) {
        player.stop();
        player.release(player.a);
        player.a = null;
        s.id = null;
      }
      if (arr.includes(a)) arr.splice(arr.indexOf(a), 1);
      break;
    }
    case "forget":
      return popup(
        "<h2>Remove local copy?</h2><p>Your original file stays on your device.</p>" +
          pill("erase:" + a, Trash2, "Remove"),
      );
    case "erase":
      if (s.id === a) {
        player.stop();
        player.release(player.a);
        player.a = null;
        s.id = null;
      }
      s.tracks = s.tracks.filter((t) => t.id !== a);
      local.delete(a);
      for (const arr of [
        s.queue,
        s.likes,
        s.recent,
        ...s.lists.map((l) => l.ids),
      ])
        if (arr.includes(a)) arr.splice(arr.indexOf(a), 1);
      await media(a, null);
      await removeData(a);
      break;
    case "up":
    case "down":
      move(ordering(), i, i + (k === "up" ? -1 : 1));
      break;
    case "mini":
      if (native) {
        const win = getCurrentWindow();
        if (!mini) {
          const size = await win.innerSize();
          prior = size.toLogical(await win.scaleFactor());
        }
        await win.setMinSize(new LogicalSize(340, mini ? 440 : 100));
        await win.setSize(mini ? prior : new LogicalSize(650, 118));
        await win.setAlwaysOnTop(!mini).catch(() => {});
      }
      mini = !mini;
      break;
    case "theme":
      s.pref.theme = a;
      break;
    case "clear":
      pagesCache.clear();
      toast("Online cache cleared");
      break;
    case "reset":
      s.pref = defaults();
      presence();
      player.apply();
      break;
  }
  theme();
  save();
  draw();
  bar();
}
const run = (c) => action(c).catch((e) => toast(e.message || e));
// Warm one likely selection, without starting playback or fetching the audio.
let hintTimer;
function cancelHint() {
  clearTimeout(hintTimer);
  document.removeEventListener("scroll", cancelHint, true);
}
function intent(event, delay) {
  if (!player.playing || player.pending || s.pref.fast) return;
  const button = event.target.closest("button[data-do]");
  if (!button || button.contains(event.relatedTarget)) return;
  const [action, key, index] = button.dataset.do.split(":");
  const t =
    action === "listen"
      ? homeRows.get(key)?.[+index]
      : action === "remote"
        ? remote[+key]
        : action === "track" || action === "play"
          ? byId(key)
          : null;
  if (!t || !isMusicId(t.id)) return;
  clearTimeout(hintTimer);
  document.addEventListener("scroll", cancelHint, {
    capture: true,
    once: true,
    passive: true,
  });
  hintTimer = setTimeout(() => {
    document.removeEventListener("scroll", cancelHint, true);
    if (
      button.isConnected &&
      !document.hidden &&
      (!delay || button.matches(":hover,:focus-visible"))
    )
      player.prepare(t);
  }, delay);
}
document.addEventListener("pointerover", (e) => {
  if (e.pointerType === "mouse") intent(e, 350);
});
document.addEventListener("focusin", (e) => {
  if (e.target.matches(":focus-visible") && matchMedia("(hover:hover)").matches)
    intent(e, 350);
});
document.addEventListener("pointerdown", cancelHint, {
  passive: true,
});
// Scrolling dispatches pointerdown before Android knows this is a swipe.
// Let the normal click handler resolve a tapped song. Keep queue priming.
document.addEventListener("pointercancel", cancelHint);

document.onclick = (e) => {
  clearTimeout(hintTimer);
  const b = e.target.closest("[data-do]");
  if (b) {
    e.preventDefault();
    // Resolve the clicked word only for the line being hit, keeping long songs cheap.
    if (
      b.classList.contains("line") &&
      !b.classList.contains("on") &&
      e.detail > 0 &&
      b.firstChild?.nodeType === 3
    ) {
      const track = player.current;
      const i = Number(b.dataset.do.split(":")[1]);
      if (track?.lines?.[i]) {
        const range = document.createRange(),
          node = b.firstChild;
        let cursor = 0;
        for (const w of wordTimes(track.lines, i, track.duration)) {
          const start = node.data.indexOf(w.text, cursor);
          if (start < 0) continue;
          cursor = start + w.text.length;
          range.setStart(node, start);
          range.setEnd(node, cursor);
          if (
            [...range.getClientRects()].some(
              (r) =>
                e.clientX >= r.left &&
                e.clientX <= r.right &&
                e.clientY >= r.top &&
                e.clientY <= r.bottom,
            )
          ) {
            player.seek(Math.max(0, w.t + s.pref.lyricShift / 1000));
            return;
          }
        }
      }
    }
    withMotion(b, run);
  }
};
document.oncontextmenu = (e) => {
  const r = e.target.closest(".row");
  if (r) {
    e.preventDefault();
    menu(r.dataset.id);
  }
};
let drag;
document.ondragstart = (e) => {
  drag = e.target.closest("[draggable=true]")?.dataset.index;
  if (drag !== undefined) e.dataTransfer.setData("text/plain", drag);
};
document.ondragover = (e) => {
  if (drag !== undefined) e.preventDefault();
};
document.ondrop = (e) => {
  e.preventDefault();
  const j = e.target.closest("[draggable=true]")?.dataset.index;
  if (drag !== undefined && j !== undefined) {
    move(ordering(), +drag, +j);
    draw();
    save();
  }
  drag = undefined;
};
document.ondragend = () => (drag = undefined);
document.oninput = (e) => {
  const el = e.target,
    k = el.dataset.pref;
  if (el === search) {
    if (view !== "Search") {
      const q = search.value;
      search.value = "";
      go("Search");
      search.value = q;
    }
    if (!e.isComposing) typeSearch();
    else stopQuery();
    return;
  }
  if (el.id === "filter") {
    filter = el.value;
    if (e.isComposing) return;
    cancelAnimationFrame(typingFrame);
    typingFrame = requestAnimationFrame(() => {
      if (view !== "Mix" || !list()) return;
      const results = $("#playlist-results");
      if (!results) return;
      const items = ids(list().ids);
      const tracks = filter.trim() ? rank(items, filter) : items;
      results.innerHTML = trackTable(tracks);
      highlight();
      watch(results);
    });
    return;
  }
  if (el.matches(".seek")) player.seek(+el.value);
  if (el.matches(".volume input")) {
    s.volume = +el.value;
    const level = $("#level");
    if (level) level.textContent = Math.round(s.volume * 100) + "%";
    all(".volume input").forEach((i) => (i.value = s.volume));
    player.apply();
  }
  if (k && el.type !== "number") {
    if (k.startsWith("eq")) s.pref.eq[k[2]] = +el.value;
    else
      s.pref[k] =
        el.type === "checkbox"
          ? el.checked
          : el.type === "color"
            ? el.value
            : +el.value;
    if (k === "accent") {
      s.pref.auto = false;
      $("[data-pref=auto]").checked = false;
    }
    theme();
    player.apply();
    if (k === "discord") {
      if (s.pref.discord && !s.pref.client) run("discordId");
      presence();
    }
    if (
      k === "fast" ||
      k === "battery" ||
      k === "oled" ||
      k === "pcLight" ||
      k === "reduceTransparency"
    ) {
      // The settings panel is already mounted. Keep the scroll position and focus.
      syncGlass();
      spectrum();
      lyricClock();
    }
  }
  save();
};
document.onchange = (e) => {
  const el = e.target;
  if (el === search || el.id === "filter") return;
  if (el.type === "number")
    el.value = s.pref[el.dataset.pref] = Math.min(
      +el.max,
      Math.max(+el.min, Math.round(+el.value)),
    );
  save();
};
search.oncompositionend = () => {
  if (view === "Search") typeSearch();
};
document.onkeydown = (e) => {
  if (e.target === search && !e.isComposing) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (view !== "Search") go("Search");
      else typeSearch(true);
      search.blur();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (search.value) {
        search.value = "";
        typeSearch(true);
      } else back();
      return;
    }
  }
  if (
    !navigator.mediaSession &&
    ["MediaTrackNext", "MediaTrackPrevious", "MediaPlayPause"].includes(e.key)
  ) {
    e.preventDefault();
    run(
      {
        MediaTrackNext: "next",
        MediaTrackPrevious: "prev",
        MediaPlayPause: "toggle",
      }[e.key],
    );
    return;
  }
  if (
    e.code === "Space" &&
    e.target.closest("button:focus-visible") &&
    dock?.open &&
    !e.target.closest(".grip")
  )
    return;
  if (dialog.open || e.target.matches("input,textarea")) return;
  if (e.key === "Escape") return back();
  if (
    e.code === "Space" ||
    (e.ctrlKey && ["ArrowLeft", "ArrowRight", "KeyK"].includes(e.code))
  ) {
    e.preventDefault();
    run(
      { Space: "toggle", ArrowLeft: "prev", ArrowRight: "next", KeyK: "nav:2" }[
        e.code
      ],
    );
  }
};
function status() {
  $("#status").textContent = navigator.onLine ? "Online" : "Offline";
}
ononline = onoffline = status;

onpagehide = saveNow;
let clearHidden;
function releaseHiddenArt() {
  if (!document.hidden) return;
  for (const img of observed) {
    delete img.dataset.visible;
    img.removeAttribute("src");
  }
  trimArt(0);
  pagesCache.clear();
}
document.onvisibilitychange = () => {
  clearTimeout(clearHidden);
  document.body.classList.toggle("hidden", document.hidden);
  lyricClock();
  syncGlass();
  if (document.hidden) {
    spectrum();
    saveNow();
    waiting.clear();
    // A quick Alt+Tab should not require decoding every cover again.
    if (pcLight()) clearHidden = setTimeout(releaseHiddenArt, 12000);
    else releaseHiddenArt();
  } else {
    observer.disconnect();
    for (const img of observed) observer.observe(img);
    tick();
    spectrum();
  }
};
async function startApp() {
  try {
    const v = await load();
    if (!v || typeof v !== "object" || Array.isArray(v)) throw Error();
    for (const k of ["tracks", "lists", "queue", "likes", "recent"])
      if (k in v && !Array.isArray(v[k])) throw Error();
    if (
      v.tracks?.some(
        (t) =>
          typeof t?.id !== "string" ||
          !/^[\w-]+$/.test(t.id) ||
          typeof t.title !== "string",
      ) ||
      v.lists?.some((p) => !Array.isArray(p?.ids))
    )
      throw Error();
    const pref = defaults();
    for (const k of Object.keys(pref)) {
      let value = v.pref?.[k];
      if (k === "eq" && Array.isArray(value) && value.length === 5)
        value = value.flatMap((v) => [v, v]);
      if (
        typeof value === typeof pref[k] &&
        (k !== "eq" ||
          (Array.isArray(value) &&
            value.length === 10 &&
            value.every(Number.isFinite)))
      )
        pref[k] = value;
    }
    for (const [k, min, max] of [
      ["scale", 85, 120],
      ["motion", 0, 180],
      ["glass", 20, 95],
      ["blur", 0, 46],
      ["fade", 0, 10],
    ])
      if (pref[k] < min || pref[k] > max) pref[k] = defaults()[k];
    if (typeof v.volume !== "number" || v.volume < 0 || v.volume > 1)
      v.volume = 0.75;
    if (
      !["Glass", "Studio", "Light", "Dark"].includes(pref.theme) ||
      pref.scale < 85 ||
      pref.scale > 120 ||
      !/^#[0-9a-f]{6}$/i.test(pref.accent)
    )
      Object.assign(pref, defaults());
    Object.assign(s, v, { pref });
    previous = structuredCloneSafe(s.lists);
    if (!Array.isArray(s.follows)) s.follows = [];
    if (!s.book || typeof s.book !== "object" || Array.isArray(s.book))
      s.book = {};
    if (Array.isArray(v.searchHistory))
      recentQueries.push(
        ...v.searchHistory
          .filter((x) => typeof x === "string" && x.length <= 150)
          .slice(0, 8),
      );
    // Retain previous playlist and like metadata without requesting retired streams.
    s.queue = s.queue.filter((id) => !isLegacy(id));
    if (isLegacy(s.id)) {
      s.id = null;
      s.time = 0;
    }
    local = new Map(s.tracks.map((t) => [t.id, t]));
    if (Array.isArray(s.online))
      for (const t of s.online)
        if (isMusicId(t?.id) && typeof t.title === "string") local.set(t.id, t);
    try {
      const pos = JSON.parse(localStorage.getItem("luma-position"));
      if (
        pos &&
        local.has(pos.id) &&
        s.id === pos.id &&
        Number.isFinite(pos.time) &&
        pos.time >= 0
      )
        s.time = pos.time;
    } catch {}
  } catch {
    readonly = true;
    toast("Library unreadable. Saving disabled to protect existing data.");
  }
  if (native)
    setTimeout(() => {
      if (s.pref.updates) releasesCheck(false);
      if (s.radarAuto && !privateSession) radar(false).catch(() => {});
    }, 12000);
  status();
  theme();
  navigation();
  draw();
  bar();
}
if (native) listen("luma-control", (e) => run(e.payload)).catch(() => {});

if (native && /Android/i.test(navigator.userAgent))
  onBackButtonPress(async () => {
    if (dialog.open || dock?.open || historyStack.length || view !== "Home")
      back();
    else {
      saveNow();
      await chain;
      await exit(0);
    }
  }).catch(() => toast("Use the on-screen back button."));

import { download } from "./platform.js";
import qr from "qrcode-generator";
let previous = [],
  privateSession = false,
  background = "",
  bgToken = 0,
  lastMobile = "",
  mobilePrefs = "",
  dragged;
const structuredCloneSafe = (v) => JSON.parse(JSON.stringify(v));
function snapshots() {
  const versions = (s.versions ??= {});
  const byList = new Map(s.lists.map((item) => [item.id, item]));
  for (const old of previous) {
    const now = byList.get(old.id);
    if (!now || JSON.stringify(old) !== JSON.stringify(now))
      versions[old.id] = [old, ...(versions[old.id] || [])].slice(0, 5);
  }
  previous = structuredCloneSafe(s.lists);
}
function arrangeHome() {
  const host = $(".home-view"),
    parts = [...host.querySelectorAll(":scope > .shelf")];
  const order = s.order || [];
  const rank = (n) => {
    const i = order.indexOf(n.dataset.keyOrder);
    return i < 0 ? 100 : i;
  };
  for (const n of parts.sort((a, b) => rank(a) - rank(b))) {
    host.insertBefore(n, $("#home-picks"));
    const head = n.querySelector("h2");
    head.draggable = true;
    head.ondragstart = (ev) => {
      dragged = n;
      ev.dataTransfer.setData("text/plain", n.dataset.keyOrder);
    };
    head.ondragend = () => (dragged = null);
    n.ondragover = (e) => {
      if (dragged) e.preventDefault();
    };
    n.ondrop = (e) => {
      if (!dragged || dragged === n) return;
      e.preventDefault();
      host.insertBefore(dragged, n);
      s.order = [...host.querySelectorAll(":scope > .shelf")].map(
        (v) => v.dataset.keyOrder,
      );
      save();
    };
  }
}
function applyStyle(pref) {
  const b = document.body;
  b.classList.toggle("blackout", pref.oled);
  b.classList.toggle("liveArt", pref.animate && !staticGlass());
  b.classList.toggle("railSide", pref.rail);
  b.style.setProperty("--reflection", String(pref.reflect / 350));
  b.style.fontFamily = pref.font;
  b.classList.toggle("motion22", pref.canvas22 && !pref.oled && !staticGlass());
  b.style.setProperty("--lyrics-font", pref.lyricFont || "inherit");
  b.style.setProperty("--lyrics-size", pref.lyricSize + "px");
  b.style.setProperty("--lyrics-align", pref.lyricAlign);
  const next =
    pref.fast ||
    pref.battery ||
    pref.oled ||
    (staticGlass() && pref.bg.startsWith("video"))
      ? ""
      : pref.bg;
  if (next !== background) {
    background = next;
    const ticket = ++bgToken;
    const old = $("#wall");
    if (old) {
      URL.revokeObjectURL(old.src);
      old.remove();
    }
    if (next)
      media(next)
        .then((blob) => {
          if (!blob || ticket !== bgToken) return;
          const v = document.createElement(
            next.startsWith("video") ? "video" : "img",
          );
          v.id = "wall";
          v.muted = true;
          v.autoplay = true;
          v.loop = true;
          v.playsInline = true;
          v.src = URL.createObjectURL(blob);
          b.prepend(v);
        })
        .catch(toast);
  }
  if (window.LumaAudio) {
    const { shake, headphones, reverseKeys, battery, material, lockLyrics } =
      pref;
    const data = JSON.stringify({
      request: "0",
      op: "options",
      shake,
      headphones,
      reverseKeys,
      battery,
      material,
      lockLyrics,
    });
    if (
      data !== mobilePrefs &&
      (mobilePrefs ||
        shake ||
        headphones ||
        reverseKeys ||
        battery ||
        material ||
        lockLyrics)
    ) {
      mobilePrefs = data;
      window.LumaAudio.postMessage(data);
    }
  }
}
function mobileLine() {
  if (!s.pref.lockLyrics || !window.LumaAudio) return;
  const lines = player.current?.lines || [];
  let i = 0;
  while (i < lines.length && lines[i].t <= player.time) i++;
  const line = lines[i - 1]?.text || "";
  if (lastMobile !== line) {
    lastMobile = line;
    window.LumaAudio.postMessage(
      JSON.stringify({ request: "0", op: "line", line }),
    );
  }
}
const tool = (a, l) => pill("x" + a, null, l);
function plusSettings(field) {
  return (
    '<h2>Luma 2.6.1</h2><div class="actions">' +
    act23("Hub", "Open hub") +
    act23("Studio", "Theme studio") +
    act23("Cloud", "Library sync") +
    act23("Radar", "Radar") +
    act23("Panel", "Queue sidebar") +
    '</div><h2>Luma Studio</h2><div class="actions">' +
    feature("Transfer", "Luma Transfer") +
    feature("Vault", "Luma Vault") +
    feature("Duplicates", "Find duplicates") +
    tool("Party", "Listening party") +
    tool("Friends", "Listening profiles") +
    tool(
      "Private",
      privateSession ? "End private session" : "Private session",
    ) +
    tool("Recover", "Playlist history") +
    tool("Backup", "Export .luma") +
    tool("Restore", "Import .luma") +
    '</div><h2>Personalize</h2><div class="actions">' +
    tool("Background", "Image or video") +
    tool("ClearBG", "Clear background") +
    tool("Font", "System font") +
    tool("Theme", "Export theme") +
    tool("ImportTheme", "Load theme") +
    tool("Order", "Reset home order") +
    "</div><p>Drag a shelf heading on Home to move it above another shelf.</p>" +
    field("oled", "OLED black") +
    field("rail", "Narrow sidebar") +
    field("reflect", "Glass reflections", "range") +
    field("canvas22", "Luma Canvas · moving artwork") +
    field("animate", "Animate playlist covers") +
    (window.LumaAudio
      ? "<h2>Android playback</h2>" +
        field("lockLyrics", "Show lyric lines on lock screen") +
        field("material", "Use system accent") +
        field("shake", "Shake to shuffle") +
        field("headphones", "Resume on headphone connection") +
        field("reverseKeys", "Swap headset next and previous") +
        field("battery", "Battery saver") +
        tool("Bed", "Bedtime · 30 min")
      : "")
  );
}
function themeData(pref) {
  const {
    theme,
    accent,
    scale,
    glass,
    blur,
    motion,
    reflect,
    font,
    oled,
    animate,
    rail,
  } = pref;
  if (
    !["Glass", "Studio", "Dark", "Light"].includes(theme) ||
    !/^#[a-f0-9]{6}$/i.test(accent) ||
    typeof font !== "string" ||
    font.length > 90 ||
    ![oled, animate, rail].every((v) => typeof v === "boolean") ||
    ![
      [scale, 85, 120],
      [glass, 20, 95],
      [blur, 0, 46],
      [motion, 0, 180],
      [reflect, 0, 100],
    ].every(([x, a, b]) => Number.isFinite(x) && x >= a && x <= b)
  )
    throw Error("Invalid theme");
  return {
    theme,
    accent,
    scale,
    glass,
    blur,
    motion,
    reflect,
    font,
    oled,
    animate,
    rail,
    auto: false,
  };
}
const cleanSong = (t) => ({
  id: t.id,
  title: String(t.title || "Untitled").slice(0, 160),
  artist: String(t.artist || "").slice(0, 100),
  kind: "Music",
});
const onlineSongs = (tracks) =>
  tracks.filter((t) => /^yt_[\w-]{11}$/.test(t?.id)).map(cleanSong);
let restoreData;
async function extended(k, a, p) {
  const t = byId(a),
    pref = s.pref;
  switch (k) {
    case "xPrivate":
      privateSession = !privateSession;
      Object.defineProperty(s, "privateSession", {
        value: privateSession,
        configurable: true,
        enumerable: false,
      });
      if (privateSession) leaveParty();
      presence();
      break;
    case "xBed":
      sleepUntil = Date.now() + 1800000;
      pref.battery = true;
      player.a?.send?.("sleep", { until: sleepUntil });
      toast("Playback stops in 30 minutes");
      break;
    case "xOrder":
      s.order = [];
      break;
    case "xFont":
      return popup(
        '<h2>Installed font family</h2><input id="family" maxlength="90" placeholder="Segoe UI" value="' +
          esc(pref.font) +
          '">' +
          tool("SetFont", "Apply"),
      );
    case "xSetFont":
      pref.font = $("#family").value.trim();
      break;
    case "xBackground":
      await pick(
        ["jpg", "jpeg", "webp", "png", "mp4", "webm"],
        false,
        async (file) => {
          if (file.size > 32 * 1024 * 1024) throw Error("Maximum 32 MiB");
          const key =
            (/\.(webm|mp4)$/i.test(file.name) ? "video" : "image") +
            crypto.randomUUID();
          await media(key, file);
          if (pref.bg) await media(pref.bg, null);
          pref.bg = key;
        },
      );
      break;
    case "xClearBG":
      if (pref.bg) await media(pref.bg, null);
      pref.bg = "";
      break;
    case "xTheme":
      return download("Luma.theme.json", themeData(pref));
    case "xImportTheme":
      await pick(["json"], false, async (f) =>
        Object.assign(pref, themeData(JSON.parse(await f.text()))),
      );
      break;
    case "xEdit":
      return popup(
        "<h2>" +
          esc(t.title) +
          "</h2>" +
          tool("Art:" + a, "Custom artwork") +
          (t.artist ? tool("Artist:" + a, "Pin / unpin artist") : "") +
          (t.album ? tool("Album:" + a, "Pin / unpin album") : "") +
          (isMusicId(a)
            ? ""
            : ["title", "artist", "album"]
                .map(
                  (v) =>
                    "<label>" +
                    v +
                    '<input maxlength="160" id="edit-' +
                    v +
                    '" value="' +
                    esc(t[v]) +
                    '"></label>',
                )
                .join("") + tool("Tags:" + a, "Save library metadata")),
      );
    case "xTags":
      for (const v of ["title", "artist", "album"])
        t[v] = $("#edit-" + v).value.trim() || t[v];
      break;
    case "xArt":
      await pick(["png", "jpg", "jpeg", "webp"], false, async (file) => {
        const key = crypto.randomUUID();
        t.color = await cover(file, key);
        if (t.custom) await removeData(t.custom);
        t.custom = key;
      });
      break;
    case "xArtist":
    case "xAlbum": {
      const kind = k.slice(1).toLowerCase(),
        name = t[kind];
      s.pins ??= [];
      const i = s.pins.findIndex((v) => v.kind === kind && v.name === name);
      if (i < 0) s.pins.push({ kind, name });
      else s.pins.splice(i, 1);
      break;
    }
    case "xPinOpen": {
      const v = s.pins[+a];
      return go(v.kind, v.name);
    }
    case "xTools":
      return popup(
        "<h2>" +
          esc(p.name) +
          "</h2>" +
          feature("Folder", "Move to folder") +
          feature("Lock", "Move to Vault") +
          feature("Collab", "Collaborate") +
          tool("Bulk", "Select songs") +
          tool("Title", "Sort by title") +
          tool("ByArtist", "Sort by artist") +
          tool("Recover", "Recover a version") +
          tool("Share", "Share link and QR"),
      );
    case "xTitle":
    case "xByArtist": {
      const key = k == "xTitle" ? "title" : "artist";
      p.ids.sort((x, y) =>
        String(byId(x)?.[key]).localeCompare(String(byId(y)?.[key])),
      );
      break;
    }
    case "xBulk":
      return popup(
        "<h2>Select songs</h2>" +
          tool("Remove", "Remove selected") +
          tool("Queue", "Queue selected") +
          ids(p.ids)
            .map(
              (v) =>
                "<label>" +
                esc(v.title) +
                '<input type="checkbox" name="bulk" value="' +
                esc(v.id) +
                '"></label>',
            )
            .join(""),
      );
    case "xRemove":
    case "xQueue": {
      const sel = all('[name="bulk"]:checked').map((v) => v.value);
      if (k == "xQueue") s.queue = [...new Set([...s.queue, ...sel])];
      else p.ids = p.ids.filter((v) => !sel.includes(v));
      break;
    }
    case "xRecover":
      return popup(
        "<h2>Playlist history</h2><p>Restore as a copy. Covers and removed audio files are excluded.</p>" +
          (Object.values(s.versions || {})
            .flat()
            .map((v, i) =>
              tool("Version:" + i, v.name + " · " + v.ids.length + " tracks"),
            )
            .join("") || "No previous versions"),
      );
    case "xVersion": {
      const old = Object.values(s.versions).flat()[+a];
      s.lists.unshift({
        id: crypto.randomUUID(),
        name: old.name + " · restored",
        ids: old.ids.filter(byId),
      });
      save();
      return go("Playlists");
    }
    case "xBackup":
      saveNow();
      return download("Library.luma", {
        format: "Luma1",
        lists: s.lists,
        tracks: s.tracks,
        online: s.online,
        likes: s.likes,
        follows: s.follows,
        queue: s.queue,
        book: s.book,
        recent: s.recent,
        theme: themeData(pref),
        versions: s.versions,
      });
    case "xRestore":
      return pick(["luma"], false, async (file) => {
        const data = JSON.parse(await file.text());
        if (
          data.format !== "Luma1" ||
          !Array.isArray(data.lists) ||
          !data.lists.every(
            (l) => Array.isArray(l.ids) && typeof l.name === "string",
          ) ||
          !Array.isArray(data.online) ||
          !Array.isArray(data.likes) ||
          !Array.isArray(data.follows)
        )
          throw Error("Invalid library");
        themeData(data.theme);
        restoreData = data;
        popup(
          "<h2>Merge " +
            data.lists.length +
            " playlists?</h2><p>Adds copies, likes, follows and online titles. Applies the saved theme. Local audio must already exist on this device. Listening history and queue stay unchanged. Encrypted playlists remain in their original Vault.</p>" +
            tool("Merge", "Merge"),
        );
      });
    case "xMerge": {
      const data = restoreData;
      restoreData = null;
      for (const v of onlineSongs(data.online))
        if (!local.has(v.id)) local.set(v.id, v);
      for (const v of data.lists)
        s.lists.push({
          id: crypto.randomUUID(),
          name: v.name.slice(0, 150),
          ids: v.ids.filter(byId),
        });
      s.likes = [...new Set([...s.likes, ...data.likes.filter(byId)])];
      s.follows = [
        ...new Set([
          ...s.follows,
          ...data.follows.filter((v) => typeof v === "string"),
        ]),
      ];
      Object.assign(pref, themeData(data.theme));
      break;
    }
    default:
      return social(k, p);
  }
  snapshots();
  save();
  theme();
  draw();
}
let party = null;
function leaveParty() {
  if (party) clearInterval(party.timer);
  party = null;
  drawSide();
}
const artists = () =>
  [
    ...new Set(
      ids(s.likes)
        .map((v) => v.artist)
        .filter(Boolean),
    ),
  ].slice(0, 12);
async function syncParty(room, add, message) {
  if (room.busy || privateSession || party !== room) return;
  room.busy = true;
  try {
    const track = onlineSongs([player.current])[0];
    const response = await fetch(room.url + "/room", {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: room.id,
        host: room.host,
        member: room.member,
        message,
        activity: room.activity ? track : undefined,
        handoff: !!room.handoff,
        takeover: !!room.handoff && room.live && !room.host,
        name: room.name,
        artists: artists(),
        tracks: room.id ? undefined : room.tracks,
        add,
        state: room.host
          ? room.live
            ? { track, playing: player.playing, time: player.time }
            : { track: null }
          : undefined,
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw Error("Invitation expired or unavailable");
    const data = await response.json();
    if (room !== party) return;
    if (!/^[a-f0-9]{48}$/.test(data.id)) throw Error("Invalid room");
    if (data.host) room.host = data.host;
    room.messages = data.messages || [];
    room.id = data.id;
    room.members = data.members;
    if (dialog.open && $("#messages23"))
      $("#messages23").innerHTML = chatLines();
    if (s.side23 && $("#panel23")) drawSide();
    room.tracks = onlineSongs(data.tracks.slice(0, 100));
    for (const t of room.tracks) if (!byId(t.id)) local.set(t.id, t);
    if (room.collab) {
      const shared = s.lists.find((p) => p.id === room.collab);
      const list = room.tracks.map((v) => v.id);
      if (shared && String(shared.ids) !== String(list)) {
        shared.ids = list;
        save();
        if (view === "Mix" && arg === shared.id) draw();
      }
    }
    if (!room.live) return;
    s.queue = room.tracks.map((t) => t.id);
    if (!room.host && data.state && !player.pending) {
      const st = data.state,
        t = onlineSongs([st.track])[0];
      if (!t) return;
      if (!byId(t.id)) local.set(t.id, t);
      const pos = +st.time + (st.playing ? (data.now - st.at) / 1000 : 0);
      if (!Number.isFinite(pos) || pos < 0 || pos > 86400) return;
      if (!st.playing) player.pause();
      else if (player.current?.id !== t.id) await player.play(t.id, pos);
      else {
        if (Math.abs(player.time - pos) > 2) player.seek(pos);
        if (!player.playing) await player.toggle(true);
      }
    }
  } finally {
    room.busy = false;
  }
}
function showParty() {
  if (!party) return;
  const link = party.url + "/#" + party.id,
    code = qr(0, "M");
  code.addData(link);
  code.make();
  const mine = artists();
  popup(
    '<h2>Listening party</h2><p>Anyone with this link can join and add songs for 24 hours.</p><div class="qr">' +
      code.createSvgTag({ scalable: true }) +
      '</div><input readonly value="' +
      esc(link) +
      '"><p>' +
      party.tracks.length +
      " songs · " +
      party.members
        .map((v) => {
          const total = new Set([...mine, ...v.artists]).size;
          return (
            esc(v.name) +
            " " +
            (total
              ? Math.round(
                  (100 * mine.filter((a) => v.artists.includes(a)).length) /
                    total,
                ) + "%"
              : "—")
          );
        })
        .join(", ") +
      "</p>" +
      tool(
        "Live",
        party.live ? "Stop syncing" : "Sync playback and replace queue",
      ) +
      act23("Chat", "Room chat") +
      act23(
        "Activity",
        party.activity ? "Hide my song" : "Show my song in activity",
      ) +
      act23(
        "Handoff",
        party.handoff ? "Disable auto handoff" : "Enable auto handoff",
      ) +
      feature("Blend", "Luma Blend") +
      feature("Collaborative", "Save collaborative playlist") +
      tool("AddLive", "Add current song") +
      tool("Keep", "Save playlist") +
      tool("Party", "Refresh members") +
      tool("Leave", "Leave"),
  );
}
async function social(k, p) {
  if (privateSession) return toast("End private listening to share");
  if (k === "xFriends")
    return popup(
      '<h2>Listening profiles</h2><p>Publish a snapshot of your nickname, liked artists and current YouTube song for 24 hours. Anyone with its link can read it. Use a trusted relay.</p><input id="profileUrl" placeholder="HTTPS relay or profile link"><input id="profileName" maxlength="40" placeholder="Nickname">' +
        tool("Publish", "Publish profile") +
        tool("ViewProfile", "Open profile") +
        (s.friends || []).map((v, i) => tool("Friend" + i, v.name)).join(""),
    );
  if (k === "xPublish" || k === "xViewProfile" || k.startsWith("xFriend")) {
    const known = k.startsWith("xFriend") ? s.friends[+k.slice(7)] : null;
    const url = new URL(known?.link || $("#profileUrl").value.trim());
    if (url.protocol !== "https:" && url.origin !== "http://127.0.0.1:8147")
      throw Error("Use an HTTPS relay");
    const publish = k === "xPublish",
      id = url.hash.slice(1);
    if (!publish && !/^[a-f0-9]{48}$/.test(id)) throw Error("Invalid link");
    const res = await fetch(url.origin + "/profile", {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        publish
          ? {
              name: $("#profileName").value || "Guest",
              artists: artists(),
              track: onlineSongs([player.current])[0],
            }
          : { id },
      ),
    });
    if (!res.ok) throw Error("Profile unavailable");
    const data = await res.json();
    if (privateSession) return;
    if (!/^[a-f0-9]{48}$/.test(data.id) || !Array.isArray(data.artists))
      throw Error("Invalid profile");
    const link = url.origin + "/#" + data.id;
    const mine = artists(),
      common = mine.filter((v) => data.artists.includes(v)),
      total = new Set([...mine, ...data.artists]).size;
    if (!publish) {
      s.friends = [
        { name: String(data.name), link },
        ...(s.friends || []).filter((v) => v.link !== link),
      ].slice(0, 32);
      save();
    }
    return popup(
      "<h2>" +
        esc(data.name) +
        "</h2><p>" +
        esc(data.track?.title || "No recent song") +
        " · " +
        esc(data.artists.join(", ")) +
        "</p><p>" +
        (total
          ? Math.round((common.length * 100) / total) + "% shared taste"
          : "No comparison yet") +
        '</p><input readonly value="' +
        esc(link) +
        '">' +
        tool("Friends", "Profiles"),
    );
  }
  if (k === "xLeave") {
    leaveParty();
    return;
  }
  if (k === "xKeep") {
    s.lists.unshift({
      name: "Party mix",
      id: crypto.randomUUID(),
      ids: party.tracks.map((t) => t.id),
    });
    save();
    return go("Playlists");
  }
  if (k === "xLive") {
    party.live = !party.live;
    await syncParty(party);
    return showParty();
  }
  if (k === "xAddLive") {
    const t = onlineSongs([player.current])[0];
    if (!t) return toast("Play a YouTube song first");
    if (party.busy) return toast("Syncing, try again");
    await syncParty(party, t);
    return showParty();
  }
  if (party) return showParty();
  if (k === "xParty" || k === "xShare")
    return popup(
      "<h2>Listening party</h2><p>Use your own HTTPS relay or paste an invitation. Joining shares your nickname and up to 12 liked artists. Hosting shares the first 100 YouTube tracks from " +
        (k === "xShare" ? "this playlist" : "your queue") +
        ' and, during sync, your playing title and position.</p><input id="relay" placeholder="https://your-relay.example"><input id="nick" maxlength="40" placeholder="Nickname">' +
        tool(k === "xShare" ? "HostList" : "Host", "Host or join"),
    );
  if (k !== "xHostList" && k !== "xHost") return;
  const url = new URL($("#relay").value.trim()),
    id = url.hash.slice(1);
  if (
    (url.protocol !== "https:" && url.origin !== "http://127.0.0.1:8147") ||
    url.username ||
    url.password ||
    (id && !/^[a-f0-9]{48}$/.test(id))
  )
    throw Error("Check relay address");
  const room = (party = {
    id,
    url: url.origin,
    member: crypto.randomUUID(),
    name: $("#nick").value.trim() || "Guest",
    tracks: onlineSongs(ids(k === "xHostList" ? p.ids : s.queue)).slice(0, 100),
    members: [],
  });
  try {
    await syncParty(room);
    if (party !== room) return;
    room.timer = setInterval(
      () =>
        syncParty(room).catch((e) => {
          if (party === room) {
            leaveParty();
            toast(e);
          }
        }),
      1800,
    );
    showParty();
  } catch (e) {
    leaveParty();
    throw e;
  }
}

import {
  seal,
  openVault,
  blend,
  transfer,
  translate,
  lyricImage,
} from "./experience.js";
const feature = (key, name) => pill("z" + key, null, name);
let folder = "";
const folders = () => [
  ...new Set(s.lists.map((x) => x.folder).filter(Boolean)),
];
function folderTools() {
  if (!folders().includes(folder)) folder = "";
  return folders().length
    ? feature("Group:all", "All folders") +
        folders()
          .map((v, i) => feature("Group:" + i, (folder === v ? "✓ " : "") + v))
          .join("")
    : "";
}
function theatre(on) {
  if (document.body.classList.contains("immersive") === on) return;
  document.body.classList.toggle("immersive", on);
  if (
    native &&
    window.__TAURI_INTERNALS__?.metadata?.currentWindow &&
    !/Android/i.test(navigator.userAgent)
  )
    getCurrentWindow()
      .setFullscreen(on)
      .catch(() => {});
  else if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement)
    document.exitFullscreen().catch(() => {});
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) document.body.classList.remove("immersive");
});
function extraLine(t, i) {
  const side = t.harmony?.[i],
    tr = t.translation?.[i];
  return (
    (side ? '<div class="harmony22">♫ ' + esc(side) + "</div>" : "") +
    (tr ? '<div class="translation22">' + esc(tr) + "</div>" : "")
  );
}
const vaultPrompt = (key, label) =>
  popup(
    "<h2>" +
      label +
      '</h2><p>Vault encrypts playlist names and track references. Songs, playback history and existing exports remain separate. Keep your password. It cannot be recovered.</p><input id="vaultKey" autocomplete="off" type="password" placeholder="Password · at least 10 characters">' +
      (key === "Seal"
        ? '<input id="vaultRepeat" type="password" autocomplete="off" placeholder="Repeat password">'
        : "") +
      feature(key, label),
  );
async function experience(k, a, p) {
  const t = player.current,
    pref = s.pref;
  switch (k) {
    case "zArtist":
      mode = "Artists";
      search.value = s.artistHistory[+a];
      return go("Search");
    case "zGroup":
      folder = a === "all" ? "" : folders()[+a];
      return draw();
    case "zFolder":
      return popup(
        '<h2>Playlist folder</h2><input maxlength="64" id="folder22" placeholder="Blank to remove" value="' +
          esc(p.folder) +
          '">' +
          feature("Move", "Save folder"),
      );
    case "zMove":
      folder = p.folder = $("#folder22").value.trim();
      break;
    case "zDuplicates": {
      const groups = new Map();
      for (const song of s.tracks) {
        const key = normalize(song.title) + "|" + normalize(song.artist);
        const group = groups.get(key) || [];
        group.push(song);
        groups.set(key, group);
      }
      const results = [...groups.values()].filter((v) => v.length > 1);
      return popup(
        "<h2>Potential duplicates</h2><p>Matches by title and artist. Review different recordings before removing tracks.</p>" +
          (results.length
            ? results
                .flat()
                .map((v) =>
                  pill(
                    "menu:" + v.id,
                    Music2,
                    v.file + " · " + clock(v.duration),
                  ),
                )
                .join("")
            : "No matches"),
      );
    }
    case "zLock":
      return vaultPrompt("Seal", "Move to Vault");
    case "zVault":
      return popup(
        "<h2>Luma Vault</h2><p>Choose a protected playlist to restore it to the regular library.</p>" +
          ((s.vault || [])
            .map((_, i) => feature("Unlock:" + i, "Locked playlist " + (i + 1)))
            .join("") || "Use Manage inside a playlist to lock it."),
      );
    case "zUnlock":
      return vaultPrompt("Unseal:" + a, "Decrypt and restore");
    case "zSeal":
    case "zUnseal": {
      const field = $("#vaultKey"),
        password = field.value;
      field.value = "";
      if (readonly) throw Error("Library is read-only");
      if (k === "zSeal") {
        const confirm = $("#vaultRepeat");
        const match = confirm.value === password;
        confirm.value = "";
        if (!match) throw Error("Passwords differ");
        const item = await seal(
          { playlist: p, tracks: onlineSongs(ids(p.ids)) },
          password,
        );
        if (!s.lists.includes(p)) throw Error("Playlist changed");
        (s.vault ??= []).push(item);
        s.lists = s.lists.filter((v) => v !== p);
        previous = previous.filter((v) => v.id !== p.id);
        if (s.versions) delete s.versions[p.id];
      } else {
        const item = s.vault[+a],
          unlocked = await openVault(item, password);
        if (!s.vault.includes(item)) return;
        for (const v of onlineSongs(unlocked.tracks))
          if (!byId(v.id)) local.set(v.id, v);
        s.lists.unshift(unlocked.playlist);
        s.vault = s.vault.filter((v) => v !== item);
      }
      saveNow();
      folder = "";
      return go("Playlists");
    }
    case "zTransfer":
      return popup(
        "<h2>Luma Transfer</h2><p>Send up to 1,000 YouTube tracks and your current position as a queue file. Local files stay here. Opening a queue replaces the current queue.</p>" +
          feature("SendQueue", "Export queue") +
          feature("ReceiveQueue", "Open and play queue"),
      );
    case "zSendQueue": {
      const queue = onlineSongs(ids(s.queue)).slice(0, 1000);
      if (!queue.length) throw Error("Queue a YouTube track first");
      return download("Luma.queue.json", {
        format: "LumaQueue2",
        queue,
        current: s.id,
        seconds: queue.some((v) => v.id === s.id) ? player.time : 0,
      });
    }
    case "zReceiveQueue":
      return pick(["json"], false, async (f) => {
        const data = transfer(await f.text());
        for (const song of onlineSongs(data.queue))
          if (!byId(song.id)) local.set(song.id, song);
        s.queue = data.queue.map((v) => v.id);
        save();
        go("Playback Queue");
        await player.play(
          s.queue.includes(data.current) ? data.current : s.queue[0],
          data.seconds,
        );
      });
    case "zBlend": {
      if (!party) return;
      const members = party.members.filter((v) => v.member !== party.member);
      if (!members.length) throw Error("Invite a second listener first");
      return popup(
        "<h2>Luma Blend</h2><p>Combine liked artists using available songs from your library and the room.</p>" +
          members
            .map((v) => feature("Partner:" + party.members.indexOf(v), v.name))
            .join(""),
      );
    }
    case "zPartner": {
      const other = party.members[+a];
      const mix = blend([...local.values()], artists(), other.artists);
      if (!mix.length)
        throw Error("No tracks from these artists are available");
      s.lists.unshift({
        name: "Blend · " + other.name,
        id: crypto.randomUUID(),
        ids: mix,
      });
      save();
      folder = "";
      return go("Playlists");
    }
    case "zCollab":
      if (party)
        throw Error("Leave your current party before hosting this playlist");
      return social("xShare", p);
    case "zCollaborative": {
      if (!party) return;
      if (!party.collab) {
        party.collab = crypto.randomUUID();
        s.lists.unshift({
          name: "Live · " + party.name,
          id: party.collab,
          ids: party.tracks.map((v) => v.id),
        });
        save();
      }
      toast("Shared additions sync while you stay in the room");
      return go("Mix", party.collab);
    }
    case "zLyrics":
      return popup(
        '<h2>Lyrics studio</h2><p>Tap any word to seek. Load a second LRC for backing vocals or a translated version.</p><label>Delay in ms<input type="number" id="lag22" min="-5000" max="5000" value="' +
          pref.lyricShift +
          '"></label><label>Font<input id="font22" maxlength="80" value="' +
          esc(pref.lyricFont) +
          '" placeholder="System"></label><label>Size<input id="size22" type="number" min="15" max="70" value="' +
          pref.lyricSize +
          '"></label><label>Alignment<select id="align22">' +
          ["left", "center", "right"]
            .map(
              (v) =>
                "<option " +
                (pref.lyricAlign === v ? "selected" : "") +
                ">" +
                v +
                "</option>",
            )
            .join("") +
          "</select></label>" +
          feature("Style", "Apply") +
          feature("Harmony", "Backing LRC") +
          feature("Translated", "Translated LRC") +
          feature("Translate", "Translate online") +
          feature("LineCard", "Save current line as PNG") +
          feature("ClearLayers", "Clear extra lines"),
      );
    case "zStyle":
      pref.lyricShift = Math.max(-5000, Math.min(5000, +$("#lag22").value));
      pref.lyricSize = Math.max(15, Math.min(70, +$("#size22").value));
      pref.lyricAlign = $("#align22").value;
      pref.lyricFont = $("#font22").value;
      break;
    case "zClearLayers":
      delete t.harmony;
      delete t.translation;
      break;
    case "zLineCard":
      if (!t.lines?.[activeLine]) throw Error("Play a lyric line first");
      return download(
        "Luma-lyric.png",
        await lyricImage(t, t.lines[activeLine].text, pref.accent),
      );
    case "zTranslate":
      return popup(
        '<h2>Translate lyrics</h2><p>This sends this song’s lyrics to your chosen LibreTranslate-compatible HTTPS service. It must support browser access and batch requests without an API key.</p><input id="endpoint22" placeholder="https://your-server/translate"><input id="lang22" value="hi" placeholder="Language code">' +
          feature("Request", "Send lyrics and translate"),
      );
    case "zRequest":
      if (!t?.lines?.length) throw Error("Load lyrics first");
      toast("Translating…");
      t.translation = await translate(
        t.lines,
        $("#endpoint22").value,
        $("#lang22").value,
      );
      break;
    case "zHarmony":
    case "zTranslated": {
      if (!t?.lines?.length) throw Error("Load lead lyrics first");
      await pick(["lrc"], false, async (f) => {
        if (f.size > 500000) throw Error("Lyrics too large");
        const rows = lrc(await f.text());
        if (!rows.length) throw Error("No timed lines");
        const layer = {};
        let i = 0;
        for (const line of rows) {
          while (i + 1 < t.lines.length && t.lines[i + 1].t <= line.t + 0.08)
            i++;
          layer[i] = [layer[i], line.text].filter(Boolean).join(" · ");
        }
        t[k === "zHarmony" ? "harmony" : "translation"] = layer;
      });
      break;
    }
  }
  save();
  theme();
  draw();
}

import { mix23, record23, releaseMatches, syncOrigin } from "./pulse.js";
const act23 = (id, name) => pill("v23" + id, null, name);
function pulseHome() {
  const buttons = [
    ["DJ", "Luma DJ"],
    ["Clips", "Clips"],
    ["Radar", "Radar"],
    ["Stats", "Stats"],
    ["Panel", "Up next"],
  ];
  return (
    '<section class="pulse23">' +
    act23("Hub", "✦  Hub") +
    buttons
      .filter(([key]) => !(s.hidden23 || []).includes(key))
      .map(([key, name]) => act23(key, name))
      .join("") +
    "</section>"
  );
}
function mixTracks(period) {
  return mix23(
    [...local.values()].filter(
      (t) => !isLegacy(t.id) && (!t.kind || t.kind === "Music"),
    ),
    s.taste,
    s.likes,
    period,
  );
}
function chatLines() {
  return (
    (party?.messages || [])
      .map(
        (m) =>
          "<p><strong>" + esc(m.name) + "</strong> " + esc(m.text) + "</p>",
      )
      .join("") || "<p>Start the conversation.</p>"
  );
}
function drawSide() {
  let host = $("#panel23");
  if (!s.side23 || mini) {
    host?.remove();
    document.body.classList.remove("panelOpen");
    return;
  }
  if (!host) {
    host = document.createElement("section");
    host.id = "panel23";
    document.body.append(host);
  }
  document.body.classList.add("panelOpen");
  const y = host.scrollTop;
  const members = party?.members || [];
  host.innerHTML =
    '<div class="actions">' +
    act23("Panel", "Close") +
    act23("Save", "Clip here") +
    "</div><h2>Up next</h2>" +
    ids(
      s.queue.slice(
        Math.max(0, s.queue.indexOf(s.id) + 1),
        Math.max(0, s.queue.indexOf(s.id) + 1) + 30,
      ),
    )
      .map((t) => btn("v23Queued:" + t.id, Play, t.title, t.title, "song23"))
      .join("") +
    "<h2>Activity</h2>" +
    (members.length
      ? members
          .map(
            (v) =>
              "<p>" +
              esc(v.name) +
              "<br><small>" +
              esc(v.activity?.title || "In the room") +
              "</small></p>",
          )
          .join("") + act23("Chat", "Room chat")
      : tool("Party", "Join a room"));
  host.scrollTop = y;
}
let fadeFactor = 1;
function fadeSleep() {
  const left = (sleepUntil - Date.now()) / 1000;
  const ratio = sleepUntil ? Math.max(0, Math.min(1, left / 60)) : 1;
  if (ratio === fadeFactor || !player.a) return;
  fadeFactor = ratio;
  if (player.a.g && player.out) player.out.gain.value = s.volume * ratio;
  else player.a.volume = s.volume * ratio;
}
async function radar(manual) {
  if (privateSession)
    throw Error("Exit private listening before checking releases");
  if (!s.follows.length) {
    if (manual) toast("Follow artists from the song menu first");
    return;
  }
  if (!native) {
    if (manual) toast("Release checks require the installed Glass app");
    return;
  }
  const last = s.radarAt || 0;
  if (!manual && Date.now() - last < 6 * 3600000) return;
  const known = new Set((s.radar || []).map((t) => t.id));
  const incoming = [];
  const start = (s.radarCursor || 0) % s.follows.length;
  for (let i = 0; i < Math.min(5, s.follows.length); i++) {
    if (privateSession) return;
    const name = s.follows[(start + i) % s.follows.length];
    const results = await browseMusic(
      { mode: "Albums", q: name, page: "" },
      new AbortController(),
    );
    for (const v of releaseMatches(results.items, name))
      if (!known.has(v.id)) {
        incoming.push(v);
        known.add(v.id);
      }
  }
  if (privateSession) return;
  s.radar = [...incoming, ...(s.radar || [])].slice(0, 80);
  s.radarCursor = start + 5;
  s.radarAt = Date.now();
  save();
  if (incoming.length)
    toast(incoming.length + " newly found releases in Radar");
  if (manual) pulseAction("Radar");
}
async function librarySync23(upload) {
  const raw = $("#cloud23").value.trim(),
    url = syncOrigin(raw),
    id = new URL(raw).hash.slice(1);
  const pw = $("#cloudpass23").value;
  $("#cloudpass23").value = "";
  if (privateSession) throw Error("Exit private listening first");
  if (!upload && !/^[a-f0-9]{48}$/.test(id))
    throw Error("Paste the complete sync link");
  const data = upload
    ? {
        blob: await seal(
          {
            likes: s.likes.filter(isMusicId),
            follows: s.follows,
            lists: s.lists.map((v) => ({
              name: v.name,
              ids: v.ids.filter(isMusicId),
            })),
            online: onlineSongs(ids([...referencedIds()])),
          },
          pw,
        ),
      }
    : { id };
  if (JSON.stringify(data).length > 1150000)
    throw Error("Library exceeds the relay’s 1.1 MB limit");
  const res = await fetch(url + "/library", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Sync unavailable or expired");
  const v = await res.json();
  if (upload)
    return popup(
      '<h2>Sync link · 24 hours</h2><input readonly value="' +
        esc(url + "/#" + v.id) +
        '"><p>Open Library sync on the other device. Enter this link and your password.</p>',
    );
  const snapshot = await openVault(v.blob, pw);
  if (
    !Array.isArray(snapshot.online) ||
    !Array.isArray(snapshot.likes) ||
    !Array.isArray(snapshot.follows) ||
    !Array.isArray(snapshot.lists) ||
    !snapshot.lists.every(
      (l) => Array.isArray(l.ids) && typeof l.name === "string",
    )
  )
    throw Error("Invalid snapshot");
  for (const t of onlineSongs(snapshot.online))
    if (!byId(t.id)) local.set(t.id, t);
  s.likes = [...new Set([...s.likes, ...snapshot.likes.filter(byId)])];
  s.follows = [
    ...new Set([
      ...s.follows,
      ...snapshot.follows.filter((x) => typeof x === "string"),
    ]),
  ];
  for (const list of snapshot.lists) {
    const songIds = list.ids.filter(byId);
    if (
      !s.lists.some(
        (v) =>
          v.name === list.name &&
          JSON.stringify(v.ids) === JSON.stringify(songIds),
      )
    )
      s.lists.push({
        name: list.name.slice(0, 150),
        ids: songIds,
        id: crypto.randomUUID(),
      });
  }
  save();
  go("Playlists");
}
async function pulseAction(k, a) {
  if (k === "Queued" && s.queue.includes(a)) return player.play(a);
  switch (k) {
    case "Hub":
      return popup(
        "<h2>Luma Hub</h2><p>Made from your library, listening time and skips.</p>" +
          [
            ["DJ", "Play Luma DJ"],
            ["Mix:daily", "Daily mix"],
            ["Mix:week", "Weekly rotation"],
            ["Mix:month", "Monthly rotation"],
            ["Mix:deep", "Deep cuts"],
            ["Save", "Save a clip"],
            ["Clips", "My clips"],
            ["Stats", "Stats & memories"],
            ["Radar", "Release radar"],
            ["Studio", "Theme studio"],
            ["Widgets", "Customize Home"],
            ["Panel", "Queue & activity"],
            ["Cloud", "Library sync"],
          ]
            .map((v) => act23(...v))
            .join("") +
          tool("Party", "Listening party") +
          tool("Friends", "Luma Identity"),
      );
    case "DJ":
    case "Mix": {
      const tracks = mixTracks(a || "daily");
      if (!tracks.length) return toast("Add music to your library first");
      const order = tracks.map((t) => t.id);
      if (k === "DJ") {
        s.queue = order;
        s.random = false;
        s.repeat = 0;
        s.pref.radio = true;
        save();
        return player.play(order[0]);
      }
      s.lists.unshift({
        id: crypto.randomUUID(),
        name: "Luma · " + a + " · " + new Date().toLocaleDateString(),
        ids: order,
      });
      save();
      return go("Mix", s.lists[0].id);
    }
    case "Panel":
      s.side23 = !s.side23;
      drawSide();
      save();
      return;
    case "Save":
      if (!player.current) return toast("Play a song first");
      s.clips = [
        { id: s.id, at: Math.floor(player.time) },
        ...(s.clips || []),
      ].slice(0, 200);
      save();
      return toast("Saved at " + clock(player.time));
    case "Clips":
      return popup(
        "<h2>Clips</h2>" +
          ((s.clips || [])
            .map((v, i) =>
              byId(v.id)
                ? act23("Jump:" + i, clock(v.at) + " · " + byId(v.id).title)
                : "",
            )
            .join("") || "Save a moment while playing music."),
      );
    case "Jump": {
      const v = s.clips[+a];
      return player.play(v.id, v.at);
    }
    case "Stats": {
      const total = summary(s.book, "", byId);
      return popup(
        "<h2>Stats & memories</h2><p>" +
          Math.floor(total.seconds / 60) +
          " min · " +
          total.plays +
          " plays · " +
          total.artists.length +
          " artists</p>" +
          total.artists
            .slice(0, 5)
            .map((v, i) => "<p>" + (i + 1) + "  " + esc(v) + "</p>")
            .join("") +
          Object.keys(s.book)
            .reverse()
            .map((y) =>
              act23(
                "Memory:" + y,
                y +
                  " · " +
                  Math.floor(summary(s.book, y, byId).seconds / 60) +
                  " min",
              ),
            )
            .join("") +
          act23("ClearArt", "Release cached artwork"),
      );
    }
    case "Memory": {
      const tracks = summary(s.book, a, byId).tracks;
      if (!tracks.length) return toast("Tracks unavailable");
      s.queue = tracks.map((t) => t.id);
      return player.play(s.queue[0]);
    }
    case "ClearArt":
      for (const task of urls.values())
        Promise.resolve(task)
          .then((v) => {
            if (v?.startsWith("blob:")) URL.revokeObjectURL(v);
          })
          .catch(() => {});
      urls.clear();
      pagesCache.clear();
      draw();
      return;
    case "Widgets":
      return popup(
        "<h2>Home shortcuts</h2>" +
          ["DJ", "Clips", "Radar", "Stats", "Panel"]
            .map((v) =>
              act23(
                "Widget:" + v,
                ((s.hidden23 || []).includes(v) ? "Show " : "Hide ") + v,
              ),
            )
            .join(""),
      );
    case "Widget":
      s.hidden23 = (s.hidden23 || []).includes(a)
        ? s.hidden23.filter((v) => v !== a)
        : [...(s.hidden23 || []), a];
      save();
      draw();
      return pulseAction("Widgets");
    case "Radar":
      return popup(
        "<h2>Release radar</h2><p>Checks up to five followed artists at a time for recent albums and singles. Optional launch checks show in-app alerts.</p>" +
          act23("Scan", "Check now") +
          act23(
            "Auto",
            s.radarAuto ? "Disable launch checks" : "Check on launch",
          ) +
          (s.radar || [])
            .map((v, i) => act23("Album:" + i, v.title + " · " + v.artist))
            .join(""),
      );
    case "Scan":
      return radar(true);
    case "Auto":
      s.radarAuto = !s.radarAuto;
      save();
      return pulseAction("Radar");
    case "Album":
      return go("Release", s.radar[+a]);
    case "Studio": {
      popup(
        '<h2>Theme studio</h2><div id="swatch23">Luma • Now playing</div><label>Accent<input id="accent23" type="color" value="' +
          esc(s.pref.accent) +
          '"></label><label>Opacity<input id="opacity23" type="range" min="20" max="95" value="' +
          s.pref.glass +
          '"></label><label>Blur<input id="blur23" type="range" min="0" max="46" value="' +
          s.pref.blur +
          '"></label>' +
          act23("Theme", "Apply glass") +
          act23("Dock", s.dock23 === false ? "Float dock" : "Classic dock") +
          tool("Theme", "Export theme"),
      );
      const paint = () => {
        const sw = $("#swatch23");
        sw.style.background =
          "linear-gradient(120deg," + $("#accent23").value + ",#1a1526)";
        sw.style.opacity = $("#opacity23").value / 100;
        sw.style.boxShadow =
          "0 6px " + $("#blur23").value + "px " + $("#accent23").value + "66";
      };
      for (const n of all("dialog input")) n.oninput = paint;
      paint();
      return;
    }
    case "Dock":
      s.dock23 = s.dock23 === false;
      break;
    case "Theme":
      Object.assign(s.pref, {
        theme: "Glass",
        auto: false,
        accent: $("#accent23").value,
        glass: +$("#opacity23").value,
        blur: +$("#blur23").value,
      });
      break;
    case "Cloud":
      return popup(
        '<h2>Library sync</h2><p>Use your own HTTPS relay to send a password-encrypted snapshot of online playlist membership, titles, likes and follows for 24 hours. Opening a link merges these into this device. Vault, local media and listening data stay here.</p><input id="cloud23" placeholder="Relay origin or sync link"><input type="password" id="cloudpass23" placeholder="10+ character password" autocomplete="off">' +
          act23("Upload", "Create sync link") +
          act23("Merge", "Open link and merge"),
      );
    case "Upload":
    case "Merge":
      return librarySync23(k === "Upload");
    case "Chat":
      if (!party) return;
      return popup(
        '<h2>Room chat</h2><p>Everyone with the invitation can read messages. Nicknames are unverified.</p><div id="messages23">' +
          chatLines() +
          '</div><input id="message23" maxlength="300" placeholder="Write a message">' +
          act23("Post", "Send") +
          tool("Party", "Room"),
      );
    case "Post":
      if (party) {
        const msg = $("#message23").value.trim();
        if (party.busy) {
          pulseAction("Chat");
          $("#message23").value = msg;
          return toast("Syncing, tap Send again");
        }
        if (msg) await syncParty(party, null, msg);
        return pulseAction("Chat");
      }
      return;
    case "Activity":
      if (party) {
        party.activity = !party.activity;
        showParty();
      }
      return;
    case "Handoff":
      if (party) {
        party.handoff = !party.handoff;
        showParty();
        toast(
          "Enable sync on both devices. With handoff on, a synced guest can take over 15 seconds after host disconnects.",
        );
      }
      return;
  }
  theme();
  draw();
  save();
}
let swipe23 = null;
article.addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length === 1 && e.target.closest(".row"))
      swipe23 = e.touches[0];
    else swipe23 = null;
  },
  { passive: true },
);
article.addEventListener(
  "touchend",
  (e) => {
    if (!swipe23) return;
    const t = e.changedTouches[0],
      start = swipe23;
    swipe23 = null;
    const id = e.target.closest(".row")?.dataset.id;
    if (
      !id ||
      !byId(id) ||
      !t ||
      Math.abs(t.clientY - start.clientY) > 30 ||
      Math.abs(t.clientX - start.clientX) < 95
    )
      return;
    run((t.clientX > start.clientX ? "after:" : "like:") + id);
  },
  { passive: true },
);
installSpatial();
startApp();
