import { matchSong } from "./collections.js";
import { isMusicId, streamUrls } from "./innertube.js";
import { media, call, native } from "./platform.js";
export class Player {
  constructor(state, update, tick, error, lookup, buffering) {
    this.buffering = buffering;
    this.lookup = lookup;
    this.s = state;
    this.update = update;
    this.tick = tick;
    this.error = error;
    this.token = 0;
    const m = navigator.mediaSession;
    if (m)
      for (const [k, fn] of Object.entries({
        play: () => this.toggle(true),
        pause: () => this.pause(),
        previoustrack: () => this.step(-1),
        nexttrack: () => this.step(1),
        stop: () => this.stop(),
        seekto: (e) => this.seek(e.seekTime),
      }))
        try {
          m.setActionHandler(k, fn);
        } catch {}
  }
  get current() {
    return this.lookup(this.s.id);
  }
  get playing() {
    return this.a && !this.a.paused;
  }
  get time() {
    return this.a?.currentTime || this.s.time || 0;
  }
  init() {
    if (this.ctx || !window.AudioContext) return;
    const ctx = (this.ctx = new AudioContext());
    this.out = ctx.createGain();
    let prev = this.out;
    this.filters = [90, 350, 1000, 4000, 12000].map((hz, i) => {
      const f = ctx.createBiquadFilter();
      f.type = i === 0 ? "lowshelf" : i === 4 ? "highshelf" : "peaking";
      f.frequency.value = hz;
      prev.connect(f);
      prev = f;
      return f;
    });
    prev.connect(ctx.destination);
    this.apply();
  }
  apply() {
    if (this.out) {
      this.out.gain.value = this.s.volume;
      this.filters.forEach((f, i) => (f.gain.value = this.s.pref.eq[i]));
    }
    if (this.a && !this.a.g) this.a.volume = this.s.volume;
  }
  pause() {
    this.token++;
    this.pending = false;
    this.buffering(null);
    this.release(this.loading);
    this.loading = null;
    this.a?.pause();
    this.release(this.old);
    this.old = null;
    this.update();
  }
  stop() {
    this.pause();
    this.seek(0);
    this.update();
  }
  seek(v) {
    this.s.time = v;
    if (this.a && Number.isFinite(v)) this.a.currentTime = v;
    this.tick();
  }
  release(a) {
    if (a) {
      a.pause();
      a.g?.disconnect();
      a.node?.disconnect();
      if (a.src.startsWith("blob:")) URL.revokeObjectURL(a.src);
      a.removeAttribute("src");
      a.load();
    }
  }
  async toggle(force = false) {
    if (this.playing && !force) return this.pause();
    if (!this.a)
      return this.play(
        this.s.id || this.s.queue[0] || this.s.tracks[0]?.id,
        this.s.time,
      );
    try {
      await this.ctx?.resume();
      await this.a.play();
      this.update();
    } catch {
      this.error("Playback unavailable. Check your audio device or format.");
    }
  }
  next(dir, automatic = false) {
    const { queue, id, repeat, random } = this.s;
    if (automatic && repeat === 2) return id;
    let i = queue.indexOf(id);
    if (random && queue.length > 1 && dir > 0)
      return queue[
        (i + 1 + Math.floor(Math.random() * (queue.length - 1))) % queue.length
      ];
    if (automatic && i === queue.length - 1 && !repeat) return;
    return queue[(i + dir + queue.length) % queue.length];
  }
  step(dir, auto = false, fade = 0) {
    if (dir < 0 && this.time > 4) return this.seek(0);
    const id = this.next(dir, auto);
    if (id) this.play(id, 0, fade);
    else this.stop();
  }
  async startStream(id, time, token) {
    let last;
    const sources = await streamUrls(id);
    for (const url of sources) {
      if (token !== this.token) return;
      const a = (this.loading = new Audio());
      a.volume = this.s.volume;
      a.preload = "auto";
      a.src = url;
      let timer;
      try {
        if (time) a.currentTime = time;
        await Promise.race([
          a.play(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () =>
                reject(
                  Error("Audio took too long to start. Check your connection."),
                ),
              15000,
            );
          }),
        ]);
        return a;
      } catch (e) {
        const code = a.error?.code;
        this.release(a);
        if (token !== this.token) return;
        this.loading = null;
        if (e.name === "NotAllowedError")
          throw Error("Playback needs a tap. Select the track again.");
        last =
          e.name === "Error"
            ? e
            : Error(
                code === 3
                  ? "This device could not decode the audio."
                  : code === 2
                    ? "Audio connection interrupted. Check your network."
                    : "YouTube returned a stream but the player could not open it. Try a local copy.",
              );
      } finally {
        clearTimeout(timer);
      }
    }
    throw last;
  }
  async play(id, time = 0, fade = 0) {
    if (!id) return this.error("Import a song to start listening.");
    const token = ++this.token,
      s = this.s;
    this.release(this.loading);
    this.loading = null;
    this.pending = true;
    const online = isMusicId(id);
    this.buffering(online ? id : null);
    let a;
    try {
      if (online) {
        a = await this.startStream(id, time, token);
      } else {
        this.init();
        await this.ctx?.resume();
        const blob = await media(id);
        if (token !== this.token) return;
        if (!blob) throw Error("File missing. Import the track again.");
        a = this.loading = new Audio(URL.createObjectURL(blob));
        if (this.ctx) {
          a.node = this.ctx.createMediaElementSource(a);
          a.g = this.ctx.createGain();
          a.node.connect(a.g);
          a.g.connect(this.out);
          if (fade && this.a?.g) a.g.gain.value = 0;
        } else a.volume = s.volume;
        if (time) a.currentTime = time;
        try {
          await a.play();
        } catch (e) {
          if (!native || blob.size > 33554432 || e.name !== "NotSupportedError")
            throw e;
          const wav = await call(
            "decode_audio",
            new Uint8Array(await blob.arrayBuffer()),
          );
          if (token !== this.token) {
            this.release(a);
            return;
          }
          URL.revokeObjectURL(a.src);
          a.src = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
          if (time) a.currentTime = time;
          await a.play();
        }
      }
      if (token !== this.token) {
        this.release(a);
        return;
      }
      this.release(this.old);
      this.old = null;
      if (fade && this.a?.g && a.g) {
        const old = (this.old = this.a),
          t = this.ctx.currentTime;
        old.g.gain.cancelScheduledValues(t);
        old.g.gain.setValueAtTime(old.g.gain.value, t);
        old.g.gain.linearRampToValueAtTime(0, t + fade);
        a.g.gain.setValueAtTime(0, t);
        a.g.gain.linearRampToValueAtTime(1, t + fade);
        setTimeout(() => {
          if (this.old === old) {
            this.release(old);
            this.old = null;
          }
        }, fade * 1000);
      } else this.release(this.a);
      this.a = a;
      s.id = id;
      s.time = time;
      if (!s.queue.includes(id)) s.queue.push(id);
      s.recent = [id, ...s.recent.filter((x) => x !== id)].slice(0, 100);
      const track = this.current;
      if (Number.isFinite(a.duration)) track.duration = a.duration;
      if (navigator.mediaSession && window.MediaMetadata)
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album,
        });
      a.ontimeupdate = () => {
        if (a !== this.a) return;
        s.time = a.currentTime;
        this.tick();
        const left = a.duration - a.currentTime,
          f = s.pref.fade;
        if (
          a.g &&
          f &&
          !this.pending &&
          !a.paused &&
          a.duration > 2 * f &&
          left > 0 &&
          left <= f
        ) {
          const next = this.next(1, true);
          if (next && !isMusicId(next)) this.play(next, 0, left);
        }
      };
      a.onended = () => {
        if (a === this.a && !this.pending) this.step(1, true);
      };
      a.onerror = () => {
        if (a !== this.a) return;
        if (online) {
          this.a = null;
          this.release(a);
          this.update();
          this.error(
            "Stream interrupted. Press Play to get a fresh audio link.",
          );
        } else this.error("Audio decoding failed.");
      };
      this.update();
    } catch (e) {
      if (a && a !== this.a) this.release(a);
      if (token === this.token) {
        if (online && this.lookup(id)) {
          const copy = matchSong(this.lookup(id), s.tracks);
          if (copy) {
            s.queue = s.queue.map((other) => (other === id ? copy.id : other));
            this.error("Streaming failed. Playing your local copy.");
            return this.play(copy.id, time);
          }
        }
        this.error(
          online
            ? typeof e === "string"
              ? e
              : e.name === "Error"
                ? e.message
                : "YouTube Music audio unavailable. Try another song."
            : e.message || "Cannot play this format",
        );
        if (fade) s.pref.fade = 0;
      }
    } finally {
      if (token === this.token) {
        this.pending = false;
        this.buffering(null);
        this.loading = null;
      }
    }
  }
}
