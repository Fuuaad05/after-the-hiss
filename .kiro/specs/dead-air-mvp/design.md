# Design: dead-air-mvp (After the Hiss)

Status: plan only. Nothing here has been implemented or verified. Library API details (noisereduce signature, SoundFile behaviour) must be confirmed from the installed package during task 1.

## Architecture
Single repo, one production service.

```
/ (repo root)
  frontend/        React + TS + Vite, custom CSS
    src/audio/     transport engine, decode, ghost, waveform peaks
    src/components/ Faceplate, RecordingStrip, NoiseCapture, ReductionDial, MonitorSelector, Transport, Waveform, ExportSlip
    src/state/     one store (useReducer) with revision tracking
    public/demo/   demo WAVs (served same-origin)
    public/fonts/  bundled fonts + licences
  backend/         FastAPI
    app/main.py    app, /api routes, static serving, /health
    app/restore.py validation + DSP
    app/limits.py  shared limits
    tests/
  assets/demo/     source speech, degrade script, PROVENANCE.md
  Dockerfile
  .kiro/ (specs, steering)
```

Dev: Vite on its own port proxies `/api` to uvicorn. Production: FastAPI mounts `frontend/dist` and serves `/api` from the same origin.

## Signal path (UI and data)
`Input -> Noise profile -> Reduction -> Monitor -> Export`. Each stage is a real component bound to real state.

## Backend

### Endpoints
- `GET /health` returns `{status:"ok"}`.
- `POST /api/inspect` (optional): returns sample rate, channels, frames, duration for a WAV. Added only if the client needs authoritative metadata before restore.
- `POST /api/restore` multipart fields: `file`, `noise_start` (s), `noise_end` (s), `reduction` (number). Returns `audio/wav` plus headers `X-Sample-Rate`, `X-Channels`, `X-Frames`, `X-Reduction`. Errors return JSON `{code, message}` with 400/413/415/422/429/503 as appropriate.

### Limits (single source in `limits.py`, mirrored to the client via a constants file or `/api/limits`)
90 s, 25 MiB, 1-2 channels, 8000-48000 Hz, minimum noise interval 0.25 s (to confirm against what noisereduce needs), `reduction` range below.

### Processing
1. Stream upload to a `SpooledTemporaryFile`/temp file with a hard byte cap, reject early above 25 MiB.
2. Read with SoundFile as float32 (`always_2d=True`). Check finite, frames, channels, rate, duration.
3. Slice the noise interval to a profile clip per channel.
4. Run `noisereduce.reduce_noise(y=..., sr=..., y_noise=profile, stationary=True, prop_decrease=<reduction mapping>, ...)` per channel (or on the 2D array if the installed API supports it). Confirm the signature at install.
5. Check output is finite and the same shape. Write WAV with the source sample rate and channel count. Subtype: PCM_16 for 16-bit sources, otherwise PCM_24/FLOAT as the source suggests; the choice is documented and tested for frame count and rate.
6. Delete temp files in `finally`. No audio bytes in logs.
7. Concurrency: `asyncio.Semaphore(N)` (default 1-2) around a thread-pool call, with a non-blocking acquire that returns 429 `busy` when exhausted.

### Reduction mapping
Reduction is a 0-100 integer in the UI. Mapped linearly to `prop_decrease = reduction / 100` (0 = no change, 100 = full gating). Presets: Gentle, Balanced, Strong with explicit numbers chosen only after listening on the demo (task 3.4). The value is a setting, not a percentage or dB of hiss removed. Other noisereduce parameters (n_fft, time/freq smoothing) stay at documented defaults unless audio testing shows a defect.

## Frontend

### State
One store: `recording {id, name, bytes/File, meta, decodedBuffer, peaks}`, `selection {start,end,captured}`, `reduction`, `revision` (incremented on any change to recording, interval or reduction), `result {recordingId, revision, settings, wav Blob/URL, restoredBuffer, ghostBuffer, status}`, `monitor`, `transport`. A request carries `{recordingId, revision}`. On response, apply only if both still match the current state; otherwise discard. A result whose revision lags is `stale`: labelled, export disabled.

