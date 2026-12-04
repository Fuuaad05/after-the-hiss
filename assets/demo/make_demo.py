"""Regenerate the After the Hiss demonstration recording.

Takes the clean LibriSpeech utterance, prepends a noise-only lead-in, and adds
seeded synthetic hiss. The result is a demonstration recording, NOT a real tape.

Run (from the repo root):
    backend\\.venv\\Scripts\\python.exe assets\\demo\\make_demo.py

Output is deterministic: the same inputs and SEED give the same bytes.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
SOURCE = HERE / "source_1272-128104-0000.flac"
OUT_NOISY = REPO / "frontend" / "public" / "demo" / "demo-tape.wav"
OUT_META = REPO / "frontend" / "public" / "demo" / "demo-tape.json"
OUT_CLEAN = HERE / "demo-tape-clean-reference.wav"  # local only, used for tests

SEED = 1994
LEAD_IN_S = 1.5          # noise-only lead-in before speech
TAIL_S = 0.5             # noise-only tail after speech
HISS_REL_DB = -16.0      # hiss RMS relative to speech RMS (dB)
SPEECH_THRESHOLD = 0.01  # |sample| above this counts as speech for marking the phrase


def main() -> None:
    clean, sr = sf.read(SOURCE, dtype="float64", always_2d=False)
    if clean.ndim != 1:
        raise SystemExit("expected mono source")

    # Mark the phrase from the clean source (first/last samples above threshold).
    loud = np.flatnonzero(np.abs(clean) > SPEECH_THRESHOLD)
    onset = loud[0] / sr
    offset = (loud[-1] + 1) / sr

    lead = np.zeros(int(round(LEAD_IN_S * sr)))
    tail = np.zeros(int(round(TAIL_S * sr)))
    clean_full = np.concatenate([lead, clean, tail])

    speech_rms = float(np.sqrt(np.mean(clean ** 2)))
    hiss_rms = speech_rms * 10 ** (HISS_REL_DB / 20)

    # Steady hiss: seeded white noise with a gentle high-frequency tilt.
    rng = np.random.default_rng(SEED)
    white = rng.standard_normal(len(clean_full) + 1)
    hiss = white[1:] - 0.6 * white[:-1]
    hiss *= hiss_rms / np.sqrt(np.mean(hiss ** 2))

    noisy = clean_full + hiss
    peak = float(np.max(np.abs(noisy)))
    if peak >= 0.99:
        raise SystemExit(f"clipping risk (peak {peak:.3f}); lower the hiss level or source gain")

    OUT_NOISY.parent.mkdir(parents=True, exist_ok=True)
    sf.write(OUT_NOISY, noisy, sr, subtype="PCM_16")
    sf.write(OUT_CLEAN, clean_full, sr, subtype="PCM_16")

    phrase_start = LEAD_IN_S + onset
    phrase_end = LEAD_IN_S + offset
    meta = {
        "title": "Demonstration tape",
        "filename": "demo-tape.wav",
        "sampleRate": sr,
        "channels": 1,
        "durationSeconds": round(len(noisy) / sr, 3),
        "suggestedNoiseInterval": {"start": 0.1, "end": round(LEAD_IN_S - 0.1, 3)},
        "markedPhrase": {"start": round(phrase_start, 3), "end": round(phrase_end, 3)},
        "provenance": {
            "speech": "LibriSpeech dev-clean utterance 1272-128104-0000 (CC BY 4.0)",
            "hiss": f"Synthetic, added by assets/demo/make_demo.py (seed {SEED}, {HISS_REL_DB} dB re speech RMS)",
            "note": "Demonstration recording. The hiss is added; this is not a real historical tape.",
        },
        "generation": {
            "seed": SEED,
            "leadInSeconds": LEAD_IN_S,
            "tailSeconds": TAIL_S,
            "hissRelativeDb": HISS_REL_DB,
            "speechRms": round(speech_rms, 5),
            "hissRms": round(hiss_rms, 5),
            "peak": round(peak, 4),
        },
        "sha256": hashlib.sha256(OUT_NOISY.read_bytes()).hexdigest(),
    }
    OUT_META.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
