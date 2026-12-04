# BUILD_STATUS

Updated: 4 Dec 2026. Milestones 1–5 done. **Milestones 6 and 7 in progress.** Feature scope frozen. **Not deployed:** no public URL exists, and release verification is not complete.

## State
| Milestone | Status |
|---|---|
| 1–4 | Done |
| 5 Ghost, export, slip | Done, except task 5.2's remaining listening checks (see below) |
| 5x MP3 / AAC-in-M4A input | Done (tested in Chrome on Windows only) |
| 6 Reliability, accessibility, performance | **In progress.** Automated release checks done (below). Not verified: remaining listening checks, screen readers, real touch devices, browsers other than Chrome |
| 7 Packaging and deployment | **In progress.** Docker image builds and runs locally and passes the release check. Not built or run on any host. **Hosting choice, account login and public-URL verification pending (yours)** |
| 8 README, Kiro evidence, submission | README, licence and notices done; Devpost draft, demo script and checklist not started |

## Listening checks (human, recorded as you reported them)
| Check | Result |
|---|---|
| Original/Restored switching works through the UI | Reported working (2 Dec) |
| Bundled demo: Reduction 90 vs 60 | You preferred 90 over 60 on this demo. A preference for this recording only, not a general setting |
| Ghost at Reduction 0 | You heard silence (4 Dec) |
| Your own recording with fan noise | You reported that restoration reduced the fan noise (4 Dec). No settings, measurements or other recordings are implied |
| Words audible in Ghost at a strong setting; backing off makes them fainter | Not reported yet |
| Switching while playing is click-free and keeps position, to the ear | Not reported yet |
| Downloaded WAV plays correctly in another player | Not reported yet |
| Your own MP3 or M4A | Optional, not reported |

No automated check establishes anything audible. Numerical checks show that signals line up (for example, Original = Restored + Ghost to within 1e-6). They say nothing about how a result sounds.

## How to run
- **Production (Docker):** `docker build -t after-the-hiss .` then `docker run --rm -p 8000:8000 after-the-hiss`, and open http://127.0.0.1:8000/. Since Docker Desktop was opened (4 Dec), these work from PowerShell. Earlier builds went through WSL against the same Docker Desktop engine.
- **Production (Windows, no Docker):** build the frontend (`npm.cmd run build`), then from `backend/` run `.venv\Scripts\python.exe -m app`.
- **Development:** backend `uvicorn` on :8000 plus `npm.cmd run dev` on :5173. Full steps are in `README.md`.
- **Running now:** the production container `hiss-local` at **http://127.0.0.1:8095/**, plus the dev servers on :5173 and :8000 (and Vite preview on :4173, which is not a production host).

