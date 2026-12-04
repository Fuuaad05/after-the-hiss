import { useEffect, useRef } from "react";
import { computePeaks, formatTime, type Mode } from "./audio";

export interface Region {
  start: number;
  end: number;
}

interface Props {
  buffer: AudioBuffer | null;
  restored: AudioBuffer | null; // drawn on the same fixed scale when the Restored monitor is selected
  ghost: AudioBuffer | null; // the real residual, drawn slightly offset when Ghost is selected
  show: Mode;
  phrase: Region | null; // the demo's marked speech passage, if any
  time: number;
  duration: number;
  selection: Region | null; // drawn when start < end
  selectionValid: boolean;
  profileCaptured: boolean;
  onSeek: (seconds: number) => void;
  onSelect: (start: number, end: number) => void;
}

const RULER_H = 22;
const DRAG_PX = 4; // movement below this is a click (seek), above it a selection
const COLORS = {
  wave: "#EEE5D2",
  dim: "#6d6a5c",
  mid: "#42473D",
  head: "#F19B52",
  ghost: "#E0A090",
  tick: "#B9B29F",
  bad: "#B85F4E",
};

type Peaks = { w: number; min: Float32Array; max: Float32Array };

/** Real waveform from decoded samples, fixed +/-1.0 vertical scale, shared time ruler, playhead and noise region. */
export function Waveform({
  buffer,
  restored,
  ghost,
  show,
  phrase,
  time,
  duration,
  selection,
  selectionValid,
  profileCaptured,
  onSeek,
  onSelect,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cache = useRef(new WeakMap<AudioBuffer, Peaks>());
  const drag = useRef<{ x0: number; t0: number; active: boolean } | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const peaksFor = (b: AudioBuffer, w: number): Peaks => {
      const hit = cache.current.get(b);
      if (hit && hit.w === w) return hit;
      const p = { w, ...computePeaks(b, w) };
      cache.current.set(b, p);
      return p;
    };
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const cssW = Math.max(1, Math.floor(canvas.clientWidth));
      const cssH = Math.max(1, Math.floor(canvas.clientHeight));
      const w = Math.floor(cssW * dpr);
      const h = Math.floor(cssH * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const g = canvas.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, cssW, cssH);
      const plotH = cssH - RULER_H;
      const mid = plotH / 2;
      const xOf = (t: number) => Math.min(cssW, Math.max(0, (t / duration) * cssW));

      g.fillStyle = COLORS.mid;
      g.fillRect(0, Math.round(mid), cssW, 1);
      if (!buffer || duration <= 0) return;

      // Noise region under the trace.
      if (selection && selection.end > selection.start) {
        const x1 = xOf(selection.start);
        const x2 = xOf(selection.end);
        g.fillStyle = selectionValid ? "rgba(241,155,82,0.20)" : "rgba(184,95,78,0.25)";
        g.fillRect(x1, 0, Math.max(1, x2 - x1), plotH);
        g.fillStyle = selectionValid ? COLORS.head : COLORS.bad;
        g.fillRect(x1, 0, 1, plotH);
        g.fillRect(Math.max(0, x2 - 1), 0, 1, plotH);
        if (profileCaptured) g.fillRect(x1, 0, Math.max(1, x2 - x1), 3);
      }

      const trace = (b: AudioBuffer, color: string, dy = 0) => {
        const { min, max } = peaksFor(b, cssW);
        g.fillStyle = color;
        for (let x = 0; x < cssW; x++) {
          const y1 = mid + dy - max[x] * (mid - 2);
          const y2 = mid + dy - min[x] * (mid - 2);
          g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
        }
      };
      if (show === "restored" && restored) {
        trace(buffer, COLORS.dim); // the original stays visible behind, same scale
        trace(restored, COLORS.wave);
      } else if (show === "ghost" && ghost) {
        trace(buffer, COLORS.dim);
        trace(ghost, COLORS.ghost, 3); // same scale, nudged down 3 px so it reads as a separate trace
      } else {
        trace(buffer, COLORS.wave);
      }

      if (phrase) {
        // A thin bar just above the ruler marks the passage that Replay plays.
        const p1 = xOf(phrase.start);
        const p2 = xOf(phrase.end);
        g.fillStyle = COLORS.tick;
        g.fillRect(p1, plotH - 4, Math.max(1, p2 - p1), 2);
      }

      g.fillStyle = COLORS.tick;
      g.font = "11px 'IBM Plex Mono', monospace";
      g.textBaseline = "top";
      const step = duration > 20 ? 5 : duration > 8 ? 1 : 0.5;
      const labelEvery = duration > 20 ? 5 : 1;
      for (let t = 0, i = 0; t <= duration + 1e-6 && i < 400; t += step, i++) {
        const x = Math.min(cssW - 1, Math.round((t / duration) * cssW));
        const major = Math.abs(t / labelEvery - Math.round(t / labelEvery)) < 1e-6;
        g.fillRect(x, plotH + 1, 1, major ? 6 : 3);
        if (major) {
          const label = `${t.toFixed(0)}s`;
          const tw = g.measureText(label).width;
          g.fillText(label, Math.min(Math.max(x - tw / 2, 0), cssW - tw), plotH + 8);
        }
      }

      g.fillStyle = COLORS.head;
      g.fillRect(Math.min(cssW - 2, Math.round(xOf(time))), 0, 2, plotH);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [buffer, restored, ghost, show, phrase, time, duration, selection, selectionValid, profileCaptured]);

  const timeAt = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * duration;
  };
  const round3 = (n: number) => Math.round(n * 1000) / 1000;

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!buffer || duration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x0: e.clientX, t0: timeAt(e), active: false };
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.active && Math.abs(e.clientX - d.x0) >= DRAG_PX) d.active = true;
    if (d.active) {
      const t = timeAt(e);
      onSelect(round3(Math.min(d.t0, t)), round3(Math.max(d.t0, t)));
    }
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.active) onSeek(timeAt(e)); // a click moves the playhead
  };

  return (
    <canvas
      ref={ref}
      className="waveform"
      role="img"
      aria-label={
        buffer
          ? `Waveform of the loaded recording, ${formatTime(duration)} long. Playhead at ${formatTime(time)}.` +
            (selection && selection.end > selection.start
              ? ` Noise region from ${selection.start.toFixed(3)} to ${selection.end.toFixed(3)} seconds.`
              : " No noise region selected.")
          : "Waveform area. Load a demo tape or a WAV file to see the recording."
      }
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => (drag.current = null)}
    />
  );
}
