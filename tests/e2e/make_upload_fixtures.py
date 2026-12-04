"""Generate the synthetic WAV upload fixtures used by the browser checks (tests/e2e/out/fixtures/).

    backend\\.venv\\Scripts\\python.exe tests\\e2e\\make_upload_fixtures.py

All signals are seeded; none is a real recording.
"""
from pathlib import Path

import numpy as np
import soundfile as sf

OUT = Path(__file__).resolve().parent / "out" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)

sr = 44100
n = sr * 6
t = np.arange(n) / sr
rng = np.random.default_rng(31)


def band(seed, lo, hi):
    spec = np.fft.rfft(np.random.default_rng(seed).normal(0, 1, n))
    f = np.fft.rfftfreq(n, 1 / sr)
    spec[(f < lo) | (f > hi)] = 0
    x = np.fft.irfft(spec, n)
    return x / np.sqrt(np.mean(x**2))


env = np.where((t > 1.5) & (t < 5.5), np.sin(np.pi * 3 * (t - 1.5)) ** 2, 0.0)
left = 0.05 * band(1, 200, 3500) * env + rng.normal(0, 0.015, n)
right = 0.05 * band(2, 300, 4000) * env + rng.normal(0, 0.015, n)
# 6 s stereo 44.1 kHz, 16-bit: 1,058,444 bytes, so the server spools it to a temp file (over 1 MiB).
sf.write(OUT / "upload-test.wav", np.stack([left, right], 1), sr, subtype="PCM_16")
# Three channels: a valid WAV the browser can decode, but the server must refuse it.
sf.write(OUT / "three-channel.wav", np.stack([left, right, left], 1)[: sr * 2], sr, subtype="PCM_16")
(OUT / "not-audio.wav").write_bytes(b"this is not a wav file at all " * 50)
# 26 MiB: over the 25 MiB upload limit, so the page must refuse it before reading or uploading it.
(OUT / "oversized.wav").write_bytes(b"RIFF" + bytes(26 * 1024 * 1024 - 4))
# 90 s stereo 48 kHz, for timing at the duration limit.
sf.write(OUT / "long-90s-stereo-48k.wav", (0.02 * np.random.default_rng(5).normal(size=(90 * 48000, 2))).astype(np.float32), 48000, subtype="PCM_16")
for p in sorted(OUT.iterdir()):
    print(p.name, p.stat().st_size)
