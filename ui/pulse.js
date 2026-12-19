export function mix23(
  tracks,
  stats = {},
  likes = [],
  period = "daily",
  date = new Date(),
) {
  const liked = new Set(likes),
    slot = Math.floor(date.getHours() / 6),
    day = Math.floor(date.getTime() / 86400000);
  const seed =
    period +
    ":" +
    (period === "week"
      ? Math.floor(day / 7)
      : period === "month"
        ? date.getFullYear() * 12 + date.getMonth()
        : day);
  const rank = tracks
    .map((t) => {
      let hash = 2166136261;
      for (const ch of seed + t.id)
        hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
      const row = stats[t.id] || {},
        affinity =
          Math.min(40, Math.sqrt(row.seconds || 0)) +
          (liked.has(t.id) ? 25 : 0);
      const points =
        ((hash >>> 0) % 90) +
        (period === "deep"
          ? -affinity
          : affinity + Math.min(35, Math.sqrt(row.slots?.[slot] || 0))) -
        Math.min(8, row.skips || 0) * 60;
      return { t, points };
    })
    .sort((a, b) => b.points - a.points);
  const result = [];
  while (rank.length && result.length < 50) {
    const i = rank.findIndex((x) => x.t.artist !== result.at(-1)?.artist);
    result.push(rank.splice(i < 0 ? 0 : i, 1)[0].t);
  }
  return result;
}
export function record23(store, id, seconds, skip = false, date = new Date()) {
  if (!id || !/^[-\w]+$/.test(id) || id in Object.prototype) return;
  const row = (store[id] ??= { seconds: 0, slots: [0, 0, 0, 0], skips: 0 });
  if (skip) {
    row.skips = Math.min(8, row.skips + 1);
    return;
  }
  row.seconds += seconds;
  row.slots[Math.floor(date.getHours() / 6)] += seconds;
  if (row.skips && row.seconds >= 60)
    row.skips = Math.max(0, row.skips - seconds / 120);
}
export function releaseMatches(items, name) {
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .trim();
  return items.filter(
    (t) =>
      t.kind === "Release" &&
      typeof t.id === "string" &&
      norm(t.artist).split(/,\s*/).includes(norm(name)) &&
      Number(t.year) >= new Date().getFullYear() - 1,
  );
}
export function syncOrigin(raw) {
  const u = new URL(raw);
  if (
    (u.protocol !== "https:" && u.origin !== "http://127.0.0.1:8147") ||
    u.username ||
    u.password
  )
    throw Error("Use a trusted HTTPS relay");
  return u.origin;
}
