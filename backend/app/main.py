"""After the Hiss backend.

Routes: GET /health, GET /api/health, GET /api/limits, POST /api/restore, and in
production the built frontend (index, assets, fonts, demo audio) from one origin.

Privacy and temp files: uploads are parsed by Starlette, which keeps up to 1 MiB
of a file in memory and spools anything larger to a temporary file in the
system temp directory. That spool file is closed (and so deleted) at the end of
the request, on success and on error. The restored WAV is built in memory. No
recording is kept after the response, and audio contents and filenames are not
logged. The production entry point (`python -m app`) also turns off per-request
access logs, so client addresses are not logged by this app either.
"""
from __future__ import annotations

import importlib.metadata
import logging
import mimetypes
import os
import re
from pathlib import Path, PurePath

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.staticfiles import StaticFiles

# The Windows registry and slim Linux images do not reliably know these; wrong types break module scripts and fonts.
for _type, _ext in (("text/javascript", ".js"), ("text/css", ".css"), ("font/woff2", ".woff2"), ("font/woff", ".woff"),
                    ("image/svg+xml", ".svg"), ("audio/wav", ".wav"), ("application/json", ".json")):
    mimetypes.add_type(_type, _ext)

from . import limits
from .restore import ProcessingError, parse_finite, restore_wav

log = logging.getLogger("after_the_hiss")

app = FastAPI(title="After the Hiss", docs_url=None, redoc_url=None)

_active = 0  # restorations currently running (single event loop, no lock needed)

# Named in each reply so a restoration slip can state the method that actually ran.
PROCESSOR = f"noisereduce {importlib.metadata.version('noisereduce')} stationary spectral gating"
PROCESSOR_BYPASS = "bypass (Reduction 0, samples unchanged)"


def error_response(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"code": code, "message": message}, status_code=status)


@app.exception_handler(ProcessingError)
async def _processing_error(_: Request, exc: ProcessingError) -> JSONResponse:
    return error_response(exc.status, exc.code, exc.message)


class _BodyTooLarge(Exception):
    pass


class RestoreBodyLimit:
    """Stop reading an oversized /api/restore body before it is all spooled to disk."""

    def __init__(self, app):  # noqa: ANN001
        self.app = app

    async def __call__(self, scope, receive, send):  # noqa: ANN001
        if scope["type"] != "http" or scope["path"] != "/api/restore" or scope["method"] != "POST":
            return await self.app(scope, receive, send)

        cap = limits.MAX_UPLOAD_BYTES + limits.MULTIPART_OVERHEAD
        too_large = error_response(
            413, "file_too_large", f"The upload is larger than the {limits.MAX_UPLOAD_BYTES // (1024 * 1024)} MiB limit."
        )
        declared = dict(scope["headers"]).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > cap:
            return await too_large(scope, receive, send)

        received = 0
        started = False

        async def limited_receive():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > cap:
                    raise _BodyTooLarge()
            return message

        async def tracking_send(message):  # noqa: ANN001
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, tracking_send)
        except _BodyTooLarge:
            if not started:
                await too_large(scope, receive, send)


app.add_middleware(RestoreBodyLimit)


def safe_output_name(upload_name: str | None) -> str:
    stem = PurePath((upload_name or "").replace("\\", "/")).stem
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_")[:60]
    return f"{stem or 'recording'}-restored.wav"


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health")
def api_health() -> dict[str, str]:
    """Same check under /api so the dev proxy path can be verified."""
    return {"status": "ok"}


@app.get("/api/limits")
def get_limits() -> dict[str, float | int]:
    return {
        "maxUploadBytes": limits.MAX_UPLOAD_BYTES,
        "maxDurationSeconds": limits.MAX_DURATION_S,
        "minSampleRate": limits.MIN_SAMPLE_RATE,
        "maxSampleRate": limits.MAX_SAMPLE_RATE,
        "maxChannels": limits.MAX_CHANNELS,
        "minNoiseSeconds": limits.MIN_NOISE_S,
        "reductionMin": limits.REDUCTION_MIN,
        "reductionMax": limits.REDUCTION_MAX,
    }


@app.post("/api/restore")
async def restore(request: Request) -> Response:
    global _active
    if _active >= limits.MAX_CONCURRENT:
        raise ProcessingError(429, "busy", "The restorer is busy with other recordings. Try again in a moment.")

    try:
        form = await request.form(max_files=1, max_fields=8)
    except _BodyTooLarge:
        raise  # handled by RestoreBodyLimit
    except Exception:
        raise ProcessingError(400, "invalid_request", "The upload could not be read as a multipart form.") from None

    try:
        upload = form.get("file")
        if not isinstance(upload, UploadFile):
            raise ProcessingError(400, "missing_file", "Send the WAV file in a form field named 'file'.")
        for field in ("noise_start", "noise_end", "reduction"):
            if field not in form:
                raise ProcessingError(400, "missing_setting", f"Missing form field '{field}'.")
        noise_start = parse_finite("noise_start", form["noise_start"])
        noise_end = parse_finite("noise_end", form["noise_end"])
        reduction = parse_finite("reduction", form["reduction"])

        if upload.size is not None and upload.size > limits.MAX_UPLOAD_BYTES:
            raise ProcessingError(
                413, "file_too_large", f"The file is larger than the {limits.MAX_UPLOAD_BYTES // (1024 * 1024)} MiB limit."
            )

        # Re-check the slot right before the CPU work. No awaits between check and increment.
        if _active >= limits.MAX_CONCURRENT:
            raise ProcessingError(429, "busy", "The restorer is busy with other recordings. Try again in a moment.")
        _active += 1
        try:
            result = await run_in_threadpool(restore_wav, upload.file, noise_start, noise_end, reduction)
        finally:
            _active -= 1

        log.info(
            "restored sr=%s channels=%s frames=%s reduction=%s", result.sample_rate, result.channels, result.frames, reduction
        )
        filename = safe_output_name(upload.filename)
        return Response(
            content=result.wav,
            media_type="audio/wav",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Cache-Control": "no-store",
                "X-Sample-Rate": str(result.sample_rate),
                "X-Channels": str(result.channels),
                "X-Frames": str(result.frames),
                "X-Reduction": f"{reduction:g}",
                "X-Noise-Start": f"{noise_start:.6g}",
                "X-Noise-End": f"{noise_end:.6g}",
                "X-Processor": PROCESSOR_BYPASS if reduction == 0 else PROCESSOR,
            },
        )
    finally:
        await form.close()


@app.middleware("http")
async def _security_headers(request: Request, call_next):  # noqa: ANN001
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    return response


class FrontendFiles(StaticFiles):
    """Built frontend. Hashed files under /assets/ never change; everything else is revalidated."""

    def file_response(self, full_path, stat_result, scope, status_code=200):  # noqa: ANN001
        response = super().file_response(full_path, stat_result, scope, status_code)
        immutable = scope["path"].startswith("/assets/")
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if immutable else "no-cache"
        return response


# Mounted last, so every /api route and /health above takes precedence.
STATIC_DIR = Path(os.environ.get("DEAD_AIR_STATIC_DIR") or Path(__file__).resolve().parents[2] / "frontend" / "dist")
if (STATIC_DIR / "index.html").is_file():
    app.mount("/", FrontendFiles(directory=STATIC_DIR, html=True), name="frontend")
else:
    log.warning("No built frontend at %s; serving the API only. Run `npm.cmd run build` in frontend/.", STATIC_DIR)
