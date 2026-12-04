# Browser checks

These drive real Chrome over the DevTools protocol. They are development and release checks, not a CI suite.
Outputs (screenshots, downloads, browser profiles) go to `tests/e2e/out/`, which is git-ignored.

## Setup (once)

```powershell
backend\.venv\Scripts\python.exe tests\e2e\make_upload_fixtures.py   # synthetic WAV fixtures -> tests/e2e/out/fixtures/
```

MP3/M4A fixtures are tracked in `frontend/test-fixtures/` (regenerate with `make_compressed_fixtures.py` there, dev-only PyAV).
Chrome is expected at the default Windows path; set `CHROME_PATH` otherwise.

## Release check (production service)

```powershell
$env:BASE_URL = "http://127.0.0.1:8000/"          # or the public URL
# optional, local only: let the script stop and start the service to test the outage message
$env:SERVER_STOP_CMD = "wsl -e docker stop hiss-local"; $env:SERVER_START_CMD = "wsl -e docker start hiss-local"
node tests\e2e\prod-flow.mjs
```

Covers: service routes and content types; fonts from the same origin; no autoplay; demo at Reduction 90;
Original = Restored + Ghost on the playing buffers; Ghost audition; restored WAV and slip downloads, checked
against the service's own output for the same input; a WAV upload; an MP3 upload (browser conversion); a 26 MiB
file refused in the page; backend outage message and recovery; no requests to other origins; a clean reload.

## Development checks (against the Vite dev server, `BASE_URL` defaults to http://127.0.0.1:5173/)

| Script | What it covers | Follow-up |
|---|---|---|
| `ui-flow.mjs` | Demo and upload paths, dial by mouse/touch/keyboard/number, stale replies, server errors, Original/Restored on one playhead | |
| `ui-layout-a11y.mjs` | Layout at 7 sizes, text and control contrast, focus rings, reduced motion, favicon (`PROD_URL` for the production check) | |
| `ghost-export.mjs` | Ghost, phrase replay, export, slip, object-URL release | `python validate_ghost_export_downloads.py` |
| `compressed-input.mjs` | MP3 and AAC-in-M4A conversion, refusals, alignment, downloads | `python validate_compressed_downloads.py` (needs PyAV and the backend on :8000) |

What these do not establish: anything audible. Mathematical checks (for example Original = Restored + Ghost to
within 1e-6, or a correlation with an FFmpeg decode) say the signals line up; they say nothing about how the result
sounds. Listening checks are recorded separately in `BUILD_STATUS.md`.
