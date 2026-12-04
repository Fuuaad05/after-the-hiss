export type Mode = "original" | "restored" | "ghost";
const MODES: readonly Mode[] = ["original", "restored", "ghost"];

const FADE_SECONDS = 0.025; // click-preventing crossfade between monitor modes
const START_LEAD = 0.01; // sources start together this far in the future

/**
 * Transport for one recording and, once processed, its restored version and Ghost.
 *
 * One AudioContext clock and one master gain serve every version. Each version has its own
 * source and gain node, started together at the same offset, so switching only ramps the
 * per-version gains: the clip never restarts and only one version is audible apart from a
 * 25 ms crossfade. Decoded buffers are for audition only; never use them for export metadata.
 *
 * The AudioContext is created inside a user-initiated call, so nothing sounds on page load.
 */
export class Transport {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private gains: Partial<Record<Mode, GainNode>> = {};
  private sources: Partial<Record<Mode, AudioBufferSourceNode>> = {};
  private buffers: Partial<Record<Mode, AudioBuffer>> = {};
  private mode: Mode = "original";
  private offset = 0; // seconds, valid while paused
  private startedAt = 0; // ctx time corresponding to position 0 while playing
  private volume = 0.8;
  private playingNow = false;
  private stopAt: number | null = null; // end of a bounded passage replay, seconds
  private onEnded: (() => void) | null = null;

  get duration(): number {
    return this.buffers.original?.duration ?? 0;
  }
  get playing(): boolean {
    return this.playingNow;
  }
  get currentMode(): Mode {
    return this.mode;
  }
  get context(): AudioContext {
    return this.ensureContext();
  }

