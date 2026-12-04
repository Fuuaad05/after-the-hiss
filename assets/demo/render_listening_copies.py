"""Render local listening copies of the demo tape through the running /api/restore endpoint.

Start the backend first (see BUILD_STATUS.md), then from the repo root:
    backend\\.venv\\Scripts\\python.exe assets\\demo\\render_listening_copies.py

Writes to listening/ (git-ignored): the unprocessed demo plus restored copies at
Reduction 30, 60 and 90, using the demo's suggested noise interval. These are for
a human to listen to. Nothing here measures or asserts audio quality.
"""
from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path

import httpx
import soundfile as sf

REPO = Path(__file__).resolve().parents[2]
DEMO = REPO / "frontend" / "public" / "demo"
OUT = REPO / "listening"
URL = "http://127.0.0.1:8000/api/restore"
LEVELS = (30, 60, 90)


def main() -> int:
    meta = json.loads((DEMO / "demo-tape.json").read_text())
    interval = meta["suggestedNoiseInterval"]
    OUT.mkdir(exist_ok=True)
    shutil.copyfile(DEMO / "demo-tape.wav", OUT / "demo-tape-original.wav")
    src = sf.info(DEMO / "demo-tape.wav")
    body = (DEMO / "demo-tape.wav").read_bytes()
    for level in LEVELS:
        t0 = time.perf_counter()
        r = httpx.post(
            URL,
            files={"file": ("demo-tape.wav", body, "audio/wav")},
            data={"noise_start": interval["start"], "noise_end": interval["end"], "reduction": level},
            timeout=120,
        )
        dt = time.perf_counter() - t0
        if r.status_code != 200:
            print(f"reduction {level}: HTTP {r.status_code} {r.text}", file=sys.stderr)
            return 1
        path = OUT / f"demo-tape-restored-reduction-{level}.wav"
        path.write_bytes(r.content)
        info = sf.info(path)
        same = (info.samplerate, info.channels, info.frames) == (src.samplerate, src.channels, src.frames)
        print(
            f"reduction {level}: {path.name} {info.samplerate} Hz, {info.channels} ch, {info.frames} frames "
            f"({'matches source' if same else 'DIFFERS FROM SOURCE'}), {len(r.content)} bytes, {dt:.2f} s request"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
