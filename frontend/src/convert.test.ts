import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ConversionError, chooseWorkingRate, encodeWav, probeM4a, probeMp3, sniff, wavBytes, workingEncodingFor } from "./convert.ts";
import { parseWavHeader } from "./wav.ts";

const fx = (name: string) => new Uint8Array(readFileSync(new URL(`../test-fixtures/${name}`, import.meta.url)));

test("content sniffing ignores the file extension", () => {
  assert.equal(sniff(fx("demo-tape.mp3")), "mp3");
  assert.equal(sniff(fx("stereo-48k.m4a")), "m4a");
  assert.equal(sniff(new Uint8Array(readFileSync(new URL("../public/demo/demo-tape.wav", import.meta.url)))), "wav");
  assert.equal(sniff(fx("not-audio.mp3")), "unknown");
  assert.equal(sniff(new Uint8Array([0xff, 0xf1, 0x50, 0x80])), "unknown"); // raw ADTS AAC is not claimed
});

test("MP3 headers: rate, channels, layer and an estimated length", () => {
  const a = probeMp3(fx("demo-tape.mp3"));
  assert.deepEqual([a.format, a.statedSampleRate, a.statedChannels], ["MP3", 16000, 1]);
  assert.match(a.codecDetail, /^MPEG-2 Layer III/);
  assert.ok(Math.abs((a.estimatedSeconds ?? 0) - 7.855) < 0.3, String(a.estimatedSeconds));
  const b = probeMp3(fx("stereo-44k.mp3"));
  assert.deepEqual([b.statedSampleRate, b.statedChannels], [44100, 2]);
  assert.match(b.codecDetail, /^MPEG-1 Layer III/);
  const long = probeMp3(fx("too-long.mp3"));
  assert.ok((long.estimatedSeconds ?? 0) > 95, String(long.estimatedSeconds)); // rejected before decoding
});

test("M4A headers: AAC LC, rate, channels and duration", () => {
  const a = probeM4a(fx("stereo-48k.m4a"));
  assert.deepEqual([a.format, a.codecDetail, a.statedSampleRate, a.statedChannels], ["AAC in M4A", "AAC LC", 48000, 2]);
  assert.ok(Math.abs((a.estimatedSeconds ?? 0) - 6) < 0.1, String(a.estimatedSeconds));
  assert.equal(probeM4a(fx("mono-96k.m4a")).statedSampleRate, 96000);
  assert.equal(probeM4a(fx("demo-tape.m4a")).statedSampleRate, 16000);
});

test("unsupported or damaged M4A files are named, not guessed", () => {
  assert.throws(() => probeM4a(fx("alac.m4a")), (e: unknown) => e instanceof ConversionError && /ALAC/.test(e.message) && /Only AAC/.test(e.message));
  assert.throws(() => probeM4a(fx("truncated.m4a")), (e: unknown) => e instanceof ConversionError && /incomplete or damaged/.test(e.message));
  assert.throws(() => probeMp3(fx("not-audio.mp3")), ConversionError);
});

test("working rate: the file's own rate when allowed, otherwise clamped and marked as resampled", () => {
  assert.deepEqual(chooseWorkingRate(44100, 8000, 48000), { rate: 44100, resampled: false });
  assert.deepEqual(chooseWorkingRate(96000, 8000, 48000), { rate: 48000, resampled: true });
  assert.deepEqual(chooseWorkingRate(7350, 8000, 48000), { rate: 8000, resampled: true });
  assert.deepEqual(chooseWorkingRate(null, 8000, 48000), { rate: 48000, resampled: null });
});

test("working WAV: 16-bit PCM unless the decode overshoots full scale", () => {
  assert.equal(workingEncodingFor(1), "16-bit PCM");
  assert.equal(workingEncodingFor(1.02), "32-bit float");
  const left = Float32Array.from([0, 0.5, -0.5, 1, -1, 0.25]);
  const right = Float32Array.from([0.1, -0.1, 0.2, -0.2, 0, 0]);
  const pcm = encodeWav([left, right], 44100, "16-bit PCM");
  const h = parseWavHeader(pcm);
  assert.deepEqual([h?.formatTag, h?.channels, h?.sampleRate, h?.bitsPerSample, h?.frames], [1, 2, 44100, 16, 6]);
  assert.equal(pcm.byteLength, wavBytes(6, 2, "16-bit PCM"));
  const d = new DataView(pcm);
  assert.deepEqual([d.getInt16(44 + 3 * 4, true), d.getInt16(44 + 4 * 4, true)], [32767, -32768]); // left channel, +1 and -1 at frames 3 and 4
  const flt = encodeWav([Float32Array.from([1.25, -1.5])], 16000, "32-bit float");
  const f = parseWavHeader(flt);
  assert.deepEqual([f?.formatTag, f?.bitsPerSample, f?.frames], [3, 32, 2]);
  assert.equal(new DataView(flt).getFloat32(56, true), 1.25); // kept, not clipped
});
