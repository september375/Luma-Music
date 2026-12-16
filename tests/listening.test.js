import test from "node:test";
import assert from "node:assert/strict";
import {
  summary,
  record,
  handoff,
  receive,
  recommendations,
  month,
} from "../ui/listening.js";
const song = {
  id: "yt_abcdefghijk",
  title: "Blue",
  artist: "River",
  kind: "Music",
};
test("Handoff carries a track and position, never a media URL", () => {
  assert.deepEqual(receive(handoff(song, 97.7)), { track: song, time: 97 });
  assert.equal(handoff({ id: "local" }, 0), "");
  for (const code of [
    "",
    "null",
    '["Luma1","file:///tmp",0,"",""]',
    handoff(song, -1),
  ])
    assert.throws(() => receive(code));
});
test("Radio excludes recent, duplicate, queued and non-music entries", () => {
  const alt = { ...song, id: "yt_abcdefghijz" };
  assert.deepEqual(
    recommendations(
      [song, song, alt, { ...alt, kind: "Artist" }],
      [alt.id],
      [],
    ),
    [song],
  );
  assert.deepEqual(recommendations([song], [], [song.id]), []);
});
test("Monthly recap separates years, rejects large seek jumps and totals across months", () => {
  const book = {};
  record(book, song.id, 2, true, "2026-01");
  record(book, song.id, 4, false, "2026-02");
  record(book, song.id, 120, false, "2026-02");
  record(book, song.id, 5, true, "2025-12");
  assert.equal(month(new Date(2026, 0, 3)), "2026-01");
  assert.deepEqual(
    summary(book, "2026", () => song),
    { seconds: 6, plays: 1, tracks: [song], artists: ["River"] },
  );
  assert.equal(summary(book, "2026-02", () => song).seconds, 4);
});
