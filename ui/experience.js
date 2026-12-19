const encoder = new TextEncoder();
const base64 = (bytes) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function key(password, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function seal(data, password) {
  if (password.length < 10) throw Error("Use at least 10 characters");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await key(password, salt),
    encoder.encode(JSON.stringify(data)),
  );
  return {
    v: 1,
    salt: base64(salt),
    iv: base64(iv),
    data: base64(new Uint8Array(cipher)),
  };
}
export async function openVault(item, password) {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes(item.iv) },
      await key(password, bytes(item.salt)),
      bytes(item.data),
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw Error("Wrong password or damaged playlist");
  }
}
export function blend(songs, a, b) {
  const shared = [],
    left = [],
    right = [];
  for (const t of songs) {
    const x = a.includes(t.artist),
      y = b.includes(t.artist);
    if (x && y) shared.push(t.id);
    else if (x) left.push(t.id);
    else if (y) right.push(t.id);
  }
  const ids = [];
  for (let i = 0; i < Math.max(shared.length, left.length, right.length); i++)
    for (const id of [shared[i], left[i], right[i]]) if (id) ids.push(id);
  return [...new Set(ids)].slice(0, 60);
}
export function transfer(raw) {
  const v = JSON.parse(raw);
  if (
    v?.format !== "LumaQueue2" ||
    !Array.isArray(v.queue) ||
    !v.queue.length ||
    v.queue.length > 1000 ||
    !v.queue.every(
      (t) =>
        typeof t?.id === "string" &&
        /^yt_[\w-]{11}$/.test(t.id) &&
        typeof t.title === "string" &&
        typeof t.artist === "string",
    ) ||
    !Number.isFinite(v.seconds) ||
    v.seconds < 0 ||
    v.seconds > 86400
  )
    throw Error("Invalid Luma queue");
  return v;
}
export async function translate(lines, endpoint, lang) {
  const url = new URL(endpoint);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !/^\w{2,5}$/.test(lang)
  )
    throw Error("Check HTTPS endpoint and language code");
  const out = [];
  for (let i = 0; i < lines.length; i += 32) {
    const q = lines.slice(i, i + 32).map((v) => v.text);
    const response = await fetch(url, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q, source: "auto", target: lang, format: "text" }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw Error("Translation provider unavailable");
    const { translatedText } = await response.json();
    if (
      !Array.isArray(translatedText) ||
      translatedText.length !== q.length ||
      !translatedText.every((x) => typeof x === "string")
    )
      throw Error("Expected one translation per line");
    out.push(...translatedText);
  }
  return out;
}
export function lyricImage(track, line, accent) {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext("2d"),
    bg = g.createLinearGradient(0, 0, 640, 1350);
  bg.addColorStop(0, accent);
  bg.addColorStop(0.68, "#301c42");
  bg.addColorStop(1, "#100f1a");
  g.fillStyle = bg;
  g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = "#fff";
  g.font = "bold 36px sans-serif";
  g.fillText("L U M A     /     L Y R I C S", 86, 125);
  const rows = [];
  g.font = "bold 72px sans-serif";
  let current = "";
  for (const word of line.split(/\s+/)) {
    if (current && g.measureText(current + " " + word).width > 890) {
      rows.push(current);
      current = "";
    }
    current += (current ? " " : "") + word;
  }
  rows.push(current);
  if (rows.length > 9) throw Error("Choose a shorter line");
  rows.forEach((text, i) =>
    g.fillText(text, 86, 655 + (i - (rows.length - 1) / 2) * 90, 900),
  );
  g.font = "bold 47px sans-serif";
  g.fillText(track.title, 86, 1175, 900);
  g.font = "36px sans-serif";
  g.fillStyle = "#ead4e9";
  g.fillText(track.artist || "Luma", 86, 1237, 900);
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) => (b ? resolve(b) : reject(Error("Image export failed"))),
      "image/png",
    ),
  );
}
