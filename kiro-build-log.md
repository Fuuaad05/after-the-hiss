# Kiro build log

Factual record of Kiro decisions and outcomes. Entries are added only for things that happened.

## 2026-12-01 — Prompt 0: context and steering
- Read the full build pack (Revision 3). Treated it as authoritative over earlier Costume Contest/cassette plans.
- Inspected workspace: only the build pack file present. Decision: empty-workspace path, use proposed stack.
- Created steering in `.kiro/steering/` (always-included): `product.md`, `tech.md`, `visual-audio.md`. Kept them short and pointed back to the pack instead of copying it.
- Created `.gitignore` (excludes node_modules, venvs, build output, secrets, uploads; `.kiro` stays tracked), `BUILD_STATUS.md`, and this log.
- Checked tool versions only (Node, npm, Python, Git, Docker). No app code written, no dependencies installed, no spec created, no git repo initialised.
- Outcome: context established. Next: Prompt 1 (compact spec).

## 2026-12-01 — Prompt 1: compact spec
- Created `.kiro/specs/dead-air-mvp/` with requirements.md, design.md and tasks.md in a single pass (requirements-first). No separate review agents used. The tooling here had no interactive approval step, so the user's instruction to complete all three phases was treated as the approval.
- Spec covers the eight milestones as tasks 1-8, with R1-R10 acceptance criteria. Early checks E1 (Python 3.13 dependency compatibility) and E2 (demo-audio retrieval and licence) are recorded as unverified and placed first in the task list.
- Updated BUILD_STATUS.md. No code, dependencies or assets were created or run.

## 2026-12-01 — Milestone 1 (tasks 1.1 to 1.7)
- E1: created `backend/.venv` on Python 3.13.17; installed and pinned fastapi, uvicorn, python-multipart, numpy, scipy, soundfile, noisereduce, pytest. Import check and a 1 s noisereduce call succeeded. No fallback interpreter needed.
- E2: downloaded the 73-utterance LibriSpeech dummy subset (HF mirror), extracted 1272-128104-0000, confirmed CC BY 4.0 on openslr.org. Wrote PROVENANCE.md. Mirror dataset card not read.
- Wrote `assets/demo/make_demo.py`; two runs gave identical bytes.
- `npm create vite` failed with UNABLE_TO_VERIFY_LEAF_SIGNATURE. Used `NODE_OPTIONS=--use-system-ca` (system trust store; TLS verification stayed on) and scaffolded by hand. First dependency install was incomplete (typescript folder missing); a plain `npm install` repaired it.
- Build bug: @fontsource/big-shoulders-display/latin-700.css failed to resolve (package exports appends .css). Fixed by importing without the extension and adding a one-line module declaration for TypeScript 7.
- Built the faceplate, waveform, dial, transport. First 390 px screenshot showed the sticky monitor bar covering about 40% of the screen. Compacted it; that introduced overflow at 390 and 320 px (401 and 397 px wide), fixed by tightening grid columns and hiding total time at 400 px and below. Re-measured: no overflow.
- Verified playback state through headless Chrome. Audible output not verified; headless clock ran slow.
- Stopped at the 1.7 gate.

