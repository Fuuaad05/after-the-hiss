# Demo video: shot list and voiceover (target 2:45, hard limit under 3:00)

Record the browser at https://after-the-hiss.onrender.com/. Use system audio, with the mic either off or used only for voiceover. No camera is needed. Use no music, or only music you have rights to; the rules forbid copyrighted material without permission.

**Before recording**
- Open the URL a few minutes ahead, so Render Free has woken up. Keep it awake by loading it once more just before you start.
- Desktop window about 1366×768, browser zoom 100%.
- Have one WAV, MP3 or M4A of your own ready (optional), for the "your own file" shot.
- Do a 10-second test take and play it back to check that the app's audio is being captured.

**Do not say or caption that Ghost revealed words unless you actually hear them in the take.** Say what you hear.

| Time | Shot | Voiceover / caption |
|---|---|---|
| 0:00–0:12 | Faceplate, idle. Slow look across the wordmark, signal path and dial. | "In the 1990s, cleaning hiss off a tape meant a dedicated box in a rack. After the Hiss rebuilds that machine for the browser." |
| 0:12–0:25 | Click **Load a demo tape**. Show the recording label. | "The demo is LibriSpeech speech, licensed CC BY 4.0, with synthetic hiss added on purpose. It's not a real old tape, so you know exactly what was added." |
| 0:25–0:40 | Press **Play** for about 3 s of hiss, then speech. Pause. | "Steady hiss under a voice. The first second and a half is hiss only." |
| 0:40–0:55 | Show the pre-filled noise interval on the waveform. Click **Capture noise profile**. | "Like the hardware, you show it the noise first: a moment with hiss and no speech." |
| 0:55–1:10 | Turn the **Reduction** dial to 90. Point at Proposed vs Last applied. Click **Apply settings** and wait for the result. | "Turn the dial. It's a setting, not a promise of how much hiss goes. Apply sends it to the server; this is batch processing, not live." |
| 1:10–1:45 | **Replay marked phrase** in Original, then Restored, then Ghost. Switch once mid-phrase. | "Same phrase, same playhead, same volume: Original, Restored, and Ghost, the sound that was removed. Listening to what you took out is a classic restoration check." *(Describe what you actually hear in Ghost.)* |
| 1:45–2:00 | Set **60**, Apply, replay Ghost then Restored. Show the "out of date" label briefly before applying. | "If you hear words in Ghost, back off. Change the dial and the old result is marked out of date, so it can't be exported by mistake." *(Only if true in your take: "On this demo I preferred 90 to 60.")* |
| 2:00–2:15 | **Download restored WAV**, then show the restoration slip. Optionally open the file in another player for 2 s. | "Export gives the exact WAV the server returned, same sample rate, channels and length, with a slip of what was done." |
| 2:15–2:30 | (Optional) **Open a WAV file** with your own recording; show the label. Skip it if it's personal or noisy. | "It works on your own files too: WAV, MP3, or AAC in M4A. Compressed files are converted in your browser, and it says so." |
| 2:30–2:50 | Cut to the GitHub repo: `.kiro/steering/`, `.kiro/specs/dead-air-mvp/tasks.md`, then `kiro-build-log.md`. | "Built with Kiro: steering rules for honesty and audio correctness, and one spec built milestone by milestone. The build log records what the checks caught." |
| 2:50–2:58 | Back to the faceplate. | "After the Hiss. For steady hiss in speech, not for lost words. Some voices deserve another listen." |

**Upload:** YouTube, visibility **Public**, length under 3:00. Put the link in the Devpost form. You publish it; nothing here does.
