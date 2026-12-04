# Devpost draft: After the Hiss

Draft for the Kiroween 2026 submission form. Not submitted. Review every line before pasting.

**Project name:** After the Hiss
**Tagline:** A 1990s rackmount dehisser, rebuilt for the browser. Some voices deserve another listen.
**Category:** Resurrection
**App:** https://after-the-hiss.onrender.com/ (Render Free: the first visit after a quiet spell can take about a minute to wake)
**Code:** https://github.com/Fuuaad05/after-the-hiss (MIT)
**Video:** _add the public YouTube link_

## Inspiration

In the 1990s, cleaning hiss off a tape meant a dedicated box in a rack. CEDAR Audio's Series 2 range (1994–2000), with its DH-1 and later DH-2 Dehisser, is one documented example. You set a noise profile, turned a reduction control, and listened. Those single-purpose units and their simple, decisive workflow have largely given way to plug-ins. We wanted to bring that machine back, as a browser instrument anyone can open, for people preserving voice notes, interviews and digitised tapes.

The resurrected thing is the hardware dehisser and its listening workflow. Old recordings are its input. After the Hiss is an independent reinterpretation: it has its own design and uses open-source spectral gating, does not emulate CEDAR's algorithm, and has no connection to the company.

## What it does

The whole app is one faceplate, laid out in signal order: Input → Noise profile → Reduction → Monitor → Export.

1. **Input:** load the bundled demo tape, or open your own WAV, MP3, or AAC audio in an .m4a file (1–2 channels, up to 90 s and 25 MiB).
2. **Noise profile:** drag across the waveform, or type a start and end, over a moment with hiss and no speech, then *Capture noise profile*.
3. **Reduction:** turn the dial by mouse, touch or keyboard, or type a value. It is a 0–100 setting, not a percentage of hiss removed. 0 is a true bypass. A ledger shows the proposed setting beside the one used for the last result.
4. **Apply settings:** the recording is processed on the server. This is batch processing, not real-time.
5. **Monitor:** switch between **Original**, **Restored** and **Ghost** at one shared playhead and volume, with a 25 ms crossfade and no restart. Ghost is the removed sound (Original minus Restored). It is the established residual-listening check found in tools like Audacity's Residue option, not our invention. If you hear words in Ghost, the setting is too strong for that recording: turn it down and apply again. On the demo, *Replay marked phrase* plays the same passage in whichever mode is selected.
6. **Export:** download the exact WAV the server returned, at the source's sample rate, channel count and length, plus a restoration slip (JSON or text) recording the file, format, Reduction and noise interval. A result made with different settings is marked out of date and cannot be exported.

## How we built it

- **Frontend:** React, TypeScript, Vite, custom CSS and Web Audio.
  - One AudioContext clock and master gain drive all three versions; switching only ramps per-version gains.
  - Recording facts come from the file's own WAV header, never from the browser's (possibly resampled) decoded buffer.
  - MP3 and M4A are decoded by the browser once, into a working WAV that Original, upload and Ghost all share.
- **Backend:** FastAPI with NumPy, SoundFile and noisereduce's stationary spectral gating. The selected interval is the noise profile, and Reduction maps to `prop_decrease = reduction / 100`. The server validates everything, refuses results that would clip rather than clipping them, limits concurrent work, and keeps nothing after the response.
- **One production service:** FastAPI serves the built page and `/api` from a single Docker image, deployed on Render.
- **Kiro:** steering docs and a spec-driven plan, built milestone by milestone with review gates. See "How we used Kiro".

## Challenges

- **Keeping the comparison fair.** One clock for three versions, no level-matching of Restored, a shared waveform scale, and a check on every result that Original equals Restored plus Ghost before it can be heard.
- **Honest limits.** Strong settings thin tonal content. Our own tests showed it, so the app shows Ghost and invites backing off instead of hiding the trade-off.
- **Results that go stale.** Late replies and changed settings: every result is tied to its recording and exact settings, and anything out of date is labelled and blocked from export.
- **Deployment-specific bugs.** A dev proxy that stalled large responses, a 96 kHz AAC rate field too small for its value, and fonts served with the wrong type on Windows. Each was found by a check and fixed.

## Accomplishments

- A working, deployed instrument with a recognisable hardware identity: keyboard and touch controls, measured text contrast (lowest 6.01:1), and layouts down to 320 px.
- Downloads that keep the source's format and length, checked against the service's own output for the same input.
- Listening checks by the builder, reported as heard:
  - restoration reduced fan noise in a personal recording;
  - Ghost was silent at Reduction 0;
  - on the bundled demo, Reduction 90 sounded preferable to 60. That is a preference on that one recording, not a recommended setting.

## What we learned

Being specific about what a check proves matters. A sample-level identity check shows the three versions line up; it does not show how the result sounds. Listening is a separate step, and we report only what was actually heard.

## What's next

Try it on more real recordings, compare settings by ear across them, and test other browsers. Today MP3 and M4A support is tested in Chrome on Windows only.

## Built with

React, TypeScript, Vite, Web Audio API, Python, FastAPI, NumPy, SciPy, SoundFile (libsndfile), noisereduce, Docker, Render, Kiro.

## Notes for judges

- The demo tape is LibriSpeech speech (CC BY 4.0) with **synthetic hiss added by a seeded script**. It is not a real historical tape.
- Audio is uploaded to the server for processing and not kept. The app does not work offline.
- Limitations: steady hiss in short speech only. It does not repair missing words, clicks, hum, clipping or compression damage.
