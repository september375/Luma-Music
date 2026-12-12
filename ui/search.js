// Fold Latin accents but keep combining marks that distinguish Indic words.
export function normalize(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/([a-z])[\u0300-\u036f]+/gu, "$1")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}
const index = new WeakMap();
function fields(track) {
  let hit = index.get(track);
  if (!hit) {
    const title = normalize(track.title),
      artist = normalize(track.artist),
      album = normalize(track.album);
    const text = [title, artist, album].join(" ");
    hit = { title, artist, album, text, words: text.split(" ") };
    index.set(track, hit);
  }
  return hit;
}
// One substitution, transposition or missing character. Keep short terms exact.
function close(a, b) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) [a, b] = [b, a];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}
export function rank(tracks, query) {
  const q = normalize(query);
  if (!q) return [];
  const terms = q.split(" ").slice(0, 12),
    hits = [];
  outer: for (const t of tracks) {
    const f = fields(t);
    let score =
      f.title === q
        ? 500
        : f.title.startsWith(q)
          ? 300
          : f.artist === q
            ? 260
            : f.album === q
              ? 240
              : f.text.includes(q)
                ? 150
                : 0;
    for (const term of terms) {
      if (f.words.includes(term)) score += 32;
      else if (f.words.some((w) => w.startsWith(term))) score += 20;
      else if (f.text.includes(term)) score += 10;
      else if (term.length >= 4 && f.words.some((w) => close(term, w)))
        score -= 40;
      else continue outer;
    }
    hits.push({ score, t });
  }
  return hits.sort((a, b) => b.score - a.score).map((x) => x.t);
}
export function cleanTitle(text) {
  const refs = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
  return String(text ?? "").replace(
    /&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-fA-F]+);/g,
    (full, k) => {
      if (k[0] !== "#") return refs[k];
      const n = Number(k.slice(1).replace(/^x/, "0x"));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : full;
    },
  );
}
export function durationLabel(d) {
  const parts = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || "");
  if (!parts || d === "PT0S") return "";
  const [, h, m = "0", s = "0"] = parts;
  return (h ? h + ":" + m.padStart(2, "0") : m) + ":" + s.padStart(2, "0");
}
