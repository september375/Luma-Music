import { Channel, invoke, isTauri } from "@tauri-apps/api/core";

// Serialize commands so a quick release/next cannot race a pending load.
// Only the load channel stays open to receive mpv events.
export function windowsBridge() {
  if (!isTauri() || !/Windows NT/i.test(navigator.userAgent)) return null;
  let idleTimer;
  let pending = Promise.resolve();
  const bridge = {
    onmessage: null,
    postMessage(data) {
      const { request, op } = JSON.parse(data);
      if (op === "load" || op === "release") clearTimeout(idleTimer);
      if (op === "release") {
        idleTimer = setTimeout(() => {
          bridge.postMessage(JSON.stringify({ op: "idle", request }));
        }, 30000);
      }
      pending = pending
        .then(() => {
          const events = new Channel((line) =>
            bridge.onmessage?.({ data: line }),
          );
          return invoke("windows_audio", { data, events });
        })
        .catch((error) => {
          if (op !== "idle" && op !== "release" && op !== "prime")
            bridge.onmessage?.({
              data: JSON.stringify({
                request,
                event: "error",
                detail: String(error),
              }),
            });
        });
    },
  };
  return bridge;
}
