import assert from "node:assert/strict";
import { test } from "node:test";
import { RECONSTRUCTION_TOLERANCE, computeResidual, peak, reconstructionError } from "./ghost.ts";

// Seeded pseudo-random samples in [-1, 1), so the test is the same every run.
function noise(n: number, seed: number): Float32Array {
  const out = new Float32Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s / 2 ** 31 - 1;
  }
  return out;
}

test("Original = Restored + Ghost within the stated tolerance (stereo, near full scale)", () => {
  const o = [noise(48000, 1), noise(48000, 2)];
  const r = o.map((ch, c) => ch.map((v, i) => v * 0.6 + (i % 7 === c ? 0.01 : 0))); // a different, aligned signal
  const g = computeResidual(o, r);
  const err = reconstructionError(o, r, g);
  assert.ok(err <= RECONSTRUCTION_TOLERANCE, `error ${err}`);
  assert.ok(peak(g) > 0.1); // the residual is real, not empty
});

test("identical inputs give a silent Ghost (the Reduction 0 case)", () => {
  const o = [noise(16000, 3)];
  const g = computeResidual(o, [o[0].slice()]);
  assert.equal(peak(g), 0);
});

test("misaligned inputs are refused rather than guessed", () => {
  assert.throws(() => computeResidual([noise(10, 1)], [noise(11, 1)]), /Lengths differ/);
  assert.throws(() => computeResidual([noise(10, 1)], [noise(10, 1), noise(10, 2)]), /Channel counts differ/);
});

test("a one-sample offset would be caught as a large residual", () => {
  const o = [noise(4000, 4)];
  const shifted = new Float32Array(4000);
  shifted.set(o[0].subarray(0, 3999), 1);
  assert.ok(peak(computeResidual(o, [shifted])) > 0.5);
});
