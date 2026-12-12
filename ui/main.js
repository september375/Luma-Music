import { onBackButtonPress, exit } from "@tauri-apps/api/app";
import {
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
  ArrowUpRight,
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
  call,
  native,
  load,
  persist,
  cover,
  song,
  media,
  pick,
  exportList,
  youtube,
} from "./platform.js";
import { clock, move, lrc, shuffle, playlist } from "./model.js";
import { Player } from "./audio.js";
const $ = (x) => document.querySelector(x),
  all = (x) => [...document.querySelectorAll(x)];
const article = $("article"),
  search = $("#search"),
  dialog = $("dialog");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const icon = (i) =>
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
];
const defaults = () => ({
  theme: "Glass",
  auto: true,
  accent: "#ff7085",
  glass: 65,
  blur: 28,
  motion: 100,
  scale: 100,
  fast: false,
  compact: false,
  collapsed: false,
  eq: [0, 0, 0, 0, 0],
  fade: 0,
  region: "IN",
  limit: 64,
});
let s = {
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
function saveNow() {
  clearTimeout(saveTimer);
  if (readonly) return;
  const data = JSON.stringify(s);
  chain = chain.then(() => persist(data)).catch(toast);
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 160);
}
let rowLimit = 80;
let view = "Home",
  arg = "",
  mode = "Videos",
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
    if (
      ["Now Playing", "Recently Played", "Lyrics", "Playback Queue"].includes(
        view,
      )
    )
      draw();
    else highlight();
  },
  tick,
  toast,
);
const byId = (id) => local.get(id),
  ids = (arr) => arr.map(byId).filter(Boolean),
  list = () => s.lists.find((p) => p.id === arg);
const mobile = () =>
  matchMedia("(max-width: 760px), (pointer:coarse) and (max-height:520px)")
    .matches;
