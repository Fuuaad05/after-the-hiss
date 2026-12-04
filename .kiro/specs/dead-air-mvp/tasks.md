# Tasks: dead-air-mvp

Milestones follow the build pack's Prompt 1. Work one milestone at a time and stop for review at the gates marked GATE. Update BUILD_STATUS.md and kiro-build-log.md with real results only. Tests are limited to those named below.

- [x] 1. Milestone 1: Runnable foundation, licensed demo WAV, playback, waveform
  - [x] 1.1 Early check E1: create a venv and install pinned backend dependencies (fastapi, uvicorn, python-multipart, numpy, soundfile, noisereduce, pytest). Import each and run a one-second noisereduce call. Record exact versions and the Python used. If Python 3.13 fails, diagnose (network, certificates, wheels) and try another installed Python. Do not disable TLS checks. Save lockfile/requirements. _Requirements: E1, R3.6_
  - [x] 1.2 Early check E2: retrieve one LibriSpeech utterance (or the small subset named in the pack). Verify the file, utterance ID and licence. Write `assets/demo/PROVENANCE.md`. If retrieval fails, record the exact error and ask the user for a recording; do not substitute synthetic speech. _Requirements: R2.1, R2.5_
  - [x] 1.3 Write `assets/demo/make_demo.py` (fixed seed, 1-2 s noise-only pre-roll, added hiss), generate the demo WAV and marked-phrase JSON, copy to `frontend/public/demo/`. _Requirements: R2.2-R2.4_
  - [x] 1.4 Scaffold Vite React TS (using `npm.cmd` if needed) and FastAPI with `/health`; Vite proxy for `/api`. Save lockfiles. _Requirements: R1.5_
  - [x] 1.5 Faceplate shell with tokens, wordmark, recording strip, disabled controls for unfinished stages, and a first-pass dial/monitor/transport layout. _Requirements: R1.1, R1.4, R7.1_
  - [x] 1.6 Demo load, decode, real-peak waveform, play/pause, seek, time, duration, volume; no autoplay. _Requirements: R1.2, R1.3_
  - [x] 1.7 Run frontend typecheck/build, start both servers, confirm one audible playback path. View the page at desktop and 390 px if a browser tool exists, otherwise mark visual checks pending. Update BUILD_STATUS.md. **GATE: stop for review.**

- [x] 2. Milestone 2: Validated CPU restoration endpoint with reproducible audio tests
  - [x] 2.1 Implement `limits.py`, upload size cap, WAV validation, noise-interval and reduction validation, error JSON. _Requirements: R3.2_
  - [x] 2.2 Implement stationary noisereduce processing, output writing with preserved rate, channels, frames, finite checks, safe filename. Confirm the API from the installed package. _Requirements: R3.1, R3.5, R3.6, R3.7_
  - [x] 2.3 Add bounded concurrency with busy response; temp-file cleanup in `finally`; no audio in logs. _Requirements: R3.3, R3.4_
  - [x] 2.4 Pytest: bad inputs, silence, stereo and frame/rate preservation, deterministic fixture with known clean reference (result tied to that fixture). Run and record. _Requirements: R3, R8.4_

- [x] 3. Milestone 3: Noise selection, Reduction control, Original/Restored integration
  - [x] 3.1 State store with recording ID and revision; discard stale responses; mark stale results and disable their export. _Requirements: R6.3, R6.4_
  - [x] 3.2 Waveform noise selection with numeric start/end fields, `Capture noise profile` state, speech-in-profile warning, demo suggested interval, required explicit selection for uploads. _Requirements: R4.1-R4.4_
  - [x] 3.3 Reduction range + numeric input + SVG dial + presets, all editing one value; `Apply settings` calls `/api/restore` with honest activity state. _Requirements: R4.5-R4.7_
  - [x] 3.4 Audio engine with shared playhead and gain, Original/Restored switching with short crossfade, no restart. Listen to low, medium and high settings on the demo, choose explicit preset values, and record what was heard. _Requirements: R5.1-R5.3, R4.8_
    - Engine done. Listening so far: one check by the user on the demo only (preferred 90). Presets 30/60/90 are provisional and labelled so; final values need more listening (carried into 5.2).
  - [x] 3.5 Add `Open a WAV file` and run the restore path with a separate real upload. Typecheck, build, tests; record verified and unverified items. **GATE: stop for the user to listen.**

- [x] 4. Milestone 4: Finished rackmount visual design and responsive layouts
  - [x] 4.1 Pick and bundle licensed fonts (display + sans + mono), record licences. Refine faceplate: screws, rules, paper recording strip, signal-path labels, dial and selector detail, transport. _Requirements: R7.1-R7.5_
  - [x] 4.2 Design idle, loaded, selecting, processing, restored and error states. Optional context drawer with lineage note and independent-implementation statement. _Requirements: R7.6_
  - [x] 4.3 Responsive layout in signal order, sticky monitor/transport on phones, check 1440/1024/768/390 and 320 overflow, focus, reduced motion. Report only what was actually viewed. **GATE: stop for visual review.** _Requirements: R7.7, R8.1, R8.2_
    - Done with normal document flow on phones instead of a sticky bar, at the user's request (2 Dec); nothing overlays content.

