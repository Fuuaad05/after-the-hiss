# Requirements: dead-air-mvp (After the Hiss)

## Introduction
After the Hiss is an independent browser reinterpretation of the 1990s dedicated rackmount dehisser, for the Kiroween Resurrection category. The resurrected thing is the hardware unit and its workflow. Old recordings are the input, not the obsolete technology. The app targets steady hiss in short speech recordings. It does not recover missing words.

Context only: CEDAR's Series 2 range (1994-2000) included the DH-1 and DH-2 Dehisser. We do not emulate CEDAR's algorithm, claim equivalent performance, imply endorsement or reuse its branding. Ghost (listening to the removed signal) is an established technique, as in Audacity's Residue audition, and is not presented as our invention. Nothing in the app claims uniqueness.

Audio is uploaded to the backend. The app never claims browser-only or offline processing.

Glossary: **Recording** is the loaded WAV. **Profile** is the noise statistics taken from a selected interval. **Reduction** is the single treatment setting. **Result** is a processed WAV tied to one recording, profile and Reduction value. **Ghost** is Original minus Restored, which may contain speech.

## Requirements

### R1. Runnable foundation and demo (Milestone 1)
**Story:** As a listener, I open the app and hear a real recording on a working transport.
1. WHEN the app loads THEN it SHALL show the dehisser faceplate directly, with no landing page and no autoplay.
2. WHEN the user chooses `Load a demo tape` THEN the app SHALL decode the bundled WAV from same-origin assets and draw its waveform from the real decoded samples.
3. The transport SHALL provide play/pause, seek, current time and duration, and volume, usable by keyboard.
4. Controls for unavailable stages SHALL be visibly disabled, and the app SHALL NOT show a success state for work that has not run.
5. The repo SHALL include `npm.cmd` and venv commands that start frontend and backend, recorded in BUILD_STATUS.md only after they have been run.

### R2. Licensed, reproducible speech demo (Milestone 1, 5)
1. The bundled demo SHALL be speech from a source with a verified licence (LibriSpeech, CC BY 4.0, unless verification shows otherwise). The repo SHALL record source URL, utterance ID, attribution, licence and every modification.
2. A script with a fixed seed SHALL regenerate the noisy demo WAV from the clean speech. The noisy file SHALL start with 1-2 seconds of noise-only pre-roll.
3. The UI SHALL label the hiss as added and the tape story as fictional. The app SHALL NOT call the demo a genuine historical tape.
4. The demo SHALL run through the same upload/restore path as a user file.
5. IF the speech cannot be retrieved or its provenance verified THEN the build SHALL stop and ask the user for a recording. A synthetic tone or generated voice SHALL NOT replace it.
6. A second demo is optional and only after the hosted core passes.

### R3. Validated restoration (Milestone 2)
1. `POST /api/restore` SHALL accept one multipart WAV plus settings (noise start, noise end, Reduction) and return a processed WAV.
2. The server SHALL reject, with a specific actionable message: non-WAV or corrupt content, more than 2 channels, sample rates outside 8-48 kHz, duration over 90 s, size over 25 MiB, non-finite samples, a noise interval outside the clip or shorter than a documented minimum, and Reduction outside its range. Limits SHALL be enforced on the server regardless of client checks.
3. The server SHALL bound concurrent CPU work. Requests over the bound SHALL receive a clear busy response rather than an unbounded queue.
4. Recordings SHALL NOT persist after the request. Temporary files SHALL be cleaned up on success and failure. Audio contents SHALL NOT be logged. The actual lifetime SHALL be documented.
5. Output filenames SHALL be derived safely from the input name.
6. Reduction SHALL map to a documented noisereduce parameter (stationary mode first, using the selected interval). The mapping, range and defaults SHALL be written in the design and README. The value SHALL be described as a setting, not a percentage or dB of hiss removed.
7. Silence input SHALL return a valid result or a clear error, never NaN or a crash.

