import test from "node:test";
import assert from "node:assert/strict";
import { dominantColors } from "../ui/ambient.js";

test("palette ranks four distinct colors by visible area", () => {
  const pixels = [];
  for (const [hex, n] of [
    [0xd7503a, 32],
    [0x02ce84, 8],
    [0x8156f6, 20],
    [0xffce38, 10],
  ]) {
    for (let i = 0; i < n; i++)
      pixels.push(hex >> 16, (hex >> 8) & 255, hex & 255, 255);
  }
  for (let i = 0; i < 80; i++) pixels.push(255, 255, 255, 5);
  assert.deepEqual(dominantColors(new Uint8ClampedArray(pixels)), [
    "#d7503a",
    "#8156f6",
    "#ffce38",
    "#02ce84",
  ]);
});
test("a single color yields four related shades without introducing a hue", () => {
  const palette = dominantColors([99, 99, 99, 255]);
  assert.equal(palette[0], "#636363");
  assert.equal(new Set(palette).size, 4);
  assert.ok(palette.every((c) => /^#(..)\1\1$/.test(c)));
});
test("missing and fully transparent artwork use the same stable fallback", () => {
  assert.deepEqual(dominantColors([155, 78, 9, 0]), dominantColors([]));
  assert.equal(dominantColors([]).length, 4);
});
