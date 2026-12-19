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
export async function cover(blob, id) {
  if (blob.size > 16000000) throw Error("Choose a cover below 16 MB.");
  const image = new Image(),
    url = URL.createObjectURL(blob);
  image.src = url;
  try {
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const c = document.createElement("canvas"),
    ctx = c.getContext("2d");
  const s = Math.min(image.width, image.height);
  let color;
  for (const w of [1, 144, 640]) {
    c.width = c.height = w;
    ctx.drawImage(
      image,
      (image.width - s) / 2,
      (image.height - s) / 2,
      s,
      s,
      0,
      0,
      w,
      w,
    );
    if (w === 1) {
      const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      color =
        "#" +
        rgb
          .map((n) =>
            Math.min(255, Math.round(72 + n * 0.85))
              .toString(16)
              .padStart(2, "0"),
          )
          .join("");
    } else
      await media(
        id + ":" + w,
        await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.87)),
      );
  }
  return color;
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
    picture = tags.picture?.[0];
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
