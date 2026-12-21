import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readFile, writeFile, stat } from "@tauri-apps/plugin-fs";
export const native = isTauri();
export const call = (cmd, args = {}) =>
  native
    ? invoke(cmd, args)
    : Promise.reject("This feature requires the native app.");
export const load = async () =>
  JSON.parse(
    native ? await call("library", { data: null }) : localStorage.luma || "{}",
  );
export function persist(data) {
  if (native) return call("library", { data });
  localStorage.luma = data;
}
const db = new Promise((ok, no) => {
  const req = indexedDB.open("luma", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("media");
  req.onsuccess = () => ok(req.result);
  req.onerror = () => no(req.error);
});
export async function media(id, blob) {
  const store = await db;
  return new Promise((ok, no) => {
    const tx = store.transaction(
        "media",
        blob === undefined ? "readonly" : "readwrite",
      ),
      s = tx.objectStore("media");
    const r =
      blob === undefined
        ? s.get(id)
        : blob === null
          ? s.delete(id)
          : s.put(blob, id);
    tx.oncomplete = () => ok(r.result);
    tx.onabort = () => no(tx.error);
  });
}
export async function pick(ext, multiple, fn) {
  if (native) {
    const files = await open({
      multiple,
      filters: [
        {
          name: "Choose files",
          extensions: /Android/i.test(navigator.userAgent)
            ? [
                ext.includes("mp3")
                  ? "audio/*"
                  : ext.includes("png")
                    ? "image/*"
                    : "*/*",
              ]
            : ext,
        },
      ],
    });
    if (!files) return;
    for (const path of [files].flat()) {
      const info = await stat(path).catch(() => null);
      if (info?.size > 134217728) throw Error("Choose files under 128 MiB.");
      const name = decodeURIComponent(path.split("/").pop().split("\\").pop())
        .split("/")
        .pop();
      const bytes = await readFile(path);
      await fn(new File([bytes], name, { type: mime(name) }));
    }
  } else {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = multiple;
    input.accept = ext.map((x) => "." + x).join(",");
    await new Promise((ok, no) => {
      input.oncancel = ok;
      input.onchange = async () => {
        try {
          for (const file of input.files) await fn(file);
          ok();
        } catch (e) {
          no(e);
        }
      };
      input.click();
    });
  }
}
function mime(name) {
  return (
    {
      mp3: "audio/mpeg",
      wav: "audio/wav",
      ogg: "audio/ogg",
      flac: "audio/flac",
      m4a: "audio/mp4",
      aac: "audio/aac",
      opus: "audio/ogg",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
    }[name.split(".").pop().toLowerCase()] || ""
  );
}
export async function exportList(items) {
  const data =
    "#EXTM3U\n" + items.map((t) => t.file.replace(/[\r\n]/g, "")).join("\n");
  if (native) {
    const path = await save({ defaultPath: "Luma.m3u8" });
    if (path) await writeFile(path, new TextEncoder().encode(data));
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data]));
    a.download = "Luma.m3u8";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }
}
// Keep the list and grid thumbnails separate from the player master.
const MASTER = 2048;
async function renderCover(blob, onlyMaster = false) {
  if (blob.size > 16000000) throw Error("Choose a cover below 16 MB.");
  const external = typeof blob === "string";
  const img = new Image(),
    url = external ? blob : URL.createObjectURL(blob);
  let deadline;
  if (external) {
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    deadline = setTimeout(() => img.removeAttribute("src"), 3500);
  }
  const c = document.createElement("canvas");
  try {
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw Error("Empty artwork.");
    const ctx = c.getContext("2d");
    const render = (w) => {
      c.width = c.height = w;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        0,
        0,
        w,
        w,
      );
    };
    async function jpeg(w, quality) {
      render(w);
      const data = await new Promise((ok) =>
        c.toBlob(ok, "image/jpeg", quality),
      );
      if (!data) throw Error("Unable to save this artwork.");
      return data;
    }
    // Reuse square originals without an additional lossy encoding pass.
    const keep =
      !external &&
      side <= MASTER &&
      img.naturalWidth === img.naturalHeight &&
      blob.size <= 8_000_000 &&
      /^image\/(png|jpeg|webp)$/i.test(blob.type);
    const full = keep ? blob : await jpeg(Math.min(side, MASTER), 0.96);
    if (onlyMaster) return { full };
    const tile = side === 640 ? full : await jpeg(640, 0.94);
    const thumb = await jpeg(144, 0.91);
    render(1);
    const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    const color =
      "#" +
      rgb
        .map((n) =>
          Math.min(255, Math.round(72 + n * 0.85))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
    return { full, tile, thumb, color };
  } finally {
    clearTimeout(deadline);
    if (!external) URL.revokeObjectURL(url);
    c.width = c.height = 0;
    img.removeAttribute("src");
  }
}

