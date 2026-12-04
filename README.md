# After the Hiss

**Browser dehisser.** Reimagining the dedicated rackmount dehisser.

Some voices deserve another listen. After the Hiss is a browser reinterpretation of the 1990s rackmount hiss-reduction unit and its workflow: load a recording, capture a noise profile, turn the Reduction dial, apply, then compare Original, Restored and Ghost (the removed sound) at one playhead, and download a restored WAV.

Built for Kiroween 2026, Resurrection category. The thing being resurrected is the dedicated hardware dehisser and its listening workflow; old recordings are the input. CEDAR Audio's Series 2 range (1994–2000), including the DH-1 and DH-2 Dehisser, is historical context only: this is an independent design using open-source spectral gating, with no connection to CEDAR and no claim to match its algorithms or performance. Listening to the removed signal ("Ghost") is an established restoration check (Audacity's Noise Reduction has a Residue option for it), not something invented here.

## What it does

- **Input:** the bundled demo tape, or your own **WAV**, **MP3**, or **AAC audio in an .m4a file**. 1–2 channels, up to 90 s and 25 MiB.
- **Noise profile:** drag across the waveform, or type a start and end, then *Capture noise profile*. Pick a moment with hiss and no speech.
- **Reduction:** one setting from 0 to 100, set with the dial (mouse, touch, keyboard or typed value). It is a setting, not a percentage of hiss removed. 0 is a true bypass (samples returned unchanged). Gentle 30 / Balanced 60 / Strong 90 are provisional shortcuts, not recommendations.
- **Apply settings:** the recording is processed on the server; this is batch processing, not real-time.
- **Monitor:** Original, Restored and Ghost share one playhead and one volume; switching crossfades for 25 ms and never restarts the clip. Restored is not normalised or boosted. Ghost is Original minus Restored, sample by sample, and may contain speech: hearing words in it suggests the setting is too strong for that recording.
- **Export:** *Download restored WAV* saves the exact file the server returned, with the source's sample rate, channel count and frame count. A restoration slip (on screen, and as JSON or text) records the file, format, Reduction, noise interval and processor. Results that no longer match the current settings are marked out of date and cannot be exported.

## Limitations

- Aimed at steady hiss in short speech recordings. It does not reconstruct missing words, remove clicks or hum, or repair clipping or compression damage.
- Stronger settings can thin or damage speech. That is a trade-off of the method, which is why Ghost and a gentler setting are there.
- **MP3 and M4A:** decoded by the browser and converted once to a working 16-bit PCM WAV (or 32-bit float if the decode exceeds full scale), which is what you hear as Original, what is uploaded, and what Ghost is compared with. The compressed file and its encoding are not kept. Files at 8–48 kHz keep their rate; higher rates are resampled to 48 kHz and the label says so. **Tested in Chrome on Windows only.** Only AAC is supported in .m4a (ALAC, video, MP3-in-MP4 are refused); HE-AAC is recognised but untested; raw .aac, Opus, FLAC and OGG are not supported. Firefox's AAC support depends on the operating system; Safari and Edge are untested.
- No accounts, storage, transcription or neural models.

## Privacy and retention

Audio **is uploaded to the server** for processing; nothing is processed only in your browser, and the app does not work offline.

- The server keeps up to 1 MiB of an upload in memory and spools anything larger to a temporary file. That file is deleted when the request ends, whether it succeeds or fails. The restored WAV is built in memory and returned. Nothing is written to permanent storage.
- The app does not log audio, filenames or client addresses (per-request access logs are off). It logs one line per restoration: sample rate, channels, frame count and Reduction.
- MP3/M4A conversion happens in your browser before upload; only the converted WAV is sent.
- A hosting provider may keep its own request logs (for example IP addresses and paths). That is outside this app.

## Run it

### Docker (production: one service for the page and /api)

```sh
docker build -t after-the-hiss .
docker run --rm -p 8000:8000 after-the-hiss
# open http://127.0.0.1:8000/
```

Verified on Windows with Docker Desktop (engine 29.9.2, linux/amd64), from PowerShell and from WSL. Not yet built on a hosting provider or on arm64. The image installs the pinned Python dependencies; the SoundFile wheel bundles libsndfile, so no system audio packages are needed. Base images are pinned by digest. The first build downloads about 15 minutes' worth of packages on a slow connection; later builds reuse the cache.

