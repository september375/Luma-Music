import test from "node:test";
import assert from "node:assert/strict";
import { mix23, record23, releaseMatches, syncOrigin } from "../ui/pulse.js";
test("DJ learns early skips, stays stable per week and avoids adjacent artists", () => {
  const tracks = Array.from({ length: 12 }, (_, i) => ({
      id: "t" + i,
      artist: "a" + (i % 3),
    })),
    stats = {};
  const today = new Date("2026-12-17T15:00:00Z");
  const one = mix23(tracks, stats, [], "week", today);
  assert.deepEqual(one, mix23(tracks, stats, [], "week", today));
  for (let i = 0; i < 4; i++) record23(stats, one[0].id, 0, true, today);
  assert.notEqual(mix23(tracks, stats, [], "week", today)[0].id, one[0].id);
  assert.equal(new Set(one).size, 12);
  assert.notEqual(one[0].artist, one[1].artist);
  record23(stats, "t1", 7, false, today);
  assert.equal(stats.t1.seconds, 7);
});
test("Radar filters unrelated artists and earlier years", () => {
  const a = {
    id: "release",
    kind: "Release",
    artist: "Sunny",
    year: new Date().getFullYear(),
  };
  assert.deepEqual(
    releaseMatches(
      [a, { ...a, year: 1980 }, { ...a, artist: "Sunny Day" }],
      "sunny",
    ),
    [a],
  );
  assert.throws(() => syncOrigin("http://example.com"));
});
