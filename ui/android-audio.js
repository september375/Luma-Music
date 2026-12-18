// Shared media controls for the Android and Windows native bridges.
let sequence = 0;
export class AndroidAudio {
  constructor(bridge, id, time, volume, stateChanged, metadata) {
    this.bridge = bridge;
    this.request = String(++sequence);
    this.paused = true;
    this.duration = NaN;
    this.position = time;
    this.stateChanged = stateChanged;
    this.handle = ({ data }) => {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (msg.request !== this.request || this.closed) return;
      if (Number.isFinite(msg.time)) {
        this.position = msg.time;
        this.syncAt = performance.now();
      }
      if (msg.duration > 0) this.duration = msg.duration;
      switch (msg.event) {
        case "playing":
          this.paused = false;
          this.finish();
          this.stateChanged();
          break;
        case "paused":
          this.paused = true;
          this.stateChanged();
          break;
        case "ended":
          this.paused = true;
          this.onended?.();
          break;
        case "error":
          this.paused = true;
          this.detail =
            msg.detail || "The native player could not play the song.";
          if (this.waiting) this.finish(Error(this.detail));
          else this.onerror?.();
          break;
        case "next":
        case "shake":
        case "prev":
          this.oncontrol?.(msg.event);
          break;
        case "time":
          this.ontimeupdate?.();
      }
    };
    bridge.onmessage = this.handle;
    this.ready = new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.timer = setTimeout(
        () => this.finish(Error("Native audio timed out.")),
        60000,
      );
      this.send("load", {
        id: id.slice(3),
        time,
        volume,
        title: metadata?.title,
        artist: metadata?.artist,
      });
    });
  }

  finish(error) {
    clearTimeout(this.timer);
    if (error) this.waiting?.reject(error);
    else this.waiting?.resolve();
    this.waiting = null;
  }

  send(op, args = {}) {
    if (!this.closed)
      this.bridge.postMessage(
        JSON.stringify({ request: this.request, op, ...args }),
      );
  }
  set volume(volume) {
    this.send("volume", { volume });
  }
  get lyricTime() {
    return (
      this.position +
      (this.paused || !this.syncAt
        ? 0
        : Math.min(0.55, (performance.now() - this.syncAt) / 1000))
    );
  }
  get currentTime() {
    return this.position;
  }
  set currentTime(time) {
    this.position = time;
    this.syncAt = performance.now();
    this.send("seek", { time });
  }
  pause() {
    this.paused = true;
    this.send("pause");
  }
  async play() {
    this.paused = false;
    this.send("play");
  }
  dispose() {
    if (this.closed) return;
    this.finish(Error("Playback cancelled."));
    try {
      this.send("release");
    } finally {
      this.closed = true;
      if (this.bridge.onmessage === this.handle) this.bridge.onmessage = null;
    }
  }
}