### R4. Noise profile capture and Reduction dial (Milestone 3)
1. The user SHALL select a noise interval by dragging on the waveform OR by typing start and end times. Both SHALL edit the same state.
2. WHEN the user chooses `Capture noise profile` with a valid selection THEN the UI SHALL show a captured-profile state with the interval. WHEN the selection is invalid THEN it SHALL show why and SHALL NOT show captured.
3. The demo SHALL suggest its pre-roll interval. A user upload SHALL require an explicit selection before `Apply settings` is enabled.
4. Before processing, the UI SHALL warn that speech inside the selected interval can damage the result. Help text: `Choose a moment with noise and no speech.`
5. The Reduction dial SHALL be a native range input with a direct numeric field, keyboard stepping, and an SVG/CSS dial as enhancement. Pointer, number and presets (Gentle, Balanced, Strong) SHALL edit the same value, which SHALL be the value sent to the server and stored with the Result.
6. Changing Reduction or the interval SHALL only propose a treatment. `Apply settings` SHALL generate a new Result.
7. WHILE processing, the UI SHALL show an activity state without a fabricated progress percentage, keep Original playable, and keep the playhead.
8. Low, medium and high settings SHALL be run on the demo and the actual audible differences recorded in BUILD_STATUS.md after listening. No speech-leakage claim SHALL be made for a setting that has not been listened to.

### R5. Monitoring: Original, Restored, Ghost (Milestones 3, 5)
1. The monitor selector SHALL offer `Original`, `Restored` and `Ghost`. Restored and Ghost SHALL be unavailable until a current Result exists.
2. All three modes SHALL share one playhead, one transport clock and one master gain. Switching SHALL NOT restart or seek playback and SHALL use a short crossfade. Only one version SHALL be audible at a time.
3. Restored SHALL NOT be normalised or level-matched. Waveform vertical scales SHALL be shared.
4. Ghost SHALL be computed from aligned Original minus Restored samples. The label SHALL read `Ghost — removed sound`, with help: `Listen to what was removed. Hearing words? Try a gentler treatment.` The UI SHALL NOT call Ghost isolated noise. The Ghost waveform trace SHALL come from the real residual.
5. For a test fixture, Restored + Ghost SHALL equal Original within an explicit floating-point tolerance before monitor gain.
6. The demo SHALL offer one-click replay of its marked phrase in the current mode with the same transport.
7. The backing-off flow (hear speech in Ghost, lower Reduction, Apply, compare again) SHALL be exercised on the demo. If the strong setting does not audibly leak speech, the app SHALL NOT claim it does, and BUILD_STATUS.md SHALL report what was heard.

### R6. Export and stale-result handling (Milestone 5)
1. `Download restored WAV` SHALL save the actual server result. The exported file SHALL keep the source sample rate, channel count and frame count and SHALL contain only finite samples. No resampling, normalisation, clipping, pitch or time change.
2. Export metadata SHALL come from the server result or the source file header, not from the browser's decoded buffer.
3. The result record SHALL carry a recording ID and settings revision. A response whose ID or revision is not current SHALL be discarded.
4. WHEN the recording, noise interval or Reduction changes THEN the existing Result SHALL be marked out of date, SHALL be clearly labelled as such, and export of it SHALL be disabled. Out-of-date Result audition MAY remain but SHALL be labelled with the settings that produced it.
5. After success, a restoration slip SHALL show actual filename, format, sample rate, channels, duration, noise interval and Reduction. A JSON or text download of it is optional and SHALL contain no scores or improvement percentages.
6. Downloading twice, replacing the file during a request, reprocessing and switching modes repeatedly SHALL work without errors. Object URLs, AudioNodes, buffers and animation loops SHALL be released.

### R7. Rackmount dehisser interface (Milestone 4)
1. The faceplate SHALL contain the original `AFTER THE HISS` wordmark, `Browser dehisser` descriptor, `Reimagining the dedicated rackmount dehisser` note, fine rules and restrained screws, using the tokens in `.kiro/steering/visual-audio.md` (contrast re-measured and adjusted).
2. Hierarchy SHALL be machine, then recording, then listening decision. A first-time viewer SHALL be able to identify the dehisser, the dial, the monitor selector and the signal path `Input → Noise profile → Reduction → Monitor → Export` without opening the history note.
3. A paper-styled recording strip SHALL show real text for filename, duration, channels and provenance.
4. Fonts SHALL be bundled locally with recorded licences. Two families plus a monospace for timecodes. No third-party runtime requests.
5. The design SHALL avoid feature-card grids, gradient heroes, glass panels, purple glows, decorative statistics, fake meters and idle animation. Any meter SHALL be derived from real playback samples with units, otherwise omitted. Any reel detail SHALL follow actual transport state and stay secondary.
6. Idle, loaded, selecting, processing, restored and error states SHALL each be designed and inspected.
7. Layout SHALL be inspected at 1440, 1024, 768 and 390 px, with no horizontal overflow at 320 px. Visual checks SHALL be reported as done only if the rendered page was actually viewed.

