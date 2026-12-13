import test from "node:test";
import assert from "node:assert/strict";
import {
  remember,
  mixResults,
  playlistId,
  parseSpotify,
  matchSong,
} from "../ui/collections.js";

test("remember only eight distinct recent queries", () => {
  const history = [];
  for (let i = 0; i < 10; i++) remember(history, "Band " + i);
  remember(history, "band 3");
  assert.equal(history.length, 8);
  assert.equal(history[0], "band 3");
  assert.ok(!history.includes("Band 3"));
});
test("mix rotates across sources and demotes recent songs", () => {
  const groups = [
    ["a", "c", "b"],
    ["b", "d"],
  ].map((ids) => ({ items: ids.map((id) => ({ kind: "Music", id })) }));
  assert.deepEqual(
    mixResults(groups, ["a"]).map((t) => t.id),
    ["c", "b", "d", "a"],
  );
});
test("recognize YouTube playlist links only", () => {
  assert.equal(
    playlistId("https://music.youtube.com/playlist?list=PL12345678&si=1"),
    "PL12345678",
  );
  assert.throws(() =>
    playlistId("https://youtube.com.evil.test/playlist?list=PL12345678"),
  );
});
test("Spotify playlists, saved tracks and CSV", () => {
  const song = { title: "One, Two", artist: "Three" };
  const playlist = {
    name: "Sunday",
    items: [
      { track: { trackName: song.title, artistName: song.artist } },
      { episode: {} },
    ],
  };
  assert.deepEqual(
    parseSpotify(JSON.stringify({ playlists: [playlist] }), "unused")[0].items,
    [song],
  );
  assert.deepEqual(
    parseSpotify(
      JSON.stringify({ tracks: [{ track: song.title, artist: song.artist }] }),
      "Liked",
    )[0].items,
    [song],
  );
  assert.deepEqual(
    parseSpotify('Track Name,Artist Name(s)\r\n"One, Two",Three', "Saved")[0]
      .items,
    [song],
  );
  assert.equal(
    matchSong(song, [{ title: song.title, artist: "Someone else" }]),
    undefined,
  );
  assert.equal(matchSong(song, [song]), song);
});