### Audio engine
- One `AudioContext`, created on first user action. Decode via `decodeAudioData` for audition only. Export metadata never comes from these buffers.
- Three `AudioBufferSourceNode`s (Original, Restored, Ghost) are started together at the same offset, each into its own `GainNode`, summed into one master `GainNode`. Monitor switching ramps the per-mode gains with a short (~15-30 ms) linear ramp, so only one is audible and nothing restarts. The playhead comes from `AudioContext.currentTime` minus start offset, with a single clock for all.
- Because the browser may resample, Restored is decoded the same way as Original so frame alignment holds. Ghost buffer = Original decoded minus Restored decoded, computed per channel at the AudioContext rate. If lengths differ, the mismatch is reported and Ghost stays unavailable rather than guessed.
- Seeking restarts the three sources at the new offset together. Pause stops them. All nodes are disconnected and released on replace, unmount and end of playback; the animation loop (waveform playhead) runs only while playing.
- Master volume is a single gain; no auto-leveling.

### Waveform
Canvas drawn from min/max peaks of the decoded Original, with shared vertical scale for Restored and Ghost traces (Ghost drawn as slightly offset trace from the real residual). Time ruler shared. Pointer drag selects the noise interval and writes the same state as the numeric start/end fields. Keyboard: numeric fields, plus arrow-key nudging of selection handles if time allows.

### Reduction dial
`<input type="range" min=0 max=100>` plus `<input type="number">` are the source of truth. An SVG dial reads and writes the same value; circular drag is optional. Presets set explicit values.

### Visual system
Tokens and copy per `.kiro/steering/visual-audio.md`. Rack faceplate laid out as a CSS grid with grouped sections in signal order; collapses to a single column in signal order on phones, with monitor selector and transport in a sticky bottom bar that does not cover content. Fonts self-hosted (family choice and licences recorded in `public/fonts/LICENSES.md`, selected at task 4.1). Reduced-motion media query disables transitions.

### Accessibility
Native inputs and buttons first; ARIA live region for processing, success and errors; visible focus ring; 44 px touch targets; contrast measured with a script or tool and recorded.

## Demo assets
`assets/demo/PROVENANCE.md` records source URL, utterance ID, licence, attribution and each modification (trim, resample, gain). `assets/demo/make_demo.py` (fixed seed, e.g. NumPy `default_rng(seed)`) prepends 1-2 s of noise-only lead-in, adds shaped hiss at a recorded level, and writes the WAV. The marked phrase times are stored in a small JSON next to the WAV. The clean source is kept locally for tests of the pipeline against a known reference; the app never shows measured SNR on user uploads.

## Testing strategy (small and targeted)
Backend pytest: bad input set (non-WAV, corrupt, >2 channels, bad rate, too long, too big, bad interval, bad reduction), silence, stereo and frame/rate preservation, and one deterministic fixture (synthetic speech-like signal plus seeded hiss with known clean reference) showing lower error to the reference after processing. That figure applies to the fixture only. Frontend unit test for Ghost identity (Original = Restored + Ghost within tolerance) and for stale-response discarding. One scripted browser flow (Playwright if installable, otherwise a manual checklist reported as manual) for the end-to-end path. No property-testing framework.

## Deployment
Multi-stage Dockerfile: Node build stage, then Python slim image with required libs (e.g. libsndfile if the wheel lacks it; confirm) running uvicorn on `$PORT`. Provider chosen after checking current free-tier or student options and their request/size limits, in task 7.

## Risks
- E1: noisereduce/SciPy/NumPy wheels on Python 3.13 unverified.
- E2: demo audio retrieval and licence verification unverified.
- Strong settings may or may not audibly leak speech into Ghost; the demonstration depends on actual listening.
- Free hosts may have request size, timeout or sleep limits that affect judging access; checked at task 7.
- Browser resampling of decode means Ghost is computed at the context rate, which is for audition only.

