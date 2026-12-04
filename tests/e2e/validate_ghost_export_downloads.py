"""Validate the files that the browser actually downloaded in tmp/m5.mjs (tracked check).

Order of downloads in that script:
  01 demo, Reduction 90, WAV      02 its slip (JSON)      03 its slip (text)
  04 demo, Reduction 90, WAV again (second download)
  05 demo, Reduction 0, WAV
  06 upload, Reduction 60, WAV    07 its slip (JSON)
"""
import io
import json
import os
import sys
from pathlib import Path

import httpx
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
DL = ROOT / "tests" / "e2e" / "out" / "downloads"
DEMO = ROOT / "frontend" / "public" / "demo" / "demo-tape.wav"
UPLOAD = ROOT / "tests" / "e2e" / "out" / "fixtures" / "upload-test.wav"
API = os.environ.get("API_URL", "http://127.0.0.1:8000/api/restore")

results = []


def check(name, ok, detail=""):
    results.append((bool(ok), name, detail))


def facts(path):
    i = sf.info(path)
    return i.samplerate, i.channels, i.frames, i.subtype


def server_copy(src, start, end, reduction):
    r = httpx.post(API, files={"file": (src.name, src.read_bytes(), "audio/wav")},
                   data={"noise_start": start, "noise_end": end, "reduction": reduction}, timeout=120)
    r.raise_for_status()
    return r.content


f = {p.name[:2]: p for p in DL.iterdir() if p.name[:2].isdigit() and p.name[2] == "-"}
check("all seven downloads present", sorted(f) == ["01", "02", "03", "04", "05", "06", "07"], sorted(p.name for p in f.values()))

src_demo = facts(DEMO)
src_up = facts(UPLOAD)
for key, src, label in (("01", src_demo, "demo R90"), ("04", src_demo, "demo R90 second download"), ("05", src_demo, "demo R0"), ("06", src_up, "upload R60")):
    got = facts(f[key])
    check(f"{label}: sample rate, channels, frames and format match the source {src}", got == src, got)
    data, _ = sf.read(f[key], dtype="float64", always_2d=True)
    check(f"{label}: all samples finite and within full scale", np.isfinite(data).all() and np.abs(data).max() <= 1.0, float(np.abs(data).max()))

# Sample data: the downloaded bytes are the exact bytes the server returns for the same request.
check("demo R90 download is byte-identical to a fresh server result for the same settings",
      f["01"].read_bytes() == server_copy(DEMO, 0.1, 1.4, 90))
check("the second download is identical to the first", f["04"].read_bytes() == f["01"].read_bytes())
check("upload R60 download is byte-identical to a fresh server result", f["06"].read_bytes() == server_copy(UPLOAD, 0.2, 1.2, 60))

src_samples, _ = sf.read(DEMO, dtype="int16", always_2d=True)
zero, _ = sf.read(f["05"], dtype="int16", always_2d=True)
check("demo R0 download: every sample equals the source", np.array_equal(zero, src_samples))
r90, _ = sf.read(f["01"], dtype="int16", always_2d=True)
check("demo R90 download differs from the source (processing happened)", not np.array_equal(r90, src_samples),
      int(np.count_nonzero(r90 != src_samples)))

slip = json.loads(f["02"].read_text(encoding="utf-8"))
check("JSON slip: output file and format match the download",
      slip["output"]["filename"] == "demo-tape-restored.wav"
      and (slip["output"]["sampleRate"], slip["output"]["channels"], slip["output"]["frames"]) == src_demo[:3]
      and slip["output"]["bitsPerSample"] == 16, slip["output"])
check("JSON slip: applied Reduction 90 and noise 0.1 to 1.4 s",
      slip["treatment"]["reduction"] == 90 and slip["treatment"]["noiseProfileSeconds"] == {"start": 0.1, "end": 1.4}, slip["treatment"])
check("JSON slip: names the processor", slip["treatment"]["processor"].startswith("noisereduce "), slip["treatment"]["processor"])
text = f["03"].read_text(encoding="utf-8")
check("text slip carries the same values",
      all(s in text for s in ("demo-tape-restored.wav", "16-bit WAV, 16000 Hz, mono, 125680 frames", "Reduction:      90", "0.100 s to 1.400 s")), text[:200])
up = json.loads(f["07"].read_text(encoding="utf-8"))
check("upload slip: stereo 44.1 kHz, Reduction 60, noise 0.2 to 1.2 s",
      (up["output"]["sampleRate"], up["output"]["channels"], up["treatment"]["reduction"]) == (44100, 2, 60)
      and up["treatment"]["noiseProfileSeconds"] == {"start": 0.2, "end": 1.2}, up["treatment"])

fails = [r for r in results if not r[0]]
for ok, name, detail in results:
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  :: {detail}"))
print(f"{len(results) - len(fails)} passed, {len(fails)} failed")
sys.exit(1 if fails else 0)
