export function lrc(raw) {
  const lines = [];
  for (const s of raw.split(/\r?\n/)) {
    const text = s.replace(/\[[^\]]*\]/g, "").trim();
    if (text)
      for (const m of s.matchAll(/\[(\d+):(\d{1,2}(?:\.\d+)?)\]/g))
        lines.push({ t: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}
export function shuffle(ids) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export function move(a, i, j) {
  if (i >= 0 && j >= 0 && i < a.length && j < a.length)
    a.splice(j, 0, a.splice(i, 1)[0]);
}
export function clock(n) {
  return Number.isFinite(n)
    ? Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0")
    : "–:––";
}
export function playlist(raw, tracks) {
  const lookup = new Map();
  for (const t of tracks) {
    let f = t.file.toLowerCase();
    lookup.set(f, lookup.has(f) ? null : t.id);
  }
  return [
    ...new Set(
      raw
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter((x) => x && !x.startsWith("#"))
        .map((x) => lookup.get(x.split(/[\\/]/).pop().toLowerCase()))
        .filter(Boolean),
    ),
  ];
}
