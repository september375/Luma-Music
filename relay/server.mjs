import { fileURLToPath } from "node:url";
// Run behind HTTPS. Only room members holding a random invite can read or append.
// Host key is returned once and never included in invites.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
const profiles = new Map();
const rooms = new Map(),
  key = () => randomBytes(24).toString("hex");
const song = (t) => {
  if (!/^yt_[\w-]{11}$/.test(t?.id)) throw Error();
  return {
    id: t.id,
    title: String(t.title).slice(0, 160),
    artist: String(t.artist).slice(0, 100),
  };
};
const now = () => Date.now();
setInterval(() => {
  for (const [k, v] of rooms) if (now() - v.created > 86400000) rooms.delete(k);
}, 60000).unref();
export const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.end();
  if (req.method === "GET") {
    res.setHeader("Content-Type", "text/plain");
    return res.end(
      "Paste this complete link into Luma Settings under Listening party or Listening profiles.",
    );
  }
  try {
    if (req.method !== "POST" || !["/profile", "/room"].includes(req.url))
      throw Error();
    let body = "";
    req.setEncoding("utf8");
    for await (const b of req) {
      body += b;
      if (body.length > 100000) throw Error();
    }
    const d = JSON.parse(body);
    if (req.url === "/profile") {
      for (const [id, p] of profiles)
        if (now() - p.at > 86400000) profiles.delete(id);
      let id = d.id;
      if (!id) {
        if (profiles.size >= 1000) throw Error();
        id = key();
        profiles.set(id, {
          id,
          name: String(d.name).slice(0, 40),
          artists: d.artists.slice(0, 12).map((v) => String(v).slice(0, 80)),
          track: d.track ? song(d.track) : null,
          at: now(),
        });
      }
      if (!profiles.has(id)) throw Error();
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify(profiles.get(id)));
    }
    let id = d.id,
      host;
    if (!id) {
      if (rooms.size >= 200) throw Error();
      id = key();
      host = key();
      rooms.set(id, {
        host,
        created: now(),
        tracks: d.tracks.slice(0, 100).map(song),
        members: new Map(),
      });
    }
    const room = rooms.get(id);
    if (!room) throw Error();
    for (const [k, v] of room.members)
      if (now() - v.at > 15000) room.members.delete(k);
    if (d.add && room.tracks.length < 100) {
      const t = song(d.add);
      if (!room.tracks.some((v) => v.id === t.id)) room.tracks.push(t);
    }
    if (d.host === room.host && d.state) {
      const { track, playing, time } = d.state;
      room.state = track
        ? {
            track: song(track),
            playing: !!playing,
            time: Math.max(0, Math.min(+time || 0, 86400)),
            at: now(),
          }
        : null;
    }
    if (d.member && room.members.size < 32) {
      room.members.set(String(d.member).slice(0, 40), {
        member: String(d.member).slice(0, 40),
        name: String(d.name).slice(0, 40),
        artists: d.artists.slice(0, 12).map((v) => String(v).slice(0, 80)),
        at: now(),
      });
    }
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        id,
        host,
        tracks: room.tracks,
        members: [...room.members.values()],
        state: room.state,
        now: now(),
      }),
    );
  } catch {
    res.writeHead(400);
    res.end("Invalid, full or expired room");
  }
});
if (process.argv[1] === fileURLToPath(import.meta.url))
  server.listen(Number(process.env.PORT || 8147), "127.0.0.1");