## Milestone 2 as built (1 Dec 2026)
- `POST /api/restore` takes multipart `file`, `noise_start`, `noise_end`, `reduction` and returns `audio/wav` with headers `X-Sample-Rate`, `X-Channels`, `X-Frames`, `X-Reduction`, `X-Noise-Start`, `X-Noise-End` and a safe `Content-Disposition`. `GET /api/limits` publishes the limits. No `/api/inspect` (not needed yet).
- Errors are JSON `{code, message}`: 400 `invalid_request|missing_file|missing_setting`; 413 `file_too_large`; 415 `invalid_audio|unsupported_format|unsupported_subtype`; 422 `unsupported_channels|unsupported_sample_rate|too_long|empty_audio|non_finite_samples|invalid_setting|invalid_reduction|invalid_noise_interval|noise_interval_too_short|silent_noise_profile|output_would_clip`; 429 `busy`.
- Output keeps the source subtype (PCM_U8/16/24/32, FLOAT, DOUBLE). Processing is float32 internally, so 32-bit PCM and DOUBLE sources are processed at float32 precision. Stereo channels are processed independently, each with its own noise profile.
- A noise interval that is digital silence is rejected (`silent_noise_profile`) instead of producing a result. A result that would exceed full scale in an integer format is rejected (`output_would_clip`) rather than clipped; no test triggers this yet.
- Body cap: an ASGI wrapper stops reading `/api/restore` bodies above 25 MiB + 64 KiB (checked from `Content-Length` and while streaming).
- Temp files: Starlette keeps up to 1 MiB of an upload in memory and spools the rest to a file in the system temp directory; it is closed (deleted) when the request ends, on success and on error. The restored WAV is built in memory. A test checks that no new `tmp*` files remain after a spooled success and a spooled failure.
- Concurrency: at most `DEAD_AIR_MAX_CONCURRENT` (default 2) restorations run; extra requests get 429 immediately, with no queue. The slot is counted only around the CPU work, so slow uploads do not hold it.
- A WAV whose data chunk is cut short is processed for the frames actually present (libsndfile reports the real length). The returned frame count is the frame count of what was readable.

### Method findings (measured, fixture-specific)
- `prop_decrease = reduction / 100`. Reduction 0 is close to but not exactly the input: on a seeded white-noise fixture (rms 0.02) the rms difference is 0.0011.
- noisereduce smooths its mask across frequency (500 Hz default) and time (50 ms). Sparse tonal content is attenuated even far above the hiss: a pure 1 kHz sine fell to 0.17 gain at Reduction 100. On a dense band-limited fixture the speech-region gain was 0.95 (Reduction 20), 0.87 (50) and 0.77 (90). The UI must not imply that higher Reduction is always better.

## Pre-milestone-3 backend changes (2 Dec 2026)
- **Reduction 0 is a true bypass.** After every validation check, the denoiser is skipped and the samples are read and rewritten in their native type (int16 for PCM_U8/PCM_16, int32 for PCM_24/PCM_32, float32, float64), so output equals input sample for sample. Tested for all 6 formats in mono and stereo.
- **Sparse tonal fixture kept as a documented regression case.** Twelve harmonics of 140 Hz: as Reduction rises, lead-in hiss falls (0.0159, 0.0102, 0.0026 at 20, 50, 90) and so does the tonal content's level (best-fit gain 0.83, 0.67, 0.45). Error against the clean reference gets worse (0.0214, 0.0288, 0.0441, input 0.0200). The test asserts the trade-off, not an improvement.

## Milestone 3 as built (2 Dec 2026)
- **Freshness rule** (src/session.ts, unit-tested): a result is *current* only for the loaded recording and exactly the captured interval and Reduction it was made with; otherwise *outdated* (or *none* after a new recording). Outdated results stay audible as Restored, labelled "(outdated)", and cannot be exported. Returning to the applied settings makes it current again.
- **Request ordering**: each Apply takes a sequence number; opening a recording cancels and supersedes any in-flight request. A reply is used only if its recording and sequence number are still the newest. A reply for settings changed while in flight is accepted and shown as outdated.
- **Recording metadata** comes from the WAV header (src/wav.ts) and the server's reply headers, never from the decoded AudioBuffer.
- **Transport**: one AudioContext, one master gain, one gain per version. Original and Restored sources start at one shared future time and offset; switching ramps gains over 25 ms. A result arriving during playback joins the running clock.
- **Noise selection**: drag on the waveform (a movement of 4 px or more) selects; a click seeks. Start/end are text fields with decimal keyboards. Any edit clears the captured profile. The demo pre-fills its suggested interval, but it still has to be captured; uploads start empty.
- **Dial**: SVG face turns by mouse, touch and pen through Pointer Events (`touch-action: none` on the face only). The 90-degree gap at the bottom sticks to the nearer end, so the dial cannot jump from 0 to 100. The range input and number field stay the keyboard and assistive-technology controls.
- **Presets** 30 / 60 / 90 are labelled provisional.
- **Dev proxy**: a keep-alive agent is configured for `/api` in `vite.config.ts` (see build log). Production does not use the proxy.