  setOnEnded(cb: (() => void) | null): void {
    this.onEnded = cb;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);
      for (const m of MODES) {
        const g = ctx.createGain();
        g.gain.value = m === this.mode ? 1 : 0;
        g.connect(this.master);
        this.gains[m] = g;
      }
    }
    return this.ctx;
  }

  /** Decode only. The caller decides whether the result is still wanted. */
  async decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.ensureContext().decodeAudioData(data);
  }

  /** Make `buffer` the loaded recording. Clears any restored version and Ghost, and rewinds. */
  setOriginal(buffer: AudioBuffer): void {
    this.stopSources();
    this.buffers = { original: buffer };
    this.mode = "original";
    this.offset = 0;
    this.stopAt = null;
    this.playingNow = false;
    this.applyGains(false);
  }

  /** Install or remove the restored version and its Ghost. Both must line up frame for frame with the original. */
  setRestored(restored: AudioBuffer | null, ghost: AudioBuffer | null): void {
    for (const [m, b] of [["restored", restored], ["ghost", ghost]] as const) {
      this.stopSource(m);
      if (b) this.buffers[m] = b;
      else delete this.buffers[m];
      if (!b && this.mode === m) this.setMode("original");
      if (b && this.playingNow && this.ctx) {
        // Join the running clock: at time `when` the shared position is `when - startedAt`.
        const when = this.ctx.currentTime + START_LEAD;
        const at = when - this.startedAt;
        const end = this.stopAt ?? this.duration;
        if (at < end) this.startSource(m, at, when, end - at);
      }
    }
  }

  hasRestored(): boolean {
    return this.buffers.restored !== undefined;
  }

  setMode(mode: Mode): void {
    if (mode !== "original" && !this.buffers[mode]) return;
    this.mode = mode;
    this.applyGains(true);
  }

  private applyGains(ramp: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const m of MODES) {
      const g = this.gains[m];
      if (!g) continue;
      const target = m === this.mode ? 1 : 0;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      if (ramp) g.gain.linearRampToValueAtTime(target, now + FADE_SECONDS);
      else g.gain.setValueAtTime(target, now);
    }
  }

  position(): number {
    const dur = this.duration;
    if (dur === 0) return 0;
    const p = this.playingNow && this.ctx ? this.ctx.currentTime - this.startedAt : this.offset;
    return Math.min(Math.max(p, 0), this.stopAt ?? dur);
  }

  async play(): Promise<void> {
    if (!this.buffers.original || this.playingNow) return;
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") await ctx.resume();
    if (this.offset >= this.duration) this.offset = 0;
    this.stopAt = null;
    this.startAll(this.offset);
  }

  /** Play one passage, start to end, in whichever mode is selected. Switching modes during it keeps the clock. */
  async playPassage(start: number, end: number): Promise<void> {
    if (!this.buffers.original) return;
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") await ctx.resume();
    const s = Math.min(Math.max(start, 0), this.duration);
    const e = Math.min(Math.max(end, s), this.duration);
    if (e - s <= 0) return;
    this.stopSources();
    this.stopAt = e;
    this.startAll(s);
  }

  pause(): void {
    if (!this.playingNow) return;
    this.offset = this.position();
    this.stopSources();
    this.playingNow = false;
    this.stopAt = null;
  }

  seek(seconds: number): void {
    if (!this.buffers.original) return;
    const t = Math.min(Math.max(seconds, 0), this.duration);
    this.stopAt = null; // seeking ends a passage replay; playback continues normally
    if (this.playingNow) {
      this.stopSources();
      if (t >= this.duration) {
        this.finish();
      } else {
        this.startAll(t);
      }
    } else {
      this.offset = t;
    }
  }

  setVolume(v: number): void {
    this.volume = Math.min(Math.max(v, 0), 1);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01);
  }

  private startAll(t: number): void {
    if (!this.ctx) return;
    this.applyGains(false);
    const when = this.ctx.currentTime + START_LEAD; // one shared start time keeps versions sample-aligned
    this.startedAt = when - t;
    this.playingNow = true;
    const length = (this.stopAt ?? this.duration) - t;
    for (const m of MODES) this.startSource(m, t, when, length);
  }

  private startSource(mode: Mode, t: number, when: number, length: number): void {
    const ctx = this.ctx;
    const buffer = this.buffers[mode];
    const gain = this.gains[mode];
    if (!ctx || !buffer || !gain) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(gain);
    if (mode === "original") {
      src.onended = () => {
        if (this.sources.original !== src) return; // stopped or replaced on purpose
        this.finish();
      };
    }
    this.sources[mode] = src;
    src.start(when, t, Math.max(length, 0));
  }

  private finish(): void {
    this.stopSources();
    this.playingNow = false;
    this.offset = this.stopAt ?? this.duration; // a passage replay stops at its end
    this.stopAt = null;
    this.onEnded?.();
  }

  private stopSource(mode: Mode): void {
    const src = this.sources[mode];
    if (!src) return;
    delete this.sources[mode];
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* already stopped */
    }
    src.disconnect();
  }

  private stopSources(): void {
    for (const m of MODES) this.stopSource(m);
  }

  /** Release nodes, buffers and the context. */
  async dispose(): Promise<void> {
    this.stopSources();
    for (const g of Object.values(this.gains)) g?.disconnect();
    this.gains = {};
    this.master?.disconnect();
    this.master = null;
    this.buffers = {};
    this.playingNow = false;
    this.onEnded = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") await ctx.close();
  }
}

/** Min/max peaks per pixel column from the real decoded samples (all channels folded by extremes). */
export function computePeaks(buf: AudioBuffer, columns: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(columns);
  const max = new Float32Array(columns);
  const n = buf.length;
  const per = n / columns;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < columns; i++) {
      const a = Math.floor(i * per);
      const b = Math.max(a + 1, Math.min(n, Math.floor((i + 1) * per)));
      let lo = c === 0 ? Infinity : min[i];
      let hi = c === 0 ? -Infinity : max[i];
      for (let j = a; j < b; j++) {
        const v = d[j];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      min[i] = lo;
      max[i] = hi;
    }
  }
  return { min, max };
}

export function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${String(m).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}