## 2026-12-01 — Layout correction and milestone 2 (tasks 2.1 to 2.4)
- Layout: moved Monitor and transport directly under the waveform and split the noise fields into their own panel. First attempt kept a sticky bar on phones; replaced with normal flow after the instruction. Measured transport position at 1440x800 (visible) and 1366x680 (not). Deviation from the brief's signal order on phones recorded in BUILD_STATUS.md.
- Wrote `limits.py`, `restore.py`, `main.py` (restore route, body-size cap, 429 limiter) and 33 pytest cases.
- Test failures and what they were: (1) a WAV with a cut-off data chunk was accepted, because libsndfile reports the readable frames; the test was changed to document that behaviour and a genuine header-cut case was added. (2) A streamed oversize body returned 400, because my own generic exception handler swallowed the size-cap exception; fixed by re-raising it. (3) The filename test expected the wrong sanitised name (the client percent-encodes quotes); test now checks the safety properties. (4) A fixture asserting that output is closer to the clean reference failed. Probes showed noisereduce's mask smoothing attenuates sparse tonal signals (1 kHz sine at 0.17 gain at Reduction 100). The fixture was replaced with a dense band-limited one rather than weakening the claim; the finding is in design.md.
- Silent noise profile: noisereduce returned finite output, but nothing useful, so the API rejects it with a clear error.
- Live HTTP check, including a 90 s stereo 48 kHz file (8.3 s). Rendered listening copies through the real endpoint.
- Provenance: read the Hugging Face card (no licence field). Python's httpx failed TLS verification to openslr.org; verification was not disabled. Used the Windows trust store through `truststore`, streamed the official archive, and matched the utterance. That comparison showed the earlier source_...wav was actually FLAC (identical hash to the official file). Renamed it, regenerated the demo (byte-identical), rewrote PROVENANCE.md.
- pip freeze > produced a UTF-16 file on Windows PowerShell; rewrote `requirements.txt` as ASCII and checked it with pip install --dry-run.
- Intermittent tool problem: several shell calls returned no output; results were re-read from files.
- Stopped before milestone 3.

## 2026-12-02 — Pre-milestone-3 fixes and milestone 3 (tasks 3.1 to 3.5)
- Reduction 0 bypass: added after validation; reads/writes samples in their native integer or float type so the output is bit-identical. Native types were chosen because a float32 round trip cannot represent every 32-bit PCM value exactly (24 mantissa bits); this alternative was not tested. 12 parametrised regression tests (6 formats, mono and stereo), plus a test that Reduction 0 still validates input.
- Restored the sparse tonal fixture as a documented trade-off test (asserts hiss down and content level down; prints but does not assert error against the clean reference).
- Added an output-clip test (forced over-full-scale output: 422 for PCM_16, accepted for FLOAT) and a concurrency test that blocks the real denoiser: 5 simultaneous requests with a limit of 2 gave 2 x 200 and 3 x 429, peak concurrency 2, slot counter back to 0.
- Backend: 49 tests pass.
- Frontend: wrote session rules, WAV header reader, API client, two-source transport, waveform selection, draggable dial, and the wired App. 6 Node unit tests for the session rules.
- Browser flow script (`tmp/flow.mjs`, throwaway, headless Chrome over DevTools, 60 checks): demo and upload paths, dial by mouse/touch/keyboard/number, stale replies, server errors, layout. First runs failed intermittently on the upload step. Traced it: the reply's headers arrived but 
es.blob() never resolved. Reproduced without the app: through the Vite dev proxy, 9 of 12 one-megabyte responses stalled; direct to uvicorn, 12 of 12 completed. Vite 8's proxy (http-proxy-3) defaults to no agent (Connection: close). Configuring a keep-alive agent gave 12 of 12 through the proxy. Then 5 consecutive full flow runs: 60 of 60 each. The root cause inside the proxy/socket close was not investigated further.
- Another check initially failed because the test expected "Not captured" while the UI correctly said "Selected, not captured" for the pre-filled demo interval; the test was wrong.
- User feedback recorded: Reduction 90 sounded preferable on the demo tape. Recorded as feedback on that recording only.
- Stopped at the milestone 3 gate.

