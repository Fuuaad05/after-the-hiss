# Demo audio provenance

## Speech
- Corpus: LibriSpeech ASR corpus (OpenSLR SLR12), subset dev-clean. V. Panayotov, G. Chen, D. Povey, S. Khudanpur, "LibriSpeech: an ASR corpus based on public domain audio books", ICASSP 2015. The recordings derive from LibriVox audiobooks.
- Licence: CC BY 4.0, as stated on https://www.openslr.org/12 (read 1 Dec 2026).
- Utterance: `1272-128104-0000` (speaker 1272, chapter 128104). Transcript: "MISTER QUILTER IS THE APOSTLE OF THE MIDDLE CLASSES AND WE ARE GLAD TO WELCOME HIS GOSPEL".
- Local file: `assets/demo/source_1272-128104-0000.flac`. It is a FLAC file, 16 kHz mono, 93,680 frames (5.855 s). SHA-256 `4e25e22555cd16e90edb0a3b49fdcf1fe652b2a1250ab643634db33895c75b41`.

## How it was obtained and checked
1. First retrieved from the Hugging Face mirror `hf-internal-testing/librispeech_asr_dummy` (clean/validation parquet, 73 utterances). **The mirror's dataset card has no licence or attribution field**, so it is not a licence source. It was used only as a small download.
2. Verified against the official archive on 1 Dec 2026 with `assets/demo/verify_source.py`: it streamed `https://www.openslr.org/resources/12/dev-clean.tar.gz` (TLS verification on, using the Windows trust store), found `LibriSpeech/dev-clean/1272/128104/1272-128104-0000.flac` after about 141.6 MB, and compared. The official file's SHA-256 is identical to the local file's, and the decoded samples are identical (16 kHz, 93,680 frames).
3. Correction: the file was first saved as `source_1272-128104-0000.wav`, but its bytes are FLAC, not WAV. It has been renamed to `.flac`. The decoded audio, and therefore the generated demo tape, did not change (regenerated demo SHA-256 identical before and after the rename).

## Modifications (made by `make_demo.py`)
1. The FLAC is decoded to samples; 1.5 s of digital silence is prepended and 0.5 s appended, so the lead-in and tail are noise only once hiss is added.
2. Synthetic hiss is added across the whole clip: seeded NumPy white noise (`default_rng(1994)`) with a high-frequency tilt (`w[n] - 0.6*w[n-1]`), scaled to -16 dB relative to the speech RMS.
3. Written as 16-bit PCM WAV. No gain change to the speech, no filtering, no resampling.

Outputs: `frontend/public/demo/demo-tape.wav` (SHA-256 `fcfce340ccda5e29e5443985e282d43f1b18de68e615517e3c5f1dac0d223e0f`) and `demo-tape.json` (marked phrase and noise interval). `assets/demo/demo-tape-clean-reference.wav` is the same timeline without hiss, used by tests. Two runs, and a third after the rename, produced identical bytes.

## Status
The demo tape is a demonstration recording. The hiss is added and the tape story is fictional. It is not a real historical tape.

## Attribution
Speech: LibriSpeech (V. Panayotov et al.), CC BY 4.0, https://www.openslr.org/12. Modified as listed above (silence padding, added synthetic hiss, re-encoded as 16-bit WAV).
