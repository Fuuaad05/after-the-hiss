# Compressed-input test fixtures

Used by `src/convert.test.ts` (header probing) and by the browser checks for MP3 and AAC-in-M4A input.
Regenerate with `make_compressed_fixtures.py` (dev-only; needs PyAV, see the script header). `manifest.json` lists codec, rate, channels and size.

| File | What it is | Expected in the app |
|---|---|---|
| `demo-tape.mp3` | Demo tape (below), LAME MP3, 16 kHz mono, 64 kbps | Converted, no resampling |
| `stereo-44k.mp3` | Synthetic bursts + hiss, 44.1 kHz stereo, 128 kbps | Converted, no resampling |
| `demo-tape.m4a` | Demo tape, AAC LC in M4A, 16 kHz mono | Converted, no resampling |
| `stereo-48k.m4a` | Synthetic, AAC LC, 48 kHz stereo | Converted, no resampling |
| `mono-96k.m4a` | Synthetic, AAC LC, 96 kHz mono | Converted, resampled to 48 kHz (disclosed) |
| `alac.m4a` | Apple Lossless in M4A | Refused: only AAC in M4A |
| `surround-5.1.m4a` | AAC LC, 6 channels | Refused: 1 or 2 channels |
| `too-long.mp3` | 100 s MP3 | Refused before decoding: over 90 s |
| `truncated.m4a` | First 40 % of `stereo-48k.m4a` (no `moov` box) | Refused: incomplete or damaged |
| `not-audio.mp3` | Plain text with an `.mp3` name | Refused: unsupported file type |

Provenance: `demo-tape.*` are re-encodings of `frontend/public/demo/demo-tape.wav` (LibriSpeech dev-clean 1272-128104-0000, CC BY 4.0, with synthetic hiss added; see `assets/demo/PROVENANCE.md`). Every other fixture is seeded synthetic noise made by the script. None is a real recording.
