const endpoint = "https://api.audius.co/v1/tracks/";
export const isMusicId = (id) =>
  typeof id === "string" && /^aud_[A-Za-z0-9]+$/.test(id);
export function streamUrl(id) {
  if (!isMusicId(id)) throw Error("Invalid Audius ID");
  return endpoint + id.slice(4) + "/stream?app_name=LumaMusic";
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

export async function browseMusic({ q, page }, controller) {
  const offset = Number(page) || 0;
  const params = new URLSearchParams({
    limit: 20,
    offset,
    app_name: "LumaMusic",
  });
  if (q) params.set("query", q);
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(
      endpoint + (q ? "search" : "trending") + "?" + params,
      {
        signal: controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      },
    );
    if (!response.ok) throw Error("Audius returned HTTP " + response.status);
    return musicPage((await response.json()).data, offset);
  } catch (e) {
    if (controller.signal.aborted) throw Error("Audius timed out. Try again.");
    if (e instanceof TypeError)
      throw Error("Could not reach Audius. Check your connection.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
