import { test } from "node:test";
import assert from "node:assert/strict";
import { clock, move, lrc, playlist, shuffle } from "../ui/model.js";
test("timestamps including repeated lines", () => {
  assert.deepEqual(lrc("[01:03][00:02.50] words"), [
    { t: 2.5, text: "words" },
    { t: 63, text: "words" },
  ]);
  assert.deepEqual(lrc("plain text"), []);
});
test("M3U matches unique library files only", () => {
  assert.deepEqual(
    playlist("#EXTM3U\r\nMusic/x.mp3\na.mp3\n../x.mp3", [
      { file: "a.mp3", id: 1 },
      { file: "a.mp3", id: 2 },
      { file: "X.mp3", id: 3 },
    ]),
    [3],
  );
});
test("queue bounds and permutations", () => {
  const a = [1, 2, 3];
  move(a, 0, 2);
  move(a, 2, 3);
  assert.deepEqual(a, [2, 3, 1]);
  assert.deepEqual(shuffle(a).sort(), [1, 2, 3]);
  assert.equal(clock(121), "2:01");
});
import { wordTimes } from "../ui/model.js";
test("Enhanced LRC with offsets and a final end marker", () => {
  const rows = lrc(
    "[offset:100]\n[00:01.00]<00:01.00>Come <00:01.45>home<00:03.00>",
  );
  assert.equal(rows[0].text, "Come home");
  const w = wordTimes(rows, 0, 5);
  assert.equal(w[0].t, 0.9);
  assert.equal(w[1].end, 2.9);
  assert.equal(w[0].end, w[1].t);
});
test("Estimated words end by the next line", () => {
  const rows = lrc("[00:01]Come home\n[00:02]Again");
  const w = wordTimes(rows, 0, 10);
  assert.equal(w[0].t, 1);
  assert.equal(w[1].end, 2);
});
