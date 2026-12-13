const endpoint = "https://api.audius.co/v1/";
export const isMusicId = (id) =>
  typeof id === "string" && /^aud_[A-Za-z0-9]+$/.test(id);
export function streamUrl(id) {
  if (!isMusicId(id)) throw Error("Invalid Audius ID");
  return endpoint + "tracks/" + id.slice(4) + "/stream?app_name=LumaMusic";
}

export function artwork(url) {
  return typeof url === "string" &&
    /^https:\/\/[a-z0-9.-]+\/content\/[a-z0-9]+\/(150x150|480x480)\.jpg$/i.test(
      url,
    )
    ? url
    : "";
}

export function musicPage(data, offset) {
  if (!Array.isArray(data)) throw Error("Invalid response from Audius.");
  const items = [];
  for (const t of data) {
    if (
      typeof t?.id !== "string" ||
      !isMusicId("aud_" + t.id) ||
      typeof t.title !== "string" ||
      !t.title.trim() ||
      t.is_streamable !== true ||
      t.access?.stream !== true ||
      t.is_stream_gated ||
      t.is_available === false ||
      t.is_unlisted ||
      t.is_private ||
      t.is_scheduled_release ||
      t.is_delete
    )
      continue;
    // Only keep stable public metadata. Stream URLs can expire.
    items.push({
      kind: "Music",
      id: "aud_" + t.id,
      title: t.title,
      artist: typeof t.user?.name === "string" ? t.user.name : "Audius",
      album: "Audius",
      duration: Number(t.duration) || 0,
      art: artwork(t.artwork?.["150x150"]),
      cover: artwork(t.artwork?.["480x480"]),
    });
  }
  return { items, next: data.length === 20 ? String(offset + 20) : "" };
}

function collections(data, mode, offset) {
  if (!Array.isArray(data)) throw Error("Invalid response from Audius.");
  const artist = mode === "Artists";
  const items = [];
  for (const entry of data) {
    if (
      typeof entry?.id !== "string" ||
      !/^[a-zA-Z0-9]+$/.test(entry.id) ||
      entry.is_deactivated ||
      entry.is_available === false ||
      entry.is_private ||
      entry.is_delete ||
      entry.is_stream_gated ||
      entry.is_scheduled_release
    )
      continue;
    const title = artist ? entry.name : entry.playlist_name;
    if (typeof title !== "string" || !title.trim()) continue;
    const image = artist ? entry.profile_picture : entry.artwork;
    items.push({
      id: entry.id,
      title,
      kind: artist ? "Artist" : "Playlist",
      artist: artist
        ? "@" + (entry.handle || title)
        : entry.user?.name || "Audius",
      art: artwork(image?.["150x150"]),
      cover: artwork(image?.["480x480"]),
    });
  }
  return { items, next: data.length === 20 ? String(offset + 20) : "" };
}

export async function browseMusic({ mode, q, page }, controller) {
  const offset = Number(page) || 0;
  const params = new URLSearchParams({
    limit: 20,
    offset,
    app_name: "LumaMusic",
  });
  let path;
  if (mode === "Artist" || mode === "Playlist") {
    if (!/^[a-zA-Z0-9]+$/.test(q)) throw Error("Invalid Audius collection.");
    path = (mode === "Artist" ? "users/" : "playlists/") + q + "/tracks";
  } else {
    if (q) params.set("query", q);
    switch (mode) {
      case "Artists":
        path = "users/search";
        break;
      case "Playlists":
        path = "playlists/search";
        break;
      case "Music":
        path = q ? "tracks/search" : "tracks/trending";
        break;
      default:
        throw Error("Unknown search type.");
    }
  }
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(endpoint + path + "?" + params, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw Error("Audius returned HTTP " + response.status);
    const { data } = await response.json();
    return mode === "Artists" || mode === "Playlists"
      ? collections(data, mode, offset)
      : musicPage(data, offset);
  } catch (e) {
    if (controller.signal.aborted) throw Error("Audius timed out. Try again.");
    if (e instanceof TypeError)
      throw Error("Could not reach Audius. Check your connection.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
