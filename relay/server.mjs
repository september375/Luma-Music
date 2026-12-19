import { fileURLToPath } from "node:url";
// Run behind HTTPS. Only room members holding a random invite can read or append.
// Host key is returned once and never included in invites.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
const profiles = new Map(),
  cloud = new Map();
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
  for (const [k, v] of cloud) if (now() - v.at > 86400000) cloud.delete(k);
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
    if (
      req.method !== "POST" ||
      !["/profile", "/room", "/library"].includes(req.url)
    )
      throw Error();
    let body = "";
    req.setEncoding("utf8");
    for await (const b of req) {
      body += b;
      if (body.length > (req.url === "/library" ? 1200000 : 100000))
        throw Error();
    }
    const d = JSON.parse(body);
    if (req.url === "/library") {
      let id = d.id;
      if (!id) {
        if (
          cloud.size >= 64 ||
          d.blob?.v !== 1 ||
          typeof d.blob?.data !== "string"
        )
          throw Error();
        id = key();
        cloud.set(id, { blob: d.blob, at: now() });
        return res.end(JSON.stringify({ id }));
      }
      const value = cloud.get(id);
      if (!value || now() - value.at > 86400000) throw Error();
      return res.end(JSON.stringify({ blob: value.blob }));
    }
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
        messages: [],
        leader: now(),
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
    if (
      d.takeover &&
      d.member &&
      room.handoff &&
      room.state?.playing &&
      now() - room.leader > 15000
    ) {
      host = room.host = key();
      room.handoff = false;
      room.leader = now();
    }
    if (typeof d.message === "string" && d.message.trim() && d.member) {
      room.messages.push({
        name: String(d.name).slice(0, 40),
        text: d.message.trim().slice(0, 300),
        at: now(),
      });
      room.messages = room.messages.slice(-50);
    }
    if (d.host === room.host && d.state) {
      room.leader = now();
      room.handoff = !!d.handoff;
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
    if (d.member && (room.members.size < 32 || room.members.has(d.member))) {
      room.members.set(String(d.member).slice(0, 40), {
        member: String(d.member).slice(0, 40),
        activity: d.activity ? song(d.activity) : null,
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
        messages: room.messages,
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
