import { call } from "./platform.js";

export const isLegacy = (id) =>
  typeof id === "string" && /^aud_[a-z0-9]+$/i.test(id);
export const isMusicId = (id) =>
  typeof id === "string" && (/^yt_[\w-]{11}$/.test(id) || isLegacy(id));

export function artwork(url) {
  if (typeof url !== "string") return "";
  try {
    const u = new URL(url);
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /(^|\.)(ggpht\.com|ytimg\.com|googleusercontent\.com)$/.test(u.hostname)
    )
      return u.href;
  } catch {}
  return "";
}

export async function browseMusic({ mode, q, page }, controller) {
  const data = await call("music_browse", { mode, q, page });
  if (controller.signal.aborted) throw new Error("Cancelled");
  return data;
}

export async function streamUrls(id) {
  if (!isMusicId(id) || isLegacy(id))
    throw Error("Search for this song on YouTube Music.");
  const formats = await call("music_audio", { id: id.slice(3) });
  const probe = new Audio();
  const byCodec = new Map();
  for (const item of formats) {
    if (!item.mime?.startsWith("audio/") || !probe.canPlayType(item.mime))
      continue;
    let u;
    try {
      u = new URL(item.url);
    } catch {
      continue;
    }
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      u.hostname.endsWith(".googlevideo.com")
    ) {
      const codec = item.mime.split(";")[0];
      if (!byCodec.has(codec)) byCodec.set(codec, item.url);
    }
  }
  if (byCodec.size) return [...byCodec.values()].slice(0, 2);
  throw Error("No compatible YouTube Music audio format on this device.");
}