function theme() {
  const p = s.pref,
    b = document.body,
    r = b.style;
  b.dataset.theme = p.theme;
  for (const k of ["fast", "compact", "collapsed"])
    b.classList.toggle(k, !!p[k]);
  b.classList.toggle("mini", mini);
  r.setProperty("--accent", (p.auto && player.current?.color) || p.accent);
  r.setProperty("--glass", p.glass / 100);
  r.setProperty("--blur", p.fast ? "0px" : p.blur + "px");
  r.setProperty("--speed", p.fast ? "0s" : p.motion * 2.5 + "ms");
  document.documentElement.style.fontSize = p.scale * 0.15 + "px";
}
function navigation() {
  const at = pages.indexOf(view);
  const before = $(".links")?.style.getPropertyValue("--at");
  const link = (i) =>
    btn("nav:" + i, symbols[i], pages[i], pages[i], i === at ? "selected" : "");
  $("aside").innerHTML =
    `<div class="brand"><img src="logo.svg"><strong>Luma Music</strong>${btn("collapse", PanelLeft, "Toggle sidebar")}</div><div class="links" style="--at:${at};--show:${at < 0 ? 0 : 1}">${pages.map((_, i) => link(i)).join("")}</div>`;
  if (before !== undefined && +before >= 0 && at >= 0) {
    const links = document.querySelector(".links");
    links.style.setProperty("--at", before);
    void links.offsetHeight;
    links.style.setProperty("--at", at);
  }
  document.querySelector("nav").innerHTML = [0, 1, 2, 3, 10].map(link).join("");
  $("#back").innerHTML = historyStack.length
    ? btn("back", ChevronLeft, "Back")
    : icon(AudioLines);
  $("#add").innerHTML = btn("import", Plus, "Import audio", "", "primary");
}
function go(v, a = "", push = true) {
  if (push && (view !== v || arg !== a))
    historyStack.push([view, arg, search.value, mode]);
  if (historyStack.length > 40) historyStack.shift();
  rowLimit = 80;
  view = v;
  arg = a;
  filter = "";
  if (v !== "Search") search.value = "";
  clearTimeout(debounce);
  generation++;
  if (native) call("cancel").catch(() => {});
  remote = [];
  problem = "";
  busy = false;
  next = "";
  article.scrollTop = 0;
  navigation();
  draw();
  bar();
  article.animate(
    [
      { opacity: 0.45, transform: "translateY(6px)" },
      { opacity: 1, transform: "none" },
    ],
    { duration: s.pref.fast ? 0 : s.pref.motion * 2 },
  );
  if (v === "Search") search.focus();
  if (
    v === "Discover" ||
    v === "Channel" ||
    v === "Playlist" ||
    (v === "Search" && search.value.trim())
  )
    query();
}
function back() {
  if (dialog.open) return dialog.close();
  const [v, a, q, m] = historyStack.pop() || ["Home", "", "", "Videos"];
  mode = m;
  search.value = q;
  go(v, a, false);
}
function art(t, large = false) {
  if (!t) return '<img class="logo" src="logo.svg" alt="">';
  const key =
    t.art || (t.color && t.id + ":" + (large && !s.pref.fast ? 640 : 144));

  const hue = [...String(t.title || t.name)].reduce(
    (h, c) => (h * 19 + c.charCodeAt(0)) % 360,
    13,
  );
  return `<span class="art" style="--h:${hue}">${icon(t.name ? ListMusic : Music2)}${key ? `<img alt="" data-key="${esc(key)}">` : ""}</span>`;
}
const urls = new Map();
const observer = new IntersectionObserver(
  async (entries) => {
    for (const e of entries) {
      const img = e.target,
        k = img.dataset.key;
      if (!e.isIntersecting) {
        img.removeAttribute("src");
        continue;
      }
      try {
        let task = urls.get(k);
        if (!task) {
          task = k.startsWith("https://")
            ? call("art", { path: k, limit: s.pref.limit })
            : media(k).then((b) => (b ? URL.createObjectURL(b) : ""));
          urls.set(k, task);
          if (urls.size > 72) {
            const first = urls.keys().next().value;
            urls
              .get(first)
              .then((u) => URL.revokeObjectURL(u))
              .catch(() => {});
            urls.delete(first);
          }
        }
        const url = await task;
        if (img.isConnected && url) img.src = url;
      } catch {
        urls.delete(k);
      }
    }
  },
  { rootMargin: "160px" },
);
function watch() {
  observer.disconnect();
  all("img[data-key]").forEach((i) => observer.observe(i));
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
function rows(tracks, order = false) {
  collection = tracks.map((t) => t.id);
  return (
    tracks
      .slice(0, rowLimit)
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
function home() {
  const t = ids(s.recent)[0] || s.tracks[0];
  return `<section class="hero"><canvas></canvas><div><small>${t ? "FROM YOUR LIBRARY" : "LUMA MUSIC"}</small><h2>${esc(t?.title || "Your sound, your space.")}</h2><p>${esc(t ? t.artist : "Bring your collection together or discover music on YouTube.")}</p><div class="actions">${t ? pill("play:" + t.id, Play, "Play", "white") : pill("import", Plus, "Import music", "white")}${pill("nav:1", Compass, "Discover")}</div></div>${t ? art(t, true) : ""}</section>
<h2>${s.recent.length ? "Recently played" : "Quick access"}</h2>${
    s.recent.length
      ? grid(
          ids(s.recent)
            .slice(0, 5)
            .map((t) => card(t, "play:" + t.id)),
        )
      : shortcuts([3, 6, 7])
  }
${s.tracks.length ? "<h2>Latest additions</h2>" + rows(s.tracks.slice(-12).reverse()) : ""}`;
}
function waves() {
  const c = $("canvas");
  if (!c) return;
  const w = (c.width = c.offsetWidth * 1.5),
    h = (c.height = c.offsetHeight * 1.5),
    ctx = c.getContext("2d");
  for (let i = 0; i < 84; i++) {
    ctx.beginPath();
    ctx.strokeStyle =
      "hsla(" + (20 - i * 0.56) + ",100%," + (83 - i * 0.38) + "%,.56)";
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= w; x += 3) {
      const z = x / w;
      ctx.lineTo(
        x,
        h *
          (0.55 +
            0.19 * Math.sin(z * 9 + i * 0.032) +
            0.19 * Math.cos(z * 6 - i * 0.025) +
            i * 0.004 -
            z * 0.26),
      );
    }
    ctx.stroke();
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
      pill("m3u", Import, "Import M3U") +
      "</div>" +
      grid(
        s.lists.map((p) =>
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
  let head = view === "Library" ? shortcuts([4, 5, 6, 7, 8, 9]) : "";
  if (view === "Mix") {
    const p = list();
    if (!p)
      return empty(
        "Playlist removed",
        "Return to Playlists.",
        pill("nav:6", ListMusic, "Playlists"),
      );
    head = `<div class="mix">${art(p, true)}<div><p>${esc(p.description)}</p><div class="actions">${pill("edit", Pencil, "Edit") + pill("append", Plus, "Add songs") + btn("export", Download, "Export M3U8") + btn("delete", Trash2, "Delete playlist")}</div></div></div><input id="filter" placeholder="Search this playlist" value="${esc(filter)}">`;
  }
  if (!s.tracks.length)
    return (
      head +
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
      ? ids(list().ids).filter((t) =>
          (t.title + " " + t.artist)
            .toLowerCase()
            .includes(filter.toLowerCase()),
        )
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
  if (!tracks.length)
    return (
      head +
      empty(
        "No tracks here yet",
        view === "Mix"
          ? "Add music or change your filter."
          : "Choose a song from your library.",
        pill("nav:3", Library, "Library"),
      )
    );
  return (
    head +
    '<div class="actions">' +
    pill("all", Play, "Play all", "primary") +
    pill("mix", Shuffle, "Shuffle") +
    "<small>" +
    tracks.length +
    " tracks</small></div>" +
    rows(tracks, view === "Playback Queue" || (view === "Mix" && !filter))
  );
}
function online() {
  const q = search.value.trim().toLowerCase();
  let out =
    view === "Search"
      ? '<div class="actions">' +
        ["Videos", "Artists", "Playlists"]
          .map((m) => pill("mode:" + m, null, m, mode === m ? "primary" : ""))
          .join("") +
        "</div>"
      : "";
  if (view === "Search" && !q)
    return (
      out +
      empty(
        "Find your next track",
        "Search your library and YouTube by title or artist.",
      )
    );
  if (view === "Search") {
    const found = s.tracks.filter((t) =>
      (t.title + " " + t.artist + " " + t.album).toLowerCase().includes(q),
    );
    if (found.length) out += "<h2>On this device</h2>" + rows(found);
  }
  if (view === "Channel") out += pill("channel", ArrowUpRight, "Open channel");
  out +=
    "<h2>YouTube · " +
    {
      Discover: "Trending music",
      Channel: "Channel playlists",
      Playlist: "Playlist videos",
      Search: mode,
    }[view] +
    "</h2>";
  out += grid(
    remote.map((t, i) =>
      card(
        {
          ...t,
          artist: [t.artist, t.duration?.replace("PT", "").toLowerCase()]
            .filter(Boolean)
            .join(" · "),
        },
        "remote:" + i,
      ),
    ),
  );
  if (problem)
    return (
      out +
      empty("Discovery unavailable", problem, pill("retry", Compass, "Retry"))
    );
  if (busy)
    return (
      out +
      '<div class="grid">' +
      '<div class="skeleton"></div>'.repeat(4) +
      "</div>"
    );
  return (
    out +
    (next
      ? pill("more", ChevronDown, "Load more")
      : !remote.length
        ? empty("No results", "Try another search or category.")
        : "")
  );
}
async function query(more = false) {
  const gen = ++generation;
  busy = true;
  problem = "";
  if (!more) {
    remote = [];
    next = "";
  }
  draw();
  try {
    const v = await call("browse", {
      mode: view === "Discover" ? "Trending" : view === "Search" ? mode : view,
      q: view === "Search" ? search.value.trim() : arg,
      page: next || "",
      region: s.pref.region,
      limit: s.pref.limit,
    });
    if (gen === generation) {
      remote.push(...v.items);
      next = v.next;
    }
  } catch (e) {
    if (gen === generation) problem = String(e);
  } finally {
    if (gen === generation) {
      busy = false;
      draw();
    }
  }
}
function draw() {
  collection = [];
  const title =
    view === "Mix"
      ? list()?.name
      : view === "album" || view === "artist"
        ? arg
        : view;
  article.innerHTML =
    (view === "Now Playing" ? "" : "<h1>" + esc(title) + "</h1>") +
    (view === "Home"
      ? home()
      : ["Discover", "Search", "Playlist", "Channel"].includes(view)
        ? online()
        : view === "Settings"
          ? settings()
          : view === "Now Playing"
            ? now()
            : view === "Lyrics"
              ? lyrics()
              : localPage());
  watch();
  waves();
  highlight();
  tick();
}
function highlight() {
  all(".row").forEach((r) =>
    r.classList.toggle("playing", r.dataset.id === s.id),
  );
}

function controls() {
  return (
    '<div class="controls">' +
    btn("random", Shuffle, "Shuffle", "", "extra " + (s.random ? "on" : "")) +
    btn("prev", SkipBack, "Previous") +
    btn(
      "toggle",
      player.playing ? Pause : Play,
      player.playing ? "Pause" : "Play",
      "",
      "round",
    ) +
    btn("next", SkipForward, "Next") +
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
function volume() {
  return `<span class="volume">${icon(Volume2)}<input aria-label="Volume" type="range" min="0" max="1" step=".01" value="${s.volume}"></span>`;
}
function like(id) {
  return btn(
    "like:" + id,
    Heart,
    s.likes.includes(id) ? "Unlike" : "Like",
    "",
    s.likes.includes(id) ? "on heart" : "",
  );
}
function bar() {
  const t = player.current || byId(s.queue[0]) || s.tracks[0];
  $("footer").innerHTML = t
    ? `<button class="summary" data-do="now">${art(t)}${label(t)}</button>${like(t.id)}<div class="center">${controls()}${progress()}</div><div class="tools">${volume() + btn("nav:9", ListEnd, "Playback queue") + btn("now", Expand, "Now playing") + btn("mini", mini ? Maximize2 : Minimize2, mini ? "Restore" : "Mini player")}</div>`
    : '<div class="summary">' +
      art() +
      "<b>Local player</b></div>" +
      pill("import", FileAudio, "Choose audio");
  watch();
  tick();
}
function now() {
  const t = player.current || byId(s.queue[0]) || s.tracks[0];
  return !t
    ? empty("Choose music", "Import your first track.", add)
    : `<section class="now">${art(t, true)}<div><small>NOW PLAYING</small><h2>${esc(t.title)}</h2><p>${esc(t.artist)}</p>${progress() + controls() + volume()}<div class="actions">${like(t.id) + btn("stop", Square, "Stop") + btn("lyrics", AudioLines, "Lyrics") + btn("nav:9", ListEnd, "Playback queue") + btn("nav:10", SlidersHorizontal, "Equalizer")}</div></div></section>`;
}
function lyrics() {
  const t = player.current;
  return !t
    ? empty("Play a local song", "Start playback to attach lyrics.")
    : pill("lrc", Import, "Load LRC file") +
        (t.lines?.length
          ? t.lines
              .map(
                (l, i) =>
                  `<button class="line" data-do="line:${i}">${esc(l.text)}</button>`,
              )
              .join("")
          : "<p>Choose a timestamped LRC file for this track.</p>");
}
let checkpoint = 0;
function tick() {
  const d =
    player.current?.duration ||
    byId(s.queue[0])?.duration ||
    s.tracks[0]?.duration ||
    0;
  all(".elapsed").forEach((e) => (e.textContent = clock(player.time)));
  all(".duration").forEach((e) => (e.textContent = clock(d)));
  all(".seek").forEach((e) => {
    e.max = d;
    e.value = player.time;
  });
  if (view === "Lyrics") {
    let at = -1;
    player.current?.lines?.forEach((l, i) => {
      if (l.t <= player.time) at = i;
    });
    all(".line").forEach((el, i) => {
      el.classList.toggle("on", at === i);
      if (at === i && at !== activeLine) el.scrollIntoView({ block: "center" });
    });
    activeLine = at;
  }
  if (player.playing && Date.now() - checkpoint > 10000) {
    checkpoint = Date.now();
    save();
  }
}
function settings() {
  const p = s.pref;
  const field = (k, l, type = "checkbox", a = 0, b = 100) =>
    `<label>${l}<input data-pref="${k}" type="${type}" ${type === "checkbox" ? (p[k] ? "checked" : "") : `min="${a}" max="${b}" value="${esc(k.startsWith("eq") ? p.eq[k[2]] : p[k])}"`}></label>`;
  return `<section class="panel"><h2>Appearance</h2><div class="actions">${["Glass", "Dark", "Light"].map((t) => pill("theme:" + t, p.theme === t ? Check : null, t, p.theme === t ? "primary" : "")).join("")}</div>
${field("fast", "Performance mode") + field("compact", "Compact player") + field("auto", "Match playing artwork") + field("accent", "Accent colour", "color") + field("scale", "Interface scale", "range", 85, 120) + field("motion", "Animation duration", "range", 0, 180)}
${p.theme === "Glass" ? field("glass", "Glass opacity", "range", 20, 95) + field("blur", "Frost radius", "range", 0, 46) : ""}
<h2>Playback</h2>${field("fade", "Crossfade · seconds", "number", 0, 10)}
${window.AudioContext ? p.eq.map((_, i) => field("eq" + i, [90, 350, 1000, 4000, 12000][i] + " Hz · ±10 dB", "range", -10, 10)).join("") : ""}
<h2>Discovery</h2><label>Country code<input value="${esc(p.region)}" id="region" maxlength="2"></label>
${field("limit", "Online cache · MiB", "number", 8, 512)}
<div class="actions">${pill("clear", Trash2, "Clear online cache") + pill("reset", Settings, "Restore defaults")}</div></section>`;
}
function popup(html) {
  dialog.innerHTML = btn("close", X, "Close") + html;
  if (!dialog.open) dialog.showModal();
  watch();
}
function editor(p, initial) {
  popup(
    `<h2>${p ? "Edit" : "Create"} playlist</h2><form><input name="title" placeholder="Playlist name" required maxlength="90" value="${esc(p?.name)}"><textarea name="details" maxlength="500" placeholder="Description">${esc(p?.description)}</textarea>${p ? '<div class="actions">' + pill("picture", ImagePlus, "Set cover") + (p.color ? pill("removeCover", Trash2, "Remove cover") : "") + "</div>" : ""}<button class="pill primary">Save playlist</button></form>`,
  );
  dialog.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target),
      name = f.get("title").trim();
    if (!name) return;
    const item = p || {
      id: crypto.randomUUID(),
      ids: initial ? [initial] : [],
    };
    item.name = name;
    item.description = f.get("details").trim();
    if (!p) s.lists.unshift(item);
    dialog.close();
    save();
    go("Mix", item.id);
  };
}
function menu(id) {
  const t = byId(id);
  popup(
    label(t) +
      pill("like:" + id, Heart, s.likes.includes(id) ? "Unlike" : "Like") +
      pill("enqueue:" + id, ListEnd, "Add to queue") +
      pill("after:" + id, SkipForward, "Play next") +
      pill("choose:" + id, ListMusic, "Add to playlist") +
      (["Mix", "Playback Queue"].includes(view)
        ? pill(
            "remove:" + id,
            Trash2,
            "Remove from " + (view === "Mix" ? "playlist" : "queue"),
          )
        : "") +
      pill("forget:" + id, Trash2, "Remove from library"),
  );
}
function ordering() {
  return view === "Mix" ? list().ids : s.queue;
}
function invalidate(id) {
  for (const size of [144, 640]) {
    const k = id + ":" + size;
    urls.get(k)?.then((u) => URL.revokeObjectURL(u));
    urls.delete(k);
  }
}
async function removeData(id) {
  invalidate(id);
  await Promise.all([144, 640].map((w) => media(id + ":" + w, null)));
}
async function showYouTube(track) {
  const id = track.id;
  if (!/^[A-Za-z0-9_-]{11}$/.test(id))
    return toast("Invalid YouTube video ID.");
  player.token++;
  player.pending = false;
  player.pause();
  dialog.classList.add("watch-video");
  popup(`<div class="player-head">${label(track)}</div><div class="video-slot"></div>
  <div class="player-help"><small>If playback is blocked, try YouTube directly.</small>
  ${pill("external:" + id, ArrowUpRight, "Open in YouTube")}</div>`);
  const slot = dialog.querySelector(".video-slot");
  const frame = document.createElement("iframe");
  frame.title = "YouTube · " + track.title;
  frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  dialog.addEventListener(
    "close",
    () => {
      frame.remove();
      dialog.classList.remove("watch-video");
    },
    { once: true },
  );
  try {
    const src =
      native && location.protocol === "tauri:"
        ? await call("player_shell", { id })
        : "https://www.youtube.com/embed/" +
          id +
          "?autoplay=1&playsinline=1&controls=1";
    if (!dialog.open || !slot.isConnected) return;
    frame.src = src;
    slot.append(frame);
  } catch {
    slot.textContent = "Could not start the in-app player.";
  }
}

async function action(code) {
  const [k, ...parts] = code.split(":"),
    a = parts.join(":"),
    i = Number(a),
    p = list();
  if (dialog.open && !["picture", "removeCover", "check"].includes(k))
    dialog.close();
  switch (k) {
    case "close":
      return;
    case "nav":
      return go(pages[i]);
    case "back":
      return back();
    case "collapse":
      s.pref.collapsed = !s.pref.collapsed;
      break;
    case "mode":
      mode = a;
      return go("Search");
    case "retry":
      return query();
    case "expand":
      rowLimit += 80;
      return draw();
    case "more":
      return query(true);
    case "remote": {
      const t = remote[i];
      if (t.kind === "Video") {
        return showYouTube(t);
      }
      return go(t.kind, t.id);
    }
    case "external":
      return youtube(a);
    case "channel":
      return youtube(arg, true);
    case "album":
    case "artist":
      return go(k, a);
    case "list":
      return go("Mix", a);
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
          bar();
          draw();
        },
      );
      if (count) go("Library");
      else toast("No new tracks added");
      return;
    }
    case "new":
      return editor(null, a);
    case "edit":
      return editor(p);
    case "picture":
      await pick(["png", "jpg", "jpeg", "webp"], false, async (f) => {
        p.color = await cover(f, p.id);
        invalidate(p.id);
        toast("Cover updated");
        dialog.close();
      });
      break;
    case "removeCover":
      await removeData(p.id);
      delete p.color;
      dialog.close();
      break;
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
      return exportList(ids(p.ids));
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
      s.queue = k === "mix" ? shuffle(collection) : [...collection];
      s.random = false;
      return player.play(a || s.queue[0]);
    case "play":
      s.queue = s.tracks.map((t) => t.id);
      return player.play(a);
    case "toggle":
      if (!s.id && !s.queue.length) s.queue = s.tracks.map((t) => t.id);
      return player.toggle();
    case "prev":
      return player.step(-1);
    case "next":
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
      return view === "Now Playing" ? back() : go("Now Playing");
    case "lyrics":
      return go("Lyrics");
    case "line":
      return player.seek(player.current.lines[i].t);
    case "lrc": {
      const t = player.current;
      await pick(["lrc"], false, async (f) => {
        if (f.size > 500000) throw Error("Lyrics too large");
        const lines = lrc(await f.text());
        if (!lines.length) throw Error("No timestamps found");
        t.lines = lines;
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
      }
      mini = !mini;
      break;
    case "theme":
      s.pref.theme = a;
      break;
    case "clear":
      if (native) await call("clear");
      for (const k of urls.keys()) if (k.startsWith("https:")) urls.delete(k);
      toast("Online cache cleared");
      break;
    case "reset":
      s.pref = defaults();
      player.apply();
      break;
  }
  theme();
  save();
  draw();
  bar();
}
const run = (c) => action(c).catch((e) => toast(e.message || e));
document.onclick = (e) => {
  const b = e.target.closest("[data-do]");
  if (b) {
    e.preventDefault();
    run(b.dataset.do);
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
    generation++;
    if (native) call("cancel").catch(() => {});
    remote = [];
    next = "";
    problem = "";
    busy = !!search.value.trim();
    draw();
    clearTimeout(debounce);
    if (busy) debounce = setTimeout(query, 550);
    return;
  }
  if (el.id === "filter") {
    filter = el.value;
    draw();
    $("#filter").focus();
    return;
  }
  if (el.matches(".seek")) player.seek(+el.value);
  if (el.matches(".volume input")) {
    s.volume = +el.value;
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
    if (k === "fast") draw();
  }
  save();
};
document.onchange = (e) => {
  const el = e.target;
  if (el.id === "region")
    el.value = s.pref.region = /^[a-z]{2}$/i.test(el.value)
      ? el.value.toUpperCase()
      : s.pref.region;
  if (el.type === "number")
    el.value = s.pref[el.dataset.pref] = Math.min(
      +el.max,
      Math.max(+el.min, Math.round(+el.value)),
    );
  save();
};
document.onkeydown = (e) => {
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
let start;
article.ontouchstart = (e) => (start = e.touches[0]);
article.ontouchend = (e) => {
  if (view !== "Now Playing" || e.target.matches("input") || !start) return;
  const x = e.changedTouches[0].clientX - start.clientX,
    y = e.changedTouches[0].clientY - start.clientY;
  if (Math.abs(x) > 80 && Math.abs(y) < 50) run(x < 0 ? "next" : "prev");
};
function status() {
  $("#status").textContent = navigator.onLine ? "Online" : "Offline";
}
ononline = onoffline = status;
onresize = waves;
onpagehide = saveNow;
document.onvisibilitychange = () => {
  document.body.classList.toggle("hidden", document.hidden);
  if (document.hidden) saveNow();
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
      if (
        typeof value === typeof pref[k] &&
        (k !== "eq" ||
          (Array.isArray(value) &&
            value.length === 5 &&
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
      ["limit", 8, 512],
    ])
      if (pref[k] < min || pref[k] > max) pref[k] = defaults()[k];
    if (!/^[A-Z]{2}$/.test(pref.region)) pref.region = "IN";
    if (typeof v.volume !== "number" || v.volume < 0 || v.volume > 1)
      v.volume = 0.75;
    if (
      !["Glass", "Light", "Dark"].includes(pref.theme) ||
      pref.scale < 85 ||
      pref.scale > 120 ||
      !/^#[0-9a-f]{6}$/i.test(pref.accent)
    )
      Object.assign(pref, defaults());
    Object.assign(s, v, { pref });
    local = new Map(s.tracks.map((t) => [t.id, t]));
  } catch {
    readonly = true;
    toast("Library unreadable. Saving disabled to protect existing data.");
  }
  status();
  theme();
  navigation();
  draw();
  bar();
}
startApp();
if (native && /Android/i.test(navigator.userAgent))
  onBackButtonPress(async () => {
    if (dialog.open || historyStack.length || view !== "Home") back();
    else {
      saveNow();
      await chain;
      await exit(0);
    }
  }).catch(() => toast("Use the on-screen back button."));
