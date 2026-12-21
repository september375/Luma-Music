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

// Ask known image hosts for their larger square variant when available.
// Leave signed URLs, unrelated paths and non-square crops unchanged.
export function artSources(t, size = 0) {
  const original = artwork(t.cover),
    preview = artwork(t.art);
  if (!size) return [preview || original].filter(Boolean);
  const source = original || preview;
  if (!source) return [];
  const u = new URL(source);
  if (!u.search && !u.hash) {
    if (/\.(ggpht\.com|googleusercontent\.com)$/.test(u.hostname)) {
      u.pathname = u.pathname
        .replace(/=w(\d+)-h(\d+)(?=-|$)/, (all, w, h) =>
          w === h ? "=w" + size + "-h" + size : all,
        )
        .replace(/=s\d+(?=-|$)/, "=s" + size);
    } else if (size >= 1024 && u.hostname.endsWith(".ytimg.com")) {
      u.pathname = u.pathname.replace(
        /^(\/(?:vi|vi_webp)\/[\w-]{11}\/)(?:mq|hq|sd)?default(\.(?:jpg|webp))$/,
        "$1maxresdefault$2",
      );
    }
  }
  return [...new Set([u.href, original, preview].filter(Boolean))];
}

export async function browseMusic({ mode, q, page }, controller) {
  const data = await call("music_browse", { mode, q, page });
  if (controller.signal.aborted) throw new Error("Cancelled");
  return data;
}

export async function streamSources(id) {
  if (!isMusicId(id) || isLegacy(id))
    throw Error("Search again for this song.");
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
      const current = byCodec.get(codec);
      if (!current || (!nativeSource(current) && nativeSource(item)))
        byCodec.set(codec, item);
    }
  }
  if (byCodec.size) return [...byCodec.values()].slice(0, 2);
  throw Error("No compatible YouTube Music audio format on this device.");
}

export function nativeSource({ ticket, size, part }) {
  return (
    Number.isSafeInteger(ticket) &&
    ticket > 0 &&
    Number.isSafeInteger(size) &&
    size > 0 &&
    size <= 12 * 1024 * 1024 &&
    part === 512 * 1024
  );
}

// The web layer passes opaque tickets, never arbitrary URLs, to the native client.
async function* audioParts({ ticket, size, part, first }, signal) {
  for (let offset = 0; offset < size;) {
    const end = Math.min(
      size,
      offset === 0 && first === 131072
        ? first
        : (Math.floor(offset / part) + 1) * part,
    );
    if (signal.aborted) return;
    const raw = await call("music_part", { ticket, offset });
    if (signal.aborted) return;
    const bytes = new Uint8Array(raw);
    if (bytes.byteLength !== end - offset)
      throw Error("Incomplete audio transfer.");
    offset = end;
    yield bytes;
  }
}

function until(target, event, signal) {
  return new Promise((resolve, reject) => {
    const finish = (e) => {
      target.removeEventListener(event, finish);
      target.removeEventListener("error", finish);
      signal.removeEventListener("abort", finish);
      if (e.type === event) resolve();
      else reject(Error("Audio buffer closed."));
    };
    target.addEventListener(event, finish);
    target.addEventListener("error", finish);
    signal.addEventListener("abort", finish, { once: true });
  });
}

// Start playback while later ranges arrive. Only use MediaSource for explicitly
// supported codecs. Plain audio files and older WebViews use bounded blobs.
export async function feedAudio(a, source, signal, progress) {
  const { mime, size } = source;
  if (mime.includes("codecs") && window.MediaSource?.isTypeSupported(mime)) {
    const media = new MediaSource();
    const ready = until(media, "sourceopen", signal);
    a.src = URL.createObjectURL(media);
    a.load();
    await ready;
    if (signal.aborted) return;
    const buffer = media.addSourceBuffer(mime);
    for await (const bytes of audioParts(source, signal)) {
      if (signal.aborted) return;
      buffer.appendBuffer(bytes);
      await until(buffer, "updateend", signal);
    }
    if (!signal.aborted && media.readyState === "open") media.endOfStream();
  } else {
    const chunks = [];
    let total = 0;
    for await (const bytes of audioParts(source, signal)) {
      if (signal.aborted) return;
      chunks.push(bytes);
      total += bytes.byteLength;
      progress(Math.floor((total * 100) / size));
    }
    if (!signal.aborted)
      a.src = URL.createObjectURL(
        new Blob(chunks, { type: mime.split(";")[0] }),
      );
  }
}

// Use an independent transfer. Never reuse the player buffer or persist its URL.
export async function downloadAudio(id, signal, progress) {
  if (isLegacy(id)) throw Error("Search for this song again to download it.");
  const sources = await streamSources(id);
  let failure;
  for (const source of sources.filter(nativeSource)) {
    if (signal.aborted) break;
    const type = source.mime.split(";")[0].trim();
    const ext = {
      "audio/mp4": "m4a",
      "audio/webm": "webm",
      "audio/ogg": "ogg",
      "audio/mpeg": "mp3",
      "audio/wav": "wav",
    }[type];
    if (!ext) continue;
    const chunks = [];
    let total = 0;
    try {
      for await (const chunk of audioParts(source, signal)) {
        if (!total) {
          const head = String.fromCharCode(...chunk.subarray(0, 12));
          if (
            !(ext === "m4a"
              ? head.slice(4, 8) === "ftyp"
              : ext === "webm"
                ? head.startsWith("\x1a\x45\xdf\xa3")
                : ext === "ogg"
                  ? head.startsWith("OggS")
                  : ext === "wav"
                    ? head.startsWith("RIFF") && head.endsWith("WAVE")
                    : head.startsWith("ID3") ||
                      (chunk[0] === 255 && (chunk[1] & 224) === 224))
          )
            throw Error("Invalid audio response.");
        }
        chunks.push(chunk);
        total += chunk.byteLength;
        progress(Math.floor((100 * total) / source.size));
      }
      if (!signal.aborted && total === source.size)
        return { blob: new Blob(chunks, { type }), ext };
    } catch (err) {
      failure = err;
    }
  }
  if (signal.aborted) throw Error("Download cancelled.");
  throw failure || Error("This song has no supported download up to 12 MiB.");
}
