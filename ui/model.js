const stamp = (m) => Number(m[1]) * 60 + Number(m[2]);
export function lrc(raw) {
  const lines = [];
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  for (const row of raw.split(/\r?\n/)) {
    const times = [...row.matchAll(/\[(\d+):(\d{1,2}(?:\.\d+)?)\]/g)];
    if (!times.length) continue;
    const content = row.replace(/\[[^\]]*\]/g, "").trim();
    const tags = [...content.matchAll(/<(\d+):(\d{1,2}(?:\.\d+)?)>/g)];
    const text = content.replace(/<\d+:\d{1,2}(?:\.\d+)?>/g, "").trim();
    if (!text) continue;
    for (const time of times) {
      const shift = stamp(time) - stamp(times[0]) - offset;
      const line = { t: Math.max(0, stamp(time) - offset), text };
      if (
        tags.length &&
        tags[0].index === 0 &&
        tags.every((x, i) => !i || stamp(x) >= stamp(tags[i - 1]))
      ) {
        const words = tags.map((m, i) => ({
          t: Math.max(0, stamp(m) + shift),
          text: content.slice(m.index + m[0].length, tags[i + 1]?.index),
        }));
        if (!words[words.length - 1].text.trim()) line.end = words.pop().t;
        if (words.length) line.words = words;
      }
      lines.push(line);
      if (lines.length >= 4000) return lines.sort((a, b) => a.t - b.t);
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}
export function wordTimes(lines, i, duration) {
  const line = lines[i];
  const chunks = line.text.match(/\S+\s*/gu) || [];
  const end = lines[i + 1]?.t ?? (duration > line.t ? duration : line.t + 5);
  if (line.words?.length)
    return line.words.map((w, k) => ({
      ...w,
      end: line.words[k + 1]?.t ?? line.end ?? Math.min(end, w.t + 1.5),
    }));
  const weights = chunks.map((t) =>
    Math.sqrt(Math.max(1, [...t.trim()].length)),
  );
  const span = Math.max(
    0.01,
    Math.min(end - line.t, Math.max(2, chunks.length * 0.77)),
  );
  const total = weights.reduce((a, b) => a + b, 0);
  let pos = line.t;
  return chunks.map((text, k) => {
    const t = pos;
    pos += (span * weights[k]) / total;
    return { t, text, end: pos };
  });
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