**Deployment:** live at **https://after-the-hiss.onrender.com/** on Render's Free plan, from `render.yaml` (`DEAD_AIR_MAX_CONCURRENT=1` for 512 MB). Free services spin down after 15 minutes without traffic: **the first visit after a quiet spell can take about a minute** while Render wakes the service and shows its own loading page. Processing is also slower than on a desktop. On 4 Dec the demo took about 3 s and a 6 s stereo WAV 6–10 s.

### Windows without Docker

Requires Python 3.13 and Node 24.

```powershell
# backend
cd backend
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
# frontend (npm.cmd avoids PowerShell's npm.ps1 policy block; --use-system-ca uses the Windows trust store)
cd ..\frontend
$env:NODE_OPTIONS = "--use-system-ca"
npm.cmd ci
npm.cmd run build            # typecheck + production build into frontend/dist
# production: FastAPI serves frontend/dist and /api together
cd ..\backend
.venv\Scripts\python.exe -m app          # http://127.0.0.1:8000/
```

For development, run the backend with `.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` and the frontend with `npm.cmd run dev` (http://127.0.0.1:5173/, which proxies `/api`). The Vite dev and preview servers are not production hosts.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 8000 | Port to listen on (most hosts set it) |
| `HOST` | 0.0.0.0 | Interface |
| `DEAD_AIR_MAX_CONCURRENT` | 2 | Restorations at once; extra requests get HTTP 429 "busy", with no queue. Use 1 on 512 MB hosts |
| `DEAD_AIR_STATIC_DIR` | ../frontend/dist | Built frontend |

One worker process on purpose: the concurrency limit is counted in-process. `GET /health` and `GET /api/health` return `{"status":"ok"}`.

Measured in the production container on this development machine (Intel i7-7600U, 4 threads; one run each, not a benchmark): idle memory 87 MiB; the 7.9 s demo restores in 0.1–0.3 s; a 90 s stereo 48 kHz file (16.5 MiB) in 5.5 s with no memory limit and 8.8 s under a 512 MiB limit, peaking at about 390 MiB.

## How it works

- **Frontend:** React + TypeScript + Vite, custom CSS, Web Audio. One `AudioContext` clock and master gain; one gain per version, started together, switched by short gain ramps. Recording facts come from the file's own WAV header, never from the browser's decoded (possibly resampled) buffer.
- **Backend:** FastAPI. `POST /api/restore` takes a multipart WAV plus `noise_start`, `noise_end` and `reduction`, validates everything (format, size, duration, channels, rate, finite samples, interval, setting) and runs `noisereduce` stationary spectral gating with the selected interval as the noise profile and `prop_decrease = reduction / 100`. Output keeps the source sample rate, channels, frame count and sample format; results that would clip in an integer format are refused rather than clipped.
- **Freshness:** every result is tied to its recording and the exact settings used. Late replies for an older recording are discarded; results made with different settings are labelled out of date and blocked from export.

## Tests

```powershell
cd backend;  .venv\Scripts\python.exe -m pytest -q          # 53 tests: validation, formats, bypass, clipping, concurrency, temp files, serving
cd frontend; npm.cmd run test:unit                          # 19 tests: freshness rules, Ghost identity, slip, MP3/M4A probing, WAV writer
node tests\e2e\prod-flow.mjs                                # release check in real Chrome, see tests/e2e/README.md
```

To check the public deployment, set `BASE_URL=https://after-the-hiss.onrender.com/` (and, on Windows, `NODE_OPTIONS=--use-system-ca` if Node cannot verify the certificate chain). **Wake the service first:** open the URL or request `/api/health` and wait until it answers, because a cold start can take about a minute and can make the first checks time out. Never set `SERVER_STOP_CMD` against a hosted service.

Numerical checks (for example Original = Restored + Ghost to within 1e-6) show the signals line up. They do not show how anything sounds; that needs listening. The first Play after loading a recording can take 0.2–0.6 s to start, while the browser resumes audio.

## Repository

- `backend/` server and tests · `frontend/` web app, unit tests and MP3/M4A fixtures · `assets/demo/` demo source, generator and provenance · `tests/e2e/` browser checks
- `.kiro/` Kiro steering and the `dead-air-mvp` spec · `kiro-build-log.md` what was done and found · `BUILD_STATUS.md` current state and checks

## Licence and credits

Code: MIT (`LICENSE`). Fonts: SIL Open Font License 1.1 (`licenses/fonts/`). Demo speech: LibriSpeech, CC BY 4.0, modified (`assets/demo/PROVENANCE.md`). Dependencies: `THIRD_PARTY_NOTICES.md`.