### R8. Accessibility and reliability (Milestone 6)
1. Every function SHALL work with keyboard alone and with touch, without hover, drag or wheel. Focus SHALL be visible. Touch targets SHALL be at least 44 px.
2. Controls SHALL have text labels. Processing and error states SHALL be announced through a live region. Reduced-motion preference SHALL be honoured.
3. Text and control contrast SHALL be measured and failing pairs adjusted.
4. Tests SHALL cover: bad input, silence, stereo and frame preservation, a deterministic fixture with a known clean reference, and the Original = Restored + Ghost identity. Any quantitative result SHALL be stated as applying to that fixture only.
5. An end-to-end flow SHALL be run: load demo, play, select noise, restore, switch the three monitors, download, decode the download. It SHALL then be run with a separate user-uploaded WAV (the fan-and-voice recording, or another real upload) so the app is not demo-only.
6. Processing time SHALL be measured on one short and one longer supported clip, reporting clip lengths and environment. No unmeasured "instant" claim.
7. BUILD_STATUS.md SHALL list passed, failed and unverified checks separately. Screen-reader usability SHALL be reported as unverified unless a screen reader was actually used.

### R9. Production packaging and deployment (Milestone 7)
1. One FastAPI service SHALL serve the built frontend and `/api` from the same origin, bind to the host-provided port, and expose a health route.
2. A Dockerfile SHALL include the runtime libraries the audio dependencies actually need. A Windows setup guide SHALL use `npm.cmd` and the venv Python.
3. Demo audio, fonts, uploads, restoration and download SHALL be verified against the production build, not only the dev server.
4. Hosting provider requirements SHALL be checked before choosing a host. No paid resources SHALL be created and no credentials assumed. Where login is needed, the exact step SHALL be handed to the user.
5. Deployment SHALL NOT be called complete until upload, restore and download have run on the public URL. The deployment SHALL remain available through 29 January 2027, 10 pm WAT.
6. Privacy text SHALL match actual server processing and retention.

### R10. Honest submission pack (Milestone 8)
1. README SHALL cover purpose, working features, limitations, setup commands, architecture, processing method, limits, privacy and retention, sample provenance and deployment. An open-source licence SHALL be added and dependency and asset notices kept.
2. `.kiro/specs` and `.kiro/steering` SHALL stay tracked. Secrets and user uploads SHALL be excluded.
3. The Kiro usage account SHALL describe only real specs, steering, implementation, debugging and verification from this project, drawn from `kiro-build-log.md`. It SHALL NOT invent credit savings, user tests, hooks, agents, MCP use or results.
4. A Devpost draft for Resurrection and a demo script under three minutes (faceplate, demo tape, noise capture, dial, real processing, Original/Restored comparison, Ghost, backing off if demonstrable, download, Kiro explanation) SHALL be prepared. It SHALL NOT imply CEDAR algorithms, endorsement, Ghost as our invention or old audio as the resurrected technology.
5. A submission checklist SHALL mark missing items (app URL, GitHub repo, licence, YouTube link, student-prize details) as missing. Nothing SHALL be published or submitted on the user's behalf.
6. Submission is due 4 December 2026, 2 pm Pacific (11 pm Lagos).

## Early implementation checks (unresolved until run)
- **E1 Python dependency compatibility:** whether noisereduce, NumPy, SoundFile (and their SciPy dependency) install and import on the machine's Python 3.13.17. Status: **NOT VERIFIED**. Fallback: another installed or installable Python version with verified wheels; record the final pins.
- **E2 Demo-audio retrieval:** whether a LibriSpeech utterance (or the cited small subset) can be downloaded and its licence and ID verified. Status: **NOT VERIFIED**. If it fails, report the exact error and ask the user for a recording.

Neither check may be marked resolved without the command or fetch having actually succeeded.

## Out of scope
Accounts, payments, database, transcription, generative voice reconstruction, neural models, GPU use, multiple apps, project management, non-WAV input, extra effects, real-time DSP, CEDAR algorithm emulation.
