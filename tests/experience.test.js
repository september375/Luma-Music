import test from "node:test";
import assert from "node:assert/strict";
import {
  seal,
  openVault,
  blend,
  transfer,
  translate,
} from "../ui/experience.js";
test("Vault authenticates ciphertext and password", async () => {
  const list = { name: "Late night", ids: ["1", "2"] },
    key = "test-only-password";
  const encrypted = await seal(list, key);
  assert(!JSON.stringify(encrypted).includes(list.name));
  assert.deepEqual(await openVault(encrypted, key), list);
  await assert.rejects(openVault(encrypted, "another-password"));
  await assert.rejects(
    openVault({ ...encrypted, data: encrypted.data.slice(4) }, key),
  );
});
test("Blend favours shared tastes then alternates", () =>
  assert.deepEqual(
    blend(
      [
        { id: 1, artist: "A" },
        { id: 2, artist: "B" },
        { id: 3, artist: "C" },
      ],
      ["A", "C"],
      ["B", "C"],
    ),
    [3, 1, 2],
  ));
test("Queue imports reject local identifiers", () => {
  const q = {
    format: "LumaQueue2",
    queue: [{ id: "yt_12345678901", title: "Example", artist: "Music" }],
    seconds: 4,
  };
  assert.deepEqual(transfer(JSON.stringify(q)), q);
  q.queue[0].id = "file:local";
  assert.throws(() => transfer(JSON.stringify(q)));
});
test("Translation respects line order", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => ({
    ok: true,
    json: async () => ({
      translatedText: JSON.parse(init.body).q.map((x) => x + "!"),
    }),
  }));
  const out = await translate(
    Array.from({ length: 37 }, (_, i) => ({ text: String(i) })),
    "https://example.org/translate",
    "hi",
  );
  assert.equal(out[36], "36!");
});
