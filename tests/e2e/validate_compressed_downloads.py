"""Validate the MP3/M4A browser run (tmp/mx.mjs) against independent checks. Tracked check.

For each converted fixture:
- the working WAV the app uploaded vs an FFmpeg (PyAV) decode of the same file: rate, channels, length, alignment
- the restored download vs the working WAV: same rate, channels, frames, format
- the restored download is byte-identical to a fresh server result for that working WAV and settings
- the slip records the conversion
"""
import io
import json
import os
import sys
from pathlib import Path

import av
import httpx
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
DL = ROOT / "tests" / "e2e" / "out" / "downloads-x"
FX = ROOT / "frontend" / "test-fixtures"
API = os.environ.get("API_URL", "http://127.0.0.1:8000/api/restore")
results = []


def check(name, ok, detail=""):
    results.append((bool(ok), name, detail))


def ffmpeg_decode(path):
    with av.open(str(path)) as f:
        s = f.streams.audio[0]
        frames = [fr.to_ndarray() for fr in f.decode(s)]
        rate = s.rate
    data = np.concatenate(frames, axis=1).astype(np.float64)  # planar (channels, samples)
    return data.T, rate


def server(path, start, end, reduction):
    r = httpx.post(API, files={"file": (path.name, path.read_bytes(), "audio/wav")},
                   data={"noise_start": start, "noise_end": end, "reduction": reduction}, timeout=120)
    r.raise_for_status()
    return r.content


def best_lag(a, b, max_lag=4096):
    """Lag (in samples) of b relative to a that maximises correlation over the first channel."""
    a = a[:, 0]; b = b[:, 0]
    n = min(len(a), len(b)) - max_lag
    best = (0, -2.0)
    for lag in range(-max_lag, max_lag + 1, 1):
        x = a[max_lag : max_lag + n - max_lag]
        y = b[max_lag + lag : max_lag + lag + n - max_lag]
        if len(y) < len(x):
            continue
        c = float(np.dot(x, y) / (np.linalg.norm(x) * np.linalg.norm(y) + 1e-12))
        if c > best[1]:
            best = (lag, c)
    return best


cases = [
    # download, fixture, working WAV the app uploaded, noise, expected working rate, resampled
    ("01-demo-tape-restored.wav", "demo-tape.mp3", "working-demo-tape.mp3.wav", (0.1, 1.4), 16000, False, "02-demo-tape-restored-slip.json"),
    ("03-stereo-44k-restored.wav", "stereo-44k.mp3", "working-stereo-44k.mp3.wav", (0.2, 1.2), 44100, False, "04-stereo-44k-restored-slip.json"),
    ("05-demo-tape-restored.wav", "demo-tape.m4a", "working-demo-tape.m4a.wav", (0.1, 1.4), 16000, False, "06-demo-tape-restored-slip.json"),
    ("07-stereo-48k-restored.wav", "stereo-48k.m4a", "working-stereo-48k.m4a.wav", (0.2, 1.2), 48000, False, "08-stereo-48k-restored-slip.json"),
    ("09-mono-96k-restored.wav", "mono-96k.m4a", "working-mono-96k.m4a.wav", (0.2, 1.2), 48000, True, "10-mono-96k-restored-slip.json"),
]
report = {}
for dl, fixture, working, (start, end), rate, resampled, slipname in cases:
    w = DL / working
    wi = sf.info(w)
    work, _ = sf.read(w, dtype="float64", always_2d=True)
    ref, ref_rate = ffmpeg_decode(FX / fixture)
    check(f"{fixture}: working WAV is {rate} Hz, {ref.shape[1]} ch, 16-bit PCM", (wi.samplerate, wi.channels, wi.subtype) == (rate, ref.shape[1], "PCM_16"), (wi.samplerate, wi.channels, wi.subtype))
    secs_w, secs_ref = wi.frames / wi.samplerate, len(ref) / ref_rate
    check(f"{fixture}: working length {secs_w:.4f} s vs FFmpeg decode {secs_ref:.4f} s (within 50 ms)", abs(secs_w - secs_ref) <= 0.05, (secs_w, secs_ref))
    entry = {"workingFrames": wi.frames, "workingSeconds": round(secs_w, 4), "ffmpegSeconds": round(secs_ref, 4)}
    if not resampled:
        lag, corr = best_lag(ref, work)
        entry.update({"lagVsFfmpegSamples": lag, "correlation": round(corr, 5)})
        check(f"{fixture}: same audio as the FFmpeg decode (correlation {corr:.4f} at lag {lag} samples)", corr > 0.99, (lag, corr))
    di = sf.info(DL / dl)
    check(f"{fixture}: restored download matches the working WAV's rate, channels, frames and format",
          (di.samplerate, di.channels, di.frames, di.subtype) == (wi.samplerate, wi.channels, wi.frames, wi.subtype), (di, wi))
    out, _ = sf.read(DL / dl, dtype="float64", always_2d=True)
    check(f"{fixture}: restored samples finite and within full scale", np.isfinite(out).all() and np.abs(out).max() <= 1.0)
    check(f"{fixture}: download is byte-identical to a fresh server result for the working WAV at Reduction 60",
          (DL / dl).read_bytes() == server(w, start, end, 60))
    slip = json.loads((DL / slipname).read_text(encoding="utf-8"))
    conv = slip.get("conversion") or {}
    check(f"{fixture}: slip records the conversion",
          conv.get("from") == ("MP3" if fixture.endswith(".mp3") else "AAC in M4A") and conv.get("resampled") is resampled
          and conv.get("workingEncoding") == "16-bit PCM" and slip["source"]["filename"] == fixture
          and slip["source"]["format"] == conv.get("from") and slip["output"]["frames"] == wi.frames, conv)
    report[fixture] = entry

# Reduction 0 on the converted MP3 returns the working WAV's samples exactly, and the two MP3 decodes agree.
check("demo-tape.mp3 decoded identically on both uploads", (DL / "working-demo-tape.mp3.wav").read_bytes() == (DL / "working-demo-tape-r0.wav").read_bytes())
z, _ = sf.read(DL / "11-demo-tape-restored.wav", dtype="int16", always_2d=True)
w0, _ = sf.read(DL / "working-demo-tape-r0.wav", dtype="int16", always_2d=True)
check("demo-tape.mp3 at Reduction 0: download is sample-identical to the working WAV", np.array_equal(z, w0))

for ok, name, detail in results:
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  :: {detail}"))
print(json.dumps(report, indent=1))
fails = [r for r in results if not r[0]]
print(f"{len(results) - len(fails)} passed, {len(fails)} failed")
sys.exit(1 if fails else 0)
