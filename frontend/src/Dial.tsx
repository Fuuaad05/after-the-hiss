import { useRef } from "react";

export type AppliedState = "none" | "current" | "outdated";

interface Props {
  value: number; // the proposed setting
  onChange: (v: number) => void;
  applied: number | null; // Reduction used for the last result, if any
  appliedState: AppliedState;
}

const MIN = 0;
const MAX = 100;
const SWEEP = 270; // degrees, from -135 (minimum) to +135 (maximum), 0 pointing up

const clamp = (n: number) => Math.min(MAX, Math.max(MIN, Math.round(n)));

/**
 * Reduction dial. The native range input and number field are the keyboard and screen-reader
 * controls. The SVG face can also be turned by mouse, touch or pen; it edits the same value.
 * Turning it only changes the proposed setting. Apply settings does the processing.
 */
export function Dial({ value, onChange, applied, appliedState }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const turning = useRef(false);
  const angle = -SWEEP / 2 + ((value - MIN) / (MAX - MIN)) * SWEEP;
  const ticks = Array.from({ length: 11 }, (_, i) => -SWEEP / 2 + (i / 10) * SWEEP);

  const fromPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const dx = clientX - (r.left + r.width / 2);
    const dy = clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < r.width * 0.06) return; // too close to the centre to give a direction
    let a = (Math.atan2(dx, -dy) * 180) / Math.PI; // 0 = up, clockwise positive, -180..180
    if (a > SWEEP / 2 || a < -SWEEP / 2) {
      // The gap at the bottom: stick to the nearer end of travel, so the dial never jumps across it.
      a = value >= 50 ? SWEEP / 2 : -SWEEP / 2;
    }
    onChange(clamp(((a + SWEEP / 2) / SWEEP) * (MAX - MIN) + MIN));
  };

  return (
    <div className="dial">
      <svg
        ref={svgRef}
        viewBox="0 0 200 200"
        className="dial-face"
        aria-hidden="true"
        focusable="false"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          turning.current = true;
          fromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (turning.current) fromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={() => (turning.current = false)}
        onPointerCancel={() => (turning.current = false)}
      >
        <circle cx="100" cy="100" r="92" className="dial-rim" />
        {ticks.map((a, i) => (
          <line
            key={i}
            x1="100"
            y1="14"
            x2="100"
            y2={i % 5 === 0 ? 28 : 22}
            transform={`rotate(${a} 100 100)`}
            className="dial-tick"
          />
        ))}
        <circle cx="100" cy="100" r="64" className="dial-knob" />
        <circle cx="100" cy="100" r="52" className="dial-cap" />
        <g transform={`rotate(${angle} 100 100)`}>
          <line x1="100" y1="100" x2="100" y2="48" className="dial-pointer" />
        </g>
      </svg>
      <dl className="dial-ledger">
        <div className="ledger-cell">
          <dt>Proposed</dt>
          <dd className="ledger-num proposed">{value}</dd>
        </div>
        <div className={`ledger-cell applied ${appliedState}`}>
          <dt>Last applied</dt>
          <dd className="ledger-num">{applied ?? "–"}</dd>
          <dd className="ledger-tag">
            {appliedState === "current" ? "in use" : appliedState === "outdated" ? "out of date" : "none yet"}
          </dd>
        </div>
      </dl>
      <div className="dial-inputs">
        <div className="dial-label-row">
          <label htmlFor="reduction-range" className="dial-label">
            Reduction setting
          </label>
          <span id="reduction-note" className="dial-note">
            0–100, not a % of hiss removed
          </span>
        </div>
        <input
          id="reduction-range"
          type="range"
          min={MIN}
          max={MAX}
          step={1}
          value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
          aria-describedby="reduction-note"
        />
        <div className="dial-number">
          <label htmlFor="reduction-number" className="sr-only">
            Reduction value, 0 to 100
          </label>
          <input
            id="reduction-number"
            type="number"
            inputMode="numeric"
            min={MIN}
            max={MAX}
            step={1}
            value={value}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (e.target.value !== "" && Number.isFinite(n)) onChange(clamp(n));
            }}
          />
        </div>
      </div>
    </div>
  );
}
