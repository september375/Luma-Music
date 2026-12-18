import { normalize } from "./search.js";

export function remember(history, term) {
  const key = normalize(term);
  if (!key) return;
  const previous = history.findIndex((q) => normalize(q) === key);
  if (previous >= 0) history.splice(previous, 1);
  history.unshift(term);
  history.length = Math.min(history.length, 8);
}

export function mixResults(pages, played, skip = 0) {
  const seen = new Set(),
    recent = new Set(played.slice(0, 12));
  const groups = pages.map(({ items }) => {
    const songs = items.filter((t) => t.kind === "Music");
    const offset = skip % (songs.length || 1);
    return [...songs.slice(offset), ...songs.slice(0, offset)].sort(
      (a, b) => Number(recent.has(a.id)) - Number(recent.has(b.id)),
    );
  });
  const items = [];
  for (let i = 0; i < Math.max(0, ...groups.map((g) => g.length)); i++)
    for (const group of groups) {
      const t = group[i];
      if (t && !seen.has(t.id)) {
        items.push(t);
        seen.add(t.id);
      }
    }
  return items.slice(0, 30);
}

export function playlistId(value) {
  const u = new URL(value.trim());
  const id = u.searchParams.get("list");
  if (
    u.protocol !== "https:" ||
    ![
      "music.youtube.com",
      "youtube.com",
      "www.youtube.com",
      "youtu.be",
      "m.youtube.com",
    ].includes(u.hostname) ||
    !/^[\w-]{8,150}$/.test(id || "")
  )
    throw Error("Paste a public or unlisted YouTube playlist link.");
  return id;
}

function csvRows(text) {
  const rows = [];
  let r = [],
    field = "",
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === ",") {
      r.push(field);
      field = "";
    } else if (!quoted && c === "\n") {
      r.push(field.trim());
      rows.push(r);
      r = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw Error("Unclosed quote in CSV.");
  if (r.length || field) rows.push([...r, field.trim()]);
  return rows;
}

export function parseSpotify(raw, name) {
  const text = raw.replace(/^\uFEFF/, "").trim();
  let lists;
  if (/^[\[{]/.test(text)) {
    const data = JSON.parse(text);
    lists = data.playlists || [
      { name: data.name || name, items: data.tracks || data.items || data },
    ];
  } else {
    const [headers, ...rows] = csvRows(text);
    const keys = (headers || []).map(normalize);
    const title = keys.findIndex((v) =>
      ["track name", "title", "track", "song name"].includes(v),
    );
    const artist = keys.findIndex((v) =>
      [
        "artist",
        "artist name",
        "artists",
        "artist name s",
        "artist names",
      ].includes(v),
    );
    if (title < 0 || artist < 0)
      throw Error("CSV needs track and artist columns.");
    lists = [
      {
        name,
        items: rows.map((row) => ({
          trackName: row[title],
          artistName: row[artist],
        })),
      },
    ];
  }
  if (!Array.isArray(lists))
    throw Error("Choose Spotify playlist or library JSON.");
  const out = [];
  for (const list of lists) {
    if (!Array.isArray(list?.items)) continue;
    const items = [];
    for (const row of list.items) {
      const track = typeof row?.track === "object" ? row.track : row;
      const title = track?.trackName || track?.track || track?.name;
      const artist =
        track?.artistName || track?.artist || track?.artists?.[0]?.name;
      if (
        typeof title === "string" &&
        typeof artist === "string" &&
        title.trim() &&
        artist.trim()
      )
        items.push({ title: title.trim(), artist: artist.trim() });
    }
    if (items.length)
      out.push({ name: String(list.name || name).slice(0, 100), items });
  }
  if (!out.length)
    throw Error(
      "No songs found. Choose Playlist1.json, YourLibrary.json or a track CSV.",
    );
  return out;
}

export function matchSong(needle, tracks) {
  const artist = normalize(needle.artist?.split(";")[0]);
  const title = normalize(needle.title);
  if (!artist || !title) return;
  return tracks.find(
    (t) =>
      normalize(t.title) === title &&
      (normalize(t.artist) === artist ||
        String(t.artist)
          .split(/[,;]/)
          .some((a) => normalize(a) === artist)),
  );
}

export async function googlePage(playlist = "", page = "") {
  const bridge = window.LumaPlaylists;
  if (!bridge)
    throw Error(
      "Google sign-in needs the updated Android app and Android System WebView. You can also paste a shared playlist link.",
    );
  const request = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => finish(null, "Google sign-in timed out."),
      120000,
    );
    function finish(data, error) {
      clearTimeout(timeout);
      if (bridge.onmessage === receive) bridge.onmessage = null;
      if (error) reject(Error(error));
      else resolve(data);
    }
    function receive(event) {
      const data = JSON.parse(event.data);
      if (data.request === request) finish(data, data.error);
    }
    bridge.onmessage = receive;
    try {
      bridge.postMessage(JSON.stringify({ request, playlist, page }));
    } catch {
      finish(null, "Could not contact Google Play services.");
    }
  });
}