## 2026-12-03 — Milestone 4 (tasks 4.1 to 4.3), visual and accessibility pass
- User feedback recorded: Original/Restored switching works through the UI; Reduction 90 preferred over 60 on the bundled demo (that recording only). Real fan-and-voice upload still untested.
- Layout: tighter masthead, signal path and panels; the desktop grid now puts the recording strip and waveform on the left and Input above the dial on the right. First measurement at 1366x768 had Apply at 812-856 px. Merging the slider label with the "not a %" note, a smaller dial face, the Input title inline with its buttons, and the recording facts beside the filename brought it to 715-759 px.
- Text: privacy line kept visible and bolded; noise and Reduction details moved into two native <details> disclosures (closed by default). History disclosure unchanged (starts collapsed).
- Labels: "Server reply" replaced by a result card (made with, output from the returned WAV's own header, format/length check against the original). Dial shows a Proposed / Last applied ledger; out-of-date results give a reason (Reduction changed, noise profile changed, profile not captured). Export stays blocked when out of date.
- Favicon: original SVG (dark face, orange pointer). Verified 200 image/svg+xml, decodes 64x64, in dev and in `vite preview` of the production build.
- Accessibility measurements (headless Chrome, script `tmp/m4.mjs`): text contrast measured on every visible text element in 4 states; lowest enabled 6.01:1; disabled text 4.66:1. Control borders checked at 3:1. Found by reasoning and fixed before measuring: a paper focus ring on the orange selected monitor segment would be about 1.8:1; now a dark ring (8.49:1 measured). 18 tab stops, all with a 3px ring at 8.49:1 or more.
- Found by the checks and fixed: phone time readout spilled out of its panel (338 px page at 320); smallest label 10.4 px (raised to 11.2); top-left screw touched the wordmark on phones.
- Test-script issues (not app bugs): the first keyboard walk began mid-page and used programmatic focus, which does not trigger :focus-visible; Apply was missing only because it was disabled in that state. The milestone 3 script needed updated selectors and wording after the redesign (each check kept its meaning).
- Final: build OK, 6/6 unit, 49/49 pytest, milestone 3 flow 60/60, milestone 4 checks 95/95. Stopped at the milestone 4 gate.

## 2026-12-03 — Milestone 5 (Ghost, comparison, export)
- Backend: replies now carry `X-Processor` ("noisereduce 3.0.3 stationary spectral gating", or "bypass (Reduction 0, samples unchanged)"), so the slip names the method that actually ran. One pytest added (50 total).
- Frontend: `ghost.ts` computes Original minus Restored per channel from the same decoder; the app refuses a result if lengths/channels differ or if Original - (Restored + Ghost) exceeds 1e-6. Transport extended to three versions on one clock and master gain, plus a bounded passage replay. Ghost trace drawn on the shared fixed scale, offset 3 px. Restoration slip (`slip.ts`) built only from file headers, the request settings and the server's processor name; downloadable as JSON or text. Download saves the exact Blob the server returned; export blocked unless the result is current, not processing, and matches the original's shape. Object URLs revoked 1 s after each click and on unmount.
- Unit tests: 13/13 (6 session, 4 Ghost identity/alignment, 3 slip including a no-quality-claims check).
- Browser check `tmp/m5.mjs` (38 checks) plus `tmp/validate_downloads.py` (19 checks) on the 7 files Chrome actually downloaded. Measured: max |Original - (Restored + Ghost)| on the playing buffers 3.7e-9 (demo, R90) and 1.9e-9 (stereo upload, R60); Ghost peak exactly 0 at R0; R0 download sample-identical to the source; R90 and upload downloads byte-identical to fresh server results.
- Problems hit: (1) the m5 script hung because the browser-level socket opened before its handler was attached; fixed with a readyState check. (2) All three servers had stopped between sessions; the page under test was Chrome's error page; restarted as managed background processes. (3) Chrome overwrote same-named downloads under "allow", so the second download replaced the first; switched to GUID names. Download events never arrived, so the script watches the folder instead. (4) The validator counted a GUID file starting with "58" as a numbered copy; filter tightened. (5) Three milestone 3 checks read the card text, which now starts with "Restoration slip"; pointed at the status line. None were app defects.
- Steering copy updated to the user's Ghost wording ("Hearing words? Try less reduction.").
- No speech leakage claimed: Ghost RMS figures are levels, not listening results.
- Final: build OK, 13/13 unit, 50/50 pytest, m3 flow 60/60, m4 layout/contrast 95/95, m5 38/38, download validation 19/19. Stopped at the milestone 5 gate.

## 2026-12-04 — Extension: MP3 and AAC-in-M4A input
- Inspected the engine first: each recording has one `blob` that is both uploaded and decoded for Original, and Ghost is computed from those decoded samples. Chose to convert MP3/M4A once, in the browser, to a working WAV and make that the blob, so nothing downstream changed. No new runtime dependency; backend unchanged (it still only accepts WAV and keeps all its validation).
- `src/convert.ts`: content sniffing; MP3 frame + Xing parsing; M4A box walk (ftyp, moov, trak, hdlr, mdhd, stsd, esds); decode with `OfflineAudioContext` at the file's rate if 8-48 kHz (else 48 kHz, disclosed); 16-bit PCM WAV, or 32-bit float if the decode exceeds full scale (no silent clipping); limits on input bytes, header-estimated and decoded duration, channels and generated-WAV size.
- Bug found by the unit tests: the 96 kHz AAC fixture read as 48 kHz, because the sample entry's 16-bit rate field cannot hold 96000. Now reads the AudioSpecificConfig in `esds` (authoritative rate and channel configuration).
- Tool mishap: a PowerShell string replace ate template-literal backticks and corrupted `slip.ts`; rewrote the file whole.
- Fixtures (`frontend/test-fixtures/`, generated with PyAV in the throwaway tools venv): 5 supported files and 5 refusal cases. FFmpeg read-back confirmed codec, rate, channels and duration of each.
- Browser run `tmp/mx.mjs`: 71/71 after two script fixes: (1) headless Chrome's component updater drops GUID-named .crx files ("Cr24") in the download folder and the watcher picked one up; (2) a fixed 1.5 s switching allowance failed on a slow moment (no restart had happened); replaced with "playhead advance matches wall-clock time within 0.25 s". The user first rejected, then approved, that second change.
- Independent validation `tmp/validate_compressed.py`: 36/36. Working WAV lengths equal FFmpeg's decode to 0.1 ms; correlation 1.0000 at lag 0 for the four non-resampled files; downloads byte-identical to fresh server results; Reduction 0 on the MP3 sample-identical to its working WAV.
- WAV regressions: build OK, unit 19/19, pytest 50/50, m3 flow 60/60 (one expected wording change: a text file named .wav is now refused as "file type isn't supported" before decoding), m4 95/95, m5 38/38.
- Task 5.2's listening check left pending for the user.

## 2026-12-04 — Milestone 6 complete, milestone 7 prepared locally
- Scope frozen. Reused earlier suite results where code had not changed; ran only the checks this milestone needed.
- User listening: Ghost at Reduction 0 is silent (passed). Other listening checks and the fan-and-voice test remain pending.
- Production serving added to FastAPI (static mount after the API, cache and security headers, explicit MIME types) and `python -m app` entry point (PORT/HOST, one worker, access log off). 3 pytest cases added (53 total).
- Found while doing it: the Windows MIME registry has no `.woff2`/`.woff`, so fonts would have been served with the wrong type on a Windows host; types are now registered in code. Verified with a Windows-native production run.
- Docker: no Docker Desktop on the Windows side, but WSL's Ubuntu has Docker Desktop's engine (29.9.2). First build about 15 minutes (pip download), image 640 MB; base images then pinned by digest and rebuilt from cache. npm ci and pip both worked inside the build without TLS changes.
- Release check `tests/e2e/prod-flow.mjs` written. Against the container: 28/30 at first. The two outage checks failed because my nested `cmd /c "..."` stop command never stopped the container (it stayed up 17 minutes); calling `wsl -e docker stop` directly works in 0.7 s. Fixed the command and added a probe that the service really went down. Then 30/30.
- 512 MiB run (Render Free's memory): 90 s stereo peak 390 MiB, second simultaneous request got 429, no OOM. One release-check run failed once on the Ghost switch (Ghost gain stayed 0). Added a diagnostic that tells a missed click from a wrong switch; 6 later runs passed, so the cause is unknown and recorded as such. Two of the repeats crashed because Chrome's child processes held the previous profile folder (`chrome.kill()` does not end them on Windows); switched to a per-run profile and `taskkill /T`.
- Measured peak memory and timing inside the container via cgroup files (`memory.peak`). Several attempts failed on quoting through PowerShell, WSL and docker exec; solved by piping a script file into `docker exec -i`.
- Hosting research from provider docs: Hugging Face Docker Spaces now need a paid plan to create; Render Free is $0 with 512 MB and a 15-minute idle spin-down. Wrote `render.yaml` (not deployed).
- Repository: README, MIT LICENSE (holder name to confirm), THIRD_PARTY_NOTICES.md from package metadata, font OFL texts in `licenses/fonts/`, `.dockerignore` allow-list, `.gitignore` for test outputs and recordings. Regression scripts moved from ignored `tmp/` to tracked `tests/e2e/` with paths and URLs parameterised.
- Corrected an earlier overstatement: correlation 1.0000 with an FFmpeg decode shows aligned, matching audio, not identical decoder output.
- Not deployed: no public URL. Stopped here for the user's hosting decision.

## 2026-12-04 — Docker from Windows, status corrections, first commit
- User opened Docker Desktop. `docker version`/`docker info` from PowerShell now connect (Docker Desktop 4.96.3, engine 29.9.2). Earlier builds used the same engine through WSL.
- Built from PowerShell: 155 s; cache missed at the COPY steps, so npm ci and pip ran again from the lockfiles (succeeded). Fresh container: release check 31/31 with a real docker stop/start.
- Corrected status at the user's direction: milestones 6 and 7 are in progress, not done. Release verification is incomplete and nothing is deployed.
- Recorded listening feedback as reported: Ghost silent at Reduction 0; Reduction 90 preferred over 60 on the bundled demo; restoration reduced fan noise in the user's own recording. No measurements or generalisations added.
- Pre-commit checks: every release file present; no secret-like strings or .env files; the only audio committed is the LibriSpeech-derived demo and synthetic fixtures (the user's recording is not in the project); dist, listening, tmp and tests/e2e/out ignored.
- Remote https://github.com/Fuuaad05/after-the-hiss checked first: public, empty (no refs), default branch main.

## 2026-12-04 — Public deployment verified (Render) and milestone 8 drafts
- User deployed to https://after-the-hiss.onrender.com/ (Render Free). Node first failed TLS verification (UNABLE_TO_VERIFY_LEAF_SIGNATURE) against it, as npm had on day one; used `NODE_OPTIONS=--use-system-ca` (Windows trust store, verification on), and Python `truststore` for the validator.
- Deployed code = pushed commit 6eb06e3: JS bundle byte-identical to a local build, same asset names; index.html differs only in CRLF vs LF.
- Public results: prod-flow 28/28 real checks in each of 2 runs (outage check skipped, not run against Render); ui-flow 60/60; ui-layout-a11y 95/95; MP3/M4A runs 36/41, 68/71, 67/71, 68/71; independent download validation 36/36.
- MP3/M4A playback-timing failures investigated with probes: (1) first Play on a fresh page resumes a suspended AudioContext in 0.2-0.6 s and the checks sampled too early, so the tracked scripts now wait for playback to start; (2) remaining failures show the audio clock itself stalling (a crossfade frozen part-way, the clock still for about 2.8 s); a probe with the plain demo also stalled while host CPU was at 100% (Kiro IDE, Explorer, Docker Desktop VM). A click probe found the right elements under the pointer and Play/Ghost working 3 of 3. Recorded as unresolved test-environment failures, not as a fix.
- One of my probes reused a script prefix that empties the download folder and wiped a run's downloads; re-ran before validating.
- Found and fixed a documentation defect already pushed: PowerShell escape sequences had corrupted names in the milestone 1-2 log entries (for example "ackend/.venv", "estore.py") and two lines in design.md; restored the intended text.
- README: public URL, cold-start note, how to run the checks against the public URL.
- Milestone 8 drafts in docs/submission/: DEVPOST.md, KIRO_USAGE.md, DEMO_SCRIPT.md, SUBMISSION_CHECKLIST.md (requirements taken from the official rules page). Listening observations included only as reported. Nothing submitted or published.
