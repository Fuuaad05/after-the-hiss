# How Kiro was used

A factual account, drawn from the tracked `.kiro/` directory, `kiro-build-log.md` and `BUILD_STATUS.md`. It lists only what was actually used.

## Setup

- **Kiro IDE**, with the default coding agent and the **Auto** model throughout.
- **Not used:** Kiro CLI, Web or Crew; custom agents; agent hooks; MCP servers; Kiro powers; property-based testing.

## Steering: three short, always-included files (`.kiro/steering/`)

Written in the first session (1 Dec), before any code:

- **`product.md`:** the Resurrection framing (the hardware dehisser is what's resurrected), scope limits, the deadline, and **honesty rules**:
  - audio is uploaded, so say so;
  - processing is batch, not real-time;
  - the dial is a setting, not a percentage;
  - no invented results;
  - the demo's hiss is synthetic and labelled.
- **`tech.md`:** the stack, the API contract and the audio-correctness rules:
  - export keeps the source's rate, channels and frames;
  - never take export facts from the browser's decoded buffer;
  - one playhead and gain;
  - Ghost = Original − Restored;
  - stale results can't be exported;
  - no autoplay.
- **`visual-audio.md`:** the faceplate composition, colour tokens, type, exact interface copy, and things to avoid.

What made the difference: rules stated as **testable constraints**, not style advice. They kept pulling later work back to specific behaviour:
- "Do not take export metadata from the browser's decoded buffer" became a WAV header parser, and later a check that every download matches the source's format.
- "A stale result cannot be exported" became a freshness rule with unit tests and browser checks.
- "Never present Ghost as our invention" shaped the in-app help and this write-up.

When the user changed the Ghost help wording, the steering file was updated to match.

## Spec-driven development (`.kiro/specs/dead-air-mvp/`)

- **One compact spec**, written requirements-first:
  - `requirements.md`: R1–R10 acceptance criteria, plus two early checks (E1, E2) marked unverified until run;
  - `design.md`: architecture, the dial-to-parameter mapping and the risks, with "as built" notes added after each milestone;
  - `tasks.md`: eight milestones, each ending at a **review gate**.
- **Early risks went first.** Task 1.1 (do the audio libraries install on Python 3.13?) and 1.2 (can licensed speech be retrieved and its provenance verified?) ran before any interface work.
- **Milestone by milestone, with a stop at each gate.** The user reviewed, listened and redirected between milestones. Three examples:
  - after milestone 1, a layout fix to bring the transport above the fold;
  - before milestone 3, making Reduction 0 a true bypass;
  - later, adding MP3/M4A input as a scoped extension (task 5x).
- **Against vibe coding:** the gates and acceptance criteria made scope creep visible. Status stayed honest because each task had to be shown, not just written. The user once corrected milestones 6 and 7 from "done" back to "in progress", and the spec and status were changed to match.

## Testing, and what the checks caught

Kiro wrote and ran focused tests at each milestone:
- 53 backend pytest cases;
- 19 frontend unit tests;
- browser checks that drive real Chrome over DevTools, now tracked in `tests/e2e/`.

Defects these found and Kiro fixed:
- A size-limit error being swallowed by a generic exception handler (pytest).
- The Vite dev proxy stalling about 9 of 12 one-megabyte responses. Kiro isolated it by testing the proxy and the backend directly, and fixed it with a keep-alive agent.
- A 96 kHz AAC file reading as 48 kHz: the 16-bit header field can't hold the value, so the rate is now read from the AAC configuration (unit test on a real fixture).
- Fonts that would have been served with the wrong MIME type on Windows (production check).
- Phone layout overflow at 320 px, and a too-faint focus ring (measured contrast).

Kiro also recorded its own test-harness mistakes instead of presenting them as app bugs:
- a stop command that never stopped the container;
- a download watcher that picked up a Chrome update file;
- a timing allowance too tight for a busy machine.

## Keeping claims honest

- **Measurements stated as measurements.** For example, Original = Restored + Ghost to within 1e-6, explicitly not a statement about sound quality.
- **Listening results only as the user reported them:**
  - fan noise reduced in a personal recording;
  - Ghost silent at Reduction 0;
  - 90 preferred over 60 on the demo.
- **Correcting its own earlier overstatement:** a correlation with an FFmpeg decode shows matching, aligned audio, not identical decoder output.
- **Unverified items kept as unverified:** screen readers, other browsers, and intermittent audio-clock stalls in headless Chrome on a saturated machine.

## Evidence in the repository

`.kiro/steering/`, `.kiro/specs/dead-air-mvp/`, `kiro-build-log.md` (dated entries for what was done and found), `BUILD_STATUS.md` (current state, checks passed, unverified items), `tests/e2e/README.md`.
