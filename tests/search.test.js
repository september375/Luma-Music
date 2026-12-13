import { test } from "node:test";
import assert from "node:assert/strict";
import { rank, normalize } from "../ui/search.js";
const library = [
  { title: "Déjà vu (live)", artist: "Test", album: "Archive" },
  { title: "Déjà vu", artist: "Test", album: "Collection" },
  { title: "नदी", artist: "आकाश", album: "संगीत" },
];
test("rank exact first with accents and punctuation", () =>
  assert.equal(rank(library, "Deja-vu")[0], library[1]));
test("match artist album and title out of order", () =>
  assert.deepEqual(rank(library, "collection vu TEST"), [library[1]]));
test("keep non-Latin vowels intact", () => {
  assert.notEqual(normalize("नदी"), normalize("नद"));
  assert.equal(rank(library, "आकाश नदी")[0], library[2]);
});
test("one typo in longer terms, no short fuzzy guesses", () => {
  assert.equal(rank(library, "colleciton")[0], library[1]);
  assert.equal(rank(library, "vx").length, 0);
});
