import { test } from "node:test";
import assert from "node:assert/strict";
import { musicPage, streamUrl, artwork, browseMusic } from "../ui/audius.js";

test("public tracks only, with stable metadata", () => {
  const t = {
    id: "Ab1",
    title: "Song",
    access: { stream: true },
    is_streamable: true,
    stream: { url: "temporary" },
  };
  const { items } = musicPage(
    [
      t,
      ...[
        { is_private: true },
        { is_stream_gated: true },
        { access: {} },
        { is_available: false },
        { is_delete: true },
        { id: "../x" },
      ].map((flags) => ({ ...t, ...flags })),
    ],
    0,
  );
  assert.equal(items.length, 1);
  assert.ok(!JSON.stringify(items).includes("temporary"));
  assert.equal(
    streamUrl(items[0].id),
    "https://api.audius.co/v1/tracks/Ab1/stream?app_name=LumaMusic",
  );
  assert.throws(() => streamUrl("aud_../other"));
  assert.equal(artwork("javascript:alert(1)"), "");
});
test("collection IDs cannot change request paths", async () => {
  await assert.rejects(
    browseMusic({ mode: "Artist", q: "../test" }, new AbortController()),
    /Invalid/,
  );
});
