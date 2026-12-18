import test from "node:test";
import assert from "node:assert/strict";
import { server } from "../relay/server.mjs";
test("Invite allows queue additions but only a host controls playback", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port + "/room";
  const post = async (data) => {
    const res = await fetch(url, {
      method: "POST",
      body: JSON.stringify(data),
    });
    return res.ok ? res.json() : null;
  };
  const track = {
    title: "Song",
    artist: "Band",
    id: "yt_12345678901",
    path: "private",
  };
  const { id, host } = await post({ tracks: [track] });
  const r = await post({ id, host, state: { track, playing: true, time: 4 } });
  assert.equal(r.state.time, 4);
  assert.equal(r.tracks[0].path, undefined);
  const next = await post({
    id,
    state: { track, playing: false, time: 0 },
    add: { ...track, id: "yt_12345678902" },
  });
  assert.equal(next.host, undefined);
  assert.equal(next.state.playing, true);
  assert.equal(next.tracks.length, 2);
  assert.equal(await post({ id, add: { id: "local" } }), null);
});