export async function cover(blob, id) {
  const { full, tile, thumb, color } = await renderCover(blob);
  // All sizes of a replacement must refer to the same photo.
  const dbh = await db;
  await new Promise((resolve, reject) => {
    const tx = dbh.transaction("media", "readwrite"),
      store = tx.objectStore("media");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error("Artwork could not be saved."));
    store.put(thumb, id + ":144");
    store.put(tile, id + ":640");
    store.put(full, id + ":full");
  });
  return color;
}

function frontPicture(pictures = []) {
  const front = pictures.filter((pic) => /front/i.test(pic.type || ""));
  const choices = front.length ? front : pictures;
  return choices
    .filter((p) => p.data?.length && p.data.length <= 16_000_000)
    .sort((a, b) => b.data.length - a.data.length)[0];
}

// Existing imports retain their original audio in IndexedDB. Upgrade only
// when the listener opens a large view, never during library enumeration.
export async function masterCover(id, track) {
  const fallback = () => media(id + ":640");
  try {
    const original = await media(id + ":full");
    if (original) return original;
    if (track?.file && track.id === id && !track.custom) {
      const audio = await media(id);
      if (audio instanceof Blob && audio.size) {
        const { parseBlob } = await import("music-metadata");
        const tags = await parseBlob(audio, { duration: false });
        const pic = frontPicture(tags.common.picture);
        if (pic) {
          const { full } = await renderCover(
            new Blob([pic.data], { type: pic.format }),
            true,
          );
          // A missing cache entry must never recreate a removed song.
          const dbh = await db;
          const tx = dbh.transaction("media", "readwrite"),
            store = tx.objectStore("media");
          const found = store.getKey(id);
          found.onsuccess = () => {
            if (found.result === id) store.put(full, id + ":full");
          };
          return full;
        }
      }
    }
  } catch {
    /* The original import may be from a different device. */
  }
  return (await fallback()) || media(id + ":144");
}

export async function song(file) {
  if (file.size > 134217728 || !file.size)
    throw Error("Choose nonempty audio under 128 MiB.");
  const { parseBlob } = await import("music-metadata");
  const m = await parseBlob(file, { duration: true }).catch(() => null);
  if (!m && !file.type.startsWith("audio/"))
    throw Error("Unsupported audio file");
  const id = crypto.randomUUID(),
    tags = m?.common || {},
    picture = frontPicture(tags.picture);
  const track = {
    id,
    file: file.name,
    size: file.size,
    title: tags.title || file.name.replace(/\.[^.]+$/, ""),
    artist: tags.artist || "Unknown artist",
    album: tags.album || "Unfiled",
    duration: m?.format.duration,
    number: tags.track?.no,
  };
  await media(id, new Blob([file], { type: file.type || mime(file.name) }));
  if (picture)
    track.color = await cover(
      new Blob([picture.data], { type: picture.format }),
      id,
    ).catch(() => null);
  return track;
}

export async function download(name, data) {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([JSON.stringify(data)], { type: "application/json" });
  if (native) {
    const path = await save({ defaultPath: name });
    if (path) await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }
}
