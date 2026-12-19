import { windowsBridge } from "./windows-audio.js";
import { AndroidAudio as NativeAudio } from "./android-audio.js";
import { matchSong } from "./collections.js";
import {
  isMusicId,
  streamSources,
  nativeSource,
  feedAudio,
} from "./innertube.js";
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
    return this.a?.currentTime ?? this.s.time ?? 0;
  }
  init() {
    if (this.ctx || !window.AudioContext) return;
    const ctx = (this.ctx = new AudioContext());
    this.out = ctx.createGain();
    let prev = this.out;
    this.filters = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map(
      (hz, i) => {
        const f = ctx.createBiquadFilter();
        f.type = i === 0 ? "lowshelf" : i === 9 ? "highshelf" : "peaking";
        f.frequency.value = hz;
        prev.connect(f);
        prev = f;
        return f;
      },
    );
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
    if (this.a instanceof NativeAudio) {
      this.release(this.a);
      this.a = null;
    }
    this.seek(0);
    this.update();
  }
  seek(v) {
    this.s.time = v;
    if (this.a && Number.isFinite(v)) this.a.currentTime = v;
    this.tick();
  }
  release(a) {
    if (a instanceof NativeAudio) return a.dispose();
    if (a) {
      a.transfer?.abort();
      a.pause();
      a.g?.disconnect();
      a.node?.disconnect();
      if (a.src.startsWith("blob:")) URL.revokeObjectURL(a.src);
      a.removeAttribute("src");
      a.load();
    }
  }
  async toggle(force = false) {
    if (this.pending) return force ? undefined : this.pause();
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
    if (random && queue.length > 1 && dir > 0) {
      const other = queue.filter(
        (x) => x !== id && this.lookup(x)?.artist !== this.lookup(id)?.artist,
      );
      if (other.length) return other[Math.floor(Math.random() * other.length)];
      return queue[
        (i + 1 + Math.floor(Math.random() * (queue.length - 1))) % queue.length
      ];
    }
    if (automatic && i === queue.length - 1 && !repeat) return;
    return queue[(i + dir + queue.length) % queue.length];
  }
  step(dir, auto = false, fade = 0) {
    if (dir < 0 && this.time > 4) return this.seek(0);
    const id = this.next(dir, auto);
    if (id) this.play(id, 0, fade);
    else if (auto && this.s.pref.radio && this.radio) {
      this.radio().then((handled) => {
        if (!handled) this.stop();
      });
    } else this.stop();
  }
  prepare(track) {
    // Never start a separate native audio process just for a hover.
    if (!this.playing || !(this.a instanceof NativeAudio)) return;
    const id = track.id;
    if (
      !native ||
      this.pending ||
      this.s.pref.fast ||
      navigator.connection?.saveData ||
      navigator.onLine === false ||
      !/^yt_[\w-]{11}$/.test(id) ||
      (this.playing && this.s.id === id)
    )
      return;
    const now = performance.now();
    if (this.hint && now - this.hint.at < (this.hint.id === id ? 20000 : 1800))
      return;
    if (
      this.s.tracks.some((t) => t.linkedSong === id) ||
      matchSong(track, this.s.tracks)
    )
      return;
    this.hint = { id, at: now };
    const bridge = window.LumaAudio || (this.windows ??= windowsBridge());
    if (bridge) {
      try {
        bridge.postMessage(
          JSON.stringify({ op: "prime", request: "0", id: id.slice(3) }),
        );
      } catch {}
    }
  }
  async startStream(id, time, token) {
    const bridge = window.LumaAudio || (this.windows ??= windowsBridge());
    if (bridge && /^yt_[\w-]{11}$/.test(id)) {
      // Each native backend owns a single player. Stop the old session before taking
      // the message channel. Late events are scoped to their request ID.
      if (this.a instanceof NativeAudio) {
        this.release(this.a);
        this.a = null;
      }
      const audio = (this.loading = new NativeAudio(
        bridge,
        id,
        time,
        this.s.volume,
        () => {
          if (this.a === audio) this.update();
        },
        this.lookup(id),
      ));
      try {
        await audio.ready;
        return audio;
      } catch (error) {
        this.release(audio);
        this.loading = this.loading === audio ? null : this.loading;
        if (token !== this.token) return;
        if (!error.message.includes("native audio library is unavailable"))
          throw error;
      }
    }
    let last;
    const sources = await streamSources(id);
    const attempts = [
      ...sources
        .filter(nativeSource)
        .map((source) => ({ source, native: true })),
      ...sources.map((source) => ({ source, native: false })),
    ];
    const denied = new Set();
    let transportError;
    for (const attempt of attempts) {
      if (token !== this.token) return;
      // A denied native URL should not be requested again by the WebView.
      if (!attempt.native && denied.has(attempt.source.url)) continue;
      const a = (this.loading = new Audio());
      a.volume = this.s.volume;
      a.preload = "auto";
      let timer;
      try {
        const failed = new Promise((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                Error("Audio took too long to start. Check your connection."),
              ),
            20000,
          );
          a.transfer = new AbortController();
          a.transfer.signal.addEventListener(
            "abort",
            () => reject(Error("Cancelled")),
            { once: true },
          );
        });
        let pumping;
        if (attempt.native) {
          pumping = feedAudio(a, attempt.source, a.transfer.signal, (pct) =>
            this.buffering(id, pct),
          );
          if (!a.src) await Promise.race([pumping, failed]);
        } else a.src = attempt.source.url;
        if (token !== this.token) return;
        if (time) a.currentTime = time;
        const started = a.play();
        if (pumping) {
          const playing = pumping.then(() => started);
          await Promise.race([started, playing, failed]);
          pumping.catch((e) => {
            if (a.transfer.signal.aborted || this.a !== a) return;
            this.s.time = a.currentTime;
            this.a = null;
            this.release(a);
            this.update();
            this.error(
              typeof e === "string"
                ? e
                : "Audio interrupted. Press Play to reconnect.",
            );
          });
        } else await Promise.race([started, failed]);
        return a;
      } catch (e) {
        if (attempt.native && typeof e === "string") transportError = e;
        const code = a.error?.code;
        this.release(a);
        if (token !== this.token) return;
        this.loading = null;
        if (typeof e === "string" && /HTTP (401|429)/.test(e)) throw e;
        if (typeof e === "string" && e.includes("HTTP 403")) {
          denied.add(attempt.source.url);
          continue;
        }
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
                    : "The audio format could not be played on this device.",
              );
      } finally {
        clearTimeout(timer);
      }
    }
    throw transportError || last;
  }
  async play(id, time = 0, fade = 0) {
    if (!id) return this.error("Import a song to start listening.");
    const token = ++this.token,
      s = this.s;
    this.release(this.loading);
    this.loading = null;
    this.pending = true;
    this.hint = null;
    const remote = isMusicId(id);
    let online = remote;
    this.buffering(remote ? id : null);
    let a;
    try {
      const trackInfo = this.lookup(id);
      this.onPrepare?.(trackInfo);
      const copy =
        remote &&
        trackInfo &&
        (s.tracks.find((t) => t.linkedSong === id) ||
          matchSong(trackInfo, s.tracks));
      const blob = copy
        ? await media(copy.id).catch(() => null)
        : remote
          ? null
          : await media(id);
      if (token !== this.token) return;
      online = remote && !blob;
      if (online) {
        a = await this.startStream(id, time, token);
      } else {
        this.init();
        await this.ctx?.resume();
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
      this.onTrack?.(a);
      s.id = id;
      s.time = time;
      if (!s.queue.includes(id)) s.queue.push(id);
      if (!s.privateSession)
        s.recent = [id, ...s.recent.filter((x) => x !== id)].slice(0, 100);
      const track = this.current;
      if (track && Number.isFinite(a.duration)) track.duration = a.duration;
      if (track && navigator.mediaSession && window.MediaMetadata)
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
        // Speculate only on a predictable, online queue transition.
        if (
          a instanceof NativeAudio &&
          !a.primed &&
          !a.paused &&
          !s.pref.fast &&
          !navigator.connection?.saveData &&
          !s.random &&
          !this.pending &&
          left > 2 &&
          left <= 18 &&
          a.currentTime >= 3 &&
          navigator.onLine !== false
        ) {
          const next = this.next(1, true);
          a.primed = true;
          if (
            next &&
            next !== id &&
            /^yt_[\w-]{11}$/.test(next) &&
            !s.tracks.some((t) => t.linkedSong === next) &&
            !matchSong(this.lookup(next) || {}, s.tracks)
          )
            a.send("prime", { id: next.slice(3) });
        }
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
          s.time = a.currentTime || s.time;
          this.a = null;
          this.release(a);
          this.update();
          this.error(
            a.detail ||
              "Stream interrupted. Press Play to get a fresh audio link.",
          );
        } else this.error("Audio decoding failed.");
      };
      this.update();
    } catch (e) {
      if (a && a !== this.a) this.release(a);
      if (token === this.token) {
        if (!this.a && remote) {
          s.id = id;
          s.time = time;
          this.update();
        }
        this.error(
          online
            ? typeof e === "string"
              ? e
              : e?.message || "Audio request failed."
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
