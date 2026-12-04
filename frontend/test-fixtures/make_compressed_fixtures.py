"""Generate the MP3 and AAC-M4A test fixtures for After the Hiss.

Dev-only. Needs PyAV (bundled FFmpeg encoders) and NumPy/SoundFile, for example:
    python -m venv tmp\\tools
    tmp\\tools\\Scripts\\python.exe -m pip install av numpy soundfile
    tmp\\tools\\Scripts\\python.exe frontend\\test-fixtures\\make_compressed_fixtures.py

PyAV is NOT a runtime dependency of the app. The app decodes these formats with the browser.
Signals are seeded, so regenerating gives the same audio (encoder bytes may differ by version).
"""
from __future__ import annotations

import json
from fractions import Fraction
from pathlib import Path

import av
import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
DEMO = REPO / "frontend" / "public" / "demo" / "demo-tape.wav"


def synth(sr: int, seconds: float, channels: int, seed: int) -> np.ndarray:
    """Band-limited bursts after a 1.5 s hiss-only lead-in, plus steady hiss. Values well inside full scale."""
    n = int(sr * seconds)
    t = np.arange(n) / sr
    rng = np.random.default_rng(seed)
    out = []
    for c in range(channels):
        spec = np.fft.rfft(rng.normal(0, 1, n))
        f = np.fft.rfftfreq(n, 1 / sr)
        spec[(f < 200) | (f > min(3500, sr / 2 - 100))] = 0
        band = np.fft.irfft(spec, n)
        band /= np.sqrt(np.mean(band**2))
        env = np.where((t > 1.5) & (t < seconds - 0.5), np.sin(np.pi * 3 * (t - 1.5)) ** 2, 0.0)
        out.append(0.08 * band * env * (1.0 if c == 0 else 0.8) + rng.normal(0, 0.012, n))
    return np.stack(out, axis=1).astype(np.float32)


LAYOUTS = {1: "mono", 2: "stereo", 6: "5.1"}


def encode(path: Path, data: np.ndarray, sr: int, codec: str, bitrate: int | None, fmt: str) -> None:
    channels = data.shape[1]
    with av.open(str(path), "w", format=fmt) as box:
        stream = box.add_stream(codec, rate=sr, layout=LAYOUTS[channels])
        if bitrate:
            stream.bit_rate = bitrate
        cc = stream.codec_context
        sample_fmt = cc.format.name if cc.format else "fltp"
        block = 1024
        pts = 0
        for i in range(0, len(data), block):
            chunk = np.ascontiguousarray(data[i : i + block].T)  # planar: (channels, samples)
            if sample_fmt.startswith("s16"):
                chunk = np.round(np.clip(chunk, -1, 1) * 32767).astype(np.int16)
            elif sample_fmt.startswith("s32"):
                chunk = np.round(np.clip(chunk, -1, 1) * 2147483647).astype(np.int32)
            if not sample_fmt.endswith("p"):  # interleaved formats want (1, samples*channels)
                chunk = chunk.T.reshape(1, -1)
            frame = av.AudioFrame.from_ndarray(chunk, format=sample_fmt, layout=LAYOUTS[channels])
            frame.sample_rate = sr
            frame.pts = pts
            frame.time_base = Fraction(1, sr)
            pts += chunk.shape[-1] if sample_fmt.endswith("p") else chunk.shape[-1] // channels
            for packet in stream.encode(frame):
                box.mux(packet)
        for packet in stream.encode(None):
            box.mux(packet)


def main() -> None:
    demo, demo_sr = sf.read(DEMO, dtype="float32", always_2d=True)
    fixtures = {
        # name: (data, sr, codec, bitrate, container format)
        "demo-tape.mp3": (demo, demo_sr, "libmp3lame", 64_000, "mp3"),
        "stereo-44k.mp3": (synth(44100, 6, 2, 11), 44100, "libmp3lame", 128_000, "mp3"),
        "demo-tape.m4a": (demo, demo_sr, "aac", 64_000, "ipod"),
        "stereo-48k.m4a": (synth(48000, 6, 2, 12), 48000, "aac", 128_000, "ipod"),
        "mono-96k.m4a": (synth(96000, 4, 1, 13), 96000, "aac", 128_000, "ipod"),
        "alac.m4a": (synth(44100, 3, 1, 14), 44100, "alac", None, "ipod"),
        "surround-5.1.m4a": (synth(48000, 3, 6, 15), 48000, "aac", 256_000, "ipod"),
        "too-long.mp3": (synth(8000, 100, 1, 16), 8000, "libmp3lame", 16_000, "mp3"),
    }
    manifest = {}
    for name, (data, sr, codec, bitrate, fmt) in fixtures.items():
        path = HERE / name
        encode(path, data, sr, codec, bitrate, fmt)
        manifest[name] = {"codec": codec, "sampleRate": sr, "channels": int(data.shape[1]),
                          "sourceSeconds": round(len(data) / sr, 3), "bytes": path.stat().st_size}
    # A file whose moov box is missing: the first 40 % of an AAC M4A (ffmpeg writes moov at the end).
    good = (HERE / "stereo-48k.m4a").read_bytes()
    (HERE / "truncated.m4a").write_bytes(good[: int(len(good) * 0.4)])
    manifest["truncated.m4a"] = {"note": "first 40% of stereo-48k.m4a; moov box missing", "bytes": int(len(good) * 0.4)}
    # Text renamed to .mp3: not audio at all.
    (HERE / "not-audio.mp3").write_bytes(b"This is a text file pretending to be an MP3.\n" * 40)
    manifest["not-audio.mp3"] = {"note": "plain text with an .mp3 name"}
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
