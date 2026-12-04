import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSlip, slipFilename, slipText } from "./slip.ts";

const slip = buildSlip({
  createdAt: new Date("2026-12-03T10:00:00Z"),
  source: {
    filename: "demo-tape.wav", kind: "demo", provenance: "LibriSpeech 1272-128104-0000 (CC BY 4.0), synthetic hiss added",
    sampleRate: 16000, channels: 1, bitsPerSample: 16, frames: 125680, durationSeconds: 7.855,
  },
  output: { filename: "demo-tape-restored.wav", sampleRate: 16000, channels: 1, bitsPerSample: 16, frames: 125680, durationSeconds: 7.855 },
  processor: "noisereduce 3.0.3 stationary spectral gating",
  reduction: 90,
  noise: { start: 0.1, end: 1.4 },
});

test("the slip carries the actual values", () => {
  const text = slipText(slip);
  for (const s of ["demo-tape-restored.wav", "16-bit WAV, 16000 Hz, mono, 125680 frames (7.855 s)", "Reduction:      90", "0.100 s to 1.400 s", "noisereduce 3.0.3"]) {
    assert.ok(text.includes(s), s);
  }
  const back = JSON.parse(JSON.stringify(slip));
  assert.equal(back.treatment.reduction, 90);
  assert.deepEqual(back.treatment.noiseProfileSeconds, { start: 0.1, end: 1.4 });
  assert.equal(back.output.frames, 125680);
});

test("the slip makes no quality claims", () => {
  const text = (slipText(slip) + JSON.stringify(slip)).toLowerCase();
  for (const banned of ["score", "improve", "snr", "% of hiss", "quality"]) assert.ok(!text.includes(banned), banned);
  assert.ok(text.includes("not a percentage of hiss removed"));
});

test("slip filenames follow the output filename", () => {
  assert.equal(slipFilename("demo-tape-restored.wav", "json"), "demo-tape-restored-slip.json");
  assert.equal(slipFilename("x.WAV", "txt"), "x-slip.txt");
});
