# Third-party notices

After the Hiss's own code is MIT-licensed (see `LICENSE`). It includes or depends on the following.
Licence identifiers are taken from each package's own metadata on 4 Dec 2026.

## Bundled into the web page

| Component | Version | Licence |
|---|---|---|
| Big Shoulders Display (font, via @fontsource/big-shoulders-display) | 5.3.0 | SIL Open Font License 1.1, `licenses/fonts/big-shoulders-display-OFL.txt` |
| IBM Plex Sans (font, via @fontsource/ibm-plex-sans) | 5.3.0 | SIL Open Font License 1.1, `licenses/fonts/ibm-plex-sans-OFL.txt` |
| IBM Plex Mono (font, via @fontsource/ibm-plex-mono) | 5.3.0 | SIL Open Font License 1.1, `licenses/fonts/ibm-plex-mono-OFL.txt` |
| react, react-dom, scheduler | 19.3.1, 19.3.1, 0.28.0 | MIT |

The fonts are served from the app's own origin; no font or script is loaded from a third party at runtime.

## Demo audio

The demo tape's speech is LibriSpeech dev-clean utterance 1272-128104-0000 (V. Panayotov, G. Chen, D. Povey, S. Khudanpur, "LibriSpeech: an ASR corpus based on public domain audio books", ICASSP 2015), licensed **CC BY 4.0** (https://www.openslr.org/12). It has been modified: silence padding, synthetic hiss added by a seeded script, re-encoded as 16-bit WAV. Details and checksums: `assets/demo/PROVENANCE.md`. The hiss is synthetic; it is not a real historical tape.

## Server (Python, installed in the Docker image)

| Package | Version | Licence |
|---|---|---|
| noisereduce | 3.0.3 | BSD (classifier) |
| numpy | 2.5.5 | BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0 |
| scipy | 1.18.1 | BSD (classifier) |
| soundfile | 0.14.0 | BSD (classifier); its wheel bundles **libsndfile 1.2.2**, LGPL-2.1-or-later, loaded as a shared library |
| fastapi | 0.165.0 | MIT |
| starlette | 1.10.0 | BSD-3-Clause |
| uvicorn | 0.55.0 | BSD-3-Clause |
| pydantic, pydantic_core | 2.14.4, 2.50.5 | MIT |
| python-multipart | 0.0.34 | Apache-2.0 |
| anyio | 4.16.0 | MIT |
| matplotlib (pulled in by noisereduce) | 3.11.2 | Python Software Foundation License |
| pillow | 13.0.0 | MIT-CMU |
| fonttools | 4.69.1 | MIT |
| contourpy, kiwisolver, cycler | 1.4.0, 1.5.1, 0.12.1 | BSD |
| joblib, click, cloudpickle, idna, pycparser, python-dateutil | see `backend/requirements.txt` | BSD-3-Clause |
| tqdm | 4.70.1 | MPL-2.0 AND MIT |
| opentelemetry-api, packaging, tzdata | 1.45.3, 26.4, 2026.6 | Apache-2.0 (packaging: Apache-2.0 OR BSD-2-Clause) |
| cffi | 2.1.1 | MIT-0 |
| annotated-doc, annotated-types, h11, pyparsing, typing-inspection | see `backend/requirements.txt` | MIT |
| typing_extensions | 4.16.0 | PSF-2.0 |
| colorama | 0.4.6 | BSD |

Development-only tools (not shipped): TypeScript, Vite, pytest, httpx, and PyAV (used only to generate MP3/M4A test fixtures).

## Historical context

CEDAR Audio's Series 2 range (1994–2000), including the DH-1 and DH-2 Dehisser, is cited as historical context only. After the Hiss is an independent reinterpretation; it does not use CEDAR's algorithms, names, logos or faceplate, and is not connected to or endorsed by CEDAR Audio.
