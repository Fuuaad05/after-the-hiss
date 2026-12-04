---
inclusion: always
---
# Technology

Workspace was empty at start, so the proposed stack applies. If an existing app appears later, inspect and extend it instead.

## Stack
- Frontend: React + TypeScript + Vite, custom CSS, Web Audio.
- Backend: FastAPI with NumPy, SoundFile, noisereduce (stationary mode first). No PyTorch or neural models.
- One production service: FastAPI serves the built frontend and `/api` from the same origin. Vite proxies `/api` in dev. Dockerfile and a Windows setup guide are required.
- Pin compatible versions, commit lockfiles.

## API contract
- `POST /api/restore`: bounded multipart WAV plus validated settings, returns the processed WAV. Optional small inspect endpoint for source metadata.
- Validate content, duration, channels, sample rate, bytes, finite samples, noise interval and settings server-side. Safe output filenames.
- Bound CPU concurrency. No persistent storage of recordings; document temp-file lifetime and cleanup. Never log audio contents.
- Associate every response with its recording and settings revision. Late responses must not replace newer state.

## Audio correctness
- Export keeps source sample rate, channel count and frame count. Do not take export metadata from the browser's decoded buffer (it may be resampled).
- One shared playhead and master gain across Original / Restored / Ghost. Switching never restarts the clip; short crossfade, never two audible versions at once.
- Do not normalise or boost Restored. Waveform scales are shared.
- Ghost = aligned Original minus Restored. It may contain speech.
- No silent pitch shift, time stretch or clipping. Reject non-finite samples.
- A stale result cannot be exported. Release AudioNodes, buffers, object URLs and animation loops.
- No autoplay.

## Environment (Windows, PowerShell)
- Use `npm.cmd` if `npm.ps1` is blocked. Use the venv Python explicitly.
- Do not disable TLS verification or use unverified registry mirrors.
- Do not run dev servers in blocking shell calls; use background processes.
- Add tests only where the milestone asks. Keep them few and meaningful.
