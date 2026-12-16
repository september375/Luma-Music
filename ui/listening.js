export const presets = {
  Flat: [0, 0, 0, 0, 0],
  Bass: [5, 2, 0, -1, 0],
  Voice: [-3, -1, 3, 3, 0],
  Bright: [-1, 0, 0, 2, 4],
  Warm: [3, 2, 0, -1, -2],
};
export function month(date = new Date()) {
  return (
    date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0")
  );
}
// Keep monthly aggregates, never a log of individual listening timestamps.
export function record(book, id, seconds, play, period = month()) {
  if (!id || seconds <= 0 || seconds > 6) return;
  const bucket = (book[period] ??= {});
  const known = Object.prototype.hasOwnProperty.call(bucket, id);
  if (!known)
    Object.defineProperty(bucket, id, {
      enumerable: true,
      configurable: true,
      value: { seconds: 0, plays: 0 },
    });
  const row = bucket[id];
  row.seconds += seconds;
  row.plays += Number(play);
  if (known) return;
  const keys = Object.keys(book).sort();
  if (keys.length > 24) delete book[keys[0]];
  if (Object.keys(bucket).length > 600) delete bucket[Object.keys(bucket)[0]];
}
export function summary(book, period, lookup) {
  let seconds = 0,
    plays = 0;
  const songs = new Map(),
    artists = new Map();
  for (const [key, bucket] of Object.entries(book)) {
    if (!key.startsWith(period)) continue;
    for (const [id, row] of Object.entries(bucket)) {
      seconds += row.seconds;
      plays += row.plays;
      const t = lookup(id);
      if (!t) continue;
      songs.set(t, (songs.get(t) || 0) + row.seconds);
      artists.set(t.artist, (artists.get(t.artist) || 0) + row.seconds);
    }
  }
  const rank = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([key]) => key);
  return { seconds, plays, tracks: rank(songs), artists: rank(artists) };
}
export function handoff(track, time) {
  if (!/^yt_[\w-]{11}$/.test(track?.id)) return "";
  return JSON.stringify([
    "Luma1",
    track.id,
    Math.floor(time),
    track.title.slice(0, 150),
    String(track.artist || "").slice(0, 150),
  ]);
}
export function receive(raw) {
  if (raw.length > 2048) throw Error("Code too long");
  let data;
  try {
    data = JSON.parse(raw);
  } catch {}
  if (
    !Array.isArray(data) ||
    data[0] !== "Luma1" ||
    typeof data[1] !== "string" ||
    !/^yt_[\w-]{11}$/.test(data[1]) ||
    !Number.isInteger(data[2]) ||
    data[2] < 0 ||
    data[2] > 86400 ||
    !data.slice(3, 5).every((v) => typeof v === "string" && v.length <= 150) ||
    data.length !== 5
  )
    throw Error("Invalid Luma Connect code");
  return {
    track: { id: data[1], title: data[3], artist: data[4], kind: "Music" },
    time: data[2],
  };
}
export function recommendations(items, queue, recent) {
  const used = new Set([...queue, ...recent.slice(0, 20)]);
  return items
    .filter((t) => {
      if (t.kind !== "Music" || !/^yt_[\w-]{11}$/.test(t.id) || used.has(t.id))
        return false;
      used.add(t.id);
      return true;
    })
    .slice(0, 8);
}