- [x] 5. Milestone 5: Ghost audition, export, restoration slip
  - [x] 5.1 Compute Ghost as aligned Original minus Restored; add Ghost mode, label, help text, and real residual waveform trace; unit test the Restored + Ghost = Original identity with explicit tolerance. _Requirements: R5.4, R5.5_
  - [ ] 5.2 Phrase replay control on the demo using the shared transport. Listen to strong and gentler settings, run the back-off flow, record what was heard. _Requirements: R5.6, R5.7_
    - User listening (as reported): Ghost was silent at Reduction 0; Reduction 90 preferred over 60 on the bundled demo; restoration reduced fan noise in the user's own recording. Speech-in-Ghost, back-off and click-free switching by ear not yet reported.
    - Built and checked: phrase replay (2.059-6.892 s) in all three modes on one transport. Not done: the listening part (strong vs gentler setting, speech in Ghost, back-off). That needs the user's ears; no leakage is claimed.
  - [x] 5.3 `Download restored WAV` from the real result; restoration slip with actual values; optional JSON/text download. Decode the exported WAV and check rate, channels, frames and finite samples. _Requirements: R6.1, R6.2, R6.5_
  - [x] 5.4 Exercise reprocessing, replacement during a request, double download, repeated mode switching, seek near end; confirm resource cleanup. Update BUILD_STATUS.md. **GATE: stop for review.** _Requirements: R6.6_

- [x] 5x. Extension: MP3 and AAC-in-M4A input (added at the user's request, 4 Dec)
  - [x] 5x.1 Identify by content; read MP3 frame/Xing headers and M4A boxes (rate, channels, codec, duration); refuse ALAC, video, >2 channels, >90 s, damaged files with specific messages. _Unit-tested on real fixtures._
  - [x] 5x.2 Decode with the browser (OfflineAudioContext at the file's rate when 8-48 kHz, else 48 kHz, disclosed) and write one working WAV (16-bit PCM, or 32-bit float if the decode exceeds full scale). The working WAV is the recording's blob: Original, upload and Ghost all derive from it.
  - [x] 5x.3 Label, help, slip and privacy text name the source format and the working WAV; output stays WAV. Browser-verified with 5 fixtures; downloads validated against an FFmpeg decode and fresh server results.

- [ ] 6. Milestone 6: Reliability, accessibility, performance, end-to-end verification
  - Status 4 Dec: in progress. Automated release checks done (see BUILD_STATUS.md); listening checks, screen reader, real touch devices and non-Chrome browsers not verified.
  - [x] 6.1 Audit against the acceptance criteria; fix highest-impact gaps without adding features. Check historical wording and remove any novelty or emulation claim. _Requirements: R7.2, R10.4_
  - [x] 6.2 Run typecheck, build, backend tests, and the browser flow (demo, then separate upload). Test corrupt, unsupported, oversized, short, silent, stereo, invalid selection, backend failure, rapid replacement, settings change after restore, reload. _Requirements: R8.4, R8.5_
  - [x] 6.3 Keyboard-only run, touch layout, contrast measurement, reduced motion, live-region announcements, no autoplay, 320 px. State exactly what was and was not tested. _Requirements: R8.1-R8.3, R8.7_
    - Measured: contrast (lowest enabled text 6.01:1), focus rings, reduced motion, layouts 320-1440, no autoplay. Not tested: screen readers, real touch devices, browsers other than Chrome.
  - [x] 6.4 Measure processing time on a short and a longer supported clip; record lengths and environment. At most one focused validation pass; fix confirmed defects. Record passed, failed and unverified separately. _Requirements: R8.6, R8.7_
    - Production container, i7-7600U: demo 0.1-0.3 s; 90 s stereo 48 kHz 5.5 s (no limit) / 8.8 s at 512 MiB, peak about 390 MiB.

- [ ] 7. Milestone 7: One-service packaging and deployment verification
  - Status 4 Dec: in progress. Image builds and runs locally (WSL and Windows Docker CLI, same Docker Desktop engine); not built or run on any hosting provider; no public URL.
  - [x] 7.1 Serve built frontend and `/api` from FastAPI, honour `$PORT`, health route, Dockerfile with required audio libraries, Windows setup guide. _Requirements: R9.1, R9.2_
  - [x] 7.2 Verify production build locally (demo, fonts, upload, restore, download). Verify from a clean dependency state where practical. _Requirements: R9.3_
    - Docker image and Windows `python -m app` both verified locally; release check tests/e2e/prod-flow.mjs 30/30 incl. a real outage.
  - [ ] 7.3 Check current provider requirements and limits, prepare config. No paid resources or assumed credentials; hand the exact login step to the user. _Requirements: R9.4_
    - Prepared: Dockerfile, render.yaml (Render Free, 512 MB, DEAD_AIR_MAX_CONCURRENT=1). Hosting decision and account login are the user's. Hugging Face Docker Spaces now need a paid plan.
  - [ ] 7.4 After a public URL exists, test upload, restore, download there, plus startup and error handling. Align privacy text with actual retention. Plan availability through 29 Jan 2027, 10 pm WAT. _Requirements: R9.5, R9.6_
    - Pending a public URL. Run tests/e2e/prod-flow.mjs with BASE_URL set to it.

- [ ] 8. Milestone 8: Honest README, Kiro evidence, submission assets, demo script
  - [ ] 8.1 README (purpose, features, limitations, setup, architecture, method, limits, privacy, provenance, deployment); add open-source licence and dependency/asset notices. _Requirements: R10.1, R10.2_
  - [ ] 8.2 Kiro usage account from the real build log, spec and steering use. _Requirements: R10.3_
  - [ ] 8.3 Devpost draft (Resurrection), demo script under three minutes, submission checklist with missing items marked. Do not publish or submit. _Requirements: R10.4-R10.6_

## Cut order if time is short
Cut the second demo, downloadable slip and reel animation first. Keep audio correctness, mobile usability, deployment and the demo video.

## First runnable milestone
Milestone 1, starting with early checks 1.1 (Python compatibility) and 1.2 (demo-audio retrieval). Neither is resolved yet.