## Milestone 7: what was built and verified (4 Dec)
- **One service.** FastAPI serves the built frontend (page, hashed assets, fonts, favicon, demo audio) and `/api` from one origin.
  - Hashed `/assets/*` are cached as immutable; everything else is revalidated.
  - Unknown paths return 404, not the page.
  - Responses carry `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
  - Web MIME types are registered explicitly, because the Windows registry lacks `.woff2`.
- **Entry point** `python -m app`: binds `HOST`/`PORT` (defaults 0.0.0.0:8000), runs one worker (the busy limit is counted in-process), and has access logs off.
- **Health:** `/health` and `/api/health`.
- **Bounded processing:** `DEAD_AIR_MAX_CONCURRENT` (default 2); extra requests get 429 with no queue. The existing 25 MiB body cap and server-side validation are unchanged.
- **Dockerfile:** two stages. Node 24 builds the frontend from `package-lock.json`; Python 3.13 slim installs the pinned `requirements.txt` and fails the build unless SoundFile, noisereduce, NumPy and SciPy import. Base images are pinned by digest, it runs as uid 10001, and it has a HEALTHCHECK.
  - Image size 640 MB. libsndfile 1.2.2 comes bundled in the SoundFile wheel, so no apt packages are needed.
  - Rebuilt from cache after the digests were pinned.
- **`.dockerignore`** is an allow-list: only the frontend sources and lockfile, the backend app and the requirements enter the build.
- **`render.yaml`** is a Render Blueprint for the Free plan, with `DEAD_AIR_MAX_CONCURRENT=1`. It is prepared but **not deployed**.
- **Requirements** are split into runtime (`requirements.txt`, used by the image) and dev (`requirements-dev.txt`: pytest, httpx).

**Checks performed on the production configuration**
- Backend pytest **53/53**, including 3 new tests for production serving (one origin, content types, caching, 404s).
- **Release check `tests/e2e/prod-flow.mjs` against the Docker container: 30/30.**
  - **Basics:** routes and content types; bundled fonts load from the same origin; no requests to any other origin; no autoplay.
  - **Demo:** Reduction 90, with Original = Restored + Ghost to within 3.7e-9 on the playing buffers. Ghost audition switches gains correctly, master volume is unchanged, and the Ghost help shows.
  - **Downloads:** the downloaded WAV is 16 kHz mono, 125,680 frames, 16-bit, and byte-identical to the service's own result for the same input and settings. The slip downloads with the applied settings, and object URLs are released.
  - **Uploads:** a WAV keeps 44.1 kHz stereo and 264,600 frames and equals the service's result. An MP3 is converted in the browser and its result matches the working WAV the page uploaded.
  - **Refusal:** a 26 MiB file is refused in the page before upload.
  - **Real outage:** the container was stopped. Apply showed "The server could not be reached. Check that it is running, then try again." and kept the last result. After restart, Apply worked.
  - **Reload:** starts clean.
- **Windows Docker CLI (4 Dec, after Docker Desktop was opened):**
  - `docker version` and `docker info` connect: Docker Desktop 4.96.3, engine 29.9.2, linux/amd64, 4 CPUs.
  - `docker build -t after-the-hiss .` from PowerShell succeeded in 155 s. The COPY steps missed the cache built through WSL, so npm ci and pip install ran again from the lockfiles and succeeded. My guess is that file metadata differs between the two build contexts; that is not proven.
  - Release check on a fresh container from that image: **31/31**, including a real `docker stop`/`docker start` outage.
- **Under a 512 MiB limit** (`--memory=512m`, `PORT=10000`, `DEAD_AIR_MAX_CONCURRENT=1`):
  - The release check passed 29/29 (outage check skipped). It was then repeated 4 times, 29/29 each.
  - 90 s stereo 48 kHz took 8.8 s, peaking at 390 MiB. Two at once: one 200 and one 429 "busy". No out-of-memory kill, no restart.
  - **One earlier run failed once:** the Ghost click did not take effect. It has not reproduced in 6 later runs, including 4 with a diagnostic that separates a missed click from a wrong switch. The cause is unknown; recorded as unexplained.
- **Temporary files:** the container's `/tmp` was empty after a 16.5 MiB upload that succeeded and after one that failed validation. Uploads over 1 MiB are spooled there during the request. The backend tests check the same thing.
- **Timing and memory** (production container, i7-7600U, 4 threads; one run each, not a benchmark):
  - idle 87 MiB;
  - demo 0.09–0.28 s per request;
  - 90 s stereo: 5.5 s with no limit, 8.8 s under 512 MiB, peak about 390 MiB.
- **Windows production without Docker** (`python -m app`): page, JS, CSS, `font/woff2`, favicon and demo audio all served with correct types.
- **Privacy wording** checked against the code. The page says "Uploaded to our server for processing, not kept."; spooled files are deleted, output is built in memory, and nothing is stored. The app logs no audio, filenames or client addresses. The README adds that a host may keep its own request logs.

## Milestone 6: release verification
Reused from earlier milestones (code unchanged since, so not re-run):
- milestone 3 audio flow 60/60;
- milestone 4 layout, contrast and keyboard 95/95 (lowest enabled text contrast 6.01:1);
- milestone 5 Ghost/export 38/38, with download validation 19/19;
- MP3/M4A browser run 71/71, with independent validation 36/36;
- frontend unit tests 19/19.

Added in this milestone: the oversized-file refusal in the UI, a real backend outage, reload, origin isolation, and the 512 MiB run (above).

Wording audit: no novelty, emulation, real-time or perceptual-quality claims in the app. Residual listening is presented as established, and the CEDAR lineage as context only.

**Corrected wording from earlier reports:** the MP3/M4A validation found the working WAVs match an FFmpeg decode in length and have a correlation that rounds to 1.0000 at lag 0. That shows the same audio, aligned. It does **not** show the two decoders produce identical samples; samples were not compared for equality. Separately, downloads were byte-identical to fresh server results for the same working WAV; that compares server outputs, not decoders.

**Not verified:**
- screen readers;
- real touch devices;
- browsers other than Chrome (MP3/M4A in particular);
- HE-AAC;
- CPU speed on a hosting plan (Render does not state Free-plan CPU on its pricing page);
- anything audible beyond the checks in the table above.

## Tracked verification
Regression scripts now live in `tests/e2e/` (tracked), with machine-specific paths replaced by `BASE_URL`, `PROD_URL`, `CHROME_PATH` and `API_URL`. Fixtures are generated by `tests/e2e/make_upload_fixtures.py`, outputs go to the git-ignored `tests/e2e/out/`, and instructions are in `tests/e2e/README.md`. Nothing essential depends on `tmp/`.

## Hosting decision (yours)
Researched 4 Dec from the providers' own docs:
- **Hugging Face Spaces:** Docker Spaces now **require a paid plan (PRO) to create**; only static Spaces are free. CPU Basic hardware (2 vCPU, 16 GB) has no hourly cost once you have the plan. Free hardware sleeps when unused.
- **Render Free web service:**
  - $0, 512 MB RAM, builds from the Dockerfile, sets `PORT` (default 10000) and supports a health-check path.
  - It **spins down after 15 minutes without traffic and takes about a minute to wake**, so judges may see a loading page first. Includes 500 build minutes and 5 GB bandwidth a month on the Hobby workspace.
  - The app fits 512 MB with `DEAD_AIR_MAX_CONCURRENT=1` (measured above).
- Both need your account; neither has been created.

## Release checklist
- [x] One production service, Dockerfile, `.dockerignore`, health route, `$PORT`, bounded processing
- [x] Production configuration verified locally (demo, process, Ghost, WAV + MP3 upload, valid download, outage, 512 MiB)
- [x] Temp-file cleanup and privacy wording match the code
- [x] README, MIT licence, font licences, sample attribution, third-party notices
- [x] `.kiro` tracked; tmp, recordings, venvs, node_modules, dist, browser profiles and downloads excluded
- [ ] **Confirm the copyright holder name in `LICENSE`** (currently "Fouad")
- [ ] **Decide whether to publish `After_the_Hiss_Kiro_Build_Pack.md`** (your brief, including competitive research) in the public repo
- [ ] Make the first git commit and push to a public GitHub repository (no commits exist yet)
- [ ] Choose a host and log in (Render Free is prepared; Hugging Face needs PRO)
- [ ] Deploy, then run `node tests/e2e/prod-flow.mjs` with `BASE_URL` set to the public URL; deployment is complete only when it passes
- [ ] Keep it reachable through 29 Jan 2027, 10 pm WAT (on Render Free, expect cold starts)
- [ ] Your pending listening checks and the fan-and-voice test
- [ ] Milestone 8: Devpost draft, demo video (public YouTube link), Kiro usage write-up

## Blockers
1. **No hosting account or decision.** I can't create one or log in for you, and I created no paid resources.
2. **No public GitHub repository yet.** It needs your commit approval and GitHub login. The submission requires a public repo with the licence.
3. **Your listening checks** (above) before the demo video.
